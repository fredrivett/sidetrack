import { getCurrentSession } from "@/auth/session";
import { getAttachmentImage } from "@/core/attachments";
import { getDb } from "@/core/db";

/** An image attached to an item, for whoever can see the item (or, as a draft on New item, its uploader). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return new Response(null, { status: 401 });
  const { id } = await params;
  const image = getAttachmentImage(getDb().db, session.user.id, id);
  if (!image) return new Response(null, { status: 404 });
  // Its bytes never change, so its id tags them: a revalidation after the
  // access check above costs a 304, not the image again.
  const etag = `"${id}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, no-cache" } });
  }
  return new Response(new Uint8Array(image.data), {
    headers: {
      "Content-Type": image.contentType,
      // Checked each time it's shown, so one removed, or on a list someone
      // has left, stops showing for them.
      "Cache-Control": "private, no-cache",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
