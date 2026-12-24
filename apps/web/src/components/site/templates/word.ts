/*
 * The document as a Word file, made in the visitor's browser, so what they typed never leaves it. A .docx is a zip of
 * XML parts; this writes the few that Word needs. Numbers are real Word numbering, so a lawyer who adds a clause in
 * the middle gets the rest renumbered. Loaded only when someone asks for the file.
 */
import { ACKNOWLEDGED, nameless, plain, SWORN, type DocumentKind, type Line, type Piece, type Run } from "./format";

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** XML's five, and nothing a document can't hold. */
const esc = (s: string) =>
  s
    // Control characters make the file unreadable to Word.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** One run of words. Word is strict about the order its marks come in: bold, italic, then `extra`, then the shading. */
function run(r: Run, extra = "", bold = false): string {
  if (r.line) return "<w:r><w:br/></w:r>";
  const marks = `${r.bold || bold ? "<w:b/>" : ""}${r.italic ? "<w:i/>" : ""}${extra}${r.empty ? '<w:shd w:val="clear" w:color="auto" w:fill="DCE6FF"/>' : ""}`;
  const text = r.empty ? `[${r.text}]` : r.text;
  // A longer answer can hold line breaks of its own.
  const lines = text.split("\n").map((t) => `<w:t xml:space="preserve">${esc(t)}</w:t>`);
  return `<w:r>${marks ? `<w:rPr>${marks}</w:rPr>` : ""}${lines.join("<w:br/>")}</w:r>`;
}
const words = (runs: Run[], extra = "", bold = false) => runs.map((r) => run(r, extra, bold)).join("");
const text = (t: string, extra = "") => run({ text: t }, extra);
const para = (inner: string, props = "") => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${inner}</w:p>`;

const SMALL = '<w:color w:val="555555"/><w:sz w:val="18"/>';
/** A line to sign or write on, with what goes on it underneath. Typed, since a phone's preview leaves a drawn one out. */
const line = (before: number) => para(text("_".repeat(33)), `<w:keepNext/><w:spacing w:before="${before}" w:after="0"/>`);
const ruled = (name: string) => line(300) + para(text(name, SMALL), '<w:keepNext/><w:spacing w:after="0"/>');

const cell = (inner: string, width: number, borders = "") => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${borders}</w:tcPr>${inner || para("")}</w:tc>`;
/** A row in `tall` has room to write in by hand. */
const table = (rows: string[], grid: number[], borders: string, tall: boolean[] = []) =>
  `<w:tbl><w:tblPr><w:tblW w:w="${grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid.map((g) => `<w:gridCol w:w="${g}"/>`).join("")}</w:tblGrid>${rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/>${tall[i] ? '<w:trHeight w:val="500" w:hRule="atLeast"/>' : ""}</w:trPr>${r}</w:tr>`).join("")}</w:tbl>`;
const edges = (val: string) =>
  `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((e) => `<w:${e} w:val="${val}" w:sz="4" w:space="0" w:color="9AA3B2"/>`).join("")}</w:tblBorders>`;
const NONE = "";
/** The width of the text on a letter page with one-inch margins, in twentieths of a point. */
const WIDE = 9360;

/** The lists a document can hold. A court's numbered paragraphs run back out to the margin; everyone else's points hang. */
const KINDS = {
  headings: [["decimal", "%1.", '<w:ind w:left="432" w:hanging="432"/>', "<w:rPr><w:b/></w:rPr>"]],
  letters: [
    ["lowerLetter", "(%1)", '<w:ind w:left="864" w:hanging="432"/>'],
    ["lowerRoman", "(%2)", '<w:ind w:left="1296" w:hanging="432"/>'],
  ],
  numbers: [["decimal", "%1.", '<w:ind w:left="0" w:firstLine="720"/>']],
  points: [["decimal", "%1.", '<w:ind w:left="792" w:hanging="432"/>']],
  bullets: [
    ["bullet", "•", '<w:ind w:left="720" w:hanging="360"/>'],
    ["bullet", "•", '<w:ind w:left="1224" w:hanging="360"/>'],
  ],
} as const;

/**
 * Word's lists. Each run of lettered points is a list of its own, so it starts again at (a). Each has its own
 * definition too: some readers (Quick Look and Pages among them) go on counting across lists that share one.
 */
class Lists {
  private made: (keyof typeof KINDS)[] = [];
  private open: Partial<Record<keyof typeof KINDS, number>> = {};
  /** The list this line is on: the one that's open, or a new one when it's the first of its kind or starts again. */
  on(kind: keyof typeof KINDS, starts = false): number {
    if (starts || !this.open[kind]) this.open[kind] = this.made.push(kind);
    return this.open[kind]!;
  }

  xml(): string {
    const lists = this.made.map((kind, n) => {
      const levels = KINDS[kind].map(
        ([format, shown, indent, look = ""], i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${shown}"/><w:lvlJc w:val="left"/><w:pPr>${indent}</w:pPr>${look}</w:lvl>`,
      );
      return `<w:abstractNum w:abstractNumId="${n + 1}"><w:nsid w:val="${(0x5bec0000 + n).toString(16).toUpperCase()}"/><w:multiLevelType w:val="multilevel"/>${levels.join("")}</w:abstractNum>`;
    });
    return `${XML}<w:numbering ${NS}>${lists.join("")}${this.made.map((_, n) => `<w:num w:numId="${n + 1}"><w:abstractNumId w:val="${n + 1}"/></w:num>`).join("")}</w:numbering>`;
  }
}
const numbered = (id: number, level = 0) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;

function body(kind: DocumentKind, pieces: Piece[], facts: Record<string, Run[]>, lists: Lists): string {
  const lines = pieces.flatMap((p) => p.lines);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i]!;
    const w = words(l.runs);
    switch (l.k) {
      case "title":
        out.push(para(w, '<w:pStyle w:val="Title"/>'));
        break;
      case "heading":
        out.push(para(w, `<w:pStyle w:val="Heading1"/>${l.label ? numbered(lists.on("headings", l.label === "1.")) : ""}`));
        break;
      case "plain":
        out.push(para(w, '<w:pStyle w:val="Heading2"/>'));
        break;
      case "part":
        out.push(para(text(`${l.label}: `) + w, '<w:pStyle w:val="Title"/><w:pageBreakBefore/>'));
        break;
      case "letter":
        out.push(para(w, numbered(lists.on("letters", l.label === "(a)"))));
        break;
      case "roman":
        out.push(para(w, numbered(lists.on("letters"), 1)));
        break;
      case "number":
        out.push(para(w, numbered(lists.on(kind === "court" ? "numbers" : "points", l.label === "1."))));
        break;
      case "bullet":
        out.push(para(w, numbered(lists.on("bullets"), l.under ? 1 : 0)));
        break;
      case "box":
        out.push(para(text("☐", '<w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="MS Gothic" w:cs="Segoe UI Symbol"/>') + "<w:r><w:tab/></w:r>" + w, '<w:tabs><w:tab w:val="left" w:pos="432"/></w:tabs><w:ind w:left="432" w:hanging="432"/>'));
        break;
      case "center":
        out.push(para(w, '<w:jc w:val="center"/>'));
        break;
      case "right":
        out.push(para(w, '<w:jc w:val="right"/>'));
        break;
      case "row":
      case "head": {
        const rows: Line[] = [];
        for (; lines[i] && (lines[i]!.k === "row" || lines[i]!.k === "head"); i += 1) rows.push(lines[i]!);
        i -= 1;
        const n = Math.max(...rows.map((r) => r.cells?.length ?? 1));
        const grid = Array.from({ length: n }, () => Math.floor(WIDE / n));
        out.push(
          table(
            rows.map((r) => grid.map((g, k) => cell(para(words(r.cells?.[k] ?? [], "", r.k === "head"), '<w:spacing w:before="60" w:after="60"/>'), g)).join("")),
            grid,
            edges("single"),
            rows.map((r) => Array.from({ length: n }, (_, k) => r.cells?.[k] ?? []).some((c) => !c.length) && r.k === "row"),
          ),
          para(""),
        );
        break;
      }
      case "sign": {
        const signs: Line[] = [];
        for (; lines[i]?.k === "sign"; i += 1) signs.push(lines[i]!);
        i -= 1;
        const box = (s: Line | undefined) =>
          s?.ending
            ? line(480) + para(words(s.runs), '<w:spacing w:after="60"/>')
            : s ? (nameless(s.runs) ? ruled(s.forCompany ? "Company" : "Name") : para(words(s.runs), '<w:keepNext/><w:spacing w:before="240" w:after="0"/>')) + ruled(s.forCompany ? "By" : "Signature") + (s.forCompany ? ruled("Name and title") : "") + ruled("Date") : "";
        const rows: string[] = [];
        for (let k = 0; k < signs.length; k += 2) rows.push(cell(box(signs[k]), 4400) + cell("", 560) + cell(box(signs[k + 1]), 4400));
        out.push(table(rows, [4400, 560, 4400], NONE), para(""));
        break;
      }
      case "witness":
        out.push(
          table(
            Array.from({ length: Math.ceil((l.count ?? 2) / 2) }, (_, r) =>
              [r * 2, r * 2 + 1]
                .map((n) => cell(n < (l.count ?? 2) ? para(text(`Witness ${n + 1}`), '<w:keepNext/><w:spacing w:before="240" w:after="0"/>') + ruled("Signature") + ruled("Printed name") + ruled("Address") : "", 4400))
                .join(cell("", 560)),
            ),
            [4400, 560, 4400],
            NONE,
          ),
          para(""),
        );
        break;
      case "notary":
        out.push(
          para(text("State of ______________________"), '<w:keepNext/><w:spacing w:before="360" w:after="60"/>'),
          para(text("County of _____________________"), "<w:keepNext/>"),
          para(text(`${l.sworn ? SWORN : ACKNOWLEDGED} ______________________ by `) + w + text("."), "<w:keepNext/>"),
          table([cell(ruled("Signature of notary public"), 4400) + cell("", 560) + cell(ruled("My commission expires"), 4400)], [4400, 560, 4400], NONE),
          para(text("(Notary’s seal)", SMALL)),
        );
        break;
      case "caption": {
        const right = '<w:tcBorders><w:bottom w:val="single" w:sz="6" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="6" w:space="0" w:color="000000"/></w:tcBorders>';
        const left = (inner: string, indent = 0) => para(inner, `<w:spacing w:after="120"/><w:ind w:left="${indent}"/>`);
        const parties = facts.matter
          ? left(text("In the matter of")) + left(words(facts.matter), 720)
          : left(words(facts.plaintiff ?? []) + text(",")) + left(text("Plaintiff,"), 1440) + left(text("v."), 720) + left(words(facts.defendant ?? []) + text(",")) + left(text("Defendant."), 1440);
        out.push(
          para(words(facts.court ?? [], "<w:caps/>", true), '<w:spacing w:after="300"/><w:jc w:val="center"/>'),
          table(
            [
              cell(parties, 4680, right) +
                cell(left(text("Case No. ") + words(facts.case_no ?? []), 240) + left(words(l.runs, "", true), 240), 4680),
            ],
            [4680, 4680],
            NONE,
          ),
          para(""),
        );
        break;
      }
      default:
        // "Sincerely," never ends a page with the signature on the next.
        out.push(para(w, lines[i + 1]?.k === "sign" ? "<w:keepNext/>" : ""));
    }
  }
  return out.join("");
}

const STYLES = `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:after="300"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/></w:rPr></w:style></w:styles>`;

const field = (code: string) => `<w:r><w:rPr>${SMALL}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr>${SMALL}</w:rPr><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:rPr>${SMALL}</w:rPr><w:fldChar w:fldCharType="separate"/></w:r>${text("1", SMALL)}<w:r><w:rPr>${SMALL}</w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;

/** The parts of the file, by where each goes in the zip. */
export function wordParts({ name, kind, pieces, facts }: { name: string; kind: DocumentKind; pieces: Piece[]; facts: Record<string, Run[]> }): Record<string, string> {
  const lists = new Lists();
  const content = body(kind, pieces, facts, lists);
  const type = (part: string, t: string) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${t}+xml"/>`;
  const rel = (id: string, kindOf: string, target: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kindOf}" Target="${target}"/>`;
  const rels = (inner: string) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`;
  // A letter carries no page numbers; everything else says which page of how many.
  const footer = kind === "letter" ? "" : '<w:footerReference w:type="default" r:id="rId3"/>';
  return {
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type("/word/document.xml", "document.main")}${type("/word/styles.xml", "styles")}${type("/word/numbering.xml", "numbering")}${type("/word/footer1.xml", "footer")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": rels(rel("rId1", "officeDocument", "word/document.xml") + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'),
    "docProps/core.xml": `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(name)}</dc:title></cp:coreProperties>`,
    "word/document.xml": `${XML}<w:document ${NS}><w:body>${content}<w:sectPr>${footer}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": STYLES,
    "word/numbering.xml": lists.xml(),
    "word/footer1.xml": `${XML}<w:ftr ${NS}>${para(text(`${name}, page `, SMALL) + field("PAGE") + text(" of ", SMALL) + field("NUMPAGES"), '<w:jc w:val="center"/>')}</w:ftr>`,
    "word/_rels/document.xml.rels": rels(rel("rId1", "styles", "styles.xml") + rel("rId2", "numbering", "numbering.xml") + rel("rId3", "footer", "footer1.xml")),
  };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A zip with its files stored as they are: Word needs no more, and nothing has to be downloaded to make one. */
export function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let at = 0;
  for (const [path, contents] of Object.entries(files)) {
    const name = encode.encode(path);
    const data = encode.encode(contents);
    const facts: [number, number][] = [
      [20, 2], // the version that can read it
      [0x0800, 2], // names are UTF-8
      [0, 2], // stored
      [0, 2], // no time
      [0x21, 2], // 1980-01-01, zip's first day
      [crc32(data), 4],
      [data.length, 4],
      [data.length, 4],
      [name.length, 2],
      [0, 2],
    ];
    const local = bytes([[0x04034b50, 4], ...facts]);
    locals.push(local, name, data);
    central.push(bytes([[0x02014b50, 4], [20, 2], ...facts, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), name);
    at += local.length + name.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const count = Object.keys(files).length;
  const all = [...locals, ...central, bytes([[0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2]])];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let to = 0;
  for (const part of all) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}

/** Numbers as bytes, the lowest first. */
function bytes(fields: [value: number, size: number][]): Uint8Array {
  const out: number[] = [];
  for (const [value, size] of fields) for (let i = 0; i < size; i += 1) out.push(Math.floor(value / 2 ** (8 * i)) & 0xff);
  return Uint8Array.from(out);
}

export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A name every computer will take for a file. */
export const fileName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Document"}.docx`;

export function wordFile(doc: Parameters<typeof wordParts>[0]): Blob {
  return new Blob([zip(wordParts(doc))], { type: WORD_TYPE });
}

/** What the document calls itself once that's filled in, for the file's name. */
export const titleOf = (pieces: Piece[], fallback: string) => {
  const title = pieces.flatMap((p) => p.lines).find((l) => l.k === "title");
  return title && !title.runs.some((r) => r.empty) ? plain(title.runs) : fallback;
};
