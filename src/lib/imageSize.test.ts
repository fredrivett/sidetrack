import { describe, expect, it } from "vitest";
import { imageSize } from "./imageSize";

// Each 30 wide and 20 tall, made with ImageMagick, so a swapped width and
// height shows.
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
const PNG = bytes(
  "iVBORw0KGgoAAAANSUhEUgAAAB4AAAAUAQMAAACgZR+HAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGUExURf8AAP///0EdNBEAAAABYktHRAH/Ai3eAAAAB3RJTUUH6gwGCRMKFXuzmgAAACV0RVh0ZGF0ZTpjcmVhdGUAMjAyNi0xMi0wNlQwOToxOToxMCswMDowMEqLll0AAAAldEVYdGRhdGU6bW9kaWZ5ADIwMjYtMTItMDZUMDk6MTk6MTArMDA6MDA71i7hAAAAKHRFWHRkYXRlOnRpbWVzdGFtcAAyMDI2LTEyLTA2VDA5OjE5OjEwKzAwOjAwbMMPPgAAAAxJREFUCNdjYKA9AAAAZAABV0cjagAAAABJRU5ErkJggg==",
);
const JPEG = bytes(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAAUAB4DASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAME/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AkAm2AAAAAAP/2Q==",
);
const WEBP_LOSSY = bytes("UklGRkQAAABXRUJQVlA4IDgAAAAQAwCdASoeABQAP3Gy0GA0rimlqAgCkC4JZQDM0BanFAAA/uC5fg0CgAH//BBfiD9QanLDKLAAAA==");
const WEBP_LOSSLESS = bytes("UklGRhwAAABXRUJQVlA4TA8AAAAvHcAEAAcQ/Y/+ByKi/wEA");
const WEBP_EXTENDED = bytes(
  "UklGRmgAAABXRUJQVlA4WAoAAAAQAAAAHQAAEwAAQUxQSAoAAAABB1DAiAhERP8DVlA4IDgAAAAQAwCdASoeABQAP3Gy0GA0rimlqAgCkC4JZQDM0BanFAAA/uC5fg0CgAH//BBfiD9QanLDKLAAAA==",
);

/** JPEG with an EXIF orientation, as a phone writes it, ahead of its other segments. */
function withOrientation(orientation: number, little: boolean): Uint8Array {
  const tiff = new DataView(new ArrayBuffer(26));
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, little);
  tiff.setUint32(4, 8, little);
  tiff.setUint16(8, 1, little); // one entry
  tiff.setUint16(10, 0x0112, little); // Orientation
  tiff.setUint16(12, 3, little); // SHORT
  tiff.setUint32(14, 1, little);
  tiff.setUint16(18, orientation, little);
  const exif = [...new TextEncoder().encode("Exif\0\0"), ...new Uint8Array(tiff.buffer)];
  const length = exif.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff, ...exif, ...JPEG.subarray(2)]);
}

describe("imageSize", () => {
  it("reads each format's width and height", () => {
    for (const image of [PNG, JPEG, WEBP_LOSSY, WEBP_LOSSLESS, WEBP_EXTENDED]) {
      expect(imageSize(image)).toEqual({ width: 30, height: 20 });
    }
  });

  it("swaps them for a photo its EXIF turns on its side, in either byte order", () => {
    expect(imageSize(withOrientation(6, true))).toEqual({ width: 20, height: 30 });
    expect(imageSize(withOrientation(8, false))).toEqual({ width: 20, height: 30 });
    // EXIF it can't read leaves the size as stored.
    const broken = withOrientation(6, true);
    broken.set([0xff, 0xff, 0xff, 0xff], 14); // the IFD's offset, far past the end
    expect(imageSize(broken)).toEqual({ width: 30, height: 20 });
    // Upside down keeps its shape.
    expect(imageSize(withOrientation(3, false))).toEqual({ width: 30, height: 20 });
  });

  it("reads nothing from a cut-off header or another format", () => {
    expect(imageSize(JPEG.subarray(0, 100))).toBeNull();
    expect(imageSize(PNG.subarray(0, 18))).toBeNull();
    expect(imageSize(WEBP_EXTENDED.subarray(0, 26))).toBeNull();
    expect(imageSize(new TextEncoder().encode("GIF89a"))).toBeNull();
  });
});
