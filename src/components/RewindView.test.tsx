// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardItem } from "@/core/boardItems";
import { addDays } from "@/lib/time";
import { listsIn, RewindView, rewindEnd, scopeOf } from "./RewindView";
import type { ProjectView } from "./Kanban";

// The server actions pull in server-only modules (next/cache, the DB).
vi.mock("@/app/actions", () => ({
  completeItemAction: vi.fn(),
  uncompleteItemAction: vi.fn(),
  deleteItemAction: vi.fn(),
  updateItemAction: vi.fn(),
  setItemParentAction: vi.fn(),
}));

beforeAll(() => {
  // Midday on Sunday the 15th, in whatever zone the tests run in.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 15, 12));
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  // jsdom has no ResizeObserver: the chart measures its width with one.
  globalThis.ResizeObserver ??= class {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
});
afterAll(() => vi.useRealTimers());
afterEach(cleanup);

const project = { id: "p1", name: "Home", refPrefix: "HOME" } as unknown as ProjectView;
let n = 0;
const item = (title: string, more: Partial<BoardItem> = {}): BoardItem => ({
  id: `i${++n}`,
  projectId: "p1",
  title,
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
  position: `a${n}`,
  number: n,
  completedAt: null,
  createdAt: 0,
  prLinks: [],
  commentCount: 0,
  agentSessions: [],
  followed: false,
  source: null,
  attachments: [],
  ...more,
});
const at = (day: number, h: number) => new Date(2026, 10, day, h).getTime();
const days = Array.from({ length: 28 }, (_, k) => addDays("2026-11-15", k - 27));
const zeros = days.map(() => 0);

function show(items: BoardItem[], onDay = vi.fn(), from = 0, day = "2026-11-14", first = days[from]) {
  render(
    <RewindView
      projects={[project]}
      spaces={[]}
      scope="all"
      onScope={() => {}}
      itemsByProject={{ p1: items }}
      assigneesByProject={{}}
      viewerId="me"
      weeks={4}
      onWeeks={() => {}}
      history={{ days, from, first, today: "2026-11-15", done: zeros, added: zeros, open: zeros }}
      failed={false}
      onRetry={() => {}}
      day={day}
      onDay={onDay}
      detail={{
        day,
        start: at(14, 4),
        end: at(15, 4),
        note: { tags: ["Tired"], rest: "Slept badly" },
        wrapUp: { note: "Got there", mood: ["Got through it"], closedAt: at(14, 21) },
      }}
    />,
  );
  return onDay;
}

const titles = (section: string) =>
  [...screen.getByRole("region", { name: section }).querySelectorAll("[data-item-row]")].map(
    (row) => row.textContent ?? "",
  );

describe("RewindView", () => {
  it("shows an item added and done the same day once, under Done, and the rest of the day's added under Added", () => {
    show([
      item("Bins", { createdAt: at(10, 9), completedAt: at(14, 9) }),
      item("Water plants", { createdAt: at(14, 10), completedAt: at(14, 11) }),
      item("Fix tap", { createdAt: at(14, 12) }),
      item("Book trains", { createdAt: at(14, 13), completedAt: at(15, 9) }),
      // Neither added nor finished that day.
      item("Tax return", { createdAt: at(2, 9), completedAt: at(13, 9) }),
    ]);
    const done = titles("Done");
    expect(done).toHaveLength(2);
    expect(done[0]).toMatch(/^Bins/);
    expect(done[0]).not.toMatch(/Added/);
    expect(done[1]).toMatch(/Water plants.*Added that day/);
    const added = titles("Added");
    expect(added).toHaveLength(2);
    expect(added[0]).toMatch(/Fix tap/);
    expect(added[1]).toMatch(/Book trains.*Done today/);
    expect(screen.getByText("1 more was done the same day, so it's under Done.")).toBeTruthy();
    expect(screen.queryByText("Tax return")).toBeNull();
    // The day's check-in, then its wrap-up.
    expect(screen.getByText("Morning check-in")).toBeTruthy();
    expect(screen.getByText("Slept badly")).toBeTruthy();
    expect(screen.getByText("Wrapped up at 21:00")).toBeTruthy();
    expect(screen.getByText("Got through it")).toBeTruthy();
  });

  it("shows a sub-item under its parent, as a muted heading when the parent isn't in the section", () => {
    const trip = item("Plan trip", { createdAt: at(1, 9) });
    const bins = item("Tidy", { createdAt: at(1, 9), completedAt: at(14, 8) });
    show([
      trip,
      item("Book hotel", { parentId: trip.id, createdAt: at(10, 9), completedAt: at(14, 9) }),
      item("Pack", { parentId: trip.id, createdAt: at(14, 10) }),
      bins,
      item("Bags", { parentId: bins.id, createdAt: at(10, 9), completedAt: at(14, 9) }),
    ]);
    const done = screen.getByRole("region", { name: "Done" });
    const added = screen.getByRole("region", { name: "Added" });
    // The parent isn't done that day: its title heads its step in Done, and
    // its other step in Added, without a row of its own to tick.
    for (const [section, step] of [[done, "Book hotel"], [added, "Pack"]] as const) {
      const heading = within(section).getByTitle("Its steps here are part of “Plan trip”");
      // In the heading's group (ItemGroupView), not a group of its own after it.
      expect(heading.parentElement?.contains(within(section).getByText(step))).toBe(true);
    }
    // A parent done that day too holds its step under it, not beside it.
    const rows = titles("Done");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/^Tidy.*1\/1/);
    expect(rows[1]).toMatch(/^Bags/);
    expect(rows[2]).toMatch(/^Book hotel/);
  });

  it("steps to the day before with the left arrow on the chart", () => {
    const onDay = show([]);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Day" }), { key: "ArrowLeft" });
    expect(onDay).toHaveBeenCalledWith("2026-11-13");
  });

  it("goes back no further than the user's first day", () => {
    // Joined on the 12th, two days before the day shown: Home goes there.
    const onDay = show([], vi.fn(), 24);
    fireEvent.keyDown(screen.getByRole("slider", { name: "Day" }), { key: "Home" });
    expect(onDay).toHaveBeenLastCalledWith("2026-11-12");
    cleanup();
    // On the 12th itself, the left arrow stays there.
    const onFirst = show([], vi.fn(), 24, "2026-11-12");
    fireEvent.keyDown(screen.getByRole("slider", { name: "Day" }), { key: "ArrowLeft" });
    expect(onFirst).not.toHaveBeenCalled();
  });

  it("looks back past the chart's first day when there's more before it", () => {
    // Joined long before the four weeks shown, which start on 19 October.
    const onDay = show([], vi.fn(), 0, "2026-10-19", "2026-01-01");
    fireEvent.keyDown(screen.getByRole("slider", { name: "Day" }), { key: "ArrowLeft" });
    expect(onDay).toHaveBeenLastCalledWith("2026-10-18");
    // The day picked is a prop, still 19 October here: Page Up goes a period back from it.
    fireEvent.keyDown(screen.getByRole("slider", { name: "Day" }), { key: "PageUp" });
    expect(onDay).toHaveBeenLastCalledWith("2026-09-21");
    cleanup();
    // Picked before the days shown, while its period loads: the slider says so at its first day, in range.
    show([], vi.fn(), 0, "2026-10-01", "2026-01-01");
    const slider = screen.getByRole("slider", { name: "Day" });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    expect(slider.getAttribute("aria-valuetext")).toMatch(/^(1 October|October 1)$/);
    // The day before is in the period before, which ends there; the first day shown is still in this one.
    expect(rewindEnd("2026-11-15", 4, "2026-10-18")).toBe("2026-10-18");
    expect(rewindEnd("2026-11-15", 4, "2026-10-19")).toBe("2026-11-15");
  });
});

describe("Rewind's lists", () => {
  const lists = [
    { id: "a", spaceId: "s" },
    { id: "b", spaceId: "s" },
    { id: "c", spaceId: null },
  ];
  // Picks `ids` from `scope`, then a list is made: which it counts then.
  const after = (scope: string, ids: string[]) =>
    listsIn(scopeOf(scope, new Set(ids), lists), [...lists, { id: "new", spaceId: null }]);

  it("keeps counting new lists after unticking some from all, but not after ticking some from none", () => {
    expect(after("all", ["a", "c"])).toEqual(["a", "c", "new"]);
    expect(after("only:", ["a", "c"])).toEqual(["a", "c"]);
    // Clearing them all, then ticking: just those.
    expect(scopeOf("except:b", new Set(), lists)).toBe("only:");
    expect(after("only:", ["b"])).toEqual(["b"]);
    // Every list ticked is all of them, however it got there.
    expect(scopeOf("only:a", new Set(["a", "b", "c"]), lists)).toBe("all");
    // A stored scope that counts all (its lists are gone) unticks like all.
    expect(after("only:gone", ["a", "c"])).toEqual(["a", "c", "new"]);
  });

  it("counts none when none are ticked, and all when it names only lists that are gone", () => {
    expect(listsIn("only:", lists)).toEqual([]);
    expect(listsIn("only:gone", lists)).toBeNull();
    expect(listsIn("only:gone b", lists)).toEqual(["b"]);
    // From before it picked several.
    expect(listsIn("space:s", lists)).toEqual(["a", "b"]);
    expect(listsIn("space:gone", lists)).toBeNull();
    expect(listsIn("list:c", lists)).toEqual(["c"]);
  });
});
