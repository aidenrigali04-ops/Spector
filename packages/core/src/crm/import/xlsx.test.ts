import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toXlsx } from "../../export/xlsx";
import { readXlsx } from "./xlsx";

/** A zip of these files, each deflated as Excel writes them. The reader doesn't check CRCs, so they're 0. */
function deflatedZip(files: Record<string, string>): Uint8Array {
  const encode = new TextEncoder();
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = encode.encode(text);
    const data = new Uint8Array(deflateRawSync(raw));
    const nameBytes = encode.encode(name);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const entry = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    entry.set(nameBytes, 46);
    locals.push(local);
    central.push(entry);
    offset += local.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const part of [...locals, ...central, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** A workbook as Excel saves one: shared strings, styles with a date format, two sheets, the first not sheet1.xml. */
function excelWorkbook({ date1904 = false }: { date1904?: boolean } = {}): Uint8Array {
  return deflatedZip({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": `<workbook ${MAIN}>${date1904 ? '<workbookPr date1904="1"/>' : ""}<sheets><sheet name="Clients" sheetId="2" r:id="rId7"/><sheet name="Other" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    "xl/sharedStrings.xml": `<sst ${MAIN}><si><t>Name</t></si><si><t>Since</t></si><si><t>Revenue</t></si><si><r><rPr><b/></rPr><t>Acme</t></r><r><t xml:space="preserve"> &amp; Sons</t></r></si><si><t>Active</t></si></sst>`,
    "xl/styles.xml": `<styleSheet ${MAIN}><numFmts count="1"><numFmt numFmtId="164" formatCode="d\\-mmm\\-yy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<worksheet ${MAIN}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Wrong sheet</t></is></c></row></sheetData></worksheet>`,
    "xl/worksheets/sheet2.xml":
      `<worksheet ${MAIN}><sheetData>` +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="E1" t="str"><v>Active?</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" s="1"><v>46361</v></c><c r="C2"><v>1250.5</v></c><c r="D2" t="e"><v>#N/A</v></c><c r="E2" t="b"><v>1</v></c></row>' +
      '<row r="4"><c r="A4" t="inlineStr"><is><t>Beta Co</t></is></c><c r="B4" s="2"><v>46000</v></c><c r="C4"><v>0.30000000000000004</v></c></row>' +
      "</sheetData></worksheet>",
  });
}

describe("readXlsx", () => {
  it("reads back what the export writes: text, numbers and dates as days", async () => {
    const file = toXlsx("Clients", [
      ["Name", "Matters", "Since"],
      ["Acme <Supply> & Co", 3, { date: "2026-12-05" }],
      ["Beta", null, { date: "2027-01-02", time: "14:30" }],
    ]);
    expect(await readXlsx(file)).toEqual([
      ["Name", "Matters", "Since"],
      ["Acme <Supply> & Co", "3", "2026-12-05"],
      ["Beta", "", "2027-01-02"],
    ]);
  });

  it("reads a workbook Excel compressed: its first sheet, shared and rich strings, date formats, gaps kept", async () => {
    expect(await readXlsx(excelWorkbook())).toEqual([
      ["Name", "Since", "Revenue", "", "Active?"],
      ["Acme & Sons", "2026-12-05", "1250.5", "", "TRUE"],
      [],
      ["Beta Co", "2025-12-09", "0.3", "", ""],
    ]);
  });

  it("counts days from 1904 when the workbook does", async () => {
    const rows = await readXlsx(excelWorkbook({ date1904: true }));
    expect(rows[1]![1]).toBe("2030-12-06");
  });

  it("reads a workbook whose parts name their elements with a prefix, as some generators write them", async () => {
    const X = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const file = deflatedZip({
      "xl/workbook.xml": `<x:workbook ${X}><x:sheets><x:sheet name="Clients" sheetId="1" r:id="rId1" xmlns:r="r"/></x:sheets></x:workbook>`,
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": `<x:worksheet ${X}><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Name</x:t></x:is></x:c></x:row><x:row r="2"><x:c r="A2"><x:v>42</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
    });
    expect(await readXlsx(file)).toEqual([["Name"], ["42"]]);
  });

  it("refuses bytes that aren't a workbook", async () => {
    await expect(readXlsx(new TextEncoder().encode("Name,Email"))).rejects.toThrow("not an xlsx");
  });
});
