import { getDb } from "@/core/db";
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
