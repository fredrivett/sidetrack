import { and, desc, eq } from "drizzle-orm";
import { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } from "./auth-schema";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";

// Apps connected to /mcp by OAuth: the user signed in and pressed Allow
// (Better Auth's mcp plugin, src/auth/better-auth.ts). Their Allow is an
// oauth_consents row, which is what keeps an app connected: /mcp checks it on
// every call (isConnected), so Disconnect takes effect at once, not when the
// app's hour-long access token runs out.

export type OAuthApp = {
  clientId: string;
  name: string;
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
    .map((a) => ({ ...a, name: a.name ?? a.clientId }));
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
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    const mine = (table: typeof oauthConsents | typeof oauthAccessTokens | typeof oauthRefreshTokens) =>
      and(eq(table.userId, userId), eq(table.clientId, clientId));
    // Access tokens point at refresh tokens, so they go first.
    t.delete(oauthAccessTokens).where(mine(oauthAccessTokens)).run();
    t.delete(oauthRefreshTokens).where(mine(oauthRefreshTokens)).run();
    t.delete(oauthConsents).where(mine(oauthConsents)).run();
    recordAudit(t, {
      actor: userId,
      source,
      event: { type: "oauth_app.disconnected", clientId, name: app.name },
    });
  });
  return true;
}
