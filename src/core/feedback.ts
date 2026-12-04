import { and, asc, count, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  FEEDBACK_AREAS,
  FEEDBACK_CONTEXT_MAX,
  FEEDBACK_MAX,
  type FeedbackArea,
  type FeedbackKind,
  type FeedbackRating,
} from "../lib/feedback";
import { ANSWER_MAX, askFollowUps, type FollowUp, MAX_QUESTIONS, QUESTION_MAX } from "../lib/feedbackFollowUps";
import { formatItemRef } from "../lib/itemRef";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import { resolvePosition } from "./fracidx";
import { ensureLabels, type LabelEmoji } from "./labels";
import { users } from "./auth-schema";
import { auditLog, comments, COMMENT_MAX, items, projects } from "./schema";

// Feedback from anyone signed in, filed as an item in one list (the
// deployment's FEEDBACK_LIST_ID). The reporter isn't a member of that list,
// so this is the one way to add an item to a list you can't open: it can only
// add, to that list, and the reporter can't see the item afterwards.

/** Each kind's label on the item, plus the one every feedback item carries. */
const KIND_LABELS: Record<FeedbackKind, string> = {
  bug: "Bug",
  idea: "Idea",
  other: "Other",
  "render-report": "Render report",
};
const FEEDBACK_LABEL = "Feedback";
const LABEL_EMOJI: Record<string, LabelEmoji> = {
  Bug: { emoji: "🐛", chosen: true },
  Idea: { emoji: "💡", chosen: true },
  Other: { emoji: "💬", chosen: true },
  "Render report": { emoji: "🔍", chosen: true },
  [FEEDBACK_LABEL]: { emoji: "📣", chosen: true },
  [FEEDBACK_AREAS.greeting]: { emoji: "👋", chosen: true },
  Crash: { emoji: "💥", chosen: true },
};

const TITLE_MAX = 80;
/** At most this many from one person per hour, so the form can't flood the list. */
export const FEEDBACK_PER_HOUR = 5;

const COMMIT_URL = "https://github.com/fredrivett/sidetrack/commit/";
/** What comes before the footer saying who sent it, where and on what build. */
const FOOTER = "\n\n---\n";
/** How long after sending the sender can add answers to follow-up questions. */
export const FOLLOW_UP_MS = 30 * 60_000;

/** The first line, cut to a title's length on a word where it can be. */
function titleOf(message: string): string {
  const line = message.split("\n").find((l) => l.trim())?.trim() ?? message;
  if (line.length <= TITLE_MAX) return line;
  const cut = line.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** An absolute http(s) URL, or null: links from the browser are only kept
 * when they can't be anything else. */
function httpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

export function submitFeedback(
  db: Db,
  userId: string,
  input: {
    listId: string;
    kind: FeedbackKind;
    message: string;
    /** The page they were on, as a path such as "/board?p=abc". */
    page?: string | null;
    /** The commit their browser was running. */
    release?: string | null;
    /** PostHog session replay and person pages, when PostHog is on. */
    replayUrl?: string | null;
    personUrl?: string | null;
    /**
     * About one part of the app, with a thumbs up or down and what it showed
     * them (the greeting's text). The message is optional then.
     */
    about?: { area: FeedbackArea; rating: FeedbackRating; context: string } | null;
  },
  source: AuditOrigin,
): { itemId: string; ref: string } {
  if (!Object.hasOwn(KIND_LABELS, input.kind)) throw new Error(`unknown feedback kind: ${input.kind}`);
  const about = input.about ?? null;
  if (
    about &&
    (!Object.hasOwn(FEEDBACK_AREAS, about.area) ||
      !["up", "down"].includes(about.rating) ||
      typeof about.context !== "string")
  ) {
    throw new Error("unknown feedback area or rating");
  }
  const message = input.message.trim();
  if (!message && !about) throw new Error("feedback is empty");
  if ([...message].length > FEEDBACK_MAX) {
    throw new Error(`feedback is too long (max ${FEEDBACK_MAX} characters)`);
  }
  const list = db.select().from(projects).where(eq(projects.id, input.listId)).get();
  if (!list) throw new Error(`feedback list not found: ${input.listId}`);
  const recent = db
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actor, userId),
        eq(auditLog.projectId, list.id),
        eq(auditLog.action, "create"),
        eq(auditLog.entityType, "item"),
        gt(auditLog.ts, Date.now() - 60 * 60 * 1000),
        // Crash reports have their own limit (submitCrashReport).
        sql`not exists (select 1 from ${items} where ${items.id} = ${auditLog.entityId} and ${items.labels} like ${`%"${CRASH_LABEL}"%`})`,
      ),
    )
    .get()?.n ?? 0;
  if (recent >= FEEDBACK_PER_HOUR) throw new Error("too much feedback; try again later");

  const reporter = db
    .select({ username: users.username, name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  const page = input.page?.startsWith("/") ? input.page.slice(0, 500) : null;
  const release = input.release && /^[0-9a-f]{7,40}$/.test(input.release) ? input.release : null;
  const replay = httpUrl(input.replayUrl);
  const person = httpUrl(input.personUrl);
  const footer = [
    [
      `From ${reporter?.username ? `@${reporter.username}` : (reporter?.name ?? "a deleted user")}`,
      // Sent by an agent for them: say which, since it may have worded it.
      typeof source === "object" && "agent" in source && `via ${source.agent.name}`,
      typeof source === "object" && "device" in source && "from the Mac app",
      page && `on \`${page}\``,
      release && `build [${release.slice(0, 7)}](${COMMIT_URL}${release})`,
    ],
    [replay && `[replay](${replay})`, person && `[person](${person})`],
  ]
    .map((parts) => parts.filter(Boolean).join(" · "))
    .filter(Boolean);
  footer[1] &&= `PostHog: ${footer[1]}`;
  // What they were rating, quoted as one line: it's their own greeting, but
  // it came from the browser, so it's cut short and can't break the layout.
  const quote = about
    ? `> ${[...about.context.replace(/\s+/g, " ").trim()].slice(0, FEEDBACK_CONTEXT_MAX).join("")}`
    : null;
  const description = [message, quote, `---\n${footer.join("\n")}`].filter(Boolean).join("\n\n");

  const thumb = about ? (about.rating === "up" ? "👍" : "👎") : null;
  const area = about ? FEEDBACK_AREAS[about.area] : null;
  const title = about ? `${thumb} ${area}${message ? `: ${titleOf(message)}` : ""}` : titleOf(message);
  const labels = [KIND_LABELS[input.kind], FEEDBACK_LABEL, ...(area ? [area] : [])];
  return fileItem(db, list, userId, { title, description, labels }, source);
}

/** Adds an item to the top of the feedback list, newest first, as New item
 * does, with its labels, audited as `userId`'s. */
function fileItem(
  db: Db,
  list: { id: string; prefix: string },
  userId: string,
  input: { title: string; description: string; labels: string[] },
  source: AuditOrigin,
): { itemId: string; ref: string } {
  const { title, description, labels } = input;
  const id = nanoid(12);
  const siblings = db
    .select({ id: items.id, position: items.position })
    .from(items)
    .where(and(eq(items.projectId, list.id), isNull(items.parentId)))
    .orderBy(asc(items.position), asc(items.id))
    .all();
  const position = resolvePosition(siblings, "first");

  let number = 0;
  db.transaction((tx) => {
    ensureLabels(tx as unknown as Db, list.id, labels, LABEL_EMOJI);
    number =
      tx
        .update(projects)
        .set({ itemSeq: sql`${projects.itemSeq} + 1` })
        .where(eq(projects.id, list.id))
        .returning({ seq: projects.itemSeq })
        .get()?.seq ?? 1;
    tx.insert(items)
      .values({ id, projectId: list.id, title, description, labels, position, number, createdBy: userId })
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.created",
        itemId: id,
        title,
        projectId: list.id,
        parent: null,
        due: { dueDate: null, dueFrom: null },
        labels,
        assignees: [],
        repeat: null,
      },
    });
  });
  return { itemId: id, ref: formatItemRef(list.prefix, number) };
}

/** The text of a feedback item above its footer, and the footer itself. */
function splitFooter(description: string): [body: string, footer: string] {
  const cut = description.lastIndexOf(FOOTER);
  return cut < 0 ? [description, ""] : [description.slice(0, cut), description.slice(cut)];
}

/** The feedback item `userId` sent to `listId` within FOLLOW_UP_MS, or null. */
function recentOwnFeedback(db: Db, userId: string, listId: string, itemId: string, now: number) {
  const item = db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.projectId, listId), eq(items.createdBy, userId)))
    .get();
  return item && item.createdAt > now - FOLLOW_UP_MS ? item : null;
}

/** Feedback items Claude has been asked about, so each is asked about once. */
const asked = new Set<string>();

/**
 * Up to three questions Claude would ask about feedback `userId` just sent,
 * with likely answers; [] when there's nothing to ask, AI isn't set up, it
 * isn't their recent feedback or it was already asked about. Reads the item
 * as filed, never text from the browser, and leaves out the footer naming
 * who sent it.
 */
export async function feedbackFollowUps(
  db: Db,
  userId: string,
  input: { listId: string; itemId: string },
  apiKey: string | undefined,
  /** Metered (aiFetch), as it comes from the AI read. */
  fetchImpl: typeof fetch,
  now = Date.now(),
): Promise<FollowUp[]> {
  if (!apiKey) return [];
  const item = recentOwnFeedback(db, userId, input.listId, input.itemId, now);
  if (!item || asked.has(item.id)) return [];
  asked.add(item.id);
  const [text] = splitFooter(item.description ?? "");
  return askFollowUps({ title: item.title, labels: item.labels, text }, apiKey, fetchImpl);
}

/** One line of the sender's text, or an error when it's too long. */
function oneLine(raw: string, max: number): string {
  const text = String(raw).replace(/\s+/g, " ").trim();
  if ([...text].length > max) throw new Error(`follow-up answer is too long (max ${max} characters)`);
  return text;
}

/**
 * Adds the sender's answers to follow-up questions, and anything else they
 * say, to feedback they sent within FOLLOW_UP_MS: a "Follow-up" section above
 * its footer. Once per item, so it can't be used to keep editing it.
 */
export function addFeedbackFollowUp(
  db: Db,
  userId: string,
  input: {
    listId: string;
    itemId: string;
    answers: Array<{ question: string; answer: string }>;
    note?: string;
  },
  source: AuditOrigin,
  now = Date.now(),
): void {
  const item = recentOwnFeedback(db, userId, input.listId, input.itemId, now);
  if (!item) throw new Error("that feedback can't be added to any more");
  const added = db
    .select({ n: count() })
    .from(auditLog)
    .where(and(eq(auditLog.entityId, item.id), eq(auditLog.actor, userId), eq(auditLog.action, "update")))
    .get()?.n;
  if (added) throw new Error("you've already added to that feedback");

  const lines = input.answers.slice(0, MAX_QUESTIONS).flatMap(({ question, answer }) => {
    const q = oneLine(question, QUESTION_MAX);
    // Their own words, so longer than a tapped answer can be.
    const a = oneLine(answer, ANSWER_MAX * 5);
    return q && a ? [`- ${q} — ${a}`] : [];
  });
  const note = (input.note ?? "").trim();
  if ([...note].length > FEEDBACK_MAX) {
    throw new Error(`feedback is too long (max ${FEEDBACK_MAX} characters)`);
  }
  if (!lines.length && !note) throw new Error("follow-up is empty");

  const [body, footer] = splitFooter(item.description ?? "");
  const section = ["**Follow-up**", lines.join("\n"), note].filter(Boolean).join("\n\n");
  const description = `${body}\n\n${section}${footer}`;
  db.transaction((tx) => {
    tx.update(items).set({ description }).where(eq(items.id, item.id)).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: {
        type: "item.updated",
        itemId: item.id,
        title: item.title,
        projectId: item.projectId,
        changes: { description: "edited" },
      },
    });
  });
}

/** The label every crash report carries, besides Feedback. */
export const CRASH_LABEL = "Crash";
/** Crash reports, new or repeats, from one person per hour. */
export const CRASH_REPORTS_PER_HOUR = 10;
/** The line in a crash item's description that names its bug. */
const SIGNATURE_LINE = "Signature: ";
/** A report's id, from the app (a UUID). */
const REPORT_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * A crash of the Mac app, trimmed by the app (apps/mac CrashLog.swift) to
 * what helps fix it: no paths, ids or other threads.
 */
export type CrashReport = {
  /** The app's id for this report, so sending it twice files it once. */
  id: string;
  /** The exception and the first of the app's own frames, which names the bug. */
  signature: string;
  appVersion: string;
  build: string;
  os: string;
  cpu: string;
  exception: { type: string; signal: string | null; subtype: string | null };
  /** The crashing thread's frames, "image  symbol+offset", repeats folded. */
  frames: string[];
  /** How many frames the thread had, when macOS kept only some. */
  totalFrames: number;
};

/** One line of text from the app, safe in a code block: no line breaks,
 * control characters or backticks. */
function crashLine(raw: string, max: number): string {
  const text = [...String(raw).replace(/[\u0000-\u001f\u007f`]/g, " ").replace(/ {3,}/g, "  ").trim()];
  return text.length > max ? `${text.slice(0, max - 1).join("")}…` : text.join("");
}

/**
 * Files a crash of the Mac app in the feedback list: one item per bug. A
 * report whose signature matches an open crash item is added to it as a
 * comment; otherwise, or once that item is closed (fixed, it came back), it's
 * a new item labelled Crash.
 */
export function submitCrashReport(
  db: Db,
  userId: string,
  input: { listId: string; report: CrashReport },
  source: AuditOrigin,
  now = Date.now(),
): { itemId: string; ref: string; repeat: boolean } {
  const list = db.select().from(projects).where(eq(projects.id, input.listId)).get();
  if (!list) throw new Error(`feedback list not found: ${input.listId}`);
  const recent = db
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actor, userId),
        eq(auditLog.projectId, list.id),
        eq(auditLog.action, "create"),
        inArray(auditLog.entityType, ["item", "comment"]),
        gt(auditLog.ts, now - 60 * 60 * 1000),
      ),
    )
    .get()?.n ?? 0;
  if (recent >= CRASH_REPORTS_PER_HOUR) throw new Error("too many crash reports; try again later");

  const r = input.report;
  if (!REPORT_ID.test(r.id)) throw new Error("crash report has no id");
  // Sent before, its answer lost on the way: it's filed already.
  const reportLine = `Report ${r.id}`;
  const sentBefore =
    db
      .select({ id: items.id, number: items.number })
      .from(items)
      .where(and(eq(items.projectId, list.id), sql`instr(${items.description}, ${reportLine}) > 0`))
      .get() ??
    db
      .select({ id: items.id, number: items.number })
      .from(comments)
      .innerJoin(items, eq(items.id, comments.itemId))
      .where(and(eq(items.projectId, list.id), sql`instr(${comments.body}, ${reportLine}) > 0`))
      .get();
  if (sentBefore) return { itemId: sentBefore.id, ref: formatItemRef(list.prefix, sentBefore.number), repeat: true };
  const signature = crashLine(r.signature, 200);
  if (!signature) throw new Error("crash report has no signature");
  const exception = [
    crashLine(r.exception.type, 64),
    r.exception.signal && `(${crashLine(r.exception.signal, 32)})`,
    r.exception.subtype && `· ${crashLine(r.exception.subtype, 200)}`,
  ]
    .filter(Boolean)
    .join(" ");
  const frames = r.frames.slice(0, 80).map((f) => crashLine(f, 300));
  const kept = r.totalFrames > frames.length ? `\n\nThe thread had ${r.totalFrames} frames; macOS kept some of them.` : "";
  const report = [
    `Sidetrack ${crashLine(r.appVersion, 32)} (${crashLine(r.build, 32)}) · ${crashLine(r.os, 64)} · ${crashLine(r.cpu, 32)}`,
    exception,
    `\`\`\`text\n${frames.join("\n")}\n\`\`\`${kept}`,
    reportLine,
  ].join("\n\n");
  const reporter = db
    .select({ username: users.username, name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  const from = [
    `From ${reporter?.username ? `@${reporter.username}` : (reporter?.name ?? "a deleted user")}`,
    typeof source === "object" && "device" in source && "from the Mac app",
  ]
    .filter(Boolean)
    .join(" · ");

  // Open crash items in the list, the one for this bug among them.
  const marker = `${SIGNATURE_LINE}\`${signature}\``;
  const open = db
    .select()
    .from(items)
    .where(
      and(
        eq(items.projectId, list.id),
        isNull(items.parentId),
        isNull(items.completedAt),
        sql`${items.labels} like ${`%"${CRASH_LABEL}"%`}`,
        // Its first line, matched without counting characters, which JS and
        // SQLite count differently (an emoji is 2 to one, 1 to the other).
        sql`instr(${items.description}, ${`${marker}\n`}) = 1`,
      ),
    )
    .get();

  if (open) {
    const id = nanoid(12);
    const body = [...`Again: ${from}\n\n${report}`].slice(0, COMMENT_MAX).join("");
    db.transaction((tx) => {
      tx.insert(comments).values({ id, itemId: open.id, userId, body, createdAt: now }).run();
      recordAudit(tx as unknown as Db, {
        actor: userId,
        source,
        event: {
          type: "comment.created",
          projectId: list.id,
          commentId: id,
          item: { itemId: open.id, title: open.title },
        },
      });
    });
    return { itemId: open.id, ref: formatItemRef(list.prefix, open.number), repeat: true };
  }
  const description = `${marker}\n\n${report}${FOOTER}${from}`;
  const filed = fileItem(
    db,
    list,
    userId,
    { title: `💥 ${titleOf(signature)}`, description, labels: [CRASH_LABEL, FEEDBACK_LABEL] },
    source,
  );
  return { ...filed, repeat: false };
}
