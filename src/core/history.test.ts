import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { historyCounts, historyDay, historyWeeks } from "./history";
import { addItem } from "./items";
import { createProject, updateProject } from "./projects";
import { users } from "./auth-schema";
import { items } from "./schema";
import { createTestDb, createTestUser } from "./test-helpers";

function setup() {
  const { db } = createTestDb();
  const me = createTestUser(db);
  const other = createTestUser(db);
  const home = createProject(db, me, { name: "Home" }, "web");
  const old = createProject(db, me, { name: "Old" }, "web");
  const theirs = createProject(db, other, { name: "Theirs" }, "web");
  // An item at the times given, written straight in: core stamps "now".
  const at = (projectId: string, title: string, createdAt: number, completedAt: number | null = null, parentId?: string) => {
    const item = addItem(db, projectId === theirs.id ? other : me, { projectId, title, parentId }, "web");
    db.update(items).set({ createdAt, completedAt }).where(eq(items.id, item.id)).run();
    return item;
  };
  return { db, me, home, old, theirs, at };
}

describe("history", () => {
  it("counts only the viewer's lists that aren't archived", () => {
    const { db, me, home, old, theirs, at } = setup();
    at(home.id, "Bins", 105, 115);
    at(old.id, "Archived away", 105, 115);
    at(theirs.id, "Someone else's", 105, 115);
    updateProject(db, me, old.id, { status: "archived" }, "web");
    expect(historyCounts(db, me, [100, 110, 120])).toEqual({ done: [0, 1], added: [1, 0], open: [1, 0] });
  });

  it("reads a day's finished and added items, with the items above them from other days", () => {
    const { db, me, home, at } = setup();
    const trip = at(home.id, "Trip", 50);
    at(home.id, "Book trains", 60, 112, trip.id);
    // A third-level item brings both items above it, neither from that day.
    const cards = at(home.id, "Cards", 50);
    const fred = at(home.id, "Fred's cards", 50, null, cards.id);
    at(home.id, "Card for Mum", 60, 114, fred.id);
    at(home.id, "Water plants", 111);
    at(home.id, "Before", 50, 105);
    at(home.id, "After", 125);
    expect(historyDay(db, me, { start: 110, end: 120 }).map((i) => i.title).sort()).toEqual([
      "Book trains",
      "Card for Mum",
      "Cards",
      "Fred's cards",
      "Trip",
      "Water plants",
    ]);
  });

  it("shows the whole period, picking from the user's first day", () => {
    const { db, me, home, at } = setup();
    const now = Date.UTC(2026, 11, 6, 12);
    const daysAgo = (n: number) => now - n * 86_400_000;
    db.update(users).set({ createdAt: new Date(daysAgo(10)) }).where(eq(users.id, me)).run();
    const read = (weeks: number) => historyWeeks(db, me, weeks, { now });
    expect(read(26).days).toHaveLength(182);
    expect(read(26).days.at(-1)).toBe("2026-12-06");
    // Signed up ten days ago: the last 11 days, today included.
    expect(read(26).from).toBe(171);
    // An item from before then, as in a list shared with them, goes back further.
    at(home.id, "Taxes", daysAgo(59));
    expect(read(26).from).toBe(122);
    // Never before the period's first day.
    expect(read(4).from).toBe(0);
    expect(read(4).first).toBe("2026-10-08");
    // Ending earlier, to look back: the weeks up to then, never past today or before the first day.
    const back = historyWeeks(db, me, 4, { now, end: "2026-10-20" });
    expect([back.days[0], back.days.at(-1), back.from]).toEqual(["2026-09-23", "2026-10-20", 15]);
    expect(historyWeeks(db, me, 4, { now, end: "2027-01-01" }).days.at(-1)).toBe("2026-12-06");
    expect(historyWeeks(db, me, 4, { now, end: "2026-01-01" }).days.at(-1)).toBe("2026-10-08");
  });
});
