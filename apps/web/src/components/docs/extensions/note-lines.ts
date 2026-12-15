import { DOMSerializer, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { footnotesOf } from "./footnote";
import { lineBottoms, linesOf } from "./lines";
import { normalVariables, stylesOf } from "./styles";

/*
 * A footnote's text as it's drawn at the foot of a page, or in the list at the end of the text, and how tall each
 * of its lines is there. The page layout (page-layout.ts) asks for the lines; footnotes.tsx draws them.
 *
 * A note is measured off the page, in the type and width it's drawn in, and remembered by its node: nodes never
 * change, so a note is measured again only when its own text does (or the page's width, the zoom, Normal text's
 * type, a font arriving). Typing in the body measures none. Notes not yet measured are measured several at a time,
 * so opening a long document has the browser lay them out once, not once for each.
 */

/**
 * A note's type: Normal text's font, at five sixths of its size (10pt beside 12pt, as Google Docs sets them).
 * The same where it's drawn, measured and edited, so nothing moves between them.
 */
export const NOTE_TEXT =
  "leading-[1.35] wrap-break-word whitespace-break-spaces outline-none [font-feature-settings:'liga'_0] [font-variant-ligatures:none] [font-family:var(--doc-style-normal-font)] [font-size:calc(var(--doc-style-normal-size)*5/6)] [font-weight:var(--doc-style-normal-weight)] [font-style:var(--doc-style-normal-style)] [color:var(--doc-style-normal-color)] [&_[data-link]]:text-cta-ink [&_[data-link]]:underline [&_a]:text-cta-ink [&_a]:underline [&_p]:m-0";

/** The room a note's number has beside its text: the text wraps the same whatever the number is. */
export const NOTE_INDENT_PX = 20;

/** A note's text, to read: its links are words, followed from its editor as the text's are. */
export function drawNote(note: ProseMirrorNode): DocumentFragment {
  const drawn = document.createDocumentFragment();
  drawn.append(DOMSerializer.fromSchema(note.type.schema).serializeFragment(note.content));
  for (const link of drawn.querySelectorAll("a")) {
    const words = document.createElement("span");
    words.dataset.link = "";
    words.append(...link.childNodes);
    link.replaceWith(words);
  }
  // An empty note is a line, and so is an empty last one.
  if (!note.lastChild || note.lastChild.type.name === "hardBreak")
    drawn.append(document.createElement("br"));
  return drawn;
}

interface KnownLines {
  /** The width and type it was measured in. */
  look: string;
  lines: readonly number[];
}
const known = new WeakMap<ProseMirrorNode, KnownLines>();

/** Where notes are measured: a box of its own in each sheet, which laying out never reaches past. */
const boxes = new WeakMap<EditorView, HTMLElement>();
let fonts = 0;
let counted = 0;

/** How many notes have been measured, for the tests: typing in the body adds none. */
export const notesMeasured = () => counted;

/** The fonts changed: every note is measured again when it's next asked about. */
export const forgetNoteLines = () => void fonts++;

/** Measured together with one that's needed: those after it. */
const AHEAD = 24;

function measuringBox(view: EditorView, width: number): HTMLElement {
  let box = boxes.get(view);
  const sheet = view.dom.closest<HTMLElement>("[data-doc-sheet]") ?? view.dom.parentElement;
  if (!box || box.parentElement !== sheet) {
    box?.remove();
    box = document.createElement("div");
    box.dataset.noteMeasure = "";
    box.setAttribute("aria-hidden", "true");
    // Contained, so notes put in it and taken out move nothing around it, and only it is laid out.
    box.style.cssText =
      "position:absolute;top:0;left:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict";
    sheet?.append(box);
    boxes.set(view, box);
  }
  box.style.width = `${width}px`;
  return box;
}

/** A layout's way to ask: each note's lines in this width at this zoom, the ones it doesn't know measured. */
export function noteMeasurer(
  view: EditorView,
  width: number,
  scale: number,
): (note: ProseMirrorNode) => readonly number[] {
  const styles = stylesOf(view.state.doc);
  const { font, size, color: _, ...rest } = styles.normal;
  const look = [width, scale, fonts, font, size, JSON.stringify(rest)].join(" ");
  const lookedUp = (note: ProseMirrorNode) => {
    const found = known.get(note);
    return found?.look === look ? found.lines : null;
  };
  return (note) => {
    const lines = lookedUp(note);
    if (lines) return lines;
    const notes = footnotesOf(view.state);
    const at = notes.findIndex((n) => n.node === note);
    const batch = [note];
    for (let i = at + 1; at >= 0 && i < notes.length && batch.length <= AHEAD; i++)
      if (!lookedUp(notes[i]!.node)) batch.push(notes[i]!.node);
    const box = measuringBox(view, width - NOTE_INDENT_PX);
    for (const [name, value] of Object.entries(normalVariables(styles)))
      box.style.setProperty(name, String(value));
    const drawn = batch.map((n) => {
      const el = document.createElement("div");
      el.className = NOTE_TEXT;
      el.append(drawNote(n));
      return el;
    });
    box.replaceChildren(...drawn);
    batch.forEach((n, i) => {
      const el = drawn[i]!;
      const rect = el.getBoundingClientRect();
      const y = (v: number) => (v - rect.top) / scale;
      const height = y(rect.bottom);
      known.set(n, { look, lines: lineBottoms(linesOf(el, y), 0, height) ?? [height] });
    });
    counted += batch.length;
    box.replaceChildren();
    return known.get(note)!.lines;
  };
}

/** A note's lines as it was last measured: null when it never was. */
export const knownNoteLines = (note: ProseMirrorNode): readonly number[] | null =>
  known.get(note)?.lines ?? null;
