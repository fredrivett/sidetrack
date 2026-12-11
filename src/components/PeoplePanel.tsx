"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { ArrowRight, ChevronDown, TriangleAlert, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { previewPersonChangesAction, savePersonChangesAction } from "@/app/actions";
import type { InvitationView } from "@/core/invitations";
import type { PersonChange, PersonChangePreview, PersonPlace, PersonView } from "@/core/invites";
import { LIST_ROLES, SPACE_ROLES, type ListAccess, type ListRole, type SpaceRole } from "@/core/schema";
import { roleName, whoseWords } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { Fold } from "@/components/ui/fold";
import { LoadingEllipsis } from "@/components/ui/loading-ellipsis";
import { PendingLabel } from "@/components/ui/pending-label";
import {
  ResponsiveDialog,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { InvitedRow } from "./CheckInsView";
import { InviteDialog } from "./InviteDialog";
import { ACCESS_CHANGE } from "./ListDrag";
import { placeKey, PlacePicker, type PlaceGroup } from "./PlacePicker";
import { ProjectIcon, SpaceIcon } from "./ProjectIcon";
import { RoleSelect } from "./RoleSelect";
import { runAction } from "./run-action";
import { assigneeName, UserAvatar } from "./UserAvatar";
import { useStoredState } from "./use-stored-state";
// Someone yet to join a Space can't be made an admin: admins are made from members.
const SPACE_INVITE_ROLES = SPACE_ROLES.filter((r) => r !== "admin");

/**
 * Settings → People: Invite people, then everyone the viewer shares lists
 * and Spaces with, each folding open to every place they share and what
 * they can do there, which the viewer changes or takes them off where it's
 * theirs to (the list's owner, a Space's admin), then join links not yet
 * accepted.
 */
export function PeoplePanel({
  people,
  groups,
  invited,
  openInvite,
}: {
  people: PersonView[];
  /** Where they can invite people, as Invite people shows them. */
  groups: PlaceGroup[];
  /** Links to join that nobody has accepted yet. */
  invited: InvitationView[];
  /** Open Invite people at once (?invite, from Profile's Invites). */
  openInvite: boolean;
}) {
  const router = useRouter();
  // Kept for this tab, so Invite people and its draft come back after a reload.
  const [inviting, setInviting] = useStoredState("inviting", false, "session");
  // ?invite opens it once, then leaves the URL.
  useEffect(() => {
    if (!openInvite) return;
    setInviting(true);
    router.replace("/settings/people", { scroll: false });
  }, [openInvite, router, setInviting]);
  return (
    <>
      <InviteDialog
        open={inviting}
        onOpenChange={(open) => {
          setInviting(open);
          // Whoever was just invited shows here.
          if (!open) router.refresh();
        }}
        groups={groups.map((g) => ({ ...g, lists: g.lists.filter((l) => !l.archived) }))}
        invited={invited}
      />

      <section aria-labelledby="your-people" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="your-people" className="flex items-baseline gap-2 text-sm font-medium">
            Shared with
            {people.length > 0 && (
              <span className="text-xs font-normal tabular-nums text-muted-foreground">{people.length}</span>
            )}
          </h2>
          <Button size="sm" variant="outline" onClick={() => setInviting(true)}>
            <UserPlus />
            Invite people
          </Button>
        </div>
        {people.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            Nobody yet. Invite someone to a list or Space and they&rsquo;ll show here.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {people.map((p) => (
              <PersonRow key={p.userId} person={p} groups={groups} />
            ))}
          </ul>
        )}
      </section>

      {invited.length > 0 && (
        <section aria-labelledby="invited" className="space-y-3">
          <h2 id="invited" className="text-sm font-medium">
            Invited, not joined yet
          </h2>
          <div className="space-y-1">
            {invited.map((i) => (
              <InvitedRow key={i.id} invitation={i} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** "Home (Space), Chores and 2 more": the places on a folded row. */
function placesWords(places: PersonPlace[]): string {
  const names = places.map((p) => (p.kind === "space" ? `${p.name} (Space)` : p.name));
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

type Role = ListRole | SpaceRole;

/**
 * A person, folding open to the Spaces the viewer runs and the lists they
 * own, as Invite people shows them: ticked where this person is, with what
 * they can do there. Ticks and roles are edits until Save, which confirms
 * who gains and loses what first. Places that aren't the viewer's to change
 * are listed under it, as they are.
 */
function PersonRow({ person, groups: all }: { person: PersonView; groups: PlaceGroup[] }) {
  // Archived lists only where they're on one, to change or take them off.
  const on = new Set(person.places.map(placeKey));
  const groups = all
    .map((g) => ({ ...g, lists: g.lists.filter((l) => !l.archived || on.has(placeKey({ kind: "list", id: l.id }))) }))
    .filter((g) => g.admin || g.lists.length > 0);
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const name = assigneeName(person);
  // Which places the picker shows, by key: the rest are read-only below it.
  const shown = new Set(
    groups.flatMap((g) => [...(g.admin ? [placeKey({ kind: "space", id: g.id })] : []), ...g.lists.map((l) => placeKey({ kind: "list", id: l.id }))]),
  );
  const editable = person.places.filter((p) => p.canManage && p.role !== "owner" && shown.has(placeKey(p)));
  const others = person.places.filter((p) => !editable.includes(p));
  const current = Object.fromEntries(editable.map((p) => [placeKey(p), p.role as Role]));
  const pendingAt = new Set(editable.filter((p) => p.pending).map(placeKey));
  // Edits: each ticked place and its role. Saved, the page reloads with them.
  const [picked, setPicked] = useState<Record<string, Role>>(current);
  const [confirming, setConfirming] = useState(false);
  const changes: PersonChange[] = [
    ...Object.keys(current)
      .filter((k) => !(k in picked))
      .map((k) => ({ ...unkey(k), role: null })),
    ...Object.entries(picked)
      .filter(([k, r]) => current[k] !== r)
      .map(([k, role]) => ({ ...unkey(k), role })),
  ];
  const ticked = new Set(Object.keys(picked));
  const spaceOf = (listId: string) => groups.find((g) => g.lists.some((l) => l.id === listId));

  return (
    <li aria-label={name}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        className="flex w-full min-w-0 items-center gap-3 rounded-md px-4 py-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <UserAvatar user={person} size={32} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {person.name && person.displayUsername ? `${person.name} · ` : ""}
            {placesWords(person.places)}
          </span>
        </span>
        {changes.length > 0 && !open && <span className="shrink-0 text-xs text-amber-700 dark:text-amber-400">Unsaved</span>}
        <ChevronDown
          className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <Fold id={bodyId} open={open} className="space-y-3 border-t border-border bg-muted/30 px-2 py-3 sm:px-4">
        <PlacePicker
          groups={groups}
          picked={ticked}
          disabled={confirming}
          onToggle={(k, on) =>
            setPicked((c) => {
              const next = { ...c };
              if (on) next[k] = current[k] ?? (k.startsWith("space:") ? "member" : "editor");
              else delete next[k];
              return next;
            })
          }
          label={(place) => `${name} on ${place}`}
          empty="You can share lists you own and Spaces you’re an admin of."
          trailing={(p, { on, spaceOn }) => {
            const k = placeKey(p);
            if (on) {
              const where = p.kind === "space" ? `in ${p.name}` : `on ${p.name}`;
              // Admins are made from members, not invited.
              const joined = k in current && !pendingAt.has(k);
              return (
                <span className="flex shrink-0 items-center gap-2">
                  {pendingAt.has(k) && <PendingBadge />}
                  <RoleSelect<Role>
                    label={`What ${name} can do ${where}`}
                    value={picked[k]}
                    roles={p.kind === "list" ? LIST_ROLES : joined ? SPACE_ROLES : SPACE_INVITE_ROLES}
                    scope={p.kind}
                    disabled={confirming}
                    onChange={(r) => setPicked((c) => ({ ...c, [k]: r }))}
                  />
                </span>
              );
            }
            if (spaceOn) {
              const space = spaceOf(p.id);
              const role = space && picked[placeKey({ kind: "space", id: space.id })];
              return role ? <span className="shrink-0 px-2 text-xs text-muted-foreground">{roleName(role)} via Space</span> : null;
            }
            return null;
          }}
        />
        {others.length > 0 && (
          <div className="space-y-1 px-2">
            <h3 className="text-xs text-muted-foreground">Also shared, not yours to change</h3>
            <ul className="space-y-0.5">
              {others.map((pl) => (
                <ReadOnlyPlace key={placeKey(pl)} place={pl} />
              ))}
            </ul>
          </div>
        )}
        {changes.length > 0 && (
          <div className="flex items-center justify-end gap-2 px-2">
            <span className="mr-auto text-xs text-muted-foreground">
              {changes.length} {changes.length === 1 ? "change" : "changes"}, not saved yet
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(current)}>
              Discard
            </Button>
            <Button type="button" size="sm" onClick={() => setConfirming(true)}>
              Save…
            </Button>
          </div>
        )}
      </Fold>
      <ConfirmPersonChanges
        open={confirming}
        person={person}
        name={name}
        changes={changes}
        onClose={() => setConfirming(false)}
      />
    </li>
  );
}

const unkey = (k: string) => {
  const [kind, id] = k.split(":") as ["list" | "space", string];
  return { kind, id };
};

function PendingBadge() {
  return (
    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-amber-700 uppercase dark:bg-amber-950 dark:text-amber-400">
      Pending
    </span>
  );
}

function PlaceIcon({ place }: { place: { kind: "list" | "space"; name: string; icon: string | null } }) {
  return place.kind === "space" ? (
    <SpaceIcon space={place} />
  ) : (
    <ProjectIcon icon={place.icon} homepageUrl={null} name={place.name} size={16} />
  );
}

/** A place they share that the viewer can't change, such as their own list: what they can do there, in words. */
function ReadOnlyPlace({ place: pl }: { place: PersonPlace }) {
  const whose = pl.onlyMine ? "your" : pl.sharerName ? `${pl.sharerName}’s` : null;
  return (
    <li className="flex min-h-8 items-center gap-2.5 text-sm">
      <PlaceIcon place={pl} />
      <span className="min-w-0 flex-1 truncate">
        {pl.name}
        {pl.archived && <span className="text-muted-foreground"> · archived</span>}
      </span>
      {pl.pending && <PendingBadge />}
      <span className="shrink-0 text-xs text-muted-foreground">
        {pl.role === "owner" ? "Owner" : roleName(pl.role)}
        {whose && `, ${whoseWords(whose, pl.within)}`}
      </span>
    </li>
  );
}

const ACCESS_WORDS: Record<ListAccess, string> = { view: "Can view", comment: "Can comment", edit: "Can edit" };
const RANK = { view: 1, comment: 2, edit: 3 } as const;

/**
 * Asks before saving changes to someone's places, as moving a list between
 * Spaces does: each change, then every list whose access it changes and the
 * items they'd come off. Held, dimmed, while it saves.
 */
function ConfirmPersonChanges({
  open,
  person,
  name,
  changes,
  onClose,
}: {
  open: boolean;
  person: PersonView;
  name: string;
  changes: PersonChange[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [preview, setPreview] = useState<PersonChangePreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, start] = useTransition();
  const asked = JSON.stringify(changes);
  // Each time it opens, it checks afresh: render-time reset, not in the effect.
  const [opened, setOpened] = useState({ open, asked });
  if (opened.open !== open || opened.asked !== asked) {
    setOpened({ open, asked });
    setPreview(null);
    setFailed(false);
  }
  useEffect(() => {
    if (!open) return;
    let live = true;
    void runAction(
      previewPersonChangesAction(person.userId, JSON.parse(asked)).then((p) => live && setPreview(p)),
      `check what changes for ${name}`,
    ).then((ok) => live && !ok && setFailed(true));
    return () => {
      live = false;
    };
  }, [open, asked, person.userId, name]);

  const save = () =>
    !saving &&
    start(async () => {
      if (!preview) return;
      let changed: PersonChangePreview | null = null;
      const ok = await runAction(
        savePersonChangesAction(person.userId, changes, preview.token).then((r) => {
          if (!r.saved) changed = r.preview;
        }),
        `save ${name}’s changes`,
      );
      if (!ok) return;
      // Something changed meanwhile: show what saving does now, to confirm again.
      if (changed) {
        setPreview(changed);
        toast.error("This changed since you opened it. Check it again before saving.");
        return;
      }
      onClose();
      router.refresh();
    });
  const losing = preview?.lists.filter((l) => !l.after || (l.before && RANK[l.after] < RANK[l.before])) ?? [];
  const items = losing.reduce((n, l) => n + l.items, 0);
  const inviting = preview?.places.some((p) => p.to && (!p.from || p.from.pending));

  return (
    <ResponsiveDialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <ResponsiveDialogContent
        // A confirmation: nothing to type.
        initialFocus={null}
      >
        <div aria-busy={saving} className={`flex min-h-0 flex-1 flex-col transition-opacity ${saving ? "opacity-60" : ""}`}>
          <div className="flex shrink-0 items-center gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <UserAvatar user={person} size={20} />
            <ResponsiveDialogTitle className="min-w-0 truncate">Save changes for {name}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="sr-only">
              Check what they gain and lose before it saves.
            </ResponsiveDialogDescription>
            <ResponsiveDialogCloseButton className="ml-auto" />
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 text-sm">
            {!preview ? (
              <p className="text-muted-foreground">
                {failed ? (
                  "Couldn’t check what this changes."
                ) : (
                  <>
                    Checking
                    <LoadingEllipsis />
                  </>
                )}
              </p>
            ) : (
              <>
                <section aria-label="Changes" className="space-y-2">
                  <h3 className="text-xs font-medium text-muted-foreground">Changes</h3>
                  <ul className="divide-y divide-neutral-200 rounded-lg border border-input dark:divide-neutral-800">
                    {preview.places.map((p) => (
                      <li key={`${p.kind}:${p.id}`} className="flex items-center gap-2.5 px-2.5 py-2">
                        <PlaceIcon place={p} />
                        <span className="min-w-0 flex-1 truncate">
                          {p.name}
                          {p.kind === "space" && <span className="text-muted-foreground"> · Space</span>}
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                          {p.from === null ? (
                            <span className="text-foreground">Invite as {roleName(p.to as Role)}</span>
                          ) : p.to === null ? (
                            <span className="text-destructive">{p.from.pending ? "Revoke invite" : "Remove"}</span>
                          ) : (
                            <>
                              {roleName(p.from.role)}
                              <ArrowRight className="size-3" />
                              <span className="text-foreground">{roleName(p.to)}</span>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
                <section aria-label="Access" className="space-y-2">
                  <h3 className="text-xs font-medium text-muted-foreground">What they can open</h3>
                  {preview.lists.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-input px-3 py-2.5 text-muted-foreground">
                      {inviting ? "Nothing changes until they accept." : "No list changes for them."}
                    </p>
                  ) : (
                    <ul className="divide-y divide-neutral-200 rounded-lg border border-input dark:divide-neutral-800">
                      {preview.lists.map((l) => {
                        const gains = !!l.after && (!l.before || RANK[l.after] > RANK[l.before]);
                        const { Icon, label, pill } = ACCESS_CHANGE[gains ? "gains" : "loses"];
                        return (
                          <li key={l.id} className="flex items-center gap-2.5 px-2.5 py-2">
                            <ProjectIcon icon={l.icon} homepageUrl={null} name={l.name} size={16} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{l.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {l.before ? ACCESS_WORDS[l.before] : "No access"} → {l.after ? ACCESS_WORDS[l.after] : "no access"}
                                {l.items > 0 && ` · comes off ${l.items} ${l.items === 1 ? "item" : "items"}`}
                              </span>
                            </span>
                            <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${pill}`}>
                              <Icon className="size-3" />
                              {label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {items > 0 && (
                    <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                      <TriangleAlert className="mt-px size-3.5 shrink-0" />
                      They come off {items} {items === 1 ? "item" : "items"} they’re on, on lists they can no longer change.
                    </p>
                  )}
                  {inviting && preview.lists.length > 0 && (
                    <p className="text-xs text-muted-foreground">Invites give them access once they accept.</p>
                  )}
                </section>
              </>
            )}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <Button type="button" variant="outline" size="sm" aria-disabled={saving} onClick={() => !saving && onClose()}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              // Solid red when it takes something away, as moving a list out of its Space does.
              className={losing.length ? "bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500" : undefined}
              aria-disabled={!preview || saving || undefined}
              onClick={() => preview && save()}
            >
              <PendingLabel pending={saving} pendingLabel="Saving">
                Save changes
              </PendingLabel>
            </Button>
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
