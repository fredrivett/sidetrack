// Where an image attached to an item is served (app/api/attachments/[id]),
// to whoever can see the item, or a draft's uploader. Shared by core, MCP
// and the item dialogs.
export const attachmentUrl = (id: string) => `/api/attachments/${encodeURIComponent(id)}`;
