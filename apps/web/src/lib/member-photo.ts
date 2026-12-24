import "server-only";

/*
 * What a person may store as their profile photo (S3): a PNG or a JPEG, at most 1 MB, 64 to 4096 pixels a side,
 * judged by its bytes, never by its name or the type the browser declared. The editor crops and shrinks a photo to
 * a 512-pixel JPEG before it is sent, so a real upload is far inside these limits; they hold against anything
 * posted to the action directly. Photos are served only through <img>, with nosniff and a sandboxing CSP
 * (app/api/profile/photos/[id]).
 */

export const PHOTO_MAX_BYTES = 1_048_576;
const MIN_SIDE = 64;
const MAX_SIDE = 4096;

export type PhotoCheck = { ok: true; contentType: "image/png" | "image/jpeg"; width: number; height: number } | { ok: false; message: string };

const NOT_A_PHOTO = "Choose a photo: a JPEG or a PNG.";
const UNREADABLE = "That photo can't be read. Try another.";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function checkPhoto(bytes: Uint8Array): PhotoCheck {
  if (bytes.length === 0) return { ok: false, message: "That file is empty." };
  if (bytes.length > PHOTO_MAX_BYTES) return { ok: false, message: "Photos can be at most 1 MB." };
  const size = PNG_SIGNATURE.every((b, i) => bytes[i] === b) ? pngSize(bytes) : bytes[0] === 0xff && bytes[1] === 0xd8 ? jpegSize(bytes) : undefined;
  if (size === undefined) return { ok: false, message: NOT_A_PHOTO };
  if (size === null) return { ok: false, message: UNREADABLE };
  const { width, height, contentType } = size;
  if (width < MIN_SIDE || height < MIN_SIDE) return { ok: false, message: "That photo is too small. Use one at least 128 pixels wide." };
  if (width > MAX_SIDE || height > MAX_SIDE) return { ok: false, message: UNREADABLE };
  return { ok: true, contentType, width, height };
}

type Size = { width: number; height: number; contentType: "image/png" | "image/jpeg" } | null;

function pngSize(bytes: Uint8Array): Size {
  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20), contentType: "image/png" };
}

/** Start-of-frame markers: baseline, extended, progressive and lossless, in each coding. Not DHT (C4), JPG (C8) or DAC (CC). */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** Walks a JPEG's segments to its frame header, which holds the size. Null when the walk runs off the end. */
function jpegSize(bytes: Uint8Array): Size {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // markers without a length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // the image or its data began before any frame header
    const length = view.getUint16(i + 2);
    if (length < 2) return null;
    if (SOF.has(marker)) {
      if (i + 9 > bytes.length) return null;
      return { height: view.getUint16(i + 5), width: view.getUint16(i + 7), contentType: "image/jpeg" };
    }
    i += 2 + length;
  }
  return null;
}
