import { createHash, randomBytes, randomUUID } from "node:crypto";
import { oauthClientResources, oauthClients } from "@/core/auth-schema";
import { getDb } from "@/core/db";
import { expect, test } from "./fixtures";

// An app connecting to /mcp by OAuth, as claude.ai and ChatGPT do: sign in,
// press Allow, swap the code for a token, call a tool with it. The app is
// registered straight in the database: real ones identify themselves with a
// metadata document on their own public domain, which a test can't serve.

const CALLBACK = "http://127.0.0.1:8799/callback";

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];
type Request = Parameters<Parameters<typeof test>[2]>[0]["request"];

/**
 * Register `clientId` and connect it as the signed-in user, as claude.ai
 * does: sign in, press Allow, swap the code for a token. Returns the token.
 */
async function connect(page: Page, request: Request, resource: string, clientId: string, name: string): Promise<string> {
  const now = new Date();
  const { db } = getDb();
  db.insert(oauthClients)
    .values({
      id: clientId,
      clientId,
      name,
      redirectUris: JSON.stringify([CALLBACK]),
      tokenEndpointAuthMethod: "none",
      grantTypes: JSON.stringify(["authorization_code", "refresh_token"]),
      responseTypes: JSON.stringify(["code"]),
      requirePKCE: true,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .run();
  db.insert(oauthClientResources).values({ id: clientId, clientId, resourceId: resource, createdAt: now }).onConflictDoNothing().run();

  // The app's callback isn't ours: answer it, keeping the code it's sent.
  let callback: URL | undefined;
  await page.route(`${CALLBACK}**`, (route) => {
    callback = new URL(route.request().url());
    return route.fulfill({ body: "Connected" });
  });

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const authorize = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    scope: "openid offline_access",
    state: "s1",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource,
  });
  await page.goto(`/api/auth/oauth2/authorize?${authorize}`);
  await expect(page.getByRole("heading", { name: `Connect ${name}?` })).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText("Connected")).toBeVisible();
  const code = callback?.searchParams.get("code");
  expect(code).toBeTruthy();

  // From the app's own server, as real ones do: no browser cookies.
  const token = await request.post("/api/auth/oauth2/token", {
    form: { grant_type: "authorization_code", code: code ?? "", redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier, resource },
  });
  expect(token.ok(), await token.text()).toBe(true);
  return ((await token.json()) as { access_token: string }).access_token;
}

/** The token's call to list_lists, as text. */
async function listLists(request: Request, token: string): Promise<string> {
  const call = await request.post("/mcp", {
    headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_lists", arguments: {} } },
  });
  expect(call.status()).toBe(200);
  return JSON.stringify(await call.json());
}

test("an app connects by signing in and pressing Allow, uses /mcp, and stops once disconnected", async ({ page, request, user, baseURL }) => {
  user.addList("Garden");
  const access_token = await connect(page, request, `${baseURL}/mcp`, `e2e-app-${randomUUID()}`, "E2E App");
  expect(await listLists(request, access_token)).toContain("Garden");

  // Disconnecting it from Agents stops the same token at once.
  await page.goto("/settings/agents");
  const app = page.getByRole("listitem", { name: "E2E App" });
  await expect(app).toBeVisible();
  await app.getByRole("button", { name: "Disconnect" }).click();
  await app.getByRole("button", { name: "Confirm?" }).click();
  await expect(app).toBeHidden();
  await page.reload();
  await expect(page.getByText("E2E App")).toBeHidden();
  const after = await request.post("/mcp", {
    headers: { authorization: `Bearer ${access_token}`, accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
  });
  expect(after.status()).toBe(401);
});

test("claude.ai switches to its own agent once connected, and its token then sees only that agent's lists", async ({ page, request, user, baseURL }) => {
  user.addList("Garden");
  user.addList("Taxes");
  user.addList("Recipes");
  // claude.ai's real client id: the app is known by its host.
  const token = await connect(page, request, `${baseURL}/mcp`, "https://claude.ai/oauth/mcp-oauth-client-metadata", "Claude");
  expect(await listLists(request, token)).toContain("Taxes");

  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "claude.ai" }).click();
  await expect(page.getByText("claude.ai is connected, acting as you")).toBeVisible();
  await page.getByRole("radio", { name: /As its own agent/ }).click();
  await page.getByRole("checkbox", { name: "Garden" }).click();
  await page.getByRole("button", { name: "Switch to its own agent" }).click();
  await expect(page.getByText("claude.ai is connected, acting as its own agent on 1 list")).toBeVisible();

  // The same token, no new sign-in: now the agent, on Garden alone.
  const lists = await listLists(request, token);
  expect(lists).toContain("Garden");
  expect(lists).not.toContain("Taxes");

  // Its lists stay in the tile, each tick saving on its own.
  const tile = page.getByRole("region", { name: "Add an agent" });
  await tile.getByRole("checkbox", { name: "Taxes" }).click();
  await expect(page.getByText("claude.ai is connected, acting as its own agent on 2 lists")).toBeVisible();
  const ticked = await listLists(request, token);
  expect(ticked).toContain("Taxes");
  // Never ticked, so the agent still can't see it.
  expect(ticked).not.toContain("Recipes");

  // And back to acting as the person, still connected.
  await page.getByRole("radio", { name: /As you/ }).click();
  await page.getByRole("button", { name: "Switch to acting as you" }).click();
  await expect(page.getByText("claude.ai is connected, acting as you")).toBeVisible();
  // Recipes is the agent's blind spot, so seeing it proves the token is Fred's again.
  expect(await listLists(request, token)).toContain("Recipes");
});
