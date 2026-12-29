import { SUGGESTION_MARKS } from "@spector/core/docs";
import { Extension } from "@tiptap/core";
import type { Mark, Node as ProseMirrorNode, NodeType } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { outsideNotes, textOf } from "./footnote";

/*
 * Google Docs' paint format. Turning it on copies the formatting where the selection starts: the
 * text's marks (bold, color, font… not a link, which is content, nor a suggestion) and the paragraph's style,
 * alignment, spacing and indents. The next selection takes them, as one undo step: a drag with the
 * mouse, a click (the word under it), or a selection made with Shift and the arrows (when Shift is
 * let go). Then it's off, unless it was turned on with a double click: then it stays on until Escape.
 * By keyboard, Copy formatting keeps the formatting and Paste formatting puts it on what's selected (or
 * the word at the caret) as often as it's asked for.
 */

export interface CopiedFormat {
  marks: readonly Mark[];
  /** The paragraph's kind and attributes, or null when the selection wasn't in a paragraph or heading. */
  block: { type: string; attrs: Record<string, unknown> } | null;
}

interface PaintState {
  format: CopiedFormat | null;
  sticky: boolean;
}

const OFF: PaintState = { format: null, sticky: false };
export const paintFormatKey = new PluginKey<PaintState>("paintFormat");

/** What paint format copies from a paragraph or heading. */
const BLOCK_ATTRS = [
  "level",
  "namedStyle",
  "textAlign",
  "lineHeight",
  "indentLeft",
  "indentFirstLine",
  "indentRight",
];
const TEXT_BLOCKS = new Set(["paragraph", "heading"]);
/** Marks that aren't formatting: they're neither copied nor taken away. */
const NOT_FORMATTING = new Set<string>(["link", ...SUGGESTION_MARKS]);

export const isPainting = (state: EditorState) => Boolean(paintFormatKey.getState(state)?.format);

function capture(state: EditorState): CopiedFormat {
  const { selection, doc } = state;
  let marks: readonly Mark[] = state.storedMarks ?? selection.$from.marks();
  if (!selection.empty) {
    let first: ProseMirrorNode | null = null;
    outsideNotes(doc, selection.from, selection.to, (node) => {
      if (first) return false;
      if (node.isText) first = node;
      return !first;
    });
    if (first) marks = (first as ProseMirrorNode).marks;
  }
  const parent = selection.$from.parent;
  const block = TEXT_BLOCKS.has(parent.type.name)
    ? {
        type: parent.type.name,
        attrs: Object.fromEntries(
          BLOCK_ATTRS.filter((a) => a in parent.attrs).map((a) => [a, parent.attrs[a]]),
        ),
      }
    : null;
  return { marks: marks.filter((m) => !NOT_FORMATTING.has(m.type.name)), block };
}

/** The word around a caret, as a click with Google Docs' paint format takes it; null between words. */
function wordAround(state: EditorState, pos: number): { from: number; to: number } | null {
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.isTextblock) return null;
  // One character per position, so offsets in the text are offsets in the paragraph.
  const text = textOf($pos.parent, 0, $pos.parent.content.size, undefined, "￼");
  const at = $pos.parentOffset;
  const before = /[\p{L}\p{N}_'’-]*$/u.exec(text.slice(0, at))?.[0] ?? "";
  const after = /^[\p{L}\p{N}_'’-]*/u.exec(text.slice(at))?.[0] ?? "";
  if (!before && !after) return null;
  return { from: $pos.start() + at - before.length, to: $pos.start() + at + after.length };
}

/** A block's attributes once painted: the copied ones it has room for, the rest as they were. */
function paintedAttrs(type: NodeType, node: ProseMirrorNode, copied: Record<string, unknown>) {
  const attrs: Record<string, unknown> = {};
  for (const name of Object.keys(type.spec.attrs ?? {})) {
    if (BLOCK_ATTRS.includes(name) && name in copied) attrs[name] = copied[name];
    else if (name in node.attrs) attrs[name] = node.attrs[name];
  }
  return attrs;
}

/** Puts a copied formatting on the selection, or on the word at the caret. */
function apply(state: EditorState, tr: Transaction, format: CopiedFormat) {
  let { from, to } = state.selection;
  if (from === to) ({ from, to } = wordAround(state, from) ?? { from, to });
  if (to > from) {
    for (const type of Object.values(state.schema.marks))
      if (!NOT_FORMATTING.has(type.name)) tr.removeMark(from, to, type);
    for (const mark of format.marks) tr.addMark(from, to, mark);
  }
  const block = format.block;
  if (block) {
    const target = state.schema.nodes[block.type];
    state.doc.nodesBetween(from, to, (node, pos, parent, index) => {
      if (!node.isTextblock) return true;
      if (!TEXT_BLOCKS.has(node.type.name)) return false;
      // A list item must start with a paragraph: there it keeps its kind and takes the rest.
      const type = target && parent?.canReplaceWith(index, index + 1, target) ? target : node.type;
      tr.setNodeMarkup(pos, type, paintedAttrs(type, node, block.attrs));
      return false;
    });
  }
}

/** Puts the copied formatting on the selection, as one step. */
function paint(view: EditorView) {
  const now = paintFormatKey.getState(view.state);
  if (!now?.format) return;
  const { format, sticky } = now;
  const { tr } = view.state;
  apply(view.state, tr, format);
  if (!sticky) tr.setMeta(paintFormatKey, OFF);
  if (tr.docChanged || !sticky) view.dispatch(tr);
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    paintFormat: {
      /** Copies the selection's formatting for the next selection; `sticky` keeps it on until Escape. */
      startPaintFormat: (sticky?: boolean) => ReturnType;
      /** Turns paint format off; false when it wasn't on. */
      stopPaintFormat: () => ReturnType;
      /** Keeps the selection's formatting for Paste formatting. */
      copyFormat: () => ReturnType;
      /** Puts it on what's selected, or the word at the caret; false when none was copied. */
      pasteFormat: () => ReturnType;
    };
  }
  interface Storage {
    paintFormat: { copied: CopiedFormat | null };
  }
}

export const PaintFormat = Extension.create<object, { copied: CopiedFormat | null }>({
  name: "paintFormat",

  addStorage: () => ({ copied: null }),

  addCommands() {
    return {
      startPaintFormat:
        (sticky = false) =>
        ({ state, tr, dispatch }) => {
          if (dispatch) tr.setMeta(paintFormatKey, { format: capture(state), sticky });
          return true;
        },
      stopPaintFormat:
        () =>
        ({ state, tr, dispatch }) => {
          if (!isPainting(state)) return false;
          if (dispatch) tr.setMeta(paintFormatKey, OFF);
          return true;
        },
      copyFormat:
        () =>
        ({ state, dispatch }) => {
          if (dispatch) this.storage.copied = capture(state);
          return true;
        },
      pasteFormat:
        () =>
        ({ state, tr, dispatch }) => {
          const { copied } = this.storage;
          if (!copied) return false;
          if (dispatch) apply(state, tr, copied);
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    let pending: ReturnType<typeof setTimeout> | undefined;
    // Shift was let go before the editor heard where the selection ended: paint once it does.
    let awaitingSelection = false;
    const paintSoon = (view: EditorView) => {
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (!view.isDestroyed) paint(view);
      }, 0);
    };
    return [
      new Plugin<PaintState>({
        key: paintFormatKey,
        state: {
          init: () => OFF,
          apply: (tr, value) => (tr.getMeta(paintFormatKey) as PaintState | undefined) ?? value,
        },
        view: () => ({
          update: (view, previous) => {
            if (
              !awaitingSelection ||
              view.state.selection.empty ||
              previous.selection.eq(view.state.selection)
            )
              return;
            awaitingSelection = false;
            if (isPainting(view.state)) paintSoon(view);
          },
          destroy: () => clearTimeout(pending),
        }),
        props: {
          handleKeyDown: (view, event) => {
            if (event.key !== "Shift") awaitingSelection = false;
            if (event.key !== "Escape" || !isPainting(view.state)) return false;
            // Escape here turns paint format off and does nothing else (the preview stays open).
            event.stopPropagation();
            view.dispatch(view.state.tr.setMeta(paintFormatKey, OFF));
            return true;
          },
          handleDOMEvents: {
            mousedown: () => {
              awaitingSelection = false;
              return false;
            },
            // The selection a drag made is read once the browser has said where it ended.
            mouseup: (view) => {
              if (isPainting(view.state)) paintSoon(view);
              return false;
            },
            // A selection made from the keyboard takes the format when Shift is let go. The browser
            // tells the editor where the selection went a moment after the key, so if it hasn't
            // yet, the format waits for it.
            keyup: (view, event) => {
              if (event.key !== "Shift" || !isPainting(view.state)) return false;
              if (view.state.selection.empty) awaitingSelection = true;
              else paint(view);
              return false;
            },
          },
        },
      }),
    ];
  },
});
