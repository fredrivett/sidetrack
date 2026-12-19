import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } from "./auth-schema";
import { auditLog } from "./schema";
import { appAgent, createAppAgent, deleteAgent, listAgents } from "./agents";
import { listAccess } from "./access";
import { createProject } from "./projects";
import { getProposal, proposeRepository } from "./proposals";
import { disconnectOAuthApp, isConnected, listOAuthApps, oauthAppOf } from "./oauth-apps";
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

describe("an app that signs in, acting as its own agent", () => {
  const CHATGPT = "https://chatgpt.com/oauth/client.json";

  it("knows claude.ai and ChatGPT by their client id's host, and nothing else", () => {
    expect(oauthAppOf(CLAUDE)).toBe("claude.ai");
    // Moving its metadata document on the same host keeps the link.
    expect(oauthAppOf("https://claude.ai/somewhere/else")).toBe("claude.ai");
    expect(oauthAppOf(CHATGPT)).toBe("ChatGPT");
    expect(oauthAppOf("https://claude.ai.example.com/oauth")).toBeNull();
    expect(oauthAppOf("https://example.com/claude.ai")).toBeNull();
    expect(oauthAppOf("http://claude.ai/oauth")).toBeNull();
    expect(oauthAppOf("e2e-app-1")).toBeNull();
  });

  it("acts as the agent made for it, on its lists only, one agent per app", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db, { username: "fred" });
    const garden = createProject(db, fred, { name: "Garden" }, "web");
    createProject(db, fred, { name: "Taxes" }, "web");
    allow(db, fred);
    expect(appAgent(db, fred, "claude.ai")).toBeNull();

    const made = createAppAgent(db, fred, "claude.ai", "web", [garden.id]).agent;
    expect(made).toMatchObject({ name: "claude.ai", app: "claude.ai", fullHandle: "fred/claude_ai" });
    const agent = appAgent(db, fred, "claude.ai");
    expect(agent).toMatchObject({ userId: made.id, name: "claude.ai" });
    // Logged under its own key, which the board draws with claude.ai's mark.
    expect(agent?.keyId).toEqual(expect.any(String));
    expect(listAccess(db, made.id, garden.id)).toBe("edit");
    // ChatGPT still acts as Fred, and claude.ai can't have two.
    expect(appAgent(db, fred, "ChatGPT")).toBeNull();
    expect(() => createAppAgent(db, fred, "claude.ai", "web")).toThrow(/already acts as its own agent/);
  });

  it("switching back to acting as you keeps the app connected; deleting its agent disconnects it", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    allow(db, fred);
    allow(db, fred, CHATGPT, "ChatGPT");

    const claude = createAppAgent(db, fred, "claude.ai", "web").agent;
    deleteAgent(db, fred, claude.id, "web", { actAsOwner: true });
    expect(appAgent(db, fred, "claude.ai")).toBeNull();
    expect(isConnected(db, fred, CLAUDE)).toBe(true);

    // Deleting it outright never leaves ChatGPT acting as Fred instead.
    const gpt = createAppAgent(db, fred, "ChatGPT", "web").agent;
    deleteAgent(db, fred, gpt.id, "web");
    expect(listAgents(db, fred)).toEqual([]);
    expect(isConnected(db, fred, CHATGPT)).toBe(false);
    expect(isConnected(db, fred, CLAUDE)).toBe(true);
    expect(events(db, fred)).toContainEqual({ type: "oauth_app.disconnected", clientId: CHATGPT, name: "ChatGPT" });
  });

  it("withdraws what the app proposed as its own agent when it's disconnected", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    const list = createProject(db, fred, { name: "Sidetrack" }, "web");
    allow(db, fred);
    const agent = createAppAgent(db, fred, "claude.ai", "web", [list.id]).agent;
    const own = appAgent(db, fred, "claude.ai");
    // As mcp/route.ts serves it: the agent, by its key or else the app's client id.
    const p = proposeRepository(db, agent.id, list.id, "acme/web", { source: "mcp", agent: { keyId: own?.keyId ?? CLAUDE, name: "claude.ai" } });
    disconnectOAuthApp(db, fred, CLAUDE, "web");
    expect(getProposal(db, fred, p.id)?.status).toBe("withdrawn");
  });
});
