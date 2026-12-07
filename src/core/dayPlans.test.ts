import { describe, expect, it } from "vitest";
import { getDayPlan, setDayPart } from "./dayPlans";
import { addItem } from "./items";
import { acceptInvite, inviteMember, removeMember } from "./members";
import { createProject } from "./projects";
import { createTestDb, createTestUser } from "./test-helpers";

describe("day plans", () => {
  it("keeps a part for its day only, except a repeating item's, which comes round with it", () => {
    const { db } = createTestDb();
    const lorna = createTestUser(db);
    const projectId = createProject(db, lorna, { name: "Life" }, "web").id;
    const jas = addItem(db, lorna, { projectId, title: "Move jasmine" }, "web");
    const din = addItem(db, lorna, { projectId, title: "Prep dinner", repeat: { every: 1, unit: "day" } }, "web");

    setDayPart(db, lorna, "2026-12-04", jas.id, "afternoon");
    setDayPart(db, lorna, "2026-12-04", din.id, "evening");
    expect(getDayPlan(db, lorna, "2026-12-04")).toEqual({ [jas.id]: "afternoon", [din.id]: "evening" });
    // The next day, only the repeating item keeps its part.
    expect(getDayPlan(db, lorna, "2026-12-05")).toEqual({ [din.id]: "evening" });

    // Put somewhere else for a day, that's where it is from then on.
    setDayPart(db, lorna, "2026-12-05", din.id, "afternoon");
    expect(getDayPlan(db, lorna, "2026-12-06")).toEqual({ [din.id]: "afternoon" });
    // Back to whichever part it is: it forgets the part it kept.
    expect(setDayPart(db, lorna, "2026-12-06", din.id, null)).toEqual({});
    expect(getDayPlan(db, lorna, "2026-12-07")).toEqual({});
  });

  it("is each person's own, and only for items they can see", () => {
    const { db } = createTestDb();
    const lorna = createTestUser(db);
    const fred = createTestUser(db, { email: "fred@example.com" });
    const projectId = createProject(db, lorna, { name: "Life" }, "web").id;
    const jas = addItem(db, lorna, { projectId, title: "Move jasmine" }, "web");
    setDayPart(db, lorna, "2026-12-04", jas.id, "morning");
    expect(() => setDayPart(db, fred, "2026-12-04", jas.id, "evening")).toThrow(/item not found/);
    // Shared with him, he plans it for his own evening; hers stays the morning.
    inviteMember(db, lorna, projectId, "fred@example.com", "web");
    acceptInvite(db, fred, projectId, "web");
    expect(getDayPlan(db, fred, "2026-12-04")).toEqual({});
    expect(setDayPart(db, fred, "2026-12-04", jas.id, "evening")).toEqual({ [jas.id]: "evening" });
    expect(getDayPlan(db, lorna, "2026-12-04")).toEqual({ [jas.id]: "morning" });
    // Taken off the list, his plan for it goes from what he sees.
    removeMember(db, lorna, projectId, fred, "web");
    expect(getDayPlan(db, fred, "2026-12-04")).toEqual({});
  });
});
