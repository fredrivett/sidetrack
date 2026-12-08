import { ATTACHMENT_MAX_BYTES, receiveAttachmentUpload } from "@/core/attachments";
import { getDb } from "@/core/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Where an agent uploads an image it asked to attach (attach_image):
// `curl -T image.png <url>`. The URL's token is the credential, good once and
// for an hour, so the proxy lets /api/attachments/upload/ through without a
// session. Errors are plain text, for the agent to read and act on.
async function upload(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > ATTACHMENT_MAX_BYTES) {
    return new Response("image too large: at most 5 MB; resize it and retry\n", { status: 413 });
  }
  const { token } = await params;
  const bytes = new Uint8Array(await request.arrayBuffer());
  const result = receiveAttachmentUpload(getDb().db, token, bytes);
  if (!result.ok) return new Response(`${result.error}\n`, { status: result.status });
  return new Response("attached: it's on the item now\n", { status: 200 });
}

export const PUT = upload;
export const POST = upload;
