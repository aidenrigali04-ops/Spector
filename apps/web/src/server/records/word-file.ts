import { strToU8, zipSync } from "fflate";

/*
 * Small Word files for the record readers' tests, written part by part the way Word writes them, so a test shows the
 * markup it's about. Synthetic text only.
 */

export interface WordParts {
  /** What's in the body, sections included. */
  body: string;
  styles?: string;
  numbering?: string;
  footnotes?: string;
  endnotes?: string;
  comments?: string;
  settings?: string;
  /** Headers, footers, diagrams: by name, "header1" becoming relationship "header1". */
  more?: Record<string, string>;
}

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"',
  'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"',
  'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"',
  'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"',
  'xmlns:v="urn:schemas-microsoft-com:vml"',
  'xmlns:o="urn:schemas-microsoft-com:office:office"',
].join(" ");
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ROOTS: Record<string, string> = { header: "hdr", footer: "ftr" };

export function wordFile({ body, more = {}, ...parts }: WordParts): Uint8Array {
  const named = Object.entries(parts).filter((e): e is [string, string] => typeof e[1] === "string");
  const files: Record<string, string> = {
    "[Content_Types].xml": `${DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
    "_rels/.rels": `${DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/document.xml": `${DECLARATION}<w:document ${NS}><w:body>${body}</w:body></w:document>`,
    "word/_rels/document.xml.rels": `${DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[
      ...named.map(([name]) => [name, name]),
      ...Object.keys(more).map((name) => [name, name.replace(/\d+$/, "")]),
    ]
      .map(([name, type]) => `<Relationship Id="${name}" Type="${REL}/${type}" Target="${name}.xml"/>`)
      .join("")}</Relationships>`,
  };
  for (const [name, xml] of named) files[`word/${name}.xml`] = `${DECLARATION}<w:${name} ${NS}>${xml}</w:${name}>`;
  for (const [name, xml] of Object.entries(more)) {
    const root = ROOTS[name.replace(/\d+$/, "")] ?? "data";
    files[`word/${name}.xml`] = `${DECLARATION}<w:${root} ${NS}>${xml}</w:${root}>`;
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])));
}

/** A run of text, with what its look is. */
export const r = (text: string, look = "") => `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
/** A paragraph of runs, or of plain text. */
export const p = (content: string, pPr = "") => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${/^\s*</.test(content) || !content ? content : r(content)}</w:p>`;
export const numbered = (text: string, numId: number, level = 0) => p(text, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`);
/** Where Word turned the page the last time it saved the file. */
export const TURN = "<w:r><w:lastRenderedPageBreak/></w:r>";
export const PAGE_BREAK = '<w:r><w:br w:type="page"/></w:r>';
/** A tracked change: `kind` is "ins", "del", "moveFrom" or "moveTo". */
export const tracked = (kind: string, content: string, author = "Sam Ortiz", date = "2026-03-03T23:30:00Z") =>
  `<w:${kind} w:id="9" w:author="${author}" w:date="${date}">${content}</w:${kind}>`;
export const cut = (text: string) => `<w:r><w:delText xml:space="preserve">${text}</w:delText></w:r>`;
export const table = (...rows: string[][]) =>
  `<w:tbl><w:tblPr/><w:tblGrid/>${rows.map((cells) => `<w:tr>${cells.map((c) => `<w:tc><w:tcPr/>${c.startsWith("<w:p>") ? c : p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
/** A field Word keeps the result of. */
export const field = (code: string, shows: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(shows)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
/** A picture of a size in inches. */
export const picture = (wide: number, high: number, about = "") =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="${wide * 914400}" cy="${high * 914400}"/><wp:docPr id="1" name="Picture 1"${about && ` descr="${about}"`}/><a:graphic><a:graphicData><pic:pic><pic:nvPicPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
/** One level of a list. */
export const level = (i: number, text: string, format = "decimal", more = "") =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${more}<w:lvlText w:val="${text}"/></w:lvl>`;
export const list = (id: number, levels: string) => `<w:abstractNum w:abstractNumId="${id}">${levels}</w:abstractNum>`;
export const num = (numId: number, id: number, overrides = "") => `<w:num w:numId="${numId}"><w:abstractNumId w:val="${id}"/>${overrides}</w:num>`;
