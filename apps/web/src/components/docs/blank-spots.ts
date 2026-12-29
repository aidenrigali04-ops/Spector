import { blanksIn, valueAt, type BlankPlace, type DocBlank, type DocJSON } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { marksAsTheyAre } from "./extensions/drafted";
import { dispatchAlone, replaceRange } from "./find-replace";
import { wordsThere } from "./proof-fixes";
import type { Spot } from "./rewrite-selection";
import { textIndex } from "./text-index";
import { carriedSpots } from "./write-at";

/*
 * Smart fill (Slice 8), on the editor's side: where each blank is in the text as it's edited, whether it's still to be
 * filled, and filling it. A value goes in the way the person is editing: as their edit, or in Suggesting as their
 * suggestion.
 */

/** "open": the blank is there as it was read. "filled": it reads as the value put in. "gone": neither. */
export type BlankState = "open" | "filled" | "gone";
export interface PlacedBlank extends Spot {
  /** Which of the blanks it's a place of. */
  blank: number;
  place: BlankPlace;
  /** A merge field's key: that place is a field, and not letters. */
  key?: string;
  /** What was put in it. */
  put: string | null;
  state: BlankState;
}

/** How a merge field reads among a paragraph's words (proof-fixes.ts, `wordsThere`). */
const FIELD = "\uFFFC";

function stateOf(doc: PMNode, spot: Spot, { place, key, put }: PlacedBlank): BlankState {
  const stands = wordsThere(doc, spot, "deletion");
  if (stands === null) return "gone";
  if (put !== null && stands === put) return "filled";
  if (key ? stands !== FIELD || doc.nodeAt(spot.from)?.attrs.key !== key : stands !== place.shows) return "gone";
  return wordsThere(doc, spot, "insertion") === stands ? "open" : "gone";
}

const NEAR = 20;
/** Where each blank is, at every place it's in: where it was read, or the one place it reads the same with the words around it. */
export function placeBlanks(doc: PMNode, blanks: readonly DocBlank[]): PlacedBlank[] {
  const { blocks } = textIndex(doc);
  const there = blanks.length ? blanksIn(doc.toJSON() as DocJSON).blanks.flatMap(({ key, places }) => places.map((place) => ({ key, place }))) : [];
  return blanks.flatMap(({ key, places }, blank) =>
    places.map((place): PlacedBlank => {
      const alike = there.filter((t) => t.key === key && t.place.shows === place.shows && t.place.before.slice(-NEAR) === place.before.slice(-NEAR) && t.place.after.slice(0, NEAR) === place.after.slice(0, NEAR));
      const now = alike.length === 1 ? alike[0] : alike.find((t) => t.place.block === place.block && t.place.start === place.start);
      const from = now ? blocks[now.place.block]!.pos + now.place.start : 0;
      return { blank, place, ...(key ? { key } : {}), put: null, from, to: now ? from + now.place.size : 0, state: now ? "open" : "gone" };
    }),
  );
}

/** The same in the document as it's now, when nobody followed it meanwhile. */
export function placeBlanksAgain(doc: PMNode, blanks: readonly DocBlank[], placed: readonly PlacedBlank[]): PlacedBlank[] {
  const anew = placeBlanks(doc, blanks);
  return placed.map((p, i) => {
    const state = stateOf(doc, p, p);
    return state === "gone" ? { ...anew[i]!, put: p.put } : { ...p, state };
  });
}

/** Where they are after a change, and what became of each. The same list when nothing changed. */
export function carryBlanks(tr: Transaction, placed: readonly PlacedBlank[]): readonly PlacedBlank[] {
  if (!tr.docChanged) return placed;
  const inner = carriedSpots(tr, placed);
  return placed.map((p, i) => {
    // What's put in place of a blank, and the blank an undo puts back, are both at its edges.
    const around = { from: tr.mapping.map(p.from, -1), to: tr.mapping.map(p.to, 1) };
    for (const spot of [around, inner[i]!]) {
      const state = stateOf(tr.doc, spot, p);
      if (state !== "gone") return { ...p, ...spot, state };
    }
    return { ...p, ...around, state: "gone" };
  });
}

/** What each open place of these blanks is to read, by the value picked for each. */
export const withValues = (placed: readonly PlacedBlank[], values: ReadonlyMap<number, string>): PlacedBlank[] =>
  placed.map((p) => (p.state === "open" && values.has(p.blank) ? { ...p, put: valueAt(values.get(p.blank)!, p.place) } : p));

/** Puts these values in, as one step to undo: in how many places. One that isn't a blank any more is left alone. */
export function putInBlanks(editor: Editor, placed: readonly PlacedBlank[], values: ReadonlyMap<number, string>): number {
  if (editor.isDestroyed || !editor.isEditable) return 0;
  const { tr } = editor.state;
  const open = placed.filter((p) => values.has(p.blank) && p.put && stateOf(tr.doc, p, { ...p, put: null }) === "open").sort((a, b) => b.from - a.from);
  // From the last back, so each leaves the places of those before it alone.
  for (const { from, to, put, key } of open) {
    // In a field's place, the words are formatted as the field was.
    if (key) tr.replaceWith(from, to, tr.doc.type.schema.text(put!, tr.doc.nodeAt(from)!.marks));
    else replaceRange(tr, from, to, put!);
  }
  if (open.length) dispatchAlone(editor, marksAsTheyAre(tr));
  return open.length;
}
