/*
 * Images in a document (Task 19). An image is a file the firm keeps, and the document's text holds only its id,
 * its alt text and the width it's shown at: the page asks /api/docs/images/<id> for it, and the server checks
 * the matter's wall before it sends anything. An image sits in a line of text, like a character, and is
 * resized from its corners, its height following its width.
 *
 * Only the kinds a browser shows and a firm sends in a document: PNG, JPEG, GIF and WebP, up to 10 MB. No SVG,
 * which can carry script.
 */

import { PX_PER_INCH } from "./page";

/** The node's name in a document's content. */
export const IMAGE = "image";

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/** The largest file a document takes, as the database and the bucket hold it. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** The largest side, in pixels, an image may have. */
export const MAX_IMAGE_SIDE = 20000;

/** The longest alt text kept. */
export const MAX_ALT_TEXT = 1000;

/** A shown width, in CSS pixels, an image can't go under or over (the page narrows it further). */
export const MIN_IMAGE_WIDTH = 16;
export const MAX_IMAGE_WIDTH = 2000;

export const isImageType = (value: unknown): value is ImageType =>
  typeof value === "string" && (IMAGE_TYPES as readonly string[]).includes(value);

/**
 * The kind a file's first bytes say it is, or null when they say none we take. A file is taken by what it is,
 * never by its name or the type the browser gave it.
 */
export function imageTypeOf(head: Uint8Array): ImageType | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, j) => head[i + j] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61)
    return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** A shown side as the document keeps it: whole pixels within the limits, or null (unset) for anything else. */
export function imageWidthOf(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  return Math.min(MAX_IMAGE_WIDTH, Math.max(MIN_IMAGE_WIDTH, Math.round(n)));
}

/** Alt text as kept: one line, trimmed, at most MAX_ALT_TEXT characters. */
export const altTextOf = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_ALT_TEXT) : "";

/** The height an image shows at for `width`, keeping its shape. */
export const heightFor = (width: number, natural: { width: number; height: number }): number =>
  natural.width > 0 ? Math.round((width * natural.height) / natural.width) : width;

/**
 * The size an image is shown at to fit `box` (the page's text, in pixels), keeping its shape: its own size when
 * that fits, never larger, and never under the least width.
 */
export function fitImage(
  natural: { width: number; height: number },
  box: { width: number; height: number },
): { width: number; height: number } {
  const scale = Math.min(1, box.width / natural.width, box.height / natural.height);
  const width = Math.max(MIN_IMAGE_WIDTH, Math.min(MAX_IMAGE_WIDTH, Math.round(natural.width * scale)));
  return { width, height: Math.max(1, heightFor(width, natural)) };
}

/** Pixels as inches, to two places, for the Size dialog. */
export const inchesOf = (px: number): number => Math.round((px / PX_PER_INCH) * 100) / 100;

/** Inches typed in the Size dialog as pixels, or null when they aren't a size. */
export function pixelsOf(inches: string): number | null {
  const n = Number(inches.trim().replace(/(?:in|″|")$/i, "").trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return imageWidthOf(n * PX_PER_INCH);
}
