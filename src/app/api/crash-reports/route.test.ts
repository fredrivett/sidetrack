import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "@/core/projects";
import { auditLog, items } from "@/core/schema";
import { createTestDb, createTestUser } from "@/core/test-helpers";
import { POST } from "./route";

// A real in-memory DB; only the framework seams (session, cookies, env) are stubbed.
const ctx = vi.hoisted(() => ({ db: null as unknown, viewer: "", cookie: "", listId: "" }));
vi.mock("@/auth/session", () => ({
  getCurrentSession: async () => (ctx.viewer ? { user: { id: ctx.viewer } } : null),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (ctx.cookie ? { value: ctx.cookie } : undefined) }),
}));
vi.mock("@/core/db", () => ({ getDb: () => ({ db: ctx.db }) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ FEEDBACK_LIST_ID: ctx.listId || undefined }) }));

type Db = ReturnType<typeof createTestDb>["db"];
let db: Db;
const HOST = "sidetrack.example";
/** The Mac app's device cookie, as cookies() decodes it. */
const MAC = "kind=mac&id=0F1E2D3C-4B5A-6978-8796-A5B4C3D2E1F0&name=Fred%27s%20MacBook&version=0.1.0%20(1)";
const report = {
  id: "8E5B0C4A-1D2F-4E3A-9B7C-6D5E4F3A2B1C",
  signature: "EXC_BAD_ACCESS · BoardWindow.placeTrafficLights()",
  appVersion: "0.1.0",
  build: "1",
  os: "macOS 26.6.2 (25G83)",
  cpu: "ARM-64",
  // No subtype: the app leaves out a nil.
  exception: { type: "EXC_BAD_ACCESS", signal: "SIGSEGV" },
  frames: ["Sidetrack  BoardWindow.placeTrafficLights()+816"],
  totalFrames: 87,
};

beforeEach(() => {
  db = createTestDb().db;
  ctx.db = db;
  const owner = createTestUser(db);
  ctx.listId = createProject(db, owner, { name: "Feedback" }, "web").id;
  ctx.viewer = createTestUser(db, { username: "fred" });
  ctx.cookie = MAC;
});

function send(body: unknown, headers: Record<string, string> = { origin: `https://${HOST}` }) {
  return POST(
    new Request("http://internal:3000/api/crash-reports", {
      method: "POST",
      headers: { host: "internal:3000", "x-forwarded-host": HOST, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const filed = () => db.select().from(items).where(eq(items.projectId, ctx.listId)).all();

describe("POST /api/crash-reports", () => {
  it("files the Mac app's report as from that Mac", async () => {
    expect((await send(report)).status).toBe(201);
    const [item] = filed();
    expect(item.labels).toEqual(["Crash", "Feedback"]);
    const [audit] = db.select().from(auditLog).where(eq(auditLog.entityId, item.id)).all();
    expect([audit.source, audit.deviceName]).toEqual(["mac", "Fred's MacBook"]);
  });

  it("takes reports only from the Mac app, signed in, on this site", async () => {
    ctx.cookie = "";
    expect((await send(report)).status).toBe(403);
    ctx.cookie = "kind=windows&id=0F1E2D3C-4B5A";
    expect((await send(report)).status).toBe(403);
    ctx.cookie = MAC;
    expect((await send(report, { origin: "https://evil.example" })).status).toBe(403);
    ctx.viewer = "";
    expect((await send(report)).status).toBe(401);
    expect(filed()).toEqual([]);
  });

  it("refuses what isn't a trimmed report, and anything too big", async () => {
    expect((await send("{")).status).toBe(400);
    expect((await send({ ...report, signature: "" })).status).toBe(400);
    expect((await send({ ...report, id: "../x" })).status).toBe(400);
    expect((await send({ ...report, frames: Array(81).fill("x") })).status).toBe(400);
    expect((await send({ ...report, frames: ["x".repeat(301)] })).status).toBe(400);
    expect((await send({ ...report, padding: "x".repeat(40_000) })).status).toBe(413);
    expect(filed()).toEqual([]);
  });

  it("says so when feedback isn't set up here, or they've sent too many", async () => {
    const listId = ctx.listId;
    ctx.listId = "";
    expect((await send(report)).status).toBe(404);
    ctx.listId = listId;
    for (let i = 0; i < 10; i++) {
      expect((await send({ ...report, id: `report-000${i}`, signature: `bug ${i}` })).status).toBe(201);
    }
    expect((await send(report)).status).toBe(429);
  });
});
