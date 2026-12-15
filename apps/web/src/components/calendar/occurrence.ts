import { calendarHref, type CalendarView } from "@spector/core";

/*
 * An event on the week as one block: a repeating event's occurrences share their series' id, so each is told apart
 * by its key, the occurrence's original start (M2, Slice 4b).
 */

/** A block's own key: the id, and the occurrence's key for one of a series. */
export function eventKey(e: { id: string; occurrence: string | null }): string {
  return e.occurrence ? `${e.id}@${e.occurrence}` : e.id;
}

/** The editor's address for an event: an occurrence of a series is named by its key; a changed one has its own id. */
export function editHref(e: { id: string; seriesId: string | null; occurrence: string | null }): string {
  return e.seriesId === e.id && e.occurrence ? `/calendar/event/${e.id}?at=${encodeURIComponent(e.occurrence)}` : `/calendar/event/${e.id}`;
}

/**
 * The calendar on an event's day with its card open, as a deadline's reminder links it: on the view the calendar opens
 * on (`home`), where every event has a block of its own.
 */
export function cardHref(
  e: { id: string; seriesId: string | null; occurrence: string | null },
  date: string,
  { today, home }: { today: string; home: CalendarView },
): string {
  const href = calendarHref({ view: home, date }, { today, home });
  const at = e.seriesId === e.id && e.occurrence ? `&at=${encodeURIComponent(e.occurrence)}` : "";
  return `${href}${href.includes("?") ? "&" : "?"}event=${e.id}${at}`;
}

/** An event's block on the calendar, when it's drawn. */
export function blockOf(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-calendar-view] [data-event-key="${CSS.escape(key)}"]`);
}

/**
 * Where the keyboard goes when an event's block leaves the calendar: the next block that stays (another occurrence of
 * its series included), the one before, or the calendar itself. `from` is the block it left, when it's known.
 */
export function blockAfter(key: string, stays: (key: string) => boolean, from: HTMLElement | null = blockOf(key)): HTMLElement | null {
  const blocks = [...document.querySelectorAll<HTMLElement>("[data-calendar-view] [data-event-key]")];
  const at = from ? blocks.indexOf(from) : -1;
  const staying = (list: HTMLElement[]) => list.find((b) => stays(b.dataset.eventKey!));
  return staying(blocks.slice(at + 1)) ?? staying(blocks.slice(0, Math.max(at, 0)).reverse()) ?? document.querySelector<HTMLElement>("[data-view-body]");
}
