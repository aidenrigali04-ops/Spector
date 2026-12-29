import type { AiRecordKind, RecordLink } from "../ai-records";
import type { DocPassage, PassageLink } from "./passages";

/*
 * A document checked against the firm's records (Slice 8, Task 38): the amounts, dates, times and names it has that a
 * record states too. The model says which two are about the same thing. Whether they're alike is worked out by code
 * (packages/brain/src/features/docs/record-check.ts), and each links to both places.
 */

export const RECORD_VALUES = ["amount", "date", "time", "name"] as const;
export type RecordValue = (typeof RECORD_VALUES)[number];

/** The most one check compares. */
export const RECORD_PAIRS_MAX = 60;

/** The records that settle what a document should say. Notes, messages, drafts and what's in other documents don't. */
export const CHECKED_RECORDS: readonly AiRecordKind[] = ["client", "contacts", "matter", "fact", "agreement", "offer", "invoice", "event", "task"];

/** One thing the document and a record both state. */
export interface RecordPair {
  kind: RecordValue;
  /** What both are: "The monthly rent". */
  about: string;
  /** The document's words, and the record's, as each has them. */
  words: string;
  says: string;
  from: PassageLink;
  record: RecordLink;
  /** The document's words are only suggested: it doesn't say so yet. */
  suggested?: true;
  /** What to know of the record before it's relied on: "Client-reported", "Not signed by everyone yet". */
  mark?: string;
}

export type DocRecordCheck =
  | {
      status: "compared";
      /** `same`: the records that do say what the document says of the same thing. */
      differ: (RecordPair & { same: RecordLink[] })[];
      agree: RecordPair[];
      /** In both, and not for code to compare: a month and thirty days, two currencies, a time with no zone. */
      unclear: RecordPair[];
      /** How many were left out, because the words weren't where they were said to be or the list was full. */
      dropped: number;
    }
  /** Nothing on file that the person asking can open. */
  | { status: "no_records" }
  /** Nothing that's in both. */
  | { status: "unmatched" }
  /** An answer came back, and none of its words were where it said. */
  | { status: "unbacked" }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

/** Letters on each side of a figure that say what it is, and the most words taken in all. */
const AROUND = 50;
const WORDS = 200;

/** The words around a document's figures ("monthly rent of $14,800"): what a long agreement is read by, to compare. */
export function aroundFigures(passages: readonly DocPassage[]): string {
  const words = new Set<string>();
  for (const { text } of passages)
    for (const m of text.matchAll(/\d[\d,./:-]*/g))
      for (const word of text.slice(Math.max(0, m.index - AROUND), m.index + m[0].length + AROUND).match(/[\p{L}\d][\p{L}\d.,/-]*[\p{L}\d]/gu) ?? []) {
        if (words.size >= WORDS) return [...words].join(" ");
        words.add(word.toLowerCase());
      }
  return [...words].join(" ");
}
