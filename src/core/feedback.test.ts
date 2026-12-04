import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listComments } from "./comments";
import {
  addFeedbackFollowUp,
  CRASH_REPORTS_PER_HOUR,
  type CrashReport,
  FOLLOW_UP_MS,
  feedbackFollowUps,
  submitCrashReport,
  submitFeedback,
} from "./feedback";
import { completeItem, getItem } from "./items";
import { listLabels } from "./labels";
import { createProject } from "./projects";
import { auditLog, items } from "./schema";
import { createTestDb, createTestUser } from "./test-helpers";

describe("submitFeedback", () => {
  it("files a non-member's feedback in the list, as them, with only safe links", () => {
    const { db } = createTestDb();
    const owner = createTestUser(db);
    const jane = createTestUser(db, { username: "jane" });
    const list = createProject(db, owner, { name: "Sidetrack feedback" }, "web");
    const release = "2f567ea5b36b244fba4924ec1d61a51f277a42c2";

    const { itemId, ref } = submitFeedback(
      db,
      jane,
      {
        listId: list.id,
        kind: "bug",
        message: "\n  Can't drag items on iPad\nThe page scrolls instead.",
        page: "/?p=abc",
        release,
        replayUrl: "https://us.posthog.com/project/phc_x/replay/s1?t=5",
        personUrl: "javascript:alert(1)",
      },
      "web",
    );

    expect(ref).toBe(`${list.prefix}-1`);
    const item = getItem(db, owner, itemId);
    expect(item?.title).toBe("Can't drag items on iPad");
    expect(item?.labels).toEqual(["Bug", "Feedback"]);
    expect(item?.description).toBe(
      "Can't drag items on iPad\nThe page scrolls instead.\n\n---\n" +
        `From @jane · on \`/?p=abc\` · build [2f567ea](https://github.com/fredrivett/sidetrack/commit/${release})\n` +
        "PostHog: [replay](https://us.posthog.com/project/phc_x/replay/s1?t=5)",
    );
    expect(listLabels(db, owner, list.id).map((l) => [l.name, l.emoji])).toEqual(
      expect.arrayContaining([["Bug", "🐛"], ["Feedback", "📣"]]),
    );
    // Jane doesn't join the list, and the history says she added it.
    expect(getItem(db, jane, itemId)).toBeUndefined();
    const audit = db.select().from(auditLog).where(eq(auditLog.entityId, itemId)).all();
    expect(audit.map((a) => [a.actor, a.action])).toEqual([[jane, "create"]]);
  });

  it("labels an admin's render report as one, so they can be found apart from feedback", () => {
    const { db } = createTestDb();
    const owner = createTestUser(db);
    const list = createProject(db, owner, { name: "Sidetrack feedback" }, "web");
    const { itemId } = submitFeedback(
      db,
      owner,
      { listId: list.id, kind: "render-report", message: "/board: 18 of 20 key presses slow, median 168 ms" },
      "web",
    );
    expect(getItem(db, owner, itemId)?.labels).toEqual(["Render report", "Feedback"]);
    expect(listLabels(db, owner, list.id).find((l) => l.name === "Render report")?.emoji).toBe("🔍");
  });

  it("files a thumbs up or down on the greeting, tagged with its area, with what it said", () => {
    const { db } = createTestDb();
    const owner = createTestUser(db);
    const jane = createTestUser(db, { username: "jane" });
    const list = createProject(db, owner, { name: "Feedback" }, "web");
    const greeting = "Good morning, Jane.\n\nCall the bank slipped past Monday.";

    const up = submitFeedback(
      db,
      jane,
      { listId: list.id, kind: "other", message: "", about: { area: "greeting", rating: "up", context: greeting } },
      "web",
    );
    const item = getItem(db, owner, up.itemId);
    expect(item?.title).toBe("👍 Agenda greeting");
    expect(item?.labels).toEqual(["Other", "Feedback", "Agenda greeting"]);
    expect(item?.description).toBe(
      "> Good morning, Jane. Call the bank slipped past Monday.\n\n---\nFrom @jane",
    );

    const down = submitFeedback(
      db,
      jane,
      {
        listId: list.id,
        kind: "other",
        message: "It named a list I'd left",
        about: { area: "greeting", rating: "down", context: "x".repeat(5000) },
      },
      "web",
    );
    const said = getItem(db, owner, down.itemId);
    expect(said?.title).toBe("👎 Agenda greeting: It named a list I'd left");
    expect(said?.description?.split("\n\n")[1]).toBe(`> ${"x".repeat(1000)}`);

    // Only areas and ratings the app knows.
    const bad = (about: object) => () =>
      submitFeedback(db, jane, { listId: list.id, kind: "other", message: "hi", about: about as never }, "web");
    expect(bad({ area: "Anything I like", rating: "up", context: "" })).toThrow(/area/);
    expect(bad({ area: "toString", rating: "up", context: "" })).toThrow(/area/);
    expect(bad({ area: "greeting", rating: "meh", context: "" })).toThrow(/rating/);
    expect(bad({ area: "greeting", rating: "up", context: { x: 1 } })).toThrow(/rating/);
    // And a message still needed without one.
    expect(() => submitFeedback(db, jane, { listId: list.id, kind: "bug", message: " " }, "web")).toThrow(/empty/);
  });

  it("takes five an hour from one person", () => {
    const { db } = createTestDb();
    const owner = createTestUser(db);
    const jane = createTestUser(db);
    const sam = createTestUser(db);
    const list = createProject(db, owner, { name: "Feedback" }, "web");
    const send = (userId: string) =>
      submitFeedback(db, userId, { listId: list.id, kind: "idea", message: "More colours" }, "web");

    for (let i = 0; i < 5; i++) send(jane);
    expect(() => send(jane)).toThrow(/too much feedback/);
    expect(send(sam).ref).toBe(`${list.prefix}-6`);
    expect(db.select().from(items).where(eq(items.projectId, list.id)).all()).toHaveLength(6);
  });
});

describe("feedback follow-ups", () => {
  function setup() {
    const { db } = createTestDb();
    const owner = createTestUser(db);
    const jane = createTestUser(db, { username: "jane" });
    const list = createProject(db, owner, { name: "Feedback" }, "web");
    const { itemId } = submitFeedback(
      db,
      jane,
      { listId: list.id, kind: "bug", message: "drag and drop is broken", page: "/" },
      "web",
    );
    return { db, owner, jane, list, itemId };
  }

  it("asks Claude about what was filed, without who sent it, once per item", async () => {
    const { db, jane, list, itemId } = setup();
    const bodies: string[] = [];
    const impl = (async (_: string, init: RequestInit) => {
      bodies.push(String(init.body));
      const questions = [
        { question: "What were you dragging?", answers: ["An item", "A list", "An item"] },
        { question: "Where?", answers: ["Only one"] },
        { question: "See https://evil.example", answers: ["Yes", "No"] },
      ];
      return new Response(
        JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ missing: "what they dragged", questions }) }] }),
      );
    }) as unknown as typeof fetch;

    const asked = await feedbackFollowUps(db, jane, { listId: list.id, itemId }, "k", impl);
    // Repeated answers merge; a question with one answer, or a link, is dropped.
    expect(asked).toEqual([{ question: "What were you dragging?", answers: ["An item", "A list"] }]);
    expect(bodies[0]).toContain("drag and drop is broken");
    expect(bodies[0]).not.toContain("@jane");
    expect(await feedbackFollowUps(db, jane, { listId: list.id, itemId }, "k", impl)).toEqual([]);
    expect(bodies).toHaveLength(1);
  });

  it("asks nothing for someone else's feedback, or without a key", async () => {
    const { db, owner, list, itemId } = setup();
    const impl = (async () => {
      throw new Error("should not be called");
    }) as unknown as typeof fetch;
    expect(await feedbackFollowUps(db, owner, { listId: list.id, itemId }, "k", impl)).toEqual([]);
    expect(await feedbackFollowUps(db, owner, { listId: list.id, itemId }, undefined, impl)).toEqual([]);
  });

  it("adds the sender's answers above the footer, once, audited as theirs", () => {
    const { db, owner, jane, list, itemId } = setup();
    addFeedbackFollowUp(
      db,
      jane,
      {
        listId: list.id,
        itemId,
        answers: [
          { question: "What were you dragging?", answer: "A sub-item" },
          { question: "What happened?", answer: "  " },
        ],
        note: "On iPad",
      },
      "web",
    );
    expect(getItem(db, owner, itemId)?.description).toBe(
      "drag and drop is broken\n\n**Follow-up**\n\n- What were you dragging? — A sub-item\n\nOn iPad" +
        "\n\n---\nFrom @jane · on `/`",
    );
    const audit = db.select().from(auditLog).where(eq(auditLog.entityId, itemId)).all();
    expect(audit.map((a) => [a.actor, a.action])).toEqual([
      [jane, "create"],
      [jane, "update"],
    ]);
    // Once only, so it can't be used to keep rewriting the item.
    expect(() =>
      addFeedbackFollowUp(db, jane, { listId: list.id, itemId, answers: [], note: "More" }, "web"),
    ).toThrow(/already/);
  });

  it("refuses anyone else, an empty follow-up, and a late one", () => {
    const { db, owner, jane, list, itemId } = setup();
    const add = (userId: string, note: string, now?: number) => () =>
      addFeedbackFollowUp(db, userId, { listId: list.id, itemId, answers: [], note }, "web", now);
    expect(add(owner, "Hi")).toThrow(/can't be added/);
    expect(add(jane, " ")).toThrow(/empty/);
    const createdAt = getItem(db, owner, itemId)?.createdAt ?? 0;
    expect(add(jane, "Late", createdAt + FOLLOW_UP_MS + 1000)).toThrow(/can't be added/);
    expect(add(jane, "Just in time", createdAt + FOLLOW_UP_MS - 1000)).not.toThrow();
  });
});

describe("submitCrashReport", () => {
  const mac = { source: "mac" as const, device: { id: "dev1", name: "Fred's MacBook" } };
  /** What the Mac app sends for the crash fixed in #560, trimmed as it trims it. */
  const report: CrashReport = {
    id: "8E5B0C4A-1D2F-4E3A-9B7C-6D5E4F3A2B1C",
    signature: "EXC_BAD_ACCESS · BoardWindow.placeTrafficLights()",
    appVersion: "0.1.0",
    build: "1",
    os: "macOS 26.6.2 (25G83)",
    cpu: "ARM-64",
    exception: { type: "EXC_BAD_ACCESS", signal: "SIGSEGV", subtype: "KERN_PROTECTION_FAILURE at 0x000000016cd1bfd8" },
    frames: [
      "CoreFoundation  CFXNotificationRegistrarFind+68",
      "AppKit  -[NSView setFrameOrigin:]+616",
      "Sidetrack  BoardWindow.placeTrafficLights()+816",
      "… the 13 frames above, 4 more times",
      "Sidetrack  main+88",
    ],
    totalFrames: 30495,
  };

  function setup() {
    const { db } = createTestDb();
    const owner = createTestUser(db);
    const fred = createTestUser(db, { username: "fred" });
    const list = createProject(db, owner, { name: "Sidetrack feedback" }, "web");
    return { db, owner, fred, list };
  }

  it("files a new crash as an item labelled Crash, with the trimmed report", () => {
    const { db, owner, fred, list } = setup();
    const filed = submitCrashReport(db, fred, { listId: list.id, report }, mac);
    expect(filed.repeat).toBe(false);
    const item = getItem(db, owner, filed.itemId);
    expect(item?.title).toBe("💥 EXC_BAD_ACCESS · BoardWindow.placeTrafficLights()");
    expect(item?.labels).toEqual(["Crash", "Feedback"]);
    expect(item?.description).toBe(
      "Signature: `EXC_BAD_ACCESS · BoardWindow.placeTrafficLights()`\n\n" +
        "Sidetrack 0.1.0 (1) · macOS 26.6.2 (25G83) · ARM-64\n\n" +
        "EXC_BAD_ACCESS (SIGSEGV) · KERN_PROTECTION_FAILURE at 0x000000016cd1bfd8\n\n" +
        "```text\n" +
        report.frames.join("\n") +
        "\n```\n\nThe thread had 30495 frames; macOS kept some of them.\n\n" +
        `Report ${report.id}\n\n---\nFrom @fred · from the Mac app`,
    );
    expect(listLabels(db, owner, list.id).find((l) => l.name === "Crash")?.emoji).toBe("💥");
    const audit = db.select().from(auditLog).where(eq(auditLog.entityId, filed.itemId)).all();
    expect(audit.map((a) => [a.actor, a.action, a.source, a.deviceName])).toEqual([
      [fred, "create", "mac", "Fred's MacBook"],
    ]);
  });

  it("adds the same crash to its open item as a comment, one item per bug", () => {
    const { db, owner, fred, list } = setup();
    const first = submitCrashReport(db, fred, { listId: list.id, report }, mac);
    // Another build, same bug.
    const again = submitCrashReport(db, fred, { listId: list.id, report: { ...report, id: "second-report-0002", build: "2" } }, mac);
    expect(again).toEqual({ ...first, repeat: true });
    expect(db.select().from(items).where(eq(items.projectId, list.id)).all()).toHaveLength(1);
    const [comment] = listComments(db, owner, first.itemId);
    expect(comment.userId).toBe(fred);
    expect(comment.body).toMatch(/^Again: From @fred · from the Mac app\n\nSidetrack 0\.1\.0 \(2\)/);
    const audit = db.select().from(auditLog).where(eq(auditLog.entityId, comment.id)).all();
    expect(audit.map((a) => [a.actor, a.action, a.entityType, a.source])).toEqual([[fred, "create", "comment", "mac"]]);
    // A different bug is its own item.
    const other = submitCrashReport(
      db,
      fred,
      { listId: list.id, report: { ...report, id: "third-report-0003", signature: "EXC_CRASH · main" } },
      mac,
    );
    expect(other.repeat).toBe(false);
    expect(other.itemId).not.toBe(first.itemId);
  });

  it("finds the open item for a signature with characters outside the BMP", () => {
    const { db, fred, list } = setup();
    const odd = { ...report, signature: "EXC_BAD_ACCESS · 💥 closure in 𝒻()" };
    const first = submitCrashReport(db, fred, { listId: list.id, report: odd }, mac);
    const again = submitCrashReport(db, fred, { listId: list.id, report: { ...odd, id: "emoji-again-02" } }, mac);
    expect(again).toEqual({ ...first, repeat: true });
  });

  it("files a new item when the bug's item was closed, since it came back", () => {
    const { db, owner, fred, list } = setup();
    const first = submitCrashReport(db, fred, { listId: list.id, report }, mac);
    completeItem(db, owner, first.itemId, "web");
    const again = submitCrashReport(db, fred, { listId: list.id, report: { ...report, id: "after-fix-0002" } }, mac);
    expect(again.repeat).toBe(false);
    expect(again.itemId).not.toBe(first.itemId);
  });

  it("keeps the report to one line per frame, whatever the app sends", () => {
    const { db, owner, fred, list } = setup();
    const sneaky = { ...report, signature: "EXC\n```\n# Heading", frames: ["a\n```\nb"] };
    const { itemId } = submitCrashReport(db, fred, { listId: list.id, report: sneaky }, mac);
    const description = getItem(db, owner, itemId)?.description ?? "";
    expect(description.split("\n")[0]).toBe("Signature: `EXC  # Heading`");
    expect(description).toContain("```text\na  b\n```");
  });

  it("takes only so many reports an hour from one person", () => {
    const { db, fred, list } = setup();
    const sam = createTestUser(db, { username: "sam" });
    // A new bug, then repeats of it as comments: both count.
    submitCrashReport(db, fred, { listId: list.id, report }, mac);
    for (let i = 1; i < CRASH_REPORTS_PER_HOUR; i++) {
      expect(submitCrashReport(db, fred, { listId: list.id, report: { ...report, id: `repeat-000${i}` } }, mac).repeat).toBe(true);
    }
    expect(() =>
      submitCrashReport(db, fred, { listId: list.id, report: { ...report, id: "one-too-many" } }, mac),
    ).toThrow(/too many crash reports/);
    // Someone else isn't held up, and Fred's feedback form isn't either.
    expect(
      submitFeedback(db, fred, { listId: list.id, kind: "bug", message: "It crashed when I resized" }, "web").ref,
    ).toBeTruthy();
    expect(submitCrashReport(db, sam, { listId: list.id, report: { ...report, id: "sams-report-01" } }, mac).repeat).toBe(true);
  });

  it("doesn't count crash reports against the feedback form's limit", () => {
    const { db, fred, list } = setup();
    for (let i = 0; i < 6; i++) {
      submitCrashReport(db, fred, { listId: list.id, report: { ...report, id: `bug-report-${i}`, signature: `bug ${i}` } }, mac);
    }
    expect(submitFeedback(db, fred, { listId: list.id, kind: "bug", message: "It keeps crashing" }, "web").ref).toBeTruthy();
  });

  it("files a report sent twice once, its first answer lost on the way", () => {
    const { db, owner, fred, list } = setup();
    const first = submitCrashReport(db, fred, { listId: list.id, report }, mac);
    const again = { ...report, id: "second-report-0002" };
    submitCrashReport(db, fred, { listId: list.id, report: again }, mac);
    expect(submitCrashReport(db, fred, { listId: list.id, report }, mac)).toEqual({ ...first, repeat: true });
    expect(submitCrashReport(db, fred, { listId: list.id, report: again }, mac).itemId).toBe(first.itemId);
    expect(db.select().from(items).where(eq(items.projectId, list.id)).all()).toHaveLength(1);
    expect(listComments(db, owner, first.itemId)).toHaveLength(1);
  });
});
