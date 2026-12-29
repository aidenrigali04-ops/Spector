import { describe, expect, it } from "vitest";
import { citationsCsv, citationText, guardCell, portableCitation } from "./citation";

const SPAN = { matterId: "m1", fileId: "f1", fileName: "ER notes.pdf", page: 4, start: 10, end: 52, quality: "ok" as const, revision: 1 };
const ORIGIN = "https://app.example";

/** A small RFC 4180 reader, to prove the text reads back as the cells that were written. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") (row.push(cell), (cell = ""));
    else if (ch === "\r" && text[i + 1] === "\n") (row.push(cell), rows.push(row), (row = []), (cell = ""), i++);
    else cell += ch;
  }
  return rows;
}

describe("a portable citation", () => {
  it("carries the record, page, exact quote, reading and an app link that reopens the passage", () => {
    const c = portableCitation(SPAN, "pain is 7 of 10", `${ORIGIN}/`);
    expect(c).toEqual({ record: "ER notes.pdf", page: 4, quote: "pain is 7 of 10", revision: 1, link: `${ORIGIN}/matters/m1/records/f1?p=4&s=10-52&r=1#passage` });
    expect(citationText(c)).toBe(`ER notes.pdf, p. 4: "pain is 7 of 10" ${c.link}`);
  });

  it("is only ever an app link: the same path whatever else the span carries", () => {
    const c = portableCitation({ ...SPAN, url: "https://storage.example/signed?token=abc" } as typeof SPAN, "q", ORIGIN);
    expect(c.link.startsWith(`${ORIGIN}/matters/`)).toBe(true);
    expect(JSON.stringify(c)).not.toContain("storage.example");
  });

  it("says which version a corrected page's quote is from, and keeps a one-line citation on one line", () => {
    const c = portableCitation({ ...SPAN, revision: 3 }, 'She said "stop"\nand left.', ORIGIN);
    expect(citationText(c)).toBe(`ER notes.pdf, p. 4 (text version 3): "She said "stop" and left." ${c.link}`);
    expect(citationText(c)).not.toContain("\n");
    expect(citationText(portableCitation(SPAN, "one\rtwo\u2028three", ORIGIN))).toContain('"one two three"');
    const { revision: _r, ...old } = SPAN;
    expect(portableCitation(old, "q", ORIGIN).revision).toBeNull();
  });
});

describe("citations for a spreadsheet", () => {
  it("reads back cell for cell: quote marks, commas and line breaks survive", () => {
    const quote = 'He wrote: "rent, late"\nSecond line.';
    const c = portableCitation(SPAN, quote, ORIGIN);
    const rows = readCsv(citationsCsv([c]));
    expect(rows).toEqual([
      ["Record", "File page", "Quote", "Text version", "Link"],
      ["ER notes.pdf", "4", quote, "1", c.link],
    ]);
  });

  it("never lets a cell start a formula", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) expect(guardCell(`${start}SUM(A1)`)).toBe(`'${start}SUM(A1)`);
    for (const sly of ["  =1+1", "\n=1+1", "\uff1dSUM(A1)", "\uff0b1"]) expect(guardCell(sly)).toBe(`'${sly}`);
    expect(guardCell("Plain = text")).toBe("Plain = text");
    const rows = readCsv(citationsCsv([portableCitation({ ...SPAN, fileName: "=HYPERLINK(\"x\").pdf" }, "-5 degrees at intake", ORIGIN)]));
    expect(rows[1]![0]).toBe("'=HYPERLINK(\"x\").pdf");
    expect(rows[1]![2]).toBe("'-5 degrees at intake");
  });
});

describe("a citation from a page a person typed in", () => {
  const typed = { ...SPAN, quality: "low_confidence" as const, typed: true, revision: 2 };
  it("says so in the text and in the spreadsheet", () => {
    const c = portableCitation(typed, "Filed under seal.", ORIGIN);
    expect(c).toMatchObject({ typed: true, revision: 2 });
    expect(citationText(c)).toMatch(/^ER notes\.pdf, p\. 4, typed by a person.*: "Filed under seal\." https:/);
    expect(readCsv(citationsCsv([c]))[1]![3]).toBe("2, typed by a person");
  });
  it("leaves the mark off every other page", () => {
    const c = portableCitation(SPAN, "Lumbar strain.", ORIGIN);
    expect(c).not.toHaveProperty("typed");
    expect(citationText(c)).not.toContain("typed");
  });
});
