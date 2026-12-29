import {
  FONTS,
  PAGE_FONT_FAMILY,
  SPECTOR_STYLES,
  STYLE_IDS,
  parseStyles,
  sameStyles,
  styleToMatch,
  type DocStyle,
  type DocStyles,
  type NamedStyle,
  type TextLook,
} from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";
import { outsideNotes } from "./footnote";
import { paragraphStyleOf } from "./named-style";

/*
 * Paragraph styles in the editor (Task 15). The document's styles live on its top node
 * (`doc.attrs.styles`, extensions/document.ts) and are drawn from CSS variables the page sets from
 * them (`--doc-style-h1-size`…, doc-body.tsx), so changing a style restyles every paragraph of it at
 * once without rewriting any of them. Marks on the text still win over its style. A document with no
 * styles of its own (one made before Task 15) draws Spector's.
 *
 * Each change here is one transaction: one undo step, saved with the text.
 */

/** A stored font size ("19pt", or "16px" from pasted text) in points; null if it isn't one. */
export function pointsOf(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d+(?:\.\d+)?)(pt|px)$/.exec(value.trim());
  if (!m) return null;
  const pt = m[2] === "px" ? (Number(m[1]) * 3) / 4 : Number(m[1]);
  return Math.round(pt * 2) / 2;
}

/** A textblock's paragraph style, or null for one that has none (a code block). */
export function styleOfBlock(node: ProseMirrorNode): NamedStyle | null {
  if (node.type.name === "heading") {
    const level = Math.min(3, Math.max(1, Number(node.attrs.level) || 1));
    return `heading${level}` as NamedStyle;
  }
  if (node.type.name === "paragraph") return paragraphStyleOf(node.attrs.namedStyle) ?? "normal";
  return null;
}

// Read once per stored value: a step that doesn't change the styles keeps the same object.
const parsed = new WeakMap<object, Readonly<DocStyles>>();

/** The document's styles as the page draws them: its own, or Spector's when it has none. */
export function stylesOf(doc: ProseMirrorNode): Readonly<DocStyles> {
  const stored: unknown = doc.attrs.styles;
  if (!stored || typeof stored !== "object") return SPECTOR_STYLES as Readonly<DocStyles>;
  let styles = parsed.get(stored);
  if (!styles) {
    styles = parseStyles(stored);
    parsed.set(stored, styles);
  }
  return styles;
}

/** The variable names' part for each style. */
const VARIABLE: Record<NamedStyle, string> = {
  normal: "normal",
  title: "title",
  subtitle: "subtitle",
  heading1: "h1",
  heading2: "h2",
  heading3: "h3",
};

/** A style with no colour of its own is drawn in the page's ink: Subtitle in its muted ink. */
const PAGE_INK: Record<NamedStyle, string> = {
  normal: "var(--ink)",
  title: "var(--ink)",
  subtitle: "var(--muted)",
  heading1: "var(--ink)",
  heading2: "var(--ink)",
  heading3: "var(--ink)",
};

/** How the page writes a style's font: its CSS, or the page's own serif. */
function fontCss(font: string | null): string {
  return FONTS.find((f) => f.value === font)?.css ?? "var(--font-serif)";
}

/** The CSS variables the page draws one style from, by name: its font, size, weight, slant and colour. */
function variablesOf(id: NamedStyle, style: DocStyle): Record<string, string> {
  const v = `--doc-style-${VARIABLE[id]}`;
  return {
    [`${v}-font`]: fontCss(style.font),
    [`${v}-size`]: `${style.size}pt`,
    [`${v}-weight`]: String(style.bold ? 600 : 400),
    [`${v}-style`]: style.italic ? "italic" : "normal",
    [`${v}-color`]: style.color ?? PAGE_INK[id],
  };
}

const variables = new WeakMap<object, string>();
const normals = new WeakMap<object, Readonly<Record<string, string>>>();

/**
 * The CSS variables the page draws each style from, as a `style` attribute: for each style its
 * font, size, weight, slant and colour. The same styles give the same string, so the page's attribute
 * is only written when a style changes.
 */
export function styleVariables(styles: Readonly<DocStyles>): string {
  let css = variables.get(styles);
  if (css === undefined) {
    css = STYLE_IDS.flatMap((id) =>
      Object.entries(variablesOf(id, styles[id])).map(([name, value]) => `${name}: ${value}`),
    ).join("; ");
    variables.set(styles, css);
  }
  return css;
}

/** Normal text's variables alone: headers and footers, outside the text, are drawn in it. */
export function normalVariables(styles: Readonly<DocStyles>): Readonly<Record<string, string>> {
  let found = normals.get(styles);
  if (!found) {
    found = variablesOf("normal", styles.normal);
    normals.set(styles, found);
  }
  return found;
}

/** The marks on the selection's first text: what Update to match reads. */
function firstMarks(editor: Editor): readonly Mark[] {
  const { state } = editor;
  const { selection } = state;
  if (selection.empty) return state.storedMarks ?? selection.$from.marks();
  let first: readonly Mark[] | null = null;
  outsideNotes(state.doc, selection.from, selection.to, (node) => {
    if (first) return false;
    if (node.isText) first = node.marks;
    return !first;
  });
  return first ?? selection.$from.marks();
}

/** What the selection's first text looks like: the font, size, colour, bold and italic set on it. */
export function lookOfSelection(editor: Editor): TextLook {
  const marks = firstMarks(editor);
  const textStyle = marks.find((m) => m.type.name === "textStyle")?.attrs ?? {};
  return {
    font: typeof textStyle.fontFamily === "string" ? textStyle.fontFamily : null,
    size: pointsOf(textStyle.fontSize),
    bold: marks.some((m) => m.type.name === "bold"),
    italic: marks.some((m) => m.type.name === "italic"),
    color: typeof textStyle.color === "string" ? textStyle.color.toLowerCase() : null,
  };
}

/**
 * Format > Paragraph styles > a style > Update "<style>" to match: the style takes the look of the
 * selection's first text (its own values where the text sets nothing), and the marks in that style's
 * paragraphs that now say what the style says come off, so that text follows the style from then on.
 * Marks that differ stay and still win. One undo step.
 */
export function updateStyleToMatch(editor: Editor, id: NamedStyle): boolean {
  const { state } = editor;
  const before = stylesOf(state.doc);
  const style = styleToMatch(before[id], lookOfSelection(editor));
  const next: DocStyles = { ...parseStyles(before), [id]: style };
  const tr = state.tr;
  if (!sameStyles(before, next)) tr.setDocAttribute("styles", next);
  clearMatchingMarks(state.doc, id, style, tr);
  if (!tr.steps.length) return false;
  editor.view.dispatch(tr);
  return true;
}

type Tr = Editor["state"]["tr"];

/** Takes off the marks in `id`'s paragraphs that only repeat what the style now says. */
function clearMatchingMarks(doc: ProseMirrorNode, id: NamedStyle, style: DocStyle, tr: Tr): void {
  const { bold, italic, textStyle } = doc.type.schema.marks;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (styleOfBlock(node) !== id) return false;
    node.forEach((child, offset) => {
      if (!child.isText) return;
      const from = pos + 1 + offset;
      const to = from + child.nodeSize;
      for (const mark of child.marks) {
        if ((mark.type === bold && style.bold) || (mark.type === italic && style.italic)) {
          tr.removeMark(from, to, mark);
        } else if (mark.type === textStyle && textStyle) {
          const attrs: Record<string, unknown> = { ...mark.attrs };
          let changed = false;
          if (attrs.fontFamily != null && attrs.fontFamily === (style.font ?? PAGE_FONT_FAMILY)) {
            attrs.fontFamily = null;
            changed = true;
          }
          if (attrs.fontSize != null && pointsOf(attrs.fontSize) === style.size) {
            attrs.fontSize = null;
            changed = true;
          }
          if (typeof attrs.color === "string" && attrs.color.toLowerCase() === style.color) {
            attrs.color = null;
            changed = true;
          }
          if (!changed) continue;
          tr.removeMark(from, to, mark);
          if (Object.values(attrs).some((v) => v != null))
            tr.addMark(from, to, textStyle.create(attrs));
        }
      }
    });
    return false;
  });
}

/**
 * Puts these styles in place of the document's (Use the firm's default styles, Reset styles), as one
 * undo step; false when they're the same.
 */
export function setStyles(editor: Editor, styles: DocStyles): boolean {
  if (sameStyles(stylesOf(editor.state.doc), styles)) return false;
  editor.view.dispatch(editor.state.tr.setDocAttribute("styles", styles));
  return true;
}
