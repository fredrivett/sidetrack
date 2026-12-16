import { createAdmin, expect, test } from "./fixtures";

test("only an admin sees everyone's usage", async ({ page, user, browser, baseURL }) => {
  user.addList("Home", ["Water plants", "Fix the gate"]);
  // Dates put off with Later, so the Home Screen card is in front.
  user.putOff("date");

  // Anyone else has no link to it, and finds nothing there.
  await page.goto("/");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Usage" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Debug tools" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByText("Page not found")).toBeVisible();

  // The admin gets there from the account menu.
  const admin = await createAdmin();
  const context = await browser.newContext();
  await admin.signIn(context, baseURL ?? "");
  const adminPage = await context.newPage();
  await adminPage.goto("/");
  await adminPage.getByRole("button", { name: "Account", exact: true }).click();
  await adminPage.getByRole("menuitem", { name: "Usage" }).click();
  await expect(adminPage).toHaveURL(/\/admin$/);
  await expect(adminPage.getByRole("heading", { level: 1, name: "Usage" })).toBeVisible();
  // The new list and its two items, all today.
  const row = adminPage.getByRole("row").filter({ hasText: `@${user.username}` });
  await expect(row.getByText("3 changes")).toBeVisible();
  await expect(row.getByRole("img", { name: "3 changes on 1 of the last 90 days" })).toBeVisible();
  // How far through Get started they are: a list, and nothing dated yet.
  await expect(row.getByText("Get started 1 of 9", { exact: true })).toBeVisible();
  await expect(row.getByText("Next: Add Sidetrack to your Home Screen")).toBeVisible();
  // Opened, each step and where it is for them.
  await row.getByText(/^Get started/).click();
  const step = (title: string) => row.getByRole("listitem").filter({ hasText: title });
  await expect(step("Create your first list")).toContainText("· Done");
  await expect(step("Add Sidetrack to your Home Screen")).toContainText("· Showing, in front");
  await expect(step("Give something a date")).toContainText("· Showing, put off");
  await expect(step("Install Sidetrack on your computer")).toHaveText(/· Showing$/);
  await expect(step("Make something repeat")).toContainText("· Not shown yet");
  await context.close();
});

test("an admin reads the emails someone was sent, without their secret links", async ({ page, user, browser, baseURL }) => {
  // A real send: the user asks for a password reset.
  const asked = await page.request.post("/api/auth/request-password-reset", {
    data: { email: user.email, redirectTo: "/reset-password" },
    // As the Forgot password form sends it: Better Auth checks the origin.
    headers: { Origin: baseURL ?? "" },
  });
  expect(asked.status()).toBe(200);

  const admin = await createAdmin();
  const context = await browser.newContext();
  await admin.signIn(context, baseURL ?? "");
  const adminPage = await context.newPage();
  await adminPage.goto("/admin");
  const row = adminPage.getByRole("row").filter({ hasText: `@${user.username}` });
  await row.getByRole("link", { name: "Emails sent to E2E User" }).click();
  await expect(adminPage.getByRole("heading", { name: `Emails to ${user.email}` })).toBeVisible();
  await adminPage.getByText("Reset your Sidetrack password").click();
  await expect(adminPage.getByText("Reset it here: [link removed]")).toBeVisible();
  await expect(adminPage.getByText("/reset-password/")).toHaveCount(0);
  await context.close();
});

test("an admin turns on React Scan to see what re-renders, and off again", async ({ browser, baseURL }) => {
  const admin = await createAdmin();
  const context = await browser.newContext();
  await admin.signIn(context, baseURL ?? "");
  const page = await context.newPage();
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Account", exact: true });
  const scan = page.getByRole("menuitemcheckbox", { name: "React Scan" });
  // Its toolbar, which counts frames per second.
  const toolbar = page.getByText("FPS", { exact: true });

  // It's in the account menu's Debug tools.
  const open = async () => {
    await menu.click();
    await page.getByRole("menuitem", { name: "Debug tools" }).click();
  };

  // On, it hooks into React as the page loads again.
  await open();
  await expect(scan).not.toBeChecked();
  await scan.click();
  await expect(toolbar).toBeVisible();
  await open();
  await expect(scan).toBeChecked();

  // And it stays off once turned off.
  await scan.click();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();
  await expect(toolbar).toHaveCount(0);
  await context.close();
});
