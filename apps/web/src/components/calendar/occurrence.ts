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
