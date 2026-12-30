import type { DocJSON } from "./build";
import { MIN_TEXT, PAGE_GAP_PX, PX_PER_INCH, type PageBox } from "./page";

/*
 * Headers, footers and page numbers (Task 16), as a pure model. A document has one header and one
 * footer, and with Different first page a header and a footer of page 1's own. Each is stored on the
 * document's top node (`doc.attrs.header`, `footer`, `firstHeader`, `firstFooter`, and
 * `differentFirstPage`), so it saves, undoes and goes through the stale check with the text, while the
 * body's schema, and so search, find, the outline, numbering and the word count, never see it.
 *
 * Each is a small document of its own: paragraphs (aligned left, centre or right) of text in bold,
 * italic, underline and links, and the `pageNumber` and `pageCount` fields, which are drawn per page.
 * Nothing else: no lists, tables or images in a header. The header sits 0.5 inch from the page's top
 * edge and the footer 0.5 inch from its bottom (Google Docs' defaults); one taller than its margin
 * leaves pushes the text in, on every page it's drawn on (pageFrame). However long, it's kept whole;
 * the pages draw what fits (pageWorth, and the room pageFrame gives it).
 */

/** The four stored headers and footers, as the document's attribute names. */
export const HEADER_FOOTER_ATTRS = ["header", "footer", "firstHeader", "firstFooter"] as const;
export type HeaderFooterAttr = (typeof HEADER_FOOTER_ATTRS)[number];
export type HeaderFooterKind = "header" | "footer";

/** The document's headers and footers as stored: each a small document, or null for none. */
export interface HeaderFooterSet {
  header: DocJSON | null;
  footer: DocJSON | null;
  firstHeader: DocJSON | null;
  firstFooter: DocJSON | null;
  differentFirstPage: boolean;
}

export const NO_HEADERS: Readonly<HeaderFooterSet> = Object.freeze({
  header: null,
  footer: null,
  firstHeader: null,
  firstFooter: null,
  differentFirstPage: false,
});

/** From the page's edge to its header (top) or footer (bottom), in pixels at 100%: half an inch. */
export const HEADER_EDGE_PX = PX_PER_INCH / 2;

/** The stored header or footer page `index` (from 0) draws: page 1 its own with Different first page. */
export function headerFooterAttr(
  kind: HeaderFooterKind,
  index: number,
  differentFirstPage: boolean,
): HeaderFooterAttr {
  if (index === 0 && differentFirstPage) return kind === "header" ? "firstHeader" : "firstFooter";
  return kind;
}

/* ───────────────────────────── the content ───────────────────────────── */

const MARKS = new Set(["bold", "italic", "underline", "link"]);
const ALIGNMENTS = new Set(["left", "center", "right"]);
const FIELDS = new Set(["pageNumber", "pageCount"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The marks a header's text keeps, cleaned: a link is its address alone. */
function marksOf(node: Record<string, unknown>): Pick<DocJSON, "marks"> {
  if (!Array.isArray(node.marks)) return {};
  const marks = node.marks.flatMap((mark) => {
    if (!isRecord(mark) || typeof mark.type !== "string" || !MARKS.has(mark.type)) return [];
    if (mark.type !== "link") return [{ type: mark.type }];
    const href = isRecord(mark.attrs) ? mark.attrs.href : undefined;
    return typeof href === "string" && href ? [{ type: "link", attrs: { href } }] : [];
  });
  return marks.length ? { marks } : {};
}

/** An inline node a header keeps, cleaned: text or a page field, with its allowed marks. */
function inlineOf(node: unknown): DocJSON | null {
  if (!isRecord(node) || typeof node.type !== "string") return null;
  if (FIELDS.has(node.type)) return { type: node.type, ...marksOf(node) };
  if (node.type !== "text" || typeof node.text !== "string" || node.text === "") return null;
  return { type: "text", text: node.text, ...marksOf(node) };
}

function paragraphOf(node: unknown): DocJSON | null {
  if (!isRecord(node) || node.type !== "paragraph") return null;
  const align = isRecord(node.attrs) ? node.attrs.textAlign : undefined;
  const content = Array.isArray(node.content)
    ? node.content.map(inlineOf).filter((n): n is DocJSON => n !== null)
    : [];
  return {
    type: "paragraph",
    ...(typeof align === "string" && ALIGNMENTS.has(align) && align !== "left"
      ? { attrs: { textAlign: align } }
      : {}),
    ...(content.length ? { content } : {}),
  };
}

/** Whether a header has nothing in it: no text and no field. */
export function isEmptyHeaderFooter(content: DocJSON | null | undefined): boolean {
  return !content?.content?.some((p) => (p.content?.length ?? 0) > 0);
}

/**
 * A stored header or footer as the editor uses it: its paragraphs, their alignment, text with bold,
 * italic, underline and links, and page fields. Anything else is dropped; null when nothing's left.
 */
export function parseHeaderFooter(value: unknown): DocJSON | null {
  if (!isRecord(value) || !Array.isArray(value.content)) return null;
  const content = value.content.map(paragraphOf).filter((n): n is DocJSON => n !== null);
  const parsed: DocJSON = { type: "doc", content };
  return isEmptyHeaderFooter(parsed) ? null : parsed;
}

/** The document's headers and footers, read from its top node's attributes. */
export function headerFooterSetOf(attrs: Record<string, unknown> | undefined): HeaderFooterSet {
  return {
    header: parseHeaderFooter(attrs?.header),
    footer: parseHeaderFooter(attrs?.footer),
    firstHeader: parseHeaderFooter(attrs?.firstHeader),
    firstFooter: parseHeaderFooter(attrs?.firstFooter),
    differentFirstPage: attrs?.differentFirstPage === true,
  };
}

/**
 * What to say when Spector read the document and not its headers and footers: which of them have words of their own
 * (a page number, "Page 2 of 9", has none), or null when neither does.
 */
export function headersNotRead(content: DocJSON): string | null {
  const set = headerFooterSetOf(content.attrs);
  const says = (...parts: (DocJSON | null)[]) =>
    parts.some((part) => part?.content?.some((p) => /\p{L}/u.test((p.content ?? []).map((n) => n.text ?? " ").join("").replace(/\b(?:page|of)\b/gi, ""))));
  const header = says(set.header, set.firstHeader);
  const footer = says(set.footer, set.firstFooter);
  if (!header && !footer) return null;
  const which = header && footer ? "header and footer weren't" : header ? "header wasn't" : "footer wasn't";
  return `This document's ${which} read.`;
}

/* ───────────────────────────── page numbers ───────────────────────────── */

const hasNumber = (paragraph: DocJSON) =>
  Boolean(paragraph.content?.some((n) => n.type === "pageNumber"));
const hasField = (content: DocJSON | null, type: string) =>
  Boolean(content?.content?.some((p) => p.content?.some((n) => n.type === type)));

/**
 * A header or footer with a page number, right-aligned, where Insert > Page numbers puts it: a
 * paragraph of its own at a header's top or a footer's foot. One that already has a page number keeps
 * it, its paragraph aligned right: the same object when it was.
 */
export function withPageNumber(content: DocJSON | null, kind: HeaderFooterKind): DocJSON {
  const paragraphs = content?.content ?? [];
  if (content && hasField(content, "pageNumber")) {
    const left = (p: DocJSON) => hasNumber(p) && p.attrs?.textAlign !== "right";
    if (!paragraphs.some(left)) return content;
    return {
      type: "doc",
      content: paragraphs.map((p) =>
        left(p) ? { ...p, attrs: { ...p.attrs, textAlign: "right" } } : p,
      ),
    };
  }
  const number: DocJSON = {
    type: "paragraph",
    attrs: { textAlign: "right" },
    content: [{ type: "pageNumber" }],
  };
  if (isEmptyHeaderFooter(content)) return { type: "doc", content: [number] };
  return {
    type: "doc",
    content: kind === "header" ? [number, ...paragraphs] : [...paragraphs, number],
  };
}

/** The same without its page numbers: a paragraph that held nothing else goes too. Null when nothing's left. */
function withoutPageNumber(content: DocJSON | null): DocJSON | null {
  if (!content || !hasField(content, "pageNumber")) return content;
  const left: DocJSON = {
    type: "doc",
    content: (content.content ?? []).flatMap((p) => {
      if (!hasNumber(p)) return [p];
      const rest = p.content!.filter((n) => n.type !== "pageNumber");
      return rest.some((n) => n.type !== "text" || n.text?.trim()) ? [{ ...p, content: rest }] : [];
    }),
  };
  return isEmptyHeaderFooter(left) ? null : left;
}

/** Insert > Page numbers' four placements, as Google Docs has them: top or bottom right, on every page or from page 2. */
export const PAGE_NUMBER_PLACEMENTS = ["top", "top_from_2", "bottom", "bottom_from_2"] as const;
export type PageNumberPlacement = (typeof PAGE_NUMBER_PLACEMENTS)[number];

/**
 * What Insert > Page numbers changes: the attributes to set, none when the numbers are there already.
 * "From page 2" turns Different first page on, numbers the header or footer of the other pages, and
 * takes the number out of page 1's own; "every page" numbers the others' and, with Different first
 * page on, page 1's too.
 */
export function placePageNumbers(
  set: HeaderFooterSet,
  placement: PageNumberPlacement,
): Partial<HeaderFooterSet> {
  const kind: HeaderFooterKind = placement.startsWith("top") ? "header" : "footer";
  const first = kind === "header" ? "firstHeader" : "firstFooter";
  const changes: Partial<HeaderFooterSet> = {};
  const put = (attr: HeaderFooterAttr, content: DocJSON | null) => {
    if (content !== set[attr]) changes[attr] = content;
  };
  put(kind, withPageNumber(set[kind], kind));
  if (placement.endsWith("from_2")) {
    put(first, withoutPageNumber(set[first]));
    if (!set.differentFirstPage) changes.differentFirstPage = true;
  } else if (set.differentFirstPage) {
    put(first, withPageNumber(set[first], kind));
  }
  return changes;
}

/* ───────────────────────────── what's drawn ───────────────────────────── */

/** A header's lines, as a multiple of its type's size (HEADER_FOOTER_TEXT in the web app draws them so). */
const LINE_HEIGHT = 1.5;
/** A letter's width as a part of its size, as narrow as they come ("i", "l"): a page of them is never too few. */
const NARROWEST = 0.2;

/**
 * As much of a header or footer as one page could show, drawn in type of `size` points: its first
 * paragraphs, a line each at least, and their text, cut where even the narrowest letters would have
 * filled the page. What every page draws and is measured by, so one pasted from a whole document costs
 * each page no more than a page. The same object when it's all of it, as it nearly always is.
 */
export function pageWorth(
  content: DocJSON,
  box: Pick<PageBox, "heightPx" | "textWidthPx">,
  size: number,
): DocJSON {
  const px = (size * PX_PER_INCH) / 72;
  const lines = Math.ceil(box.heightPx / (px * LINE_HEIGHT));
  let letters = lines * Math.ceil(box.textWidthPx / (px * NARROWEST));
  const kept: DocJSON[] = [];
  let whole = true;
  for (const paragraph of content.content ?? []) {
    if (kept.length >= lines || letters <= 0) {
      whole = false;
      break;
    }
    const inline: DocJSON[] = [];
    for (const node of paragraph.content ?? []) {
      if (letters <= 0) {
        whole = false;
        break;
      }
      const length = node.text?.length ?? 1;
      if (length > letters) whole = false;
      inline.push(length > letters ? { ...node, text: node.text!.slice(0, letters) } : node);
      letters -= length;
    }
    kept.push(inline.length ? { ...paragraph, content: inline } : paragraph);
  }
  return whole ? content : { type: "doc", content: kept };
}

/* ───────────────────────────── the page ───────────────────────────── */

/** How tall each header and footer is as drawn, in pixels at 100%: 0 for one that's empty. */
export interface HeaderFooterHeights {
  header: number;
  footer: number;
  firstHeader: number;
  firstFooter: number;
}

export const NO_HEIGHTS: Readonly<HeaderFooterHeights> = Object.freeze({
  header: 0,
  footer: 0,
  firstHeader: 0,
  firstFooter: 0,
});

/** Where a page's text is: from the page's top edge, from its bottom edge, and its height. */
export interface PageTextFrame {
  top: number;
  bottom: number;
  textHeight: number;
}

/**
 * Where the text is on page 1 and on every other page, and the gaps between their texts, given the
 * headers' and footers' heights: a header taller than the top margin leaves (the margin less half an
 * inch) pushes the text down, a footer likewise up, on every page that draws it. A page keeps an inch
 * of text whatever its header and footer, as Page setup's margins do.
 */
export interface PageFrame {
  first: PageTextFrame;
  rest: PageTextFrame;
  /** From page 1's text to page 2's: its foot, the desk between the sheets, page 2's head. */
  firstGap: number;
  /** From one later page's text to the next's. */
  gap: number;
}

const round = (px: number) => Math.round(px * 100) / 100;

/** The inch of text a page keeps, whatever its header and footer. */
const LEAST_TEXT_PX = MIN_TEXT * PX_PER_INCH;

function frameOf(box: PageBox, header: number, footer: number): PageTextFrame {
  let top = Math.max(box.margins.top, header > 0 ? HEADER_EDGE_PX + header : 0);
  let bottom = Math.max(box.margins.bottom, footer > 0 ? HEADER_EDGE_PX + footer : 0);
  // An inch of text at least: the footer gives way first, then the header, never past the margins.
  const over = top + bottom - (box.heightPx - LEAST_TEXT_PX);
  if (over > 0) {
    const fromBottom = Math.min(over, bottom - box.margins.bottom);
    bottom -= fromBottom;
    top -= Math.min(over - fromBottom, top - box.margins.top);
  }
  return {
    top: round(top),
    bottom: round(bottom),
    textHeight: round(box.heightPx - top - bottom),
  };
}

export function pageFrame(
  box: PageBox,
  heights: HeaderFooterHeights,
  differentFirstPage: boolean,
): PageFrame {
  const rest = frameOf(box, heights.header, heights.footer);
  const first = differentFirstPage ? frameOf(box, heights.firstHeader, heights.firstFooter) : rest;
  return {
    first,
    rest,
    firstGap: round(first.bottom + PAGE_GAP_PX + rest.top),
    gap: round(rest.bottom + PAGE_GAP_PX + rest.top),
  };
}

/**
 * The most room a header or footer may come to have on a page whose text is at `frame`, from half an
 * inch inside its edge to the inch of text the page keeps: a footer gives way to the header.
 */
export function headerFooterRoom(
  box: PageBox,
  frame: PageTextFrame,
  kind: HeaderFooterKind,
): number {
  const other = kind === "header" ? box.margins.bottom : frame.top;
  return round(box.heightPx - LEAST_TEXT_PX - other - HEADER_EDGE_PX);
}
