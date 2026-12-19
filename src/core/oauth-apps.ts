import { and, desc, eq } from "drizzle-orm";
import { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } from "./auth-schema";
import type { OAuthAppName } from "./api-keys";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import { appAgent } from "./agents";
import { withdrawProposals } from "./proposals";

// Apps connected to /mcp by OAuth: the user signed in and pressed Allow
// (Better Auth's mcp plugin, src/auth/better-auth.ts). Their Allow is an
// oauth_consents row, which is what keeps an app connected: /mcp checks it on
// every call (isConnected), so Disconnect takes effect at once, not when the
// app's hour-long access token runs out.

export type OAuthApp = {
  clientId: string;
  name: string;
  /** Which of the apps Settings → Agents knows it is, if any (oauthAppOf). */
  app: OAuthAppName | null;
  icon: string | null;
  uri: string | null;
  connectedAt: Date;
};

/** The apps a user has connected, newest first. */
export function listOAuthApps(db: Db, userId: string): OAuthApp[] {
  return db
    .select({
      clientId: oauthConsents.clientId,
      name: oauthClients.name,
      icon: oauthClients.icon,
      uri: oauthClients.uri,
      connectedAt: oauthConsents.createdAt,
    })
    .from(oauthConsents)
    .innerJoin(oauthClients, eq(oauthClients.clientId, oauthConsents.clientId))
    .where(eq(oauthConsents.userId, userId))
    .orderBy(desc(oauthConsents.createdAt))
    .all()
    .map((a) => ({ ...a, name: a.name ?? a.clientId, app: oauthAppOf(a.clientId) }));
}

const APP_HOSTS: Record<string, OAuthAppName> = { "claude.ai": "claude.ai", "chatgpt.com": "ChatGPT" };

/**
 * Which app a client is, by the host of its client id: claude.ai and ChatGPT
 * identify themselves with a metadata document's address there (CIMD), which
 * only they can serve. By host, not the whole address, so a link to the app
 * survives it moving the document. Null for any other client.
 */
export function oauthAppOf(clientId: string): OAuthAppName | null {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && Object.hasOwn(APP_HOSTS, url.host) ? APP_HOSTS[url.host] : null;
  } catch {
    return null;
  }
}

/** Whether the user still allows the app: false once they disconnect it. */
export function isConnected(db: Db, userId: string, clientId: string): boolean {
  return !!db
    .select({ id: oauthConsents.id })
    .from(oauthConsents)
    .where(and(eq(oauthConsents.userId, userId), eq(oauthConsents.clientId, clientId)))
    .get();
}

/**
 * Disconnect an app: drop the user's Allow and every token it holds, so it
 * has to ask again. A no-op, with no audit row, when it isn't connected.
 */
export function disconnectOAuthApp(db: Db, userId: string, clientId: string, source: AuditOrigin): boolean {
  const app = listOAuthApps(db, userId).find((a) => a.clientId === clientId);
  if (!app) return false;
  db.transaction((tx) => dropOAuthApp(tx as unknown as Db, userId, app, source));
  return true;
}

/**
 * Disconnect a connected app inside the caller's transaction, auditing it
 * there: disconnectOAuthApp's, or deleting the agent it acts as (agents.ts).
 */
// audit-exempt: runs inside the caller's transaction, and audits there.
export function dropOAuthApp(t: Db, userId: string, app: OAuthApp, source: AuditOrigin): void {
  const { clientId } = app;
  const mine = (table: typeof oauthConsents | typeof oauthAccessTokens | typeof oauthRefreshTokens) =>
    and(eq(table.userId, userId), eq(table.clientId, clientId));
  // Access tokens point at refresh tokens, so they go first.
  t.delete(oauthAccessTokens).where(mine(oauthAccessTokens)).run();
  t.delete(oauthRefreshTokens).where(mine(oauthRefreshTokens)).run();
  t.delete(oauthConsents).where(mine(oauthConsents)).run();
  withdrawProposals(t, userId, clientId);
  // An app acting as its own agent proposed as that agent, through its key or client id (mcp/route.ts).
  const own = app.app && appAgent(t, userId, app.app);
  if (own) withdrawProposals(t, own.userId, own.keyId ?? clientId);
  recordAudit(t, {
    actor: userId,
    source,
    event: { type: "oauth_app.disconnected", clientId, name: app.name },
  });
}
