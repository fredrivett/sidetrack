// The come-back nudge: one email, a week after signing up, to someone who
// hasn't made a list yet, asking what got in the way. Sent in their daytime,
// up to two days late, then never: once per person, ever. Only sidetrack.it
// sends it (instrumentation.ts), since it's Fred's letter.

import { and, eq, gte, lte } from "drizzle-orm";
import { getPostHog } from "../lib/posthog";
import { users } from "./auth-schema";
import type { Db } from "./db";
import { getGetStarted } from "./getStarted";
import { hourIn } from "./reminders";
import { meta } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;
export const NUDGE_AFTER_DAYS = 7;
/** How late it may still go, when their daytime or the server was missed. */
const LATE_BY_DAYS = 2;
/** Their local hours it goes in: 9am up to 6pm. */
const FROM_HOUR = 9;
const UNTIL_HOUR = 18;

export interface ComeBackNudge {
  id: string;
  email: string;
  name: string;
}

const sentKey = (userId: string) => `comeBack:${userId}`;

/**
 * Who's due the nudge at `now`: signed up 7 to 9 days ago, not an agent,
 * no list yet (one of their own or one shared with them to edit), not
 * nudged before, and in their daytime.
 */
export function dueComeBackNudges(db: Db, now = Date.now()): ComeBackNudge[] {
  return db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      timeZone: users.timeZone,
    })
    .from(users)
    .where(
      and(
        eq(users.isAgent, false),
        lte(users.createdAt, new Date(now - NUDGE_AFTER_DAYS * DAY_MS)),
        gte(users.createdAt, new Date(now - (NUDGE_AFTER_DAYS + LATE_BY_DAYS) * DAY_MS)),
      ),
    )
    .all()
    .filter((u) => {
      const hour = hourIn(now, u.timeZone ?? "UTC");
      return hour >= FROM_HOUR && hour < UNTIL_HOUR;
    })
    .filter((u) => !db.select().from(meta).where(eq(meta.key, sentKey(u.id))).get())
    .filter((u) => !getGetStarted(db, u.id).done.lists)
    .map(({ id, email, name }) => ({ id, email, name }));
}

/**
 * Send each due nudge, recording it first so nobody gets two, even if a
 * send fails or the server stops mid-way: one missed is better than one
 * too many. Returns how many it sent.
 */
export async function sendComeBackNudges(
  db: Db,
  send: (nudge: ComeBackNudge) => Promise<void>,
  now = Date.now(),
): Promise<number> {
  let sent = 0;
  for (const nudge of dueComeBackNudges(db, now)) {
    // audit-exempt: email bookkeeping, not a change anyone made.
    const { changes } = db
      .insert(meta)
      .values({ key: sentKey(nudge.id), value: String(now) })
      .onConflictDoNothing()
      .run();
    if (!changes) continue; // Another run claimed it first.
    sent++;
    await send(nudge);
  }
  return sent;
}

declare global {
  var __sidetrackComeBackTimer: NodeJS.Timeout | undefined;
}

/** Checks hourly for nudges due. Started once per process, at boot. */
export function scheduleComeBackNudges(db: Db, send: (nudge: ComeBackNudge) => Promise<void>): void {
  if (globalThis.__sidetrackComeBackTimer) return;
  const tick = () =>
    sendComeBackNudges(db, send).catch((err) => getPostHog()?.captureException(err));
  void tick();
  globalThis.__sidetrackComeBackTimer = setInterval(() => void tick(), 60 * 60 * 1000);
  globalThis.__sidetrackComeBackTimer.unref();
}
