import { createHash, randomBytes, randomUUID } from "node:crypto";
import { oauthClientResources, oauthClients } from "@/core/auth-schema";
import { getDb } from "@/core/db";
import { expect, test } from "./fixtures";

// An app connecting to /mcp by OAuth, as claude.ai and ChatGPT do: sign in,
// press Allow, swap the code for a token, call a tool with it. The app is
// registered straight in the database: real ones identify themselves with a
// metadata document on their own public domain, which a test can't serve.

const CALLBACK = "http://127.0.0.1:8799/callback";

test("an app connects by signing in and pressing Allow, uses /mcp, and stops once disconnected", async ({ page, request, user, baseURL }) => {
  user.addList("Garden");
  const resource = `${baseURL}/mcp`;
  const clientId = `e2e-app-${randomUUID()}`;
  const now = new Date();
  const { db } = getDb();
  db.insert(oauthClients)
    .values({
      id: clientId,
      clientId,
      name: "E2E App",
      redirectUris: JSON.stringify([CALLBACK]),
      tokenEndpointAuthMethod: "none",
      grantTypes: JSON.stringify(["authorization_code", "refresh_token"]),
      responseTypes: JSON.stringify(["code"]),
      requirePKCE: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  db.insert(oauthClientResources).values({ id: clientId, clientId, resourceId: resource, createdAt: now }).run();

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
  await expect(page.getByRole("heading", { name: "Connect E2E App?" })).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText("Connected")).toBeVisible();
  const code = callback?.searchParams.get("code");
  expect(code).toBeTruthy();

  // From the app's own server, as real ones do: no browser cookies.
  const token = await request.post("/api/auth/oauth2/token", {
    form: { grant_type: "authorization_code", code: code ?? "", redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier, resource },
  });
  expect(token.ok(), await token.text()).toBe(true);
  const { access_token } = (await token.json()) as { access_token: string };

  const call = await request.post("/mcp", {
    headers: { authorization: `Bearer ${access_token}`, accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_lists", arguments: {} } },
  });
  expect(call.status()).toBe(200);
  expect(JSON.stringify(await call.json())).toContain("Garden");

  // Disconnecting it from Agents stops the same token at once.
  await page.goto("/settings/agents");
  const apps = page.getByRole("region", { name: "Connected apps" });
  await expect(apps.getByText("E2E App")).toBeVisible();
  await apps.getByRole("button", { name: "Disconnect" }).click();
  await apps.getByRole("button", { name: "Confirm?" }).click();
  await expect(page.getByRole("region", { name: "Connected apps" })).toBeHidden();
  await page.reload();
  await expect(page.getByText("E2E App")).toBeHidden();
  const after = await request.post("/mcp", {
    headers: { authorization: `Bearer ${access_token}`, accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
  });
  expect(after.status()).toBe(401);
});
