import { chipOf, OBJ, SMART_KINDS, type Sentence, type SmartChip, type SmartKind, type Span } from "@/lib/smart/chips";
import type { Reading } from "@/lib/smart/recognize";
import { baseKeymap, chainCommands, splitBlock } from "@tiptap/pm/commands";
import { closeHistory, history, isHistoryTransaction, redo, undo } from "@tiptap/pm/history";
import { keydownHandler } from "@tiptap/pm/keymap";
import { DOMSerializer, Fragment, Schema, Slice, type Mark, type Node as DocNode } from "@tiptap/pm/model";
import { EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Command, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, EditorView, type NodeView } from "@tiptap/pm/view";

/*
 * The chat box's text, with chips in it: ProseMirror, which Docs already ships, holding lines of words and chips and
 * nothing else. It turns words into chips as they're finished (`hooks.read` says which), each as a step of its own, so
 * Undo or Backspace gives the words back and they are then left alone. It knows nothing of names or functions: the box
 * decides those, and draws what goes inside a chip and after the last word (portals into `icon` and `tail`).
 *
 * Loaded after the page (smart-field.tsx): until then the box is a plain text field.
 */

/** Docs' own chip on the clipboard (docs/extensions/mention.ts). There a person is a colleague, so anyone else is only a name. */
const CLIP = 'span[data-type="mention"]';
const CLIP_CONTACT = "contact";
const LONGEST_LABEL = 200;

const isKind = (value: string | null): value is SmartKind => value !== null && (SMART_KINDS as readonly string[]).includes(value);

function chipFromClip(el: HTMLElement): SmartChip | null {
  const said = el.getAttribute("data-kind");
  const kind = said === CLIP_CONTACT ? "person" : said;
  const label = (el.getAttribute("data-label") ?? el.textContent ?? "").replaceAll(OBJ, "").replace(/\s+/g, " ").trim();
  if (!isKind(kind) || !label || label.length > LONGEST_LABEL) return null;
  return chipOf({ kind, label, id: el.getAttribute("data-id"), date: el.getAttribute("data-date"), time: el.getAttribute("data-time"), part: el.getAttribute("data-part") });
}

const clipAttrs = (chip: SmartChip, kind: string): Record<string, string> => ({
  "data-type": "mention",
  "data-kind": kind,
  "data-label": chip.label,
  ...(chip.id ? { "data-id": chip.id } : {}),
  ...(chip.date ? { "data-date": chip.date } : {}),
  ...(chip.time ? { "data-time": chip.time } : {}),
  ...(chip.part ? { "data-part": chip.part } : {}),
});

export const schema = new Schema({
  nodes: {
    doc: { content: "line+" },
    line: { content: "(text | chip)*", toDOM: () => ["p", 0], parseDOM: [{ tag: "p" }, { tag: "div" }, { tag: "li" }] },
    text: {},
    chip: {
      inline: true,
      atom: true,
      attrs: { kind: {}, id: { default: null }, label: {}, date: { default: null }, time: { default: null }, part: { default: null }, raw: { default: "" } },
      leafText: (node) => String(node.attrs.label),
      toDOM: (node) => ["span", clipAttrs(node.attrs as SmartChip, String(node.attrs.kind)), String(node.attrs.label)],
      // Anything that isn't a chip we'd make reads as its words.
      parseDOM: [{ tag: CLIP, getAttrs: (el) => chipFromClip(el) ?? false }],
    },
  },
  marks: {
    /** Pasted in, and longer than something said. It looks like any other words, and goes wherever they do: through Undo, a cut, and a sentence brought back. */
    pasted: { inclusive: false, toDOM: () => ["span", 0] },
  },
  topNode: "doc",
});

const PASTED = schema.marks.pasted!.create();
const chipNode = (chip: SmartChip, marks: readonly Mark[] = []) => schema.nodes.chip!.create(chip, null, marks);
const lineOf = (content: DocNode[]) => schema.nodes.line!.create(null, content);
const clean = (text: string) => text.replaceAll(OBJ, "").replace(/\r\n?/g, "\n").replace(/\t/g, "  ");

// ---------------------------------------------------------------------------------------------------------------------
// The sentence and the document are the same thing: a place in one is a place in the other.

export function sentenceOf(doc: DocNode): Sentence {
  let scan = "";
  const chips: { at: number; chip: SmartChip }[] = [];
  const pasted: Span[] = [];
  doc.forEach((line, _offset, i) => {
    if (i > 0) scan += "\n";
    line.forEach((node) => {
      const from = scan.length;
      if (node.isText) scan += node.text;
      else {
        chips.push({ at: from, chip: { ...(node.attrs as SmartChip) } });
        scan += OBJ;
      }
      if (!PASTED.isInSet(node.marks)) return;
      // The lines of one paste are one stretch.
      const last = pasted.at(-1);
      if (last && /^\n*$/.test(scan.slice(last.to, from))) last.to = scan.length;
      else pasted.push({ from, to: scan.length });
    });
  });
  return { scan, chips, ...(pasted.length > 0 ? { pasted } : {}) };
}

export function docOf(s: Sentence): DocNode {
  const pasted = s.pasted ?? [];
  let [next, start] = [0, 0];
  const lines = s.scan.split("\n").map((line) => {
    const end = start + line.length;
    // The line, cut where a pasted stretch begins or ends in it.
    const cuts = [start, ...pasted.flatMap((p) => [p.from, p.to]).filter((at) => at > start && at < end), end].sort((a, b) => a - b);
    const nodes = cuts.slice(1).flatMap((to, i) => {
      const from = cuts[i]!;
      const marks = pasted.some((p) => p.from <= from && p.to >= to) ? [PASTED] : [];
      return s.scan
        .slice(from, to)
        .split(new RegExp(`(${OBJ})`))
        .flatMap((piece) => {
          if (piece !== OBJ) return piece ? [schema.text(piece, marks)] : [];
          const chip = s.chips[next++]?.chip;
          return chip ? [chipNode(chip, marks)] : [];
        });
    });
    start = end + 1;
    return lineOf(nodes);
  });
  return schema.nodes.doc!.create(null, lines);
}

/** Where a place in the sentence is in the document: a line break is one character there and two places here. */
export const posAt = (scan: string, offset: number) => offset + 1 + (scan.slice(0, offset).match(/\n/g)?.length ?? 0);
const offsetAt = (doc: DocNode, pos: number) => {
  const $pos = doc.resolve(Math.max(1, Math.min(pos, doc.content.size - 1)));
  return $pos.pos - 1 - $pos.index(0);
};

// ---------------------------------------------------------------------------------------------------------------------

/** Where the caret is, or what is selected; `chip` is the place of a chip that is selected as one thing. */
export interface Caret {
  from: number;
  to: number;
  chip: number | null;
}

export type ChipTone = "warn" | "problem" | "off" | "open";

/** What is drawn over the text. */
export interface Drawn {
  tones: readonly { at: number; tone: ChipTone }[];
  /** An @ and what is typed after it. */
  query: { from: number; to: number } | null;
  /** Something stands after the last word (drawn into `tail`). */
  tail: boolean;
}

export const NOTHING_DRAWN: Drawn = { tones: [], query: null, tail: false };

/** A chip as it stands in the page: the box draws its icon into `icon`. */
export interface ChipSpot {
  key: number;
  icon: HTMLElement;
  chip: SmartChip;
}

export interface EditorHooks {
  /** Which words are chips, after each change and once more when the person pauses. */
  read: (s: Sentence, r: { caret: number; settled: boolean; dismissed: ReadonlySet<string> }) => Reading;
  onChange: (s: Sentence, caret: Caret) => void;
  /** The person paused, and what was said has been read as finished. */
  onPause: () => void;
  /** A key, before the text gets it. True when the box took it. */
  onKey: (e: KeyboardEvent, caret: Caret) => boolean;
  /** Text or files pasted. True when the box took them. */
  onPaste: (text: string, files: File[]) => boolean;
  onSpots: (spots: readonly ChipSpot[]) => void;
  /** A chip was clicked, or Enter was pressed with it selected. */
  onOpen: (at: number, by: "pointer" | "keyboard") => void;
  onFocus: (focused: boolean) => void;
  /** This person is a colleague: Docs has a chip for them. */
  colleague: (id: string) => boolean;
}

/** What an editor leaves behind for the next one to go on from: the text with its Undo and its caret, and the words that are only words. */
export interface Left {
  state: EditorState;
  plain: readonly string[];
}

/** How long a pause is: the word at the caret is then finished. */
export const PAUSE = 550;
/** Longer than this, pasted words are kept marked: they may be a text to read, and not what the person says (`quotedIn`). */
export const QUOTED = 200;

/** How far the line being written keeps from the top and bottom of a box that scrolls (smart.css fades them). */
const EDGE = 26;

/** Our own change: nothing is read again after it. */
const OURS = "spector:ours";
const DRAWN = new PluginKey<DecorationSet>("spectorDrawn");
/** What is drawn over the text, kept where it stands as the text changes. */
const drawing = new Plugin<DecorationSet>({
  key: DRAWN,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, held) => {
      const marks = tr.getMeta(DRAWN) as Decoration[] | undefined;
      return marks ? DecorationSet.create(tr.doc, marks) : held.map(tr.mapping, tr.doc);
    },
  },
  props: { decorations: (state) => DRAWN.getState(state) },
});

const said = (raw: string) => raw.toLowerCase().replace(/^@/, "");

export class SmartEditor {
  readonly view: EditorView;
  /** Stands after the last word while there is something to put there. */
  readonly tail: HTMLElement;
  hooks: EditorHooks;
  private readonly spots = new Map<number, ChipSpot>();
  private readonly dismissed = new Set<string>();
  private nextKey = 1;
  private pause: ReturnType<typeof setTimeout> | undefined;
  private drawn = JSON.stringify(NOTHING_DRAWN);
  private told = false;

  constructor(mount: HTMLElement, hooks: EditorHooks, start: Sentence, r: { caret?: { from: number; to: number }; left?: Left } = {}) {
    this.hooks = hooks;
    this.tail = document.createElement("span");
    this.tail.className = "smart-tail";
    for (const words of r.left?.plain ?? start.plain ?? []) this.dismissed.add(words);
    this.view = new EditorView(mount, {
      state: r.left?.state ?? this.stateOf(start, r.caret),
      dispatchTransaction: (tr) => this.apply(tr),
      nodeViews: { chip: (node, _view, getPos) => this.chipView(node, getPos) },
      handleKeyDown: (_view, e) => this.key(e),
      handlePaste: (_view, e) => this.paste(e),
      handleScrollToSelection: () => this.showCaret(),
      clipboardTextParser: (text) => slice(text),
      // Dropped, or pasted with chips in it. What is only moved about in here stays what it was.
      transformPasted: (put) => (this.view.dragging ? put : marked(put)),
      clipboardTextSerializer: (copied) => copied.content.textBetween(0, copied.content.size, "\n"),
      clipboardSerializer: this.clipboard(),
      handleDOMEvents: {
        focus: () => void this.hooks.onFocus(true),
        blur: () => void this.hooks.onFocus(false),
        compositionend: () => void setTimeout(() => this.look(false), 60),
      },
    });
  }

  destroy() {
    clearTimeout(this.pause);
    this.view.destroy();
  }

  /** What is here, for the editor that takes its place. Nothing drawn over it goes along: that is this one's. */
  leave(): Left {
    const { state } = this.view;
    return { state: state.apply(state.tr.setMeta(DRAWN, [])), plain: [...this.dismissed] };
  }

  get sentence(): Sentence {
    const s = sentenceOf(this.view.state.doc);
    return this.dismissed.size > 0 ? { ...s, plain: [...this.dismissed] } : s;
  }

  get caret(): Caret {
    const { selection, doc } = this.view.state;
    const from = offsetAt(doc, selection.from);
    return { from, to: offsetAt(doc, selection.to), chip: selection instanceof NodeSelection ? from : null };
  }

  focus() {
    this.view.focus();
  }

  /** Starts over with this sentence, the caret after it: what was there can't be undone back in. */
  reset(s: Sentence) {
    clearTimeout(this.pause);
    this.dismissed.clear();
    for (const words of s.plain ?? []) this.dismissed.add(words);
    this.view.updateState(this.stateOf(s));
    this.drawn = JSON.stringify(NOTHING_DRAWN);
    this.hooks.onChange(this.sentence, this.caret);
  }

  /** Puts words or chips in place of a stretch of the sentence, as one step, the caret after them. */
  replace(from: number, to: number, content: readonly (string | SmartChip)[]) {
    const { scan } = this.sentence;
    const nodes = content.flatMap((c) => (typeof c === "string" ? (c ? [schema.text(clean(c).replaceAll("\n", " "))] : []) : [chipNode(c)]));
    const tr = closeHistory(this.view.state.tr);
    const at = posAt(scan, from);
    tr.replaceWith(at, posAt(scan, to), nodes);
    tr.setSelection(TextSelection.create(tr.doc, at + nodes.reduce((n, x) => n + x.nodeSize, 0)));
    this.view.dispatch(tr.setMeta(OURS, true));
    this.view.dispatch(closeHistory(this.view.state.tr).setMeta(OURS, true));
    this.showCaret();
    this.rest();
  }

  /** Puts words at the end as if they were typed there: the names in them become chips as they're finished. A caret at the end goes along, and one anywhere else stays. */
  append(text: string) {
    const { state } = this.view;
    this.view.dispatch(state.tr.insertText(text, state.doc.content.size - 1));
    this.showCaret();
  }

  select(from: number, to = from) {
    const { scan } = this.sentence;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, posAt(scan, from), posAt(scan, to))));
  }

  /** Leaves these words as words from now on. */
  dismiss(words: string) {
    this.dismissed.add(said(words));
  }

  /** Reads what is there again: the names, or the books, have come. */
  reread() {
    this.look(false);
    this.rest();
  }

  /** Reads what is there as finished, wherever the caret is: before it's sent. */
  finish(): Sentence {
    clearTimeout(this.pause);
    this.look(true, -1);
    return this.sentence;
  }

  /** Where a place in the sentence is on the screen. */
  rectAt(offset: number): DOMRect {
    const { scan } = this.sentence;
    const { left, top, bottom } = this.view.coordsAtPos(posAt(scan, Math.min(offset, scan.length)));
    return new DOMRect(left, top, 0, bottom - top);
  }

  /** The chip at a place in the sentence, as it's drawn. */
  chipAt(offset: number): HTMLElement | null {
    const el = this.view.nodeDOM(posAt(this.sentence.scan, offset));
    return el instanceof HTMLElement ? el : null;
  }

  draw(d: Drawn) {
    const now = JSON.stringify(d);
    if (now === this.drawn) return;
    this.drawn = now;
    const { scan } = this.sentence;
    const { doc } = this.view.state;
    const marks = d.tones.flatMap(({ at, tone }) => (scan[at] === OBJ ? [Decoration.node(posAt(scan, at), posAt(scan, at) + 1, { class: `is-${tone}` })] : []));
    if (d.query && d.query.to <= scan.length) marks.push(Decoration.inline(posAt(scan, d.query.from), posAt(scan, d.query.to), { class: "smart-query" }));
    // The box draws it and answers its clicks; the caret stays before it.
    if (d.tail) marks.push(Decoration.widget(doc.content.size - 1, this.tail, { side: 1, key: "tail", ignoreSelection: true, stopEvent: () => true }));
    this.view.dispatch(this.view.state.tr.setMeta(DRAWN, marks).setMeta(OURS, true));
  }

  // -------------------------------------------------------------------------------------------------------------------

  private stateOf(s: Sentence, caret?: { from: number; to: number }): EditorState {
    const doc = docOf(s);
    const { scan } = sentenceOf(doc);
    const at = (offset: number) => posAt(scan, Math.max(0, Math.min(offset, scan.length)));
    return EditorState.create({
      doc,
      selection: TextSelection.create(doc, at(caret?.from ?? scan.length), at(caret?.to ?? scan.length)),
      plugins: [history({ newGroupDelay: 500 }), drawing],
    });
  }

  private apply(tr: Transaction) {
    const before = tr.docChanged && isHistoryTransaction(tr) ? this.sentence : null;
    this.view.updateState(this.view.state.apply(tr));
    if (!tr.docChanged && !tr.selectionSet) return;
    // Undoing a chip says its words are words; doing it again takes that back.
    if (before) this.learnFrom(before, this.sentence);
    this.told = false;
    if (tr.docChanged && !tr.getMeta(OURS) && !before) {
      if (!this.sentence.scan.trim()) this.dismissed.clear();
      this.look(false);
      this.rest();
    }
    // Making the chips has said it already.
    if (!this.told) this.tell();
  }

  private tell() {
    this.told = true;
    this.hooks.onChange(this.sentence, this.caret);
  }

  private learnFrom(before: Sentence, after: Sentence) {
    const count = (s: Sentence, chip: SmartChip) => s.chips.filter((c) => c.chip.raw === chip.raw && c.chip.label === chip.label).length;
    for (const { chip } of before.chips) if (chip.raw && count(after, chip) < count(before, chip)) this.dismissed.add(said(chip.raw));
    for (const { chip } of after.chips) if (chip.raw && count(after, chip) > count(before, chip)) this.dismissed.delete(said(chip.raw));
  }

  private rest() {
    clearTimeout(this.pause);
    this.pause = setTimeout(() => this.look(true), PAUSE);
  }

  /** Reads the sentence and makes the chips it finds, as one step that Undo takes back by itself. */
  private look(settled: boolean, caret?: number) {
    if (this.view.isDestroyed || this.view.composing || (!this.view.state.selection.empty && caret === undefined)) return;
    let step: Transaction | null = null;
    // One chip can say what the rest is: "Call Dana today" books something once Dana is somebody.
    for (let pass = 0; pass < 3; pass++) {
      const tr = this.chips(settled, caret ?? this.caret.from);
      if (!tr) break;
      if (step) tr.setMeta("appendedTransaction", step);
      else closeHistory(tr);
      step = tr;
      this.view.dispatch(tr.setMeta(OURS, true));
    }
    if (step) this.view.dispatch(closeHistory(this.view.state.tr).setMeta(OURS, true));
    if (settled) this.hooks.onPause();
  }

  private chips(settled: boolean, caret: number): Transaction | null {
    const { state } = this.view;
    const s = this.sentence;
    const { found, strangers } = this.hooks.read(s, { caret, settled, dismissed: this.dismissed });
    const make = found.filter((f) => !s.scan.slice(f.from, f.to).includes("\n"));
    const open = s.chips.filter(({ at }) => strangers.includes(at) && !make.some((f) => at >= f.from && at < f.to));
    if (make.length + open.length === 0) return null;
    // A chip made of pasted words is still among them.
    const marksIn = (from: number, to: number) => (s.pasted?.some((p) => p.from <= from && p.to >= to) ? [PASTED] : []);
    const edits = [
      ...make.map((f) => ({ from: f.from, to: f.to, node: chipNode(f.chip, marksIn(f.from, f.to)) })),
      ...open.map(({ at, chip }) => ({ from: at, to: at + 1, node: schema.text(chip.raw, marksIn(at, at + 1)) })),
    ].sort((a, b) => b.from - a.from);
    const tr = state.tr;
    for (const e of edits) tr.replaceWith(posAt(s.scan, e.from), posAt(s.scan, e.to), e.node);
    return tr;
  }

  private key(e: KeyboardEvent): boolean {
    if (e.isComposing || this.view.composing) return false;
    const caret = this.caret;
    if (e.key === "Enter" && !e.shiftKey && caret.chip !== null) {
      this.hooks.onOpen(caret.chip, "keyboard");
      return true;
    }
    if (this.hooks.onKey(e, caret)) return true;
    return this.keys(this.view, e);
  }

  /** Behind a chip made from words, Backspace gives the words back. One that was picked is selected first, then removed. */
  private readonly unchip: Command = (state, dispatch) => {
    const { selection, tr } = state;
    const chip = selection.empty ? selection.$from.nodeBefore : null;
    if (chip?.type.name !== "chip") return false;
    const from = selection.from - 1;
    const { raw } = chip.attrs as SmartChip;
    if (!raw) dispatch?.(tr.setSelection(NodeSelection.create(state.doc, from)));
    else {
      this.dismissed.add(said(raw));
      dispatch?.(closeHistory(tr.replaceWith(from, from + 1, schema.text(raw, chip.marks))).setMeta(OURS, true));
    }
    return true;
  };

  /** A whole chip goes at once, with the word keys and with Delete. */
  private readonly dropChip =
    (forward: boolean): Command =>
    (state, dispatch) => {
      const { selection, tr } = state;
      const chip = selection.empty ? (forward ? selection.$from.nodeAfter : selection.$from.nodeBefore) : null;
      if (chip?.type.name !== "chip") return false;
      dispatch?.(tr.delete(forward ? selection.from : selection.from - 1, forward ? selection.from + 1 : selection.from));
      return true;
    };

  private readonly keys = keydownHandler({
    ...baseKeymap,
    // Enter alone sends: the box takes it. With Shift it is a new line, as it always was here.
    Enter: () => true,
    "Shift-Enter": splitBlock,
    Backspace: chainCommands(this.unchip, baseKeymap.Backspace!),
    "Alt-Backspace": this.dropChip(false),
    "Ctrl-Backspace": this.dropChip(false),
    Delete: chainCommands(this.dropChip(true), baseKeymap.Delete!),
    "Mod-z": undo,
    "Mod-Z": redo,
    "Mod-y": redo,
  });

  private paste(e: ClipboardEvent): boolean {
    const data = e.clipboardData;
    if (!data) return false;
    const text = clean(data.getData("text/plain"));
    const files = Array.from(data.files ?? []);
    if (this.hooks.onPaste(text, text ? [] : files)) return true;
    // Chips from here or from a document stay chips; anything else is its words.
    if (/data-type=["']mention["']/.test(data.getData("text/html")) || !text) return false;
    // One Undo takes it away again, and not what was typed just before it.
    this.view.dispatch(closeHistory(this.view.state.tr).replaceSelection(marked(slice(text))));
    this.showCaret();
    return true;
  }

  /** Keeps the caret in sight inside the box, clear of the fade at its edges, and never moves the page. */
  private showCaret(): boolean {
    const scroller = this.view.dom.closest<HTMLElement>("[data-smart-scroll]");
    if (!scroller) return true;
    const at = this.view.coordsAtPos(this.view.state.selection.head);
    const box = scroller.getBoundingClientRect();
    if (at.bottom > box.bottom - EDGE) scroller.scrollTop += at.bottom - box.bottom + EDGE;
    else if (at.top < box.top + EDGE) scroller.scrollTop -= box.top + EDGE - at.top;
    return true;
  }

  private clipboard(): DOMSerializer {
    const { nodes, marks } = DOMSerializer.fromSchema(schema);
    return new DOMSerializer(
      {
        ...nodes,
        chip: (node) => {
          const chip = node.attrs as SmartChip;
          const kind = chip.kind === "person" && !(chip.id && this.hooks.colleague(chip.id)) ? CLIP_CONTACT : chip.kind;
          return ["span", clipAttrs(chip, kind), chip.label];
        },
      },
      marks,
    );
  }

  private chipView(node: DocNode, getPos: () => number | undefined): NodeView {
    const key = this.nextKey++;
    const dom = document.createElement("span");
    dom.className = "smart-chip";
    const icon = document.createElement("span");
    icon.className = "smart-chip-icon";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "smart-chip-label";
    dom.append(icon, label);
    const fill = (chip: SmartChip) => {
      dom.dataset.kind = chip.kind;
      dom.title = chip.label;
      label.textContent = chip.label;
      this.spots.set(key, { key, icon, chip });
      this.tellSpots();
    };
    fill(node.attrs as SmartChip);
    // ProseMirror selects a chip that is clicked. A plain click opens it instead, and leaves the caret after it, so
    // what is typed next never replaces it.
    dom.addEventListener("click", (e) => {
      const pos = getPos();
      if (pos === undefined || e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, pos + 1)));
      this.hooks.onOpen(offsetAt(this.view.state.doc, pos), "pointer");
    });
    let held = node;
    return {
      dom,
      update: (next) => {
        if (next.type !== held.type) return false;
        if (next !== held && !next.eq(held)) fill(next.attrs as SmartChip);
        held = next;
        return true;
      },
      destroy: () => {
        this.spots.delete(key);
        this.tellSpots();
      },
    };
  }

  private telling = false;
  /** Once for all the chips a change draws, before the page is painted. */
  private tellSpots() {
    if (this.telling) return;
    this.telling = true;
    queueMicrotask(() => {
      this.telling = false;
      if (!this.view?.isDestroyed) this.hooks.onSpots([...this.spots.values()]);
    });
  }
}

/** Plain text as lines, joined to the text on either side of it. A blank line stays one. */
function slice(text: string): Slice {
  const lines = clean(text)
    .split("\n")
    .map((line) => lineOf(line ? [schema.text(line)] : []));
  return new Slice(Fragment.from(lines), 1, 1);
}

/** What is pasted, marked as such when it's longer than something said. */
function marked(put: Slice): Slice {
  if (put.content.textBetween(0, put.content.size, "\n").length <= QUOTED) return put;
  const mark = (nodes: Fragment): Fragment => {
    const out: DocNode[] = [];
    nodes.forEach((node) => out.push(node.isInline ? node.mark(PASTED.addToSet(node.marks)) : node.copy(mark(node.content))));
    return Fragment.from(out);
  };
  return new Slice(mark(put.content), put.openStart, put.openEnd);
}
