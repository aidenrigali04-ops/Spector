import { blanksIn, valueAt, type BlankPlace, type DocBlank, type DocJSON } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { marksAsTheyAre } from "./extensions/drafted";
import { dispatchAlone, replaceRange } from "./find-replace";
import { wordsThere, type ReadsAs } from "./proof-fixes";
import { putInAnew } from "./put-in-anew";
import type { Spot } from "./rewrite-selection";
import { textIndex } from "./text-index";
import { carriedSpots } from "./write-at";

/*
 * Smart fill (Slice 8), on the editor's side: where each blank is in the text as it's edited, whether it's still to be
 * filled, and filling it. A value goes in the way the person is editing: as their edit, or in Suggesting as their
 * suggestion. `reads` is how the text was read, where its nodes don't say so themselves: an agreement's variables.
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

interface There {
  key?: string;
  place: BlankPlace;
}
const placesOf = (blanks: readonly DocBlank[]): There[] => blanks.flatMap(({ key, places }) => places.map((place) => ({ ...(key ? { key } : {}), place })));
const read = (doc: PMNode, reads: ReadsAs | undefined): DocJSON => (reads ? reads(doc.toJSON() as DocJSON) : (doc.toJSON() as DocJSON));
const placesIn = (doc: PMNode, reads?: ReadsAs): There[] => placesOf(blanksIn(read(doc, reads)).blanks);
/** What tells a place from another: how it reads, all the words around it, its heading, and its row. */
const readsLike = ({ key = "", place: { shows, before, after, under = "", row = "" } }: There) => JSON.stringify([key, shows, before, after, under, row]);

/**
 * Where each of these places is in `doc`: the one that reads the same, words around it and all. Where several do, they're
 * taken in order, and only when as many are there now: with one more or one fewer, nobody can tell which is which, and
 * none of them is taken for another.
 */
function findPlaces(doc: PMNode, places: readonly There[], reads?: ReadsAs): (Spot | null)[] {
  if (!places.length) return [];
  const { blocks } = textIndex(doc);
  const byReading = (these: readonly There[]) => {
    const groups = new Map<string, There[]>();
    for (const t of these) groups.set(readsLike(t), [...(groups.get(readsLike(t)) ?? []), t]);
    return groups;
  };
  const [now, all] = [byReading(placesIn(doc, reads)), byReading(places)];
  return places.map((p) => {
    const [alike, there] = [all.get(readsLike(p))!, now.get(readsLike(p)) ?? []];
    if (alike.length !== there.length) return null;
    const { block, start, size } = there[alike.indexOf(p)]!.place;
    const from = blocks[block]!.pos + start;
    return { from, to: from + size };
  });
}

const NOWHERE: Spot = { from: 0, to: 0 };
/** Where each blank is, at every place it's in. One that can't be told from another, or isn't there any more, is gone. */
export function placeBlanks(doc: PMNode, blanks: readonly DocBlank[], reads?: ReadsAs): PlacedBlank[] {
  const spots = findPlaces(doc, placesOf(blanks), reads);
  let n = 0;
  return blanks.flatMap(({ key, places }, blank) =>
    places.map((place): PlacedBlank => {
      const spot = spots[n++];
      return { blank, place, ...(key ? { key } : {}), put: null, ...(spot ?? NOWHERE), state: spot ? "open" : "gone" };
    }),
  );
}

/** Two can't be in one place: each that's still to be filled where another is has lost its own. */
const apart = (placed: PlacedBlank[]): PlacedBlank[] =>
  placed.map((p) => (p.state === "open" && placed.some((o) => o !== p && o.state !== "gone" && o.from < p.to && p.from < o.to) ? { ...p, state: "gone" } : p));

/** The blank itself, among what was put there with it: an undo puts two that touch back together. */
function within(doc: PMNode, { from, to }: Spot, { place: { shows }, key }: PlacedBlank): Spot[] {
  const words = key || to - from <= shows.length ? null : wordsThere(doc, { from, to }, "deletion");
  const at = words?.indexOf(shows) ?? -1;
  return at < 0 || words!.indexOf(shows, at + 1) >= 0 ? [] : [{ from: from + at, to: from + at + shows.length }];
}

/** Where they are after a change, and what became of each. The same list when nothing changed. */
export function carryBlanks(tr: Transaction, placed: readonly PlacedBlank[], reads?: ReadsAs): readonly PlacedBlank[] {
  if (!tr.docChanged) return placed;
  if (putInAnew(tr)) return carriedAnew(tr, placed, reads);
  const { mapping } = tr;
  return apart(
    placed.map((p) => {
      const at = (from: number, to: number): Spot => ({ from: mapping.map(p.from, from), to: mapping.map(p.to, to) });
      // What's put in place of a blank, and the blank an undo puts back, are both at its edges; so is what goes in the next one's place.
      const around = at(-1, 1);
      for (const spot of [around, at(1, -1), at(-1, -1), at(1, 1), ...within(tr.doc, around, p)]) {
        const state = stateOf(tr.doc, spot, p);
        if (state !== "gone") return { ...p, ...spot, state };
      }
      return { ...p, ...around, state: "gone" };
    }),
  );
}

/** The whole text was put in anew: what's still to be filled is found by how it read there, and what was filled by its paragraph. */
function carriedAnew(tr: Transaction, placed: readonly PlacedBlank[], reads?: ReadsAs): PlacedBlank[] {
  const { blocks } = textIndex(tr.before);
  const was = placesIn(tr.before, reads);
  const spots = findPlaces(tr.doc, was, reads);
  const filled = carriedSpots(tr, placed);
  return apart(
    placed.map((p, i) => {
      if (p.state === "open") {
        const spot = spots[was.findIndex(({ place }) => blocks[place.block]!.pos + place.start === p.from)];
        return spot ? { ...p, ...spot } : { ...p, ...NOWHERE, state: "gone" };
      }
      return { ...p, ...filled[i]!, state: p.state === "filled" ? stateOf(tr.doc, filled[i]!, p) : "gone" };
    }),
  );
}

/** Where an answer's blanks are, followed for as long as the editor is open, whether or not the list of them is on screen. */
export interface FollowedBlanks {
  readonly editor: Editor;
  placed: readonly PlacedBlank[];
  /** The answer came: its blanks, each where it was when it was read, carried along since. */
  take: (blanks: readonly DocBlank[]) => void;
  /** Calls back after each change to the text; returns how to stop. */
  onChange: (then: () => void) => () => void;
  stop: () => void;
}

/** Follows the document's blanks from now, when their answers are asked for, or else those of an answer, found by how they read. */
export function followBlanks(editor: Editor, answered?: readonly DocBlank[], reads?: ReadsAs): FollowedBlanks {
  const { doc } = editor.state;
  const told = new Set<() => void>();
  const changed = ({ transaction }: { transaction: Transaction }) => {
    const was = followed.placed;
    followed.placed = carryBlanks(transaction, was, reads);
    if (followed.placed !== was) for (const then of told) then();
  };
  const where = (t: There) => `${t.place.block}:${t.place.start}:${readsLike(t)}`;
  const followed: FollowedBlanks = {
    editor,
    placed: answered ? placeBlanks(doc, answered, reads) : placedAsRead(doc, blanksIn(read(doc, reads)).blanks),
    take: (blanks) => {
      const mine = new Map(followed.placed.map((p) => [where(p), p]));
      // The text was edited just before it was read: of those that read alike, nobody can tell which is which.
      const unsure = new Set(placesOf(blanks).filter((t) => !mine.has(where(t))).map(readsLike));
      followed.placed = blanks.flatMap(({ key, places }, blank) =>
        places.map((place): PlacedBlank => {
          const t = { ...(key ? { key } : {}), place };
          const own = unsure.has(readsLike(t)) ? undefined : mine.get(where(t));
          return { ...(own ?? { put: null, ...NOWHERE, state: "gone" }), ...t, blank };
        }),
      );
    },
    onChange: (then) => {
      told.add(then);
      return () => void told.delete(then);
    },
    stop: () => void editor.off("transaction", changed),
  };
  editor.on("transaction", changed);
  return followed;
}

/** The blanks just read from this very document, where they are. */
function placedAsRead(doc: PMNode, blanks: readonly DocBlank[]): PlacedBlank[] {
  const { blocks } = textIndex(doc);
  return blanks.flatMap(({ key, places }, blank) =>
    places.map((place): PlacedBlank => {
      const from = blocks[place.block]!.pos + place.start;
      return { blank, place, ...(key ? { key } : {}), put: null, from, to: from + place.size, state: "open" };
    }),
  );
}

/** Whether a value can go in at every place of a blank as the words around them read. */
export const fitsIn = (value: string, { places }: Pick<DocBlank, "places">): boolean => places.every((place) => valueAt(value, place) !== null);

/** What each open place of these blanks is to read, by the value picked for each. */
export const withValues = (placed: readonly PlacedBlank[], values: ReadonlyMap<number, string>): PlacedBlank[] =>
  placed.map((p) => (p.state === "open" && values.has(p.blank) ? { ...p, put: valueAt(values.get(p.blank)!, p.place) } : p));

/** Puts these values in, as one step to undo: in how many places. One that isn't a blank any more is left alone. */
export function putInBlanks(editor: Editor, placed: readonly PlacedBlank[], values: ReadonlyMap<number, string>): number {
  if (editor.isDestroyed || !editor.isEditable) return 0;
  const { tr } = editor.state;
  const open = apart([...placed])
    .filter((p) => p.state === "open" && values.has(p.blank) && p.put && stateOf(tr.doc, p, { ...p, put: null }) === "open")
    .sort((a, b) => b.from - a.from);
  // From the last back, so each leaves the places of those before it alone.
  for (const { from, to, put, key } of open) {
    // In a field's place, the words are formatted as the field was.
    if (key) tr.replaceWith(from, to, tr.doc.type.schema.text(put!, tr.doc.nodeAt(from)!.marks));
    else replaceRange(tr, from, to, put!);
  }
  if (open.length) dispatchAlone(editor, marksAsTheyAre(tr));
  return open.length;
}
