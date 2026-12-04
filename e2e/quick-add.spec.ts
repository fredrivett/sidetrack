import type { Page } from "@playwright/test";
import { getDb } from "@/core/db";
import { listItems } from "@/core/items";
import { getItemSource } from "@/core/sources";
import { expect, test } from "./fixtures";

/** What the page sent the Mac app's stand-in, but the panel's sizes. */
function sentBesidesResizes(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { sent: { type: string }[] }).sent.filter((m) => m.type !== "resize"),
  );
}

/** Types an item into Quick add's New item, on `list`, and adds it with Return. */
async function addItem(page: Page, title: string, list: string) {
  const dialog = page.getByRole("dialog", { name: "New item" });
  await dialog.getByPlaceholder("Add a task…").fill(title);
  await dialog.getByRole("combobox", { name: "List" }).click();
  await page.getByRole("option", { name: list }).click();
  await dialog.getByPlaceholder("Add a task…").press("Enter");
}

test("signs in to Quick add, adds an item, and goes on to the board", async ({ page, user }) => {
  user.addList("Home");
  await page.context().clearCookies();
  await page.goto("/quick-add");
  await expect(page).toHaveURL(/\/login\?next=%2Fquick-add$/);
  await page.getByRole("textbox", { name: "Email" }).fill(user.email);
  await page.getByRole("textbox", { name: "Password" }).fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Back at New item, open and ready to type in, on its own card.
  await expect(page).toHaveURL(/\/quick-add$/);
  const card = page.getByRole("dialog", { name: "New item" });
  // Opaque: a colour with any transparency is written with its alpha.
  const fill = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fill).not.toMatch(/\/|rgba\(|transparent/);
  // Its footer has no band of its own, and Add item, not ready, is the
  // button's usual faded self.
  expect(await card.locator("[data-dialog-footer]").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    "rgba(0, 0, 0, 0)",
  );
  expect(await card.getByRole("button", { name: "Add item" }).evaluate((el) => getComputedStyle(el).opacity)).toBe("0.5");
  await expect(page.getByPlaceholder("Add a task…")).toBeFocused();
  await addItem(page, "Water plants", "Home");
  // Without the Mac app, it goes on to the Brief once added.
  await expect(page).toHaveURL(/\/brief$/);
  await page.goto("/board");
  await expect(page.getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
});

test("in the Mac app, adding an item hides the panel and starts a fresh one", async ({ page, user }) => {
  const home = user.addList("Home");
  // The Mac app's message handler, which isn't ours to run here.
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, {
      sent,
      webkit: { messageHandlers: { sidetrack: { postMessage: (m: unknown) => sent.push(m) } } },
    });
  });
  await page.goto("/quick-add");
  await addItem(page, "Water plants", "Home");

  await expect.poll(() => sentBesidesResizes(page)).toEqual([
    { type: "closePanel" },
  ]);
  // Ready for the next time the panel opens, on the same page.
  await expect(page).toHaveURL(/\/quick-add$/);
  await expect(page.getByPlaceholder("Add a task…")).toHaveValue("");
  expect(listItems(getDb().db, user.id, home.id).map((i) => i.title)).toEqual(["Water plants"]);
});

test("shown again after a deploy, Quick add moves onto it, keeping what's typed", async ({ page, user }) => {
  user.addList("Home");
  await page.goto("/quick-add");
  await page.getByPlaceholder("Add a task…").fill("Book dentist");
  await page.evaluate(() => Object.assign(window, { e2eMarker: true }));

  // The server is now on a newer deploy, and the panel is shown again.
  await page.route("/api/version", (route) => route.fulfill({ body: "a-newer-deploy" }));
  const reloaded = page.waitForEvent("load");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await reloaded;
  expect(await page.evaluate(() => "e2eMarker" in window)).toBe(false);
  await expect(page.getByPlaceholder("Add a task…")).toHaveValue("Book dentist");
});

test("in the Mac app, opening the added item asks the app to open it by id", async ({ page, user }) => {
  const home = user.addList("Home");
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, {
      sent,
      webkit: { messageHandlers: { sidetrack: { postMessage: (m: unknown) => sent.push(m) } } },
    });
  });
  await page.goto("/quick-add");
  const dialog = page.getByRole("dialog", { name: "New item" });
  await dialog.getByPlaceholder("Add a task…").fill("Water plants");
  await dialog.getByRole("combobox", { name: "List" }).click();
  await page.getByRole("option", { name: "Home" }).click();
  // Stays open, so its toast does too.
  await dialog.getByRole("button", { name: "Add & create more" }).click();
  await page.getByRole("button", { name: "Added “Water plants”" }).click();

  const [item] = listItems(getDb().db, user.id, home.id);
  await expect.poll(() => sentBesidesResizes(page)).toEqual([
    { type: "openItem", id: item.id },
  ]);
});

test("a screenshot pasted into Quick add is kept with the item", async ({ page, user }) => {
  const home = user.addList("Home");
  await page.goto("/quick-add");
  const dialog = page.getByRole("dialog", { name: "New item" });
  const title = dialog.getByPlaceholder("Add a task…");
  // A screenshot on the clipboard, as ⌘V pastes one.
  await title.evaluate(async (input) => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#c33";
    context.fillRect(0, 0, 400, 300);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"));
    const data = new DataTransfer();
    data.items.add(new File([blob], "screenshot.png", { type: "image/png" }));
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(dialog.getByRole("button", { name: "Remove screenshot" })).toBeVisible();
  await title.fill("Fix this");
  await dialog.getByRole("combobox", { name: "List" }).click();
  await page.getByRole("option", { name: "Home" }).click();
  await title.press("Enter");
  await expect(page).toHaveURL(/\/brief$/);

  // Saved with it, and shown in its details.
  const [item] = listItems(getDb().db, user.id, home.id);
  expect(getItemSource(getDb().db, user.id, item.id)).toMatchObject({ kind: "screenshot" });
  await page.goto(`/item/${item.id}`);
  const shot = page.getByRole("img", { name: "The screenshot it was added with" });
  await expect(shot).toBeVisible();
  await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(400);
});

test("in the Mac app, showing the panel puts the caret in the title, and the panel fits the dialog", async ({ page, user }) => {
  user.addList("Home");
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, {
      sent,
      webkit: { messageHandlers: { sidetrack: { postMessage: (m: unknown) => sent.push(m) } } },
    });
    // What the app sets on the panel's page as <html> is made (WebPage.swift),
    // which hasn't been yet when this runs.
    new MutationObserver((_, observer) => {
      if (!document.documentElement) return;
      document.documentElement.dataset.macApp = "quick-add";
      observer.disconnect();
    }).observe(document, { childList: true });
  });
  await page.goto("/quick-add");
  const dialog = page.getByRole("dialog", { name: "New item" });
  const title = dialog.getByPlaceholder("Add a task…");
  await expect(title).toBeFocused();

  // Focus elsewhere, as WebKit leaves it when the hidden panel is shown.
  await dialog.getByRole("button", { name: "Cancel" }).focus();
  await expect(title).not.toBeFocused();
  // What the app sends as it shows the panel (WebPage.didShow).
  await page.evaluate(() => dispatchEvent(new Event("sidetrack:shown")));
  await expect(title).toBeFocused();

  // The panel is the dialog's card: the dialog's own fill is the checklist's
  // surface, the frosted part at 78%, so the blur shows through a little.
  const bodyFill = await dialog.evaluate((card) => getComputedStyle(card).backgroundColor);
  expect(bodyFill).toMatch(/\/ 0\.78\)$|, 0\.78\)$/);
  // Its outline buttons' fill, translucent too.
  const cancelFill = await dialog
    .getByRole("button", { name: "Cancel" })
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(cancelFill).toMatch(/\/ 0\.8\)$|, 0\.8\)$/);
  // The footer is a band like the pinned header, framing the checklist.
  const headerBand = await dialog
    .locator("[data-pinned-header] > :first-child")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(headerBand).not.toBe("rgba(0, 0, 0, 0)");
  expect(headerBand).not.toBe(bodyFill);
  expect(await dialog.locator("[data-dialog-footer]").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    headerBand,
  );
  // Add item, not ready yet: the enabled button's own fill, faded.
  const add = dialog.getByRole("button", { name: "Add item" });
  await expect(add).toBeDisabled();
  const [addFill, addOpacity, primary] = await add.evaluate((el) => {
    const probe = document.createElement("div");
    probe.style.background = "var(--primary)";
    el.parentElement!.append(probe);
    const primary = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return [getComputedStyle(el).backgroundColor, getComputedStyle(el).opacity, primary];
  });
  expect(addFill).toBe(primary);
  expect(addOpacity).toBe("0.4");
  // The panel's height: the dialog's.
  const heights = () =>
    page.evaluate(() =>
      (window as unknown as { sent: { type: string; height?: number }[] }).sent
        .filter((m) => m.type === "resize")
        .map((m) => m.height!),
    );
  const fits = () => dialog.evaluate((card: HTMLElement) => card.offsetHeight);
  await expect.poll(async () => (await heights()).at(-1)).toBe(await fits());
  const before = (await heights()).at(-1)!;
  // A longer description grows it, and clearing it shrinks it back.
  const description = dialog.getByRole("textbox", { name: "Description" });
  await description.fill("one\ntwo\nthree\nfour\nfive");
  await expect.poll(async () => (await heights()).at(-1)!).toBeGreaterThan(before);
  expect((await heights()).at(-1)).toBe(await fits());
  await description.fill("");
  await expect.poll(async () => (await heights()).at(-1)).toBe(before);
});

test("in the Mac app, a menu opens below the panel, which grows to show it", async ({ page, user }) => {
  for (const name of ["Home", "Garden", "Car", "Taxes", "Holiday", "Books", "Music", "Bike"]) {
    user.addList(name);
  }
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, {
      sent,
      webkit: { messageHandlers: { sidetrack: { postMessage: (m: unknown) => sent.push(m) } } },
    });
    new MutationObserver((_, observer) => {
      if (!document.documentElement) return;
      document.documentElement.dataset.macApp = "quick-add";
      observer.disconnect();
    }).observe(document, { childList: true });
  });
  const resizes = () =>
    page.evaluate(() =>
      (window as unknown as { sent: { type: string; height: number; overflow?: number }[] }).sent.filter(
        (m) => m.type === "resize",
      ),
    );
  // The panel's width.
  await page.setViewportSize({ width: 576, height: 720 });
  await page.goto("/quick-add");
  const dialog = page.getByRole("dialog", { name: "New item" });
  await expect(dialog.getByPlaceholder("Add a task…")).toBeFocused();
  // The window is the dialog's height, as the app makes it, and the screen
  // has 900pt below its top, as the app says as it shows it.
  await expect.poll(async () => (await resizes()).length).toBeGreaterThan(0);
  const height = (await resizes()).at(-1)!.height;
  await page.setViewportSize({ width: 576, height });
  await page.evaluate(() => dispatchEvent(new CustomEvent("sidetrack:shown", { detail: { room: 900 } })));

  await dialog.getByRole("combobox", { name: "List" }).click();
  const menu = page.locator('[data-slot$="-content"][data-side][data-open]');
  await expect(menu.getByRole("option", { name: "Bike" })).toBeVisible();
  // Below its trigger, whole, rather than flipped above it or squeezed into
  // the window: it reaches past the window's bottom, and the page says how far.
  await expect(menu).toHaveAttribute("data-side", "bottom");
  // Where Base UI put it: its Positioner's box, which its opening animation
  // doesn't scale.
  const placed = () => menu.evaluate((el) => el.parentElement!.getBoundingClientRect().toJSON() as DOMRect);
  const box = await placed();
  expect(box.y + box.height).toBeGreaterThan(height);
  await expect.poll(async () => (await resizes()).at(-1)!.overflow ?? 0).toBeGreaterThan(0);
  const { overflow } = (await resizes()).at(-1)!;
  expect((await resizes()).at(-1)!.height).toBe(height);
  expect(overflow).toBeGreaterThanOrEqual(Math.ceil(box.y + box.height) - height);
  expect(overflow).toBeLessThan(900 - height);
  // The app grows the window by as much: the menu stays where it is, and the
  // page doesn't scroll.
  await page.setViewportSize({ width: 576, height: height + overflow! });
  await expect(menu).toHaveAttribute("data-side", "bottom");
  expect((await placed()).y).toBeCloseTo(box.y, 0);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  // Closed, the window goes back to the dialog's height.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect.poll(async () => (await resizes()).at(-1)).toEqual({ type: "resize", height });
});
