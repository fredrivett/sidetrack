import {
  blob,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

// Better Auth core tables. Field names match Better Auth's expected shape
// (camelCase props, snake_case columns) so the drizzle adapter can map them
// without per-field overrides. Adapter is configured with `usePlural: true`
// — that's why these tables are plural to match the rest of the app schema.

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  // Better Auth `username` plugin fields. `username` is the normalized
  // (lowercased) handle used for lookups and uniqueness; `displayUsername`
  // preserves the original casing for display. Both are NOT NULL: every user
  // is required to pick a handle at sign-up (the plugin injects it into the
  // create before the row is inserted), and the migration backfills existing
  // users from their email. The unique index gives case-insensitive
  // uniqueness for free since `username` is already normalized.
  username: text("username").notNull().unique(),
  displayUsername: text("display_username").notNull(),
  // IANA timezone ("Europe/London") last reported by the user's browser, so
  // agents work out "today" the way the user's own screen does. null until
  // they first open the app.
  timeZone: text("time_zone"),
  // Whether the Agenda's Overdue section is folded away, on every device.
  overdueCollapsed: integer("overdue_collapsed", { mode: "boolean" })
    .notNull()
    .default(false),
  // Whether the Agenda's No date section is folded away, on every device.
  noDateCollapsed: integer("no_date_collapsed", { mode: "boolean" })
    .notNull()
    .default(false),
  // The lists whose cards in the Agenda's No date section are folded away,
  // by id. null = none.
  noDateFoldedLists: text("no_date_folded_lists", { mode: "json" }),
  // When the viewer last left the Agenda having seen its greeting (ms): the
  // greeting looks back to here. null until the first time.
  agendaReadAt: integer("agenda_read_at"),
  // The changelog posts (lib/changelog.ts) they've read or dismissed from the
  // Brief, by slug. null = none.
  seenPosts: text("seen_posts", { mode: "json" }),
  // Where the Personal tray (their lists in no Space) sits among their Spaces
  // on the board, as a fractional index beside space_members.position. null,
  // showing it first, until their trays are placed (see placeTrays in
  // spaces.ts).
  personalTrayPosition: text("personal_tray_position"),
  // The filters they last set in the board's header (ItemFilters, as JSON),
  // kept per person so they follow them to every device. null = none.
  boardFilters: text("board_filters", { mode: "json" }),
  // How they like the Agenda greeting (lib/greetingPrefs.ts), read leniently
  // so its shape can change without a migration. null = the defaults.
  greetingPrefs: text("greeting_prefs", { mode: "json" }),
  // Their own tags for the note about their day, kept from Claude's
  // suggestions, and the ones they took off (core/dayNotes.ts, as
  // { own, removed }). Read leniently, like greeting_prefs. null = none.
  dayTags: text("day_tags", { mode: "json" }),
  // The Agenda's Get started stack as they left it (core/getStarted.ts): the
  // cards sent to the back with Later, and whether it's collapsed. Read
  // leniently, like greeting_prefs. null = untouched.
  getStarted: text("get_started", { mode: "json" }),
  // Where the account falls in signup order: the instance's Nth user, kept
  // for good so it never shifts. The `users_number` trigger (migration 0051)
  // sets it in the same statement as the insert, so concurrent signups can't
  // share one. null only for the instant between the insert and the trigger.
  userNumber: integer("user_number").unique(),
  // Better Auth `twoFactor` plugin: whether sign-in asks for a code from an
  // authenticator app (or a backup code) after the password. Set by the
  // plugin once the first code verifies; the audit_two_factor_update trigger
  // (migration 0065) logs each change.
  twoFactorEnabled: integer("two_factor_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  // An agent (core/agents.ts, its own row in `agents`), not a person: it
  // can't sign in, takes no user number, and is left out wherever people
  // are found, counted or emailed. Its username is its full handle
  // (`fred/claude`), which no person's can be.
  isAgent: integer("is_agent", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Better Auth `twoFactor` plugin: one row per user who has started setting up
// two-factor sign-in. `secret` (the TOTP seed) and `backupCodes` are
// encrypted with BETTER_AUTH_SECRET by the plugin, never stored in the clear.
// `verified` is false between /two-factor/enable and the first code that
// verifies, so an abandoned setup never asks for a code at sign-in.
export const twoFactors = sqliteTable(
  "two_factors",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verified: integer("verified", { mode: "boolean" }).notNull().default(true),
    // Better Auth 1.7's lockout after too many wrong codes. It keeps these
    // counters itself; they're not audited, like the rest of its bookkeeping.
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  },
  (t) => [index("two_factors_user_id").on(t.userId)],
);

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", {
    mode: "timestamp_ms",
  }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", {
    mode: "timestamp_ms",
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const verifications = sqliteTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Hand-rolled API keys table. Better Auth 1.6 has no apiKey plugin; building
// our own is ~30 lines and keeps the existing `?key=...` URL flow that
// claude.ai connectors require (they can't set custom request headers).
//
// Storage model: only the sha256 of the full key is persisted; the prefix
// (first 8 chars) is stored separately for UI display ("sk_abcdefgh…"). On
// revocation, rows are deleted outright — revoked keys don't need to linger.
export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("api_keys_key_hash").on(t.keyHash),
    // listApiKeys filters by user_id and orders by created_at desc; this
    // composite serves the per-user key listing without a full-table scan.
    index("api_keys_user_created").on(t.userId, t.createdAt),
  ],
);

// An avatar image the user uploaded (Profile), served at its own route since
// users.image only holds a URL. A separate table, not a users column, so the
// bytes aren't read with every session lookup. In the DB rather than on disk
// so the daily SQLite backup covers it. One per user; replacing overwrites.
export const avatars = sqliteTable("avatars", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  contentType: text("content_type").notNull(),
  data: blob("data", { mode: "buffer" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Verification = typeof verifications.$inferSelect;
export type ApiKey = typeof apiKeys.$inferSelect;
