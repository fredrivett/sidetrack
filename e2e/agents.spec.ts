import { expect, test } from "./fixtures";

test("makes a key for Claude Code and shows the command with it filled in", async ({ page, user }) => {
  void user;
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Claude Code" }).click();
  await page.getByRole("button", { name: "Make a key" }).click();
  await expect(page.getByLabel("Claude Code Command")).toHaveText(
    /^claude mcp add --transport http --scope user sidetrack http\S+\/mcp --header "Authorization: Bearer sk_[0-9a-f]{64}"$/,
  );

  // Listed under Your agents.
  await page.reload();
  await expect(page.getByRole("listitem", { name: "Claude Code" })).toContainText(/Key sk_[0-9a-f]{8}…/);
});

test("makes a named key that acts as you under Custom, as for Amp", async ({ page, user }) => {
  void user;
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByLabel("Key name").fill("Amp");
  await page.getByRole("button", { name: "Make a key" }).click();
  await expect(page.getByLabel("Custom Header")).toHaveText(/^Authorization: Bearer sk_[0-9a-f]{64}$/);

  await page.reload();
  await expect(page.getByRole("listitem", { name: "Amp" })).toContainText(/Key sk_[0-9a-f]{8}….*acts as you/);
});

test("makes an agent of your own with no delivery URL, showing only its key", async ({ page, user }) => {
  user.addList("Garden");
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByRole("radio", { name: /As its own agent/ }).click();
  await page.getByLabel("Name", { exact: true }).fill("Amp");
  await page.getByLabel("Handle").fill("amp");
  // An agent on no list sees nothing, so it waits for one.
  await expect(page.getByRole("button", { name: "Make agent" })).toBeDisabled();
  await page.getByRole("region", { name: "Add an agent" }).getByRole("checkbox", { name: "Garden" }).click();
  await page.getByRole("button", { name: "Make agent" }).click();
  await expect(page.getByText("Copy Amp's key now. It won't be shown again.")).toBeVisible();
  await expect(page.getByText(/^sk_[0-9a-f]{64}$/)).toBeVisible();
  await expect(page.getByText(/^Signing secret/)).toBeHidden();
  await page.getByRole("button", { name: "I've copied it" }).click();
  await expect(page.getByRole("listitem", { name: "Amp" })).toContainText(/on 1 list · calls in with its key/);
});

test("makes an agent on the lists picked for it, shows its key once, and changes its lists from its row", async ({ page, user }) => {
  user.addList("Sidetrack");
  user.addList("Home");
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByRole("radio", { name: /As its own agent/ }).click();
  await page.getByLabel("Name", { exact: true }).fill("Claude");
  await page.getByLabel("Handle").fill("claude");
  await page.getByLabel("Delivery URL").fill("https://hooks.example.com/claude");
  await page.getByRole("region", { name: "Add an agent" }).getByRole("checkbox", { name: "Sidetrack" }).click();
  await page.getByRole("button", { name: "Make agent" }).click();

  // The key and secret, shown once.
  await expect(page.getByText(/^sk_[0-9a-f]{64}$/)).toBeVisible();
  await page.getByRole("button", { name: "I've copied them" }).click();
  await expect(page.getByText(/^sk_[0-9a-f]{64}$/)).toBeHidden();

  // Made on Sidetrack; its row opens to its lists, where Home is added.
  const row = page.getByRole("listitem", { name: "Claude" });
  await expect(row).toContainText("on 1 list");
  await row.getByRole("button", { name: /^Claude @/, expanded: false }).click();
  await expect(row.getByRole("checkbox", { name: "Sidetrack" })).toBeChecked();
  await row.getByRole("checkbox", { name: "Home" }).click();
  await expect(row).toContainText("on 2 lists");

  await page.reload();
  await expect(row).toContainText("on 2 lists");
});

test("makes Cursor its own agent on the lists picked for it", async ({ page, user }) => {
  user.addList("Sidetrack");
  user.addList("Home");
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "Cursor" }).click();
  await page.getByRole("radio", { name: /As its own agent/ }).click();
  await page.getByRole("checkbox", { name: "Sidetrack" }).click();
  await page.getByRole("button", { name: "Make agent" }).click();
  await expect(page.getByLabel("Cursor mcp.json")).toContainText(/sk_[0-9a-f]{64}/);

  await page.reload();
  const row = page.getByRole("listitem", { name: "Cursor" });
  await expect(row).toContainText("on 1 list");
  await row.getByRole("button", { name: /^Cursor @/, expanded: false }).click();
  await expect(row.getByRole("checkbox", { name: "Sidetrack" })).toBeChecked();
  await expect(row.getByRole("checkbox", { name: "Home" })).not.toBeChecked();
});

test("approves a repository an agent proposed, from its notification", async ({ page, user }) => {
  const list = user.addList("Sidetrack");
  user.proposeRepository(list.id, "acme/web");
  await page.goto("/board");
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByRole("button", { name: /Claude Code, acting as you, asked for your approval: setting the repository of Sidetrack to acme\/web/ }).click();
  await expect(page.getByRole("heading", { name: "Approve this change?" })).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("heading", { name: "Approved" })).toBeVisible();

  // Saved: the list has it.
  await page.goto("/board");
  await page.getByRole("button", { name: "List options" }).click();
  await page.getByRole("menuitem", { name: "List details" }).click();
  await expect(page.getByRole("dialog", { name: "Sidetrack" })).toContainText("acme/web");
});
