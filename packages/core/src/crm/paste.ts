import type { FilledField, FillField } from "../ai-fields";

/*
 * Something pasted (an email signature, a letterhead, an engagement letter, a list of contacts), read for the client or
 * the people it's about (M1, Slice 6, Smart fill). The server makes it (packages/brain/src/features/clients/paste.ts) when
 * someone asks. Nothing is saved: each value waits in the form until somebody has looked at it.
 */

/** A property of the record being made. */
export interface PasteField extends FillField {
  /** As saveProperty takes it: "phone", or a firm's own, "properties.policy_number". */
  property: string;
}

/** A value for one of them, with what the form needs to show it. */
export type PastedField = FilledField & Omit<PasteField, "now" | "of">;

export type PasteDraft =
  /** One client or person in each. `more`: there were more than are read at once. */
  | { status: "read"; records: PastedField[][]; more?: true }
  /** Nothing is pasted. */
  | { status: "empty" }
  /** Nobody in it, or nobody but the firm itself. */
  | { status: "none" }
  | { status: "refused" };

/** As much as is read at once: an engagement letter of some fifteen pages. */
export const PASTE_TEXT_MAX = 40_000;
/** As many clients or people as are read at once. */
export const PASTE_RECORDS_MAX = 50;
/** What an import from something pasted is called in Import history, where a file has its name. */
export const PASTED_FILE = "Pasted text";
