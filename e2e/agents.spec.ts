import { expect, test } from "./fixtures";

test("makes a key for Claude Code and shows the command with it filled in", async ({ page, user }) => {
  void user;
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Claude Code" }).click();
  await page.getByRole("button", { name: "Make a key" }).click();
  await expect(page.getByLabel("Claude Code Command")).toHaveText(
    /^claude mcp add --transport http sidetrack http\S+\/mcp \\\s+--header "Authorization: Bearer sk_[0-9a-f]{64}"$/,
  );

  await page.goto("/settings/keys");
  await expect(page.getByText("Claude Code", { exact: true })).toBeVisible();
});

test("makes an agent, shows its key once, and joins it to a list", async ({ page, user }) => {
  user.addList("Sidetrack");
  await page.goto("/settings/agents");
  await page.getByLabel("Name").fill("Claude");
  await page.getByLabel("Handle").fill("claude");
  await page.getByLabel("Delivery URL").fill("https://hooks.example.com/claude");
  await page.getByRole("button", { name: "Make agent" }).click();

  // The key and secret, shown once.
  await expect(page.getByText(/^sk_[0-9a-f]{64}$/)).toBeVisible();
  await page.getByRole("button", { name: "I've copied them" }).click();
  await expect(page.getByText(/^sk_[0-9a-f]{64}$/)).toBeHidden();

  await page.getByRole("button", { name: "Join a list…" }).click();
  await page.getByRole("menuitem", { name: /Sidetrack/ }).click();
  await expect(page.getByRole("button", { name: "Take Claude off Sidetrack" })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Claude", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Take Claude off Sidetrack" })).toBeVisible();
});
