/**
 * Numbers as a legal document writes them, by value: "14,800", "$2 million", "thirty", "twenty-four", "one hundred
 * eighty", "thirty-sixth". So "30-day" and "thirty days" are the same, and "sixty" is not "thirty".
 */
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const ONETHS = "zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

const SMALL = new Map<string, number>([
  ...ONES.map((w, i) => [w, i] as const),
  ...ONETHS.map((w, i) => [w, i] as const),
  ...TENS.map((w, i) => [w, (i + 2) * 10] as const),
  ...TENS.map((w, i) => [`${w.slice(0, -1)}ieth`, (i + 2) * 10] as const),
]);
const SCALES = new Map<string, number>([["thousand", 1e3], ["million", 1e6], ["billion", 1e9]]);

const WORDS = [...SMALL.keys(), "hundred", ...SCALES.keys()].sort((a, b) => b.length - a.length).join("|");
/** The words a number is written with, as a pattern. */
export const NUMBER_WORDS = WORDS;

/** What follows a length that's something's own, after its unit: "30 days[' notice]", "ten days[ to cure]". It isn't the rest of the length before it. */
export const ITS_OWN = new RegExp(`^(?:['’]|\\s+(?:of\\s+)?(?:(?:prior|advance|written|further)\\s+)*notice(?!\\p{L})|\\s+to\\s+(?!(?:the|an?|${NUMBER_WORDS})(?!\\p{L}))\\p{L})`, "iu");
const FIGURE = "\\d+(?:,\\d{3})*(?:\\.\\d+)?";
const HYPHENS = /[‐‑]/g;
/** A figure, or a run of number words with what joins them. Not one inside a longer word. */
const RUN = new RegExp(`(?<![\\p{L}\\p{N}.])(?:${FIGURE}(?:\\s+(?:hundred|thousand|million|billion)(?!\\p{L}))?|(?<!\\p{L}-)(?:${WORDS})(?!\\p{L})(?:(?:-|\\s+|\\s+and\\s+)(?:${WORDS})(?!\\p{L}))*)`, "giu");

export interface WrittenNumber {
  value: number;
  /** As the text writes it. */
  written: string;
  /** Where it ends in the text, and whether it's in words. */
  end: number;
  words: boolean;
}

const ordinal = (word: string) => ONETHS.includes(word) || word.endsWith("ieth");

/** The numbers in a run of words: "five ten" is two, "one hundred and eighty" is one. */
function inRun(run: string, at: number): WrittenNumber[] {
  const out: WrittenNumber[] = [];
  let start = -1;
  let end = 0;
  let done = 0;
  let group = 0;
  let last = "";
  const finish = () => {
    if (start >= 0) out.push({ value: done + group, written: run.slice(start, end), end: at + end, words: true });
    [start, done, group, last] = [-1, 0, 0, ""];
  };
  let anded = false;
  for (const m of run.matchAll(/\p{L}+/gu)) {
    const word = m[0].toLowerCase();
    if (word === "and") {
      anded = true;
      continue;
    }
    const n = SMALL.get(word);
    const kind = word === "hundred" ? "hundred" : SCALES.has(word) ? "scale" : n! >= 20 ? "tens" : "ones";
    const follows =
      kind === "ones" ? last === "hundred" || last === "scale" || (last === "tens" && !anded && n! > 0 && n! < 10)
      : kind === "tens" ? last === "hundred" || last === "scale"
      : kind === "hundred" ? last === "ones" && !anded
      : last !== "" && last !== "scale" && !anded;
    if (!follows) finish();
    if (start < 0) start = m.index;
    end = m.index + m[0].length;
    if (kind === "hundred") group = (group || 1) * 100;
    else if (kind === "scale") [done, group] = [done + (group || 1) * SCALES.get(word)!, 0];
    else group += n!;
    [last, anded] = [kind, false];
    // "the third thirty-day period": nothing goes on from an ordinal.
    if (ordinal(word)) finish();
  }
  finish();
  return out;
}

/** Every number in a text, in order. */
export function writtenNumbers(text: string): WrittenNumber[] {
  return [...text.replace(HYPHENS, "-").matchAll(RUN)].flatMap((m) => {
    if (!/^\d/.test(m[0])) return inRun(m[0], m.index);
    const [figure, scale] = m[0].split(/\s+/);
    const by = scale ? (scale.toLowerCase() === "hundred" ? 100 : SCALES.get(scale.toLowerCase())!) : 1;
    return [{ value: Number((Number(figure!.replaceAll(",", "")) * by).toPrecision(15)), written: text.slice(m.index, m.index + m[0].length), end: m.index + m[0].length, words: false }];
  });
}
