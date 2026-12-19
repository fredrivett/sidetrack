"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { appBaseUrl } from "./site";
import { formatItemRef } from "@/lib/itemRef";
import {
  projectRefPrefixes as projectRefPrefixesCore,
  resolveItemRef as resolveItemRefCore,
} from "@/core/itemRef";
import {
  type AgentApp,
  createApiKey as createApiKeyCore,
  type KeyApp,
  OAUTH_APPS,
  type OAuthAppName,
  revokeApiKey as revokeApiKeyCore,
} from "@/core/api-keys";
import { disconnectOAuthApp as disconnectOAuthAppCore } from "@/core/oauth-apps";
import {
  answerJoinRequest as answerJoinRequestCore,
  appAgent as appAgentCore,
  createAgent as createAgentCore,
  createAppAgent as createAppAgentCore,
  deleteAgent as deleteAgentCore,
  deliverAgentRequest as deliverAgentRequestCore,
  joinList as joinListCore,
  rotateAgentKey as rotateAgentKeyCore,
  rotateAgentSecret as rotateAgentSecretCore,
  setAgentUrl as setAgentUrlCore,
  testRequest as testRequestCore,
} from "@/core/agents";
import { answerProposal as answerProposalCore } from "@/core/proposals";
import {
  endAgentSession as endAgentSessionCore,
  requestWork as requestWorkCore,
  stopRequest as stopRequestCore,
} from "@/core/agentSessions";
import { type AuditOrigin, listAudit as listAuditCore } from "@/core/audit";
import { DEVICE_COOKIE, deviceOrigin, removeDevice as removeDeviceCore } from "@/core/devices";
import {
  listReactions as listReactionsCore,
  reactionKey,
  type ReactionRef,
  toggleReaction as toggleReactionCore,
} from "@/core/reactions";
import {
  calendarConfig,
  CalendarConnectError,
  connectICloud as connectICloudCore,
  disconnectCalendarAccount as disconnectCalendarAccountCore,
  listCalendarAccounts as listCalendarAccountsCore,
  setCalendarIncluded as setCalendarIncludedCore,
  syncCalendarAccount as syncCalendarAccountCore,
} from "@/core/calendars";
import {
  addGithubWebhookSecret as addGithubWebhookSecretCore,
  removeGithubWebhook as removeGithubWebhookCore,
  removeGithubWebhookSecret as removeGithubWebhookSecretCore,
} from "@/core/github";
import {
  createEmailAddress as createEmailAddressCore,
  removeEmailAddress as removeEmailAddressCore,
} from "@/core/emailIn";
import {
  type LabelEmoji,
  addLabel as addLabelCore,
  deleteLabel as deleteLabelCore,
  listLabelUsage as listLabelUsageCore,
  listLabels as listLabelsCore,
  updateLabel as updateLabelCore,
} from "@/core/labels";
import {
  autoNewListIcon,
  withAutoLabelEmoji,
  withAutoLabelRename,
  withAutoListIcon,
} from "@/core/autoEmoji";
import { itemPriorities as itemPrioritiesCore } from "@/core/autoPriority";
import {
  addComment as addCommentCore,
  deleteComment as deleteCommentCore,
  getComment as getCommentCore,
  listComments as listCommentsCore,
  listMentionable as listMentionableCore,
  listRecentComments as listRecentCommentsCore,
  mentionNotice as mentionNoticeCore,
  updateComment as updateCommentCore,
} from "@/core/comments";
import { changeSeq } from "@/core/changes";
import { type Db, getDb } from "@/core/db";
import {
  addSmartMatch as addSmartMatchCore,
  findSmartCandidates as findSmartCandidatesCore,
  getSmartDue as getSmartDueCore,
  removeSmartMatch as removeSmartMatchCore,
  setSmartRule as setSmartRuleCore,
} from "@/core/smartDue";
import {
  addFeedbackFollowUp as addFeedbackFollowUpCore,
  submitFeedback as submitFeedbackCore,
} from "@/core/feedback";
import type { FeedbackArea, FeedbackKind, FeedbackRating } from "@/lib/feedback";
import {
  addItem as addItemCore,
  addParentItem as addParentItemCore,
  cancelItem as cancelItemCore,
  completeItem as completeItemCore,
  deleteItem as deleteItemCore,
  getItem as getItemCore,
  getItemWithSubItems as getItemWithSubItemsCore,
  groupIds as groupIdsCore,
  type ItemSort,
  listDoneBefore as listDoneBeforeCore,
  readItems as readItemsCore,
  type SubItemLine,
  reorderItem as reorderItemCore,
  setItemOrder as setItemOrderCore,
  setItemParent as setItemParentCore,
  setItemsCollapsed as setItemsCollapsedCore,
  sortItems as sortItemsCore,
  uncompleteItem as uncompleteItemCore,
  setCompletedOn as setCompletedOnCore,
  updateItem as updateItemCore,
} from "@/core/items";
import { type BoardSaved, toBoardItems, toBoardSaved } from "@/core/boardItems";
import {
  type MissingLabelChoice,
  moveItem as moveItemCore,
  previewMoveItem as previewMoveItemCore,
} from "@/core/move";
import {
  acceptInvite as acceptInviteCore,
  declineInvite as declineInviteCore,
  findUserByHandle as findUserByHandleCore,
  setMemberRole as setMemberRoleCore,
  listMembers as listMembersCore,
  listSuggestedCollaborators as listSuggestedCollaboratorsCore,
  removeMember as removeMemberCore,
} from "@/core/members";
import {
  createProject as createProjectCore,
  deleteProject as deleteProjectCore,
  getProject as getProjectCore,
  reorderProject as reorderProjectCore,
  updateProject as updateProjectCore,
} from "@/core/projects";
import {
  markNotificationsRead as markNotificationsReadCore,
  setNotificationLevel as setNotificationLevelCore,
} from "@/core/notifications";
import { setFollowing as setFollowingCore } from "@/core/follows";
import {
  type PushSubscriptionInput,
  forgetPushSubscriptions as forgetPushSubscriptionsCore,
  pushTargets as pushTargetsCore,
  removePushSubscription as removePushSubscriptionCore,
  savePushSubscription as savePushSubscriptionCore,
} from "@/core/push";
import type { AuditSource, ListRole, NotificationLevel, OnlyWithin, ProjectStatus, SpaceColor, SpaceRole } from "@/core/schema";
import {
  emailsWithoutAccounts,
  invitePeople as invitePeopleCore,
  type InvitedPlace,
  type InvitePlace,
  type PersonChange,
  previewPersonChanges as previewPersonChangesCore,
  savePersonChanges as savePersonChangesCore,
  type SentInvite,
} from "@/core/invites";
import {
  acceptInvitation as acceptInvitationCore,
  cancelInvitation as cancelInvitationCore,
  INVITE_DAYS,
  inviteAnyone as inviteAnyoneCore,
  inviteByEmail as inviteByEmailCore,
  resendInvitation as resendInvitationCore,
  type SentInvitation,
} from "@/core/invitations";
import {
  acceptSpaceInvite as acceptSpaceInviteCore,
  createSpace as createSpaceCore,
  declineSpaceInvite as declineSpaceInviteCore,
  deleteSpace as deleteSpaceCore,
  listSpaceMembers as listSpaceMembersCore,
  listSuggestedSpaceMembers as listSuggestedSpaceMembersCore,
  removeSpaceMember as removeSpaceMemberCore,
  reorderSpace as reorderSpaceCore,
  setProjectSpace as setProjectSpaceCore,
  setSpaceMemberRole as setSpaceMemberRoleCore,
  updateSpace as updateSpaceCore,
} from "@/core/spaces";
import type { GetStartedStep, InstallPlatform } from "@/lib/getStarted";
import {
  recordInstall as recordInstallCore,
  sendGetStartedToBack as sendGetStartedToBackCore,
  setGetStartedCollapsed as setGetStartedCollapsedCore,
} from "@/core/getStarted";
import {
  AVATAR_MAX_BYTES,
  setOverdueCollapsed as setOverdueCollapsedCore,
  markPostsSeen as markPostsSeenCore,
  setNoDateCollapsed as setNoDateCollapsedCore,
  setNoDateListFolded as setNoDateListFoldedCore,
  setAgendaReadAt as setAgendaReadAtCore,
  setBoardFilters as setBoardFiltersCore,
  setGreetingPrefs as setGreetingPrefsCore,
  setTimeZone as setTimeZoneCore,
  getTimeZone as getTimeZoneCore,
  setAvatarUrl as setAvatarUrlCore,
  setUploadedAvatar as setUploadedAvatarCore,
  setUsername as setUsernameCore,
} from "@/core/users";
import {
  acceptDayShare as acceptDayShareCore,
  declineDayShare as declineDayShareCore,
  leaveDayShare as leaveDayShareCore,
  alreadyShared as alreadySharedCore,
  shareDay as shareDayCore,
  stopDayShare as stopDayShareCore,
  updateDayShare as updateDayShareCore,
} from "@/core/dayShares";
import { keepDayTags, removeDayTag as removeDayTagCore, setDayNote as setDayNoteCore } from "@/core/dayNotes";
import { setDayPart as setDayPartCore } from "@/core/dayPlans";
import { type DayPart, isDayPart } from "@/lib/dayParts";
import { closeDay as closeDayCore } from "@/core/dayWrapUps";
import { historyOn as historyOnCore, historyWeeks as historyWeeksCore } from "@/core/history";
import {
  ATTACHMENT_MAX_BYTES,
  addAttachment as addAttachmentCore,
  addAttachmentDraft as addAttachmentDraftCore,
  discardAttachmentDraft as discardAttachmentDraftCore,
  removeAttachment as removeAttachmentCore,
} from "@/core/attachments";
import {
  addFromSource as addFromSourceCore,
  addScreenshot as addScreenshotCore,
  discardSource as discardSourceCore,
  type LineReview,
} from "@/core/sources";
import { getCurrentSession, requireUserId } from "@/auth/session";
import { notifyInvite, notifyJoinInvite, notifyMentions } from "@/lib/email";
import { getEnv } from "@/lib/env";
import type { ItemFilters } from "@/lib/filters";
import type { GreetingPrefs } from "@/lib/greetingPrefs";
import { sendPush } from "@/lib/push";
import type { Repeat } from "@/lib/repeat";
import { dayOf, isDay } from "@/lib/time";

/**
 * Where the signed-in user's change in this request comes from, for its audit
 * row: their Mac app when the request carries the app's cookie (registering
 * the install the first time), the web otherwise. The one place that decides
 * it, so every action passes `await origin(userId)`.
 */
async function origin(userId: string): Promise<AuditOrigin> {
  return deviceOrigin(getDb().db, userId, (await cookies()).get(DEVICE_COOKIE)?.value);
}

function refresh() {
  revalidatePath("/");
}

/**
 * The rows of `ids` for the board to put in, instead of reloading it all
 * (useSavedItems), for a save made after change number `from` (read just
 * before it, so the changes after it are the save's own). As BoardItems, so
 * they show what the save changed beside the item, such as an agent it
 * stopped or a follow it started.
 */
function savedRows(db: Db, userId: string, from: number, ids: string[]): BoardSaved {
  return { ...toBoardSaved(db, userId, readItemsCore(db, userId, ids)), from };
}

export async function createProjectAction(input: {
  name: string;
  summary?: string;
  homepageUrl?: string | null;
  icon?: string | null;
  iconChosen?: boolean;
  spaceId?: string | null;
  prefix?: string;
}) {
  const userId = await requireUserId();
  const { db } = getDb();
  // Pick the fields, so a crafted call can't pass others (e.g. status).
  const { name, summary, homepageUrl, iconChosen, spaceId, prefix } = input;
  let icon = input.icon;
  // Jev hadn't answered when the form was sent: ask now.
  if (iconChosen === false && !icon) {
    icon = await autoNewListIcon(db, userId, { name, summary, homepageUrl });
  }
  const p = createProjectCore(
    db,
    userId,
    { name, summary, homepageUrl, icon, iconChosen, spaceId, prefix },
    await origin(userId),
  );
  refresh();
  return p;
}

export async function updateProjectAction(
  id: string,
  patch: {
    name?: string;
    status?: ProjectStatus;
    summary?: string;
    prefix?: string;
    homepageUrl?: string | null;
    repository?: string | null;
    icon?: string | null;
    iconChosen?: boolean;
    doneClearedAt?: number | null;
  },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  const p = updateProjectCore(
    db,
    userId,
    id,
    await withAutoListIcon(db, userId, id, patch),
    await origin(userId),
  );
  refresh();
  return p;
}

/**
 * Move the list's done items into Done now rather than when the day turns
 * over. Stamped with the server's clock, which also stamps completedAt.
 * Returns the previous value, for undo through updateProjectAction.
 */
export async function clearDoneItemsAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const previous = getProjectCore(db, userId, id)?.doneClearedAt ?? null;
  updateProjectCore(db, userId, id, { doneClearedAt: Date.now() }, await origin(userId));
  refresh();
  return previous;
}

/** Move a list into a Space, to another, or out of its Space (null). */
export async function setProjectSpaceAction(projectId: string, spaceId: string | null) {
  const userId = await requireUserId();
  const { db } = getDb();
  setProjectSpaceCore(db, userId, projectId, spaceId, await origin(userId));
  refresh();
}

export async function reorderProjectAction(id: string, ref: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const p = reorderProjectCore(db, userId, id, ref, await origin(userId));
  refresh();
  return p;
}

export async function deleteProjectAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  deleteProjectCore(db, userId, id, await origin(userId));
  refresh();
}

export async function listMembersAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listMembersCore(db, userId, projectId);
}

export async function listSuggestedCollaboratorsAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listSuggestedCollaboratorsCore(db, userId, projectId);
}

/**
 * Invite several people to several lists and Spaces at once, each place
 * with its own role. All or nothing; each person gets one email naming
 * every place.
 */
export async function invitePeopleAction(people: string[], places: InvitePlace[]) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const userId = session.user.id;
  const { db } = getDb();
  // Share my day asks before inviting someone without an account to
  // Sidetrack instead (inviteByEmailAction); Invite people doesn't
  // (inviteAnyoneAction).
  const strangers = emailsWithoutAccounts(db, people);
  if (strangers.length) {
    const who = strangers.length === 1 ? `${strangers[0]} isn't` : `${strangers.join(", ")} aren't`;
    return { error: `${who} on Sidetrack yet`, notOnSidetrack: strangers };
  }
  let invited;
  try {
    invited = invitePeopleCore(db, userId, { people, places }, await origin(userId));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't send the invites." };
  }
  await notifyInvited(invited, session.user.name);
  refresh();
}

/** What changing someone's lists and Spaces would do, for People's confirmation. */
export async function previewPersonChangesAction(personId: string, changes: PersonChange[]) {
  const userId = await requireUserId();
  const { db } = getDb();
  return previewPersonChangesCore(db, userId, personId, changes);
}

/**
 * Change someone's lists and Spaces at once, from People: roles, invites and
 * removals, as their preview (`token`) showed. If that has changed since,
 * nothing changes and this returns the new preview to show instead, since a
 * thrown error's message doesn't reach the browser.
 */
export async function savePersonChangesAction(personId: string, changes: PersonChange[], token: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const session = await getCurrentSession();
  const source = await origin(userId);
  // Checked and saved with nothing awaited between, so no other save can
  // land in between on this one SQLite connection.
  const now = previewPersonChangesCore(db, userId, personId, changes);
  if (now.token !== token) return { saved: false as const, preview: now };
  const invited = savePersonChangesCore(db, userId, personId, changes, token, source);
  if (invited.sent.length) await notifyInvited(invited, session?.user.name ?? "Someone");
  refresh();
  return { saved: true as const };
}

/**
 * Invite people by username or email, to lists and Spaces or, with none,
 * just to join Sidetrack: an email with no account gets a link to join,
 * which brings them into the places. All or nothing. Returns why it was
 * refused, else who was invited and who was emailed a link.
 */
export async function inviteAnyoneAction(people: string[], places: InvitePlace[]) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const { db } = getDb();
  let result;
  try {
    result = inviteAnyoneCore(db, session.user.id, { people, places }, await origin(session.user.id));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't send the invites." };
  }
  if (result.invited) await notifyInvited(result.invited, session.user.name);
  for (const sent of result.joinLinks) await sendJoinInvite(sent, session.user.name);
  refresh();
  return { emailed: result.joinLinks.map((s) => s.email) };
}

/** One email each to those invited, naming every place: best-effort and after answering, like a single invite. */
async function notifyInvited({ sent, places: named }: { sent: SentInvite[]; places: InvitedPlace[] }, inviterName: string) {
  const url = await appBaseUrl();
  const emails = new Map(sent.flatMap((s) => (s.member.email ? [[s.member.userId, s.member.email]] : [])));
  for (const to of emails.values()) {
    const invite = {
      to,
      inviterName,
      projectName: named[0]?.name ?? "",
      url,
      kind: named[0]?.kind,
      role: named[0]?.role,
      places: named.map(({ name, kind, role, onlyMine, within }) => ({ name, kind, role, onlyMine, within })),
    };
    after(() => notifyInvite(invite));
  }
}

/**
 * Invite someone not on Sidetrack yet, by email: to join, and with
 * `places`, to those, such as Share my day's. Returns why it was refused.
 */
export async function inviteByEmailAction(email: string, places: InvitePlace[]) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const { db } = getDb();
  let sent: SentInvitation;
  try {
    sent = inviteByEmailCore(db, session.user.id, { email, places }, await origin(session.user.id));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't send the invite." };
  }
  await sendJoinInvite(sent, session.user.name);
  refresh();
}

/** Send an invite to join again, with a new link. Returns why it was refused, such as the day's limit. */
export async function resendInvitationAction(id: string) {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const { db } = getDb();
  let sent: SentInvitation;
  try {
    sent = resendInvitationCore(db, session.user.id, id, await origin(session.user.id));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't send the invite again." };
  }
  await sendJoinInvite(sent, session.user.name);
  refresh();
}

/** The email, after answering: best-effort, as the inviter can send it again. */
async function sendJoinInvite(sent: SentInvitation, inviterName: string) {
  const invite = {
    to: sent.email,
    inviterName,
    url: `${await appBaseUrl()}/invite/${sent.token}`,
    places: sent.places,
    within: sent.within,
    days: INVITE_DAYS,
  };
  after(() => notifyJoinInvite(invite));
}

/** Cancel an invite to join. Returns why it was refused, such as it being accepted meanwhile. */
export async function cancelInvitationAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  try {
    cancelInvitationCore(db, userId, id, await origin(userId));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't cancel the invite." };
  }
  refresh();
}

/**
 * Accept an invite to join, by its link's token, as the signed-in user, and
 * go where it shows: Check-ins for someone's day, else the board. Returns
 * why it was refused, such as a link already used.
 */
export async function acceptInvitationAction(token: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  let accepted;
  try {
    accepted = acceptInvitationCore(db, token, userId, await origin(userId));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't accept the invite." };
  }
  refresh();
  redirect(accepted.within ? "/check-ins" : "/");
}

/** Change what a member of the list can do on it, and whether they see only your items. */
export async function setMemberRoleAction(
  projectId: string,
  targetUserId: string,
  role: ListRole,
  onlyMine?: boolean,
  within?: OnlyWithin | null,
) {
  const userId = await requireUserId();
  const { db } = getDb();
  setMemberRoleCore(db, userId, projectId, targetUserId, role, await origin(userId), onlyMine, within);
  refresh();
}

/** Change what someone sees of your day: today or this week, and whether they see your note or mood. */
export async function updateDayShareAction(
  personId: string,
  change: { within?: OnlyWithin; note?: boolean; mood?: boolean },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  updateDayShareCore(db, userId, personId, change, await origin(userId));
  refresh();
}

/** Stop sharing your day with someone. */
export async function stopDayShareAction(personId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  stopDayShareCore(db, userId, personId, await origin(userId));
  refresh();
}

/**
 * The Spaces and lists `person` (a username or email) already sees whole
 * that you're in: what your day shared with them shows without picking any
 * place. Empty for someone with no account.
 */
export async function alreadySharedAction(person: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const target = findUserByHandleCore(db, person);
  return target ? alreadySharedCore(db, userId, target.id) : { spaces: [], lists: [] };
}

/** Share your day with someone you already share lists with, without picking places. Returns why it was refused. */
export async function shareDayAction(person: string, share: { within: OnlyWithin; note: boolean; mood: boolean }) {
  const userId = await requireUserId();
  const { db } = getDb();
  try {
    shareDayCore(db, userId, { person, ...share }, await origin(userId));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't share your day." };
  }
  refresh();
}

/** Accept someone's shared day, every part of it at once. */
export async function acceptDayShareAction(personId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  acceptDayShareCore(db, userId, personId, await origin(userId));
  refresh();
}

/** Decline someone's shared day. */
export async function declineDayShareAction(personId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  declineDayShareCore(db, userId, personId, await origin(userId));
  refresh();
}

/** Stop seeing someone's day: it ends, as if they'd stopped sharing it. */
export async function leaveDayShareAction(personId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  leaveDayShareCore(db, userId, personId, await origin(userId));
  refresh();
}

export async function removeMemberAction(projectId: string, targetUserId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  removeMemberCore(db, userId, projectId, targetUserId, await origin(userId));
  refresh();
}

export async function createSpaceAction(input: {
  name: string;
  icon?: string | null;
  color?: SpaceColor | null;
}) {
  const userId = await requireUserId();
  const { db } = getDb();
  const space = createSpaceCore(
    db,
    userId,
    { name: input.name, icon: input.icon, color: input.color },
    await origin(userId),
  );
  refresh();
  return space;
}

export async function updateSpaceAction(
  spaceId: string,
  patch: { name?: string; icon?: string | null; color?: SpaceColor | null },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  updateSpaceCore(
    db,
    userId,
    spaceId,
    { name: patch.name, icon: patch.icon, color: patch.color },
    await origin(userId),
  );
  refresh();
}

/** Move a tray (a Space, or "personal") on the caller's board: start | end |
 * after:<id> | before:<id>. */
export async function reorderSpaceAction(trayId: string, ref: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  reorderSpaceCore(db, userId, trayId, ref, await origin(userId));
  refresh();
}

export async function deleteSpaceAction(spaceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  deleteSpaceCore(db, userId, spaceId, await origin(userId));
  refresh();
}

export async function listSpaceMembersAction(spaceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listSpaceMembersCore(db, userId, spaceId);
}

export async function listSuggestedSpaceMembersAction(spaceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listSuggestedSpaceMembersCore(db, userId, spaceId);
}

/** Remove someone from a Space, revoke their invite, or (yourself) leave. */
export async function removeSpaceMemberAction(spaceId: string, targetUserId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  removeSpaceMemberCore(db, userId, spaceId, targetUserId, await origin(userId));
  refresh();
}

export async function setSpaceMemberRoleAction(
  spaceId: string,
  targetUserId: string,
  role: SpaceRole,
  onlyMine?: boolean,
  within?: OnlyWithin | null,
) {
  const userId = await requireUserId();
  const { db } = getDb();
  setSpaceMemberRoleCore(db, userId, spaceId, targetUserId, role, await origin(userId), onlyMine, within);
  refresh();
}

export async function acceptSpaceInviteAction(spaceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  acceptSpaceInviteCore(db, userId, spaceId, await origin(userId));
  refresh();
}

export async function declineSpaceInviteAction(spaceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  declineSpaceInviteCore(db, userId, spaceId, await origin(userId));
  refresh();
}

export async function acceptInviteAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  acceptInviteCore(db, userId, projectId, await origin(userId));
  refresh();
}

export async function declineInviteAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  declineInviteCore(db, userId, projectId, await origin(userId));
  refresh();
}

/** Leave a project you were invited to (remove your own membership). */
export async function leaveProjectAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  removeMemberCore(db, userId, projectId, userId, await origin(userId));
  refresh();
}

/** Files feedback in the deployment's feedback list; returns its id and ref. */
export async function sendFeedbackAction(input: {
  kind: FeedbackKind;
  message: string;
  page?: string | null;
  release?: string | null;
  replayUrl?: string | null;
  personUrl?: string | null;
  about?: { area: FeedbackArea; rating: FeedbackRating; context: string } | null;
}): Promise<{ itemId: string; ref: string }> {
  const userId = await requireUserId();
  const { FEEDBACK_LIST_ID: listId, ADMIN_USER_IDS } = getEnv();
  if (!listId) throw new Error("feedback isn't set up here");
  // Only an admin's React Scan sends these (Debug tools).
  if (input.kind === "render-report" && !ADMIN_USER_IDS.includes(userId)) throw new Error("render reports are for admins");
  const { db } = getDb();
  const sent = submitFeedbackCore(db, userId, { ...input, listId }, await origin(userId));
  refresh();
  return sent;
}

/** Adds the user's answers to follow-up questions to feedback they just sent. */
export async function addFeedbackFollowUpAction(input: {
  itemId: string;
  answers: Array<{ question: string; answer: string }>;
  note?: string;
}) {
  const userId = await requireUserId();
  const listId = getEnv().FEEDBACK_LIST_ID;
  if (!listId) throw new Error("feedback isn't set up here");
  const { db } = getDb();
  addFeedbackFollowUpCore(db, userId, { ...input, listId }, await origin(userId));
  refresh();
}

export async function addItemAction(input: {
  projectId: string;
  title: string;
  description?: string | null;
  labels?: string[];
  labelEmoji?: Record<string, LabelEmoji>;
  positionRef?: string;
  parentId?: string | null;
  dueDate?: string | null;
  dueFrom?: string | null;
  assigneeIds?: string[];
  repeat?: Repeat | null;
  /** Added done, ticked off as it was made. */
  completed?: boolean;
  subItems?: SubItemLine[];
  /** A screenshot uploaded with uploadScreenshotAction, kept with the item. */
  screenshotId?: string | null;
  /** Images uploaded with uploadAttachmentDraftAction, attached to the item. */
  attachmentIds?: string[];
}) {
  const userId = await requireUserId();
  const { db } = getDb();
  // New labels on its lines get an emoji too.
  const allLabels = [...(input.labels ?? []), ...(input.subItems ?? []).flatMap((s) => s.labels ?? [])];
  const labelEmoji = await withAutoLabelEmoji(
    db,
    userId,
    input.projectId,
    allLabels,
    input.labelEmoji,
  );
  const it = addItemCore(db, userId, { ...input, labelEmoji }, await origin(userId));
  refresh();
  return toBoardItems(db, userId, [it])[0];
}

export async function updateItemAction(
  id: string,
  patch: {
    title?: string;
    description?: string | null;
    labels?: string[];
    labelEmoji?: Record<string, LabelEmoji>;
    assigneeIds?: string[];
    addAssigneeIds?: string[];
    removeAssigneeIds?: string[];
    dueDate?: string | null;
    dueFrom?: string | null;
    repeat?: Repeat | null;
    someday?: boolean;
  },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  const projectId = patch.labels && getItemCore(db, userId, id)?.projectId;
  const labelEmoji = projectId
    ? await withAutoLabelEmoji(db, userId, projectId, patch.labels, patch.labelEmoji)
    : patch.labelEmoji;
  const from = changeSeq();
  updateItemCore(db, userId, id, { ...patch, labelEmoji }, await origin(userId));
  // Labels can make new ones on the list, which the rows don't carry.
  if (patch.labels === undefined) return savedRows(db, userId, from, [id]);
  refresh();
}

/**
 * A checklist line added from the item's dialog, with its parent (it can
 * reopen it), the people and labels its title named, and whether it's
 * added done, as a pasted list's ticked lines are (which leaves a finished
 * parent finished).
 */
export async function addSubItemAction(
  parentId: string,
  line: { title: string; assigneeIds?: string[]; labels?: string[]; completed?: boolean },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  const parent = getItemCore(db, userId, parentId);
  if (!parent) throw new Error(`item not found: ${parentId}`);
  const labelEmoji = await withAutoLabelEmoji(db, userId, parent.projectId, line.labels);
  const from = changeSeq();
  // Only a line's own fields, whatever else the client sends.
  const { title, assigneeIds, labels, completed } = line;
  const it = addItemCore(
    db,
    userId,
    { title, assigneeIds, labels, completed: completed === true, projectId: parent.projectId, parentId, labelEmoji },
    await origin(userId),
  );
  // Labels can make new ones on the list, which the rows don't carry.
  if (line.labels?.length) {
    refresh();
    return;
  }
  return savedRows(db, userId, from, [it.id, parentId]);
}

/** Give an item a smart due date, change its rule or lead, or (null) make it plain again. */
export async function setSmartRuleAction(id: string, rule: { rule: string; lead: number } | null) {
  const userId = await requireUserId();
  const { db } = getDb();
  const it = setSmartRuleCore(db, userId, id, rule, await origin(userId));
  refresh();
  return it;
}

export async function getSmartDueAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return getSmartDueCore(db, userId, id);
}

export async function findSmartCandidatesAction(id: string, query: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return findSmartCandidatesCore(db, userId, id, query);
}

export async function addSmartMatchAction(id: string, anchorId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const it = addSmartMatchCore(db, userId, id, anchorId, null, await origin(userId));
  refresh();
  return it;
}

/** Say a match isn't one: it stops counting and isn't matched again. */
export async function removeSmartMatchAction(id: string, anchorId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const it = removeSmartMatchCore(db, userId, id, anchorId, await origin(userId));
  refresh();
  return it;
}

/** Complete an item; `subItems: "leave"` leaves the open work under it open. */
export async function completeItemAction(id: string, subItems?: "close" | "leave") {
  const userId = await requireUserId();
  const { db } = getDb();
  const from = changeSeq();
  completeItemCore(db, userId, id, await origin(userId), undefined, subItems === "leave" ? "leave" : "close");
  return savedRows(db, userId, from, groupIdsCore(db, userId, id));
}

/**
 * Cancel an item. `replacedBy` is the ref someone typed ("SDT-87"); an
 * unknown or ambiguous one refuses the whole cancel, so nothing closes on a
 * guess.
 */
export async function cancelItemAction(
  id: string,
  opts: { reason?: string | null; replacedBy?: string | null; subItems?: "close" | "leave" },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  let replacedById: string | null = null;
  const typed = opts.replacedBy?.trim();
  if (typed) {
    const found = resolveItemRefCore(db, userId, typed);
    if (found.status !== "ok") {
      throw new Error(
        found.status === "ambiguous" ? `${typed} matches more than one item` : `No item ${typed}`,
      );
    }
    replacedById = found.item.id;
  }
  const from = changeSeq();
  cancelItemCore(
    db,
    userId,
    id,
    { reason: opts.reason, replacedById, subItems: opts.subItems === "leave" ? "leave" : "close" },
    await origin(userId),
  );
  return savedRows(db, userId, from, groupIdsCore(db, userId, id));
}

export async function uncompleteItemAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const from = changeSeq();
  uncompleteItemCore(db, userId, id, await origin(userId));
  return savedRows(db, userId, from, groupIdsCore(db, userId, id));
}

/** Change which day, in the user's time zone, a finished item was done (setCompletedOn). */
export async function setCompletedOnAction(id: string, day: string, subItems?: "close" | "leave") {
  const userId = await requireUserId();
  const { db } = getDb();
  const timeZone = getTimeZoneCore(db, userId);
  if (!timeZone) throw new Error("time zone not known yet");
  const from = changeSeq();
  setCompletedOnCore(db, userId, String(id), String(day), timeZone, await origin(userId), subItems === "leave" ? "leave" : "close");
  // Ticking an open item off ticks its checklist, and maybe its parent.
  return savedRows(db, userId, from, groupIdsCore(db, userId, String(id)));
}

export async function listDoneBeforeAction(opts: {
  before: number;
  limit: number;
  query?: string;
}) {
  const userId = await requireUserId();
  const { db } = getDb();
  const { before, limit, query } = opts;
  const page = listDoneBeforeCore(db, userId, { before, limit, query });
  return { ...page, items: toBoardItems(db, userId, page.items) };
}

/**
 * Rewind's counts for the viewer's last `weeks` weeks, oldest day first,
 * today last: what got done and added each day, and how many were open,
 * in `listIds` when given (null for every list); the weeks up to `end`
 * (YYYY-MM-DD) instead, to look further back.
 */
export async function historyAction(weeks: number, listIds: string[] | null = null, end: string | null = null) {
  const userId = await requireUserId();
  const lists = Array.isArray(listIds) ? listIds.slice(0, 1000).map(String) : undefined;
  return historyWeeksCore(getDb().db, userId, Number(weeks), {
    listIds: lists,
    end: end !== null && isDay(String(end)) ? String(end) : undefined,
  });
}

/**
 * One of the viewer's days in Rewind: what was finished or added on it
 * (with their parents), when it started and ended, and their check-in and
 * wrap-up for it.
 */
export async function historyDayAction(day: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  if (!isDay(String(day))) throw new Error("not a day");
  const found = historyOnCore(db, userId, day);
  return { ...found, items: toBoardItems(db, userId, found.items) };
}

/** An item the viewer can open, with its sub-items, to show one not on their board. */
export async function getItemWithSubItemsAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return toBoardItems(db, userId, getItemWithSubItemsCore(db, userId, String(id)));
}

export async function reorderItemAction(id: string, ref: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const from = changeSeq();
  reorderItemCore(db, userId, id, ref, await origin(userId));
  // Only its own position changes.
  return savedRows(db, userId, from, [id]);
}

export async function setItemsCollapsedAction(ids: string[], collapsed: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  const from = changeSeq();
  setItemsCollapsedCore(db, userId, ids, collapsed);
  return savedRows(db, userId, from, ids);
}

// The order from before the sort, null when it was already sorted, or false
// when Jev couldn't rank the items for a priority sort (AI off or failed).
export async function sortItemsAction(projectId: string, by: ItemSort) {
  const userId = await requireUserId();
  const { db } = getDb();
  const priority = by === "priority" ? await itemPrioritiesCore(db, userId, projectId) : undefined;
  if (priority === null) return false;
  const previous = sortItemsCore(db, userId, projectId, by, await origin(userId), priority);
  refresh();
  return previous;
}

export async function setItemOrderAction(projectId: string, ids: string[]) {
  const userId = await requireUserId();
  const { db } = getDb();
  setItemOrderCore(db, userId, projectId, ids, await origin(userId));
  refresh();
}

export async function setItemParentAction(
  id: string,
  parentId: string | null,
  position?: string,
) {
  const userId = await requireUserId();
  const { db } = getDb();
  // The checklist it leaves and the one it joins.
  const left = groupIdsCore(db, userId, id);
  const from = changeSeq();
  setItemParentCore(db, userId, id, parentId, await origin(userId), position);
  return savedRows(db, userId, from, [...left, ...groupIdsCore(db, userId, id)]);
}

/** Add a parent in the item's place, with the item as its first sub-item: the rows, and the new parent. */
export async function addParentItemAction(id: string, title: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const from = changeSeq();
  const parent = addParentItemCore(db, userId, id, title, await origin(userId));
  const saved = savedRows(db, userId, from, groupIdsCore(db, userId, id));
  return { ...saved, parent: saved.items.find((i) => i.id === parent.id) ?? null };
}

export async function previewMoveItemAction(id: string, projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return previewMoveItemCore(db, userId, id, projectId);
}

/**
 * Move an item to another list as its preview (`token`) showed. If the move
 * has changed since, nothing moves and this returns the new preview to show
 * instead, since a thrown error's message doesn't reach the browser.
 */
export async function moveItemAction(
  id: string,
  projectId: string,
  token: string,
  labelChoice?: MissingLabelChoice,
  /** Where among the list's top-level items: top (default), end, after:<id> or before:<id>. */
  position?: string,
) {
  const userId = await requireUserId();
  const { db } = getDb();
  const now = previewMoveItemCore(db, userId, id, projectId);
  if (now.token !== token) return { moved: false as const, plan: now };
  // The browser only shows what moved; it reads the item back on refresh.
  const { from, to, refs, matchedLabels, missingLabels, unassigned } = moveItemCore(
    db,
    userId,
    id,
    { projectId, token, missingLabels: labelChoice, position },
    await origin(userId),
  );
  refresh();
  return {
    moved: true as const,
    plan: { from, to, refs, matchedLabels, missingLabels, unassigned, token },
  };
}

export async function deleteItemAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  // Its sub-items go with it.
  const ids = groupIdsCore(db, userId, id);
  const from = changeSeq();
  deleteItemCore(db, userId, id, await origin(userId));
  return savedRows(db, userId, from, ids);
}

/** Add a photo's reviewed lines to the board (the review screen's Add). */
export async function addFromSourceAction(sourceId: string, reviews: LineReview[]) {
  const userId = await requireUserId();
  const { db } = getDb();
  const result = addFromSourceCore(db, userId, sourceId, reviews, await origin(userId));
  refresh();
  return result;
}

/**
 * Keep a screenshot pasted into New item, sent as `screenshot` in a form, and
 * return its id for the item to be added with. Nothing on the board changes,
 * so no refresh.
 */
export async function uploadScreenshotAction(form: FormData) {
  const userId = await requireUserId();
  const file = form.get("screenshot");
  if (!(file instanceof Blob)) throw new Error("no screenshot");
  const { db } = getDb();
  return addScreenshotCore(db, userId, new Uint8Array(await file.arrayBuffer()));
}

/** Drop a screenshot taken off New item, or left on it when it's cancelled. */
export async function discardScreenshotAction(sourceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  discardSourceCore(db, userId, sourceId, "screenshot");
}

/** The image sent as `image` in a form, as bytes, refusing an oversized one before reading it. */
async function formImage(form: FormData): Promise<Uint8Array> {
  const file = form.get("image");
  if (!(file instanceof Blob)) throw new Error("no image");
  if (file.size > ATTACHMENT_MAX_BYTES) throw new Error("image too large");
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Keep an image dropped on or picked in New item, sent as `image` in a form,
 * and return it for the item to be added with. Nothing on the board changes,
 * so no refresh.
 */
export async function uploadAttachmentDraftAction(form: FormData) {
  const userId = await requireUserId();
  const bytes = await formImage(form);
  return addAttachmentDraftCore(getDb().db, userId, bytes);
}

/** Drop an image taken off New item, or left on it when it's cancelled. */
export async function discardAttachmentDraftAction(id: string) {
  const userId = await requireUserId();
  discardAttachmentDraftCore(getDb().db, userId, id);
}

/** Attach an image, sent as `image` in a form, to an item; returns its row. */
export async function addAttachmentAction(itemId: string, form: FormData) {
  const userId = await requireUserId();
  const bytes = await formImage(form);
  const { db } = getDb();
  const from = changeSeq();
  addAttachmentCore(db, userId, itemId, bytes, await origin(userId));
  return savedRows(db, userId, from, [itemId]);
}

/** Take an image off its item; returns the item's row. */
export async function removeAttachmentAction(itemId: string, id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const from = changeSeq();
  removeAttachmentCore(db, userId, id, await origin(userId));
  return savedRows(db, userId, from, [itemId]);
}

/** Drop a photo that hasn't been added. */
export async function discardSourceAction(sourceId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  discardSourceCore(db, userId, sourceId);
  refresh();
}

/** The photo an item was added from, and where on it, for the item's dialog. */
/** The item a cancelled one was replaced by, as its cancelled chip names it: null when it's gone or out of sight. */
export async function getReplacementAction(itemId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const replacedById = getItemCore(db, userId, itemId)?.replacedById;
  const it = replacedById ? getItemCore(db, userId, replacedById) : undefined;
  if (!it) return null;
  const prefix = projectRefPrefixesCore(db, userId)[it.projectId] ?? "";
  return { id: it.id, ref: formatItemRef(prefix, it.number), title: it.title, done: it.completedAt !== null };
}

/** An item's comments, and who a comment on it can mention: one read, as
 * Next runs a page's actions one at a time. */
export async function listCommentsAction(itemId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return {
    comments: listCommentsCore(db, userId, itemId),
    mentionable: listMentionableCore(db, userId, itemId),
  };
}

export async function listRecentCommentsAction(opts: {
  projectId?: string;
  limit?: number;
} = {}) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listRecentCommentsCore(db, userId, opts);
}

export async function addCommentAction(itemId: string, body: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const comment = addCommentCore(db, userId, itemId, body, await origin(userId));
  const notice = mentionNoticeCore(db, userId, comment);
  // Emailed once the comment has answered: best-effort (notifyMentions never
  // throws), and a slow mail server mustn't hold up the page's saves.
  if (notice) {
    const url = await appBaseUrl();
    after(() => notifyMentions(notice, url));
  }
  refresh();
  return comment;
}

export async function updateCommentAction(id: string, body: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const before = getCommentCore(db, userId, id)?.body;
  const comment = updateCommentCore(db, userId, id, body, await origin(userId));
  // Only the people the edit newly mentions hear about it.
  const notice = mentionNoticeCore(db, userId, comment, before);
  if (notice) {
    const url = await appBaseUrl();
    after(() => notifyMentions(notice, url));
  }
  refresh();
  return comment;
}

export async function deleteCommentAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  deleteCommentCore(db, userId, id, await origin(userId));
  refresh();
}

/**
 * React to something with an emoji, or take it back. Made in quick runs, so
 * no refresh: it returns the target's reactions as saved, for the one place
 * showing them, and live updates reach everyone else.
 */
export async function toggleReactionAction(target: ReactionRef, emoji: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  toggleReactionCore(db, userId, target, emoji, await origin(userId));
  return listReactionsCore(db, userId, [target])[reactionKey(target)] ?? [];
}

/** Fold away or show the Agenda's No date section, for the signed-in user. */
export async function setNoDateCollapsedAction(collapsed: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  setNoDateCollapsedCore(db, userId, collapsed);
  refresh();
}

/** Fold away or show one list's card in the Agenda's No date section, for the signed-in user. */
export async function setNoDateListFoldedAction(projectId: string, folded: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  setNoDateListFoldedCore(db, userId, projectId, folded);
  refresh();
}

/** Fold away or show the Agenda's Overdue section, for the signed-in user. */
export async function setOverdueCollapsedAction(collapsed: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  setOverdueCollapsedCore(db, userId, collapsed);
  refresh();
}

/** Mark changelog posts read or dismissed (one, or all at once), for the signed-in user. */
export async function markPostsSeenAction(slugs: string[]) {
  const userId = await requireUserId();
  const { db } = getDb();
  markPostsSeenCore(db, userId, slugs);
  refresh();
}

/** Send a card in the Agenda's Get started stack to the back, for the signed-in user. */
export async function sendGetStartedToBackAction(step: GetStartedStep) {
  const userId = await requireUserId();
  const { db } = getDb();
  sendGetStartedToBackCore(db, userId, step);
  refresh();
}

/** Collapse or open the Agenda's Get started stack, for the signed-in user. */
export async function setGetStartedCollapsedAction(collapsed: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  setGetStartedCollapsedCore(db, userId, collapsed);
  refresh();
}

/**
 * The app is open in its own window on this platform, or the user says
 * they've installed it there. A no-op once recorded.
 */
export async function recordInstallAction(platform: InstallPlatform) {
  const userId = await requireUserId();
  const { db } = getDb();
  recordInstallCore(db, userId, platform, await origin(userId));
  refresh();
}

/**
 * The signed-in user has read the Agenda's greeting, so the next looks back
 * from now. No refresh: the greeting they're looking at stays as it is.
 */
export async function setAgendaReadAction() {
  const userId = await requireUserId();
  const { db } = getDb();
  setAgendaReadAtCore(db, userId, Date.now());
}

/**
 * The signed-in user's note for today, in their time zone; "" removes it.
 * `added` are suggested tags it has that aren't theirs yet, kept as their
 * own first, so the note reads back with them. Returns the note as kept and
 * their own tags. Refreshes, so their own Check-ins card shows it.
 */
export async function setDayNoteAction(text: string, added: string[] = []) {
  const userId = await requireUserId();
  const { db } = getDb();
  const timeZone = getTimeZoneCore(db, userId);
  if (!timeZone) throw new Error("time zone not known yet");
  const dayTags = keepDayTags(db, userId, Array.isArray(added) ? added.slice(0, 10).map(String) : []);
  const note = setDayNoteCore(db, userId, dayOf(Date.now(), timeZone), String(text));
  refresh();
  return { note, dayTags };
}

/**
 * Put an item in a part of the signed-in user's today, in their time zone,
 * or with null back in whichever part it is (dayPlans.ts). Refreshes, so the
 * Brief shows it there.
 */
export async function setDayPartAction(itemId: string, part: DayPart | null) {
  const userId = await requireUserId();
  const { db } = getDb();
  const timeZone = getTimeZoneCore(db, userId);
  if (!timeZone) throw new Error("time zone not known yet");
  if (part !== null && !isDayPart(part)) throw new Error(`not a part of the day: ${String(part)}`);
  setDayPartCore(db, userId, dayOf(Date.now(), timeZone), String(itemId), part);
  refresh();
}

/** Take one of the signed-in user's own day tags off. Returns their own tags as kept. No refresh: only a tag the note doesn't use comes off, so nothing shown changes. */
export async function removeDayTagAction(tag: string) {
  const userId = await requireUserId();
  return removeDayTagCore(getDb().db, userId, String(tag));
}

/**
 * Close the signed-in user's today, in their time zone, with how it went;
 * writing it again changes the words, not when it was closed. Refreshes, so
 * their own Check-ins card shows it.
 */
export async function closeDayAction(text: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const timeZone = getTimeZoneCore(db, userId);
  if (!timeZone) throw new Error("time zone not known yet");
  const kept = closeDayCore(db, userId, dayOf(Date.now(), timeZone), String(text), await origin(userId));
  refresh();
  return kept;
}

/** Save the browser's timezone for agents' "today". No refresh: nothing shown changes. */
export async function setTimeZoneAction(timeZone: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  setTimeZoneCore(db, userId, timeZone);
}

export async function setBoardFiltersAction(filters: ItemFilters) {
  const userId = await requireUserId();
  const { db } = getDb();
  setBoardFiltersCore(db, userId, filters);
  // So a board the router kept (back from Settings) opens with them too.
  refresh();
}

/** How the viewer likes their Agenda greeting; it applies from their next one. */
export async function setGreetingPrefsAction(prefs: GreetingPrefs) {
  const userId = await requireUserId();
  const { db } = getDb();
  return setGreetingPrefsCore(db, userId, prefs);
}

/** Upload an avatar image (already shrunk by the browser) for the signed-in user. */
export async function uploadAvatarAction(formData: FormData) {
  const userId = await requireUserId();
  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("no avatar file");
  // Refuse an oversized file before reading it; setUploadedAvatar checks too.
  if (file.size > AVATAR_MAX_BYTES) throw new Error("avatar file is too large");
  const { db } = getDb();
  setUploadedAvatarCore(db, userId, new Uint8Array(await file.arrayBuffer()), await origin(userId));
  refresh();
}

/**
 * Change the signed-in user's username, keeping the casing they typed.
 * Returns the reason it was refused ("taken", "reserved", …): production
 * builds hide a thrown Server Action's message, and these are expected.
 */
export async function setUsernameAction(
  username: string,
): Promise<{ error: string } | undefined> {
  const userId = await requireUserId();
  const { db } = getDb();
  try {
    setUsernameCore(db, userId, username, await origin(userId));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Couldn't update username." };
  }
  refresh();
}

/** Set the signed-in user's avatar to an image URL, or clear it with null. */
export async function setAvatarUrlAction(url: string | null) {
  const userId = await requireUserId();
  const { db } = getDb();
  setAvatarUrlCore(db, userId, url, await origin(userId));
  refresh();
}

export async function addLabelAction(
  projectId: string,
  input: { name: string; emoji?: string | null; emojiChosen?: boolean },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  const l = addLabelCore(db, userId, projectId, input, await origin(userId));
  refresh();
  return l;
}

export async function updateLabelAction(
  id: string,
  patch: { name?: string; emoji?: string | null; emojiChosen?: boolean; archived?: boolean },
) {
  const userId = await requireUserId();
  const { db } = getDb();
  const l = updateLabelCore(
    db,
    userId,
    id,
    await withAutoLabelRename(db, userId, id, patch),
    await origin(userId),
  );
  refresh();
  return l;
}

/** `token` is from the label's usage, as listLabelUsageAction gave it. */
export async function deleteLabelAction(id: string, token: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  deleteLabelCore(db, userId, id, token, await origin(userId));
  refresh();
}

export async function listLabelUsageAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listLabelUsageCore(db, userId, projectId);
}

export async function listLabelsAction(projectId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listLabelsCore(db, userId, projectId);
}

export async function listAuditAction(opts: {
  projectId?: string;
  itemId?: string;
  source?: AuditSource;
  limit?: number;
} = {}) {
  const userId = await requireUserId();
  const { db } = getDb();
  return listAuditCore(db, userId, opts);
}

export async function createApiKeyAction(name: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const { record, plaintext } = createApiKeyCore(db, userId, name, await origin(userId));
  revalidatePath("/settings/agents");
  // plaintext is returned to the caller exactly once, then never persisted.
  return { record, plaintext };
}

/** A key for one of the apps Settings → Agents connects, named after it and listed there. */
export async function createAppKeyAction(app: KeyApp) {
  const userId = await requireUserId();
  const { db } = getDb();
  const { record, plaintext } = createApiKeyCore(db, userId, app, await origin(userId), app);
  revalidatePath("/settings/agents");
  // plaintext is returned to the caller exactly once, then never persisted.
  return { record, plaintext };
}

export async function addGithubWebhookSecretAction(name: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const { id, secret } = addGithubWebhookSecretCore(db, userId, name, await origin(userId));
  revalidatePath("/settings/github");
  // The secret is shown once, to paste into GitHub.
  return { id, secret };
}

export async function removeGithubWebhookSecretAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  removeGithubWebhookSecretCore(db, userId, id, await origin(userId));
  revalidatePath("/settings/github");
}

/**
 * Connect the signed-in user's iCloud calendars. Returns the reason in
 * words when iCloud refuses or can't be reached, since production hides a
 * thrown error's message.
 */
export async function connectICloudAction(username: string, password: string): Promise<{ error: string | null }> {
  const userId = await requireUserId();
  const config = calendarConfig();
  if (!config) return { error: "Calendars aren't set up on this server." };
  const { db } = getDb();
  try {
    await connectICloudCore(db, userId, { username, password }, await origin(userId), config);
  } catch (error) {
    if (error instanceof CalendarConnectError) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/calendars");
  refresh();
  return { error: null };
}

export async function disconnectCalendarAccountAction(accountId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  disconnectCalendarAccountCore(db, userId, accountId, await origin(userId));
  revalidatePath("/settings/calendars");
  refresh();
}

export async function setCalendarIncludedAction(calendarId: string, included: boolean) {
  const userId = await requireUserId();
  const config = calendarConfig();
  const { db } = getDb();
  if (!setCalendarIncludedCore(db, userId, calendarId, included, await origin(userId))) return;
  // Including one fetches its events after this returns, rather than at the
  // next sync, so the page's other saves don't wait on iCloud.
  if (included && config) {
    const account = listCalendarAccountsCore(db, userId).find((a) => a.calendars.some((c) => c.id === calendarId));
    if (account) after(() => syncCalendarAccountCore(db, account.id, config));
  }
  revalidatePath("/settings/calendars");
  refresh();
}

export async function syncCalendarAccountAction(accountId: string) {
  const userId = await requireUserId();
  const config = calendarConfig();
  const { db } = getDb();
  if (!config || !listCalendarAccountsCore(db, userId).some((a) => a.id === accountId)) return;
  await syncCalendarAccountCore(db, accountId, config);
  revalidatePath("/settings/calendars");
  refresh();
}

export async function removeGithubWebhookAction() {
  const userId = await requireUserId();
  const { db } = getDb();
  removeGithubWebhookCore(db, userId, await origin(userId));
  revalidatePath("/settings/github");
}

export async function createEmailAddressAction() {
  const userId = await requireUserId();
  const { db } = getDb();
  createEmailAddressCore(db, userId, await origin(userId));
  revalidatePath("/settings/email");
}

export async function removeEmailAddressAction() {
  const userId = await requireUserId();
  const { db } = getDb();
  removeEmailAddressCore(db, userId, await origin(userId));
  revalidatePath("/settings/email");
}

/** Disconnect an app connected by OAuth (Settings → Agents): it has to ask again. */
export async function disconnectOAuthAppAction(clientId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const removed = disconnectOAuthAppCore(db, userId, clientId, await origin(userId));
  revalidatePath("/settings/agents");
  return { removed };
}

export async function revokeApiKeyAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const removed = revokeApiKeyCore(db, userId, id, await origin(userId));
  revalidatePath("/settings/agents");
  return { removed };
}

/** Forget one of the user's Mac app installs (Settings → Devices). */
export async function removeDeviceAction(id: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const removed = removeDeviceCore(db, userId, id, await origin(userId));
  revalidatePath("/settings", "layout");
  return { removed };
}

/**
 * Make an agent (Settings → Agents). Its API key and signing secret come
 * back together, the only time they're shown.
 */
export async function createAgentAction(input: {
  name: string;
  handle: string;
  url?: string | null;
  projectIds?: string[];
}) {
  const userId = await requireUserId();
  const { db } = getDb();
  // Only these: an app's agent is made by createAppAgentAction.
  const { name, handle, url, projectIds } = input;
  const created = createAgentCore(db, userId, { name, handle, url, projectIds }, await origin(userId));
  revalidatePath("/settings/agents");
  // It joined lists, so boards showing them gain a member.
  if (projectIds?.length) refresh();
  return created;
}

/**
 * An agent of its own for an app Settings → Agents connects, on the lists
 * picked for it, so it sees only those. One that connects by key gets its
 * key back, once; one that signs in (claude.ai) acts as it from its next
 * call, and gets no key, since it never uses one.
 */
export async function createAppAgentAction(app: AgentApp, projectIds: string[]) {
  const userId = await requireUserId();
  const { db } = getDb();
  const { agent, key } = createAppAgentCore(db, userId, app, await origin(userId), projectIds);
  revalidatePath("/settings/agents");
  // It joined lists, so boards showing them gain a member.
  refresh();
  return { id: agent.id, key: (OAUTH_APPS as readonly string[]).includes(app) ? null : key };
}

/**
 * Have an app that signs in (claude.ai) act as the person again, on every
 * list they can open, from its next call: its agent is deleted, leaving its
 * lists, while the app stays connected.
 */
export async function actAsYouAction(app: OAuthAppName) {
  const userId = await requireUserId();
  const { db } = getDb();
  // A plain string at runtime: never let it reach a key-holding agent.
  if (!OAUTH_APPS.includes(app)) throw new Error("unknown app");
  const agent = appAgentCore(db, userId, app);
  if (!agent) return;
  deleteAgentCore(db, userId, agent.userId, await origin(userId), { actAsOwner: true });
  revalidatePath("/settings/agents");
  refresh();
}

export async function setAgentUrlAction(agentId: string, url: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const set = setAgentUrlCore(db, userId, agentId, url, await origin(userId));
  revalidatePath("/settings/agents");
  // A first delivery URL comes with a new signing secret, shown once.
  return set;
}

/** A new API key for the agent; the old one stops working. Shown once. */
export async function rotateAgentKeyAction(agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const rotated = rotateAgentKeyCore(db, userId, agentId, await origin(userId));
  revalidatePath("/settings/agents");
  return rotated;
}

/** A new signing secret for the agent. Shown once. */
export async function rotateAgentSecretAction(agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const rotated = rotateAgentSecretCore(db, userId, agentId, await origin(userId));
  revalidatePath("/settings/agents");
  return rotated;
}

export async function deleteAgentAction(agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  deleteAgentCore(db, userId, agentId, await origin(userId));
  revalidatePath("/settings/agents");
  refresh();
}

/**
 * Post a signed test request to the agent, to check it's reached. Returns
 * how it went rather than throwing, for the settings row to show inline.
 */
export async function sendAgentTestAction(agentId: string): Promise<{ ok: boolean; error?: string }> {
  const userId = await requireUserId();
  const { db } = getDb();
  const request = testRequestCore(db, userId, agentId);
  try {
    await deliverAgentRequestCore(db, request);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  } finally {
    revalidatePath("/settings/agents");
  }
}

/** Ask for one of the viewer's agents to join a list (at once where they're its admin). */
export async function joinListAction(agentId: string, projectId: string, role: ListRole) {
  const userId = await requireUserId();
  const { db } = getDb();
  const joined = joinListCore(db, userId, agentId, projectId, role, await origin(userId));
  revalidatePath("/settings/agents");
  refresh();
  return joined;
}

/** As the list's admin, let an agent that asked join it. */
export async function acceptJoinRequestAction(projectId: string, agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  answerJoinRequestCore(db, userId, projectId, agentId, true, await origin(userId));
  refresh();
}

/**
 * As the list's admin, approve (make it, as your own change) or decline a
 * change an agent proposed. No MCP tool does this: approving is what an
 * agent asks a person for.
 */
export async function answerProposalAction(id: string, approve: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  answerProposalCore(db, userId, String(id), approve === true, await origin(userId));
  refresh();
}

/** As the list's admin, turn away an agent that asked to join it. */
export async function declineJoinRequestAction(projectId: string, agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  answerJoinRequestCore(db, userId, projectId, agentId, false, await origin(userId));
  refresh();
}

/** Follow or unfollow an item, to hear its activity. */
export async function setFollowingAction(itemId: string, following: boolean) {
  const userId = await requireUserId();
  const { db } = getDb();
  setFollowingCore(db, userId, itemId, following);
  refresh();
}

/**
 * Set how much the viewer hears about a scope ("all", "space:<id>" or
 * "list:<id>"); null goes back to what it inherits.
 */
export async function setNotificationLevelAction(scope: string, level: NotificationLevel | null) {
  const userId = await requireUserId();
  const { db } = getDb();
  setNotificationLevelCore(db, userId, String(scope), level);
  refresh();
}

/** Mark the viewer's notifications `ids` seen, or all of them. */
export async function markNotificationsReadAction(ids?: string[]) {
  const userId = await requireUserId();
  const { db } = getDb();
  markNotificationsReadCore(db, userId, ids);
  refresh();
}

/** The server's VAPID keys; push actions refuse to run without them. */
function requireVapid() {
  const vapid = getEnv().VAPID;
  if (!vapid) throw new Error("push notifications aren't set up on this server");
  return vapid;
}

export async function savePushSubscriptionAction(input: PushSubscriptionInput) {
  const userId = await requireUserId();
  const { db } = getDb();
  const vapid = requireVapid();
  // Pick the fields, so a crafted call can't pass others.
  const { endpoint, keys, deviceLabel } = input;
  savePushSubscriptionCore(
    db,
    userId,
    { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth }, deviceLabel },
    vapid.publicKey,
  );
  revalidatePath("/settings/notifications");
}

export async function removePushSubscriptionAction(endpoint: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  removePushSubscriptionCore(db, userId, endpoint);
  revalidatePath("/settings/notifications");
}

/** Send a notification to each of the user's devices, to check push works. */
export async function sendTestPushAction() {
  const userId = await requireUserId();
  const { db } = getDb();
  const vapid = requireVapid();
  const { sent, gone } = await sendPush(
    pushTargetsCore(db, userId, vapid.publicKey),
    {
      title: "Sidetrack",
      body: "Notifications are on for this device.",
      url: "/settings/notifications",
      tag: "test",
    },
    vapid,
  );
  forgetPushSubscriptionsCore(db, gone);
  if (gone.length) revalidatePath("/settings/notifications");
  return { sent };
}

/**
 * Start one of the viewer's agents on an item (assigning it in the picker).
 * The session opens first, so the board shows the agent at once; if its
 * webhook can't be reached, that session ends again and this throws.
 */
export async function startAgentAction(itemId: string, agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const { session, request } = requestWorkCore(db, userId, itemId, agentId, await origin(userId));
  try {
    if (request) await deliverAgentRequestCore(db, request);
  } catch (e) {
    endAgentSessionCore(db, userId, session.id, await origin(userId), (e as Error).message);
    refresh();
    throw e;
  }
  refresh();
}

/**
 * Stop one of the viewer's agents on an item (unassigning it). The agent is
 * told first and the session ends once it has been, so a stop that couldn't
 * be delivered stays on the board to try again. With no webhook left to
 * tell, it just ends.
 */
export async function stopAgentAction(itemId: string, agentId: string) {
  const userId = await requireUserId();
  const { db } = getDb();
  const found = stopRequestCore(db, userId, itemId, agentId);
  if (!found) return;
  if (found.request) await deliverAgentRequestCore(db, found.request);
  endAgentSessionCore(db, userId, found.session.id, await origin(userId));
  refresh();
}
