import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import { type Device, DEVICE_KINDS, type DeviceKind, devices } from "./schema";

// The user's installs of Sidetrack's apps, for now the Mac app. The app names
// itself in a cookie on every request to the server (DEVICE_COOKIE, set by
// apps/mac before it loads a page), and a change the signed-in user makes
// with it is logged as from that device ("from the Mac app on …").
//
// The cookie is a claim, not proof: anyone can send it. That's fine because it
// only ever labels the signed-in user's own changes, and only among their own
// devices. It never signs anyone in, acts as anyone else, or reaches another
// user's device: an install id is looked up per user, so claiming someone
// else's just makes a device of your own.

/**
 * The cookie the app names itself in (apps/mac/Sidetrack/Device.swift): a
 * query string, kind=mac&id=…&name=…&version=…, as `cookies()` gives it,
 * having decoded the value the app encoded once more.
 */
export const DEVICE_COOKIE = "sidetrack-app";

/** How often a device's lastSeenAt is written: at most once an hour. */
export const DEVICE_SEEN_EVERY_MS = 60 * 60_000;

const MAX_NAME = 80;
const MAX_VERSION = 32;
// The app makes a UUID; anything id-like and short enough is taken.
const INSTALL_ID = /^[A-Za-z0-9-]{8,64}$/;

export type DeviceClaim = { kind: DeviceKind; installId: string; name: string; appVersion: string | null };

/** What the cookie says, if it's well formed; null otherwise. */
export function parseDeviceCookie(value: string | undefined | null): DeviceClaim | null {
  if (!value) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(value);
  } catch {
    return null;
  }
  const kind = params.get("kind");
  const installId = params.get("id") ?? "";
  const name = (params.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  const version = (params.get("version") ?? "").trim().slice(0, MAX_VERSION);
  if (!DEVICE_KINDS.includes(kind as DeviceKind) || !INSTALL_ID.test(installId)) return null;
  return {
    kind: kind as DeviceKind,
    installId,
    // A Mac with no name still reads as one.
    name: name || "Mac",
    appVersion: version || null,
  };
}

/**
 * The user's device the claim names, registered if it's new, and its name,
 * version and lastSeenAt brought up to date (lastSeenAt at most hourly, so a
 * run of changes writes it once).
 */
// audit-exempt: bookkeeping of what the app says about itself, like an API
// key's lastUsedAt; nobody chose to do it. Removing a device is audited.
export function touchDevice(db: Db, userId: string, claim: DeviceClaim, now = Date.now()): Device {
  const existing = db
    .select()
    .from(devices)
    .where(and(eq(devices.userId, userId), eq(devices.installId, claim.installId)))
    .get();
  if (!existing) {
    const row: Device = {
      id: nanoid(12),
      userId,
      kind: claim.kind,
      installId: claim.installId,
      name: claim.name,
      appVersion: claim.appVersion,
      createdAt: now,
      lastSeenAt: now,
    };
    // Another request may have registered it a moment ago: keep that one.
    db.insert(devices).values(row).onConflictDoNothing().run();
    return (
      db
        .select()
        .from(devices)
        .where(and(eq(devices.userId, userId), eq(devices.installId, claim.installId)))
        .get() ?? row
    );
  }
  const changed = existing.name !== claim.name || existing.appVersion !== claim.appVersion;
  if (!changed && now - existing.lastSeenAt < DEVICE_SEEN_EVERY_MS) return existing;
  const next = { name: claim.name, appVersion: claim.appVersion, lastSeenAt: now };
  db.update(devices).set(next).where(eq(devices.id, existing.id)).run();
  return { ...existing, ...next };
}

/**
 * Where a change the signed-in user makes in this request comes from: their
 * Mac app install when the request carries its cookie, the web otherwise.
 */
export function deviceOrigin(db: Db, userId: string, cookie: string | undefined | null, now = Date.now()): AuditOrigin {
  const claim = parseDeviceCookie(cookie);
  if (!claim) return "web";
  const device = touchDevice(db, userId, claim, now);
  return { source: claim.kind, device: { id: device.id, name: device.name } };
}

/** Whether the user has any device, so Settings shows Devices. */
export function hasDevice(db: Db, userId: string): boolean {
  return !!db.select({ id: devices.id }).from(devices).where(eq(devices.userId, userId)).limit(1).get();
}

/** The user's devices, most recently seen first. */
export function listDevices(db: Db, userId: string) {
  return db
    .select({
      id: devices.id,
      kind: devices.kind,
      name: devices.name,
      appVersion: devices.appVersion,
      createdAt: devices.createdAt,
      lastSeenAt: devices.lastSeenAt,
    })
    .from(devices)
    .where(eq(devices.userId, userId))
    .orderBy(desc(devices.lastSeenAt))
    .all();
}

/**
 * Forget one of the user's devices (Settings → Devices), for an install they
 * no longer use. Its past changes keep saying where they came from (the audit
 * row's device_name). An app still in use registers again with its next
 * change, so removing one by mistake costs nothing.
 */
export function removeDevice(db: Db, userId: string, id: string, source: AuditOrigin): boolean {
  const existing = db
    .select()
    .from(devices)
    .where(and(eq(devices.id, id), eq(devices.userId, userId)))
    .get();
  if (!existing) return false;
  db.transaction((tx) => {
    tx.delete(devices).where(eq(devices.id, id)).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "device.removed", deviceId: id, kind: existing.kind, name: existing.name },
    });
  });
  return true;
}
