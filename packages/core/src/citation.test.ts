import { describe, expect, it } from "vitest";
import { citationsCsv, citationText, guardCell, portableCitation } from "./citation";
import { locateQuote } from "./review/passage";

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
      ["Record", "File page", "Printed page", "Quote", "Text version", "Link"],
      ["ER notes.pdf", "4", "", quote, "1", c.link],
    ]);
  });

  it("never lets a cell start a formula", () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) expect(guardCell(`${start}SUM(A1)`)).toBe(`'${start}SUM(A1)`);
    for (const sly of ["  =1+1", "\n=1+1", "\uff1dSUM(A1)", "\uff0b1"]) expect(guardCell(sly)).toBe(`'${sly}`);
    expect(guardCell("Plain = text")).toBe("Plain = text");
    const rows = readCsv(citationsCsv([portableCitation({ ...SPAN, fileName: "=HYPERLINK(\"x\").pdf" }, "-5 degrees at intake", ORIGIN)]));
    expect(rows[1]![0]).toBe("'=HYPERLINK(\"x\").pdf");
    expect(rows[1]![3]).toBe("'-5 degrees at intake");
  });
});

describe("a citation from a page a person typed in", () => {
  const typed = { ...SPAN, quality: "low_confidence" as const, typed: true, revision: 2 };
  it("says so in the text and in the spreadsheet", () => {
    const c = portableCitation(typed, "Filed under seal.", ORIGIN);
    expect(c).toMatchObject({ typed: true, revision: 2 });
    expect(citationText(c)).toMatch(/^ER notes\.pdf, p\. 4, typed by a person.*: "Filed under seal\." https:/);
    expect(readCsv(citationsCsv([c]))[1]![4]).toBe("2, typed by a person");
  });
  it("leaves the mark off every other page", () => {
    const c = portableCitation(SPAN, "Lumbar strain.", ORIGIN);
    expect(c).not.toHaveProperty("typed");
    expect(citationText(c)).not.toContain("typed");
  });
});

describe("a citation from a page with a number printed on it", () => {
  const cite = (printedPage: string | undefined, quote = "Lumbar strain.") => portableCitation({ ...SPAN, ...(printedPage === undefined ? {} : { printedPage }) }, quote, ORIGIN);

  it("gives the file's page first, since the link opens that, and then the one that's printed", () => {
    expect(citationText(cite("12"))).toMatch(/^ER notes\.pdf, p\. 4 \(printed p\. 12\): "Lumbar strain\." https:/);
    expect(citationText(cite("SMITH 000123"))).toMatch(/^ER notes\.pdf, p\. 4 \(printed SMITH 000123\): /);
    expect(citationText(portableCitation({ ...SPAN, printedPage: "12", quality: "low_confidence", typed: true, revision: 2 }, "x", ORIGIN))).toMatch(/^ER notes\.pdf, p\. 4 \(printed p\. 12\), typed by a person/);
    expect(readCsv(citationsCsv([cite("SMITH 000123")]))[1]!.slice(0, 3)).toEqual(["ER notes.pdf", "4", "SMITH 000123"]);
  });

  it("reads as it always has when there's none, or when it's the file's own page", () => {
    const plain = citationText(cite(undefined));
    expect(plain).toMatch(/^ER notes\.pdf, p\. 4: "Lumbar strain\."/);
    for (const same of ["4", "0004"]) expect(citationText(cite(same))).toBe(plain);
  });

  it("takes nothing that isn't such a number, whatever the file it came from says", () => {
    const plain = citationText(cite(undefined));
    for (const odd of ["", "12\n", "SMITH 000123\u202e", "=SUM(A1)", "+12", "smith 0001", "12345", `A${"0".repeat(40)}`, "see page 9"]) {
      expect(citationText(cite(odd))).toBe(plain);
      expect(readCsv(citationsCsv([cite(odd)]))[1]![2]).toBe("");
    }
  });
});

describe("a word that a line breaks in two, copied in a citation", () => {
  // As the page's text keeps it: a soft hyphen for the hyphen at the line's end.
  const page = "Claim CLM\u00ad00123 was reopened. The de\u00adfendant had resigned in 2019\u00ad2020. Claim closed.";
  const copied = (quote: string) => /: "(.*)" https:/.exec(citationText(portableCitation(SPAN, quote, ORIGIN)))![1]!;

  it("has its hyphen beside a digit, and is found again at the same place on the page", () => {
    for (const [start, end] of [[0, 30], [31, 78], [35, 45], [0, page.length]] as const) {
      const quote = page.slice(start, end).trim();
      const at = locateQuote(page, quote)!;
      expect(page.slice(at.start, at.end)).toBe(quote);
      expect(locateQuote(page, copied(quote))).toEqual(at);
    }
    expect(copied(page.slice(0, 15))).toBe("Claim CLM-00123");
    expect(copied(page)).toContain("in 2019-2020.");
    // Between letters nothing says whether the word has a hyphen of its own, so it's left as it is.
    expect(copied(page)).toContain("de\u00adfendant");
    expect(readCsv(citationsCsv([portableCitation(SPAN, page.slice(0, 15), ORIGIN)]))[1]![3]).toBe("Claim CLM-00123");
  });
});
