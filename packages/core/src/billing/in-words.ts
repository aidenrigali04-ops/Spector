import { matterWords, nearestMatters, type MatterNames } from "../calendar/in-words";
import { addDays } from "../calendar/week";
import { fold } from "../crm/search";
import { isDay, NET_DAYS, termsToText, type Terms } from "./dates";
import { formatMoney, MAX_CENTS, parseMoney } from "./money";

/*
 * An invoice in words (M5, Slice 6e): "Bill Bellhaven for the contract dispute through December 15, net 15, and leave
 * out the travel". The matter is found here, before anything is asked of a model. The model then says which of the
 * words are the days, the terms and the rest, and which of the matter's work they mean. What those words come to is
 * worked out here, and what can't be is said. Nothing is made: a person makes the draft from it. Browser-safe.
 */

/** The most that can be typed, in characters. */
export const INVOICE_WORDS_MAX = 800;
/** As much of a matter's work as is read for what the words mean. */
export const INVOICE_WORDS_WORK = 120;
/** The most lines an invoice holds. */
const LINES = 500;

/* ───────────────────────────── the days ───────────────────────────── */

/** Days on the firm's calendar, both of them in it. Null is no limit on that side. */
export interface WorkDays {
  from: string | null;
  to: string | null;
}
interface Stretch {
  from: string;
  to: string;
}
/** Which one is meant when words don't give the year: the last there was, the next there is, or the nearer of the two. */
type Toward = "past" | "next" | "near";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY = "sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?";
const COUNTS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const QUARTERS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4 };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const yearOf = (day: string) => Number(day.slice(0, 4));
const monthOf = (day: string) => Number(day.slice(5, 7));
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const lastOf = (y: number, m: number) => iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
/** So many whole months, from the first day of one. */
const months = (y: number, m: number, many = 1): Stretch => {
  const start = y * 12 + m - 1;
  const end = start + many - 1;
  return { from: iso(Math.floor(start / 12), (start % 12) + 1, 1), to: lastOf(Math.floor(end / 12), (end % 12) + 1) };
};
const between = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`));

/** Of the same stretch in the years about today, the one that's meant. */
function inYear(make: (year: number) => Stretch | null, today: string, toward: Toward): Stretch | null {
  const all = [-1, 0, 1].flatMap((n) => make(yearOf(today) + n) ?? []);
  const past = all.findLast((s) => s.from <= today);
  const next = all.find((s) => s.to >= today);
  if (toward === "past" || !next) return past ?? null;
  if (toward === "next" || !past) return next;
  return between(past.to, today) <= between(next.to, today) ? past : next;
}
const oneDay = (day: string): Stretch | null => (isDay(day) ? { from: day, to: day } : null);

const LEAD = /^(?:the|all of|on|in|during|over|for|of)\s+/;
const DATED: readonly (readonly [RegExp, (m: RegExpExecArray) => [year: string | undefined, month: number, day: number]])[] = [
  [new RegExp(`^(${MONTH}) (\\d{1,2})(?: (\\d{4}))?$`), (m) => [m[3], MONTHS.indexOf(m[1]!.slice(0, 3)) + 1, Number(m[2])]],
  [new RegExp(`^(\\d{1,2}) (?:day )?(?:of )?(${MONTH})(?: (\\d{4}))?$`), (m) => [m[3], MONTHS.indexOf(m[2]!.slice(0, 3)) + 1, Number(m[1])]],
  [/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/, (m) => [m[3]?.length === 2 ? `20${m[3]}` : m[3], Number(m[1]), Number(m[2])]],
  [/^(\d{4})-(\d{2})-(\d{2})$/, (m) => [m[1], Number(m[2]), Number(m[3])]],
];

/** The day, week, month, quarter or year that words name, and nothing more. Null when they name none, or more. */
function stretch(words: string, today: string, toward: Toward): Stretch | null {
  // "The 15th" is a day of the month, and "15" alone is only a number.
  const ordinal = /\d(?:st|nd|rd|th)\b/i.test(words);
  let s = words.toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, "$1").replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  while (LEAD.test(s)) s = s.replace(LEAD, "");
  if (!s) return null;
  if (s === "today" || s === "now") return oneDay(today);
  if (s === "yesterday") return oneDay(addDays(today, -1));
  if (s === "tomorrow") return oneDay(addDays(today, 1));

  const edge = /^(end|last day|close|start|beginning|first day|first) of (?:the )?(.+)$/.exec(s.replace(/^(month|quarter|year)[- ]end$/, "end of $1"));
  if (edge) {
    const ends = /^(?:end|last|close)/.test(edge[1]!);
    let its = stretch(edge[2]!, today, toward);
    if (/^(?:month|quarter|year)$/.test(edge[2]!)) {
      // "Year end" is this year's and, in January, the last one's.
      const [last, now] = [stretch(`last ${edge[2]}`, today, toward)!, stretch(`this ${edge[2]}`, today, toward)!];
      its = ends && toward !== "next" && (toward === "past" ? now.to > today : between(last.to, today) < between(now.to, today)) ? last : now;
    }
    return its && oneDay(ends ? its.to : its.from);
  }

  const near = /^(this|current|last|past|previous|prior|next) (week|month|quarter|year)$/.exec(s);
  if (near) {
    const by = /^(?:this|current)$/.test(near[1]!) ? 0 : near[1] === "next" ? 1 : -1;
    if (near[2] === "week") return { from: addDays(today, by * 7 - weekdayOf(today)), to: addDays(today, by * 7 - weekdayOf(today) + 6) };
    if (near[2] === "month") return months(yearOf(today), monthOf(today) + by);
    if (near[2] === "quarter") return months(yearOf(today), (Math.ceil(monthOf(today) / 3) + by - 1) * 3 + 1, 3);
    return months(yearOf(today) + by, 1, 12);
  }
  const back = /^(?:last|past|previous|prior) (\d{1,3}|[a-z]+) (day|week|month)s?$/.exec(s);
  if (back) {
    const many = Number(back[1]) || COUNTS[back[1]!];
    if (!many) return null;
    if (back[2] === "month") {
      const start = months(yearOf(today), monthOf(today) - many).from;
      const day = Math.min(Number(today.slice(8)), Number(lastOf(yearOf(start), monthOf(start)).slice(8)));
      return { from: iso(yearOf(start), monthOf(start), day), to: today };
    }
    return { from: addDays(today, -many * (back[2] === "week" ? 7 : 1)), to: today };
  }
  const quarter = /^q([1-4])(?: (\d{4}))?$/.exec(s) ?? /^(first|second|third|fourth) quarter(?: (?:of )?(\d{4}))?$/.exec(s);
  if (quarter) {
    const q = Number(quarter[1]) || QUARTERS[quarter[1]!]!;
    const make = (y: number) => months(y, (q - 1) * 3 + 1, 3);
    return quarter[2] ? make(Number(quarter[2])) : inYear(make, today, toward);
  }
  if (/^20\d{2}$/.test(s)) return months(Number(s), 1, 12);
  const month = new RegExp(`^(${MONTH})(?: (?:of )?(\\d{4}))?$`).exec(s);
  if (month) {
    const m = MONTHS.indexOf(month[1]!.slice(0, 3)) + 1;
    return month[2] ? months(Number(month[2]), m) : inYear((y) => months(y, m), today, toward);
  }
  const weekday = new RegExp(`^(?:(last|past|this|next) )?(${WEEKDAY})(?: (.+))?$`).exec(s);
  if (weekday) {
    // "Tuesday, December 15" is the date it gives.
    if (weekday[3]) return weekday[1] ? null : dated(weekday[3], today, toward);
    const on = DAYS.indexOf(weekday[2]!.slice(0, 3));
    if (weekday[1] === "next" || toward === "next") return oneDay(addDays(today, (on - weekdayOf(today) + 7) % 7 || (weekday[1] === "next" ? 7 : 0)));
    return oneDay(addDays(today, -((weekdayOf(today) - on + 7) % 7 || (weekday[1] === "last" || weekday[1] === "past" ? 7 : 0))));
  }
  if (ordinal && /^\d{1,2}$/.test(s)) {
    const all = [-1, 0, 1].flatMap((n) => {
      const its = months(yearOf(today), monthOf(today) + n).from;
      return oneDay(iso(yearOf(its), monthOf(its), Number(s))) ?? [];
    });
    const [past, next] = [all.findLast((d) => d.from <= today), all.find((d) => d.from >= today)];
    if (toward === "next") return next ?? null;
    return toward === "near" && past && next && between(next.from, today) < between(past.from, today) ? next : (past ?? null);
  }
  return dated(s, today, toward);
}

function dated(s: string, today: string, toward: Toward): Stretch | null {
  for (const [form, read] of DATED) {
    const m = form.exec(s);
    if (!m) continue;
    const [year, month, day] = read(m);
    return year ? oneDay(iso(Number(year), month, day)) : inYear((y) => oneDay(iso(y, month, day)), today, toward);
  }
  return null;
}

const ANYTHING = /^(?:everything|anything|all(?: (?:of it|time|work|hours|unbilled|open|the)\b)*|to date|so far|(?:up )?(?:to|until|till|through) (?:now|date)|since (?:the |our |my |their )?(?:last|previous) (?:invoice|bill|billing)|since (?:we|i) (?:last )?billed(?: them)?(?: last)?)$/;
const ABOUT = /^(?:for|in|during|over|covering|dated|recorded|entered|done|work|time|all|everything|anything|only|just|the period|the work|the time|hours|expenses)\s+/;

/**
 * The days that words give for the work on a bill: "through December 15", "in November", "Dec 1-15", "since October".
 * A day without its year is the last there was; the last day of the work, the nearest there is. Null when they give none
 * that can be worked out.
 */
export function daysInWords(words: string, today: string): WorkDays | null {
  let s = words.toLowerCase().replace(/[“”"]/g, "").replace(/[.,;]+$/, "").replace(/\s+/g, " ").trim();
  if (ANYTHING.test(s)) return { from: null, to: null };
  while (ABOUT.test(s) && !/^(?:on or|over the)/.test(s)) s = s.replace(ABOUT, "");
  s = s.replace(/ (?:so far|to date)$/, "");
  if (ANYTHING.test(s)) return { from: null, to: null };

  const until = /^(?:on or before|(?:no|not) later than|as (?:of|at)|up (?:to|through|until)(?: and including)?|through|thru|until|till|to|ending(?: on)?)\s+(.+)$/.exec(s);
  if (until) {
    const its = stretch(until[1]!, today, "near");
    return its && { from: null, to: its.to };
  }
  const before = /^(?:before|prior to)\s+(.+)$/.exec(s);
  if (before) {
    const its = stretch(before[1]!, today, "past");
    return its && { from: null, to: addDays(its.from, -1) };
  }
  const after = /^after\s+(.+)$/.exec(s);
  if (after) {
    const its = stretch(after[1]!, today, "past");
    return its && { from: addDays(its.to, 1), to: null };
  }
  // From one day to another. A hyphen joins two only where it can't be inside one.
  const range = /^(?:from |between |since )?(.+?)(?: (?:to|through|thru|until|till) | ?[–—] ?| - )(.+)$/.exec(s) ?? /^between (.+?) and (.+)$/.exec(s) ?? new RegExp(`^(?:from )?((?:${MONTH})\\.? \\d{1,2})-(\\d{1,2}(?:,? \\d{4})?|(?:${MONTH})\\b.*)$`).exec(s) ?? /^(?:from )?(\d{1,2}\/\d{1,2})-(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)$/.exec(s);
  if (range) {
    const year = /\b(20\d{2})$/.exec(range[2]!)?.[1];
    const month = new RegExp(`^(?:${WEEKDAY})?,? ?(${MONTH})\\b`).exec(range[1]!)?.[1];
    // "December 1 to 15", and "November 1 to November 30, 2026", each half as the other has it.
    const last = month && /^\d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?$/.test(range[2]!) ? `${month} ${range[2]}` : range[2]!;
    const first = year && !/\b20\d{2}\b/.test(range[1]!) && !/\//.test(range[1]!) ? `${range[1]} ${year}` : range[1]!;
    const to = stretch(last, today, "past");
    const from = stretch(first, today, "past");
    if (!from || !to) return null;
    return from.from <= to.to ? { from: from.from, to: to.to } : null;
  }
  const since = /^(?:since|from|starting(?: on| from)?|beginning(?: on)?|on or after)\s+(.+?)(?: (?:on|onwards?|forward))?$/.exec(s);
  if (since) {
    const its = stretch(since[1]!, today, "past");
    return its && { from: its.from, to: null };
  }
  const its = stretch(s, today, "past");
  return its && { from: its.from, to: its.to };
}

/* ───────────────────────────── the terms and the amounts ───────────────────────────── */

const NUMBERS: Record<string, number> = { fifteen: 15, thirty: 30, "forty-five": 45, "forty five": 45, sixty: 60 };

const PAY_BY = /^(?:(?:is|are|be|make it|with|payment|payable|due|pay|paid|on|by|no later than|before)\s+)+/;
/** How long a day of the year that just went by is taken for that one. */
const GONE_BY = 90 * 86_400_000;

/** When an invoice is due, as words say it, among the terms an invoice has. Null for any other, and for a day gone by. */
export function dueInWords(words: string, today: string): Terms | null {
  const s = words.toLowerCase().replace(/[“”"]/g, "").replace(/[.;,]+$/, "").replace(/\s+/g, " ").trim();
  const net = /\bnet[ -]?(\d{1,3})\b/.exec(s) ?? new RegExp(`\\b(\\d{1,3}|${Object.keys(NUMBERS).join("|")})[ -]?days?\\b`).exec(s);
  if (net) {
    const days = Number(net[1]) || NUMBERS[net[1]!]!;
    // "30 days after the hearing" isn't Net 30.
    if (/\bdays? (?:before|from|after|of) (?!(?:the |this )?(?:invoice|receipt|today|now|date of)\b)/.test(s)) return null;
    return (NET_DAYS as readonly number[]).includes(days) ? { kind: "net", days: days as (typeof NET_DAYS)[number] } : null;
  }
  if (/\b(?:on|upon) receipt\b|\bimmediately\b|\bright away\b/.test(s)) return { kind: "on_receipt" };
  const day = stretch(s.replace(PAY_BY, ""), today, "next");
  if (!day || day.from !== day.to || day.to < today) return null;
  // "Due December 15", typed on January 5, is a day that's gone by, and not the one eleven months from now.
  const just = new RegExp(`\\b(?:${MONTH})\\b|\\d/\\d`).test(s) ? stretch(s.replace(PAY_BY, ""), today, "past") : null;
  return just && just.to < today && between(just.to, today) < GONE_BY ? null : { kind: "date", date: day.to };
}

/** What a word after a figure makes of it, in zeros. */
const ZEROS: Record<string, number> = { hundred: 2, k: 3, thousand: 3, grand: 3, million: 6 };
const MONEY = new RegExp(`(?:\\$\\s?)?(\\d[\\d,]*(?:\\.\\d+)?)(?:\\s?(${Object.keys(ZEROS).join("|")})(?![\\p{L}\\d]))?(?:\\s?(?:(?:us\\s)?dollars?|usd)(?!\\p{L}))?`, "iu");
/** What may stand beside a figure and leave it the amount it is. */
const BESIDE_MONEY = new Set("a add additional all amount an and another at bill charge even exactly extra fee fees fixed flat for further in just more of only our plus price separate the total usual".split(" "));
const BESIDE_DISCOUNT = new Set([...BESIDE_MONEY, ..."apply balance by client courtesy credit deduct discount everything from full give invoice knock less minus off on professional reduce reduced reduction subtract take their this whole with".split(" ")]);
/** Whether what's left of some words, around a figure, says nothing more of it. */
const onlyBeside = (rest: string, beside: ReadonlySet<string>) => !/[^\p{L}\s.,:;()“”"']/u.test(rest) && (rest.toLowerCase().match(/\p{L}+/gu) ?? []).every((w) => beside.has(w));

/**
 * The amount that words give, in cents, when it's certain: "$2,500", "2500 dollars", "$2.5k", "$5 thousand". Null for
 * more than one, and for one with any word beside it that isn't known to leave it as it is: "$150 each", "about $400".
 */
export function moneyInWords(words: string, beside: ReadonlySet<string> = BESIDE_MONEY): number | null {
  const m = MONEY.exec(words);
  if (!m) return null;
  const [before, after] = [words.slice(0, m.index), words.slice(m.index + m[0].length)];
  // "30" is as well the days in "net 30", and "1042" an invoice. "10-K" and "8k" are filings.
  if (!/[$a-z]/i.test(m[0]) || /^(?:6|8|10|11)\s?k$/i.test(m[0])) return null;
  // ".50", and "$12.345" or "$2.5.1", aren't figures to go by.
  if (/[.,]$/.test(before) || /^[.,]?\d/.test(after) || !onlyBeside(`${before} ${after}`, beside)) return null;
  const [whole = "", part = ""] = m[1]!.replace(/,$/, "").split(".");
  const zeros = m[2] ? ZEROS[m[2].toLowerCase()]! : 0;
  if (!zeros) return positive(parseMoney(m[1]!.replace(/,$/, "")));
  // "$2.5k" is whole dollars, and "2,5" is no figure.
  const dollars = parseMoney(whole);
  return dollars === null || part.length > zeros ? null : positive(dollars * 10 ** zeros + Number(part.padEnd(zeros, "0") || "0") * 100);
}
const positive = (cents: number | null) => (cents !== null && cents > 0 && cents <= MAX_CENTS ? cents : null);

export type WordsDiscount = { kind: "percent"; basisPoints: number } | { kind: "amount"; cents: number };

/** A discount as words give it: "10% off", "a $500 courtesy discount". Null for one on a part of the bill. */
export function discountInWords(words: string): WordsDiscount | null {
  const percent = [...words.matchAll(/(?<![\d.])(\d{1,3})(?:\.(\d{1,2}))?\s?(?:%|per ?cent\b)/gi)];
  if (percent.length) {
    if (!onlyBeside(words.replace(percent[0]![0], " "), BESIDE_DISCOUNT)) return null;
    const basisPoints = Number(percent[0]![1]) * 100 + Number((percent[0]![2] ?? "").padEnd(2, "0"));
    return percent.length === 1 && basisPoints > 0 && basisPoints <= 10_000 ? { kind: "percent", basisPoints } : null;
  }
  const cents = moneyInWords(words, BESIDE_DISCOUNT);
  return cents === null ? null : { kind: "amount", cents };
}

/* ───────────────────────────── the matter ───────────────────────────── */

/** What isn't a name in a request for a bill: its figures and its days. */
const FIGURES = new RegExp(
  `\\$\\s?[\\d,.]+k?\\b|\\b[\\d,.]+\\s?(?:%|percent|dollars|hours?|days?)|\\bnet[ -]?\\d+\\b|\\b(?:${MONTH})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:-\\d{1,2})?\\b(?:,?\\s+20\\d{2}\\b)?|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH})\\b|\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b|\\b20\\d{2}-\\d{2}-\\d{2}\\b|(?<![\\d-])20\\d{2}\\b(?!-?\\d)|\\b(?:in|during|for|through|since|until|before|after|of|last|this)\\s+(?:${MONTH})\\b(?!['’]s)`,
  "gi",
);
const BILLING = new Set(
  "add all also amount any anything apply attorney attorneys balance before bill billable billed billing bills but by can charge charged charges client cost costs courtesy create credit date day days did discount do dollars done draft drafts due during email entries entry everything except exclude excluding expense expenses fee fees finalize firm flat get give hour hourly hours i include including invoice invoiced invoices just last leave leaving legal less line lines make me memo minus month months my need net no not note off omit one only open other out over pay payable payment period plus prepare put quarter rate receipt recorded remove right same say saying send services service set since skip so some start sure take taking terms thank thanks that them then they this those through time today tomorrow total travel unbilled until up us want waive was we week weeks were what which without work worked write year years yesterday you".split(
    " ",
  ),
);

/** A matter that can be billed, with every name it may go by. */
export type MatterToBill = Pick<MatterNames, "id" | "name" | "number" | "clientName" | "also">;

/**
 * The matters a request may be for: the one it names, or the ones it fits as well as each other. None when it names
 * nothing of any. "The lease" with one lease on file is still asked about: they may mean one that isn't here.
 */
export function matterToBill(words: string, matters: readonly MatterToBill[]): { is: MatterToBill | null; could: MatterToBill[] } {
  const number = matters.filter((m) => m.number && ` ${fold(words)} `.includes(` ${fold(m.number)} `));
  if (number.length === 1) return { is: number[0]!, could: [] };
  const said = matterWords(words.replace(FIGURES, " ")).filter((w) => !BILLING.has(w));
  if (!said.length) return { is: null, could: [] };
  const { near, shared, telling } = nearestMatters(said, matters);
  if (!shared) return { is: null, could: [] };
  if (near.length > 1) return { is: null, could: near };
  // Every word of its name was said, and it's more than one: "the lease renewal".
  const own = matterWords(near[0]!.name);
  const whole = own.length > 1 && own.every((w) => said.includes(w));
  return telling || whole ? { is: near[0]!, could: [] } : { is: null, could: near };
}

/* ───────────────────────────── what it comes to ───────────────────────────── */

/** A piece of recorded work that's on no invoice. */
export interface WorkToBill {
  id: string;
  kind: "time" | "expense";
  day: string;
  who: { id: string; name: string } | null;
  words: string;
  minutes: number | null;
  cents: number;
  /** Recorded as no charge. */
  noCharge: boolean;
}

export const WORK_CHOICES = ["only", "leave_out", "no_charge"] as const;
export type WorkChoice = (typeof WORK_CHOICES)[number];

/** What a request says, part by part, in the lawyer's own words. */
export interface InvoiceWordsFound {
  work: "all" | "time" | "expenses" | "none";
  days: string | null;
  /** `work` holds the ids of the pieces it means. */
  choices: { what: WorkChoice; words: string; work: string[] }[];
  /** Something to bill that isn't recorded work: `words` is what for. `fee` is the id of one of the firm's flat fees. */
  fees: {
    words: string;
    amount: string | null;
    fee: string | null;
    /** What was typed says it's no charge: money off, money to hold for the client, or an amount that isn't certain. `amount` is then the whole stretch, with what it's for. */
    not?: "off" | "held" | "free" | "unsure" | null;
    /** The words it was read from, up to the next part. */
    from?: string;
  }[];
  due: string | null;
  discount: string | null;
  /** The words the discount was read from, with what it's off. */
  discountFrom?: string;
  memo: string | null;
  /** What was typed that no part took up, or that an invoice can't do. */
  left: string[];
}

export interface InvoiceInWords {
  /** What goes on the draft, in its order. */
  work: WorkToBill[];
  /** Of those, the ones that go on at no charge because the words say so. */
  free: string[];
  /** How many of the matter's unbilled pieces of work stay off it. */
  stays: number;
  days: WorkDays | null;
  choices: { what: WorkChoice; words: string; work: { id: string; day: string; who: string | null; words: string }[] }[];
  /** An amount for a cost ("$400 for the filing fee") is an expense, and any other a flat fee. */
  fees: { id: string | null; kind: "flat_fee" | "expense"; words: string; cents: number; /** As it was typed. */ from: string }[];
  /** As it's stored. Null for the firm's own. */
  terms: string | null;
  discount: WordsDiscount | null;
  /** As it was typed. */
  discountFrom: string | null;
  memo: string | null;
  notes: string[];
}

/** A cost or a flat fee that's on another invoice of the matter. */
export interface AlreadyBilled {
  kind: "expense" | "flat_fee";
  words: string;
  cents: number;
  /** The invoice's number. Null on a draft. */
  number: string | null;
}

export interface InvoiceWordsContext {
  /** The matter's unbilled work, in the order a draft has it. */
  work: readonly WorkToBill[];
  /** What its other drafts and invoices have, the newest first. */
  billed: readonly AlreadyBilled[];
  /** How many of those the model was given. */
  given: number;
  /** Whether the matter's fee terms bill its time. */
  billsTime: boolean;
  /** The firm's flat fees. */
  fees: readonly { id: string; name: string; description: string; priceCents: number }[];
  /** Who's asking: "my time" is theirs. */
  me: string;
  /** The billing clock's day. */
  today: string;
}

const plain = (s: string) => (fold(s).replace(/['’]s\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? []) as string[];
const NOT_WHO = new Set("a all and any anything by did do does entered entries entry everything for from has hour hours in just of on only recorded spent the their time what work worked".split(" "));

/** Whoever's time words mean, when that's all they say: "Sam's time", "my hours". Null when they say more, or could be two people's. */
function whoseTime(words: string, work: readonly WorkToBill[], me: string): string | null {
  const said = plain(words).filter((w) => !NOT_WHO.has(w));
  if (!said.length) return null;
  if (said.every((w) => /^(?:my|mine|me|i|own)$/.test(w))) return me;
  const people = new Map(work.flatMap((w) => (w.who ? [[w.who.id, plain(w.who.name)] as const] : [])));
  const them = [...people].filter(([, name]) => said.every((w) => name.includes(w)));
  return them.length === 1 ? them[0]![0] : null;
}

const COSTS = /\b(?:(?:filing|recording|court|witness|expert|service|notary) (?:fees?|costs?)|court reporters?|couriers?|postage|copies|copying|airfare|hotels?|mileage|parking|transcripts?|expenses?|costs?)\b/i;
/** "Send" by itself, as in "send Bellhaven an invoice". */
const SENDS = /^(?:send|email|finalize|issue)$/i;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** A line for the bill from the lawyer's words for it: "the lease review" is "Lease review". */
const asALine = (words: string) => {
  const s = words.replace(/\s+/g, " ").trim().replace(/^(?:(?:for|the|a|an|our|my)\s+)+/i, "").replace(/[\s.,;:]+$/, "");
  return s ? s[0]!.toUpperCase() + s.slice(1) : "";
};

/** Names of a charge that don't tell one from another. */
const ANY_CHARGE = new Set("a an and charge charges cost costs expense expenses fee fees flat for in of on our the to".split(" "));
/** As many as are said of one charge. */
const ALREADY = 3;

/** Where a cost or a fee that was typed is on file already: on this draft, still unbilled, or on another invoice of the matter. */
function alreadyOn(line: string, cents: number | null, kind: "expense" | "flat_fee", { on, work, billed }: { on: readonly WorkToBill[]; work: readonly WorkToBill[]; billed: readonly AlreadyBilled[] }): string[] {
  const said = plain(line).filter((w) => !ANY_CHARGE.has(w));
  // The same amount, whatever it's called, or the same thing at any amount.
  const same = (x: { kind: string; words: string; cents: number }) => x.cents === cents || (x.kind === kind && said.length > 0 && said.every((w) => plain(x.words).includes(w)));
  const recorded = work.filter((w) => w.kind === "expense" && same(w));
  return [
    ...recorded.map((w) => {
      const it = `An expense of ${formatMoney(w.cents)} is already recorded (“${w.words}”)`;
      return on.includes(w) ? `${it} and on this draft${cents === null ? "." : `, so “${line}” may be on it twice.`}` : `${it}. It isn't on this draft${cents === null ? "." : " and stays unbilled, so it could be billed again."}`;
    }),
    ...billed.filter(same).map((b) => `${b.kind === "expense" ? "An expense" : "A flat fee"} of ${formatMoney(b.cents)} (“${b.words}”) is already on ${b.number ? `invoice ${b.number}` : "another draft"}${cents === null ? "." : `, so “${line}” may be billed twice.`}`),
  ].slice(0, ALREADY);
}

/** What a request comes to: the work for the draft, its terms and the rest, and what to know before making it. */
export function invoiceInWords(found: InvoiceWordsFound, { work, billed, given, billsTime, fees, me, today }: InvoiceWordsContext): InvoiceInWords {
  const notes: string[] = [];
  const days = found.days === null ? null : daysInWords(found.days, today);
  if (found.days !== null && !days) notes.push(`Spector can't work out the days in “${found.days}”, so the work isn't limited by day.`);
  const inDays = (w: WorkToBill) => (!days?.from || w.day >= days.from) && (!days?.to || w.day <= days.to);

  let on = found.work === "none" ? [] : work.filter((w) => inDays(w) && (found.work === "all" || w.kind === (found.work === "time" ? "time" : "expense")));
  if (!billsTime && on.some((w) => w.kind === "time")) {
    on = on.filter((w) => w.kind === "expense");
    notes.push("This matter isn't billed by the hour, so its time isn't on the draft. You can add it in the editor.");
  }

  // Each choice is among the work the days leave.
  const among = on;
  const choices = (found.work === "none" ? [] : found.choices).map(({ what, words, work: ids }) => {
    const theirs = whoseTime(words, work, me);
    // "Sam's time" is no expense of Sam's.
    const its = among.filter((w) => (theirs ? w.who?.id === theirs && (w.kind === "time" || !/\b(?:time|hours?)\b/i.test(words)) : ids.includes(w.id)));
    if (!its.length) notes.push(`None of this work fits “${words}”.`);
    return { what, words, its };
  });
  if (found.work === "none") for (const { words } of found.choices) notes.push(`“${words}” is about recorded work, and none of that is on this draft.`);
  const only = choices.filter((c) => c.what === "only");
  if (only.length) on = on.filter((w) => only.some((c) => c.its.includes(w)));
  on = on.filter((w) => !choices.some((c) => c.what === "leave_out" && c.its.includes(w)));
  const free = on.filter((w) => !w.noCharge && choices.some((c) => c.what === "no_charge" && c.its.includes(w))).map((w) => w.id);
  if (choices.length && given < work.length) notes.push(`Spector read the first ${given} of ${work.length} pieces of work for this. Check the rest.`);

  const lines: InvoiceInWords["fees"] = [];
  for (const { words, amount, fee, not, from } of found.fees) {
    const what = `“${amount ?? words}”`;
    if (not === "held") {
      notes.push(`${what} is money to hold for the client, and not a fee yet, so it isn't on the draft. Ask for it under Retainers.`);
      continue;
    }
    if (not === "off") {
      notes.push(`${what} takes money off, so it isn't on the draft as a charge. You can give a discount in the editor.`);
      continue;
    }
    if (not === "free") {
      notes.push(`${what} isn't to be charged, by your words, so it isn't on the draft.`);
      continue;
    }
    const its = fees.find((f) => f.id === fee) ?? null;
    const said = amount === null || not ? null : moneyInWords(amount);
    const cents = said ?? (amount === null ? (its?.priceCents ?? null) : null);
    const line = its ? its.description.trim() || its.name : asALine(words);
    if (cents === null || !line) {
      notes.push(amount === null ? `“${words}” has no amount, so it isn't on the draft.` : `Spector can't be sure of the amount in “${amount}”, so ${not ? "it" : `“${words}”`} isn't on the draft.`);
      notes.push(...alreadyOn(line, null, COSTS.test(line) ? "expense" : "flat_fee", { on, work, billed }));
      continue;
    }
    if (its && its.priceCents !== cents) notes.push(`Your flat fee “${its.name}” has another price. The draft has the one you typed.`);
    const kind = !its && COSTS.test(line) ? "expense" : "flat_fee";
    notes.push(...alreadyOn(line, cents, kind, { on, work, billed }));
    lines.push({ id: its?.id ?? null, kind, words: line, cents, from: from ?? words });
  }

  const room = LINES - lines.length;
  if (on.length > room) notes.push(`An invoice holds ${LINES} lines, so ${count(on.length - room, "piece of work is", "pieces of work are")} left for another.`);
  // The hours behind a flat fee aren't billed beside it without a word.
  const hourly = on.slice(0, room).filter((w) => w.kind === "time" && !w.noCharge && !free.includes(w.id)).length;
  if (hourly && lines.some((l) => l.kind === "flat_fee")) notes.push(`The flat fee goes on beside ${count(hourly, "time entry billed", "time entries billed")} by the hour.`);

  const terms = found.due === null ? null : dueInWords(found.due, today);
  if (found.due !== null && !terms) notes.push(`“${found.due}” isn't among an invoice's terms (on receipt, Net 15, 30, 45 or 60, or a day to come), so your usual terms stay.`);
  const discount = found.discount === null ? null : discountInWords(found.discount);
  if (found.discount !== null && !discount) notes.push(`Spector can't read a discount in “${found.discount}”, so there's none on the draft.`);
  for (const words of found.left) notes.push(SENDS.test(words) ? "This only makes a draft. Nothing is sent from here." : `Not used: “${words}”.${/\bretainers?\b/i.test(words) ? " You can ask for a retainer under Retainers." : ""}`);
  return {
    work: on.slice(0, room),
    free,
    stays: work.length - Math.min(on.length, room),
    days: days && (days.from || days.to) ? days : null,
    choices: choices.filter((c) => c.its.length).map(({ what, words, its }) => ({ what, words, work: its.map((w) => ({ id: w.id, day: w.day, who: w.who?.name ?? null, words: w.words })) })),
    fees: lines,
    terms: terms && termsToText(terms),
    discount,
    discountFrom: discount && (found.discountFrom ?? found.discount),
    memo: found.memo,
    notes,
  };
}

/** What a request for an invoice came to. */
export type ReadInvoiceWords =
  /** More than one matter fits, or none does: the person says which. Nothing was asked of a model. */
  | { status: "which"; matters: { id: string; label: string }[] }
  | {
      status: "read";
      matter: { id: string; label: string };
      invoice: InvoiceInWords;
      /** The newest draft the matter already has. */
      draftId: string | null;
      /** How it's billed, when that isn't by the hour. */
      billsTime: boolean;
    }
  /** It asks for something other than an invoice. */
  | { status: "not_an_invoice" }
  | { status: "refused" };
