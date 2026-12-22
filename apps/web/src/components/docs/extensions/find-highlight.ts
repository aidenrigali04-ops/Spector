import { scrollWithin } from "@/lib/scroll-within";
import { FIND_BUDGET_MS, searchText, type FindOptions } from "@spector/core/docs";
import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { textIndex, toDocRange } from "../text-index";
import { textOf } from "./footnote";

/*
 * Find's matches, highlighted as Google Docs does: every match tinted, the current one darker. The
 * highlights are decorations drawn over the text, never marks in it, and every change find makes is a
 * transaction with no steps: finding never changes the document, so it never saves and never
 * enters the undo history. While find is on (the find box or the dialog is open), the matches follow
 * the text as it changes. The find box searches plain text, ignoring case, as Google Docs' does;
 * Match case and Use regular expressions are the Find and replace dialog's, and end with it. Ending
 * find goes back to plain text, keeping a plain query for the next ⌘F but never an expression.
 */

/** How the find box searches, and what ending find goes back to: plain text, ignoring case. */
export const PLAIN_FIND: FindOptions = { matchCase: false, regex: false };

export interface FindState {
  /** The find box or the Find and replace dialog is open, and its matches are highlighted. */
  active: boolean;
  query: string;
  options: FindOptions;
  /** The matches, as document positions, in order. */
  matches: readonly { from: number; to: number }[];
  /** Which match is current (where Next goes from, and what Replace replaces); -1 with none. */
  current: number;
  /** Use regular expressions is on and the query isn't one. */
  invalid: boolean;
  /** The search stopped before the end (at 10,000 matches, or out of time): there may be more. */
  cut: boolean;
  decorations: DecorationSet;
}

/** What a transaction asks of find. */
export type FindAction =
  | { search: { query: string; options: FindOptions } }
  | { step: 1 | -1 }
  | { end: true }
  /** After a replace: the current match is the first one from here. */
  | { after: number };

export const findKey = new PluginKey<FindState>("findHighlight");

const IDLE: FindState = {
  active: false,
  query: "",
  options: PLAIN_FIND,
  matches: [],
  current: -1,
  invalid: false,
  cut: false,
  decorations: DecorationSet.empty,
};

/**
 * The query's matches in the document, as positions, and whether the search was cut short: after `budgetMs`, what
 * it found by then (the find box says so with a "+").
 */
function search(doc: ProseMirrorNode, query: string, options: FindOptions, budgetMs: number) {
  if (!query) return { matches: [], invalid: false, cut: false };
  const index = textIndex(doc);
  const found = searchText(index.text, query, options, undefined, budgetMs);
  if ("error" in found) return { matches: [], invalid: true, cut: false };
  const matches: { from: number; to: number }[] = [];
  for (const { from, to } of found.matches) {
    const range = toDocRange(index, from, to);
    if (range) matches.push(range);
  }
  return { matches, invalid: false, cut: found.cut };
}

/** The first match at or after `pos`, going round to the first; -1 with none. */
function firstFrom(matches: FindState["matches"], pos: number): number {
  if (!matches.length) return -1;
  const at = matches.findIndex((m) => m.from >= pos);
  return at < 0 ? 0 : at;
}

function withDecorations(doc: ProseMirrorNode, state: Omit<FindState, "decorations">): FindState {
  const decorations = state.matches.length
    ? DecorationSet.create(
        doc,
        state.matches.map((m, i) =>
          Decoration.inline(m.from, m.to, {
            "data-find": i === state.current ? "current" : "match",
          }),
        ),
      )
    : DecorationSet.empty;
  return { ...state, decorations };
}

function apply(tr: Transaction, prev: FindState, state: EditorState, budgetMs: number): FindState {
  const action = tr.getMeta(findKey) as FindAction | undefined;
  if (action && "search" in action) {
    const { query, options } = action.search;
    const found = search(state.doc, query, options, budgetMs);
    // The same search again (the find box handing over to Find and replace) stays on its match.
    const same =
      prev.active &&
      prev.query === query &&
      prev.options.matchCase === options.matchCase &&
      prev.options.regex === options.regex &&
      prev.current < found.matches.length;
    return withDecorations(state.doc, {
      active: true,
      query,
      options,
      ...found,
      current: same ? prev.current : firstFrom(found.matches, state.selection.from),
    });
  }
  // Back to plain text: the dialog's options end with it, and so does an expression it searched for.
  if (action && "end" in action) return { ...IDLE, query: prev.options.regex ? "" : prev.query };
  if (!prev.active) return prev;
  if (tr.docChanged) {
    const found = search(state.doc, prev.query, prev.options, budgetMs);
    const was = prev.matches[prev.current];
    const anchor =
      action && "after" in action
        ? action.after
        : was
          ? tr.mapping.map(was.from, -1)
          : state.selection.from;
    return withDecorations(state.doc, {
      ...prev,
      ...found,
      current: firstFrom(found.matches, anchor),
    });
  }
  if (action && "step" in action && prev.matches.length) {
    const count = prev.matches.length;
    const current =
      prev.current < 0
        ? firstFrom(prev.matches, state.selection.from)
        : (prev.current + action.step + count) % count;
    return withDecorations(state.doc, { ...prev, current });
  }
  return prev;
}

/** Find's state in the editor: what's searched for, the matches, and which is current. */
export function findStateOf(state: EditorState): FindState {
  return findKey.getState(state) ?? IDLE;
}

/** The current match, or null. */
export function currentMatch(state: EditorState): { from: number; to: number } | null {
  const find = findStateOf(state);
  return find.matches[find.current] ?? null;
}

/**
 * What find starts from: the selected words (within one paragraph, as Google Docs takes them), or
 * else the last query, unless that was a regular expression, which isn't plain text to search for.
 */
export function startingQuery(editor: Editor): string {
  const { selection, doc } = editor.state;
  const { $from, $to } = selection;
  if (!selection.empty && $from.parent.isTextblock && $from.sameParent($to)) {
    const text = textOf(doc, selection.from, selection.to);
    if (text.trim() && text.length <= 200) return text;
  }
  const find = findStateOf(editor.state);
  return find.options.regex ? "" : find.query;
}

function send(editor: Editor, action: FindAction) {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(findKey, action));
}

/** Searches for the query, highlighting its matches, from the first at or after the selection. */
export function setFind(editor: Editor, query: string, options: FindOptions): void {
  send(editor, { search: { query, options } });
}

/** The next match (1) or the one before (-1), going round. */
export function stepFind(editor: Editor, by: 1 | -1): void {
  send(editor, { step: by });
}

/** Turns find off, its highlights gone; `select` leaves the current match selected, as Escape does in Google Docs. */
export function endFind(editor: Editor, { select }: { select: boolean }): void {
  if (editor.isDestroyed) return;
  const match = select ? currentMatch(editor.state) : null;
  const tr = editor.state.tr.setMeta(findKey, { end: true } satisfies FindAction);
  if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
  editor.view.dispatch(tr);
  // Into view inside the document's own scroller only: ProseMirror's scrollIntoView moves every
  // scrolling ancestor, the shell's frame included.
  if (match) {
    const { node } = editor.view.domAtPos(match.from);
    scrollWithin(node instanceof HTMLElement ? node : node.parentElement, { block: "nearest" });
  }
}

/** Scrolls the current match into the middle of the page when it isn't well in view. */
export function revealCurrentMatch(editor: Editor): void {
  if (editor.isDestroyed) return;
  const match = editor.view.dom.querySelector<HTMLElement>('[data-find="current"]');
  if (!match) return;
  const desk = match.closest<HTMLElement>("[data-doc-desk]");
  if (desk) {
    const at = match.getBoundingClientRect();
    const view = desk.getBoundingClientRect();
    // Clear of the find box above and the word count below.
    const margin = 56;
    const visible =
      at.top >= view.top + margin &&
      at.bottom <= view.bottom - margin &&
      at.left >= view.left &&
      at.right <= view.right;
    if (visible) return;
    // The desk alone moves: the match to the middle, and sideways only as far as it must (zoomed in).
    desk.scrollTop += at.top - view.top - (desk.clientHeight - at.height) / 2;
    if (at.left < view.left) desk.scrollLeft -= view.left - at.left + margin;
    else if (at.right > view.right) desk.scrollLeft += at.right - view.right + margin;
    return;
  }
  scrollWithin(match, { block: "center" });
}

export interface FindHighlightOptions {
  /**
   * How long a live search may take, in milliseconds (FIND_BUDGET_MS, so typing stays quick on a long document).
   * Tests give it far longer, so a slow moment on a busy machine doesn't cut their search short.
   */
  budgetMs: number;
}

export const FindHighlight = Extension.create<FindHighlightOptions>({
  name: "findHighlight",

  addOptions() {
    return { budgetMs: FIND_BUDGET_MS };
  },

  addProseMirrorPlugins() {
    const { budgetMs } = this.options;
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => IDLE,
          apply: (tr, prev, _old, state) => apply(tr, prev, state, budgetMs),
        },
        props: {
          decorations: (state) => findKey.getState(state)?.decorations,
        },
      }),
    ];
  },
});
