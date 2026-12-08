import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { sniffImageType } from "../lib/favicon";
import { imageSize } from "../lib/imageSize";
import { requireListAccess } from "./access";
import { type AuditOrigin, recordAudit } from "./audit";
import type { Db } from "./db";
import { ATTACHMENT_DRAFT_TTL_MS, getItem, MAX_ATTACHMENTS } from "./items";
import { attachments } from "./schema";

// Images attached to an item. Three ways in, each audited once the image is
// on the item:
// - The item's dialog uploads one straight onto it (addAttachment).
// - New item uploads each as a draft while the item's written
//   (addAttachmentDraft), and addItem's `attachmentIds` gives them to it.
// - An agent can't send bytes in a tool call, so it asks for a one-time
//   upload URL (requestAttachmentUpload) and PUTs the file there
//   (receiveAttachmentUpload), as add_from_photo's photo arrives.

/** The largest image kept. The browser shrinks one to ~400 KB first; an agent's arrives as it is. */
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export { ATTACHMENT_DRAFT_TTL_MS, MAX_ATTACHMENTS };
/** How long an agent's upload URL works for. */
export const ATTACHMENT_UPLOAD_TTL_MS = 60 * 60_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** An image on an item, as the item's dialog shows it. Its bytes are at attachmentUrl(id) (lib/attachment.ts). */
export type AttachmentView = {
  id: string;
  /** Its size as shown, so the dialog makes room before it loads; null when unknown. */
  width: number | null;
  height: number | null;
  createdAt: number;
};

const VIEW = {
  id: attachments.id,
  width: attachments.width,
  height: attachments.height,
  createdAt: attachments.createdAt,
};

/** The image's type and size, or why it won't do, in words for whoever sent it. */
function readImage(bytes: Uint8Array): { contentType: string; width: number | null; height: number | null } {
  if (bytes.length === 0) throw new Error("the image is empty");
  if (bytes.length > ATTACHMENT_MAX_BYTES) throw new Error("image too large: at most 5 MB; resize it and retry");
  const contentType = sniffImageType(bytes);
  if (!contentType || !IMAGE_TYPES.includes(contentType)) {
    throw new Error("not a JPEG, PNG, WebP or GIF image");
  }
  const size = imageSize(bytes);
  return { contentType, width: size?.width ?? null, height: size?.height ?? null };
}

/** How many images an item has, counting ones an agent is still uploading. */
function countOn(db: Db, itemId: string, now: number): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(attachments)
      .where(
        or(
          eq(attachments.itemId, itemId),
          and(eq(attachments.pendingItemId, itemId), isNull(attachments.itemId), sql`${attachments.uploadExpiresAt} >= ${now}`),
        ),
      )
      .get()?.n ?? 0
  );
}

/** The item `userId` can edit, to attach to or remove from; throws otherwise. */
function editableItem(db: Db, userId: string, itemId: string) {
  const item = getItem(db, userId, itemId);
  if (!item) throw new Error(`item not found: ${itemId}`);
  requireListAccess(db, userId, item.projectId, "edit");
  return item;
}

function assertRoom(db: Db, itemId: string, adding: number, now: number) {
  if (countOn(db, itemId, now) + adding > MAX_ATTACHMENTS) {
    throw new Error(`an item holds at most ${MAX_ATTACHMENTS} images`);
  }
}

/** Attach an image to an item `userId` can edit. */
export function addAttachment(
  db: Db,
  userId: string,
  itemId: string,
  bytes: Uint8Array,
  source: AuditOrigin,
  now = Date.now(),
): AttachmentView {
  const item = editableItem(db, userId, itemId);
  assertRoom(db, item.id, 1, now);
  const image = readImage(bytes);
  const id = nanoid(12);
  db.transaction((tx) => {
    tx.insert(attachments)
      .values({ id, itemId: item.id, userId, ...image, data: Buffer.from(bytes), createdAt: now })
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "item.image.added", itemId: item.id, title: item.title, projectId: item.projectId, attachmentId: id },
    });
  });
  return { id, width: image.width, height: image.height, createdAt: now };
}

/** Take an image off its item, for someone who can edit the item. */
export function removeAttachment(db: Db, userId: string, id: string, source: AuditOrigin): void {
  const row = db
    .select({ itemId: attachments.itemId })
    .from(attachments)
    .where(and(eq(attachments.id, id), isNotNull(attachments.itemId)))
    .get();
  if (!row?.itemId || !getItem(db, userId, row.itemId)) throw new Error(`image not found: ${id}`);
  const item = editableItem(db, userId, row.itemId);
  db.transaction((tx) => {
    tx.delete(attachments).where(eq(attachments.id, id)).run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source,
      event: { type: "item.image.removed", itemId: item.id, title: item.title, projectId: item.projectId, attachmentId: id },
    });
  });
}

/**
 * Keep an image dropped on New item while the item is written, and return
 * its id; addItem's `attachmentIds` gives it to the item. Until then only
 * its uploader sees it. Ones never added are cleared out after a week, and
 * agents' upload URLs once they've expired.
 */
// audit-exempt: a draft only its uploader sees, like a screenshot's
// (addScreenshot); adding the item it's with is audited (addItem).
export function addAttachmentDraft(db: Db, userId: string, bytes: Uint8Array, now = Date.now()): AttachmentView {
  const image = readImage(bytes);
  const id = nanoid(12);
  db.insert(attachments).values({ id, userId, ...image, data: Buffer.from(bytes), createdAt: now }).run();
  purgeStale(db, now);
  return { id, width: image.width, height: image.height, createdAt: now };
}

/** Clears out drafts no item took within the week, and agents' upload URLs once expired. */
// audit-exempt: none of these is on an item; each was only ever a draft or a reservation.
function purgeStale(db: Db, now: number): void {
  db.delete(attachments)
    .where(
      and(
        isNull(attachments.itemId),
        or(
          and(isNull(attachments.uploadTokenHash), lt(attachments.createdAt, now - ATTACHMENT_DRAFT_TTL_MS)),
          lt(attachments.uploadExpiresAt, now),
        ),
      ),
    )
    .run();
}

/** Drop a draft taken off New item, or left on it when it's cancelled. */
// audit-exempt: a draft only its uploader sees (addAttachmentDraft).
export function discardAttachmentDraft(db: Db, userId: string, id: string): void {
  db.delete(attachments)
    .where(
      and(
        eq(attachments.id, id),
        eq(attachments.userId, userId),
        isNull(attachments.itemId),
        isNull(attachments.uploadTokenHash),
      ),
    )
    .run();
}

/**
 * For an agent: a one-time URL token to PUT an image to, which attaches it
 * to the item once it arrives, logged as `source`. The item is checked now
 * and again when the image arrives.
 */
// audit-exempt: nothing's on the item until the image arrives, and that is
// audited (receiveAttachmentUpload).
export function requestAttachmentUpload(
  db: Db,
  userId: string,
  itemId: string,
  source: AuditOrigin,
  now = Date.now(),
): { attachmentId: string; uploadToken: string; expiresAt: number } {
  const item = editableItem(db, userId, itemId);
  assertRoom(db, item.id, 1, now);
  const attachmentId = nanoid(12);
  const uploadToken = randomBytes(24).toString("base64url");
  const expiresAt = now + ATTACHMENT_UPLOAD_TTL_MS;
  db.insert(attachments)
    .values({
      id: attachmentId,
      userId,
      pendingItemId: item.id,
      origin: source,
      uploadTokenHash: hashToken(uploadToken),
      uploadExpiresAt: expiresAt,
      createdAt: now,
    })
    .run();
  purgeStale(db, now);
  return { attachmentId, uploadToken, expiresAt };
}

/**
 * Attach the image uploaded to an agent's one-time URL. The token works
 * once, within the hour, while its person can still edit the item; each
 * refusal says why, for the agent that sent it.
 */
export function receiveAttachmentUpload(
  db: Db,
  token: string,
  bytes: Uint8Array,
  now = Date.now(),
): { ok: true; attachmentId: string; itemId: string } | { ok: false; status: number; error: string } {
  const row = db
    .select()
    .from(attachments)
    .where(and(eq(attachments.uploadTokenHash, hashToken(token)), isNull(attachments.itemId)))
    .get();
  if (!row?.pendingItemId || !row.origin) return { ok: false, status: 404, error: "unknown or already used upload URL" };
  if ((row.uploadExpiresAt ?? 0) < now) {
    return { ok: false, status: 410, error: "upload URL expired: ask for a new one with attach_image" };
  }
  let image: ReturnType<typeof readImage>;
  let item: ReturnType<typeof editableItem>;
  try {
    image = readImage(bytes);
    item = editableItem(db, row.userId, row.pendingItemId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = message.startsWith("image too large") ? 413 : message.startsWith("not a") ? 415 : 400;
    return { ok: false, status, error: message };
  }
  const { origin, userId } = row;
  db.transaction((tx) => {
    tx.update(attachments)
      .set({
        itemId: item.id,
        ...image,
        data: Buffer.from(bytes),
        pendingItemId: null,
        origin: null,
        uploadTokenHash: null,
        uploadExpiresAt: null,
      })
      .where(eq(attachments.id, row.id))
      .run();
    recordAudit(tx as unknown as Db, {
      actor: userId,
      source: origin,
      event: { type: "item.image.added", itemId: item.id, title: item.title, projectId: item.projectId, attachmentId: row.id },
    });
  });
  return { ok: true, attachmentId: row.id, itemId: item.id };
}

/** Each item's images, oldest first, for items the viewer can already see. */
export function listAttachments(db: Db, itemIds: string[]): Map<string, AttachmentView[]> {
  if (itemIds.length === 0) return new Map();
  const rows = db
    .select({ ...VIEW, itemId: attachments.itemId })
    .from(attachments)
    .where(inArray(attachments.itemId, itemIds))
    .orderBy(asc(attachments.createdAt), asc(attachments.id))
    .all();
  const byItem = new Map<string, AttachmentView[]>();
  for (const { itemId, ...view } of rows) {
    if (itemId) byItem.set(itemId, [...(byItem.get(itemId) ?? []), view]);
  }
  return byItem;
}

/** An image's bytes and type, for whoever can see its item, or its draft's uploader; null otherwise. */
export function getAttachmentImage(db: Db, userId: string, id: string, now = Date.now()) {
  const row = db
    .select({
      itemId: attachments.itemId,
      userId: attachments.userId,
      contentType: attachments.contentType,
      data: attachments.data,
      createdAt: attachments.createdAt,
    })
    .from(attachments)
    .where(eq(attachments.id, id))
    .get();
  if (!row?.data || !row.contentType) return null;
  // A draft only until its week is up, as addItem takes it (ATTACHMENT_DRAFT_TTL_MS).
  const visible = row.itemId
    ? Boolean(getItem(db, userId, row.itemId))
    : row.userId === userId && row.createdAt >= now - ATTACHMENT_DRAFT_TTL_MS;
  return visible ? { contentType: row.contentType, data: row.data } : null;
}
