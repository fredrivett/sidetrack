// A record of every email the server sends or tries to (lib/email.ts calls
// recordSentEmail from its one transport), shown on the admin page. Kept
// for good. Secret links never reach it: the sender takes them out first.

import { count, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "./db";
import { sentEmails } from "./schema";

export type SentEmail = typeof sentEmails.$inferSelect;

// audit-exempt: a record of email sent, not a change anyone made.
export function recordSentEmail(db: Db, email: Omit<SentEmail, "id" | "createdAt">, now = Date.now()): void {
  // Lowercase, as people's addresses are kept, so an invite typed in
  // capitals still finds its person.
  db.insert(sentEmails)
    .values({ ...email, to: email.to.toLowerCase(), id: nanoid(12), createdAt: now })
    .run();
}

/** The newest emails first, all of them or those to one address. */
export function listSentEmails(db: Db, { to, limit = 100 }: { to?: string; limit?: number } = {}): SentEmail[] {
  return db
    .select()
    .from(sentEmails)
    .where(to ? eq(sentEmails.to, to.toLowerCase()) : undefined)
    .orderBy(desc(sentEmails.createdAt), desc(sentEmails.id))
    .limit(limit)
    .all();
}

/** How many emails each address has been sent. */
export function sentEmailCounts(db: Db): Map<string, number> {
  return new Map(
    db
      .select({ to: sentEmails.to, n: count() })
      .from(sentEmails)
      .groupBy(sentEmails.to)
      .all()
      .map((r) => [r.to, r.n]),
  );
}
