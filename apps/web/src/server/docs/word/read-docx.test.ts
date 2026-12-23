import { asRejected, bodyText, DEFAULT_PAGE_SETUP, numberDocument, type DocJSON } from "@spector/core/docs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { exportModel } from "./model";
import { readDocx, schemeOf, WordReadError } from "./read-docx";
import { SAMPLE } from "./sample";
import { writeDocx } from "./write-docx";

/** Every node of a type, in document order. */
function all(node: DocJSON, type: string, into: DocJSON[] = []): DocJSON[] {
  if (node.type === type) into.push(node);
  for (const child of node.content ?? []) all(child, type, into);
  return into;
}
const textOf = (node: DocJSON): string =>
  node.type === "text" ? (node.text ?? "") : (node.content ?? []).map(textOf).join("");

async function roundTrip(content: DocJSON, pageSetup = DEFAULT_PAGE_SETUP) {
  const bytes = await writeDocx(exportModel({ title: "Sample", content, pageSetup }), () => undefined);
  return readDocx(bytes);
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A Word file put together by hand: its body, and the other parts it names. */
function docx(body: string, parts: Record<string, string> = {}, rels: string[] = []): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    "_rels/.rels": strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    "word/_rels/document.xml.rels": strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`,
    ),
  };
  for (const [name, xml] of Object.entries(parts)) files[name] = strToU8(xml);
  return zipSync(files);
}

const p = (inner: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${inner}</w:p>`;
const r = (text: string, rPr = "") => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const numPr = (numId: number, ilvl = 0) => `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`;

const NUMBERING = `<?xml version="1.0"?><w:numbering ${W}>
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%2."/></w:lvl>
    <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%3."/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="2">
    <w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2."/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num>
  <w:num w:numId="4"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>
</w:numbering>`;

const STYLES = `<?xml version="1.0"?><w:styles ${W}>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/></w:style>
  <w:style w:type="paragraph" w:styleId="MyHeading"><w:name w:val="Clause Heading"/><w:basedOn w:val="Heading1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
  <w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>
</w:styles>`;

const PARTS_RELS = [
  `<Relationship Id="rS" Type="${REL}/styles" Target="styles.xml"/>`,
  `<Relationship Id="rN" Type="${REL}/numbering" Target="numbering.xml"/>`,
];

describe("a Word file read as a document", () => {
  it("keeps what Docs wrote: headings, numbering, footnotes, checklists, tables, headers and the paper", async () => {
    const read = await roundTrip(SAMPLE);
    const content = read.content;
    expect(read.pageSetup).toEqual(DEFAULT_PAGE_SETUP);
    expect(read.left).toEqual([]);
    expect(content.attrs?.headingNumbering).toBe("legal");
    expect(all(content, "heading").map(textOf)).toEqual(["Definitions", "Obligations", "Fees table"]);
    expect(content.content![0]).toMatchObject({ type: "paragraph", attrs: { namedStyle: "title" } });
    expect(all(content, "tableOfContents")).toHaveLength(1);
    // The numbers read as Docs numbers them: the same labels as the original.
    expect(numberDocument(content).map((b) => b.label)).toEqual(numberDocument(asRejected(SAMPLE)).map((b) => b.label));
    expect(all(content, "footnote").map(textOf)).toEqual(["As amended on 1 March 2026."]);
    expect(all(content, "taskItem").map((i) => [i.attrs?.checked, textOf(i)])).toEqual([
      [true, "Signed by the client"],
      [false, "Countersigned"],
    ]);
    expect(all(content, "bulletList")).toHaveLength(1);
    expect(all(content, "pageBreak").length).toBeGreaterThanOrEqual(1);
    const table = all(content, "table")[0]!;
    expect(table.content![0]!.content!.every((c) => c.type === "tableHeader")).toBe(true);
    expect(all(table, "tableCell").some((c) => c.attrs?.colspan === 2)).toBe(true);
    const links = all(content, "text").filter((t) => t.marks?.some((m) => m.type === "link"));
    expect(links.map((l) => l.marks!.find((m) => m.type === "link")!.attrs!.href)).toEqual(["https://example.com/terms"]);
    expect(all(content, "text").find((t) => t.text === "Northwind Example Co.")?.marks).toEqual([{ type: "bold" }]);
    expect(textOf(content.attrs!.header as DocJSON)).toBe("Hale & Ortiz LLP — Confidential");
    const footer = content.attrs!.footer as DocJSON;
    expect(footer.content![0]).toMatchObject({ attrs: { textAlign: "right" } });
    expect(footer.content![0]!.content!.map((n) => n.type)).toEqual(["text", "pageNumber", "text", "pageCount"]);
    expect(bodyText(content)).toContain("Services means the work in Schedule A.");
  });

  it("keeps a landscape legal page and its margins", async () => {
    const setup = { ...DEFAULT_PAGE_SETUP, size: "legal" as const, orientation: "landscape" as const, margins: { top: 0.5, right: 1.25, bottom: 0.75, left: 1.5 } };
    expect((await roundTrip(SAMPLE, setup)).pageSetup).toEqual(setup);
  });

  it("reads Word's lists: their scheme, restarts and continuations, bullets and nesting", () => {
    const body = [
      p(r("One"), `<w:pStyle w:val="ListParagraph"/>${numPr(1)}`),
      p(r("One A"), numPr(1, 1)),
      p(r("One A 1"), numPr(1, 2)),
      p(r("Two"), numPr(1)),
      p(r("A paragraph between.")),
      p(r("Three"), numPr(1)),
      p(r("Dot"), numPr(2)),
      p(r("Starts at three"), numPr(3)),
      p(r("Restarted"), numPr(4)),
    ].join("");
    const read = readDocx(docx(body, { "word/numbering.xml": NUMBERING, "word/styles.xml": STYLES }, PARTS_RELS));
    const lists = read.content.content!.filter((n) => n.type?.endsWith("List"));
    expect(lists.map((l) => [l.type, l.attrs ?? null])).toEqual([
      ["orderedList", { scheme: "outline" }],
      ["orderedList", { scheme: "outline", continues: true }],
      ["bulletList", null],
      ["orderedList", { scheme: "decimal", start: 3 }],
      ["orderedList", { scheme: "decimal" }],
    ]);
    expect(numberDocument(read.content).map((b) => b.label)).toEqual(["I.", "A.", "1.", "II.", "III.", "3.", "1."]);
  });

  it("reads runs: bold through a character style, italic, underline, strikethrough, colors, highlights, sizes and links", () => {
    const body = p(
      [
        r("Strong", '<w:rStyle w:val="Strong"/>'),
        r("italic", "<w:i/>"),
        r("under", '<w:u w:val="single"/>'),
        r("struck", "<w:strike/>"),
        r("red", '<w:color w:val="C00000"/>'),
        r("marked", '<w:highlight w:val="yellow"/>'),
        r("big", '<w:sz w:val="28"/><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>'),
        r("unknown font", '<w:rFonts w:ascii="Aptos"/>'),
        r("hidden", "<w:vanish/>"),
        r("2", '<w:vertAlign w:val="superscript"/>'),
        `<w:hyperlink r:id="rL"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>a link</w:t></w:r></w:hyperlink>`,
        `<w:hyperlink r:id="rBad"><w:r><w:t>not a link</w:t></w:r></w:hyperlink>`,
      ].join(""),
      '<w:jc w:val="center"/><w:spacing w:line="480" w:lineRule="auto"/><w:ind w:left="720" w:hanging="360"/>',
    );
    const read = readDocx(
      docx(body, { "word/styles.xml": STYLES }, [
        ...PARTS_RELS,
        `<Relationship Id="rL" Type="${REL}/hyperlink" Target="https://example.com/x" TargetMode="External"/>`,
        `<Relationship Id="rBad" Type="${REL}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>`,
      ]),
    );
    const para = read.content.content![0]!;
    expect(para.attrs).toEqual({ textAlign: "center", lineHeight: "2", indentLeft: 0.5, indentFirstLine: -0.25 });
    const marks = Object.fromEntries(para.content!.map((t) => [t.text, t.marks ?? []]));
    expect(marks.Strong).toEqual([{ type: "bold" }]);
    expect(marks.italic).toEqual([{ type: "italic" }]);
    expect(marks.under).toEqual([{ type: "underline" }]);
    expect(marks.struck).toEqual([{ type: "strike" }]);
    expect(marks.red).toEqual([{ type: "textStyle", attrs: { color: "#c00000", fontFamily: null, fontSize: null } }]);
    expect(marks.marked).toEqual([{ type: "highlight", attrs: { color: "#ffff00" } }]);
    expect(marks.big).toEqual([{ type: "textStyle", attrs: { color: null, fontFamily: "Georgia", fontSize: "14pt" } }]);
    expect(marks["unknown font"]).toEqual([]);
    expect(marks.hidden).toBeUndefined();
    expect(marks["2"]).toEqual([{ type: "superscript" }]);
    expect(marks["a link"]).toEqual([{ type: "link", attrs: { href: "https://example.com/x" } }]);
    expect(marks["not a link"]).toEqual([]);
  });

  it("reads headings by their style, Word's deeper ones as Heading 3, and a title", () => {
    const body = [
      p(r("Agreement"), '<w:pStyle w:val="Title"/>'),
      p(r("Scope"), '<w:pStyle w:val="Heading1"/>'),
      p(r("Clause"), '<w:pStyle w:val="MyHeading"/>'),
      p(r("Detail"), '<w:pStyle w:val="Heading2"/>'),
      p(r("Deep"), '<w:pStyle w:val="Heading5"/>'),
      p(r("By outline"), '<w:outlineLvl w:val="1"/>'),
    ].join("");
    const read = readDocx(docx(body, { "word/styles.xml": STYLES }, PARTS_RELS));
    expect(read.content.content!.map((n) => [n.type, n.attrs?.level ?? n.attrs?.namedStyle, textOf(n)])).toEqual([
      ["paragraph", "title", "Agreement"],
      ["heading", 1, "Scope"],
      ["heading", 1, "Clause"],
      ["heading", 2, "Detail"],
      ["heading", 3, "Deep"],
      ["heading", 2, "By outline"],
    ]);
  });

  it("reads tables with merged cells down and across, and a header row", () => {
    const tc = (text: string, tcPr = "") => `<w:tc>${tcPr ? `<w:tcPr>${tcPr}</w:tcPr>` : ""}${p(r(text))}</w:tc>`;
    const body = `<w:tbl><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="1500"/><w:gridCol w:w="1500"/></w:tblGrid>
      <w:tr><w:trPr><w:tblHeader/></w:trPr>${tc("Party")}${tc("Role", '<w:gridSpan w:val="2"/>')}</w:tr>
      <w:tr>${tc("Northwind", '<w:vMerge w:val="restart"/>')}${tc("Buyer")}${tc("Lead")}</w:tr>
      <w:tr>${tc("", "<w:vMerge/>")}${tc("Payer")}${tc("Second")}</w:tr>
    </w:tbl>`;
    const table = readDocx(docx(body)).content.content![0]!;
    expect(table.type).toBe("table");
    const rows = table.content!.map((row) => row.content!.map((c) => [c.type, textOf(c), c.attrs?.colspan, c.attrs?.rowspan, c.attrs?.colwidth]));
    expect(rows).toEqual([
      [
        ["tableHeader", "Party", 1, 1, [200]],
        ["tableHeader", "Role", 2, 1, [100, 100]],
      ],
      [
        ["tableCell", "Northwind", 1, 2, [200]],
        ["tableCell", "Buyer", 1, 1, [100]],
        ["tableCell", "Lead", 1, 1, [100]],
      ],
      [
        ["tableCell", "Payer", 1, 1, [100]],
        ["tableCell", "Second", 1, 1, [100]],
      ],
    ]);
  });

  it("takes tracked changes as rejected, and says what it left out", () => {
    const body = p(
      [
        r("Kept "),
        `<w:ins w:id="1" w:author="Other side"><w:r><w:t>inserted </w:t></w:r></w:ins>`,
        `<w:del w:id="2" w:author="Other side"><w:r><w:delText>deleted</w:delText></w:r></w:del>`,
        `<w:r><w:drawing/></w:r>`,
        `<w:commentRangeStart w:id="0"/>`,
        `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"/>`,
      ].join(""),
    );
    const inserted = `<w:p><w:pPr><w:rPr><w:ins w:id="3" w:author="Other side"/></w:rPr></w:pPr><w:ins w:id="4" w:author="Other side"><w:r><w:t>A whole new paragraph.</w:t></w:r></w:ins></w:p>`;
    const read = readDocx(docx(body + inserted));
    expect(read.content.content!.map(textOf)).toEqual(["Kept deleted"]);
    expect(read.left.sort()).toEqual(["changes", "comments", "equations", "images"]);
  });

  it("reads footnotes and endnotes as footnotes, and the paper, headers and page numbers from the section", () => {
    const body = [
      p(r("Text") + '<w:r><w:footnoteReference w:id="2"/></w:r>' + r(" more") + '<w:r><w:endnoteReference w:id="5"/></w:r>'),
      `<w:sectPr><w:headerReference w:type="default" r:id="rH"/><w:footerReference w:type="default" r:id="rF"/><w:footerReference w:type="first" r:id="rF1"/><w:titlePg/>
        <w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709"/></w:sectPr>`,
    ].join("");
    const notes = (kind: string) =>
      `<?xml version="1.0"?><w:${kind}s ${W}><w:${kind} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:${kind}><w:${kind} w:id="${kind === "footnote" ? 2 : 5}"><w:p><w:r><w:${kind}Ref/></w:r>${r(" A ")}${r("bold", "<w:b/>")}${r(" note.")}</w:p></w:${kind}></w:${kind}s>`;
    const header = `<?xml version="1.0"?><w:hdr ${W}>${p(r("Confidential"), '<w:jc w:val="center"/>')}</w:hdr>`;
    const footer = `<?xml version="1.0"?><w:ftr ${W}>${p(
      `${r("Page ")}<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("3")}<w:r><w:fldChar w:fldCharType="end"/></w:r>${r(" of ")}<w:fldSimple w:instr=" NUMPAGES ">${r("9")}</w:fldSimple>`,
      '<w:jc w:val="right"/>',
    )}</w:ftr>`;
    const first = `<?xml version="1.0"?><w:ftr ${W}>${p(r("Cover"))}</w:ftr>`;
    const read = readDocx(
      docx(
        body,
        { "word/footnotes.xml": notes("footnote"), "word/endnotes.xml": notes("endnote"), "word/header1.xml": header, "word/footer1.xml": footer, "word/footer2.xml": first },
        [
          `<Relationship Id="rH" Type="${REL}/header" Target="header1.xml"/>`,
          `<Relationship Id="rF" Type="${REL}/footer" Target="footer1.xml"/>`,
          `<Relationship Id="rF1" Type="${REL}/footer" Target="footer2.xml"/>`,
        ],
      ),
    );
    const para = read.content.content![0]!;
    expect(para.content!.filter((n) => n.type === "footnote")).toEqual([
      { type: "footnote", content: [{ type: "text", text: "A " }, { type: "text", text: "bold", marks: [{ type: "bold" }] }, { type: "text", text: " note." }] },
      { type: "footnote", content: [{ type: "text", text: "A " }, { type: "text", text: "bold", marks: [{ type: "bold" }] }, { type: "text", text: " note." }] },
    ]);
    expect(read.pageSetup).toEqual({ size: "a4", orientation: "landscape", margins: { top: 0.79, right: 0.79, bottom: 0.79, left: 0.79 }, pageless: false });
    expect(read.content.attrs).toEqual({
      header: { type: "doc", content: [{ type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Confidential" }] }] },
      footer: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { textAlign: "right" },
            content: [{ type: "text", text: "Page " }, { type: "pageNumber" }, { type: "text", text: " of " }, { type: "pageCount" }],
          },
        ],
      },
      differentFirstPage: true,
      firstFooter: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Cover" }] }] },
    });
  });

  it("turns a page break into Docs' page break, and a table of contents field into Docs' own", () => {
    const toc = [
      p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> TOC \\o "1-3" \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("Scope\t1")}`, '<w:pStyle w:val="TOC1"/>'),
      p(r("Terms\t2"), '<w:pStyle w:val="TOC1"/>'),
      p('<w:r><w:fldChar w:fldCharType="end"/></w:r>'),
    ].join("");
    const body = toc + p(r("Before") + '<w:r><w:br w:type="page"/></w:r>' + r("After"));
    const read = readDocx(docx(body));
    expect(read.content.content!.map((n) => [n.type, textOf(n)])).toEqual([
      ["tableOfContents", ""],
      ["paragraph", "Before"],
      ["pageBreak", ""],
      ["paragraph", "After"],
    ]);
  });

  it("refuses what isn't a Word file, or tries to declare entities", () => {
    expect(() => readDocx(strToU8("not a zip at all"))).toThrow(WordReadError);
    expect(() => readDocx(zipSync({ "hello.txt": strToU8("hi") }))).toThrow(WordReadError);
    const bomb = docx("").slice();
    const withDoctype = zipSync({
      "word/document.xml": strToU8(`<?xml version="1.0"?><!DOCTYPE w:document [<!ENTITY a "aaaa">]><w:document ${W}><w:body>${p(r("&a;"))}</w:body></w:document>`),
    });
    expect(bomb.length).toBeGreaterThan(0);
    expect(() => readDocx(withDoctype)).toThrow();
  });

  it("reads a note that refers to other notes without expanding them, and quickly", () => {
    const notes = Array.from({ length: 30 }, (_, i) => {
      const next = `<w:r><w:footnoteReference w:id="${i + 2}"/></w:r>`;
      return `<w:footnote w:id="${i + 1}"><w:p>${r(` Note ${i + 1}.`)}${next}${next}</w:p></w:footnote>`;
    }).join("");
    const started = performance.now();
    const read = readDocx(
      docx(p(r("Text") + '<w:r><w:footnoteReference w:id="1"/></w:r>'), { "word/footnotes.xml": `<?xml version="1.0"?><w:footnotes ${W}>${notes}</w:footnotes>` }, [
        `<Relationship Id="rN" Type="${REL}/footnotes" Target="footnotes.xml"/>`,
      ]),
    );
    expect(performance.now() - started).toBeLessThan(1000);
    expect(all(read.content, "footnote").map(textOf)).toEqual(["Note 1."]);
  });

  it("reads a table of many rows in time that grows with the rows, and refuses one too big to keep", () => {
    const rows = (n: number) => `<w:tbl>${"<w:tr><w:tc/></w:tr>".repeat(n)}</w:tbl>`;
    const started = performance.now();
    const read = readDocx(docx(rows(20_000)));
    expect(performance.now() - started).toBeLessThan(3000);
    expect(all(read.content, "tableRow")).toHaveLength(20_000);

    const wide = `<w:tbl><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(1000)}</w:tblGrid>${"<w:tr><w:tc/></w:tr>".repeat(200)}</w:tbl>`;
    expect(() => readDocx(docx(wide))).toThrow(expect.objectContaining({ reason: "too_large" }));
  });

  it("matches Word's list levels to the nearest scheme", () => {
    const lvl = (format: string, text: string, legal = false) => ({ format, text, start: 1, legal });
    expect(schemeOf([lvl("decimal", "%1."), lvl("decimal", "%1.%2"), lvl("lowerLetter", "(%3)")])).toBe("legal");
    expect(schemeOf([lvl("decimal", "%1."), lvl("decimal", "%1.%2."), lvl("decimal", "%1.%2.%3.")])).toBe("multilevel");
    expect(schemeOf([lvl("upperRoman", "%1."), lvl("upperLetter", "%2.")])).toBe("outline");
    expect(schemeOf([lvl("decimal", "%1."), lvl("lowerLetter", "%2."), lvl("lowerRoman", "%3.")])).toBe("decimal");
  });
});
