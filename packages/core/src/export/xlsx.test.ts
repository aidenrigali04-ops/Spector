import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { toXlsx } from "./xlsx";

/** A stored zip's files, read from its central directory, each checked against its CRC. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.byteLength - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const skip = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    expect(method).toBe(0);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(crc32(data) >>> 0).toBe(crc);
    files.set(name, new TextDecoder().decode(data));
    at += 46 + nameLength + skip;
  }
  return files;
}

describe("toXlsx", () => {
  it("the xlsx is a valid zip whose sheet holds the rows", () => {
    const files = unzip(
      toXlsx("Clients", [
        ["Name", "Open matters", "Created"],
        ["Acme <Corp> & Sons", 3, { date: "2026-12-05" }],
        ["=1+1", null, { date: "2026-12-05", time: "14:30" }],
      ]),
    );
    expect([...files.keys()].sort()).toEqual(
      ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"].sort(),
    );
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    // The header is bold; text is inline and escaped, never a formula; numbers and dates are values.
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Name</t></is></c>');
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">Acme &lt;Corp&gt; &amp; Sons</t></is></c>');
    expect(sheet).toContain('<c r="B2"><v>3</v></c>');
    expect(sheet).toContain('<c r="C2" s="2"><v>46361</v></c>');
    expect(sheet).toContain('<c r="A3" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(sheet).not.toContain('r="B3"');
    expect(sheet).toContain('<c r="C3" s="3"><v>46361.604166666664</v></c>');
    expect(sheet).not.toContain("<f>");
    // The header row stays in view.
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(files.get("xl/workbook.xml")).toContain('<sheet name="Clients" sheetId="1" r:id="rId1"/>');
    expect(files.get("xl/styles.xml")).toContain("<b/>");
  });

  it("drops what XML can't hold and names the sheet as Excel allows", () => {
    const files = unzip(toXlsx("Leads: 2026/12 [all]? *", [["Name"], ["Bell\u0007 & Co\u0000"], ["x".repeat(40_000)]]));
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain("<t xml:space=\"preserve\">Bell &amp; Co</t>");
    // Excel holds at most 32,767 characters in a cell.
    expect(sheet).toContain(`<t xml:space="preserve">${"x".repeat(32_767)}</t>`);
    expect(sheet).not.toContain("x".repeat(32_768));
    expect(files.get("xl/workbook.xml")).toContain('<sheet name="Leads 2026 12 all" sheetId="1" r:id="rId1"/>');
  });
});
