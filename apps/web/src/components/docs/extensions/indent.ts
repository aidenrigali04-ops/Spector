import {
  applyIndentPatch,
  indentInches,
  INDENT_STOP,
  nextIndentStop,
  type IndentPatch,
  type Indents,
} from "@spector/core/docs";
import { Extension, type CommandProps, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { indentableBlocks, indentsOf } from "../indents";

/*
 * A paragraph's indents, as Google Docs keeps them: the left indent, the first line (from the left
 * indent; negative hangs it out) and the right indent, in inches, on paragraphs and headings
 * (`indentLeft`, `indentFirstLine`, `indentRight`), drawn as margins and a text indent so they read
 * the same on the page and in print. Increase and Decrease indent move the left indent to the next
 * or previous half-inch stop; the ruler sets any of the three, an eighth of an inch at a time, on
 * every paragraph in the selection. In a list the indent buttons nest and un-nest the item instead
 * (commands.ts), and the ruler leaves list items to their list. The arithmetic is @spector/core's.
 */

/** A length from pasted text ("1in", "36pt", "-48px", "2.54cm") in inches, to the nearest eighth; 0 when it isn't one. */
function inchesFromCss(value: string, signed = false): number {
  const m = /^(-?\d+(?:\.\d+)?|-?\.\d+)(in|pt|px|cm|mm)$/.exec(value.trim());
  if (!m) return 0;
  const per = { in: 1, pt: 72, px: 96, cm: 2.54, mm: 25.4 }[
    m[2] as "in" | "pt" | "px" | "cm" | "mm"
  ];
  return indentInches(Number(m[1]) / per, signed);
}

const sameIndents = (a: Indents, b: Indents) =>
  a.left === b.left && a.firstLine === b.firstLine && a.right === b.right;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    indent: {
      /** Moves the paragraphs and headings in the selection to the next half-inch stop in. */
      indent: () => ReturnType;
      /** Moves them to the previous stop out; false when none is indented. */
      outdent: () => ReturnType;
      /** Sets a ruler move on every paragraph in the selection, as one undo step. */
      setIndents: (patch: IndentPatch) => ReturnType;
    };
  }
}

/** How wide each editor's text is, in inches: its page setup's, read when a command runs. */
const textWidths = new WeakMap<Editor, number>();

/** Tells an editor's indents how wide its text is now (the page setup changed). */
export function setIndentTextWidth(editor: Editor, inches: number) {
  textWidths.set(editor, inches);
}

export const Indent = Extension.create<{ types: string[] }>({
  name: "indent",

  addOptions() {
    return { types: ["paragraph", "heading"] };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          indentLeft: {
            default: 0,
            // The first editor's steps (data-indent) are half an inch each.
            parseHTML: (element) => {
              const steps = Number(element.getAttribute("data-indent"));
              return Number.isInteger(steps) && steps > 0
                ? indentInches(steps * INDENT_STOP)
                : inchesFromCss(element.style.marginLeft);
            },
            renderHTML: (attributes) => {
              const inches = indentInches(attributes.indentLeft);
              return inches ? { style: `margin-left: ${inches}in` } : {};
            },
          },
          indentFirstLine: {
            default: 0,
            parseHTML: (element) => inchesFromCss(element.style.textIndent, true),
            renderHTML: (attributes) => {
              const inches = indentInches(attributes.indentFirstLine, true);
              return inches ? { style: `text-indent: ${inches}in` } : {};
            },
          },
          indentRight: {
            default: 0,
            parseHTML: (element) => inchesFromCss(element.style.marginRight),
            renderHTML: (attributes) => {
              const inches = indentInches(attributes.indentRight);
              return inches ? { style: `margin-right: ${inches}in` } : {};
            },
          },
        },
      },
    ];
  },

  addCommands() {
    const change =
      (next: (now: Indents, textWidth: number) => Indents, ownStep = false) =>
      ({ state, tr, dispatch }: CommandProps) => {
        // Letter's 6.5 inches until the page says otherwise.
        const width = textWidths.get(this.editor) ?? 6.5;
        let changed = false;
        for (const { node, pos } of indentableBlocks(state, this.options.types)) {
          const now = indentsOf(node.attrs);
          const to = next(now, width);
          if (sameIndents(now, to)) continue;
          changed = true;
          if (dispatch)
            tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              indentLeft: to.left,
              indentFirstLine: to.firstLine,
              indentRight: to.right,
            });
        }
        if (changed && dispatch && ownStep) closeHistory(tr);
        return changed;
      };
    return {
      indent: () => change((now, width) => nextIndentStop(now, 1, width)),
      outdent: () => change((now, width) => nextIndentStop(now, -1, width)),
      setIndents: (patch) => change((now, width) => applyIndentPatch(now, patch, width), true),
    };
  },
});
