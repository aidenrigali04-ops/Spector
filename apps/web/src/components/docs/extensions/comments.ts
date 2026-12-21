import { anchorAt, findAnchor, sameAnchor, type CommentAnchor } from "@spector/core/docs";
import { Extension } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { textIndex, toDocPos, toTextOffset } from "../text-index";

/*
 * The text a document's comments are on, highlighted, as Google Docs does: each open thread's text, the active
 * thread's darker, and the text a new comment is being written on. A thread remembers its text by an anchor (the
 * quote and what's either side: @spector/core/docs comments.ts), found again in the text when the thread arrives
 * or its anchor changes; from then on its place follows every change to the text, here, in this editor. Typing
 * at either end of a thread's text stays outside it. A thread whose text is deleted entirely is on nothing.
 *
 * The highlights are decorations, never part of the document: commenting never changes the text, so anyone who
 * can read the document comments, whoever is editing it.
 */

/** A thread as the highlights need it. */
export interface CommentSpot {
  id: string;
  anchor: CommentAnchor;
  resolved: boolean;
}

export interface CommentRange {
  from: number;
  to: number;
}

interface CommentsState {
  /** Each open thread's text now; null when it was deleted entirely. */
  ranges: ReadonlyMap<string, CommentRange | null>;
  /** The anchor each range was found from: a thread is found again only when its anchor changes. */
  known: ReadonlyMap<string, CommentAnchor>;
  active: string | null;
  /** The text a new comment is being written on. */
  draft: CommentRange | null;
  decorations: DecorationSet;
}

type CommentsMeta =
  { threads: readonly CommentSpot[] } | { active: string | null } | { draft: CommentRange | null };

export const commentsKey = new PluginKey<CommentsState>("comments");

/** Where an anchor's text is in this document now; null when it isn't there any more. */
function locate(doc: EditorState["doc"], anchor: CommentAnchor): CommentRange | null {
  const index = textIndex(doc);
  const found = findAnchor(index.text, anchor);
  if (!found) return null;
  const from = toDocPos(index, found.from);
  const to = toDocPos(index, found.to);
  return from !== null && to !== null && to > from ? { from, to } : null;
}

function mapRange(range: CommentRange | null, tr: Transaction): CommentRange | null {
  if (!range) return null;
  const from = tr.mapping.map(range.from, 1);
  const to = tr.mapping.map(range.to, -1);
  return to > from ? { from, to } : null;
}

function decorate(
  doc: EditorState["doc"],
  state: Omit<CommentsState, "decorations">,
): DecorationSet {
  const decorations: Decoration[] = [];
  for (const [id, range] of state.ranges) {
    if (!range) continue;
    decorations.push(
      Decoration.inline(range.from, range.to, {
        "data-comment": id === state.active ? "active" : "open",
        "data-comment-id": id,
      }),
    );
  }
  if (state.draft)
    decorations.push(
      Decoration.inline(state.draft.from, state.draft.to, { "data-comment": "active" }),
    );
  return DecorationSet.create(doc, decorations);
}

export const Comments = Extension.create({
  name: "comments",

  addProseMirrorPlugins() {
    return [
      new Plugin<CommentsState>({
        key: commentsKey,
        state: {
          init: (_, { doc }) => ({
            ranges: new Map(),
            known: new Map(),
            active: null,
            draft: null,
            decorations: DecorationSet.create(doc, []),
          }),
          apply(tr, value, _old, next) {
            const meta = tr.getMeta(commentsKey) as CommentsMeta | undefined;
            if (!meta && !tr.docChanged) return value;
            let ranges = value.ranges;
            let draft = value.draft;
            let known = value.known;
            let active = value.active;
            if (tr.docChanged) {
              ranges = new Map([...ranges].map(([id, range]) => [id, mapRange(range, tr)]));
              draft = mapRange(draft, tr);
            }
            if (meta && "threads" in meta) {
              const nextRanges = new Map<string, CommentRange | null>();
              const nextKnown = new Map<string, CommentAnchor>();
              for (const thread of meta.threads) {
                if (thread.resolved) continue;
                const before = known.get(thread.id);
                nextRanges.set(
                  thread.id,
                  before && sameAnchor(before, thread.anchor) && ranges.has(thread.id)
                    ? (ranges.get(thread.id) ?? null)
                    : locate(next.doc, thread.anchor),
                );
                nextKnown.set(thread.id, thread.anchor);
              }
              ranges = nextRanges;
              known = nextKnown;
            }
            if (meta && "active" in meta) active = meta.active;
            if (meta && "draft" in meta) draft = meta.draft;
            const base = { ranges, known, active, draft };
            return { ...base, decorations: decorate(next.doc, base) };
          },
        },
        props: {
          decorations: (state) => commentsKey.getState(state)?.decorations,
        },
      }),
    ];
  },
});

const send = (view: EditorView, meta: CommentsMeta) => {
  if (view.isDestroyed) return;
  view.dispatch(view.state.tr.setMeta(commentsKey, meta).setMeta("addToHistory", false));
};

/** The threads the editor highlights: every one, open or resolved, as the database has them now. */
export const setCommentThreads = (view: EditorView, threads: readonly CommentSpot[]) =>
  send(view, { threads });
export const setActiveComment = (view: EditorView, active: string | null) => {
  if (commentsKey.getState(view.state)?.active !== active) send(view, { active });
};
export const setCommentDraft = (view: EditorView, draft: CommentRange | null) =>
  send(view, { draft });

/** Where each open thread's text is now (null for one whose text is gone). */
export function commentRanges(state: EditorState): ReadonlyMap<string, CommentRange | null> {
  return commentsKey.getState(state)?.ranges ?? new Map();
}

export function commentDraft(state: EditorState): CommentRange | null {
  return commentsKey.getState(state)?.draft ?? null;
}

/** The thread whose text is at `pos`: the shortest, where threads overlap; null outside every thread. */
export function threadAt(state: EditorState, pos: number): string | null {
  let best: { id: string; length: number } | null = null;
  for (const [id, range] of commentRanges(state)) {
    if (!range || pos < range.from || pos > range.to) continue;
    const length = range.to - range.from;
    if (!best || length < best.length) best = { id, length };
  }
  return best?.id ?? null;
}

const WORD = /[\p{L}\p{N}'’_-]/u;

/**
 * What a new comment would be on: the selected text, or with nothing selected the word at the cursor, as Google
 * Docs takes it. Null where there's no text to comment on (an empty line, a picture, more than a thread may quote).
 */
export function commentTarget(
  state: EditorState,
): (CommentRange & { anchor: CommentAnchor }) | null {
  const index = textIndex(state.doc);
  let { from, to } = state.selection;
  if (from === to) {
    const $at = state.doc.resolve(from);
    if (!$at.parent.isTextblock) return null;
    const text = $at.parent.textBetween(0, $at.parent.content.size, undefined, "\uFFFC");
    let start = $at.parentOffset;
    let end = $at.parentOffset;
    while (start > 0 && WORD.test(text[start - 1]!)) start--;
    while (end < text.length && WORD.test(text[end]!)) end++;
    if (start === end) return null;
    from = $at.start() + start;
    to = $at.start() + end;
  }
  const start = toTextOffset(index, from) ?? nextTextOffset(index, from);
  const end = toTextOffset(index, to) ?? previousTextOffset(index, to);
  if (start === null || end === null) return null;
  // Trim the line breaks and spaces at either end: a selection of whole paragraphs quotes their words.
  let a = start;
  let b = end;
  while (a < b && /\s/.test(index.text[a]!)) a++;
  while (b > a && /\s/.test(index.text[b - 1]!)) b--;
  const anchor = anchorAt(index.text, a, b);
  const docFrom = toDocPos(index, a);
  const docTo = toDocPos(index, b);
  if (!anchor || docFrom === null || docTo === null) return null;
  return { from: docFrom, to: docTo, anchor };
}

/** A position between blocks (a selection starting before a paragraph): the start of the next block's text. */
function nextTextOffset(index: ReturnType<typeof textIndex>, pos: number): number | null {
  const block = index.blocks.find((b) => b.pos >= pos);
  return block ? block.start : null;
}

/** A position between blocks (a selection ending after a paragraph): the end of the previous block's text. */
function previousTextOffset(index: ReturnType<typeof textIndex>, pos: number): number | null {
  const block = index.blocks.findLast((b) => b.pos <= pos);
  return block ? block.end : null;
}

/**
 * The anchors to write back after a save: each open thread whose text has moved or changed since its anchor was
 * made, as it is now. A thread whose text is gone keeps the anchor it had.
 */
export function movedAnchors(state: EditorState): { id: string; anchor: CommentAnchor }[] {
  const plugin = commentsKey.getState(state);
  if (!plugin) return [];
  const index = textIndex(state.doc);
  const moved: { id: string; anchor: CommentAnchor }[] = [];
  for (const [id, range] of plugin.ranges) {
    const stored = plugin.known.get(id);
    if (!range || !stored) continue;
    const from = toTextOffset(index, range.from);
    const to = toTextOffset(index, range.to);
    if (from === null || to === null) continue;
    const anchor = anchorAt(index.text, from, to);
    if (anchor && !sameAnchor(anchor, stored)) moved.push({ id, anchor });
  }
  return moved;
}
