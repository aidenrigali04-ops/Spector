import type { DateDoubt } from "./document-dates";

/*
 * What the dates in a document do to a matter's calendar (Calendar's AI, part 2). Code finds the dates
 * (document-dates.ts) and Spector says what each is for. Here they're sorted for the person who picks among them:
 * nothing goes into an amended order until they do, and nothing moves until the order is approved.
 */

/** What a date is for. "none": it sets nothing that's still to come, such as a day the document only mentions. */
export type DateUse = "deadline" | "event" | "none";

export interface OrderDate {
  pageNo: number;
  /** The date as the page has it. */
  written: string;
  /** yyyy-mm-dd, or null when no day can be told. */
  date: string | null;
  doubt: DateDoubt | null;
  /** The sentence it's in, as the page has it. */
  sentence: string;
  /** Null when nobody said, or what was said didn't hold up. */
  use: DateUse | null;
  /** What's due or held that day, or empty for the person to name. */
  title: string;
  /** What's on the matter's calendar already that this date is the day of. */
  moves: string | null;
}

/** What POST /api/calendar/order-dates gives back. */
export interface OrderDatesRead {
  dates: OrderDate[];
  /** Dates past the most that are listed. */
  more: number;
  /** Pages with words that were read badly, or couldn't be, where a date may be missed. */
  poor: number[];
  /** The last page read, when the document goes on after it. */
  upTo: number | null;
  /** Why the dates aren't sorted, when Spector couldn't be asked: they're listed all the same. */
  unsorted: string | null;
}

/** Where a change's date came from, as it's kept with it. */
export interface DateSource {
  file: string;
  page: number;
  sentence: string;
}

/** The parts of the list: what moves, new deadlines, what's held on a day and isn't on the calendar, and the rest. */
export type DatePart = "moves" | "adds" | "events" | "rest";

export interface SortedDate extends OrderDate {
  /** Its place in the list it came in. */
  at: number;
  part: DatePart;
  /** It's on the calendar for that day already. */
  there: boolean;
  /** It can go in as it is: a day that's certain and still to come, a name, and no other date for the same event. */
  sure: boolean;
}

export const DATE_DOUBTS: Readonly<Record<DateDoubt, string>> = {
  no_year: "The document gives no year. Check it.",
  no_day: "The document gives no day.",
  no_such_day: "There's no such day.",
  other_weekday: "That date is another day of the week. Check it.",
};

export function sortDates(dates: readonly OrderDate[], movable: readonly { id: string; day: string }[], today: string): SortedDate[] {
  const days = new Map(movable.map((m) => [m.id, m.day]));
  const moving = (d: OrderDate) => (d.use !== null && d.use !== "none" && d.moves !== null && days.has(d.moves) ? d.moves : null);
  /** The other days given for an event. The same day said twice is one. */
  const claims = new Map<string, Set<string | null>>();
  for (const d of dates) {
    const event = moving(d);
    if (event) claims.set(event, (claims.get(event) ?? new Set()).add(d.date));
  }
  const said = new Set<string>();
  return dates.map((d, at) => {
    const event = moving(d);
    const part: DatePart = event ? "moves" : d.use === "deadline" ? "adds" : d.use === "event" ? "events" : "rest";
    const there = event !== null && d.date === days.get(event);
    const key = event ? `${event} ${d.date}` : `${d.title.toLowerCase()} ${d.date}`;
    const again = said.has(key);
    if (part === "moves" || part === "adds") said.add(key);
    const sure = !there && !again && d.date !== null && d.date >= today && d.doubt === null && (part === "moves" ? claims.get(event!)!.size === 1 : part === "adds" && d.title !== "");
    return { ...d, moves: event, at, part, there, sure };
  });
}
