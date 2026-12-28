import { zonedParts, zonedTime } from "../crm/time";

const MINUTE = 60_000;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const WEEKDAY = "sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?";
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const PART = "morning|afternoon|evening";
const REL = String.raw`in\s+(?:half\s+an|an?|\d{1,3})\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?)`;
const DAY = String.raw`today|tonight|tomorrow|next\s+week|(?:(?:on|this|next)\s+)?(?:${WEEKDAY})|(?:on\s+)?(?:(?:${MONTH})\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}/\d{1,2}(?:/\d{2}(?:\d{2})?)?|\d{4}-\d{2}-\d{2})`;
const CLOCK = String.raw`(?:at\s+)?(?:noon|midnight|\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?|\d{1,2}:\d{2})|at\s+\d{1,2}`;
const PHRASE = String.raw`${REL}|this\s+(?:${PART})|(?:${DAY})(?:\s+(?:${PART}))?(?:,?\s+(?:${CLOCK}))?|(?:${CLOCK})(?:,?\s+(?:${DAY}))?`;

const AT_END = new RegExp(String.raw`^(?:([\s\S]*?)\s+)??(${PHRASE})[.!]?$`, "i");
const AT_START = new RegExp(String.raw`^(${PHRASE})[,:]?\s+([\s\S]+)$`, "i");
/** Words that make the time part of what's to be done: "file it by Friday". */
const DEADLINE = /(?:^|\s)(?:by|until|due)$/i;

const UNIT = "minutes?|mins?|hours?|hrs?|days?|nights?|mornings?|afternoons?|evenings?|weeks?|weekdays?|weekends?|months?|quarters?|years?";
const SPAN = String.raw`\s*(?:to|through|thru|until|till|-|–|—)`;
/** Said just before a time, what makes it another one, or more than one: "every Monday", "the day after tomorrow", "Monday to Friday". */
const ANOTHER = new RegExp(
  String.raw`(?:^|\s)(?:${[
    String.raw`(?:every|each)(?:\s+(?:other|single|\d+|${UNIT}|${WEEKDAY}))*`,
    "hourly|daily|nightly|weekly|biweekly|monthly|quarterly|yearly|annually",
    "(?:sun|mon|tues|wednes|thurs|fri|satur)days|weekdays|weekends|mornings|afternoons|evenings|nights",
    String.raw`(?:${WEEKDAY})${SPAN}\s*(?:${WEEKDAY})`,
    String.raw`(?:${PHRASE})${SPAN}`,
    String.raw`(?:quarter|half|five|ten|twenty|\d+)\s+to`,
    "and|or|before|after|from|since|of|past|between|except",
    "last|first|second|third|fourth|fifth|other|1st|2nd|3rd|4th|5th",
  ].join("|")})$`,
  "i",
);
/** And just after one: "tomorrow and Friday to call Sam". */
const ANOTHER_AFTER = new RegExp(String.raw`^(?:(?:and|or|before|after|from|except)\s|${SPAN}\s*(?:${PHRASE})(?:\s|$))`, "i");
/** A time that's counted from the one that's named: "30 minutes before the hearing at 2pm". */
const COUNTED = new RegExp(
  String.raw`\b(?:\d+|an?|the|one|two|three|four|five|six|seven|ten|half\s+an|couple(?:\s+of)?|few)\s+(?:(?:business|working|court|calendar)\s+)?(?:${UNIT})\s+(?:before|after|prior|from|following|ahead)\b`,
  "i",
);

/**
 * The time in what someone typed, at its end or its start, on the firm's clocks, and the text without it: "call Sam
 * tomorrow at 9" is "call Sam" at 9:00 AM. A day without a time is its 9:00 AM (today, 5:00 PM), and an hour without AM
 * or PM is the one in office hours. "past" when it has been, "unclear" when it isn't one time or isn't the one that's
 * meant, and null when there's no time in it.
 */
export function findWhen(text: string, now: Date, timeZone: string): { at: string; rest: string } | "past" | "unclear" | null {
  const typed = text.trim();
  const end = AT_END.exec(typed);
  const start = end ? null : AT_START.exec(typed);
  const phrase = end?.[2] ?? start?.[1];
  if (!phrase) return null;
  const at = momentOf(phrase.toLowerCase().replace(/\s+/g, " "), now, timeZone);
  if (at === null) return null;
  const rest = end ? (end[1] ?? "") : start![2]!;
  if (end ? ANOTHER.test(rest) || COUNTED.test(rest) : ANOTHER_AFTER.test(rest)) return "unclear";
  if (at <= now.getTime()) return "past";
  return { at: new Date(at).toISOString(), rest: DEADLINE.test(rest) ? typed : rest };
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * 60 * MINUTE).toISOString().slice(0, 10);

function momentOf(phrase: string, now: Date, timeZone: string): number | null {
  const today = zonedParts(now, timeZone);
  const on = (date: string, time: string) => Date.parse(zonedTime(date, time, timeZone));

  const rel = /^in (half an|an?|\d+) ?(min|hour|hr|day|week)/.exec(phrase);
  if (rel) {
    const n = rel[1] === "half an" ? 0.5 : /^\d/.test(rel[1]!) ? Number(rel[1]) : 1;
    if (rel[2] === "day" || rel[2] === "week") return Number.isInteger(n) ? on(addDays(today.date, n * (rel[2] === "week" ? 7 : 1)), today.time) : null;
    return now.getTime() + n * (rel[2] === "min" ? 1 : 60) * MINUTE;
  }

  const part = new RegExp(`\\b(${PART})\\b`).exec(phrase)?.[1];
  const time = clockOf(phrase, part ?? (/^tonight/.test(phrase) ? "evening" : undefined));
  if (time === null) return null;
  const day = dayOf(phrase, today.date);
  if (day === null) return null;
  const clock = time ?? (phrase.includes("tonight") ? "20:00" : part === "afternoon" ? "14:00" : part === "evening" ? "18:00" : phrase === "today" ? "17:00" : "09:00");
  if (!day) {
    const at = on(today.date, clock);
    return at > now.getTime() || part ? at : on(addDays(today.date, 1), clock);
  }
  const at = on(day.date, clock);
  // A weekday that's today's own, or a date without its year, is the next one when this one has passed.
  return at > now.getTime() || !day.again ? at : on(day.again, clock);
}

/** "14:15" for a time in the phrase, undefined when it has none, null for one no clock shows. */
function clockOf(phrase: string, part: string | undefined): string | null | undefined {
  if (/\bnoon\b/.test(phrase)) return "12:00";
  if (/\bmidnight\b/.test(phrase)) return "00:00";
  const m = /(?:^|\s)(\d{1,2})(?::(\d{2}))? ?([ap])\.?m\b/.exec(phrase) ?? /(?:^|\s)(\d{1,2}):(\d{2})/.exec(phrase) ?? /\bat (\d{1,2})(?![\d/-])/.exec(phrase);
  if (!m) return undefined;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (minute > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12))) return null;
  if (m[3]) hour = (hour % 12) + (m[3] === "p" ? 12 : 0);
  else if (hour > 0 && hour < 12 && (part === "afternoon" || part === "evening" || (!part && hour < 8))) hour += 12;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** The day in the phrase, with the one to go to when its time has passed. Undefined without one, null for February 30. */
function dayOf(phrase: string, today: string): { date: string; again?: string } | null | undefined {
  if (/\b(?:today|tonight)\b/.test(phrase)) return { date: today };
  if (phrase.includes("tomorrow")) return { date: addDays(today, 1) };
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const toMonday = (8 - dow) % 7 || 7;
  if (phrase.includes("next week")) return { date: addDays(today, toMonday) };

  const date = (year: number, month: number, day: number) => {
    const d = new Date(Date.UTC(year, month - 1, day));
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d.toISOString().slice(0, 10) : null;
  };
  const inYear = (month: number, day: number, year?: number) => {
    const first = date(year ?? Number(today.slice(0, 4)), month, day);
    const again = year ? null : date(Number(today.slice(0, 4)) + 1, month, day);
    return first ? { date: first, ...(again ? { again } : {}) } : null;
  };
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(phrase);
  if (iso) return inYear(Number(iso[2]), Number(iso[3]), Number(iso[1]));
  const slashed = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(phrase);
  if (slashed) return inYear(Number(slashed[1]), Number(slashed[2]), slashed[3] ? Number(slashed[3].padStart(4, "20")) : undefined);
  const named = new RegExp(String.raw`\b(${MONTH})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?`).exec(phrase);
  if (named) return inYear(MONTHS.findIndex((m) => m.startsWith(named[1]!.slice(0, 3))) + 1, Number(named[2]), named[3] ? Number(named[3]) : undefined);
  const weekday = new RegExp(String.raw`\b(next )?(${WEEKDAY})\b`).exec(phrase);
  if (!weekday) return undefined;
  const to = DAYS.findIndex((d) => d.startsWith(weekday[2]!.slice(0, 3)));
  // Next Friday is the one in the week that starts on Monday.
  if (weekday[1]) return { date: addDays(today, toMonday + ((to + 6) % 7)) };
  const ahead = (to - dow + 7) % 7;
  return { date: addDays(today, ahead), ...(ahead ? {} : { again: addDays(today, 7) }) };
}
