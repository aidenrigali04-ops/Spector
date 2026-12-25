import { fullDate } from "../calendar/format";

/*
 * What a firm asks a client for in its portal (Phase 3, Slice 4), one thing at a time: what it is, what a good one looks
 * like, and the exact dates it should cover.
 */

export type RequestWants = "file" | "answer";
/** The client's turn; what they sent, or said (they've none, they want help), with the firm; accepted; or not asked any more. */
export type RequestState = "theirs" | "sent" | "none" | "help" | "accepted" | "closed";
/** What each side did, in order: the client's first four, then the firm's. */
export type RequestNoteKind = "files" | "answer" | "none" | "help" | "reply" | "sent_back" | "accepted";

export const REQUEST_WHAT_MAX = 200;
export const REQUEST_EXAMPLE_MAX = 600;
export const REQUEST_WORDS_MAX = 4000;
/** How long one is open when nobody picks a day, and at most. */
export const REQUEST_DAYS = 14;
export const REQUEST_DAYS_MAX = 90;

export interface CommonRequest {
  what: string;
  /** Said to the client: what makes one good enough the first time. */
  example: string;
}

/** What clients are asked for most, to start from. */
export const COMMON_REQUESTS: readonly CommonRequest[] = [
  { what: "Pay stubs", example: "One for each time you were paid, showing your name, the dates and the pay before deductions." },
  { what: "Bank statements", example: "Every page of each month, even the empty ones, with your name and the bank's name showing." },
  { what: "Medical bills", example: "Itemized bills showing who treated you, on what day and what each part cost, not only what's left to pay." },
  { what: "Tax return", example: "The whole return as it was filed, with every schedule and W-2." },
  { what: "Photo ID", example: "The front and back of your license or state ID, or your passport's photo page, with all four corners in the picture." },
  { what: "Insurance card", example: "The front and the back." },
  { what: "Lease", example: "Every page, signed, with anything that changed it since." },
];

/** One is open to the end of the day the firm picked, which is when the next begins: a moment in that day, to name it by. */
export const lastOpen = (openUntil: string): Date => new Date(Date.parse(openUntil) - 1);

/** "January 1 to March 31, 2026", with both years when they differ; one day alone when that's all it is. */
export function dayRange(from: string, to: string): string {
  if (from === to) return fullDate(from);
  const first = fullDate(from);
  return `${from.slice(0, 4) === to.slice(0, 4) ? first.slice(0, first.lastIndexOf(",")) : first} to ${fullDate(to)}`;
}
