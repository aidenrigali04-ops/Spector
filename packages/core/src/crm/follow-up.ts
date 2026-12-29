import type { RecordLink } from "../ai-records";

/*
 * Two suggestions on a client's, a contact's or a matter's page (M1, Slice 6). A follow-up email is drafted from the
 * latest call, meeting or note, for someone to change and send from their own mail app. A next step is suggested for a
 * matter that has stalled, with the reason, for someone to make a task of. The server makes both when they're asked for
 * (packages/brain/src/features/clients/follow-up.ts and next-step.ts). Neither sends or saves anything.
 */

export type FollowUpDraft =
  | {
      status: "drafted";
      subject: string;
      /** With its greeting and its sign-off. */
      text: string;
      /** Lines of the note kept out of it because they read as the firm's own. */
      leftOut: string[];
      /** Paragraphs taken out: they named nothing they rest on, rested on a line kept out, or had a figure that isn't there. */
      dropped: number;
      /** The dates, amounts and quotations some of those were taken out for: what they rested on doesn't say them. */
      notThere: string[];
      /** The records it used beside the note. */
      records: RecordLink[];
    }
  /** Nothing in the note is for them. */
  | { status: "nothing"; leftOut: string[] }
  /** There's no call, meeting or note to write from. */
  | { status: "empty" }
  /** Something was written, and none of it pointed to where it's from. */
  | { status: "unbacked" }
  | { status: "refused" };

export interface FollowUpAnswer {
  draft: FollowUpDraft;
  /** What it was written from: "The call on December 12, 2026". Null when there was nothing. */
  from: string | null;
  /** What wasn't read, in sentences for the person. */
  notRead: string[];
}

export type NextStep =
  | {
      status: "suggested";
      /** What to do, as a task's title. */
      task: string;
      reason: string;
      /** What the reason rests on: never none. */
      records: RecordLink[];
      unsure: string[];
      /** The open task that already is this step, when there is one: nothing to add then. */
      open: RecordLink | null;
    }
  /** Nothing on file says what to do next. */
  | { status: "nothing" }
  | { status: "unbacked" }
  | { status: "refused" };

export interface NextStepAnswer {
  step: NextStep;
  notRead: string[];
}

/** A task's title is one line. */
export const NEXT_STEP_TASK_MAX = 160;
