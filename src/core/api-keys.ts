import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { type ApiKey, apiKeys } from "./auth-schema";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";

// API keys are issued from the web UI, stored as sha256(key), and passed in
// MCP requests either via Authorization: Bearer <key> or ?key=<key>.
//
// The full plaintext key is only ever returned at creation time. Subsequent
// listings show the prefix (first 8 chars) for identification.

const KEY_PREFIX = "sk_";

/** The apps Settings → Agents makes keys for, which it lists with the connected apps. */
export const KEY_APPS = ["Claude Code", "Cursor"] as const;
export type KeyApp = (typeof KEY_APPS)[number];
/** The apps that connect by signing in, each of which can act as its own agent (oauth-apps.ts). */
export const OAUTH_APPS = ["claude.ai", "ChatGPT"] as const;
export type OAuthAppName = (typeof OAUTH_APPS)[number];
/** The app a key or agent was made for on Settings → Agents, drawn with its mark. */
export type AgentApp = KeyApp | OAuthAppName;
const KEY_BYTES = 32; // 64 hex chars + "sk_" → 67-char key

function hash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

function generate(): string {
  return KEY_PREFIX + randomBytes(KEY_BYTES).toString("hex");
}

/**
 * Write a new key for `userId` and return it with its plaintext, auditing
 * nothing: the caller's transaction records the change (createApiKey, or an
 * agent's key in agents.ts).
 */
// audit-exempt: runs inside the caller's audited transaction.
export function insertApiKey(
  db: Db,
  userId: string,
  name: string,
  app: KeyApp | null = null,
): { record: Omit<ApiKey, "keyHash">; plaintext: string } {
  const plaintext = generate();
  const record = {
    id: nanoid(12),
    userId,
    name,
    // First 11 chars: "sk_" + 8 hex. Enough to disambiguate keys in the
    // UI without exposing material that could narrow a brute force.
    prefix: plaintext.slice(0, 11),
    createdAt: new Date(),
    lastUsedAt: null,
    app,
  };
  db.insert(apiKeys).values({ ...record, keyHash: hash(plaintext) }).run();
  return { record, plaintext };
}

export function createApiKey(
  db: Db,
  userId: string,
  name: string,
  source: AuditOrigin,
  /** The app it's for, when made on Settings → Agents, which lists it there. */
  app: KeyApp | null = null,
): { record: Omit<ApiKey, "keyHash">; plaintext: string } {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("key name required");
  if (app !== null && !KEY_APPS.includes(app)) throw new Error("unknown app");
  return db.transaction((tx) => {
    const created = insertApiKey(tx as unknown as Db, userId, trimmed, app);
    const { id, prefix } = created.record;
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "api_key.created", keyId: id, name: trimmed, prefix },
    });
    return created;
  });
}

export function listApiKeys(
  db: Db,
  userId: string,
): Omit<ApiKey, "keyHash">[] {
  return db
    .select({
      id: apiKeys.id,
      userId: apiKeys.userId,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      app: apiKeys.app,
    })
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt), asc(apiKeys.id))
    .all();
}

export function revokeApiKey(
  db: Db,
  userId: string,
  id: string,
  source: AuditOrigin,
): boolean {
  // Pre-read so the audit detail can name the key being revoked. The
  // ownership filter lives on both this read and the delete to make sure
  // we never reveal another user's key existence by audit-side effects.
  const existing = db
    .select({ name: apiKeys.name, prefix: apiKeys.prefix })
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
    .get();
  if (!existing) return false;

  db.transaction((tx) => {
    tx.delete(apiKeys)
      .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "api_key.revoked", keyId: id, name: existing.name, prefix: existing.prefix },
    });
  });
  return true;
}

/**
 * Resolve a plaintext key to its owning user id and the key's own id and
 * name (the agent's identity in the audit log). Returns null if the key
 * is unknown. Also bumps last_used_at as a best-effort side effect — a write
 * failure there is swallowed so it can't fail auth for a valid key. Constant-
 * time isn't needed: the lookup is by sha256(key), which is a uniformly-
 * distributed fixed-length string; mismatches all fail at the indexed lookup.
 *
 * Intentionally NOT audited: this fires on every MCP request and would
 * drown the meaningful events. Same carve-out as ensureLabels.
 */
export function verifyApiKey(
  db: Db,
  key: string,
): { userId: string; keyId: string; name: string } | null {
  if (!key || !key.startsWith(KEY_PREFIX)) return null;
  const row = db
    .select({ id: apiKeys.id, userId: apiKeys.userId, name: apiKeys.name })
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, hash(key)))
    .get();
  if (!row) return null;
  // last_used_at is best-effort telemetry: a write failure (e.g. SQLITE_BUSY)
  // must not fail auth for an otherwise-valid key.
  try {
    // audit-exempt: usage telemetry on every MCP request, not a user action.
    db.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, row.id))
      .run();
  } catch {
    // ignore — usage tracking is not load-bearing for auth.
  }
  return { userId: row.userId, keyId: row.id, name: row.name };
}
