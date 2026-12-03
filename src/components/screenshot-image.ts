// Shrinks a pasted or dropped screenshot in the browser before it's
// uploaded, so it stays well under the Server Action's body limit and the
// item's row stays small: at most 1600px on its longest side, WebP where the
// browser can write it (JPEG otherwise, as Safari), aiming at 400 KB.

const LONGEST_SIDE = 1600;
const TARGET_BYTES = 400 * 1024;
const QUALITIES = [0.85, 0.7, 0.55, 0.4];

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** What the server takes (SCREENSHOT_MAX_BYTES), with room to spare. */
const MAX_BYTES = 760 * 1024;

/**
 * The image, smaller, as WebP or JPEG; throws when it isn't an image, or
 * can't be brought under the server's limit even at a quarter of the size.
 */
export async function shrinkScreenshot(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    let longest = Math.min(LONGEST_SIDE, Math.max(bitmap.width, bitmap.height));
    let type: string | null = null;
    // Each round draws it smaller, until a quality brings it under the target,
    // or, at the smallest size, at least under the limit.
    for (let round = 0; round < 3; round++, longest = Math.round(longest * 0.7)) {
      const canvas = draw(bitmap, longest / Math.max(bitmap.width, bitmap.height));
      let smallest: Blob | null = null;
      for (const quality of QUALITIES) {
        const blob = await encode(canvas, type ?? "image/webp", quality);
        if (!blob) continue;
        // A browser that can't write WebP hands back a PNG: JPEG then.
        if (!type) {
          type = blob.type === "image/webp" ? "image/webp" : "image/jpeg";
          if (type !== "image/webp") continue;
        }
        smallest = blob;
        if (blob.size <= TARGET_BYTES) return blob;
      }
      if (round === 2 && smallest && smallest.size <= MAX_BYTES) return smallest;
    }
  } finally {
    bitmap.close();
  }
  throw new Error("screenshot too large, even made smaller");
}

function draw(bitmap: ImageBitmap, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * Math.min(1, scale)));
  canvas.height = Math.max(1, Math.round(bitmap.height * Math.min(1, scale)));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("can't draw the screenshot");
  // JPEG has no transparency: a transparent window edge goes white, not black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}
