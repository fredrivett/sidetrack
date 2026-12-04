// Username rules, shared by the Better Auth `username` plugin config (sign-up,
// src/auth/better-auth.ts), setUsername in core (renames), and the sign-up
// form and settings panel for instant feedback. The server re-validates and
// owns uniqueness. Framework-agnostic so all of them can import it.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
// Allowed charset: alphanumerics, underscores, dots. Notably no `-` or `/`,
// which keeps handles from ever colliding with item-ref separators.
export const USERNAME_RE = /^[a-zA-Z0-9_.]+$/;

// Handles that would collide with routes, the legacy single-user placeholder,
// or future qualified item refs (`username/ENG-42`). Lowercased; compare
// case-insensitively. Single source of truth for both the sign-up/rename
// validator (better-auth.ts) and the migration backfill (which seeds these as
// "taken" so a derived handle never lands on one).
export const RESERVED_USERNAMES = new Set([
  "me",
  "admin",
  "administrator",
  "root",
  "support",
  "help",
  "api",
  "mcp",
  "app",
  "settings",
  "login",
  "logout",
  "signin",
  "signup",
  "auth",
  "system",
  "null",
  "undefined",
]);

export function isReservedUsername(value: string): boolean {
  return RESERVED_USERNAMES.has(value.toLowerCase());
}

/** Returns a human-readable error string, or null if the handle is well-formed. */
export function validateUsername(value: string): string | null {
  if (value.length < USERNAME_MIN) return `At least ${USERNAME_MIN} characters.`;
  if (value.length > USERNAME_MAX) return `At most ${USERNAME_MAX} characters.`;
  if (!USERNAME_RE.test(value))
    return "Letters, numbers, dots and underscores only.";
  return null;
}

/**
 * Derive a *base* handle from an email, normalized to the allowed charset:
 * the local-part (before `@`), lowercased, with disallowed characters stripped,
 * padded to the minimum length and truncated to the maximum. The result is not
 * guaranteed unique — callers de-duplicate against the existing set (see
 * backfillUsernames). Used for migration backfill today and OAuth defaults
 * later, where a handle must be invented rather than chosen.
 */
export function deriveUsername(email: string): string {
  const local = (email.split("@")[0] ?? "").toLowerCase();
  const base = local.replace(/[^a-z0-9_.]/g, "");
  if (base.length < USERNAME_MIN) return (base + "000").slice(0, USERNAME_MIN);
  if (base.length > USERNAME_MAX) return base.slice(0, USERNAME_MAX);
  return base;
}

/**
 * Handles to suggest from someone's name as they sign up, best first: their
 * first name, the whole name run together, then the first name numbered
 * ("Dorothy Vaughan" → dorothy, dorothyvaughan, dorothy2 … dorothy9). In the
 * allowed charset without dots, accents dropped; a first name too short to be a handle
 * starts from the whole name instead. Empty when nothing usable is left.
 * The sign-up form fills in the first one that's free.
 */
export function usernameCandidates(name: string): string[] {
  const clean = (s: string) =>
    s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  // A leading title such as "Dr." isn't part of a handle; other words with
  // a dot ("John Q. Public") are.
  const parts = name.trim().split(/\s+/);
  const titled = parts.length > 1 && /^(dr|mr|mrs|ms|mx|prof|rev|sir)\.$/i.test(parts[0]);
  const words = (titled ? parts.slice(1) : parts).map(clean).filter(Boolean);
  const whole = words.join("").slice(0, USERNAME_MAX);
  const first = (words[0] ?? "").length >= USERNAME_MIN ? words[0].slice(0, USERNAME_MAX) : whole;
  if (first.length < USERNAME_MIN) return [];
  const numbered = Array.from({ length: 8 }, (_, i) => `${first.slice(0, USERNAME_MAX - 1)}${i + 2}`);
  return [...new Set([first, whole, ...numbered])].filter((c) => validateUsername(c) === null && !isReservedUsername(c));
}
