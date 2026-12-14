import { describe, expect, it } from "vitest";
import { nestTargetsFor, projectDrop, type TreeRow } from "./itemTree";

// Rows as shown: "A" with sub-items a1 and a2, then B, and C with a collapsed
// checklist.
const task = (id: string, extra: Partial<TreeRow> = {}): TreeRow => ({
  id,
  depth: 0,
  parentId: null,
  levels: 1,
  ...extra,
});
const sub = (id: string, parentId: string, extra: Partial<TreeRow> = {}) =>
  task(id, { depth: 1, parentId, ...extra });
const rows: TreeRow[] = [
  task("A", { levels: 2 }),
  sub("a1", "A"),
  sub("a2", "A"),
  task("B"),
  task("C", { levels: 2, collapsed: true }),
];
const drop = (active: string, over: string, dx: number, list = rows) => {
  const p = projectDrop(list, active, over, dx);
  return p && { parentId: p.parentId, position: p.position };
};

describe("projectDrop", () => {
  it("nests a task sideways into the checklist above, after its last sub-item", () => {
    expect(drop("B", "B", 1)).toEqual({ parentId: "A", position: "after:a2" });
    // Without the sideways move it stays at the top level, where it was.
    expect(drop("B", "B", 0)).toEqual({ parentId: null, position: "after:A" });
    // Two indents in, it goes under the sub-item above.
    expect(drop("B", "B", 2)).toEqual({ parentId: "a2", position: "top" });
  });

  it("nests between two sub-items without a sideways move", () => {
    // Dropped over a2 from below: it lands between a1 and a2.
    expect(drop("B", "a2", 0)).toEqual({ parentId: "A", position: "after:a1" });
    // A task with sub-items lands there too, taking them a level down.
    expect(drop("C", "a2", 0)).toEqual({ parentId: "A", position: "after:a1" });
  });

  it("moves a last sub-item out sideways, to straight after its parent", () => {
    expect(drop("a2", "a2", -1)).toEqual({ parentId: null, position: "after:A" });
    // A middle one is inside the checklist, so it stays nested.
    expect(drop("a1", "a1", -1)).toEqual({ parentId: "A", position: "top" });
  });

  it("nests a task with sub-items only as deep as leaves room for them", () => {
    expect(drop("C", "C", 1)).toEqual({ parentId: "B", position: "top" });
    // Under a sub-item would make a fourth level, so it stops one in.
    expect(drop("C", "C", 2)).toEqual({ parentId: "B", position: "top" });
    // Three levels of its own: it stays at the top level.
    const deep = [...rows, task("D", { levels: 3 })];
    expect(drop("D", "D", 2, deep)).toEqual({ parentId: null, position: "after:C" });
  });

  it("refuses a spot inside a checklist too deep for the row", () => {
    // Between two third-level steps, a row with its own sub-item can't fit.
    const deep: TreeRow[] = [
      task("A", { levels: 3 }),
      sub("a1", "A", { levels: 2 }),
      task("g1", { depth: 2, parentId: "a1" }),
      task("g2", { depth: 2, parentId: "a1" }),
      task("B", { levels: 2 }),
    ];
    // B's sub-item moves with it, so it isn't among the rows.
    expect(drop("B", "g2", 0, deep)).toBeNull();
    // A plain row fits, as a third-level step.
    expect(drop("b1", "g2", 0, [...deep, sub("b1", "B")])).toEqual({ parentId: "a1", position: "after:g1" });
    // Out of a third-level checklist one indent at a time.
    expect(drop("g2", "g2", -1, deep)).toEqual({ parentId: "A", position: "after:a1" });
  });

  it("moves a sub-item into another checklist, at the end of a collapsed one", () => {
    expect(drop("a1", "C", 1)).toEqual({ parentId: "C", position: "end" });
    // Dragged up to the top of the list, it leaves the checklist.
    expect(drop("a1", "A", 0)).toEqual({ parentId: null, position: "top" });
  });
});

describe("nestTargetsFor", () => {
  const item = (id: string, parentId: string | null = null, completedAt: number | null = null) => ({
    id,
    parentId,
    projectId: "L",
    completedAt,
  });

  it("offers open items with room for the item and everything under it", () => {
    const items = [
      item("A"),
      item("a1", "A"),
      item("g", "a1"),
      item("B"),
      item("b1", "B"),
      item("Done", null, 1),
      { ...item("Other"), projectId: "M" },
    ];
    const ids = (id: string) => {
      const it = items.find((i) => i.id === id);
      return it ? nestTargetsFor(items, it).map((t) => t.id) : [];
    };
    // A plain item fits under anything open but a third-level one.
    expect(ids("b1")).toEqual(["A", "a1"]);
    // B has a sub-item, so only a top-level item leaves room for both.
    expect(ids("B")).toEqual(["A"]);
    // A already takes three levels: it fits nowhere.
    expect(ids("A")).toEqual([]);
    // Never under itself, what's under it, or where it already is.
    expect(ids("g")).toEqual(["A", "B", "b1"]);
  });
});
