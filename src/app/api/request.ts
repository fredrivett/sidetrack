// What the app's own JSON routes (/api/ai's reads, /api/crash-reports) check
// for themselves, since a route doesn't get a Server Action's built-in checks.

/** A bare status, never cached: what went wrong isn't the browser's to see. */
export function status(code: number) {
  return new Response(null, { status: code, headers: { "Cache-Control": "no-store" } });
}

/**
 * Whether the request comes from a page on this host, as Next checks for
 * Server Actions: another site's page can't make a signed-in browser ask,
 * however the session cookie is set.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The body as text, or null once it passes `maxBytes` (stopping there). */
export async function readBody(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
