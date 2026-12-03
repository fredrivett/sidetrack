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

/** The image, smaller, as WebP or JPEG; throws when it isn't an image. */
export async function shrinkScreenshot(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("can't draw the screenshot");
  // JPEG has no transparency: a transparent window edge goes white, not black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  // A browser that can't write WebP hands back a PNG instead.
  const type = (await encode(canvas, "image/webp", QUALITIES[0]))?.type === "image/webp" ? "image/webp" : "image/jpeg";
  let blob: Blob | null = null;
  for (const quality of QUALITIES) {
    blob = await encode(canvas, type, quality);
    if (blob && blob.size <= TARGET_BYTES) return blob;
  }
  if (!blob) throw new Error("can't encode the screenshot");
  return blob;
}
