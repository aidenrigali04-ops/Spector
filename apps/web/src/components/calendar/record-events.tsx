"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui";
import type { RecordEvents } from "@/server/calendar/search";
import { EventRow, EventRows, eventId } from "./event-rows";

/*
 * A client's or a matter's events on its record (M2, Slice 5d's records part): the next few under Upcoming, beside the
 * open tasks, and every one on the Events tab, what's coming up and then what's past, in Calendar's own rows. Each
 * opens its card on the calendar. Who may read which event is the database's call, as on the calendar.
 */

/** How many of the next events the Overview lists. */
export const UPCOMING_SHOWN = 5;

const COULD_NOT = "Couldn’t load this record’s events. Reload the page to try again.";

/** The Overview's next events, under its open tasks, and the way to the rest on the Events tab. */
export function UpcomingEvents({ events, own, onAll }: { events: RecordEvents | null; own: string; onAll: () => void }) {
  if (events === null) return <p className="mt-3 text-sm text-muted">{COULD_NOT}</p>;
  const next = events.upcoming.slice(0, UPCOMING_SHOWN);
  const rest = events.upcoming.length - next.length;
  if (next.length === 0) return null;
  return (
    <div className="mt-3" data-upcoming-events>
      <h3 className="mb-1.5 text-xs font-medium text-muted">On the calendar</h3>
      <ul className="divide-y divide-line rounded-md border border-line">
        {next.map((event) => (
          <li key={eventId(event)}>
            <EventRow event={event} {...shownOf(events)} own={own} dense />
          </li>
        ))}
      </ul>
      {rest > 0 || events.more.upcoming ? (
        <Button variant="ghost" size="sm" className="mt-1.5" onClick={onAll}>
          All events
        </Button>
      ) : null}
    </div>
  );
}

/** The Events tab: every event on the record, upcoming then past; on a matter, a way to add one. */
export function RecordEventList({ events, own, empty, addHref }: { events: RecordEvents | null; own: string; empty: string; addHref?: string }) {
  if (events === null) return <p className="rounded-md border border-dashed border-line px-4 py-5 text-center text-sm text-muted">{COULD_NOT}</p>;
  const add = addHref ? (
    <Button asChild variant="secondary" size="sm">
      <Link href={addHref} prefetch={false}>
        <Plus aria-hidden />
        Add event
      </Link>
    </Button>
  ) : null;
  if (events.upcoming.length === 0 && events.past.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-md border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
        <p>{empty}</p>
        {add}
      </div>
    );
  }
  const shown = { ...shownOf(events), own, dense: true };
  return (
    <div data-record-events>
      {add ? <div className="flex justify-end">{add}</div> : null}
      <EventRows title="Coming up" events={events.upcoming} more={events.more.upcoming && NEXT} {...shown} />
      <EventRows title="Past" events={events.past} more={events.more.past && LATEST} {...shown} />
    </div>
  );
}

const NEXT = (shown: number) => `Showing the next ${shown}. Search the calendar for the rest.`;
const LATEST = (shown: number) => `Showing the latest ${shown}. Search the calendar for the rest.`;

/**
 * A row opens the card on the view the calendar opens on, which its link leaves unnamed: a phone's Schedule, else the
 * week, each with every event's block to open the card beside.
 */
const shownOf = (e: RecordEvents) => ({ today: e.today, timeZone: e.timeZone, home: "week" as const, viewerId: e.viewerId, clock: e.clock });
