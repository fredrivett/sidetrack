// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { addSubItemAction, setItemParentAction, updateItemAction } from "@/app/actions";
import type { Label } from "@/core/schema";
import type { BoardItem } from "@/core/boardItems";
import { isReplaySafe } from "@/lib/replayPrivacy";
import { ItemDetailDialog } from "./ItemDetailDialog";
import { LabelsContext } from "./Labels";
import { claimDrafts } from "./use-draft";
import { ListAccessContext } from "./list-access";

// Server actions pull in server-only modules; the dialog only needs callable stubs.
vi.mock("@/app/actions", () => ({
  addSubItemAction: vi.fn(),
  listAuditAction: vi.fn(),
  listCommentsAction: vi.fn(async () => ({ comments: [], mentionable: [] })),
  addCommentAction: vi.fn(),
  updateCommentAction: vi.fn(),
  deleteCommentAction: vi.fn(),
  completeItemAction: vi.fn(async () => {}),
  uncompleteItemAction: vi.fn(async () => {}),
  deleteItemAction: vi.fn(async () => {}),
  updateItemAction: vi.fn(),
  setItemParentAction: vi.fn(async () => {}),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeAll(() => {
  // base-ui's dialog/menu positioning observes resize; jsdom has neither
  // ResizeObserver nor matchMedia (the dialog's desktop/mobile switch), so stub
  // both with inert implementations.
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
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
  })) as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  // Drafts, such as a paste left in its box, belong to the test that made them.
  localStorage.clear();
});

const item: BoardItem = {
  id: "i1",
  projectId: "p1",
  title: "Write docs",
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
  number: 42,
  completedAt: null,
  createdAt: 0,
  prLinks: [],
  commentCount: 0,
  agentSessions: [],
  followed: false,
  source: null,
  attachments: [],
};

const viewer = {
  userId: "u1",
  username: null,
  displayUsername: null,
  name: "Me",
  email: "me@example.com",
  image: null,
  isOwner: true,
  canEdit: true,
};

function renderDialog(
  open = true,
  checklist: BoardItem[] = [],
  nestTargets: BoardItem[] = [],
  patch: Partial<BoardItem> = {},
) {
  const dialog = (checklist: BoardItem[]) => (
    <ItemDetailDialog
      item={{ ...item, ...patch }}
      parent={null}
      checklist={checklist}
      nestTargets={nestTargets}
      onOpenItem={() => {}}
      prefix="ENG"
      assignees={[viewer]}
      viewerId="u1"
      open={open}
      onOpenChange={() => {}}
    />
  );
  const view = render(dialog(checklist));
  /** Re-renders with a new checklist, as a refresh from the server does. */
  return { ...view, refresh: (next: BoardItem[]) => view.rerender(dialog(next)) };
}

describe("ItemDetailDialog assign shortcuts", () => {
  it("opens the assignee picker on 'a' while the dialog is open", () => {
    renderDialog();
    // The dialog owns the shortcut (it is the [role=dialog], so it doesn't defer).
    // "Unassigned" also labels the field trigger, so scope to the menu items.
    fireEvent.keyDown(document, { key: "a" });
    expect(screen.getByRole("menuitem", { name: /Unassigned/ })).toBeTruthy();
    expect(screen.getByRole("menuitemcheckbox", { name: /Me/ })).toBeTruthy();
  });

  it("assigns to the viewer on 'i'", () => {
    vi.mocked(updateItemAction).mockClear();
    renderDialog();
    fireEvent.keyDown(document, { key: "i" });
    expect(updateItemAction).toHaveBeenCalledWith("i1", { addAssigneeIds: ["u1"] });
  });

  it("says so in a toast when assigning fails, and keeps the dialog up", async () => {
    vi.mocked(updateItemAction).mockRejectedValueOnce(new Error("Failed to fetch"));
    renderDialog();
    await act(async () => {
      fireEvent.keyDown(document, { key: "i" });
    });
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't change who's assigned. Please try again.",
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("still assigns to the viewer on 'i' while the picker is open", () => {
    // Regression: the shortcut used to disarm itself while the picker was open,
    // so the I hint shown on the "me" row did nothing.
    vi.mocked(updateItemAction).mockClear();
    renderDialog();
    fireEvent.keyDown(document, { key: "a" }); // open the picker
    expect(screen.getByRole("menuitemcheckbox", { name: /Me/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: "i" });
    expect(updateItemAction).toHaveBeenCalledWith("i1", { addAssigneeIds: ["u1"] });
  });

  it("assigns the sub-item, not this item, on 'i' while its checklist picker is open", () => {
    vi.mocked(updateItemAction).mockClear();
    const child: BoardItem = { ...item, id: "c1", title: "Lorna", parentId: "i1", number: 43 };
    renderDialog(true, [child]);
    const trigger = screen.getByLabelText("Assign Lorna");
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole("menuitemcheckbox", { name: /Me/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: "i" });
    expect(updateItemAction).toHaveBeenCalledTimes(1);
    expect(updateItemAction).toHaveBeenCalledWith("c1", { addAssigneeIds: ["u1"] });
  });

  it("does not act on shortcuts while the dialog is closed", () => {
    vi.mocked(updateItemAction).mockClear();
    renderDialog(false);
    fireEvent.keyDown(document, { key: "a" });
    fireEvent.keyDown(document, { key: "i" });
    expect(screen.queryByRole("menuitem", { name: /Unassigned/ })).toBeNull();
    expect(updateItemAction).not.toHaveBeenCalled();
  });
});

describe("ItemDetailDialog nesting", () => {
  const other: BoardItem = { ...item, id: "i2", title: "Tidy up flat", number: 7 };

  it("makes a plain task a sub-item of the task picked", () => {
    renderDialog(true, [], [other]);
    const trigger = screen.getByRole("button", { name: /make it a sub-item of/i });
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Tidy up flat" }));
    expect(setItemParentAction).toHaveBeenCalledWith("i1", "i2");
  });

  /** The Parent chip's menu items, or null when there's no chip. */
  const parentMenu = () => {
    const trigger = screen.queryByRole("button", { name: /make it a sub-item of/i });
    if (!trigger) return null;
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    return screen.getAllByRole("menuitem").map((m) => m.textContent);
  };

  it("is offered for a task with sub-items, which can take them a level down", () => {
    const child: BoardItem = { ...item, id: "c1", title: "Lounge", parentId: "i1", number: 43 };
    renderDialog(true, [child], [other]);
    expect(parentMenu()).toEqual(["New parent…", "Tidy up flat"]);
  });

  it("offers New parent even with nothing to nest under, as in Check-ins", () => {
    renderDialog(true, [], []);
    expect(parentMenu()).toEqual(["New parent…"]);
  });

  it("offers New parent above the tasks to nest under", () => {
    renderDialog(true, [], [other]);
    expect(parentMenu()).toEqual(["New parent…", "Tidy up flat"]);
  });

  it("doesn't offer New parent for a sub-item whose parent the viewer can't see", () => {
    renderDialog(true, [], [], { parentId: "hidden" });
    expect(parentMenu()).toBeNull();
  });

  it("doesn't offer New parent to someone who can only comment", () => {
    render(
      <ListAccessContext value={{ p1: "comment" }}>
        <ItemDetailDialog
          item={item}
          parent={null}
          checklist={[]}
          nestTargets={[]}
          onOpenItem={() => {}}
          prefix="ENG"
          assignees={[viewer]}
          viewerId="u1"
          open
          onOpenChange={() => {}}
        />
      </ListAccessContext>,
    );
    expect(screen.getByText("Write docs")).toBeTruthy();
    expect(parentMenu()).toBeNull();
  });
});

// The dialog focuses itself a frame after it opens, as a person can't
// paste in sooner.
const opened = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

describe("ItemDetailDialog checklist", () => {
  it("keeps the task's title out of the add input's label", () => {
    // Regression: Safari reads the label to guess what a field holds, and
    // labelling it with "Change phone plan" got it phone-number AutoFill.
    renderDialog(true, [], [], { title: "Change phone plan" });
    const input = screen.getByPlaceholderText("Add a step…");
    expect(input.getAttribute("aria-label")).not.toMatch(/phone/i);
  });
});

describe("ItemDetailDialog session replay", () => {
  it("shows the dialog's own words in replays, never the item's or people's", () => {
    renderDialog(true, [], [], { description: "Ask Sam about the venue", assigneeIds: ["u1"] });
    for (const own of ["Due date", "Repeat", "Label", "Checklist", "Delete"]) {
      expect(isReplaySafe(screen.getByText(own)), own).toBe(true);
    }
    expect(isReplaySafe(screen.getAllByText(item.title)[0])).toBe(false);
    expect(isReplaySafe(screen.getByText("Ask Sam about the venue"))).toBe(false);
    expect(isReplaySafe(screen.getByText(viewer.name))).toBe(false);
  });
});

describe("ItemDetailDialog due date picker", () => {
  beforeEach(() => {
    vi.mocked(updateItemAction).mockClear();
    // 1am on Wednesday the 18th: the app's day is still Tuesday the 17th.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 18, 1));
  });
  afterEach(() => vi.useRealTimers());

  function openPicker() {
    // The quick dates and Pick date sit behind the Due chip.
    if (!screen.queryByRole("button", { name: "Pick date" })) {
      const chip = screen.getByRole("button", { name: /^Due/ });
      fireEvent.pointerDown(chip);
      fireEvent.click(chip);
    }
    const trigger = screen.getByRole("button", { name: "Pick date" });
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger);
    return screen.getByLabelText("Type a due date");
  }

  // Key by key, so the dialog's bare-key shortcuts see every keystroke.
  function type(input: HTMLElement, text: string) {
    for (let i = 1; i <= text.length; i++) {
      fireEvent.keyDown(input, { key: text[i - 1] });
      fireEvent.change(input, { target: { value: text.slice(0, i) } });
    }
  }

  it("saves a typed day on Enter, counted from the app's day", () => {
    renderDialog();
    const input = openPicker();
    // "a" and "i" are the dialog's assign shortcuts; typing them must not assign.
    type(input, "in 2 days");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(updateItemAction).toHaveBeenCalledTimes(1);
    expect(updateItemAction).toHaveBeenCalledWith("i1", { dueFrom: null, dueDate: "2026-11-19" });
    expect(screen.queryByRole("menuitem", { name: /Unassigned/ })).toBeNull();
    expect(screen.queryByLabelText("Type a due date")).toBeNull();
  });

  it("saves a typed week as the span Monday to Sunday", () => {
    renderDialog();
    type(openPicker(), "next week");
    fireEvent.keyDown(screen.getByLabelText("Type a due date"), { key: "Enter" });
    expect(updateItemAction).toHaveBeenCalledWith("i1", {
      dueFrom: "2026-11-23",
      dueDate: "2026-11-29",
    });
  });

  it("saves nothing on Enter when the text isn't a date", () => {
    renderDialog();
    const input = openPicker();
    type(input, "blah");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText("Not a date")).toBeTruthy();
    expect(updateItemAction).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Type a due date")).toBeTruthy();
  });

  it("moves focus between days with the arrow keys", () => {
    renderDialog(true, [], [], { dueDate: "2026-11-27" });
    openPicker();
    const selected = screen.getByRole("button", { name: /November 27th, 2026, selected/ });
    selected.focus();
    fireEvent.focus(selected);
    fireEvent.keyDown(selected, { key: "ArrowRight" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Saturday, November 28th, 2026" }),
    );
  });

  it("saves a clicked day, but not the day already set", () => {
    renderDialog(true, [], [], { dueDate: "2026-11-27" });
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: /November 27th, 2026, selected/ }));
    expect(updateItemAction).not.toHaveBeenCalled();
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: "Monday, November 30th, 2026" }));
    expect(updateItemAction).toHaveBeenCalledWith("i1", { dueFrom: null, dueDate: "2026-11-30" });
  });
});

describe("ItemDetailDialog checklist", () => {
  it("shows a new line at once while it saves, and puts it back in the input if it fails", async () => {
    let fail!: () => void;
    vi.mocked(addSubItemAction).mockReturnValueOnce(
      new Promise((_, reject) => (fail = () => reject(new Error("Failed to fetch")))),
    );
    renderDialog();
    const input = screen.getByRole("textbox", { name: "Add a sub-item" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Buy bread" } });
    fireEvent.keyDown(input, { key: "Enter" });

    // Before the server answers: the line shows, marked as saving.
    await act(async () => {});
    expect(input.value).toBe("");
    expect(screen.getByText("Buy bread").closest("[aria-busy]")).toBeTruthy();

    await act(async () => fail());
    // Gone from the checklist (the input's own highlight copy still shows it).
    expect(screen.queryAllByText("Buy bread").filter((l) => l.closest("[aria-busy]"))).toHaveLength(0);
    expect(input.value).toBe("Buy bread");
    expect(toast.error).toHaveBeenCalledWith("Couldn't add “Buy bread”. Please try again.");
  });

  it("adds a line with a label of the list its title names, and leaves other #words", async () => {
    const beach = { name: "Beach", emoji: null } as unknown as Label;
    render(
      <LabelsContext.Provider value={{ [item.projectId]: [beach] }}>
        <ItemDetailDialog
          item={item}
          parent={null}
          checklist={[]}
          nestTargets={[]}
          onOpenItem={() => {}}
          prefix="ENG"
          assignees={[viewer]}
          viewerId="u1"
          open
          onOpenChange={() => {}}
        />
      </LabelsContext.Provider>,
    );
    const input = screen.getByRole("textbox", { name: "Add a sub-item" });
    for (const line of ["Buy sunscreen #beach", "Fix #42"]) {
      fireEvent.change(input, { target: { value: line } });
      fireEvent.keyDown(input, { key: "Enter" });
      await act(async () => {});
    }
    expect(vi.mocked(addSubItemAction).mock.calls.slice(-2)).toEqual([
      ["i1", { title: "Buy sunscreen", assigneeIds: [], labels: ["Beach"] }],
      // Not a label the list has: it stays in the title, and makes none.
      ["i1", { title: "Fix #42", assigneeIds: [], labels: [] }],
    ]);
  });

  it("holds a pasted list in a box until Add, then adds each line in order, read as if typed", async () => {
    const beach = { name: "Beach", emoji: null } as unknown as Label;
    render(
      <LabelsContext.Provider value={{ [item.projectId]: [beach] }}>
        <ItemDetailDialog
          item={item}
          parent={null}
          checklist={[]}
          nestTargets={[]}
          onOpenItem={() => {}}
          prefix="ENG"
          assignees={[viewer]}
          viewerId="u1"
          open
          onOpenChange={() => {}}
        />
      </LabelsContext.Provider>,
    );
    await opened();
    const calls = vi.mocked(addSubItemAction).mock.calls.length;
    // Typed before the paste: it starts the first line.
    fireEvent.change(screen.getByRole("textbox", { name: "Add a sub-item" }), { target: { value: "Buy " } });
    const pasted = fireEvent.paste(screen.getByRole("textbox", { name: "Add a sub-item" }), {
      clipboardData: { getData: () => "- sunscreen #beach\r\n\r\n- Fix #42\n   \n" },
    });
    expect(pasted).toBe(false);
    // Nothing's added yet: the lines wait in their box, its Add focused for Enter.
    const box = screen.getByRole("group", { name: "2 pasted sub-items, not added yet" });
    expect(box.textContent).toContain("Buy sunscreen #beach");
    expect(screen.queryByRole("textbox", { name: "Add a sub-item" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add 2" }));
    expect(vi.mocked(addSubItemAction).mock.calls).toHaveLength(calls);

    fireEvent.click(screen.getByRole("button", { name: "Add 2" }));
    await act(async () => {});
    expect(vi.mocked(addSubItemAction).mock.calls.slice(calls)).toEqual([
      ["i1", { title: "Buy sunscreen", assigneeIds: [], labels: ["Beach"] }],
      ["i1", { title: "Fix #42", assigneeIds: [], labels: [] }],
    ]);
    // The input's back, empty and focused, for the next line.
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Add a sub-item" });
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("drops one pasted line with its ✕, and the whole paste with Escape, leaving the dialog open", async () => {
    const onOpenChange = vi.fn();
    render(
      <ItemDetailDialog
        item={item}
        parent={null}
        checklist={[]}
        nestTargets={[]}
        onOpenItem={() => {}}
        prefix="ENG"
        assignees={[viewer]}
        viewerId="u1"
        open
        onOpenChange={onOpenChange}
      />,
    );
    await opened();
    const calls = vi.mocked(addSubItemAction).mock.calls.length;
    fireEvent.paste(screen.getByRole("textbox", { name: "Add a sub-item" }), {
      clipboardData: { getData: () => "Milk\nEggs\nBread" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Don’t add Eggs" }));
    expect(screen.getByRole("group", { name: "2 pasted sub-items, not added yet" }).textContent).not.toContain(
      "Eggs",
    );
    // Focus moves on to the next line's ✕, not Bread's taking Eggs' place unseen.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Don’t add Bread" }));
    // The last line's ✕ hands focus to the line above.
    fireEvent.click(screen.getByRole("button", { name: "Don’t add Bread" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Don’t add Milk" }));

    fireEvent.keyDown(screen.getByRole("button", { name: "Add 1" }), { key: "Escape" });
    await act(async () => {});
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Add a sub-item" }));
    expect(screen.queryByRole("group", { name: /pasted sub-items/ })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Add a sub-item" })).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(vi.mocked(addSubItemAction).mock.calls).toHaveLength(calls);
  });

  it("adds the pasted lines ticked off, by their boxes or in the box, done", async () => {
    renderDialog();
    await opened();
    const calls = vi.mocked(addSubItemAction).mock.calls.length;
    fireEvent.paste(screen.getByRole("textbox", { name: "Add a sub-item" }), {
      clipboardData: { getData: () => "\u2705 Milk\n- [ ] Eggs\n- [x] Bread\nJam" },
    });
    expect(screen.getByRole<HTMLButtonElement>("checkbox", { name: "Uncomplete Milk" })).toBeTruthy();
    // Ticked in the box, and one unticked.
    fireEvent.click(screen.getByRole("checkbox", { name: "Complete Jam" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Uncomplete Bread" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 4" }));
    await act(async () => {});
    expect(vi.mocked(addSubItemAction).mock.calls.slice(calls).map(([, line]) => [line.title, line.completed])).toEqual([
      ["Milk", true],
      ["Eggs", undefined],
      ["Bread", undefined],
      ["Jam", true],
    ]);
  });

  it("keeps a pasted line's tick through a reload, and back in the box when its save fails", async () => {
    renderDialog();
    await opened();
    fireEvent.paste(screen.getByRole("textbox", { name: "Add a sub-item" }), {
      clipboardData: { getData: () => "Milk\nEggs" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Complete Milk" }));
    // A reload: the paste is a draft, ticks included.
    cleanup();
    renderDialog();
    await opened();
    expect(screen.getByRole("checkbox", { name: "Uncomplete Milk" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Complete Eggs" })).toBeTruthy();

    vi.mocked(addSubItemAction)
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce(undefined as never);
    fireEvent.click(screen.getByRole("button", { name: "Add 2" }));
    await act(async () => {});
    // Back in the box, still ticked, to add done once more.
    expect(screen.getByRole("group", { name: "1 pasted sub-items, not added yet" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Uncomplete Milk" })).toBeTruthy();
  });

  it("reads a paste kept from before ticks as all open", async () => {
    localStorage.setItem(
      `sidetrack:draft:item:${item.id}:pasted`,
      JSON.stringify({ lines: [{ id: "a", text: "Milk" }, { id: "b", text: "Eggs" }], at: Date.now() }),
    );
    renderDialog();
    await opened();
    const calls = vi.mocked(addSubItemAction).mock.calls.length;
    expect(screen.getByRole("checkbox", { name: "Complete Milk" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add 2" }));
    await act(async () => {});
    expect(vi.mocked(addSubItemAction).mock.calls.slice(calls).map(([, l]) => l.completed)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("shows lines saving, typed or pasted, faded in the box over a live input, each leaving as it lands", async () => {
    const answers: (() => void)[] = [];
    const later = () => new Promise<never>((resolve) => answers.push(() => resolve(undefined as never)));
    vi.mocked(addSubItemAction).mockImplementationOnce(later).mockImplementationOnce(later).mockImplementationOnce(later);
    const { refresh } = renderDialog();
    await opened();
    const input = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Add a sub-item" });
    // One typed, ticked off first, then a pasted pair.
    fireEvent.change(input(), { target: { value: "Milk" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Add it done" }));
    fireEvent.keyDown(input(), { key: "Enter" });
    await act(async () => {});
    fireEvent.paste(input(), { clipboardData: { getData: () => "Eggs\nBread" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 2" }));
    await act(async () => {});
    // Each saving line shows once, held, its tick as it was; the input's
    // still there, empty, focused, open for the next, its button saying so.
    expect(screen.getByRole("checkbox", { name: "Adding Milk" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("checkbox", { name: "Adding Eggs" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getAllByText("Bread")).toHaveLength(1);
    expect(document.querySelectorAll('[aria-busy="true"]')).toHaveLength(3);
    expect(screen.queryByRole("group", { name: /pasted sub-items/ })).toBeNull();
    expect(input().value).toBe("");
    expect(document.activeElement).toBe(input());
    const button = screen.getByRole("button", { name: "Adding..." });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    // Typing goes on meanwhile; the button's Add again.
    fireEvent.change(input(), { target: { value: "Jam" } });
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
    fireEvent.change(input(), { target: { value: "" } });

    // Milk lands in the checklist, so it leaves the box.
    const milk: BoardItem = { ...item, id: "c1", title: "Milk", parentId: "i1", number: 43 };
    refresh([milk]);
    await act(async () => answers.shift()?.());
    expect(screen.queryByRole("checkbox", { name: "Adding Milk" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Adding Eggs" })).toBeTruthy();

    // The rest land: nothing's left saving, and the button goes.
    refresh([
      milk,
      { ...item, id: "c2", title: "Eggs", parentId: "i1", number: 44 },
      { ...item, id: "c3", title: "Bread", parentId: "i1", number: 45 },
    ]);
    await act(async () => answers.shift()?.());
    await act(async () => answers.shift()?.());
    expect(document.querySelectorAll('[aria-busy="true"]')).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^(Add|Adding\.\.\.)$/ })).toBeNull();
    expect(document.activeElement).toBe(input());
  });

  it("adds a typed line ticked off first as done, and puts it back ticked when its save fails", async () => {
    renderDialog();
    await opened();
    const input = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Add a sub-item" });
    const calls = vi.mocked(addSubItemAction).mock.calls.length;
    fireEvent.change(input(), { target: { value: "Milk" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Add it done" }));
    fireEvent.keyDown(input(), { key: "Enter" });
    await act(async () => {});
    fireEvent.change(input(), { target: { value: "Eggs" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    await act(async () => {});
    expect(vi.mocked(addSubItemAction).mock.calls.slice(calls).map(([, l]) => [l.title, l.completed])).toEqual([
      ["Milk", true],
      ["Eggs", undefined],
    ]);

    vi.mocked(addSubItemAction).mockRejectedValueOnce(new Error("Failed to fetch"));
    fireEvent.change(input(), { target: { value: "Jam" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Add it done" }));
    fireEvent.keyDown(input(), { key: "Enter" });
    await waitFor(() => expect(input().value).toBe("Jam"));
    expect(screen.getByRole("checkbox", { name: "Add it done" }).getAttribute("aria-checked")).toBe("true");
  });

  it("puts every pasted line whose save fails back in the box", async () => {
    vi.mocked(addSubItemAction)
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce(undefined as never)
      .mockRejectedValueOnce(new Error("Failed to fetch"));
    renderDialog();
    await opened();
    fireEvent.paste(screen.getByRole("textbox", { name: "Add a sub-item" }), {
      clipboardData: { getData: () => "Milk\nEggs\nBread" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add 3" }));
    const box = await waitFor(() => screen.getByRole("group", { name: "2 pasted sub-items, not added yet" }));
    expect(box.textContent).toContain("Milk");
    expect(box.textContent).toContain("Bread");
    expect(box.textContent).not.toContain("Eggs");
  });

  it("keeps a pasted list through claiming drafts within the week, and drops it after", () => {
    const week = 7 * 24 * 60 * 60 * 1000;
    // Owned by u1 already, so only age drops it.
    claimDrafts("u1");
    renderDialog();
    fireEvent.paste(screen.getByRole("textbox", { name: "Add a sub-item" }), {
      clipboardData: { getData: () => "Milk\nEggs" },
    });
    cleanup();
    claimDrafts("u1");
    renderDialog();
    expect(screen.getByRole("group", { name: "2 pasted sub-items, not added yet" })).toBeTruthy();
    cleanup();
    const now = Date.now();
    const later = vi.spyOn(Date, "now").mockReturnValue(now + week + 1);
    claimDrafts("u1");
    later.mockRestore();
    renderDialog();
    expect(screen.queryByRole("group", { name: /pasted sub-items/ })).toBeNull();
  });

  it("pastes a single line into the input as usual", () => {
    renderDialog();
    const input = screen.getByRole("textbox", { name: "Add a sub-item" });
    const calls = vi.mocked(addSubItemAction).mock.calls.length;
    // Not prevented: the browser puts it in the input to edit.
    expect(fireEvent.paste(input, { clipboardData: { getData: () => "Buy bread\n" } })).toBe(true);
    expect(vi.mocked(addSubItemAction).mock.calls).toHaveLength(calls);
  });

  it("shows a saved line once when it arrives while the next line still saves", async () => {
    let finishSecond!: () => void;
    vi.mocked(addSubItemAction)
      .mockResolvedValueOnce(undefined as never)
      .mockReturnValueOnce(new Promise((resolve) => (finishSecond = () => resolve(undefined as never))));
    const { refresh } = renderDialog();
    const input = screen.getByRole("textbox", { name: "Add a sub-item" });
    // The same title twice: each saved sub-item stands for one line.
    for (const title of ["One", "One"]) {
      fireEvent.change(input, { target: { value: title } });
      fireEvent.keyDown(input, { key: "Enter" });
    }
    await act(async () => {});

    // The first line comes back from the server while the second is saving.
    const one = { ...item, id: "c1", title: "One", parentId: "i1", number: 43 };
    refresh([one]);
    const lines = screen.getAllByText("One");
    expect(lines).toHaveLength(2);
    expect(lines.filter((l) => l.closest("[aria-busy]"))).toHaveLength(1);
    await act(async () => finishSecond());
  });
});
