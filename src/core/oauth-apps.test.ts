import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } from "./auth-schema";
import { auditLog } from "./schema";
import { disconnectOAuthApp, isConnected, listOAuthApps } from "./oauth-apps";
import { createTestDb, createTestUser } from "./test-helpers";

const CLAUDE = "https://claude.ai/oauth/mcp-oauth-client-metadata";

/** What Better Auth writes when someone presses Allow: the app, its consent and tokens. */
function allow(db: ReturnType<typeof createTestDb>["db"], userId: string, clientId = CLAUDE, name = "Claude") {
  const now = new Date();
  db.insert(oauthClients)
    .values({ id: `c-${name}`, clientId, name, redirectUris: "[]" })
    .onConflictDoNothing()
    .run();
  db.insert(oauthConsents)
    .values({ id: `consent-${userId}-${name}`, clientId, userId, scopes: "[]", createdAt: now, updatedAt: now })
    .run();
  const later = new Date(now.getTime() + 3_600_000);
  db.insert(oauthRefreshTokens)
    .values({ id: `rt-${userId}-${name}`, token: `rt-${userId}-${name}`, clientId, userId, scopes: "[]", expiresAt: later, createdAt: now })
    .run();
  db.insert(oauthAccessTokens)
    .values({ id: `at-${userId}-${name}`, token: `at-${userId}-${name}`, clientId, userId, refreshId: `rt-${userId}-${name}`, scopes: "[]", expiresAt: later, createdAt: now })
    .run();
}

function events(db: ReturnType<typeof createTestDb>["db"], actor: string) {
  return db.select().from(auditLog).where(eq(auditLog.actor, actor)).all().map((r) => r.event);
}

describe("apps connected by OAuth", () => {
  it("audits the Allow Better Auth writes, under the app's own name", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    allow(db, fred);
    expect(events(db, fred)).toEqual([{ type: "oauth_app.connected", clientId: CLAUDE, name: "Claude" }]);
    expect(listOAuthApps(db, fred).map((a) => a.name)).toEqual(["Claude"]);
    expect(isConnected(db, fred, CLAUDE)).toBe(true);
  });

  it("disconnects at once, dropping only that user's tokens for that app, and audits it", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    const sam = createTestUser(db);
    allow(db, fred);
    allow(db, sam);
    allow(db, fred, "https://chatgpt.com/oauth/client", "ChatGPT");

    expect(disconnectOAuthApp(db, fred, CLAUDE, "web")).toBe(true);

    expect(isConnected(db, fred, CLAUDE)).toBe(false);
    expect(listOAuthApps(db, fred).map((a) => a.name)).toEqual(["ChatGPT"]);
    // Sam's Claude, and Fred's ChatGPT, keep working.
    expect(isConnected(db, sam, CLAUDE)).toBe(true);
    const left = db.select({ userId: oauthAccessTokens.userId, clientId: oauthAccessTokens.clientId }).from(oauthAccessTokens).all();
    expect(left).toHaveLength(2);
    expect(left).not.toContainEqual({ userId: fred, clientId: CLAUDE });
    // Its refresh token too, or it could get new access tokens.
    const refresh = db.select({ userId: oauthRefreshTokens.userId, clientId: oauthRefreshTokens.clientId }).from(oauthRefreshTokens).all();
    expect(refresh).toHaveLength(2);
    expect(refresh).not.toContainEqual({ userId: fred, clientId: CLAUDE });
    expect(events(db, fred)).toContainEqual({ type: "oauth_app.disconnected", clientId: CLAUDE, name: "Claude" });
  });

  it("writes no audit row disconnecting an app that isn't connected", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    expect(disconnectOAuthApp(db, fred, CLAUDE, "web")).toBe(false);
    expect(events(db, fred)).toEqual([]);
  });
});
