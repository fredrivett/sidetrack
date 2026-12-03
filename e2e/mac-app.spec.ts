import { getDb } from "@/core/db";
import { listItems } from "@/core/items";
import { listNotifications } from "@/core/notifications";
import { createPerson, expect, test } from "./fixtures";

test("in the Mac app, the board keeps the Dock badge at its unread count", async ({ page, user }) => {
  // Jo shares a list with the user, who's told.
  const jo = await createPerson();
  jo.shareList("Home", ["Feed the cat"], user.id, user.username, "editor");
  const unread = listNotifications(getDb().db, user.id).filter((n) => n.readAt === null).length;
  expect(unread).toBeGreaterThan(0);
  // The Mac app's message handler, which isn't ours to run here.
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    Object.assign(window, {
      sent,
      webkit: { messageHandlers: { sidetrack: { postMessage: (m: unknown) => sent.push(m) } } },
    });
  });
  const lastSent = () => page.evaluate(() => (window as unknown as { sent: unknown[] }).sent.at(-1));

  await page.goto("/board");
  await expect.poll(lastSent).toEqual({ type: "setBadge", count: unread });
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByRole("button", { name: "Mark all seen" }).click();
  await expect.poll(lastSent).toEqual({ type: "setBadge", count: 0 });
  // Saved, so a fresh board says 0 too.
  await expect.poll(() => listNotifications(getDb().db, user.id).filter((n) => n.readAt === null).length).toBe(0);
  await page.reload();
  await expect.poll(lastSent).toEqual({ type: "setBadge", count: 0 });
});

test("a change made in the Mac app says so in its history, and lists the Mac in Settings", async ({ page, user, baseURL }) => {
  const home = user.addList("Home");
  // Settings → Devices is hidden until the user has a device.
  const settingsNav = page.getByRole("navigation", { name: "Settings" });
  await page.goto("/settings");
  await expect(settingsNav.getByRole("link", { name: "Notifications" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Devices/ })).toHaveCount(0);

  // The cookie the app sets (apps/mac/Sidetrack/Device.swift).
  const query = new URLSearchParams({ kind: "mac", id: "6F9619FF-8B86-D011-B42D-00C04FC964FF", name: "Studio Mac", version: "0.1.0 (1)" });
  await page.context().addCookies([{ name: "sidetrack-app", value: encodeURIComponent(query.toString()), url: baseURL }]);
  await page.goto("/quick-add");
  const dialog = page.getByRole("dialog", { name: "New item" });
  await dialog.getByPlaceholder("Add a task…").fill("Water plants");
  await dialog.getByRole("combobox", { name: "List" }).click();
  await page.getByRole("option", { name: "Home" }).click();
  await dialog.getByPlaceholder("Add a task…").press("Enter");
  await expect(page).toHaveURL(/\/brief$/);

  const [item] = listItems(getDb().db, user.id, home.id);
  await page.goto(`/item/${item.id}`);
  await page.getByRole("button", { name: "Activity" }).click();
  await expect(page.getByText(/from the Mac app on Studio Mac/)).toBeVisible();

  await page.goto("/settings");
  await settingsNav.getByRole("link", { name: "Devices" }).click();
  await expect(page.getByRole("heading", { name: "Devices" })).toBeVisible();
  await expect(page.getByText("Studio Mac")).toBeVisible();
  await expect(page.getByText(/Mac app 0\.1\.0 \(1\)/)).toBeVisible();
});
