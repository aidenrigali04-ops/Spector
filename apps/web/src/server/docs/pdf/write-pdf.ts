import type { LeftOut } from "@spector/core/docs";
import { layoutDocument, type BlockLayout, type DocumentLayout, type LineLayout } from "docx/layout";
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFHexString,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import {
  CELL_PADDING_X,
  CELL_PADDING_Y,
  TWIPS_PER_PX,
  WORD_FONTS,
  type Block,
  type ExportModel,
  type FontMap,
  type HeaderParagraph,
  type Look,
  type Paragraph,
  type Piece,
  type Table,
} from "../word/model";
import { bodyOf, wordDocument, type Drawable, type ImageSource } from "../word/write-docx";

/*
 * A document as a PDF (Slice 7), with no browser on the server. Its pages are laid out as Word lays out the Word
 * file Download gives (`docx/layout`, which follows Word's line breaking, spacing, widow and orphan control, keep
 * with next, table rows and repeated header rows, footnotes at the foot of their page, headers, footers and page
 * numbering), then drawn here with pdf-lib: each line's text where the layout put it, run by run in its look, list
 * numbers, checklists' boxes, tables' cells and borders, pictures, footnotes under their rule, headers and footers
 * with their page numbers, and a table of contents with the page each heading is on, its entries linked to them.
 *
 * The PDF is drawn in the PDF standard fonts, which every reader has: Times for serif text (the page's own font
 * included), Helvetica for sans and Courier for monospace, laid out with those same widths, so the text fits its
 * lines. A character those fonts can't draw is drawn as "?", and given back so the person is told (docs/OPEN-ITEMS.md).
 */

/** The PDF's fonts: what the layout measures text in, as the PDF draws it. */
export const PDF_FONTS: FontMap = {
  page: "Times New Roman",
  named: (family) => {
    const name = WORD_FONTS.named(family).toLowerCase();
    if (/courier|mono|consolas|menlo/.test(name)) return "Courier New";
    if (/arial|helvetica|verdana|calibri|sans|segoe|roboto|instrument|tahoma|trebuchet/.test(name))
      return "Arial";
    return "Times New Roman";
  },
};

/** A PDF that couldn't be made: the layout stopped at something it can't lay out. */
export class PdfLayoutError extends Error {}

type Family = "times" | "helvetica" | "courier";

/** Each family's ascent and descent, as a share of the size: Times New Roman's, Arial's and Courier New's. */
const METRICS: Record<Family, { ascent: number; descent: number }> = {
  times: { ascent: 0.891, descent: 0.216 },
  helvetica: { ascent: 0.905, descent: 0.212 },
  courier: { ascent: 0.833, descent: 0.3 },
};

const PX = 0.75; // points per pixel
const pxOfPt = (points: number) => (points * 4) / 3;
const ptOfPx = (px: number) => px * PX;

interface Fonts {
  get(look: Look): PDFFont;
  family(look: Look): Family;
  encodable: Set<number>;
  /** The characters drawn as "?" so far. */
  missing: Set<string>;
}

async function fontsFor(doc: PDFDocument): Promise<Fonts> {
  const names: Record<Family, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
    times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
    helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
    courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
  };
  const cache = new Map<string, PDFFont>();
  for (const family of Object.keys(names) as Family[])
    for (let i = 0; i < 4; i++) cache.set(`${family}${i}`, await doc.embedFont(names[family][i]!));
  const family = (look: Look): Family =>
    look.font === "Courier New" ? "courier" : look.font === "Arial" ? "helvetica" : "times";
  return {
    family,
    get: (look) => cache.get(`${family(look)}${(look.bold ? 1 : 0) + (look.italic ? 2 : 0)}`)!,
    encodable: new Set(cache.get("times0")!.getCharacterSet()),
    missing: new Set(),
  };
}

/** Characters with nothing to draw: soft hyphens, joiners, direction marks and the pickers of an emoji's look. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff]/;

/** Text the standard fonts can draw: what they can't is a near character, or "?". */
function drawable(text: string, fonts: Fonts): string {
  let out = "";
  // A letter typed as itself and its accent apart is drawn as the one letter the fonts have.
  for (const ch of text.normalize("NFC")) {
    const cp = ch.codePointAt(0)!;
    if (fonts.encodable.has(cp)) out += ch;
    else if (cp === 0x2011 || cp === 0x2212 || cp === 0x2010) out += "-";
    else if (cp >= 0x2000 && cp <= 0x200a) out += " ";
    else if (INVISIBLE.test(ch)) continue;
    else {
      fonts.missing.add(ch);
      out += "?";
    }
  }
  return out;
}

function hex(color: string | null, fallback = "000000") {
  const c = color ?? fallback;
  return rgb(parseInt(c.slice(0, 2), 16) / 255, parseInt(c.slice(2, 4), 16) / 255, parseInt(c.slice(4, 6), 16) / 255);
}

/** A piece's size as drawn, with superscript and subscript smaller. */
const drawnSize = (look: Look) => (look.sup || look.sub ? look.size * 0.65 : look.size);

interface Painter {
  doc: PDFDocument;
  page: PDFPage;
  heightPx: number;
  fonts: Fonts;
  images: Map<string, PDFImage | null>;
  links: { rect: [number, number, number, number]; uri?: string; dest?: { page: number; y: number } }[];
}

function textWidthPx(text: string, look: Look, fonts: Fonts): number {
  if (!text) return 0;
  return pxOfPt(fonts.get(look).widthOfTextAtSize(drawable(text, fonts), drawnSize(look)));
}

/** Draws a run of text with its baseline at `baseline`, from `x`; its width in pixels. */
function drawRun(p: Painter, text: string, look: Look, x: number, baseline: number, spaceExtra = 0): number {
  const shown = drawable(text, p.fonts);
  if (!shown) return 0;
  const font = p.fonts.get(look);
  const size = drawnSize(look);
  const shift = look.sup ? -pxOfPt(look.size) * 0.33 : look.sub ? pxOfPt(look.size) * 0.14 : 0;
  const y = baseline + shift;
  const m = METRICS[p.fonts.family(look)];
  let width = pxOfPt(font.widthOfTextAtSize(shown, size));
  const spaces = spaceExtra ? (shown.match(/ /g)?.length ?? 0) : 0;
  width += spaces * spaceExtra;
  if (look.highlight)
    p.page.drawRectangle({
      x: ptOfPx(x),
      y: ptOfPx(p.heightPx - (y + pxOfPt(size) * m.descent)),
      width: ptOfPx(width),
      height: ptOfPx(pxOfPt(size) * (m.ascent + m.descent)),
      color: hex(look.highlight),
    });
  const color = hex(look.color);
  if (spaces) {
    // Justified: each word on its own, the space after it wider.
    let at = x;
    for (const word of shown.split(/( )/)) {
      if (word === " ") {
        at += pxOfPt(font.widthOfTextAtSize(" ", size)) + spaceExtra;
        continue;
      }
      if (word) {
        p.page.drawText(word, { x: ptOfPx(at), y: ptOfPx(p.heightPx - y), size, font, color });
        at += pxOfPt(font.widthOfTextAtSize(word, size));
      }
    }
  } else p.page.drawText(shown, { x: ptOfPx(x), y: ptOfPx(p.heightPx - y), size, font, color });
  const thickness = Math.max(0.5, look.size * 0.05);
  if (look.underline) {
    const uy = p.heightPx - (y + pxOfPt(size) * 0.12);
    p.page.drawLine({ start: { x: ptOfPx(x), y: ptOfPx(uy) }, end: { x: ptOfPx(x + width), y: ptOfPx(uy) }, thickness, color });
  }
  if (look.strike) {
    const sy = p.heightPx - (y - pxOfPt(size) * 0.28);
    p.page.drawLine({ start: { x: ptOfPx(x), y: ptOfPx(sy) }, end: { x: ptOfPx(x + width), y: ptOfPx(sy) }, thickness, color });
  }
  if (look.link) {
    const top = y - pxOfPt(size) * m.ascent;
    const bottom = y + pxOfPt(size) * m.descent;
    p.links.push({
      rect: [ptOfPx(x), ptOfPx(p.heightPx - bottom), ptOfPx(x + width), ptOfPx(p.heightPx - top)],
      uri: look.link,
    });
  }
  return width;
}

function drawCheck(p: Painter, checked: boolean, look: Look, x: number, baseline: number) {
  const side = pxOfPt(look.size) * 0.7;
  const top = baseline - side;
  p.page.drawRectangle({
    x: ptOfPx(x + 2),
    y: ptOfPx(p.heightPx - (top + side)),
    width: ptOfPx(side),
    height: ptOfPx(side),
    borderColor: rgb(0.37, 0.39, 0.41),
    borderWidth: 0.75,
    color: checked ? rgb(0.1, 0.45, 0.91) : undefined,
  });
  if (checked) {
    const a = { x: ptOfPx(x + 2 + side * 0.22), y: ptOfPx(p.heightPx - (top + side * 0.52)) };
    const b = { x: ptOfPx(x + 2 + side * 0.42), y: ptOfPx(p.heightPx - (top + side * 0.75)) };
    const c = { x: ptOfPx(x + 2 + side * 0.8), y: ptOfPx(p.heightPx - (top + side * 0.25)) };
    p.page.drawLine({ start: a, end: b, thickness: 1.2, color: rgb(1, 1, 1) });
    p.page.drawLine({ start: b, end: c, thickness: 1.2, color: rgb(1, 1, 1) });
  }
}

/** A list's label: text, or the bullet's shape where the standard fonts have none. */
function drawLabel(p: Painter, label: string, look: Look, x: number, baseline: number): number {
  const size = pxOfPt(look.size);
  if (label === "◦" || label === "▪") {
    const r = size * 0.16;
    const cx = x + r + 1;
    const cy = baseline - size * 0.3;
    if (label === "◦")
      p.page.drawEllipse({
        x: ptOfPx(cx),
        y: ptOfPx(p.heightPx - cy),
        xScale: ptOfPx(r),
        yScale: ptOfPx(r),
        borderColor: hex(look.color),
        borderWidth: 0.6,
      });
    else
      p.page.drawRectangle({
        x: ptOfPx(cx - r),
        y: ptOfPx(p.heightPx - cy - r),
        width: ptOfPx(2 * r),
        height: ptOfPx(2 * r),
        color: hex(look.color),
      });
    return 2 * r + 2;
  }
  return drawRun(p, label, { ...look, underline: false, strike: false, link: null, highlight: null }, x, baseline);
}

/* ───────────────────────────── a paragraph's text, mapped onto its lines ───────────────────────────── */

interface Seg {
  start: number;
  end: number;
  piece: Piece;
  text: string;
}

/** What a paragraph's pieces add to its text, as the layout counts it: a picture and a break add nothing. */
function pieceText(piece: Piece): string {
  switch (piece.kind) {
    case "text":
      return piece.text;
    case "tab":
    case "check":
      return "\t";
    case "footnote":
      return String(piece.number);
    default:
      return "";
  }
}

function segmentsOf(pieces: readonly Piece[]): { segs: Seg[]; length: number } {
  const segs: Seg[] = [];
  let at = 0;
  for (const piece of pieces) {
    const text = pieceText(piece);
    segs.push({ start: at, end: at + text.length, piece, text });
    at += text.length;
  }
  return { segs, length: at };
}

const DEFAULT_TAB = 48;

/** Draws one line of a paragraph: `from` is where its text starts in the paragraph's. */
function drawLine(
  p: Painter,
  para: { pieces: readonly Piece[]; align: Paragraph["align"]; base: Look },
  segs: Seg[],
  total: number,
  line: LineLayout,
  from: number,
  text: string,
  options: { label?: string; hangTo?: number; marginLeft: number; last: boolean },
) {
  const to = from + text.length;
  // The pieces on this line: text cut to it, and the pictures and breaks at its places.
  const items: { piece: Piece; text: string }[] = [];
  for (const s of segs) {
    if (s.start === s.end) {
      const onLine = s.start > from && s.start < to;
      const atStart = s.start === from;
      const atEnd = s.start === to && (to === total || options.last);
      if (onLine || atStart || atEnd) items.push({ piece: s.piece, text: "" });
      continue;
    }
    if (s.end <= from || s.start >= to) continue;
    items.push({ piece: s.piece, text: s.text.slice(Math.max(0, from - s.start), Math.min(s.text.length, to - s.start)) });
  }
  const looks = items.length ? items.map((i) => i.piece.look) : [para.base];
  let ascent = 0;
  for (const look of looks) ascent = Math.max(ascent, pxOfPt(look.size) * METRICS[p.fonts.family(look)].ascent);
  for (const i of items) if (i.piece.kind === "image") ascent = Math.max(ascent, i.piece.height);
  const baseline = line.y + ascent;

  const trailing = text.length - text.replace(/ +$/, "").length;
  let x = line.x;
  let spaceExtra = 0;
  const free = line.width - line.textWidth;
  const endsInBreak = items.some((i) => i.piece.kind === "break");
  if (para.align === "center") x += free / 2;
  else if (para.align === "right") x += free;
  else if (para.align === "justify" && !options.last && !endsInBreak && !text.includes("\t")) {
    const spaces = (text.slice(0, text.length - trailing).match(/ /g) ?? []).length;
    if (spaces > 0 && free > 0) spaceExtra = free / spaces;
  }
  if (options.label !== undefined) {
    const w = drawLabel(p, options.label, para.base, x, baseline);
    const hang = options.hangTo ?? x;
    x = x + w < hang - 0.5 ? hang : options.marginLeft + Math.ceil((x + w - options.marginLeft + 1) / DEFAULT_TAB) * DEFAULT_TAB;
  }
  let used = 0;
  for (const item of items) {
    const piece = item.piece;
    if (piece.kind === "image") {
      const image = p.images.get(piece.imageId);
      if (image)
        p.page.drawImage(image, {
          x: ptOfPx(x),
          y: ptOfPx(p.heightPx - baseline),
          width: ptOfPx(piece.width),
          height: ptOfPx(piece.height),
        });
      else
        p.page.drawRectangle({
          x: ptOfPx(x),
          y: ptOfPx(p.heightPx - baseline),
          width: ptOfPx(piece.width),
          height: ptOfPx(piece.height),
          borderColor: rgb(0.8, 0.8, 0.8),
          borderWidth: 0.5,
        });
      x += piece.width;
      continue;
    }
    if (piece.kind === "break" || !item.text) continue;
    if (piece.kind === "tab" || piece.kind === "check") {
      if (piece.kind === "check") drawCheck(p, piece.checked, piece.look, x, baseline);
      const hang = options.hangTo;
      x = hang !== undefined && x < hang - 0.5 && piece.kind === "check"
        ? hang
        : options.marginLeft + Math.ceil((x - options.marginLeft + 1) / DEFAULT_TAB) * DEFAULT_TAB;
      continue;
    }
    let shown = item.text;
    // The spaces where the line wraps aren't drawn.
    if (used + shown.length > text.length - trailing) shown = shown.replace(/ +$/, "");
    used += item.text.length;
    if (piece.kind === "footnote") x += drawRun(p, shown, { ...piece.look, sup: true, sub: false, link: null }, x, baseline);
    else x += drawRun(p, shown, piece.look, x, baseline, spaceExtra);
  }
}

/** Where each of the layout's paragraphs has got to, across pages: how much of its text is drawn. */
type Progress = Map<string, number>;

function drawParagraph(
  p: Painter,
  key: string,
  para: Paragraph,
  lines: readonly LineLayout[],
  progress: Progress,
  marginLeft: number,
) {
  const { segs, length } = segmentsOf(para.pieces);
  let from = progress.get(key) ?? 0;
  const numbered = para.numbered !== null;
  lines.forEach((line, i) => {
    let text = line.text;
    let label: string | undefined;
    let hangTo: number | undefined;
    if (numbered && from === 0 && i === 0 && !progress.has(key)) {
      const tab = text.indexOf("\t");
      label = tab >= 0 ? text.slice(0, tab) : "";
      text = tab >= 0 ? text.slice(tab + 1) : text;
      hangTo = line.x - para.indent.firstLine / TWIPS_PER_PX;
    } else if (para.check !== null && from === 0) hangTo = line.x - para.indent.firstLine / TWIPS_PER_PX;
    const last = from + text.length >= length;
    drawLine(p, para, segs, length, line, from, text, { label, hangTo, marginLeft, last });
    from += text.length;
    progress.set(key, from);
  });
}

/* ───────────────────────────── text the layout doesn't place: headers, footers, cells ───────────────────────────── */

interface Laid {
  items: { piece: Piece; text: string }[];
  width: number;
  ascent: number;
  height: number;
}

/** Breaks pieces into lines `width` wide, as a browser wraps words. `lineFactor` is the paragraph's line spacing. */
function wrap(pieces: readonly Piece[], width: number, fonts: Fonts, base: Look, lineFactor: number, start = 0): Laid[] {
  const lines: Laid[] = [];
  let current: Laid = { items: [], width: start, ascent: 0, height: 0 };
  const finish = () => {
    const looks = current.items.length ? current.items.map((i) => i.piece.look) : [base];
    let ascent = 0;
    let tallest = 0;
    for (const look of looks) {
      const m = METRICS[fonts.family(look)];
      ascent = Math.max(ascent, pxOfPt(look.size) * m.ascent);
      tallest = Math.max(tallest, pxOfPt(look.size) * 1.15 * lineFactor);
    }
    for (const i of current.items) if (i.piece.kind === "image") {
      ascent = Math.max(ascent, i.piece.height);
      tallest = Math.max(tallest, i.piece.height + pxOfPt(base.size) * 0.3);
    }
    current.ascent = ascent;
    current.height = tallest;
    lines.push(current);
    current = { items: [], width: 0, ascent: 0, height: 0 };
  };
  for (const piece of pieces) {
    if (piece.kind === "break") {
      finish();
      continue;
    }
    if (piece.kind === "image") {
      if (current.width + piece.width > width && current.items.length) finish();
      current.items.push({ piece, text: "" });
      current.width += piece.width;
      continue;
    }
    const text = piece.kind === "text" ? piece.text : pieceText(piece);
    if (piece.kind === "tab" || piece.kind === "check") {
      current.items.push({ piece, text: "\t" });
      current.width = Math.ceil((current.width + 1) / DEFAULT_TAB) * DEFAULT_TAB;
      continue;
    }
    for (const word of text.split(/(?<= )/)) {
      const w = textWidthPx(word, piece.kind === "footnote" ? { ...piece.look, sup: true } : piece.look, fonts);
      const bare = textWidthPx(word.replace(/ +$/, ""), piece.look, fonts);
      if (current.width + bare > width && current.items.length) finish();
      current.items.push({ piece, text: word });
      current.width += w;
    }
  }
  finish();
  return lines;
}

function drawLaid(p: Painter, line: Laid, x: number, top: number, align: Paragraph["align"], width: number, pages?: { page: string; count: string }) {
  const free = Math.max(0, width - line.width);
  let at = align === "center" ? x + free / 2 : align === "right" ? x + free : x;
  const baseline = top + line.ascent;
  for (const { piece, text } of line.items) {
    if (piece.kind === "image") {
      const image = p.images.get(piece.imageId);
      if (image)
        p.page.drawImage(image, { x: ptOfPx(at), y: ptOfPx(p.heightPx - baseline), width: ptOfPx(piece.width), height: ptOfPx(piece.height) });
      at += piece.width;
    } else if (piece.kind === "field" && pages)
      at += drawRun(p, piece.field === "pageNumber" ? pages.page : pages.count, piece.look, at, baseline);
    else if (piece.kind === "check") {
      drawCheck(p, piece.checked, piece.look, at, baseline);
      at = x + Math.ceil((at - x + 1) / DEFAULT_TAB) * DEFAULT_TAB;
    } else if (piece.kind === "tab") at = x + Math.ceil((at - x + 1) / DEFAULT_TAB) * DEFAULT_TAB;
    else if (piece.kind === "footnote") at += drawRun(p, text, { ...piece.look, sup: true, link: null }, at, baseline);
    else if (text) at += drawRun(p, text, piece.look, at, baseline);
  }
}

/** A header's or footer's paragraphs, with its page fields as this page's numbers. */
function laidHeader(paragraphs: HeaderParagraph[], width: number, fonts: Fonts, base: Look, pages: { page: string; count: string }) {
  return paragraphs.map((para) => {
    const pieces = para.pieces.map((piece): Piece =>
      piece.kind === "field"
        ? { kind: "text", text: piece.field === "pageNumber" ? pages.page : pages.count, look: piece.look }
        : piece,
    );
    return { align: para.align, lines: wrap(pieces, width, fonts, base, 1.5) };
  });
}

/** A cell's blocks laid out in its width: each paragraph's lines (with its number), top to bottom. */
function drawCellBlocks(p: Painter, blocks: readonly Block[], x: number, top: number, width: number, bottom: number) {
  let y = top;
  for (const block of blocks) {
    if (block.kind !== "paragraph") continue;
    y += block.spacing.before / TWIPS_PER_PX;
    const left = Math.max(0, block.indent.left / TWIPS_PER_PX);
    const first = block.indent.firstLine / TWIPS_PER_PX;
    const right = block.indent.right / TWIPS_PER_PX;
    const lines = wrap(block.pieces, width - left - right, p.fonts, block.base, block.spacing.line / 240);
    lines.forEach((line, i) => {
      if (y + line.height > bottom + 1) return;
      if (i === 0 && block.numbered) drawLabel(p, block.numbered.label, block.base, x + left + first, y + line.ascent);
      drawLaid(p, line, x + left + (i === 0 && !block.numbered && !block.check ? Math.max(0, first) : 0), y, block.align, width - left - right);
      y += line.height;
    });
    y += block.spacing.after / TWIPS_PER_PX;
  }
}

interface GridCell {
  cell: Table["rows"][number]["cells"][number];
  col: number;
  span: number;
}

/** Which grid columns each row's cells start in, cells merged down from above skipped. */
function gridOf(t: Table): GridCell[][] {
  const taken: Set<number>[] = t.rows.map(() => new Set());
  return t.rows.map((row, r) => {
    let col = 0;
    return row.cells.map((cell) => {
      while (taken[r]!.has(col)) col++;
      const span = Math.min(cell.colspan, Math.max(1, t.columns.length - col));
      for (let down = 1; down < cell.rowspan && r + down < t.rows.length; down++)
        for (let k = 0; k < span; k++) taken[r + down]!.add(col + k);
      const at = { cell, col, span };
      col += span;
      return at;
    });
  });
}

const BORDER = rgb(0.5, 0.53, 0.55);

function drawTable(p: Painter, t: Table, layout: Extract<BlockLayout, { type: "table" }>, marginLeft: number) {
  const grid = gridOf(t);
  const widths = t.columns.map((w) => w / TWIPS_PER_PX);
  const lefts = widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b, 0));
  const x0 = marginLeft + t.indent / TWIPS_PER_PX;
  layout.rows.forEach((row, k) => {
    const cells = grid[row.index] ?? [];
    for (const { cell, col, span } of cells) {
      // A merged cell runs down the rows after it that are on this page.
      let height = row.height;
      for (let down = 1; down < cell.rowspan; down++) {
        const next = layout.rows[k + down];
        if (!next || next.index !== row.index + down) break;
        height += next.height;
      }
      const x = x0 + lefts[col]!;
      const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
      if (cell.header)
        p.page.drawRectangle({ x: ptOfPx(x), y: ptOfPx(p.heightPx - row.y - height), width: ptOfPx(w), height: ptOfPx(height), color: rgb(0.945, 0.953, 0.957) });
      p.page.drawRectangle({
        x: ptOfPx(x),
        y: ptOfPx(p.heightPx - row.y - height),
        width: ptOfPx(w),
        height: ptOfPx(height),
        borderColor: BORDER,
        borderWidth: 0.5,
      });
      drawCellBlocks(
        p,
        cell.blocks,
        x + CELL_PADDING_X / TWIPS_PER_PX,
        row.y + CELL_PADDING_Y / TWIPS_PER_PX,
        w - (2 * CELL_PADDING_X) / TWIPS_PER_PX,
        row.y + height,
      );
    }
  });
}

/* ───────────────────────────── a table of contents' entries ───────────────────────────── */

function drawEntry(
  p: Painter,
  d: Extract<Drawable, { kind: "entry" }>,
  lines: readonly LineLayout[],
  model: ExportModel,
  right: number,
  dest: { page: number; y: number } | undefined,
) {
  const look: Look = d.pageNumbers ? { ...model.normal } : { ...model.normal, color: "1155CC", underline: true };
  for (const line of lines) {
    const baseline = line.y + pxOfPt(look.size) * METRICS[p.fonts.family(look)].ascent;
    const tab = line.text.indexOf("\t");
    const text = tab >= 0 ? line.text.slice(0, tab) : line.text.replace(/ +$/, "");
    const w = drawRun(p, text, look, line.x, baseline);
    if (dest) p.links.push({ rect: [ptOfPx(line.x), ptOfPx(p.heightPx - line.y - line.height), ptOfPx(line.x + w), ptOfPx(p.heightPx - line.y)], dest });
    if (tab >= 0 && d.pageNumbers) {
      const number = line.text.slice(tab + 1).trim();
      const nw = textWidthPx(number, look, p.fonts);
      drawRun(p, number, look, right - nw, baseline);
      const dot = textWidthPx(". ", look, p.fonts);
      for (let x = line.x + w + 6; x + dot < right - nw - 4; x += dot) drawRun(p, ".", look, x, baseline);
    }
  }
}

/* ───────────────────────────── the pages ───────────────────────────── */

async function embedImages(doc: PDFDocument, model: ExportModel, images: ImageSource) {
  const out = new Map<string, PDFImage | null>();
  for (const id of model.imageIds) {
    const image = images(id);
    try {
      out.set(id, image?.type === "png" ? await doc.embedPng(image.data) : image?.type === "jpg" ? await doc.embedJpg(image.data) : null);
    } catch {
      out.set(id, null);
    }
  }
  return out;
}

function laidOut(model: ExportModel, images: ImageSource, pages: readonly (string | null)[]) {
  const { children, drawables } = bodyOf(model, images, "layout", pages);
  const layout = layoutDocument(wordDocument(model, images, { mode: "layout", body: children }), { guess: true });
  return { layout, drawables };
}

/** Where each heading is: its page (from 0), and how far down it. */
function headingPlaces(layout: DocumentLayout, drawables: readonly Drawable[]) {
  const places: { page: number; y: number; number: string }[] = [];
  const seen = new Set<number>();
  layout.pages.forEach((page, i) => {
    for (const block of page.body) {
      const d = drawables[block.index];
      if (block.type !== "paragraph" || d?.kind !== "paragraph" || !d.p.heading || seen.has(block.index)) continue;
      seen.add(block.index);
      places.push({ page: i, y: block.lines[0]?.y ?? 0, number: page.pageNumber ?? String(i + 1) });
    }
  });
  return places;
}

/** The PDF's bytes, from a model made with PDF_FONTS. */
/**
 * A link's address as a PDF string. Written in hex, so no character in it can end the string and
 * start PDF syntax of its own; anything but printable ASCII is percent-encoded, as a URI must be.
 */
export function uriString(uri: string): PDFHexString {
  let hex = "";
  const byte = (b: number) => (hex += b.toString(16).padStart(2, "0"));
  for (const b of new TextEncoder().encode(uri)) {
    if (b > 0x20 && b < 0x7f) byte(b);
    else for (const c of `%${b.toString(16).toUpperCase().padStart(2, "0")}`) byte(c.charCodeAt(0));
  }
  return PDFHexString.of(hex);
}

export async function writePdf(model: ExportModel, images: ImageSource): Promise<{ bytes: Uint8Array; leftOut: LeftOut }> {
  const contents = model.blocks.some((b) => b.kind === "contents");
  let { layout, drawables } = laidOut(model, images, model.headings.map(() => "0"));
  if (layout.stoppedAt) throw new PdfLayoutError(`The layout stopped at ${layout.stoppedAt}.`);
  let places = headingPlaces(layout, drawables);
  if (contents && places.length) {
    // Laid out again with the headings' pages in the table of contents, which can move what follows it.
    ({ layout, drawables } = laidOut(model, images, places.map((pl) => pl.number)));
    if (layout.stoppedAt) throw new PdfLayoutError(`The layout stopped at ${layout.stoppedAt}.`);
    places = headingPlaces(layout, drawables);
  }

  const doc = await PDFDocument.create();
  doc.setTitle(model.title, { showInWindowTitleBar: true });
  doc.setCreator("Spector");
  doc.setProducer("Spector");
  const fonts = await fontsFor(doc);
  const embedded = await embedImages(doc, model, images);
  const progress: Progress = new Map();
  const count = String(layout.pages.length);
  const pageRefs: PDFRef[] = [];
  const pending: { page: PDFPage; links: Painter["links"] }[] = [];
  const marginLeft = model.page.margins.left / TWIPS_PER_PX;
  const textWidth = (model.page.width - model.page.margins.left - model.page.margins.right) / TWIPS_PER_PX;
  const right = marginLeft + textWidth;

  layout.pages.forEach((layoutPage, index) => {
    const page = doc.addPage([ptOfPx(layoutPage.width), ptOfPx(layoutPage.height)]);
    pageRefs.push(page.ref);
    const p: Painter = { doc, page, heightPx: layoutPage.height, fonts, images: embedded, links: [] };
    const numbers = { page: layoutPage.pageNumber ?? String(index + 1), count };

    // Header and footer, half an inch from the page's edges.
    const first = layoutPage.header === "first" || (index === 0 && model.headers.differentFirstPage);
    const header = first ? model.headers.firstHeader : model.headers.header;
    const footer = first ? model.headers.firstFooter : model.headers.footer;
    if (header && (layoutPage.header || header.length)) {
      let y = 48;
      for (const para of laidHeader(header, textWidth, fonts, model.normal, numbers))
        for (const line of para.lines) {
          drawLaid(p, line, marginLeft, y, para.align, textWidth, numbers);
          y += line.height;
        }
    }
    if (footer && (layoutPage.footer || footer.length)) {
      const laid = laidHeader(footer, textWidth, fonts, model.normal, numbers);
      let y = layoutPage.height - 48 - laid.reduce((h, para) => h + para.lines.reduce((a, l) => a + l.height, 0), 0);
      for (const para of laid)
        for (const line of para.lines) {
          drawLaid(p, line, marginLeft, y, para.align, textWidth, numbers);
          y += line.height;
        }
    }

    for (const block of layoutPage.body) {
      const d = drawables[block.index];
      if (!d) continue;
      if (block.type === "table" && d.kind === "table") drawTable(p, d.t, block, marginLeft);
      else if (block.type === "paragraph" && d.kind === "paragraph")
        drawParagraph(p, `b${block.index}`, d.p, block.lines, progress, marginLeft);
      else if (block.type === "paragraph" && d.kind === "entry") {
        const place = places[d.heading];
        drawEntry(p, d, block.lines, model, right, place ? { page: place.page, y: place.y } : undefined);
      }
    }

    if (layoutPage.footnotes.length) {
      const firstLine = layoutPage.footnotes[0]?.content.find((b) => b.type === "paragraph")?.lines[0];
      if (firstLine) {
        const y = p.heightPx - (firstLine.y - 6);
        page.drawLine({ start: { x: ptOfPx(marginLeft), y: ptOfPx(y) }, end: { x: ptOfPx(marginLeft + 144), y: ptOfPx(y) }, thickness: 0.5, color: BORDER });
      }
      for (const note of layoutPage.footnotes) {
        const paragraphs = model.footnotes.get(Number(note.noteNumber)) ?? [];
        for (const block of note.content) {
          const para = paragraphs[block.index];
          if (block.type === "paragraph" && para)
            drawParagraph(p, `n${note.noteNumber}.${block.index}`, para, block.lines, progress, marginLeft);
        }
      }
    }
    pending.push({ page, links: p.links });
  });

  // Links: web addresses, and a table of contents' entries to their headings.
  for (const { page, links } of pending) {
    if (links.length === 0) continue;
    const annots = PDFArray.withContext(doc.context);
    for (const link of links) {
      const action = link.uri
        ? doc.context.obj({ Type: "Action", S: "URI", URI: uriString(link.uri) })
        : null;
      const target = link.dest ? pageRefs[link.dest.page] : undefined;
      const destHeight = link.dest ? doc.getPage(link.dest.page).getHeight() - ptOfPx(link.dest.y) + 4 : 0;
      const annot = doc.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: link.rect.map((n) => PDFNumber.of(n)),
        Border: [0, 0, 0],
        ...(action ? { A: action } : {}),
        ...(target ? { Dest: [target, PDFName.of("XYZ"), PDFNumber.of(0), PDFNumber.of(destHeight), PDFNumber.of(0)] } : {}),
      });
      annots.push(doc.context.register(annot));
    }
    page.node.set(PDFName.of("Annots"), annots);
  }
  const pictures = [...embedded.values()].filter((image) => image === null).length;
  return { bytes: await doc.save(), leftOut: { characters: [...fonts.missing], pictures } };
}
