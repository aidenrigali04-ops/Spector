import { DRAFT_ID, DRAFTED, draftedOf } from "@spector/core/docs";
import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { putInAnew } from "../put-in-anew";
import { asItIs } from "./suggestions";

/*
 * What Spector wrote and nobody has read yet (Slice 8, Task 40): a paragraph's `drafted` lists what in it to check, or
 * is empty when there's nothing, and is null for a person's own. It's the paragraph's and not a suggestion: the text
 * stands, and the rule beside it says it's still to be read. It goes when someone changes the paragraph's words or
 * keeps it (../drafted.ts), and by nothing else: not when it's restyled, split or joined to another, not by Replace
 * all, and not by what's only suggested.
 */

export interface DraftedBlock {
  pos: number;
  size: number;
  /** What in it to check. */
  checks: string[];
  /** The draft it's from. */
  id: string | null;
}

const draftedKey = new PluginKey<DraftedBlock[]>("drafted");
const LEAVES_MARKS = "drafted$as-they-are";
/** An edit that says itself what becomes of the marks: they're kept, or a change went through the text without a reading. */
export const marksAsTheyAre = (tr: Transaction): Transaction => tr.setMeta(LEAVES_MARKS, true);

const idOf = (node: PMNode): string | null => (typeof node.attrs[DRAFT_ID] === "string" ? node.attrs[DRAFT_ID] : null);

/** Every marked paragraph, in order; one with nothing in it too, so that what's then typed there is a person's. */
const read = (doc: PMNode): DraftedBlock[] => {
  const out: DraftedBlock[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const checks = draftedOf(node.attrs[DRAFTED]);
    if (checks) out.push({ pos, size: node.nodeSize, checks, id: idOf(node) });
    return false;
  });
  return out;
};

/** Every paragraph with something in it that's still to be read, in order. */
export const draftedIn = (state: EditorState): DraftedBlock[] => (draftedKey.getState(state) ?? []).filter((b) => b.size > 2);

/** A paragraph's words as they stand: without what's only suggested, and a chip or an image standing for itself. */
function wordsOf(node: PMNode): string {
  let words = "";
  node.forEach((child) => {
    if (!child.marks.some((m) => m.type.name === "insertion")) words += child.isText ? child.text! : "\uFFFC";
  });
  return words;
}

/** The text block after the one at `pos`, when nothing else is between them. */
function blockAfter(doc: PMNode, pos: number): number | null {
  const end = pos + doc.nodeAt(pos)!.nodeSize;
  let next: number | null = null;
  doc.nodesBetween(end, doc.content.size, (node, at) => {
    if (next !== null) return false;
    if (at >= end && node.isTextblock) next = at;
    return next === null;
  });
  return next;
}

/** What to check, in the half of a paragraph that has it; in both when it isn't there as it's written. */
const checksIn = (checks: readonly string[], piece: string, whole: string) => {
  const has = (words: string, c: string) => words.toLowerCase().includes(c.replace(/^[“"]|[”"]$/g, "").toLowerCase());
  return checks.filter((c) => has(piece, c) || !has(whole, c));
};

/**
 * What these edits leave marked. A paragraph whose words they changed was read by whoever changed them. One that was
 * only restyled keeps its mark, two halves of one each have it, and two put together have what there was to check in
 * both. Undo brings back what was there, and a newer save or an older version put in has its own marks.
 */
function marksAfter(trs: readonly Transaction[], before: EditorState, state: EditorState): Transaction | null {
  const was = draftedKey.getState(before) ?? [];
  if (!was.length || trs.some((tr) => tr.getMeta("history$") || tr.getMeta(LEAVES_MARKS) || putInAnew(tr))) return null;
  // Which paragraph each is in now, by its inside: its own start is replaced when it's restyled.
  const into = new Map<number, { words: string; checks: string[]; id: string | null; from: PMNode | null }>();
  // What was put in before its first word, in a line of its own: a person's, though Enter gave it the mark.
  const above = new Set<number>();
  for (const { pos, checks, id } of was) {
    let at: number | null = pos + 1;
    let start = at;
    for (const { mapping } of trs) {
      if (at === null) break;
      const to = mapping.mapResult(at, 1);
      at = to.deletedAcross ? null : to.pos;
      start = mapping.map(start, -1);
    }
    if (at === null) continue;
    const $at = state.doc.resolve(at);
    if (!$at.parent.isTextblock) continue;
    const $start = state.doc.resolve(start);
    if ($start.parent.isTextblock && $start.before() !== $at.before()) above.add($start.before());
    const from = before.doc.nodeAt(pos)!;
    const there = into.get($at.before());
    into.set($at.before(), { words: (there?.words ?? "") + wordsOf(from), checks: [...new Set([...(there?.checks ?? []), ...checks])], id: there?.id ?? id, from: there ? null : from });
  }
  const { tr } = state;
  const mark = (pos: number, checks: string[] | null, id: string | null) => {
    const node = state.doc.nodeAt(pos)!;
    if (JSON.stringify(draftedOf(node.attrs[DRAFTED])) !== JSON.stringify(checks)) tr.setNodeAttribute(pos, DRAFTED, checks);
    if (idOf(node) !== id) tr.setNodeAttribute(pos, DRAFT_ID, id);
  };
  for (const [pos, { words, checks, id, from }] of into) {
    const node = state.doc.nodeAt(pos)!;
    // Nothing in it was touched.
    if (node === from) continue;
    // Its words, and those of the paragraphs it was split into.
    const pieces = [{ pos, words: wordsOf(node) }];
    let all = pieces[0]!.words;
    while (all.length < words.length && words.startsWith(all)) {
      const next = blockAfter(state.doc, pieces.at(-1)!.pos);
      if (next === null || into.has(next)) break;
      const more = wordsOf(state.doc.nodeAt(next)!);
      pieces.push({ pos: next, words: more });
      all += more;
    }
    if (all === words) for (const piece of pieces) mark(piece.pos, pieces.length > 1 ? checksIn(checks, piece.words, words) : checks, id);
    else mark(pos, null, null);
  }
  for (const pos of above) if (!into.has(pos)) mark(pos, null, null);
  return tr.steps.length ? marksAsTheyAre(asItIs(tr)) : null;
}

export const Drafted = Extension.create({
  name: "drafted",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "codeBlock"],
        attributes: {
          [DRAFTED]: {
            default: null,
            // What's typed after it is a person's.
            keepOnSplit: false,
            parseHTML: (element) => {
              try {
                return draftedOf(JSON.parse(element.getAttribute("data-drafted") ?? "null"));
              } catch {
                return null;
              }
            },
            renderHTML: (attributes) => {
              const checks = draftedOf(attributes[DRAFTED]);
              return checks ? { "data-drafted": JSON.stringify(checks) } : {};
            },
          },
          [DRAFT_ID]: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element) => element.getAttribute("data-draft-id"),
            renderHTML: (attributes) => (typeof attributes[DRAFT_ID] === "string" ? { "data-draft-id": attributes[DRAFT_ID] } : {}),
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<DraftedBlock[]>({
        key: draftedKey,
        state: {
          init: (_config, state) => read(state.doc),
          apply: (tr, value) => (tr.docChanged ? read(tr.doc) : value),
        },
        appendTransaction: (trs, before, state) => (trs.some((tr) => tr.docChanged) ? marksAfter(trs, before, state) : null),
      }),
    ];
  },
});
