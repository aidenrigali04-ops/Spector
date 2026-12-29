import {
  FOOTNOTE,
  numberTree,
  parseScheme,
  parseStart,
  type NumberingScheme,
  type NumberingTree,
} from "@spector/core/docs";
import {
  Extension,
  getTextSerializersFromSchema,
  mergeAttributes,
  wrappingInputRule,
  type Editor,
} from "@tiptap/core";
import { OrderedList, orderedListInputRegex } from "@tiptap/extension-list";
import { Slice, type Fragment, type Node as ProseMirrorNode, type ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { AttrStep, DocAttrStep, ReplaceAroundStep, ReplaceStep } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { listsFromWord } from "../word-lists";
import { setDocAttribute } from "./document";
import { holdsSuggestions, isSuggesting } from "./suggestions";

/*
 * Legal numbering in the editor. The labels are computed by `numberTree` in @spector/core/docs from
 * the document's structure, and drawn beside the text by a decoration: `data-label` on a list item's
 * first paragraph, and on an empty span at a numbered heading's start, which doc-body.tsx draws in
 * front of their text (the list's own markers hidden). So a number is never in the text. What's stored is only each ordered list's `scheme`, `start` and
 * `continues`, and the document's `headingNumbering` (extensions/document.ts).
 *
 * Typing doesn't renumber: the labels are worked out again only when a change touches a list's or a
 * heading's structure (an item, a list or a heading put in, taken out or split, their attributes, or
 * the document's), and then only the decorations whose label changed are replaced. Copied as plain
 * text, each numbered paragraph starts with its label, as in Google Docs. Plain text pasted keeps its
 * own "1." as text; a pasted <ol> is a list, its numbers computed.
 */

/** Nodes whose changes can change a label: anything else (text, marks, paragraphs) can't. */
const STRUCTURE = new Set([
  "orderedList",
  "bulletList",
  "taskList",
  "listItem",
  "taskItem",
  "heading",
]);

interface At {
  pos: number;
  node: ProseMirrorNode;
}

/** The numbering's rules, reading the editor's document: each node with its position. */
const TREE: NumberingTree<ProseMirrorNode, At> = {
  type: (node) => node.type.name,
  attr: (node, name) => node.attrs[name],
  children: (node, at, visit) =>
    node.forEach((child, offset) => visit(child, { pos: at.pos + 1 + offset, node: child })),
};

/** A label, and the block that shows it: a heading or a list item. */
export interface BlockLabel {
  pos: number;
  node: ProseMirrorNode;
  kind: "item" | "heading";
  label: string;
}

/** Every label in the document, in order. */
export function labelsOf(doc: ProseMirrorNode): BlockLabel[] {
  return numberTree(doc, { pos: -1, node: doc }, TREE).map(({ at, kind, label }) => ({
    pos: at.pos,
    node: at.node,
    kind,
    label,
  }));
}

/**
 * Where a label's decoration goes: on an item's first paragraph, whose first line it then leads, or
 * as an empty span just inside a heading. A decoration on a heading itself would sit on the
 * document's top level, which ProseMirror walks in full for every keystroke.
 */
function labelRange({ pos, node, kind }: BlockLabel): { from: number; to: number } {
  if (kind === "heading") return { from: pos + 1, to: pos + 1 };
  return { from: pos + 1, to: pos + 1 + node.firstChild!.nodeSize };
}

/** A label's decoration: `data-label` on an item's first paragraph, or a heading's empty span. */
function labelDecoration(block: BlockLabel): Decoration {
  const { kind, label } = block;
  const { from, to } = labelRange(block);
  if (kind === "item") return Decoration.node(from, to, { "data-label": label }, { label });
  return Decoration.widget(
    from,
    () => {
      const span = document.createElement("span");
      span.dataset.label = label;
      span.contentEditable = "false";
      return span;
    },
    { side: -1, key: `label ${label}`, ignoreSelection: true, label },
  );
}

/** The labels' decorations, keeping each one of `before` whose label is the same: only changed ones are new. */
function relabel(doc: ProseMirrorNode, before: DecorationSet): DecorationSet {
  const old = new Map(before.find().map((d) => [d.from, d]));
  const add: Decoration[] = [];
  for (const block of labelsOf(doc)) {
    const { from, to } = labelRange(block);
    const kept = old.get(from);
    if (kept && kept.to === to && kept.spec.label === block.label) old.delete(from);
    else add.push(labelDecoration(block));
  }
  if (!add.length && !old.size) return before;
  return before.remove([...old.values()]).add(doc, add);
}

function sliceHasStructure(fragment: Fragment): boolean {
  let found = false;
  fragment.descendants((node) => {
    if (STRUCTURE.has(node.type.name)) found = true;
    return !found && !node.isTextblock;
  });
  return found;
}

/**
 * Whether a structural node starts or ends in [from, to) of `doc`: a step that removes those tokens
 * changes its shape. A heading is a textblock too, so it's checked before the walk stops at one.
 */
function cutsStructure(doc: ProseMirrorNode, from: number, to: number): boolean {
  if (from >= to) return false;
  let found = false;
  doc.nodesBetween(from, to, (node, pos) => {
    if (found) return false;
    if (STRUCTURE.has(node.type.name) && (pos >= from || pos + node.nodeSize <= to)) found = true;
    return !found && !node.isTextblock;
  });
  return found;
}

/** Whether a transaction can change a label: typing, marks and paragraphs can't. */
export function touchesNumbering(tr: Transaction): boolean {
  return tr.steps.some((step, i) => {
    const doc = tr.docs[i]!;
    // Of the document's settings, only heading numbering is in a label.
    if (step instanceof DocAttrStep) return step.attr === "headingNumbering";
    if (step instanceof AttrStep) return STRUCTURE.has(doc.nodeAt(step.pos)?.type.name ?? "");
    if (step instanceof ReplaceAroundStep)
      return (
        sliceHasStructure(step.slice.content) ||
        cutsStructure(doc, step.from, step.gapFrom) ||
        cutsStructure(doc, step.gapTo, step.to)
      );
    if (step instanceof ReplaceStep)
      return sliceHasStructure(step.slice.content) || cutsStructure(doc, step.from, step.to);
    return false;
  });
}

export interface NumberingState {
  decorations: DecorationSet;
  /** How many times the labels were worked out: once on opening, then once per structural change. */
  builds: number;
}

export const numberingKey = new PluginKey<NumberingState>("numbering");

/**
 * The selection as plain text, a line per paragraph: a numbered paragraph whose start is selected
 * starts with its label, and a chip is its text. A footnote is left out, its number with it.
 */
export function plainTextOf(state: EditorState): string {
  const { from, to } = state.selection;
  // By the paragraph that starts with each: a heading's own, an item's first.
  const labels = new Map(
    labelsOf(state.doc).map((l) => [l.kind === "item" ? l.pos + 1 : l.pos, l.label]),
  );
  const serializers = getTextSerializersFromSchema(state.schema);
  const lines: string[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    let line = "";
    node.forEach((child, offset, index) => {
      const at = pos + 1 + offset;
      if (at + child.nodeSize <= from || at >= to) return;
      if (child.isText) line += child.text!.slice(Math.max(from, at) - at, to - at);
      else if (child.type.name !== FOOTNOTE)
        line +=
          serializers[child.type.name]?.({
            node: child,
            pos: at,
            parent: node,
            index,
            range: { from, to },
          }) ?? "";
    });
    const label = pos + 1 >= from ? labels.get(pos) : undefined;
    lines.push(label ? `${label} ${line}` : line);
    return false;
  });
  return lines.join("\n");
}

/** The labels' plugin, and plain-text copy with them. Above Tiptap's own copy as text, which it replaces. */
export const Numbering = Extension.create({
  name: "numbering",
  priority: 101,

  addProseMirrorPlugins() {
    return [
      new Plugin<NumberingState>({
        key: numberingKey,
        state: {
          init: (_, { doc }) => ({
            decorations: DecorationSet.create(doc, labelsOf(doc).map(labelDecoration)),
            builds: 1,
          }),
          apply: (tr, value) => {
            if (!tr.docChanged) return value;
            const mapped = value.decorations.map(tr.mapping, tr.doc);
            if (touchesNumbering(tr))
              return { decorations: relabel(tr.doc, mapped), builds: value.builds + 1 };
            return mapped === value.decorations ? value : { ...value, decorations: mapped };
          },
        },
        props: {
          decorations: (state) => numberingKey.getState(state)?.decorations,
          clipboardTextSerializer: (_slice, view) => plainTextOf(view.state),
        },
      }),
    ];
  },
});

/**
 * Tiptap's ordered list with what numbering stores: `scheme` (null is decimal), `start` (null unless
 * it restarts) and `continues`. Typing "1. " still starts one; plain text pasted stays text (Tiptap's
 * own turns "1. …" lines into a list).
 */
export const NumberedList = OrderedList.extend({
  ...holdsSuggestions,
  addAttributes() {
    return {
      ...this.parent?.(),
      start: {
        default: null,
        parseHTML: (el: HTMLElement) =>
          el.hasAttribute("start") ? parseStart(Number(el.getAttribute("start"))) : null,
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.start == null ? {} : { start: attrs.start },
      },
      scheme: {
        default: null,
        parseHTML: (el: HTMLElement) => parseScheme(el.getAttribute("data-scheme")),
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.scheme ? { "data-scheme": attrs.scheme } : {},
      },
      continues: {
        default: false,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-continues") === "true",
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.continues ? { "data-continues": "true" } : {},
      },
    };
  },

  // Tiptap's leaves `start` off at 1: a restart at 1 stays one when copied into another document.
  renderHTML({ HTMLAttributes }) {
    return ["ol", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },

  addInputRules() {
    return [
      wrappingInputRule({
        find: orderedListInputRegex,
        type: this.type,
        getAttributes: (match) => ({
          start: Number(match[1]) === 1 ? null : parseStart(Number(match[1])),
        }),
        joinPredicate: (match, node) =>
          node.childCount + (parseStart(node.attrs.start) ?? 1) === Number(match[1]),
      }),
    ];
  },

  // In place of Tiptap's, which turns pasted lines of "1. …" into a list: Word's lists come in as lists (word-lists.ts).
  addProseMirrorPlugins() {
    let fromWord = false;
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html, view) => {
            const made = listsFromWord(html, parseScheme(view.state.doc.attrs.headingNumbering));
            fromWord = made !== html;
            return made;
          },
          transformPasted: (slice, view, plain) => {
            const pasted = fromWord ? besideText(slice, view.state) : slice;
            fromWord = false;
            return plain ? pasted : inOwnFormat(pasted, view.state);
          },
        },
      }),
    ];
  },
});

/**
 * A list pasted from Word into a line that has text goes beside the text, as in Word: its first item joined onto the
 * line would lose its number, and shift the others. In an item of a list, the pasted items join that list.
 */
function besideText(slice: Slice, state: EditorState): Slice {
  const { $from, $to } = state.selection;
  const isList = (node: ProseMirrorNode | null) => node?.type.name === "orderedList" || node?.type.name === "bulletList";
  const inItem = ($pos: ResolvedPos) => $pos.depth > 1 && $pos.node(-1).type.name === "listItem";
  const start = isList(slice.content.firstChild) && $from.parentOffset > 0 && !inItem($from);
  const end = isList(slice.content.lastChild) && $to.parentOffset < $to.parent.content.size && !inItem($to);
  return start || end ? new Slice(slice.content, start ? 0 : slice.openStart, end ? 0 : slice.openEnd) : slice;
}

/**
 * Paragraphs pasted into an empty line keep the first one's format too (a centered title, say), as in Google Docs:
 * poured into the line, it would take the line's. One paragraph alone is only its words, and in Suggesting the line
 * is left as it is.
 */
function inOwnFormat(slice: Slice, state: EditorState): Slice {
  const { empty, $from } = state.selection;
  const whole = slice.openStart === 1 && slice.content.childCount > 1 && slice.content.firstChild!.type.name === "paragraph";
  const line = empty && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0;
  return whole && line && !isSuggesting(state) ? new Slice(slice.content, 0, slice.openEnd) : slice;
}

/* ───────────────────────────── commands ───────────────────────────── */

/** The innermost item of an ordered list the position is in, with its list. */
function itemAt($pos: ResolvedPos) {
  for (let d = $pos.depth; d >= 2; d--) {
    if ($pos.node(d).type.name !== "listItem") continue;
    const list = $pos.node(d - 1);
    if (list.type.name !== "orderedList") continue;
    return {
      list,
      listPos: $pos.before(d - 1),
      listDepth: d - 1,
      itemPos: $pos.before(d),
      index: $pos.index(d - 1),
    };
  }
  return null;
}

/** The list the position numbers in: its innermost ordered list, or the list whose next level that is. */
function rootListAt($pos: ResolvedPos) {
  const found = itemAt($pos);
  if (!found) return null;
  let depth = found.listDepth;
  while (
    depth >= 2 &&
    $pos.node(depth - 1).type.name === "listItem" &&
    $pos.node(depth - 2).type.name === "orderedList"
  )
    depth -= 2;
  return { node: $pos.node(depth), pos: $pos.before(depth) };
}

/** The scheme the selection's numbered list is in, or null outside one. */
export function currentListScheme(editor: Editor): NumberingScheme | null {
  const root = rootListAt(editor.state.selection.$from);
  return root ? (parseScheme(root.node.attrs.scheme) ?? "decimal") : null;
}

/** True when the selection is in a numbered list. */
export const inNumberedList = (editor: Editor) => itemAt(editor.state.selection.$from) !== null;

/** Numbers the selection's list in a scheme, making it a numbered list first if it isn't one: one undo step. */
export function setListScheme(editor: Editor, scheme: NumberingScheme): boolean {
  const chain = editor.chain();
  if (!rootListAt(editor.state.selection.$from)) chain.toggleOrderedList();
  return chain
    .command(({ tr }) => {
      const root = rootListAt(tr.selection.$from);
      if (!root) return false;
      if (root.node.attrs.scheme !== scheme) tr.setNodeAttribute(root.pos, "scheme", scheme);
      return true;
    })
    .run();
}

/**
 * Restart numbering at the selection's item: at 1 from its list's first item, or from a later one by
 * splitting the list there into a new one that starts at 1. One undo step.
 */
export function restartNumbering(editor: Editor): boolean {
  return editor
    .chain()
    .command(({ tr }) => {
      const found = itemAt(tr.selection.$from);
      if (!found) return false;
      const attrs = { ...found.list.attrs, start: 1, continues: false };
      if (found.index > 0) tr.split(found.itemPos, 1, [{ type: found.list.type, attrs }]);
      else if (found.list.attrs.start !== 1 || found.list.attrs.continues)
        tr.setNodeMarkup(found.listPos, undefined, attrs);
      else return false;
      return true;
    })
    .run();
}

/** The selection's list numbers on from the previous list in its scheme. One undo step. */
export function continueNumbering(editor: Editor): boolean {
  return editor
    .chain()
    .command(({ tr }) => {
      const found = itemAt(tr.selection.$from);
      if (!found) return false;
      if (found.list.attrs.start == null && found.list.attrs.continues) return false;
      tr.setNodeMarkup(found.listPos, undefined, {
        ...found.list.attrs,
        start: null,
        continues: true,
      });
      return true;
    })
    .run();
}

/** How the document's headings are numbered: a scheme, or null for none. */
export const currentHeadingNumbering = (editor: Editor): NumberingScheme | null =>
  parseScheme(editor.state.doc.attrs.headingNumbering);

/** Numbers the headings in a scheme, or stops numbering them (null). One undo step. */
export const setHeadingNumbering = (editor: Editor, scheme: NumberingScheme | null) =>
  setDocAttribute(editor, "headingNumbering", scheme);
