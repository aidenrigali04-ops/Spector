import { proofAround, proofPart, STAND_IN, type DocFix, type DocJSON, type ProofPiece } from "@spector/core/docs";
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
  /** What touches the words on each side, as it was when they were found. */
  beside: string;
}

/** The words from one place to another in a paragraph, without those only suggested in, or out; null across two of them. */
export function wordsThere(doc: PMNode, { from, to }: Spot, without: "insertion" | "deletion"): string | null {
  if (from >= to || to > doc.content.size || !doc.resolve(from).sameParent(doc.resolve(to))) return null;
  let words = "";
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline || node.marks.some((m) => m.type.name === without)) return;
    words += node.isText ? node.text!.slice(Math.max(0, from - pos), to - pos) : "\uFFFC";
  });
  return words;
}

/** The character on each side of a place, and whether it's only suggested in or out. */
function besideOf(doc: PMNode, { from, to }: Spot): string {
  const [start, end] = [doc.resolve(from), doc.resolve(to)];
  const at = (pos: number, there: boolean) => {
    const node = there ? doc.nodeAt(pos) : null;
    if (!node?.isInline) return "|";
    return `${node.isText ? node.text!.charAt(doc.resolve(pos).textOffset) : STAND_IN}${node.marks.some((m) => m.type.name === "insertion") ? "+" : node.marks.some((m) => m.type.name === "deletion") ? "-" : ""}`;
  };
  return at(from - 1, start.parentOffset > 0) + at(to, end.parentOffset < end.parent.content.size);
}

const inWord = /[\p{L}\p{N}]/u;
/** Whether what the fix puts in beside the words is beside them already: "to" typed after "subject", for "subject to". */
function hasIt(doc: PMNode, { from, to }: Spot, { was, now }: DocFix): boolean {
  const [start, end] = [doc.resolve(from), doc.resolve(to)];
  const more = now.length - was.length;
  if (more <= 0) return false;
  if (now.startsWith(was)) {
    const after = wordsThere(doc, { from: to, to: end.end() }, "deletion") ?? "";
    if (after.startsWith(now.slice(was.length)) && !(inWord.test(now.at(-1)!) && inWord.test(after.charAt(more)))) return true;
  }
  if (now.endsWith(was)) {
    const before = wordsThere(doc, { from: start.start(), to: from }, "deletion") ?? "";
    if (before.endsWith(now.slice(0, more)) && !(inWord.test(now.charAt(0)) && inWord.test(before.charAt(before.length - more - 1)))) return true;
  }
  return false;
}

/** What became of a fix whose words are here. With `beside`, one whose words have run into something typed since is gone. */
function stateOf(doc: PMNode, spot: Spot, fix: DocFix, beside?: string): FixState {
  const stands = wordsThere(doc, spot, "deletion");
  if (stands === null) return "gone";
  if (stands === fix.now) return "fixed";
  if (stands !== fix.was || wordsThere(doc, spot, "insertion") !== fix.was) return "gone";
  if (hasIt(doc, spot, fix)) return "fixed";
  return beside === undefined || beside === besideOf(doc, spot) ? "open" : "gone";
}

const NEAR = 20;
/** The document as the proofread read it, where the page's own nodes don't say what they read as: an agreement's variables have their values. */
export type ReadsAs = (content: DocJSON) => DocJSON;

/** The document's paragraphs, as a proofread is given them. */
function piecesOf(doc: PMNode, reads: ReadsAs | undefined): ProofPiece[] {
  const saved = doc.toJSON() as DocJSON;
  const content = reads ? reads(saved) : saved;
  const pieces: ProofPiece[] = [];
  for (let from: number | null = 0; from !== null; ) {
    const part = proofPart(content, from);
    pieces.push(...part.pieces);
    from = part.next;
  }
  return pieces;
}

/** Where each fix is: the one place its words are with the ones around them, or where it was read when there are more. */
export function placeFixes(doc: PMNode, fixes: readonly DocFix[], reads?: ReadsAs): PlacedFix[] {
  const { blocks } = textIndex(doc);
  const pieces = fixes.length ? piecesOf(doc, reads) : [];
  return fixes.map((fix) => {
    const places = pieces.flatMap((piece) => {
      const found: { read: boolean; from: number; to: number }[] = [];
      for (let at = piece.text.indexOf(fix.was); at >= 0; at = piece.text.indexOf(fix.was, at + 1)) {
        const { before, after } = proofAround(piece, at, at + fix.was.length);
        // A paragraph's start and end count too: with fewer words around it than that, they have to be all there are.
        if (before.slice(-NEAR) !== fix.before.slice(-NEAR) || after.slice(0, NEAR) !== fix.after.slice(0, NEAR)) continue;
        const [start, end] = [piece.at[at]!, piece.at[at + fix.was.length - 1]! + 1];
        const { pos } = blocks[piece.index]!;
        found.push({ from: pos + start, to: pos + end, read: piece.index === fix.index && start === fix.start && before === fix.before && after === fix.after });
      }
      return found;
    });
    const place = places.length === 1 ? places[0] : places.find((p) => p.read);
    if (!place) return { fix, from: 0, to: 0, state: "gone", beside: "" };
    const spot = { from: place.from, to: place.to };
    return { fix, ...spot, state: stateOf(doc, spot, fix), beside: besideOf(doc, spot) };
  });
}

/** The same in the document as it's now, when nobody followed it meanwhile. */
export function placeAgain(doc: PMNode, placed: readonly PlacedFix[], reads?: ReadsAs): PlacedFix[] {
  const anew = placeFixes(doc, placed.map((p) => p.fix), reads);
  return placed.map((p, i) => {
    const state = stateOf(doc, p, p.fix, p.beside);
    return state === "gone" ? anew[i]! : { ...p, state };
  });
}

/** Where they are after a change, and what became of each. The same list when nothing did. */
export function carryFixes(tr: Transaction, placed: readonly PlacedFix[]): readonly PlacedFix[] {
  if (!tr.docChanged) return placed;
  const inner = carriedSpots(tr, placed);
  const anew = putInAnew(tr);
  return placed.map((p, i) => {
    // With what was typed right beside it, or put in its place, it may read as the fix has it.
    const around = { from: tr.mapping.map(p.from, -1), to: tr.mapping.map(p.to, 1) };
    if (!anew && wordsThere(tr.doc, around, "deletion") === p.fix.now) return { ...p, ...around, state: "fixed" };
    const within = { ...p, ...inner[i]!, state: stateOf(tr.doc, inner[i]!, p.fix, p.beside) };
    if (anew || within.state !== "gone" || wordsThere(tr.doc, within, "deletion") === p.fix.was) return within;
    return { ...p, ...around, state: stateOf(tr.doc, around, p.fix, p.beside) };
  });
}

/** Where the block with this number starts; null when there's none. */
export const blockAt = (doc: PMNode, index: number): number | null => textIndex(doc).blocks[index]?.pos ?? null;
/** That place after a change, and which block it's in, or the next one when its own is gone. */
export const carryPlace = (tr: Transaction, pos: number): number => (tr.docChanged ? carriedSpots(tr, [{ from: pos, to: pos }])[0]!.from : pos);
export function blockFrom(doc: PMNode, pos: number): number {
  const { blocks } = textIndex(doc);
  const at = blocks.findIndex((b) => b.pos + (b.end - b.start) >= pos);
  return at < 0 ? blocks.length : at;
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

/** Takes back those that were made, as one step to undo: how many were. One whose words were changed since is left. */
export function unmakeFixes(editor: Editor, placed: readonly PlacedFix[]): number {
  if (editor.isDestroyed) return 0;
  const { doc } = editor.state;
  return makeFixes(editor, placed.filter((p) => p.state === "fixed").map((p) => ({ ...p, fix: { ...p.fix, was: p.fix.now, now: p.fix.was }, state: "open", beside: besideOf(doc, p) })));
}

/** Makes these fixes, as one step to undo: how many were made. One whose words have changed is left out. */
export function makeFixes(editor: Editor, placed: readonly PlacedFix[]): number {
  if (editor.isDestroyed || !editor.isEditable) return 0;
  const { tr } = editor.state;
  const open = placed.filter((p) => stateOf(tr.doc, p, p.fix, p.beside) === "open").sort((a, b) => b.from - a.from);
  // From the last back, so each leaves the places of those before it alone.
  for (const p of open) for (const { from, to, text } of changesOf(tr.doc, p)) replaceRange(tr, from, to, text);
  // Nobody read the paragraph for it: what Spector wrote there is still to be read.
  if (open.length) dispatchAlone(editor, marksAsTheyAre(tr));
  return open.length;
}
