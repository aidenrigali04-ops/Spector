import { readXlsx } from "./xlsx";

/*
 * An import's file, read in the browser: a CSV (comma, semicolon or tab, found from its header row) or an Excel
 * workbook's first sheet, as a header and numbered rows of trimmed text. What it can't read comes back as what to
 * do about it, in words a person can act on.
 */

/** At most 5 MB and 10,000 rows (the bulk limit) at once. */
export const IMPORT_LIMITS = { bytes: 5 * 1024 * 1024, rows: 10_000 } as const;

/** A row of the file: its number as a spreadsheet shows it (the header is row 1), and a cell for each column. */
export interface ImportRow {
  n: number;
  cells: string[];
}

/** The file's columns, each named once, and its rows that hold anything. */
export interface ImportFile {
  headers: string[];
  rows: ImportRow[];
}

export type ReadImport = { ok: true; file: ImportFile } | { ok: false; message: string };

const DELIMITERS = [",", ";", "\t"] as const;

/** The delimiter the header row uses most, outside quotes; a comma when it has none. */
function delimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && counts.has(c)) counts.set(c, counts.get(c)! + 1);
  }
  let best: string = ",";
  for (const d of DELIMITERS) if (counts.get(d)! > counts.get(best)!) best = d;
  return best;
}

/** A CSV's rows as written: quoted fields with doubled quotes and line breaks, any line ending, no byte-order mark. */
export function readCsv(input: string): string[][] {
  const text = input.startsWith("﻿") ? input.slice(1) : input;
  const d = delimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
      continue;
    }
    if (c === '"' && field === "") {
      quoted = true;
      started = true;
    } else if (c === d) {
      row.push(field);
      field = "";
      started = true;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      started = false;
    } else {
      field += c;
      started = true;
    }
  }
  // The last line, unless the file ended with its line break.
  if (started || field) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** The header named and each column told apart, then each row that holds anything, numbered as a spreadsheet does. */
export function toImportFile(table: readonly (readonly string[])[]): ImportFile {
  const header = (table[0] ?? []).map((cell) => cell.trim());
  const filled = (row: readonly string[]) => {
    let end = row.length;
    while (end > 0 && !row[end - 1]!.trim()) end--;
    return end;
  };
  const width = table.slice(1).reduce((n, row) => Math.max(n, filled(row)), header.length);
  const seen = new Set<string>();
  const headers = Array.from({ length: width }, (_, i) => {
    const base = header[i] || `Column ${i + 1}`;
    let name = base;
    for (let k = 2; seen.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    seen.add(name.toLowerCase());
    return name;
  });
  const rows: ImportRow[] = [];
  table.slice(1).forEach((row, i) => {
    const cells = Array.from({ length: width }, (_, c) => (row[c] ?? "").trim());
    if (cells.some(Boolean)) rows.push({ n: i + 2, cells });
  });
  return { headers, rows };
}

/** A text file's characters: UTF-8 (with or without a byte-order mark), UTF-16 with one, else Windows' own code page. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows saves "CSV" in the machine's code page, Windows-1252 in the US and Western Europe.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const TEXT = /\.(csv|tsv|txt)$/i;
const XLSX = /\.xlsx$/i;
/** Spreadsheet files Excel can save again as .xlsx or CSV. */
const OTHER_SHEET = /\.(xls|xlsm|xlsb|ods|numbers)$/i;

/** The file chosen for an import, read as its header and rows, or what to do about it. */
export async function readImportFile(name: string, bytes: Uint8Array): Promise<ReadImport> {
  const xlsx = XLSX.test(name);
  if (!xlsx && !TEXT.test(name)) {
    return { ok: false, message: OTHER_SHEET.test(name) ? "Save it as .xlsx or CSV in Excel, then choose it again." : "Choose a CSV or an Excel (.xlsx) file." };
  }
  if (bytes.length > IMPORT_LIMITS.bytes) return { ok: false, message: "This file is over 5 MB. Split it, then import each part." };
  let table: string[][];
  if (xlsx) {
    try {
      table = await readXlsx(bytes);
    } catch {
      return { ok: false, message: "This file isn't a workbook Excel can open." };
    }
  } else table = readCsv(decode(bytes));
  if (!table[0]?.some((cell) => cell.trim())) return { ok: false, message: "This file is empty. Its first row should name its columns." };
  const file = toImportFile(table);
  if (!file.rows.length) return { ok: false, message: "This file has no rows under its header." };
  if (file.rows.length > IMPORT_LIMITS.rows) {
    const count = file.rows.length.toLocaleString("en-US");
    return { ok: false, message: `This file has ${count} rows. Import at most ${IMPORT_LIMITS.rows.toLocaleString("en-US")} at once: split it, then import each part.` };
  }
  return { ok: true, file };
}
