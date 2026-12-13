import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { verifyApiKey } from "@/core/api-keys";
import { getDb } from "@/core/db";
import { reopenDueRepeats } from "@/core/items";
import { getEnv } from "@/lib/env";
import { buildServer } from "@/mcp/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { auth } from "@/auth/better-auth";
import { mcpResource } from "@/auth/mcp-resource";
import { appAgent } from "@/core/agents";
import { isConnected, listOAuthApps, oauthAppOf } from "@/core/oauth-apps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Auth happens here, not in the proxy, which lets every /mcp request
// through. Two ways in:
//   - An API key (sk_…), as a Bearer header or ?key=, made in Settings →
//     API keys. verifyApiKey is a DB lookup (sha256 hash match).
//   - An OAuth access token from an app connected by signing in (Better
//     Auth's mcp plugin, src/auth/better-auth.ts). requireMcpAuth checks its
//     signature, issuer, audience and expiry; this route then checks the user
//     still allows the app, so Disconnect takes effect at once. claude.ai or
//     ChatGPT acts as the agent its user made for it, if any (appAgent),
//     else as the user; a switch takes effect on the app's next call.
// A request with neither gets the plugin's 401, whose WWW-Authenticate header
// tells claude.ai or ChatGPT where to start signing in.
function extractKey(request: Request): string | null {
  const header = request.headers.get("authorization");
  // The auth-scheme token is case-insensitive per RFC 7235, so accept any
  // casing of "Bearer" and tolerate extra whitespace before the key.
  const bearer = header?.match(/^Bearer\s+(sk_\S+)\s*$/i);
  if (bearer) return bearer[1];
  // Clients that can't send headers put the key in the URL. Fall back to ?key=.
  return new URL(request.url).searchParams.get("key");
}

/** The configured address, else the request's, as the web actions use. */
function baseUrl(request: Request): string {
  return getEnv().BETTER_AUTH_URL?.replace(/\/$/, "") ?? new URL(request.url).origin;
}

async function serve(request: Request, userId: string, agent: { keyId: string; name: string }): Promise<Response> {
  const { db } = getDb();
  // Repeating items whose next due day has come reopen before any tool reads,
  // so an agent sees what the board would show.
  reopenDueRepeats(db, userId);
  const server = buildServer({ userId, agent, baseUrl: baseUrl(request) });
  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close().catch(() => {});
  }
}

/** The verified access-token claims requireMcpAuth hands its handler. */
type Claims = Parameters<Parameters<typeof requireMcpAuth>[1]>[1];

async function serveOAuth(request: Request, claims: Claims): Promise<Response> {
  const { db } = getDb();
  const userId = claims.sub;
  const clientId = typeof claims.azp === "string" ? claims.azp : null;
  if (!userId || !clientId || !isConnected(db, userId, clientId)) {
    // Disconnected since the token was issued: send it back to sign in.
    const metadata = `${baseUrl(request)}/.well-known/oauth-protected-resource/mcp`;
    return new Response("unauthorized", {
      status: 401,
      headers: { "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${metadata}"` },
    });
  }
  const app = oauthAppOf(clientId);
  const agent = app && appAgent(db, userId, app);
  if (agent) return serve(request, agent.userId, { keyId: agent.keyId ?? clientId, name: agent.name });
  const connected = listOAuthApps(db, userId).find((a) => a.clientId === clientId);
  return serve(request, userId, { keyId: clientId, name: connected?.name ?? clientId });
}

// OAuth needs BETTER_AUTH_URL (better-auth.ts); without it, as in some local
// dev runs, only API keys work.
const env = getEnv();
const oauth = env.BETTER_AUTH_URL
  ? requireMcpAuth(auth, serveOAuth, { resource: mcpResource(env.BETTER_AUTH_URL) })
  : null;

async function handle(request: Request): Promise<Response> {
  const key = extractKey(request);
  if (key) {
    const caller = verifyApiKey(getDb().db, key);
    if (!caller) return new Response("unauthorized", { status: 401 });
    return serve(request, caller.userId, { keyId: caller.keyId, name: caller.name });
  }
  if (oauth) return oauth(request);
  return new Response("unauthorized", { status: 401 });
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
