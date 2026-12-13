/*
 * The first sheet of an Excel workbook (.xlsx), as rows of text: a zip read by hand, its parts inflated with the
 * platform's DecompressionStream, and the few XML parts a sheet needs read without a parser (core runs in the
 * browser and on the server alike). Text stays text, a number reads as Excel shows it in General, a date as its
 * day ("2026-12-05"), TRUE and FALSE as they're written, and an error (#N/A) as nothing. A row the sheet skips
 * is an empty row, so row numbers stay the sheet's own.
 */

/** No part of a workbook is inflated past this: a small file that inflates without end is refused. */
const MAX_PART = 128 * 1024 * 1024;
const DAY_MS = 86_400_000;
/** Day 0 in Excel's 1900 date system (as the export writes), and in the 1904 system a Mac workbook may use. */
const EPOCH_1900 = Date.UTC(1899, 11, 30);
const EPOCH_1904 = Date.UTC(1904, 0, 1);
/** 31 December 9999, the last day Excel holds. */
const LAST_SERIAL = 2_958_465;
/** Excel's built-in number formats that show a date (14 to 17 and 22; 27 to 36 and 50 to 58 in East Asian Excel). */
const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

function notXlsx(): never {
  throw new Error("not an xlsx");
}

interface Entry {
  method: number;
  size: number;
  offset: number;
}

/** The zip's files by name, from its central directory. */
function entries(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last 22 bytes, unless a comment (up to 65,535 bytes) follows it.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65_535); at--) {
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) notXlsx();
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names = new TextDecoder();
  const out = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) notXlsx();
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    out.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLength + extra + comment;
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_PART) {
      await reader.cancel();
      notXlsx();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** A part's text, or null when the workbook hasn't one. */
async function part(bytes: Uint8Array, files: Map<string, Entry>, name: string): Promise<string | null> {
  const entry = files.get(name);
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== 0x04034b50) notXlsx();
  const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
  const data = bytes.subarray(start, start + entry.size);
  let raw: Uint8Array;
  if (entry.method === 0) raw = data;
  else if (entry.method === 8) {
    try {
      raw = await inflate(data);
    } catch {
      notXlsx();
    }
  } else notXlsx();
  return new TextDecoder().decode(raw);
}

/** An element's name in a pattern, with any namespace prefix a generator gives it (<x:row>). */
const P = "(?:[\\w.-]+:)?";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML text as it reads: entities, character references, and Excel's _x000D_ escapes. */
function text(xml: string): string {
  return xml
    .replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (_, hex: string, dec: string, name: string) =>
      hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name]!,
    )
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/** An attribute of a start tag, whatever its namespace prefix. */
function attribute(tag: string, name: string): string | null {
  const found = new RegExp(`\\s(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return found ? text(found[1] ?? found[2] ?? "") : null;
}

/** The text runs of a string item (<si>) or an inline string (<is>), leaving out phonetic guides. */
function runs(xml: string): string {
  let out = "";
  const phonetic = new RegExp(`<${P}rPh\\b[\\s\\S]*?<\\/${P}rPh>`, "g");
  for (const t of xml.replace(phonetic, "").matchAll(new RegExp(`<${P}t(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${P}t>|<${P}t(?:\\s[^>]*)?\\/>`, "g"))) out += text(t[1] ?? "");
  return out;
}

function sharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  return [...xml.matchAll(new RegExp(`<${P}si(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${P}si>|<${P}si(?:\\s[^>]*)?\\/>`, "g"))].map((si) => runs(si[1] ?? ""));
}

/** Whether a number format shows a date: it has a day or a year, outside quoted text, escapes and [brackets]. */
function showsDate(code: string): boolean {
  return /[dy]/i.test(code.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, ""));
}

/** For each cell style (a cell's s), whether it shows a date. */
function dateStyles(xml: string | null): boolean[] {
  if (!xml) return [];
  const custom = new Map<number, string>();
  for (const f of xml.matchAll(new RegExp(`<${P}numFmt\\s[^>]*>`, "g"))) {
    const id = Number(attribute(f[0], "numFmtId"));
    const code = attribute(f[0], "formatCode");
    if (code !== null) custom.set(id, code);
  }
  const xfs = new RegExp(`<${P}cellXfs\\b[^>]*>([\\s\\S]*?)<\\/${P}cellXfs>`).exec(xml)?.[1] ?? "";
  return [...xfs.matchAll(new RegExp(`<${P}xf\\b[^>]*>`, "g"))].map((xf) => {
    const id = Number(attribute(xf[0], "numFmtId") ?? 0);
    const code = custom.get(id);
    return code === undefined ? DATE_FORMATS.has(id) : showsDate(code);
  });
}

/** Where the workbook's first sheet is, as a path in the zip. */
function firstSheet(workbook: string | null, rels: string | null): string {
  const fallback = "xl/worksheets/sheet1.xml";
  const sheet = workbook && new RegExp(`<${P}sheet\\s[^>]*>`).exec(workbook)?.[0];
  const id = sheet ? attribute(sheet, "id") : null;
  if (!id || !rels) return fallback;
  for (const rel of rels.matchAll(new RegExp(`<${P}Relationship\\s[^>]*>`, "g"))) {
    if (attribute(rel[0], "Id") !== id) continue;
    const target = attribute(rel[0], "Target");
    if (!target) return fallback;
    const path = target.startsWith("/") ? target.slice(1).split("/") : ["xl", ...target.split("/")];
    const out: string[] = [];
    for (const step of path) {
      if (step === "..") out.pop();
      else if (step && step !== ".") out.push(step);
    }
    return out.join("/");
  }
  return fallback;
}

/** A number as Excel's General format shows it: at most 15 significant digits, so 0.30000000000000004 is 0.3. */
function general(value: string): string {
  const n = Number(value);
  return value.trim() && Number.isFinite(n) ? String(Number(n.toPrecision(15))) : value;
}

/** A date serial's day, or null when it isn't one Excel holds. */
function day(value: string, date1904: boolean): string | null {
  const serial = Number(value);
  if (!value.trim() || !Number.isFinite(serial) || serial < 0 || serial > LAST_SERIAL) return null;
  // A time on the day doesn't move the day; the nudge keeps 23:59:59.9999 from rounding into the next one.
  let whole = Math.floor(serial + 1e-9);
  // Excel's 1900 system counts a 29 February 1900 that never was: days before it are one day later.
  if (!date1904 && whole < 60) whole += 1;
  return new Date((date1904 ? EPOCH_1904 : EPOCH_1900) + whole * DAY_MS).toISOString().slice(0, 10);
}

/** Column A is 0, Z is 25, AA is 26. */
function column(ref: string): number | null {
  const letters = /^([A-Z]{1,3})\d*$/i.exec(ref)?.[1];
  if (!letters) return null;
  let n = 0;
  for (const c of letters.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/** The first sheet's rows, each cell as text. Rejects with "not an xlsx" when the bytes aren't a workbook. */
export async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const files = entries(bytes);
  const [workbook, rels, strings, styles] = await Promise.all([
    part(bytes, files, "xl/workbook.xml"),
    part(bytes, files, "xl/_rels/workbook.xml.rels"),
    part(bytes, files, "xl/sharedStrings.xml"),
    part(bytes, files, "xl/styles.xml"),
  ]);
  if (workbook === null) notXlsx();
  const sheet = await part(bytes, files, firstSheet(workbook, rels));
  if (sheet === null) notXlsx();
  const shared = sharedStrings(strings);
  const dates = dateStyles(styles);
  const pr = new RegExp(`<${P}workbookPr\\b[^>]*>`).exec(workbook)?.[0];
  const date1904 = pr ? ["1", "true"].includes(attribute(pr, "date1904") ?? "") : false;

  const rows: string[][] = [];
  let next = 0;
  const ROW = new RegExp(`<${P}row\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${P}row>)`, "g");
  const CELL = new RegExp(`<${P}c\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${P}c>)`, "g");
  const VALUE = new RegExp(`<${P}v(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${P}v>`);
  const INLINE = new RegExp(`<${P}is(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${P}is>`);
  for (const row of sheet.matchAll(ROW)) {
    const r = Number(attribute(row[1] ?? "", "r"));
    const index = Number.isInteger(r) && r >= 1 ? r - 1 : next;
    next = index + 1;
    const cells: string[] = [];
    let col = 0;
    for (const c of (row[2] ?? "").matchAll(CELL)) {
      const tag = c[1] ?? "";
      const at = column(attribute(tag, "r") ?? "") ?? col;
      col = at + 1;
      const inner = c[2] ?? "";
      const v = VALUE.exec(inner)?.[1];
      const raw = v === undefined ? "" : text(v);
      let value: string;
      switch (attribute(tag, "t")) {
        case "s":
          value = shared[Number(raw)] ?? "";
          break;
        case "inlineStr":
          value = runs(INLINE.exec(inner)?.[1] ?? "");
          break;
        case "str":
          value = raw;
          break;
        case "b":
          value = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : "";
          break;
        case "e":
          value = "";
          break;
        case "d":
          value = raw.slice(0, 10);
          break;
        default:
          value = (dates[Number(attribute(tag, "s") ?? 0)] && day(raw, date1904)) || general(raw);
      }
      cells[at] = value;
    }
    rows[index] = Array.from(cells, (cell) => cell ?? "");
  }

  // A row as wide as the widest, leaving out cells that hold nothing (a styled empty cell far to the right).
  const trimmed = Array.from(rows, (row) => {
    const out = row ?? [];
    let end = out.length;
    while (end > 0 && out[end - 1] === "") end--;
    return out.slice(0, end);
  });
  const width = trimmed.reduce((n, row) => Math.max(n, row.length), 0);
  return trimmed.map((row) => (row.length ? [...row, ...Array<string>(width - row.length).fill("")] : []));
}
