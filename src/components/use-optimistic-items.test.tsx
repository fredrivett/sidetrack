// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import {
  completeItemAction,
  deleteItemAction,
  setItemParentAction,
  uncompleteItemAction,
} from "@/app/actions";
import type { BoardItem } from "@/core/boardItems";
import { nestItems } from "@/lib/itemTree";
import type { BoardAgentSession } from "@/core/agentSessions";
import { applyItemChange, type ItemChanges, useOptimisticItems, useSavedItems } from "./use-optimistic-items";

vi.mock("@/app/actions", () => ({
  completeItemAction: vi.fn(),
  uncompleteItemAction: vi.fn(),
  deleteItemAction: vi.fn(),
  setItemParentAction: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const base: BoardItem = {
  id: "",
  projectId: "p1",
  title: "",
  description: null,
  labels: [],
  assigneeIds: [],
  createdBy: null,
  parentId: null,
  collapsed: false,
  dueDate: null,
  dueFrom: null,
  repeatEvery: null,
  repeatUnit: null,
  repeatOn: null,
  repeatDay: null,
  smartRule: null,
  smartLead: null,
  somedayAt: null,
  cancelled: false,
  cancelReason: null,
  replacedById: null,
  position: "a0",
  number: 1,
  completedAt: null,
  createdAt: 0,
  prLinks: [],
  commentCount: 0,
  agentSessions: [],
  followed: false,
  source: null,
  attachments: [],
};
const parent = { ...base, id: "parent", title: "Parent" };
const open = { ...base, id: "open", title: "Open child", parentId: "parent" };
const other = { ...base, id: "other", title: "Other" };

/** These tests' actions return nothing to merge. */
const ignoreSaved = () => {};

/** Lists each item with whether it shows as done; clicking one toggles it. */
function Board({ items }: { items: BoardItem[] }) {
  const [byProject, { setCompleted, answer }, asking] = useOptimisticItems({ p1: items }, ignoreSaved);
  return (
    <>
      {asking && (
        <p>
          {asking.open} open under {asking.item.title}
          <button type="button" onClick={() => answer?.("close")}>All</button>
          <button type="button" onClick={() => answer?.("leave")}>Just it</button>
          <button type="button" onClick={() => answer?.(null)}>Never mind</button>
        </p>
      )}
      {byProject.p1.map((i) => (
        <button
          key={i.id}
          type="button"
          onClick={() => setCompleted(i, i.completedAt === null)}
        >
          {i.title}: {i.completedAt === null ? "open" : "done"}
        </button>
      ))}
    </>
  );
}

/** A save that stays in flight until the test settles it. */
function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<never>((res, rej) => {
    resolve = res as () => void;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useOptimisticItems: ticks", () => {
  it("asks before ticking a parent with open sub-items, then shows them ticked before the save lands", async () => {
    const save = deferred();
    vi.mocked(completeItemAction).mockReturnValue(save.promise);
    render(<Board items={[parent, open, other]} />);

    fireEvent.click(screen.getByText("Parent: open"));
    // Nothing changes until it's answered, and nothing if it's waved off.
    screen.getByText("1 open under Parent");
    screen.getByText("Parent: open");
    fireEvent.click(screen.getByText("Never mind"));
    expect(screen.queryByText("1 open under Parent")).toBeNull();
    screen.getByText("Parent: open");
    expect(completeItemAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Parent: open"));
    fireEvent.click(screen.getByText("All"));

    expect(completeItemAction).toHaveBeenCalledWith("parent", "close");
    screen.getByText("Parent: done");
    screen.getByText("Open child: done");
    screen.getByText("Other: open");
    // React holds every optimistic update until all pending saves settle.
    await act(async () => save.resolve());
  });

  it("ticks just the parent when asked, leaving what's under it open", async () => {
    const save = deferred();
    vi.mocked(completeItemAction).mockReturnValue(save.promise);
    const grandchild = { ...base, id: "g", title: "Grandchild", parentId: "open" };
    render(<Board items={[parent, open, grandchild]} />);

    fireEvent.click(screen.getByText("Parent: open"));
    screen.getByText("2 open under Parent");
    fireEvent.click(screen.getByText("Just it"));

    expect(completeItemAction).toHaveBeenCalledWith("parent", "leave");
    screen.getByText("Parent: done");
    screen.getByText("Open child: open");
    screen.getByText("Grandchild: open");
    await act(async () => save.resolve());
  });

  it("asks the same question for another way of finishing it, such as done on a past day", async () => {
    const { result } = renderHook(() => useOptimisticItems({ p1: [parent, open, other] }, ignoreSaved));
    // Nothing open under it: no question.
    await expect(result.current[1].askSubItems(other)).resolves.toBe("close");
    let answered: Promise<unknown> = Promise.resolve();
    act(() => {
      answered = result.current[1].askSubItems(parent);
    });
    expect(result.current[2]).toMatchObject({ item: parent, open: 1 });
    act(() => result.current[1].answer?.("leave"));
    await expect(answered).resolves.toBe("leave");
    expect(result.current[2]).toBeNull();
    // Waved off, it says so, and nothing was ticked.
    act(() => {
      answered = result.current[1].askSubItems(parent);
    });
    act(() => result.current[1].answer?.(null));
    await expect(answered).resolves.toBeNull();
    expect(completeItemAction).not.toHaveBeenCalled();
  });

  it("completes up the tree once nothing under each item is open, as the server does", async () => {
    const save = deferred();
    vi.mocked(completeItemAction).mockReturnValue(save.promise);
    const grandchild = { ...base, id: "g", title: "Grandchild", parentId: "open" };
    const sibling = { ...open, id: "sib", title: "Sibling", completedAt: 1 };
    render(<Board items={[parent, open, grandchild, sibling]} />);

    // The last open line at the bottom: its parent, then the top, finish with it.
    fireEvent.click(screen.getByText("Grandchild: open"));
    screen.getByText("Open child: done");
    screen.getByText("Parent: done");
    await act(async () => save.resolve());
  });

  it("unticks on a second tap made before the first save lands", async () => {
    const complete = deferred();
    const reopen = deferred();
    vi.mocked(completeItemAction).mockReturnValue(complete.promise);
    vi.mocked(uncompleteItemAction).mockReturnValue(reopen.promise);
    render(<Board items={[other]} />);

    fireEvent.click(screen.getByText("Other: open"));
    fireEvent.click(screen.getByText("Other: done"));

    expect(completeItemAction).toHaveBeenCalledTimes(1);
    expect(completeItemAction).toHaveBeenCalledWith("other", "close");
    expect(uncompleteItemAction).toHaveBeenCalledTimes(1);
    expect(uncompleteItemAction).toHaveBeenCalledWith("other");
    screen.getByText("Other: open");
    await act(async () => {
      complete.resolve();
      reopen.resolve();
    });
  });

  it("reopens a finished parent with its sub-item, as the server does", async () => {
    const save = deferred();
    vi.mocked(uncompleteItemAction).mockReturnValue(save.promise);
    render(
      <Board
        items={[
          { ...parent, completedAt: 1 },
          { ...open, completedAt: 1 },
        ]}
      />,
    );

    fireEvent.click(screen.getByText("Open child: done"));

    screen.getByText("Open child: open");
    screen.getByText("Parent: open");
    await act(async () => save.resolve());
  });

  it("completes the parent with its last open sub-item, as the server does", async () => {
    const first = deferred();
    const last = deferred();
    vi.mocked(completeItemAction)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(last.promise);
    const second = { ...open, id: "second", title: "Second child" };
    render(<Board items={[parent, open, second, other]} />);

    fireEvent.click(screen.getByText("Open child: open"));
    screen.getByText("Parent: open");
    fireEvent.click(screen.getByText("Second child: open"));
    screen.getByText("Parent: done");
    screen.getByText("Other: open");
    // The server completes the parent itself; the client saves only the ticks.
    expect(vi.mocked(completeItemAction).mock.calls).toEqual([["open", "close"], ["second", "close"]]);
    await act(async () => {
      first.resolve();
      last.resolve();
    });
  });

  it("undoes the tick and says so when the save fails", async () => {
    const save = deferred();
    vi.mocked(completeItemAction).mockReturnValue(save.promise);
    render(<Board items={[other]} />);

    fireEvent.click(screen.getByText("Other: open"));
    screen.getByText("Other: done");

    await act(async () => save.reject(new Error("Failed to fetch")));

    screen.getByText("Other: open");
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't complete “Other”. Please try again.",
    );
  });
});

/**
 * The list as the board shows it: top-level items, each sub-item indented,
 * finished ones ticked.
 */
function Tree({ items, onChanges }: { items: BoardItem[]; onChanges: (c: ItemChanges) => void }) {
  const [byProject, c] = useOptimisticItems({ p1: items }, ignoreSaved);
  useEffect(() => onChanges(c), [c, onChanges]);
  const label = (i: BoardItem) => `${i.title}${i.completedAt === null ? "" : " ✓"}`;
  return (
    <ol>
      {nestItems(byProject.p1).flatMap((g) => [
        <li key={g.id}>{label(g)}</li>,
        ...g.children.map((k) => <li key={k.id}>- {label(k)}</li>),
      ])}
    </ol>
  );
}
const shown = () => screen.getAllByRole("listitem").map((li) => li.textContent);
let changes: ItemChanges;
const keep = (c: ItemChanges) => {
  changes = c;
};

describe("useOptimisticItems: deletes and moves", () => {
  const a = { ...base, id: "a", title: "A" };
  const a1 = { ...base, id: "a1", title: "A1", parentId: "a" };
  const a2 = { ...base, id: "a2", title: "A2", parentId: "a" };
  const b = { ...base, id: "b", title: "B" };
  const c = { ...base, id: "c", title: "C" };

  it("takes a parent and its sub-items off at once, and puts them back if the delete fails", async () => {
    const save = deferred();
    vi.mocked(deleteItemAction).mockReturnValue(save.promise);
    render(<Tree items={[a, a1, b]} onChanges={keep} />);

    act(() => changes.deleteItem(a));
    expect(shown()).toEqual(["B"]);

    await act(async () => save.reject(new Error("Failed to fetch")));
    expect(shown()).toEqual(["A", "- A1", "B"]);
    expect(toast.error).toHaveBeenCalledWith("Couldn't delete “A”. Please try again.");
  });

  it("nests last among the parent's sub-items, and moves out to just after the old parent", async () => {
    const save = deferred();
    vi.mocked(setItemParentAction).mockReturnValue(save.promise);
    render(<Tree items={[a, a1, a2, b, c]} onChanges={keep} />);

    // Where the server puts them (setItemParent without a position).
    act(() => changes.setParent(c, "a"));
    expect(shown()).toEqual(["A", "- A1", "- A2", "- C", "B"]);
    act(() => changes.setParent(a1, null));
    expect(shown()).toEqual(["A", "- A2", "- C", "A1", "B"]);
    expect(vi.mocked(setItemParentAction).mock.calls).toEqual([
      ["c", "a"],
      ["a1", null],
    ]);
    await act(async () => save.resolve());
  });

  it("moves out to just after the old parent when its sub-items interleave with other items", async () => {
    // Each level numbers its own positions, so a list sorted by position
    // across both can put the parent's last sub-item after other top-level items.
    // Sorted by position, then id: A a0, A1 a0, B a1, A2 a2, A3 a3, C a4.
    const at = (item: BoardItem, position: string) => ({ ...item, position });
    const a3 = { ...base, id: "a3", title: "A3", parentId: "a", position: "a3" };
    const save = deferred();
    vi.mocked(setItemParentAction).mockReturnValue(save.promise);
    render(
      <Tree
        items={[at(a, "a0"), at(a1, "a0"), at(b, "a1"), at(a2, "a2"), a3, at(c, "a4")]}
        onChanges={keep}
      />,
    );

    act(() => changes.setParent(a3, null));
    expect(shown()).toEqual(["A", "- A1", "- A2", "A3", "B", "C"]);
    await act(async () => save.resolve());
  });

  it("reopens a finished parent when an open item nests under it, as the server does", async () => {
    const save = deferred();
    vi.mocked(setItemParentAction).mockReturnValue(save.promise);
    const tick = deferred();
    vi.mocked(completeItemAction).mockReturnValue(tick.promise);
    const done = (item: BoardItem) => ({ ...item, completedAt: 1 });
    const d = { ...base, id: "d", title: "D" };
    render(<Tree items={[done(a), done(b), done(c), other, d]} onChanges={keep} />);

    // A finished item keeps its finished parent finished, including one
    // ticked by a save still in flight and passed as it was before the tick.
    act(() => changes.setParent(done(c), "a"));
    expect(shown()).toEqual(["A ✓", "- C ✓", "B ✓", "Other", "D"]);
    act(() => changes.setCompleted(other, true));
    act(() => changes.setParent(other, "a"));
    expect(shown()).toEqual(["A ✓", "- C ✓", "- Other ✓", "B ✓", "D"]);
    act(() => changes.setParent(d, "a"));
    expect(shown()).toEqual(["A", "- C ✓", "- Other ✓", "- D", "B ✓"]);
    // Moving out leaves the old parent as it is: the server doesn't tick it
    // again now that its sub-items are all finished.
    act(() => changes.setParent(d, null));
    expect(shown()).toEqual(["A", "- C ✓", "- Other ✓", "D", "B ✓"]);
    await act(async () => {
      tick.resolve();
      save.resolve();
    });
  });
});

describe("applyItemChange", () => {
  it("ends the agent sessions on everything a tick closes, as the server does", () => {
    const working = (item: BoardItem) => ({ ...item, agentSessions: [{ id: item.id, finishedAt: null } as BoardAgentSession] });
    const ticked = applyItemChange([working(parent), working(open), working(other)], {
      kind: "complete",
      item: parent,
      done: true,
      at: 5,
    });
    expect(ticked.map((i) => i.agentSessions[0].finishedAt)).toEqual([5, 5, null]);
  });

  it("clears a cancelled parent's cancellation when open work nests under it, as the server does", () => {
    const cancelled = { ...parent, completedAt: 1, cancelled: true, cancelReason: "Not needed" };
    const moved = applyItemChange([cancelled, other], { kind: "parent", item: other, parentId: "parent" });
    expect(moved.find((i) => i.id === "parent")).toMatchObject({ completedAt: null, cancelled: false, cancelReason: null });
  });
});

describe("useSavedItems", () => {
  const a = { ...base, id: "a", title: "A", position: "a1" };
  const b = { ...base, id: "b", title: "B", position: "a2" };
  const c = { ...base, id: "c", title: "C", position: "a3" };
  const titles = (byProject: Record<string, BoardItem[]>) => byProject.p1.map((i) => i.title);
  const hook = (items: BoardItem[], seq: number, since = 0) =>
    renderHook(({ items, seq }) => useSavedItems({ p1: items }, seq, since), {
      initialProps: { items, seq },
    });

  it("shows a saved row until the server renders one as new", () => {
    const { result, rerender } = hook([a, b, c], 10);
    act(() => result.current.merge({ seq: 12, items: [{ ...a, position: "a4" }], gone: ["b"] }));
    expect(titles(result.current.items)).toEqual(["C", "A"]);
    // A refresh read before the save still shows its rows, not the old ones.
    rerender({ items: [a, b, c], seq: 11 });
    expect(titles(result.current.items)).toEqual(["C", "A"]);
    // One read after it wins, whatever it says.
    rerender({ items: [b, a, c], seq: 12 });
    expect(titles(result.current.items)).toEqual(["B", "A", "C"]);
  });

  it("keeps the newer row when an older one lands after it", () => {
    const { result } = hook([a, b], 10);
    act(() => result.current.merge({ seq: 15, items: [{ ...a, title: "new" }], gone: [] }));
    act(() => result.current.merge({ seq: 13, items: [{ ...a, title: "old" }], gone: [] }));
    expect(titles(result.current.items)).toEqual(["new", "B"]);
  });

  it("keeps the others' order when a row moves, as the Done view's older ones aren't in position order", () => {
    const older = { ...base, id: "z", title: "Older", position: "a0", completedAt: 1 };
    const { result } = hook([b, c, older], 10);
    act(() => result.current.merge({ seq: 11, items: [{ ...b, position: "a5" }], gone: [] }));
    expect(titles(result.current.items)).toEqual(["C", "Older", "B"]);
  });

  it("adds a new row in position order, and ignores what isn't a saved result", () => {
    const { result } = hook([a, c], 10);
    act(() => result.current.merge(undefined));
    act(() => result.current.merge({ seq: 11, items: [b], gone: [] }));
    expect(titles(result.current.items)).toEqual(["A", "B", "C"]);
  });

  it("adds a finished checklist whole, as the board shows it, and leaves out one finished before the board's", () => {
    // The board shows what's open or finished since 100.
    const parent = { ...base, id: "p", title: "Parent", position: "a5", completedAt: 50 };
    const line = { ...base, id: "l", title: "Line", position: "a6", parentId: "p", completedAt: 40 };
    const { result } = hook([a], 10, 100);
    act(() => result.current.merge({ seq: 11, items: [parent, line], gone: [] }));
    expect(titles(result.current.items)).toEqual(["A"]);
    // A line reopened: back come its parent and finished siblings.
    const reopened = { ...base, id: "r", title: "Reopened", position: "a7", parentId: "p" };
    act(() => result.current.merge({ seq: 12, items: [parent, line, reopened], gone: [] }));
    expect(titles(result.current.items)).toEqual(["A", "Parent", "Line", "Reopened"]);
  });

  it("puts an older item back in its place once it's reopened", () => {
    const older = { ...base, id: "z", title: "Older", position: "a0", completedAt: 50 };
    const { result } = hook([a, b, older], 10, 100);
    act(() => result.current.merge({ seq: 11, items: [{ ...older, completedAt: null }], gone: [] }));
    expect(titles(result.current.items)).toEqual(["Older", "A", "B"]);
  });

  it("tells its own saves' changes from anyone else's", () => {
    const { result } = hook([a], 10);
    act(() => result.current.merge({ seq: 14, items: [a], gone: [], from: 12 }));
    expect(result.current.own(13, 14)).toBe(true);
    // A batch with a change from before the save is someone else's too.
    expect(result.current.own(12, 14)).toBe(false);
    expect(result.current.own(13, 15)).toBe(false);
  });
});
