"use client";

import { addDays, clockLabel, longDay, offHours, slotLabel, spanOnDay, suggestSlots, timedAt } from "@spector/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { findTime, type FindTimePerson } from "@/app/(paper)/(app)/calendar/actions";
import { Button, IconButton, Spinner } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Named } from "@/server/calendar/week";
import { useCalendarPrefs } from "./prefs";

/*
 * Find a time (M2, Slice 4a), the editor's second tab, as Google Calendar's: one day at a time, a column for you and
 * one for each guest, with when each is busy (never what), the hours outside their working hours shaded, and the
 * event's slot outlined. Above, up to three times everyone can make. Choosing one, or clicking a time in the columns,
 * moves the event there.
 */

/** An hour's height in the columns, in pixels. */
export const FIND_HOUR = 40;
const DAY_MINUTES = 24 * 60;
const px = (minutes: number) => (minutes / 60) * FIND_HOUR;
const UNREAD = "Couldn't read everyone's calendars. Try again.";

export function FindATime({
  day,
  timeZone,
  organizerId,
  guests,
  eventId,
  slot,
  length,
  onPick,
  now,
}: {
  /** The event's day: where it opens. */
  day: string;
  /** The firm's clock, the week's. */
  timeZone: string;
  organizerId: string;
  guests: Named[];
  /** A saved event isn't busy time against itself. */
  eventId: string | null;
  /** Where the event is now, outlined on its day; null for an all-day event. */
  slot: { startsAt: string; endsAt: string } | null;
  /** The event's length in minutes: the suggestions are as long. */
  length: number;
  onPick: (startsAt: string) => void;
  /** No suggestion starts before it. */
  now?: string;
}) {
  const { clock } = useCalendarPrefs();
  const [shown, setShown] = useState(day);
  const [attempt, setAttempt] = useState(0);
  const [after] = useState(() => now ?? new Date().toISOString());
  const ids = [organizerId, ...guests.map((g) => g.id)].join(",");
  const key = `${shown}|${ids}|${attempt}`;
  // Each answer is kept with the day and people it answers, so a slow one never lands on another day.
  const [read, setRead] = useState<{ key: string; people: FindTimePerson[] } | { key: string; message: string } | null>(null);
  const current = read?.key === key ? read : null;
  const scroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);

  useEffect(() => {
    let live = true;
    const members = ids.split(",");
    (eventId ? findTime(shown, members, eventId) : findTime(shown, members))
      .then((r) => {
        if (live) setRead(r.ok ? { key, people: r.people } : { key, message: r.message });
      })
      .catch(() => {
        if (live) setRead({ key, message: UNREAD });
      });
    return () => {
      live = false;
    };
  }, [key, shown, ids, eventId]);

  const people = current && "people" in current ? current.people : null;
  // The working day in view the first time the columns draw.
  useLayoutEffect(() => {
    if (!people || scrolled.current || !scroller.current) return;
    scrolled.current = true;
    scroller.current.scrollTop = 8 * FIND_HOUR - 4;
  }, [people]);

  const suggestions = people ? suggestSlots({ day: shown, timeZone, length, people, after }) : [];
  const outline = slot ? spanOnDay(slot.startsAt, slot.endsAt, shown, timeZone) : null;

  const pickAt = (e: React.MouseEvent<HTMLElement>) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const minute = Math.min(Math.max(Math.floor(((y / FIND_HOUR) * 60) / 15) * 15, 0), DAY_MINUTES - 15);
    onPick(timedAt(shown, minute, minute + length, timeZone).startsAt);
  };

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-1">
        <IconButton label="Previous day" size="sm" onClick={() => setShown((d) => addDays(d, -1))}>
          <ChevronLeft />
        </IconButton>
        <IconButton label="Next day" size="sm" onClick={() => setShown((d) => addDays(d, 1))}>
          <ChevronRight />
        </IconButton>
        <h2 className="ml-1 text-sm font-medium text-ink" aria-live="polite">
          {longDay(shown)}
        </h2>
        {current ? null : <Spinner aria-label="Reading everyone's calendars" className="ml-1 size-4 text-muted" />}
      </div>

      {current && "message" in current ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-danger">
          {current.message}
          <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : null}

      {people ? (
        suggestions.length ? (
          <div role="group" aria-label="Suggested times" className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <Button key={s.startsAt} variant="secondary" size="sm" onClick={() => onPick(s.startsAt)}>
                {slotLabel(s.startsAt, s.endsAt, timeZone, clock)}
              </Button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-ink-2">No time works for everyone on this day.</p>
        )
      ) : null}

      {people ? (
        <div ref={scroller} className="scroll-quiet max-h-[28rem] overflow-auto rounded-md border border-line">
          <div className="grid min-w-fit" style={{ gridTemplateColumns: `3.5rem repeat(${people.length}, minmax(8.5rem, 1fr))` }}>
            <div className="sticky top-0 z-10 border-b border-line bg-paper" />
            {people.map((p, i) => (
              <div key={p.id} className="sticky top-0 z-10 truncate border-b border-l border-line bg-paper px-2 py-2 text-sm font-medium text-ink">
                {i === 0 && p.id === organizerId ? "You" : p.name}
              </div>
            ))}
            <div className="relative" style={{ height: 24 * FIND_HOUR }} aria-hidden>
              {Array.from({ length: 23 }, (_, h) => (
                <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] whitespace-nowrap text-muted tabular-nums" style={{ top: (h + 1) * FIND_HOUR }}>
                  {clockLabel((h + 1) * 60, clock)}
                </span>
              ))}
            </div>
            {people.map((p, i) => (
              // A click picks the time under it; the suggestions and the When fields do the same from the keyboard.
              <div
                key={p.id}
                data-person-column
                role="group"
                aria-label={i === 0 && p.id === organizerId ? "You" : p.name}
                onClick={pickAt}
                className="relative cursor-pointer border-l border-line bg-[linear-gradient(to_bottom,var(--line)_1px,transparent_1px)] hover:bg-surface/30"
                style={{ height: 24 * FIND_HOUR, backgroundSize: `100% ${FIND_HOUR}px` }}
              >
                {offHours(p.hours, shown, timeZone).map((off) => (
                  <div key={off.start} data-off-hours aria-hidden className="pointer-events-none absolute inset-x-0 bg-surface/70" style={{ top: px(off.start), height: px(off.end - off.start) }} />
                ))}
                {p.busy.map((b) => {
                  const at = spanOnDay(b.from, b.to, shown, timeZone);
                  return at ? (
                    <div
                      key={`${b.from}|${b.to}`}
                      data-busy
                      className={cn(
                        "pointer-events-none absolute inset-x-1 overflow-hidden rounded-sm border px-1.5 py-0.5 text-xs leading-tight font-medium",
                        b.away ? "border-dashed border-line-strong bg-paper text-ink-2" : "border-line bg-surface-strong text-ink-2",
                      )}
                      style={{ top: px(at.start), height: Math.max(px(at.end - at.start) - 1, 12) }}
                    >
                      {b.away ? "Out of office" : "Busy"}
                    </div>
                  ) : null;
                })}
                {outline ? (
                  <div
                    data-event-slot
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0.5 z-[1] rounded-sm border-2 border-cta bg-cta/10"
                    style={{ top: px(outline.start), height: px(outline.end - outline.start) }}
                  />
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
