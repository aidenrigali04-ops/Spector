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

const LENGTH = "(minutes?|hours?|(?:business\\s+)?days?|weeks?|months?|quarters?|years?)(?!\\p{L})";
/** The unit a question wants a length of time in: "how many days", "in months". Not the one in "rent per month" or "the first year". */
const LENGTH_ASKED = new RegExp(`(?<!\\p{L})(?:how many|number of|in|\\()\\s*(?:calendar\\s+)?${LENGTH}`, "giu");
/** The units an answer counts in: "thirty (30) days". Not the one in "$14,200 per month". */
const LENGTH_GIVEN = new RegExp(`(?<!\\p{L})(?<!(?:per|an?|each|every|/)\\s*)${LENGTH}`, "giu");
/** Money and percentages, as either writes them. */
const OTHER_UNITS = { percent: "%|per\\s?cent(?:age)?(?!\\p{L})", dollar: "\\$|(?:dollars?|usd)(?!\\p{L})", euro: "€|(?:euros?|eur)(?!\\p{L})", pound: "£|(?:pounds? sterling|gbp)(?!\\p{L})" };
/** What asks for one: "in dollars", "how many dollars", "what percentage of", "(%)". Not the one in "percentage rent" or "a fee over $500". */
const ASKS = "(?:(?<!\\p{L})(?:how many|number of|what|which|in|as)\\s+(?:(?:is|are)\\s+the\\s+|an?\\s+)?(?:u\\.?s\\.?\\s+)?|\\(\\s*(?:in\\s+)?)";
const others = (before: string, after: string) => Object.entries(OTHER_UNITS).map(([unit, written]) => [unit, new RegExp(`${before}(?:${written})${after}`, "iu")] as const);
const OTHERS_ASKED = others(ASKS, "(?!\\s+rent|\\s?\\d)");
const OTHERS_GIVEN = others("(?<!\\p{L})", "");

const unitsIn = (s: string, length: RegExp, rest: typeof OTHERS_GIVEN) =>
  new Set([...[...s.matchAll(length)].map((m) => m[1]!.toLowerCase().replace(/\s+/g, " ").replace(/s$/, "")), ...rest.filter(([, written]) => written.test(s)).map(([unit]) => unit)]);
/** The units a question asks for its number in, when it says: "day", "business day", "dollar", "percent". */
export const unitsAsked = (question: string): Set<string> => unitsIn(question, LENGTH_ASKED, OTHERS_ASKED);
/** The units some words count in. */
export const unitsGiven = (words: string): Set<string> => unitsIn(words, LENGTH_GIVEN, OTHERS_GIVEN);

/** The unit a passage gives a number in; null when it has none, or there's no telling which is its own. */
function unitOf(value: string, passage: string): string | null {
  const [whole, part] = value.replace("-", "").split(".");
  const figure = `${whole!.replace(/\B(?=(?:\d{3})+$)/g, ",?")}${part ? `\\.${part}0*` : "(?:\\.0+)?"}`;
  const written = [...passage.matchAll(new RegExp(`(?:[$€£]\\s?)?(?<![\\d.,])${figure}(?!\\d|[.,]\\d)\\)?[\\s-]*(?:(?:calendar|business|per)\\s+)?\\S*`, "gu"))].map((m) => m[0]);
  const units = new Set((written.length ? written : [passage]).flatMap((words) => [...unitsGiven(words)]));
  return units.size === 1 ? [...units][0]! : null;
}

/**
 * The unit that a number's cell loses, to be said beside it: the passage gives it in months, and the question doesn't
 * say what it counts. Dollars are what's thought of anyway.
 */
export function unitLost(question: string, value: string, passage: string): string | null {
  const unit = unitOf(value, passage);
  if (!unit || unit === "dollar" || unitsAsked(question).size) return null;
  const asked = flat(question);
  return asked.includes(unit) || (unit === "percent" && /%|(?<!\p{L})rates?(?!\p{L})/u.test(asked)) ? null : unit;
}
