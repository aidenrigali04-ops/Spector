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
/** Set words with a "not" in them that turn nothing around: "without regard to its conflict of laws rules", "not less than". */
const NO_NEGATIVE = /(?<!\p{L})(?:without (?:regard|reference|giving effect|limit\p{L}*|prejudice)|(?:not|no) (?:later|earlier|less|fewer|more|greater) than|not limited to|whether or not)(?!\p{L})/giu;
const NEGATIVE = /(?<!\p{L})(?:no|not|non\p{L}*|never|neither|nor|without|cannot|nothing|except|unless|prohibit\p{L}*|exclud\p{L}*|waiv\p{L}*|declin\p{L}*|refus\p{L}*|[\p{L}]+n't)(?!\p{L})/iu;

const saysNo = (s: string) => NEGATIVE.test(flat(s).replace(NO_NEGATIVE, " "));
const wordsOf = (s: string) => ` ${flat(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * Whether a passage gives the answer in its own words. A choice that isn't written there, or an answer that says no where
 * the passage doesn't, or doesn't where the passage does ("may assign" on "shall not assign"), is Spector's reading of
 * the passage, and the screen says so. A date and a number were read out of the passage.
 */
export function inItsWords(type: TableAnswerType, answer: string, passage: string): boolean {
  if (type === "date" || type === "number") return true;
  if (type === "choice" && !wordsOf(passage).includes(wordsOf(answer))) return false;
  return saysNo(answer) === saysNo(passage);
}
