// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import type { BoardItem } from "@/core/boardItems";
import type { SpaceView } from "@/core/spaces";
import { NO_FILTERS } from "@/lib/filters";
import * as itemRef from "@/lib/itemRef";
import { Kanban, type ProjectView } from "./Kanban";
import * as shortcuts from "./useItemShortcuts";
import { completeItemAction, historyAction, listDoneBeforeAction } from "@/app/actions";
import { useCollapsedItems } from "./use-collapsed-items";
import { GET_STARTED_STEPS, type GetStarted } from "@/lib/getStarted";

const GET_STARTED_DONE: GetStarted = {
  steps: [...GET_STARTED_STEPS],
  done: Object.fromEntries(GET_STARTED_STEPS.map((s) => [s, true])) as GetStarted["done"],
  queue: [],
  later: [],
  collapsed: true,
  pendingInvites: [],
};


// The server actions pull in server-only modules (next/cache, the DB).
vi.mock("@/app/actions", () => ({
  listDoneBeforeAction: vi.fn(),
  // History's reads, which never arrive here.
  historyAction: vi.fn(() => new Promise(() => {})),
  historyDayAction: vi.fn(() => new Promise(() => {})),
  completeItemAction: vi.fn(),
  setTimeZoneAction: vi.fn(() => Promise.resolve()),
  // What an item's dialog loads as it opens.
  listCommentsAction: vi.fn(async () => ({ comments: [], mentionable: [] })),
  listAuditAction: vi.fn(async () => []),
}));
// The Agenda's greeting; it never arrives here.
vi.mock("./ai-read", () => ({ aiRead: vi.fn(() => new Promise(() => {})) }));
// Each column reads its folded sub-items once per render, so counting the
// calls by list counts the columns' renders.
vi.mock("./use-collapsed-items", async (original) => {
  const actual = await original<typeof import("./use-collapsed-items")>();
  return { ...actual, useCollapsedItems: vi.fn(actual.useCollapsedItems) };
});
// jsdom has no EventSource; the board's live updates have tests of their own.
vi.mock("./LiveUpdates", () => ({ LiveUpdates: () => null }));
// Each item row reads the selection once per render, and nothing else
// does, so counting the reads counts the rows' renders.
vi.mock("./useItemShortcuts", async (original) => {
  const actual = await original<typeof shortcuts>();
  return { ...actual, useRowSelection: vi.fn(actual.useRowSelection) };
});
// Rows and the palette's results work out item refs; counting the calls
// shows when the closed palette does that work.
vi.mock("@/lib/itemRef", async (original) => {
  const actual = await original<typeof itemRef>();
  return { ...actual, formatItemRef: vi.fn(actual.formatItemRef) };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: vi.fn(),
}));

beforeAll(() => {
  // The arrow keys scroll the selected row into view; jsdom has no layout.
  Element.prototype.scrollIntoView = vi.fn();
  // The palette's list measures itself.
  window.ResizeObserver ??= class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  } as unknown as typeof ResizeObserver;
  window.IntersectionObserver = class {
    observe = vi.fn();
    disconnect = vi.fn();
  } as unknown as typeof IntersectionObserver;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const list = (
  id: string,
  name: string,
  status: ProjectView["status"],
  spaceId: string | null,
) =>
  ({
    id,
    name,
    status,
    prefix: name.slice(0, 3).toUpperCase(),
    refPrefix: name.slice(0, 3).toUpperCase(),
    summary: "",
    isOwner: true,
    access: "edit",
    spaceId,
  }) as unknown as ProjectView;

const board = (
  projects: ProjectView[],
  spaces: SpaceView[],
  itemsByProject: Record<string, BoardItem[]> = { a: [], b: [] },
  parentTitles: Record<string, string> = {},
  filters = NO_FILTERS,
) => (
  <Kanban
    parentTitles={parentTitles}
    viewerId="u1"
    viewer={null}
    timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone}
    initialView="board"
    seq={0}
    overdueCollapsed={false}
    noDateCollapsed={false}
    noDateFoldedLists={[]}
    getStarted={GET_STARTED_DONE}
    projects={projects}
    itemsByProject={itemsByProject}
    completedSince={0}
    labelsByProject={{}}
    assigneesByProject={{}}
    pendingInvites={[]}
    spaces={spaces}
    trayOrder={["personal", ...spaces.map((s) => s.id)]}
    pendingSpaceInvites={[]}
    pendingPhotos={[]}
    initialCollapsedTrays={[]}
    initialListId={null}
    initialItemId={null}
    notifications={[]}
    // New each render, as the page sends it.
    checkIns={[]}
    notificationLevels={{}}
    initialItemExtra={[]}
    filters={filters}
    aiEnabled={false}
  />
);

const space = { id: "s1", name: "Team", icon: null } as SpaceView;

describe.each([
  ["without Spaces", [] as SpaceView[], null],
  ["in a Space's tray", [space], space.id],
])("Kanban, an archived list %s", (_, spaces, spaceId) => {
  const columns = () =>
    [...document.querySelectorAll("[data-project-id]")].map((c) =>
      c.getAttribute("data-project-id"),
    );

  it("shows only in the Archived view", async () => {
    render(
      board(
        [list("a", "Home", "archived", spaceId), list("b", "Work", "active", spaceId)],
        spaces,
      ),
    );
    expect(columns()).toEqual(["b"]);

    const account = screen.getByRole("button", { name: "Account" });
    fireEvent.pointerDown(account);
    fireEvent.click(account);
    fireEvent.click(screen.getByRole("menuitem", { name: "Archived lists (1)" }));
    expect(await screen.findByRole("heading", { name: "Archived lists" })).toBeTruthy();
    expect(columns()).toEqual(["a"]);

    fireEvent.click(screen.getByRole("button", { name: "Back to board" }));
    await waitFor(() => expect(columns()).toEqual(["b"]));
  });
});

describe("Kanban, switching views", () => {
  const openAccountMenu = () => {
    const account = screen.getByRole("button", { name: "Account" });
    fireEvent.pointerDown(account);
    fireEvent.click(account);
  };

  it("puts each view at its own path, Brief on 1, Board on 2, Check-ins on 3 and Rewind on 4, keeping the query", async () => {
    window.history.replaceState(null, "", "/board?x=1");
    render(board([list("b", "Work", "active", null)], []));
    const path = () => window.location.pathname + window.location.search;
    fireEvent.keyDown(document, { key: "1" });
    await waitFor(() => expect(path()).toBe("/brief?x=1"));
    fireEvent.keyDown(document, { key: "3" });
    await waitFor(() => expect(path()).toBe("/check-ins?x=1"));
    fireEvent.keyDown(document, { key: "4" });
    await waitFor(() => expect(path()).toBe("/rewind?x=1"));
    // Its tab is in the header, after Check-ins; nothing else is in the account menu.
    openAccountMenu();
    expect(screen.queryByRole("menuitem", { name: /History|Rewind/ })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(document, { key: "2" });
    await waitFor(() => expect(path()).toBe("/board?x=1"));
  });

  it("offers the filters on the board's columns only", async () => {
    window.history.replaceState(null, "", "/board");
    render(board([list("a", "Home", "archived", null), list("b", "Work", "active", null)], []));
    const filter = () => screen.queryByRole("button", { name: "Filter" });
    expect(filter()).toBeTruthy();

    fireEvent.keyDown(document, { key: "1" });
    await waitFor(() => expect(filter()).toBeNull());
    fireEvent.keyDown(document, { key: "f" });
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.keyDown(document, { key: "4" });
    await waitFor(() => expect(window.location.pathname).toBe("/rewind"));
    expect(filter()).toBeNull();

    openAccountMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Archived lists (1)" }));
    await screen.findByRole("heading", { name: "Archived lists" });
    expect(filter()).toBeTruthy();
  });
});

describe("Kanban, the view switch", () => {
  it("shows the view asked for in the tabs at once, then only the last of quick presses", async () => {
    window.history.replaceState(null, "", "/board");
    render(board([list("b", "Work", "active", null)], []));
    const views = screen.getByRole("group", { name: "View" });
    const tab = (name: string) => within(views).getByRole("button", { name });
    fireEvent.keyDown(document, { key: "2" });
    fireEvent.keyDown(document, { key: "1" });
    expect(tab("Brief").getAttribute("aria-pressed")).toBe("true");
    expect(views.getAttribute("aria-busy")).toBe("true");
    await waitFor(() => expect(window.location.pathname).toBe("/brief"));
    expect(views.hasAttribute("aria-busy")).toBe(false);
    expect(document.querySelector("[data-project-id]")).toBeNull();
  });
});

describe("Kanban, re-rendering rows", () => {
  const item = (n: number, more: Partial<BoardItem> = {}): BoardItem => ({
    id: `i${n}`,
    projectId: "b",
    title: `Task ${n}`,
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
  const work = [list("b", "Work", "active", null)];
  const rowRenders = vi.mocked(shortcuts.useRowSelection);

  it("leaves the rows alone when the board changes around them", () => {
    const items = [1, 2, 3].map((n) => item(n, { followed: n === 1 }));
    const { rerender } = render(board(work, [], { b: items }));
    expect(screen.getAllByText(/^Task \d$/)).toHaveLength(3);

    // Opening the Filter menu re-renders the board, not its rows, nor the
    // closed palette's item results.
    rowRenders.mockClear();
    vi.mocked(itemRef.formatItemRef).mockClear();
    fireEvent.keyDown(document, { key: "f" });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(document, { key: "f" });
    expect(rowRenders).not.toHaveBeenCalled();
    expect(itemRef.formatItemRef).not.toHaveBeenCalled();

    // Moving the selection re-renders only the rows it leaves and reaches.
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.querySelector("[data-selected]")?.textContent).toContain("Task 1");
    expect(rowRenders).toHaveBeenCalledTimes(1);
    rowRenders.mockClear();
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.querySelector("[data-selected]")?.textContent).toContain("Task 2");
    expect(rowRenders).toHaveBeenCalledTimes(2);

    // A refresh sends everything again as new objects: only the item that
    // changed re-renders.
    rowRenders.mockClear();
    const refreshed = items.map((i) => ({ ...i, labels: [...i.labels], prLinks: [...i.prLinks], agentSessions: [...i.agentSessions] }));
    refreshed[2] = { ...refreshed[2], title: "Task 9" };
    rerender(board(work, [], { b: refreshed }));
    expect(screen.getByText("Task 9")).toBeTruthy();
    expect(rowRenders).toHaveBeenCalledTimes(1);
  });

  it("shows someone else's item by its title alone, over the sub-items the viewer sees", () => {
    const items = [item(1, { parentId: "hidden" }), item(2, { parentId: "hidden" })];
    render(board(work, [], { b: items }, { hidden: "Fred's chores" }));
    const parent = screen.getByText("Fred's chores");
    expect(screen.getByText("Task 1")).toBeTruthy();
    expect(screen.getByText("Task 2")).toBeTruthy();
    // Nothing to tick or open: the arrows go straight to the viewer's rows.
    expect(parent.closest("[data-row-id]")?.querySelector("button, [role=checkbox]")).toBeNull();
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.querySelector("[data-selected]")?.textContent).toContain("Task 1");
  });

  it("filters the sub-items under someone else's item by their own fields, never the stand-in's", () => {
    const items = [
      item(1, { parentId: "hidden", assigneeIds: ["u1"], labels: ["urgent"] }),
      item(2, { parentId: "hidden", assigneeIds: ["u1"] }),
    ];
    const titles = { hidden: "Fred's chores" };
    render(board(work, [], { b: items }, titles, { ...NO_FILTERS, unlabelled: true }));
    expect(screen.getByText("Task 2")).toBeTruthy();
    expect(screen.queryByText("Task 1")).toBeNull();
    // Nothing of the viewer's is unassigned: the stand-in doesn't show alone.
    // (The board reads its filters once, so a fresh one.)
    cleanup();
    render(board(work, [], { b: items }, titles, { ...NO_FILTERS, unassigned: true }));
    expect(screen.queryByText("Fred's chores")).toBeNull();
  });

  it("keeps a list's rows mounted as it grows long enough to render only some", () => {
    // jsdom has no layout: give the column and its rows a height, so the
    // long list has rows in view and rows out of it.
    const column = vi
      .spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.matches("[data-column-scroll]") ? 800 : 0;
      });
    const row52 = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.matches("[data-list-index]") ? 52 : 0;
      });
    onTestFinished(() => {
      column.mockRestore();
      row52.mockRestore();
    });
    const items = Array.from({ length: 60 }, (_, i) => item(i + 1));
    const { rerender } = render(board(work, [], { b: items.slice(0, 59) }));
    expect(document.querySelectorAll("[data-item-row]")).toHaveLength(59);
    fireEvent.keyDown(document, { key: "ArrowDown" });
    const row = document.querySelector('[data-item-row="i1"]');
    expect(row?.hasAttribute("data-selected")).toBe(true);

    rerender(board(work, [], { b: items }));
    expect(document.querySelectorAll("[data-item-row]").length).toBeLessThan(60);
    expect(document.querySelector('[data-item-row="i1"]')).toBe(row);
  });

  it("moves the selection on an arrow from a row's assignee button, without opening its menu", () => {
    render(board(work, [], { b: [item(1), item(2)] }));
    const row = document.querySelector<HTMLElement>('[data-item-row="i2"]');
    if (!row) throw new Error("no row");
    // The pointer reaching the row mounts its menu; closing that leaves the
    // button focused, as Escape does.
    fireEvent.pointerEnter(row);
    const assign = within(row).getByRole("button", { name: "Assign" });
    assign.focus();
    fireEvent.keyDown(assign, { key: "ArrowDown" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.querySelector("[data-selected]")?.textContent).toContain("Task 1");
    expect(document.activeElement).not.toBe(assign);
  });

  // A tick, or opening an item, on a big board re-renders its own list, not
  // all of them.
  describe("one list's change", () => {
    const lists = [list("a", "Home", "active", null), ...work];
    const home = item(1, { projectId: "a", title: "Water plants" });
    const ticked = { ...home, completedAt: 1 };
    /** How many times list `id`'s column has rendered. */
    const columnRenders = (id: string) =>
      vi.mocked(useCollapsedItems).mock.calls.filter(([items]) => items[0]?.projectId === id).length;
    async function tick() {
      vi.mocked(completeItemAction).mockResolvedValueOnce({ seq: 2, items: [ticked], gone: [], from: 1 });
      vi.mocked(useCollapsedItems).mockClear();
      const row = screen.getByText("Water plants").closest("[data-item-row]") as HTMLElement;
      fireEvent.click(within(row).getByRole("checkbox", { name: "Complete", hidden: true }));
      await waitFor(() => expect(within(row).getByRole("checkbox", { name: "Uncomplete", hidden: true })).toBeTruthy());
      // The saved row has landed.
      await act(async () => {});
    }

    it("re-renders only the ticked item's list", async () => {
      render(board(lists, [], { a: [home], b: [item(2)] }));
      await tick();
      expect(columnRenders("a")).toBeGreaterThan(0);
      expect(columnRenders("b")).toBe(0);
    });

    it("re-renders only the list whose item opens and closes", async () => {
      render(board(lists, [], { a: [home], b: [item(2)] }));
      vi.mocked(useCollapsedItems).mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Water plants" }));
      expect(screen.getByRole("dialog", { name: /Water plants/ })).toBeTruthy();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(columnRenders("a")).toBeGreaterThan(0);
      expect(columnRenders("b")).toBe(0);
    });

    it("re-renders only the list an item is added to, though the refresh sends everything again", () => {
      // As the page sends them: each list with its item count.
      const sent = (seqA: number) => lists.map((l) => ({ ...l, itemSeq: l.id === "a" ? seqA : 2 }));
      const work2 = [item(2, { followed: true }), item(3)];
      const { rerender } = render(board(sent(1), [], { a: [home], b: work2 }));
      vi.mocked(useCollapsedItems).mockClear();
      rowRenders.mockClear();
      // Every list and item a new object, Home's count moved on, and the
      // new item followed by whoever added it.
      const added = item(4, { projectId: "a", title: "Feed cat", position: "a2", followed: true });
      rerender(board(sent(2), [], { a: [{ ...home }, added], b: work2.map((i) => ({ ...i })) }));
      expect(screen.getByText("Feed cat")).toBeTruthy();
      expect(columnRenders("b")).toBe(0);
      // The new row, and no other.
      expect(new Set(rowRenders.mock.calls.map(([, id]) => id))).toEqual(new Set(["i4"]));
    });

    // Rewind reads its counts (never finishing here) while it's open; a
    // save's rows mustn't wait for that read.
    it("lands a save's rows while Rewind is reading", async () => {
      // The open item and the view outlive the test otherwise.
      onTestFinished(() => {
        sessionStorage.clear();
        history.replaceState(null, "", "/");
      });
      render(board(lists, [], { a: [home], b: [item(2)] }));
      vi.mocked(historyAction).mockClear();
      fireEvent.keyDown(document, { key: "4" });
      await waitFor(() => expect(historyAction).toHaveBeenCalled());
      const search = () => screen.getByPlaceholderText("Search commands, lists, items…");
      fireEvent.keyDown(document, { key: "k", ctrlKey: true });
      vi.mocked(listDoneBeforeAction).mockResolvedValue({ items: [], since: 0, more: false });
      fireEvent.change(search(), { target: { value: "Water" } });
      fireEvent.keyDown(search(), { key: "Enter" });
      const dialog = await screen.findByRole("dialog", { name: /Water plants/ });
      // The server's row says what the change shown ahead can't: a new title.
      vi.mocked(completeItemAction).mockResolvedValueOnce({
        seq: 2,
        items: [{ ...ticked, title: "Water the plants" }],
        gone: [],
        from: 1,
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Complete" }));
      await waitFor(() => expect(screen.getAllByText("Water the plants").length).toBeGreaterThan(0));
    });

    // ⌘K's matches from older Done are a copy the saved rows go into too.
    it("re-renders only the ticked item's list while ⌘K shows older matches", async () => {
      vi.mocked(listDoneBeforeAction).mockResolvedValue({
        items: [item(3, { title: "Task 3 old", completedAt: -1 })],
        since: 0,
        more: false,
      });
      render(board(lists, [], { a: [home], b: [item(2)] }));
      fireEvent.keyDown(document, { key: "k", ctrlKey: true });
      fireEvent.change(screen.getByPlaceholderText("Search commands, lists, items…"), {
        target: { value: "Task" },
      });
      await waitFor(() => expect(screen.getByRole("option", { name: /Task 3 old/ })).toBeTruthy());
      await tick();
      expect(columnRenders("a")).toBeGreaterThan(0);
      expect(columnRenders("b")).toBe(0);
    });
  });

  // Rewind reads its counts in a transition (never finishing here); the
  // matches mustn't wait for it, as one started meanwhile would.
  it("shows ⌘K's older matches while Rewind is reading", async () => {
    vi.mocked(listDoneBeforeAction).mockResolvedValue({
      items: [item(3, { title: "Task 3 old", completedAt: -1 })],
      since: 0,
      more: false,
    });
    render(board(work, [], { b: [item(2)] }));
    // Mocks aren't cleared between tests: only this one's read counts.
    vi.mocked(historyAction).mockClear();
    fireEvent.keyDown(document, { key: "4" });
    await waitFor(() => expect(historyAction).toHaveBeenCalled());
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    fireEvent.change(screen.getByPlaceholderText("Search commands, lists, items…"), {
      target: { value: "Task" },
    });
    await waitFor(() => expect(screen.getByRole("option", { name: /Task 3 old/ })).toBeTruthy());
  });

  it("finds an item in the palette once something is typed", () => {
    render(board(work, [], { b: [item(1), item(2)] }));
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const search = screen.getByPlaceholderText("Search commands, lists, items…");
    expect(screen.queryByRole("option", { name: /Task 2/ })).toBeNull();
    fireEvent.change(search, { target: { value: "Task 2" } });
    expect(screen.getByRole("option", { name: /Task 2/ })).toBeTruthy();
  });

  it("changes the theme from the palette", () => {
    render(board(work, [], { b: [item(1)] }));
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const search = screen.getByPlaceholderText("Search commands, lists, items…");
    fireEvent.change(search, { target: { value: "theme" } });
    const commands = () => within(screen.getByRole("group", { name: "Commands" })).getAllByRole("option");
    expect(commands().map((o) => o.textContent)).toEqual(["System theme", "Light theme", "Dark theme"]);
    // The theme in use is ticked.
    const ticked = () => commands().filter((o) => o.dataset.checked === "true").map((o) => o.textContent);
    expect(ticked()).toEqual(["System theme"]);
    fireEvent.change(search, { target: { value: "dark" } });
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Dark theme");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    fireEvent.change(screen.getByPlaceholderText("Search commands, lists, items…"), { target: { value: "theme" } });
    expect(ticked()).toEqual(["Dark theme"]);
  });

  it("lists settings pages first for \"settings\", ahead of items that mention it", () => {
    render(board(work, [], { b: [item(1, { title: "Tidy the settings" })] }));
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    fireEvent.change(screen.getByPlaceholderText("Search commands, lists, items…"), { target: { value: "settings" } });
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Profile");
    expect(screen.getByRole("option", { name: /Tidy the settings/ })).toBeTruthy();
  });

  // A big board offers only the best matches, not every item that matches.
  it("shows the palette's best item matches, even from far down a long list", () => {
    render(board(work, [], { b: Array.from({ length: 100 }, (_, i) => item(i + 1)) }));
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    const search = screen.getByPlaceholderText("Search commands, lists, items…");
    fireEvent.change(search, { target: { value: "Task" } });
    const items = () => within(screen.getByRole("group", { name: "Items" })).getAllByRole("option");
    expect(items()).toHaveLength(30);
    // A better match than any shown so far comes in first, and is the one
    // Enter opens.
    fireEvent.change(search, { target: { value: "Task 97" } });
    expect(items()[0].textContent).toContain("Task 97");
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Task 97");
  });
});
