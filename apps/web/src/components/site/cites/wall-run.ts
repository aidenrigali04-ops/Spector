import { yearsOf } from "./books";

/*
 * What stands on the hero's wall of law reports. The wall is a ring of places, numbered on without end; a set of books
 * says which volume stands at which place. Asking for another volume plans a turn: nearby in the same set the wall just
 * turns to it, and otherwise the set in view runs out on the far side while the new one comes round.
 */

/** How the books of a family are bound. */
export type Binding = "reporter" | "supplement" | "court" | "region" | "state";

export interface Row {
  abbr: string;
  binding: Binding;
  /** The set's last volume; 0 when it goes on, or nobody has counted. */
  last: number;
  /** The volume at place 0. Every other place follows from it. */
  zero: number;
}

export interface Standing {
  abbr: string;
  binding: Binding;
  volume: number;
  /** About when the volume came out, when that's known. */
  year: number;
}

/** Books in sight on either side of the one in front. */
export const REACH = 22;
/** The pool of books the wall is drawn with: those in sight, and a few that wait out of it. */
export const POOL = 60;
export const RADIUS = 900;
export const BOOK = { width: 66, height: 330, depth: 190 };
/** The turn from one book to the next, in radians. */
export const STEP = (BOOK.width + 1) / RADIUS;
/** How many places past the last volume the wall turns to show that nothing is there. */
const PAST_THE_END = 3;

const BINDINGS: [RegExp, Binding][] = [
  [/^(?:U\.S\.|S\. Ct\.|L\. Ed\.)/, "court"],
  [/^F\. Supp/, "supplement"],
  [/^(?:F\.|B\.R\.)/, "reporter"],
  [/^(?:A\.|P\.|N\.E\.|N\.W\.|S\.E\.|S\.W\.|So\.)(?:\d|\s\d|$)/, "region"],
];
export const bindingOf = (abbr: string): Binding => BINDINGS.find(([like]) => like.test(abbr))?.[1] ?? "state";

export const rowFor = (abbr: string, last: number, volume: number, at: number): Row => ({ abbr, binding: bindingOf(abbr), last, zero: volume - at });

/** Two sets of books on one wall: `before` stands at the places below the seam, `after` from it on. */
export interface Wall {
  before: Row;
  after: Row;
  seam: number;
}

export const oneRow = (row: Row): Wall => ({ before: row, after: row, seam: 0 });

/** The book at a place, or null where the wall has a gap. */
export function standingAt(place: number, wall: Wall): Standing | null {
  // A bare place between two sets, so they read as two.
  if (wall.before !== wall.after && place === wall.seam) return null;
  const row = place < wall.seam ? wall.before : wall.after;
  const volume = row.zero + place;
  if (volume < 1 || (row.last > 0 && volume > row.last)) return null;
  return { abbr: row.abbr, binding: row.binding, volume, year: yearsOf(row, volume)?.about ?? 0 };
}

export interface Trip {
  wall: Wall;
  /** The place the wall turns to. */
  to: number;
  /** Where the asked-for volume would stand: past `to` when the set ends before it. */
  gap: number | null;
}

/** Plans the turn from the place in front now to a volume of a set. */
export function plan(now: { wall: Wall; at: number }, abbr: string, last: number, volume: number): Trip {
  const missing = last > 0 && volume > last;
  // Past the end, the wall stops where its last books are still in view and the empty place stands in front.
  const shown = missing ? last + PAST_THE_END : volume;
  const front = now.at < now.wall.seam ? now.wall.before : now.wall.after;
  const near = front.abbr === abbr ? shown - (front.zero + now.at) : Infinity;
  if (Math.abs(near) <= REACH * 2) return { wall: oneRow(front), to: now.at + near, gap: missing ? now.at + near : null };

  // Forward for a later volume, back for an earlier one, and forward for another set.
  const way = front.abbr === abbr && near < 0 ? -1 : 1;
  const to = now.at + way * (REACH * 2 + 14);
  const row = rowFor(abbr, last, shown, to);
  const seam = now.at + way * (REACH + 3);
  return { wall: way > 0 ? { before: front, after: row, seam } : { before: row, after: front, seam }, to, gap: missing ? to : null };
}

/** How long a turn takes: a few places quickly, a long way in one sweep. */
export const turnTime = (places: number) => Math.min(1700, 320 + Math.abs(places) * 34);

/** The place each of the pool's books stands for when `at` is in front, so a book keeps its place while it's in sight. */
export function placeOf(book: number, at: number): number {
  const first = Math.round(at) - POOL / 2;
  return first + ((((book - first) % POOL) + POOL) % POOL);
}
