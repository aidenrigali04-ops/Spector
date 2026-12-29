/*
 * The kinds of files a matter's record can be (Firm setup slice 5), for the browser that adds one and the server that
 * hands it back. What a file is comes from how it begins, never from its name: a photo sent as "scan.pdf" is a photo.
 * The database holds the same list (RECORD_TYPES in packages/db/src/repo/evidence.ts; a test compares them).
 */

export const WORD_FILE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const KINDS = {
  "application/pdf": { label: "PDF", endings: ["pdf"] },
  [WORD_FILE]: { label: "Word file", endings: ["docx"] },
  "image/jpeg": { label: "Photo", endings: ["jpg", "jpeg", "jpe", "jfif"] },
  "image/png": { label: "Photo", endings: ["png"] },
  "image/tiff": { label: "Scan", endings: ["tif", "tiff"] },
} as const;

export type RecordFileType = keyof typeof KINDS;
export const RECORD_FILE_TYPES = Object.keys(KINDS) as RecordFileType[];
/** What the file chooser offers. HEIC isn't in it, so that an iPhone turns its photos into JPEGs (not yet tried on one). */
export const RECORD_ACCEPT = [...RECORD_FILE_TYPES, ...Object.values(KINDS).flatMap((k) => k.endings.map((e) => `.${e}`))].join(",");
export const RECORD_MAX_BYTES = 200 * 1024 * 1024;

export const recordKind = (type: RecordFileType): string => KINDS[type].label;
/**
 * Whether a record's page shows the file itself: a photo as it was taken, which a browser can't do for a TIFF. One that
 * was cut into pages is shown page by page, and so is one that was removed, whose original isn't handed out any more.
 */
export const isShownAsTaken = (record: { type: RecordFileType; pageCount: number | null; removedAt: string | null }): boolean =>
  (record.type === "image/jpeg" || record.type === "image/png") && record.pageCount === 1 && !record.removedAt;

/** The name a record is saved under: its own, with the ending its kind has if it has none of them. */
export function recordFileName(name: string, type: RecordFileType): string {
  const { endings } = KINDS[type];
  const ending = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return ending && (endings as readonly string[]).includes(ending) ? name : `${name}.${endings[0]}`;
}

const ONLY = "Only PDFs, Word files (.docx) and photos (JPEG, PNG or TIFF) can be added.";

const begins = (bytes: Uint8Array, start: number[], at = 0) => start.every((b, i) => bytes[at + i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** What kind of record a file is, from its first 1,024 bytes; or why it can't be one, and what to do instead. */
export function recordTypeOf(name: string, start: Uint8Array): { type: RecordFileType } | { message: string } {
  const ending = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  // Asked before anything looks inside: a zip can hold PDFs as they are, and a PDF's reader would open the last of them.
  if (begins(start, [0x50, 0x4b, 0x03, 0x04])) {
    if (ending === "docx") return { type: WORD_FILE };
    if (ending === "docm" || ending === "dotx" || ending === "dotm") return { message: "Open this file in Word and save it as a Word document (.docx), then add that." };
    if (ending === "zip" || ending === "pdf" || !ending) return { message: `${ONLY} Unzip this file, then add what's in it.` };
    return { message: `${ONLY} Save this file as a PDF, then add that.` };
  }
  if (begins(start, [0xff, 0xd8, 0xff])) return { type: "image/jpeg" };
  if (begins(start, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: "image/png" };
  if (begins(start, [0x49, 0x49, 0x2a, 0x00]) || begins(start, [0x4d, 0x4d, 0x00, 0x2a])) return { type: "image/tiff" };
  // A PDF may have something else in front of it.
  if (ascii(start, 0, 1024).includes("%PDF-")) return { type: "application/pdf" };
  // What Word 2003 and before wrote, and what Word puts around a file with a password.
  if (begins(start, [0xd0, 0xcf, 0x11, 0xe0])) {
    if (ending === "docx") return { message: "This Word file has a password. Remove it in Word, then add the file again." };
    if (ending === "doc" || ending === "dot") return { message: "This is an older kind of Word file. Open it in Word and save it as .docx, then add that." };
  }
  if (ascii(start, 4, 8) === "ftyp" && /^(?:hei|hev|mif|msf)/.test(ascii(start, 8, 12))) return { message: "This photo is in Apple's HEIC format. Save it as a JPEG, then add that." };
  // A PDF that doesn't begin as one may still open: reading it says so if it doesn't.
  if (ending === "pdf") return { type: "application/pdf" };
  return { message: `${ONLY} Save this file as a PDF, then add that.` };
}
