import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { checkPhoto, PHOTO_MAX_BYTES } = await import("./member-photo");

/** A PNG's signature and header, enough for the check: it reads the size and nothing else. */
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

/** A JPEG's start, an APP0 segment, then a frame header (`sof`) with the size. */
function jpeg(width: number, height: number, sof = 0xc0): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const frame = [0xff, sof, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03];
  return new Uint8Array([0xff, 0xd8, ...app0, ...frame, ...new Array(12).fill(0)]);
}

describe("checkPhoto", () => {
  it("takes a PNG or a JPEG by its bytes, and reads its size", () => {
    expect(checkPhoto(png(512, 512))).toEqual({ ok: true, contentType: "image/png", width: 512, height: 512 });
    expect(checkPhoto(jpeg(512, 384))).toEqual({ ok: true, contentType: "image/jpeg", width: 512, height: 384 });
    // Progressive JPEGs keep their size in a different frame header.
    expect(checkPhoto(jpeg(640, 640, 0xc2))).toMatchObject({ ok: true, width: 640 });
  });

  it("refuses anything else, whatever it is called", () => {
    expect(checkPhoto(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toEqual({ ok: false, message: "Choose a photo: a JPEG or a PNG." });
    expect(checkPhoto(new Uint8Array())).toMatchObject({ ok: false, message: "That file is empty." });
    expect(checkPhoto(new Uint8Array(PHOTO_MAX_BYTES + 1).fill(0xff))).toMatchObject({ ok: false, message: "Photos can be at most 1 MB." });
  });

  it("refuses a photo too small to show, too big to be real, or that can't be read", () => {
    expect(checkPhoto(png(32, 32))).toMatchObject({ ok: false, message: /too small/ });
    expect(checkPhoto(png(9000, 9000))).toMatchObject({ ok: false, message: "That photo can't be read. Try another." });
    // A JPEG that starts its image data before saying how big it is.
    expect(checkPhoto(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x08, 0, 0, 0, 0]))).toMatchObject({ ok: false, message: /can't be read/ });
    // A JPEG cut off in the middle of a segment.
    expect(checkPhoto(jpeg(512, 512).subarray(0, 12))).toMatchObject({ ok: false, message: /can't be read/ });
  });
});
