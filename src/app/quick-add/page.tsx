import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/auth/session";
import { limitedListsById, listAccessById } from "@/core/access";
import { getDb } from "@/core/db";
import { projectRefPrefixes } from "@/core/itemRef";
import { listLabelsByList } from "@/core/labels";
import { listAssigneesByList } from "@/core/members";
import { listProjects } from "@/core/projects";
import { QuickAdd } from "./QuickAdd";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "New item" };

/**
 * New item on its own, for the Mac app's floating panel: the board's dialog,
 * already open, over nothing. The lists it offers are the ones it offers on
 * the board: active ones the viewer can edit, not those shown only for
 * someone's day.
 */
export default async function QuickAddPage() {
  // Signed out, the proxy sends them to sign in and back here; a session
  // that's gone stale since comes back here too.
  const session = await getCurrentSession();
  if (!session) redirect("/login?next=%2Fquick-add");
  const userId = session.user.id;
  const { db } = getDb();
  const refPrefixes = projectRefPrefixes(db, userId);
  const access = listAccessById(db, userId);
  const limited = limitedListsById(db, userId);
  const projects = listProjects(db, userId)
    .filter((p) => p.status === "active" && access.get(p.id) === "edit" && !limited.get(p.id)?.within)
    .map((p) => ({
      ...p,
      isOwner: p.userId === userId,
      access: "edit" as const,
      onlyItemsOf: limited.get(p.id) ?? null,
      refPrefix: refPrefixes[p.id] ?? p.prefix,
    }));
  const ids = projects.map((p) => p.id);
  return (
    <QuickAdd
      viewerId={userId}
      projects={projects}
      labelsByProject={Object.fromEntries(listLabelsByList(db, userId, ids))}
      assigneesByProject={Object.fromEntries(listAssigneesByList(db, userId, ids))}
    />
  );
}
