import type { Page } from "@playwright/test";
import { getDb } from "@/core/db";
import { addComment } from "@/core/comments";
import { addItem, listItems } from "@/core/items";
import { addLabel } from "@/core/labels";
import { getProject } from "@/core/projects";
import { addDays, dayOf } from "@/lib/time";
import { createPerson, expect, test } from "./fixtures";

/** An item's title on the board, which opens it. */
const row = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true });

test("adds an item to a list", async ({ page, user }) => {
  user.addList("Home");
  await page.goto("/board");
  await page.getByRole("button", { name: "Add item to Home" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Add a task…").fill("Water plants");
  await dialog.getByRole("button", { name: "Add item" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Water plants")).toBeVisible();
  // Saved, not only shown.
  await page.reload();
  await expect(row(page, "Water plants")).toBeVisible();
});

test("adds an item with a checklist ticked and set up before it's added", async ({ page, user }) => {
  const home = user.addList("Home");
  // A line's #word sets a label the list already has.
  addLabel(getDb().db, user.id, home.id, { name: "tech" }, "web");
  await page.goto("/board");
  await page.getByRole("button", { name: "Add item to Home" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Add a task…").fill("Pack for the trip");
  const step = dialog.getByRole("textbox", { name: "Add a sub-item" });
  for (const line of ["Toothbrush", "Charger #tech"]) {
    await step.fill(line);
    await step.press("Enter");
  }
  await dialog.getByRole("checkbox", { name: "Complete Toothbrush" }).check();
  // Opened, a line gets a date of its own.
  await dialog.getByRole("button", { name: /^Charger/ }).click();
  await dialog.getByRole("button", { name: "Due date" }).click();
  await page.getByRole("button", { name: "Tomorrow" }).click();
  await dialog.getByRole("button", { name: "Back to Pack for the trip" }).click();
  await dialog.getByRole("button", { name: "Add item" }).click();
  await expect(dialog).toBeHidden();

  // Saved, each line with what was set on it.
  const all = listItems(getDb().db, user.id, home.id, { includeCompleted: true });
  const by = (title: string) => all.find((i) => i.title === title);
  expect(by("Pack for the trip")?.completedAt).toBeNull();
  expect(by("Toothbrush")?.completedAt).not.toBeNull();
  expect(by("Charger")).toMatchObject({ labels: ["tech"], completedAt: null });
  expect(by("Charger")?.dueDate).not.toBeNull();
});

test("asks before closing New item would throw away what's entered", async ({ page, user }) => {
  user.addList("Home");
  await page.goto("/board");
  await page.getByRole("button", { name: "Add item to Home" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Add a task…").fill("Clear bedroom floor");
  const step = dialog.getByRole("textbox", { name: "Add a sub-item" });
  await step.fill("Laundry");
  await step.press("Enter");
  await dialog.getByRole("checkbox", { name: "Complete Laundry" }).check();

  // A click outside asks, and Keep editing has it all still there.
  await page.mouse.click(5, 5);
  await expect(dialog.getByText("Discard this item?")).toBeVisible();
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Uncomplete Laundry" })).toBeVisible();
  await expect(dialog.getByPlaceholder("Add a task…")).toHaveValue("Clear bedroom floor");

  // Escape in a field only leaves it; the next one asks.
  await step.focus();
  await page.keyboard.press("Escape");
  await expect(step).not.toBeFocused();
  await expect(dialog.getByText("Discard this item?")).toBeHidden();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(dialog).toBeHidden();
  // Gone, and nothing was added.
  await page.getByRole("button", { name: "Add item to Home" }).click();
  await expect(dialog.getByPlaceholder("Add a task…")).toHaveValue("");
  // With nothing entered, it closes without asking.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, "Clear bedroom floor")).toBeHidden();
});

test("closes New item without asking after Add & create more and a reload", async ({ page, user }) => {
  const home = user.addList("Home");
  addLabel(getDb().db, user.id, home.id, { name: "errands" }, "web");
  await page.goto("/board");
  await page.getByRole("button", { name: "Add item to Home" }).click();
  const dialog = page.getByRole("dialog");
  // A label picked is kept for the next item: not something entered.
  await dialog.getByRole("button", { name: "Label" }).click();
  await page.getByRole("combobox", { name: "Add a label" }).fill("errands");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Remove label errands" })).toBeVisible();
  await dialog.getByPlaceholder("Add a task…").fill("Post parcel");
  await dialog.getByRole("button", { name: "Add & create more" }).click();
  // Added: the dialog clears for the next item, keeping the label.
  await expect(dialog.getByPlaceholder("Add a task…")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Remove label errands" })).toBeVisible();
  await page.reload();
  await expect(dialog.getByRole("button", { name: "Remove label errands" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  // Added once, with the label.
  await expect(row(page, "Post parcel")).toBeVisible();
  await expect(page.getByText("errands", { exact: true })).toBeVisible();
});

test("completes an item, and it stays completed", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.goto("/board");
  const complete = page
    .locator("[data-item-row]")
    .filter({ has: row(page, "Water plants") })
    .getByRole("checkbox", { name: "Complete" });
  await complete.check();
  await expect(complete).toBeChecked();
  await page.reload();
  await expect(complete).toBeChecked();
});

test("renames an item from its dialog", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.goto("/board");
  await row(page, "Water plants").click();
  const dialog = page.getByRole("dialog");
  // The title turns into a field where it is.
  await dialog.getByRole("button", { name: "Water plants" }).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Water the ferns");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(row(page, "Water the ferns")).toBeVisible();
  await page.reload();
  await expect(row(page, "Water the ferns")).toBeVisible();
});

test("an item's pinned fields never hide its checklist", async ({ page, user }) => {
  const home = user.addList("Home");
  const steps = Array.from({ length: 30 }, (_, i) => `Step ${i + 1}`);
  user.addItem(home.id, "Spring clean", [], undefined, steps);
  // Whether the user sees it: what's at its middle is it, not the header.
  const uncovered = (target: ReturnType<Page["locator"]>) =>
    target.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
  await page.goto("/board");
  await row(page, "Spring clean").click();
  const dialog = page.getByRole("dialog", { name: "Spring clean" });
  const first = dialog.getByRole("checkbox", { name: "Complete Step 1", exact: true });
  const last = dialog.getByRole("checkbox", { name: "Complete Step 30" });

  // Scrolled down, focus back on the first step stops below the header.
  await last.focus();
  await expect(first).not.toBeInViewport();
  await first.focus();
  expect(await uncovered(first)).toBe(true);
  // And editing the title where it's pinned leaves the checklist where it is.
  await last.focus();
  await dialog.getByRole("button", { name: "Spring clean", exact: true }).click();
  await expect(dialog.getByRole("textbox").first()).toBeFocused();
  expect(await uncovered(last)).toBe(true);
  await page.keyboard.press("Enter");

  // A description too long to pin doesn't cover the steps either: it scrolls away.
  await dialog.getByRole("button", { name: "Add description…" }).click();
  await page.keyboard.type(Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join("\n\n"));
  await page.keyboard.press("ControlOrMeta+Enter");
  await last.focus();
  expect(await uncovered(last)).toBe(true);
  await first.focus();
  expect(await uncovered(first)).toBe(true);
});

test("deletes an item from its right-click menu", async ({ page, user }) => {
  user.addList("Home", ["Water plants", "Refill salt"]);
  await page.goto("/board");
  await row(page, "Water plants").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete item" }).click();
  await page.getByRole("menuitem", { name: "Confirm delete?" }).click();
  await expect(row(page, "Water plants")).toBeHidden();
  await page.reload();
  await expect(row(page, "Refill salt")).toBeVisible();
  await expect(row(page, "Water plants")).toBeHidden();
});

test("deletes a sub-item from its right-click menu in the item's dialog", async ({ page, user }) => {
  const home = user.addList("Home");
  user.addItem(home.id, "Spring clean", [], undefined, ["Windows", "Oven"]);
  await page.goto("/board");
  await row(page, "Spring clean").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Oven", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete item" }).click();
  await page.getByRole("menuitem", { name: "Confirm delete?" }).click();
  await expect(dialog.getByRole("button", { name: "Oven", exact: true })).toBeHidden();
  // The dialog comes back open after a reload.
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Windows", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Oven", exact: true })).toBeHidden();
});

test("dates a sub-item from its right-click menu in the item's dialog", async ({ page, user }) => {
  const home = user.addList("Home");
  user.addItem(home.id, "Spring clean", [], undefined, ["Windows", "Oven"]);
  await page.goto("/board");
  await row(page, "Spring clean").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Oven", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Due date" }).hover();
  await page.getByRole("menuitem", { name: "Tomorrow" }).click();
  const oven = dialog.getByRole("button", { name: /^Oven/ });
  await expect(oven).toContainText("Tomorrow");
  // Saved: it's still due tomorrow after a reload.
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("button", { name: /^Oven/ })).toContainText("Tomorrow");
});

test("moves what's left of the day to next weekend as the day's closed", async ({ page, user }) => {
  const home = user.addList("Home");
  // Due yesterday, so it's left over when today's closed.
  user.addItem(home.id, "Water plants", [], addDays(user.today(), -1));
  // Evening by the browser's clock (London): the day can be closed only from 6pm.
  // In UTC, so it's 8pm or 9pm in London whatever the runner's own zone.
  const evening = new Date();
  evening.setUTCHours(20, 0, 0, 0);
  await page.clock.setFixedTime(evening);
  await page.goto("/brief");
  await page.getByRole("button", { name: "Close the day", exact: true }).click();
  const left = page.getByRole("group", { name: "What's left" });
  await left.getByRole("button", { name: "Another day" }).click();
  await left.getByRole("button", { name: /^Next weekend, / }).click();
  await expect(left).toContainText("Moved 1 to next weekend");
  // Saved: its dialog says it's due next weekend, on the board after a reload.
  await page.goto("/board");
  await row(page, "Water plants").click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Due Next weekend" })).toBeVisible();
});

test("adds what an agent read off a photo, after review", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants"]);
  const [water] = listItems(getDb().db, user.id, home.id);
  user.addPhoto([
    { title: "Water plants", projectId: home.id, matchItemId: water.id, done: true },
    { title: "Descale coffee machine", projectId: home.id },
    { title: "Plant jasmine", projectId: home.id },
  ]);
  await page.goto("/board");
  await page.getByRole("button", { name: "Review" }).click();
  await expect(page.getByRole("heading", { name: "Add these to Sidetrack" })).toBeVisible();
  await page.getByRole("button", { name: "Leave out “Plant jasmine”" }).click();
  await page.getByRole("button", { name: "Add 1, tick off 1" }).click();
  await expect(page.getByRole("heading", { name: "Add these to Sidetrack" })).toBeHidden();
  // Saved, not only shown.
  await page.goto("/board");
  await expect(row(page, "Descale coffee machine")).toBeVisible();
  await expect(row(page, "Plant jasmine")).toBeHidden();
  await expect(
    page
      .locator("[data-item-row]")
      .filter({ has: row(page, "Water plants") })
      .getByRole("checkbox", { name: "Complete" }),
  ).toBeChecked();
  // The item keeps the photo it came from.
  await row(page, "Descale coffee machine").click();
  await expect(page.getByRole("dialog").getByText(/^From a photo/)).toBeVisible();
});

test("reorders a checklist from the Brief and from the item's dialog", async ({ page, user }) => {
  const home = user.addList("Home");
  user.addItem(home.id, "Spring clean", [], undefined, ["Windows", "Oven", "Garage"]);
  // dnd-kit moves the row on from where the rows are measured, so each key
  // waits for the drag to say where the row is now (from the moment it's
  // picked up), and for the rows to be still: the card lifting, rows
  // sliding aside.
  const announced = async (text: string) => {
    await expect(page.getByText(text, { exact: true })).toBeAttached();
    await expect
      .poll(
        () =>
          page.evaluate(
            // Not the page's endless ones, such as a loading pulse.
            () =>
              document
                .getAnimations()
                .filter((a) => a.effect?.getTiming().iterations !== Infinity).length,
          ),
        { intervals: [20] },
      )
      .toBe(0);
  };

  // On the Brief, Garage goes up one, from the keyboard.
  await page.goto("/brief");
  const steps = page.locator("[data-parent-id]");
  await expect(steps).toHaveText(["Windows", "Oven", "Garage"]);
  await steps.filter({ has: row(page, "Garage") }).focus();
  await page.keyboard.press("Space");
  await announced("“Garage” is step 3 of 3.");
  await page.keyboard.press("ArrowUp");
  await announced("“Garage” is step 2 of 3.");
  await page.keyboard.press("Space");
  await expect(steps).toHaveText(["Windows", "Garage", "Oven"]);

  // In the dialog, Windows goes to the end; Escape on the way only puts it back.
  // The greeting can name it too: open it from its row.
  await page.locator("[data-item-row]").getByRole("button", { name: "Spring clean", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spring clean" });
  const lines = dialog.getByRole("button", { name: /^Reorder / });
  await expect(lines).toHaveText(["Windows", "Garage", "Oven"]);
  await dialog.getByRole("button", { name: "Reorder Windows" }).focus();
  await page.keyboard.press("Space");
  await announced("“Windows” is step 1 of 3.");
  await page.keyboard.press("Escape");
  await announced("Put “Windows” back.");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Space");
  await announced("“Windows” is step 1 of 3.");
  await page.keyboard.press("ArrowDown");
  await announced("“Windows” is step 2 of 3.");
  await page.keyboard.press("ArrowDown");
  await announced("“Windows” is step 3 of 3.");
  await page.keyboard.press("Space");
  await expect(lines).toHaveText(["Garage", "Oven", "Windows"]);

  // With the mouse, Windows goes back to the top. A click in the dialog after
  // the drop is one inside it: the drop once left it closing on any click.
  const from = (await dialog.getByRole("button", { name: "Reorder Windows" }).boundingBox())!;
  const to = (await dialog.getByRole("button", { name: "Reorder Garage" }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 10, { steps: 2 });
  await page.mouse.move(to.x + to.width / 2, to.y, { steps: 15 });
  // The reload below checks it saved, so it waits for the save first.
  const saved = page.waitForResponse((r) => r.request().method() === "POST");
  await page.mouse.up();
  await expect(lines).toHaveText(["Windows", "Garage", "Oven"]);
  await saved;
  await dialog.getByText(/^Checklist/).click();
  // Not toBeVisible, which a dialog still is as it animates out.
  await expect(dialog).toHaveAttribute("data-open");

  // Saved, not only shown.
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(steps).toHaveText(["Windows", "Garage", "Oven"]);
});

test("gives an item a new parent from its right-click menu, then adds a sibling", async ({ page, user }) => {
  user.addList("Home", ["Water plants", "Book flights"]);
  await page.goto("/board");
  await row(page, "Book flights").click({ button: "right" });
  await page.getByRole("menuitem", { name: "New parent…" }).click();
  const create = page.getByRole("dialog", { name: "New parent" });
  await expect(create.getByLabel("Title")).toBeFocused();
  await page.keyboard.type("Trip to Rome");
  await create.getByRole("button", { name: "Add parent" }).click();

  // The new parent opens, holding the item, ready for the other steps.
  const parent = page.getByRole("dialog", { name: "Trip to Rome" });
  await expect(parent.getByRole("checkbox", { name: "Complete Book flights" })).toBeVisible();
  await parent.getByPlaceholder("Add another…").fill("Pack bags");
  await page.keyboard.press("Enter");
  await expect(parent.getByRole("checkbox", { name: "Complete Pack bags" })).toBeVisible();
  // The first Escape leaves the field, the second closes the dialog.
  await page.keyboard.press("Escape");
  await expect(parent.getByPlaceholder("Add another…")).not.toBeFocused();
  await expect(parent).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(parent).toBeHidden();

  // Saved: after a reload both sit under it, in order.
  await page.reload();
  await row(page, "Trip to Rome").click();
  const steps = page.getByRole("dialog", { name: "Trip to Rome" }).getByRole("checkbox", { name: /^Complete / });
  await expect(steps).toHaveCount(2);
  await expect(steps.nth(0)).toHaveAccessibleName("Complete Book flights");
  await expect(steps.nth(1)).toHaveAccessibleName("Complete Pack bags");
});

test("cancels an item with its replacement, and reopens it", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants", "Water the garden"]);
  const { db } = getDb();
  const [, garden] = listItems(db, user.id, home.id);
  const prefix = getProject(db, user.id, home.id)?.prefix;
  await page.goto("/board");
  await row(page, "Water plants").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel…" }).click();
  const cancel = page.getByRole("dialog", { name: /Cancel “Water plants”/ });
  // Opens ready to type the reason.
  await expect(cancel.getByLabel("Why (optional)")).toBeFocused();
  await cancel.getByLabel("Why (optional)").fill("Doing the whole garden");
  await cancel.getByLabel("Replaced by (optional)").fill(`${prefix}-${garden.number}`);
  await cancel.getByRole("button", { name: "Cancel item" }).click();
  await expect(cancel).toBeHidden();
  await page.keyboard.press("Escape");

  // Saved: after a reload it's still cancelled, naming its replacement.
  await page.reload();
  const cancelled = page.locator("[data-item-row]").filter({ hasText: "Water plants" });
  await expect(cancelled.getByText("Cancelled")).toBeVisible();
  await expect(cancelled.getByText(`${prefix}-${garden.number}`)).toBeVisible();
  const reopen = cancelled.getByRole("checkbox", { name: "Reopen" });
  await reopen.uncheck();
  await expect(cancelled.getByRole("checkbox", { name: "Complete" })).not.toBeChecked();
  await expect(cancelled.getByText("Cancelled")).toBeHidden();
});

test("Shift-clicking an item's circle opens Cancel, without ticking it", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.goto("/board");
  const item = page.locator("[data-item-row]").filter({ has: row(page, "Water plants") });
  const circle = item.getByRole("checkbox", { name: "Complete" });
  await circle.click({ modifiers: ["Shift"] });
  const cancel = page.getByRole("dialog", { name: /Cancel “Water plants”/ });
  await expect(cancel).toBeVisible();
  await cancel.getByRole("button", { name: "Keep it open" }).click();
  await expect(cancel).toBeHidden();
  await page.reload();
  await expect(circle).not.toBeChecked();
});

test("⇧X opens Cancel for the hovered item, and X still ticks it", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.goto("/board");
  const cancel = page.getByRole("dialog", { name: /Cancel “Water plants”/ });
  // The server's page shows the rows before the keys work: hover anew (a
  // hover from before then isn't counted) and press, until it opens.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await row(page, "Water plants").hover();
    await page.keyboard.press("Shift+X");
    await expect(cancel).toBeVisible({ timeout: 500 });
  }).toPass();
  await cancel.getByRole("button", { name: "Cancel item" }).click();
  await expect(cancel).toBeHidden();
  const item = page.locator("[data-item-row]").filter({ hasText: "Water plants" });
  await expect(item.getByText("Cancelled")).toBeVisible();
  // The dialog's overlay ended the hover, a pointer that hasn't moved since
  // doesn't start it again, and the row only listens for keys once it has
  // seen the hover: hover anew and press until it reopens (at once, as
  // ticking is optimistic, so a press that landed is never repeated).
  await expect(async () => {
    if (await item.getByRole("checkbox", { name: "Reopen" }).count()) {
      await page.mouse.move(0, 0);
      await item.hover();
      await page.keyboard.press("x");
    }
    await expect(item.getByRole("checkbox", { name: "Complete" })).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(item.getByRole("checkbox", { name: "Complete" })).not.toBeChecked();
  await expect(item.getByText("Cancelled")).toBeHidden();
});

test("sends an item to Someday, under Later, and a date brings it back", async ({ page, user }) => {
  user.addList("Home", ["Water plants", "Redo the garden"]);
  await page.goto("/board");
  await row(page, "Redo the garden").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Due date" }).hover();
  await page.getByRole("menuitem", { name: "Someday" }).click();
  const later = page.getByRole("button", { name: /^Later/ });
  await expect(later).toHaveText("Later1");
  // Folded away: no row by that name at all, badge or not.
  await expect(page.getByRole("button", { name: /^Redo the garden/ })).toHaveCount(0);
  await expect(row(page, "Water plants")).toBeVisible();

  // Saved: still folded under Later after a reload, and there when unfolded,
  // carrying the Someday tag.
  await page.reload();
  await later.click();
  const someday = row(page, "Redo the garden");
  await expect(someday).toBeVisible();
  await expect(page.getByText("Someday", { exact: true })).toBeVisible();

  await someday.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Someday" }).click();
  await dialog.getByRole("button", { name: "Tomorrow" }).click();
  await page.keyboard.press("Escape");
  await expect(later).toBeHidden();
  await page.reload();
  // Back in the list, now carrying the date.
  await expect(someday).toBeVisible();
  await expect(page.getByText("Tomorrow", { exact: true })).toBeVisible();
  await expect(later).toBeHidden();
});

test("a row's tags change it from quick menus, without opening it", async ({ page, user }) => {
  const home = user.addList("Home", []);
  const { db } = getDb();
  addLabel(db, user.id, home.id, { name: "errands" }, "web");
  addLabel(db, user.id, home.id, { name: "outside" }, "web");
  const today = dayOf(Date.now(), "Europe/London");
  addItem(db, user.id, { projectId: home.id, title: "Water plants", dueDate: today, labels: ["errands"] }, "web");
  user.addList("Garden", []);
  await page.goto("/brief");
  await row(page, "Water plants").hover();

  // A label tag ticks the list's labels on and off, the menu staying open.
  await page.getByRole("button", { name: "errands", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "outside" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "outside" })).toBeChecked();
  await page.keyboard.press("Escape");

  // The due tag opens the quick dates under it, and picking one saves it.
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tomorrow" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.reload();
  await row(page, "Water plants").hover();
  await expect(page.getByRole("button", { name: "Tomorrow", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "outside", exact: true })).toBeVisible();

  // The list tag offers the other lists, through the move sheet.
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("menuitem", { name: "Garden" }).click();
  await expect(page.getByRole("dialog", { name: /Move to Garden/ })).toBeVisible();
});

test("a link to an item opens it", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.goto("/item/HOM-1");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Water plants", exact: true })).toBeVisible();

  // One that isn't there says so.
  await page.goto("/item/HOM-99");
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("copies an item's link from its details", async ({ page, user, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  user.addList("Home", ["Water plants"]);
  await page.goto("/board");
  await row(page, "Water plants").click();
  await page.getByRole("dialog").getByRole("button", { name: "Copy link" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/item\/[\w-]+$/);
  // And the link opens it.
  await page.goto(link);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
});

test("a typed ref in two of your lists asks which one you mean", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  // Jo's list shares Home's prefix, HOM, so HOM-1 is in both.
  const jo = await createPerson();
  jo.shareList("Home", ["Feed the cat"], user.id, user.username, "editor");
  await page.goto("/item/HOM-1");
  await expect(page.getByRole("heading", { name: "Which one?" })).toBeVisible();
  await page.getByRole("link", { name: /Feed the cat/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Feed the cat", exact: true })).toBeVisible();
});

test("an item ref in a description or comment links to that item", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants"]);
  const { db } = getDb();
  const note = addItem(db, user.id, { projectId: home.id, title: "Feed the cat", description: "After HOM-1, not UTF-8 or `HOM-1`." }, "web");
  addComment(db, user.id, note.id, "Same as HOM-1?", "web");
  await page.goto("/board");
  await page.getByRole("button", { name: /^Feed the cat/ }).click();
  const dialog = page.getByRole("dialog");
  // Only the real ref is a link: not UTF-8, nor the one in code.
  await expect(dialog.getByRole("link")).toHaveText(["HOM-1", "HOM-1"]);
  // Opened in place: the page isn't reloaded or navigated, and one dialog shows, not two.
  await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
  await dialog.getByRole("link", { name: "HOM-1" }).first().click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page).toHaveURL(/\/board$/);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});

test("a ref the board hasn't loaded opens by loading the page", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants"]);
  const { db } = getDb();
  // HOM-9 isn't an item, so there's nothing to open in place: the link goes on to its page.
  addItem(db, user.id, { projectId: home.id, title: "Feed the cat", description: "See HOM-9." }, "web");
  await page.goto("/board");
  await page.getByRole("button", { name: /^Feed the cat/ }).click();
  await page.getByRole("dialog").getByRole("link", { name: "HOM-9" }).click();
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("a ref in the board's own dialog opens the other item in its place", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants"]);
  const note = addItem(getDb().db, user.id, { projectId: home.id, title: "Feed the cat", description: "After HOM-1." }, "web");
  // Opened from a link, so it's the board-level dialog that closes and reopens.
  await page.goto(`/item/${note.id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Feed the cat", exact: true })).toBeVisible();
  // A page load would lose this marker (and end on the same dialog).
  await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
  await dialog.getByRole("link", { name: "HOM-1" }).click();
  await expect(dialog.getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});

test("a ref in a comment in Activity opens the item in place of Activity", async ({ page, user }) => {
  const home = user.addList("Home", ["Water plants"]);
  const note = addItem(getDb().db, user.id, { projectId: home.id, title: "Feed the cat" }, "web");
  addComment(getDb().db, user.id, note.id, "Same as HOM-1?", "web");
  await page.goto("/board");
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: /Activity/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "comments" }).click();
  await dialog.getByRole("link", { name: "HOM-1" }).click();
  await expect(dialog.getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(1);
});

test("the Brief's built-in greeting keeps up as items are added", async ({ page, user }) => {
  user.addList("Home");
  await page.goto("/brief");
  // A first, empty day: the welcome (the template here, with no AI).
  await expect(page.getByText(/Welcome to Sidetrack\. This is your Brief/)).toBeVisible();
  await page.getByRole("button", { name: "Add for today" }).click();
  const dialog = page.getByRole("dialog", { name: "New item" });
  await dialog.getByPlaceholder("Add a task…").fill("Call the plumber");
  await dialog.getByPlaceholder("Add a task…").press("Enter");
  // Without a reload, the welcome gives way to a greeting about the day as
  // it is now (its words depend on the time of day).
  await expect(page.getByText(/Welcome to Sidetrack/)).toBeHidden();
  await expect(page.getByRole("heading", { level: 2, name: /E2E\./ })).toBeVisible();
});

test("completes just the top of a three-level checklist, leaving the work under it open", async ({ page, user }) => {
  const home = user.addList("Home");
  const { db } = getDb();
  const cards = addItem(db, user.id, { projectId: home.id, title: "Christmas cards" }, "web");
  addItem(db, user.id, { projectId: home.id, title: "Write cards", parentId: cards.id, subItems: ["Card for Mum"] }, "web");
  await page.goto("/board");
  // The third level shows under the second.
  await expect(row(page, "Card for Mum")).toBeVisible();

  await page
    .locator("[data-item-row]")
    .filter({ has: row(page, "Christmas cards") })
    .getByRole("checkbox", { name: "Complete" })
    .click();
  const ask = page.getByRole("dialog", { name: "Complete “Christmas cards”?" });
  await expect(ask.getByText("2 items under it are still open.")).toBeVisible();
  await ask.getByRole("button", { name: "Just this item" }).click();
  await expect(ask).toBeHidden();

  // Saved as asked: the top is done, and what's under it stays open on the board.
  await page.reload();
  const checked = (title: string) =>
    page.locator("[data-item-row]").filter({ has: row(page, title) }).getByRole("checkbox").first();
  await expect(checked("Christmas cards")).toBeChecked();
  await expect(checked("Write cards")).not.toBeChecked();
  await expect(checked("Card for Mum")).not.toBeChecked();
});

test("asks about the open work under an item marked done yesterday", async ({ page, user }) => {
  const home = user.addList("Home");
  user.addItem(home.id, "Christmas cards", [], undefined, ["Card for Mum"]);
  // Their time zone, which a day it was done is read in.
  const today = user.today();
  // Midday on that day by the browser's clock, so its "Yesterday" is the day
  // before it even when the test runs across the 4am turnover.
  await page.clock.setFixedTime(new Date(`${today}T12:00:00Z`));
  await page.goto("/board");
  const tick = (title: string) =>
    page.locator("[data-item-row]").filter({ has: row(page, title) }).getByRole("checkbox").first();

  await tick("Christmas cards").click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "Yesterday" }).click();
  const ask = page.getByRole("dialog", { name: "Complete “Christmas cards”?" });
  await expect(ask.getByText("1 item under it is still open.")).toBeVisible();
  await ask.getByRole("button", { name: "Just this item" }).click();
  await expect(ask).toBeHidden();

  await page.reload();
  // Finished on an earlier day, it stays on the board while the card under it is open.
  await expect(tick("Christmas cards")).toBeChecked();
  await expect(tick("Card for Mum")).not.toBeChecked();
  // Saved as done yesterday, by their clock, not today.
  const cards = listItems(getDb().db, user.id, home.id, { includeCompleted: true }).find((i) => i.title === "Christmas cards");
  expect(cards?.completedAt && dayOf(cards.completedAt, "Europe/London")).toBe(addDays(today, -1));
});
