import type { ChangeProposal } from "../answer";
import { addDays } from "../calendar/week";
import { zonedParts } from "../crm/time";
import { daySaid } from "../messages/spector";
import { dayNamed } from "./findings";
import type { PassageLink } from "./passages";

/*
 * Handing work on from a document (Slice 8, Task 44): "make a task for Sam to send the exhibits by Friday", "add the
 * closing date to the calendar", "log 1.2 hours for drafting this". What's asked for comes back as cards, the chat's
 * own (`ChangeProposal`), and each does nothing until the person confirms it.
 */

/** What can be handed on. */
export type HandOnProposal = Extract<ChangeProposal, { kind: "add_task" | "add_event" | "log_time" | "draft_message" | "start_agreement" }>;

/** The most cards one request makes. */
export const HAND_ON_MAX = 8;

export interface HandOnItem {
  proposal: HandOnProposal;
  /** Where in the document it's from. None when it's the person's own words alone. */
  from: PassageLink[];
  /** Days, figures and quoted words that are in neither the document nor what they asked. */
  unsure: string[];
  /** What to know before confirming it: a colleague who wasn't found, a day the words don't name, one like it already there. */
  notes: string[];
}

export type HandOn =
  | {
      status: "handed";
      items: HandOnItem[];
      /** What was asked for and can't be made here, each in a sentence. */
      cant: string[];
      /** Left out because they named no place in the document. */
      dropped: number;
      /** As many came back as are shown at once: there may be more. */
      full?: true;
      /** Who a task can be for, the person asking first. */
      people: { id: string; name: string }[];
    }
  /** It asks for none of these: a question, or a change to the text. */
  | { status: "not_handed" }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

const POLITE = /^(?:(?:can|could|would|will) (?:you|we) |please,? |spector,? |now |then |and |also |ok(?:ay)?,? |next,? |let'?s )+/i;
const AGREEMENT = "(?:agreements?|ndas?|engagement letters?|retainers?)";
/** The ways of asking for one of them. Each begins with what to do: a question about a task isn't one. */
const HANDS_ON: readonly RegExp[] = [
  // A task.
  /^(?:make|create|add|set up|open|give|assign|set|turn)\b.*\b(?:tasks?|to-?dos?|reminders?)\b/i,
  /^(?:assign|remind)\s+\S/i,
  // The calendar.
  /^(?:add|put|enter|mark|save|set|get)\b.*\b(?:calendar|diary)\b/i,
  /^(?:schedule|calendar|book)\s+(?:an?|the|this|that|it|these|those|our|my)\b/i,
  /^(?:make|create|set up|add)\b.*\b(?:calendar|events?)\b/i,
  // Time worked.
  /^(?:log|record|enter|track|bill)\b.*(?:\btime\b|\d\s*(?:h|m)\b|\b(?:hours?|hrs?|minutes?|mins?)\b)/i,
  /^(?:add|make|create|put in)\b.*\btime entr(?:y|ies)\b/i,
  /^(?:add|put)\b.*(?:\d\s*h|\b(?:hours?|hrs?|minutes?|mins?))\s+(?:of my time |to my time |for|on)\b/i,
  // A message to colleagues.
  /^(?:tell|message|ping|notify|dm)\s+(?!me\b|us\b)\S/i,
  /^let\b.*\bknow\b/i,
  /^(?:post|share|send|draft|write)\b.*\b(?:team|channel|colleagues?|everyone (?:here|at the firm|on the matter))\b/i,
  // An agreement.
  new RegExp(`^(?:start|open|set up)\\b.*\\b${AGREEMENT}\\b`, "i"),
  new RegExp(`^(?:make|create|prepare|draft|send)\\b.*\\b${AGREEMENT}\\b.*\\b(?:from (?:this|the|our|a)|templates?|for (?:them|the client|signature|signing)|to sign|in agreements)\\b`, "i"),
  /^(?:send|get|put) (?:this|it) (?:out )?(?:for|to be) (?:signature|signing|signed)\b/i,
];
/** "Add a task to the list in section 4": the document's own. */
const IN_THE_TEXT = /\b(?:to|in|into) (?:the |this )?(?:list|table|text|section|clause|paragraph|article|exhibit|schedule|recitals?|document|draft)\b/i;

/**
 * Whether what's asked is for a task, a date on the calendar, a time entry, a message to colleagues or an agreement, and
 * not a question or a change to the text. A close call may come out either way: what's found to be neither is then asked
 * as a question.
 */
export function asksToHandOn(request: string): boolean {
  const asked = request.replace(/\s+/g, " ").trim().replace(/[’‘]/g, "'").replace(POLITE, "");
  if (!HANDS_ON.some((way) => way.test(asked))) return false;
  return !IN_THE_TEXT.test(asked) || /\b(?:calendar|diary|time entry|channel|my time)\b/i.test(asked);
}

const CLOCK = /\b(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?\s?m\b\.?|\b(noon|midday)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/gi;
const clock = (m: RegExpMatchArray): string | null => {
  if (m[4]) return "12:00";
  if (m[5]) return `${m[5].padStart(2, "0")}:${m[6]}`;
  const hour = Number(m[1]);
  if (hour < 1 || hour > 12) return null;
  return `${String((hour % 12) + (m[3]!.toLowerCase() === "p" ? 12 : 0)).padStart(2, "0")}:${m[2] ?? "00"}`;
};
const later = (time: string, minutes: number) => {
  const at = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes;
  return at < 24 * 60 ? `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}` : "23:59";
};

/**
 * The time of day that words give, from when to when: "at 2 pm" is an hour from then, and "from 2 to 3:30 pm" both. Null
 * when they give none, or more than a stretch of one day.
 */
export function clockSaid(words: string): { from: string; to: string } | null {
  // "2 to 3 pm", "11-1 pm": the first is in whichever half of the day comes before the second.
  const span = words.replace(/\b(\d{1,2})(:[0-5]\d)?\s*(?:-|–|to|until|till)\s*(\d{1,2})(:[0-5]\d)?\s*([ap])\.?\s?m\b/gi, (_, a: string, am = "", b: string, bm = "", half: string) => {
    const other = Number(a) % 12 > Number(b) % 12 && half.toLowerCase() === "p" ? "a" : half;
    return `${a}${am} ${other}m to ${b}${bm} ${half}m`;
  });
  const found = [...span.matchAll(CLOCK)].map(clock);
  const [from, to] = found;
  if (!from || to === null || found.length > 2) return null;
  if (to === undefined) return { from, to: later(from, 60) };
  return to > from ? { from, to } : null;
}

/** What's left of words for when, without the time of day: "on Thursday from 2 to 3 pm" is "on Thursday". */
export const withoutClock = (words: string): string =>
  words
    .replace(/\s*,?\s*(?:\b(?:from|at|between|by)\s+)?\b\d{1,2}(?::[0-5]\d)?\s*(?:[ap]\.?\s?m\b\.?)?\s*(?:-|–|to|until|till|and)\s*\d{1,2}(?::[0-5]\d)?\s*[ap]\.?\s?m\b\.?/gi, " ")
    .replace(/\s*,?\s*(?:\b(?:at|from|by)\s+)?(?:\b\d{1,2}(?::[0-5]\d)?\s*[ap]\.?\s?m\b\.?|\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b(?:noon|midday)\b)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The day that words for when come to: the person's own counted from `now`, and a passage's (`inText`) only as it's
 * written there, since "within ten days" in a document starts from something it doesn't say. Null when they name none.
 */
export function workDay(when: { words: string; inText: string | null } | null, now: Date, timeZone: string): string | null {
  if (!when) return null;
  const words = withoutClock(when.words);
  const written = dayNamed(words, when.inText ?? words);
  if (written || when.inText !== null) return written;
  if (/\byesterday\b/i.test(words)) return addDays(zonedParts(now, timeZone).date, -1);
  return daySaid(words, now.toISOString(), timeZone);
}

const IN_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const FIGURE = "(\\d{1,4}(?:\\.\\d{1,2})?|\\.\\d{1,2})\\s*-?\\s*";
const WORD = `(${Object.keys(IN_WORDS).join("|")})[\\s-]+`;
const HOURS = new RegExp(`(?<![\\w.$])(?:${FIGURE}(?:hours?|hrs?|h)|${WORD}(?:hours?|hrs?)|(half)\\s+an?\\s+hour)(?![a-z])(\\s+and\\s+a\\s+half)?`, "i");
const MINUTES = new RegExp(`(?<![\\w.$])(?:${FIGURE}(?:minutes?|mins?|m)|${WORD}(?:minutes?|mins?))(?![a-z])`, "i");
const count = (figure?: string, word?: string) => (figure ? Number(figure) : IN_WORDS[word!.toLowerCase()]!);

/** The minutes that words give: "1.2 hours", "an hour and a half", "1h 30m", "45 minutes". Null when they give none, or more than a day. */
export function minutesSaid(words: string): number | null {
  const hours = HOURS.exec(words);
  const left = hours ? `${words.slice(0, hours.index)} ${words.slice(hours.index + hours[0].length)}` : words;
  const minutes = MINUTES.exec(left);
  // Two stretches of time are two entries, or a question of which.
  if ((!hours && !minutes) || HOURS.test(left)) return null;
  const total = Math.round((hours ? (hours[3] ? 0.5 : count(hours[1], hours[2]) + (hours[4] ? 0.5 : 0)) * 60 : 0) + (minutes ? count(minutes[1], minutes[2]) : 0));
  return total > 0 && total <= 24 * 60 ? total : null;
}

const SMALL_WORDS = new Set(["the", "and", "for", "our", "their", "with", "this", "that"]);
const telling = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !SMALL_WORDS.has(w)));
/** Whether two titles are of one thing: every telling word of the shorter is in the other. */
export function sameWork(a: string, b: string): boolean {
  const [short, long] = [telling(a), telling(b)].toSorted((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  return short.size > 0 && [...short].every((w) => long.has(w));
}
