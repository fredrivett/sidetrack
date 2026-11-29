// A request to start or stop an agent, sent to the delivery URL saved on it
// (Settings → Agents). Signed with the agent's secret, so the receiver,
// such as the Amp dispatcher plugin, can trust that it came from Sidetrack:
//
//   X-Sidetrack-Timestamp: <unix seconds>
//   X-Sidetrack-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<body>">
//
// The receiver should refuse a signature that doesn't match, or a timestamp
// more than five minutes old, and use Idempotency-Key to drop repeats.

import { createHmac, timingSafeEqual } from "node:crypto";
import { safeFetch } from "./safeFetch";

export type AgentRequestBody =
  | {
      type: "start";
      sessionId: string;
      itemId: string;
      /** The item's ref, such as "SDT-54". */
      ref: string;
      /** The list's GitHub repository, "owner/repo". */
      repository: string;
    }
  | { type: "stop"; sessionId: string; itemId: string; ref: string }
  /** Sent by Send test in Settings → Agents, to check the agent is reached. */
  | { type: "test"; agent: string };

export type AgentRequest = {
  /** The agent it's for, whose last delivery it updates. */
  agentId: string;
  url: string;
  secret: string;
  idempotencyKey: string;
  body: AgentRequestBody;
};

/** The X-Sidetrack-Signature value for a body sent at `timestamp` (seconds). */
export function signAgentRequest(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** Why a request didn't go through: the status it answered, or null when it couldn't be reached. */
export class AgentRequestError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

/**
 * POST the request, resolving with the status once the webhook answers 2xx
 * and rejecting with an AgentRequestError otherwise (any other status, a
 * private address, a network error, or after 5 seconds). Redirects aren't
 * followed. The error never quotes the URL, which is a credential.
 */
export async function sendAgentRequest(
  request: AgentRequest,
  opts: { allowAddress?: (address: string) => boolean } = {},
): Promise<number> {
  const body = JSON.stringify(request.body);
  const timestamp = Math.floor(Date.now() / 1000);
  let status: number;
  try {
    ({ status } = await safeFetch(request.url, {
      maxBytes: 4096,
      allowAddress: opts.allowAddress,
      post: {
        body,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": request.idempotencyKey,
          "X-Sidetrack-Timestamp": String(timestamp),
          "X-Sidetrack-Signature": signAgentRequest(request.secret, timestamp, body),
        },
      },
    }));
  } catch {
    throw new AgentRequestError("couldn't reach the agent's webhook", null);
  }
  if (status < 200 || status >= 300) {
    throw new AgentRequestError(`the agent's webhook answered ${status}`, status);
  }
  return status;
}

/** How old a signed request may be when it's received. */
export const MAX_REQUEST_AGE_SECONDS = 5 * 60;

// The shapes Sidetrack sends: a ref is a list prefix (2–5 characters, an
// uppercase letter then letters, or digits for a deduplicated one such as
// ENG2, see dedupePrefix) and an item number, a repository GitHub's owner/repo (normalizeRepository),
// and ids are nanoids.
const REF = /^(?=[A-Z0-9]{2,5}-)[A-Z]+[0-9]*-[1-9][0-9]{0,8}$/;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The receiving side: check a request's signature and age, then its fields,
 * and return it, or why it was refused. `receivedAt` is when the request
 * arrived, so a receiver that redelivers it later still judges it fresh.
 * Nothing in a refused request is trusted, and the reason never quotes it.
 * The Amp dispatcher plugin (.amp/plugins/sidetrack-dispatch.ts) uses this.
 */
export function readAgentRequest(
  body: Uint8Array,
  headers: Readonly<Record<string, string | undefined>>,
  secret: string,
  receivedAt: Date,
): AgentRequestBody | { refused: string } {
  const timestamp = Number(headers["x-sidetrack-timestamp"]);
  if (!Number.isInteger(timestamp)) return { refused: "no timestamp" };
  const raw = Buffer.from(body).toString("utf8");
  const expected = Buffer.from(signAgentRequest(secret, timestamp, raw));
  const given = Buffer.from(headers["x-sidetrack-signature"] ?? "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { refused: "bad signature" };
  }
  const age = receivedAt.getTime() / 1000 - timestamp;
  // Written to fail closed: a NaN age (an invalid receivedAt) is refused too.
  if (!(Math.abs(age) <= MAX_REQUEST_AGE_SECONDS)) return { refused: "stale timestamp" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { refused: "body isn't JSON" };
  }
  const r = (parsed ?? {}) as Record<string, unknown>;
  if (r.type === "test") {
    // Its agent's full handle, as Sidetrack names it: owner/handle.
    if (typeof r.agent !== "string" || !/^[a-z0-9_.]{1,30}\/[a-z0-9_.]{1,30}$/i.test(r.agent)) {
      return { refused: "bad agent" };
    }
    return { type: "test", agent: r.agent };
  }
  const { sessionId, itemId, ref } = r;
  if (typeof sessionId !== "string" || !ID.test(sessionId)) return { refused: "bad sessionId" };
  if (typeof itemId !== "string" || !ID.test(itemId)) return { refused: "bad itemId" };
  if (typeof ref !== "string" || !REF.test(ref)) return { refused: "bad ref" };
  if (r.type === "stop") return { type: "stop", sessionId, itemId, ref };
  if (r.type !== "start") return { refused: "unknown type" };
  if (typeof r.repository !== "string" || !REPOSITORY.test(r.repository)) {
    return { refused: "bad repository" };
  }
  return { type: "start", sessionId, itemId, ref, repository: r.repository };
}
