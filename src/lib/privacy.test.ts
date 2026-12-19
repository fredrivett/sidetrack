import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as appSchema from "@/core/schema";
import * as authSchema from "@/core/auth-schema";
import { VENDORS } from "./privacy";

// sidetrack.it's privacy policy (app/privacy) says what Sidetrack keeps and
// who it shares it with. These fail when the code changes either without the
// policy: a new or dropped outside service (by the hosts it reaches and the
// env vars that turn it on) or a new table. To fix one, update the policy's
// wording and POLICY_UPDATED, and VENDORS (src/lib/privacy.ts) or the lists
// below, in the same change.
const FIX =
  "the privacy policy no longer matches the code: update src/app/privacy/page.tsx, POLICY_UPDATED and VENDORS (src/lib/privacy.ts), then the lists in privacy.test.ts";

/** Hosts in the code that get no one's personal data from it. */
const NOT_SHARED: Record<string, string> = {
  "github.com": "links, and the landing page's avatars",
  "raw.githubusercontent.com": "AI price feed (aiPrices.ts), fetched by the server",
  "models.dev": "AI price feed (aiPrices.ts), fetched by the server",
  "cdn.jsdelivr.net": "emoji for the link preview image, fetched by the server",
  "sidetrack.it": "ourselves",
  "claude.ai": "link",
  "chatgpt.com": "link",
  "account.apple.com": "link",
  "ico.org.uk": "named in the policy",
  "www.gnu.org": "link",
  "schema.org": "structured data vocabulary",
  "webkit.org": "comment",
  "apple.com": "XML namespace",
  "calendarserver.org": "XML namespace",
  "example.com": "example",
  "app.example.com": "example",
  "evil.com": "example",
  "github.com.evil.com": "example",
  foo: "example",
  localhost: "example",
  "169.254.169.254": "example",
};

/** Env vars that don't send anything to anyone. */
const INTERNAL_ENV: Record<string, string> = {
  ALLOW_SIGNUP: "config",
  FOUNDING_SEATS: "config",
  ADMIN_USER_IDS: "config",
  FEEDBACK_LIST_ID: "config, named in the policy's Feedback",
  BETTER_AUTH_SECRET: "config",
  BETTER_AUTH_URL: "config",
  PUBLIC_URL: "config",
  DB_PATH: "config",
  BACKUP_DIR: "config",
  SMTP_URL: "a mail server a self-hoster runs; sidetrack.it uses Resend",
  BACKUP_S3_ENDPOINT: "off-server backups: sidetrack.it sets none; add the bucket's provider to VENDORS before it does",
  BACKUP_S3_BUCKET: "as BACKUP_S3_ENDPOINT",
  BACKUP_S3_ACCESS_KEY_ID: "as BACKUP_S3_ENDPOINT",
  BACKUP_S3_SECRET_ACCESS_KEY: "as BACKUP_S3_ENDPOINT",
  BACKUP_ENCRYPTION_KEY: "as BACKUP_S3_ENDPOINT",
  NODE_ENV: "framework",
  NEXT_PHASE: "framework",
  NEXT_RUNTIME: "framework",
  NEXT_PUBLIC_RELEASE: "build",
  GITHUB_SHA: "build",
  RAILWAY_GIT_COMMIT_SHA: "build",
  SOURCE_COMMIT: "build",
  VERCEL_GIT_COMMIT_SHA: "build",
  AMP_ORB: "development",
};

/** Each table, by the part of the policy's "What we keep" it falls under, or why it holds no one's data. */
const TABLE_DATA: Record<string, "account" | "content" | "activity" | `none: ${string}`> = {
  users: "account",
  accounts: "account",
  sessions: "account",
  two_factors: "account",
  verifications: "account",
  avatars: "account",
  devices: "account",
  push_subscriptions: "account",
  notification_settings: "account",
  api_keys: "account",
  agents: "account",
  agent_sessions: "account",
  email_addresses: "account",
  github_webhooks: "account",
  github_webhook_secrets: "account",
  calendar_accounts: "account",
  oauth_consents: "account",
  oauth_access_tokens: "account",
  oauth_refresh_tokens: "account",
  projects: "content",
  project_positions: "content",
  project_members: "content",
  spaces: "content",
  space_members: "content",
  invitations: "content",
  day_shares: "content",
  items: "content",
  item_pr_links: "content",
  item_ref_aliases: "content",
  item_smart_matches: "content",
  item_follows: "content",
  attachments: "content",
  labels: "content",
  comments: "content",
  reactions: "content",
  inbound_emails: "content",
  sources: "content",
  source_lines: "content",
  calendars: "content",
  calendar_events: "content",
  day_notes: "content",
  day_plans: "content",
  day_wrap_ups: "content",
  agenda_greetings: "content",
  notifications: "content",
  audit_log: "activity",
  proposals: "activity",
  sent_emails: "activity",
  ai_usage: "activity",
  meta: "none: app bookkeeping",
  ai_prices: "none: published AI prices",
  jwks: "none: signing keys",
  oauth_clients: "none: an app's public metadata",
  oauth_resources: "none: the /mcp address",
  oauth_client_resources: "none: which apps may ask for /mcp",
  oauth_client_assertions: "none: replay protection",
};

const ROOT = join(__dirname, "../..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

const code = [
  ...sourceFiles(join(ROOT, "src")),
  ...sourceFiles(join(ROOT, "workers/email-in/src")),
  join(ROOT, "next.config.ts"),
]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");

const hosts = new Set([...code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase().replace(/\.+$/, "")));

// What env.ts validates, and what the rest reads directly (NEXT_PUBLIC_*, build info).
const envSource = readFileSync(join(ROOT, "src/lib/env.ts"), "utf8").split(".object({")[1].split("})")[0];
const env = new Set([
  ...[...envSource.matchAll(/^ {6}([A-Z][A-Z0-9_]+): /gm)].map((m) => m[1]),
  ...[...code.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]),
]);

describe("privacy policy", () => {
  it("names every outside service the code reaches", () => {
    const claimed = new Set([...VENDORS.flatMap((v) => v.hosts ?? []), ...Object.keys(NOT_SHARED)]);
    expect([...hosts].filter((h) => !claimed.has(h)).sort(), FIX).toEqual([]);
  });

  it("names every env var that turns one on", () => {
    expect(env.has("RESEND_API_KEY") && env.has("NEXT_PUBLIC_POSTHOG_KEY")).toBe(true);
    const claimed = new Set([...VENDORS.flatMap((v) => v.env ?? []), ...Object.keys(INTERNAL_ENV)]);
    expect([...env].filter((name) => !claimed.has(name)).sort(), FIX).toEqual([]);
  });

  it("names only services the code still uses", () => {
    const gone = VENDORS.flatMap((v) => [...(v.hosts ?? []).filter((h) => !hosts.has(h)), ...(v.env ?? []).filter((e) => !env.has(e))]);
    const stale = [...Object.keys(NOT_SHARED).filter((h) => !hosts.has(h)), ...Object.keys(INTERNAL_ENV).filter((e) => !env.has(e))];
    expect([...gone, ...stale], FIX).toEqual([]);
  });

  it("covers every table", () => {
    const tables = Object.values({ ...appSchema, ...authSchema })
      .filter((value) => is(value, SQLiteTable))
      .map((table) => getTableName(table as SQLiteTable));
    expect(tables.sort(), FIX).toEqual(Object.keys(TABLE_DATA).sort());
  });
});
