import { describe, expect, it } from "vitest";
import { toXlsx } from "../../export/xlsx";
import { IMPORT_LIMITS, readCsv, readImportFile, toImportFile } from "./read";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("readCsv", () => {
  it("reads commas, quoted fields, doubled quotes and line breaks inside a field", () => {
    expect(readCsv('Name,Notes\r\n"Acme, Inc.","Said ""hi""\nthen left"\r\nBeta Co,\r\n')).toEqual([
      ["Name", "Notes"],
      ["Acme, Inc.", 'Said "hi"\nthen left'],
      ["Beta Co", ""],
    ]);
  });

  it("finds a semicolon or a tab from the header row", () => {
    expect(readCsv("Name;Email\nAcme;legal@acme.example")).toEqual([
      ["Name", "Email"],
      ["Acme", "legal@acme.example"],
    ]);
    expect(readCsv("Name\tEmail\nAcme, Inc.\tlegal@acme.example")).toEqual([
      ["Name", "Email"],
      ["Acme, Inc.", "legal@acme.example"],
    ]);
  });

  it("drops a byte-order mark and reads a lone CR as a line break", () => {
    expect(readCsv("﻿Name\rAcme\r")).toEqual([["Name"], ["Acme"]]);
  });

  it("keeps the rest of a field whose quote never closes", () => {
    expect(readCsv('Name\n"Acme')).toEqual([["Name"], ["Acme"]]);
  });
});

describe("toImportFile", () => {
  it("numbers rows as a spreadsheet does, skips blank ones, trims cells and tells repeated headers apart", () => {
    expect(
      toImportFile([
        [" Name ", "Email", "Email", ""],
        ["Acme", "a@acme.example", "b@acme.example"],
        ["", " "],
        ["Beta Co"],
      ]),
    ).toEqual({
      headers: ["Name", "Email", "Email 2", "Column 4"],
      rows: [
        { n: 2, cells: ["Acme", "a@acme.example", "b@acme.example", ""] },
        { n: 4, cells: ["Beta Co", "", "", ""] },
      ],
    });
  });
});

describe("readImportFile", () => {
  it("reads a CSV in UTF-8, and one saved by Windows Excel in its own code page", async () => {
    const utf8 = await readImportFile("clients.csv", bytes("Name\nJosé Álvarez\n"));
    // "Café" as Windows-1252 writes it: é is one byte, 0xE9, which isn't UTF-8.
    const ansi = await readImportFile("clients.csv", new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0x43, 0x61, 0x66, 0xe9]));
    expect(utf8).toEqual({ ok: true, file: { headers: ["Name"], rows: [{ n: 2, cells: ["José Álvarez"] }] } });
    expect(ansi).toEqual({ ok: true, file: { headers: ["Name"], rows: [{ n: 2, cells: ["Café"] }] } });
  });

  it("reads the first sheet of an .xlsx", async () => {
    const got = await readImportFile("clients.xlsx", toXlsx("Clients", [["Name"], ["Acme"]]));
    expect(got).toEqual({ ok: true, file: { headers: ["Name"], rows: [{ n: 2, cells: ["Acme"] }] } });
  });

  it("says what to do with a file it can't read", async () => {
    expect(await readImportFile("clients.xls", bytes("x"))).toEqual({ ok: false, message: "Save it as .xlsx or CSV in Excel, then choose it again." });
    expect(await readImportFile("clients.pdf", bytes("x"))).toEqual({ ok: false, message: "Choose a CSV or an Excel (.xlsx) file." });
    expect(await readImportFile("clients.csv", bytes(""))).toEqual({ ok: false, message: "This file is empty. Its first row should name its columns." });
    expect(await readImportFile("clients.csv", bytes("Name\n"))).toEqual({ ok: false, message: "This file has no rows under its header." });
    expect(await readImportFile("clients.xlsx", bytes("not a zip"))).toEqual({ ok: false, message: "This file isn't a workbook Excel can open." });
  });

  it("refuses a file over 5 MB or with more than 10,000 rows", async () => {
    const big = new Uint8Array(IMPORT_LIMITS.bytes + 1);
    const many = bytes(`Name\n${Array.from({ length: IMPORT_LIMITS.rows + 1 }, (_, i) => `Client ${i}`).join("\n")}`);
    expect(await readImportFile("clients.csv", big)).toEqual({ ok: false, message: "This file is over 5 MB. Split it, then import each part." });
    expect(await readImportFile("clients.csv", many)).toEqual({ ok: false, message: "This file has 10,001 rows. Import at most 10,000 at once: split it, then import each part." });
  });
});
