import { getCurrentSession } from "@/auth/session";
import { getAttachmentImage } from "@/core/attachments";
import { getDb } from "@/core/db";

/** An image attached to an item, for whoever can see the item (or, as a draft on New item, its uploader). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return new Response(null, { status: 401 });
  const { id } = await params;
  const image = getAttachmentImage(getDb().db, session.user.id, id);
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(image.data), {
    headers: {
      "Content-Type": image.contentType,
      // An attachment's image never changes: removing it deletes it.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
