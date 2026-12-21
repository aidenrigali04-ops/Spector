import { spellKey, spellWords } from "@spector/core/docs";
import { Extension } from "@tiptap/core";
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { SpellerChange } from "../speller";

/*
 * Misspellings underlined as you type (M4 Task 18), as Google Docs does: a red wavy line drawn over the
 * text by a decoration, never a mark in it, so spelling never changes the document, never saves and
 * never enters the undo history. The browser's own checker is off; Spector's knows the legal words and
 * the firm's.
 *
 * - Only what changed is checked again: a keystroke marks its paragraph, and the paragraph is checked
 *   when the page is idle, never in the keystroke itself. Opening a document, the paragraphs on screen are
 *   checked first and the rest a slice at a time.
 * - The word being typed isn't underlined until the caret leaves it.
 * - The words come from the tokenizer in @spector/core/docs (spelling.ts); a code block isn't checked,
 *   nor text in code, a chip or a footnote's mark. Headers, footers and footnotes' own text aren't checked
 *   yet (docs/OPEN-ITEMS.md).
 * - A click on a misspelling asks the page to open its menu (suggestions, Ignore, Add to the firm's
 *   dictionary); the Spell check card walks them (spellingMisses).
 */

/** A misspelling: where it is and the word as written. */
export interface SpellHit {
  from: number;
  to: number;
  word: string;
}

/** The checker as the plugin uses it (speller.ts), so a test can stand in for it. */
export interface SpellChecker {
  isWrong(word: string): boolean | undefined;
  ask(words: Iterable<string>): void;
  subscribe(listener: (change: SpellerChange) => void): () => void;
}

/** What the page lends the plugin while spelling is on. */
export interface SpellingHost {
  checker: SpellChecker;
  /** Ignored in this document (the menu's Ignore, kept in this browser). */
  isIgnored: (word: string) => boolean;
  /** A click on a misspelling: the page opens its menu there. */
  openMenu: (hit: SpellHit) => void;
}

export interface SpellingOptions {
  /** The host while spelling is on (Tools > Spelling and grammar > Show spelling suggestions); else null. */
  host: () => SpellingHost | null;
}

interface Range {
  from: number;
  to: number;
}

interface SpellState {
  decorations: DecorationSet;
  /** Text not checked since it changed. */
  dirty: readonly Range[];
  /** Paragraphs checked before every word in them was known: checked again when the checker hears more. */
  waiting: readonly Range[];
  /** The caret, while a word is being typed there: that word isn't underlined until the caret leaves it. */
  typing: number | null;
  /** The misspelling the Spell check card is on, tinted. */
  current: Range | null;
}

/** What a transaction tells the plugin. */
type SpellMeta =
  /** A check: these paragraphs' underlines are `found`; `cleared` is dirty text looked at with nothing in it. */
  | { checked: { blocks: Range[]; cleared: Range[]; found: SpellHit[]; waiting: Range[] } }
  /** The checker heard about more words: paragraphs waiting on it are checked again. */
  | { wake: true }
  /** A word is right now (ignored, or added to the firm's dictionary): its underlines go. */
  | { forget: string }
  /** Spelling turned on, a word left the firm's dictionary: everything is checked again. */
  | { refresh: true }
  /** Spelling is off, or the document can't be edited: no underlines, nothing to check. */
  | { clear: true }
  /** The Spell check card's current misspelling, or none. */
  | { current: Range | null };

export const spellingKey = new PluginKey<SpellState>("spelling");

/** A suggestion put in with this meta isn't "being typed": it's underlined at once if it's wrong too. */
const CHOSEN = "spellingChosen";

/* ───────────────────────────── ranges ───────────────────────────── */

function addRange(ranges: readonly Range[], r: Range): Range[] {
  const out: Range[] = [];
  let { from, to } = r;
  for (const x of ranges) {
    if (x.to < from || x.from > to) out.push(x);
    else {
      from = Math.min(from, x.from);
      to = Math.max(to, x.to);
    }
  }
  out.push({ from, to });
  return out.sort((a, b) => a.from - b.from);
}

function subtractRange(ranges: readonly Range[], r: Range): Range[] {
  const out: Range[] = [];
  for (const x of ranges) {
    if (x.to < r.from || x.from > r.to || (x.from === x.to && (x.from < r.from || x.from > r.to)))
      out.push(x);
    else {
      if (x.from < r.from) out.push({ from: x.from, to: r.from });
      if (x.to > r.to) out.push({ from: r.to, to: x.to });
    }
  }
  return out;
}

function mapRanges(ranges: readonly Range[], tr: Transaction): Range[] {
  let out: Range[] = [];
  for (const r of ranges) {
    const from = tr.mapping.map(r.from, -1);
    out = addRange(out, { from, to: Math.max(from, tr.mapping.map(r.to, 1)) });
  }
  return out;
}

/** What a transaction changed, as ranges of the new document. */
function changedRanges(tr: Transaction): Range[] {
  let out: Range[] = [];
  tr.mapping.maps.forEach((map, i) => {
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      let from = newStart;
      let to = newEnd;
      for (let j = i + 1; j < tr.mapping.maps.length; j++) {
        from = tr.mapping.maps[j]!.map(from, -1);
        to = tr.mapping.maps[j]!.map(to, 1);
      }
      out = addRange(out, { from, to });
    });
  });
  return out;
}

/* ───────────────────────────── text ───────────────────────────── */

const isCode = (node: ProseMirrorNode) => node.marks.some((m) => m.type.spec.code === true);

/** A paragraph's text, one character a position: whatever isn't checked text is spaces. */
function blockText(block: ProseMirrorNode): string {
  let out = "";
  block.forEach((child) => {
    out += child.isText && !isCode(child) ? child.text! : " ".repeat(child.nodeSize);
  });
  return out;
}

/** The paragraphs from `from` to `to` (one holding `from`, for an empty range), in order, but no code block. */
function* textblocks(
  node: ProseMirrorNode,
  from: number,
  to: number,
  start = 0,
): Generator<{ node: ProseMirrorNode; pos: number }> {
  let pos = start;
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    const end = pos + child.nodeSize;
    if (pos > to) return;
    if (from === to ? pos <= from && end >= from : end > from && pos < to) {
      if (child.isTextblock) {
        if (!child.type.spec.code) yield { node: child, pos };
      } else if (!child.isLeaf) yield* textblocks(child, from, to, pos + 1);
    }
    pos = end;
  }
}

const LETTERS = /[\p{L}\p{M}'’]/u;

/** The word the caret at `pos` is in or at the end of, as positions; null in a space. */
function wordAt(doc: ProseMirrorNode, pos: number): Range | null {
  const $pos = doc.resolve(Math.min(pos, doc.content.size));
  if (!$pos.parent.isTextblock) return null;
  const text = blockText($pos.parent);
  const start = $pos.start();
  let a = pos - start;
  let b = a;
  while (a > 0 && LETTERS.test(text[a - 1]!)) a--;
  while (b < text.length && LETTERS.test(text[b]!)) b++;
  return a === b ? null : { from: start + a, to: start + b };
}

/* ───────────────────────────── the plugin ───────────────────────────── */

const EMPTY: Omit<SpellState, "dirty"> = {
  decorations: DecorationSet.empty,
  waiting: [],
  typing: null,
  current: null,
};

/** A press of the main button alone, and not the second of a double click. */
function plainClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    event.detail <= 1 &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey
  );
}

function underline(hit: SpellHit): Decoration {
  return Decoration.inline(
    hit.from,
    hit.to,
    { class: "spell-error", "data-spell": "" },
    { word: hit.word, key: spellKey(hit.word) },
  );
}

function apply(
  tr: Transaction,
  value: SpellState,
  old: EditorState,
  next: EditorState,
): SpellState {
  let { decorations, dirty, waiting, typing, current } = value;
  const meta = tr.getMeta(spellingKey) as SpellMeta | undefined;

  if (tr.docChanged) {
    if (current) {
      const from = tr.mapping.map(current.from, 1);
      const to = tr.mapping.map(current.to, -1);
      current = from < to ? { from, to } : null;
    }
    decorations = decorations.map(tr.mapping, tr.doc);
    dirty = mapRanges(dirty, tr);
    waiting = mapRanges(waiting, tr);
    const changed = changedRanges(tr);
    for (const r of changed) {
      // A word the change is inside loses its line now; one it only touches keeps it until checked again,
      // so typing beside a misspelling doesn't make its line blink.
      const inside = decorations
        .find(r.from, r.to)
        .filter(
          (d) =>
            (d.from < r.to && d.to > r.from) ||
            (r.from === r.to && d.from < r.from && d.to > r.from),
        );
      decorations = decorations.remove(inside);
      dirty = addRange(dirty, r);
    }
    const head = next.selection.head;
    const typed =
      next.selection.empty &&
      !isHistoryTransaction(tr) &&
      !tr.getMeta(CHOSEN) &&
      changed.some((r) => r.from <= head && head <= r.to);
    typing = typed ? head : typing === null ? null : tr.mapping.map(typing);
  } else if (typing !== null && !next.selection.eq(old.selection)) {
    // The caret moved: once it's out of the word being typed, that word may be underlined.
    const word = wordAt(next.doc, typing);
    const head = next.selection.head;
    if (!next.selection.empty || !word || head < word.from || head > word.to) {
      dirty = addRange(dirty, word ?? { from: typing, to: typing });
      typing = null;
    }
  }

  if (!meta) return { decorations, dirty, waiting, typing, current };
  if ("current" in meta) return { decorations, dirty, waiting, typing, current: meta.current };
  if ("clear" in meta) return { ...EMPTY, dirty: [] };
  if ("refresh" in meta)
    return { ...EMPTY, current, dirty: [{ from: 0, to: tr.doc.content.size }] };
  if ("forget" in meta)
    return {
      decorations: decorations.remove(
        decorations.find(undefined, undefined, (spec) => spec.key === meta.forget),
      ),
      dirty,
      waiting,
      typing,
      current,
    };
  if ("wake" in meta) {
    for (const r of waiting) dirty = addRange(dirty, r);
    return { decorations, dirty, waiting: [], typing, current };
  }
  const { blocks, cleared, found } = meta.checked;
  // A checked block keeps the lines it still has, so they aren't drawn anew (a click on one stays on it), and
  // gets the ones it lacks.
  const same = (d: Decoration, f: SpellHit) =>
    d.from === f.from && d.to === f.to && (d.spec as { word: string }).word === f.word;
  const fresh: SpellHit[] = [];
  for (const r of blocks) {
    const had = decorations.find(r.from + 1, r.to - 1);
    const mine = found.filter((f) => f.from > r.from && f.to < r.to);
    decorations = decorations.remove(had.filter((d) => !mine.some((f) => same(d, f))));
    for (const f of mine) if (!had.some((d) => same(d, f))) fresh.push(f);
    dirty = subtractRange(dirty, r);
    waiting = subtractRange(waiting, r);
  }
  for (const r of cleared) dirty = subtractRange(dirty, r);
  for (const r of meta.checked.waiting) waiting = addRange(waiting, r);
  decorations = decorations.add(tr.doc, fresh.map(underline));
  return { decorations, dirty, waiting, typing, current };
}

/** What's on screen of the document, as positions; null where that can't be told (a test's DOM). */
function visibleRange(view: EditorView): Range | null {
  try {
    const rect = view.dom.getBoundingClientRect();
    const top = Math.max(rect.top, 0);
    const bottom = Math.min(rect.bottom, window.innerHeight);
    if (bottom <= top) return null;
    const left = rect.left + Math.min(48, rect.width / 2);
    const a = view.posAtCoords({ left, top: top + 1 });
    const b = view.posAtCoords({ left, top: bottom - 1 });
    if (!a || !b) return null;
    return { from: Math.min(a.pos, b.pos), to: Math.max(a.pos, b.pos) };
  } catch {
    return null;
  }
}

type Idle = { timeRemaining(): number } | null;

const whenIdle = (run: (deadline: Idle) => void): (() => void) => {
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    const id = window.requestIdleCallback(run, { timeout: 400 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(() => run(null), 60);
  return () => clearTimeout(id);
};

/** Checks what's dirty when the page is idle, a slice at a time, and hears the checker. */
class SpellRunner {
  private cancel: (() => void) | null = null;
  private checker: SpellChecker | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly view: EditorView,
    private readonly options: SpellingOptions,
  ) {
    this.schedule();
  }

  update() {
    const state = spellingKey.getState(this.view.state);
    if (state && state.dirty.length > 0) this.schedule();
  }

  destroy() {
    this.cancel?.();
    this.unsubscribe?.();
  }

  private schedule() {
    if (this.cancel) return;
    this.cancel = whenIdle((deadline) => {
      this.cancel = null;
      this.run(deadline);
    });
  }

  private listen(checker: SpellChecker | null) {
    if (checker === this.checker) return;
    this.unsubscribe?.();
    this.checker = checker;
    this.unsubscribe =
      checker?.subscribe((change) => {
        if (this.view.isDestroyed) return;
        const state = spellingKey.getState(this.view.state);
        if ("checked" in change) {
          if (state && state.waiting.length > 0) this.send({ wake: true });
        } else this.send(change);
      }) ?? null;
  }

  private send(meta: SpellMeta) {
    if (this.view.isDestroyed) return;
    this.view.dispatch(
      this.view.state.tr.setMeta(spellingKey, meta).setMeta("addToHistory", false),
    );
  }

  private run(deadline: Idle) {
    const view = this.view;
    if (view.isDestroyed) return;
    const state = spellingKey.getState(view.state);
    if (!state || state.dirty.length === 0) return;
    const host = view.editable ? this.options.host() : null;
    this.listen(host?.checker ?? null);
    if (!host) {
      this.send({ clear: true });
      return;
    }
    const until = performance.now() + Math.max(4, Math.min(deadline?.timeRemaining() ?? 8, 12));
    const doc = view.state.doc;
    const visible = visibleRange(view);
    const order: Range[] = [];
    if (visible)
      for (const r of state.dirty)
        if (r.to >= visible.from && r.from <= visible.to)
          order.push({ from: Math.max(r.from, visible.from), to: Math.min(r.to, visible.to) });
    order.push(...state.dirty);

    const blocks: Range[] = [];
    const cleared: Range[] = [];
    const found: SpellHit[] = [];
    const waiting: Range[] = [];
    const done = new Set<number>();
    const ask: string[] = [];
    let out = false;
    for (const r of order) {
      for (const { node, pos } of textblocks(doc, r.from, r.to)) {
        if (done.has(pos)) continue;
        if (performance.now() > until) {
          out = true;
          break;
        }
        done.add(pos);
        const range = { from: pos, to: pos + node.nodeSize };
        blocks.push(range);
        let known = true;
        for (const w of spellWords(blockText(node))) {
          const wrong = host.checker.isWrong(w.word);
          if (wrong === undefined) {
            known = false;
            ask.push(w.word);
            continue;
          }
          if (!wrong || host.isIgnored(w.word)) continue;
          const from = pos + 1 + w.from;
          const to = pos + 1 + w.to;
          if (state.typing !== null && from <= state.typing && state.typing <= to) continue;
          found.push({ from, to, word: w.word });
        }
        if (!known) waiting.push(range);
      }
      if (out) break;
      cleared.push(r);
    }
    if (ask.length > 0) host.checker.ask(ask);
    this.send({ checked: { blocks, cleared, found, waiting } });
  }
}

/** The misspellings as underlined now, in order: what the Spell check card walks. */
export function spellingMisses(state: EditorState): SpellHit[] {
  const value = spellingKey.getState(state);
  if (!value) return [];
  return value.decorations
    .find()
    .map((d) => ({ from: d.from, to: d.to, word: (d.spec as { word: string }).word }))
    .sort((a, b) => a.from - b.from);
}

/** Whether every paragraph has been checked, with every word in it known. */
export function spellingSettled(state: EditorState): boolean {
  const value = spellingKey.getState(state);
  return !value || (value.dirty.length === 0 && value.waiting.length === 0);
}

/** The misspelling at `pos`, if one is underlined there. */
export function missAt(state: EditorState, pos: number): SpellHit | null {
  const d = spellingKey
    .getState(state)
    ?.decorations.find(pos, pos)
    .find((d) => d.from <= pos && pos <= d.to);
  return d ? { from: d.from, to: d.to, word: (d.spec as { word: string }).word } : null;
}

/**
 * Puts `text` in place of the misspelling `hit`, as its own undo step, and keeps its marks; false when the
 * text there isn't that word any more.
 */
export function replaceMiss(view: EditorView, hit: SpellHit, text: string): boolean {
  const { state } = view;
  if (hit.to > state.doc.content.size || state.doc.textBetween(hit.from, hit.to) !== hit.word)
    return false;
  const tr = closeHistory(state.tr);
  tr.insertText(text, hit.from, hit.to).setMeta(CHOSEN, true);
  view.dispatch(tr);
  return true;
}

/** Says a word is right now in this editor: Ignore, or Add to the firm's dictionary. */
export function forgetMiss(view: EditorView, word: string): void {
  view.dispatch(
    view.state.tr.setMeta(spellingKey, { forget: spellKey(word) }).setMeta("addToHistory", false),
  );
}

/** Tints the misspelling the Spell check card is on (null: none). */
export function showMiss(view: EditorView, range: Range | null): void {
  const now = spellingKey.getState(view.state)?.current ?? null;
  if (now === range || (now && range && now.from === range.from && now.to === range.to)) return;
  view.dispatch(
    view.state.tr.setMeta(spellingKey, { current: range }).setMeta("addToHistory", false),
  );
}

/** Checks the whole document again: spelling turned on, or the document became editable. */
export function refreshSpelling(view: EditorView): void {
  view.dispatch(
    view.state.tr.setMeta(spellingKey, { refresh: true }).setMeta("addToHistory", false),
  );
}

export const Spelling = Extension.create<SpellingOptions>({
  name: "spelling",

  addOptions() {
    return { host: () => null };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    // The misspelling the main button went down on, until its click.
    let pressed: SpellHit | null = null;
    return [
      new Plugin<SpellState>({
        key: spellingKey,
        state: {
          init: (_config, state) => ({
            ...EMPTY,
            dirty: [{ from: 0, to: state.doc.content.size }],
          }),
          apply,
        },
        view: (view) => new SpellRunner(view, options),
        props: {
          decorations(state) {
            const value = spellingKey.getState(state);
            if (!value?.current) return value?.decorations;
            const { from, to } = value.current;
            return value.decorations.add(state.doc, [
              Decoration.inline(from, to, { class: "spell-current", "data-spell-current": "" }),
            ]);
          },
          // The browser's own checker would underline the legal words, and twice over Spector's.
          attributes: { spellcheck: "false" },
          // The word's menu opens on a click, read from the DOM: ProseMirror runs `handleClick` only for a click
          // inside the selection or on a draggable node. The word is taken as the button goes down, before the
          // caret moves into it and its block is checked again. The second click of a double click selects the
          // word, as anywhere else, and leaves the menu shut.
          handleDOMEvents: {
            mousedown(view, event) {
              pressed = null;
              if (!plainClick(event) || !view.editable) return false;
              const target =
                event.target instanceof Element ? event.target.closest("[data-spell]") : null;
              if (!target || !view.dom.contains(target)) return false;
              try {
                pressed = missAt(view.state, view.posAtDOM(target, 0));
              } catch {
                pressed = null;
              }
              return false;
            },
            click(view, event) {
              const hit = pressed;
              pressed = null;
              if (!hit || !plainClick(event) || !view.editable) return false;
              const still = missAt(view.state, hit.from);
              if (!still || still.from !== hit.from || still.word !== hit.word) return false;
              options.host()?.openMenu(still);
              return false;
            },
          },
        },
      }),
    ];
  },
});
