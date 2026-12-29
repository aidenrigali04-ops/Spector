import { asRejected, DEFAULT_PAGE_SETUP, numberDocument, type DocJSON } from "@spector/core/docs";
import { layoutDocument } from "docx/layout";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { exportModel } from "./model";
import { SAMPLE } from "./sample";
import { wordDocument, writeDocx, type WordImage } from "./write-docx";

const PNG_1X1 = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/eL9GtQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

async function parts(content: DocJSON, images: Record<string, WordImage> = {}, setup = DEFAULT_PAGE_SETUP) {
  const model = exportModel({ title: "Sample", content: asRejected(content), pageSetup: setup });
  const bytes = await writeDocx(model, (id) => images[id]);
  const files = unzipSync(bytes);
  const text = (name: string) => (files[name] ? strFromU8(files[name]!) : "");
  return { model, bytes, files, text };
}

/** The text Word shows in a part, run by run, without the markup. */
const words = (xml: string) =>
  [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
    .map((m) => m[1]!)
    .join("")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

describe("a document as a Word file", () => {
  it("is a Word package with the text, styles, lists, footnotes, header and footer", async () => {
    const { bytes, files, text } = await parts(SAMPLE);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    for (const part of ["[Content_Types].xml", "word/document.xml", "word/styles.xml", "word/numbering.xml", "word/footnotes.xml"])
      expect(files[part], part).toBeDefined();
    const body = words(text("word/document.xml"));
    expect(body).toContain("Master Services Agreement");
    expect(body).toContain("Northwind Example Co.");
    expect(body).toContain("Services means the work in Schedule A.");
    expect(body).toContain("Total due on signing");
    expect(words(text("word/footnotes.xml"))).toContain("As amended on 1 March 2026.");
    const headers = Object.keys(files).filter((f) => /^word\/header\d*\.xml$/.test(f));
    const footers = Object.keys(files).filter((f) => /^word\/footer\d*\.xml$/.test(f));
    expect(headers.map((f) => words(text(f))).join(" ")).toContain("Hale & Ortiz LLP — Confidential");
    expect(footers.map((f) => text(f)).join(" ")).toMatch(/PAGE/);
    expect(footers.map((f) => text(f)).join(" ")).toMatch(/NUMPAGES/);
  });

  it("writes text marked as put in or taken out as Word's own tracked changes, numbered from one in each file", async () => {
    const mark = (type: string) => [{ type, attrs: { author: "Spector", date: "2026-12-28T12:00:00.000Z" } }];
    const content: DocJSON = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "It was " }, { type: "text", text: "old", marks: mark("deletion") }, { type: "text", text: "new", marks: mark("insertion") }, { type: "text", text: "." }] }] };
    const model = exportModel({ title: "T", content, pageSetup: DEFAULT_PAGE_SETUP });
    for (let i = 0; i < 2; i++) {
      const xml = strFromU8(unzipSync(await writeDocx(model, () => undefined))["word/document.xml"]!);
      expect(xml).toMatch(/<w:del w:id="1" w:author="Spector" w:date="2026-12-28T12:00:00.000Z">[\s\S]*<w:delText[^>]*>old<\/w:delText>/);
      expect(xml).toMatch(/<w:ins w:id="2" w:author="Spector" w:date="2026-12-28T12:00:00.000Z">[\s\S]*<w:t[^>]*>new<\/w:t>/);
    }
    // A download rejects suggestions first, so it never holds one.
    const { text } = await parts(content);
    expect(text("word/document.xml")).not.toMatch(/<w:(ins|del) /);
    expect(words(text("word/document.xml"))).toContain("It was old.");
  });

  it("says which language a translated document is in, for Word's own spell check", async () => {
    const styles = async (language: string | null) => (await parts({ type: "doc", attrs: { language }, content: [{ type: "paragraph", content: [{ type: "text", text: "Renta" }] }] })).text("word/styles.xml");
    expect(await styles("es")).toContain('<w:lang w:val="es"/>');
    expect(await styles("zh-Hans")).toContain('<w:lang w:val="zh-CN" w:eastAsia="zh-CN"/>');
    for (const english of ["en", null]) expect(await styles(english)).not.toContain("<w:lang ");
  });

  it("writes the page's paper and margins", async () => {
    const { text } = await parts(SAMPLE);
    const doc = text("word/document.xml");
    expect(doc).toMatch(/<w:pgSz w:w="12240" w:h="15840"/);
    expect(doc).toMatch(/<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/);
    const landscape = await parts(SAMPLE, {}, {
      size: "legal",
      orientation: "landscape",
      margins: { top: 0.5, right: 1, bottom: 0.75, left: 1.25 },
      pageless: false,
    });
    const ldoc = landscape.text("word/document.xml");
    expect(ldoc).toMatch(/<w:pgSz w:w="20160" w:h="12240" w:orient="landscape"/);
    expect(ldoc).toMatch(/<w:pgMar w:top="720" w:right="1440" w:bottom="1080" w:left="1800"/);
  });

  it("numbers its lists and headings as the editor does, in Word's own lists", async () => {
    const { model, text } = await parts(SAMPLE);
    const numbering = text("word/numbering.xml");
    expect(numbering).toContain('w:val="%1.%2"');
    expect(numbering).toContain('w:val="(%3)"');
    // Word's own layout of the file numbers each paragraph: its labels are the editor's.
    const layout = layoutDocument(wordDocument(model, () => undefined), { guess: true });
    const lines = layout.pages.flatMap((page) =>
      page.body.flatMap((b) => (b.type === "paragraph" ? [b.lines[0]?.text ?? ""] : [])),
    );
    const labels = lines.filter((l) => l.includes("\t")).map((l) => l.split("\t")[0]);
    const editor = numberDocument(asRejected(SAMPLE)).map((b) => b.label);
    for (const label of editor) expect(labels).toContain(label);
    expect(lines.some((l) => l.startsWith("1.\tDefinitions"))).toBe(true);
    expect(lines.some((l) => l.startsWith("1.1\tServices means"))).toBe(true);
    expect(lines.some((l) => l.startsWith("(a)\tincluding expenses"))).toBe(true);
    expect(lines.some((l) => l.startsWith("2.\tObligations"))).toBe(true);
  });

  it("keeps a list's restart and a continued list's numbers", async () => {
    const list = (start: number | null, continues: boolean, items: string[]): DocJSON => ({
      type: "orderedList",
      attrs: { scheme: "decimal", start, continues },
      content: items.map((i) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: i }] }] })),
    });
    const content: DocJSON = {
      type: "doc",
      content: [
        list(null, false, ["one", "two"]),
        { type: "paragraph", content: [{ type: "text", text: "between" }] },
        list(null, true, ["three"]),
        list(7, false, ["seven", "eight"]),
        list(null, false, ["again"]),
      ],
    };
    const model = exportModel({ title: "Lists", content, pageSetup: DEFAULT_PAGE_SETUP });
    const layout = layoutDocument(wordDocument(model, () => undefined), { guess: true });
    const labels = layout.pages
      .flatMap((p) => p.body)
      .flatMap((b) => (b.type === "paragraph" ? [b.lines[0]?.text ?? ""] : []))
      .filter((l) => l.includes("\t"));
    expect(labels).toEqual(["1.\tone", "2.\ttwo", "3.\tthree", "7.\tseven", "8.\teight", "1.\tagain"]);
    expect(numberDocument(content).map((b) => b.label)).toEqual(["1.", "2.", "3.", "7.", "8.", "1."]);
  });

  it("writes footnotes as Word's own, numbered in order", async () => {
    const { text } = await parts(SAMPLE);
    expect(text("word/document.xml")).toMatch(/<w:footnoteReference w:id="1"\/>/);
    expect(text("word/footnotes.xml")).toMatch(/<w:footnote w:id="1"/);
  });

  it("writes a table with its header row and merged cells", async () => {
    const { text } = await parts(SAMPLE);
    const doc = text("word/document.xml");
    expect(doc).toContain("<w:tblHeader/>");
    expect(doc).toMatch(/<w:gridSpan w:val="2"\/>/);
    expect(doc).toContain("<w:tbl>");
  });

  it("writes a table of contents linked to the headings, and a page break", async () => {
    const { text } = await parts(SAMPLE);
    const doc = text("word/document.xml");
    expect(doc).toMatch(/TOC \\h/);
    expect(doc).toContain("<w:pageBreakBefore/>");
    expect(words(doc)).toContain("Definitions");
  });

  it("embeds pictures it can read, and names one it can't", async () => {
    const content: DocJSON = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "image", attrs: { imageId: "a", alt: "Signature", width: 96, height: 48 } },
            { type: "image", attrs: { imageId: "b", alt: "Missing chart", width: 96, height: 48 } },
          ],
        },
      ],
    };
    const { files, text } = await parts(content, { a: { data: PNG_1X1, type: "png", width: 1, height: 1 } });
    expect(Object.keys(files).some((f) => f.startsWith("word/media/"))).toBe(true);
    expect(text("word/document.xml")).toContain('descr="Signature"');
    expect(words(text("word/document.xml"))).toContain("[Missing chart]");
  });

  it("goes out with every suggestion rejected, and skips marks it doesn't know", async () => {
    const by = { id: "s1", by: null, name: "Sam" };
    const content: DocJSON = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Kept " },
            { type: "text", text: "inserted ", marks: [{ type: "insertion", attrs: by }] },
            { type: "text", text: "deleted ", marks: [{ type: "deletion", attrs: by }] },
            { type: "text", text: "restyled", marks: [{ type: "modification", attrs: { ...by, type: "mark" } }, { type: "sparkle" }] },
          ],
        },
        { type: "paragraph", marks: [{ type: "insertion", attrs: by }], content: [{ type: "text", text: "A whole new paragraph" }] },
      ],
    };
    const body = words((await parts(content)).text("word/document.xml"));
    expect(body).toContain("Kept deleted restyled");
    expect(body).not.toContain("inserted");
    expect(body).not.toContain("A whole new paragraph");
  });
});
