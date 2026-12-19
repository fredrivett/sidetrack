import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { proposalPath } from "../lib/links";
import { normalizeRepository } from "../lib/repository";
import { hasProjectAccess, isListAdmin, listAccess, requireListAccess } from "./access";
import { type AuditOrigin, recordAudit } from "./audit";
import { users } from "./auth-schema";
import type { Db } from "./db";
import type { Part } from "./describe";
import { getProject, updateProject } from "./projects";
import { PROPOSAL_TTL_MS, type ProposalStatus, type ProposedChange, projects, proposals } from "./schema";

// Proposals: a change only a person may make, asked for by an agent and
// made once the list's admin approves it in the app. Some changes are a
// person's alone because a leaked key mustn't be able to widen its own reach
// (src/mcp/AGENTS.md), such as a list's repository, which decides where
// agents started on its items work and with whose secrets. An agent can
// still ask: propose_change stores the change, the list's admins are told,
// and /proposals/<id> shows it to approve or decline. Nothing an agent can
// call answers one, so the change is made only by a signed-in person who has
// seen it. One stands per list and kind at a time. One whose proposer
// can't edit the list any more, or whose key is revoked, is withdrawn.

export { PROPOSAL_TTL_MS };

/** A proposal as its proposer and the list's admins see it. */
export interface ProposalView {
  id: string;
  projectId: string;
  listName: string;
  change: ProposedChange;
  /** The list's repository now, which approving would replace. */
  current: string | null;
  status: ProposalStatus | "expired";
  proposer: { userId: string; name: string };
  /** The agent that proposed it, by its key's name then. */
  agentName: string | null;
  createdAt: number;
  expiresAt: number;
  answeredAt: number | null;
  /** Whether the reader may approve or decline it: its list's admin, while it waits. */
  canAnswer: boolean;
}

const row = (db: Db) =>
  db
    .select({ proposal: proposals, list: projects, proposerName: users.name, proposerHandle: users.displayUsername })
    .from(proposals)
    .innerJoin(projects, eq(projects.id, proposals.projectId))
    .innerJoin(users, eq(users.id, proposals.proposerId));
type Row = Awaited<ReturnType<ReturnType<typeof row>["all"]>>[number];

function statusOf(db: Db, p: Row["proposal"], now: number): ProposalView["status"] {
  if (p.status !== "pending") return p.status;
  if (p.createdAt + PROPOSAL_TTL_MS <= now) return "expired";
  // Removed from the list, or made a viewer, since: it's no longer theirs to ask.
  return listAccess(db, p.proposerId, p.projectId) === "edit" ? "pending" : "withdrawn";
}

function view(db: Db, userId: string, r: Row, now: number): ProposalView {
  const status = statusOf(db, r.proposal, now);
  return {
    id: r.proposal.id,
    projectId: r.list.id,
    listName: r.list.name,
    change: r.proposal.change,
    current: r.list.repository,
    status,
    proposer: {
      userId: r.proposal.proposerId,
      name: r.proposerName || (r.proposerHandle ? `@${r.proposerHandle}` : "Someone"),
    },
    agentName: r.proposal.agentName,
    createdAt: r.proposal.createdAt,
    expiresAt: r.proposal.createdAt + PROPOSAL_TTL_MS,
    answeredAt: r.proposal.answeredAt,
    canAnswer: status === "pending" && isListAdmin(db, userId, r.list),
  };
}

/** Whether `userId` may see the proposal: whoever proposed it while they can open the list, or its admin. */
const sees = (db: Db, userId: string, r: Row) =>
  (r.proposal.proposerId === userId && listAccess(db, userId, r.list.id) !== null) || isListAdmin(db, userId, r.list);

/** Who asked, to `viewerId`: the agent, and whose it is unless that's plain. */
export function askerParts(p: ProposalView, viewerId: string): Part[] {
  const person = (text: string): Part => ({ text, em: "person" });
  if (!p.agentName) return [person(p.proposer.name)];
  if (p.proposer.userId === viewerId) return [person(p.agentName), { text: ", acting as you," }];
  // An agent of its own is its own proposer, by the same name.
  if (p.agentName === p.proposer.name) return [person(p.agentName)];
  return [person(p.agentName), { text: ", for " }, person(p.proposer.name), { text: "," }];
}

/**
 * Propose setting the list's repository to `repository` (null clears it),
 * for its admin to approve. Open to anyone who can edit the list; refused
 * when it's already that, or while another proposal for its repository
 * waits (answer or let that one expire first).
 */
export function proposeRepository(
  db: Db,
  userId: string,
  projectId: string,
  repository: string | null,
  source: AuditOrigin,
  now = Date.now(),
): ProposalView {
  const project = getProject(db, userId, projectId);
  if (!project) throw new Error(`list not found: ${projectId}`);
  requireListAccess(db, userId, projectId, "edit");
  const normalized = repository === null ? null : normalizeRepository(repository);
  if (normalized === project.repository) {
    throw new Error(
      normalized === null ? `"${project.name}" has no repository` : `"${project.name}"'s repository is already ${normalized}`,
    );
  }
  const change: ProposedChange = { kind: "list.repository", repository: normalized };
  const agent = typeof source !== "string" && "agent" in source ? source.agent : null;
  const id = nanoid(12);
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    for (const r of row(t).where(and(eq(proposals.projectId, projectId), eq(proposals.status, "pending"))).all()) {
      const status = statusOf(t, r.proposal, now);
      if (status === "pending") {
        throw new Error(`a change to "${project.name}"'s repository is already waiting for approval: ${proposalPath(r.proposal.id)}`);
      }
      // Stored, so one withdrawn when its proposer lost access can't come back
      // as a second waiting one if they regain it.
      if (status === "withdrawn") tx.update(proposals).set({ status }).where(eq(proposals.id, r.proposal.id)).run();
    }
    tx.insert(proposals)
      .values({
        id,
        projectId,
        proposerId: userId,
        agentKeyId: agent?.keyId ?? null,
        agentName: agent?.name ?? null,
        change,
        status: "pending",
        createdAt: now,
      })
      .run();
    recordAudit(t, {
      actor: userId,
      source,
      event: { type: "proposal.created", proposalId: id, projectId, listName: project.name, change },
    });
  });
  return reread(db, userId, id, now);
}

/** A proposal `userId` has just made or answered, as it is now. */
function reread(db: Db, userId: string, id: string, now: number): ProposalView {
  const found = getProposal(db, userId, id, now);
  if (!found) throw new Error(`proposal not found: ${id}`);
  return found;
}

/** The proposal, if `userId` proposed it or admins its list; null otherwise. */
export function getProposal(db: Db, userId: string, id: string, now = Date.now()): ProposalView | null {
  const r = row(db).where(eq(proposals.id, id)).get();
  return r && sees(db, userId, r) ? view(db, userId, r, now) : null;
}

/** The proposals `userId` made or may answer, newest first: the last 50. */
export function listProposals(db: Db, userId: string, now = Date.now()): ProposalView[] {
  return row(db)
    .where(hasProjectAccess(userId))
    .orderBy(desc(proposals.createdAt), desc(proposals.id))
    .all()
    .filter((r) => sees(db, userId, r))
    .slice(0, 50)
    .map((r) => view(db, userId, r, now));
}

/**
 * Withdraw the proposals still waiting that `proposerId` made through
 * `keyId` (null: through any key), as the key is revoked or disconnected:
 * a key revoked because it leaked mustn't leave a change to approve.
 */
// audit-exempt: runs inside the caller's transaction, which audits the key's revocation.
export function withdrawProposals(t: Db, proposerId: string, keyId: string | null): void {
  t.update(proposals)
    .set({ status: "withdrawn" })
    .where(
      and(
        eq(proposals.proposerId, proposerId),
        eq(proposals.status, "pending"),
        keyId === null ? undefined : eq(proposals.agentKeyId, keyId),
      ),
    )
    .run();
}

/**
 * Approve (make the change, as `adminId`'s own) or decline a waiting
 * proposal, as its list's admin. Both are logged with who proposed it.
 */
export function answerProposal(
  db: Db,
  adminId: string,
  id: string,
  approve: boolean,
  source: AuditOrigin,
  now = Date.now(),
): ProposalView {
  const r = row(db).where(eq(proposals.id, id)).get();
  if (!r || !sees(db, adminId, r)) throw new Error(`proposal not found: ${id}`);
  if (!isListAdmin(db, adminId, r.list)) throw new Error("only the list's admin can answer this proposal");
  const status = statusOf(db, r.proposal, now);
  if (status !== "pending") throw new Error(`this proposal is ${status}`);
  const { change } = r.proposal;
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    const answered = tx
      .update(proposals)
      .set({ status: approve ? "approved" : "declined", answeredAt: now, answeredBy: adminId })
      .where(and(eq(proposals.id, id), eq(proposals.status, "pending")))
      .run();
    if (answered.changes === 0) throw new Error("this proposal has already been answered");
    if (approve) updateProject(t, adminId, r.list.id, { repository: change.repository }, source);
    recordAudit(t, {
      actor: adminId,
      source,
      event: {
        type: approve ? "proposal.approved" : "proposal.declined",
        proposalId: id,
        projectId: r.list.id,
        listName: r.list.name,
        change,
        proposer: { userId: r.proposal.proposerId, name: view(db, adminId, r, now).proposer.name },
        agentName: r.proposal.agentName,
      },
    });
  });
  return reread(db, adminId, id, now);
}
