import {
  documentLanguage,
  fitImage,
  headerFooterSetOf,
  headingLevelOf,
  indentInches,
  numberDocument,
  parseScheme,
  parseStart,
  parseStyles,
  MERGE_FIELD,
  mergeFieldText,
  pageInches,
  STYLE_IDS,
  textWidthInches,
  type DocJSON,
  type DocStyle,
  type DocStyles,
  type LanguageId,
  type NamedStyle,
  type NumberingScheme,
  type PageSetup,
} from "@spector/core/docs";

/*
 * A document as it goes out to Word and PDF (Slice 7): its blocks, read once from the saved JSON into plain parts
 * that both writers draw from, so the Word file and the PDF say the same thing. Pure: no docx, no PDF, no I/O.
 *
 * - Each paragraph is pieces (text with its look, a picture, a page field, a footnote's number, a checklist's box),
 *   with the paragraph's style, alignment, indents and spacing.
 * - Lists become paragraphs, each item's first one numbered: its list (a scheme and an instance, which is where Word
 *   counts from) and its level, worked out by the same rules the editor numbers by (numbering.ts in @spector/core).
 * - Tables keep their rows, merged cells, column widths and header rows; a footnote's text goes with its number.
 * - Smart chips are their text; a table of contents is a block of its own, filled in by each writer from the headings.
 *
 * What the document's marks are is read leniently: a mark or node this doesn't know is skipped, never refused, so a
 * document from a newer editor (Suggesting mode's marks, say) still goes out. Suggestions are rejected before this
 * reads the document (asRejected, export.ts in @spector/core).
 */

/** How text looks, after its paragraph's style and its own marks. Sizes in points; colours as RRGGBB. */
export interface Look {
  font: string;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  sup: boolean;
  sub: boolean;
  color: string | null;
  highlight: string | null;
  /** A web, mail or phone link. */
  link: string | null;
  /**
   * A tracked change: text put in or taken out, by whom and when. Only a document made to carry its suggestions
   * has one; a download rejects them first (asRejected), so its text never does.
   */
  revision?: { kind: "insert" | "delete"; author: string; date: string };
}

export type Piece =
  | { kind: "text"; text: string; look: Look }
  | { kind: "break"; look: Look }
  | { kind: "tab"; look: Look }
  | { kind: "image"; imageId: string; alt: string; width: number; height: number; look: Look }
  | { kind: "field"; field: "pageNumber" | "pageCount"; look: Look }
  | { kind: "footnote"; number: number; look: Look }
  | { kind: "check"; checked: boolean; look: Look };

export type Align = "left" | "center" | "right" | "justify";

/** A list item's place: which list (Word counts each on its own), and its level from 0. */
export interface Numbered {
  /** "bullet", or a numbering scheme. */
  scheme: NumberingScheme | "bullet";
  /** Where the list starts counting (1 unless restarted at another number). */
  start: number;
  /** Lists with the same instance are one: Word numbers on from one to the next. */
  instance: number;
  level: number;
  /** The label the editor shows, for the PDF and the tests: "1.1", "(a)", "•". */
  label: string;
}

export interface Paragraph {
  kind: "paragraph";
  style: NamedStyle;
  /** A heading's level, 1 to 3. */
  heading: 1 | 2 | 3 | null;
  pieces: Piece[];
  align: Align;
  /** In twentieths of a point (twips): Word's unit. */
  indent: { left: number; right: number; firstLine: number };
  spacing: { before: number; after: number; line: number };
  numbered: Numbered | null;
  /** A checklist's item: drawn with its box. */
  check: boolean | null;
  keepNext: boolean;
  pageBreakBefore: boolean;
  /** A quote's bar, a rule's line, a code block's shading. */
  quote: boolean;
  rule: boolean;
  code: boolean;
  /** The heading's own look, for a table of contents' entries. */
  base: Look;
}

export interface Cell {
  blocks: Block[];
  colspan: number;
  rowspan: number;
  header: boolean;
  align: Align | null;
}

export interface Table {
  kind: "table";
  /** Each column's width in twips, together the text's width (or the item's, in a list). */
  columns: number[];
  rows: { cells: Cell[]; header: boolean }[];
  indent: number;
  pageBreakBefore: boolean;
}

export interface Contents {
  kind: "contents";
  pageNumbers: boolean;
  pageBreakBefore: boolean;
}

export type Block = Paragraph | Table | Contents;

export interface HeaderParagraph {
  align: Align;
  pieces: Piece[];
}

export interface ExportModel {
  title: string;
  /** The language it was translated into, for a word processor's own spell check; null for English. */
  language: LanguageId | null;
  page: {
    /** Twips. */
    width: number;
    height: number;
    landscape: boolean;
    margins: { top: number; right: number; bottom: number; left: number };
  };
  styles: DocStyles;
  /** Normal text's look, and each style's, its font as the writer names it. */
  normal: Look;
  styleLooks: Record<NamedStyle, Look>;
  blocks: Block[];
  footnotes: Map<number, Paragraph[]>;
  headers: {
    header: HeaderParagraph[] | null;
    footer: HeaderParagraph[] | null;
    firstHeader: HeaderParagraph[] | null;
    firstFooter: HeaderParagraph[] | null;
    differentFirstPage: boolean;
  };
  /** The headings a table of contents lists, in order, with their numbers when headings are numbered. */
  headings: { level: 1 | 2 | 3; text: string; label: string | null }[];
  /** Heading numbering, when on: its scheme. */
  headingScheme: NumberingScheme | null;
  /** The pictures it shows, by id. */
  imageIds: string[];
}

export interface FontMap {
  /** The page's own font (a style's null), Source Serif 4 on screen. */
  page: string;
  /** Any font a style or text names, as the writer names it. */
  named: (family: string) => string;
}

/**
 * Word's fonts. Source Serif 4 and Instrument Sans are the app's own web fonts, on few computers: a Word file names
 * the nearest fonts every computer has (Times New Roman, Arial), and keeps every other font it names.
 */
export const WORD_FONTS: FontMap = {
  page: "Times New Roman",
  named: (family) => {
    const first = family.split(",")[0]!.trim().replace(/^["']|["']$/g, "");
    if (/^var\(--font-serif\)$/i.test(first) || first === "") return "Times New Roman";
    if (/^var\(--font-sans\)$/i.test(first)) return "Arial";
    if (/^var\(--font-mono\)$/i.test(first)) return "Courier New";
    return first;
  },
};

export const TWIPS_PER_INCH = 1440;
export const TWIPS_PER_PX = 15;
const pt = (points: number) => Math.round(points * 20);

/** The list's indent per level: the page's 2rem and the item's 0.25rem, as twips (0.375 inch). */
export const LIST_STEP = 540;
/** A checklist's box and the gap after it: 28 px. */
export const CHECK_STEP = 420;
/** A cell's padding across (8 px) and down (4 px), in twips. */
export const CELL_PADDING_X = 120;
export const CELL_PADDING_Y = 60;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** "#1A73E8" → "1A73E8"; anything that isn't a hex colour is none. */
function hexOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  const long = /^#?([0-9a-f]{6})$/i.exec(v);
  if (long) return long[1]!.toUpperCase();
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return `${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toUpperCase();
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(v);
  if (rgb)
    return [rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  return null;
}

/** "12pt" → 12, "16px" → 12; anything else is none. */
function pointsOf(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(pt|px)?\s*$/i.exec(String(value));
  if (!m) return null;
  const n = Number(m[1]) * (m[2]?.toLowerCase() === "px" ? 0.75 : 1);
  return n >= 1 && n <= 400 ? n : null;
}

/** A link a document may carry out of Spector: web, mail and phone only. */
export function safeLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) return href;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(href)) return `https://${href}`;
  return null;
}

const ALIGNS = new Set<Align>(["left", "center", "right", "justify"]);
const alignOf = (value: unknown): Align | null =>
  ALIGNS.has(value as Align) ? (value as Align) : null;

/** Line spacing as Word's "auto" multiple of 240: the page's 1.5 unless the paragraph sets its own. */
function lineOf(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Math.round(240 * (Number.isFinite(n) && n >= 0.5 && n <= 4 ? n : fallback));
}

interface Context {
  fonts: FontMap;
  styles: DocStyles;
  numbers: Map<DocJSON, Numbered>;
  notes: Map<number, Paragraph[]>;
  noteCount: number;
  imageIds: Set<string>;
  textWidth: number;
  /** A page break before the next block. */
  breakBefore: boolean;
}

function styleLook(ctx: Context, style: Readonly<DocStyle>, id: NamedStyle): Look {
  return {
    font: style.font === null ? ctx.fonts.page : ctx.fonts.named(style.font),
    size: style.size,
    bold: style.bold,
    italic: style.italic,
    underline: false,
    strike: false,
    sup: false,
    sub: false,
    color: hexOf(style.color) ?? (id === "subtitle" ? "666666" : null),
    highlight: null,
    link: null,
  };
}

/** Text's look: its paragraph's, then each mark it carries. Marks this doesn't know are skipped. */
function lookOf(ctx: Context, base: Look, marks: DocJSON["marks"]): Look {
  const look = { ...base };
  for (const mark of marks ?? []) {
    const a = isRecord(mark.attrs) ? mark.attrs : {};
    switch (mark.type) {
      case "bold":
        look.bold = true;
        break;
      case "italic":
        look.italic = true;
        break;
      case "insertion":
      case "deletion":
        look.revision = {
          kind: mark.type === "insertion" ? "insert" : "delete",
          author: typeof a.author === "string" && a.author.trim() ? a.author.trim().slice(0, 80) : "Spector",
          date: typeof a.date === "string" && !Number.isNaN(Date.parse(a.date)) ? new Date(a.date).toISOString() : new Date(0).toISOString(),
        };
        break;
      case "underline":
        look.underline = true;
        break;
      case "strike":
        look.strike = true;
        break;
      case "superscript":
        look.sup = true;
        look.sub = false;
        break;
      case "subscript":
        look.sub = true;
        look.sup = false;
        break;
      case "code":
        look.font = ctx.fonts.named("Courier New");
        look.size = Math.round(look.size * 0.875 * 2) / 2;
        break;
      case "highlight":
        look.highlight = hexOf(a.color) ?? "FFF475";
        break;
      case "link": {
        const href = safeLink(a.href);
        if (href) {
          look.link = href;
          look.underline = true;
          look.color = look.color ?? "1155CC";
        }
        break;
      }
      case "textStyle": {
        const color = hexOf(a.color);
        if (color) look.color = color;
        if (typeof a.fontFamily === "string" && a.fontFamily.trim()) look.font = ctx.fonts.named(a.fontFamily);
        const size = pointsOf(a.fontSize);
        if (size) look.size = size;
        break;
      }
      default:
        break;
    }
  }
  return look;
}

/** The pieces of a run of inline content: text, breaks, chips, pictures, footnotes and page fields. */
function piecesOf(ctx: Context, nodes: readonly DocJSON[] | undefined, base: Look, inNote = false): Piece[] {
  const out: Piece[] = [];
  for (const node of nodes ?? []) {
    const look = lookOf(ctx, base, node.marks);
    switch (node.type) {
      case "text":
        if (typeof node.text === "string" && node.text) {
          // A tab in text is a tab; other control characters are left out.
          const parts = node.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").split("\t");
          parts.forEach((part, i) => {
            if (i > 0) out.push({ kind: "tab", look });
            if (part) out.push({ kind: "text", text: part, look });
          });
        }
        break;
      case "hardBreak":
        out.push({ kind: "break", look });
        break;
      case "mention": {
        const label = node.attrs?.label;
        if (typeof label === "string" && label) out.push({ kind: "text", text: label, look });
        break;
      }
      // An unfilled merge field downloads as its name in brackets, as it reads in the text.
      case MERGE_FIELD: {
        const key = node.attrs?.key;
        if (typeof key === "string" && key) out.push({ kind: "text", text: mergeFieldText(key), look });
        break;
      }
      case "pageNumber":
      case "pageCount":
        out.push({ kind: "field", field: node.type, look });
        break;
      case "image": {
        const id = node.attrs?.imageId;
        if (typeof id !== "string" || !id) break;
        const width = Number(node.attrs?.width);
        const height = Number(node.attrs?.height);
        const px = ctx.textWidth / TWIPS_PER_PX;
        const size =
          width > 0 && height > 0
            ? width > px
              ? { width: px, height: (height * px) / width }
              : { width, height }
            : fitImage({ width: width || 320, height: height || 240 }, { width: px, height: px });
        ctx.imageIds.add(id);
        out.push({
          kind: "image",
          imageId: id,
          alt: typeof node.attrs?.alt === "string" ? node.attrs.alt : "",
          width: Math.max(1, Math.round(size.width)),
          height: Math.max(1, Math.round(size.height)),
          look,
        });
        break;
      }
      case "footnote": {
        if (inNote) break;
        const number = ++ctx.noteCount;
        const noteBase = { ...styleLook(ctx, ctx.styles.normal, "normal"), size: Math.max(6, ctx.styles.normal.size - 2) };
        ctx.notes.set(number, [
          paragraphOf(ctx, {
            pieces: [
              { kind: "footnote", number, look: noteBase },
              ...piecesOf(ctx, node.content, noteBase, true),
            ],
            base: noteBase,
            style: "normal",
            spacing: { before: 0, after: 0, line: 240 },
          }),
        ]);
        out.push({ kind: "footnote", number, look });
        break;
      }
      default: {
        // An inline node this doesn't know: its text, if it has any.
        const label = node.attrs?.label;
        if (typeof node.text === "string" && node.text) out.push({ kind: "text", text: node.text, look });
        else if (typeof label === "string" && label) out.push({ kind: "text", text: label, look });
        else if (node.content) out.push(...piecesOf(ctx, node.content, base, inNote));
      }
    }
  }
  return out;
}

function paragraphOf(
  ctx: Context,
  p: Partial<Paragraph> & { pieces: Piece[]; base: Look; style: NamedStyle },
): Paragraph {
  const breakBefore = ctx.breakBefore;
  ctx.breakBefore = false;
  return {
    kind: "paragraph",
    heading: null,
    align: "left",
    indent: { left: 0, right: 0, firstLine: 0 },
    spacing: { before: 0, after: pt(9), line: 360 },
    numbered: null,
    check: null,
    keepNext: false,
    quote: false,
    rule: false,
    code: false,
    ...p,
    pageBreakBefore: breakBefore || p.pageBreakBefore === true,
  };
}

const STYLE_SPACING: Record<NamedStyle, { before: number; after: number; line: number }> = {
  normal: { before: 0, after: pt(9), line: 360 },
  title: { before: 0, after: pt(6), line: 276 },
  subtitle: { before: 0, after: pt(12), line: 330 },
  heading1: { before: pt(9), after: pt(9), line: 300 },
  heading2: { before: pt(6), after: pt(6), line: 330 },
  heading3: { before: pt(3), after: pt(6), line: 330 },
};

/** A paragraph's own indents, in twips, added to where its list puts it. */
function ownIndent(node: DocJSON, at: number): Paragraph["indent"] {
  const twips = (inches: number) => Math.round(inches * TWIPS_PER_INCH);
  return {
    left: at + twips(indentInches(node.attrs?.indentLeft)),
    right: twips(indentInches(node.attrs?.indentRight)),
    firstLine: twips(indentInches(node.attrs?.indentFirstLine, true)),
  };
}

interface Where {
  /** How far in the blocks are, from the margin, in twips: their lists' indents. */
  indent: number;
  /** The blocks are in a table's cell. */
  inCell: boolean;
}

function textBlock(ctx: Context, node: DocJSON, where: Where): Paragraph {
  const heading = node.type === "heading" ? headingLevelOf(node.attrs?.level) : null;
  const named = node.attrs?.namedStyle;
  const style: NamedStyle = heading
    ? (`heading${heading}` as NamedStyle)
    : named === "title" || named === "subtitle"
      ? named
      : "normal";
  const base = styleLook(ctx, ctx.styles[style], style);
  const spacing = STYLE_SPACING[style];
  return paragraphOf(ctx, {
    style,
    heading,
    base,
    pieces: piecesOf(ctx, node.content, base),
    align: alignOf(node.attrs?.textAlign) ?? "left",
    indent: ownIndent(node, where.indent),
    spacing: { ...spacing, line: lineOf(node.attrs?.lineHeight, spacing.line / 240) },
    keepNext: heading !== null,
    numbered: heading ? (ctx.numbers.get(node) ?? null) : null,
  });
}

function blocksOf(ctx: Context, nodes: readonly DocJSON[] | undefined, where: Where): Block[] {
  const out: Block[] = [];
  for (const node of nodes ?? []) {
    const made = blockOf(ctx, node, where);
    // A table keeps its space after it (the page's 0.75rem) as the space before what follows.
    const first = made[0];
    if (out[out.length - 1]?.kind === "table" && first?.kind === "paragraph")
      first.spacing = { ...first.spacing, before: Math.max(first.spacing.before, pt(9)) };
    out.push(...made);
  }
  return out;
}

function listItems(ctx: Context, list: DocJSON, where: Where, depth: number): Block[] {
  const out: Block[] = [];
  const task = list.type === "taskList";
  const step = task ? CHECK_STEP : LIST_STEP;
  const indent = where.indent + step;
  const items = list.content ?? [];
  items.forEach((item, i) => {
    if (item.type !== "listItem" && item.type !== "taskItem") {
      out.push(...blockOf(ctx, item, where));
      return;
    }
    const inner = { ...where, indent };
    let first = true;
    for (const child of item.content ?? []) {
      if (first && (child.type === "paragraph" || child.type === "heading")) {
        first = false;
        const p = textBlock(ctx, child, inner);
        p.indent = { ...p.indent, firstLine: -step };
        p.spacing = { ...p.spacing, before: 0, after: pt(3) };
        if (task) {
          const checked = item.attrs?.checked === true;
          p.check = checked;
          p.pieces = [{ kind: "check", checked, look: p.base }, ...p.pieces];
          if (checked) p.pieces = p.pieces.map((piece) => ({ ...piece, look: { ...piece.look, strike: true } }));
        } else {
          p.numbered =
            ctx.numbers.get(item) ??
            ({ scheme: "bullet", start: 1, instance: 0, level: Math.min(8, depth), label: bulletLabel(depth) } as Numbered);
        }
        out.push(p);
        continue;
      }
      first = false;
      if (child.type === "bulletList" || child.type === "orderedList" || child.type === "taskList") {
        out.push(...listItems(ctx, child, inner, depth + 1));
        continue;
      }
      const blocks = blockOf(ctx, child, inner);
      for (const b of blocks)
        if (b.kind === "paragraph") b.spacing = { ...b.spacing, before: 0, after: pt(3) };
      out.push(...blocks);
    }
    // An item with no paragraph of its own still has its number.
    if (first) {
      const base = styleLook(ctx, ctx.styles.normal, "normal");
      out.push(
        paragraphOf(ctx, {
          style: "normal",
          base,
          pieces: task ? [{ kind: "check", checked: item.attrs?.checked === true, look: base }] : [],
          indent: { left: indent, right: 0, firstLine: -step },
          spacing: { before: 0, after: pt(3), line: 360 },
          numbered: task ? null : (ctx.numbers.get(item) ?? null),
          check: task ? item.attrs?.checked === true : null,
        }),
      );
    }
    // The list's own space after it, on its last item at the top level.
    if (depth === 0 && i === items.length - 1) {
      const last = out[out.length - 1];
      if (last?.kind === "paragraph") last.spacing = { ...last.spacing, after: pt(9) };
    }
  });
  return out;
}

const BULLETS = ["•", "◦", "▪"];
export const bulletLabel = (level: number) => BULLETS[level % BULLETS.length]!;

function tableOf(ctx: Context, node: DocJSON, where: Where): Table | null {
  const rows = (node.content ?? []).filter((r) => r.type === "tableRow");
  if (rows.length === 0) return null;
  const breakBefore = ctx.breakBefore;
  ctx.breakBefore = false;
  const width = Math.max(TWIPS_PER_INCH / 2, ctx.textWidth - where.indent);
  // The columns: as many as the widest row spans, each as wide as its first cell says, scaled to the text's width
  // (the page draws a table the width of its text, its columns in proportion).
  const count = Math.max(
    1,
    ...rows.map((r) =>
      (r.content ?? []).reduce((n, c) => n + Math.max(1, Number(c.attrs?.colspan) || 1), 0),
    ),
  );
  const widths: (number | null)[] = Array.from({ length: count }, () => null);
  for (const row of rows) {
    let col = 0;
    for (const cell of row.content ?? []) {
      const span = Math.max(1, Number(cell.attrs?.colspan) || 1);
      const colwidth = Array.isArray(cell.attrs?.colwidth) ? (cell.attrs.colwidth as unknown[]) : [];
      for (let k = 0; k < span && col + k < count; k++) {
        const w = Number(colwidth[k]);
        if (widths[col + k] === null && Number.isFinite(w) && w > 0) widths[col + k] = w;
      }
      col += span;
    }
  }
  const known = widths.filter((w): w is number => w !== null);
  const fill = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const raw = widths.map((w) => w ?? fill);
  const total = raw.reduce((a, b) => a + b, 0);
  const columns = raw.map((w) => Math.max(200, Math.floor((w / total) * width)));
  const inCell: Where = { indent: 0, inCell: true };
  return {
    kind: "table",
    columns,
    indent: where.indent,
    pageBreakBefore: breakBefore,
    rows: rows.map((row) => {
      let col = 0;
      const cells = (row.content ?? []).map((cell): Cell => {
        const header = cell.type === "tableHeader";
        const span = Math.max(1, Math.round(Number(cell.attrs?.colspan) || 1));
        const saved = ctx.textWidth;
        // A picture in a cell fits the cell, less its padding.
        ctx.textWidth = Math.max(
          TWIPS_PER_INCH / 4,
          columns.slice(col, col + span).reduce((a, b) => a + b, 0) - 2 * CELL_PADDING_X,
        );
        col += span;
        const blocks = blocksOf(ctx, cell.content, inCell);
        ctx.textWidth = saved;
        if (header)
          for (const b of blocks)
            if (b.kind === "paragraph")
              b.pieces = b.pieces.map((piece) => ({ ...piece, look: { ...piece.look, bold: true } }));
        const align = alignOf(cell.attrs?.align);
        if (align) for (const b of blocks) if (b.kind === "paragraph" && b.align === "left") b.align = align;
        for (const b of blocks)
          if (b.kind === "paragraph") b.spacing = { ...b.spacing, after: b === blocks[blocks.length - 1] ? 0 : b.spacing.after };
        return {
          blocks,
          colspan: Math.max(1, Math.round(Number(cell.attrs?.colspan) || 1)),
          rowspan: Math.max(1, Math.round(Number(cell.attrs?.rowspan) || 1)),
          header,
          align,
        };
      });
      return { cells, header: cells.length > 0 && cells.every((c) => c.header) };
    }),
  };
}

function blockOf(ctx: Context, node: DocJSON, where: Where): Block[] {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return [textBlock(ctx, node, where)];
    case "bulletList":
    case "orderedList":
    case "taskList":
      return listItems(ctx, node, where, 0);
    case "blockquote": {
      const blocks = blocksOf(ctx, node.content, { ...where, indent: where.indent + 240 });
      for (const b of blocks) if (b.kind === "paragraph") b.quote = true;
      return blocks;
    }
    case "codeBlock": {
      const base = { ...styleLook(ctx, ctx.styles.normal, "normal") };
      base.font = ctx.fonts.named("Courier New");
      base.size = Math.max(6, Math.round(base.size * 0.85 * 2) / 2);
      const text = (node.content ?? []).map((n) => n.text ?? "").join("");
      const pieces: Piece[] = [];
      text.split("\n").forEach((line, i) => {
        if (i > 0) pieces.push({ kind: "break", look: base });
        if (line) pieces.push({ kind: "text", text: line.replace(/\t/g, "    "), look: base });
      });
      return [
        paragraphOf(ctx, {
          style: "normal",
          base,
          pieces,
          code: true,
          indent: { left: where.indent, right: 0, firstLine: 0 },
          spacing: { before: 0, after: pt(9), line: 240 },
        }),
      ];
    }
    case "horizontalRule": {
      const base = styleLook(ctx, ctx.styles.normal, "normal");
      return [
        paragraphOf(ctx, {
          style: "normal",
          base,
          pieces: [],
          rule: true,
          indent: { left: where.indent, right: 0, firstLine: 0 },
          spacing: { before: pt(9), after: pt(18), line: 240 },
        }),
      ];
    }
    case "pageBreak":
      if (!where.inCell) ctx.breakBefore = true;
      return [];
    case "table": {
      const t = tableOf(ctx, node, where);
      return t ? [t] : [];
    }
    case "tableOfContents": {
      const breakBefore = ctx.breakBefore;
      ctx.breakBefore = false;
      return [{ kind: "contents", pageNumbers: node.attrs?.style !== "links", pageBreakBefore: breakBefore }];
    }
    default:
      // A block this doesn't know: what's in it, or its text.
      if (node.content?.length) {
        const textOnly = node.content.every((c) => c.type === "text" || c.type === "hardBreak");
        return textOnly
          ? [textBlock(ctx, { type: "paragraph", content: node.content }, where)]
          : blocksOf(ctx, node.content, where);
      }
      return [];
  }
}

/**
 * Which list each numbered item is in, the way Word counts: a list that starts on its own (or restarts) is a new
 * instance; one that continues the last of its scheme is the same instance; nested lists are deeper levels of their
 * item's; with heading numbering on, the headings and the lists in their scheme under them are one instance, the
 * lists a level deeper than their heading. A table's cells number on their own. Levels and labels are the editor's
 * own (numberDocument).
 */
function numbersOf(content: DocJSON): Map<DocJSON, Numbered> {
  const labels = new Map(numberDocument(content).map((b) => [b.at, b]));
  const out = new Map<DocJSON, Numbered>();
  const headingScheme = parseScheme(content.attrs?.headingNumbering);
  let next = 1;
  const headings = headingScheme ? next++ : 0;
  let section = false;
  let last = new Map<NumberingScheme, { instance: number; start: number }>();

  const put = (node: DocJSON, scheme: NumberingScheme, instance: number, start: number) => {
    const known = labels.get(node);
    if (!known) return;
    out.set(node, { scheme, start, instance, level: known.level - 1, label: known.label });
  };

  const items = (list: DocJSON, scheme: NumberingScheme, instance: number, start: number) => {
    for (const item of list.content ?? []) {
      if (item.type !== "listItem") {
        visit(item);
        continue;
      }
      put(item, scheme, instance, start);
      for (const child of item.content ?? [])
        if (child.type === "orderedList") items(child, scheme, instance, start);
        else visit(child);
    }
  };

  const visit = (node: DocJSON): void => {
    if (node.type === "tableCell" || node.type === "tableHeader") {
      const outside = { section, last };
      section = false;
      last = new Map();
      for (const child of node.content ?? []) visit(child);
      ({ section, last } = outside);
      return;
    }
    if (node.type === "heading") {
      if (!headingScheme || !labels.has(node)) return;
      put(node, headingScheme, headings, 1);
      section = true;
      return;
    }
    if (node.type === "paragraph" || node.type === "codeBlock") return;
    if (node.type === "orderedList") {
      const scheme = parseScheme(node.attrs?.scheme) ?? "decimal";
      const start = parseStart(node.attrs?.start);
      if (section && scheme === headingScheme) return items(node, scheme, headings, 1);
      const before = start === null && node.attrs?.continues === true ? last.get(scheme) : undefined;
      const list = before ?? { instance: next++, start: start ?? 1 };
      items(node, scheme, list.instance, list.start);
      last.set(scheme, list);
      return;
    }
    for (const child of node.content ?? []) visit(child);
  };
  for (const child of content.content ?? []) visit(child);
  return out;
}

function headerOf(ctx: Context, content: DocJSON | null): HeaderParagraph[] | null {
  if (!content) return null;
  const base = styleLook(ctx, ctx.styles.normal, "normal");
  return (content.content ?? []).map((p) => ({
    align: alignOf(p.attrs?.textAlign) ?? "left",
    pieces: piecesOf(ctx, p.content, base, true),
  }));
}

function headingsOf(blocks: readonly Block[]): ExportModel["headings"] {
  const out: ExportModel["headings"] = [];
  for (const b of blocks)
    if (b.kind === "paragraph" && b.heading) {
      const text = b.pieces
        .map((p) => (p.kind === "text" ? p.text : p.kind === "tab" || p.kind === "break" ? " " : ""))
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      out.push({ level: b.heading, text, label: b.numbered?.label ?? null });
    }
  return out;
}

/** A saved document, as Word and PDF write it. `content` has had its suggestions rejected. */
export function exportModel(input: {
  title: string;
  content: DocJSON;
  pageSetup: PageSetup;
  fonts?: FontMap;
}): ExportModel {
  const { content, pageSetup } = input;
  const fonts = input.fonts ?? WORD_FONTS;
  const styles = parseStyles(content.attrs?.styles);
  const twips = (inches: number) => Math.round(inches * TWIPS_PER_INCH);
  const ctx: Context = {
    fonts,
    styles,
    numbers: numbersOf(content),
    notes: new Map(),
    noteCount: 0,
    imageIds: new Set(),
    // Pageless documents go out on their paper, as Google Docs' do.
    textWidth: twips(textWidthInches({ ...pageSetup, pageless: false })),
    breakBefore: false,
  };
  const blocks = blocksOf(ctx, content.content, { indent: 0, inCell: false });
  const set = headerFooterSetOf(content.attrs);
  const paper = pageInches(pageSetup);
  return {
    title: input.title,
    language: (documentLanguage(content)?.id as LanguageId | undefined) ?? null,
    page: {
      width: twips(paper.width),
      height: twips(paper.height),
      landscape: pageSetup.orientation === "landscape",
      margins: {
        top: twips(pageSetup.margins.top),
        right: twips(pageSetup.margins.right),
        bottom: twips(pageSetup.margins.bottom),
        left: twips(pageSetup.margins.left),
      },
    },
    styles,
    normal: styleLook(ctx, styles.normal, "normal"),
    styleLooks: Object.fromEntries(
      STYLE_IDS.map((id) => [id, styleLook(ctx, styles[id], id)]),
    ) as Record<NamedStyle, Look>,
    blocks,
    footnotes: ctx.notes,
    headers: {
      header: headerOf(ctx, set.header),
      footer: headerOf(ctx, set.footer),
      firstHeader: headerOf(ctx, set.firstHeader),
      firstFooter: headerOf(ctx, set.firstFooter),
      differentFirstPage: set.differentFirstPage,
    },
    headings: headingsOf(blocks),
    headingScheme: parseScheme(content.attrs?.headingNumbering),
    imageIds: [...ctx.imageIds],
  };
}
