import { notFound, redirect } from "next/navigation";
import { requireUserId } from "@/auth/session";
import { getDb } from "@/core/db";
import { resolveItemRef } from "@/core/itemRef";

export const dynamic = "force-dynamic";

/**
 * A link to an item: /item/<id>, which Copy link makes, or a typed ref such as
 * /item/SID-42 (/item/alice/SID-42 for a shared list whose prefix clashes).
 * Next has already decoded the segments. It opens the item on its list's
 * board, the same as a notification's link.
 */
export default async function ItemLink({ params }: { params: Promise<{ ref: string[] }> }) {
  const { ref } = await params;
  const userId = await requireUserId();
  const { db } = getDb();
  const found = resolveItemRef(db, userId, ref.join("/"));
  // Nothing to say about an item the viewer can't see, or a typed ref that
  // is ambiguous for them.
  if (found.status !== "ok") notFound();
  redirect(`/board?p=${encodeURIComponent(found.item.projectId)}&item=${encodeURIComponent(found.item.id)}`);
}
