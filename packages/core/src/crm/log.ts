import type { FilledField, FillField } from "../ai-fields";
import type { ProposedTask } from "../meetings/spector";

/*
 * Rough notes of a call or a meeting, read as they're logged (M1, Slice 6): the note written out, what it leaves to be
 * done, and what it says has changed on file. The server makes it (packages/brain/src/features/clients/log.ts) when
 * someone asks. Nothing is saved until they log the call, and only what's still ticked then.
 */

/** A property that may change, on the record it's on. */
export interface LogField extends FillField {
  object: "client" | "person" | "matter";
  id: string;
  /** As saveProperty takes it: "phone", or a firm's own, "properties.policy_number". */
  property: string;
}

/** The note, a sentence or two to a line. */
export interface LogNote {
  text: string;
  /** Figures and quotations in it that weren't in what was typed. */
  unsure: string[];
  /** Figures, days and quotations that were, and aren't in it. */
  lost: string[];
  /** Lines of what was typed that nothing in it is from. */
  leftOut: string[];
}

/** A change to a property, with what the screen needs to show it. */
export type LogChange = FilledField & Omit<LogField, "now">;

export type LogDraft =
  | { status: "read"; note: LogNote | null; tasks: ProposedTask[]; changes: LogChange[]; /** Colleagues mentioned in what was typed, and not in the note. */ unmentioned: string[]; /** There were more tasks than are listed at once. */ full?: true }
  /** Nothing is typed. */
  | { status: "empty" }
  /** Something came back, and none of it rested on what was typed. */
  | { status: "unbacked" }
  | { status: "refused" };

/** As much as an activity holds. */
export const LOG_NOTES_MAX = 20_000;
