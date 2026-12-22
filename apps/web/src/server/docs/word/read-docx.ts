import {
  DEFAULT_PAGE_SETUP,
  FONTS,
  MAX_MARGIN,
  MIN_MARGIN,
  NUMBERING_SCHEMES,
  numberingLevel,
  parseHeaderFooter,
  parsePageSetup,
  type DocJSON,
  type NumberingScheme,
  type PageSetup,
  type PaperSize,
} from "@spector/core/docs";
import { strFromU8 } from "fflate";
import { attr, findAll, kid, kids, local, parseXml, textOf, type XmlElement } from "./xml";
import { readZip, ZipError } from "./zip";

/*
 * Open > Upload (Slice 7): a Word file (.docx) as a new document. Read here rather than by the verify service, whose
 * parser keeps only the text: this keeps headings (Heading 1–3, Title, Subtitle), paragraphs' alignment, indents and
 * line spacing, bold, italic, underline, strikethrough, colors, highlights, sizes, the fonts Docs has, links, super-
 * and subscript, bulleted and numbered lists (their scheme, start and continuation, read from the file's numbering),
 * checklists, tables (header rows, merged cells, column widths), footnotes and endnotes (as footnotes), page breaks,
 * the headers and footers with their page numbers, and the paper and margins.
 *
 * Left out, and said so after the upload: pictures and drawings, equations, comments, and tracked changes (taken as
 * if every change were rejected, as Docs' own suggestions go out). Word's own styles become Docs' named styles; a
 * font Docs doesn't have becomes the page's font.
 */

export class WordReadError extends Error {
  constructor(readonly reason: "unreadable" | "too_large") {
    super(reason);
  }
}

/** What an upload left out of the new document, for the notice after it. */
export type LeftOut = "images" | "equations" | "comments" | "changes";

export interface ReadWord {
  content: DocJSON;
  pageSetup: PageSetup;
  left: LeftOut[];
}

/** No part of a Word file is read past this, unzipped; nor all of them together past MAX_TOTAL. */
const MAX_PART = 30 * 1024 * 1024;
const MAX_TOTAL = 60 * 1024 * 1024;
/** Most entries a Word file's zip may list; one with pictures has a few hundred. */
const MAX_ENTRIES = 5000;
/** Most table cells in one document, the ones filled out for short rows included. */
const MAX_CELLS = 100_000;
/** A document's text past this many characters (as stored) is more than one document holds (save.ts). */
export const MAX_IMPORT_CONTENT = 5_000_000;

const PAPERS: { id: PaperSize; short: number; long: number }[] = [
  { id: "letter", short: 12240, long: 15840 },
  { id: "legal", short: 12240, long: 20160 },
  { id: "a4", short: 11906, long: 16838 },
];

const FORMATS: Record<string, string> = {
  decimal: "decimal",
  decimalZero: "decimal",
  lowerLetter: "lower-alpha",
  upperLetter: "upper-alpha",
  lowerRoman: "lower-roman",
  upperRoman: "upper-roman",
};

const HIGHLIGHTS: Record<string, string> = {
  yellow: "#ffff00",
  green: "#00ff00",
  cyan: "#00ffff",
  magenta: "#ff00ff",
  blue: "#0000ff",
  red: "#ff0000",
  darkBlue: "#000080",
  darkCyan: "#008080",
  darkGreen: "#008000",
  darkMagenta: "#800080",
  darkRed: "#800000",
  darkYellow: "#808000",
  darkGray: "#808080",
  lightGray: "#c0c0c0",
  black: "#000000",
  white: "#ffffff",
};

/** Word's names for the fonts Docs has. */
const KNOWN_FONTS = new Map(
  FONTS.filter((f) => f.value && !f.value.startsWith("var(")).map((f) => [f.value!.toLowerCase(), f.value!]),
);

type Mark = { type: string; attrs?: Record<string, unknown> };

interface RunLook {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  sup?: boolean;
  sub?: boolean;
  color?: string;
  highlight?: string;
  size?: number;
  font?: string;
  hidden?: boolean;
}

interface Style {
  id: string;
  name: string;
  type: string;
  basedOn?: string;
  pPr?: XmlElement;
  rPr?: XmlElement;
}

export interface Level {
  format: string;
  text: string;
  start: number;
  legal: boolean;
}

interface NumberingDefs {
  abstracts: Map<string, Level[]>;
  nums: Map<string, { abstract: string; starts: Map<number, number> }>;
}

interface ListPlace {
  numId: string;
  level: number;
  kind: "bullet" | "ordered" | "task";
  checked?: boolean;
  scheme: NumberingScheme;
  first: number;
}

/** A paragraph or block on its way into the document, before lists are put together. */
type Entry = { node: DocJSON; list?: ListPlace };

const isOn = (el: XmlElement | undefined) => {
  if (!el) return undefined;
  const v = attr(el, "val");
  return v === undefined || !["0", "false", "off", "none"].includes(v);
};

const twipsNumber = (value: string | undefined) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Reads a Word file. Throws WordReadError when it isn't one Docs can read. */
export function readDocx(data: Uint8Array): ReadWord {
  const parts = unzip(data);
  const xml = (name: string) => {
    const raw = parts.get(name);
    return raw ? parseXml(strFromU8(raw)) : undefined;
  };

  const main = mainPart(parts, xml);
  const document = xml(main);
  const body = kid(document, "body");
  if (!document || !body) throw new WordReadError("unreadable");
  const dir = main.slice(0, main.lastIndexOf("/") + 1);
  const relsOf = (part: string) => relationships(xml(`${part.slice(0, part.lastIndexOf("/") + 1)}_rels/${part.slice(part.lastIndexOf("/") + 1)}.rels`));
  const rels = relsOf(main);
  const target = (type: string) => {
    for (const r of rels.values()) if (r.type.endsWith(`/${type}`)) return resolvePath(dir, r.target);
    return undefined;
  };

  const styles = readStyles(xml(target("styles") ?? `${dir}styles.xml`));
  const numbering = readNumbering(xml(target("numbering") ?? `${dir}numbering.xml`), styles);
  const reader = new Reader(styles, numbering, rels);
  for (const [kind, type] of [
    ["footnote", "footnotes"],
    ["endnote", "endnotes"],
  ] as const) {
    const notes = xml(target(type) ?? `${dir}${type}.xml`);
    for (const note of kids(notes, kind)) {
      const t = attr(note, "type");
      if (t && t !== "normal") continue;
      reader.notes.set(`${kind}:${attr(note, "id")}`, note);
    }
  }

  const entries = reader.blocks(kids(body));
  const content: DocJSON = { type: "doc", content: listed(entries) };
  if (!content.content!.length) content.content = [{ type: "paragraph" }];

  const sections = findAll(body, "sectPr");
  const section = sections[sections.length - 1];
  const attrs: Record<string, unknown> = {};
  if (reader.headingScheme) attrs.headingNumbering = reader.headingScheme;
  const refs = new Map<string, string>();
  for (const s of sections) {
    for (const kindName of ["headerReference", "footerReference"]) {
      for (const ref of kids(s, kindName)) {
        const id = attr(ref, "id");
        if (id) refs.set(`${kindName}:${attr(ref, "type") ?? "default"}`, id);
      }
    }
  }
  const headerPart = (kindName: string, type: string) => {
    const id = refs.get(`${kindName}:${type}`);
    const r = id ? rels.get(id) : undefined;
    if (!r) return null;
    const part = resolvePath(dir, r.target);
    const root = xml(part);
    return root ? parseHeaderFooter(new Reader(styles, numbering, relsOf(part)).headerFooter(root)) : null;
  };
  const header = headerPart("headerReference", "default");
  const footer = headerPart("footerReference", "default");
  if (header) attrs.header = header;
  if (footer) attrs.footer = footer;
  if (section && isOn(kid(section, "titlePg"))) {
    attrs.differentFirstPage = true;
    const firstHeader = headerPart("headerReference", "first");
    const firstFooter = headerPart("footerReference", "first");
    if (firstHeader) attrs.firstHeader = firstHeader;
    if (firstFooter) attrs.firstFooter = firstFooter;
  }
  if (Object.keys(attrs).length) content.attrs = attrs;

  if (JSON.stringify(content).length > MAX_IMPORT_CONTENT) throw new WordReadError("too_large");
  return { content, pageSetup: pageSetupOf(section), left: [...reader.left] };
}

function unzip(data: Uint8Array): Map<string, Uint8Array> {
  const wanted = (name: string) =>
    (name.endsWith(".xml") || name.endsWith(".rels")) && !name.startsWith("word/media/") && !name.startsWith("customXml/");
  try {
    return readZip(data, wanted, { maxEntries: MAX_ENTRIES, maxPart: MAX_PART, maxTotal: MAX_TOTAL });
  } catch (err) {
    throw new WordReadError(err instanceof ZipError && err.tooLarge ? "too_large" : "unreadable");
  }
}

/** The document's main part, as the package's relationships name it (nearly always word/document.xml). */
function mainPart(parts: Map<string, Uint8Array>, xml: (name: string) => XmlElement | undefined): string {
  const rels = relationships(xml("_rels/.rels"));
  for (const r of rels.values())
    if (r.type.endsWith("/officeDocument")) {
      const path = resolvePath("", r.target);
      if (parts.has(path)) return path;
    }
  return "word/document.xml";
}

function relationships(root: XmlElement | undefined): Map<string, { type: string; target: string; external: boolean }> {
  const out = new Map<string, { type: string; target: string; external: boolean }>();
  for (const r of kids(root, "Relationship")) {
    const id = attr(r, "Id");
    const target = attr(r, "Target");
    if (id && target) out.set(id, { type: attr(r, "Type") ?? "", target, external: attr(r, "TargetMode") === "External" });
  }
  return out;
}

/** A part's path from a relationship's target, relative to the folder of the part that names it. */
function resolvePath(dir: string, target: string): string {
  const parts = (target.startsWith("/") ? target.slice(1) : dir + target).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

interface Styles {
  map: Map<string, Style>;
  /** The document's defaults (docDefaults), under every style. */
  defaults: { pPr?: XmlElement; rPr?: XmlElement };
  /** The paragraph style a paragraph without one has: Normal. */
  normal?: string;
}

function readStyles(root: XmlElement | undefined): Styles {
  const out = new Map<string, Style>();
  const docDefaults = kid(root, "docDefaults");
  let normal: string | undefined;
  for (const s of kids(root, "style")) {
    const id = attr(s, "styleId");
    if (!id) continue;
    out.set(id, {
      id,
      name: (attr(kid(s, "name"), "val") ?? id).toLowerCase(),
      type: attr(s, "type") ?? "paragraph",
      basedOn: attr(kid(s, "basedOn"), "val"),
      pPr: kid(s, "pPr"),
      rPr: kid(s, "rPr"),
    });
    if (attr(s, "type") === "paragraph" && ["1", "true", "on"].includes(attr(s, "default") ?? "")) normal = id;
  }
  return {
    map: out,
    defaults: { pPr: kid(kid(docDefaults, "pPrDefault"), "pPr"), rPr: kid(kid(docDefaults, "rPrDefault"), "rPr") },
    normal: normal ?? (out.has("Normal") ? "Normal" : undefined),
  };
}

/** A style and those it's based on, nearest first. */
function chainOf(styles: Map<string, Style>, id: string | undefined): Style[] {
  const out: Style[] = [];
  const seen = new Set<string>();
  let at = id ? styles.get(id) : undefined;
  while (at && !seen.has(at.id) && out.length < 20) {
    out.push(at);
    seen.add(at.id);
    at = at.basedOn ? styles.get(at.basedOn) : undefined;
  }
  return out;
}

function readNumbering(root: XmlElement | undefined, styles: Styles): NumberingDefs {
  const abstracts = new Map<string, Level[]>();
  const links = new Map<string, string>();
  for (const a of kids(root, "abstractNum")) {
    const id = attr(a, "abstractNumId");
    if (id === undefined) continue;
    const levels: Level[] = [];
    for (const lvl of kids(a, "lvl")) {
      const i = Number(attr(lvl, "ilvl"));
      if (!Number.isInteger(i) || i < 0 || i > 8) continue;
      levels[i] = {
        format: attr(kid(lvl, "numFmt"), "val") ?? "decimal",
        text: attr(kid(lvl, "lvlText"), "val") ?? "",
        start: Math.max(0, Number(attr(kid(lvl, "start"), "val") ?? 1) || 0),
        legal: isOn(kid(lvl, "isLgl")) === true,
      };
    }
    abstracts.set(id, levels);
    const link = attr(kid(a, "numStyleLink"), "val");
    if (link && levels.length === 0) links.set(id, link);
  }
  const nums = new Map<string, { abstract: string; starts: Map<number, number> }>();
  for (const n of kids(root, "num")) {
    const id = attr(n, "numId");
    const abstract = attr(kid(n, "abstractNumId"), "val");
    if (id === undefined || abstract === undefined) continue;
    const starts = new Map<number, number>();
    for (const o of kids(n, "lvlOverride")) {
      const start = attr(kid(o, "startOverride"), "val");
      if (start !== undefined) starts.set(Number(attr(o, "ilvl")), Number(start));
    }
    nums.set(id, { abstract, starts });
  }
  // A list whose levels are a numbering style's: the style's own list.
  for (const [id, styleId] of links) {
    const numId = attr(kid(kid(styles.map.get(styleId)?.pPr, "numPr"), "numId"), "val");
    const linked = numId ? nums.get(numId)?.abstract : undefined;
    const levels = linked ? abstracts.get(linked) : undefined;
    if (levels?.length) abstracts.set(id, levels);
  }
  return { abstracts, nums };
}

/** The Docs numbering scheme nearest a Word list's first three levels. */
export function schemeOf(levels: readonly (Level | undefined)[]): NumberingScheme {
  let best: NumberingScheme = "decimal";
  let bestScore = -1;
  for (const { id: scheme } of NUMBERING_SCHEMES) {
    let score = 0;
    for (let i = 0; i < 3; i++) {
      const word = levels[i];
      if (!word) continue;
      const ours = numberingLevel(scheme, i + 1);
      if (FORMATS[word.format] === ours.format) score += 2;
      const chained = word.legal || (word.text.match(/%\d/g)?.length ?? 0) > 1;
      if (chained === ours.chain) score += 1;
      const wrap = /^\(%\d\)$/.test(word.text) ? "parens" : word.text.endsWith(".") ? "dot" : "none";
      if (wrap === ours.wrap) score += 1;
    }
    if (score > bestScore) {
      best = scheme;
      bestScore = score;
    }
  }
  return best;
}

/** Text with its marks, joined to the run before when their marks are the same. */
function applyRunProperties(look: RunLook, rPr: XmlElement | undefined) {
  if (!rPr) return;
  const b = isOn(kid(rPr, "b"));
  if (b !== undefined) look.bold = b;
  const i = isOn(kid(rPr, "i"));
  if (i !== undefined) look.italic = i;
  const u = kid(rPr, "u");
  if (u) look.underline = attr(u, "val") !== "none";
  const strike = isOn(kid(rPr, "strike")) ?? isOn(kid(rPr, "dstrike"));
  if (strike !== undefined) look.strike = strike;
  const vert = attr(kid(rPr, "vertAlign"), "val");
  if (vert) {
    look.sup = vert === "superscript";
    look.sub = vert === "subscript";
  }
  const color = attr(kid(rPr, "color"), "val");
  if (color === "auto" || color === "000000") look.color = undefined;
  else if (color && /^[0-9a-f]{6}$/i.test(color)) look.color = `#${color.toLowerCase()}`;
  const highlight = attr(kid(rPr, "highlight"), "val");
  if (highlight) look.highlight = highlight === "none" ? undefined : HIGHLIGHTS[highlight];
  const shade = attr(kid(rPr, "shd"), "fill");
  if (shade && /^[0-9a-f]{6}$/i.test(shade) && !highlight && shade.toLowerCase() !== "ffffff") look.highlight = `#${shade.toLowerCase()}`;
  const size = Number(attr(kid(rPr, "sz"), "val"));
  if (Number.isFinite(size) && size >= 2 && size <= 800) look.size = Math.round(size) / 2;
  const fonts = kid(rPr, "rFonts");
  const font = attr(fonts, "ascii") ?? attr(fonts, "hAnsi");
  if (font) look.font = font.toLowerCase();
  const hidden = isOn(kid(rPr, "vanish"));
  if (hidden !== undefined) look.hidden = hidden;
}

function pushText(out: DocJSON[], text: string, marks: Mark[]) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) {
    last.text += text;
    return;
  }
  out.push(marks.length ? { type: "text", text, marks } : { type: "text", text });
}

function safeHref(target: string): string | null {
  const href = target.trim();
  return /^(https?:|mailto:|tel:)/i.test(href) ? href : null;
}

interface Field {
  instr: string;
  result: boolean;
  /** A header's page field, put in already. */
  placed?: boolean;
}

/** What a paragraph's runs became: its inline content, and what they said about the paragraph. */
interface Inline {
  /** Inline content, split where a page break stands. */
  pieces: DocJSON[][];
  checked?: boolean;
  /** A field that's a table of contents began here. */
  contents: boolean;
}

class Reader {
  readonly notes = new Map<string, XmlElement>();
  readonly left = new Set<LeftOut>();
  /** True while a footnote's own text is read: a note referring to another note is never expanded. */
  private inNote = false;
  /** Table cells so far, across the document. */
  private cells = 0;
  headingScheme: NumberingScheme | null = null;
  /** The numbered headings' list, and the level of the last of them. */
  private headingNum: { numId: string; level: number } | null = null;
  private inContents = 0;
  private contentsPlaced = false;

  constructor(
    private readonly styles: Styles,
    private readonly numbering: NumberingDefs,
    private readonly rels: Map<string, { type: string; target: string; external: boolean }>,
  ) {}

  /** A body's (or a cell's) blocks. */
  blocks(nodes: readonly XmlElement[]): Entry[] {
    const out: Entry[] = [];
    for (const el of nodes) {
      switch (local(el.name)) {
        case "p":
          out.push(...this.paragraph(el));
          break;
        case "tbl":
          if (this.inContents) break;
          out.push({ node: this.table(el) });
          break;
        case "sdt": {
          const gallery = attr(kid(kid(kid(el, "sdtPr"), "docPartObj"), "docPartGallery"), "val");
          if (gallery === "Table of Contents") {
            if (!this.contentsPlaced) out.push({ node: { type: "tableOfContents", attrs: { style: "page_numbers" } } });
            this.contentsPlaced = true;
            break;
          }
          out.push(...this.blocks(kids(kid(el, "sdtContent"))));
          break;
        }
        case "customXml":
        case "moveFrom":
          out.push(...this.blocks(kids(el)));
          break;
        case "ins":
        case "moveTo":
          this.left.add("changes");
          break;
        default:
          break;
      }
    }
    return out;
  }

  private styleOf(p: XmlElement): Style[] {
    return chainOf(this.styles.map, attr(kid(kid(p, "pPr"), "pStyle"), "val") ?? this.styles.normal);
  }

  /** A paragraph's property from its own properties, else its style's, else the document's default; with `having`, the first that sets that attribute. */
  private pProp(p: XmlElement, name: string, having?: string): XmlElement | undefined {
    const fits = (el: XmlElement | undefined) => el && (!having || attr(el, having) !== undefined);
    const own = kid(kid(p, "pPr"), name);
    if (fits(own)) return own;
    for (const s of this.styleOf(p)) {
      const found = kid(s.pPr, name);
      if (fits(found)) return found;
    }
    const fallback = kid(this.styles.defaults.pPr, name);
    return fits(fallback) ? fallback : undefined;
  }

  private headingOf(p: XmlElement): { level: 1 | 2 | 3 } | "title" | "subtitle" | null {
    const chain = this.styleOf(p);
    const first = chain[0];
    if (first && /^(toc heading|toc \d)$/.test(first.name)) return null;
    for (const s of chain) {
      if (s.name === "title") return "title";
      if (s.name === "subtitle") return "subtitle";
      const m = /^heading (\d)$/.exec(s.name);
      if (m) return { level: Math.min(3, Number(m[1])) as 1 | 2 | 3 };
    }
    const outline = Number(attr(this.pProp(p, "outlineLvl"), "val"));
    if (Number.isInteger(outline) && outline >= 0 && outline < 9) return { level: Math.min(3, outline + 1) as 1 | 2 | 3 };
    return null;
  }

  /** The paragraph's list: its own numbering, else its style's. Null when it isn't in one. */
  private numberOf(p: XmlElement): { numId: string; level: number; def: Level; levels: Level[] } | null {
    const own = kid(kid(p, "pPr"), "numPr");
    let numId = attr(kid(own, "numId"), "val");
    let level = attr(kid(own, "ilvl"), "val");
    if (numId === undefined || level === undefined) {
      for (const s of this.styleOf(p)) {
        const n = kid(s.pPr, "numPr");
        numId ??= attr(kid(n, "numId"), "val");
        level ??= attr(kid(n, "ilvl"), "val");
      }
    }
    if (!numId || numId === "0") return null;
    const num = this.numbering.nums.get(numId);
    const levels = num ? this.numbering.abstracts.get(num.abstract) : undefined;
    const i = Math.min(8, Math.max(0, Number(level ?? 0) || 0));
    const def = levels?.[i];
    if (!levels || !def || def.format === "none") return null;
    const start = num!.starts.get(i);
    return { numId, level: i, def: start !== undefined ? { ...def, start } : def, levels };
  }

  private paragraph(p: XmlElement): Entry[] {
    const pPr = kid(p, "pPr");
    const wasInContents = this.inContents > 0;
    const inline = this.inline(p);
    if (inline.contents || wasInContents || this.inContents) {
      // A table of contents is drawn from the headings: Word's entries are left behind.
      if (!this.contentsPlaced) {
        this.contentsPlaced = true;
        return [{ node: { type: "tableOfContents", attrs: { style: "page_numbers" } } }];
      }
      return [];
    }
    const chain = this.styleOf(p);
    if (chain[0] && /^toc \d$/.test(chain[0].name)) {
      if (this.contentsPlaced) return [];
      this.contentsPlaced = true;
      return [{ node: { type: "tableOfContents", attrs: { style: "page_numbers" } } }];
    }
    const markInserted = kid(kid(pPr, "rPr"), "ins");
    const empty = inline.pieces.every((piece) => piece.length === 0);
    if (markInserted && empty) return [];

    const heading = this.headingOf(p);
    const attrs: Record<string, unknown> = {};
    const jc = attr(this.pProp(p, "jc"), "val");
    const align = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : jc === "both" || jc === "distribute" ? "justify" : null;
    if (align) attrs.textAlign = align;
    const spacing = this.pProp(p, "spacing", "line");
    const line = Number(attr(spacing, "line"));
    const rule = attr(spacing, "lineRule");
    if ((!rule || rule === "auto") && Number.isFinite(line) && line > 0) {
      const lines = Math.round((line / 240) * 100) / 100;
      // Docs' own spacing for the paragraph's style is no setting at all.
      const own = heading === null ? 1.5 : heading === "title" ? 1.15 : heading === "subtitle" ? 1.375 : heading.level === 1 ? 1.25 : 1.375;
      if (lines >= 0.5 && lines <= 4 && Math.abs(lines - own) > 0.01) attrs.lineHeight = String(lines);
    }

    let list: ListPlace | undefined;
    const numbered = this.numberOf(p);
    if (numbered && heading && typeof heading === "object" && numbered.def.format !== "bullet") {
      this.headingScheme ??= schemeOf(numbered.levels);
      this.headingNum = { numId: numbered.numId, level: numbered.level };
    } else if (numbered && !heading) {
      const bullet = numbered.def.format === "bullet";
      const underHeadings = this.headingNum?.numId === numbered.numId;
      list = {
        numId: numbered.numId,
        level: underHeadings ? Math.max(0, numbered.level - this.headingNum!.level - 1) : numbered.level,
        kind: bullet ? "bullet" : "ordered",
        scheme: underHeadings && this.headingScheme ? this.headingScheme : schemeOf(numbered.levels),
        first: numbered.def.start,
      };
      if (underHeadings) list.numId = `heading:${numbered.numId}`;
    }
    if (inline.checked !== undefined) {
      list = { numId: "task", level: list?.level ?? 0, kind: "task", checked: inline.checked, scheme: "decimal", first: 1 };
    }
    if (!list) {
      const ind = this.pProp(p, "ind");
      const left = twipsNumber(attr(ind, "left") ?? attr(ind, "start"));
      const right = twipsNumber(attr(ind, "right") ?? attr(ind, "end"));
      const hanging = twipsNumber(attr(ind, "hanging"));
      const firstLine = twipsNumber(attr(ind, "firstLine"));
      if (left) attrs.indentLeft = Math.max(0, Math.round((left / 1440) * 8) / 8);
      if (right) attrs.indentRight = Math.max(0, Math.round((right / 1440) * 8) / 8);
      const first = hanging ? -hanging : (firstLine ?? 0);
      if (first) attrs.indentFirstLine = Math.round((first / 1440) * 8) / 8;
    }

    const make = (content: DocJSON[]): DocJSON => {
      const node: DocJSON =
        heading && typeof heading === "object"
          ? { type: "heading", attrs: { level: heading.level, ...attrs } }
          : {
              type: "paragraph",
              ...(heading || Object.keys(attrs).length ? { attrs: { ...attrs, ...(heading ? { namedStyle: heading } : {}) } } : {}),
            };
      if (content.length) node.content = content;
      return node;
    };
    const out: Entry[] = [];
    if (isOn(kid(pPr, "pageBreakBefore"))) out.push({ node: { type: "pageBreak" } });
    inline.pieces.forEach((content, i) => {
      if (i > 0) out.push({ node: { type: "pageBreak" } });
      // A page break at the very end (or start) leaves no empty paragraph behind it.
      if (content.length === 0 && inline.pieces.length > 1) return;
      out.push(list && i === 0 ? { node: make(content), list } : { node: make(content) });
    });
    return out;
  }

  /** A paragraph's runs, through the containers Word wraps them in. */
  private inline(p: XmlElement, header = false): Inline {
    const result: Inline = { pieces: [[]], contents: false };
    const fields: Field[] = [];
    const styled = this.styledLook(p);
    const reference = header || this.headingOf(p) ? styled : this.styledLook(null);
    let current = result.pieces[0]!;
    const walk = (nodes: readonly XmlElement[], link: string | null) => {
      for (const el of nodes) {
        switch (local(el.name)) {
          case "r":
            run(el, link);
            break;
          case "hyperlink": {
            const id = attr(el, "id");
            const r = id ? this.rels.get(id) : undefined;
            walk(kids(el), r?.external ? safeHref(r.target) : link);
            break;
          }
          case "smartTag":
          case "customXml":
          case "bdo":
          case "dir":
          case "moveFrom":
            walk(kids(el), link);
            break;
          case "del":
            // A tracked deletion, rejected: its text stays.
            this.left.add("changes");
            walk(kids(el), link);
            break;
          case "ins":
          case "moveTo":
            this.left.add("changes");
            break;
          case "fldSimple": {
            const instr = (attr(el, "instr") ?? "").trim();
            const field = fieldNode(instr);
            if (header && field) current.push({ type: field });
            else walk(kids(el), hyperlinkOf(instr) ?? link);
            break;
          }
          case "sdt": {
            const box = kid(kid(el, "sdtPr"), "checkbox");
            if (box) {
              result.checked = attr(kid(box, "checked"), "val") === "1" || attr(kid(box, "checked"), "val") === "true";
              break;
            }
            walk(kids(kid(el, "sdtContent")), link);
            break;
          }
          case "oMath":
          case "oMathPara":
            this.left.add("equations");
            break;
          case "commentRangeStart":
            this.left.add("comments");
            break;
          default:
            break;
        }
      }
    };
    const run = (r: XmlElement, link: string | null) => {
      const look = this.runLook(r, styled);
      for (const el of kids(r)) {
        const name = local(el.name);
        if (name === "fldChar") {
          const type = attr(el, "fldCharType");
          if (type === "begin") {
            fields.push({ instr: "", result: false });
            if (this.inContents) this.inContents++;
          } else if (type === "separate") {
            const f = fields[fields.length - 1];
            if (f) {
              f.result = true;
              const instr = f.instr.trim();
              if (/^TOC\b/i.test(instr) && !this.inContents) {
                result.contents = true;
                this.inContents = 1;
              }
              const field = fieldNode(instr);
              if (header && field) {
                current.push({ type: field });
                f.placed = true;
              }
            }
          } else if (type === "end") {
            const f = fields.pop();
            const field = f ? fieldNode(f.instr.trim()) : null;
            if (header && field && !f?.placed) current.push({ type: field });
            if (this.inContents) this.inContents--;
          }
          continue;
        }
        if (name === "instrText") {
          const f = fields[fields.length - 1];
          if (f && !f.result) f.instr += textOf(el);
          continue;
        }
        const f = fields[fields.length - 1];
        if (f && !f.result) continue;
        if (f && header && fieldNode(f.instr.trim())) continue;
        if (look.hidden) continue;
        const fieldLink = f ? hyperlinkOf(f.instr.trim()) : null;
        const marks = this.marksOf(look, reference, fieldLink ?? link);
        switch (name) {
          case "t":
          case "delText":
            pushText(current, textOf(el), marks);
            break;
          case "tab":
          case "ptab":
            pushText(current, header ? " " : "\t", marks);
            break;
          case "noBreakHyphen":
            pushText(current, "\u2011", marks);
            break;
          case "sym": {
            const code = parseInt(attr(el, "char") ?? "", 16);
            // Symbol fonts' private codes are their own; anything else is the character.
            if (Number.isFinite(code) && code > 0 && (code < 0xe000 || code > 0xf8ff)) pushText(current, String.fromCodePoint(code), marks);
            break;
          }
          case "br":
          case "cr": {
            const type = attr(el, "type");
            if (type === "page" && !header) {
              current = [];
              result.pieces.push(current);
            } else if (type !== "column") current.push({ type: "hardBreak" });
            break;
          }
          case "footnoteReference":
          case "endnoteReference": {
            if (header || this.inNote) break;
            const kind = name === "footnoteReference" ? "footnote" : "endnote";
            const note = this.notes.get(`${kind}:${attr(el, "id")}`);
            current.push(note ? this.footnote(note) : { type: "footnote" });
            break;
          }
          case "drawing":
          case "pict":
          case "object":
          case "AlternateContent":
            this.left.add("images");
            break;
          case "commentReference":
            this.left.add("comments");
            break;
          default:
            break;
        }
      }
    };
    walk(kids(p), null);
    // A checklist item's box is followed by a tab or a space in Word: not part of its text.
    if (result.checked !== undefined) {
      const first = result.pieces[0]![0];
      if (first?.type === "text" && first.text) {
        first.text = first.text.replace(/^[\t ]+/, "");
        if (!first.text) result.pieces[0]!.shift();
      }
    } else {
      const first = result.pieces[0]![0];
      const box = first?.type === "text" ? /^([\u2610\u2611\u2612])[\t ]+/.exec(first.text ?? "") : null;
      if (box && first) {
        result.checked = box[1] !== "\u2610";
        first.text = first.text!.slice(box[0].length);
        if (!first.text) result.pieces[0]!.shift();
      }
    }
    return result;
  }

  /** The look the paragraph's Word style gives its text: the document's defaults, then the style and those it's based on. */
  private styledLook(p: XmlElement | null): RunLook {
    const look: RunLook = {};
    applyRunProperties(look, this.styles.defaults.rPr);
    const chain = p ? this.styleOf(p) : chainOf(this.styles.map, this.styles.normal);
    for (const s of [...chain].reverse()) applyRunProperties(look, s.rPr);
    return look;
  }

  /** A run's look: its paragraph style's, then its character style's (Strong, Emphasis…), then its own. */
  private runLook(r: XmlElement, base: RunLook): RunLook {
    const look: RunLook = { ...base };
    const rPr = kid(r, "rPr");
    const charStyles = chainOf(this.styles.map, attr(kid(rPr, "rStyle"), "val")).reverse();
    for (const s of charStyles) if (s.type === "character" && !/hyperlink/.test(s.name)) applyRunProperties(look, s.rPr);
    applyRunProperties(look, rPr);
    return look;
  }

  /**
   * A run's marks: where its look differs from `reference`, the look Docs' style gives it already (a heading's
   * Word style for a heading; Word's Normal for the rest, which Docs' Normal text stands for).
   */
  private marksOf(look: RunLook, reference: RunLook, link: string | null): Mark[] {
    const marks: Mark[] = [];
    if (look.bold && !reference.bold) marks.push({ type: "bold" });
    if (look.italic && !reference.italic) marks.push({ type: "italic" });
    if (look.underline && !reference.underline && !link) marks.push({ type: "underline" });
    if (look.strike && !reference.strike) marks.push({ type: "strike" });
    if (look.sup) marks.push({ type: "superscript" });
    else if (look.sub) marks.push({ type: "subscript" });
    if (look.highlight && look.highlight !== reference.highlight) marks.push({ type: "highlight", attrs: { color: look.highlight } });
    if (link) marks.push({ type: "link", attrs: { href: link } });
    const textStyle: Record<string, unknown> = {};
    if (look.color && look.color !== reference.color && !link) textStyle.color = look.color;
    const font = look.font && look.font !== reference.font ? KNOWN_FONTS.get(look.font) : undefined;
    if (font) textStyle.fontFamily = font;
    if (look.size && look.size !== reference.size) textStyle.fontSize = `${look.size}pt`;
    if (Object.keys(textStyle).length) marks.push({ type: "textStyle", attrs: { color: null, fontFamily: null, fontSize: null, ...textStyle } });
    return marks;
  }

  /** A footnote: its text, with what a footnote keeps (bold, italic, underline, links), paragraphs as line breaks. */
  private footnote(note: XmlElement): DocJSON {
    const content: DocJSON[] = [];
    this.inNote = true;
    try {
      kids(note, "p").forEach((p, i) => {
        if (i > 0) content.push({ type: "hardBreak" });
        for (const piece of this.inline(p).pieces.flat()) {
          if (piece.type === "hardBreak") content.push(piece);
          else if (piece.type === "text") {
            const marks = (piece.marks ?? []).filter((m) => ["bold", "italic", "underline", "link"].includes(m.type));
            pushText(content, piece.text!.replace(/\t/g, " "), marks);
          }
        }
      });
    } finally {
      this.inNote = false;
    }
    // Word starts a note's text with a space after its number.
    const first = content[0];
    if (first?.type === "text") {
      first.text = first.text!.replace(/^\s+/, "");
      if (!first.text) content.shift();
    }
    while (content[content.length - 1]?.type === "hardBreak") content.pop();
    return content.length ? { type: "footnote", content } : { type: "footnote" };
  }

  private table(tbl: XmlElement): DocJSON {
    const grid = kids(kid(tbl, "tblGrid"), "gridCol").map((c) => Math.max(0, Number(attr(c, "w")) || 0));
    interface Cell {
      node: DocJSON;
      column: number;
      span: number;
    }
    const rows: { header: boolean; cells: Cell[] }[] = [];
    /** The cell a vertical merge in each column belongs to. */
    const merging = new Map<number, DocJSON>();
    for (const tr of kids(tbl, "tr")) {
      const header = isOn(kid(kid(tr, "trPr"), "tblHeader")) === true && rows.every((r) => r.header);
      const cells: Cell[] = [];
      let column = Math.max(0, Number(attr(kid(kid(tr, "trPr"), "gridBefore"), "val")) || 0);
      for (const tc of rowCells(tr)) {
        const tcPr = kid(tc, "tcPr");
        const span = Math.max(1, Math.min(63, Number(attr(kid(tcPr, "gridSpan"), "val")) || 1));
        const vMerge = kid(tcPr, "vMerge");
        const continues = vMerge && (attr(vMerge, "val") ?? "continue") === "continue";
        if (continues && merging.has(column)) {
          const above = merging.get(column)!;
          above.attrs = { ...above.attrs, rowspan: Number(above.attrs?.rowspan ?? 1) + 1 };
          column += span;
          continue;
        }
        // A header cell is bold in Docs already.
        const blocks = listed(this.blocks(kids(tc))).map((b) => (header ? withoutMark(b, "bold") : b));
        const node: DocJSON = {
          type: header ? "tableHeader" : "tableCell",
          attrs: { colspan: span, rowspan: 1, colwidth: null },
          content: blocks.length ? blocks : [{ type: "paragraph" }],
        };
        const widths = grid.slice(column, column + span);
        if (widths.length === span && widths.every((w) => w > 0)) node.attrs!.colwidth = widths.map((w) => Math.max(24, Math.round(w / 15)));
        if (vMerge) merging.set(column, node);
        else merging.delete(column);
        cells.push({ node, column, span });
        column += span;
      }
      rows.push({ header, cells });
    }
    const width = rows.reduce((w, r) => r.cells.reduce((n, c) => Math.max(n, c.column + c.span), w), Math.max(grid.length, 1));
    this.cells += width * rows.length;
    if (this.cells > MAX_CELLS) throw new WordReadError("too_large");
    const covered = coveredColumns(rows);
    const content = rows
      .map((r, i) => ({ r, covered: covered[i]! }))
      .filter(({ r }) => r.cells.length > 0)
      .map(({ r, covered }) => {
        const cells = r.cells.map((c) => c.node);
        // A row shorter than the table (cells merged from above, or Word's gridAfter) is filled out, as the editor's tables are.
        const missing = width - covered;
        for (let i = 0; i < missing; i++)
          cells.push({ type: r.header ? "tableHeader" : "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph" }] });
        return { type: "tableRow", content: cells };
      });
    return content.length
      ? { type: "table", content }
      : { type: "paragraph" };
  }

  /** A header or footer part as Docs stores one: its paragraphs, their alignment, text and page numbers. */
  headerFooter(root: XmlElement): DocJSON {
    const paragraphs: DocJSON[] = [];
    const visit = (nodes: readonly XmlElement[]) => {
      for (const el of nodes) {
        const name = local(el.name);
        if (name === "p") {
          const jc = attr(kid(kid(el, "pPr"), "jc"), "val");
          const align = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : null;
          const content = this.inline(el, true).pieces.flat();
          paragraphs.push({ type: "paragraph", ...(align ? { attrs: { textAlign: align } } : {}), ...(content.length ? { content } : {}) });
        } else if (name === "tbl") {
          for (const tc of findAll(el, "tc")) visit(kids(tc));
        } else if (name === "sdt") visit(kids(kid(el, "sdtContent")));
      }
    };
    visit(kids(root));
    return { type: "doc", content: paragraphs };
  }
}

/** A row's cells, through the containers Word may wrap them in. */
function rowCells(tr: XmlElement): XmlElement[] {
  const out: XmlElement[] = [];
  for (const el of kids(tr)) {
    const name = local(el.name);
    if (name === "tc") out.push(el);
    else if (name === "sdt") out.push(...kids(kid(el, "sdtContent"), "tc"));
    else if (name === "customXml") out.push(...kids(el, "tc"));
  }
  return out;
}

/** How many of the table's columns each row covers: its own cells, and the cells merged down into it from above. One pass. */
function coveredColumns(rows: readonly { cells: { node: DocJSON; column: number; span: number }[] }[]): number[] {
  // change[i]: how many more (or fewer) columns cells merged down from above cover at row i than at row i - 1.
  const change = new Array<number>(rows.length + 1).fill(0);
  rows.forEach((row, i) => {
    for (const c of row.cells) {
      const rowspan = Number(c.node.attrs?.rowspan ?? 1);
      if (rowspan > 1) {
        change[i + 1]! += c.span;
        change[Math.min(i + rowspan, rows.length)]! -= c.span;
      }
    }
  });
  let fromAbove = 0;
  return rows.map((row, i) => {
    fromAbove += change[i]!;
    return fromAbove + row.cells.reduce((n, c) => n + c.span, 0);
  });
}

/** A header's page field, from a field's instruction. */
function fieldNode(instr: string): "pageNumber" | "pageCount" | null {
  const word = instr.split(/\s+/)[0]?.toUpperCase();
  if (word === "PAGE") return "pageNumber";
  if (word === "NUMPAGES" || word === "SECTIONPAGES") return "pageCount";
  return null;
}

/** The address a HYPERLINK field points to; null for one into the document itself (\l) or any other field. */
function hyperlinkOf(instr: string): string | null {
  const m = /^HYPERLINK\s+(?:\\[a-z]\s+)*"([^"]+)"/i.exec(instr);
  if (!m || /\\l\b/.test(instr.slice(0, m.index + 10))) return null;
  return safeHref(m[1]!);
}

/** The entries with consecutive list paragraphs put together as lists, nested by their levels. */
function listed(entries: readonly Entry[]): DocJSON[] {
  const out: DocJSON[] = [];
  const used = new Set<string>();
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i]!;
    if (!entry.list) {
      out.push(entry.node);
      i++;
      continue;
    }
    let j = i;
    while (j < entries.length && entries[j]!.list) j++;
    out.push(...lists(entries.slice(i, j), used));
    i = j;
  }
  return out;
}

const LIST_TYPE = { bullet: "bulletList", ordered: "orderedList", task: "taskList" } as const;

function lists(run: readonly Entry[], used: Set<string>): DocJSON[] {
  const out: DocJSON[] = [];
  const stack: { node: DocJSON; level: number; key: string }[] = [];
  for (const { node, list } of run) {
    const place = list!;
    const key = place.kind === "ordered" ? `ordered:${place.numId}` : place.kind;
    while (stack.length && stack[stack.length - 1]!.level > place.level) stack.pop();
    if (stack.length && stack[stack.length - 1]!.level === place.level && stack[stack.length - 1]!.key !== key) stack.pop();
    if (!stack.length || stack[stack.length - 1]!.level < place.level) {
      const nested = stack.length > 0;
      const listNode: DocJSON = { type: LIST_TYPE[place.kind], content: [] };
      if (place.kind === "ordered" && !nested) {
        const seen = used.has(`${place.numId}:${place.level}`);
        const attrs: Record<string, unknown> = { scheme: place.scheme };
        if (seen) attrs.continues = true;
        else if (place.first > 1 && !place.numId.startsWith("heading:")) attrs.start = place.first;
        listNode.attrs = attrs;
      }
      if (nested) {
        const parent = stack[stack.length - 1]!.node;
        parent.content![parent.content!.length - 1]!.content!.push(listNode);
      } else out.push(listNode);
      stack.push({ node: listNode, level: place.level, key });
    }
    used.add(`${place.numId}:${place.level}`);
    const paragraph: DocJSON = node.type === "paragraph" || node.type === "heading" ? { ...node, type: "paragraph" } : node;
    if (paragraph.attrs) {
      // A list item's indents are its list's.
      const rest = Object.fromEntries(
        Object.entries(paragraph.attrs).filter(([k]) => !["indentLeft", "indentFirstLine", "indentRight", "level"].includes(k)),
      );
      if (Object.keys(rest).length) paragraph.attrs = rest;
      else delete paragraph.attrs;
    }
    const item: DocJSON =
      place.kind === "task"
        ? // Docs strikes a done item through itself: the strikethrough Word was given for it isn't kept.
          { type: "taskItem", attrs: { checked: place.checked === true }, content: [place.checked ? withoutMark(paragraph, "strike") : paragraph] }
        : { type: "listItem", content: [paragraph] };
    stack[stack.length - 1]!.node.content!.push(item);
  }
  return out;
}

/** The node with a mark taken off all its text. */
function withoutMark(node: DocJSON, type: string): DocJSON {
  const marks = node.marks?.filter((m) => m.type !== type);
  const out: DocJSON = { ...node };
  if (node.marks) {
    if (marks!.length) out.marks = marks;
    else delete out.marks;
  }
  if (node.content) out.content = node.content.map((c) => withoutMark(c, type));
  return out;
}

function pageSetupOf(section: XmlElement | undefined): PageSetup {
  if (!section) return parsePageSetup(DEFAULT_PAGE_SETUP);
  const size = kid(section, "pgSz");
  const w = Number(attr(size, "w"));
  const h = Number(attr(size, "h"));
  const landscape = attr(size, "orient") === "landscape" || (w > 0 && h > 0 && w > h);
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  const paper = PAPERS.find((p) => Math.abs(p.short - short) <= 60 && Math.abs(p.long - long) <= 60)?.id ?? "letter";
  const mar = kid(section, "pgMar");
  const inches = (value: string | undefined, fallback: number) => {
    const n = Math.abs(Number(value));
    if (!Number.isFinite(n) || value === undefined) return fallback;
    return Math.min(MAX_MARGIN, Math.max(MIN_MARGIN, Math.round((n / 1440) * 100) / 100));
  };
  const d = DEFAULT_PAGE_SETUP.margins;
  return parsePageSetup({
    size: paper,
    orientation: landscape ? "landscape" : "portrait",
    margins: {
      top: inches(attr(mar, "top"), d.top),
      right: inches(attr(mar, "right"), d.right),
      bottom: inches(attr(mar, "bottom"), d.bottom),
      left: inches(attr(mar, "left"), d.left),
    },
    pageless: false,
  });
}
