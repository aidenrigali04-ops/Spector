import type { ChangeProposal } from "@spector/core";

/** The words of a change card (chat actions, slice 2). Browser-safe. */
export const CHANGES_HEADING = "Confirm this change";
export const CHANGE_NOTE = "Nothing changes until you confirm.";
export const CONFIRM_CHANGE_COPY = "Confirm";
export const DISMISS_CHANGE_COPY = "Dismiss";
export const UNDO_CHANGE_COPY = "Undo";
export const CHANGE_DONE_COPY = "Moved.";
export const CHANGE_UNDONE_COPY = "Moved back.";
export const CHANGE_FAILED_COPY = "Couldn't move the event. Try again.";

const DAY: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** "Tue, Dec 29, 2026, 2:00 PM to 2:30 PM EST", on the reader's clock (or `timeZone`), naming the zone. */
export function spanLine(span: { startsAt: string; endsAt: string }, timeZone?: string): string {
  const zone = timeZone ? { timeZone } : {};
  const start = new Date(span.startsAt);
  const end = new Date(span.endsAt);
  const day = new Intl.DateTimeFormat("en-US", { ...DAY, ...zone });
  const sameDay = day.format(start) === day.format(end);
  const from = new Intl.DateTimeFormat("en-US", { ...DAY, ...TIME, ...zone }).format(start);
  const to = new Intl.DateTimeFormat("en-US", { ...(sameDay ? {} : DAY), ...TIME, ...zone, timeZoneName: "short" }).format(end);
  return `${from} to ${to}`;
}

/** What a card says it will do: "Move Call with Tim Reyes". */
export const changeTitle = (p: ChangeProposal): string => `Move ${p.title.trim() || "this event"}`;
