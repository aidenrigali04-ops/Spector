/*
 * Better words for time from the person's own day (M5, Slice 6c, second part): what Spector wrote for each thing, or why
 * the first words stay. Shared by the call (packages/brain/src/features/invoices/day-words.ts), its route and the sheet.
 */

/** As many of a matter's things as are written at once. */
export const DAY_WORDS_THINGS = 12;

/**
 * Why there are no new words. "private": not everyone who can read the matter's time can open it, so it wasn't read.
 * "thin": it says no more than the first words do. "dropped": what came back didn't hold up. "left": past what's
 * written at once.
 */
export type DayWordsKept = "private" | "thin" | "dropped" | "left";
/** What was read less of. "cut": too long to read whole. "refused": someone in the meeting said no to AI, so its notes weren't read. */
export type DayWordsLess = "cut" | "refused";

export interface DayWritten {
  /** `dayKey` of the thing. */
  key: string;
  words: string | null;
  kept?: DayWordsKept;
  less?: DayWordsLess;
}

export interface DayWordsAnswer {
  written: DayWritten[];
}
