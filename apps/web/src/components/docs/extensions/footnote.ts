import { FOOTNOTE, numberFootnotes, type FootnoteTree } from "@spector/core/docs";
import {
  Extension,
  InputRule,
  isMarkActive,
  Node,
  type AnyExtension,
  type Editor,
  type RawCommands,
} from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import {
  DOMParser as DocParser,
  DOMSerializer,
  Fragment,
  type Node as ProseMirrorNode,
  type ResolvedPos,
  type Schema,
} from "@tiptap/pm/model";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { AddMarkStep, AttrStep, RemoveMarkStep, type Step } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import StarterKit, { type StarterKitOptions } from "@tiptap/starter-kit";
import { holdsSuggestions } from "./suggestions";

/*
 * Footnotes (Task 17), in the text: `footnote`, an inline atom whose content is the note's own text, drawn where
 * it stands as its number. The note itself is drawn and edited at the foot of its page (footnotes.tsx), and every
 * change to it is an ordinary step inside this node, so it saves, undoes, is cut, pasted and deleted with the text
 * around it.
 *
 * - Numbers are the notes' order in the document (numberFootnotes in @spector/core/docs), kept in this plugin's
 *   state and drawn by the node view from a decoration. They're worked out again only when a change puts a note in
 *   or takes one out; typing only maps the notes' positions.
 * - A note is never changed from the text. ProseMirror's steps reach into an atom's content (bold over a passage
 *   would embolden the notes in it), so marks put on or taken off around a note are undone in it, in the same undo
 *   step; and everything that reads the text reads it through `textOf` and `outsideNotes`, which leave notes out.
 * - A note is hard to lose by accident. Backspace or Delete next to a reference selects it, and takes it out only
 *   when pressed again, as Word does (an empty note goes at once); typing with a reference selected goes after it;
 *   and it can't be dropped where a note isn't allowed (a code block).
 */

/** On a transaction sent from a note's own editor (footnote-editor.ts): its changes to the note are meant. */
export const FROM_NOTE = "spector:from-note";

/* ───────────────────────────── reading the text without its notes ───────────────────────────── */

export const isFootnote = (node: ProseMirrorNode) => node.type.name === FOOTNOTE;

/** Whether a node (a paragraph, a cell) has a note in it. */
export function holdsFootnote(node: ProseMirrorNode): boolean {
  let found = false;
  node.descendants((child) => {
    found ||= isFootnote(child);
    return !found;
  });
  return found;
}

type Visit = Parameters<ProseMirrorNode["nodesBetween"]>[2];

/** `nodesBetween` that visits a note's reference but never what's in the note. */
export function outsideNotes(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  visit: Visit,
  startPos = 0,
): void {
  doc.nodesBetween(
    from,
    to,
    (node, pos, parent, index) => {
      const into = visit(node, pos, parent, index);
      return isFootnote(node) ? false : into;
    },
    startPos,
  );
}

/**
 * `textBetween` without the notes' text. A `leaf` character stands for every position a note takes, so a place in
 * the text is still a place in the document by addition, as it is for a chip; a `leaf` function is asked about the
 * note as about any leaf.
 */
export function textOf(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  blockSeparator?: string | null,
  leaf?: string | null | ((node: ProseMirrorNode) => string),
): string {
  const leafText = typeof leaf === "function" ? leaf : null;
  const standIn = typeof leaf === "string" ? leaf : "";
  let text = "";
  let first = true;
  outsideNotes(doc, from, to, (node, pos) => {
    const atom = node.isLeaf || isFootnote(node);
    let piece = "";
    if (node.isText) piece = node.text!.slice(Math.max(from, pos) - pos, to - pos);
    else if (atom && leafText) piece = leafText(node);
    else if (atom && standIn)
      piece = standIn.repeat(Math.min(to, pos + node.nodeSize) - Math.max(from, pos));
    if (node.isBlock && ((node.isLeaf && piece) || node.isTextblock) && blockSeparator) {
      if (first) first = false;
      else text += blockSeparator;
    }
    text += piece;
  });
  return text;
}

/**
 * The editor's state as Tiptap's own readers should see it (which marks are on, which words make a link): its
 * notes' text left out, everything else the same. The state itself when it has no notes.
 */
export function bodyState(state: EditorState): EditorState {
  if (!footnotesOf(state).length) return state;
  const { doc } = state;
  const body = Object.create(doc, {
    nodesBetween: {
      value: (from: number, to: number, visit: Visit, startPos?: number) =>
        outsideNotes(doc, from, to, visit, startPos),
    },
    textBetween: {
      value: (from: number, to: number, separator?: string, leaf?: string) =>
        textOf(doc, from, to, separator, leaf),
    },
  }) as ProseMirrorNode;
  // A transaction made from it is the real state's.
  return Object.create(state, {
    doc: { value: body },
    tr: { get: () => state.tr },
  }) as EditorState;
}

/* ───────────────────────────── the numbers ───────────────────────────── */

/** A note in the document: where its reference is, and its number. */
export interface NoteAt {
  pos: number;
  node: ProseMirrorNode;
  number: number;
}

interface FootnotesState {
  /** Every note, in order: the same array until one moves, changes, comes or goes. */
  notes: readonly NoteAt[];
  decorations: DecorationSet;
  /** How many times the document was read for its notes: once on opening, then as notes come and go. */
  builds: number;
}

export const footnotesKey = new PluginKey<FootnotesState>("spector:docs:footnotes");

const NO_NOTES: readonly NoteAt[] = [];

/** The document's notes, in order. */
export const footnotesOf = (state: EditorState): readonly NoteAt[] =>
  footnotesKey.getState(state)?.notes ?? NO_NOTES;

/** The note whose reference is at `pos`, or null. */
export function footnoteAt(state: EditorState, pos: number): NoteAt | null {
  const notes = footnotesOf(state);
  let lo = 0;
  let hi = notes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const at = notes[mid]!;
    if (at.pos === pos) return at;
    if (at.pos < pos) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

const TREE: FootnoteTree<ProseMirrorNode, number> = {
  type: (node) => node.type.name,
  children: (node, at, visit) =>
    node.forEach((child, offset) => {
      if (!child.isText) visit(child, at + 1 + offset);
    }),
};

const readNotes = (doc: ProseMirrorNode): NoteAt[] =>
  numberFootnotes(doc, -1, TREE).map(({ number, node, at }) => ({ pos: at, node, number }));

/** A note's number where it's copied to the clipboard, which is given the node alone. */
const numbers = new WeakMap<ProseMirrorNode, number>();

const numberDecoration = ({ pos, node, number }: NoteAt) =>
  Decoration.node(pos, pos + node.nodeSize, {}, { number });

/** The numbers' decorations, keeping each one of `before` that still says the same. */
function renumber(
  doc: ProseMirrorNode,
  notes: readonly NoteAt[],
  before: DecorationSet,
): DecorationSet {
  const old = new Map(before.find().map((d) => [d.from, d]));
  const add: Decoration[] = [];
  for (const note of notes) {
    const kept = old.get(note.pos);
    if (kept && kept.to === note.pos + note.node.nodeSize && kept.spec.number === note.number)
      old.delete(note.pos);
    else add.push(numberDecoration(note));
  }
  if (!add.length && !old.size) return before;
  return before.remove([...old.values()]).add(doc, add);
}

function holdsNote(fragment: Fragment): boolean {
  let found = false;
  fragment.descendants((node) => {
    found ||= isFootnote(node);
    return !found;
  });
  return found;
}

/** Whether a transaction puts a note in, or takes one out (a change inside a note does neither). */
function movesNotes(tr: Transaction, notes: readonly NoteAt[]): boolean {
  if (
    tr.steps.some(
      (step) => "slice" in step && holdsNote((step.slice as { content: Fragment }).content),
    )
  )
    return true;
  return notes.some((note) => tr.mapping.mapResult(note.pos, 1).deletedAfter);
}

/**
 * The steps that put a mark on or took one off, a step's undo among them: ProseMirror makes one step of the several
 * that takes (its MarkSetStep, which it doesn't export), and says nothing of where it was in its map.
 */
export function markSteps(step: Step): (AddMarkStep | RemoveMarkStep)[] {
  if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return [step];
  const { steps } = step as { steps?: unknown };
  return Array.isArray(steps) ? (steps as Step[]).flatMap(markSteps) : [];
}

/** The part of the document a transaction changed, marks and attributes among it, in its new positions. */
function changedRange(tr: Transaction): { from: number; to: number } | null {
  let from = Infinity;
  let to = -Infinity;
  const take = (a: number, b: number, i: number) => {
    const after = tr.mapping.slice(i + 1);
    from = Math.min(from, after.map(a, -1));
    to = Math.max(to, after.map(b, 1));
  };
  tr.steps.forEach((step, i) => {
    for (const mark of markSteps(step)) take(mark.from, mark.to, i);
    if (step instanceof AttrStep) take(step.pos, step.pos + 1, i);
    step.getMap().forEach((_from, _to, a, b) => take(a, b, i));
  });
  return from <= to ? { from, to } : null;
}

/** The same notes after a change that brought and took none: their places mapped, and the changed ones read again. */
function mapNotes(tr: Transaction, notes: readonly NoteAt[]): readonly NoteAt[] {
  const range = changedRange(tr);
  if (!range) return notes;
  let same = true;
  const next = notes.map((note) => {
    const pos = tr.mapping.map(note.pos, 1);
    const near = pos <= range.to && pos + note.node.nodeSize >= range.from;
    const node = near ? tr.doc.nodeAt(pos) : note.node;
    if (pos === note.pos && node === note.node) return note;
    same = false;
    return { pos, node: node ?? note.node, number: note.number };
  });
  return same ? notes : next;
}

function applyNotes(tr: Transaction, value: FootnotesState): FootnotesState {
  if (!tr.docChanged) return value;
  if (movesNotes(tr, value.notes)) {
    const notes = readNotes(tr.doc);
    for (const { node, number } of notes) numbers.set(node, number);
    const mapped = value.decorations.map(tr.mapping, tr.doc);
    return { notes, decorations: renumber(tr.doc, notes, mapped), builds: value.builds + 1 };
  }
  if (!value.notes.length) return value;
  const notes = mapNotes(tr, value.notes);
  for (const { node, number } of notes) if (!numbers.has(node)) numbers.set(node, number);
  return { ...value, notes, decorations: value.decorations.map(tr.mapping, tr.doc) };
}

/* ───────────────────────────── a note is never changed from the text ───────────────────────────── */

/**
 * Marks the text's commands put on or took off across notes, undone inside those notes: the notes as they were, as
 * a step of the same undo. An undo or redo of such a change is put right the same way (taking a mark back off a
 * passage would take it off words in a note that had it first); one of the note's own bold is left alone.
 */
function keepNotes(
  transactions: readonly Transaction[],
  before: EditorState,
  after: EditorState,
): Transaction {
  const { tr } = after;
  const old = footnotesOf(before);
  if (!old.length) return tr;
  // Where marks changed, in the new document, and whether only a whole note inside counts.
  const spans: { from: number; to: number; whole: boolean }[] = [];
  transactions.forEach((tr, t) => {
    if (tr.getMeta(FROM_NOTE)) return;
    const whole = isHistoryTransaction(tr);
    tr.steps.forEach((step, i) => {
      for (const mark of markSteps(step)) {
        let from = tr.mapping.slice(i + 1).map(mark.from, 1);
        let to = tr.mapping.slice(i + 1).map(mark.to, -1);
        for (const later of transactions.slice(t + 1)) {
          from = later.mapping.map(from, 1);
          to = later.mapping.map(to, -1);
        }
        spans.push({ from, to, whole });
      }
    });
  });
  if (!spans.length) return tr;
  // From the last to the first, so each one's place stands while it's put back.
  for (const was of [...old].reverse()) {
    let { pos } = was;
    let gone = false;
    for (const t of transactions) {
      const at = t.mapping.mapResult(pos, 1);
      gone ||= at.deletedAfter;
      pos = at.pos;
    }
    const now = gone ? null : after.doc.nodeAt(pos);
    if (!now || !isFootnote(now) || now.content.eq(was.node.content)) continue;
    const end = pos + now.nodeSize;
    if (spans.some((s) => (s.whole ? s.from <= pos && s.to >= end : s.from < end && s.to > pos)))
      tr.replaceWith(pos + 1, end - 1, was.node.content);
  }
  return tr.docChanged ? tr.setMeta("preventAutolink", true) : tr;
}

/** After the reference of the note a place is in; null for a place in no note. */
function afterNote($pos: ResolvedPos): number | null {
  for (let depth = $pos.depth; depth > 0; depth--)
    if (isFootnote($pos.node(depth))) return $pos.after(depth);
  return null;
}

/**
 * The selection out of any note it got into (an undo puts the caret where its change was): after the reference.
 * Typing there would go into a note that isn't the one being edited, where it wouldn't be seen.
 */
function keepOut(tr: Transaction): Transaction | null {
  const { $anchor, $head } = tr.selection;
  const anchor = afterNote($anchor);
  const head = afterNote($head);
  if (anchor === null && head === null) return tr.docChanged ? tr : null;
  return tr.setSelection(TextSelection.create(tr.doc, anchor ?? $anchor.pos, head ?? $head.pos));
}

/* ───────────────────────────── its number in the text ───────────────────────────── */

const REFERENCE = "[data-footnote-ref]";

/** Raised off the line without making it taller, so a note never moves the lines around its reference. */
const REFERENCE_CLASS = [
  "cursor-pointer rounded-xs px-px text-[0.68em] text-cta-ink no-underline select-none hover:underline",
  "[&.ProseMirror-selectednode]:outline-2 [&.ProseMirror-selectednode]:outline-offset-1 [&.ProseMirror-selectednode]:outline-cta",
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cta",
].join(" ");

function sayNumber(dom: HTMLElement, number: number | undefined) {
  const text = number === undefined ? "" : String(number);
  if (dom.textContent !== text) dom.textContent = text;
  dom.setAttribute("aria-label", text ? `Footnote ${text}` : "Footnote");
}

const numberIn = (decorations: readonly Decoration[]): number | undefined => {
  for (const { spec } of decorations) if (typeof spec.number === "number") return spec.number;
  return undefined;
};

/**
 * Copies of a table's header rows, drawn again on each page the table runs on to (page-layout.ts), take their
 * numbers from the rows they copy.
 */
export function numberCopies(root: HTMLElement): void {
  const copies = root.querySelectorAll<HTMLElement>(`[data-page-clone] ${REFERENCE}`);
  const taken = new Map<Element, number>();
  for (const copy of copies) {
    const table = copy.closest("table");
    const row = copy.closest("[data-page-clone]");
    if (!table || !row) continue;
    // Each page's copies are the table's first rows, after the gap's own row.
    let gap = row.previousElementSibling;
    while (gap?.hasAttribute("data-page-clone")) gap = gap.previousElementSibling;
    const key = gap ?? row;
    const index = taken.get(key) ?? 0;
    taken.set(key, index + 1);
    const original = [...table.querySelectorAll<HTMLElement>(REFERENCE)].filter(
      (ref) => !ref.closest("[data-page-clone]"),
    )[index];
    if (original && copy.textContent !== original.textContent)
      copy.textContent = original.textContent;
  }
}

/** In text that can't be edited there's no caret to move onto a reference: each takes the keyboard itself. */
function referencesTakeKeys(view: EditorView) {
  for (const ref of view.dom.querySelectorAll<HTMLElement>(REFERENCE))
    if (view.editable) ref.removeAttribute("tabindex");
    else if (!ref.closest("[data-page-clone]")) ref.tabIndex = 0;
}

/* ───────────────────────────── the clipboard ───────────────────────────── */

/** A note's text as HTML, for the clipboard's own copy of the reference. */
function noteHtml(content: Fragment, schema: Schema): string {
  const box = document.createElement("div");
  box.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(content));
  return box.innerHTML;
}

/** A note's text back from that: read as any pasted HTML is, so only what a note may hold comes in. */
function noteContent(html: string, schema: Schema): Fragment {
  const type = schema.nodes[FOOTNOTE];
  if (!type || !html) return Fragment.empty;
  // A document of its own: nothing in it loads or runs.
  const { body } = new DOMParser().parseFromString(html, "text/html");
  return DocParser.fromSchema(schema).parse(body, {
    topNode: type.create(),
    preserveWhitespace: "full",
  }).content;
}

/** A header, a footer and a note hold no notes: pasted there, a passage leaves its own out, their numbers too. */
export const NotesLeftOut = Extension.create({
  name: "notesLeftOut",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          transformPastedHTML(html) {
            if (!html.includes("data-footnote")) return html;
            const { body } = new DOMParser().parseFromString(html, "text/html");
            for (const ref of body.querySelectorAll("sup[data-footnote]")) ref.remove();
            return body.innerHTML;
          },
        },
      }),
    ];
  },
});

/* ───────────────────────────── the node ───────────────────────────── */

declare module "@tiptap/core" {
  interface EditorEvents {
    /** A reference was clicked, or Enter pressed on one: its note is to be opened (footnotes.tsx). */
    footnoteOpen: { pos: number };
  }
}

export interface FootnoteOptions {
  /** Goes to the note whose reference is at `pos`: by default, says so to whoever draws the notes. */
  open: (pos: number, editor: Editor) => void;
}

/** The reference that's selected, or null. */
const selectedReference = (state: EditorState): NodeSelection | null =>
  state.selection instanceof NodeSelection && isFootnote(state.selection.node)
    ? state.selection
    : null;

/** The caret after the selected reference. */
const caretAfter = (state: EditorState, selected: NodeSelection) =>
  state.tr.setSelection(TextSelection.create(state.doc, selected.to));

const plainKey = (event: KeyboardEvent | MouseEvent) =>
  !event.metaKey && !event.ctrlKey && !event.altKey;

export const Footnote = Node.create<FootnoteOptions>({
  name: FOOTNOTE,
  // Before Superscript's reading of <sup>, and before the keymaps that would delete or type over a reference.
  priority: 1050,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  // A copy that starts or ends with one is the note, not its text.
  isolating: true,
  content: "(text | hardBreak)*",
  marks: "bold italic underline link",

  addOptions() {
    return { open: (pos: number, editor: Editor) => void editor.emit("footnoteOpen", { pos }) };
  },

  parseHTML() {
    return [
      {
        tag: "sup[data-footnote]",
        priority: 100,
        getContent: (dom, schema) =>
          noteContent((dom as HTMLElement).dataset.footnote ?? "", schema),
      },
    ];
  },

  // On the clipboard: its number, as any other app shows it, the note itself where only a document looks.
  renderHTML({ node }) {
    return [
      "sup",
      { "data-footnote": noteHtml(node.content, node.type.schema) },
      String(numbers.get(node) ?? "*"),
    ];
  },

  /**
   * What Tiptap's typing rules (**bold**) read for it: a character for each end of the node, its own text after
   * them, so what they match is where they think it is.
   */
  renderText() {
    return "￼￼";
  },

  addNodeView() {
    return ({ node, decorations }) => {
      const dom = document.createElement("sup");
      dom.dataset.footnoteRef = "";
      dom.className = REFERENCE_CLASS;
      dom.setAttribute("role", "doc-noteref");
      dom.contentEditable = "false";
      if (!this.editor.isEditable) dom.tabIndex = 0;
      sayNumber(dom, numberIn(decorations as unknown as readonly Decoration[]));
      return {
        dom,
        // Its text is drawn elsewhere: a change to it draws nothing here.
        update: (next, outer) => {
          if (next.type !== node.type) return false;
          sayNumber(dom, numberIn(outer));
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },

  addProseMirrorPlugins() {
    const { editor, options } = this;
    const open = (pos: number) => {
      options.open(pos, editor);
      return true;
    };
    return [
      new Plugin<FootnotesState>({
        key: footnotesKey,
        state: {
          init: (_, { doc }) => {
            const notes = readNotes(doc);
            for (const { node, number } of notes) numbers.set(node, number);
            return {
              notes,
              decorations: DecorationSet.create(doc, notes.map(numberDecoration)),
              builds: 1,
            };
          },
          apply: applyNotes,
        },
        appendTransaction: (transactions, before, after) =>
          keepOut(keepNotes(transactions, before, after)),
        view: (first) => {
          let { editable } = first;
          return {
            update: (view, prev) => {
              const now = footnotesKey.getState(view.state);
              const was = footnotesKey.getState(prev);
              if (view.editable !== editable || (!view.editable && now !== was)) {
                editable = view.editable;
                referencesTakeKeys(view);
              }
              if (now?.builds !== was?.builds) numberCopies(view.dom);
            },
          };
        },
        props: {
          decorations: (state) => footnotesKey.getState(state)?.decorations,

          handleKeyDown: (view, event) => {
            const { state } = view;
            const selected = selectedReference(state);
            if (selected) {
              if (event.key === "Enter" && plainKey(event) && !event.shiftKey)
                return open(selected.from);
              // What's typed or composed goes after it, never over it.
              const types = event.key.length === 1 && !event.metaKey && !event.ctrlKey;
              if (types || event.key === "Process" || event.isComposing)
                view.dispatch(caretAfter(state, selected));
              return false;
            }
            if ((event.key !== "Backspace" && event.key !== "Delete") || !state.selection.empty)
              return false;
            const { $head } = state.selection;
            const beside = event.key === "Backspace" ? $head.nodeBefore : $head.nodeAfter;
            if (!beside || !isFootnote(beside) || beside.content.size === 0) return false;
            const at = event.key === "Backspace" ? $head.pos - beside.nodeSize : $head.pos;
            view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, at)));
            return true;
          },

          // Pasted with a reference selected (an arrow key onto it selects it): after it, as typing is.
          handlePaste: (view) => {
            const selected = selectedReference(view.state);
            if (selected) view.dispatch(caretAfter(view.state, selected));
            return false;
          },

          // Dropped on code, which holds no notes, a passage would lose its own: it stays where it was.
          handleDrop: (view, event, slice) => {
            if (!holdsNote(slice.content)) return false;
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            return Boolean(at && view.state.doc.resolve(at.pos).parent.type.spec.code);
          },

          handleDOMEvents: {
            // Text that can't be edited runs no keymap, but it does run this.
            keydown: (view, event) => {
              if (view.editable || (event.key !== "Enter" && event.key !== " ")) return false;
              if (!plainKey(event) || event.shiftKey) return false;
              const pos = referenceAt(view, event.target);
              if (pos === null) return false;
              event.preventDefault();
              return open(pos);
            },
            click: (view, event) => {
              if (event.button !== 0 || event.shiftKey || !plainKey(event)) return false;
              const pos = referenceAt(view, event.target);
              return pos === null ? false : open(pos);
            },
          },
        },
      }),
    ];
  },
});

/** Where the reference an event is on stands in the document: null for one on no reference. */
function referenceAt(view: EditorView, target: EventTarget | null): number | null {
  const ref = target instanceof Element ? target.closest<HTMLElement>(REFERENCE) : null;
  if (!ref || !view.dom.contains(ref) || ref.closest("[data-page-clone]")) return null;
  // The reference's own element counts as inside the note (it has content): its start is a place before that.
  const inside = view.posAtDOM(ref, 0);
  for (const pos of [inside - 1, inside]) {
    const node = pos >= 0 ? view.state.doc.nodeAt(pos) : null;
    if (node && isFootnote(node)) return pos;
  }
  return null;
}

/* ───────────────────────────── commands ───────────────────────────── */

/** Where Insert > Footnote puts a reference: at the caret, or after what's selected. Null where none is allowed. */
function placeFor(state: EditorState): number | null {
  const type = state.schema.nodes[FOOTNOTE];
  if (!type) return null;
  const { selection } = state;
  const $end = selection.$to.parent.inlineContent
    ? selection.$to
    : TextSelection.near(selection.$to, -1).$to;
  const index = $end.index();
  return $end.parent.canReplaceWith(index, index, type) ? $end.pos : null;
}

/** Whether a note can go in where the selection is: not in a code block. */
export const canInsertFootnote = (state: EditorState) => placeFor(state) !== null;

/**
 * Puts an empty note's reference in, at the caret or after what's selected (never in its place), as its own undo
 * step, with the caret after it. Where the reference is, or null where a note isn't allowed.
 */
export function insertFootnote(editor: Editor): number | null {
  const { state, view } = editor;
  const at = placeFor(state);
  if (at === null) return null;
  const marks = state.doc
    .resolve(at)
    .marks()
    .filter((mark) => mark.type.name !== "link");
  const note = state.schema.nodes[FOOTNOTE]!.create(null, null, marks);
  const tr = closeHistory(state.tr.insert(at, note));
  tr.setSelection(TextSelection.create(tr.doc, at + note.nodeSize));
  if (state.storedMarks) tr.setStoredMarks(state.storedMarks);
  view.dispatch(tr);
  // What's typed in it is its own step too.
  view.dispatch(closeHistory(view.state.tr));
  return at;
}

/** Whether a mark is on all of the selected text, its notes' own text aside. */
export const isMarkOn = (state: EditorState, name: string, attributes = {}): boolean =>
  isMarkActive(bodyState(state), name, attributes);

/* ───────────────────────────── Tiptap's own, kept out of notes ───────────────────────────── */

/** Bold, a font, a highlight: on or off by the text's own words, whatever the notes among them have. */
export const MarksOutsideNotes = Extension.create({
  name: "marksOutsideNotes",
  // After Tiptap's own commands, whose toggleMark this replaces.
  priority: 1,
  addCommands() {
    return {
      toggleMark:
        (mark, attributes = {}, options = {}) =>
        ({ state, commands }) =>
          isMarkActive(bodyState(state), mark, attributes)
            ? commands.unsetMark(mark, options)
            : commands.setMark(mark, attributes),
    };
  },
});

/** Links made of what's typed: where the words are by the document, not by text a note adds to the line. */
const linksOutsideNotes = (link: AnyExtension): AnyExtension =>
  link.extend({
    addProseMirrorPlugins() {
      const plugins: Plugin[] = this.parent?.() ?? [];
      return plugins.map((plugin) => {
        const append = plugin.spec.appendTransaction;
        if (!append) return plugin;
        return new Plugin({
          ...plugin.spec,
          appendTransaction: (transactions, before, after) =>
            append.call(plugin, transactions, before, bodyState(after)),
        });
      });
    },
  });

/** Whether any of the blocks in [from, to] has a note in it. */
function blocksHoldNotes(doc: ProseMirrorNode, from: number, to: number): boolean {
  let found = false;
  doc.nodesBetween(from, to, (node) => {
    if (node.isTextblock) found ||= holdsFootnote(node);
    return !found && !node.isTextblock;
  });
  return found;
}

/** Code holds no notes: a passage with one isn't made code, which would delete it. */
const codeOutsideNotes = (code: AnyExtension): AnyExtension =>
  code.extend({
    addCommands() {
      const commands = this.parent?.() as Pick<RawCommands, "setCodeBlock" | "toggleCodeBlock">;
      const sparing =
        (command: RawCommands["setCodeBlock"]): RawCommands["setCodeBlock"] =>
        (attributes) =>
        (props) => {
          const { from, to } = props.state.selection;
          return !blocksHoldNotes(props.state.doc, from, to) && command(attributes)(props);
        };
      return {
        ...commands,
        setCodeBlock: sparing(commands.setCodeBlock),
        toggleCodeBlock: sparing(commands.toggleCodeBlock),
      };
    },
    addInputRules() {
      const rules: InputRule[] = this.parent?.() ?? [];
      return rules.map(
        (rule) =>
          new InputRule({
            find: rule.find,
            undoable: rule.undoable,
            handler: (props) =>
              blocksHoldNotes(props.state.doc, props.range.from, props.range.to)
                ? null
                : rule.handler(props),
          }),
      );
    },
  });

/** StarterKit's nodes that hold paragraphs: a whole paragraph or item in them can be suggested in or out. */
const HOLDERS = new Set(["doc", "blockquote", "bulletList", "listItem"]);

/** Tiptap's StarterKit, for text that has notes in it. */
export const bodyKit = (options: Partial<StarterKitOptions>) =>
  StarterKit.configure(options).extend({
    addExtensions() {
      return (this.parent?.() ?? []).map((extension) => {
        if (HOLDERS.has(extension.name)) return extension.extend(holdsSuggestions);
        if (extension.name === "link") return linksOutsideNotes(extension);
        return extension.name === "codeBlock" ? codeOutsideNotes(extension) : extension;
      });
    },
  });
