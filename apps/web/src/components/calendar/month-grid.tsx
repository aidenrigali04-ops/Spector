"use client";

import { longDay, moveTimed, packAllDay, wallMinutes, zonedParts } from "@spector/core";
import { Flag } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Popover } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { WeekEvent } from "@/server/calendar/week";
import { ItemChip, type ItemActions } from "./chips";
import { dayEntries, entriesOn, nextDay, openDeadline, type DayEntry, type WeekItems } from "./entries";
import { calendarColor } from "./kinds";
import type { Draft } from "./quick-create";

/*
 * A month as Google Calendar draws it (M2, Slice 5a): the weeks it needs, all-day events as bars across their days,
 * timed ones by when they start, and what doesn't fit behind "N more", which lists the day. Your own timed events
 * drag to another day and keep their hour.
 */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A chip's row with the gap under it, and what a week needs above and below its chips, in pixels. */
const ROW = 24;
const AROUND = 34;
/** Until the weeks are measured, and the fewest a short window shows; past that the month scrolls. */
const ROWS = 3;
const MIN_ROWS = 2;
/** How far a pointer goes before a press on an event is a drag. */
const DRAG_PX = 4;

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** A drag on one of your events, and the day it lands on if dropped now. */
interface Held {
  event: WeekEvent;
  x0: number;
  y0: number;
  /** The day it's on. */
  day: string;
  to: string;
  /** Past a few pixels it's a drag, not a click. */
  moved: boolean;
}

export function MonthGrid({
  days,
  date,
  today,
  timeZone,
  items,
  draft = null,
  draftRef,
  onCreate,
  canMove,
  onMove,
  onPickDay,
  onOpenEvent,
  ...on
}: ItemActions & {
  /** The month's whole weeks. */
  days: string[];
  /** A day in the month: days of other months are quieter. */
  date: string;
  today: string;
  timeZone: string;
  /** Null while the month's events load: the frame draws without them. */
  items: WeekItems | null;
  /** The event being made, drawn on its day; quick create opens beside it. */
  draft?: Draft | null;
  draftRef?: Ref<HTMLDivElement>;
  /** A click on an empty part of a day. Off when absent. */
  onCreate?: (draft: Draft) => void;
  canMove?: (event: WeekEvent) => boolean;
  onMove?: (event: WeekEvent, to: { startsAt: string; endsAt: string }) => void;
  /** A day's number, which opens the day. */
  onPickDay?: (day: string) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const weeks = Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7));
  const rows = useRows(body, weeks.length);
  const [held, setHeld] = useState<Held | null>(null);
  // A drag just ended on an event: the click it makes isn't a click on the event. That click comes at once, so the
  // flag lasts only until the next task.
  const dragged = useRef(false);
  const justDragged = () => {
    dragged.current = true;
    setTimeout(() => (dragged.current = false), 0);
  };

  const dayAt = (x: number, y: number): string | null => {
    for (const cell of body.current?.querySelectorAll<HTMLElement>("[data-month-day]") ?? []) {
      const r = cell.getBoundingClientRect();
      if (r.width && x >= r.left && x < r.right && y >= r.top && y < r.bottom) return cell.dataset.monthDay!;
    }
    return null;
  };

  // A drag follows the pointer anywhere on the page until it's dropped or Esc; off the month it shows on its last day.
  useEffect(() => {
    if (!held) return;
    const onPointer = (e: PointerEvent | MouseEvent) => {
      // The button went up where the page didn't see it: the drag is over, and nothing moves.
      if (e.buttons === 0) return setHeld(null);
      if (!held.moved && Math.abs(e.clientX - held.x0) < DRAG_PX && Math.abs(e.clientY - held.y0) < DRAG_PX) return;
      const to = dayAt(e.clientX, e.clientY) ?? held.to;
      if (!held.moved || to !== held.to) setHeld({ ...held, moved: true, to });
    };
    // The drop is worked out from where the button went up: a fast drop has no move seen over its last day. Off the
    // month, nothing moves.
    const onUp = (e: PointerEvent | MouseEvent) => {
      setHeld(null);
      if (!held.moved && Math.abs(e.clientX - held.x0) < DRAG_PX && Math.abs(e.clientY - held.y0) < DRAG_PX) return;
      justDragged();
      const to = dayAt(e.clientX, e.clientY);
      if (!to || to === held.day) return;
      const { startsAt, endsAt } = held.event;
      onMove?.(held.event, moveTimed({ startsAt: startsAt!, endsAt: endsAt! }, { date: to, start: wallMinutes(new Date(startsAt!), timeZone) }, timeZone));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (held.moved) justDragged();
      setHeld(null);
    };
    const onCancel = () => setHeld(null);
    window.addEventListener("pointermove", onPointer);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onCancel);
    window.addEventListener("contextmenu", onCancel);
    return () => {
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("contextmenu", onCancel);
    };
  });

  /** Your own event on a single day drags, by mouse or pen; a touch scrolls. */
  const movable = (entry: DayEntry) => entry.type === "event" && entry.timed !== null && Boolean(onMove && canMove?.(entry.event)) && entry.endDate === nextDay(entry.startDate);
  const grab = (event: WeekEvent, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || e.ctrlKey || e.pointerType === "touch") return;
    const day = zonedParts(new Date(event.startsAt!), timeZone).date;
    setHeld({ event, x0: e.clientX, y0: e.clientY, day, to: day, moved: false });
  };

  // A call over midnight is on the evening it starts, as Google draws it; one of a day or more spans its days.
  const entries = (items ? dayEntries(items, timeZone) : []).map((e) =>
    e.timed && Date.parse(e.timed.endsAt) - Date.parse(e.timed.startsAt) < 86_400_000 ? { ...e, endDate: nextDay(e.startDate) } : e,
  );
  const byId = new Map(entries.map((e) => [e.id, e]));
  const month = date.slice(0, 7);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-calendar-view data-month-grid>
      <div className="grid shrink-0 grid-cols-7 overflow-y-hidden border-b border-line [scrollbar-gutter:stable]" aria-hidden>
        {weeks[0]!.map((day) => (
          <span key={day} className="py-1.5 text-center text-[11px] font-medium text-muted">
            {WEEKDAYS[weekday(day)]!.slice(0, 3)}
          </span>
        ))}
      </div>
      <div
        ref={body}
        data-view-body
        // Where the keyboard lands when the event it was on is deleted and none is left to go to.
        role="group"
        aria-label="Month"
        tabIndex={-1}
        onPointerDownCapture={() => (dragged.current = false)}
        // On a narrow screen the last week ends above Create, which would cover its events.
        className={cn("scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto outline-none [scrollbar-gutter:stable] max-md:pb-20", held?.moved && "cursor-grabbing select-none")}
      >
        {weeks.map((week) => {
          const { placed, more } = packAllDay(entries, week, rows);
          const drawn = new Set(placed.map((p) => p.id));
          return (
            <div key={week[0]} className="relative flex flex-1 flex-col border-b border-line last:border-b-0" style={{ minHeight: AROUND + MIN_ROWS * ROW }}>
              {/* Behind the chips: each day, whose empty part starts an event. The c key does it by keyboard. */}
              <div className="absolute inset-0 grid grid-cols-7">
                {week.map((day) => {
                  const drawn = draft?.allDay && draft.day === day;
                  return (
                    <div
                      key={day}
                      data-month-day={day}
                      onClick={onCreate ? () => onCreate({ allDay: true, day }) : undefined}
                      className={cn("relative border-l border-line first:border-l-0", !day.startsWith(month) && "bg-surface/60", held?.moved && held.to === day && "bg-cta-soft")}
                    >
                      {drawn || (held?.moved && held.to === day) ? (
                        <div
                          ref={drawn ? draftRef : undefined}
                          data-draft={drawn || undefined}
                          data-moving={drawn ? undefined : true}
                          aria-hidden
                          style={drawn ? undefined : calendarColor(on.colorOf(held!.event.calendar))}
                          className={cn(
                            "pointer-events-none absolute inset-x-0.5 top-[30px] z-10 truncate rounded-sm px-1.5 text-xs leading-5 font-medium shadow-md",
                            drawn ? "bg-cta text-cta-fg" : "border-l-[3px] border-[var(--cal)] bg-[color-mix(in_srgb,var(--cal)_24%,var(--paper))] text-ink",
                          )}
                        >
                          {drawn ? "(No title)" : held!.event.title}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <div className="pointer-events-none relative grid grid-cols-7 pt-1">
                {week.map((day) => (
                  <MonthDay key={day} day={day} today={today} inMonth={day.startsWith(month)} onPick={onPickDay} />
                ))}
              </div>
              <div className="pointer-events-none relative grid auto-rows-[22px] grid-cols-7 gap-y-0.5 pt-0.5 [&>*]:pointer-events-auto">
                {placed.map((p) => {
                  const entry = byId.get(p.id)!;
                  return (
                    <ItemChip
                      key={entry.id}
                      entry={entry}
                      timeZone={timeZone}
                      {...on}
                      onOpenEvent={(event, from) => {
                        if (!dragged.current) onOpenEvent?.(event, from);
                        dragged.current = false;
                      }}
                      compact
                      movable={movable(entry)}
                      moving={Boolean(held?.moved && entry.type === "event" && entry.event === held.event)}
                      onGrab={grab}
                      style={{ gridColumn: `${p.start + 1} / span ${p.span}`, gridRow: p.row + 1 }}
                    />
                  );
                })}
                {week.map((day, d) =>
                  more[day] ? (
                    <More
                      key={`more:${day}`}
                      count={more[day]}
                      due={entriesOn(entries, day).filter((e) => e.type === "event" && openDeadline(e.event) && !drawn.has(e.id)).length}
                      day={day}
                      entries={entriesOn(entries, day)}
                      timeZone={timeZone}
                      {...on}
                      onOpenEvent={onOpenEvent}
                      style={{ gridColumn: d + 1, gridRow: rows }}
                    />
                  ) : null,
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A day's number, today's filled; the 1st carries its month's name. It opens the day. */
function MonthDay({ day, today, inMonth, onPick }: { day: string; today: string; inMonth: boolean; onPick?: (day: string) => void }) {
  const isToday = day === today;
  const number = Number(day.slice(8));
  const label = number === 1 ? `${MONTHS[Number(day.slice(5, 7)) - 1]} 1` : String(number);
  return (
    <button
      type="button"
      // The name carries what's shown: "Tuesday, Dec 1" on the 1st, "Tuesday, December 2" after it.
      aria-label={number === 1 ? `${longDay(day).split(",")[0]}, ${label}` : longDay(day)}
      data-day-number={day}
      aria-current={isToday ? "date" : undefined}
      onClick={() => onPick?.(day)}
      className={cn(
        "pointer-events-auto mx-auto grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-cta",
        isToday ? "bg-cta font-semibold text-cta-fg hover:brightness-110" : cn("hover:bg-surface-strong", inMonth ? "text-ink" : "text-muted"),
      )}
    >
      {label}
    </button>
  );
}

/** What a day has no room for: a line that lists the whole day. Opening one of its events closes the list. */
function More({
  count,
  due,
  day,
  entries,
  timeZone,
  style,
  onOpenEvent,
  ...on
}: ItemActions & {
  count: number;
  /** How many of those are deadlines not yet done: the line shows a flag for them. */
  due: number;
  day: string;
  entries: DayEntry[];
  timeZone: string;
  style: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const line = useRef<HTMLButtonElement>(null);
  // The card opens beside this line and takes the keyboard, so closing the list doesn't take it back.
  const opening = useRef(false);
  // When the line goes while it has the keyboard (an event behind it was deleted and the rest now fit), the keyboard
  // stays on the day: its number. The line is still on the page when this runs.
  useLayoutEffect(() => {
    const el = line.current;
    return () => {
      if (el && document.activeElement === el) document.querySelector<HTMLElement>(`[data-calendar-view] [data-day-number="${CSS.escape(day)}"]`)?.focus({ preventScroll: true });
    };
  }, [day]);
  const openEvent = (event: WeekEvent) => {
    opening.current = true;
    setOpen(false);
    onOpenEvent?.(event, line.current!);
  };
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={longDay(day)}
      className="w-60"
      onCloseAutoFocus={(e) => {
        if (opening.current) e.preventDefault();
        opening.current = false;
      }}
      trigger={
        <button
          ref={line}
          type="button"
          data-more={day}
          aria-label={`${count} more${due ? `, ${due} ${due === 1 ? "deadline" : "deadlines"}` : ""}, ${longDay(day)}`}
          style={style}
          className="mx-0.5 flex min-w-0 items-center gap-1 truncate rounded-sm px-1.5 text-left text-xs leading-5 font-medium text-ink-2 outline-none hover:bg-surface-strong focus-visible:ring-2 focus-visible:ring-cta"
        >
          {due ? <Flag aria-hidden className="size-3 shrink-0 text-danger" /> : null}
          {count} more
        </button>
      }
    >
      <p aria-hidden className="mb-2 text-center text-sm font-medium text-ink">
        {longDay(day)}
      </p>
      <div className="grid max-h-72 gap-1 overflow-y-auto">
        {entries.map((entry) => (
          <ItemChip key={entry.id} entry={entry} timeZone={timeZone} {...on} onOpenEvent={openEvent} />
        ))}
      </div>
    </Popover>
  );
}

/** How many chips each week has room for, as the window is now. */
function useRows(body: React.RefObject<HTMLDivElement | null>, weeks: number): number {
  const [rows, setRows] = useState(ROWS);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => {
      const height = el.clientHeight - (parseFloat(getComputedStyle(el).paddingBottom) || 0);
      if (height > 0) setRows(Math.max(MIN_ROWS, Math.floor((height / weeks - AROUND) / ROW)));
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [body, weeks]);
  return rows;
}
