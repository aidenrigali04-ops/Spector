/*
 * The note on a past-due invoice's email, drafted by Spector (M5, Slice 6f): what it may be written from, and how a
 * draft comes back. The email itself is code's (apps/web/src/lib/billing-email.ts). Browser-safe.
 */

/** As long as a note on an email may be (public.invoice_send). */
export const REMINDER_NOTE_MAX = 1000;

/** The invoice as it stands; money that came in, went back or is on its way; an email that went; the signed agreement's words on paying late; a line of a call, a meeting or a note. */
export type ReminderFactKind = "invoice" | "payment" | "email" | "terms" | "said";

export interface ReminderFact {
  kind: ReminderFactKind;
  /** What it's called beside the draft: "Call on December 12, 2026". */
  label: string;
  /** What was said, or the agreement's own words. Of the rest, what code says of it. */
  text: string;
  /** For what was said: who the call or the meeting was with, when it says. */
  who?: string | null;
  href?: string | null;
}

export type ReminderDraft =
  | {
      status: "drafted";
      text: string;
      /** What it rests on, in the order they were given. */
      from: ReminderFact[];
      /** Paragraphs left out: they rested on nothing on file, said more than it does, or didn't fit. */
      dropped: number;
    }
  | { status: "nothing" }
  | { status: "unbacked" }
  | { status: "refused" };
