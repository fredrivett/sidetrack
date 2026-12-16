"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { UserMinus, UserPlus } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import {
  inviteAnyoneAction,
  listMembersAction,
  listSuggestedCollaboratorsAction,
  removeMemberAction,
  setMemberRoleAction,
} from "@/app/actions";
import type { InvitationView } from "@/core/invitations";
import type { CollaboratorView, MemberView } from "@/core/members";
import { LIST_ROLES, type ListRole } from "@/core/schema";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  ResponsiveDialog,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogHeader,
} from "@/components/ui/responsive-dialog";
import { InvitedRow } from "./CheckInsView";
import { everyoneIn, PeopleInput } from "./PeopleInput";
import { RoleOptions, RoleSelect } from "./RoleSelect";
import { runAction } from "./run-action";
import { useDraft } from "./use-draft";
import { useStoredState } from "./use-stored-state";
import { ARMED_MENU_ITEM, useTapToConfirm } from "./use-tap-to-confirm";

function displayName(m: CollaboratorView) {
  return m.displayUsername ? `@${m.displayUsername}` : (m.name ?? m.email ?? m.userId);
}

/**
 * Owner-only panel to manage a project's collaborators: invite by username or
 * email (or with one tap, someone from the owner's other lists), see who's a
 * member (and who has a pending invite), and remove them. Members and
 * suggestions are lazy-loaded when the dialog opens.
 */
export function ShareDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  invited,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string | null;
  projectName: string;
  /** Links to join that nobody has accepted yet, those for this list shown here. */
  invited: InvitationView[];
}) {
  const joinLinks = invited.filter((i) => i.places.some((p) => p.kind === "list" && p.id === projectId));
  const [members, setMembers] = useState<MemberView[]>([]);
  const [suggestions, setSuggestions] = useState<CollaboratorView[]>([]);
  // Who's being invited, and as what, outlive a reload: the role is part
  // of the draft, and stays as chosen between invites.
  const draft = useDraft(projectId ? `share:${projectId}:person` : null);
  const person = draft.value;
  const [role, setRole] = useStoredState<ListRole>(
    `draft:share:${projectId ?? ""}:role`,
    "editor",
  );
  // Those added as chips, part of the draft too.
  const [people, setPeople] = useStoredState<string[]>(`draft:share:${projectId ?? ""}:people`, []);
  const everyone = everyoneIn(people, person);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // Which action the transition is running, so only its button shows it:
  // "invite" (the form), "role", the @handle of a suggestion being invited,
  // or the id of the person being removed.
  const [busy, setBusy] = useState<string | null>(null);
  // Removing someone takes a second tap: it also takes them off their items.
  const tap = useTapToConfirm();

  // Always holds the currently-open project (synced in the load effect below).
  // An invite/remove fetches the roster for the project it was issued against;
  // if the dialog has since moved to another project, that late response must
  // not overwrite the new roster.
  const latestProjectId = useRef(projectId);
  const personRef = useRef<HTMLInputElement>(null);

  // Clear the form when the dialog opens (or switches project) — the render-time
  // reset pattern, so we don't setState synchronously inside the load effect.
  const [opened, setOpened] = useState({ open, projectId });
  if (opened.open !== open || opened.projectId !== projectId) {
    setOpened({ open, projectId });
    setError(null);
    // Suggestions are for one project: an Invite left over from the last one
    // would invite that person here, so hide them until this project's load.
    setSuggestions([]);
    // A tap armed before closing must not carry over to the next open.
    tap.reset();
  }

  // Load the roster whenever the dialog opens for a project.
  useEffect(() => {
    latestProjectId.current = projectId;
    if (!open || !projectId) return;
    let active = true;
    void runAction(
      Promise.all([
        listMembersAction(projectId),
        listSuggestedCollaboratorsAction(projectId),
      ]).then(
        ([rows, suggested]) => {
          if (!active) return;
          setMembers(rows);
          setSuggestions(suggested);
        },
        // Once the dialog has closed or moved on, a failed load is moot, but a
        // signed-out session's redirect to /login still goes through.
        (error) => {
          unstable_rethrow(error);
          if (active) throw error;
        },
      ),
      "load who's on this list",
    );
    return () => {
      active = false;
    };
  }, [open, projectId]);

  // Re-read members and suggestions after an invite or removal, so a person
  // moves between the two lists. The change has already committed, so a failed
  // re-read isn't reported as a failed invite/removal; the board's own refresh
  // and the next open bring the lists up to date.
  async function reload(id: string) {
    try {
      const [rows, suggested] = await Promise.all([
        listMembersAction(id),
        listSuggestedCollaboratorsAction(id),
      ]);
      if (latestProjectId.current !== id) return;
      setMembers(rows);
      setSuggestions(suggested);
    } catch (err) {
      // A signed-out session rejects with Next's redirect to /login.
      unstable_rethrow(err);
      // Leave the lists as they were.
    }
  }

  // Invite people, from the form or a suggestion, as Invite people does:
  // anyone not on Sidetrack yet gets a link to join that brings them here.
  // `fromForm` clears the form on success.
  function invite(handles: string[], fromForm: boolean) {
    if (handles.length === 0 || !projectId || pending) return;
    setError(null);
    setBusy(fromForm ? "invite" : handles[0]);
    start(async () => {
      let refused: string | undefined;
      try {
        const place = { kind: "list", id: projectId, role } as const;
        refused = (await inviteAnyoneAction(handles, [place]))?.error;
      } catch (err) {
        unstable_rethrow(err);
        refused = "Couldn't send the invite. Please try again.";
      }
      if (refused) {
        if (latestProjectId.current === projectId) setError(refused);
        return;
      }
      if (fromForm && latestProjectId.current === projectId) {
        draft.clear();
        setPeople([]);
      }
      await reload(projectId);
    });
  }

  // Whose items someone sees: the owner's (yours), or, for someone a member
  // shares their own day with, that member's, by name (as SpacesPanel does).
  const limit = (m: (typeof members)[number]) =>
    m.sharerName ? { value: false, someoneElse: m.sharerName } : { value: m.onlyAssignedTo !== null };

  function changeRole(targetUserId: string, next: ListRole, onlyMine?: boolean) {
    if (!projectId) return;
    setError(null);
    setBusy("role");
    start(async () => {
      try {
        await setMemberRoleAction(projectId, targetUserId, next, onlyMine);
      } catch (err) {
        unstable_rethrow(err);
        if (latestProjectId.current !== projectId) return;
        setError("Couldn't change what they can do. Please try again.");
        return;
      }
      await reload(projectId);
    });
  }

  function remove(targetUserId: string) {
    if (!projectId) return;
    setBusy(targetUserId);
    start(async () => {
      try {
        await removeMemberAction(projectId, targetUserId);
      } catch (err) {
        unstable_rethrow(err);
        if (latestProjectId.current !== projectId) return;
        setError("Couldn't remove that person. Please try again.");
        return;
      }
      await reload(projectId);
    });
  }

  return (
    // Closing drops what's typed, as cancelling does.
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          draft.clear();
          setPeople([]);
          setRole("editor");
        }
        onOpenChange(next);
      }}
    >
      <ResponsiveDialogContent initialFocus={personRef}>
        <ResponsiveDialogHeader stack className="gap-0.5">
          <div className="flex items-center gap-2">
            <ResponsiveDialogTitle className="min-w-0 break-words">
              Share “{projectName}”
            </ResponsiveDialogTitle>
            <ResponsiveDialogCloseButton className="ml-auto shrink-0" />
          </div>
          <ResponsiveDialogDescription className="text-xs text-neutral-500">
            Invite people by username or email, and they’ll see it once they
            accept. Anyone not on Sidetrack yet gets an email to join.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogHeader stack>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              invite(everyone, true);
            }}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <PeopleInput
                  inputRef={personRef}
                  people={people}
                  onPeopleChange={setPeople}
                  typed={person}
                  onTypedChange={draft.set}
                  disabled={pending}
                />
              </div>
              <RoleSelect
                label="What they can do"
                value={role}
                roles={LIST_ROLES}
                scope="list"
                disabled={pending}
                onChange={setRole}
              />
              <Button type="submit" size="sm" aria-disabled={everyone.length === 0 || pending || undefined}>
                <PendingLabel pending={pending && busy === "invite"} icon={UserPlus} pendingLabel="Inviting">
                  Invite
                </PendingLabel>
              </Button>
            </div>
            {error && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
          </form>
        </ResponsiveDialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {members.length === 0 && suggestions.length === 0 && joinLinks.length === 0 && (
            <p className="py-6 text-center text-xs text-neutral-500">
              No collaborators yet.
            </p>
          )}
          {members.length > 0 && (
            <ul className="space-y-1">
              {members.map((m) => {
                const role = {
                  value: m.role,
                  roles: LIST_ROLES,
                  scope: "list" as const,
                  onChange: (next: ListRole) => changeRole(m.userId, next),
                  onlyMine: { ...limit(m), onChange: (on: false) => changeRole(m.userId, m.role, on) },
                  within: m.onlyWithin,
                };
                const removeWord = m.status === "pending" ? "Revoke" : "Remove";
                const removeThem = () => !pending && tap.confirm(() => remove(m.userId), m.userId);
                return (
                // Right-click offers the row's role and remove, as its controls do.
                <ContextMenu
                  key={m.userId}
                  onOpenChange={(open, details) => {
                    if (open && pending) return details.cancel();
                    if (!open && tap.isArmed(m.userId)) tap.reset();
                  }}
                >
                <ContextMenuTrigger
                  render={<li />}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <div className="min-w-0">
                    <span className="block truncate text-sm">{displayName(m)}</span>
                    {m.email && (
                      <span className="block truncate text-xs text-neutral-500">
                        {m.email}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {m.status === "pending" && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-700 dark:bg-amber-950 dark:text-amber-400">
                        Pending
                      </span>
                    )}
                    <RoleSelect label={`What ${displayName(m)} can do`} disabled={pending} {...role} />
                    <button
                      type="button"
                      onClick={removeThem}
                      // aria-disabled while saving, not disabled, so focus stays put.
                      aria-disabled={pending || undefined}
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs aria-disabled:opacity-50 [&_svg]:size-3 ${
                        tap.isArmed(m.userId)
                          ? "bg-destructive font-medium text-white"
                          : "text-neutral-500 hover:bg-neutral-200 hover:text-red-600 dark:hover:bg-neutral-700"
                      }`}
                      aria-label={
                        tap.isArmed(m.userId)
                          ? `Confirm ${m.status === "pending" ? "revoking" : "removing"} ${displayName(m)}`
                          : `${m.status === "pending" ? "Revoke" : "Remove"} ${displayName(m)}`
                      }
                    >
                      <PendingLabel
                        pending={pending && busy === m.userId}
                        pendingLabel={m.status === "pending" ? "Revoking" : "Removing"}
                      >
                        {tap.isArmed(m.userId)
                          ? "Confirm?"
                          : m.status === "pending"
                            ? "Revoke"
                            : "Remove"}
                      </PendingLabel>
                    </button>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-64">
                  <RoleOptions {...role} />
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant="destructive"
                    closeOnClick={tap.isArmed(m.userId)}
                    onClick={removeThem}
                    className={tap.isArmed(m.userId) ? ARMED_MENU_ITEM : undefined}
                  >
                    <UserMinus />
                    {tap.isArmed(m.userId) ? "Confirm?" : `${removeWord} ${displayName(m)}`}
                  </ContextMenuItem>
                </ContextMenuContent>
                </ContextMenu>
                );
              })}
            </ul>
          )}
          {joinLinks.length > 0 && (
            <section aria-label="Invited, not joined yet" className={`space-y-1 px-2 ${members.length > 0 ? "mt-2" : ""}`}>
              {joinLinks.map((i) => (
                <InvitedRow key={i.id} invitation={i} />
              ))}
            </section>
          )}
          {suggestions.length > 0 && (
            <section className={members.length > 0 || joinLinks.length > 0 ? "mt-4" : undefined}>
              <h3 className="px-2 pb-1 text-xs font-medium text-neutral-500">
                From your other lists
              </h3>
              <ul className="space-y-1">
                {suggestions.map((s) => (
                  <li
                    key={s.userId}
                    className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    <div className="min-w-0">
                      <span className="block truncate text-sm">{displayName(s)}</span>
                      {s.email && (
                        <span className="block truncate text-xs text-neutral-500">
                          {s.email}
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => invite([`@${s.username}`], false)}
                      aria-disabled={pending || undefined}
                      className="aria-disabled:opacity-50"
                      aria-label={`Invite ${displayName(s)}`}
                    >
                      <PendingLabel pending={pending && busy === `@${s.username}`} pendingLabel="Inviting">
                        Invite
                      </PendingLabel>
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
