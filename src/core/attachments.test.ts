import { describe, expect, it } from "vitest";
import {
  addAttachment,
  addAttachmentDraft,
  ATTACHMENT_DRAFT_TTL_MS,
  ATTACHMENT_UPLOAD_TTL_MS,
  discardAttachmentDraft,
  getAttachmentImage,
  receiveAttachmentUpload,
  removeAttachment,
  requestAttachmentUpload,
} from "./attachments";
import { listAudit } from "./audit";
import { toBoardItems } from "./boardItems";
import { addItem, deleteItem, getItem } from "./items";
import type { Item } from "./schema";
import { acceptInvite, inviteMember } from "./members";
import { createProject } from "./projects";
import { createTestDb, createTestUser } from "./test-helpers";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
// 30 wide by 20 tall, so a swapped width and height shows.
const PNG = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAB4AAAAUAQMAAACgZR+HAAAAA1BMVEX/AAAZ4gk3AAAADElEQVQI12NgoD0AAABkAAFXRyNqAAAAAElFTkSuQmCC",
    "base64",
  ),
);
const mcp = { source: "mcp" as const, agent: { keyId: "k1", name: "Fred's Claude" } };

function setup() {
  const { db } = createTestDb();
  const fred = createTestUser(db, { username: "fred" });
  const alice = createTestUser(db, { username: "alice" });
  const home = createProject(db, fred, { name: "Home" }, "web");
  const item = addItem(db, fred, { projectId: home.id, title: "Fix the tap" }, "web");
  return { db, fred, alice, home, item };
}

const imagesOf = (db: ReturnType<typeof setup>["db"], userId: string, itemId: string) =>
  toBoardItems(db, userId, getItem(db, userId, itemId) ? [getItem(db, userId, itemId) as Item] : [])[0]?.attachments;

describe("attaching images to an item", () => {
  it("attaches one with its size, logs it, and shows it to list-mates", () => {
    const { db, fred, alice, home, item } = setup();
    inviteMember(db, fred, home.id, "alice", "web", "viewer");
    acceptInvite(db, alice, home.id, "web");

    const image = addAttachment(db, fred, item.id, PNG, "web");

    expect(image).toMatchObject({ width: 30, height: 20 });
    expect(imagesOf(db, alice, item.id).map((a) => a.id)).toEqual([image.id]);
    expect(getAttachmentImage(db, alice, image.id)?.contentType).toBe("image/png");
    const events = listAudit(db, fred, { itemId: item.id }).map((r) => r.event?.type);
    expect(events).toContain("item.image.added");
  });

  it("refuses someone who can only view the list, and hides the image from strangers", () => {
    const { db, fred, alice, home, item } = setup();
    const image = addAttachment(db, fred, item.id, JPEG, "web");
    expect(getAttachmentImage(db, alice, image.id)).toBeNull();

    inviteMember(db, fred, home.id, "alice", "web", "viewer");
    acceptInvite(db, alice, home.id, "web");
    expect(() => addAttachment(db, alice, item.id, JPEG, "web")).toThrow();
    expect(() => removeAttachment(db, alice, image.id, "web")).toThrow();
    expect(imagesOf(db, fred, item.id)).toHaveLength(1);
  });

  it("refuses what isn't a JPEG, PNG, WebP or GIF image", () => {
    const { db, fred, item } = setup();
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    expect(() => addAttachment(db, fred, item.id, svg, "web")).toThrow(/not a JPEG/);
    expect(imagesOf(db, fred, item.id)).toEqual([]);
  });

  it("removes one, logged, and its image is gone", () => {
    const { db, fred, item } = setup();
    const keep = addAttachment(db, fred, item.id, JPEG, "web");
    const drop = addAttachment(db, fred, item.id, JPEG, "web");

    removeAttachment(db, fred, drop.id, "web");

    expect(imagesOf(db, fred, item.id).map((a) => a.id)).toEqual([keep.id]);
    expect(getAttachmentImage(db, fred, drop.id)).toBeNull();
    const events = listAudit(db, fred, { itemId: item.id }).map((r) => r.event?.type);
    expect(events).toContain("item.image.removed");
  });

  it("goes with its item when the item is deleted", () => {
    const { db, fred, item } = setup();
    const image = addAttachment(db, fred, item.id, JPEG, "web");
    deleteItem(db, fred, item.id, "web");
    expect(getAttachmentImage(db, fred, image.id)).toBeNull();
  });
});

describe("images dropped on New item", () => {
  it("are the uploader's alone until the item added with them takes them, in order", () => {
    const { db, fred, alice, home } = setup();
    const first = addAttachmentDraft(db, fred, PNG, Date.now() - 2);
    const second = addAttachmentDraft(db, fred, JPEG, Date.now() - 1);
    expect(getAttachmentImage(db, alice, first.id)).toBeNull();

    const added = addItem(db, fred, { projectId: home.id, title: "Paint", attachmentIds: [first.id, second.id] }, "web");

    expect(imagesOf(db, fred, added.id).map((a) => a.id)).toEqual([first.id, second.id]);
    const logged = listAudit(db, fred, { itemId: added.id }).filter((r) => r.event?.type === "item.image.added");
    expect(logged).toHaveLength(2);
  });

  it("can't be added with someone else's item, nor twice, nor once stale", () => {
    const { db, fred, alice, home } = setup();
    inviteMember(db, fred, home.id, "alice", "web");
    acceptInvite(db, alice, home.id, "web");
    const fredsDraft = addAttachmentDraft(db, fred, JPEG);

    expect(() => addItem(db, alice, { projectId: home.id, title: "Steal", attachmentIds: [fredsDraft.id] }, "web")).toThrow(
      /image not found/,
    );
    addItem(db, fred, { projectId: home.id, title: "Mine", attachmentIds: [fredsDraft.id] }, "web");
    expect(() => addItem(db, fred, { projectId: home.id, title: "Again", attachmentIds: [fredsDraft.id] }, "web")).toThrow(
      /image not found/,
    );

    const stale = addAttachmentDraft(db, fred, JPEG, Date.now() - ATTACHMENT_DRAFT_TTL_MS - 1);
    // Past its week, it's no longer shown to its uploader either.
    expect(getAttachmentImage(db, fred, stale.id)).toBeNull();
    expect(() => addItem(db, fred, { projectId: home.id, title: "Old", attachmentIds: [stale.id] }, "web")).toThrow(
      /image not found/,
    );
  });

  it("discards only a draft, never an image already on an item", () => {
    const { db, fred, item } = setup();
    const draft = addAttachmentDraft(db, fred, JPEG);
    const onItem = addAttachment(db, fred, item.id, JPEG, "web");

    discardAttachmentDraft(db, fred, draft.id);
    discardAttachmentDraft(db, fred, onItem.id);

    expect(getAttachmentImage(db, fred, draft.id)).toBeNull();
    expect(getAttachmentImage(db, fred, onItem.id)).not.toBeNull();
  });
});

describe("an agent's upload", () => {
  it("attaches the image it PUTs, once, logged as the agent", () => {
    const { db, fred, item } = setup();
    const { attachmentId, uploadToken } = requestAttachmentUpload(db, fred, item.id, mcp);
    expect(imagesOf(db, fred, item.id)).toEqual([]);

    expect(receiveAttachmentUpload(db, uploadToken, PNG)).toEqual({ ok: true, attachmentId, itemId: item.id });
    expect(receiveAttachmentUpload(db, uploadToken, PNG)).toMatchObject({ ok: false, status: 404 });

    expect(imagesOf(db, fred, item.id)).toEqual([expect.objectContaining({ id: attachmentId, width: 30, height: 20 })]);
    const row = listAudit(db, fred, { itemId: item.id }).find((r) => r.event?.type === "item.image.added");
    expect(row).toMatchObject({ source: "mcp", agentName: "Fred's Claude" });
  });

  it("refuses an expired URL, a file that isn't an image, and an item its person can no longer edit", () => {
    const { db, fred, alice, home, item } = setup();
    const now = Date.now();
    const late = requestAttachmentUpload(db, fred, item.id, mcp, now);
    expect(receiveAttachmentUpload(db, late.uploadToken, PNG, now + ATTACHMENT_UPLOAD_TTL_MS + 1)).toMatchObject({
      ok: false,
      status: 410,
    });

    const text = requestAttachmentUpload(db, fred, item.id, mcp);
    expect(receiveAttachmentUpload(db, text.uploadToken, new TextEncoder().encode("hello"))).toMatchObject({
      ok: false,
      status: 415,
    });

    inviteMember(db, fred, home.id, "alice", "web");
    acceptInvite(db, alice, home.id, "web");
    const alices = requestAttachmentUpload(db, alice, item.id, mcp);
    deleteItem(db, fred, item.id, "web");
    // Deleting the item cancels the upload it was waiting on.
    expect(receiveAttachmentUpload(db, alices.uploadToken, PNG)).toMatchObject({ ok: false, status: 404 });
  });
});
