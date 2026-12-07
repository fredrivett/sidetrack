import { expect, test } from "./fixtures";

test("signs in with email and password, and out again", async ({ page, user }) => {
  user.addList("Home", ["Water plants"]);
  await page.context().clearCookies();
  await page.goto("/board");
  await expect(page).toHaveURL(/\/login\?next=%2Fboard$/);
  await page.getByRole("textbox", { name: "Email" }).fill(user.email);
  await page.getByRole("textbox", { name: "Password" }).fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Back where they were headed.
  await expect(page.getByRole("button", { name: "Water plants", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/board/);

  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/(login|welcome)?$|\/login/);
  await page.goto("/board");
  await expect(page).toHaveURL(/\/login/);
});

test("turns away a wrong password", async ({ page, user }) => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Email" }).fill(user.email);
  await page.getByRole("textbox", { name: "Password" }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("signs up from scratch, and starts a first list and item", async ({ page }) => {
  // A first name nobody else in the run has, so its handle is free.
  const first = `Dot${Math.random().toString(36).slice(2, 10)}`;
  await page.goto("/login?mode=sign-up");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(`${first} Vaughan`);
  // The username follows the name until it's typed over.
  await expect(page.getByRole("textbox", { name: "Username" })).toHaveValue(first.toLowerCase());
  await page.getByRole("textbox", { name: "Email" }).fill(`${first.toLowerCase()}@sidetrack.test`);
  await page.getByRole("textbox", { name: "Password" }).fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();

  // A welcome, not a goodnight, on the first empty day.
  await expect(page.getByText(/Welcome to Sidetrack\. This is your Brief/)).toBeVisible();
  await page.getByRole("button", { name: "Add a list" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Home");
  await page.getByRole("button", { name: "Create" }).click();
  // Making it shows it on the board; back to the Brief to add for today.
  await expect(page).toHaveURL(/\/board/);
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Brief" }).click();

  // With one list, New item adds to it without asking which.
  await page.getByRole("button", { name: "Add something for today" }).click();
  await expect(page.getByRole("combobox", { name: "List" })).toHaveText(/Home/);
  await page.getByRole("textbox", { name: "Title" }).fill("Call the plumber");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "New item" })).toBeHidden();
  await page.reload();
  // Its row, not the greeting, which can name it too.
  await expect(page.locator("[data-item-row]").getByRole("button", { name: /^Call the plumber/ })).toBeVisible();
});
