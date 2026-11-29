import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { users } from "./auth-schema";
import { dueComeBackNudges, sendComeBackNudges } from "./comeBack";
import { acceptInvite, inviteMember } from "./members";
import { createProject } from "./projects";
import { createTestDb, createTestUser } from "./test-helpers";

const DAY = 86_400_000;
// Noon in London (GMT in November), 7am in New York.
const NOW = Date.UTC(2026, 10, 25, 12);

function setup() {
  const { db } = createTestDb();
  const signedUp = (daysAgo: number, set: Partial<typeof users.$inferInsert> = {}) => {
    const id = createTestUser(db);
    db.update(users)
      .set({ createdAt: new Date(NOW - daysAgo * DAY), timeZone: "Europe/London", ...set })
      .where(eq(users.id, id))
      .run();
    return id;
  };
  const due = () => dueComeBackNudges(db, NOW).map((n) => n.id);
  return { db, signedUp, due };
}

describe("dueComeBackNudges", () => {
  it("nudges from a week after signing up, up to two days late", () => {
    const { signedUp, due } = setup();
    const six = signedUp(6.9);
    const seven = signedUp(7.1);
    const late = signedUp(8.9);
    const tooLate = signedUp(9.1);
    expect(due()).toEqual([seven, late]);
    expect(due()).not.toContain(six);
    expect(due()).not.toContain(tooLate);
  });

  it("skips anyone with a list, their own or one shared to edit", () => {
    const { db, signedUp, due } = setup();
    const owner = signedUp(7.5);
    createProject(db, owner, { name: "Home" }, "web");
    const invited = signedUp(7.5);
    const sharer = signedUp(30);
    const shared = createProject(db, sharer, { name: "Shared" }, "web");
    db.update(users).set({ username: "invited" }).where(eq(users.id, invited)).run();
    inviteMember(db, sharer, shared.id, "invited", "web");
    // A pending invite isn't a list yet.
    expect(due()).toEqual([invited]);
    acceptInvite(db, invited, shared.id, "web");
    expect(due()).toEqual([]);
  });

  it("waits for their daytime, and skips agents", () => {
    const { signedUp, due } = setup();
    const newYork = signedUp(7.5, { timeZone: "America/New_York" });
    const agent = signedUp(7.5, { isAgent: true });
    const noZone = signedUp(7.5, { timeZone: null });
    expect(due()).toEqual([noZone]);
    expect(due()).not.toContain(newYork);
    expect(due()).not.toContain(agent);
  });

  it("goes from 9am, and not from 6pm", () => {
    const { signedUp, due } = setup();
    // Noon in London is 9am in São Paulo and 6pm in Bangkok.
    const nine = signedUp(7.5, { timeZone: "America/Sao_Paulo" });
    signedUp(7.5, { timeZone: "Asia/Bangkok" });
    expect(due()).toEqual([nine]);
  });
});

describe("sendComeBackNudges", () => {
  it("sends each person one, ever", async () => {
    const { db, signedUp } = setup();
    const ada = signedUp(7.5, { name: "Ada Lovelace" });
    const sent: string[] = [];
    const send = async (n: { id: string }) => void sent.push(n.id);
    expect(await sendComeBackNudges(db, send, NOW)).toBe(1);
    expect(await sendComeBackNudges(db, send, NOW + 3_600_000)).toBe(0);
    expect(sent).toEqual([ada]);
  });

  it("doesn't send again after a failed send", async () => {
    const { db, signedUp } = setup();
    signedUp(7.5);
    const failing = async () => {
      throw new Error("SMTP down");
    };
    await expect(sendComeBackNudges(db, failing, NOW)).rejects.toThrow("SMTP down");
    expect(dueComeBackNudges(db, NOW)).toEqual([]);
  });
});
