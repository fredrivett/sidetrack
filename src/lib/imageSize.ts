/**
 * The size a JPEG, PNG or WebP image shows at, read from its header: a
 * JPEG's EXIF orientation that turns it on its side swaps the two, as
 * browsers do. Null for any other format, or a header it can't read.
 */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  const size = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  try {
    if (ascii(1, 4) === "PNG") return size(view.getUint32(16), view.getUint32(20));
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
      const chunk = ascii(12, 16);
      if (chunk === "VP8 ") return size(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
      if (chunk === "VP8L") {
        const bits = view.getUint32(21, true);
        return size((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
      }
      if (chunk === "VP8X") {
        // Throws past the end, like the other reads, rather than reading 0.
        const u24 = (at: number) => view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
        return size(u24(24) + 1, u24(27) + 1);
      }
      return null;
    }
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let sideways = false;
    for (let at = 2; at + 4 <= bytes.length; ) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1];
      // Padding, and markers with no length after them.
      if (marker === 0xff) {
        at += 1;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
        continue;
      }
      const length = view.getUint16(at + 2);
      if (marker === 0xe1 && ascii(at + 4, at + 10) === "Exif\0\0") {
        try {
          sideways = exifSideways(view, at + 10);
        } catch {
          // A malformed EXIF block: read the size as it's stored.
        }
      }
      // A frame header (SOF0 to SOF15, less DHT, JPG and DAC): the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = view.getUint16(at + 5);
        const width = view.getUint16(at + 7);
        return sideways ? size(height, width) : size(width, height);
      }
      at += 2 + length;
    }
    return null;
  } catch {
    // Read past the end: a cut-off or malformed header.
    return null;
  }
}

/** Whether a JPEG's EXIF, its TIFF header at `tiff`, turns it a quarter turn (orientations 5 to 8). */
function exifSideways(view: DataView, tiff: number): boolean {
  const little = view.getUint16(tiff) === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little) >= 5;
  }
  return false;
}
