import { FONTS, PAGE_FONT_FAMILY, PALETTE } from "./fonts";
import { STYLE_SIZES, type NamedStyle } from "./format";

/*
 * Paragraph styles (Task 15). A document carries what each of its six styles looks like: the font, size,
 * bold, italic and colour of Normal text, Title, Subtitle and Heading 1 to 3. Marks on the text still win
 * over its paragraph's style. A firm can keep its own as the defaults new documents copy; Spector's are
 * today's look. Whatever is stored is read field by field: a bad field falls back alone to Spector's, so
 * one odd value never costs a document its other styles.
 */

export const STYLE_IDS = [
  "normal",
  "title",
  "subtitle",
  "heading1",
  "heading2",
  "heading3",
] as const satisfies readonly NamedStyle[];

export interface DocStyle {
  /** A font from the toolbar's list (its stored value); null is the page's own font. */
  font: string | null;
  /** Points. */
  size: number;
  bold: boolean;
  italic: boolean;
  /** A colour from the palette, as lower-case hex; null is the page's ink. */
  color: string | null;
}

export type DocStyles = Record<NamedStyle, DocStyle>;

export const MIN_STYLE_SIZE = 6;
export const MAX_STYLE_SIZE = 96;

/** The fonts a style may hold: the toolbar's, by their stored value (the page's own font is null). */
export const STYLE_FONTS: readonly string[] = FONTS.flatMap((f) => (f.value ? [f.value] : []));

/** The colours a style may hold: the palette's. */
export const STYLE_COLORS: readonly string[] = PALETTE.flat().map((s) => s.hex);

const plain = (id: NamedStyle, extra: Partial<DocStyle> = {}): DocStyle =>
  Object.freeze({
    font: null,
    size: STYLE_SIZES[id],
    bold: false,
    italic: false,
    color: null,
    ...extra,
  });

/**
 * Spector's styles: the page's serif at Google Docs' sizes, headings bold. None has a colour of its
 * own (null): the page draws text in its ink and Subtitle in its muted ink, each suited to light and
 * dark paper. A colour someone picks is that colour.
 */
export const SPECTOR_STYLES: Readonly<Record<NamedStyle, Readonly<DocStyle>>> = Object.freeze({
  normal: plain("normal"),
  title: plain("title"),
  subtitle: plain("subtitle"),
  heading1: plain("heading1", { bold: true }),
  heading2: plain("heading2", { bold: true }),
  heading3: plain("heading3", { bold: true }),
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function sizeOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < MIN_STYLE_SIZE || value > MAX_STYLE_SIZE) return null;
  return Math.round(value * 2) / 2;
}

function fontOf(value: unknown): string | null | undefined {
  if (value === null || value === PAGE_FONT_FAMILY) return null;
  return typeof value === "string" && STYLE_FONTS.includes(value) ? value : undefined;
}

function colorOf(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const hex = value.toLowerCase();
  return STYLE_COLORS.includes(hex) ? hex : undefined;
}

function styleOf(value: unknown, fallback: Readonly<DocStyle>): DocStyle {
  const v = isObject(value) ? value : {};
  const font = fontOf(v.font);
  const color = colorOf(v.color);
  return {
    font: font === undefined ? fallback.font : font,
    size: sizeOf(v.size) ?? fallback.size,
    bold: typeof v.bold === "boolean" ? v.bold : fallback.bold,
    italic: typeof v.italic === "boolean" ? v.italic : fallback.italic,
    color: color === undefined ? fallback.color : color,
  };
}

/** Stored styles as the editor uses them; anything missing or bad is Spector's. Always a fresh copy. */
export function parseStyles(value: unknown): DocStyles {
  const v = isObject(value) ? value : {};
  return Object.fromEntries(
    STYLE_IDS.map((id) => [id, styleOf(v[id], SPECTOR_STYLES[id])]),
  ) as DocStyles;
}

export function sameStyle(a: Readonly<DocStyle>, b: Readonly<DocStyle>): boolean {
  return (
    a.font === b.font &&
    a.size === b.size &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.color === b.color
  );
}

export function sameStyles(
  a: Readonly<Record<NamedStyle, Readonly<DocStyle>>>,
  b: Readonly<Record<NamedStyle, Readonly<DocStyle>>>,
): boolean {
  return STYLE_IDS.every((id) => sameStyle(a[id], b[id]));
}

/** What the selection's first text looks like: the marks set on it, nothing where it has none. */
export interface TextLook {
  font?: string | null;
  size?: number | null;
  bold?: boolean;
  italic?: boolean;
  color?: string | null;
}

/**
 * "Update <style> to match": the style the text's look makes. Each mark the text carries wins when a
 * style can hold it; where the text sets nothing the style keeps its own value. Bold and italic are marks
 * that are on or absent, so text without them leaves the style's own setting.
 */
export function styleToMatch(base: Readonly<DocStyle>, look: TextLook): DocStyle {
  const font = look.font == null ? undefined : fontOf(look.font);
  const color = look.color == null ? undefined : colorOf(look.color);
  return {
    font: font === undefined ? base.font : font,
    size: (look.size == null ? null : sizeOf(look.size)) ?? base.size,
    bold: base.bold || look.bold === true,
    italic: base.italic || look.italic === true,
    color: color === undefined ? base.color : color,
  };
}
