import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import type { AuditOrigin } from "./audit";
import type { Db } from "./db";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  type CollaboratorView,
  findUserByHandle,
  getUserById,
  inviteMember,
  listCollaborators,
  listMembers,
  type MemberView,
  removeMember,
  setMemberRole,
} from "./members";
import { getProject, listProjects } from "./projects";
import {
  items,
  type ListAccess,
  type ListRole,
  type OnlyWithin,
  projectMembers,
  projects,
  spaceMembers,
  spaces,
  type SpaceRole,
} from "./schema";
import {
  inviteSpaceMember,
  listSpaceMembers,
  listSpaces,
  removeSpaceMember,
  setSpaceMemberRole,
  type SpaceMemberView,
} from "./spaces";
import { users } from "./auth-schema";

/** A place one invite covers, and what the people invited can do there. */
export type InvitePlace = (
  | { kind: "list"; id: string; role: ListRole }
  | { kind: "space"; id: string; role: Exclude<SpaceRole, "admin"> }
) & {
  /** They'll see only the items assigned to whoever's inviting them. */
  onlyMine?: boolean;
  /** With onlyMine, only those in the inviter's today or week. */
  within?: OnlyWithin | null;
  /** With within, whether they also see the inviter's day note's words and mood. */
  shareNote?: boolean;
  shareMood?: boolean;
};

/** Who was invited where: one per person and place. */
export type SentInvite =
  | { kind: "list"; placeId: string; member: MemberView }
  | { kind: "space"; placeId: string; member: SpaceMemberView };

/** A place an invite went to, by name, for telling the people invited. */
export type InvitedPlace = InvitePlace & { name: string };

/** The email addresses among `people` that have no account, to invite to Sidetrack instead (invitations.ts). */
export function emailsWithoutAccounts(db: Db, people: string[]): string[] {
  const emails = people.map((p) => p.trim()).filter((p) => p.includes("@") && !p.startsWith("@"));
  // One address typed in two cases is one person: the first spelling is kept.
  const byAddress = new Map<string, string>();
  for (const e of emails) if (!byAddress.has(e.toLowerCase())) byAddress.set(e.toLowerCase(), e);
  return [...byAddress.values()].filter((e) => !findUserByHandle(db, e));
}

/**
 * Invite several people to several lists and Spaces at once, each place
 * with its own role: as if each were invited to each separately (the same
 * checks, one audited invite per person and place), all or none. They
 * share an invite id, so the people told hear of it together (one push,
 * "Lorna invited @jo to Home and Health"), each only of the places they're
 * in themselves.
 */
export function invitePeople(
  db: Db,
  userId: string,
  input: { people: string[]; places: InvitePlace[] },
  source: AuditOrigin,
): { sent: SentInvite[]; places: InvitedPlace[] } {
  // One person typed two ways (jo, @jo, their email) is invited once;
  // a handle with no account is kept, for its "no account found".
  const byAccount = new Map<string, string>();
  for (const raw of input.people) {
    const handle = raw.trim();
    if (handle) byAccount.set(findUserByHandle(db, handle)?.id ?? `?${handle}`, handle);
  }
  const people = [...byAccount.values()];
  const places = input.places.filter(
    (p, i) => input.places.findIndex((q) => q.kind === p.kind && q.id === p.id) === i,
  );
  if (people.length === 0) throw new Error("say who to invite");
  if (places.length === 0) throw new Error("choose a list or Space to invite them to");
  const inviteId = nanoid(12);
  const sent = db.transaction((tx) =>
    people.flatMap((person) =>
      places.map((place): SentInvite =>
        place.kind === "list"
          ? {
              kind: "list",
              placeId: place.id,
              member: inviteMember(tx as unknown as Db, userId, place.id, person, source, place.role, { inviteId, onlyMine: place.onlyMine, within: place.within, shareNote: place.shareNote, shareMood: place.shareMood }),
            }
          : {
              kind: "space",
              placeId: place.id,
              member: inviteSpaceMember(tx as unknown as Db, userId, place.id, person, source, place.role, { inviteId, onlyMine: place.onlyMine, within: place.within, shareNote: place.shareNote, shareMood: place.shareMood }),
            },
      ),
    ),
  );
  // Every place was checked above (owned or administered), so has a name.
  const named = places.map((p): InvitedPlace => {
    const row =
      p.kind === "list"
        ? db.select({ name: projects.name }).from(projects).where(eq(projects.id, p.id)).get()
        : db.select({ name: spaces.name }).from(spaces).where(eq(spaces.id, p.id)).get();
    return { ...p, name: row?.name ?? "" };
  });
  return { sent, places: named };
}

/** How someone can open a place: through the list itself or its Space. */
export type PlaceAccess = {
  via: "list" | "space";
  role: ListRole | SpaceRole | "owner";
  pending: boolean;
};

export type CollaboratorAccess = CollaboratorView & { access: PlaceAccess[] };

/**
 * Who `userId` could mean by a name, and whether they can open `place`:
 * everyone they share a list or a Space with, plus anyone already in the
 * place (invites included), each with every way they get in there; [] when
 * they can't. canInvite says whether `userId` may invite people there.
 * Undefined when `userId` can't open the place.
 */
export function collaboratorAccess(
  db: Db,
  userId: string,
  place: { kind: "list" | "space"; id: string },
): { canInvite: boolean; people: CollaboratorAccess[] } | undefined {
  const access = new Map<string, PlaceAccess[]>();
  const known = new Map<string, CollaboratorView>();
  const add = (p: CollaboratorView, a: PlaceAccess) => {
    const { userId: id, username, displayUsername, name, email } = p;
    const person = { userId: id, username, displayUsername, name, email };
    known.set(id, person);
    access.set(person.userId, [...(access.get(person.userId) ?? []), a]);
  };
  const fromSpace = (spaceId: string) => {
    for (const m of listSpaceMembers(db, userId, spaceId)) {
      add(m, { via: "space", role: m.role, pending: m.status === "pending" });
    }
  };
  let canInvite: boolean;
  if (place.kind === "list") {
    const project = getProject(db, userId, place.id);
    if (!project) return undefined;
    canInvite = project.userId === userId;
    const owner = getUserById(db, project.userId);
    if (owner) add({ ...owner, userId: owner.id }, { via: "list", role: "owner", pending: false });
    for (const m of listMembers(db, userId, place.id)) {
      add(m, { via: "list", role: m.role, pending: m.status === "pending" });
    }
    if (project.spaceId) fromSpace(project.spaceId);
  } else {
    const self = listSpaceMembers(db, userId, place.id).find((m) => m.userId === userId);
    if (self?.status !== "accepted") return undefined;
    canInvite = self.role === "admin";
    fromSpace(place.id);
  }
  for (const person of listCollaborators(db, userId)) {
    if (!known.has(person.userId)) known.set(person.userId, person);
  }
  known.delete(userId);
  const people = [...known.values()]
    .sort((a, b) => (a.username ?? "").localeCompare(b.username ?? ""))
    .map((p) => ({ ...p, access: access.get(p.userId) ?? [] }));
  return { canInvite, people };
}

/** A list or Space someone shares with `userId`, and what they can do there. */
export type PersonPlace = {
  kind: "list" | "space";
  id: string;
  name: string;
  icon: string | null;
  /** An archived list: off the board, but still open to them. */
  archived: boolean;
  role: ListRole | SpaceRole | "owner";
  pending: boolean;
  /** They see only `userId`'s items (a shared day). */
  onlyMine: boolean;
  /** They see only someone else's items: that person's name. */
  sharerName?: string;
  /** With a limit, only that person's today or week; null is every day. */
  within: OnlyWithin | null;
  /** Whether `userId` can change their role here or take them off: the list's owner, or a Space admin. */
  canManage: boolean;
};

export type PersonView = CollaboratorView & { image: string | null; places: PersonPlace[] };

/**
 * Everyone `userId` shares a list or a Space with, each with every one they
 * share, in board order (Spaces, then lists): their role there, and whether
 * `userId` can change it. A list's owner is listed for it only where
 * `userId` has the list itself, not through a Space they're both in, which
 * says it already. Invites count only where `userId` could revoke them.
 * Agents, which have their own page, aren't people here.
 */
export function listPeople(db: Db, userId: string): PersonView[] {
  const places = new Map<string, PersonPlace[]>();
  const add = (personId: string, place: PersonPlace) => {
    if (personId === userId || (place.pending && !place.canManage)) return;
    places.set(personId, [...(places.get(personId) ?? []), place]);
  };
  const nameOf = (id: string) => {
    const u = getUserById(db, id);
    return u?.name || (u?.username ? `@${u.username}` : "someone");
  };

  const joined = listSpaces(db, userId);
  const membersOf = new Map(joined.map((s) => [s.id, listSpaceMembers(db, userId, s.id)]));
  for (const space of joined) {
    const base = { kind: "space", id: space.id, name: space.name, icon: space.icon, archived: false } as const;
    for (const m of membersOf.get(space.id) ?? []) {
      const by = m.onlyAssignedTo;
      add(m.userId, {
        ...base,
        role: m.role,
        pending: m.status === "pending",
        onlyMine: by === userId,
        ...(by && by !== userId ? { sharerName: nameOf(by) } : {}),
        within: m.onlyWithin,
        canManage: space.role === "admin",
      });
    }
  }

  // Who's in each of the viewer's Spaces: a list's owner is said by the
  // Space only while they're in it (they keep their list there on leaving).
  const inSpace = new Map(
    joined.map((s) => [s.id, new Set((membersOf.get(s.id) ?? []).filter((m) => m.status === "accepted").map((m) => m.userId))]),
  );
  for (const list of listProjects(db, userId)) {
    const owner = list.userId === userId;
    const base = { kind: "list", id: list.id, name: list.name, icon: list.icon, archived: list.status === "archived" } as const;
    if (!owner && !(list.spaceId && inSpace.get(list.spaceId)?.has(list.userId))) {
      add(list.userId, { ...base, role: "owner", pending: false, onlyMine: false, within: null, canManage: false });
    }
    for (const m of listMembers(db, userId, list.id)) {
      add(m.userId, {
        ...base,
        role: m.role,
        pending: m.status === "pending",
        onlyMine: owner && m.onlyAssignedTo === userId,
        ...(m.sharerName ? { sharerName: m.sharerName } : {}),
        within: m.onlyWithin,
        canManage: owner,
      });
    }
  }

  if (places.size === 0) return [];
  return db
    .select({
      userId: users.id,
      username: users.username,
      displayUsername: users.displayUsername,
      name: users.name,
      email: users.email,
      image: users.image,
    })
    .from(users)
    .where(and(inArray(users.id, [...places.keys()]), eq(users.isAgent, false)))
    .all()
    .map((u) => ({ ...u, places: places.get(u.userId) ?? [] }))
    .sort((a, b) => (a.displayUsername ?? a.name ?? "").localeCompare(b.displayUsername ?? b.name ?? ""));
}

/** One change to what someone can do in a list or Space: a role, or null to take them off (or revoke their invite). */
export type PersonChange = { kind: "list" | "space"; id: string; role: ListRole | SpaceRole | null };

/** What a set of PersonChanges would do, to confirm before saving them. */
export type PersonChangePreview = {
  /** Each change, from what they have there now (null: not in it) to what they'd have. */
  places: {
    kind: "list" | "space";
    id: string;
    name: string;
    icon: string | null;
    from: { role: ListRole | SpaceRole; pending: boolean } | null;
    to: ListRole | SpaceRole | null;
  }[];
  /**
   * Every list whose access for them it changes, through the list itself or
   * its Space: an invite gives nothing until it's accepted. `items` is how
   * many they're on that they'd come off, losing the right to change it
   * (revokeListAccess).
   */
  lists: { id: string; name: string; icon: string | null; before: ListAccess | null; after: ListAccess | null; items: number }[];
  /** A digest of all of the above: savePersonChanges needs it, so it saves only what was seen. */
  token: string;
};

const ACCESS_RANK: Record<ListAccess, number> = { view: 1, comment: 2, edit: 3 };
const roleAccess = (role: ListRole | SpaceRole): ListAccess =>
  role === "editor" || role === "admin" || role === "member" ? "edit" : role === "commenter" ? "comment" : "view";

/** The place, if `userId` can change who's in it: a list they own, or a Space they're an admin of. */
function managedPlace(db: Db, userId: string, change: PersonChange) {
  if (change.kind === "list") {
    const list = db.select().from(projects).where(eq(projects.id, change.id)).get();
    if (list?.userId === userId) return { name: list.name, icon: list.icon };
  } else {
    const space = db.select().from(spaces).where(eq(spaces.id, change.id)).get();
    const me = db
      .select({ role: spaceMembers.role, status: spaceMembers.status })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, change.id), eq(spaceMembers.userId, userId)))
      .get();
    if (space && me?.status === "accepted" && me.role === "admin") return { name: space.name, icon: space.icon };
  }
  throw new Error(`only the ${change.kind === "list" ? "list's owner" : "Space's admins"} can change who's in it`);
}

/**
 * What `changes` to `personId`'s lists and Spaces would do (PersonChangePreview),
 * without making them. Each place must be `userId`'s to change.
 */
export function previewPersonChanges(
  db: Db,
  userId: string,
  personId: string,
  changes: PersonChange[],
): PersonChangePreview {
  const membership = (kind: "list" | "space", id: string) =>
    kind === "list"
      ? db
          .select({ role: projectMembers.role, status: projectMembers.status })
          .from(projectMembers)
          .where(and(eq(projectMembers.projectId, id), eq(projectMembers.userId, personId)))
          .get()
      : db
          .select({ role: spaceMembers.role, status: spaceMembers.status })
          .from(spaceMembers)
          .where(and(eq(spaceMembers.spaceId, id), eq(spaceMembers.userId, personId)))
          .get();
  const changed = new Map(changes.map((c) => [`${c.kind}:${c.id}`, c]));
  // One change per place, so the preview says what the save does.
  if (changed.size !== changes.length) throw new Error("each list or Space can be changed only once at a time");
  const places = changes.map((c) => {
    const place = managedPlace(db, userId, c);
    const now = membership(c.kind, c.id);
    if (c.kind === "space" && c.role === "admin" && now?.status !== "accepted") {
      throw new Error("admins are made from members who've joined, not invited as admins");
    }
    return { kind: c.kind, id: c.id, ...place, from: now ? { role: now.role, pending: now.status === "pending" } : null, to: c.role };
  });

  // The role that gives them access there, now or after: only an accepted one counts.
  const role = (kind: "list" | "space", id: string, after: boolean) => {
    const now = membership(kind, id);
    const change = after ? changed.get(`${kind}:${id}`) : undefined;
    if (!change) return now?.status === "accepted" ? now.role : null;
    // A new invite, or a changed one still waiting, gives nothing yet.
    return change.role && now?.status === "accepted" ? change.role : null;
  };
  const access = (list: { id: string; userId: string; spaceId: string | null }, after: boolean): ListAccess | null => {
    if (list.userId === personId) return "edit";
    const routes = [role("list", list.id, after), list.spaceId ? role("space", list.spaceId, after) : null]
      .filter((r) => r !== null)
      .map(roleAccess);
    return routes.sort((a, b) => ACCESS_RANK[b] - ACCESS_RANK[a])[0] ?? null;
  };

  const listIds = changes.filter((c) => c.kind === "list").map((c) => c.id);
  const spaceIds = changes.filter((c) => c.kind === "space").map((c) => c.id);
  const affected = db
    .select()
    .from(projects)
    .where(
      sql`${projects.id} in ${listIds.length ? listIds : [""]} or ${projects.spaceId} in ${spaceIds.length ? spaceIds : [""]}`,
    )
    .orderBy(projects.name)
    .all();
  const lists = affected.flatMap((list) => {
    const before = access(list, false);
    const after = access(list, true);
    if (before === after) return [];
    const held =
      before === "edit"
        ? db
            .select({ id: items.id })
            .from(items)
            .where(
              and(
                eq(items.projectId, list.id),
                sql`exists (select 1 from json_each(${items.assigneeIds}) where value = ${personId})`,
              ),
            )
            .all().length
        : 0;
    return [{ id: list.id, name: list.name, icon: list.icon, before, after, items: held }];
  });
  const token = createHash("sha256")
    .update(JSON.stringify({ userId, personId, changes, places, lists }))
    .digest("hex")
    .slice(0, 16);
  return { places, lists, token };
}

/**
 * Make `changes` to `personId`'s lists and Spaces, all or none: a role
 * where they're in, an invite where they aren't, or taking them off (or
 * revoking their invite) for null, each audited as if made on its own.
 * Needs the token from previewPersonChanges, as moveItem does. Returns the
 * invites it sent, as invitePeople does, for telling them.
 */
export function savePersonChanges(
  db: Db,
  userId: string,
  personId: string,
  changes: PersonChange[],
  /** The preview's token: refused if what it showed has changed since. */
  token: string,
  source: AuditOrigin,
): { sent: SentInvite[]; places: InvitedPlace[] } {
  const person = getUserById(db, personId);
  if (!person) throw new Error("no such person");
  const handle = person.username ?? person.email;
  // New invites share an id, so they're told of together (invitePeople).
  const inviteId = nanoid(12);
  const sent: SentInvite[] = [];
  const invitedTo: InvitedPlace[] = [];
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    if (previewPersonChanges(t, userId, personId, changes).token !== token) {
      throw new Error("what this changes has changed since it was previewed, or it wasn't previewed: preview it again");
    }
    for (const c of changes) {
      const { name } = managedPlace(t, userId, c);
      if (c.kind === "list") {
        const role = c.role as ListRole | null;
        const now = t.select().from(projectMembers).where(and(eq(projectMembers.projectId, c.id), eq(projectMembers.userId, personId))).get();
        if (role === null) removeMember(t, userId, c.id, personId, source);
        else if (!now) {
          sent.push({ kind: "list", placeId: c.id, member: inviteMember(t, userId, c.id, handle, source, role, { inviteId }) });
          invitedTo.push({ kind: "list", id: c.id, role, name });
        }
        else if (now.role !== role) setMemberRole(t, userId, c.id, personId, role, source);
      } else {
        const role = c.role as SpaceRole | null;
        const now = t.select().from(spaceMembers).where(and(eq(spaceMembers.spaceId, c.id), eq(spaceMembers.userId, personId))).get();
        if (role === null) removeSpaceMember(t, userId, c.id, personId, source);
        else if (!now) {
          if (role === "admin") throw new Error("admins are made from members, not invited as admins");
          sent.push({ kind: "space", placeId: c.id, member: inviteSpaceMember(t, userId, c.id, handle, source, role, { inviteId }) });
          invitedTo.push({ kind: "space", id: c.id, role, name });
        } else if (now.role !== role) setSpaceMemberRole(t, userId, c.id, personId, role, source);
      }
    }
  });
  return { sent, places: invitedTo };
}
