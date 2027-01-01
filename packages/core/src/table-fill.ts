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

const LENGTH = "(?:minutes?|hours?|(?:business\\s+)?days?|weeks?|months?|quarters?|years?)(?!\\p{L})";
const LENGTHS = LENGTH.replaceAll("s?", "s");
/** Money and percentages, as either writes them. */
const OTHER_UNITS = { "basis point": "(?:bps|basis points?)(?!\\p{L})", percent: "%|per\\s?cent(?:age)?(?!\\p{L})", dollar: "\\$|(?:dollars?|usd)(?!\\p{L})", euro: "€|(?:euros?|eur)(?!\\p{L})", pound: "£|(?:pounds? sterling|gbp)(?!\\p{L})" };
const OTHER = `(?:${Object.values(OTHER_UNITS).join("|")})`;

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const NUMBERED = `(?!\\s+(?:\\d|(?:${[...ONES, ...TENS].join("|")})(?!\\p{L})))`;
/** What asks for a length of time in a unit: "how many days", "in months", "(years)". Not "rent per month", "the first year" or "in year 2". */
const LENGTH_ASKED = `(?:(?<!\\p{L})(?:how many|number of)\\s+|\\(\\s*)(?:calendar\\s+)?${LENGTH}${NUMBERED}|(?<!\\p{L})in\\s+(?:calendar\\s+)?${LENGTHS}${NUMBERED}`;
/** What asks for money or a percentage: "in dollars", "what percentage of", "(%)". Not "percentage rent" or "a fee over $500". */
const OTHER_ASKED = `(?:(?<!\\p{L})(?:how many|number of|what|which|in|as)\\s+(?:(?:is|are)\\s+the\\s+|an?\\s+)?(?:u\\.?s\\.?\\s+)?|\\(\\s*(?:in\\s+)?)${OTHER}(?!\\s+rent|\\s?\\d)`;
/** Another unit that will do as well: "(% or $)", "in days or months". */
const OR_IN = `\\)?(?:\\s*[,/]\\s*|,?\\s+(?:or|and)\\s+)\\(?(?:\\p{L}+\\s+){0,2}?(?:${LENGTH}|${OTHER})`;
const ASKED = new RegExp(`(?:${LENGTH_ASKED}|${OTHER_ASKED})(?:${OR_IN})*`, "giu");

const ANY_LENGTH = new RegExp(`(?<!\\p{L})${LENGTH}`, "giu");
/** The units an answer counts in: "thirty (30) days". Not the one in "$14,200 per month". */
const LENGTH_GIVEN = new RegExp(`(?<!\\p{L})(?<!(?:per|an?|each|every|/)\\s*)${LENGTH}`, "giu");
const OTHERS = Object.entries(OTHER_UNITS).map(([unit, written]) => [unit, new RegExp(`(?<!\\p{L})(?:${written})`, "iu")] as const);
const unitsIn = (s: string, length: RegExp) => [
  ...[...s.matchAll(length)].map((m) => m[0].toLowerCase().replace(/\s+/g, " ").replace(/s$/, "")),
  ...OTHERS.filter(([, written]) => written.test(s)).map(([unit]) => unit),
];
/** The units a question asks for its number in, when it says: "day", "business day", "dollar", "percent". */
export const unitsAsked = (question: string): Set<string> => new Set([...question.matchAll(ASKED)].flatMap((m) => unitsIn(m[0], ANY_LENGTH)));
/** The units some words count in. */
export const unitsGiven = (words: string): Set<string> => new Set(unitsIn(words, LENGTH_GIVEN));

/** What's written after a number as far as its unit: "(2) full months", " per cent". */
export const TO_UNIT = "\\)?(?:\\s*\\([^)]{1,12}\\))?[\\s-]*(?:(?:calendar|full|whole|consecutive|successive|additional|further|more|basis|per)\\s+)*(?:business\\s+)?\\S*";
/** A number as a passage may write it, in figures or, up to ninety-nine, in words. */
function written(value: string): string {
  const [whole, part] = value.replace("-", "").split(".");
  const n = Number(whole);
  const figure = `(?<![\\d.,])${whole!.replace(/\B(?=(?:\d{3})+$)/g, ",?")}${part ? `\\.${part}0*` : "(?:\\.0+)?"}(?!\\d|[.,]\\d)`;
  if (part || n > 99) return figure;
  const words = n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10) - 2]!}${n % 10 ? `[\\s-]${ONES[n % 10]!}` : ""}`;
  return `(?:${figure}|(?<![\\p{L}-])${words}(?!\\p{L}))`;
}

/** The unit written beside a number in its passage; null when it has none, or there's no telling which is its own. */
function unitOf(value: string, passage: string): string | null {
  const beside = passage.matchAll(new RegExp(`(?:[$€£]\\s?)?${written(value)}(?=(${TO_UNIT}))`, "giu"));
  const units = new Set([...beside].flatMap((m) => [...unitsGiven(m[0] + m[1])]));
  return units.size === 1 ? [...units][0]! : null;
}

/**
 * The unit that a number's cell loses, to be said beside it: the passage gives it in months, and the question doesn't
 * say what it counts, or says something else. Where it doesn't say, dollars are what's thought of anyway.
 */
export function unitLost(question: string, value: string, passage: string): string | null {
  const unit = unitOf(value, passage);
  if (!unit) return null;
  const named = unitsAsked(question);
  if (named.size) return named.has(unit) ? null : unit;
  if (unit === "dollar") return null;
  const asked = flat(question);
  return asked.includes(unit) || (unit === "percent" && /%|(?<!\p{L})rates?(?!\p{L})/u.test(asked)) ? null : unit;
}
