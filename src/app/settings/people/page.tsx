import type { Metadata } from "next";
import { SettingsHeader } from "@/components/SettingsHeader";
import { PeoplePanel } from "@/components/PeoplePanel";
import type { PlaceGroup } from "@/components/PlacePicker";
import { getDb } from "@/core/db";
import { listInvitations } from "@/core/invitations";
import { listPeople } from "@/core/invites";
import { listProjects } from "@/core/projects";
import { listSpaces, listTrays, PERSONAL_TRAY } from "@/core/spaces";
import { requireUserId } from "@/auth/session";

export const metadata: Metadata = { title: "People" };

export const dynamic = "force-dynamic";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const userId = await requireUserId();
  const { db } = getDb();
  // Where they can share, grouped as on the board: the lists they own on
  // their trays (one group without Spaces), and the Spaces they run, as
  // Invite people shows them. Archived lists only to change who's on them
  // (PersonRow); Invite people leaves them out.
  const spaces = listSpaces(db, userId);
  const owned = listProjects(db, userId)
    .filter((p) => p.userId === userId)
    .map((p) => ({
      id: p.id,
      name: p.status === "archived" ? `${p.name} (archived)` : p.name,
      icon: p.icon,
      homepageUrl: p.homepageUrl,
      spaceId: p.spaceId,
      ...(p.status === "archived" ? { archived: true as const } : {}),
    }));
  const trayOf = (spaceId: string | null) => (spaces.some((s) => s.id === spaceId) ? spaceId : PERSONAL_TRAY);
  const groups: PlaceGroup[] =
    spaces.length === 0
      ? [{ id: PERSONAL_TRAY, name: "Lists", icon: null, admin: false, lists: owned }]
      : listTrays(db, userId)
          .map((id) => {
            const space = spaces.find((s) => s.id === id);
            return {
              id,
              name: space?.name ?? "Personal",
              icon: space?.icon ?? null,
              admin: space?.role === "admin",
              lists: owned.filter((p) => trayOf(p.spaceId) === id),
            };
          })
          .filter((g) => g.admin || g.lists.some((l) => !l.archived));

  return (
    <>
      <SettingsHeader title="People">
        Everyone you share lists and Spaces with, and what they can do in each.
        Change it where it&rsquo;s yours to, or invite more.
      </SettingsHeader>
      <PeoplePanel
        people={listPeople(db, userId)}
        groups={groups}
        // Links to join, not Share my day's: Check-ins lists those.
        invited={listInvitations(db, userId).filter((i) => !i.within)}
        openInvite={"invite" in (await searchParams)}
      />
    </>
  );
}
