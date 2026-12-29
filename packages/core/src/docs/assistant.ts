import type { RecordLink } from "../ai-records";
import type { PassageLink } from "./passages";

/*
 * What the Docs assistant answers with (Slice 8): points, each resting on passages of the document. The server makes
 * them (packages/brain/src/features/docs/read.ts), the panel draws them.
 */

/** The longest question asked of a document. */
export const DOC_QUESTION_MAX = 2_000;
/** The most of a document read at once, in characters: about 130 pages. Past it nothing is read, and the panel says so. */
export const DOC_READ_MAX = 400_000;
/** The most of a selection a question carries with it, in characters. */
export const DOC_ABOUT_MAX = 4_000;
/** Earlier questions and answers sent with a new one, so "and the second?" has something to stand on. */
export const DOC_EARLIER_MAX = 4;
export const DOC_EARLIER_ANSWER_MAX = 4_000;
/** The most that's told of what an earlier answer said and its sources didn't, and the length of each. */
export const DOC_EARLIER_UNSURE_MAX = 40;
export const DOC_UNSURE_CHARS = 300;

/** One thing the answer says, and where the document, or a record of the firm's, says it. */
export interface DocPoint {
  text: string;
  from: PassageLink[];
  /** The firm's records it rests on, when it rests on any. */
  records?: RecordLink[];
  /** Figures and quotations in it that aren't in those passages and records: to check before using. */
  unsure: string[];
}

export type DocReading =
  /** `dropped`: how many points were left out because they named no passage. */
  | { status: "answered"; points: DocPoint[]; dropped: number }
  /** The document doesn't say, and neither does any record that was read. */
  | { status: "not_in_document" }
  /** An answer came back, and nothing in it pointed to the document. */
  | { status: "unbacked" }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

/**
 * What comes back when a question may also ask for something to be done to the document. That isn't done here: it opens
 * where it can be read first, as new text after the passage in `at` (Help me write), or as a change to those in `at`.
 * No passage: what's selected, or none was found. `request` is what's asked for, with what "that" meant said out.
 */
export type DocToDo = { status: "to_do"; todo: "write" | "change"; request: string; at: PassageLink[] };
export type DocAnswer = DocReading | DocToDo;

/** An earlier question of this conversation and what it was answered. */
export interface DocEarlier {
  question: string;
  answer: string;
  /** What the answer said that its sources don't: nothing is written or changed from it unless the person says it too. */
  unsure?: readonly string[];
}
