/*
 * Searching the calendar (M2, Slice 5b): what's asked for, as the search page sends it, and which of a repeating
 * event's times a result shows. The page posts its search, so a client's name stays out of addresses and logs.
 */
import { normalizeSearch } from "../crm/index-query";
import { fold } from "../crm/search";
import { zonedTime } from "../crm/time";
import { isCalendarId, type CalendarId } from "./calendars";
import { EVENT_KINDS, type EventKind } from "./event-input";
import { isCalendarDate } from "./query";
import { lastOccurrenceDay, MAX_REPEAT_INTERVAL, occurrences, type Occurrence, type Series } from "./recurrence";
import { addDays } from "./week";

export interface EventSearch {
  q: string;
  /** Whose: yours, a colleague's or a matter's. Null for anyone's. */
  calendar: CalendarId | null;
  kind: EventKind | null;
  /** The first and last day, both included (YYYY-MM-DD). */
  from: string | null;
  to: string | null;
}

export const NO_SEARCH: EventSearch = { q: "", calendar: null, kind: null, from: null, to: null };

const MAX_WORDS = 8;

/** A search as it was sent. Anything that can't be read is left out; dates the wrong way round are turned. */
export function parseEventSearch(body: unknown): EventSearch {
  if (typeof body !== "object" || body === null) return NO_SEARCH;
  const b = body as Record<string, unknown>;
  const day = (value: unknown) => (isCalendarDate(value) ? value : null);
  const [from, to] = [day(b.from), day(b.to)];
  const turned = from !== null && to !== null && from > to;
  return {
    q: typeof b.q === "string" ? normalizeSearch(b.q) : "",
    // Deadlines are a kind, and tasks aren't events.
    calendar: isCalendarId(b.calendar) && b.calendar !== "deadlines" && b.calendar !== "tasks" ? b.calendar : null,
    kind: (EVENT_KINDS as readonly unknown[]).includes(b.kind) ? (b.kind as EventKind) : null,
    from: turned ? to : from,
    to: turned ? from : to,
  };
}

/** Whether there's anything to look for: words, or any one filter. */
export function isSearching(s: EventSearch): boolean {
  return searchWords(s.q).length > 0 || s.calendar !== null || s.kind !== null || s.from !== null || s.to !== null;
}

/** Around a word, not in it: "Reyes, Sam" is two names, and "2214(b)" still finds itself. */
const AROUND = /^[\s.,;:!?"'“”‘’()[\]–—-]+|[\s.,;:!?"'“”‘’()[\]–—-]+$/g;

/** The words to find, each on its own, without case, accents or the punctuation around it: at most eight. */
export function searchWords(q: string): string[] {
  const words = fold(q)
    .split(/\s+/)
    .map((w) => w.replace(AROUND, ""));
  return [...new Set(words.filter(Boolean))].slice(0, MAX_WORDS);
}

const DAY = 86_400_000;
/**
 * How far to look at a time, in days. Near first: a series has at most 1,000 times read at once. The last reaches
 * past the longest gap a series can have (every 99 years, with their leap days), so the next time is always found.
 */
const REACH = [60, 400, 3000, (MAX_REPEAT_INTERVAL + 1) * 366];

/**
 * The one of a series' times a result shows: the first that isn't over, else the last there was, between two
 * instants when they're given. `skip` holds the keys of those changed or deleted on their own.
 */
export function nearestOccurrence(
  s: Series,
  { from, to, now, timeZone }: { from: string | null; to: string | null; now: string; timeZone: string },
  skip?: ReadonlySet<string>,
): Occurrence | null {
  const at = (ms: number) => new Date(ms).toISOString();
  const between = (a: number, b: number) => (a < b ? occurrences(s, { from: at(a), to: at(b), timeZone }, skip) : []);
  const today = Date.parse(now);
  const first = from ? Date.parse(from) : -Infinity;
  const last = to ? Date.parse(to) : Infinity;

  const start = Math.max(today, first);
  for (const days of REACH) {
    const [next] = between(start, Math.min(start + days * DAY, last));
    if (next) return next;
  }

  // Back from the end of the dates, of the series, or now, whichever is first.
  const over = lastOccurrenceDay(s);
  const end = Math.min(today, last, over ? Date.parse(zonedTime(addDays(over, 2), "00:00", timeZone)) : Infinity);
  for (const days of REACH) {
    const before = between(Math.max(end - days * DAY, first), end).at(-1);
    if (before) return before;
  }
  return null;
}
