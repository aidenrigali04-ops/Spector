/*
 * Writes the Word and PDF files the templates give away, from content/library/documents/<slug>.md, to content/library/files.
 * Run from apps/web after changing one: node scripts/build-library-files.mjs [slug ...]
 * The Word file is real Word: headings, page numbers, blanks marked in yellow, and signature lines that stay together.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { lexer, marked } from "marked";

const only = process.argv.slice(2);
const from = "content/library/documents";
mkdirSync("content/library/files", { recursive: true });

const curl = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/(^|[\s([])"/g, "$1“").replace(/"/g, "”").replace(/'/g, "’");
const esc = (s) => curl(s).replace(/&(?!(amp|lt|gt|quot|#39);)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); // Straight quotes are for keyboards.

/** A .docx is a zip of XML. */
function zip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x0800, 2);
    head.writeUInt16LE(8, 4);
    head.writeUInt16LE(0x5c21, 8);
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(Buffer.byteLength(name), 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), head, Buffer.from(name), packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), head, tail, Buffer.from(name)]));
    parts.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(index.length, 8);
  end.writeUInt16LE(index.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

/* ---- Word ---- */
const run = (text, { b, i } = {}) =>
  text
    .split(/(\[[^\]]+\])/)
    .filter(Boolean)
    .map((s) => `<w:r><w:rPr>${b ? "<w:b/>" : ""}${i ? "<w:i/>" : ""}${/^\[/.test(s) ? '<w:highlight w:val="yellow"/>' : ""}</w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`)
    .join("");
const runs = (tokens, style = {}) =>
  tokens
    .map((t) => (t.type === "strong" ? runs(t.tokens, { ...style, b: true }) : t.type === "em" ? runs(t.tokens, { ...style, i: true }) : t.type === "br" ? "<w:r><w:br/></w:r>" : t.tokens?.length ? runs(t.tokens, style) : run(t.text ?? "", style)))
    .join("");
const para = (inner, style, extra = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>${inner}</w:p>`;
function word(tokens) {
  return tokens
    .map((t) => {
      if (t.type === "heading") return para(runs(t.tokens), t.depth === 3 ? "Title" : "Heading1");
      if (t.type === "paragraph") return para(runs(t.tokens), /^\([a-z]\)/.test(t.text) ? "Sub" : undefined);
      if (t.type === "list") return t.items.map((item, k) => para(run(t.ordered ? `${(t.start || 1) + k}.\t` : "•\t") + runs(item.tokens.flatMap((x) => x.tokens ?? [x])), "Item")).join("");
      if (t.type === "table") {
        const width = Math.floor(9360 / t.header.length);
        const cell = (c, b) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${para(runs(c.tokens, { b }), "Cell")}</w:tc>`;
        const row = (cells, b) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.map((c) => cell(c, b)).join("")}</w:tr>`;
        const line = (side) => `<w:${side} w:val="single" w:sz="4" w:color="999999"/>`;
        return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(line).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${t.header.map(() => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${row(t.header, true)}${t.rows.map((r) => row(r)).join("")}</w:tbl>${para("")}`;
      }
      return "";
    })
    .join("");
}
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const style = (id, name, pPr, rPr = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
const STYLES = `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style("Title", "Title", '<w:spacing w:after="280"/><w:jc w:val="center"/>', '<w:b/><w:sz w:val="30"/>')}${style("Heading1", "heading 1", '<w:keepNext/><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="0"/>', "<w:b/>")}${style("Sub", "Subclause", '<w:ind w:left="720"/>')}${style("Item", "List Paragraph", '<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs><w:spacing w:after="80"/><w:ind w:left="720" w:hanging="360"/>')}${style("Cell", "Table Text", '<w:spacing w:before="60" w:after="60" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="22"/>')}</w:styles>`;
const field = (code) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const docx = (title, tokens) =>
  zip({
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "docProps/core.xml": `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>Spector</dc:creator></cp:coreProperties>`,
    "word/_rels/document.xml.rels": `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`,
    "word/styles.xml": STYLES,
    "word/footer1.xml": `${XML}<w:ftr ${NS}>${para(`<w:r><w:t xml:space="preserve">Page </w:t></w:r>${field("PAGE")}<w:r><w:t xml:space="preserve"> of </w:t></w:r>${field("NUMPAGES")}`, "Cell", '<w:jc w:val="center"/>')}</w:ftr>`,
    "word/document.xml": `${XML}<w:document ${NS}><w:body>${word(tokens)}<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });

/* ---- PDF ---- */
const css = `body{margin:0;font:11.5pt/1.55 "Times New Roman",serif;color:#111}h3{text-align:center;font-size:15pt;margin:0 0 18pt}h2{font-size:12pt;margin:16pt 0 5pt;break-after:avoid}p{margin:0 0 8pt;orphans:3;widows:3}p.sub{margin-left:.4in}table{width:100%;border-collapse:collapse;margin:8pt 0 14pt}td,th{border:.5pt solid #999;padding:5pt 7pt;text-align:left;vertical-align:top;font-size:10.5pt}tr{break-inside:avoid}ul,ol{margin:0 0 8pt;padding-left:.35in}`;

const browser = await chromium.launch({ channel: "chrome" });
for (const slug of readdirSync(from).map((f) => f.replace(/\.md$/, "")).filter((s) => !only.length || only.includes(s))) {
  const source = curl(readFileSync(`${from}/${slug}.md`, "utf8"));
  const title = /^### (.+)$/m.exec(source)?.[1] ?? slug;
  writeFileSync(`content/library/files/${slug}.docx`, docx(title, lexer(source)));
  const html = marked.parse(source).replace(/<p>(\([a-z]\))/g, '<p class="sub">$1');
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html lang="en"><title>${esc(title)}</title><style>${css}</style>${html}</html>`);
  await page.pdf({ path: `content/library/files/${slug}.pdf`, format: "Letter", margin: { top: "1in", bottom: "0.9in", left: "1in", right: "1in" }, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="width:100%;text-align:center;font:8pt Times New Roman">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>', tagged: true });
  await page.close();
  console.log(slug);
}
await browser.close();
