import { describe, expect, it } from "vitest";
import { listAudit } from "./audit";
import { describeEvent, originText, plainText } from "./describe";
import { DEVICE_SEEN_EVERY_MS, deviceOrigin, hasDevice, listDevices, parseDeviceCookie, removeDevice, touchDevice } from "./devices";
import { addItem } from "./items";
import { createProject } from "./projects";
import { createTestDb, createTestUser } from "./test-helpers";

const INSTALL = "6F9619FF-8B86-D011-B42D-00C04FC964FF";
const cookie = (over: Record<string, string> = {}) =>
  new URLSearchParams({ kind: "mac", id: INSTALL, name: "Fred's MacBook Pro", version: "1.0 (3)", ...over }).toString();

describe("parseDeviceCookie", () => {
  it("reads a well-formed cookie, and nothing else", () => {
    expect(parseDeviceCookie(cookie())).toEqual({
      kind: "mac",
      installId: INSTALL,
      name: "Fred's MacBook Pro",
      appVersion: "1.0 (3)",
    });
    expect(parseDeviceCookie(undefined)).toBeNull();
    expect(parseDeviceCookie("")).toBeNull();
    expect(parseDeviceCookie(cookie({ kind: "toaster" }))).toBeNull();
    expect(parseDeviceCookie(cookie({ id: "short" }))).toBeNull();
    expect(parseDeviceCookie(cookie({ id: "not an id; drop table" }))).toBeNull();
  });

  it("caps the name and gives a nameless Mac one", () => {
    expect(parseDeviceCookie(cookie({ name: "x".repeat(500) }))?.name).toHaveLength(80);
    expect(parseDeviceCookie(cookie({ name: "  " }))?.name).toBe("Mac");
  });
});

describe("touchDevice", () => {
  const claim = { kind: "mac" as const, installId: INSTALL, name: "Fred's MacBook Pro", appVersion: "1.0 (3)" };

  it("registers a new install, then refreshes the same row", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    const first = touchDevice(db, u, claim, 1_000);
    expect(first).toMatchObject({ userId: u, kind: "mac", installId: INSTALL, createdAt: 1_000, lastSeenAt: 1_000 });

    const later = touchDevice(db, u, { ...claim, name: "Renamed", appVersion: "1.1" }, 2_000);
    expect(later.id).toBe(first.id);
    expect(listDevices(db, u)).toEqual([
      expect.objectContaining({ id: first.id, name: "Renamed", appVersion: "1.1", createdAt: 1_000, lastSeenAt: 2_000 }),
    ]);
  });

  it("writes lastSeenAt at most once an hour", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    touchDevice(db, u, claim, 0);
    touchDevice(db, u, claim, DEVICE_SEEN_EVERY_MS - 1);
    expect(listDevices(db, u)[0].lastSeenAt).toBe(0);
    touchDevice(db, u, claim, DEVICE_SEEN_EVERY_MS);
    expect(listDevices(db, u)[0].lastSeenAt).toBe(DEVICE_SEEN_EVERY_MS);
  });

  it("can't claim another user's install: the same id makes a device of your own", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    const mallory = createTestUser(db);
    const freds = touchDevice(db, fred, claim, 1_000);
    const theirs = touchDevice(db, mallory, { ...claim, name: "Not Fred's" }, 2_000);
    expect(theirs.id).not.toBe(freds.id);
    expect(theirs.userId).toBe(mallory);
    expect(listDevices(db, fred)).toEqual([expect.objectContaining({ id: freds.id, name: "Fred's MacBook Pro", lastSeenAt: 1_000 })]);
  });
});

describe("deviceOrigin", () => {
  it("is the web without a cookie or with a malformed one", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    expect(deviceOrigin(db, u, undefined)).toBe("web");
    expect(deviceOrigin(db, u, "kind=mac&id=x")).toBe("web");
    expect(listDevices(db, u)).toEqual([]);
    expect(hasDevice(db, u)).toBe(false);
  });

  it("registers an unknown install as the user's Mac", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    const origin = deviceOrigin(db, u, cookie());
    expect(hasDevice(db, u)).toBe(true);
    const [device] = listDevices(db, u);
    expect(origin).toEqual({ source: "mac", device: { id: device.id, name: "Fred's MacBook Pro" } });
  });

  it("is the user's own device, never another user's with the same install id", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db);
    const mallory = createTestUser(db);
    const freds = deviceOrigin(db, fred, cookie());
    const theirs = deviceOrigin(db, mallory, cookie());
    expect(theirs).not.toEqual(freds);
    expect(theirs).toEqual({ source: "mac", device: { id: listDevices(db, mallory)[0].id, name: "Fred's MacBook Pro" } });
  });

  it("is the valid device on later requests", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    expect(deviceOrigin(db, u, cookie())).toEqual(deviceOrigin(db, u, cookie()));
    expect(listDevices(db, u)).toHaveLength(1);
  });
});

describe("audit from a device", () => {
  it("records the device on the row and says so in history, even after it's removed", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    const mac = deviceOrigin(db, u, cookie());
    const p = createProject(db, u, { name: "P" }, "web");
    const item = addItem(db, u, { projectId: p.id, title: "From the panel" }, mac);
    if (typeof mac === "string" || mac.source !== "mac") throw new Error("expected the Mac");

    const [added] = listAudit(db, u, { itemId: item.id });
    expect(added).toMatchObject({ source: "mac", deviceId: mac.device.id, deviceName: "Fred's MacBook Pro", agentName: null });
    expect(added.origin).toBe(" from the Mac app on Fred's MacBook Pro");

    expect(removeDevice(db, u, mac.device.id, "web")).toBe(true);
    expect(listDevices(db, u)).toEqual([]);
    // The name was a snapshot: history still says where it came from.
    expect(listAudit(db, u, { itemId: item.id })[0].origin).toBe(" from the Mac app on Fred's MacBook Pro");
  });

  it("audits removal, and only of the user's own device", () => {
    const { db } = createTestDb();
    const u = createTestUser(db);
    const other = createTestUser(db);
    deviceOrigin(db, u, cookie());
    const [device] = listDevices(db, u);
    expect(removeDevice(db, other, device.id, "web")).toBe(false);
    expect(listDevices(db, u)).toHaveLength(1);

    expect(removeDevice(db, u, device.id, "web")).toBe(true);
    const rows = listAudit(db, u, {}).filter((r) => r.entityType === "device");
    expect(rows).toEqual([expect.objectContaining({ action: "delete", entityId: device.id, source: "web" })]);
  });
});

describe("describe", () => {
  it("says where a change came from", () => {
    expect(originText({ source: "mac", agentName: null, deviceName: "Studio" })).toBe(" from the Mac app on Studio");
    expect(originText({ source: "mac", agentName: null, deviceName: null })).toBe(" from the Mac app");
    expect(originText({ source: "mcp", agentName: "Claude", deviceName: null })).toBe(" via Claude");
    expect(originText({ source: "web", agentName: null, deviceName: null })).toBe("");
  });

  it("describes removing a device", () => {
    const parts = describeEvent({ type: "device.removed", deviceId: "d1", kind: "mac", name: "Studio" }, {} as never);
    expect(plainText(parts)).toBe('removed "Studio" from your devices');
  });
});
