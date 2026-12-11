import { describe, expect, it } from "vitest";
import {
  type AgentOrigin,
  finishWork,
  listAllAgentSessions,
  reportWork,
  endAgentSession,
  listStartableLists,
  requestWork,
  startWork,
  stopRequest,
  listStartableAgents,
} from "./agentSessions";
import { eq } from "drizzle-orm";
import { createAgent, createAppAgent, deleteAgent, joinList } from "./agents";
import { apiKeys } from "./auth-schema";
import { listAudit } from "./audit";
import { addItem, completeItem, getItem } from "./items";
import { acceptInvite, inviteMember } from "./members";
import { createProject, updateProject } from "./projects";
import { createTestDb, createTestUser } from "./test-helpers";

const AMP: AgentOrigin = { source: "mcp", agent: { keyId: "key-amp", name: "Amp" } };
const CLAUDE: AgentOrigin = { source: "mcp", agent: { keyId: "key-cc", name: "Claude" } };
const THREAD = "https://ampcode.com/threads/T-1";

function seed() {
  const { db } = createTestDb();
  const userId = createTestUser(db, { username: "fred" });
  const p = createProject(db, userId, { name: "Sidetrack" }, "web");
  const item = addItem(db, userId, { projectId: p.id, title: "Ship it" }, "web");
  return { db, userId, projectId: p.id, itemId: item.id };
}

describe("startWork", () => {
  it("opens a session for the agent, assigns the key's owner, and audits it", () => {
    const { db, userId, itemId } = seed();
    const session = startWork(db, userId, itemId, { threadUrl: THREAD }, AMP);

    expect(session).toMatchObject({
      itemId,
      userId,
      agentKeyId: "key-amp",
      agentName: "Amp",
      threadUrl: THREAD,
      branch: "sid-1-ship-it",
      finishedAt: null,
    });
    expect(getItem(db, userId, itemId)?.assigneeIds).toEqual([userId]);
    const [row] = listAudit(db, userId);
    expect(row).toMatchObject({
      source: "mcp",
      action: "start",
      entityType: "item",
      entityId: itemId,
      agentKeyId: "key-amp",
      agentName: "Amp",
      detail: 'started work on "Ship it", assigned to @fred',
    });
  });

  it("leaves an item's existing assignees alone", () => {
    const { db, userId, projectId } = seed();
    const lorna = createTestUser(db, { username: "lorna" });
    inviteMember(db, userId, projectId, "lorna", "web");
    acceptInvite(db, lorna, projectId, "web");
    const item = addItem(
      db,
      userId,
      { projectId, title: "Hers", assigneeIds: [lorna] },
      "web",
    );

    startWork(db, userId, item.id, {}, AMP);

    expect(getItem(db, userId, item.id)?.assigneeIds).toEqual([lorna]);
    expect(listAudit(db, userId)[0].detail).toBe('started work on "Hers"');
  });

  it("resumes the agent's open session instead of opening another", () => {
    const { db, userId, itemId } = seed();
    const first = startWork(db, userId, itemId, {}, AMP);
    const again = startWork(db, userId, itemId, { threadUrl: THREAD }, AMP);

    expect(again.id).toBe(first.id);
    expect(again.threadUrl).toBe(THREAD);
    expect(listAllAgentSessions(db, userId)).toHaveLength(1);
    expect(listAudit(db, userId)[0].detail).toBe('resumed work on "Ship it"');
  });

  it("gives each agent its own session on the same item", () => {
    const { db, userId, itemId } = seed();
    startWork(db, userId, itemId, {}, AMP);
    startWork(db, userId, itemId, {}, CLAUDE);

    expect(listAllAgentSessions(db, userId).map((s) => s.agentName)).toEqual([
      "Amp",
      "Claude",
    ]);
  });

  it("rejects a non-web thread URL and a completed item, writing nothing", () => {
    const { db, userId, itemId } = seed();
    expect(() =>
      startWork(db, userId, itemId, { threadUrl: "javascript:alert(1)" }, AMP),
    ).toThrow();
    completeItem(db, userId, itemId, "web");
    expect(() => startWork(db, userId, itemId, {}, AMP)).toThrow(/completed/);

    expect(listAllAgentSessions(db, userId)).toEqual([]);
    expect(listAudit(db, userId).some((e) => e.action === "start")).toBe(false);
  });

  it("can't reach an item in someone else's list", () => {
    const { db, itemId } = seed();
    const stranger = createTestUser(db);
    expect(() => startWork(db, stranger, itemId, {}, AMP)).toThrow(/not found/);
  });
});

describe("reportWork", () => {
  it("records the note, marks the agent active, and audits it", () => {
    const { db, userId, itemId } = seed();
    const started = startWork(db, userId, itemId, {}, AMP);
    const reported = reportWork(db, userId, itemId, "  Opened the PR,\n waiting on CI ", AMP);

    expect(reported.note).toBe("Opened the PR, waiting on CI");
    expect(reported.lastActiveAt).toBeGreaterThanOrEqual(started.lastActiveAt);
    expect(listAllAgentSessions(db, userId)[0].note).toBe("Opened the PR, waiting on CI");
    expect(listAudit(db, userId)[0]).toMatchObject({
      action: "report",
      agentName: "Amp",
      detail: 'reported on "Ship it": Opened the PR, waiting on CI',
    });
  });

  it("counts an emoji as one character against the 280 limit", () => {
    const { db, userId, itemId } = seed();
    startWork(db, userId, itemId, {}, AMP);
    // 280 emoji are 560 UTF-16 units but 280 characters.
    expect(reportWork(db, userId, itemId, "🚀".repeat(280), AMP).note).toHaveLength(560);
    expect(() => reportWork(db, userId, itemId, "🚀".repeat(281), AMP)).toThrow(/281/);
  });

  it("refuses an agent with no open session, writing nothing", () => {
    const { db, userId, itemId } = seed();
    startWork(db, userId, itemId, {}, AMP);
    const before = listAudit(db, userId).length;

    expect(() => reportWork(db, userId, itemId, "hi", CLAUDE)).toThrow(/start_work/);
    expect(listAudit(db, userId)).toHaveLength(before);
  });
});

describe("finishWork", () => {
  it("closes the session; a later start opens a new one", () => {
    const { db, userId, itemId } = seed();
    const first = startWork(db, userId, itemId, {}, AMP);
    const done = finishWork(db, userId, itemId, { note: "PR merged" }, AMP);

    expect(done?.finishedAt).not.toBeNull();
    expect(done?.note).toBe("PR merged");
    expect(listAudit(db, userId)[0]).toMatchObject({
      action: "finish",
      detail: 'finished work on "Ship it": PR merged',
    });
    // The item itself is left as it was.
    expect(getItem(db, userId, itemId)?.completedAt).toBeNull();

    const second = startWork(db, userId, itemId, {}, AMP);
    expect(second.id).not.toBe(first.id);
  });

  it("treats a blank note as none and still closes the session", () => {
    const { db, userId, itemId } = seed();
    startWork(db, userId, itemId, {}, AMP);
    const done = finishWork(db, userId, itemId, { note: "   " }, AMP);
    expect(done?.finishedAt).not.toBeNull();
    expect(listAudit(db, userId)[0].detail).toBe('finished work on "Ship it"');
  });

  it("is a no-op without an open session", () => {
    const { db, userId, itemId } = seed();
    const before = listAudit(db, userId).length;
    expect(finishWork(db, userId, itemId, {}, AMP)).toBeNull();
    expect(listAudit(db, userId)).toHaveLength(before);
  });
});

describe("listAllAgentSessions", () => {
  it("returns open sessions plus only each item's latest finished one", () => {
    const { db, userId, projectId, itemId } = seed();
    const other = addItem(db, userId, { projectId, title: "Other" }, "web");
    for (const [id, notes] of [
      [itemId, ["a1", "a2"]],
      [other.id, ["b1", "b2", "b3"]],
    ] as const) {
      for (const note of notes) {
        startWork(db, userId, id, {}, AMP);
        finishWork(db, userId, id, { note }, AMP);
      }
    }
    startWork(db, userId, itemId, {}, CLAUDE);

    const sessions = listAllAgentSessions(db, userId);
    expect(sessions.map((s) => [s.itemId, s.agentName, s.note]).sort()).toEqual(
      [
        [itemId, "Amp", "a2"],
        [itemId, "Claude", null],
        [other.id, "Amp", "b3"],
      ].sort(),
    );
  });
});

describe("completing an item", () => {
  it("ends every open session on it and on its sub-items", () => {
    const { db, userId, projectId, itemId } = seed();
    const child = addItem(db, userId, { projectId, title: "Step", parentId: itemId }, "web");
    startWork(db, userId, itemId, {}, AMP);
    startWork(db, userId, child.id, {}, CLAUDE);

    completeItem(db, userId, itemId, "web");

    const sessions = listAllAgentSessions(db, userId);
    expect(sessions.map((s) => s.itemId).sort()).toEqual([itemId, child.id].sort());
    expect(sessions.map((s) => s.finishedAt)).not.toContain(null);
  });
});

describe("requestWork and stopWork", () => {
  // fred's Amp agent, joined to a list with a repository.
  function seedAgent() {
    const s = seed();
    const { agent } = createAgent(
      s.db,
      s.userId,
      { name: "Amp", handle: "amp", url: "https://hooks.example.com/amp" },
      "web",
    );
    updateProject(s.db, s.userId, s.projectId, { repository: "fredrivett/sidetrack" }, "web");
    joinList(s.db, s.userId, agent.id, s.projectId, "editor", "web");
    const keyId = s.db.select().from(apiKeys).where(eq(apiKeys.userId, agent.id)).get()?.id ?? "";
    const origin: AgentOrigin = { source: "mcp", agent: { keyId, name: "Amp" } };
    return { ...s, agentId: agent.id, keyId, origin };
  }

  it("opens the agent's session and returns a start request, which its start_work then resumes", () => {
    const { db, userId, itemId, agentId, keyId, origin } = seedAgent();
    const { session, request } = requestWork(db, userId, itemId, agentId, "web");

    // The session is the agent's own, worked with its own key.
    expect(session).toMatchObject({ userId: agentId, agentKeyId: keyId, agentName: "Amp", threadUrl: null });
    expect(request).toEqual({
      agentId,
      url: "https://hooks.example.com/amp",
      secret: expect.stringMatching(/^[0-9a-f]{64}$/),
      idempotencyKey: session.id,
      body: {
        type: "start",
        sessionId: session.id,
        itemId,
        ref: "SID-1",
        repository: "fredrivett/sidetrack",
      },
    });
    expect(getItem(db, userId, itemId)?.assigneeIds).toEqual([]);
    expect(listAudit(db, userId)[0]).toMatchObject({
      source: "web",
      action: "start",
      detail: 'asked Amp to work on "Ship it"',
    });

    // Assigning it again changes nothing and sends nothing.
    const logged = listAudit(db, userId).length;
    expect(requestWork(db, userId, itemId, agentId, "web")).toEqual({ session, request: null });
    expect(listAudit(db, userId).length).toBe(logged);

    // The agent calls start_work as itself: same session, nobody assigned.
    const resumed = startWork(db, agentId, itemId, { threadUrl: THREAD }, origin);
    expect(resumed).toMatchObject({ id: session.id, threadUrl: THREAD });
    expect(getItem(db, userId, itemId)?.assigneeIds).toEqual([]);
  });

  it("never starts an agent with no delivery URL, but lets one that started itself be assigned", () => {
    const { db, userId, itemId, projectId, agentId } = seedAgent();
    const { agent } = createAppAgent(db, userId, "Claude Code", "web", [projectId]);
    // Only Amp, which Sidetrack can reach, can be started.
    expect(listStartableAgents(db, userId).map((a) => [a.agentId, a.reachable])).toEqual(
      expect.arrayContaining([
        [agentId, true],
        [agent.id, false],
      ]),
    );
    expect(() => requestWork(db, userId, itemId, agent.id, "web")).toThrow(/no delivery URL/);

    // Claude Code calls start_work itself; assigning it then changes nothing.
    const key = db.select().from(apiKeys).where(eq(apiKeys.userId, agent.id)).get();
    if (!key) throw new Error("Claude Code has no key");
    const keyId = key.id;
    const session = startWork(db, agent.id, itemId, { threadUrl: THREAD }, { source: "mcp", agent: { keyId, name: "Claude Code" } });
    expect(requestWork(db, userId, itemId, agent.id, "web")).toEqual({ session, request: null });

    // The board draws it with Claude Code's mark; Amp, built by hand, has none.
    requestWork(db, userId, itemId, agentId, "web");
    expect(listAllAgentSessions(db, userId, [itemId]).map((s) => [s.agentName, s.agentApp])).toEqual(
      expect.arrayContaining([
        ["Claude Code", "Claude Code"],
        ["Amp", null],
      ]),
    );
  });

  it("stops by telling the agent first, then ending the session by its id", () => {
    const { db, userId, itemId, agentId, origin } = seedAgent();
    const { session } = requestWork(db, userId, itemId, agentId, "web");

    // Reading the stop request changes nothing, so a failed delivery can be retried.
    const found = stopRequest(db, userId, itemId, agentId);
    expect(found?.request).toMatchObject({
      idempotencyKey: `${session.id}:stop`,
      body: { type: "stop", sessionId: session.id, itemId, ref: "SID-1" },
    });
    expect(listAllAgentSessions(db, userId)[0].finishedAt).toBeNull();

    expect(endAgentSession(db, userId, session.id, "web")).toBe(true);
    expect(listAudit(db, userId)[0]).toMatchObject({ action: "finish", detail: 'stopped Amp on "Ship it"' });
    expect(() => reportWork(db, agentId, itemId, "Still going", origin)).toThrow(/no open work session/);
    expect(stopRequest(db, userId, itemId, agentId)).toBeUndefined();
    const logged = listAudit(db, userId).length;
    expect(endAgentSession(db, userId, session.id, "web")).toBe(false);
    expect(listAudit(db, userId).length).toBe(logged);
  });

  it("rolls back only the session it opened, not a newer one", () => {
    const { db, userId, itemId, agentId } = seedAgent();
    const first = requestWork(db, userId, itemId, agentId, "web").session;
    endAgentSession(db, userId, first.id, "web");
    const second = requestWork(db, userId, itemId, agentId, "web").session;

    expect(endAgentSession(db, userId, first.id, "web", "webhook answered 500")).toBe(false);
    expect(stopRequest(db, userId, itemId, agentId)?.session.id).toBe(second.id);
  });

  it("refuses non-admins, someone else's agent, one that hasn't joined, and lists without a repository", () => {
    const { db, userId, projectId, itemId, agentId } = seedAgent();
    const lorna = createTestUser(db, { username: "lorna" });
    inviteMember(db, userId, projectId, "lorna", "web");
    acceptInvite(db, lorna, projectId, "web");
    const theirs = createAgent(db, lorna, { name: "Lorna's Amp", handle: "amp", url: "https://hooks.example.com/l" }, "web").agent;

    expect(() => requestWork(db, lorna, itemId, theirs.id, "web")).toThrow(/only the list's admin/);
    expect(() => requestWork(db, lorna, itemId, agentId, "web")).toThrow(/only the list's admin/);
    expect(() => requestWork(db, userId, itemId, theirs.id, "web")).toThrow(/agent not found/);

    // fred's second agent, on no list: it can't be started there.
    const idle = createAgent(db, userId, { name: "Claude", handle: "claude", url: "https://hooks.example.com/c" }, "web").agent;
    expect(() => requestWork(db, userId, itemId, idle.id, "web")).toThrow(/hasn't joined/);
    // Nor one that joined only to view.
    joinList(db, userId, idle.id, projectId, "viewer", "web");
    expect(() => requestWork(db, userId, itemId, idle.id, "web")).toThrow(/hasn't joined/);

    updateProject(db, userId, projectId, { repository: null }, "web");
    expect(() => requestWork(db, userId, itemId, agentId, "web")).toThrow(/no repository/);
    completeItem(db, userId, itemId, "web");
    updateProject(db, userId, projectId, { repository: "fredrivett/sidetrack" }, "web");
    expect(() => requestWork(db, userId, itemId, agentId, "web")).toThrow(/completed/);
    expect(listAllAgentSessions(db, userId)).toEqual([]);
  });

  it("ends the agent's sessions when it's deleted", () => {
    const { db, userId, itemId, agentId } = seedAgent();
    requestWork(db, userId, itemId, agentId, "web");
    deleteAgent(db, userId, agentId, "web");
    expect(listAllAgentSessions(db, userId).map((s) => s.finishedAt)).not.toContain(null);
    expect(stopRequest(db, userId, itemId, agentId)).toBeUndefined();
  });

  it("lists the lists the user can start agents on: theirs to admin, with a repository", () => {
    const { db, userId, projectId } = seedAgent();
    const bare = createProject(db, userId, { name: "No repo" }, "web");
    const lorna = createTestUser(db, { username: "lorna" });
    inviteMember(db, userId, projectId, "lorna", "web");
    acceptInvite(db, lorna, projectId, "web");

    expect(listStartableLists(db, userId)).toEqual([projectId]);
    expect(listStartableLists(db, userId)).not.toContain(bare.id);
    expect(listStartableLists(db, lorna)).toEqual([]);
  });
});
