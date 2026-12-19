import { describe, expect, it } from "vitest";
import { answerJoinRequest, createAgent, joinList } from "./agents";
import { listAudit } from "./audit";
import { createApiKey, revokeApiKey } from "./api-keys";
import { acceptInvite, inviteMember, removeMember } from "./members";
import { listNotifications } from "./notifications";
import { createProject, getProject, updateProject } from "./projects";
import { answerProposal, getProposal, listProposals, PROPOSAL_TTL_MS, proposeRepository } from "./proposals";
import { createTestDb, createTestUser } from "./test-helpers";

const CLAUDE = { source: "mcp", agent: { keyId: "key1", name: "Claude Code" } } as const;

/** lorna's list, which fred edits and sam views; fred's agent asks through his key. */
function seed() {
  const { db } = createTestDb();
  const lorna = createTestUser(db, { username: "lorna" });
  const fred = createTestUser(db, { username: "fred" });
  const sam = createTestUser(db, { username: "sam" });
  const list = createProject(db, lorna, { name: "Sidetrack" }, "web");
  updateProject(db, lorna, list.id, { repository: "lorna/old" }, "web");
  inviteMember(db, lorna, list.id, "fred", "web", "editor");
  acceptInvite(db, fred, list.id, "web");
  inviteMember(db, lorna, list.id, "sam", "web", "viewer");
  acceptInvite(db, sam, list.id, "web");
  return { db, lorna, fred, sam, list };
}

/** What `userId`'s inbox says about proposals. */
const said = (db: Parameters<typeof listNotifications>[0], userId: string) =>
  listNotifications(db, userId)
    .filter((n) => n.url.startsWith("/proposals/"))
    .map((n) => n.parts.map((p) => p.text).join(""));

describe("proposing a list's repository", () => {
  it("waits for the list's admin, who approves it as their own change", () => {
    const { db, lorna, fred, list } = seed();
    const p = proposeRepository(db, fred, list.id, "https://github.com/acme/web.git", CLAUDE);
    expect(p).toMatchObject({ status: "pending", current: "lorna/old", change: { repository: "acme/web" }, agentName: "Claude Code", canAnswer: false });
    // Nothing changes until it's approved.
    expect(getProject(db, lorna, list.id)?.repository).toBe("lorna/old");
    // Whose agent asked, since it isn't hers.
    expect(said(db, lorna)).toEqual(["Claude Code, for Test User, asked for your approval: setting the repository of Sidetrack to acme/web"]);
    expect(listNotifications(db, lorna).filter((n) => n.url === `/proposals/${p.id}`)).toHaveLength(1);
    // Its proposer can't answer it, nor can anyone but the admin.
    expect(() => answerProposal(db, fred, p.id, true, "web")).toThrow(/only the list's admin/);

    expect(getProposal(db, lorna, p.id)?.canAnswer).toBe(true);
    expect(answerProposal(db, lorna, p.id, true, "web")).toMatchObject({ status: "approved", current: "acme/web", canAnswer: false });
    expect(getProject(db, lorna, list.id)?.repository).toBe("acme/web");
    // Answered, it leaves the inbox; the log has both the change and who asked.
    expect(said(db, lorna)).toEqual([]);
    const log = listAudit(db, lorna, { projectId: list.id, limit: 3 }).map((e) => [e.actor, e.source, e.detail]);
    // The three can share a millisecond, so not in order.
    expect(log).toHaveLength(3);
    expect(log).toEqual(
      expect.arrayContaining([
        [lorna, "web", "approved setting the repository of \"Sidetrack\" to acme/web, proposed by Claude Code"],
        [lorna, "web", "updated Sidetrack: repository lorna/old→acme/web"],
        [fred, "mcp", "proposed setting the repository of \"Sidetrack\" to acme/web"],
      ]),
    );
    expect(() => answerProposal(db, lorna, p.id, false, "web")).toThrow(/approved/);
  });

  it("changes nothing when declined, and a new one can follow", () => {
    const { db, lorna, fred, list } = seed();
    const p = proposeRepository(db, fred, list.id, null, CLAUDE);
    expect(said(db, lorna)).toEqual(["Claude Code, for Test User, asked for your approval: clearing the repository of Sidetrack"]);
    expect(answerProposal(db, lorna, p.id, false, "web").status).toBe("declined");
    expect(getProject(db, lorna, list.id)?.repository).toBe("lorna/old");
    expect(said(db, lorna)).toEqual([]);
    expect(proposeRepository(db, fred, list.id, "acme/web", CLAUDE).status).toBe("pending");
  });

  it("tells the admin when their own agent asks, since only they can approve it", () => {
    const { db, lorna, list } = seed();
    const p = proposeRepository(db, lorna, list.id, "acme/web", CLAUDE);
    expect(said(db, lorna)).toEqual(["Claude Code, acting as you, asked for your approval: setting the repository of Sidetrack to acme/web"]);
    expect(answerProposal(db, lorna, p.id, true, "web").status).toBe("approved");
  });

  it("lets one wait per list at a time, until it expires", () => {
    const { db, lorna, fred, list } = seed();
    const t0 = Date.now();
    const first = proposeRepository(db, fred, list.id, "acme/web", CLAUDE, t0);
    expect(() => proposeRepository(db, fred, list.id, "acme/api", CLAUDE, t0 + 1)).toThrow(
      new RegExp(`already waiting for approval: /proposals/${first.id}`),
    );
    const later = t0 + PROPOSAL_TTL_MS;
    expect(getProposal(db, lorna, first.id, later)?.status).toBe("expired");
    expect(getProposal(db, lorna, first.id, later)?.canAnswer).toBe(false);
    expect(() => answerProposal(db, lorna, first.id, true, "web", later)).toThrow(/expired/);
    expect(proposeRepository(db, fred, list.id, "acme/api", CLAUDE, later).status).toBe("pending");
    expect(getProject(db, lorna, list.id)?.repository).toBe("lorna/old");
  });

  it("is withdrawn once its proposer can't edit the list, and they no longer see it", () => {
    const { db, lorna, fred, list } = seed();
    const p = proposeRepository(db, fred, list.id, "acme/web", CLAUDE);
    removeMember(db, lorna, list.id, fred, "web");
    expect(getProposal(db, lorna, p.id)).toMatchObject({ status: "withdrawn", canAnswer: false });
    expect(() => answerProposal(db, lorna, p.id, true, "web")).toThrow(/withdrawn/);
    expect(said(db, lorna)).toEqual([]);
    expect(getProposal(db, fred, p.id)).toBeNull();
    expect(listProposals(db, fred)).toEqual([]);
    expect(getProject(db, lorna, list.id)?.repository).toBe("lorna/old");
    // Back on the list, it waits again; but once a newer one was made meanwhile, it stays withdrawn.
    inviteMember(db, lorna, list.id, "fred", "web", "editor");
    acceptInvite(db, fred, list.id, "web");
    expect(getProposal(db, lorna, p.id)?.status).toBe("pending");
    removeMember(db, lorna, list.id, fred, "web");
    const newer = proposeRepository(db, lorna, list.id, "acme/api", CLAUDE);
    inviteMember(db, lorna, list.id, "fred", "web", "editor");
    acceptInvite(db, fred, list.id, "web");
    expect(getProposal(db, lorna, p.id)?.status).toBe("withdrawn");
    expect(getProposal(db, lorna, newer.id)?.status).toBe("pending");
  });

  it("is withdrawn when the key that proposed it is revoked", () => {
    const { db, lorna, fred, list } = seed();
    const key = createApiKey(db, fred, "Claude Code", "web").record;
    const other = proposeRepository(db, fred, list.id, "acme/web", { source: "mcp", agent: { keyId: key.id, name: "Claude Code" } });
    revokeApiKey(db, fred, key.id, "web");
    expect(getProposal(db, lorna, other.id)?.status).toBe("withdrawn");
    expect(() => answerProposal(db, lorna, other.id, true, "web")).toThrow(/withdrawn/);
    expect(said(db, lorna)).toEqual([]);
    // A proposal through another key can follow.
    expect(proposeRepository(db, fred, list.id, "acme/web", CLAUDE).status).toBe("pending");
    expect(said(db, lorna)).toHaveLength(1);
  });

  it("refuses what it can't be: no change, not a repository, or not the proposer's to edit", () => {
    const { db, lorna, fred, sam, list } = seed();
    expect(() => proposeRepository(db, fred, list.id, "github.com/lorna/old", CLAUDE)).toThrow(/already lorna\/old/);
    expect(() => proposeRepository(db, fred, list.id, "https://gitlab.com/a/b", CLAUDE)).toThrow(/invalid repository/);
    expect(() => proposeRepository(db, sam, list.id, "acme/web", CLAUDE)).toThrow(/can view this list but not change it/);
    const outsider = createTestUser(db, { username: "olly" });
    expect(() => proposeRepository(db, outsider, list.id, "acme/web", CLAUDE)).toThrow(/list not found/);
    // Only its proposer and the admin see it.
    const p = proposeRepository(db, fred, list.id, "acme/web", CLAUDE);
    expect(getProposal(db, sam, p.id)).toBeNull();
    expect(listProposals(db, sam)).toEqual([]);
    expect(listProposals(db, fred).map((x) => x.id)).toEqual([p.id]);
    expect(listProposals(db, lorna).map((x) => x.id)).toEqual([p.id]);
    expect(() => answerProposal(db, sam, p.id, true, "web")).toThrow(/not found/);
  });

  it("can come from an agent of its own on the list, by its name", () => {
    const { db, lorna, fred, list } = seed();
    const { agent } = createAgent(db, fred, { name: "Builder", handle: "builder" }, "web");
    joinList(db, fred, agent.id, list.id, "editor", "web");
    expect(() => proposeRepository(db, agent.id, list.id, "acme/web", "web")).toThrow(/list not found/);
    // In once lorna lets it join.
    answerJoinRequest(db, lorna, list.id, agent.id, true, "web");
    const p = proposeRepository(db, agent.id, list.id, "acme/web", { source: "mcp", agent: { keyId: "key2", name: "Builder" } });
    expect(p.proposer.userId).toBe(agent.id);
    expect(answerProposal(db, lorna, p.id, true, "web").status).toBe("approved");
  });
});
