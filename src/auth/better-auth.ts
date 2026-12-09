import { and, count, eq, gt, like, or, sql } from "drizzle-orm";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { nextCookies } from "better-auth/next-js";
import { jwt, twoFactor, username } from "better-auth/plugins";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { mcpResource } from "./mcp-resource";
import { isAgent } from "@/core/agents";
import { users as authUsers, verifications } from "@/core/auth-schema";
import { getDb } from "@/core/db";
import { auditLog, meta, projects } from "@/core/schema";
import { acceptInvitation, findInvitation } from "@/core/invitations";
import { getUserNumber } from "@/core/users";
import { notifySignup, notifyWelcome, sendPasswordResetEmail } from "@/lib/email";
import { SIGNUP_LOCK_KEY } from "./signup";
import { getEnv } from "@/lib/env";
import { normalizeWebUrl } from "@/lib/url";
import { isReservedUsername, USERNAME_RE } from "@/lib/username";

// Reading validated config here doubles as a backstop for the boot-time check
// in instrumentation.ts: if auth is imported via a path that bypasses
// instrumentation, getEnv() still throws an actionable error for a missing
// secret / BETTER_AUTH_URL rather than Better Auth's opaque lazy failure.
const env = getEnv();

const { db } = getDb();

// Username rules: 3–30 chars (the plugin also enforces its allowed charset of
// alphanumerics, underscores, and dots — notably no `-` or `/`, which keeps
// handles from ever colliding with item-ref separators). The validator runs
// against the normalized handle, so reserved-name checks are case-insensitive.
const USERNAME_MIN_LENGTH = 3;
const USERNAME_MAX_LENGTH = 30;

// Sign-up gate:
//   ALLOW_SIGNUP=true  → signup always enabled (open instance, intentional).
//   unset/anything else → first signup wins, then locked.
//
// The lock is enforced by a row in the `meta` table whose primary key
// guarantees atomicity: the `before` hook does INSERT OR FAIL on that row,
// so concurrent first-signup requests can't both pass the check (Better
// Auth runs hooks across async boundaries, which is what made the naive
// `userCount() === 0` check racey).
const ALLOW_SIGNUP = env.ALLOW_SIGNUP;

/**
 * Invite links a sign-up is using, until when. The user.create hooks check an
 * invite before the account is made and accept it only after the whole
 * sign-up, so without this, sign-ups racing with one link could each pass the
 * check. In memory, as Sidetrack runs as one process (one SQLite volume); the
 * time frees a link whose sign-up failed after the check.
 */
const inviteInUse = new Map<string, number>();
const INVITE_HOLD_MS = 60_000;

/** The invite link's token a sign-up came with (LoginForm sends it), if any. */
function inviteToken(ctx: { body?: unknown } | null): string | null {
  const invite = (ctx?.body as { invite?: unknown } | undefined)?.invite;
  return typeof invite === "string" && invite ? invite : null;
}
const ME_ADOPTION_KEY = "me_data_adopted";

function userCount(): number {
  try {
    return db.select({ n: count() }).from(authUsers).get()?.n ?? 0;
  } catch {
    // Migrations may not have run yet on the very first boot.
    return 0;
  }
}

// Atomically claim a one-time sentinel row in `meta`. Returns true if this
// caller won the claim, false if it was already held (SQLite's PK constraint
// serializes concurrent inserts — exactly one wins). Real DB errors propagate
// rather than being silently treated as "already claimed".
function claimSentinel(key: string): boolean {
  try {
    // audit-exempt: sign-up lock bookkeeping in meta, not a user action.
    db.insert(meta).values({ key, value: "1" }).run();
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code?.startsWith("SQLITE_CONSTRAINT")) return false;
    throw error;
  }
}

// Reconcile the lock against actual user state at boot. Two situations to
// repair:
//   - No users + lock present: a prior signup claimed the sentinel then
//     died before writing the user row. Without this, the instance would
//     be permanently locked with no way in.
//   - Users + no lock: the lock was added after the first user existed
//     (e.g. operator flipped ALLOW_SIGNUP from true → false). Claim it now
//     so the next signup is correctly rejected.
try {
  const haveUsers = userCount() > 0;
  if (!haveUsers) {
    // audit-exempt: boot-time repair of the sign-up lock, not a user action.
    db.delete(meta).where(eq(meta.key, SIGNUP_LOCK_KEY)).run();
  } else {
    // Ensure the lock exists; claimSentinel ignores an existing one.
    claimSentinel(SIGNUP_LOCK_KEY);
  }
} catch {
  // Migrations may not have run yet on the very first boot.
}

// First-user adoption: the very first signup claims all pre-existing data
// stamped with the legacy 'me' placeholder. Subsequent signups don't —
// they start empty. Keeps the old single-user database intact on upgrade
// without any env-var configuration.
// audit-exempt: one-time hand-over of legacy single-user data to
// the first account, which also rewrites the old audit rows' actor.
function adoptMeRows(userId: string): void {
  const { changes: projectChanges } = db
    .update(projects)
    .set({ userId })
    .where(sql`${projects.userId} = 'me'`)
    .run();
  const { changes: auditChanges } = db
    .update(auditLog)
    .set({ actor: userId })
    .where(sql`${auditLog.actor} = 'me'`)
    .run();
  if (projectChanges || auditChanges) {
    console.log(
      `[auth] first user ${userId} adopted ${projectChanges} project(s) and ${auditChanges} audit row(s) from 'me'`,
    );
  }
}

// The avatar (`user.image`) is rendered as an <img> for everyone who shares a
// list with the user. Sign-up would store any image unchecked, so normalize it
// like setAvatarUrl does: blank clears it, a bare host gains https://, and
// anything that isn't an http(s) web address (javascript:, data:, typos) is
// rejected. Returns undefined when the write has no image.
function withNormalizedAvatar<T extends { image?: unknown }>(
  user: T,
): { data: T } | undefined {
  if (typeof user.image !== "string") return undefined;
  try {
    return { data: { ...user, image: normalizeWebUrl(user.image, "avatar URL") } };
  } catch {
    throw new APIError("BAD_REQUEST", {
      message: "Avatar must be an http(s) image URL.",
    });
  }
}

// Cancel every password reset link the user still holds.
// audit-exempt: Better Auth one-time tokens, not a user action; the password
// change this goes with is audited by the accounts trigger (migration 0021).
function revokeResetLinks(userId: string): void {
  db.delete(verifications)
    .where(
      and(
        or(
          like(verifications.identifier, "reset-password:%"),
          like(verifications.identifier, "reset-consumed:%"),
        ),
        eq(verifications.value, userId),
      ),
    )
    .run();
}

// Better Auth 1.7 consumes a reset link before it writes the new password, so
// the accounts trigger (migration 0045) can no longer see it to call the change
// a reset. Leave a marker the trigger reads instead, which it clears with the
// user's links. A reset that then fails leaves one for a minute, and a
// signed-in change clears it first (revokeResetLinks).
// audit-exempt: Better Auth one-time token bookkeeping, not a user action; the
// password change this goes with is audited by the accounts trigger.
function markResetInFlight(token: string): void {
  const link = db
    .select({ userId: verifications.value })
    .from(verifications)
    .where(
      and(
        eq(verifications.identifier, `reset-password:${token}`),
        gt(verifications.expiresAt, new Date()),
      ),
    )
    .get();
  if (!link) return;
  const now = new Date();
  db.insert(verifications)
    .values({
      id: crypto.randomUUID(),
      identifier: `reset-consumed:${crypto.randomUUID()}`,
      value: link.userId,
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

// User fields people edit, which core owns and audits. `name` has no editor
// yet; it's blocked so a direct API call can't change it unaudited either.
const PROFILE_FIELDS = ["name", "image", "username", "displayUsername"] as const;

// The key backup codes are encrypted with (twoFactor below). Production
// always has BETTER_AUTH_SECRET (env.ts refuses to start without it); local
// runs and tests may not, and any fixed key does there, as their session
// secret is Better Auth's public default anyway.
const BACKUP_CODES_KEY = env.BETTER_AUTH_SECRET ?? "sidetrack-local-backup-codes";

/**
 * What makes Sidetrack the OAuth server for /mcp. jwt() signs the access
 * tokens; its own /token route and set-auth-jwt header would hand browser
 * sessions JWTs signed with the same key, so both are off (disabledPaths).
 */
function oauthPlugins(baseUrl: string) {
  return [
    // Its model is "jwks", which the plural adapter would look for as "jwkss".
    jwt({ disableSettingJwtHeader: true, schema: { jwks: { modelName: "jwk" } } }),
    // Dynamic client registration stays off: it would let anyone register an
    // app under any name, such as "Sidetrack". Apps identify themselves with
    // a metadata document on their own domain instead (cimd below), as
    // claude.ai and ChatGPT do.
    mcp({
      loginPage: "/login",
      consentPage: "/oauth/consent",
      resource: mcpResource(baseUrl),
      // A retried refresh may reuse the old refresh token for 30s by default,
      // which a stolen one could too. Clients that lose a refresh response
      // sign in again instead.
      refreshTokenReuseInterval: 0,
    }),
    // The Node transport resolves each app's host once, refuses private and
    // special-use addresses and redirects, so a client_id URL can't make the
    // server fetch something internal.
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ];
}

export const auth = betterAuth({
  disabledPaths: [
    // jwt()'s session-token route (oauthPlugins).
    "/token",
    // The OAuth provider's own ways to make and manage apps: any signed-in
    // user could register one under any name, such as "Sidetrack", when apps
    // must identify themselves by a metadata document (cimd). Registration
    // is off anyway; this keeps it off.
    "/oauth2/register",
    "/oauth2/create-client",
    "/oauth2/update-client",
    "/oauth2/delete-client",
    "/oauth2/client/rotate-secret",
    // Changing or dropping an Allow from here would skip the audit log:
    // Disconnect goes through core (disconnectOAuthApp) instead.
    "/oauth2/update-consent",
    "/oauth2/delete-consent",
  ],
  database: drizzleAdapter(db, {
    provider: "sqlite",
    usePlural: true,
    // better-sqlite3's transaction() is synchronous and rejects async
    // callbacks. Better Auth's adapter wraps ops in an async tx, so we let
    // it run sequentially instead. Risk window is small (auth flows write
    // 1–2 rows) and signup is idempotent enough.
    transaction: false,
  }),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    // Delivery is environment-dependent (the local Mailpit catcher in dev,
    // Resend when configured, otherwise the link is logged to the server
    // console) — see src/lib/email.ts.
    // Better Auth answers "check your email" regardless of whether the
    // address exists, but this callback only runs for real accounts — so it
    // is deliberately NOT awaited: awaiting would let response latency (or a
    // failed send surfacing as a 500) reveal that the account exists.
    // Failures are logged for the operator instead.
    sendResetPassword: async ({ user, url }) => {
      // An agent has no password, and its address goes nowhere (agents.ts).
      if (isAgent(db, user.id)) return;
      void sendPasswordResetEmail({ to: user.email, url }).catch((error) => {
        console.error("[auth] failed to send password reset email:", error);
      });
    },
    // A reset usually means the old password (and any session it opened) can
    // no longer be trusted; sign everything out so the new password is the
    // only way in.
    revokeSessionsOnPasswordReset: true,
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user, ctx) => {
          // Validate first: a bad avatar rejected after the claim below would
          // leave the instance locked with no user until the next boot.
          const normalized = withNormalizedAvatar(user);
          // A name is required: the Brief greets people by it, and others
          // see it on what they share. Sign-up used to fall back to the email.
          if (typeof user.name !== "string" || !user.name.trim()) {
            throw new APIError("BAD_REQUEST", { message: "Enter your name." });
          }
          if (ALLOW_SIGNUP) return normalized;
          // Someone invited (an unused, unexpired link) may join a closed
          // instance: the invite is someone already here letting them in.
          const invite = inviteToken(ctx);
          if (invite && findInvitation(db, invite)?.status === "open") {
            if ((inviteInUse.get(invite) ?? 0) > Date.now()) {
              throw new APIError("FORBIDDEN", { message: "This invite is being used to sign up. Try again in a minute." });
            }
            inviteInUse.set(invite, Date.now() + INVITE_HOLD_MS);
            return normalized;
          }
          // First signup wins the lock; everyone after is rejected. A lost
          // claim (false) means it's already held → closed.
          if (!claimSentinel(SIGNUP_LOCK_KEY)) {
            throw new APIError("FORBIDDEN", {
              message: "Sign-up is closed on this instance.",
            });
          }
          return normalized;
        },
        after: async (user, ctx) => {
          // Joined through an invite: accept it, sharing what it shares. A
          // failure (a link used meanwhile) mustn't fail the sign-up.
          const invite = inviteToken(ctx);
          let invitedBy: string | null = null;
          if (invite) {
            try {
              acceptInvitation(db, invite, user.id, "web");
              invitedBy = findInvitation(db, invite)?.inviter.username ?? null;
            } catch (err) {
              console.error("[auth] couldn't accept the invite signed up with:", err);
            } finally {
              inviteInUse.delete(invite);
            }
          }
          // First-ever signup adopts legacy 'me' data. Gated by its own
          // atomic sentinel rather than userCount(), which races under
          // ALLOW_SIGNUP=true (concurrent first signups could both observe
          // count > 1 and skip adoption entirely). Exactly one signup wins
          // the claim and adopts, in either signup mode.
          if (claimSentinel(ME_ADOPTION_KEY)) adoptMeRows(user.id);
          // Not awaited: the notice must never slow or fail the signup.
          void notifySignup({
            name: user.name,
            email: user.email,
            username: typeof user.username === "string" ? user.username : null,
            // Set by the users_number trigger in the insert (migration 0051).
            userNumber: getUserNumber(db, user.id) ?? userCount(),
            invitedBy,
          });
          // Not awaited either. Links use BETTER_AUTH_URL; without it, the
          // request's origin (a server-side sign-up has neither: dev only).
          void notifyWelcome({
            to: user.email,
            name: user.name,
            baseUrl:
              env.BETTER_AUTH_URL?.replace(/\/$/, "") ??
              (ctx?.request ? new URL(ctx.request.url).origin : ""),
          });
        },
      },
      update: {
        // Profile changes go through core (setUsername, setAvatarUrl,
        // setUploadedAvatar), which audit them in the same transaction.
        // /update-user would write them with no audit row, so it may not
        // touch them. Better Auth's own updates (e.g. emailVerified) pass.
        before: async (user) => {
          if (PROFILE_FIELDS.some((field) => user[field] !== undefined)) {
            throw new APIError("BAD_REQUEST", {
              message: "Change your profile from the Profile page.",
            });
          }
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/reset-password") {
        const token = ctx.body?.token || ctx.query?.token;
        if (typeof token === "string") markResetInFlight(token);
        return;
      }
      // A signed-in password change clears the user's reset links before the
      // new password is written, so the accounts trigger (migration 0022)
      // never takes it for a reset. The trigger clears them after every
      // change anyway; this only has to run first. A failed attempt (wrong
      // current password) clears them too, which only the signed-in user can
      // cause.
      if (ctx.path === "/change-password") {
        const session = await getSessionFromCtx(ctx);
        if (session) revokeResetLinks(session.user.id);
        return;
      }
      // /two-factor/enable on an account that already has it would swap in a
      // new secret straight away, unverified and unaudited, locking out the
      // authenticator already set up. Setting up a new one means turning it
      // off first.
      if (ctx.path === "/two-factor/enable") {
        const session = await getSessionFromCtx(ctx);
        if (session?.user.twoFactorEnabled) {
          throw new APIError("BAD_REQUEST", {
            message: "Two-factor sign-in is already on. Turn it off to set up a new authenticator.",
          });
        }
      }
    }),
  },
  plugins: [
    username({
      minUsernameLength: USERNAME_MIN_LENGTH,
      maxUsernameLength: USERNAME_MAX_LENGTH,
      // A custom usernameValidator *replaces* the plugin's built-in charset
      // check (it's `options.usernameValidator || defaultValidator`), so we
      // must re-assert the allowed charset here — otherwise disallowed chars
      // like `-` or `/` (which would break the `username/ENG-42` ref qualifier)
      // would slip through. USERNAME_RE is the shared client/server source of
      // truth. Default validationOrder is pre-normalization, so the value may
      // still be mixed-case; isReservedUsername lowercases internally.
      usernameValidator: (value) =>
        USERNAME_RE.test(value) && !isReservedUsername(value),
    }),
    // Two-factor sign-in: after the password, a code from an authenticator
    // app, or one of ten single-use backup codes. The plugin encrypts the
    // secret and the codes, rate-limits /two-factor/* (3 per 10s per IP in
    // production), and can trust a device for 30 days. Its writes are
    // audited by triggers (migration 0065).
    twoFactor({
      issuer: "Sidetrack",
      backupCodeOptions: {
        // Encrypted as the plugin does by default, but kept beside how many
        // are left, in the clear, so the audit trigger (migration 0065) can
        // tell a code used (one fewer) from a new set (ten again).
        storeBackupCodes: {
          encrypt: async (codes) =>
            JSON.stringify({
              left: (JSON.parse(codes) as string[]).length,
              codes: await symmetricEncrypt({ key: BACKUP_CODES_KEY, data: codes }),
            }),
          decrypt: async (stored) =>
            symmetricDecrypt({
              key: BACKUP_CODES_KEY,
              data: (JSON.parse(stored) as { codes: string }).codes,
            }),
        },
      },
    }),
    // OAuth for /mcp, so claude.ai and ChatGPT connect by signing in instead
    // of with an API key. Only with BETTER_AUTH_URL, which production
    // requires: tokens are bound to the public /mcp address, and the provider
    // can't start without one. A dev run without it keeps API keys only.
    ...(env.BETTER_AUTH_URL ? oauthPlugins(env.BETTER_AUTH_URL) : []),
    // nextCookies must stay last so it can attach Set-Cookie headers after
    // every other plugin's response hooks have run.
    nextCookies(),
  ],
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
});
