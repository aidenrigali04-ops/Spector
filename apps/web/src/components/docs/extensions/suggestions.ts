import { suggestChangesKey, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import {
  newSuggestionId,
  SUGGESTION_MARKS,
  suggestionColor,
  suggestionMadeAt,
  type SuggestionChange,
} from "@spector/core/docs";
import { Extension, Mark, type Editor } from "@tiptap/core";
import type { Mark as PMMark, MarkType, Node as PMNode } from "@tiptap/pm/model";
import { Plugin, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import {
  AddMarkStep,
  AddNodeMarkStep,
  AttrStep,
  Mapping,
  RemoveMarkStep,
  RemoveNodeMarkStep,
  ReplaceAroundStep,
  ReplaceStep,
  type Step,
} from "@tiptap/pm/transform";

/*
 * Suggesting mode, as Google Docs has it (M4 Slice 4c). With it on, an edit changes nothing outright: typed text is
 * marked as an insertion, deleted text is marked as a deletion and stays, struck through, and a change to a
 * paragraph's settings is marked as a modification. The editor library @handlewithcare/prosemirror-suggest-changes
 * (MIT) turns each edit into those marks and accepts or rejects them; this module gives it Spector's pieces:
 *
 * - The three marks, with the author on each (`by`, `name`): the library makes a mark with its id only, and the
 *   marks it makes are stamped with whoever made them as the same transaction lands. Text that was there before
 *   (marked again when the library joins two suggestions) keeps the author it had.
 * - The ids: a letter, when the suggestion was made, and six random characters (@spector/core/docs
 *   suggestions.ts), so a card can say when without asking anyone.
 * - On and off as its own switch (the library's plugin key), with no decorations: the library's walk the whole
 *   document on every update, which a 300-page agreement can't afford. Each suggestion is drawn by its mark's own
 *   element (ins, del), colored by its author.
 * - What the cards need: each suggestion with its author, what it changes and where, worked out only when the
 *   document has a suggestion in it (an ins or del in the editor).
 *
 * A change that isn't someone's edit (the document swapped for newer text, a picture's upload finishing) says so
 * with the skip meta, and lands as it is.
 */

export interface SuggestionAuthor {
  id: string;
  name: string;
}

const MARK_NAMES = SUGGESTION_MARKS.join(" ");

/** An id as the document's HTML holds it: what the library writes, a JSON string or number. */
function parseId(raw: string | undefined): string | number | null {
  if (raw === undefined) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "string" || typeof value === "number" ? value : null;
  } catch {
    return raw;
  }
}

const authorAttrs = {
  id: { default: null },
  by: { default: null },
  name: { default: null },
};

/** A mark's element: what the editor draws, and what's copied and pasted. A block's takes no box (doc-body.tsx). */
function suggestionDOM(tag: string, kind: string) {
  return (mark: PMMark, inline: boolean) =>
    [
      tag,
      {
        "data-suggestion": kind,
        "data-id": JSON.stringify(mark.attrs.id),
        "data-by": (mark.attrs.by as string | null) ?? undefined,
        "data-name": (mark.attrs.name as string | null) ?? undefined,
        "data-inline": String(inline),
        style: `--suggestion: ${suggestionColor(mark.attrs.by as string | null)}`,
      },
      0,
    ] as const;
}

const readAuthor = (el: HTMLElement) => ({
  id: parseId(el.dataset.id),
  by: el.dataset.by ?? null,
  name: el.dataset.name ?? null,
});

/** A suggestion mark: Tiptap's renderHTML can't tell a mark on text from one on a paragraph, so it draws itself. */
function suggestionMark(name: "insertion" | "deletion", tag: "ins" | "del") {
  return Mark.create({
    name,
    inclusive: false,
    excludes: MARK_NAMES,
    addAttributes: () => authorAttrs,
    extendMarkSchema(extension) {
      if (extension.name !== name) return {};
      return {
        toDOM: suggestionDOM(tag, name),
        parseDOM: [{ tag: `${tag}[data-id]`, getAttrs: (el: HTMLElement) => readAuthor(el) }],
      };
    },
  });
}

export const Insertion = suggestionMark("insertion", "ins");
export const Deletion = suggestionMark("deletion", "del");

export const Modification = Mark.create({
  name: "modification",
  inclusive: false,
  excludes: "insertion deletion",
  addAttributes: () => ({
    ...authorAttrs,
    type: { default: "attr" },
    attrName: { default: null },
    previousValue: { default: null },
    newValue: { default: null },
  }),
  extendMarkSchema(extension) {
    if (extension.name !== "modification") return {};
    return {
      toDOM: (mark: PMMark, inline: boolean) => {
        const [, attrs, hole] = suggestionDOM(inline ? "span" : "div", "modification")(mark, inline);
        return [
          inline ? "span" : "div",
          {
            ...attrs,
            "data-type": "modification",
            "data-mod-type": mark.attrs.type as string,
            "data-mod-attr": (mark.attrs.attrName as string | null) ?? undefined,
            "data-mod-prev-val": JSON.stringify(mark.attrs.previousValue),
            "data-mod-new-val": JSON.stringify(mark.attrs.newValue),
          },
          hole,
        ];
      },
      parseDOM: ["span", "div"].map((tag) => ({
        tag: `${tag}[data-type='modification']`,
        getAttrs: (el: HTMLElement) => ({
          ...readAuthor(el),
          type: el.dataset.modType ?? "attr",
          attrName: el.dataset.modAttr ?? null,
          previousValue: parseId(el.dataset.modPrevVal),
          newValue: parseId(el.dataset.modNewVal),
        }),
      })),
    };
  },
});

/** The marks, for every schema a document's text is loaded into (the editor's, a note's). */
export const SuggestionMarks = [Insertion, Deletion, Modification];

/**
 * What a node that holds paragraphs needs so a whole paragraph can be suggested in or out: its children may carry
 * the suggestion marks (ProseMirror refuses marks a parent doesn't allow).
 */
export const holdsSuggestions = { marks: MARK_NAMES };

/** Whether Suggesting mode is on in this editor. */
export const isSuggesting = (state: EditorState): boolean =>
  Boolean((suggestChangesKey.getState(state) as { enabled?: boolean } | undefined)?.enabled);

/** A transaction that lands as it is, Suggesting or not: it isn't someone's edit. */
export const asItIs = (tr: Transaction): Transaction => tr.setMeta(suggestChangesKey, { skip: true });

const skipped = (tr: Transaction) =>
  Boolean(tr.getMeta("history$")) || "skip" in ((tr.getMeta(suggestChangesKey) as object | undefined) ?? {});

const ZWSP = "\u200B";

interface SuggestingOptions {
  /** Who's editing: the author a new suggestion is stamped with. */
  author: () => SuggestionAuthor | null;
}

/** Each step's range in the document after it: the content it put in, or what it marked. */
function stepRange(step: Step): { from: number; to: number; put: boolean } | null {
  if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) {
    const map = step.getMap();
    return { from: map.map(step.from, -1), to: map.map(step.to, 1), put: true };
  }
  if (step instanceof AddMarkStep || step instanceof RemoveMarkStep)
    return { from: step.from, to: step.to, put: false };
  if (step instanceof AddNodeMarkStep || step instanceof RemoveNodeMarkStep || step instanceof AttrStep)
    return { from: step.pos, to: step.pos + 1, put: false };
  return null;
}

/**
 * The marks the library made in these transactions, with their author: each mark with none gets whoever made it,
 * unless it's on text or a node that was there before with an author of its own (two suggestions joined).
 */
function stampAuthors(
  trs: readonly Transaction[],
  before: EditorState,
  state: EditorState,
  author: SuggestionAuthor,
): Transaction | null {
  const steps: Step[] = [];
  const mapping = new Mapping();
  for (const tr of trs) {
    for (const step of tr.steps) {
      steps.push(step);
      mapping.appendMap(step.getMap());
    }
  }
  if (!steps.length) return null;
  // Each step's range carried into the document as it is now; what was put in is new.
  const touched: { from: number; to: number; put: boolean }[] = [];
  steps.forEach((step, i) => {
    const range = stepRange(step);
    if (!range) return;
    const rest = mapping.slice(i + 1);
    const from = rest.map(range.from, -1);
    const to = Math.max(from, rest.map(range.to, 1));
    touched.push({ from, to, put: range.put });
  });
  const fresh = touched.filter((r) => r.put);
  const back = mapping.invert();
  const isFresh = (pos: number) => fresh.some((r) => pos >= r.from && pos < r.to);
  const { doc } = state;
  const size = doc.content.size;
  /** Who had this mark at what's at `pos` now, before these transactions; null when nobody did. */
  const had = (pos: number, type: MarkType): { by: string; name: string | null } | null => {
    const old = back.map(pos, 1);
    if (old < 0 || old >= before.doc.content.size) return null;
    const node = before.doc.nodeAt(old);
    const mark = node?.marks.find((m) => m.type === type);
    return typeof mark?.attrs.by === "string"
      ? { by: mark.attrs.by, name: (mark.attrs.name as string | null) ?? null }
      : null;
  };
  const tr = state.tr;
  const me = { by: author.id, name: author.name };
  /*
   * The library gives an edit the id of a suggestion right beside it, whoever made that one, so that typing on
   * makes one suggestion. Someone else's edit there is a suggestion of its own: it gets an id of its own, the same
   * one for every piece of it in these transactions.
   */
  const othersIds = new Set<unknown>();
  for (const range of touched) {
    doc.nodesBetween(Math.max(0, range.from - 3), Math.min(size, range.to + 3), (node) => {
      for (const mark of node.marks)
        if (SUGGESTION_MARKS.includes(mark.type.name as never) && mark.attrs.by && mark.attrs.by !== me.by)
          othersIds.add(mark.attrs.id);
      return true;
    });
  }
  const newIds = new Map<unknown, string>();
  const idFor = (mark: PMMark, who: { by: string }) => {
    const id = mark.attrs.id as unknown;
    if (who !== me || !othersIds.has(id)) return id;
    let fresh = newIds.get(id);
    if (!fresh) newIds.set(id, (fresh = newSuggestionId()));
    return fresh;
  };
  const stamp = (mark: PMMark, who: { by: string; name: string | null }) =>
    mark.type.create({ ...mark.attrs, id: idFor(mark, who), by: who.by, name: who.name });
  const seen = new Set<number>();
  for (const range of touched) {
    const from = Math.max(0, range.from - 1);
    const to = Math.min(size, range.to + 1);
    if (from >= to) continue;
    doc.nodesBetween(from, to, (node, pos) => {
      if (seen.has(pos)) return true;
      seen.add(pos);
      for (const mark of node.marks) {
        if (!SUGGESTION_MARKS.includes(mark.type.name as never) || mark.attrs.by) continue;
        if (!node.isText) {
          const who = (!isFresh(pos) && had(pos, mark.type)) || me;
          // A modification doesn't push out another (a paragraph's alignment and its style are two): take it off.
          tr.removeNodeMark(pos, mark);
          tr.addNodeMark(pos, stamp(mark, who));
          continue;
        }
        // Text: each run that's new is the author's; each that was there keeps whoever it had.
        const end = pos + node.nodeSize;
        let start = pos;
        while (start < end) {
          const fresh = isFresh(start);
          let stop = start + 1;
          while (stop < end && isFresh(stop) === fresh) stop++;
          const who = (!fresh && had(start, mark.type)) || me;
          tr.addMark(start, stop, stamp(mark, who));
          start = stop;
        }
      }
      return true;
    });
  }
  return tr.steps.length ? asItIs(tr).setMeta("addToHistory", true) : null;
}

/**
 * Suggesting mode for one editor: the switch, edits turned into suggestions while it's on, and each new
 * suggestion stamped with its author.
 */
export const Suggesting = Extension.create<SuggestingOptions>({
  name: "suggesting",

  addOptions() {
    return { author: () => null };
  },

  dispatchTransaction({ transaction, next }) {
    const { state } = this.editor;
    if (!transaction.docChanged || !isSuggesting(state) || skipped(transaction)) return next(transaction);
    next(transformToSuggestionTransaction(transaction, state, () => newSuggestionId()));
  },

  addProseMirrorPlugins() {
    const author = () => this.options.author();
    return [
      new Plugin<{ enabled: boolean }>({
        key: suggestChangesKey,
        state: {
          init: () => ({ enabled: false }),
          apply(tr, value) {
            const meta = tr.getMeta(suggestChangesKey) as { enabled?: boolean } | undefined;
            return meta && "enabled" in meta ? { enabled: Boolean(meta.enabled) } : value;
          },
        },
        appendTransaction(trs, before, state) {
          const who = author();
          if (!who || !trs.some((tr) => tr.docChanged)) return null;
          return stampAuthors(trs, before, state, who);
        },
        props: {
          // The library keeps a paragraph's place with a zero-width space: the arrows go past it in one press.
          handleKeyDown(view, event) {
            const { selection } = view.state;
            if (!(selection instanceof TextSelection) || !selection.$cursor) return false;
            const $cursor = selection.$cursor;
            if (event.key === "ArrowRight" && $cursor.nodeAfter?.text?.startsWith(ZWSP))
              view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, $cursor.pos + 1)));
            if (event.key === "ArrowLeft" && $cursor.nodeBefore?.text?.endsWith(ZWSP))
              view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, $cursor.pos - 1)));
            return false;
          },
        },
      }),
    ];
  },
});

/** Suggesting mode on or off. Nothing in the text changes. */
export function setSuggesting(editor: Editor, on: boolean) {
  if (editor.isDestroyed || isSuggesting(editor.state) === on) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(suggestChangesKey, { enabled: on, skip: true }).setMeta("addToHistory", false),
  );
}

/** A suggestion as its card shows it. */
export interface Suggestion extends SuggestionChange {
  /** Its id, as its marks hold it. */
  id: string | number;
  /** One card per id and author: the key the margin knows it by. */
  key: string;
  by: string | null;
  name: string | null;
  madeAt: Date | null;
  /** Where it is in the text now. */
  from: number;
  to: number;
}

/** Whether the editor shows a suggestion: its elements are there, which is quick to ask where a walk isn't. */
export const showsSuggestions = (editor: Editor): boolean =>
  !editor.isDestroyed && editor.view.dom.querySelector("[data-suggestion]") !== null;

/** Stands for the words between two changes of one suggestion, on its card. */
const APART = " … ";
const withoutEnd = (words: string) => (words.endsWith(APART) ? words.slice(0, -APART.length) : words);

/** Every suggestion in the document, in the order of its text: one per id and author. */
export function suggestionsIn(doc: PMNode): Suggestion[] {
  const found = new Map<string, Suggestion & { settingSet: Set<string>; end: number }>();
  doc.descendants((node, pos) => {
    for (const mark of node.marks) {
      const kind = mark.type.name;
      if (!SUGGESTION_MARKS.includes(kind as never)) continue;
      const id = mark.attrs.id as string | number;
      const by = (mark.attrs.by as string | null) ?? null;
      const key = `${String(id)}|${by ?? ""}`;
      let s = found.get(key);
      if (!s) {
        s = {
          id,
          key,
          by,
          name: (mark.attrs.name as string | null) ?? null,
          madeAt: suggestionMadeAt(id),
          from: pos,
          to: pos + node.nodeSize,
          inserted: "",
          deleted: "",
          settings: [],
          settingSet: new Set(),
          lines: { added: false, removed: false },
          end: pos,
        };
        found.set(key, s);
      }
      // Two changes of one suggestion with words between them that stay (a rewrite's) aren't read as one.
      const apart = pos > s.end && node.isText && doc.textBetween(s.end, pos).trim() !== "";
      s.end = pos + node.nodeSize;
      s.from = Math.min(s.from, pos);
      s.to = Math.max(s.to, pos + node.nodeSize);
      if (kind === "modification") {
        const attr = mark.attrs.attrName as string | null;
        if (attr) s.settingSet.add(attr);
        continue;
      }
      const text = node.isText ? (node.text ?? "") : node.isTextblock ? "" : node.isLeaf ? "" : null;
      if (text === null) continue;
      const words = text.replaceAll(ZWSP, "");
      const lines = text.includes(ZWSP) || (!node.isText && !node.isInline);
      if (apart) for (const side of ["inserted", "deleted"] as const) if (s[side] && !s[side].endsWith(APART)) s[side] += APART;
      if (kind === "insertion") {
        s.inserted += words;
        if (lines) s.lines!.added = true;
      } else {
        s.deleted += words;
        if (lines) s.lines!.removed = true;
      }
    }
    return true;
  });
  return [...found.values()]
    .map(({ settingSet, end: _end, ...s }) => ({ ...s, inserted: withoutEnd(s.inserted), deleted: withoutEnd(s.deleted), settings: [...settingSet] }))
    .sort((a, b) => a.from - b.from);
}

/** The suggestion at a place in the text (the shortest, where two meet); null outside every one. */
export function suggestionAt(list: readonly Suggestion[], pos: number): Suggestion | null {
  let best: Suggestion | null = null;
  for (const s of list) {
    if (pos < s.from || pos > s.to) continue;
    if (!best || s.to - s.from < best.to - best.from) best = s;
  }
  return best;
}

/*
 * Accepting and rejecting, after the library's own commands (MIT), which can't be used as they are: they settle a
 * suggestion by its id alone, run on into a suggestion of another id right after it, and settle every paragraph
 * setting in the document along with whichever suggestion was asked for. These settle one suggestion, by its id
 * and author, or all of them.
 */

/** Which suggestion marks to settle: one suggestion's, or every one. */
type Which = (mark: PMMark) => boolean;

const one = (s: Pick<Suggestion, "id" | "by">): Which => (mark) =>
  mark.attrs.id === s.id && ((mark.attrs.by as string | null) ?? null) === s.by;
const every: Which = () => true;

const markOf = (node: PMNode | null | undefined, type: MarkType, which: Which) =>
  node?.marks.find((m) => m.type === type && which(m));

/**
 * Where a run of these marks that starts just before `pos` ends: on through the nodes after it with the same
 * suggestion's mark, and over a paragraph break into the next paragraph when that starts with it too.
 */
function runEnd(doc: PMNode, pos: number, type: MarkType, which: Which): number {
  let at = pos;
  for (;;) {
    const $at = doc.resolve(at);
    if ($at.depth < 1) return at;
    if ($at.nodeAfter) {
      if (!markOf($at.nodeAfter, type, which)) return at;
      at += $at.nodeAfter.nodeSize;
      continue;
    }
    // At the end of a paragraph: the next one's first piece of text, or its first node with the mark.
    let depth = $at.depth;
    let next = doc.resolve($at.after(depth)).nodeAfter;
    while (!next && depth > 1) {
      depth--;
      next = doc.resolve($at.after(depth)).nodeAfter;
    }
    let start = $at.after(depth) + 1;
    let cousin = next?.firstChild ?? null;
    while (cousin && !cousin.isLeaf && !markOf(cousin, type, which)) {
      cousin = cousin.firstChild;
      start++;
    }
    if (!cousin || !markOf(cousin, type, which)) return at;
    at = start + cousin.nodeSize;
  }
}

function settle(state: EditorState, which: Which, accept: boolean): Transaction | null {
  const { insertion, deletion, modification } = state.schema.marks;
  if (!insertion || !deletion || !modification) return null;
  const stays = accept ? insertion : deletion;
  const goes = accept ? deletion : insertion;
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    const gone = markOf(node, goes, which);
    if (gone) {
      const { pos: from, deleted } = tr.mapping.mapResult(pos);
      if (deleted) return false;
      // Only as far as this suggestion goes: a word taken out at the end of a paragraph and another at the start of the
      // next, one by one, don't take the break between them out.
      tr.delete(from, runEnd(tr.doc, from + node.nodeSize, goes, one({ id: gone.attrs.id as string, by: (gone.attrs.by as string | null) ?? null })));
      return false;
    }
    const kept = markOf(node, stays, which);
    if (kept) {
      const from = tr.mapping.map(pos);
      if (node.isInline) {
        tr.removeMark(from, from + node.nodeSize, kept);
        // The zero-width space that held a paragraph break's place goes with its mark.
        const text = node.text ?? "";
        for (let i = text.length - 1; i >= 0; i--) if (text[i] === ZWSP) tr.delete(from + i, from + i + 1);
      } else tr.removeNodeMark(from, kept);
    }
    for (const mod of node.marks) {
      if (mod.type !== modification || !which(mod)) continue;
      const at = tr.mapping.map(pos);
      tr.removeNodeMark(at, mod);
      if (!accept) undoSetting(tr, at, mod);
    }
    return true;
  });
  return tr.steps.length ? asItIs(tr) : null;
}

/** A paragraph setting back as it was before the suggestion: an attribute, a node mark or the node's type. */
function undoSetting(tr: Transaction, pos: number, mod: PMMark) {
  const node = tr.doc.nodeAt(pos);
  if (!node) return;
  const { type, attrName, previousValue, newValue } = mod.attrs as {
    type: string;
    attrName: string | null;
    previousValue: unknown;
    newValue: unknown;
  };
  const { schema } = tr.doc.type;
  if (type === "attr" && attrName) tr.setNodeAttribute(pos, attrName, previousValue);
  else if (type === "mark") {
    if (newValue) tr.removeNodeMark(pos, schema.markFromJSON(newValue));
    if (previousValue) tr.addNodeMark(pos, schema.markFromJSON(previousValue));
  } else if (type === "nodeType" && typeof previousValue === "string" && schema.nodes[previousValue]) {
    const was = schema.nodes[previousValue];
    const attrs = Object.fromEntries(Object.entries(node.attrs).filter(([name]) => name in (was.spec.attrs ?? {})));
    tr.setNodeMarkup(pos, was, attrs);
  }
}

const run = (editor: Editor, which: Which, accept: boolean) => {
  if (editor.isDestroyed) return false;
  const tr = settle(editor.state, which, accept);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
};

/** Accept one suggestion: what it adds stays, what it takes out goes, a setting it changes stays changed. */
export const acceptSuggestion = (editor: Editor, s: Pick<Suggestion, "id" | "by">) => run(editor, one(s), true);

/** Reject one suggestion: what it adds goes, what it takes out stays, a setting it changes goes back. */
export const rejectSuggestion = (editor: Editor, s: Pick<Suggestion, "id" | "by">) => run(editor, one(s), false);

export const acceptAllSuggestions = (editor: Editor) => run(editor, every, true);

export const rejectAllSuggestions = (editor: Editor) => run(editor, every, false);
