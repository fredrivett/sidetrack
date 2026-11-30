import nodemailer, { type Mail } from "nodemailer";

import { getDb } from "../core/db";
import type { ListRole, OnlyWithin, SpaceRole } from "../core/schema";
import { recordSentEmail } from "../core/sentEmails";
import { getEnv } from "./env";
import { roleWords, whoseWords } from "./roles";

// Email delivery for auth flows. Three modes, picked by which env vars are set:
//
//   1. SMTP_URL   → send over SMTP. The local-dev path: point it at a mail
//                   catcher (Mailpit, `pnpm mailpit`) to view mail in a web UI
//                   instead of sending it. Checked first so a stray
//                   RESEND_API_KEY can never leak real mail out of a dev box.
//   2. RESEND_API_KEY → POST to Resend's HTTP API (hosted instances). One
//                   endpoint, so we call it with fetch rather than pulling in
//                   their SDK. env.ts enforces that EMAIL_FROM accompanies it.
//   3. neither    → log the link to the server console, where a self-hosted
//                   operator can copy it for the user.

const RESEND_ENDPOINT = "https://api.resend.com/emails";

// From address for the SMTP/dev path. Mailpit accepts anything, so unlike
// Resend this needs no verified domain — fall back to a placeholder when
// EMAIL_FROM is unset so devs don't have to configure one to catch mail.
const SMTP_DEFAULT_FROM = "Sidetrack <no-reply@sidetrack.local>";

export interface EmailEnv {
  SMTP_URL: string | undefined;
  RESEND_API_KEY: string | undefined;
  EMAIL_FROM: string | undefined;
}

export interface OutboundEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

export interface EmailDeps {
  env: EmailEnv;
  fetchFn: typeof fetch;
  log: (message: string) => void;
  // SMTP transport, injected so the core stays pure/testable. The default
  // wiring (`sendPasswordResetEmail`) supplies a memoized nodemailer transport.
  sendSmtp: (smtpUrl: string, message: OutboundEmail) => Promise<void>;
  /** Keeps a record of each email, for the admin page (core/sentEmails.ts). */
  record?: (email: EmailRecord) => void;
}

/** Which email it is, as the admin page names it. */
export type EmailKind =
  | "password-reset"
  | "invite"
  | "join-invite"
  | "mention"
  | "welcome"
  | "come-back"
  | "signup-notice";

/** What's kept of an email once it's sent, or failed to send. */
export interface EmailRecord {
  kind: EmailKind;
  to: string;
  subject: string;
  /** The text sent, with its secret link taken out. */
  text: string;
  status: "sent" | "failed" | "logged";
  error: string | null;
}

/** Where a secret link was, in the record of the email. */
export const LINK_REMOVED = "[link removed]";

// A ready-to-send message plus the two per-message strings the transport needs:
// `logLine` (the no-transport console fallback, carrying the actionable URL so a
// self-hosted operator can copy it) and `errorLabel` (the noun in a Resend
// rejection, e.g. "password reset email").
interface DeliverableEmail {
  kind: EmailKind;
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  /**
   * A link only the recipient may have (a reset's, an invite to join's),
   * kept out of the record; null when the email has none. Required, so each
   * new email decides.
   */
  secret: string | null;
  logLine: string;
  errorLabel: string;
}

/**
 * Shared transport: SMTP if configured, else Resend, else log the fallback.
 * The message-specific copy is built by the per-email builders below, so the
 * SMTP and Resend paths can never drift. Throws on a failed Resend/SMTP call —
 * callers decide how loudly to surface that. Records each email either way.
 */
async function deliverEmail(message: DeliverableEmail, deps: EmailDeps): Promise<void> {
  const { kind, to, subject, text, secret } = message;
  const hide = (s: string) => (secret ? s.replaceAll(secret, LINK_REMOVED) : s);
  const record = (status: EmailRecord["status"], error: string | null = null) => {
    try {
      deps.record?.({ kind, to, subject, text: hide(text), status, error: error && hide(error) });
    } catch (err) {
      // The email's fate doesn't depend on its record.
      console.error("[email] couldn't record the email:", err);
    }
  };
  try {
    record(await transport(message, deps));
  } catch (err) {
    record("failed", err instanceof Error ? err.message : String(err));
    throw err;
  }
}

async function transport(
  message: DeliverableEmail,
  { env, fetchFn, log, sendSmtp }: EmailDeps,
): Promise<"sent" | "logged"> {
  const { to, subject, text, replyTo } = message;

  if (env.SMTP_URL) {
    await sendSmtp(env.SMTP_URL, {
      from: env.EMAIL_FROM ?? SMTP_DEFAULT_FROM,
      to,
      subject,
      text,
      ...(replyTo && { replyTo }),
    });
    return "sent";
  }

  if (!env.RESEND_API_KEY) {
    log(message.logLine);
    return "logged";
  }

  const res = await fetchFn(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject,
      text,
      ...(replyTo && { reply_to: replyTo }),
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `Resend rejected the ${message.errorLabel} (${res.status}): ${body.slice(0, 200)}`,
    );
  }
  return "sent";
}

// Single source of truth for the reset email's copy.
function passwordResetMessage(url: string): { subject: string; text: string } {
  return {
    subject: "Reset your Sidetrack password",
    text:
      "Someone (hopefully you) asked to reset the password for this " +
      `Sidetrack account.\n\nReset it here: ${url}\n\nThe link expires in ` +
      "1 hour. If you didn't ask for this, you can ignore this email — " +
      "your password is unchanged.",
  };
}

/**
 * Pure-dependency core, exported for tests; app code uses
 * `sendPasswordResetEmail` below. The password-reset wiring logs a Resend
 * failure server-side only, since its HTTP response must stay identical
 * whether or not the account exists.
 */
export async function deliverPasswordResetEmail(
  { to, url }: { to: string; url: string },
  deps: EmailDeps,
): Promise<void> {
  const { subject, text } = passwordResetMessage(url);
  await deliverEmail(
    {
      to,
      subject,
      text,
      kind: "password-reset",
      secret: url,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — password reset link for ${to}: ${url}`,
      errorLabel: "password reset email",
    },
    deps,
  );
}

/** What an invite is to: a list, or a Space of lists. */
export type InviteKind = "list" | "space";

/** An invite email: to whom, from whom, to what, and what they'll be able to do. */
export interface InviteEmail {
  to: string;
  inviterName: string;
  projectName: string;
  url: string;
  kind?: InviteKind;
  role?: ListRole | SpaceRole;
  /** They'll see only the items assigned to the inviter. */
  onlyMine?: boolean;
  /** With onlyMine, only the inviter's today or week. */
  within?: OnlyWithin | null;
  /** Every place, when one invite covered several; projectName is unused then. */
  places?: Array<{
    name: string;
    kind: InviteKind;
    role: ListRole | SpaceRole;
    onlyMine?: boolean;
    within?: OnlyWithin | null;
  }>;
}

// Single source of truth for the invite email's copy.
function inviteMessage({
  inviterName,
  projectName,
  url,
  kind = "list",
  role,
  onlyMine,
  within,
  places,
}: Omit<InviteEmail, "to">): { subject: string; text: string } {
  // Said only when they'll see but not change it, with whose items when
  // it's only the inviter's.
  const asWords = (r?: ListRole | SpaceRole, mine?: boolean, w?: OnlyWithin | null) =>
    r === "viewer" || r === "commenter"
      ? `as ${roleWords(r)}${mine ? ` of ${whoseWords(`${inviterName}'s`, w)}` : ""}`
      : "";
  const as = asWords(role, onlyMine, within) && `, ${asWords(role, onlyMine, within)}`;
  const several = places && places.length > 1;
  const named = places?.map((p) => {
    const how = [p.kind === "space" ? "a space" : "", asWords(p.role, p.onlyMine, p.within)].filter(Boolean).join(", ");
    return `"${p.name}"${how ? ` (${how})` : ""}`;
  });
  return {
    subject: several
      ? `${inviterName} invited you to Sidetrack`
      : `${inviterName} invited you to a Sidetrack ${kind}`,
    text:
      (several && named
        ? `${inviterName} invited you to ${named.slice(0, -1).join(", ")} and ` +
          `${named[named.length - 1]} in Sidetrack.`
        : kind === "space"
        ? `${inviterName} invited you to join the space "${projectName}" in ` +
          `Sidetrack, to share every list in it${as}.`
        : as
          ? `${inviterName} invited you to "${projectName}" in Sidetrack${as}.`
          : `${inviterName} invited you to collaborate on "${projectName}" in ` +
            `Sidetrack.`) +
      `\n\nOpen Sidetrack to accept: ${url}\n\nIf you weren't ` +
      "expecting this, you can ignore this email — nothing changes until you " +
      "accept.",
  };
}

/** Pure-dependency core for the invite email; app code uses `sendInviteEmail`. */
export async function deliverInviteEmail(
  {
    to,
    inviterName,
    projectName,
    url,
    kind,
    role,
    onlyMine,
    within,
    places,
  }: InviteEmail,
  deps: EmailDeps,
): Promise<void> {
  const { subject, text } = inviteMessage({ inviterName, projectName, url, kind, role, onlyMine, within, places });
  await deliverEmail(
    {
      to,
      subject,
      text,
      kind: "invite",
      secret: null,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — ${kind ?? "list"} invite for ${to}: ${url}`,
      errorLabel: "invite email",
    },
    deps,
  );
}

/** An invite to join Sidetrack, for someone without an account (core/invitations.ts). */
export interface JoinInviteEmail {
  to: string;
  inviterName: string;
  /** The invite's own link, which is how they join. */
  url: string;
  /** The places it shares; none for an invite just to join. */
  places: string[];
  /** Set when it shares the inviter's day: today or this week. */
  within: OnlyWithin | null;
  /** How many days the link works. */
  days: number;
}

// Single source of truth for the join invite email's copy.
function joinInviteMessage({ inviterName, url, places, within, days }: Omit<JoinInviteEmail, "to">): {
  subject: string;
  text: string;
} {
  const named = places.length > 1 ? `${places.slice(0, -1).join(", ")} and ${places.at(-1)}` : places[0];
  const [subject, said] = within
    ? [
        `${inviterName} wants to share their ${within === "week" ? "week" : "day"} with you`,
        `${inviterName} wants to share their ${within === "week" ? "week" : "day"} with you on Sidetrack: ` +
          `what they're getting done ${within === "week" ? "this week" : "today"}, as it happens. ` +
          "You can follow along and leave them a comment.",
      ]
    : places.length
      ? [`${inviterName} invited you to Sidetrack`, `${inviterName} invited you to Sidetrack, to share ${named}.`]
      : [`${inviterName} invited you to Sidetrack`, `${inviterName} invited you to join them on Sidetrack.`];
  return {
    subject,
    text:
      `${said}\n\nJoin here: ${url}\n\nThe link is just for you and works for ${days} days. ` +
      "If you weren't expecting this, you can ignore this email.",
  };
}

/** Pure-dependency core for the join invite email; app code uses `notifyJoinInvite`. */
export async function deliverJoinInviteEmail({ to, ...invite }: JoinInviteEmail, deps: EmailDeps): Promise<void> {
  const { subject, text } = joinInviteMessage(invite);
  await deliverEmail(
    {
      to,
      subject,
      text,
      kind: "join-invite",
      secret: invite.url,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — invite to join for ${to}: ${invite.url}`,
      errorLabel: "invite email",
    },
    deps,
  );
}

// Single source of truth for the mention email's copy.
function mentionMessage({
  authorName,
  itemRef,
  itemTitle,
  body,
  url,
  settingsUrl,
}: MentionEmail): { subject: string; text: string } {
  return {
    subject: `${authorName} mentioned you on ${itemRef}: ${itemTitle}`,
    text:
      `${authorName} mentioned you in a comment on ${itemRef} "${itemTitle}":` +
      `\n\n${body}\n\nReply here: ${url}` +
      `\n\nYou can turn off emails like this one in your notification settings: ${settingsUrl}`,
  };
}

/** A comment's mention, for one person. */
export interface MentionEmail {
  to: string;
  authorName: string;
  itemRef: string;
  itemTitle: string;
  body: string;
  /** The item, which opens on the Brief. */
  url: string;
  /** Notification settings, where mention emails can be turned off. */
  settingsUrl: string;
}

/** Pure-dependency core for the mention email; app code uses `notifyMentions`. */
export async function deliverMentionEmail(
  message: MentionEmail,
  deps: EmailDeps,
): Promise<void> {
  const { subject, text } = mentionMessage(message);
  await deliverEmail(
    {
      to: message.to,
      subject,
      text,
      kind: "mention",
      secret: null,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — ${message.to} was mentioned on ${message.itemRef}`,
      errorLabel: "mention email",
    },
    deps,
  );
}

/**
 * Emails everyone a comment mentions, best-effort like `notifyInvite`: the
 * comment is already saved and shows the mention, so a failed send is logged
 * and swallowed. The web action and the MCP tool both call this.
 */
export async function notifyMentions(
  { itemId, ...notice }: Omit<MentionEmail, "to" | "url" | "settingsUrl"> & {
    itemId: string;
    to: { email: string }[];
  },
  baseUrl: string,
): Promise<void> {
  const deps = liveDeps();
  const url = `${baseUrl}/brief?item=${encodeURIComponent(itemId)}`;
  const settingsUrl = `${baseUrl}/settings/notifications`;
  await Promise.all(
    notice.to.map(({ email }) =>
      deliverMentionEmail({ ...notice, to: email, url, settingsUrl }, deps).catch((err) => {
        console.error("[mention] email send failed:", err);
      }),
    ),
  );
}

/** The welcome sent at signup. */
export interface WelcomeEmail {
  to: string;
  name: string;
  /** The instance's base URL, for the Brief. */
  baseUrl: string;
  /** Who replies reach (SIGNUP_NOTIFY_EMAIL); without one, it doesn't ask for them. */
  replyTo?: string;
  /**
   * Fred's own letter, sent only by sidetrack.it (isFredsInstance). A copy
   * someone runs themselves sends the plain welcome: the letter is his.
   */
  personal?: boolean;
}

/** Whether this is Fred's own instance, sidetrack.it, judged by its base URL. */
export function isFredsInstance(baseUrl: string | undefined): boolean {
  try {
    return new URL(baseUrl ?? "").hostname === "sidetrack.it";
  } catch {
    return false;
  }
}

// Single source of truth for the welcome email's copy.
function welcomeMessage({ name, baseUrl, replyTo, personal }: Omit<WelcomeEmail, "to">): {
  subject: string;
  text: string;
} {
  const first = name.trim().split(/\s+/)[0];
  if (personal) {
    return {
      subject: "Welcome to Sidetrack",
      text:
        `Hey ${first},\n\nFred here. Thanks so much for signing up!` +
        "\n\nI built Sidetrack as a way to manage all the different things I want to get done, " +
        "in a way that my wife, our agents and I can all work on." +
        "\n\nIt's a little passion project. It might work for you or it might not, but either way " +
        "I'd love to hear your raw, constructive feedback." +
        // Asks for replies only when they reach someone (SIGNUP_NOTIFY_EMAIL).
        `\n\nIf you ever have any issues, ${replyTo ? "just reply to this email, or " : ""}hit the feedback icon in the app ` +
        "(it creates an item in my Sidetrack Feedback list)." +
        "\n\nTo a productive, calmer future!\nFred",
    };
  }
  return {
    subject: "Welcome to Sidetrack",
    text:
      `Hi ${first},\n\nThanks for signing up. Your Brief is where each day starts: ` +
      `what's due, what's next, and a step to get going. It's here: ${baseUrl}/brief` +
      "\n\nOne tip: add Sidetrack to your phone's Home Screen, so it's a tap away and can " +
      "nudge you when something's due. In Safari, tap Share, then Add to Home Screen. " +
      "In Chrome, tap ⋮, then Add to Home screen." +
      (replyTo ? "\n\nIf anything's confusing or broken, just reply to this email." : ""),
  };
}

/** Pure-dependency core for the welcome email; app code uses `notifyWelcome`. */
export async function deliverWelcomeEmail({ to, ...welcome }: WelcomeEmail, deps: EmailDeps): Promise<void> {
  const { subject, text } = welcomeMessage(welcome);
  await deliverEmail(
    {
      to,
      subject,
      text,
      ...(welcome.replyTo && { replyTo: welcome.replyTo }),
      kind: "welcome",
      secret: null,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — welcome for ${to}`,
      errorLabel: "welcome email",
    },
    deps,
  );
}

/**
 * Welcomes a new account, best-effort like `notifySignup`: the account
 * already exists, so a failed send is logged and swallowed.
 */
export async function notifyWelcome(opts: { to: string; name: string; baseUrl: string }): Promise<void> {
  const env = getEnv();
  try {
    await deliverWelcomeEmail(
      { ...opts, replyTo: env.SIGNUP_NOTIFY_EMAIL, personal: isFredsInstance(env.BETTER_AUTH_URL) },
      liveDeps(),
    );
  } catch (err) {
    console.error("[email] welcome email failed:", err);
  }
}

/** The come-back nudge, a week after signup without a list. Fred's letter, so sidetrack.it only. */
export interface ComeBackEmail {
  to: string;
  name: string;
  /** The instance's base URL, for the Brief. */
  baseUrl: string;
  /** Who replies reach (SIGNUP_NOTIFY_EMAIL); without one, it points at the feedback icon. */
  replyTo?: string;
}

/** Pure-dependency core for the come-back nudge; app code uses `notifyComeBack`. */
export async function deliverComeBackEmail(
  { to, name, baseUrl, replyTo }: ComeBackEmail,
  deps: EmailDeps,
): Promise<void> {
  const first = name.trim().split(/\s+/)[0];
  await deliverEmail(
    {
      to,
      subject: "Anything get in the way?",
      text:
        `Hey ${first},\n\nFred again. You signed up for Sidetrack a week ago but haven't made a list yet.` +
        "\n\nTotally fine if it's not for you. But if something got in the way or didn't make sense, " +
        `I'd really like to know: ${replyTo ? "just reply to this" : "hit the feedback icon in the app"}.` +
        "\n\nIf you'd like to give it another go, start with one list for whatever's on your mind most: " +
        `${baseUrl}/brief` +
        "\n\nFred\n\n(This is the only one of these you'll get.)",
      ...(replyTo && { replyTo }),
      kind: "come-back",
      secret: null,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — come-back nudge for ${to}`,
      errorLabel: "come-back email",
    },
    deps,
  );
}

/** Sends the come-back nudge, best-effort: a failed send is logged and swallowed. */
export async function notifyComeBack(opts: { email: string; name: string }): Promise<void> {
  const env = getEnv();
  try {
    await deliverComeBackEmail(
      {
        to: opts.email,
        name: opts.name,
        baseUrl: (env.BETTER_AUTH_URL ?? "").replace(/\/$/, ""),
        replyTo: env.SIGNUP_NOTIFY_EMAIL,
      },
      liveDeps(),
    );
  } catch (err) {
    console.error("[email] come-back email failed:", err);
  }
}

/** A new account, for the operator's signup notice. */
export interface SignupNotice {
  to: string;
  name: string;
  email: string;
  username: string | null | undefined;
  /** Where this account falls in signup order: the instance's Nth user. */
  userNumber: number;
  /** The username of whoever's invite they joined through, if any. */
  invitedBy?: string | null;
  /** The instance's base URL, for links to people's rows on /admin. */
  baseUrl?: string;
}

/** Someone's username, with a link to their row on /admin when the base URL is known. */
function adminHandle(username: string, baseUrl: string | undefined): string {
  return baseUrl ? `@${username} (${baseUrl}/admin#@${username.toLowerCase()})` : `@${username}`;
}

/** Pure-dependency core for the signup notice; app code uses `notifySignup`. */
export async function deliverSignupNotificationEmail(
  { to, name, email, username, userNumber, invitedBy, baseUrl }: SignupNotice,
  deps: EmailDeps,
): Promise<void> {
  await deliverEmail(
    {
      to,
      subject: `Sidetrack signup #${userNumber}: ${name}`,
      text:
        `${name} just signed up to Sidetrack${invitedBy ? `, invited by @${invitedBy}` : ""}.` +
        `\n\nUser #${userNumber}` +
        `\nEmail: ${email}` +
        (username ? `\nUsername: ${adminHandle(username, baseUrl)}` : "") +
        (invitedBy ? `\nInvited by: ${adminHandle(invitedBy, baseUrl)}` : ""),
      // Replying to the notice writes to the new user, e.g. to welcome them.
      replyTo: email,
      kind: "signup-notice",
      secret: null,
      logLine: `[email] no SMTP_URL or RESEND_API_KEY set — new signup: ${email}`,
      errorLabel: "signup notification email",
    },
    deps,
  );
}

/**
 * Tells the operator (SIGNUP_NOTIFY_EMAIL) about a new account, best-effort
 * like `notifyInvite`: the account already exists, so a failed send is logged
 * and swallowed. Sends nothing when SIGNUP_NOTIFY_EMAIL is unset.
 */
export async function notifySignup(
  user: Omit<SignupNotice, "to" | "baseUrl">,
): Promise<void> {
  const { SIGNUP_NOTIFY_EMAIL: to, BETTER_AUTH_URL } = getEnv();
  if (!to) return;
  try {
    await deliverSignupNotificationEmail({ ...user, to, baseUrl: BETTER_AUTH_URL?.replace(/\/$/, "") }, liveDeps());
  } catch (err) {
    console.error("[signup] notification email failed:", err);
  }
}

// Drop any embedded credentials (smtp://user:pass@host) before a URL reaches
// a log line, keeping only scheme + host:port for diagnostics. Falls back to a
// generic label if the value somehow doesn't parse as a URL.
export function redactSmtpUrl(smtpUrl: string): string {
  try {
    const { protocol, host } = new URL(smtpUrl);
    return `${protocol}//${host}`;
  } catch {
    return "the configured SMTP server";
  }
}

// Memoized transport: nodemailer pools connections, so reusing one transport
// across sends avoids reconnecting to the catcher on every password reset.
let smtpTransport: { url: string; transport: Mail } | null =
  null;

async function sendViaSmtp(
  smtpUrl: string,
  message: OutboundEmail,
): Promise<void> {
  if (!smtpTransport || smtpTransport.url !== smtpUrl) {
    smtpTransport = { url: smtpUrl, transport: nodemailer.createTransport(smtpUrl) };
  }
  try {
    await smtpTransport.transport.sendMail(message);
  } catch (cause) {
    // The common case in dev: the catcher isn't running. Connection errors are
    // cryptic (ECONNREFUSED), so point straight at the fix — this surfaces in
    // the server log via the password-reset wiring.
    const code = (cause as { code?: string })?.code;
    if (code === "ECONNREFUSED" || code === "ESOCKET") {
      throw new Error(
        `Could not reach the SMTP mail catcher at ${redactSmtpUrl(smtpUrl)}. ` +
          "Is it running? Start it with `pnpm mailpit`.",
        { cause },
      );
    }
    throw cause;
  }
}

function liveDeps(): EmailDeps {
  const env = getEnv();
  return {
    env: {
      SMTP_URL: env.SMTP_URL,
      RESEND_API_KEY: env.RESEND_API_KEY,
      EMAIL_FROM: env.EMAIL_FROM,
    },
    fetchFn: fetch,
    log: console.log,
    sendSmtp: sendViaSmtp,
    record: (email) => recordSentEmail(getDb().db, email),
  };
}

export async function sendPasswordResetEmail(opts: {
  to: string;
  url: string;
}): Promise<void> {
  await deliverPasswordResetEmail(opts, liveDeps());
}

export async function sendInviteEmail(opts: InviteEmail): Promise<void> {
  await deliverInviteEmail(opts, liveDeps());
}

/**
 * Sends an invite to join, never throwing: a failure is logged, and the
 * inviter can send it again from where they see it waiting.
 */
export async function notifyJoinInvite(opts: JoinInviteEmail): Promise<void> {
  try {
    await deliverJoinInviteEmail(opts, liveDeps());
  } catch (err) {
    console.error("[invite] join invite email failed:", err);
  }
}

/**
 * Best-effort invite notification: sends the email but never throws — a
 * delivery failure is logged and swallowed, because the invitee's in-app
 * invite banner is the source of truth, not the email. Both the web action and
 * the MCP tool call this after the invite is already persisted.
 */
export async function notifyInvite(opts: InviteEmail): Promise<void> {
  try {
    await sendInviteEmail(opts);
  } catch (err) {
    console.error("[invite] email send failed:", err);
  }
}
