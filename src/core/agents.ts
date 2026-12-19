import { randomBytes } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  type AgentRequest,
  type AgentRequestBody,
  AgentRequestError,
  sendAgentRequest,
} from "../lib/agentRequest";
import { normalizeWebUrl } from "../lib/url";
import { isReservedUsername, validateUsername } from "../lib/username";
import { hasWholeListAccess, isListAdmin, listAccess } from "./access";
import { type AgentApp, insertApiKey, KEY_APPS, OAUTH_APPS, type OAuthAppName } from "./api-keys";
import { apiKeys, users } from "./auth-schema";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import { withdrawProposals } from "./proposals";
import type { PersonAt } from "./events";
import { revokeListAccess } from "./members";
import { dropOAuthApp, listOAuthApps } from "./oauth-apps";
import { getProject, nextProjectPosition } from "./projects";
import {
  agents,
  agentSessions,
  auditLog,
  LIST_ROLES,
  type ListAccess,
  type ListRole,
  type MembershipStatus,
  projectMembers,
  projectPositions,
  projects,
} from "./schema";

// Agents: principals Sidetrack can call on, each with its own users row
// (users.isAgent), API key and list memberships. Every access check takes a
// user id, so a request made with an agent's key sees only the lists the
// agent has joined, never its owner's whole account. An agent gets onto a
// list one way: its owner asks (joinList), and it joins at once where the
// owner is the list's admin, or once the admin accepts (answerJoinRequest).
// It never has more access than its owner (capToOwner, members.ts). It
// can't sign in (it has no password), own lists or Spaces, or invite anyone.
//
// Creating one, and changing where it's reached or its key or secret, are
// Settings only: credentials never reach an agent's context.

/** Where an agent's users row points its email: nowhere, by design (RFC 2606). */
const AGENT_EMAIL_DOMAIN = "agents.invalid";
const NAME_MAX = 60;

/** Whether `userId` is an agent rather than a person. */
export function isAgent(db: Db, userId: string): boolean {
  return !!db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.isAgent, true)))
    .get();
}

/** Throws when `userId` is an agent: only people may `what`. */
export function assertPerson(db: Db, userId: string, what: string): void {
  if (isAgent(db, userId)) throw new Error(`agents can't ${what}`);
}

/** Of `ids`, the agents. */
export function agentIdsAmong(db: Db, ids: string[]): Set<string> {
  if (ids.length === 0) return new Set();
  return new Set(
    db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, ids), eq(users.isAgent, true)))
      .all()
      .map((r) => r.id),
  );
}

/** How much each role lets its holder do, to compare with an owner's access. */
const RANK: Record<ListAccess, number> = { view: 0, comment: 1, edit: 2 };
const ROLE_ACCESS: Record<ListRole, ListAccess> = { editor: "edit", commenter: "comment", viewer: "view" };
const ACCESS_ROLE: Record<ListAccess, ListRole> = { edit: "editor", comment: "commenter", view: "viewer" };

/** The most of `role` an agent may hold where its owner has `owner`: never more than they have. */
export function roleWithin(role: ListRole, owner: ListAccess): ListRole {
  return RANK[ROLE_ACCESS[role]] > RANK[owner] ? ACCESS_ROLE[owner] : role;
}

/**
 * The most an agent of `ownerId`'s may do on the list: what they can do
 * there, but only when they see all of it. An agent sees the whole of any
 * list it's on, so one whose owner sees only part (someone's shared day,
 * "only my items") may not be on it at all. Null when it may not.
 */
export function ownerReach(db: Db, ownerId: string, projectId: string): ListAccess | null {
  const whole = db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), hasWholeListAccess(ownerId)))
    .get();
  return whole ? listAccess(db, ownerId, projectId) : null;
}

/** An agent as its owner's settings, and list_agents, show it. Never its URL or secret. */
export interface AgentView {
  id: string;
  name: string;
  /** The handle alone, such as "claude". */
  handle: string;
  /** The full handle, owner's first: "fred/claude". */
  fullHandle: string;
  ownerId: string;
  /** The current key's first characters, to tell it apart. */
  keyPrefix: string | null;
  keyLastUsedAt: number | null;
  createdAt: number;
  /** The app it was made for, such as Claude Code; null for one built by hand. */
  app: AgentApp | null;
  /** Whether it has a delivery URL, so Sidetrack can start it; never the URL itself. */
  reachable: boolean;
  /** The last request sent to it: when, whether it answered 2xx, and its status (null: unreachable). */
  lastDelivery: { at: number; ok: boolean; status: number | null } | null;
  /** The lists it's on, and those it has asked to join (`pending`). */
  lists: { projectId: string; name: string; role: ListRole; status: MembershipStatus }[];
}

/**
 * The user's agents, oldest first. Called with an agent's own id, just that
 * agent, so list_agents tells an agent who it is.
 */
export function listAgents(db: Db, userId: string): AgentView[] {
  const rows = db
    .select({ agent: agents, user: users })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.userId))
    .where(isAgent(db, userId) ? eq(agents.userId, userId) : eq(agents.ownerId, userId))
    .orderBy(asc(agents.createdAt), asc(agents.userId))
    .all();
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.agent.userId);
  const keys = new Map(
    db
      .select({ userId: apiKeys.userId, prefix: apiKeys.prefix, lastUsedAt: apiKeys.lastUsedAt })
      .from(apiKeys)
      .where(inArray(apiKeys.userId, ids))
      .all()
      .map((k) => [k.userId, k]),
  );
  const lists = db
    .select({
      userId: projectMembers.userId,
      projectId: projects.id,
      name: projects.name,
      role: projectMembers.role,
      status: projectMembers.status,
    })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .where(inArray(projectMembers.userId, ids))
    .orderBy(asc(projects.name), asc(projects.id))
    .all();
  return rows.map(({ agent, user }) => {
    const key = keys.get(agent.userId);
    return {
      id: agent.userId,
      name: user.name,
      handle: agent.handle,
      fullHandle: user.displayUsername,
      ownerId: agent.ownerId,
      keyPrefix: key?.prefix ?? null,
      keyLastUsedAt: key?.lastUsedAt?.getTime() ?? null,
      createdAt: agent.createdAt,
      app: agent.app as AgentApp | null,
      reachable: agent.url !== null,
      lastDelivery:
        agent.lastDeliveryAt === null
          ? null
          : { at: agent.lastDeliveryAt, ok: !!agent.lastDeliveryOk, status: agent.lastDeliveryStatus },
      lists: lists
        // The agent itself hears only of lists it's on, not those it waits for.
        .filter((l) => l.userId === agent.userId && (agent.userId !== userId || l.status === "accepted"))
        .map(({ projectId, name, role, status }) => ({ projectId, name, role, status })),
    };
  });
}

/** The owner's agent, or a not-found error naming the id they gave. */
function ownAgent(db: Db, ownerId: string, agentId: string) {
  const row = db
    .select({ agent: agents, name: users.name, fullHandle: users.displayUsername })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.userId))
    .where(and(eq(agents.userId, agentId), eq(agents.ownerId, ownerId)))
    .get();
  if (!row) throw new Error(`agent not found: ${agentId}`);
  return { ...row.agent, name: row.name, fullHandle: row.fullHandle };
}

/** An agent as an event names it: its full handle. */
function agentAt(agent: { userId: string; fullHandle: string }): PersonAt {
  return { userId: agent.userId, name: `@${agent.fullHandle}` };
}

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("name required");
  if ([...name].length > NAME_MAX) throw new Error(`name is too long (max ${NAME_MAX} characters)`);
  return name;
}

function cleanHandle(raw: string): string {
  const handle = raw.trim().replace(/^@/, "");
  const problem = validateUsername(handle);
  if (problem) throw new Error(`handle: ${problem}`);
  if (isReservedUsername(handle)) throw new Error(`${handle} is reserved`);
  return handle.toLowerCase();
}

/**
 * The URL requests to the agent go to: https only, since it's a credential
 * and so is what's signed. The error never quotes it.
 */
function cleanUrl(raw: string): string {
  let url: string | null;
  try {
    url = normalizeWebUrl(raw, "delivery URL");
  } catch {
    throw new Error("invalid delivery URL");
  }
  if (!url) throw new Error("delivery URL required");
  if (!url.startsWith("https://")) throw new Error("delivery URL must use https");
  return url;
}

const newSecret = () => randomBytes(32).toString("hex");

/**
 * Make an agent for `ownerId`, reached at `url`, and return it with its API
 * key and signing secret: the only time either is handed out. Without a
 * `url` it only calls Sidetrack, such as Claude Code with its key, and is
 * never started. It joins each of `projectIds` with as much as its owner can
 * do there (an editor where they edit); on someone else's list, their admin
 * is asked first. With none, it's on no list until its owner joins it to one.
 */
export function createAgent(
  db: Db,
  ownerId: string,
  input: { name: string; handle: string; url?: string | null; app?: AgentApp | null; projectIds?: string[] },
  source: AuditOrigin,
): { agent: AgentView; key: string; secret: string } {
  assertPerson(db, ownerId, "make agents");
  // Checked first, so a list it can't join never leaves an agent half made.
  const reach = [...new Set(input.projectIds ?? [])].map((projectId) => {
    const mine = ownerReach(db, ownerId, projectId);
    if (!mine) throw new Error(`list not found: ${projectId}`);
    return { projectId, role: ACCESS_ROLE[mine] };
  });
  const name = cleanName(input.name);
  const handle = cleanHandle(input.handle);
  const url = input.url?.trim() ? cleanUrl(input.url) : null;
  const owner = db
    .select({ username: users.username, displayUsername: users.displayUsername })
    .from(users)
    .where(eq(users.id, ownerId))
    .get();
  if (!owner) throw new Error("unknown user");
  const taken = db
    .select({ id: agents.userId })
    .from(agents)
    .where(and(eq(agents.ownerId, ownerId), eq(agents.handle, handle)))
    .get();
  if (taken) throw new Error(`you already have an agent called @${handle}`);

  const id = nanoid(32);
  const secret = newSecret();
  const now = new Date();
  const key = db.transaction((tx) => {
    const t = tx as unknown as Db;
    tx.insert(users)
      .values({
        id,
        name,
        email: `${id}@${AGENT_EMAIL_DOMAIN}`,
        emailVerified: false,
        // The full handle: a "/" can't be in a person's username, so it
        // never clashes with one, and stays unique by owner.
        username: `${owner.username}/${handle}`,
        displayUsername: `${owner.displayUsername}/${handle}`,
        isAgent: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    tx.insert(agents)
      .values({ userId: id, ownerId, handle, url, app: input.app ?? null, secret, createdAt: now.getTime() })
      .run();
    const created = insertApiKey(t, id, name);
    recordAudit(t, {
      actor: ownerId,
      source,
      event: { type: "agent.created", agentId: id, name, handle: `@${owner.displayUsername}/${handle}` },
    });
    return created.plaintext;
  });
  for (const { projectId, role } of reach) joinList(db, ownerId, id, projectId, role, source);
  const agent = listAgents(db, ownerId).find((a) => a.id === id);
  // Guaranteed by the committed transaction; a miss means an invariant broke.
  if (!agent) throw new Error(`agent not found after create: ${id}`);
  return { agent, key, secret };
}

/**
 * Make an agent for an app, so it sees only the lists it's added to instead
 * of acting as its owner: named after the app, with no delivery URL, and the
 * first free handle of `claude_code`, `claude_code2`, and so on. One that
 * calls Sidetrack with a key, such as Claude Code, uses the key returned.
 * One that signs in, such as claude.ai, has at most one, which it acts as
 * from its next call (appAgent). It joins each of `projectIds` with as much
 * as its owner can do there (an editor where they edit); on someone else's
 * list, their admin is asked first.
 */
export function createAppAgent(
  db: Db,
  ownerId: string,
  app: AgentApp,
  source: AuditOrigin,
  projectIds: string[] = [],
): { agent: AgentView; key: string; secret: string } {
  const signsIn = (OAUTH_APPS as readonly string[]).includes(app);
  if (!signsIn && !(KEY_APPS as readonly string[]).includes(app)) throw new Error("unknown app");
  if (signsIn && appAgent(db, ownerId, app as OAuthAppName)) throw new Error(`${app} already acts as its own agent`);
  const base = app.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const taken = new Set(
    db.select({ handle: agents.handle }).from(agents).where(eq(agents.ownerId, ownerId)).all().map((a) => a.handle),
  );
  let handle = base;
  for (let n = 2; taken.has(handle); n++) handle = `${base}${n}`;
  return createAgent(db, ownerId, { name: app, handle, app, projectIds }, source);
}

/**
 * Send the agent's requests to a new URL. A changed URL keeps its secret. A
 * first one gets a new secret, returned once: one made without a URL never
 * had its secret shown, so whatever receives the requests couldn't check them.
 */
export function setAgentUrl(
  db: Db,
  ownerId: string,
  agentId: string,
  rawUrl: string,
  source: AuditOrigin,
): { secret: string | null } {
  const agent = ownAgent(db, ownerId, agentId);
  const url = cleanUrl(rawUrl);
  if (url === agent.url) return { secret: null };
  const secret = agent.url === null ? newSecret() : null;
  db.transaction((tx) => {
    tx.update(agents)
      .set({ url, ...(secret && { secret }), lastDeliveryAt: null, lastDeliveryOk: null, lastDeliveryStatus: null })
      .where(eq(agents.userId, agentId))
      .run();
    recordAudit(tx as unknown as Db, {
      actor: ownerId,
      source,
      event: { type: "agent.changed", agentId, name: agent.name, what: "url" },
    });
    // Its new secret is a change of its own, as rotateAgentSecret logs it.
    if (secret) {
      recordAudit(tx as unknown as Db, {
        actor: ownerId,
        source,
        event: { type: "agent.changed", agentId, name: agent.name, what: "secret" },
      });
    }
  });
  return { secret };
}

/** Replace the agent's API key: the old one stops working at once. Returns the new one, once. */
export function rotateAgentKey(db: Db, ownerId: string, agentId: string, source: AuditOrigin): { key: string } {
  const agent = ownAgent(db, ownerId, agentId);
  return db.transaction((tx) => {
    const t = tx as unknown as Db;
    tx.delete(apiKeys).where(eq(apiKeys.userId, agentId)).run();
    // What the old key proposed goes with it: it may have been rotated for leaking.
    withdrawProposals(t, agentId, null);
    const { plaintext, record } = insertApiKey(t, agentId, agent.name);
    // Its open sessions go with it, so start_work with the new key resumes them.
    tx.update(agentSessions)
      .set({ agentKeyId: record.id })
      .where(and(eq(agentSessions.userId, agentId), isNull(agentSessions.finishedAt)))
      .run();
    recordAudit(t, {
      actor: ownerId,
      source,
      event: { type: "agent.changed", agentId, name: agent.name, what: "key" },
    });
    return { key: plaintext };
  });
}

/** Replace the agent's signing secret. Returns the new one, once. */
export function rotateAgentSecret(db: Db, ownerId: string, agentId: string, source: AuditOrigin): { secret: string } {
  const agent = ownAgent(db, ownerId, agentId);
  const secret = newSecret();
  db.transaction((tx) => {
    tx.update(agents).set({ secret }).where(eq(agents.userId, agentId)).run();
    recordAudit(tx as unknown as Db, {
      actor: ownerId,
      source,
      event: { type: "agent.changed", agentId, name: agent.name, what: "secret" },
    });
  });
  return { secret };
}

/**
 * Delete the agent: it leaves every list (coming off their items, its work
 * sessions ended), and its key stops working. Its comments and history stay.
 * One that an app signing in acts as (appAgent) takes the app's connection
 * with it, so deleting it never leaves the app acting as its owner, on every
 * list; unless `actAsOwner`, which is that switch, asked for.
 */
export function deleteAgent(
  db: Db,
  ownerId: string,
  agentId: string,
  source: AuditOrigin,
  { actAsOwner = false }: { actAsOwner?: boolean } = {},
): void {
  const agent = ownAgent(db, ownerId, agentId);
  const connections = actAsOwner ? [] : listOAuthApps(db, ownerId).filter((a) => a.app && a.app === agent.app);
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    for (const app of connections) dropOAuthApp(t, ownerId, app, source);
    const on = tx
      .select({ id: projectMembers.id, projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(eq(projectMembers.userId, agentId))
      .all();
    for (const m of on) {
      tx.delete(projectMembers).where(eq(projectMembers.id, m.id)).run();
      revokeListAccess(t, agentId, m.projectId);
    }
    // Cascades its key and its agents row.
    tx.delete(users).where(eq(users.id, agentId)).run();
    recordAudit(t, {
      actor: ownerId,
      source,
      event: {
        type: "agent.deleted",
        agentId,
        name: agent.name,
        handle: `@${agent.fullHandle}`,
        lists: on.length,
      },
    });
  });
}

/**
 * Ask for the owner's agent to join a list they can open, as `role`, which
 * can't be more than they can do there. Where the owner is the list's admin
 * it joins at once; otherwise it waits for the admin (answerJoinRequest).
 * Returns which.
 */
export function joinList(
  db: Db,
  ownerId: string,
  agentId: string,
  projectId: string,
  role: ListRole,
  source: AuditOrigin,
): { status: MembershipStatus } {
  const agent = ownAgent(db, ownerId, agentId);
  if (!(LIST_ROLES as readonly string[]).includes(role)) throw new Error(`invalid role: ${role}`);
  const project = getProject(db, ownerId, projectId);
  if (!project) throw new Error(`list not found: ${projectId}`);
  if (!listAccess(db, ownerId, projectId)) throw new Error(`list not found: ${projectId}`);
  const mine = ownerReach(db, ownerId, projectId);
  if (!mine) throw new Error(`you see only part of this list, so ${agent.name} can't join it`);
  if (roleWithin(role, mine) !== role) {
    throw new Error(`you can ${mine} this list, so ${agent.name} can join only as ${ACCESS_ROLE[mine]} or less`);
  }
  const existing = db
    .select({ status: projectMembers.status })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, agentId)))
    .get();
  if (existing) {
    throw new Error(
      existing.status === "accepted"
        ? `${agent.name} is already on this list`
        : `${agent.name} has already asked to join this list`,
    );
  }
  const status: MembershipStatus = isListAdmin(db, ownerId, project) ? "accepted" : "pending";
  const membershipId = nanoid(12);
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    tx.insert(projectMembers).values({ id: membershipId, projectId, userId: agentId, status, role }).run();
    if (status === "accepted") {
      tx.insert(projectPositions)
        .values({ userId: agentId, projectId, position: nextProjectPosition(t, agentId) })
        .onConflictDoNothing()
        .run();
    }
    const at = { projectId, listName: project.name, membershipId, agent: agentAt(agent), role };
    recordAudit(t, {
      actor: ownerId,
      source,
      event: status === "accepted" ? { type: "agent.joined", ...at } : { type: "agent.join.requested", ...at },
    });
  });
  return { status };
}

/** An agent waiting to join a list, as its admin sees it. */
export interface JoinRequestView {
  projectId: string;
  listName: string;
  agentId: string;
  agentName: string;
  /** The agent's full handle, "fred/claude". */
  fullHandle: string;
  ownerId: string;
  ownerName: string | null;
  role: ListRole;
  createdAt: number;
}

/** The agents asking to join lists `userId` is the admin of, oldest first. */
export function listJoinRequests(db: Db, userId: string, projectId?: string): JoinRequestView[] {
  const rows = db
    .select({
      project: projects,
      membership: projectMembers,
      agentName: users.name,
      fullHandle: users.displayUsername,
      ownerId: agents.ownerId,
    })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .innerJoin(agents, eq(agents.userId, projectMembers.userId))
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(
      and(
        eq(projectMembers.status, "pending"),
        projectId ? eq(projectMembers.projectId, projectId) : undefined,
      ),
    )
    .orderBy(asc(projectMembers.createdAt))
    .all()
    .filter((r) => isListAdmin(db, userId, r.project));
  const owners = new Map(
    rows.length
      ? db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, [...new Set(rows.map((r) => r.ownerId))]))
          .all()
          .map((u) => [u.id, u.name])
      : [],
  );
  return rows.map((r) => ({
    projectId: r.project.id,
    listName: r.project.name,
    agentId: r.membership.userId,
    agentName: r.agentName,
    fullHandle: r.fullHandle,
    ownerId: r.ownerId,
    ownerName: owners.get(r.ownerId) ?? null,
    role: r.membership.role,
    createdAt: r.membership.createdAt,
  }));
}

/**
 * Let an agent onto the list (accept) or turn it away, as the list's admin.
 * An accepted agent gets the role asked for, unless its owner can do less
 * there now, when it gets what they can.
 */
export function answerJoinRequest(
  db: Db,
  adminId: string,
  projectId: string,
  agentId: string,
  accept: boolean,
  source: AuditOrigin,
): void {
  const project = getProject(db, adminId, projectId);
  if (!project) throw new Error(`list not found: ${projectId}`);
  if (!isListAdmin(db, adminId, project)) {
    throw new Error("only the list's admin can let an agent join it");
  }
  const request = db
    .select({ membership: projectMembers, ownerId: agents.ownerId, fullHandle: users.displayUsername })
    .from(projectMembers)
    .innerJoin(agents, eq(agents.userId, projectMembers.userId))
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(
      and(
        eq(projectMembers.projectId, projectId),
        eq(projectMembers.userId, agentId),
        eq(projectMembers.status, "pending"),
      ),
    )
    .get();
  if (!request) throw new Error("no request from that agent to join this list");
  const { membership } = request;
  const at = {
    projectId,
    listName: project.name,
    membershipId: membership.id,
    agent: agentAt({ userId: agentId, fullHandle: request.fullHandle }),
  };
  if (!accept) {
    db.transaction((tx) => {
      tx.delete(projectMembers).where(eq(projectMembers.id, membership.id)).run();
      recordAudit(tx as unknown as Db, { actor: adminId, source, event: { type: "agent.join.declined", ...at } });
    });
    return;
  }
  // Its owner's access is capped as it changes (members.ts), so this only
  // catches a race; an owner who can't open the list any more has no request.
  const ownerAccess = ownerReach(db, request.ownerId, projectId);
  if (!ownerAccess) throw new Error("no request from that agent to join this list");
  const role = roleWithin(membership.role, ownerAccess);
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    const flipped = tx
      .update(projectMembers)
      .set({ status: "accepted", role })
      .where(and(eq(projectMembers.id, membership.id), eq(projectMembers.status, "pending")))
      .run();
    if (flipped.changes === 0) throw new Error("no request from that agent to join this list");
    tx.insert(projectPositions)
      .values({ userId: agentId, projectId, position: nextProjectPosition(t, agentId) })
      .onConflictDoNothing()
      .run();
    recordAudit(t, {
      actor: adminId,
      source,
      event: { type: "agent.joined", ...at, role, requestedBy: request.ownerId },
    });
  });
}

/** How many days of changes Settings → Agents charts for each agent. */
export const ACTIVITY_DAYS = 14;
const DAY = 86_400_000;

/**
 * The changes each of someone's agents made, a count per day for the last
 * ACTIVITY_DAYS days, oldest first, each day the 24 hours up to `now` less
 * that many days. Keyed by what Settings → Agents lists: an app by the key
 * or OAuth client it came through (as `userId`, so another person's claude.ai
 * doesn't count), and an agent of their own by its id, whichever key it used.
 * Reads aren't changes, so they don't count. An agent with none has no entry.
 */
export function agentActivity(db: Db, userId: string, agentIds: string[], now = Date.now()): Map<string, number[]> {
  const since = now - ACTIVITY_DAYS * DAY;
  const viaApps = db
    .select({ id: auditLog.agentKeyId, ts: auditLog.ts })
    .from(auditLog)
    .where(and(eq(auditLog.actor, userId), isNotNull(auditLog.agentKeyId), gte(auditLog.ts, since)))
    .all();
  const byAgents = agentIds.length
    ? db
        .select({ id: auditLog.actor, ts: auditLog.ts })
        .from(auditLog)
        .where(and(inArray(auditLog.actor, agentIds), gte(auditLog.ts, since)))
        .all()
    : [];
  const out = new Map<string, number[]>();
  for (const { id, ts } of [...viaApps, ...byAgents]) {
    if (!id) continue;
    // One made since `now` was read counts as today.
    const ago = Math.max(0, Math.floor((now - ts) / DAY));
    if (ago >= ACTIVITY_DAYS) continue;
    const days = out.get(id) ?? new Array<number>(ACTIVITY_DAYS).fill(0);
    days[ACTIVITY_DAYS - 1 - ago]++;
    out.set(id, days);
  }
  return out;
}

/**
 * The agent an app that signs in acts as, for `ownerId`, if they've made one
 * (createAppAgent): its id, name and key's id, which its changes are logged
 * under, as a key-holding agent's are. Null when the app acts as them.
 */
export function appAgent(
  db: Db,
  ownerId: string,
  app: OAuthAppName,
): { userId: string; name: string; keyId: string | null } | null {
  const row = db
    .select({ userId: agents.userId, name: users.name })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.userId))
    .where(and(eq(agents.ownerId, ownerId), eq(agents.app, app)))
    .get();
  if (!row) return null;
  const key = db.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.userId, row.userId)).get();
  return { ...row, keyId: key?.id ?? null };
}

/** The agent's owner, or null when `agentId` isn't an agent. */
export function agentOwner(db: Db, agentId: string): string | null {
  return db.select({ ownerId: agents.ownerId }).from(agents).where(eq(agents.userId, agentId)).get()?.ownerId ?? null;
}

/** Where requests to the agent go, and its secret, or undefined when it's gone. */
export function agentTarget(db: Db, agentId: string) {
  return db
    .select({ url: agents.url, secret: agents.secret, keyId: apiKeys.id, name: users.name })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.userId))
    .leftJoin(apiKeys, eq(apiKeys.userId, agents.userId))
    .where(eq(agents.userId, agentId))
    .get();
}

/** A request to the agent: its URL and secret, with the body. */
export function agentRequest(
  db: Db,
  agentId: string,
  idempotencyKey: string,
  body: AgentRequestBody,
): AgentRequest | null {
  const target = agentTarget(db, agentId);
  // One with no delivery URL is never sent anything.
  if (!target?.url) return null;
  return { agentId, url: target.url, secret: target.secret, idempotencyKey, body };
}

/** The test request Send test posts, to check the agent is reached. */
export function testRequest(db: Db, ownerId: string, agentId: string): AgentRequest {
  const agent = ownAgent(db, ownerId, agentId);
  if (!agent.url) throw new Error(`${agent.name} has no delivery URL to test`);
  return {
    agentId,
    url: agent.url,
    secret: agent.secret,
    idempotencyKey: `test:${nanoid(12)}`,
    body: { type: "test", agent: agent.fullHandle },
  };
}

/**
 * Send a request to an agent, keeping how it went for its settings to show,
 * and rethrowing a failure for the caller to report.
 */
export async function deliverAgentRequest(
  db: Db,
  request: AgentRequest,
  opts?: Parameters<typeof sendAgentRequest>[1],
): Promise<void> {
  let status: number | null;
  let failure: unknown = null;
  try {
    status = await sendAgentRequest(request, opts);
  } catch (e) {
    failure = e;
    status = e instanceof AgentRequestError ? e.status : null;
  }
  // audit-exempt: how a delivery went, recorded by Sidetrack, not a user action.
  db.update(agents)
    .set({ lastDeliveryAt: Date.now(), lastDeliveryStatus: status, lastDeliveryOk: failure === null })
    .where(eq(agents.userId, request.agentId))
    .run();
  if (failure) throw failure;
}

/** Keep the owner's agents' full handles in step with a new username. */
// audit-exempt: runs inside setUsername's audited transaction.
export function renameOwnerHandles(db: Db, ownerId: string, username: string, displayUsername: string): void {
  const owned = db.select({ userId: agents.userId, handle: agents.handle }).from(agents).where(eq(agents.ownerId, ownerId)).all();
  for (const a of owned) {
    db.update(users)
      .set({ username: `${username}/${a.handle}`, displayUsername: `${displayUsername}/${a.handle}` })
      .where(eq(users.id, a.userId))
      .run();
  }
}
