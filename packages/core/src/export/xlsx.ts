/*
 * A one-sheet Excel workbook (Office Open XML), small enough to write by hand: a zip, stored rather
 * than compressed, of six XML parts. Text goes in as inline strings, which Excel never reads as a
 * formula; numbers and dates go in as values, so they sort and add up. The header row is bold and
 * stays in view, and each column starts as wide as what it holds.
 */

/** A day ("2026-12-05"), or a time on the firm's clock ("2026-12-05", "14:30"): a date Excel can sort. */
export interface XlsxDate {
  date: string;
  time?: string;
}

export type XlsxCell = string | number | null | XlsxDate;

/** Excel holds at most this many characters in a cell. */
const CELL_LIMIT = 32_767;
/** The characters XML 1.0 can't hold, as in a pasted control code. */
const NOT_XML = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})$/;
/** Excel's day 0, in its 1900 system: every date from March 1900 on counts from here. */
const EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

/** Styles, by their place in styles.xml's cellXfs. */
const BOLD = 1;
const DATE = 2;
const DATE_TIME = 3;

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Text as a cell can hold it: no characters XML refuses, and no more than Excel keeps. */
function cellText(value: string): string {
  let text = value.replace(NOT_XML, "");
  if (text.length > CELL_LIMIT) {
    text = text.slice(0, CELL_LIMIT);
    // Don't leave half of a character that takes two code units.
    if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
  }
  return text;
}

/** A sheet's name as Excel allows it: up to 31 characters, none of : \ / ? * [ ], not inside quotes. */
export function sheetName(name: string): string {
  const clean = name
    .replace(NOT_XML, "")
    .replace(/[:\\/?*[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^'+|'+$/g, "")
    .slice(0, 31)
    .trim();
  return clean || "Sheet1";
}

/** Column 0 is A, 25 is Z, 26 is AA. */
function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Excel's serial number for a day and time, or null if either isn't one. */
function serial(cell: XlsxDate): number | null {
  const day = DAY.exec(cell.date);
  if (!day) return null;
  const at = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  if (Number.isNaN(at)) return null;
  let value = (at - EPOCH) / DAY_MS;
  if (cell.time !== undefined) {
    const clock = CLOCK.exec(cell.time);
    if (!clock || Number(clock[1]) > 23 || Number(clock[2]) > 59) return null;
    value += (Number(clock[1]) * 60 + Number(clock[2])) / 1440;
  }
  return value;
}

function cellXml(cell: XlsxCell, ref: string, header: boolean): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") return Number.isFinite(cell) ? `<c r="${ref}"${header ? ` s="${BOLD}"` : ""}><v>${cell}</v></c>` : "";
  if (typeof cell === "object") {
    const value = serial(cell);
    return value === null ? "" : `<c r="${ref}" s="${cell.time === undefined ? DATE : DATE_TIME}"><v>${value}</v></c>`;
  }
  const text = cellText(cell);
  return `<c r="${ref}" t="inlineStr"${header ? ` s="${BOLD}"` : ""}><is><t xml:space="preserve">${escape(text)}</t></is></c>`;
}

/** How wide a column starts, in characters: as wide as its widest value in the first rows, within limits. */
function widths(rows: readonly (readonly XlsxCell[])[]): number[] {
  const out: number[] = [];
  for (const row of rows.slice(0, 500)) {
    row.forEach((cell, i) => {
      const length = cell === null ? 0 : typeof cell === "object" ? (cell.time === undefined ? 10 : 16) : String(cell).length;
      out[i] = Math.max(out[i] ?? 8, Math.min(60, length));
    });
  }
  return out.map((w) => w + 2);
}

function sheetXml(rows: readonly (readonly XlsxCell[])[]): string {
  const cols = widths(rows)
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("");
  const data = rows
    .map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => cellXml(cell, `${columnName(c)}${r + 1}`, r === 0)).join("")}</row>`)
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    (cols ? `<cols>${cols}</cols>` : "") +
    `<sheetData>${data}</sheetData>` +
    `</worksheet>`
  );
}

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
const CONTENT_TYPES =
  XML +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
  `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
  `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
  `</Types>`;
const ROOT_RELS =
  XML +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
  `</Relationships>`;
const WORKBOOK_RELS =
  XML +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
  `</Relationships>`;
// Regular and bold; plain cells, the bold header, and Excel's own date (14) and date-and-time (22) formats.
const STYLES =
  XML +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="4">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

const workbookXml = (name: string) =>
  XML +
  `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
  `<sheets><sheet name="${escape(name).replace(/"/g, "&quot;")}" sheetId="1" r:id="rId1"/></sheets>` +
  `</workbook>`;

/** One sheet of rows, the first being the header, as an .xlsx file's bytes. */
export function toXlsx(sheet: string, rows: readonly (readonly XlsxCell[])[]): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  return storedZip([
    ["[Content_Types].xml", encode.encode(CONTENT_TYPES)],
    ["_rels/.rels", encode.encode(ROOT_RELS)],
    ["xl/workbook.xml", encode.encode(workbookXml(sheetName(sheet)))],
    ["xl/_rels/workbook.xml.rels", encode.encode(WORKBOOK_RELS)],
    ["xl/styles.xml", encode.encode(STYLES)],
    ["xl/worksheets/sheet1.xml", encode.encode(sheetXml(rows))],
  ]);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Files in a zip, stored as they are (method 0), dated 1 January 1980 so the same rows make the same bytes. */
function storedZip(files: readonly (readonly [string, Uint8Array])[]): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const path = encode.encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, path.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), path, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, 0, true);
    entry.setUint16(14, DOS_DATE, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, path.length, true);
    entry.setUint16(30, 0, true);
    entry.setUint16(32, 0, true);
    entry.setUint16(34, 0, true);
    entry.setUint16(36, 0, true);
    entry.setUint32(38, 0, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), path);
    offset += 30 + path.length + data.length;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
