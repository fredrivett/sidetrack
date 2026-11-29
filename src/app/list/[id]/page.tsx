import { notFound, redirect } from "next/navigation";
import { requireUserId } from "@/auth/session";
import { limitedListsById } from "@/core/access";
import { getDb } from "@/core/db";
import { getProject } from "@/core/projects";

export const dynamic = "force-dynamic";

/**
 * A link to a list: /list/<id>, which Copy link and the notifications make. It
 * opens the list wherever it is for the viewer: on the board, in Archived, or,
 * when it's shown only as someone's day, in Check-ins. A list they can't see
 * is a 404, the same as one that isn't there.
 */
export default async function ListLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUserId();
  const { db } = getDb();
  const list = getProject(db, userId, id);
  if (!list) notFound();
  if (list.status === "archived") redirect("/archived");
  if (limitedListsById(db, userId).get(id)?.within) redirect("/check-ins");
  redirect(`/board?p=${encodeURIComponent(id)}`);
}
