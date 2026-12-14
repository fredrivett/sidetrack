import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { canSeeItem, listAccess } from "./access";
import {
  ACTIVITY_DAYS,
  agentActivity,
  agentRequest,
  answerJoinRequest,
  createAgent,
  createAppAgent,
  deleteAgent,
  joinList,
  listAgents,
  listJoinRequests,
  agentTarget,
  rotateAgentKey,
  setAgentUrl,
  testRequest,
} from "./agents";
import { verifyApiKey } from "./api-keys";
import { users } from "./auth-schema";
import { listAudit } from "./audit";
import { auditLog } from "./schema";
import { addComment } from "./comments";
import { startWork } from "./agentSessions";
import { inviteByEmail } from "./invitations";
import { addItem, getItem, listItems, updateItem } from "./items";
import {
  acceptInvite,
  findUserByHandle,
  inviteMember,
  listAssignees,
  listCollaborators,
  listPendingInvites,
  removeMember,
  setMemberRole,
} from "./members";
import { listNotifications } from "./notifications";
import { createProject, getProject, listProjects } from "./projects";
import { acceptSpaceInvite, createSpace, inviteSpaceMember, removeSpaceMember, setProjectSpace } from "./spaces";
import { createTestDb, createTestUser } from "./test-helpers";
import { getUserNumber, setUsername } from "./users";

const URL = "https://hooks.example.com/claude";

/** fred, with his own list, and lorna's list he edits; his agent Claude on neither yet. */
function seed() {
  const { db } = createTestDb();
  const fred = createTestUser(db, { username: "fred" });
  const lorna = createTestUser(db, { username: "lorna" });
  const own = createProject(db, fred, { name: "Sidetrack" }, "web");
  const private_ = createProject(db, fred, { name: "Private" }, "web");
  const hers = createProject(db, lorna, { name: "Home" }, "web");
  inviteMember(db, lorna, hers.id, "fred", "web");
  acceptInvite(db, fred, hers.id, "web");
  const secret = addItem(db, fred, { projectId: private_.id, title: "Diary" }, "web");
  const created = createAgent(db, fred, { name: "Claude", handle: "Claude", url: URL }, "web");
  return { db, fred, lorna, own, private_, hers, secret, claude: created.agent.id, key: created.key, secretKey: created.secret };
}

describe("creating an agent", () => {
  it("makes a principal with its own key, handle and secret, that sees nothing yet", () => {
    const { db, fred, claude, key, secretKey } = seed();
    expect(secretKey).toMatch(/^[0-9a-f]{64}$/);
    // Its key is its own, not fred's: requests with it act as the agent.
    expect(verifyApiKey(db, key)).toMatchObject({ userId: claude, name: "Claude" });
    expect(listProjects(db, claude)).toEqual([]);
    expect(listAgents(db, fred)).toEqual([
      expect.objectContaining({ id: claude, handle: "claude", fullHandle: "fred/claude", lists: [], lastDelivery: null }),
    ]);
    // Not a person: no signup number.
    expect(getUserNumber(db, claude)).toBeNull();
    expect(listAudit(db, fred)[0]).toMatchObject({ entityType: "agent", detail: 'made agent "Claude" (@fred/claude)' });
  });

  it("without a delivery URL, calls Sidetrack with its key but is never sent anything", () => {
    const { db, fred, own, hers } = seed();
    const made = createAgent(db, fred, { name: "Claude Code", handle: "claude_code" }, "web");
    expect(made.agent).toMatchObject({ fullHandle: "fred/claude_code", reachable: false });
    expect(verifyApiKey(db, made.key)).toMatchObject({ userId: made.agent.id });
    expect(agentRequest(db, made.agent.id, "x", { type: "test", agent: "fred/claude_code" })).toBeNull();
    expect(() => testRequest(db, fred, made.agent.id)).toThrow(/no delivery URL/);
    // One made for an app takes the next free handle.
    expect(createAppAgent(db, fred, "Claude Code", "web").agent).toMatchObject({ name: "Claude Code", app: "Claude Code", fullHandle: "fred/claude_code2", reachable: false });
    // It joins the lists picked for it with all its owner can do there:
    // at once on his own, and asking lorna on hers, where he edits.
    // A list picked twice is joined once.
    const cursor = createAppAgent(db, fred, "Cursor", "web", [own.id, hers.id, own.id]).agent;
    expect(cursor.fullHandle).toBe("fred/cursor");
    expect(cursor.lists.map((l) => [l.projectId, l.role, l.status])).toEqual(
      expect.arrayContaining([
        [own.id, "editor", "accepted"],
        [hers.id, "editor", "pending"],
      ]),
    );
  });

  it("gives a first delivery URL a new signing secret, shown once, and keeps it when the URL changes", () => {
    const { db, fred } = seed();
    const made = createAgent(db, fred, { name: "Amp", handle: "amp" }, "web");
    const first = setAgentUrl(db, fred, made.agent.id, "https://hooks.example.com/a", "web");
    // The secret made with it was never shown, so it's replaced and returned.
    expect(first.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(first.secret).not.toBe(made.secret);
    expect(agentTarget(db, made.agent.id)?.secret).toBe(first.secret);
    const changed = () =>
      db.select().from(auditLog).where(eq(auditLog.actor, fred)).all()
        .map((r) => r.event as { type: string; what?: string })
        .filter((e) => e.type === "agent.changed")
        .map((e) => e.what)
        // Rows from one transaction share a timestamp, so compare them unordered.
        .sort();
    expect(changed()).toEqual(["secret", "url"]);
    // A changed URL keeps the secret its receiver already checks with.
    expect(setAgentUrl(db, fred, made.agent.id, "https://hooks.example.com/b", "web").secret).toBeNull();
    expect(agentTarget(db, made.agent.id)?.secret).toBe(first.secret);
    expect(changed()).toEqual(["secret", "url", "url"]);
  });

  it("refuses a handle the owner already uses, a bad handle, and http", () => {
    const { db, fred, lorna } = seed();
    expect(() => createAgent(db, fred, { name: "Again", handle: "claude", url: URL }, "web")).toThrow(/already have/);
    // Another owner's agent may share it: the full handle differs.
    expect(createAgent(db, lorna, { name: "Claude", handle: "claude", url: URL }, "web").agent.fullHandle).toBe("lorna/claude");
    expect(() => createAgent(db, fred, { name: "X", handle: "a/b", url: URL }, "web")).toThrow(/handle/);
    expect(() => createAgent(db, fred, { name: "X", handle: "xy", url: URL }, "web")).toThrow(/handle/);
    expect(() => createAgent(db, fred, { name: "X", handle: "plain", url: "http://hooks.example.com" }, "web")).toThrow(/https/);
  });

  it("keeps its full handle in step with its owner's username", () => {
    const { db, fred, claude } = seed();
    setUsername(db, fred, "Freddie", "web");
    expect(listAgents(db, fred)[0].fullHandle).toBe("Freddie/claude");
    expect(db.select().from(users).where(eq(users.id, claude)).get()?.username).toBe("freddie/claude");
  });

  it("replaces its key, so the old one stops working, and its work goes with it", () => {
    const { db, fred, own, claude, key } = seed();
    joinList(db, fred, claude, own.id, "editor", "web");
    const item = addItem(db, fred, { projectId: own.id, title: "Ship it" }, "web");
    const before = verifyApiKey(db, key);
    const first = startWork(db, claude, item.id, {}, { source: "mcp", agent: { keyId: before?.keyId ?? "", name: "Claude" } });
    const { key: next } = rotateAgentKey(db, fred, claude, "web");
    expect(verifyApiKey(db, key)).toBeNull();
    const after = verifyApiKey(db, next);
    expect(after?.userId).toBe(claude);
    // start_work with the new key resumes the same session.
    const resumed = startWork(db, claude, item.id, {}, { source: "mcp", agent: { keyId: after?.keyId ?? "", name: "Claude" } });
    expect(resumed.id).toBe(first.id);
  });
});

describe("joining lists", () => {
  it("joins the owner's own list at once, and sees only that list", () => {
    const { db, fred, own, private_, secret, claude } = seed();
    expect(joinList(db, fred, claude, own.id, "editor", "web")).toEqual({ status: "accepted" });
    expect(listProjects(db, claude).map((p) => p.id)).toEqual([own.id]);
    expect(getProject(db, claude, private_.id)).toBeUndefined();
    expect(getItem(db, claude, secret.id)).toBeUndefined();
    expect(canSeeItem(db, claude, secret.id, private_.id)).toBe(false);
    expect(listItems(db, claude, private_.id)).toEqual([]);
    expect(() => updateItem(db, claude, secret.id, { title: "x" }, "web")).toThrow();
    expect(() => addItem(db, claude, { projectId: private_.id, title: "x" }, "web")).toThrow();
    // It can work on the list it joined.
    const made = addItem(db, claude, { projectId: own.id, title: "From Claude" }, "web");
    expect(getItem(db, fred, made.id)?.title).toBe("From Claude");
  });

  it("waits for the admin on someone else's list, and sees nothing until they accept", () => {
    const { db, fred, lorna, hers, claude } = seed();
    const item = addItem(db, lorna, { projectId: hers.id, title: "Fix tap" }, "web");
    expect(joinList(db, fred, claude, hers.id, "editor", "web")).toEqual({ status: "pending" });
    expect(listProjects(db, claude)).toEqual([]);
    expect(getItem(db, claude, item.id)).toBeUndefined();
    // Its request is the admin's to answer, not its own, nor its owner's.
    expect(() => acceptInvite(db, claude, hers.id, "web")).toThrow(/agents can't/);
    expect(() => answerJoinRequest(db, fred, hers.id, claude, true, "web")).toThrow(/only the list's admin/);
    expect(listPendingInvites(db, claude)).toEqual([]);
    expect(listJoinRequests(db, fred)).toEqual([]);
    expect(listJoinRequests(db, lorna)).toEqual([expect.objectContaining({ agentId: claude, fullHandle: "fred/claude" })]);
    expect(listNotifications(db, lorna)[0]?.parts.map((p) => p.text).join("")).toMatch(/asked for their agent @fred\/claude to join/);

    answerJoinRequest(db, lorna, hers.id, claude, true, "web");
    expect(getItem(db, claude, item.id)?.title).toBe("Fix tap");
    expect(listJoinRequests(db, lorna)).toEqual([]);
  });

  it("goes away when the admin declines", () => {
    const { db, fred, lorna, hers, claude } = seed();
    joinList(db, fred, claude, hers.id, "editor", "web");
    answerJoinRequest(db, lorna, hers.id, claude, false, "web");
    expect(listAgents(db, fred)[0].lists).toEqual([]);
    expect(listProjects(db, claude)).toEqual([]);
  });

  it("never asks for more than the owner has, nor reaches a list they can't open", () => {
    const { db, fred, lorna, hers, claude } = seed();
    setMemberRole(db, lorna, hers.id, fred, "commenter", "web");
    expect(() => joinList(db, fred, claude, hers.id, "editor", "web")).toThrow(/only as commenter/);
    expect(joinList(db, fred, claude, hers.id, "commenter", "web")).toEqual({ status: "pending" });
    const theirs = createProject(db, lorna, { name: "Lorna only" }, "web");
    expect(() => joinList(db, fred, claude, theirs.id, "viewer", "web")).toThrow(/list not found/);
    // Nor someone else's agent.
    expect(() => joinList(db, lorna, claude, theirs.id, "viewer", "web")).toThrow(/agent not found/);
  });
});

describe("an agent never does more than its owner", () => {
  it("can't join a list its owner sees only part of, and leaves one once they do", () => {
    const { db, fred, lorna, hers, claude } = seed();
    const shown = addItem(db, lorna, { projectId: hers.id, title: "Hers", assigneeIds: [lorna] }, "web");
    const other = createProject(db, lorna, { name: "Her week" }, "web");
    inviteMember(db, lorna, other.id, "fred", "web", "viewer", { onlyMine: true, within: "week" });
    acceptInvite(db, fred, other.id, "web");
    expect(listAccess(db, fred, other.id)).toBe("view");
    expect(() => joinList(db, fred, claude, other.id, "viewer", "web")).toThrow(/only part/);

    // On a list fred sees whole, then is limited to lorna's week: it leaves.
    joinList(db, fred, claude, hers.id, "viewer", "web");
    answerJoinRequest(db, lorna, hers.id, claude, true, "web");
    expect(getItem(db, claude, shown.id)).toBeDefined();
    setMemberRole(db, lorna, hers.id, fred, "viewer", "web", true, "week");
    expect(listAccess(db, claude, hers.id)).toBeNull();
    expect(getItem(db, claude, shown.id)).toBeUndefined();
  });


  it("drops to its owner's role, and leaves when they're removed", () => {
    const { db, fred, lorna, hers, claude } = seed();
    joinList(db, fred, claude, hers.id, "editor", "web");
    answerJoinRequest(db, lorna, hers.id, claude, true, "web");
    expect(listAccess(db, claude, hers.id)).toBe("edit");

    setMemberRole(db, lorna, hers.id, fred, "viewer", "web");
    expect(listAccess(db, claude, hers.id)).toBe("view");
    // Nor can the admin raise it past them.
    expect(() => setMemberRole(db, lorna, hers.id, claude, "editor", "web")).toThrow(/owner can't/);

    removeMember(db, lorna, hers.id, fred, "web");
    expect(listAccess(db, claude, hers.id)).toBeNull();
    expect(listAgents(db, fred)[0].lists).toEqual([]);
  });

  it("drops a pending request when its owner can't open the list any more", () => {
    const { db, fred, lorna, hers, claude } = seed();
    joinList(db, fred, claude, hers.id, "editor", "web");
    removeMember(db, lorna, hers.id, fred, "web");
    expect(listJoinRequests(db, lorna)).toEqual([]);
  });

  it("leaves a Space's list when its owner leaves the Space", () => {
    const { db, fred, lorna, claude } = seed();
    const space = createSpace(db, lorna, { name: "Family" }, "web");
    inviteSpaceMember(db, lorna, space.id, "fred", "web");
    acceptSpaceInvite(db, fred, space.id, "web");
    const list = createProject(db, lorna, { name: "Shared" }, "web");
    setProjectSpace(db, lorna, list.id, space.id, "web");
    joinList(db, fred, claude, list.id, "editor", "web");
    answerJoinRequest(db, lorna, list.id, claude, true, "web");
    expect(listAccess(db, claude, list.id)).toBe("edit");

    removeSpaceMember(db, lorna, space.id, fred, "web");
    expect(listAccess(db, claude, list.id)).toBeNull();
  });

  it("takes it off the list and its items when it leaves, is removed or is deleted", () => {
    const { db, fred, lorna, own, hers, claude } = seed();
    joinList(db, fred, claude, own.id, "editor", "web");
    const item = addItem(db, fred, { projectId: own.id, title: "Ship it", assigneeIds: [claude] }, "web");
    removeMember(db, claude, own.id, claude, "web");
    expect(listAccess(db, claude, own.id)).toBeNull();
    expect(getItem(db, fred, item.id)?.assigneeIds).toEqual([]);

    // The list's admin takes it off their list.
    joinList(db, fred, claude, hers.id, "editor", "web");
    answerJoinRequest(db, lorna, hers.id, claude, true, "web");
    removeMember(db, lorna, hers.id, claude, "web");
    expect(listAccess(db, claude, hers.id)).toBeNull();

    joinList(db, fred, claude, own.id, "editor", "web");
    deleteAgent(db, fred, claude, "web");
    expect(listAccess(db, claude, own.id)).toBeNull();
    expect(listAgents(db, fred)).toEqual([]);
    expect(listAudit(db, fred)[0].detail).toBe('deleted agent "Claude" (@fred/claude)');
  });
});

describe("an agent isn't a person", () => {
  it("can't own lists or Spaces, invite anyone, or be found as a person", () => {
    const { db, fred, own, claude } = seed();
    joinList(db, fred, claude, own.id, "editor", "web");
    expect(() => createProject(db, claude, { name: "Mine" }, "web")).toThrow(/agents can't/);
    expect(() => createSpace(db, claude, { name: "Mine" }, "web")).toThrow(/agents can't/);
    expect(() => inviteMember(db, claude, own.id, "lorna", "web")).toThrow(/agents can't/);
    // Nor anyone new by email, with or without places.
    expect(() => inviteByEmail(db, claude, { email: "jo@example.com", places: [] }, "web")).toThrow(/agents can't/);
    // Never invited, suggested, assigned (yet) or counted among people.
    expect(findUserByHandle(db, "@fred/claude")).toBeUndefined();
    expect(() => inviteMember(db, fred, own.id, "@fred/claude", "web")).toThrow(/no account/);
    expect(listCollaborators(db, fred).map((c) => c.userId)).not.toContain(claude);
    expect(listAssignees(db, fred, own.id).map((a) => a.userId)).not.toContain(claude);
    // It comments as itself, and nobody is notified it was told anything.
    const item = addItem(db, fred, { projectId: own.id, title: "Ship it" }, "web");
    addComment(db, claude, item.id, "On it", "web");
    expect(listNotifications(db, claude)).toEqual([]);
  });
});

describe("agent activity", () => {
  it("counts each agent's changes per day, oldest first, and only the owner's", () => {
    const { db, fred, lorna, own, hers, claude } = seed();
    joinList(db, fred, claude, own.id, "editor", "web");
    const now = Date.now();
    const at = (id: string, daysAgo: number) =>
      db.update(auditLog).set({ ts: now - daysAgo * 86_400_000 - 1000 }).where(eq(auditLog.entityId, id)).run();
    const viaApp = (who: string, projectId: string, title: string) =>
      addItem(db, who, { projectId, title }, { source: "mcp", agent: { keyId: "claude-ai", name: "Claude" } });

    // fred's claude.ai: two changes today, one three days ago.
    viaApp(fred, own.id, "Today one");
    viaApp(fred, own.id, "Today two");
    at(viaApp(fred, own.id, "Three days ago").id, 3);
    // lorna's claude.ai shares its client id, but isn't fred's.
    viaApp(lorna, hers.id, "Hers");
    // His own agent, through its key: one yesterday, one too old to show.
    const mcp = { source: "mcp" as const, agent: { keyId: "agent-key", name: "Claude" } };
    at(addItem(db, claude, { projectId: own.id, title: "Yesterday" }, mcp).id, 1);
    at(addItem(db, claude, { projectId: own.id, title: "Old" }, mcp).id, ACTIVITY_DAYS);

    const activity = agentActivity(db, fred, [claude], now);
    const days = (...counts: [number, number][]) => {
      const out = new Array<number>(ACTIVITY_DAYS).fill(0);
      for (const [ago, n] of counts) out[ACTIVITY_DAYS - 1 - ago] = n;
      return out;
    };
    expect(activity.get("claude-ai")).toEqual(days([0, 2], [3, 1]));
    expect(activity.get(claude)).toEqual(days([1, 1]));
    expect(activity.get("agent-key")).toBeUndefined();
  });
});
