/*
 * The words of a draft's time lines, or of one time entry, checked before a client reads them (M5, Slice 6d): better
 * words for the same work, and what's left to the person. Shared by the call
 * (packages/brain/src/features/invoices/narratives.ts), its routes and what shows it. Nothing here can change a line's hours, day, person or rate: there is no place for one.
 */

/** As many lines as are read at once. */
export const NARRATIVES_AT_ONCE = 40;
/** The longest a line's description may be. */
export const NARRATIVE_MAX = 2_000;

export interface NarrativeFinding {
  /** The line, counted from 1 as the editor counts them. */
  n: number;
  /** Its words when it was read: they are replaced only while they're still these. */
  was: string;
  /** Better words for the same work. Null when it reads well as it is, or when what was written didn't hold up. */
  words: string | null;
  /** Better words were written, and said more or less than the line does. */
  dropped: boolean;
  /** It has more than one piece of work under one time. */
  block: boolean;
  /** It says too little for a client to see what the work was. */
  vague: boolean;
  /** Its own words that say what the firm thinks, which a client's bill shouldn't. */
  strategy: string | null;
}

export interface NarrativesAnswer {
  /** "refused": the model wouldn't read them. */
  status: "read" | "refused";
  /** Only the lines there's something to say of, in their order. */
  findings: NarrativeFinding[];
  /** How many time lines were read. */
  read: number;
  /** The last line that was read, to go on after; null when none are left. */
  after: number | null;
  /** How many time lines are left. */
  left: number;
}
