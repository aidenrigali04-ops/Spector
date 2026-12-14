import { MAX_SIGNATURE_IMAGE } from "@spector/core/agreements";

/*
 * An uploaded signature, made ready to sign with: a photo or scan of it on paper becomes a PNG of the ink alone,
 * cropped to it, on a clear background, so it sits on the signing line like a drawn one (and turns light with the
 * page in dark mode). Kept as a drawn one is: a PNG data URL no larger than MAX_SIGNATURE_IMAGE.
 */

/** The largest file taken, before it's made smaller. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** How a pixel reads: 0 (black) to 255 (white). */
const lightness = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * How light the paper is, read from the picture itself: most of a signature's picture is paper, so a pixel lighter
 * than nine in ten others is paper. A phone photo indoors reads grey (170–210), a scan near white; the cut sits a
 * little below it, so the paper's own grain goes too. Never above 235 (a white page) or below 110 (a dark one).
 */
export function paperLevel(data: Uint8ClampedArray): number {
  const counts = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    counts[Math.round(lightness(data[i]!, data[i + 1]!, data[i + 2]!))]! += 1;
    n += 1;
  }
  if (n === 0) return 215;
  let seen = 0;
  let level = 255;
  for (let l = 0; l < 256; l++) {
    seen += counts[l]!;
    if (seen >= n * 0.9) {
      level = l;
      break;
    }
  }
  return Math.max(110, Math.min(235, level - 15));
}

/**
 * Takes the paper out: pixels as light as `paper` or lighter become clear, and those between it and `ink` fade, so
 * the edge of a stroke stays smooth. RGBA, in place.
 */
export function clearPaper(data: Uint8ClampedArray, paper = 215, ink = paper - 75): void {
  for (let i = 0; i < data.length; i += 4) {
    const l = lightness(data[i]!, data[i + 1]!, data[i + 2]!);
    if (l >= paper) data[i + 3] = 0;
    else if (l > ink) data[i + 3] = Math.round(data[i + 3]! * ((paper - l) / (paper - ink)));
  }
}

/** Where the ink is: the smallest box holding every pixel more than faintly visible, or null when there's none. */
export function inkBounds(data: Uint8ClampedArray, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  let top = height;
  let left = width;
  let bottom = -1;
  let right = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! > 24) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  return bottom < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** The scale that fits w × h inside maxW × maxH, never enlarging. */
export const fitScale = (w: number, h: number, maxW: number, maxH: number) => Math.min(1, maxW / w, maxH / h);

export type UploadResult = { ok: true; png: string } | { ok: false; message: string };

/** A file the signer chose, as a signature: checked, its paper taken out, cropped and kept small. */
export async function signatureFromFile(file: File): Promise<UploadResult> {
  if (!UPLOAD_TYPES.includes(file.type)) return { ok: false, message: "Choose a PNG, JPEG, WebP or GIF picture." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "Choose a picture under 10 MB." };
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file);
  } catch {
    return { ok: false, message: "That picture couldn't be opened. Try another." };
  }
  // Read at a working size: big enough for a clean edge, small enough to be quick.
  const s = fitScale(picture.width, picture.height, 1600, 900);
  const w = Math.max(1, Math.round(picture.width * s));
  const h = Math.max(1, Math.round(picture.height * s));
  const work = document.createElement("canvas");
  work.width = w;
  work.height = h;
  const cantPrepare: UploadResult = { ok: false, message: "This browser can't prepare a picture. Draw or type your signature instead." };
  const g = work.getContext("2d", { willReadFrequently: true });
  if (!g) {
    picture.close();
    return cantPrepare;
  }
  g.imageSmoothingQuality = "high";
  g.drawImage(picture, 0, 0, w, h);
  picture.close();
  const pixels = g.getImageData(0, 0, w, h);
  clearPaper(pixels.data, paperLevel(pixels.data));
  const box = inkBounds(pixels.data, w, h);
  if (!box) return { ok: false, message: "No signature showed up in that picture. Use one of your signature on plain, light paper." };
  g.putImageData(pixels, 0, 0);

  // Cropped to the ink with a little room, and made smaller until it's within what's kept.
  const pad = 8;
  const sx = Math.max(0, box.x - pad);
  const sy = Math.max(0, box.y - pad);
  const sw = Math.min(w - sx, box.w + pad * 2);
  const sh = Math.min(h - sy, box.h + pad * 2);
  for (let scale = fitScale(sw, sh, 900, 300); scale > 0.1; scale *= 0.75) {
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(sw * scale));
    out.height = Math.max(1, Math.round(sh * scale));
    const o = out.getContext("2d");
    // No canvas to draw on (a phone out of canvas memory): nothing would be drawn, so nothing is kept.
    if (!o) return cantPrepare;
    o.imageSmoothingQuality = "high";
    o.drawImage(work, sx, sy, sw, sh, 0, 0, out.width, out.height);
    const png = out.toDataURL("image/png");
    if (png.startsWith("data:image/png;base64,") && png.length <= MAX_SIGNATURE_IMAGE) return { ok: true, png };
  }
  return { ok: false, message: "That picture has too much in it to keep. Crop it to your signature and try again." };
}
