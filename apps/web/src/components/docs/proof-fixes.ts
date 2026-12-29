import type { DocFix } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { marksAsTheyAre } from "./extensions/drafted";
import { dispatchAlone, replaceRange } from "./find-replace";
import { putInAnew } from "./put-in-anew";
import type { Spot } from "./rewrite-selection";
import { textIndex } from "./text-index";
import { carriedSpots } from "./write-at";

/*
 * What a proofread found (Slice 8, Task 43), on the editor's side: where each fix is in the text as it's edited,
 * whether it's still to be made, and making it. A fix goes in the way the person is editing: as their edit, or in
 * Suggesting as their suggestion.
 */

/** "open": the words are there as they were read. "fixed": they read as the fix has them, whoever wrote it. "gone": neither. */
export type FixState = "open" | "fixed" | "gone";
export interface PlacedFix extends Spot {
  fix: DocFix;
  state: FixState;
}

/** The words from one place to another in a paragraph, without those only suggested in, or out; null across two of them. */
function wordsThere(doc: PMNode, { from, to }: Spot, without: "insertion" | "deletion"): string | null {
  if (from >= to || to > doc.content.size || !doc.resolve(from).sameParent(doc.resolve(to))) return null;
  let words = "";
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline || node.marks.some((m) => m.type.name === without)) return;
    words += node.isText ? node.text!.slice(Math.max(0, from - pos), to - pos) : "\uFFFC";
  });
  return words;
}

function stateOf(doc: PMNode, spot: Spot, { was, now }: DocFix): FixState {
  const stands = wordsThere(doc, spot, "deletion");
  if (stands === now) return "fixed";
  return stands === was && wordsThere(doc, spot, "insertion") === was ? "open" : "gone";
}

/** Where each fix is: where it was read, or where its words with the ones around them are, when that's one place. */
export function placeFixes(doc: PMNode, fixes: readonly DocFix[]): PlacedFix[] {
  const { text, blocks } = textIndex(doc);
  return fixes.map((fix) => {
    const block = blocks[fix.index];
    const there = block && block.start + fix.end <= block.end && text.slice(block.start + fix.start, block.start + fix.end) === fix.was;
    let spot: Spot = { from: 0, to: 0 };
    if (there) spot = { from: block.pos + fix.start, to: block.pos + fix.end };
    else {
      const [before, after] = [fix.before.slice(-20), fix.after.slice(0, 20)];
      const words = before + fix.was + after;
      const at = text.indexOf(words);
      const home = at < 0 || text.includes(words, at + 1) ? undefined : blocks.find((b) => b.start <= at && at + words.length <= b.end);
      if (home) spot = { from: home.pos + at + before.length - home.start, to: home.pos + at + before.length + fix.was.length - home.start };
    }
    return { fix, ...spot, state: stateOf(doc, spot, fix) };
  });
}

/** The same in the document as it's now, when nobody followed it meanwhile. */
export function placeAgain(doc: PMNode, placed: readonly PlacedFix[]): PlacedFix[] {
  const anew = placeFixes(doc, placed.map((p) => p.fix));
  return placed.map((p, i) => {
    const state = stateOf(doc, p, p.fix);
    return state === "gone" ? anew[i]! : { ...p, state };
  });
}

/** Where they are after a change, and what became of each. The same list when nothing did. */
export function carryFixes(tr: Transaction, placed: readonly PlacedFix[]): readonly PlacedFix[] {
  if (!tr.docChanged) return placed;
  const inner = carriedSpots(tr, placed);
  const anew = putInAnew(tr);
  return placed.map((p, i) => {
    // Typed beside, it isn't a part of it. Put in its place, it is.
    const within = { ...inner[i]!, state: stateOf(tr.doc, inner[i]!, p.fix) };
    if (anew || within.state !== "gone") return { ...p, ...within };
    const around = { from: tr.mapping.map(p.from, -1), to: tr.mapping.map(p.to, 1) };
    return { ...p, ...around, state: stateOf(tr.doc, around, p.fix) };
  });
}

/** Whether all of it is formatted alike. */
function evenly(doc: PMNode, { from, to }: Spot): boolean {
  const node = doc.nodeAt(from);
  return Boolean(node?.isText) && doc.resolve(from).textOffset + (to - from) <= node!.nodeSize;
}

const PARTS = /\s+|\S+/g;
/** What to change for one fix, the last first: all of it, or only the letters that differ, word by word, where the words don't look alike. */
function changesOf(doc: PMNode, { fix: { was, now }, from, to }: PlacedFix): { from: number; to: number; text: string }[] {
  if (evenly(doc, { from, to })) return [{ from, to, text: now }];
  const [old, next] = [was.match(PARTS)!, now.match(PARTS)!];
  const pairs = old.length === next.length ? old.map((o, i) => [o, next[i]!] as const) : [[was, now] as const];
  let at = from;
  const out: { from: number; to: number; text: string }[] = [];
  for (const [a, b] of pairs) {
    const most = Math.min(a.length, b.length);
    let [head, tail] = [0, 0];
    while (head < most && a[head] === b[head]) head++;
    while (tail < most - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
    if (a !== b) out.unshift({ from: at + head, to: at + a.length - tail, text: b.slice(head, b.length - tail) });
    at += a.length;
  }
  return out;
}

/** Makes these fixes, as one step to undo: how many were made. One whose words have changed is left out. */
export function makeFixes(editor: Editor, placed: readonly PlacedFix[]): number {
  if (editor.isDestroyed || !editor.isEditable) return 0;
  const { tr } = editor.state;
  const open = placed.filter((p) => stateOf(tr.doc, p, p.fix) === "open").sort((a, b) => b.from - a.from);
  // From the last back, so each leaves the places of those before it alone.
  for (const p of open) for (const { from, to, text } of changesOf(tr.doc, p)) replaceRange(tr, from, to, text);
  // Nobody read the paragraph for it: what Spector wrote there is still to be read.
  if (open.length) dispatchAlone(editor, marksAsTheyAre(tr));
  return open.length;
}
