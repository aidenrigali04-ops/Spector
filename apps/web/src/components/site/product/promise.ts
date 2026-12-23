import { addDays, dayNumber, daysBetween, weekday } from "@/components/try/dates";

/*
 * What a line of meeting notes promises: who, and by what day. The Meetings page reads the visitor's own line with it.
 * In the product nobody guesses: a lawyer selects the words, then picks the person and the day.
 */

export type Heard =
  | { kind: "nothing" }
  /** Words, with no day in them. */
  | { kind: "note" }
  /** "Soon" is what people say instead of a day. */
  | { kind: "vague"; word: string }
  /** A day, and nobody named. */
  | { kind: "nobody"; day: string }
  | { kind: "promise"; who: string; ours: boolean; day: string };

/** The longest line that fits a rule of the pad. */
export const LONGEST = 52;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY = "sunday|monday|tuesday|wednesday|thursday|friday|saturday";
/** Short names that are words of their own ("sat", "sun", "wed") count only after "by", "on" and the like. */
const SHORT = "mon|tues?|thurs?|thu|fri";
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14, thirty: 30 };
const COUNT = `\\d{1,2}|${Object.keys(NUMBERS).join("|")}`;

const day = (y: number, m: number, d: number) => {
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  // Days that don't exist (February 30) come back as another day, so ask again.
  return addDays(iso, 0) === iso ? iso : null;
};

const RULES: [RegExp, (m: RegExpExecArray, today: string) => string | null][] = [
  [/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/gi, (_, today) => today],
  [/\btomorrow\b/gi, (_, today) => addDays(today, 1)],
  [
    new RegExp(`\\b(next )?(${WEEKDAY}|${SHORT}|(?<=\\b(?:by|on|next|this) )(?:sat|sun|wed))\\b`, "gi"),
    (m, today) => {
      const want = DAYS.indexOf(m[2]!.slice(0, 3).toLowerCase());
      const coming = addDays(today, (want - weekday(today) + 7) % 7 || 7);
      if (!m[1]) return coming;
      // "Next Friday" is the one in the week that starts on the coming Monday.
      const monday = addDays(today, (8 - weekday(today)) % 7 || 7);
      return addDays(monday, (want + 6) % 7);
    },
  ],
  [
    new RegExp(`\\b(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`, "gi"),
    (m, today) => ahead(MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()) + 1, Number(m[2]), today),
  ],
  [/\b(\d{1,2})\/(\d{1,2})\b/g, (m, today) => ahead(Number(m[1]), Number(m[2]), today)],
  [
    /\bthe (\d{1,2})(?:st|nd|rd|th)\b/gi,
    (m, today) => {
      const d = Number(m[1]);
      const [y, mo] = today.split("-").map(Number) as [number, number];
      for (let i = 0; i < 3; i++) {
        const month = ((mo - 1 + i) % 12) + 1;
        const hit = day(y + Math.floor((mo - 1 + i) / 12), month, d);
        if (hit && hit >= today) return hit;
      }
      return null;
    },
  ],
  [
    new RegExp(`\\b(?:in|within) (${COUNT}) (days?|weeks?)\\b`, "gi"),
    (m, today) => {
      const n = NUMBERS[m[1]!.toLowerCase()] ?? Number(m[1]);
      return addDays(today, n * (/^w/i.test(m[2]!) ? 7 : 1));
    },
  ],
  [/\b(?:end of (?:the|this) week|eow|the weekend)\b/gi, (_, today) => addDays(today, (5 - weekday(today) + 7) % 7)],
  [/\b(?:end of (?:the|this) month|eom)\b/gi, (_, today) => addDays(ahead(Number(today.slice(5, 7)) + 1 > 12 ? 1 : Number(today.slice(5, 7)) + 1, 1, today)!, -1)],
];

/** This month and day, this year or else next. */
function ahead(month: number, d: number, today: string): string | null {
  const y = Number(today.slice(0, 4));
  const hit = day(y, month, d);
  return hit && hit >= today ? hit : day(y + 1, month, d);
}

/** The last day the line names: a promise's day comes at its end. */
function dayIn(line: string, today: string): string | null {
  let last = -1;
  let found: string | null = null;
  for (const [pattern, read] of RULES) {
    for (const m of line.matchAll(pattern)) {
      const hit = read(m, today);
      if (hit && m.index >= last) {
        last = m.index;
        found = hit;
      }
    }
  }
  return found;
}

const VAGUE = /\b(soon|asap|as soon as possible|shortly|later|sometime|someday|eventually|next week|next month|this week|this month|whenever|in due course)\b/i;

const US = /^(?:i|we|i['’](?:ll|m|ve)|we['’](?:ll|re|ve))$/i;
const THEM = /^(?:they|he|she|they['’]ll|he['’]ll|she['’]ll)$/i;
/** "Call the clerk Monday" is for whoever wrote it. */
const ORDERS = /^(?:ask|book|call|check|confirm|draft|email|file|find|finish|follow|get|give|look|mail|make|order|pay|prepare|read|remind|reply|request|research|return|review|schedule|send|serve|sign|start|talk|tell|write)$/i;
/** The people a line can start with "the" or "their". */
const PARTS = /^(?:accountant|adjuster|agent|bank|broker|buyer|carrier|client|clerk|company|court|doctor|employer|executor|expert|father|firm|guarantor|husband|insurer|judge|landlord|lawyer|lender|manager|mother|neighbor|owner|partner|police|school|seller|tenant|trustee|vendor|wife|witness)$/i;
const NOT_NAMES =
  /^(?:a|after|also|an|and|another|any|at|because|before|but|by|deadline|due|during|each|every|everyone|for|from|has|hearing|here|how|if|in|is|it|its|it['’]s|maybe|meeting|must|need|needs|new|next|no|nobody|not|note|notes|now|of|ok|okay|on|once|or|our|please|rent|she|should|so|somebody|someone|that|the|their|then|there|these|this|those|to|until|was|were|what|when|where|which|who|why|will|with|yes|your)$/i;
/** What follows a name somebody typed without its capital. */
const DOING = /^(?:will|to|should|must|can|is|has|and|[a-z]{2,}s)$/;
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const isDay = (w: string) => new RegExp(`^(?:${WEEKDAY}|${SHORT}|${MONTH}|today|tonight|tomorrow)$`, "i").test(w);

/** Who the line is about: the writer, somebody it names, or nobody. */
function whoIn(line: string): { who: string; ours: boolean } | null {
  const words = line
    .replace(/^(?:(?:ok(?:ay)?|so|and|then|also),? )+/i, "")
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\d]+|[^\p{L}\d.’']+$/gu, ""))
    .filter(Boolean);
  const [first, second, third] = words;
  if (!first) return null;
  if (US.test(first) || ORDERS.test(first)) return { who: "You", ours: true };
  if (THEM.test(first)) return { who: capital(first.replace(/['’]ll$/i, "").toLowerCase()), ours: false };
  if (/^(?:the|our|their|her|his|my)$/i.test(first)) return second && PARTS.test(second) ? { who: `${capital(first.toLowerCase())} ${second.toLowerCase()}`, ours: false } : null;
  if (/^(?:mr|ms|mrs|mx|dr|judge)\.?$/i.test(first) && second) return { who: `${capital(first)} ${capital(second)}`, ours: false };
  const name = first.replace(/[.]$/, "").replace(/['’]ll$/i, "");
  if (PARTS.test(name)) return { who: capital(name.toLowerCase()), ours: false };
  if (NOT_NAMES.test(name) || isDay(name) || !/^\p{L}[\p{L}'’-]+$/u.test(name)) return null;
  const written = /^\p{Lu}/u.test(name);
  if (!written && !(second && DOING.test(second))) return null;
  // "Sam and Priya", when both names are short enough for a flag.
  if (second === "and" && third && /^\p{Lu}/u.test(third) && name.length + third.length <= 10) return { who: `${capital(name)} and ${third}`, ours: true };
  return { who: capital(name), ours: name.toLowerCase() !== "jordan" };
}

export function hear(line: string, today: string): Heard {
  const text = line.trim().replace(/\s+/g, " ");
  if (!text) return { kind: "nothing" };
  const by = dayIn(text, today);
  if (!by) {
    const vague = VAGUE.exec(text)?.[1];
    return vague ? { kind: "vague", word: vague.toLowerCase() } : { kind: "note" };
  }
  const who = whoIn(text);
  return who ? { kind: "promise", ...who, day: by } : { kind: "nobody", day: by };
}

const SHORT_DAYS = ["Sun.", "Mon.", "Tue.", "Wed.", "Thu.", "Fri.", "Sat."];
const SHORT_MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

/** The day as a flag has room to say it: "today", "Tue." within the week, else "Apr. 14". */
export function flagDay(on: string, today: string): string {
  const n = daysBetween(today, on);
  if (n === 0) return "today";
  if (n > 0 && n < 7) return SHORT_DAYS[weekday(on)]!;
  return `${SHORT_MONTHS[Number(on.slice(5, 7)) - 1]} ${dayNumber(on)}`;
}
