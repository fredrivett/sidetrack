import { describe, expect, it } from "vitest";
import { listAudit } from "./audit";
import { addItem, deleteItem, getItem, listItems } from "./items";
import { createProject, deleteProject } from "./projects";
import { acceptInvite, inviteMember } from "./members";
import {
  addFromSource,
  addScreenshot,
  backfillSourceSizes,
  discardSource,
  getScreenshotDraft,
  getItemSource,
  getSource,
  getSourcePhoto,
  listPendingSources,
  proposeFromPhoto,
  receiveSourcePhoto,
  SCREENSHOT_DRAFT_TTL_MS,
  SCREENSHOT_MAX_BYTES,
} from "./sources";
import { createTestDb, createTestUser } from "./test-helpers";
import { toBoardItems } from "./boardItems";
import { sources } from "./schema";
import { eq } from "drizzle-orm";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
// 30 wide by 20 tall, so a swapped width and height shows.
const PNG = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAB4AAAAUAQMAAACgZR+HAAAAA1BMVEX/AAAZ4gk3AAAADElEQVQI12NgoD0AAABkAAFXRyNqAAAAAElFTkSuQmCC",
    "base64",
  ),
);
const mcp = { source: "mcp" as const, agent: { keyId: "k1", name: "Fred's Claude" } };

function setup() {
  const { db } = createTestDb();
  const fred = createTestUser(db, { username: "fred" });
  const home = createProject(db, fred, { name: "Home" }, "web");
  return { db, fred, home };
}

describe("adding a photo's lines", () => {
  it("adds the reviewed lines: a checklist under its line, ticks a match, skips the rest", () => {
    const { db, fred, home } = setup();
    const plan = addItem(db, fred, { projectId: home.id, title: "Change phone plan" }, "web");
    const fredLine = addItem(db, fred, { projectId: home.id, title: "Fred", parentId: plan.id }, "web");

    const { sourceId, uploadToken } = proposeFromPhoto(
      db,
      fred,
      {
        lines: [
          { title: "Tidy up flat", projectId: home.id, region: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 } },
          { title: "Lounge", projectId: home.id, parent: 0, done: true },
          { title: "Bedroom", projectId: home.id, parent: 0 },
          { title: "Fred", projectId: home.id, matchItemId: fredLine.id, done: true },
          { title: "Doodle", projectId: home.id },
          { title: "Slippers", projectId: home.id },
        ],
      },
      "Fred's Claude",
    );
    expect(() => addFromSource(db, fred, sourceId, [], mcp)).toThrow(/hasn't been uploaded/);
    expect(receiveSourcePhoto(db, uploadToken, JPEG)).toEqual({ ok: true, sourceId });
    expect(listPendingSources(db, fred).map((s) => s.id)).toEqual([sourceId]);

    const lines = getSource(db, fred, sourceId)?.lines ?? [];
    const result = addFromSource(
      db,
      fred,
      sourceId,
      lines.map((l) => ({
        id: l.id,
        add: l.title !== "Doodle",
        ...(l.title === "Slippers" ? { title: "Buy slippers" } : {}),
      })),
      mcp,
    );
    expect(result).toEqual({ added: 4, updated: 0, completed: 1, skipped: 1 });

    const items = listItems(db, fred, home.id, { includeCompleted: true });
    const tidy = items.find((i) => i.title === "Tidy up flat");
    if (!tidy) throw new Error("Tidy up flat wasn't added");
    const sub = items.filter((i) => i.parentId === tidy.id);
    expect(sub.map((i) => [i.title, i.completedAt !== null])).toEqual([
      ["Lounge", true],
      ["Bedroom", false],
    ]);
    // New items go to the top of the list, in the page's order.
    expect(items.filter((i) => i.parentId === null).map((i) => i.title)).toEqual([
      "Tidy up flat",
      "Buy slippers",
      "Change phone plan",
    ]);
    expect(items.some((i) => i.title === "Doodle")).toBe(false);
    expect(getItem(db, fred, fredLine.id)?.completedAt).not.toBeNull();
    // Only the existing two plus the four added.
    expect(items).toHaveLength(6);

    expect(getItemSource(db, fred, tidy.id)).toMatchObject({
      sourceId,
      region: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 },
    });
    expect(getItemSource(db, fred, fredLine.id)?.sourceId).toBe(sourceId);

    const audit = listAudit(db, fred, {});
    const describe = (id: string, action: string) =>
      audit.find((e) => e.entityId === id && e.action === action);
    expect(describe(tidy.id, "create")).toMatchObject({ source: "mcp", agentName: "Fred's Claude" });
    expect(describe(tidy.id, "create")?.detail).toMatch(/from a photo$/);
    expect(describe(fredLine.id, "complete")?.detail).toMatch(/from a photo$/);
    expect(describe(sourceId, "create")?.detail).toBe(
      "added 4 items and ticked off 1 from a photo of a page",
    );

    expect(listPendingSources(db, fred)).toEqual([]);
    expect(() => addFromSource(db, fred, sourceId, [], mcp)).toThrow(/already been added/);
  });

  it("changes a matched item only where the page or the review differs from it", () => {
    const { db, fred, home } = setup();
    const lorna = createTestUser(db, { username: "lorna" });
    const water = addItem(
      db,
      fred,
      { projectId: home.id, title: "Water plants", dueDate: "2026-11-25", labels: ["garden"] },
      "web",
    );
    const salt = addItem(db, fred, { projectId: home.id, title: "Refill salt", dueDate: "2026-11-30" }, "web");
    const { sourceId, uploadToken } = proposeFromPhoto(
      db,
      fred,
      {
        lines: [
          // Circled on the page: the agent brings it forward and labels it.
          { title: "Water plants", projectId: home.id, matchItemId: water.id, dueDate: "2026-11-21", labels: ["next"] },
          // Untouched on the page and in review.
          { title: "Refill salt", projectId: home.id, matchItemId: salt.id },
        ],
      },
      null,
    );
    receiveSourcePhoto(db, uploadToken, JPEG);
    const [waterLine, saltLine] = getSource(db, fred, sourceId)?.lines ?? [];
    expect(() =>
      addFromSource(db, fred, sourceId, [{ id: waterLine.id, add: true, assigneeIds: [lorna] }], "web"),
    ).toThrow();
    const result = addFromSource(
      db,
      fred,
      sourceId,
      [
        { id: waterLine.id, add: true, repeat: { every: 1, unit: "week" } },
        { id: saltLine.id, add: true },
      ],
      "web",
    );
    expect(result).toEqual({ added: 0, updated: 1, completed: 0, skipped: 0 });
    expect(getItem(db, fred, water.id)).toMatchObject({
      dueDate: "2026-11-21",
      labels: ["garden", "next"],
      repeatEvery: 1,
      repeatUnit: "week",
      completedAt: null,
    });
    expect(getItem(db, fred, salt.id)).toMatchObject({ dueDate: "2026-11-30", repeatEvery: null });
    const updates = listAudit(db, fred, {}).filter((e) => e.action === "update");
    expect(updates.map((e) => e.entityId)).toEqual([water.id]);
    expect(updates[0].detail).toMatch(/from a photo$/);
  });

  it("adds a sub-item to the list its parent line was moved to", () => {
    const { db, fred, home } = setup();
    const shopping = createProject(db, fred, { name: "Shopping" }, "web");
    const { sourceId, uploadToken } = proposeFromPhoto(
      db,
      fred,
      { lines: [{ title: "Coffee", projectId: home.id }, { title: "Beans", projectId: home.id, parent: 0 }] },
      null,
    );
    receiveSourcePhoto(db, uploadToken, JPEG);
    const [coffee, beans] = getSource(db, fred, sourceId)?.lines ?? [];
    addFromSource(
      db,
      fred,
      sourceId,
      [{ id: coffee.id, add: true, projectId: shopping.id }, { id: beans.id, add: true }],
      "web",
    );
    expect(listItems(db, fred, shopping.id).map((i) => i.title).sort()).toEqual(["Beans", "Coffee"]);
    expect(listItems(db, fred, home.id)).toEqual([]);
  });

  it("adds a sub-item on its own when its parent line is skipped", () => {
    const { db, fred, home } = setup();
    const { sourceId, uploadToken } = proposeFromPhoto(
      db,
      fred,
      { lines: [{ title: "Buy", projectId: home.id }, { title: "Slippers", projectId: home.id, parent: 0 }] },
      null,
    );
    receiveSourcePhoto(db, uploadToken, JPEG);
    const [buy, slippers] = getSource(db, fred, sourceId)?.lines ?? [];
    addFromSource(db, fred, sourceId, [{ id: buy.id, add: false }, { id: slippers.id, add: true }], "web");
    const items = listItems(db, fred, home.id);
    expect(items.map((i) => [i.title, i.parentId])).toEqual([["Slippers", null]]);
  });

  it("refuses lines that name a list or item the user can't change, adding nothing", () => {
    const { db, fred, home } = setup();
    const lorna = createTestUser(db, { username: "lorna" });
    const hers = createProject(db, lorna, { name: "Lorna's" }, "web");
    const propose = (lines: Parameters<typeof proposeFromPhoto>[2]["lines"]) => () =>
      proposeFromPhoto(db, fred, { lines }, null);
    expect(propose([{ title: "x", projectId: hers.id }])).toThrow(/line 0: list not found/);
    expect(propose([{ title: "a", projectId: home.id }, { title: "b", projectId: home.id, parent: 1 }])).toThrow(
      /line 1: parent must be the index of an earlier line/,
    );
    // Three levels of lines are fine; a fourth is refused.
    const chain = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ title: `l${i}`, projectId: home.id, ...(i ? { parent: i - 1 } : {}) }));
    expect(propose(chain(4))).toThrow(/line 3: checklists go 3 levels deep/);
    // Under an existing sub-item, a line is the third level, so one under it is a fourth.
    const tidy = addItem(db, fred, { projectId: home.id, title: "Tidy" }, "web");
    const kitchen = addItem(db, fred, { projectId: home.id, title: "Kitchen", parentId: tidy.id }, "web");
    expect(
      propose([{ title: "Sink", projectId: home.id, parentItemId: kitchen.id }, { title: "Taps", projectId: home.id, parent: 0 }]),
    ).toThrow(/line 1: checklists go 3 levels deep/);
    expect(propose([{ title: "a", projectId: home.id, region: { x: 0.9, y: 0, w: 0.5, h: 0.1 } }])).toThrow(
      /line 0: region/,
    );
    expect(
      propose([{ title: "a", projectId: home.id, region: { x: 0.1, y: 0, w: 0.5, h: 0.1, angle: 400 } }]),
    ).toThrow(/line 0: region angle/);
    expect(propose([{ title: "a", projectId: home.id, assigneeIds: [lorna] }])).toThrow(
      /line 0: can't assign/,
    );
    expect(
      propose([{ title: "a", projectId: home.id, repeat: { every: 0, unit: "day" } }]),
    ).toThrow(/line 0: invalid repeat/);
    expect(listPendingSources(db, fred)).toEqual([]);
    expect(getSource(db, lorna, "nope")).toBeNull();
  });

  it("takes the photo once, within the hour, and only as an image", () => {
    const { db, fred, home } = setup();
    const propose = () =>
      proposeFromPhoto(db, fred, { lines: [{ title: "a", projectId: home.id }] }, null);
    const late = propose();
    expect(receiveSourcePhoto(db, late.uploadToken, JPEG, late.expiresAt + 1)).toMatchObject({
      status: 410,
    });
    const { uploadToken, sourceId } = propose();
    expect(receiveSourcePhoto(db, uploadToken, new TextEncoder().encode("<html>"))).toMatchObject({
      status: 415,
    });
    expect(receiveSourcePhoto(db, uploadToken, JPEG)).toMatchObject({ ok: true });
    expect(receiveSourcePhoto(db, uploadToken, JPEG)).toMatchObject({ status: 404 });
    expect(getSource(db, fred, sourceId)?.hasPhoto).toBe(true);
  });
});

describe("a screenshot pasted into New item", () => {
  it("is kept with the item it's added with, once, and says so in its history", () => {
    const { db, fred, home } = setup();
    const shot = addScreenshot(db, fred, JPEG);
    const item = addItem(db, fred, { projectId: home.id, title: "Fix this", screenshotId: shot }, "web");
    expect(getItemSource(db, fred, item.id)).toMatchObject({ sourceId: shot, kind: "screenshot", region: null });
    expect(listAudit(db, fred, { itemId: item.id })[0]).toMatchObject({
      event: { type: "item.created", from: { sourceId: shot, kind: "screenshot" } },
    });
    // It's this item's now: not another's, and not a photo to review.
    expect(() => addItem(db, fred, { projectId: home.id, title: "Again", screenshotId: shot }, "web")).toThrow(
      /screenshot not found/,
    );
    expect(listPendingSources(db, fred)).toEqual([]);
    expect(getSource(db, fred, shot)).toBeNull();
  });

  it("is seen by its owner, then by whoever can see its item, and nobody else", () => {
    const { db, fred, home } = setup();
    const alice = createTestUser(db, { username: "alice" });
    const bob = createTestUser(db, { username: "bob" });
    inviteMember(db, fred, home.id, "alice", "web");
    acceptInvite(db, alice, home.id, "web");
    const shot = addScreenshot(db, fred, JPEG);
    // A draft: only Fred's, and nobody else can add an item with it.
    expect(getSourcePhoto(db, fred, shot)).not.toBeNull();
    expect(getSourcePhoto(db, alice, shot)).toBeNull();
    expect(() => addItem(db, alice, { projectId: home.id, title: "Mine", screenshotId: shot }, "web")).toThrow(
      /screenshot not found/,
    );
    const item = addItem(db, fred, { projectId: home.id, title: "Fix this", screenshotId: shot }, "web");
    expect(getSourcePhoto(db, alice, shot)?.contentType).toBe("image/jpeg");
    expect(getItemSource(db, alice, item.id)?.sourceId).toBe(shot);
    expect(getSourcePhoto(db, bob, shot)).toBeNull();
    expect(getItemSource(db, bob, item.id)).toBeNull();
  });

  it("is on its item on the board, with its size, for everyone who sees the item", () => {
    const { db, fred, home } = setup();
    const alice = createTestUser(db, { username: "alice" });
    inviteMember(db, fred, home.id, "alice", "web");
    acceptInvite(db, alice, home.id, "web");
    const item = addItem(db, fred, { projectId: home.id, title: "Fix this", screenshotId: addScreenshot(db, fred, PNG) }, "web");
    const other = addItem(db, fred, { projectId: home.id, title: "Plain" }, "web");
    for (const viewer of [fred, alice]) {
      const [withShot, plain] = toBoardItems(db, viewer, [item, other]);
      expect(withShot.source).toMatchObject({ kind: "screenshot", width: 30, height: 20 });
      expect(plain.source).toBeNull();
    }
  });

  it("shows a photo's item its photo on the board for its owner only, while a list-mate sees the item", () => {
    const { db, fred, home } = setup();
    const alice = createTestUser(db, { username: "alice" });
    inviteMember(db, fred, home.id, "alice", "web");
    acceptInvite(db, alice, home.id, "web");
    const { sourceId, uploadToken } = proposeFromPhoto(
      db,
      fred,
      { lines: [{ title: "Buy milk", projectId: home.id, region: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 } }] },
      "Claude",
    );
    receiveSourcePhoto(db, uploadToken, PNG);
    const [line] = getSource(db, fred, sourceId)?.lines ?? [];
    addFromSource(db, fred, sourceId, [{ id: line.id, add: true }], "web");
    const item = listItems(db, fred, home.id).find((i) => i.title === "Buy milk");
    if (!item) throw new Error("Buy milk wasn't added");
    expect(toBoardItems(db, fred, [item])[0].source).toMatchObject({ sourceId, kind: "photo", width: 30, height: 20 });
    expect(toBoardItems(db, alice, [item])[0].source).toBeNull();
  });

  it("gets its size on boot when it was kept before sizes were", () => {
    const { db, fred } = setup();
    const shot = addScreenshot(db, fred, PNG);
    db.update(sources).set({ width: null, height: null }).where(eq(sources.id, shot)).run();
    backfillSourceSizes(db);
    expect(db.select({ w: sources.width, h: sources.height }).from(sources).get()).toEqual({ w: 30, h: 20 });
  });

  it("takes only a small image, and clears out week-old ones never added", () => {
    const { db, fred, home } = setup();
    expect(() => addScreenshot(db, fred, new TextEncoder().encode("<html>"))).toThrow(/not a JPEG/);
    const big = new Uint8Array(SCREENSHOT_MAX_BYTES + 1);
    big.set(JPEG);
    expect(() => addScreenshot(db, fred, big)).toThrow(/too large/);
    const unused = addScreenshot(db, fred, JPEG);
    const used = addScreenshot(db, fred, JPEG);
    addItem(db, fred, { projectId: home.id, title: "Fix this", screenshotId: used }, "web");
    // A week on, the next upload clears out the one never added.
    addScreenshot(db, fred, JPEG, Date.now() + SCREENSHOT_DRAFT_TTL_MS + 1);
    expect(getSourcePhoto(db, fred, unused)).toBeNull();
    expect(getSourcePhoto(db, fred, used)).not.toBeNull();
  });
});

describe("a screenshot's lifetime", () => {
  it("can't be added once stale, and goes with its item", () => {
    const { db, fred, home } = setup();
    const stale = addScreenshot(db, fred, JPEG, Date.now() - SCREENSHOT_DRAFT_TTL_MS - 1);
    expect(getScreenshotDraft(db, fred, stale)).toBeNull();
    expect(() => addItem(db, fred, { projectId: home.id, title: "Late", screenshotId: stale }, "web")).toThrow(
      /screenshot not found/,
    );
    const shot = addScreenshot(db, fred, JPEG);
    expect(getScreenshotDraft(db, fred, shot)).not.toBeNull();
    // A photo isn't one, nor can discard_photo take a screenshot.
    expect(discardSource(db, fred, shot)).toBe(false);
    const item = addItem(db, fred, { projectId: home.id, title: "Fix this", screenshotId: shot }, "web");
    deleteItem(db, fred, item.id, "web");
    expect(getSourcePhoto(db, fred, shot)).toBeNull();
    // And with its list.
    const other = addScreenshot(db, fred, JPEG);
    addItem(db, fred, { projectId: home.id, title: "Again", screenshotId: other }, "web");
    deleteProject(db, fred, home.id, "web");
    expect(getSourcePhoto(db, fred, other)).toBeNull();
  });
});
