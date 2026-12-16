"use client";

import type { DayPart } from "@/lib/dayParts";
import { History } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { Greeting } from "@/core/agendaGreeting";
import type { AuditEntryWithActor } from "@/core/audit";
import type { SeenWrapUp } from "@/core/dayWrapUps";
import type { FeedComment } from "@/core/comments";
import type { Part } from "@/core/describe";
import type { AssigneeView } from "@/core/members";
import type { AgentSession, AuditAction, Label } from "@/core/schema";
import type { BoardItem } from "@/core/boardItems";
import { type AgendaSaves, AgendaSavesContext } from "@/components/agenda-saves";
import { helloNow } from "@/components/AgendaGreeting";
import { RowMenus } from "@/components/RowMenu";
import { AgendaView } from "@/components/AgendaView";
import { StartableAgentsProvider } from "@/components/agent-sessions";
import { AuditDialog } from "@/components/AuditDialog";
import { BoardHeader, BoardRail, ColumnCard } from "@/components/BoardLayout";
import { type CheckIn, CheckInsView, type MyDay } from "@/components/CheckInsView";
import { repeatLabel, repeatOf } from "@/lib/repeat";
import { cn } from "@/lib/utils";
import { type HistoryData, type HistoryDay, listsIn, RewindView, rewindDay, rewindEnd } from "@/components/RewindView";
import { FilterMenu } from "@/components/FilterMenu";
import { type ItemSaves, ItemSavesContext } from "@/components/item-saves";
import { BoardDrag } from "@/components/BoardDrag";
import { DraggableItemList, moveItem } from "@/components/ItemList";
import { LabelsContext } from "@/components/Labels";
import { ProjectIcon } from "@/components/ProjectIcon";
import { SpaceTray } from "@/components/SpaceTray";
import { buttonVariants } from "@/components/ui/button";
import { useCollapsedItems } from "@/components/use-collapsed-items";
import { useToday } from "@/components/use-day-start";
import {
  applyItemChange,
  type ItemChanges,
  ItemChangesContext,
  openUnder,
} from "@/components/use-optimistic-items";
import { UserMenu } from "@/components/UserMenu";
import { type ViewTab, ViewTabs } from "@/components/ViewTabs";
import { activeFilterCount, type ItemFilters, matchesFilters, NO_FILTERS, shownInGroups } from "@/lib/filters";
import { nestItems } from "@/lib/itemTree";
import { countHistory } from "@/lib/history";
import { useStory } from "./use-story";
import { addDays, dayOf, localDate, startOfDay, startOfWeek, weekday, weekSpan } from "@/lib/time";

// The landing page's board: the app's own Brief, Board, Check-ins, Done,
// Activity and account menu, on made-up lists kept in this component's state. It opens on
// the Brief, whose greeting is written here from the lists (previewGreeting),
// so it keeps up as they change. Ticking, assigning, due dates, dragging and
// folding checklists and sections all work, through local versions of the
// board's saves (ItemChangesContext, ItemSavesContext, AgendaSavesContext),
// and Activity logs them under a made-up history (demoLog); nothing is sent
// anywhere, and a reload starts it over. What needs an account, such as an
// item's dialog (which loads from the server) or settings, asks the visitor
// to sign up instead, in a toast.

const noop = () => {};

const person = (userId: string, name: string, image: string | null = null): AssigneeView => ({
  userId,
  username: userId,
  displayUsername: userId,
  name,
  email: null,
  image,
  isOwner: userId === VIEWER,
  canEdit: true,
});

const VIEWER = "fredrivett";
const FRED = person(VIEWER, "Fred Rivett", "https://github.com/fredrivett.png?size=96");
const SAM = person("sam", "Sam");
const JO = person("jo", "Jo");

type PreviewList = {
  id: string;
  name: string;
  prefix: string;
  icon: string;
  assignees: AssigneeView[];
};

// Each list's labels with their emoji, which the rows read from LabelsContext.
const LABELS: Record<string, Label[]> = Object.fromEntries(
  Object.entries({
    lch: { Marketing: "✍️", Bug: "🐛", Infra: "⚙️" },
    cho: { Garden: "🌱", Cleaning: "🧽" },
    fix: { Heating: "🔥", Plumbing: "💧", Roof: "🏠" },
  }).map(([projectId, byName]) => [
    projectId,
    Object.entries(byName).map(([name, emoji]) => ({
      id: `${projectId}-${name}`,
      projectId,
      name,
      emoji,
      emojiChosen: true,
      archivedAt: null,
    })),
  ]),
);

const PERSONAL: PreviewList[] = [
  { id: "lch", name: "Launch", prefix: "LCH", icon: "🚀", assignees: [FRED] },
];
const HOME: PreviewList[] = [
  { id: "cho", name: "Chores", prefix: "CHO", icon: "🧺", assignees: [FRED, SAM, JO] },
  { id: "fix", name: "Fixes", prefix: "FIX", icon: "🔧", assignees: [FRED, SAM, JO] },
];

/**
 * The lists' items and agents, dated from the server's `today` and `now` so
 * the server render and the browser's agree.
 */
function demo(today: string, now: number) {
  const items: BoardItem[] = [];
  const add = (
    projectId: string,
    number: number,
    title: string,
    extra: Partial<BoardItem> = {},
  ) => {
    const it: BoardItem = {
      id: `${projectId}-${number}`,
      projectId,
      title,
      description: null,
      labels: [],
      assigneeIds: [],
      createdBy: null,
      parentId: null,
      position: String(items.length).padStart(3, "0"),
      collapsed: false,
      number,
      dueDate: null,
      dueFrom: null,
      repeatEvery: null,
      repeatUnit: null,
      repeatOn: null,
      repeatDay: null,
      smartRule: null,
      smartLead: null,
      somedayAt: null,
      cancelled: false,
      cancelReason: null,
      replacedById: null,
      completedAt: null,
      createdAt: now,
      prLinks: [],
      commentCount: 0,
      agentSessions: [],
      followed: false,
      source: null,
      attachments: [],
      ...extra,
    };
    items.push(it);
    return it.id;
  };
  const hoursAgo = (h: number) => now - h * 3_600_000;
  // `days` days ago, at `hour` o'clock: when the lists' older work was added
  // and done, for Rewind. Only Rewind reads these, after a click, so the
  // browser's clock placing them can't split the server's render from its.
  const daysAgo = (days: number, hour: number) =>
    localDate(addDays(today, -days)).getTime() + hour * 3_600_000;
  const thisWeek = weekSpan(today, 0, "week");

  // Today's one thing, and one already done today.
  add("lch", 7, "Write the launch post", {
    createdAt: daysAgo(9, 10),
    labels: ["Marketing"],
    assigneeIds: [VIEWER],
    dueDate: today,
  });
  // A launch blocker, also today's, which Amp is on and fixes in the story:
  // high on the Brief and the board, where the visitor sees it happen.
  add("lch", 12, "Fix signup email going to spam", {
    createdAt: daysAgo(2, 9),
    labels: ["Bug", "Infra"],
    assigneeIds: [VIEWER],
    dueDate: today,
  });
  // Tomorrow's, which wants a head start today.
  add("lch", 13, "Email the waitlist", {
    createdAt: daysAgo(3, 16),
    labels: ["Marketing"],
    assigneeIds: [VIEWER],
    dueDate: addDays(today, 1),
  });
  add("lch", 11, "Set up a waitlist", {
    createdAt: daysAgo(6, 9.5),
    labels: ["Infra"],
    assigneeIds: [VIEWER],
    dueDate: today,
    completedAt: hoursAgo(1),
  });
  const demoVideo = add("lch", 9, "Record the demo video", {
    createdAt: daysAgo(4, 11),
    labels: ["Marketing"],
    assigneeIds: [VIEWER],
    dueDate: addDays(today, 3),
  });
  add("lch", 10, "Write the script", {
    parentId: demoVideo,
    createdAt: daysAgo(4, 11),
    completedAt: hoursAgo(20),
  });
  add("lch", 15, "Record the screen", { parentId: demoVideo, createdAt: daysAgo(4, 11) });
  add("lch", 16, "Edit and add captions", { parentId: demoVideo, createdAt: daysAgo(4, 11) });
  add("lch", 14, "Submit to Product Hunt", { labels: ["Marketing"], createdAt: daysAgo(5, 14), ...thisWeek });

  add("cho", 3, "Water the plants", {
    createdAt: daysAgo(13, 9),
    assigneeIds: ["jo"],
    labels: ["Garden"],
    dueDate: today,
    repeatEvery: 1,
    repeatUnit: "week",
    completedAt: hoursAgo(3),
  });
  add("cho", 5, "Take the bins out", {
    createdAt: daysAgo(13, 9),
    assigneeIds: ["sam"],
    dueDate: addDays(today, 1),
    repeatEvery: 1,
    repeatUnit: "week",
  });
  add("cho", 7, "Deep clean the oven", {
    createdAt: daysAgo(7, 19),
    assigneeIds: [VIEWER, "sam"],
    labels: ["Cleaning"],
  });
  add("cho", 2, "Descale the coffee machine", {
    createdAt: daysAgo(13, 9),
    assigneeIds: [VIEWER],
    labels: ["Cleaning"],
    repeatEvery: 1,
    repeatUnit: "month",
    completedAt: hoursAgo(2),
  });

  add("fix", 4, "Book the boiler service", {
    createdAt: daysAgo(8, 8.5),
    assigneeIds: [VIEWER],
    labels: ["Heating"],
    dueDate: addDays(today, -2),
  });
  // Folded, to leave room for the roof's checklist below. Sam's doing it at
  // the weekend, as he says in its comment, which puts it in his week.
  const tap = add("fix", 6, "Fix the dripping tap", {
    createdAt: daysAgo(3, 20),
    assigneeIds: ["sam"],
    labels: ["Plumbing"],
    ...weekSpan(today, 0, "weekend"),
    collapsed: true,
  });
  add("fix", 8, "Buy washers", { parentId: tap, createdAt: daysAgo(3, 20), completedAt: hoursAgo(26) });
  add("fix", 9, "Turn the water off", { parentId: tap, createdAt: daysAgo(3, 20) });
  add("fix", 10, "Swap the washer", { parentId: tap, createdAt: daysAgo(3, 20) });
  // A person and an agent on one item, its sub-items split between them.
  const roof = add("fix", 11, "Get three quotes for the roof", {
    createdAt: hoursAgo(30),
    assigneeIds: [VIEWER],
    labels: ["Roof"],
  });
  add("fix", 12, "Email the roofers", { parentId: roof, createdAt: hoursAgo(30) });
  add("fix", 13, "Check the loft for the leak", { parentId: roof, assigneeIds: [VIEWER], createdAt: hoursAgo(30) });
  add("fix", 14, "Pick a roofer", { parentId: roof, assigneeIds: [VIEWER, "sam"], createdAt: hoursAgo(30) });

  // The last fortnight's work, finished before today, which only Rewind
  // shows (the Brief and Board show today's done items, as on the board):
  // the launch from its name to its landing page, and the house's jobs.
  const done = (days: number, hour: number, extra: Partial<BoardItem>) => ({
    completedAt: daysAgo(days, hour),
    ...extra,
  });
  add("lch", 1, "Pick a name for the launch", done(10, 10.25, { createdAt: daysAgo(13, 21), assigneeIds: [VIEWER] }));
  add("lch", 2, "Buy the domain", done(10, 11.75, { createdAt: daysAgo(13, 21), labels: ["Infra"], assigneeIds: [VIEWER] }));
  const landing = add("lch", 3, "Design the landing page", done(7, 16.5, {
    createdAt: daysAgo(12, 9),
    labels: ["Marketing"],
    assigneeIds: [VIEWER],
  }));
  add("lch", 4, "Sketch the hero section", done(9, 14, { parentId: landing, createdAt: daysAgo(12, 9) }));
  add("lch", 5, "Pick fonts and colours", done(8, 11.33, { parentId: landing, createdAt: daysAgo(12, 9) }));
  add("lch", 18, "Get feedback from Sam", done(7, 15, { parentId: landing, createdAt: daysAgo(8, 17) }));
  add("lch", 8, "Set up analytics", done(6, 10.08, { createdAt: daysAgo(10, 15), labels: ["Infra"], assigneeIds: [VIEWER] }));
  add("lch", 6, "Write the FAQ", done(5, 15.16, { createdAt: daysAgo(11, 12), labels: ["Marketing"], assigneeIds: [VIEWER] }));
  add("lch", 17, "Ask five friends to try the beta", done(3, 18.33, {
    createdAt: daysAgo(6, 9),
    labels: ["Marketing"],
    assigneeIds: [VIEWER],
  }));
  add("lch", 19, "Fix the broken pricing link", done(2, 11, {
    createdAt: daysAgo(2, 9.5),
    labels: ["Bug"],
    assigneeIds: [VIEWER],
  }));
  add("lch", 20, "Draft the launch thread", done(1, 21.5, {
    createdAt: daysAgo(4, 11),
    labels: ["Marketing"],
    assigneeIds: [VIEWER],
  }));

  add("cho", 1, "Clear out the gutters", done(9, 10.5, { createdAt: daysAgo(13, 9), labels: ["Garden"], assigneeIds: ["sam"] }));
  add("cho", 4, "Defrost the freezer", done(8, 19, { createdAt: daysAgo(11, 20), labels: ["Cleaning"], assigneeIds: ["jo"] }));
  add("cho", 6, "Take the old sofa to the tip", done(7, 8.5, { createdAt: daysAgo(9, 18), assigneeIds: [VIEWER, "sam"] }));
  add("cho", 8, "Mow the lawn", done(4, 13, { createdAt: daysAgo(6, 8), labels: ["Garden"], assigneeIds: ["jo"] }));
  add("cho", 9, "Wash the windows", done(2, 15.75, { createdAt: daysAgo(5, 10), labels: ["Cleaning"], assigneeIds: [VIEWER, "jo"] }));
  // Added this week and not done yet, so it's on the board and in Rewind's Added.
  add("cho", 10, "Plant the spring bulbs", { createdAt: daysAgo(3, 12), labels: ["Garden"], assigneeIds: ["jo"] });

  add("fix", 1, "Bleed the radiators", done(10, 9.5, { createdAt: daysAgo(12, 22), labels: ["Heating"], assigneeIds: [VIEWER] }));
  add("fix", 2, "Reset the tripped fuse", done(9, 8.66, { createdAt: daysAgo(9, 8), assigneeIds: ["sam"] }));
  add("fix", 3, "Unblock the bathroom sink", done(6, 20.25, { createdAt: daysAgo(8, 7.5), labels: ["Plumbing"], assigneeIds: ["sam"] }));
  add("fix", 5, "Replace the hallway bulb", done(5, 19.16, { createdAt: daysAgo(7, 18), assigneeIds: [VIEWER] }));
  add("fix", 7, "Oil the squeaky gate", done(4, 18, { createdAt: daysAgo(4, 17.5), assigneeIds: ["sam"] }));
  add("fix", 15, "Reseal around the bath", done(1, 17, { createdAt: daysAgo(6, 21), labels: ["Plumbing"], assigneeIds: [VIEWER] }));

  // One agent working now, one gone quiet (idle after 15 minutes), and one
  // on the house's roof, both on the item and on its own sub-item.
  const sessions = [
    agentSession("lch-12", "Amp", now - 60_000),
    agentSession("lch-14", "Claude", hoursAgo(2)),
    agentSession("fix-11", "Claude", now - 4 * 60_000),
    // Its report, as the card below the board shows it (welcome/page.tsx).
    agentSession(
      "fix-12",
      "Claude",
      now - 4 * 60_000,
      "Two of the three roofers have quoted. Chasing the third, then I'll compare them on the item.",
    ),
  ];
  return { items: items.map((i) => ({ ...i, agentSessions: sessions.filter((s) => s.itemId === i.id) })) };
}

/** A run of an Activity row; an item's carries its id, to strike it once done. */
type LogPart = Part & { itemId?: string };

/** An Activity row, without the actor's name and face, which come from PEOPLE. */
type LogEntry = {
  id: string;
  ts: number;
  actor: string;
  /** The agent that made it, on the actor's behalf. */
  agent: string | null;
  action: AuditAction;
  projectId: string;
  parts: LogPart[];
};

const said = (text: string): LogPart => ({ text });
const named = (item: Pick<BoardItem, "id" | "title">): LogPart => ({
  text: item.title,
  em: "item",
  quote: true,
  itemId: item.id,
});
const who = (name: string): LogPart => ({ text: name, em: "person" });
const due = (dueDate: string): LogPart => ({ text: dueDate, due: { dueDate, dueFrom: null } });

/**
 * What happened on the lists before the visitor arrived, newest first, as
 * Activity would show it, and the comments on their items.
 */
function demoLog(items: BoardItem[], today: string, now: number) {
  const it = (id: string) => items.find((i) => i.id === id) as BoardItem;
  const ago = (minutes: number) => now - minutes * 60_000;
  const entry = (
    minutes: number,
    actor: string,
    action: AuditAction,
    id: string,
    parts: LogPart[],
    agent: string | null = null,
  ): LogEntry => ({
    id: `demo-${minutes}-${id}`,
    ts: ago(minutes),
    actor,
    agent,
    action,
    projectId: it(id).projectId,
    parts,
  });
  const log: LogEntry[] = [
    entry(1, VIEWER, "start", "lch-12", [said("started work on "), named(it("lch-12"))], "Amp"),
    entry(4, VIEWER, "report", "fix-12", [
      said("reported on "),
      named(it("fix-12")),
      said(": two of the three roofers have quoted"),
    ], "Claude"),
    entry(10, VIEWER, "create", "fix-11", [said("commented on "), named(it("fix-11"))], "Claude"),
    entry(60, VIEWER, "complete", "lch-11", [said("completed "), named(it("lch-11"))]),
    entry(90, VIEWER, "start", "fix-11", [said("started work on "), named(it("fix-11"))], "Claude"),
    entry(120, VIEWER, "complete", "cho-2", [said("completed "), named(it("cho-2"))]),
    entry(121, VIEWER, "start", "lch-14", [said("started work on "), named(it("lch-14"))], "Claude"),
    entry(180, "jo", "complete", "cho-3", [said("completed "), named(it("cho-3"))]),
    entry(20 * 60, VIEWER, "complete", "lch-10", [said("completed "), named(it("lch-10"))]),
    entry(22 * 60, VIEWER, "update", "fix-4", [
      said("updated "),
      named(it("fix-4")),
      said(": due "),
      due(addDays(today, -2)),
    ]),
    entry(26 * 60, "sam", "complete", "fix-8", [said("completed "), named(it("fix-8"))]),
    entry(30 * 60, VIEWER, "create", "fix-11", [
      said("added task "),
      named(it("fix-11")),
      said(", assigned to "),
      who(FRED.name ?? ""),
    ]),
  ];
  const comment = (
    minutes: number,
    author: AssigneeView,
    id: string,
    body: string,
    agentName: string | null = null,
  ): FeedComment => {
    const { title, number, projectId, completedAt } = it(id);
    return {
      id: `comment-${id}-${minutes}`,
      itemId: id,
      userId: author.userId,
      agentKeyId: agentName?.toLowerCase() ?? null,
      agentName,
      body,
      createdAt: ago(minutes),
      editedAt: null,
      author,
      item: { id, title, number, projectId, completedAt },
    };
  };
  const comments = [
    comment(
      10,
      FRED,
      "fix-11",
      "Two quotes in so far: £4,200 from Hadley & Sons and £4,850 from TopRoof. Chasing the third, then I'll compare all three here.",
      "Claude",
    ),
    comment(170, JO, "cho-3", "The fern by the window was bone dry. Might be worth moving it out of the sun."),
    comment(25 * 60, SAM, "fix-6", "Got the washers. I'll do it on Saturday once the water's off."),
  ];
  return { log, comments };
}

/** The viewer's agents, which the assignee pickers offer to start. */
const AGENTS = [
  { agentId: "amp", name: "Amp", reachable: true },
  { agentId: "claude", name: "Claude", reachable: true },
];
const ALL_LISTS = [...PERSONAL, ...HOME].map((l) => l.id);
// The lists as the Brief, Rewind and Activity read them; Home's are in its Space.
const LISTS = [...PERSONAL, ...HOME].map((l) => ({
  spaceId: HOME.includes(l) ? "home" : null,
  id: l.id,
  name: l.name,
  icon: l.icon,
  homepageUrl: null,
  prefix: l.prefix,
  refPrefix: l.prefix,
}));
const assigneesByProject = Object.fromEntries([...PERSONAL, ...HOME].map((l) => [l.id, l.assignees]));
// The Filter menu's choices: everyone and every label on the lists.
const PEOPLE = [FRED, JO, SAM];
const LABEL_CHOICES = Object.values(LABELS)
  .flat()
  .sort((a, b) => a.name.localeCompare(b.name));

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * The Brief's greeting for the sample lists as they stand now, as the
 * built-in templates would put it: what's on today, what slipped, what's
 * tomorrow and what the agents have in hand, from the viewer's own open
 * items. Written again as the visitor ticks, reassigns or redates, so it
 * never names something already done.
 */
function previewGreeting(items: BoardItem[], today: string): Greeting {
  const mine = items.filter(
    (i) => i.parentId === null && i.completedAt === null && i.assigneeIds.includes(VIEWER),
  );
  const titles: Record<string, string> = {};
  const item = (i: BoardItem) => {
    titles[i.id] = i.title;
    return `{{item:${i.id}}}`;
  };
  // The first two, by name: "A", or "A and B".
  const two = (list: BoardItem[]) => list.slice(0, 2).map(item).join(" and ");
  const sentences: string[] = [];
  const dueToday = mine.filter((i) => i.dueDate === today && !i.dueFrom);
  if (dueToday.length === 1) sentences.push(`${two(dueToday)} is the one for today.`);
  else if (dueToday.length > 1) sentences.push(`${two(dueToday)} are on for today.`);
  const late = mine.filter((i) => i.dueDate !== null && i.dueDate < today);
  if (late.length > 0) {
    sentences.push(
      `${two(late)} slipped past ${late.length === 1 ? "its day" : "their days"}, so ${
        sentences.length ? "fit it in if you can" : "that's a good place to start"
      }.`,
    );
  }
  const tomorrow = mine.filter((i) => i.dueDate === addDays(today, 1) && !i.dueFrom);
  if (tomorrow.length > 0) {
    sentences.push(
      `${two(tomorrow)} ${tomorrow.length === 1 ? "is" : "are"} due tomorrow, so worth a head start today.`,
    );
  }
  const agents = mine.flatMap((i) => {
    const s = i.agentSessions.find((s) => s.finishedAt === null);
    return s ? [`${s.agentName} is on ${item(i)}`] : [];
  });
  if (agents.length > 0) sentences.push(`${agents.slice(0, 2).join(", and ")}.`);
  if (sentences.length === 0) {
    sentences.push(`Nothing pressing. Enjoy the rest of your ${WEEKDAYS[weekday(today)]}.`);
  }
  return {
    hello: helloNow("Fred"),
    text: sentences.join(" "),
    titles,
    others: [],
    written: false,
  };
}

// The reactions on the sample days. Made once, not per render: Reactions
// starts over from its prop whenever that changes, which would drop the
// visitor's own reactions at their next tick.
const samReacted = (emoji: string) => ({ emoji, people: [{ userId: SAM.userId, name: SAM.name ?? "" }], mine: false });
const FRED_REACTIONS = { note: [samReacted("💪")], wrapUp: [] };
const JO_REACTIONS = { note: [], wrapUp: [samReacted("❤️")] };

/**
 * Check-ins on the sample lists: the viewer's day, shared with Sam, Sam's
 * week and Jo's day, already wrapped up. Each is someone's items on the Home
 * lists (and the viewer's on Launch too), read from the lists as they stand,
 * so ticking one there or on the board shows on both. Shown only once the
 * visitor opens Check-ins, so its clock is the browser's.
 */
function demoDays(today: string, now: number): { myDay: MyDay; checkIns: CheckIn[] } {
  const dayStart = startOfDay(now);
  const day = (p: AssigneeView, within: "today" | "week", extra: Partial<CheckIn>): CheckIn => ({
    personId: p.userId,
    username: p.displayUsername,
    name: p.name ?? "",
    image: p.image,
    within,
    day: within === "today" ? today : addDays(today, -((weekday(today) + 6) % 7)),
    startsAt: within === "today" ? dayStart : startOfWeek(now),
    today,
    note: null,
    mood: [],
    wrapUp: null,
    lists: [],
    // Which of their items there are in it, Check-ins works out (inDayOf).
    alsoListIds: ["cho", "fix"],
    ...extra,
  });
  return {
    myDay: {
      within: "today",
      day: today,
      startsAt: dayStart,
      today,
      note: "Coffee in hand, phone on silent. If the launch post gets written today, the rest can wait.",
      mood: ["Focused"],
      wrapUp: null,
      reactions: FRED_REACTIONS,
      listIds: ALL_LISTS,
      shares: [
        {
          personId: SAM.userId,
          username: SAM.displayUsername,
          name: SAM.name ?? "",
          image: null,
          within: "today",
          note: true,
          mood: true,
          pending: false,
          places: [
            { kind: "space", id: "home", name: "Home", pending: false },
            { kind: "list", id: "lch", name: "Launch", pending: false },
          ],
          withoutPlaces: false,
        },
      ],
      invited: [],
    },
    checkIns: [
      day(SAM, "week", {
        note: "Kids are off school all week, so I'm fitting jobs in around them. Wish me luck with that tap.",
        mood: ["Busy"],
      }),
      day(JO, "today", {
        note: "Slow start and sunny out. Pottering in the garden for a bit.",
        mood: ["Taking it easy"],
        wrapUp: {
          note: "Lovely quiet one. The fern was looking sorry for itself, so it's got a shady corner now. Fingers crossed it perks up.",
          mood: ["Good day"],
          closedAt: now - 20 * 60_000,
        },
        reactions: JO_REACTIONS,
      }),
    ],
  };
}

/** One of the viewer's agents at work on an item, last heard from then. */
function agentSession(itemId: string, agentName: string, lastActiveAt: number, note: string | null = null): AgentSession {
  return {
    id: `${agentName}-${itemId}-${lastActiveAt}`,
    itemId,
    // The agent itself, as agentSessions.ts keeps it.
    userId: agentName.toLowerCase(),
    agentKeyId: agentName.toLowerCase(),
    agentName,
    threadUrl: null,
    branch: "",
    note,
    startedAt: lastActiveAt,
    lastActiveAt,
    finishedAt: null,
  };
}

/**
 * The viewer's check-ins and wrap-ups on some of the days before, by days
 * ago, for Rewind; a wrap-up's closedAt is the hour it was closed.
 */
const PAST_DAYS: Record<number, Pick<HistoryDay, "note"> & { wrapUp?: SeenWrapUp }> = {
  1: {
    note: { tags: ["Motivated"], rest: "Launch is close enough to taste. Thread drafted by tonight, and the bath finally resealed." },
    wrapUp: { note: "Both done. The bath sealant needs 24 hours, so showers at the gym tomorrow.", mood: ["Got a lot done"], closedAt: 22 },
  },
  2: {
    note: { tags: ["Busy"], rest: "Pricing link is broken on the live site, so that first. Then windows with Jo." },
    wrapUp: { note: "Link fixed before anyone noticed, I think. Windows are sparkling.", mood: ["Good day"], closedAt: 21.5 },
  },
  4: {
    note: { tags: ["Tired"], rest: "Bad night's sleep. Keeping it small: plan the demo video and nothing else." },
    wrapUp: { note: "Planned the video, then a long walk. Sometimes that's the day.", mood: ["Got through it"], closedAt: 20 },
  },
  7: {
    note: { tags: ["Focused"], rest: "Landing page day. Sam's going to give it a proper look this afternoon." },
    wrapUp: { note: "Sam liked it, with two sensible notes. Shipped it with both in.", mood: ["Good day"], closedAt: 22.25 },
  },
  10: {
    note: { tags: ["Motivated"], rest: "Day one of the launch. Name it, buy the domain, and get the heating sorted while I'm at it." },
  },
};

/**
 * Rewind over the demo's items, worked out here as the server would, with
 * the demo's check-in and wrap-up on today.
 */
function previewHistory(
  items: BoardItem[],
  /** Every list's items, whatever the scope: the first day is the user's, as on the server. */
  all: BoardItem[],
  today: string,
  now: number,
  weeks: number,
  picked: string | null,
): { history: HistoryData; day: string; detail: HistoryDay } {
  const n = weeks * 7;
  // From the demo's first day: its items are all "added" now, but some
  // were done before, so that's as if the visitor had joined then.
  const first = dayOf(Math.min(now, ...all.map((i) => Math.min(i.createdAt, i.completedAt ?? now))));
  const valid = picked && picked >= first && picked <= today ? picked : today;
  // The period with the day picked in it, as the server reads it.
  const end = rewindEnd(today, weeks, valid);
  const days = Array.from({ length: n }, (_, k) => addDays(end, k - n + 1));
  // Each day's start, from midday, after its 4am turnover.
  const bounds = [...days, addDays(end, 1)].map((d) => startOfDay(localDate(d).getTime() + 12 * 3_600_000));
  const history: HistoryData = {
    days,
    from: Math.max(0, days.findIndex((d) => d >= first)),
    first,
    today,
    ...countHistory(items, bounds),
  };
  const day = rewindDay(history, picked) ?? today;
  const at = days.indexOf(day);
  const { myDay } = demoDays(today, now);
  const ago = Math.round((localDate(today).getTime() - localDate(day).getTime()) / 86_400_000);
  const past = PAST_DAYS[ago];
  return {
    history,
    day,
    detail: {
      day,
      start: bounds[at],
      end: bounds[at + 1],
      note:
        day === today
          ? myDay.note || myDay.mood.length
            ? { tags: myDay.mood, rest: myDay.note ?? "" }
            : null
          : (past?.note ?? null),
      wrapUp:
        day === today
          ? myDay.wrapUp
          : past?.wrapUp
            ? { ...past.wrapUp, closedAt: localDate(day).getTime() + past.wrapUp.closedAt * 3_600_000 }
            : null,
    },
  };
}

/** The items in the lists Rewind's `scope` picks. */
function scoped(items: BoardItem[], scope: string) {
  const ids = listsIn(scope, LISTS);
  return ids ? items.filter((i) => ids.includes(i.projectId)) : items;
}

export function PreviewBoard({
  today,
  now,
  signUp,
}: {
  today: string;
  now: number;
  /** Where the page's call to action goes, which the toast offers. */
  signUp: { href: string; label: string; nudge: string };
}) {
  const router = useRouter();
  const [initial] = useState(() => {
    const board = demo(today, now);
    return { ...board, ...demoLog(board.items, today, now) };
  });
  const [items, setItems] = useState(initial.items);
  const itemsNow = useRef(items);
  useEffect(() => {
    itemsNow.current = items;
  });
  const [log, setLog] = useState(initial.log);
  const [collapsedTrays, setCollapsedTrays] = useState<ReadonlySet<string>>(new Set());
  const [filters, setFilters] = useState(NO_FILTERS);
  // On phones, as on the board, Filter opens from the account menu, beside
  // the avatar: the preview's header has no room for its button.
  const [filterOpen, setFilterOpen] = useState(false);
  const accountButton = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<ViewTab>("brief");
  // Twelve weeks on phones, as on the board (Kanban's historyWeeks).
  const [historyWeeks, setHistoryWeeks] = useState<number | null>(null);
  const [historyScope, setHistoryScope] = useState("all");
  const [historyPicked, setHistoryPicked] = useState<string | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);

  // What needs an account (an item's dialog, settings) asks for one instead.
  // One at a time, however often it's asked.
  const askToSignUp = () =>
    toast("That needs a board of your own", {
      id: "preview-sign-up",
      description: signUp.nudge,
      action: { label: signUp.label, onClick: () => router.push(signUp.href) },
    });
  // The Brief's folds, kept here as the board keeps them on the account.
  const [folds, setFolds] = useState({
    overdue: false,
    noDate: false,
    lists: [] as string[],
  });

  // Finished work needs no agent, as on the server: completing an item ends
  // the sessions on it, and on the sub-items and parent it completes with it.
  // Adjusted while rendering, so a finished row never shows an agent at work.
  const working = (i: BoardItem) => i.completedAt !== null && i.agentSessions.some((s) => s.finishedAt === null);
  if (items.some(working)) {
    setItems(
      items.map((i) =>
        working(i)
          ? { ...i, agentSessions: i.agentSessions.map((s) => ({ ...s, finishedAt: s.finishedAt ?? i.completedAt })) }
          : i,
      ),
    );
  }

  // The board's saves, applied here instead of on the server, and logged as
  // the visitor's own changes, for Activity. Made afresh each render, so the
  // log reads the items as they are now.
  const record = (
    action: AuditAction,
    projectId: string,
    parts: LogPart[],
    agent: string | null = null,
    actor = VIEWER,
  ) =>
    setLog((had) => [
      { id: `visitor-${had.length}`, ts: Date.now(), actor, agent, action, projectId, parts },
      ...had,
    ]);
  const itemOf = (id: string) => items.find((i) => i.id === id);
  const nest = (item: BoardItem, parentId: string | null) => {
    const parent = itemOf(parentId ?? item.parentId ?? "");
    if (!parent || parentId === item.parentId) return;
    record(
      "update",
      item.projectId,
      parentId
        ? [said("made "), named(item), said(" a sub-item of "), named(parent)]
        : [said("moved "), named(item), said(" out of "), named(parent)],
    );
  };
  const changes: ItemChanges = {
    // The preview closes a checklist whole, without asking.
    openUnder: () => 0,
    askSubItems: async () => "close",
    canMoveOut: () => true,
    setCompleted: (item, done) => {
      setItems((list) => applyItemChange(list, { kind: "complete", item, done, at: Date.now() }));
      record(done ? "complete" : "uncomplete", item.projectId, [
        said(done ? "completed " : "reopened "),
        named(item),
      ]);
    },
    deleteItem: (item) => {
      setItems((list) => applyItemChange(list, { kind: "delete", item }));
      record("delete", item.projectId, [said("deleted "), named(item)]);
    },
    setParent: (item, parentId) => {
      setItems((list) => applyItemChange(list, { kind: "parent", item, parentId }));
      nest(item, parentId);
    },
    cancel: async (item, opts) => {
      const at = Date.now();
      setItems((list) => {
        // Everything open under it, at any depth, is cancelled with it. A
        // finished one is cancelled alone, keeping when it was closed, as
        // on the server.
        const done = item.completedAt !== null;
        const closing = new Set([item.id, ...(done ? [] : openUnder(list, item.id).map((i) => i.id))]);
        const closed = done ? list : applyItemChange(list, { kind: "complete", item, done: true, at });
        return closed.map((i) =>
          closing.has(i.id)
            ? {
                ...i,
                cancelled: true,
                cancelReason: i.id === item.id ? (opts.reason?.trim() || null) : null,
                // The preview can't resolve a typed ref; the chip shows the reason alone.
                replacedById: null,
              }
            : i,
        );
      });
      record("cancel", item.projectId, [said("cancelled "), named(item)]);
      return true;
    },
    addParent: async (item, title) => {
      const number = Math.max(0, ...items.filter((i) => i.projectId === item.projectId).map((i) => i.number)) + 1;
      // A new task in the item's place, with its list, labels and people, as on the server.
      const parent: BoardItem = {
        ...item,
        // Unique each time: moved out, the item can be given another.
        id: `visitor-parent-${Date.now()}`,
        title: title.trim(),
        number,
        parentId: null,
        description: null,
        createdBy: VIEWER,
        createdAt: Date.now(),
        dueDate: null,
        dueFrom: null,
        repeatEvery: null,
        repeatUnit: null,
        repeatOn: null,
        repeatDay: null,
        smartRule: null,
        smartLead: null,
        somedayAt: null,
        completedAt: null,
        cancelled: false,
        cancelReason: null,
        replacedById: null,
        collapsed: false,
        prLinks: [],
        commentCount: 0,
        agentSessions: [],
        followed: false,
        source: null,
        attachments: [],
      };
      // The list's order is its array's, so the parent goes just before it.
      setItems((list) =>
        list.flatMap((i) => (i.id === item.id ? [parent, { ...i, parentId: parent.id, somedayAt: null }] : [i])),
      );
      record("create", item.projectId, [said("added "), named(parent)]);
      record("update", item.projectId, [said("made "), named(item), said(" a sub-item of "), named(parent)]);
      return parent;
    },
  };
  const saves: ItemSaves = (() => {
    const nameOf = (id: string) =>
      PEOPLE.find((p) => p.userId === id)?.name ?? AGENTS.find((a) => a.agentId === id)?.name ?? id;
    const people = (ids: string[]) => ids.flatMap((id, n) => [...(n ? [said(", ")] : []), who(nameOf(id))]);
    // Within the item's own list: a drop's top and end are that list's.
    const move = (id: string, parentId: string | null | undefined, position: string) =>
      setItems((list) => {
        const projectId = list.find((i) => i.id === id)?.projectId;
        const parent = parentId === undefined ? list.find((i) => i.id === id)?.parentId : parentId;
        const own = list.filter((i) => i.projectId === projectId);
        return [
          ...list.filter((i) => i.projectId !== projectId),
          ...moveItem(own, id, { parentId: parent ?? null, position }),
        ];
      });
    const update = (i: BoardItem, patch: Parameters<ItemSaves["updateItem"]>[1]) => {
      const next = { ...i };
      if ("dueDate" in patch) {
        next.dueDate = patch.dueDate ?? null;
        next.dueFrom = patch.dueFrom ?? null;
      }
      // The row's label and repeat tags change these.
      if (patch.labels) next.labels = patch.labels;
      if ("repeat" in patch) {
        next.repeatEvery = patch.repeat?.every ?? null;
        next.repeatUnit = patch.repeat?.unit ?? null;
        next.repeatOn = patch.repeat?.on ?? null;
        next.repeatDay = patch.repeat?.day ?? null;
      }
      const add = patch.addAssigneeIds ?? [];
      const remove = patch.removeAssigneeIds ?? [];
      next.assigneeIds = [
        ...(patch.assigneeIds ?? i.assigneeIds).filter((a) => !remove.includes(a)),
        ...add.filter((a) => !i.assigneeIds.includes(a)),
      ];
      return next;
    };
    return {
      updateItem: async (id, patch) => {
        setItems((list) => list.map((i) => (i.id === id ? update(i, patch) : i)));
        const before = itemOf(id);
        if (!before) return;
        const after = update(before, patch);
        const added = after.assigneeIds.filter((a) => !before.assigneeIds.includes(a));
        const removed = before.assigneeIds.filter((a) => !after.assigneeIds.includes(a));
        const changed: LogPart[][] = [];
        if (after.dueDate !== before.dueDate || after.dueFrom !== before.dueFrom) {
          changed.push(
            after.dueDate
              ? [
                  said("due "),
                  {
                    text: after.dueFrom ? `${after.dueFrom} to ${after.dueDate}` : after.dueDate,
                    due: { dueDate: after.dueDate, dueFrom: after.dueFrom },
                  },
                ]
              : [said("due date cleared")],
          );
        }
        if (after.labels.join() !== before.labels.join()) {
          changed.push([said(after.labels.length ? `labels ${after.labels.join(", ")}` : "labels cleared")]);
        }
        const rule = repeatOf(after);
        const was = repeatOf(before);
        if ((rule && repeatLabel(rule)) !== (was && repeatLabel(was))) {
          changed.push([said(rule ? `repeats ${repeatLabel(rule).toLowerCase()}` : "repeat cleared")]);
        }
        if (added.length) changed.push([said("assigned "), ...people(added)]);
        if (removed.length) changed.push([said("unassigned "), ...people(removed)]);
        if (changed.length === 0) return;
        record("update", before.projectId, [
          said("updated "),
          named(before),
          said(": "),
          ...changed.flatMap((p, n) => (n ? [said(", "), ...p] : p)),
        ]);
      },
      reorderItem: async (id, position) => {
        move(id, undefined, position);
        const item = itemOf(id);
        if (item) record("reorder", item.projectId, [said("reordered "), named(item)]);
      },
      setItemParent: async (id, parentId, position) => {
        if (position) move(id, parentId, position);
        else {
          setItems((list) => {
            const item = list.find((i) => i.id === id);
            return item ? applyItemChange(list, { kind: "parent", item, parentId }) : list;
          });
        }
        const item = itemOf(id);
        if (item) nest(item, parentId);
      },
      setItemsCollapsed: async (ids, collapsed) =>
        setItems((list) => list.map((i) => (ids.includes(i.id) ? { ...i, collapsed } : i))),
      // Lines are added from the item's dialog, which the preview doesn't open.
      addSubItem: async () => {},
      startAgent: async (itemId, agentId) => {
        const name = nameOf(agentId);
        const session = agentSession(itemId, name, Date.now());
        setItems((list) =>
          list.map((i) => (i.id === itemId ? { ...i, agentSessions: [...i.agentSessions, session] } : i)),
        );
        const item = itemOf(itemId);
        if (item) {
          record("start", item.projectId, [said("asked "), who(name), said(" to work on "), named(item)]);
          // It answers as one would: a first update under the item.
          // From this session only, not one started again since.
          setTimeout(
            () => report(itemId, name, "On it. I'll post updates here as I go.", "picked it up", {}, session.id),
            2_500,
          );
        }
      },
      stopAgent: async (itemId, agentId) => {
        setItems((list) =>
          list.map((i) =>
            i.id === itemId
              ? {
                  ...i,
                  agentSessions: i.agentSessions.map((s) =>
                    s.userId === agentId && s.finishedAt === null ? { ...s, finishedAt: Date.now() } : s,
                  ),
                }
              : i,
          ),
        );
        const item = itemOf(itemId);
        if (item) {
          record("finish", item.projectId, [said("stopped "), who(nameOf(agentId)), said(" on "), named(item)]);
        }
      },
      // As setCompletedOn: now for today, another day's noon.
      setCompletedOn: async (id, day) => {
        const at = day === dayOf(Date.now()) ? Date.now() : new Date(`${day}T12:00`).getTime();
        // Open, it's ticked off then, as the server does.
        const item = itemOf(id);
        if (!item || item.cancelled) return;
        // Already done that day, it stays as it was.
        if (item.completedAt !== null && dayOf(item.completedAt) === day) return;
        if (item.completedAt === null) record("complete", item.projectId, [said("completed "), named(item)]);
        record("update", item.projectId, [said("changed when "), named(item), said(` was done, to ${day}`)]);
        setItems((list) =>
          item.completedAt === null
            ? applyItemChange(list, { kind: "complete", item, done: true, at })
            : list.map((i) => (i.id === id ? { ...i, completedAt: at } : i)),
        );
      },
      // The preview has no item dialog, the only place images are attached.
      addAttachment: () => Promise.reject(new Error("images aren't attached in the preview")),
      removeAttachment: () => Promise.reject(new Error("images aren't attached in the preview")),
    };
  })();

  // An agent's report_work: its update under the item, and in Activity. Not
  // once its work on the item has ended, such as the visitor ticking it.
  // Read from the items as they are now, not as they were when a timer was set.
  function report(
    itemId: string,
    agent: string,
    note: string,
    logged: string,
    change: Partial<BoardItem> = {},
    sessionId?: string,
  ) {
    const working = (s: AgentSession) =>
      s.agentName === agent && s.finishedAt === null && (sessionId === undefined || s.id === sessionId);
    const item = itemsNow.current.find((i) => i.id === itemId);
    if (!item || item.completedAt !== null || !item.agentSessions.some(working)) return;
    const at = Date.now();
    setItems((list) =>
      list.map((i) =>
        i.id === itemId
          ? {
              ...i,
              ...change,
              agentSessions: i.agentSessions.map((s) => (working(s) ? { ...s, note, lastActiveAt: at } : s)),
            }
          : i,
      ),
    );
    record("report", item.projectId, [said("reported on "), named(item), said(`: ${logged}`)], agent);
  }
  // Someone else ticking an item off, unless the visitor got there first.
  const completeAs = (itemId: string, actor: string, agent: string | null, change: Partial<BoardItem> = {}) => {
    const item = itemOf(itemId);
    if (!item || item.completedAt !== null) return;
    setItems((list) =>
      applyItemChange(
        list.map((i) => (i.id === itemId ? { ...i, ...change } : i)),
        { kind: "complete", item, done: true, at: Date.now() },
      ),
    );
    record("complete", item.projectId, [said("completed "), named(item)], agent, actor);
  };
  // The landing page's story, played as the board comes into view (useStory):
  // what working alongside agents and other people looks like, through the
  // same rows and Activity as everything else.
  const pr = (prState: "open" | "merged") => [
    {
      id: "demo-pr",
      itemId: "lch-12",
      prUrl: "https://github.com/example/launch/pull/42",
      linkedBySource: "mcp" as const,
      prState,
      createdAt: now,
    },
  ];
  // All on the Brief's first screen, where it opens, and high on the board.
  const story = [
    () => report("lch-12", "Amp", "Found it: the mail host is missing from the SPF record.", "found the cause"),
    () =>
      report("lch-12", "Amp", "Opened a PR with the SPF fix. Waiting on checks.", "opened a PR", { prLinks: pr("open") }),
    () => completeAs("fix-4", SAM.userId, null),
    // Its PR merged, which completes the item and ends its work.
    () => completeAs("lch-12", VIEWER, "Amp", { prLinks: pr("merged") }),
  ];
  const frame = useStory(story.length, (step) => story[step]?.());

  const [dayPlan, setDayPlan] = useState<Record<string, DayPart>>({});
  const agendaSaves = useMemo<AgendaSaves>(
    () => ({
      setDayPart: async (id, part) =>
        setDayPlan((plan) => {
          const next = { ...plan };
          if (part) next[id] = part;
          else delete next[id];
          return next;
        }),
      setOverdueCollapsed: async (overdue) => setFolds((f) => ({ ...f, overdue })),
      setNoDateCollapsed: async (noDate) => setFolds((f) => ({ ...f, noDate })),
      setNoDateListFolded: async (id, folded) =>
        setFolds((f) => ({
          ...f,
          lists: folded ? [...f.lists.filter((l) => l !== id), id] : f.lists.filter((l) => l !== id),
        })),
    }),
    [],
  );

  const itemsByProject = Object.fromEntries(
    ALL_LISTS.map((id) => [id, items.filter((i) => i.projectId === id)]),
  );
  // An Activity row as the dialog reads it: who made it, and its items struck
  // through once done.
  const logged = (e: LogEntry): AuditEntryWithActor => {
    const actor = PEOPLE.find((p) => p.userId === e.actor);
    const parts: Part[] = e.parts.map(({ itemId, ...part }) =>
      itemId && itemOf(itemId)?.completedAt ? { ...part, done: true } : part,
    );
    return {
      id: e.id,
      ts: e.ts,
      actor: e.actor,
      source: e.agent ? "mcp" : "web",
      action: e.action,
      entityType: "item",
      entityId: "",
      projectId: e.projectId,
      parentId: null,
      detail: parts.map((p) => p.text).join(""),
      event: null,
      agentKeyId: e.agent?.toLowerCase() ?? null,
      agentName: e.agent,
      deviceId: null,
      deviceName: null,
      origin: e.agent ? ` via ${e.agent}` : "",
      parts,
      actorName: actor?.name ?? null,
      actorImage: actor?.image ?? null,
    };
  };

  const toggleTray = (id: string, collapsed: boolean) =>
    setCollapsedTrays((trays) => {
      const next = new Set(trays);
      if (collapsed) next.add(id);
      else next.delete(id);
      return next;
    });

  const trays = [
    { id: "personal", name: "Personal", icon: null, color: null, lists: PERSONAL },
    { id: "home", name: "Home", icon: "🏡", color: "sage" as const, lists: HOME },
  ];

  return (
    <ItemChangesContext value={changes}>
      <ItemSavesContext value={saves}>
        <LabelsContext value={LABELS}>
        <BoardDrag groups={null}>
        <StartableAgentsProvider
          viewerId={VIEWER}
          startable={AGENTS}
          startableIn={ALL_LISTS}
        >
        <RowMenus>
          {/* On phones a column fills the frame, not the screen as on the
              board (SpaceTray's --column-width): the screen less the page's
              40px of padding, the frame's 2px border, the rail's 24px and the
              tray's 16px. */}
          <div ref={frame} className="flex h-[36rem] flex-col overflow-hidden rounded-2xl [&_section]:[--column-width:calc(100vw-82px)] border border-neutral-200 bg-neutral-50 text-left shadow-xl shadow-neutral-900/5 dark:border-neutral-800 dark:bg-neutral-950 dark:shadow-black/40">
            <BoardHeader
              titleAs="div"
              nav={
                // The board's view switch, without its number keys.
                <ViewTabs
                  view={view}
                  shortcuts={false}
                  onSwitch={(to) => {
                    setView(to);
                    if (to === "rewind" && historyWeeks === null)
                      setHistoryWeeks(matchMedia("(max-width: 639px)").matches ? 12 : 26);
                  }}
                />
              }
            >
              {/* On the board only, as on the real one (Kanban's filtersApply). */}
              {view === "board" && (
                <FilterMenu
                  open={filterOpen}
                  onOpenChange={setFilterOpen}
                  phoneAnchor={accountButton}
                  filters={filters}
                  onChange={setFilters}
                  people={PEOPLE}
                  labels={LABEL_CHOICES}
                  viewerId={VIEWER}
                />
              )}
              {/* On phones it's in the account menu, as on the board: the
                  preview's header has no room. */}
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-muted-foreground max-sm:hidden")}
              >
                <History />
                <span className="hidden sm:inline">Activity</span>
              </button>
              <UserMenu
                ref={accountButton}
                user={FRED}
                filter={
                  view === "board"
                    ? { count: activeFilterCount(filters), onOpen: () => setFilterOpen(true) }
                    : undefined
                }
                archivedCount={0}
                onShowArchived={askToSignUp}
                onShowActivity={() => setActivityOpen(true)}
                onTry={askToSignUp}
              />
            </BoardHeader>
            {view === "brief" ? (
              <AgendaSavesContext value={agendaSaves}>
                <AgendaView
                  projects={LISTS}
                  itemsByProject={itemsByProject}
                  assigneesByProject={assigneesByProject}
                  viewerId={VIEWER}
                  overdueCollapsed={folds.overdue}
                  noDateCollapsed={folds.noDate}
                  noDateFoldedLists={folds.lists}
                  dayPlan={dayPlan}
                  greet
                  firstName="Fred"
                  preview={{
                    greeting: previewGreeting(items, today),
                    onOpenItem: askToSignUp,
                  }}
                />
              </AgendaSavesContext>
            ) : view === "check-ins" ? (
              <CheckInsView
                {...demoDays(today, now)}
                viewer={{ name: FRED.name ?? "", username: FRED.displayUsername, image: FRED.image }}
                projectsById={new Map(LISTS.map((l) => [l.id, l]))}
                itemsByProject={itemsByProject}
                assigneesByProject={assigneesByProject}
                parentTitles={{}}
                viewerId={VIEWER}
                onShareDay={askToSignUp}
                preview={{ onOpenItem: askToSignUp, onNeedsAccount: askToSignUp }}
              />
            ) : view === "rewind" ? (
                <RewindView
                  projects={LISTS}
                  spaces={[{ id: "home", name: "Home", icon: "🏡" }]}
                  scope={historyScope}
                  onScope={setHistoryScope}
                  itemsByProject={itemsByProject}
                  assigneesByProject={assigneesByProject}
                  viewerId={VIEWER}
                  weeks={historyWeeks}
                  onWeeks={setHistoryWeeks}
                  {...previewHistory(scoped(items, historyScope), items, today, now, historyWeeks ?? 26, historyPicked)}
                  failed={false}
                  onRetry={noop}
                  onDay={setHistoryPicked}
                  onOpenItem={askToSignUp}
                />
            ) : (
            <BoardRail>
              {trays.map((tray) => (
                <SpaceTray
                  key={tray.id}
                  name={tray.name}
                  icon={tray.icon}
                  color={tray.color}
                  lists={tray.lists}
                  collapsed={collapsedTrays.has(tray.id)}
                  onToggle={() => toggleTray(tray.id, !collapsedTrays.has(tray.id))}
                  onOpenList={() => toggleTray(tray.id, false)}
                >
                  {tray.lists.map((list) => (
                    <PreviewColumn
                      key={list.id}
                      list={list}
                      items={items.filter((i) => i.projectId === list.id)}
                      filters={filters}
                      onOpenItem={askToSignUp}
                    />
                  ))}
                </SpaceTray>
              ))}
            </BoardRail>
            )}
          </div>
          <AuditDialog
            open={activityOpen}
            projects={LISTS}
            assigneesByProject={assigneesByProject}
            items={items}
            onOpenItem={askToSignUp}
            onClose={() => setActivityOpen(false)}
            preview={{ entries: log.map(logged), comments: initial.comments }}
          />
        </RowMenus>
        </StartableAgentsProvider>
        </BoardDrag>
        </LabelsContext>
      </ItemSavesContext>
    </ItemChangesContext>
  );
}

/** A list's column as ProjectColumn draws it, without its editing controls. */
function PreviewColumn({
  list,
  items,
  filters,
  onOpenItem,
}: {
  list: PreviewList;
  items: BoardItem[];
  filters: ItemFilters;
  onOpenItem: () => void;
}) {
  const { collapsed, setCollapsed } = useCollapsedItems(items);
  const today = useToday();
  // The rows the filters leave, as ProjectColumn decides them. Finished items
  // stay in the list here, with no Done section, so "Done today" says
  // whether they show.
  // Done items only from today, as the board's Done today keeps them.
  const groups = nestItems(items).filter((g) => g.completedAt === null || (today !== null && dayOf(g.completedAt) === today));
  const shown = shownInGroups(
    groups,
    (i, parent) =>
      (filters.doneToday || i.completedAt === null) &&
      matchesFilters(i, parent, filters, today),
  );
  return (
    <ColumnCard
      data-project-id={list.id}
      header={
        <>
          <span className="inline-flex shrink-0 rounded-md p-1">
            <ProjectIcon icon={list.icon} homepageUrl={null} name={list.name} size={24} />
          </span>
          <div className="flex h-8 min-w-0 flex-1 items-center gap-1">
            <span className="truncate text-base font-semibold">{list.name}</span>
            <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] tracking-wide text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              {list.prefix}
            </span>
          </div>
        </>
      }
    >
      <div className="pt-1.5">
        <DraggableItemList
          projectId={list.id}
          groups={groups}
          shown={shown}
          collapsed={collapsed}
          onToggleCollapsed={(id) => setCollapsed([id], !collapsed.has(id))}
          onAddItem={noop}
          prefix={list.prefix}
          assignees={list.assignees}
          viewerId={VIEWER}
          onOpenDetail={onOpenItem}
        />
      </div>
    </ColumnCard>
  );
}
