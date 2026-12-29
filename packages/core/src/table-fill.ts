/*
 * Filling in a review table: what the call, the server and the screen all say the same way. A suggestion is a reading of
 * some pages, so what it says of a document never goes past the pages that were read.
 */

/** The answer types a review table's question takes. */
export type TableAnswerType = "text" | "yes_no" | "date" | "number" | "choice";

/** The most questions asked about a document in one call. */
export const TABLE_FILL_QUESTIONS_MAX = 10;
/** The most documents one press reads, and how many at once. Each is read whole, so a press stays small and goes on when it's told to. */
export const TABLE_FILL_DOCUMENTS_MAX = 5;
export const TABLE_FILL_AT_ONCE = 2;
/** The most of a document that's read, in characters: whole pages, from the first. */
export const TABLE_FILL_READ_MAX = 200_000;

/** Page numbers as a sentence has them: "1 to 40", "3, 7 and 9 to 12". */
export function pagesSaid(pages: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const page of [...new Set(pages)].toSorted((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && page === last[1] + 1) last[1] = page;
    else runs.push([page, page]);
  }
  const said = runs.flatMap(([from, to]) => (from === to ? [`${from}`] : to === from + 1 ? [`${from}`, `${to}`] : [`${from} to ${to}`]));
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : (said[0] ?? "");
}

const flat = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const NEGATIVE = /(?<!\p{L})(?:no|not|non|none|never|neither|nor|without|cannot|nothing|except|unless|prohibit\p{L}*|exclud\p{L}*|waiv\p{L}*|declin\p{L}*|refus\p{L}*|[\p{L}]+n't)(?!\p{L})/iu;

/**
 * Whether a passage gives the answer in its own words. A choice that isn't written there, or a "no" with nothing in it
 * that says no, is Spector's reading of the passage, and the screen says so.
 */
export function inItsWords(type: TableAnswerType, answer: string, passage: string): boolean {
  if (type === "choice") return ` ${flat(passage).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `.includes(` ${flat(answer).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `);
  if (type === "yes_no") return answer !== "no" || NEGATIVE.test(passage.replace(/’/g, "'"));
  return true;
}
