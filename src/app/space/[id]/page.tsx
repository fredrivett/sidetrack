import { notFound, redirect } from "next/navigation";
import { requireUserId } from "@/auth/session";
import { getDb } from "@/core/db";
import { listSpaces } from "@/core/spaces";
import { spaceSettingsPath } from "@/lib/links";

export const dynamic = "force-dynamic";

/**
 * A link to a Space: /space/<id>. It opens the Space's card in Spaces
 * settings, for any member. It's a path, not that page's #fragment, so it
 * survives signing in first. A Space they haven't joined is a 404.
 */
export default async function SpaceLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUserId();
  if (!listSpaces(getDb().db, userId).some((s) => s.id === id)) notFound();
  redirect(spaceSettingsPath(id));
}
