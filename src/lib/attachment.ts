// Where an image attached to an item is served (app/api/attachments/[id]),
// to whoever can see the item, or a draft's uploader. Shared by core, MCP
// and the item dialogs.
/** Most images one item holds. */
export const MAX_ATTACHMENTS = 20;

/** How long an image dropped on New item waits for its item, as drafts do (claimDrafts). */
export const ATTACHMENT_DRAFT_TTL_MS = 7 * 24 * 60 * 60_000;

export const attachmentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}`;
