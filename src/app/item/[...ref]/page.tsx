import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUserId } from "@/auth/session";
import { AuthShell, AuthTitle } from "@/components/AuthShell";
import { getDb } from "@/core/db";
import { resolveItemRef } from "@/core/itemRef";
import { itemPath } from "@/lib/links";

export const dynamic = "force-dynamic";

/**
 * A link to an item: /item/<id>, which Copy link makes, or a typed ref such as
 * /item/SID-42 (/item/alice/SID-42 for a shared list whose prefix clashes).
 * Next has already decoded the segments. It opens the item on its list's
 * board, the same as a notification's link. A typed ref that matches an item
 * in more than one of the viewer's lists asks which one they mean.
 */
export default async function ItemLink({ params }: { params: Promise<{ ref: string[] }> }) {
  const { ref } = await params;
  const raw = ref.join("/");
  const userId = await requireUserId();
  const { db } = getDb();
  const found = resolveItemRef(db, userId, raw);
  let item;
  if (found.status === "ok") {
    item = found.item;
  } else if (found.status === "ambiguous") {
    // Only lists that have the number: with one, there's nothing to ask.
    const options = found.candidates.flatMap((c) => (c.item ? [{ ...c, item: c.item }] : []));
    if (options.length === 0) notFound();
    if (options.length > 1) {
      return (
        <AuthShell>
          <AuthTitle title="Which one?">
            {raw} is in more than one of your lists.
          </AuthTitle>
          <ul className="space-y-2">
            {options.map((o) => (
              <li key={o.item.id}>
                <Link
                  href={itemPath(o.item.id)}
                  className="block rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none hover:bg-neutral-50 focus-visible:ring-3 focus-visible:ring-ring/50 dark:border-neutral-800 dark:hover:bg-neutral-800/50"
                >
                  <span className="block font-medium">{o.item.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {o.projectName}
                    {o.ownerUsername && ` · ${o.ownerUsername}/${o.prefix}-${o.item.number}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AuthShell>
      );
    }
    item = options[0].item;
  } else {
    // Nothing to say about an item the viewer can't see, or one that isn't there.
    notFound();
  }
  redirect(`/board?p=${encodeURIComponent(item.projectId)}&item=${encodeURIComponent(item.id)}`);
}
