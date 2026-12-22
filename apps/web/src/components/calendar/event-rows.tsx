"use client";

import { addDays, REVIEW_LABEL, shortDay, timeRange, zonedParts, type CalendarView, type Clock } from "@spector/core";
import { Check, Lock, Repeat } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type { FoundEvent } from "@/server/calendar/search";
import { KIND } from "./kinds";
import { cardHref } from "./occurrence";
import { useCalendarPrefs } from "./prefs";

/*
 * Calendar's list rows, one event each, its day, time, kind and title, with whose it is and where. Search lists what it
 * found with them, and a client's or a matter's record its events (M2, Slice 5d). Each opens the event's card on the
 * calendar, on its day.
 */

export interface Shown {
  /** The person's today, which decides whether a row's year shows. */
  today: string;
  timeZone: string;
  /** The view the calendar opens on, which has every event's block to open its card beside. */
  home: CalendarView;
  viewerId: string;
  /** The clock times are on; the calendar's own preference when not given. */
  clock?: Clock;
  onOpen?: (id: string) => void;
  /** The record the rows are on, whose name they leave out (a matter's on its own record). */
  own?: string;
  /** The time under the day, for a narrow column such as a record's. */
  dense?: boolean;
}

/** A titled list of rows; nothing when it's empty. `more` says what to write under a list cut short. */
export function EventRows({ title, events, more, ...shown }: Shown & { title: string; events: FoundEvent[]; more: false | ((shown: number) => string) }) {
  if (events.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="px-2 pt-5 pb-1.5 text-sm font-semibold text-ink">{title}</h2>
      <ul>
        {events.map((event) => (
          <li key={eventId(event)} className="border-b border-line last:border-b-0">
            <EventRow event={event} {...shown} />
          </li>
        ))}
      </ul>
      {more ? <p className="px-2 pt-2 text-sm text-muted">{more(events.length)}</p> : null}
    </section>
  );
}

/** A row's key: a repeating event's occurrence by its series and its time. */
export const eventId = (e: FoundEvent) => (e.occurrence ? `${e.seriesId ?? e.id}@${e.occurrence}` : e.id);

const MONTH_DAY = (day: string) => shortDay(day).split(", ")[1]!;

/** The day it's on in the person's zone, the year when it isn't this one, and the time. */
function whenOf(e: FoundEvent, timeZone: string, today: string, clock: Clock): { date: string; day: string; time: string } {
  const date = e.allDay ? e.startDate! : zonedParts(new Date(e.startsAt!), timeZone).date;
  const year = date.slice(0, 4) === today.slice(0, 4) ? "" : `, ${date.slice(0, 4)}`;
  // An event ending at midnight ends on its own day, and one that only runs past midnight is that night's.
  const long = !e.allDay && Date.parse(e.endsAt!) - Date.parse(e.startsAt!) >= 86_400_000;
  const last = e.allDay ? addDays(e.endDate!, -1) : long ? zonedParts(new Date(Date.parse(e.endsAt!) - 1), timeZone).date : date;
  const time = e.allDay ? "All day" : timeRange(e.startsAt!, e.endsAt!, timeZone, clock);
  if (last > date) {
    const end = last.slice(0, 7) === date.slice(0, 7) ? String(Number(last.slice(8))) : MONTH_DAY(last);
    return { date, day: `${MONTH_DAY(date)} – ${end}${year}`, time };
  }
  return { date, day: `${shortDay(date)}${year}`, time };
}

export function EventRow({ event, today, timeZone, home, viewerId, clock, onOpen, own, dense = false }: Shown & { event: FoundEvent }) {
  const prefs = useCalendarPrefs();
  const { date, day, time } = whenOf(event, timeZone, today, clock ?? prefs.clock);
  const Icon = event.done ? Check : KIND[event.kind].icon;
  const on = event.matter ?? event.client;
  const about = [
    on?.id === own ? null : on?.name,
    event.location,
    event.organizer.id === viewerId ? null : event.organizer.name,
  ].filter(Boolean);
  return (
    <Link
      href={cardHref(event, date, { home })}
      prefetch={false}
      data-result={event.id}
      onClick={() => onOpen?.(event.id)}
      className={cn(
        "grid items-baseline gap-x-3 rounded-sm px-2 py-2.5 text-sm outline-none transition-colors duration-[var(--dur-fast)] hover:bg-surface focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-cta",
        dense ? "grid-cols-[7.5rem_1rem_minmax(0,1fr)]" : "grid-cols-[1rem_minmax(0,1fr)] md:grid-cols-[8.5rem_8.5rem_1rem_minmax(0,1fr)]",
      )}
    >
      {dense ? (
        <span className="text-ink tabular-nums">
          {day}
          <span className="block text-xs text-ink-2">{time}</span>
        </span>
      ) : (
        <>
          <span className="text-ink tabular-nums max-md:col-start-2 max-md:text-xs">
            {day}
            <span className="text-ink-2 md:hidden">, {time}</span>
          </span>
          <span className="text-ink-2 tabular-nums max-md:hidden">{time}</span>
        </>
      )}
      <Icon aria-hidden className={cn("size-4 self-start text-icon", dense ? "mt-0.5" : "col-start-1 max-md:row-start-2 md:col-start-3 md:mt-0.5")} />
      <span className={cn("min-w-0", !dense && "max-md:row-start-2")}>
        <span className="sr-only">{KIND[event.kind].label}: </span>
        <span className={cn("font-medium text-ink", event.done && "text-ink-2 line-through")}>{event.title}</span>
        {event.done ? <span className="ml-2 text-xs font-medium text-ok">Done</span> : null}
        {event.review ? (
          <span data-review-label className={cn("ml-2 text-xs font-medium", event.review === "disagree" ? "text-danger" : "text-warn")}>
            {REVIEW_LABEL[event.review]}
          </span>
        ) : null}
        {event.private ? (
          <>
            <Lock aria-hidden className="ml-1.5 inline size-3 text-muted" />
            <span className="sr-only">, private</span>
          </>
        ) : null}
        {about.length ? <span className="block truncate text-xs text-muted">{about.join(", ")}</span> : null}
        {event.repeats ? (
          <span className="flex items-center gap-1 text-xs text-muted">
            <Repeat aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{event.repeats}</span>
          </span>
        ) : null}
      </span>
    </Link>
  );
}
