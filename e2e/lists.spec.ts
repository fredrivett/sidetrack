import { eq } from "drizzle-orm";
import { getDb } from "@/core/db";
import { listItems } from "@/core/items";
import { getProject, updateProject } from "@/core/projects";
import { items } from "@/core/schema";
import { expect, test } from "./fixtures";

test("creates a list", async ({ page, user }) => {
  user.addList("Home");
  await page.goto("/board");
  await page.getByRole("button", { name: "Add list" }).click();
  const dialog = page.getByRole("dialog", { name: "New list" });
  await dialog.getByPlaceholder("List name, e.g. Home or Buy").fill("Garden");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Add item to Garden" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add item to Garden" })).toBeVisible();
});

// `user` signs in a brand-new user, with no lists.
test("a list made from the Brief, with its own prefix, opens the board at it", async ({ page, user }) => {
  await page.goto("/brief");
  await page.getByRole("button", { name: "Add a list" }).click();
  const dialog = page.getByRole("dialog", { name: "New list" });
  await dialog.getByPlaceholder("List name, e.g. Home or Buy").fill("Garden");
  await dialog.getByRole("button", { name: "ID prefix" }).click();
  await page.getByRole("textbox", { name: "ID prefix" }).fill("plot");
  await page.getByRole("textbox", { name: "ID prefix" }).press("Enter");
  await expect(dialog.getByText("Items will be numbered PLOT-1")).toBeVisible();
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Created “Garden”")).toBeVisible();
  await expect(page).toHaveURL(/\/board/);
  await expect(page.getByRole("button", { name: "Add item to Garden" })).toBeInViewport();
  // It aimed at Garden, not just the Board, where a sole list shows anyway.
  const garden = await page.locator("[data-project-id]", { hasText: "Garden" }).first().getAttribute("data-project-id");
  expect(await page.evaluate(() => sessionStorage.getItem("sidetrack:list-in-view"))).toBe(JSON.stringify(garden));
  // Saved with the prefix picked.
  expect(getProject(getDb().db, user.id, garden!)?.prefix).toBe("PLOT");
});

// `user` signs in a brand-new user, with no lists.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
test("with no list, adding an item makes one first, then goes on to the item", async ({ page, user }) => {
  await page.goto("/brief");
  // Nothing offers to add an item until there's a list to put it in…
  await expect(page.getByRole("button", { name: "Create your first list" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add for today" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Give something a date" })).toBeHidden();
  // …but C, which can't be hidden, makes the list and carries on. The
  // server's page shows the Brief before the keys work: press until it opens.
  const list = page.getByRole("dialog", { name: "New list" });
  await expect(async () => {
    await page.keyboard.press("c");
    await expect(list).toBeVisible({ timeout: 500 });
  }).toPass();
  await list.getByPlaceholder("List name, e.g. Home or Buy").fill("Errands");
  await list.getByRole("button", { name: "Create" }).click();
  const item = page.getByRole("dialog", { name: "New item" });
  await expect(item.getByRole("combobox", { name: "List" })).toHaveText(/Errands/);
  await expect(item.getByRole("button", { name: "Due Today" })).toBeHidden();
});

test("shows a long list's rows as it scrolls", async ({ page, user }) => {
  user.addList(
    "Inbox",
    Array.from({ length: 100 }, (_, i) => `Task ${i + 1}`),
  );
  await page.goto("/board");
  const first = page.getByRole("button", { name: "Task 1", exact: true });
  const last = page.getByRole("button", { name: "Task 100", exact: true });
  await expect(first).toBeVisible();
  // Only the rows near the view are rendered, but each says where it is in the whole list.
  await expect(last).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ has: first })).toHaveAttribute(
    "aria-setsize",
    "100",
  );
  await first.hover();
  await expect(async () => {
    await page.mouse.wheel(0, 4000);
    await expect(last).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(page.getByRole("listitem").filter({ has: last })).toHaveAttribute(
    "aria-posinset",
    "100",
  );
});

test("moves through a long list with the keys and reorders it by dragging", async ({
  page,
  user,
}) => {
  user.addList(
    "Inbox",
    Array.from({ length: 100 }, (_, i) => `Task ${i + 1}`),
  );
  const dialog = page.getByRole("dialog");
  // The server's page shows the rows before the keys work: select the first
  // one (up stays on it) and open it, until that works.
  const selectFirst = async () => {
    await expect(async () => {
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name: "Task 1" })).toBeVisible({ timeout: 500 });
    }).toPass();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  };
  await page.goto("/board");
  // The pointer rests on the list, where the wheel scrolls it; it doesn't
  // move again, which would hand the keys to the row under it.
  await page.getByRole("button", { name: "Task 1", exact: true }).hover();
  await selectFirst();

  // Down the list, past the rows rendered at first, and open the one reached.
  await expect(page.getByRole("button", { name: "Task 50", exact: true })).toHaveCount(0);
  for (let i = 0; i < 49; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Task 50" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Scrolled far from it, the keys still go on from the selected row.
  await page.mouse.wheel(0, 3000);
  await expect(page.getByRole("button", { name: "Task 50", exact: true })).not.toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Task 51" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Pick up Task 55 from the keyboard and drop it 3 rows further down.
  const row = (title: string) =>
    page.getByRole("listitem").filter({
      has: page.getByRole("button", { name: title, exact: true }),
    });
  await row("Task 55")
    .getByRole("button")
    .filter({ has: page.getByRole("button", { name: "Task 55", exact: true }) })
    .focus();
  await page.keyboard.press("Space");
  // dnd-kit moves the row on from where the rows are drawn, so a key
  // pressed while they slide aside goes to the same spot: wait for each
  // step to land, the slot lower in the list and the rows still.
  const list = page.getByRole("list");
  const slot = list.getByRole("button", { pressed: true });
  const depth = async () => {
    const [s, l] = await Promise.all([slot.boundingBox(), list.boundingBox()]);
    const still = await list.evaluate((el) => el.getAnimations({ subtree: true }).length === 0);
    return still && s && l ? s.y - l.y : Number.NaN;
  };
  for (let i = 0; i < 3; i++) {
    let before = Number.NaN;
    await expect.poll(async () => (before = await depth()), { intervals: [20] }).not.toBeNaN();
    await page.keyboard.press("ArrowDown");
    await expect.poll(depth, { intervals: [20] }).toBeGreaterThan(before);
  }
  await page.keyboard.press("Space");
  await expect(row("Task 55")).toHaveAttribute("aria-posinset", "58");

  // Saved: after a reload it's still there, reached from the keys again.
  await page.reload();
  await selectFirst();
  for (let i = 0; i < 54; i++) await page.keyboard.press("ArrowDown");
  await expect(row("Task 55")).toHaveAttribute("aria-posinset", "58");
  await expect(row("Task 56")).toHaveAttribute("aria-posinset", "55");
});

test("switches between the Brief, the board and Rewind", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/brief$/);
  const filter = page.getByRole("button", { name: "Filter" });
  await expect(filter).toHaveCount(0);
  const views = page.getByRole("group", { name: "View" });
  await views.getByRole("button", { name: "Board" }).click();
  await expect(page).toHaveURL(/\/board/);
  await expect(page.getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
  await expect(filter).toBeVisible();
  await views.getByRole("button", { name: "Rewind" }).click();
  await expect(page).toHaveURL(/\/rewind/);
  await expect(page.getByRole("region", { name: "Added" })).toBeVisible();
  await expect(filter).toHaveCount(0);
  await views.getByRole("button", { name: "Board" }).click();
  await expect(page).toHaveURL(/\/board/);
});

test("drags a list along its tray, and into a Space once confirmed", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  user.addList("Garden", ["Plant jasmine"]);
  user.addSpace("Work");
  await page.goto("/board");
  // The lists on a tray, by name, in order.
  const listsIn = (tray: string) =>
    page
      .getByRole("region", { name: tray })
      .getByRole("button", { name: /^Add item to / })
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")?.slice("Add item to ".length)));
  // Retried as a whole: the board can reload under it (a time zone save).
  const expectLists = (tray: string, names: string[]) =>
    expect(async () => expect(await listsIn(tray)).toEqual(names)).toPass();
  const box = async (name: string) => {
    const b = await page.getByRole("button", { name: `Add item to ${name}` }).boundingBox();
    if (!b) throw new Error(`no list ${name}`);
    return b;
  };
  // Picked up by its header's blank space, left of the buttons.
  const drag = async (name: string, to: { x: number; y: number }) => {
    const add = await box(name);
    const from = { x: add.x - 60, y: add.y + add.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y, { steps: 2 });
    await page.mouse.move(to.x, to.y, { steps: 15 });
    await page.mouse.up();
  };
  await expectLists("Personal", ["Home", "Garden"]);

  // Along its tray it moves without asking.
  const home = await box("Home");
  await drag("Garden", { x: home.x - 200, y: home.y });
  await expectLists("Personal", ["Garden", "Home"]);

  // Onto Work's tray it asks first; Cancel puts it back.
  const work = await page.getByRole("region", { name: "Work" }).boundingBox();
  const intoWork = { x: (work?.x ?? 0) + (work?.width ?? 0) / 2, y: (work?.y ?? 0) + 60 };
  await drag("Garden", intoWork);
  const dialog = page.getByRole("dialog", { name: "Move to Work" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expectLists("Personal", ["Garden", "Home"]);
  await expectLists("Work", []);

  await drag("Garden", intoWork);
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expectLists("Work", ["Garden"]);

  // Saved, not only shown.
  await page.reload();
  await expectLists("Work", ["Garden"]);
  await expectLists("Personal", ["Home"]);
});

test("copies a list's link and a Space's, and they open them", async ({ page, user, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  user.addList("Home");
  user.addSpace("Work", [user.addList("Garden").id]);
  await page.goto("/board");
  const copied = () => page.evaluate(() => navigator.clipboard.readText());

  await page.getByRole("button", { name: "List options" }).first().click();
  await page.getByRole("menuitem", { name: "Copy link" }).click();
  await expect(page.getByRole("menuitem", { name: "Copied" })).toBeVisible();
  const listLink = await copied();
  expect(listLink).toMatch(/\/list\/[\w-]+$/);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Work options" }).click();
  await page.getByRole("menuitem", { name: "Copy link" }).click();
  const spaceLink = await copied();
  expect(spaceLink).toMatch(/\/space\/[\w-]+$/);
  // The Space's link opens its card in settings.
  await page.goto(spaceLink);
  await expect(page).toHaveURL(/\/settings\/spaces#space-[\w-]+$/);
  await expect(page.locator(`[id="${new URL(page.url()).hash.slice(1)}"]`)).toBeVisible();
  // And the list's link opens the board on it.
  await page.goto(listLink);
  await expect(page).toHaveURL(/\/board\?p=[\w-]+$/);
});

test("a link to an archived list opens the Archived view, and one that isn't there says so", async ({ page, user }) => {
  const home = user.addList("Home");
  updateProject(getDb().db, user.id, home.id, { status: "archived" }, "web");
  // /list, and the older /board?p= form that notifications used to make.
  for (const path of [`/list/${home.id}`, `/board?p=${home.id}`]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/archived$/);
    await expect(page.getByText("Home")).toBeVisible();
  }
  await page.goto("/list/nope");
  await expect(page.getByText("Page not found")).toBeVisible();
  await page.goto("/space/nope");
  await expect(page.getByText("Page not found")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a list detail's field opens ready to type in", async ({ page, user }) => {
    user.addList("Home");
    await page.goto("/board");
    await page.getByRole("button", { name: "List options" }).tap();
    await page.getByRole("menuitem", { name: "List details" }).tap();
    await page.getByRole("dialog", { name: "Home" }).getByTitle("Homepage").tap();
    // Focused on a tap too, which Base UI otherwise leaves on the popup
    // to keep the keyboard down.
    await expect(page.getByRole("textbox", { name: "Homepage" })).toBeFocused();
  });
});

test("archives a list from its right-click menu", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  user.addList("Garden");
  await page.goto("/board");
  // Anywhere on the card outside an item opens the list's menu, as its ⋯ does.
  await page.getByRole("button", { name: "Home", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Archive list" }).click();
  await expect(page.getByRole("button", { name: "Add item to Home" })).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add item to Garden" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add item to Home" })).toBeHidden();
});

test("Rewind shows a day's done and added, and steps back to the day before", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants", "Fix tap"]);
  // Added two days ago and finished yesterday, written straight in: core stamps "now".
  const { db } = getDb();
  const water = listItems(db, user.id, home.id).find((i) => i.title === "Water plants");
  db.update(items)
    .set({ createdAt: Date.now() - 2 * 86_400_000, completedAt: Date.now() - 86_400_000 })
    .where(eq(items.id, water?.id ?? ""))
    .run();
  await page.goto("/rewind");
  const done = page.getByRole("region", { name: "Done" });
  const added = page.getByRole("region", { name: "Added" });
  // Each row's name ends with its list's chip.
  await expect(added.getByRole("button", { name: /^Fix tap/ })).toBeVisible();
  // Ticked here, it moves to Done, as added today; and stays there.
  await added.getByRole("checkbox", { name: "Complete" }).click();
  // The row under the pointer stays put until it moves on (useLingering).
  await page.mouse.move(0, 0);
  await expect(done.getByText("Added today")).toBeVisible();
  await page.reload();
  await expect(done.getByRole("button", { name: /Fix tap/ })).toBeVisible();
  await page.getByRole("slider", { name: "Day" }).press("ArrowLeft");
  await expect(page.getByRole("heading", { name: "Yesterday" })).toBeVisible();
  await expect(done.getByRole("button", { name: /Water plants/ })).toBeVisible();
  await expect(done.getByRole("button", { name: /Fix tap/ })).toHaveCount(0);
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  test("the header names the view you're on, and still fits", async ({ page, user }) => {
    user.addList("Home");
    await page.goto("/board");
    const views = page.getByRole("group", { name: "View" });
    // The name shows beside the current view's icon; the others' are for
    // screen readers only (sr-only, a 1px box, which toBeVisible counts).
    // Shown means laid out and done fading in.
    const shown = async (name: string) => {
      const el = views.getByText(name, { exact: true });
      const width = (await el.boundingBox())?.width ?? 0;
      return width > 10 && (await el.evaluate((e) => getComputedStyle(e).opacity)) === "1";
    };
    await expect.poll(() => shown("Board")).toBe(true);
    expect(await shown("Check-ins")).toBe(false);
    await views.getByRole("button", { name: "Check-ins" }).click();
    await expect.poll(() => shown("Check-ins")).toBe(true);
    expect(await shown("Board")).toBe(false);
    // Its longest name still leaves the header on one line, nothing cut off.
    const header = page.locator("[data-header]");
    expect(await header.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
    await expect(page.getByRole("button", { name: "Account" })).toBeInViewport();
  });
});
