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

/** A list: the board, centred on it. */
export function listPath(id: string): string {
  return `/board?p=${encodeURIComponent(id)}`;
}

/** A Space: its card in Spaces settings. */
export function spacePath(id: string): string {
  return `/settings/spaces#space-${encodeURIComponent(id)}`;
}
