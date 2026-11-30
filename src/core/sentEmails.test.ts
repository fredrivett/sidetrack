import { describe, expect, it } from "vitest";
import { listSentEmails, recordSentEmail, sentEmailCounts } from "./sentEmails";
import { createTestDb } from "./test-helpers";

const email = (to: string, subject: string) =>
  ({ kind: "welcome", to, subject, text: "Hi", status: "sent", error: null }) as const;

describe("sent emails", () => {
  it("lists the newest first, everyone's or one address's whatever its case", () => {
    const { db } = createTestDb();
    recordSentEmail(db, email("Bob@Example.com", "first to Bob"), 1_000);
    recordSentEmail(db, email("ada@example.com", "to Ada"), 2_000);
    recordSentEmail(db, email("bob@example.com", "second to Bob"), 3_000);
    expect(listSentEmails(db).map((e) => e.subject)).toEqual(["second to Bob", "to Ada", "first to Bob"]);
    expect(listSentEmails(db, { to: "BOB@example.com" }).map((e) => e.subject)).toEqual([
      "second to Bob",
      "first to Bob",
    ]);
    expect(listSentEmails(db, { limit: 1 })).toHaveLength(1);
    expect(sentEmailCounts(db)).toEqual(
      new Map([
        ["bob@example.com", 2],
        ["ada@example.com", 1],
      ]),
    );
  });
});
