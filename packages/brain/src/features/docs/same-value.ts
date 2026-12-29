import { writtenDays, type RecordValue } from "@spector/core/docs";
import { monthDays } from "./checks";
import { NUMBER_WORDS, writtenNumbers } from "./numbers";

/**
 * Whether what a document says and what a record says are the same amount, date, time or name, however each writes it:
 * "Fourteen Thousand Eight Hundred Dollars ($14,800)" and "$14,800.00" are. Null when code can't tell: one of them has
 * no such value or has two, a unit, a rate or a time zone isn't given or isn't known, or a name may be another's. Then
 * nobody is told they're the same, or that they differ.
 */
export function sameValue(kind: RecordValue, words: string, says: string): boolean | null {
  if (kind === "amount") return sameAmount(words, says);
  if (kind === "date") return sameDay(words, says);
  if (kind === "time") return sameTime(words, says);
  return sameName(words, says);
}

/* ───────────────────────────── the value, whole ───────────────────────────── */

const COMPANY = "(?:inc|incorporated|corp|corporation|co|company|ltd|limited|l\\.?l\\.?c|l\\.?l\\.?p|l\\.?p|p\\.?l\\.?l\\.?c|p\\.?c|plc)";
const DAYS_OF = "business|working|banking|court|trading|calendar|consecutive|successive|full|additional|further|more";
const PERIOD = "minutes?|hours?|days?|weeks?|months?|quarters?|years?|annum";
const RATE = `(?:\\s*(?:per|an?|each|every|/)\\s*(?:(?:${DAYS_OF})\\s+)?(?:${PERIOD})(?!\\p{L}))`;
const TO = "\\s*(?:-|–|—|to|or)\\s*";
const ZONE = "(?:[ECMP][SD]?T|A[KD]T|AK[SD]T|HS?T|UTC|GMT|(?:eastern|central|mountain|pacific|alaska|hawaii)(?:\\s+(?:standard|daylight))?(?:\\s+time)?)";
const CLOCK = "\\d{1,2}(?::\\d{2})?";
/** What a value goes on with, right after words that stop short of it: a year, "million", "business days per month", "LLC". */
const GOES_ON: Record<RecordValue, RegExp> = {
  amount: new RegExp(
    `^(?:\\.\\d+)?(?:\\s+\\d/\\d{1,2}(?![\\d/])|\\s?[½⅓⅔¼¾⅛⅜⅝⅞])?(?:\\s?(?:k|mm?|bn?)(?![\\p{L}\\p{N}]))?(?:\\s+(?:hundred|thousand|million|billion)(?!\\p{L}))?(?:${TO}[$€£]?\\d[\\d,.]*\\d|${TO}\\d)?\\)?(?:\\s*\\([$€£]?\\d[\\d,.]*%?\\))?(?:\\s?%|[\\s-]+(?:(?:${DAYS_OF})[\\s-]+)*(?:${PERIOD}|percent|per\\s?cent|dollars?|euros?|pounds?)(?!\\p{L})|\\s+(?:USD|CAD|AUD|NZD|EUR|GBP|JPY|CHF|MXN)(?!\\p{L}))?(?:\\s*\\([$€£]?\\d[\\d,.]*%?\\))?${RATE}?`,
    "iu",
  ),
  date: /^,?\s+\d{4}(?!\d)/,
  time: new RegExp(`^(?::\\d{2})?(?:${TO}${CLOCK})?\\s*(?:[ap]\\.?\\s?m\\b\\.?)?(?:${TO}${CLOCK}\\s*[ap]\\.?\\s?m\\b\\.?)?(?:\\s*,?\\s*\\(?${ZONE}\\)?(?!\\p{L}))?`, "iu"),
  name: new RegExp(`^,?\\s+${COMPANY}(?!\\p{L})\\.?`, "iu"),
};
/** What it starts with, right before words that leave it out: "CA$", or the first of a range. */
const COMES_BEFORE = new RegExp(`(?:(?<![\\p{L}\\p{N}])(?:US|CA?|AU?|NZ|HK|S)?[$€£¥]\\s?|(?<![\\p{L}\\p{N}])(?:US|CA?|AU?|NZ|HK|S)(?=[$]?$)|(?<![\\p{N}.,/:])[$€£]?\\d[\\d,.]*%?${TO}|between\\s+[$€£]?\\d[\\d,.]*%?\\s+and\\s+)$`, "iu");
const NUMBER_BEFORE = new RegExp(`(?<!\\p{L})(?:${NUMBER_WORDS})(?:-|\\s+|\\s+and\\s+)$`, "iu");
const NUMBER_FIRST = new RegExp(`^(?:${NUMBER_WORDS})(?!\\p{L})`, "iu");

/** Each value `words` are in `text`, whole, in its order: "$5,000.00 per month" and "$5,000.00" where it says both. */
export const wholesIn = (text: string, words: string, kind: RecordValue): string[] => wholesAt(text, words, kind).map((found) => found.whole);

/** The same, with where `words` start in each. */
export function wholesAt(text: string, words: string, kind: RecordValue): { whole: string; at: number }[] {
  const out: { whole: string; at: number }[] = [];
  for (let at = 0; ; ) {
    const found = wholeFrom(text, words, kind, at);
    if (!found) return out;
    out.push(found);
    at = found.at + 1;
  }
}

/**
 * The value `words` are in `text`, whole, or null where the text doesn't have it. "4,800" isn't in "$14,800", and
 * "June 5" out of "June 5, 2027" is June 5, 2027: a copy that stops short would be the same as another year's.
 */
export const wholeIn = (text: string, words: string, kind: RecordValue): string | null => wholeFrom(text, words, kind, 0)?.whole ?? null;

function wholeFrom(text: string, words: string, kind: RecordValue, from: number): { whole: string; at: number } | null {
  for (let at = text.indexOf(words, from); at >= 0; at = text.indexOf(words, at + 1)) {
    const [before, after] = [text.slice(0, at), text.slice(at + words.length)];
    const start = kind === "amount" ? (COMES_BEFORE.exec(before)?.[0] ?? "") : "";
    if (/^[\p{L}\p{N}]/u.test(words) && /(?:[\p{L}\p{N}]|\d[.,:/])$/u.test(before) && !start) continue;
    if (/[\p{L}\p{N}]$/u.test(words) && (kind === "amount" ? /^(?:\p{N}|[,/]\d)/u : /^(?:[\p{L}\p{N}]|[.,/]\d)/u).test(after)) continue;
    if (kind === "amount" && NUMBER_FIRST.test(words) && NUMBER_BEFORE.test(before)) continue;
    const rest = GOES_ON[kind].exec(after)?.[0] ?? "";
    // "$14" isn't in "$14.50" any more than in "$14,800", and "5" isn't in "5th".
    if (kind === "amount" && /[\p{L}\p{N}]$/u.test(words) && (/^\.\d/.test(rest) || (!rest && /^\p{L}/u.test(after)))) continue;
    // "thirty (30) days", from "30": with both of its brackets, or neither.
    const lead = rest.startsWith(")") && /\($/.test(before) && rest !== ")" ? "(" : start;
    return { whole: lead + words + (rest === ")" ? "" : rest), at };
  }
  return null;
}

const only = <T>(all: readonly T[]): T | null => (new Set(all).size === 1 ? all[0]! : null);

/* ───────────────────────────── amounts ───────────────────────────── */

const FRACTIONS: Record<string, [number, number]> = { "½": [1, 2], "⅓": [1, 3], "⅔": [2, 3], "¼": [1, 4], "¾": [3, 4], "⅛": [1, 8], "⅜": [3, 8], "⅝": [5, 8], "⅞": [7, 8] };
const PARTS: Record<string, number> = { half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4, fourth: 4, fourths: 4, eighth: 8, eighths: 8 };
const HOW_MANY: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, seven: 7 };
/** Marks put in the text for what's added to the number before them: cents, and parts of one ("2/3" is 23). */
const [CENTS, PART] = [0xe100, 0xe200];
const partMark = (n: number, d: number) => String.fromCharCode(PART + n * 10 + d);
const MARK = /^\s*([\uE100-\uE163]|[\uE200-\uE2FF])/;
const centsMark = (n: number) => String.fromCharCode(CENTS + n);

/** "33 1/3%", "1½%", "$250K", "and 50/100 Dollars" and "and fifty cents", so that the number before each can be read whole. */
function readable(text: string): string {
  return text
    .replace(/[‐‑]/g, "-")
    .replace(/\s+and\s+(no|xx|\d{1,2})\/100(?:ths?|s)?(?!\d)/gi, (_, n: string) => centsMark(/^\d/.test(n) ? Number(n) : 0))
    .replace(/(?<=dollars?)\s+and\s+([\p{L}\d-]+(?:\s+[\p{L}-]+)?)\s+cents?(?!\p{L})/giu, (whole, n: string) => {
      const cents = writtenNumbers(n);
      return cents.length === 1 && cents[0]!.value < 100 ? centsMark(cents[0]!.value) : whole;
    })
    .replace(/(?<=\d)\s?[½⅓⅔¼¾⅛⅜⅝⅞]/g, (f) => partMark(...FRACTIONS[f.trim()]!))
    .replace(/(?<=\d)[\s-]+(\d)\/([2-8])(?![\d/])/g, (_, n: string, d: string) => partMark(Number(n), Number(d)))
    .replace(/\s+and\s+(an?|one|two|three|five|seven)[\s-]+(hal(?:f|ves)|thirds?|quarters?|fourths?|eighths?)(?!\p{L})/giu, (_, n: string, d: string) => partMark(HOW_MANY[n.toLowerCase()]!, PARTS[d.toLowerCase()]!))
    .replace(/(\d[\d,]*(?:\.\d+)?)\s?(k|mm?|bn?)(?![\p{L}\p{N}])/giu, (whole, n: string, by: string, at: number, all: string) =>
      /[$€£]\s?$/.test(all.slice(0, at)) || (by === by.toUpperCase() && !/\s/.test(whole)) ? String(Number((Number(n.replaceAll(",", "")) * { k: 1e3, m: 1e6, b: 1e9 }[by[0]!.toLowerCase()]!).toPrecision(15))) : whole,
    );
}

const CODES = "USD|CAD|AUD|NZD|HKD|SGD|EUR|GBP|JPY|CHF|MXN";
const SIGN_BEFORE = new RegExp(`(?:(?<!\\p{L})(${CODES})\\s*[$€£¥]?|(?<!\\p{L})(US|CA?|AU?|NZ|HK|S)\\$|([$€£¥]))\\s*$`, "iu");
const CODE_AFTER = new RegExp(`^\\s*(${CODES})(?!\\p{L})`, "iu");
const MONEY_AFTER = /^\s*(?:\([^)]*\)\s*)?(?:(u\.?\s?s\.?|united states|canadian|australian)\s+)?(dollars?|euros?|pounds?(?:\s+sterling)?)(?!\p{L})/iu;
const PREFIXES: Record<string, string> = { us: "USD", c: "CAD", ca: "CAD", a: "AUD", au: "AUD", nz: "NZD", hk: "HKD", s: "SGD" };
const SIGNS: Record<string, string> = { $: "$", "€": "EUR", "£": "GBP", "¥": "JPY" };
/** Dollars of one country or another. A bare "$" is the United States' as a rule, and it isn't for code to say so. */
const DOLLARS = new Set(["$", "USD", "CAD", "AUD", "NZD", "HKD", "SGD"]);

/** Each unit as one that others are counted in: a year is twelve months, and a month is no number of days. */
const IN: Record<string, [string, number]> = { minute: ["minute", 1], hour: ["minute", 60], day: ["day", 1], week: ["day", 7], month: ["month", 1], quarter: ["month", 3], year: ["month", 12], annum: ["month", 12] };
const UNIT = new RegExp(`^[)\\s-]*(?:\\([$€£]?\\d[\\d,.]*%?\\)[\\s-]*)?(?:(%|percent|per\\s?cent)|((?:\\p{L}+[\\s-]+){0,3}?)(${PERIOD}))(?!\\p{L})`, "iu");
const PLAIN_DAYS = new Set("calendar consecutive successive full additional further more".split(" "));
/** Words that go on with the sentence, and aren't what's counted. */
const NOT_UNIT = new Set("a an and any as at after are before but by during each every following for from if in into is may must no not of on or over per shall so than that the then there this to under until upon was were when which while will with within".split(" "));

const RATE_AFTER = new RegExp(`^\\s*(?:\\([^)]*\\)\\s*)?,?\\s*(?:(?:per|an?|each|every|/)\\s*((?:${DAYS_OF})\\s+)?(\\p{L}+)|(hourly|daily|weekly|monthly|quarterly|annually|annual|yearly)(?!\\p{L}))`, "iu");
const RATE_BEFORE = /\b(hourly|daily|weekly|monthly|quarterly|annual|yearly)\b[^\d$€£.;]{0,40}$/iu;
const EVERY: Record<string, string> = { hr: "hour", mo: "month", yr: "year", annum: "year", hourly: "hour", daily: "day", weekly: "week", monthly: "month", quarterly: "quarter", annually: "year", annual: "year", yearly: "year" };
/** How many of one there are in another, near enough to see that two rates may be one: $1,000 a month is $12,000 a year. */
const TIMES: Record<string, number[]> = { hour: [8, 24, 40, 2080], day: [5, 7, 8, 24, 30, 260, 360, 365], week: [4, 4.33, 5, 7, 40, 52], month: [3, 4, 4.33, 12, 30], quarter: [3, 4], year: [4, 12, 52, 260, 360, 365, 2080] };

interface Measure {
  value: number;
  /** Worked out from a fraction: "33 1/3". Another may have rounded it. */
  rounded: boolean;
  /** "%", "minute", "day", "business day", "month", a word it isn't known by, or "" for a bare number. */
  unit: string;
  /** Its currency, for money. */
  money?: string;
  /** What it's charged or counted by. */
  every?: string;
}

/** Everything a text counts. Null when it has a number that can't be read. */
function measures(text: string): Measure[] | null {
  const plain = readable(text);
  const out: Measure[] = [];
  let read = 0;
  for (const n of writtenNumbers(plain)) {
    const before = plain.slice(0, n.end - n.written.length);
    let after = plain.slice(n.end);
    // "The first notice", "the 5th".
    if (n.words ? /(?:first|second|third|fifth|eighth|ninth|twelfth|th)$/i.test(n.written) : /^(?:st|nd|rd|th)(?!\p{L})/iu.test(after)) continue;
    let { value } = n;
    let rounded = false;
    // Its cents may come after the word: "Fifty Thousand Dollars and Fifty Cents".
    const word = /^\s*dollars?(?=[\uE100-\uE163])/iu.exec(after)?.[0] ?? "";
    for (let mark = MARK.exec(after.slice(word.length)); mark; mark = MARK.exec(after.slice(word.length))) {
      const code = mark[1]!.charCodeAt(0);
      value += code >= PART ? Math.floor((code - PART) / 10) / ((code - PART) % 10) : (code - CENTS) / 100;
      rounded ||= code >= PART;
      after = after.slice(0, word.length) + after.slice(word.length + mark[0].length);
      read++;
    }
    value = Number(value.toPrecision(12));
    const sign = SIGN_BEFORE.exec(before);
    const code = CODE_AFTER.exec(after);
    const named = MONEY_AFTER.exec(after);
    let unit = "";
    let money: string | undefined;
    if (sign || code || named) {
      money = (code?.[1] ?? sign?.[1])?.toUpperCase() ?? (sign?.[2] ? PREFIXES[sign[2].toLowerCase()] : sign?.[3] ? SIGNS[sign[3]] : undefined);
      if (!money) money = /^euro/i.test(named![2]!) ? "EUR" : /^pound/i.test(named![2]!) ? "GBP" : !named![1] ? "$" : /^c/i.test(named![1]) ? "CAD" : /^a/i.test(named![1]) ? "AUD" : "USD";
      after = after.slice((code ?? named)?.[0].length ?? 0);
    } else {
      const found = UNIT.exec(after);
      const kinds = (found?.[2] ?? "").toLowerCase().split(/[\s-]+/).filter(Boolean);
      if (found?.[1]) unit = "%";
      else if (found && !kinds.some((k) => NOT_UNIT.has(k))) {
        const [base, by] = IN[found[3]!.toLowerCase().replace(/s$/, "")]!;
        const kind = kinds.filter((k) => !PLAIN_DAYS.has(k)).map((k) => (k === "working" ? "business" : k));
        unit = [...kind, base].join(" ");
        value *= by;
      } else {
        const next = /^[)\s-]*(\p{L}+)(?:\s+(\p{L}+))?/u.exec(after);
        if (next && !NOT_UNIT.has(next[1]!.toLowerCase())) unit = `? ${next[1]!.toLowerCase().replace(/s$/, "")}${/^(?:square|sq|cubic|linear)$/i.test(next[1]!) && next[2] ? ` ${next[2].toLowerCase().replace(/^(?:feet|ft)$/, "foot").replace(/s$/, "")}` : ""}`;
        else if (/\bnet\s*$/i.test(before)) unit = "day";
      }
      if (found && unit && !unit.startsWith("?")) after = after.slice(found[0].length);
    }
    const rate = RATE_AFTER.exec(after);
    const by = (rate?.[2] ?? rate?.[3])?.toLowerCase().replace(/s$/, "") ?? (money ? RATE_BEFORE.exec(before.replace(SIGN_BEFORE, ""))?.[1]?.toLowerCase() : undefined);
    // "$5,000 a party", "$20 a share": by something, and not by a time.
    const every = by && !NOT_UNIT.has(by) && (money || unit === "%") ? [rate?.[1]?.trim().toLowerCase(), EVERY[by] ?? by].filter(Boolean).join(" ") : undefined;
    out.push({ value, rounded, unit, ...(money ? { money } : {}), ...(every ? { every } : {}) });
  }
  // A part of one, or cents, with no number before it: "one-half of one percent".
  if (read < (plain.match(/[\uE100-\uE163\uE200-\uE2FF]/g) ?? []).length || /\b(?:half|thirds?|quarters? of|fourths?|eighths?)\b/i.test(plain)) return null;
  return out;
}

const near = (a: Measure, b: Measure): boolean => {
  if (Math.abs(a.value - b.value) < 1e-6) return true;
  if (a.rounded === b.rounded) return false;
  const [whole, short] = a.rounded ? [a.value, b.value] : [b.value, a.value];
  // 33.33 is 33 1/3, and 33 isn't.
  const places = String(short).split(".")[1]?.length ?? 0;
  return places >= 2 && Math.abs(Number(whole.toFixed(places)) - short) < 1e-9;
};

/** One measure for all a side says, where it says one: "Five Thousand Dollars ($5,000) per month" has one rate for both. */
function one(all: readonly Measure[]): Measure | null {
  const every = only(all.flatMap((m) => m.every ?? []));
  if (all.some((m) => m.every) && !every) return null;
  return only(all.map((m) => `${m.unit}|${m.money ?? ""}|${m.value}`)) === null ? null : { ...all[0]!, ...(every ? { every } : {}) };
}

function sameAmount(words: string, says: string): boolean | null {
  const [x, y] = [measures(words), measures(says)];
  if (!x || !y) return null;
  // Money is what's compared where both have it: "$1,500 within ten days".
  const money = [x, y].map((s) => s.filter((m) => m.money));
  const [a, b] = (money[0]!.length && money[1]!.length ? money : [x, y]).map((s) => (s.length ? one(s) : null));
  if (!a || !b) return null;
  if (Boolean(a.money) !== Boolean(b.money)) return null;
  if (a.money !== b.money) {
    const dollars = DOLLARS.has(a.money!) && DOLLARS.has(b.money!);
    if (!dollars) return false;
    if (!(["$", "USD"].includes(a.money!) && ["$", "USD"].includes(b.money!))) return a.money === "$" || b.money === "$" ? null : false;
  }
  if (a.unit !== b.unit) {
    // Ten days aren't ten business days. Court days and business days may or may not be, and thirty days and a month can't be told.
    return / ?day$/.test(a.unit) && / ?day$/.test(b.unit) && (a.unit === "day" || b.unit === "day") ? false : null;
  }
  const alike = near(a, b);
  if (a.every === b.every) return alike;
  const ratio = Math.max(a.value, b.value) / Math.min(a.value, b.value);
  if (!alike && [a.every, b.every].flatMap((by) => (by && TIMES[by]) || []).some((t) => Math.abs(ratio - t) / t < 0.02)) return null;
  // Where one leaves out what it's by, the figure is compared.
  return a.every && b.every ? false : alike;
}

/* ───────────────────────────── dates and times ───────────────────────────── */

/** "6/5/27" and "June 5, '27", with the century a document leaves out. */
const withCentury = (text: string) => text.replace(/(?<![\d/])(\d{1,2}\/\d{1,2}\/)(\d{2})(?![\d/])/g, "$120$2").replace(/(?<=\d,?\s+)['’](\d{2})(?!\d)/g, "20$1");

function sameDay(words: string, says: string): boolean | null {
  const texts = [withCentury(words), withCentury(says)] as const;
  const [x, y] = texts.map((t) => only(monthDays(t)));
  if (!x || !y) return null;
  const [a, b] = texts.map((t) => only(writtenDays(t)));
  // One without its year is compared by its month and day.
  return a && b ? a === b : x === y;
}

const TIME = new RegExp(`(?<![\\d:$.,])(?:(${CLOCK})\\s*(?:([ap])\\.?\\s?m\\b\\.?)?\\s*(?:-|–|—|to|until|and)\\s*)?(${CLOCK})\\s*([ap])\\.?\\s?m\\b\\.?|\\b(noon|midnight)\\b`, "giu");
const ZONES = new RegExp(`(?<!\\p{L})${ZONE}(?!\\p{L})`, "giu");
const minutesOf = (clock: string, half: string) => {
  const [h, m] = clock.split(":").map(Number);
  return (h! % 12) * 60 + (m ?? 0) + (half.toLowerCase() === "p" ? 720 : 0);
};

interface Clock {
  start: number;
  end: number;
  zone: string | null;
}
/** The one time a text gives, or from when to when; null for none, two, or two zones. */
function clockOf(text: string): Clock | null {
  const found = [...text.matchAll(TIME)].map((m): [number, number] => {
    if (m[5]) return Array<number>(2).fill(m[5].toLowerCase() === "noon" ? 720 : 0) as [number, number];
    const end = minutesOf(m[3]!, m[4]!);
    if (!m[1]) return [end, end];
    const start = minutesOf(m[1], m[2] ?? m[4]!);
    // "11:00-1:00 p.m." starts in the morning.
    return [!m[2] && start > end ? start - 720 : start, end];
  });
  const span = only(found.map((f) => f.join("|")));
  const zones = [...new Set([...text.matchAll(ZONES)].map((m) => m[0].toUpperCase()).map((z) => (z.length <= 4 ? z.replace(/^AK/, "K") : z).charAt(0) + (/DAYLIGHT|^A?.DT$|KDT/.test(z) ? "D" : /STANDARD|^A?.ST$|KST/.test(z) ? "S" : "")))];
  return span === null || zones.length > 1 ? null : { start: found[0]![0], end: found[0]![1], zone: zones[0] ?? null };
}

function sameTime(words: string, says: string): boolean | null {
  const [a, b] = [clockOf(words), clockOf(says)];
  if (!a || !b) return null;
  // The same hour in two zones isn't the same time, and with one of them not named nobody can say.
  if (a.zone !== b.zone && !(a.zone && b.zone && a.zone[0] === b.zone[0] && (a.zone.length === 1 || b.zone.length === 1))) return null;
  if (a.start === a.end && b.start === b.end) return a.start === b.start;
  if (a.start !== a.end && b.start !== b.end) return a.start === b.start && a.end === b.end;
  // One gives when it starts, and the other when it ends too.
  const [at, span] = a.start === a.end ? [a.start, b] : [b.start, a];
  if (at === span.start) return true;
  return at > span.start && at <= span.end ? null : false;
}

/** Whether `words` say something of a day or a time that `says` doesn't: its year, when it ends, its zone. */
export function saysMore(kind: "date" | "time", words: string, says: string): boolean {
  if (kind === "date") return writtenDays(withCentury(words)).length > 0 && !writtenDays(withCentury(says)).length;
  const [a, b] = [clockOf(words), clockOf(says)];
  return !a || !b || (a.start !== a.end && b.start === b.end) || (a.zone !== null && b.zone === null);
}

/* ───────────────────────────── names ───────────────────────────── */

const TITLES = new Set("mr mrs ms mx dr prof hon honorable judge justice esq the".split(" "));
/** What kind of company it is, each written one way. */
const FORMS: Record<string, string> = {
  inc: "inc", incorporated: "inc", corp: "corp", corporation: "corp", co: "co", company: "co", ltd: "ltd", limited: "ltd",
  llc: "llc", llp: "llp", lp: "lp", pllc: "pllc", pc: "pc", pa: "pa", plc: "plc", gmbh: "gmbh",
};
const NUMERALS = new Set("ii iii iv v vi vii viii ix x".split(" "));
const AFTER_NAME = new Set(["jr", "sr", ...NUMERALS]);
/** Words an organization's name has and a person's doesn't. */
const ORGANIZATION =
  /\b(?:and|of|court|county|city|state|department|office|agency|authority|bank|trust|fund|estate|university|college|school|church|hospital|clinic|association|society|foundation|institute|union|board|commission|group|holdings?|partners|partnership|properties|realty|ventures|capital|associates|services|solutions|systems|supply|marine|industries|enterprises|international|insurance|law|firm|district|commonwealth|united|national|american)\b/;

interface NameParts {
  base: string[];
  form: string | null;
  person: boolean;
  /** "Jr.", "III". */
  suffix: string | null;
}

function nameParts(name: string): NameParts | null {
  let plain = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]s?(?!\p{L})/gu, "");
  // Two names in one: which is it?
  if (/\b(?:[dfan]\/?[bk]\/?a|doing business as|formerly|also known as)\b/.test(plain)) return null;
  // "Smith, John", and not "Smith, Inc." or "Smith, Jr."
  const [last, first, more] = plain.split(",").map((s) => s.trim());
  if (last && first && more === undefined && !/\d/.test(plain) && first.split(/\s+/).length <= 2 && !/\s/.test(last)) {
    const word = first.replace(/[^\p{L}]/gu, "");
    if (!FORMS[word] && !AFTER_NAME.has(word) && !TITLES.has(word)) plain = `${first} ${last}`;
  }
  plain = plain
    .replace(/&/g, " and ")
    // L.L.C. and U.S., and not the initials in "D. W. Whitfield".
    .replace(/\b(?:\p{L}\.\s?){2,}/gu, (m) => {
      const joined = m.replace(/[.\s]/g, "");
      return joined === "us" ? "united states " : FORMS[joined] ? `${joined} ` : m;
    })
    .replace(/\b(?:a |an )?professional (?:limited liability company)\b/g, "pllc")
    .replace(/\b(?:a |an )?professional (?:law )?corporation\b/g, "pc")
    .replace(/(\b(?:llc|inc|corp|corporation|incorporated|llp|lp|ltd|co)\b\.?),?\s+an?\s+(?:\p{L}+\s+){1,3}(?:corporation|limited liability company|limited liability partnership|limited partnership|company|partnership)\b/gu, "$1")
    .replace(/\blimited liability company\b/g, "llc")
    .replace(/\blimited liability partnership\b/g, "llp")
    .replace(/\blimited partnership\b/g, "lp");
  let all = (plain.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !TITLES.has(w));
  if (!all.length) return null;
  const end = all.at(-1)!;
  const form = all.length > 1 && FORMS[end] ? FORMS[end]! : null;
  if (form) all = all.slice(0, -1);
  all = all.map((w) => (FORMS[w] && w !== "limited" ? FORMS[w]! : w));
  const person = !form && !ORGANIZATION.test(all.join(" ")) && !all.some((w) => /\d/.test(w));
  const suffix = person && all.length > 1 && AFTER_NAME.has(all.at(-1)!) ? all.at(-1)! : null;
  return { base: suffix ? all.slice(0, -1) : all, form, person, suffix };
}

/** Whether a name is a person's, and not a company's or an office's. */
export const isPerson = (name: string): boolean => nameParts(name)?.person ?? false;

/** Whether two of a person's names go together: the same, or one its initial. */
const goesWith = (a: string, b: string) => a === b || ((a.length === 1 || b.length === 1) && a[0] === b[0]);

/** Two people's names, each with a first and a last: a middle one may be left out. Null for a last name alone: it may be a relative's. */
function samePerson(a: readonly string[], b: readonly string[]): boolean | null {
  if (a.join(" ") === b.join(" ")) return true;
  if (a.length < 2 || b.length < 2) return a.at(-1) === b.at(-1) || a.some((w) => b.includes(w)) ? null : false;
  if (a.at(-1) !== b.at(-1) || !goesWith(a[0]!, b[0]!)) return false;
  const [middle, others] = [a.slice(1, -1), b.slice(1, -1)];
  if (!middle.length || !others.length) return true;
  return middle.length === others.length ? middle.every((w, i) => goesWith(w, others[i]!)) : null;
}

function sameName(words: string, says: string): boolean | null {
  const [a, b] = [nameParts(words), nameParts(says)];
  if (!a || !b || !a.base.length || !b.base.length) return null;
  // Bellhaven Inc. and Bellhaven LLC are two companies. Where one leaves it out, it may be either.
  if (a.form && b.form && a.form !== b.form) return false;
  if (a.person && b.person) {
    if (a.suffix && b.suffix && a.suffix !== b.suffix) return false;
    const same = samePerson(a.base, b.base);
    // Dana Whitfield, and Dana Whitfield Jr.: a parent and a child, or one of them left it out.
    return same && a.suffix !== b.suffix ? null : same;
  }
  const [x, y] = [a.base, b.base];
  if (x.join(" ") === y.join(" ")) return true;
  const set = (w: readonly string[]) => w.filter((t) => !["of", "for", "in", "and"].includes(t)).toSorted().join(" ");
  // A court is written either way around: "Superior Court, Cumberland County".
  if (x.includes("court") && y.includes("court") && set(x) === set(y)) return true;
  if (a.form && b.form) return false;
  // "Bellhaven" may be short for Bellhaven Marine Supply Inc., or another company.
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length < long.length && short.every((w) => long.includes(w)) ? null : false;
}
