// The paths of the links people copy and agents hand over, one per kind of
// thing. Each names its thing by id, which means the same thing to everyone
// who can see it, and survives a rename or a move.

/**
 * An item, e.g. "/item/V1StGXR8_Z5jdHi6B-myT". Not by ref: a ref is read
 * against the recipient's own lists, where `SID-3` can be a different item
 * (or ambiguous). The /item page also takes a typed ref, `/item/SID-42` or
 * `/item/alice/SID-42`.
 */
export function itemPath(id: string): string {
  return `/item/${encodeURIComponent(id)}`;
}

/** An item by the ref a person typed, e.g. "/item/SDT-42" or "/item/alice/SDT-42". */
export function itemRefPath(ref: string): string {
  return `/item/${ref.split("/").map(encodeURIComponent).join("/")}`;
}

/** A list, wherever it is for the viewer: the board, Archived or Check-ins. */
export function listPath(id: string): string {
  return `/list/${encodeURIComponent(id)}`;
}

/** Where a proposal is approved or declined (core/proposals.ts). */
export function proposalPath(id: string): string {
  return `/proposals/${encodeURIComponent(id)}`;
}

/** A Space, which opens its card in Spaces settings. */
export function spacePath(id: string): string {
  return `/space/${encodeURIComponent(id)}`;
}

/** Where /space/<id> lands: the Space's card in Spaces settings. */
export function spaceSettingsPath(id: string): string {
  return `/settings/spaces#space-${encodeURIComponent(id)}`;
}

/**
 * Whether a link's href stays in Sidetrack: a path from the root. Not `//host`,
 * and not `/\host` or `/<tab>/host`, which browsers read as `//host` too.
 */
export function isAppPath(href: string | undefined): boolean {
  return href !== undefined && /^\/(?![/\\\t\r\n])/.test(href);
}
