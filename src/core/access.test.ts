import { eq } from "drizzle-orm";
import { users } from "./auth-schema";
import { getDayTags, keepDayTags, removeDayTag, setDayNote, sharedDayNote } from "./dayNotes";
import { closeDay } from "./dayWrapUps";
import {
  acceptDayShare,
  daysSharedWhole,
  dayOnWholeLists,
  declineDayShare,
  leaveDayShare,
  listDayShares,
  alreadyShared,
  listsSharedWhole,
  myDayView,
  pendingDayShares,
  shareDay,
  stopDayShare,
  updateDayShare,
} from "./dayShares";
import { nanoid } from "nanoid";
import { inDayOf } from "../lib/sharedDay";
import { createAgent, joinList } from "./agents";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listAudit } from "./audit";
import { addLabel, listLabels, listLabelsByList, updateLabel } from "./labels";
import { createTestDb, createTestUser } from "./test-helpers";
import { addItem, getItem, getItemWithSubItems, hiddenParentTitles, readGroups, listDoneBefore, listItems, listItemsByList, listSubItems, setItemParent } from "./items";
import { countCommentsByItem, listComments, listMentionable, listRecentComments } from "./comments";
import { buildAgendaBrief } from "./agendaBrief";
import { resolveItemRef } from "./itemRef";
import { listLabelUsage } from "./labels";
import { listNotifications, setNotificationLevel } from "./notifications";
import { listAllPrLinks } from "./prLinks";
import { listNoDate, listToday, sampleOpenItemTitles, withItemsAbove } from "./projects";
import {
  createProject,
  getProject,
  getProjectWithItems,
  listProjects,
} from "./projects";
import { itemFollows, items, type ListRole, notifications, projectMembers, projectPositions } from "./schema";
import { nextDayStartIn } from "../lib/time";
import { limitedListsById, listAccess, listAccessById } from "./access";
import { addComment, mentionNotice } from "./comments";
import { plainText } from "./describe";
import { listFollowedItemIds } from "./follows";
import { completeItem, deleteItem, setItemsCollapsed, updateItem } from "./items";
import { acceptInvite, inviteMember, listAssignees, listAssigneesByList, listMembers, listPendingInvites, removeMember, setMemberRole } from "./members";
import { invitePeople } from "./invites";
import { linkItemToPr, listItemsForPr, setPrState } from "./prLinks";
import { updateProject } from "./projects";
import {
  acceptSpaceInvite,
  createSpace,
  inviteSpaceMember,
  setProjectSpace,
  setSpaceMemberRole,
} from "./spaces";

type Db = ReturnType<typeof createTestDb>["db"];

// Insert an *accepted* membership directly, exercising the hasProjectAccess
// seam without going through the invite/accept flow (covered in
// members.test.ts). Mirrors acceptInvite: an accepted member also needs a
// project_positions row, since listProjects orders by the viewer's own board.
// Pending rows grant no access, so accepted is the relevant state here.
function addMember(db: Db, projectId: string, userId: string) {
  db.insert(projectMembers)
    .values({ id: nanoid(12), projectId, userId, status: "accepted" })
    .run();
  db.insert(projectPositions)
    .values({ userId, projectId, position: "a0" })
    .run();
}

describe("project access (owner + members)", () => {
  let db: Db;
  let owner: string;
  let member: string;
  let stranger: string;

  beforeEach(() => {
    db = createTestDb().db;
    owner = createTestUser(db, { email: "owner@test.local" });
    member = createTestUser(db, { email: "member@test.local" });
    stranger = createTestUser(db, { email: "stranger@test.local" });
  });

  it("with no member rows, access is owner-only (the no-op baseline)", () => {
    const p = createProject(db, owner, { name: "Solo" }, "web");
    expect(getProject(db, owner, p.id)?.id).toBe(p.id);
    expect(getProject(db, member, p.id)).toBeUndefined();
    expect(listProjects(db, member)).toHaveLength(0);
  });

  it("a member can read the project and its items; a stranger cannot", () => {
    const p = createProject(db, owner, { name: "Shared" }, "web");
    addItem(db, owner, { projectId: p.id, title: "T1" }, "web");
    addMember(db, p.id, member);

    expect(getProject(db, member, p.id)?.id).toBe(p.id);
    expect(listProjects(db, member).map((x) => x.id)).toContain(p.id);
    expect(listItems(db, member, p.id).map((i) => i.title)).toEqual(["T1"]);
    expect(getProjectWithItems(db, member, p.id)?.items).toHaveLength(1);

    expect(getProject(db, stranger, p.id)).toBeUndefined();
    expect(listProjects(db, stranger)).toHaveLength(0);
    expect(listItems(db, stranger, p.id)).toHaveLength(0);
  });

  it("a member can edit: add items and labels", () => {
    const p = createProject(db, owner, { name: "Shared" }, "web");
    addMember(db, p.id, member);

    const item = addItem(
      db,
      member,
      { projectId: p.id, title: "By member" },
      "web",
    );
    expect(getItem(db, owner, item.id)?.title).toBe("By member");

    addLabel(db, member, p.id, { name: "infra" }, "web");
    expect(listLabels(db, owner, p.id).map((l) => l.name)).toContain(
      "infra",
    );
  });

  it("a member sees the project's audit history; a stranger does not", () => {
    const p = createProject(db, owner, { name: "Shared" }, "web");
    addMember(db, p.id, member);

    expect(listAudit(db, member, { projectId: p.id }).length).toBeGreaterThan(0);
    expect(listAudit(db, stranger, { projectId: p.id })).toHaveLength(0);

    // All-projects view picks up the shared project for the member.
    expect(
      listAudit(db, member).some((e) => e.projectId === p.id),
    ).toBe(true);
  });
});

describe("list roles: view, comment, edit", () => {
  function setup() {
    const { db } = createTestDb();
    const owner = createTestUser(db, { username: "lorna" });
    const jo = createTestUser(db, { username: "jo" });
    const list = createProject(db, owner, { name: "Life" }, "web");
    const item = addItem(db, owner, { projectId: list.id, title: "Swim" }, "web");
    return { db, owner, jo, list, item };
  }
  function join(db: Db, owner: string, jo: string, listId: string, role: ListRole) {
    inviteMember(db, owner, listId, "jo", "web", role);
    acceptInvite(db, jo, listId, "web");
  }
  const writes = (db: Db, jo: string, listId: string, itemId: string) => ({
    add: () => addItem(db, jo, { projectId: listId, title: "New" }, "web"),
    edit: () => updateItem(db, jo, itemId, { title: "Run" }, "web"),
    tick: () => completeItem(db, jo, itemId, "web"),
    remove: () => deleteItem(db, jo, itemId, "web"),
    label: () => addLabel(db, jo, listId, { name: "health" }, "web"),
    rename: () => updateProject(db, jo, listId, { name: "Mine" }, "web"),
  });

  it("a viewer sees the list and its items but changes nothing, comments included", () => {
    const { db, owner, jo, list, item } = setup();
    join(db, owner, jo, list.id, "viewer");
    expect(getItem(db, jo, item.id)?.title).toBe("Swim");
    expect(listAccess(db, jo, list.id)).toBe("view");
    for (const [what, write] of Object.entries(writes(db, jo, list.id, item.id))) {
      expect(write, what).toThrow("you can view this list but not change it");
    }
    expect(() => addComment(db, jo, item.id, "Go Lorna", "web")).toThrow(/view this list/);
    // Folding sub-items is how they look at it, so that's still theirs.
    setItemsCollapsed(db, jo, [item.id], true);
    expect(getItem(db, owner, item.id)?.collapsed).toBe(true);
    // Their own GitHub webhook doesn't change the list's PR badges.
    const pr = "https://github.com/o/r/pull/1";
    linkItemToPr(db, owner, item.id, pr, "web");
    setPrState(db, jo, pr, "merged");
    expect(listItemsForPr(db, owner, pr).map((l) => l.prState)).toEqual([null]);
    setPrState(db, owner, pr, "merged");
    expect(listItemsForPr(db, owner, pr).map((l) => l.prState)).toEqual(["merged"]);
    // Nothing changed, and nothing was logged as theirs.
    expect(getItem(db, owner, item.id)).toMatchObject({ title: "Swim", completedAt: null });
    expect(listAudit(db, owner, { projectId: list.id }).filter((r) => r.actor === jo)).toHaveLength(1);
  });

  it("a commenter comments but changes nothing else; an editor changes anything", () => {
    const { db, owner, jo, list, item } = setup();
    join(db, owner, jo, list.id, "commenter");
    expect(addComment(db, jo, item.id, "Go Lorna", "web").body).toBe("Go Lorna");
    // They're on the list, so mentioning them reaches them.
    const ask = addComment(db, owner, item.id, "@jo can you check?", "web");
    expect(mentionNotice(db, owner, ask)?.to.map((t) => t.userId)).toEqual([jo]);
    expect(() => completeItem(db, jo, item.id, "web")).toThrow(
      "you can comment on this list but not change it",
    );
    setMemberRole(db, owner, list.id, jo, "editor", "web");
    expect(completeItem(db, jo, item.id, "web").completedAt).not.toBeNull();
  });

  it("only those who can edit hold work: a viewer can't be assigned, and lowering a role unassigns", () => {
    const { db, owner, jo, list, item } = setup();
    join(db, owner, jo, list.id, "editor");
    updateItem(db, owner, item.id, { assigneeIds: [jo] }, "web");
    const canHold = () =>
      listAssignees(db, owner, list.id).map((a) => [a.userId, a.canEdit]);
    expect(canHold()).toEqual([[owner, true], [jo, true]]);

    setMemberRole(db, owner, list.id, jo, "viewer", "web");
    expect(getItem(db, owner, item.id)?.assigneeIds).toEqual([]);
    // Still on the list, to mention and to see, but not to assign.
    expect(canHold()).toEqual([[owner, true], [jo, false]]);
    expect(() => updateItem(db, owner, item.id, { assigneeIds: [jo] }, "web")).toThrow(
      /only view it/,
    );
    // Still on their board, as a viewer.
    expect(listProjects(db, jo).map((p) => p.id)).toEqual([list.id]);
    const [row] = listAudit(db, owner, { projectId: list.id }).filter((r) => r.event?.type === "member.role");
    expect(row?.event).toMatchObject({ role: "viewer", lost: { unassigned: 1 } });
    // The same role again is a no-op, with no second row.
    setMemberRole(db, owner, list.id, jo, "viewer", "web");
    expect(
      listAudit(db, owner, { projectId: list.id }).filter((r) => r.event?.type === "member.role"),
    ).toHaveLength(1);
    expect(() => setMemberRole(db, jo, list.id, jo, "editor", "web")).toThrow(/only the list owner/);
  });

  it("a Space role reaches every list in it, and the most generous route wins", () => {
    const { db, owner, jo, list, item } = setup();
    const space = createSpace(db, owner, { name: "Home" }, "web");
    setProjectSpace(db, owner, list.id, space.id, "web");
    inviteSpaceMember(db, owner, space.id, "jo", "web", "viewer");
    acceptSpaceInvite(db, jo, space.id, "web");
    expect(listAccessById(db, jo)).toEqual(new Map([[list.id, "view"]]));
    expect(() => completeItem(db, jo, item.id, "web")).toThrow(/view this list/);
    const joCanHold = () => listAssignees(db, owner, list.id).find((a) => a.userId === jo)?.canEdit;
    expect(joCanHold()).toBe(false);
    // A Space viewer doesn't add lists to it.
    const theirs = createProject(db, jo, { name: "Jo's" }, "web");
    expect(() => setProjectSpace(db, jo, theirs.id, space.id, "web")).toThrow(/admins and members/);
    expect(() => createProject(db, jo, { name: "In it", spaceId: space.id }, "web")).toThrow(
      /admins and members/,
    );

    // Edit on the list itself outranks view through the Space.
    join(db, owner, jo, list.id, "editor");
    expect(listAccess(db, jo, list.id)).toBe("edit");
    expect(joCanHold()).toBe(true);
    expect(completeItem(db, jo, item.id, "web").completedAt).not.toBeNull();
  });

  it("lowering a Space role takes them off its items, unless they can still edit another way", () => {
    const { db, owner, jo, list, item } = setup();
    const space = createSpace(db, owner, { name: "Home" }, "web");
    setProjectSpace(db, owner, list.id, space.id, "web");
    const other = createProject(db, owner, { name: "Work", spaceId: space.id }, "web");
    const report = addItem(db, owner, { projectId: other.id, title: "Report" }, "web");
    inviteSpaceMember(db, owner, space.id, "jo", "web");
    acceptSpaceInvite(db, jo, space.id, "web");
    join(db, owner, jo, list.id, "editor");
    updateItem(db, owner, item.id, { assigneeIds: [jo] }, "web");
    updateItem(db, owner, report.id, { assigneeIds: [jo] }, "web");

    setSpaceMemberRole(db, owner, space.id, jo, "commenter", "web");
    expect(getItem(db, owner, item.id)?.assigneeIds).toEqual([jo]);
    expect(getItem(db, owner, report.id)?.assigneeIds).toEqual([]);
    expect(listAccess(db, jo, other.id)).toBe("comment");
  });
});

describe("a membership shown only someone's items", () => {
  // Lorna's week: what's assigned to her (or has a line that is) shows
  // whole; everything else must never reach Jo, by any read.
  afterEach(() => vi.useRealTimers());
  function setup() {
    // Saturday 21 November 2026: her week runs Monday 16th to Sunday 22nd.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-11-21T12:00:00Z"));
    const { db } = createTestDb();
    const lorna = createTestUser(db, { username: "lorna", name: "Lorna" });
    const fred = createTestUser(db, { username: "fred", name: "Fred" });
    const jo = createTestUser(db, { username: "jo", name: "Jo" });
    const vic = createTestUser(db, { username: "vic", name: "Vic" });
    const list = createProject(db, lorna, { name: "Week" }, "web");
    inviteMember(db, lorna, list.id, "fred", "web", "editor");
    acceptInvite(db, fred, list.id, "web");
    inviteMember(db, lorna, list.id, "vic", "web", "viewer");
    acceptInvite(db, vic, list.id, "web");
    inviteMember(db, lorna, list.id, "jo", "web", "commenter", { onlyMine: true, within: "week" });
    acceptInvite(db, jo, list.id, "web");
    for (const u of [jo, vic]) setNotificationLevel(db, u, "all", "all");

    const swim = addItem(db, lorna, { projectId: list.id, title: "Swim", assigneeIds: [lorna], subItems: ["Pack towel"], dueDate: "2026-11-21" }, "web");
    const garden = addItem(db, lorna, { projectId: list.id, title: "Garden", subItems: ["Mow"] }, "web");
    const mow = listSubItems(db, lorna, garden.id)[0];
    updateItem(db, lorna, mow.id, { assigneeIds: [lorna], dueDate: "2026-11-21" }, "web");
    const party = addItem(db, fred, { projectId: list.id, title: "SECRET party", labels: ["fun"], subItems: ["SECRET cake"], dueDate: "2026-11-21" }, "web");
    const cake = listSubItems(db, fred, party.id)[0];
    updateItem(db, fred, cake.id, { assigneeIds: [fred] }, "web");
    addComment(db, fred, party.id, "SECRET comment", "web");
    linkItemToPr(db, fred, party.id, "https://github.com/o/r/pull/1", "web");
    const errand = addItem(db, fred, { projectId: list.id, title: "SECRET errand", assigneeIds: [fred], dueDate: "2026-11-21" }, "web");
    completeItem(db, fred, errand.id, "web");
    const gone = addItem(db, fred, { projectId: list.id, title: "SECRET deleted" }, "web");
    deleteItem(db, fred, gone.id, "web");
    return { db, lorna, fred, jo, vic, list, swim, party, errand };
  }

  // Everything a person can read about the board, as one string.
  function everything(db: Db, u: string, listId: string, ids: string[]) {
    const now = Date.parse("2026-11-21T12:00:00Z");
    return JSON.stringify([
      listItems(db, u, listId, { includeCompleted: true }),
      listDoneBefore(db, u, { before: now + 1, limit: 50 }),
      listToday(db, u, { today: "2026-11-21" }),
      listNoDate(db, u, { today: "2026-11-21" }),
      sampleOpenItemTitles(db, u, 50),
      ids.map((id) => [getItem(db, u, id), listComments(db, u, id), listAudit(db, u, { itemId: id })]),
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => resolveItemRef(db, u, `${getProject(db, u, listId)?.prefix}-${n}`)),
      listRecentComments(db, u),
      listAudit(db, u, { projectId: listId }),
      listAudit(db, u),
      listLabelUsage(db, u, listId),
      listNotifications(db, u),
      listAllPrLinks(db, u),
      listItemsForPr(db, u, "https://github.com/o/r/pull/1"),
      buildAgendaBrief(db, u, { now, timeZone: "UTC", since: 0 }),
    ], (_, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v));
  }

  it("shows Jo only Lorna's item groups, by every read", () => {
    const { db, lorna, fred, jo, vic, list, party, errand, swim } = setup();
    const ids = [party.id, errand.id, swim.id];
    // The control: someone shown the whole list reads all of it.
    for (const whole of [fred, vic]) expect(everything(db, whole, list.id, ids)).toContain("SECRET");
    const seen = everything(db, jo, list.id, ids);
    expect(seen).not.toContain("SECRET");
    // A label only on a hidden item would give it away.
    expect(listLabels(db, jo, list.id).map((l) => l.name)).toEqual([]);
    expect(listLabels(db, vic, list.id).map((l) => l.name)).toEqual(["fun"]);
    expect(countCommentsByItem(db, jo)).toEqual({});
    // Not just hidden when shown: nothing about them was written for her.
    const rows = db.select().from(notifications).where(eq(notifications.userId, jo)).all();
    expect(rows).toHaveLength(listNotifications(db, jo).length);
    expect(Object.keys(countCommentsByItem(db, vic))).toEqual([party.id]);
    expect(listItems(db, jo, list.id).map((i) => i.title).sort()).toEqual(["Garden", "Mow", "Pack towel", "Swim"]);
    expect([...limitedListsById(db, jo)]).toEqual([[list.id, expect.objectContaining({ personId: lorna, within: "week", day: "2026-11-16" })]]);
    expect(limitedListsById(db, vic).size).toBe(0);
    // Nor can she act on what she can't see.
    expect(() => addComment(db, jo, party.id, "hi", "web")).toThrow(/not found/);
    expect(addComment(db, jo, swim.id, "Go Lorna", "web").body).toBe("Go Lorna");
  });

  it("reads many lists at once as it reads each, for her too", () => {
    const { db, lorna, fred, jo, vic, list } = setup();
    // Jo's own list, in her Space with Lorna, has a visible "fun" of its own.
    const space = createSpace(db, jo, { name: "Home" }, "web");
    const chores = createProject(db, jo, { name: "Chores", spaceId: space.id }, "web");
    inviteSpaceMember(db, jo, space.id, "lorna", "web");
    acceptSpaceInvite(db, lorna, space.id, "web");
    addItem(db, jo, { projectId: chores.id, title: "Hoover", labels: ["fun", "home"] }, "web");
    const hidden = createProject(db, fred, { name: "Fred's" }, "web");
    addItem(db, fred, { projectId: hidden.id, title: "SECRET", labels: ["mine"] }, "web");
    const ids = [list.id, chores.id, hidden.id];
    for (const u of [jo, vic, lorna, fred]) {
      expect(listItemsByList(db, u, ids, { includeCompleted: true })).toEqual(
        new Map(ids.map((id) => [id, listItems(db, u, id, { includeCompleted: true })])),
      );
      expect(listLabelsByList(db, u, ids)).toEqual(new Map(ids.map((id) => [id, listLabels(db, u, id)])));
      expect(listAssigneesByList(db, u, ids)).toEqual(new Map(ids.map((id) => [id, listAssignees(db, u, id)])));
    }
    // Chores' "fun" doesn't give away the hidden one on Lorna's list.
    const labels = listLabelsByList(db, jo, ids);
    expect([...labels].map(([id, l]) => [id, l.map((x) => x.name)])).toEqual([
      [list.id, []],
      [chores.id, ["fun", "home"]],
      [hidden.id, []],
    ]);
    const people = listAssigneesByList(db, jo, ids);
    expect(people.get(chores.id)?.map((a) => [a.userId, a.isOwner])).toEqual([[jo, true], [lorna, false]]);
    // (Frozen time: her members all joined at once, in no particular order.)
    expect(people.get(list.id)?.map((a) => a.userId).sort()).toEqual([lorna, fred, vic, jo].sort());
    expect(people.get(hidden.id)).toEqual([]);
  });

  it("keeps hidden labels and hidden items' names out of her activity", () => {
    const { db, lorna, fred, jo, list } = setup();
    const label = addLabel(db, fred, list.id, { name: "SECRET label" }, "web");
    updateLabel(db, fred, label.id, { name: "SECRET renamed" }, "web");
    // A sub-item she sees leaves a parent she doesn't, which is then renamed.
    const parent = addItem(db, fred, { projectId: list.id, title: "Parent", subItems: ["Lorna's bit"] }, "web");
    const bit = listSubItems(db, fred, parent.id)[0];
    updateItem(db, fred, bit.id, { assigneeIds: [lorna], dueDate: "2026-11-21" }, "web");
    setItemParent(db, fred, bit.id, null, "web");
    updateItem(db, fred, parent.id, { title: "SECRET parent" }, "web");
    const feed = JSON.stringify([listAudit(db, jo, { projectId: list.id }), listAudit(db, jo), listAudit(db, jo, { itemId: bit.id })]);
    expect(feed).toContain("Lorna's bit");
    expect(feed).not.toContain("SECRET");
    // The control: an editor's feed names them.
    expect(JSON.stringify(listAudit(db, fred, { projectId: list.id }))).toContain("SECRET parent");
  });

  it("doesn't email or make Jo follow a hidden item she's mentioned on", () => {
    const { db, fred, jo, party, swim } = setup();
    const notice = (itemId: string) => mentionNotice(db, fred, addComment(db, fred, itemId, "@jo look", "web"));
    expect(notice(party.id)).toBeNull();
    expect(listFollowedItemIds(db, jo)).not.toContain(party.id);
    expect(db.select().from(itemFollows).where(eq(itemFollows.userId, jo)).all().map((f) => f.itemId)).not.toContain(party.id);
    // The control: on her own partner's item she's emailed.
    expect(notice(swim.id)?.to.map((t) => t.userId)).toEqual([jo]);
    // Nor is she offered to mention on it.
    expect(listMentionable(db, fred, party.id)).not.toContain(jo);
    expect(listMentionable(db, fred, swim.id)).toContain(jo);
  });

  it("says so when she's shown the whole list again", () => {
    const { db, lorna, jo, list, party } = setup();
    setMemberRole(db, lorna, list.id, jo, "commenter", "web", false);
    expect(getItem(db, jo, party.id)).toBeDefined();
    const said = listNotifications(db, jo).map((n) => plainText(n.parts));
    expect(said).toContain('Lorna made you a commenter of "Week", seeing all of it');
    expect(listAudit(db, lorna, { projectId: list.id }).map((e) => e.detail)).toContainEqual(
      expect.stringMatching(/commenter of .*Week.*, seeing all of it/),
    );
  });

  it("says whose week they see when they're invited and join", () => {
    const { db, lorna, fred, jo } = setup();
    const said = (u: string) => listNotifications(db, u).map((n) => plainText(n.parts));
    expect(said(fred)).toContain('Lorna invited @jo to "Week" as a commenter of @lorna\'s week');
    expect(said(jo)).toContain('Lorna invited you to "Week" as a commenter of @lorna\'s week');
    expect(said(lorna)).toContain('Jo joined "Week" as a commenter of your week');
  });

  it("follows assignment as it changes, and the most generous route in", () => {
    const { db, lorna, fred, jo, list, party, swim } = setup();
    addComment(db, fred, swim.id, "Nice one", "web");
    const told = () => JSON.stringify(listNotifications(db, jo));
    expect(told()).toContain("Swim");
    updateItem(db, lorna, swim.id, { assigneeIds: [] }, "web");
    expect(getItem(db, jo, swim.id)).toBeUndefined();
    // What she was told of it goes once she can't see it.
    expect(told()).not.toContain("Swim");
    updateItem(db, lorna, party.id, { assigneeIds: [lorna] }, "web");
    expect(listItems(db, jo, list.id).map((i) => i.title)).toContain("SECRET party");
    // A Space that shows her everything outranks the limit on the list.
    const space = createSpace(db, lorna, { name: "Fam" }, "web");
    setProjectSpace(db, lorna, list.id, space.id, "web");
    inviteSpaceMember(db, lorna, space.id, "jo", "web", "viewer");
    acceptSpaceInvite(db, jo, space.id, "web");
    expect(getItem(db, jo, swim.id)).toBeDefined();
  });

  it("is lifted when they're made an editor, and editors can't be limited", () => {
    const { db, lorna, jo, list, party } = setup();
    setMemberRole(db, lorna, list.id, jo, "editor", "web");
    expect(getItem(db, jo, party.id)).toBeDefined();
    setMemberRole(db, lorna, list.id, jo, "viewer", "web");
    expect(getItem(db, jo, party.id)).toBeDefined();
    const other = createProject(db, lorna, { name: "Other" }, "web");
    expect(() => inviteMember(db, lorna, other.id, "jo", "web", "editor", { onlyMine: true })).toThrow(
      /viewers and commenters/,
    );
  });

  it("limits a Space membership the same way", () => {
    const { db, lorna, fred } = setup();
    const kim = createTestUser(db, { username: "kim", name: "Kim" });
    const space = createSpace(db, lorna, { name: "Fam" }, "web");
    const home = createProject(db, lorna, { name: "Home", spaceId: space.id }, "web");
    const mine = addItem(db, lorna, { projectId: home.id, title: "Mine", assigneeIds: [lorna], dueDate: "2026-11-21" }, "web");
    const hidden = addItem(db, lorna, { projectId: home.id, title: "SECRET home", dueDate: "2026-11-30" }, "web");
    // Nobody else can be assigned on Home, so an unassigned item in her week is hers.
    const unassigned = addItem(db, lorna, { projectId: home.id, title: "Unassigned this week", dueDate: "2026-11-20" }, "web");
    inviteSpaceMember(db, lorna, space.id, "kim", "web", "viewer", { onlyMine: true, within: "week" });
    acceptSpaceInvite(db, kim, space.id, "web");
    expect(everything(db, kim, home.id, [mine.id, hidden.id])).not.toContain("SECRET");
    expect(getItem(db, kim, mine.id)?.title).toBe("Mine");
    expect(getItem(db, kim, unassigned.id)?.title).toBe("Unassigned this week");
    expect(getItem(db, fred, mine.id)).toBeUndefined();
    // Once someone else can be assigned there, it's no longer hers.
    inviteMember(db, lorna, home.id, "fred", "web", "editor");
    acceptInvite(db, fred, home.id, "web");
    expect(getItem(db, kim, unassigned.id)).toBeUndefined();
  });
});

describe("a membership shown only someone's today or week", () => {
  // Thursday 19 November 2026, 10am in London.
  const THU = Date.parse("2026-11-19T10:00:00Z");
  afterEach(() => vi.useRealTimers());

  function setup(within: "today" | "week", timeZone = "Europe/London") {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(THU);
    const { db } = createTestDb();
    const lorna = createTestUser(db, { username: "lorna", name: "Lorna" });
    const fred = createTestUser(db, { username: "fred", name: "Fred" });
    const jo = createTestUser(db, { username: "jo", name: "Jo" });
    db.update(users).set({ timeZone }).where(eq(users.id, lorna)).run();
    const list = createProject(db, lorna, { name: "Week" }, "web");
    inviteMember(db, lorna, list.id, "fred", "web", "editor");
    acceptInvite(db, fred, list.id, "web");
    inviteMember(db, lorna, list.id, "jo", "web", "viewer", { onlyMine: true, within });
    acceptInvite(db, jo, list.id, "web");
    const mine = (title: string, dueDate?: string, dueFrom?: string) =>
      addItem(db, lorna, { projectId: list.id, title, assigneeIds: [lorna], dueDate, dueFrom }, "web");
    mine("Due today", "2026-11-19");
    mine("Overdue", "2026-11-17");
    mine("Tomorrow", "2026-11-20");
    mine("Next Monday", "2026-11-23");
    mine("Sunday", "2026-11-22");
    mine("This week span", "2026-11-20", "2026-11-16");
    mine("No date");
    completeItem(db, lorna, mine("Done early", "2026-11-21").id, "web");
    addItem(db, fred, { projectId: list.id, title: "Fred's today", assigneeIds: [fred], dueDate: "2026-11-19" }, "web");
    // An undated item of hers with one line due today shows whole.
    const tidy = addItem(db, lorna, { projectId: list.id, title: "Tidy", assigneeIds: [lorna], subItems: ["Kitchen"] }, "web");
    updateItem(db, lorna, listSubItems(db, lorna, tidy.id)[0].id, { dueDate: "2026-11-19" }, "web");
    // Finished yesterday, Wednesday.
    vi.setSystemTime(THU - 86_400_000);
    completeItem(db, lorna, mine("Done yesterday", "2026-11-18").id, "web");
    vi.setSystemTime(THU);
    const seen = () => listItems(db, jo, list.id, { includeCompleted: true }).map((i) => i.title).sort();
    return { db, lorna, fred, jo, list, seen };
  }

  // Her day as Check-ins works it out in the browser (inDayOf), from the
  // rows on the lists the server says it's on, read as `reader` reads them:
  // it must match what the server lets the people she shares it with see.
  function dayOn(db: Db, lorna: string, listIds: string[], reader = lorna) {
    const rows = listIds.flatMap((id) => listItems(db, reader, id, { includeCompleted: true }));
    return inDayOf(rows, lorna, myDayView(db, lorna), (id) => listAssignees(db, reader, id)).map((i) => i.title).sort();
  }

  it("works out her day in the browser as the server shows it, unassigned items included where only she edits", () => {
    const { db, lorna, fred, jo, list, seen } = setup("today");
    // On Week, which Fred edits too, an unassigned item isn't hers.
    addItem(db, lorna, { projectId: list.id, title: "Anyone's today", dueDate: "2026-11-19" }, "web");
    expect(seen()).not.toContain("Anyone's today");
    expect(dayOn(db, lorna, [list.id])).toEqual(seen());
    // On Gym only she edits: Jo views it, and her agent there can't be assigned.
    const gym = createProject(db, lorna, { name: "Gym" }, "web");
    const { agent } = createAgent(db, lorna, { name: "Amp", handle: "amp", url: "https://hooks.example.com/amp" }, "web");
    joinList(db, lorna, agent.id, gym.id, "editor", "web");
    inviteMember(db, lorna, gym.id, "jo", "web", "viewer", { onlyMine: true, within: "today" });
    acceptInvite(db, jo, gym.id, "web");
    addItem(db, lorna, { projectId: gym.id, title: "Run", dueDate: "2026-11-19", subItems: ["Stretch"] }, "web");
    const swim = addItem(db, lorna, { projectId: gym.id, title: "Swim", dueDate: "2026-11-25" }, "web");
    const onGym = () => listItems(db, jo, gym.id, { includeCompleted: true }).map((i) => i.title).sort();
    expect(onGym()).toEqual(["Run", "Stretch"]);
    expect(dayOn(db, lorna, [gym.id])).toEqual(onGym());
    // Brought into today, it joins both, as the Brief would move it.
    updateItem(db, lorna, swim.id, { dueDate: "2026-11-19" }, "web");
    expect(onGym()).toEqual(["Run", "Stretch", "Swim"]);
    expect(dayOn(db, lorna, [gym.id])).toEqual(onGym());
    // Once Fred edits there too, no unassigned item counts as hers on either side.
    inviteMember(db, lorna, gym.id, "fred", "web", "editor");
    acceptInvite(db, fred, gym.id, "web");
    expect(onGym()).toEqual([]);
    expect(dayOn(db, lorna, [gym.id])).toEqual([]);
  });

  // Random boards, from a fixed seed so a failure repeats: whatever the
  // lists, people and items, the browser's day (inDayOf) is exactly what the
  // server lets Jo see of it (limitedSees), either side of her 4am.
  it("works out her day in the browser as the server shows it, on random boards", () => {
    let seed = 20261207;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)];
    const chance = (p: number) => random() < p;
    const day = (at: number, n: number) => new Date(at + n * 86_400_000).toISOString().slice(0, 10);

    for (let board = 0; board < 15; board++) {
      const startSeed = seed;
      const zone = pick(["Europe/London", "America/New_York", "Asia/Tokyo"]);
      const within = pick(["today", "week"] as const);
      // Any hour of any day of some week, so both windows cross their edges.
      const base = Date.parse("2026-11-16T00:00:00Z") + Math.floor(random() * 7 * 24) * 3_600_000;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(base);
      const { db } = createTestDb();
      const lorna = createTestUser(db, { username: "lorna", name: "Lorna" });
      const fred = createTestUser(db, { username: "fred", name: "Fred" });
      const jo = createTestUser(db, { username: "jo", name: "Jo" });
      db.update(users).set({ timeZone: zone }).where(eq(users.id, lorna)).run();

      // Hers alone or with Fred editing; one in a Space Fred edits or only
      // views; and Fred's, where she edits. Her agent sometimes edits hers.
      const own = createProject(db, lorna, { name: "Own" }, "web");
      if (chance(0.5)) {
        inviteMember(db, lorna, own.id, "fred", "web", pick(["editor", "viewer"] as const));
        acceptInvite(db, fred, own.id, "web");
      }
      if (chance(0.4)) {
        const { agent } = createAgent(db, lorna, { name: "Amp", handle: "amp", url: "https://hooks.example.com/amp" }, "web");
        joinList(db, lorna, agent.id, own.id, "editor", "web");
      }
      const space = createSpace(db, lorna, { name: "Fam" }, "web");
      inviteSpaceMember(db, lorna, space.id, "fred", "web", pick(["member", "viewer"] as const));
      acceptSpaceInvite(db, fred, space.id, "web");
      const inSpace = createProject(db, lorna, { name: "Home", spaceId: space.id }, "web");
      const his = createProject(db, fred, { name: "His" }, "web");
      inviteMember(db, fred, his.id, "lorna", "web", "editor");
      acceptInvite(db, lorna, his.id, "web");

      for (const list of [own, inSpace, his]) {
        const owner = list.userId;
        const editors = listAssignees(db, owner, list.id).filter((a) => a.canEdit).map((a) => a.userId);
        // Any item with room under it: checklists go three levels deep.
        const roomy: { id: string; depth: number }[] = [];
        for (let i = 0; i < 4 + Math.floor(random() * 6); i++) {
          const parent = roomy.length && chance(0.4) ? pick(roomy) : undefined;
          const parentId = parent?.id;
          const dueDate = chance(0.3) ? undefined : day(base, Math.floor(random() * 14) - 5);
          const dueFrom = dueDate && chance(0.2) ? day(Date.parse(dueDate), -1 - Math.floor(random() * 4)) : undefined;
          const added = addItem(
            db,
            owner,
            { projectId: list.id, title: `${list.name} ${i}`, parentId, dueDate, dueFrom, assigneeIds: editors.filter(() => chance(0.4)) },
            "web",
          );
          const depth = parent ? parent.depth + 1 : 0;
          if (depth < 2) roomy.push({ id: added.id, depth });
          // Finished any time in the last ten days, up to now.
          if (chance(0.3)) {
            db.update(items).set({ completedAt: base - Math.floor(random() * 10 * 86_400_000) }).where(eq(items.id, added.id)).run();
          }
        }
      }

      // Her day, shared with Jo from each place.
      inviteMember(db, lorna, own.id, "jo", "web", "viewer", { onlyMine: true, within });
      acceptInvite(db, jo, own.id, "web");
      inviteSpaceMember(db, lorna, space.id, "jo", "web", "viewer", { onlyMine: true, within });
      acceptSpaceInvite(db, jo, space.id, "web");
      inviteMember(db, lorna, his.id, "jo", "web", "viewer", { onlyMine: true, within });
      acceptInvite(db, jo, his.id, "web");

      const turnover = nextDayStartIn(zone, base);
      for (const at of [base, turnover - 60_000, turnover]) {
        vi.setSystemTime(at);
        const listIds = myDayView(db, lorna).listIds;
        expect(listIds.sort(), `board ${board}, seed ${startSeed}`).toEqual([own.id, inSpace.id, his.id].sort());
        for (const list of [own, inSpace, his]) {
          const seen = listItems(db, jo, list.id, { includeCompleted: true }).map((i) => i.title).sort();
          expect(dayOn(db, lorna, [list.id]), `board ${board}, seed ${startSeed}, ${list.name} at ${new Date(at).toISOString()} (${zone}, ${within})`).toEqual(seen);
        }
      }
      vi.useRealTimers();
    }
    // A fresh database per board, with its migrations, takes a while.
  }, 30_000);

  it("shows today's: due, overdue, a span that's begun, and done today, by her clock", () => {
    const { seen } = setup("today");
    expect(seen()).toEqual(["Done early", "Due today", "Kitchen", "Overdue", "This week span", "Tidy"]);
    // 3:59am on Friday in London is still her Thursday; at 4am it's Friday.
    vi.setSystemTime(Date.parse("2026-11-20T03:59:00Z"));
    expect(seen()).toContain("Done early");
    vi.setSystemTime(Date.parse("2026-11-20T04:00:00Z"));
    expect(seen()).toEqual(["Due today", "Kitchen", "Overdue", "This week span", "Tidy", "Tomorrow"]);
  });

  it("goes by her time zone, not the server's or Jo's", () => {
    // 5am UTC on Friday, already Friday by the server, is still Thursday
    // midnight (before her 4am) in New York.
    const { seen } = setup("today", "America/New_York");
    vi.setSystemTime(Date.parse("2026-11-20T05:00:00Z"));
    expect(seen()).toContain("Due today");
    expect(seen()).not.toContain("Tomorrow");
  });

  it("shows this week's, Monday to Sunday, and done this week", () => {
    const { db, lorna, jo, list, seen } = setup("week");
    expect([...limitedListsById(db, jo)]).toEqual([
      // From 4am on her Monday, to her next 4am, in London, when what Jo's shown changes.
      [list.id, { personId: lorna, username: "lorna", name: "Lorna", image: null, within: "week", day: "2026-11-16", startsAt: Date.parse("2026-11-16T04:00:00Z"), today: "2026-11-19", turnsAt: Date.parse("2026-11-20T04:00:00Z") }],
    ]);
    expect(seen()).toEqual([
      "Done early", "Done yesterday", "Due today", "Kitchen", "Overdue", "Sunday", "This week span", "Tidy", "Tomorrow",
    ]);
  });

  it("says it's her day or week when Jo's invited, joins and is changed", () => {
    const { db, lorna, jo, list } = setup("today");
    const said = (u: string) => listNotifications(db, u).map((n) => plainText(n.parts));
    expect(said(jo)).toContain('Lorna invited you to "Week" as a viewer of @lorna\'s day');
    expect(said(lorna)).toContain('Jo joined "Week" as a viewer of your day');
    setMemberRole(db, lorna, list.id, jo, "viewer", "web", undefined, "week");
    expect(listAudit(db, lorna, { projectId: list.id }).map((e) => e.detail)).toContainEqual(
      expect.stringMatching(/seeing only @lorna's week/),
    );
  });

  it("shows her note's words or mood only as she chose, for her today, once Kim's joined", () => {
    const { db, lorna, jo } = setup("today");
    const kim = createTestUser(db, { username: "kim" });
    const home = createProject(db, lorna, { name: "Home" }, "web");
    inviteMember(db, lorna, home.id, "kim", "web", "viewer", { onlyMine: true, within: "today", shareMood: true });
    // Jo has her day, but not her note: nothing of it.
    setDayNote(db, lorna, "2026-11-18", "Unwell — yesterday's");
    setDayNote(db, lorna, "2026-11-19", "Tired, Busy — long day at work");
    expect(sharedDayNote(db, jo, lorna)).toEqual({ note: null, mood: [], wrapUp: null });
    // Kim's invite is pending until she accepts.
    expect(sharedDayNote(db, kim, lorna)).toEqual({ note: null, mood: [], wrapUp: null });
    acceptInvite(db, kim, home.id, "web");
    expect(sharedDayNote(db, kim, lorna)).toEqual({ note: null, mood: ["Busy", "Tired"], wrapUp: null });
    // A share that allows more wins.
    const away = createProject(db, lorna, { name: "Away" }, "web");
    inviteMember(db, lorna, away.id, "kim", "web", "viewer", { onlyMine: true, within: "week", shareNote: true });
    acceptInvite(db, kim, away.id, "web");
    expect(sharedDayNote(db, kim, lorna)).toEqual({ note: "long day at work", mood: ["Busy", "Tired"], wrapUp: null });
    // Once she closes the day, how it went shows beside the note, as much of it as each share allows.
    closeDay(db, lorna, "2026-11-18", "Rough day — yesterday's close", "web", 1);
    expect(sharedDayNote(db, kim, lorna).wrapUp).toBeNull();
    closeDay(db, lorna, "2026-11-19", "Got a lot done, Tired — did the bottles", "web", 5);
    closeDay(db, lorna, "2026-11-19", "Good day — changed my mind", "web", 9);
    expect(sharedDayNote(db, kim, lorna).wrapUp).toEqual({ note: "changed my mind", mood: ["Good day"], closedAt: 5 });
    expect(sharedDayNote(db, jo, lorna).wrapUp).toBeNull();
    // Only while it's a day share: shown everything instead, it stops.
    setMemberRole(db, lorna, away.id, kim, "viewer", "web", false);
    setMemberRole(db, lorna, home.id, kim, "viewer", "web", false);
    expect(sharedDayNote(db, kim, lorna)).toEqual({ note: null, mood: [], wrapUp: null });
  });

  it("shows the tags she kept as her own in her mood, until she takes one off", () => {
    const { db, lorna } = setup("today");
    const kim = createTestUser(db, { username: "kim" });
    const home = createProject(db, lorna, { name: "Home" }, "web");
    inviteMember(db, lorna, home.id, "kim", "web", "viewer", { onlyMine: true, within: "today", shareMood: true });
    acceptInvite(db, kim, home.id, "web");
    // Kept as typed by Claude, tidied; presets and repeats aren't kept again, nor what can't be a tag.
    expect(keepDayTags(db, lorna, ["wound  up", "Tired", "Wound up", "On call, again", "Hospital — ward"])).toEqual(["Wound up"]);
    setDayNote(db, lorna, "2026-11-19", "Wound up, Tired — the Q3 report");
    // Her own come after the presets, as the board shows them; the words stay hers.
    expect(sharedDayNote(db, kim, lorna)).toEqual({ note: null, mood: ["Tired", "Wound up"], wrapUp: null });
    // Taken off, it's remembered so it isn't suggested again, and her note reads as all words, so none of it shows.
    expect(removeDayTag(db, lorna, "WOUND UP")).toEqual([]);
    expect(getDayTags(db, lorna)).toEqual({ own: [], removed: ["Wound up"] });
    expect(sharedDayNote(db, kim, lorna).mood).toEqual([]);
    // Kept again, it's no longer one she took off.
    keepDayTags(db, lorna, ["Wound up"]);
    expect(getDayTags(db, lorna)).toEqual({ own: ["Wound up"], removed: [] });
  });

  it("keeps at most eight tags of her own", () => {
    const { db, lorna } = setup("today");
    const nine = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India"];
    expect(keepDayTags(db, lorna, nine)).toEqual(nine.slice(0, 8));
    expect(keepDayTags(db, lorna, ["Juliet"])).toEqual(nine.slice(0, 8));
  });

  it("stops showing her note once the day share ends, even when another day share is set later", () => {
    const { db, lorna, jo } = setup("today");
    const sam = createTestUser(db, { username: "sam" });
    setDayNote(db, lorna, "2026-11-19", "Tired — private words");
    const home = createProject(db, lorna, { name: "Home" }, "web");
    inviteMember(db, lorna, home.id, "jo", "web", "viewer", { onlyMine: true, within: "today", shareNote: true, shareMood: true });
    acceptInvite(db, jo, home.id, "web");
    expect(sharedDayNote(db, jo, lorna).note).toBe("private words");
    // Shown everything, then her week again: not opted in again.
    setMemberRole(db, lorna, home.id, jo, "viewer", "web", false);
    setMemberRole(db, lorna, home.id, jo, "viewer", "web", true, "week");
    expect(sharedDayNote(db, jo, lorna)).toEqual({ note: null, mood: [], wrapUp: null });

    // In a Space, another admin can't revive it, nor take it over as theirs.
    const space = createSpace(db, lorna, { name: "Fam" }, "web");
    inviteSpaceMember(db, lorna, space.id, "sam", "web", "member");
    acceptSpaceInvite(db, sam, space.id, "web");
    setSpaceMemberRole(db, lorna, space.id, sam, "admin", "web");
    inviteSpaceMember(db, lorna, space.id, "jo", "web", "commenter", { onlyMine: true, within: "today", shareNote: true });
    acceptSpaceInvite(db, jo, space.id, "web");
    expect(sharedDayNote(db, jo, lorna).note).toBe("private words");
    setSpaceMemberRole(db, sam, space.id, jo, "commenter", "web", true, "today");
    setDayNote(db, sam, "2026-11-19", "Sam's own words");
    expect(sharedDayNote(db, jo, lorna)).toEqual({ note: null, mood: [], wrapUp: null });
    expect(sharedDayNote(db, jo, sam)).toEqual({ note: null, mood: [], wrapUp: null });
  });

  it("lists, changes and stops her day shares, and shows her exactly what Jo sees", () => {
    const { db, lorna, jo, list, seen } = setup("today");
    createTestUser(db, { username: "kim", name: "Kim" });
    const space = createSpace(db, lorna, { name: "Fam" }, "web");
    inviteSpaceMember(db, lorna, space.id, "kim", "web", "commenter", { onlyMine: true, within: "week", shareMood: true });
    expect(listDayShares(db, lorna).map((s) => [s.name, s.within, s.note, s.mood, s.pending, s.places.map((p) => p.name)])).toEqual([
      ["Jo", "today", false, false, false, ["Week"]],
      ["Kim", "week", false, true, true, ["Fam"]],
    ]);
    // Her day, as she sees it on Check-ins, is what Jo sees: Kim's week
    // doesn't count until she's accepted, nor does the mood Kim would see.
    // Nor a list Jo hasn't accepted yet.
    const gym = createProject(db, lorna, { name: "Gym" }, "web");
    addItem(db, lorna, { projectId: gym.id, title: "Gym today", assigneeIds: [lorna], dueDate: "2026-11-19" }, "web");
    inviteMember(db, lorna, gym.id, "jo", "web", "viewer", { onlyMine: true, within: "today" });
    setDayNote(db, lorna, "2026-11-19", "Tired — words");
    const mine = myDayView(db, lorna);
    expect([mine.within, mine.note, mine.mood]).toEqual(["today", null, []]);
    expect(dayOn(db, lorna, mine.listIds)).toEqual(seen());

    updateDayShare(db, lorna, jo, { within: "week", note: true }, "web");
    expect(seen()).toContain("Tomorrow");
    expect(myDayView(db, lorna).within).toBe("week");
    expect(dayOn(db, lorna, myDayView(db, lorna).listIds)).toEqual(seen());
    expect(sharedDayNote(db, jo, lorna)).toEqual({ note: "words", mood: [], wrapUp: null });
    expect(listAudit(db, lorna, { projectId: list.id }).map((r) => plainText(r.parts ?? []))).toContainEqual(expect.stringContaining("with the day note"));
    updateDayShare(db, lorna, jo, { note: false }, "web");
    expect(sharedDayNote(db, jo, lorna).note).toBeNull();
    expect(seen()).toContain("Tomorrow");

    stopDayShare(db, lorna, jo, "web");
    expect(listDayShares(db, lorna).map((s) => s.name)).toEqual(["Kim"]);
    expect(() => listItems(db, jo, list.id)).not.toThrow();
    expect(listItems(db, jo, list.id)).toEqual([]);
    expect(() => updateDayShare(db, jo, lorna, { within: "today" }, "web")).toThrow(/don't share your day/);
  });

  it("lets her change or stop her day share in a Space she no longer runs", () => {
    const { db, lorna, list } = setup("today");
    const bob = createTestUser(db, { username: "bob" });
    const kim = createTestUser(db, { username: "kim", name: "Kim" });
    const space = createSpace(db, bob, { name: "Fam" }, "web");
    inviteSpaceMember(db, bob, space.id, "lorna", "web", "member");
    acceptSpaceInvite(db, lorna, space.id, "web");
    setSpaceMemberRole(db, bob, space.id, lorna, "admin", "web");
    inviteSpaceMember(db, lorna, space.id, "kim", "web", "commenter", { onlyMine: true, within: "today" });
    inviteMember(db, lorna, list.id, "kim", "web", "commenter", { onlyMine: true, within: "today" });
    setSpaceMemberRole(db, bob, space.id, lorna, "member", "web");

    updateDayShare(db, lorna, kim, { within: "week" }, "web");
    expect(listDayShares(db, lorna).find((s) => s.name === "Kim")?.within).toBe("week");
    // Only what of her day is shared, not Kim's role.
    expect(() => setSpaceMemberRole(db, lorna, space.id, kim, "viewer", "web")).toThrow(/only a space admin/);
    // Nor her day into all her items, for good.
    expect(() => setSpaceMemberRole(db, lorna, space.id, kim, "commenter", "web", true, null)).toThrow(/only a space admin/);
    stopDayShare(db, lorna, kim, "web");
    expect(listDayShares(db, lorna).map((s) => s.name)).toEqual(["Jo"]);
  });

  it("lets an editor share her own day on someone else's list: just her items, the owner told, until she's off it", () => {
    const { db, lorna, fred, jo, seen: onWeek } = setup("today");
    const kim = createTestUser(db, { username: "kim", name: "Kim" });
    const home = createProject(db, fred, { name: "Home" }, "web");
    inviteMember(db, fred, home.id, "lorna", "web", "editor");
    acceptInvite(db, lorna, home.id, "web");
    inviteMember(db, fred, home.id, "kim", "web", "commenter");
    acceptInvite(db, kim, home.id, "web");
    const today = "2026-11-19";
    const add = (title: string, who: string, parentId?: string) =>
      addItem(db, fred, { projectId: home.id, title, assigneeIds: [who], dueDate: today, ...(parentId ? { parentId } : {}) }, "web");
    add("Lorna's errand", lorna);
    const chores = add("Fred's chores", fred);
    add("Lorna's bit", lorna, chores.id);
    add("Fred's bit", fred, chores.id);
    const task = add("Lorna's task", lorna);
    add("Fred helps", fred, task.id);
    add("Fred's own", fred);

    // Kim only comments there, so it isn't hers to share.
    expect(() => inviteMember(db, kim, home.id, "jo", "web", "commenter", { onlyMine: true, within: "today" })).toThrow(/only the list owner/);
    // Nor can Lorna share more than her day.
    expect(() => inviteMember(db, lorna, home.id, "jo", "web", "commenter", { onlyMine: true })).toThrow(/only the list owner/);
    inviteMember(db, lorna, home.id, "jo", "web", "commenter", { onlyMine: true, within: "today" });
    expect(listNotifications(db, fred).map((n) => plainText(n.parts))).toContainEqual(expect.stringContaining("Jo"));
    acceptInvite(db, jo, home.id, "web");

    const seen = () => listItems(db, jo, home.id, { includeCompleted: true }).map((i) => i.title).sort();
    // Her items only: not Fred's item her sub-item sits under, just its title.
    expect(seen()).toEqual(["Lorna's bit", "Lorna's errand", "Lorna's task"]);
    expect(hiddenParentTitles(db, jo)[chores.id]).toBe("Fred's chores");
    expect(() => addComment(db, jo, chores.id, "hi", "web")).toThrow();
    expect(dayOn(db, lorna, myDayView(db, lorna).listIds)).toEqual([...onWeek(), ...seen()].sort());

    // Nor through the item's own view, or its history.
    expect(getItemWithSubItems(db, jo, chores.id)).toEqual([]);
    // Her sub-item there still updates live for Jo, as a group of its own.
    const bit = listItems(db, jo, home.id).filter((i) => i.title === "Lorna's bit").map((i) => i.id);
    expect(readGroups(db, jo, bit).items.map((i) => i.title)).toEqual(["Lorna's bit"]);
    expect(listAudit(db, jo, { itemId: task.id }).map((r) => plainText(r.parts ?? [])).join()).not.toContain("Fred helps");
    // Her undated item doesn't land in her day by Fred's sub-item under it.
    const undated = addItem(db, fred, { projectId: home.id, title: "Lorna undated", assigneeIds: [lorna] }, "web");
    add("Fred's today", fred, undated.id);
    expect(seen()).not.toContain("Lorna undated");
    // An unassigned step goes with its item: under a joint one of hers it's
    // hers, and brings it into her day, though it's due at the weekend; under
    // Fred's it stays his.
    const hall = addItem(db, fred, { projectId: home.id, title: "Sort the hall", assigneeIds: [fred, lorna], dueFrom: "2026-11-21", dueDate: "2026-11-22" }, "web");
    addItem(db, fred, { projectId: home.id, title: "List what to store", parentId: hall.id, dueDate: today }, "web");
    addItem(db, fred, { projectId: home.id, title: "Fred's loose step", parentId: chores.id, dueDate: today }, "web");
    expect(seen()).toEqual(expect.arrayContaining(["Sort the hall", "List what to store"]));
    expect(seen()).not.toContain("Fred's loose step");
    expect(dayOn(db, lorna, myDayView(db, lorna).listIds)).toEqual(expect.arrayContaining(["Sort the hall", "List what to store"]));
    // A card of hers under Fred's step in her plan: what's read above it
    // skips the step she can't see, not the plan at the top.
    const plan = add("Lorna's plan", lorna);
    const step = add("Fred's step", fred, plan.id);
    add("Lorna's card", lorna, step.id);
    const card = listItems(db, jo, home.id).filter((i) => i.title === "Lorna's card");
    expect([...withItemsAbove(db, jo, card).values()].map((i) => i.title).sort()).toEqual(["Lorna's card", "Lorna's plan"]);

    // She manages it like any day share of hers; Fred can still remove Jo.
    expect(listDayShares(db, lorna).find((s) => s.name === "Jo")?.places.map((p) => p.name)).toEqual(["Week", "Home"]);
    expect(() => setMemberRole(db, lorna, home.id, jo, "viewer", "web")).toThrow(/only the list owner/);
    expect(() => setMemberRole(db, lorna, home.id, jo, "commenter", "web", undefined, null)).toThrow(/only the list owner/);
    // Fred's list shows whose day Jo sees: Lorna's, not his.
    expect(listMembers(db, fred, home.id).find((m) => m.userId === jo)?.sharerName).toBe("Lorna");

    // Nor can Fred keep Sam to all his items, on every day: that's no longer a thing.
    const sam = createTestUser(db, { username: "sam", name: "Sam" });
    inviteMember(db, lorna, home.id, "sam", "web", "viewer", { onlyMine: true, within: "today" });
    expect(() => setMemberRole(db, fred, home.id, sam, "viewer", "web", true)).toThrow(/share your day/);
    expect(listDayShares(db, fred)).toEqual([]);

    // Off the list, her shares end there: Jo and Sam leave it, and the log says so.
    removeMember(db, fred, home.id, lorna, "web");
    expect(listAccess(db, jo, home.id)).toBeNull();
    expect(listDayShares(db, lorna).find((s) => s.name === "Jo")?.places.map((p) => p.name)).toEqual(["Week"]);
    expect(listAudit(db, fred, { projectId: home.id }).map((r) => plainText(r.parts ?? []))).toContainEqual(
      expect.stringContaining("stopped sharing their day with 2 people"),
    );
  });

  it("shows her day on the lists Fred already sees whole too, without her picking them", () => {
    const { db, lorna, fred, jo, list, seen } = setup("today");
    // She shares her day with Fred from Gym; Week, which he edits, isn't picked.
    const gym = createProject(db, lorna, { name: "Gym" }, "web");
    addItem(db, lorna, { projectId: gym.id, title: "Gym today", assigneeIds: [lorna], dueDate: "2026-11-19" }, "web");
    inviteMember(db, lorna, gym.id, "fred", "web", "viewer", { onlyMine: true, within: "today" });
    acceptInvite(db, fred, gym.id, "web");
    // His own list she's on, which Jo can't see.
    const home = createProject(db, fred, { name: "Home" }, "web");
    inviteMember(db, fred, home.id, "lorna", "web", "editor");
    acceptInvite(db, lorna, home.id, "web");
    addItem(db, fred, { projectId: home.id, title: "Lorna's errand", assigneeIds: [lorna], dueDate: "2026-11-19" }, "web");
    addItem(db, fred, { projectId: home.id, title: "Fred's errand", assigneeIds: [fred], dueDate: "2026-11-19" }, "web");
    const onWhole = (viewer: string) => dayOn(db, lorna, dayOnWholeLists(db, viewer, lorna), viewer);

    // Her today on Week and Home, as Jo's limited share sees it on Week: not
    // Fred's items, nor hers due later.
    expect(onWhole(fred)).toEqual([...seen(), "Lorna's errand"].sort());
    // Jo sees no list whole: nothing more than what's shared with her.
    expect(onWhole(jo)).toEqual([]);
    // Her own Check-ins show her what each of them sees.
    expect(dayOn(db, lorna, myDayView(db, lorna).listIds)).toEqual([...seen(), "Gym today", "Lorna's errand"].sort());
    // An archived list isn't on anyone's day.
    updateProject(db, lorna, list.id, { status: "archived" }, "web");
    expect(onWhole(fred)).toEqual(["Lorna's errand"]);
    // With Gym, her one pick for Fred, archived too, he has no card for her,
    // so her own Check-ins don't claim he sees her errand.
    updateProject(db, lorna, list.id, { status: "active" }, "web");
    updateProject(db, lorna, gym.id, { status: "archived" }, "web");
    expect(dayOn(db, lorna, myDayView(db, lorna).listIds)).toEqual([...seen(), "Gym today"].sort());
  });

  it("shares her day with Fred, on the list he already sees whole, with nothing picked, once he accepts", () => {
    const { db, lorna, fred, jo, list, seen } = setup("today");
    const kim = createTestUser(db, { username: "kim" });
    setDayNote(db, lorna, "2026-11-19", "Tired — private words");
    const said = (userId: string) => listAudit(db, userId).map((r) => plainText(r.parts ?? []));
    // Nothing to show Kim without picking a place, nor anyone twice.
    expect(listsSharedWhole(db, lorna, kim)).toEqual([]);
    expect(() => shareDay(db, lorna, { person: "kim", within: "today" }, "web")).toThrow(/don't share any lists/);
    expect(() => shareDay(db, lorna, { person: "jo", within: "today" }, "web")).toThrow(/already share your day/);
    expect(listsSharedWhole(db, lorna, fred).map((l) => l.name)).toEqual(["Week"]);

    shareDay(db, lorna, { person: "fred", within: "today", mood: true }, "web");
    expect(() => shareDay(db, lorna, { person: "fred", within: "week" }, "web")).toThrow(/already share your day/);
    // Pending: on her list as waiting, on his Check-ins to accept, not yet a card.
    expect(listDayShares(db, lorna).find((s) => s.personId === fred)).toMatchObject({ pending: true, withoutPlaces: true, places: [], mood: true });
    expect(pendingDayShares(db, fred).map((d) => [d.name, d.within, d.places])).toEqual([["Lorna", "today", []]]);
    expect(daysSharedWhole(db, fred)).toEqual([]);
    expect(sharedDayNote(db, fred, lorna)).toEqual({ note: null, mood: [], wrapUp: null });
    expect(listNotifications(db, fred).map((n) => plainText(n.parts))).toContainEqual("Lorna wants to share today with you");
    expect(said(lorna)).toContainEqual("shared today with @fred, with the day mood");

    acceptDayShare(db, fred, lorna, "web");
    expect(pendingDayShares(db, fred)).toEqual([]);
    // From 4am on her day, by her clock: a day card's progress counts what's finished since.
    expect(daysSharedWhole(db, fred).map((d) => [d.name, d.within, d.day, d.startsAt])).toEqual([
      ["Lorna", "today", "2026-11-19", Date.parse("2026-11-19T04:00:00Z")],
    ]);
    expect(sharedDayNote(db, fred, lorna)).toEqual({ note: null, mood: ["Tired"], wrapUp: null });
    // Her own Check-ins show what he sees: her today on Week, as Jo's share does.
    expect(dayOn(db, lorna, myDayView(db, lorna).listIds)).toEqual(seen());
    expect(listNotifications(db, lorna).map((n) => plainText(n.parts))).toContainEqual("Fred accepted your shared day");

    updateDayShare(db, lorna, fred, { within: "week", note: true }, "web");
    expect(daysSharedWhole(db, fred)[0].within).toBe("week");
    expect(sharedDayNote(db, fred, lorna).note).toBe("private words");
    expect(said(lorna)).toContainEqual("changed what @fred sees of their day, to this week, with the day note");

    // He stops seeing it: it ends for both, and he keeps Week whole.
    leaveDayShare(db, fred, lorna, "web");
    expect(listDayShares(db, lorna).map((s) => s.name)).toEqual(["Jo"]);
    expect(daysSharedWhole(db, fred)).toEqual([]);
    expect(listItems(db, fred, list.id).length).toBeGreaterThan(0);
    expect(said(fred)).toContainEqual("stopped seeing @lorna's day");
    // Shared again, he can decline it.
    shareDay(db, lorna, { person: "fred", within: "today" }, "web");
    declineDayShare(db, fred, lorna, "web");
    expect(listDayShares(db, lorna).map((s) => s.name)).toEqual(["Jo"]);

    // A Space they're both in shows whole, its lists under it; one Jo sees only Lorna's day in doesn't.
    const fam = createSpace(db, lorna, { name: "Fam" }, "web");
    inviteSpaceMember(db, lorna, fam.id, "fred", "web", "member");
    acceptSpaceInvite(db, fred, fam.id, "web");
    inviteSpaceMember(db, lorna, fam.id, "jo", "web", "commenter", { onlyMine: true, within: "today" });
    const chores = createProject(db, lorna, { name: "Chores" }, "web");
    setProjectSpace(db, lorna, chores.id, fam.id, "web");
    const shown = alreadyShared(db, lorna, fred);
    expect(shown.spaces.map((sp) => sp.id)).toEqual([fam.id]);
    expect(shown.lists.map((l) => [l.id, l.spaceId])).toEqual([
      [chores.id, fam.id],
      [list.id, null],
    ]);
    expect(alreadyShared(db, lorna, jo).spaces).toEqual([]);
  });

  it("asks Fred to accept her day once, places she picks for it included, not on his board's invites", () => {
    const { db, lorna, fred } = setup("today");
    const gym = createProject(db, lorna, { name: "Gym" }, "web");
    addItem(db, lorna, { projectId: gym.id, title: "Gym today", assigneeIds: [lorna], dueDate: "2026-11-19" }, "web");
    invitePeople(db, lorna, { people: ["fred"], places: [{ kind: "list", id: gym.id, role: "commenter", onlyMine: true, within: "today" }] }, "web");
    expect(listPendingInvites(db, fred)).toEqual([]);
    expect(pendingDayShares(db, fred).map((d) => [d.name, d.places])).toEqual([["Lorna", ["Gym"]]]);
    acceptDayShare(db, fred, lorna, "web");
    expect(pendingDayShares(db, fred)).toEqual([]);
    expect(listItems(db, fred, gym.id).map((i) => i.title)).toEqual(["Gym today"]);
    expect(() => acceptDayShare(db, fred, lorna, "web")).toThrow(/no shared day waiting/);
  });

  it("is kept with a role change, cleared with the limit, and needs one", () => {
    const { db, lorna, jo, list, seen } = setup("today");
    setMemberRole(db, lorna, list.id, jo, "commenter", "web");
    expect(seen()).not.toContain("Tomorrow");
    setMemberRole(db, lorna, list.id, jo, "commenter", "web", undefined, "week");
    expect(seen()).toContain("Tomorrow");
    setMemberRole(db, lorna, list.id, jo, "commenter", "web", false);
    expect(seen()).toContain("No date");
    expect(() => setMemberRole(db, lorna, list.id, jo, "commenter", "web", undefined, "today")).toThrow(/just your items/);
  });
});
