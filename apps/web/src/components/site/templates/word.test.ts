import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { captionFacts } from "./caption";
import { exampleOf, findTemplate, sheetOf, TEMPLATES, type Template } from "./catalog";
import { idle, nameless, plain, resolve, type Values } from "./format";
import { fileName, titleOf, wordParts, zip } from "./word";

const made = (t: Template, values: Values) => {
  const sheet = sheetOf(t);
  const pieces = resolve(sheet, values);
  return { pieces, parts: wordParts({ name: t.name, kind: t.kind, pieces, facts: captionFacts(sheet.fields, values) }) };
};

/** Word opens nothing that has these in another order, and says only that the file is damaged. */
const ORDER: Record<string, string[]> = {
  "w:pPr": ["pStyle", "keepNext", "keepLines", "pageBreakBefore", "widowControl", "numPr", "pBdr", "shd", "tabs", "spacing", "ind", "contextualSpacing", "jc", "outlineLvl", "rPr", "sectPr"],
  "w:rPr": ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "color", "sz", "szCs", "u", "shd", "lang"],
  "w:tblPr": ["tblStyle", "tblW", "jc", "tblInd", "tblBorders", "tblLayout", "tblCellMar"],
  "w:tcPr": ["tcW", "gridSpan", "tcBorders", "shd", "vAlign"],
  "w:tbl": ["tblPr", "tblGrid", "tr"],
  "w:tr": ["trPr", "tc"],
  "w:p": ["pPr", "r"],
  "w:r": ["rPr", "t", "br", "tab", "fldChar", "instrText"],
  "w:body": ["p", "tbl", "sectPr"],
  "w:sectPr": ["footerReference", "pgSz", "pgMar"],
};
/** Where any order will do, as long as the first and the last are where they belong. */
const LOOSE = new Set(["w:r", "w:body"]);

/** What's wrong with one part of the file, read tag by tag as Word does. */
function wrongWith(xml: string): string[] {
  const out: string[] = [];
  const open: { name: string; kids: string[] }[] = [];
  const read = xml.replace(/^<\?xml[^>]*\?>\s*/, "");
  let at = 0;
  for (const m of read.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>/g)) {
    const between = read.slice(at, m.index);
    if (/[<>]|&(?!(amp|lt|gt|quot|#\d+);)/.test(between)) out.push(`loose marks: ${between.slice(0, 60)}`);
    if (between.trim() && !/^(w:t|w:instrText|dc:title)$/.test(open.at(-1)?.name ?? "")) out.push(`words outside a run: ${between.slice(0, 60)}`);
    at = m.index + m[0].length;
    const [, closes, name, , empty] = m as unknown as [string, string, string, string, string];
    if (closes) {
      const was = open.pop();
      if (was?.name !== name) return [...out, `${name} closes ${was?.name}`];
      const order = ORDER[name];
      if (order) {
        const places = was.kids.map((k) => order.indexOf(k));
        if (places.includes(-1)) out.push(`${name} holds ${was.kids[places.indexOf(-1)]}`);
        if (!LOOSE.has(name) && places.some((p, i) => i > 0 && p < places[i - 1]!)) out.push(`${name} out of order: ${was.kids.join(" ")}`);
        if (LOOSE.has(name) && places.lastIndexOf(0) > 0 && name === "w:r") out.push(`${name} has its marks after its words`);
      }
      // A cell has to end with a paragraph, and so does the page after a table.
      if (name === "w:tc" && was.kids.at(-1) !== "p") out.push("a cell that doesn't end with a paragraph");
      if (name === "w:body" && was.kids.some((k, i) => k === "tbl" && was.kids[i + 1] !== "p")) out.push("a table with nothing after it");
    } else {
      open.at(-1)?.kids.push(name.replace(/^w:/, ""));
      if (!empty) open.push({ name, kids: [] });
    }
  }
  if (open.length) out.push(`${open.at(-1)!.name} never closes`);
  if (read.slice(at).trim()) out.push("something after the end");
  return out;
}

const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
/** A document's words, paragraph by paragraph. */
const paragraphs = (xml: string) => [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map((p) => unescaped([...p[1]!.matchAll(/<w:t [^>]*>([^<]*)<\/w:t>|<w:br\/>/g)].map((t) => t[1] ?? "\n").join("")));

describe("the Word file", () => {
  it("is read as strictly as Word reads it", () => {
    expect(wrongWith('<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>a &amp; b</w:t></w:r></w:p>')).toEqual([]);
    for (const damaged of [
      '<w:p><w:pPr><w:jc w:val="center"/><w:keepNext/></w:pPr></w:p>',
      "<w:p><w:r><w:rPr><w:i/><w:b/></w:rPr></w:r></w:p>",
      "<w:p><w:r><w:t>a & b</w:t></w:r></w:p>",
      "<w:p><w:r><w:t>a</w:t></w:p></w:r>",
      "<w:tc><w:tcPr/></w:tc>",
      "<w:body><w:tbl/></w:body>",
      "<w:p>words</w:p>",
    ])
      expect(wrongWith(damaged), damaged).not.toEqual([]);
  });

  it.each(TEMPLATES.map((t) => [t.slug, t] as const))("%s opens, and says all that the page says", (_, t) => {
    for (const values of [{}, exampleOf(sheetOf(t))]) {
      const { pieces, parts } = made(t, values);
      for (const [path, xml] of Object.entries(parts)) {
        const wrong = path.endsWith(".xml") || path.endsWith(".rels") ? wrongWith(xml) : [];
        expect(wrong, `${path}\n${wrong.slice(0, 5).join("\n")}`).toEqual([]);
      }
      const doc = parts["word/document.xml"]!;
      const lists = new Set([...parts["word/numbering.xml"]!.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => m[1]));
      expect([...doc.matchAll(/<w:numId w:val="(\d+)"/g)].filter((m) => !lists.has(m[1]!))).toEqual([]);
      const said = paragraphs(doc);
      expect(said.filter((p) => /undefined|\[object|NaN/.test(p))).toEqual([]);
      const all = new Set(said);
      const missing = pieces
        .flatMap((p) => p.lines)
        .flatMap((l) => (l.k === "row" || l.k === "head" ? (l.cells ?? []) : ["part", "box", "notary", "caption", "witness"].includes(l.k) || nameless(l.runs) ? [] : [l.runs]))
        .map(plain)
        .filter((words) => words && !all.has(words));
      expect(missing).toEqual([]);
    }
  });

  it("numbers its headings and starts each list of points again", () => {
    const { parts } = made(findTemplate("mutual-nda")!, {});
    const doc = parts["word/document.xml"]!;
    const ids = (style: RegExp) => new Set([...doc.matchAll(style)].map((m) => m[1]));
    expect(ids(/<w:pStyle w:val="Heading1"\/><w:numPr><w:ilvl w:val="0"\/><w:numId w:val="(\d+)"/g).size).toBe(1);
    const points = [...doc.matchAll(/<w:pPr><w:numPr><w:ilvl w:val="0"\/><w:numId w:val="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(points).size).toBeGreaterThan(1);
  });

  it("runs a court's numbered paragraphs back out to the margin, and hangs everyone else's", () => {
    const first = (slug: string) => {
      const { parts } = made(findTemplate(slug)!, {});
      return parts["word/numbering.xml"]!.includes('w:firstLine="720"');
    };
    expect(["federal-complaint", "data-breach-notice", "purchase-order", "warranty-deed"].map(first)).toEqual([true, false, false, false]);
  });

  it("holds what someone typed as words, whatever they typed", () => {
    const { parts } = made(findTemplate("mutual-nda")!, { a: 'Smith & Sons <b>"Ltd"</b>\u0007', b: "</w:t></w:r>" });
    expect(wrongWith(parts["word/document.xml"]!)).toEqual([]);
    expect(paragraphs(parts["word/document.xml"]!).join(" ")).toContain('Smith & Sons <b>"Ltd"</b>');
  });

  it("leaves room to write in an empty row, and says whose name goes on a line", () => {
    const { parts } = made(findTemplate("job-application")!, {});
    expect(parts["word/document.xml"]).toContain('<w:trHeight w:val="500" w:hRule="atLeast"/>');
    const open = TEMPLATES.find((t) => resolve(sheetOf(t), {}).some((p) => p.lines.some((l) => l.k === "sign" && !l.ending && !l.forCompany && nameless(l.runs))))!;
    const lines = paragraphs(made(open, {}).parts["word/document.xml"]!);
    expect(lines.slice(lines.indexOf("Name") - 1, lines.indexOf("Name") + 3)).toEqual(["_".repeat(33), "Name", "_".repeat(33), "Signature"]);
  });

  it("numbers the pages of everything but a letter", () => {
    const letter = made(TEMPLATES.find((t) => t.kind === "letter")!, {}).parts["word/document.xml"]!;
    const contract = made(findTemplate("mutual-nda")!, {}).parts["word/document.xml"]!;
    expect([letter.includes("w:footerReference"), contract.includes("w:footerReference")]).toEqual([false, true]);
  });
});

describe("the zip it comes in", () => {
  it("lists each file once, where it is, whole", () => {
    const files = { "[Content_Types].xml": "<a/>", "word/document.xml": "Señor Ōe signs § 5 — “here” 🖋", empty: "" };
    const made = zip(files);
    const view = new DataView(made.buffer);
    const read = new TextDecoder();
    const end = made.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(3);
    let at = view.getUint32(end + 16, true);
    expect(at + view.getUint32(end + 12, true)).toBe(end);
    const back: Record<string, string> = {};
    for (let n = 0; n < 3; n += 1) {
      expect(view.getUint32(at, true)).toBe(0x02014b50);
      const [size, long, from] = [view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint32(at + 42, true)];
      const path = read.decode(made.slice(at + 46, at + 46 + long));
      expect(view.getUint32(from, true)).toBe(0x04034b50);
      const data = made.slice(from + 30 + long, from + 30 + long + size);
      expect(view.getUint32(at + 16, true)).toBe(crc32(data));
      expect(view.getUint32(from + 14, true)).toBe(crc32(data));
      back[path] = read.decode(data);
      at += 46 + long;
    }
    expect(back).toEqual(files);
  });
});

describe("the file's name", () => {
  it("is one that any computer takes", () => {
    expect(fileName('Lease: 12/4 "Oak" <Unit 3>')).toBe("Lease 12 4 Oak Unit 3.docx");
    expect(fileName("///")).toBe("Document.docx");
    expect(fileName("a".repeat(200))).toBe(`${"a".repeat(80)}.docx`);
  });

  it("is the document's own title once that's filled in", () => {
    const t = TEMPLATES.find((x) => resolve(sheetOf(x), {}).some((p) => p.lines.some((l) => l.k === "title" && l.runs.some((r) => r.empty))))!;
    const sheet = sheetOf(t);
    expect(titleOf(resolve(sheet, {}), "fallback")).toBe("fallback");
    expect(titleOf(resolve(sheet, exampleOf(sheet)), "fallback")).not.toBe("fallback");
  });
});

describe("the blanks a choice leaves out", () => {
  it("are the ones the document doesn't print", () => {
    for (const t of TEMPLATES) {
      const sheet = sheetOf(t);
      const values = exampleOf(sheet);
      const out = idle(sheet, values);
      const printed = new Set(resolve(sheet, values).flatMap((p) => [...p.notes, ...p.lines.flatMap((l) => [l.runs, ...(l.cells ?? [])])].flat().flatMap((r) => (r.from ? [r.from] : []))));
      expect([...out].filter((id) => printed.has(id)), t.slug).toEqual([]);
    }
  });

  it("come back when the choice asks for them", () => {
    const t = findTemplate("deposit-demand")!;
    const sheet = sheetOf(t);
    const choices = sheet.fields.filter((f) => f.kind === "choice");
    const seen = choices.flatMap((c) => (c.kind === "choice" ? c.options.map((o) => [...idle(sheet, { ...exampleOf(sheet), [c.id]: o.value })].sort().join()) : []));
    expect(new Set(seen).size).toBeGreaterThan(1);
  });
});
