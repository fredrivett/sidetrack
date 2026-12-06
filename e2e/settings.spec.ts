import { createApiKey } from "@/core/api-keys";
import { getDb } from "@/core/db";
import { expect, test } from "./fixtures";

test("moves between settings with the sidebar on desktop", async ({ page, user }) => {
  void user;
  await page.goto("/brief");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Notifications" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Settings" });
  await expect(nav.getByRole("link", { name: "Notifications" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Spaces" }).click();
  await expect(page).toHaveURL(/\/settings\/spaces$/);
  await expect(page.getByRole("heading", { level: 1, name: "Spaces" })).toBeVisible();
  await expect(page).toHaveTitle("Spaces · Sidetrack");
  await expect(nav.getByRole("link", { name: "Spaces" })).toHaveAttribute("aria-current", "page");
});

test("moves between settings through the Settings page on a phone", async ({ page, user }) => {
  void user;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  // No sidebar on a phone: the index lists every page instead.
  await expect(page.getByRole("navigation", { name: "Settings" })).toBeHidden();
  await page.getByRole("link", { name: /^Profile/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Profile" })).toBeVisible();

  // Back goes to the Settings page, and from there to the board.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.getByRole("link", { name: "Back to board" }).click();
  await expect(page).toHaveURL(/\/brief$/);
});

test("turns mention emails off, and keeps it off", async ({ page, user }) => {
  void user;
  await page.goto("/settings/notifications");
  await page.getByRole("button", { name: "Mention emails" }).click();
  await page.getByRole("menuitemradio", { name: /^Off/ }).click();
  await expect(page.getByRole("button", { name: "Mention emails" })).toHaveText(/Off/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Mention emails" })).toHaveText(/Off/);
});

test("revokes an API key from its right-click menu", async ({ page, user }) => {
  createApiKey(getDb().db, user.id, "Laptop script", "web");
  await page.goto("/settings/keys");
  await page.getByText("Laptop script").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Revoke key" }).click();
  await page.getByRole("menuitem", { name: "Confirm revoke?" }).click();
  await expect(page.getByText("Laptop script")).toBeHidden();
  await page.reload();
  await expect(page.getByText("No keys yet.")).toBeVisible();
});

test("switches to the dark theme from ⌘K, and keeps it", async ({ page, user }) => {
  void user;
  await page.goto("/brief");
  // The server's page shows the Brief before the keys work: press until it
  // opens, and only while it's closed, as ⌘K also closes it.
  const search = page.getByPlaceholder("Search commands, lists, items…");
  await expect(async () => {
    if (!(await search.isVisible())) await page.keyboard.press("ControlOrMeta+k");
    await expect(search).toBeVisible({ timeout: 500 });
  }).toPass();
  await search.fill("dark");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
