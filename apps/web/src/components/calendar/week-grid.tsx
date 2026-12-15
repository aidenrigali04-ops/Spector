"use client";

import {
  clockLabel,
  DEFAULT_MINUTES,
  dragSpan,
  longDay,
  moveTimed,
  nowLine,
  offHours,
  packAllDay,
  placeTimed,
  resizeTimed,
  slotAt,
  SNAP,
  timedAt,
  timeRange,
  wallMinutes,
  zoneLabel,
  zonedParts,
  type AllDayItem,
  type CalendarColor,
  type CalendarId,
  type Placed,
  type WorkingHours,
} from "@spector/core";
import { Check, Lock } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Checkbox } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { BusyBlock, WeekEvent, WeekTask } from "@/server/calendar/week";
import { calendarColor, KIND } from "./kinds";
import { eventKey } from "./occurrence";
import type { Draft } from "./quick-create";

/*
 * The week as Google Calendar draws it, and Day, 3 days and 4 days, which are the same grid with fewer columns: the days across, an all-day row above the hours, and the hours down a
 * gutter in the firm's zone. Timed events sit by the firm's clock, side by side where they overlap; a shown
 * colleague's event you may not read is a striped Busy block. Opens scrolled to 8 AM; a line marks the time now.
 */

/** Pixels per hour. */
export const HOUR = 48;
const ALL_DAY_ROWS = 3;
/** The gutter, then a column for each day on screen (`--days`). */
const COLUMNS = "grid grid-cols-[3rem_repeat(var(--days),minmax(0,1fr))] md:grid-cols-[3.5rem_repeat(var(--days),minmax(0,1fr))]";
const SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A drag on one of your events: moving it by its body, or its end by the bottom edge. */
interface Gesture {
  kind: "move" | "resize";
  event: WeekEvent;
  x0: number;
  y0: number;
  /** Minutes from the event's start to the point that was grabbed. */
  grab: number;
  /** The event's day, start and length on the grid, in minutes. */
  day: string;
  start: number;
  length: number;
  /** Past a few pixels it's a drag, not a click. */
  moved: boolean;
  /** Where it lands if dropped now. */
  to: { day: string; start: number; end: number };
}

const DAY_MINUTES = 24 * 60;
/** How far a pointer goes before a press on an event is a drag. */
const DRAG_PX = 4;
const snapRound = (minutes: number) => Math.round(minutes / SNAP) * SNAP;

export interface WeekItems {
  events: WeekEvent[];
  busy: BusyBlock[];
  tasks: WeekTask[];
}

export function WeekGrid({
  days,
  today,
  timeZone,
  now,
  items,
  colorOf,
  taskColor,
  onToggleTask,
  onOpenEvent,
  onOpenBusy,
  draft = null,
  draftRef,
  onCreate,
  canMove,
  onMove,
  onEdit,
  onPickDay,
  hours = null,
}: {
  days: string[];
  today: string;
  timeZone: string;
  /** The time now, as the server read it; the line moves on with the browser's clock. */
  now: string | null;
  /** Null while the week's events load: the frame draws without them. */
  items: WeekItems | null;
  colorOf: (calendar: CalendarId) => CalendarColor;
  taskColor: CalendarColor;
  onToggleTask: (task: WeekTask, done: boolean) => void;
  onOpenEvent?: (event: WeekEvent, from: HTMLElement) => void;
  onOpenBusy?: (busy: BusyBlock, from: HTMLElement) => void;
  /** The event being made, drawn where it will go; quick create opens beside it. */
  draft?: Draft | null;
  draftRef?: Ref<HTMLDivElement>;
  /** A click or a drag on an empty slot, or a click in the all-day row, made a draft. Off when absent. */
  onCreate?: (draft: Draft) => void;
  /** Whether the person may drag an event: their own. */
  canMove?: (event: WeekEvent) => boolean;
  /** An event dropped somewhere new, or with a new end. */
  onMove?: (event: WeekEvent, to: { startsAt: string; endsAt: string }) => void;
  /** A double-click on an event: its editor. */
  onEdit?: (event: WeekEvent) => void;
  /** A day's number, which opens the day. */
  onPickDay?: (day: string) => void;
  /** The person's working hours: the time outside them is shaded, as Google Calendar's is. */
  hours?: WorkingHours | null;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const clock = useNow(now);
  const [expanded, setExpanded] = useState(false);
  // A drag on a day's empty slots: where it began and the slot under the pointer now.
  const [drag, setDrag] = useState<{ day: string; from: number; to: number; moved: boolean } | null>(null);

  const [gesture, setGesture] = useState<Gesture | null>(null);
  // A drag just ended on an event: the click it makes isn't a click on the event. That click comes at once, so the
  // flag lasts only until the next task, and a new press clears it.
  const dragged = useRef(false);
  const justDragged = () => {
    dragged.current = true;
    setTimeout(() => (dragged.current = false), 0);
  };

  /** The day column under a point across the page, or the given day's when the point is off the grid. */
  const columnAt = (x: number, fallback: string): { day: string; top: number } => {
    const cols = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-day]") ?? [])];
    for (const col of cols) {
      const r = col.getBoundingClientRect();
      if (r.width && x >= r.left && x < r.right) return { day: col.dataset.day!, top: r.top };
    }
    return { day: fallback, top: cols.find((c) => c.dataset.day === fallback)?.getBoundingClientRect().top ?? 0 };
  };
  const minutesAt = (y: number, top: number) => ((y - top) / HOUR) * 60;

  // An event's drag follows the pointer anywhere on the page, across days too, until it's dropped or Esc.
  useEffect(() => {
    if (!gesture) return;
    const onMovePointer = (e: PointerEvent | MouseEvent) => {
      // The button went up where the page didn't see it (a menu took it): the drag is over, and nothing moves.
      if (e.buttons === 0) {
        setGesture(null);
        return;
      }
      const dx = e.clientX - gesture.x0;
      const dy = e.clientY - gesture.y0;
      if (!gesture.moved && Math.abs(dx) < DRAG_PX && Math.abs(dy) < DRAG_PX) return;
      if (gesture.kind === "move") {
        const col = columnAt(e.clientX, gesture.to.day);
        const start = Math.min(Math.max(snapRound(minutesAt(e.clientY, col.top) - gesture.grab), 0), DAY_MINUTES - gesture.length);
        setGesture({ ...gesture, moved: true, to: { day: col.day, start, end: start + gesture.length } });
      } else {
        const col = columnAt(Number.NaN, gesture.day);
        const end = Math.min(Math.max(snapRound(minutesAt(e.clientY, col.top)), gesture.start + SNAP), DAY_MINUTES);
        setGesture({ ...gesture, moved: true, to: { day: gesture.day, start: gesture.start, end } });
      }
    };
    const onUp = () => {
      setGesture(null);
      if (!gesture.moved) return;
      justDragged();
      const { event, to } = gesture;
      const next =
        gesture.kind === "move"
          ? moveTimed({ startsAt: event.startsAt!, endsAt: event.endsAt! }, { date: to.day, start: to.start }, timeZone)
          : resizeTimed({ startsAt: event.startsAt!, endsAt: event.endsAt! }, to.end, timeZone);
      if (next.startsAt !== event.startsAt || next.endsAt !== event.endsAt) onMove?.(event, next);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (gesture.moved) justDragged();
      setGesture(null);
    };
    const onCancel = () => setGesture(null);
    window.addEventListener("pointermove", onMovePointer);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onCancel);
    window.addEventListener("contextmenu", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMovePointer);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("contextmenu", onCancel);
    };
  });

  /** A press on a mouse or pen that can drag: not a touch, which scrolls, and not a Ctrl-click, which opens a Mac's menu. */
  const drags = (e: React.PointerEvent<HTMLElement>) => e.button === 0 && !e.ctrlKey && e.pointerType !== "touch";

  const grab = (event: WeekEvent, e: React.PointerEvent<HTMLElement>) => {
    if (!onMove || !canMove?.(event) || !drags(e) || !event.startsAt || !event.endsAt) return;
    const at = new Date(event.startsAt);
    const day = zonedParts(at, timeZone).date;
    const start = wallMinutes(at, timeZone);
    const length = Math.round((Date.parse(event.endsAt) - at.getTime()) / 60_000);
    const kind = (e.target as HTMLElement).closest("[data-resize]") ? "resize" : "move";
    const pointed = minutesAt(e.clientY, columnAt(e.clientX, day).top);
    setGesture({ kind, event, x0: e.clientX, y0: e.clientY, grab: pointed - start, day, start, length, moved: false, to: { day, start, end: start + length } });
  };
  const moving = gesture?.moved ? gesture : null;

  // Esc drops a drag before it ends.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setDrag(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drag]);

  const slot = (e: React.PointerEvent<HTMLElement>) => slotAt(e.clientY - e.currentTarget.getBoundingClientRect().top, HOUR);
  // A mouse or pen drags out a span; a tap on a touch screen makes an hour there and leaves swipes to scroll the week.
  const startDrag = (day: string, e: React.PointerEvent<HTMLElement>) => {
    if (!onCreate || e.button !== 0 || e.ctrlKey || (e.target as HTMLElement).closest("button, a, input")) return;
    // A tap's own mousedown comes after quick create opens and would take focus from it, closing it; scrolling is
    // the browser's either way.
    if (e.pointerType === "touch") e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const at = slot(e);
    setDrag({ day, from: at, to: at, moved: false });
  };
  const moveDrag = (day: string, e: React.PointerEvent<HTMLElement>) => {
    if (!drag || drag.day !== day || e.pointerType === "touch") return;
    if (e.buttons === 0) {
      setDrag(null);
      return;
    }
    const at = slot(e);
    if (at !== drag.to) setDrag({ ...drag, to: at, moved: true });
  };
  const endDrag = (day: string) => {
    if (!drag || drag.day !== day || !onCreate) return;
    setDrag(null);
    const span = drag.moved ? dragSpan(drag.from, drag.to) : { start: drag.from, end: Math.min(drag.from + DEFAULT_MINUTES, 24 * 60) };
    onCreate({ allDay: false, day, ...span });
  };
  const shownDraft = (day: string): { start: number; end: number; live: boolean } | null => {
    if (drag && drag.day === day) return { ...(drag.moved ? dragSpan(drag.from, drag.to) : { start: drag.from, end: Math.min(drag.from + DEFAULT_MINUTES, 24 * 60) }), live: true };
    if (!drag && draft && !draft.allDay && draft.day === day) return { start: draft.start, end: draft.end, live: false };
    return null;
  };

  // Opens at 8 AM, as Google Calendar does; within the grid, never the page.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 8 * HOUR - 6;
  }, []);

  const line = clock ? nowLine(new Date(clock), days, timeZone) : null;
  const timed = items ? timedItems(items) : [];
  // A week's days are narrow on a phone, so its blocks say less there; three or fewer have room for it all.
  const narrow = days.length > 3;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-week-grid data-calendar-view style={{ "--days": days.length } as React.CSSProperties}>
      <div className="shrink-0 overflow-y-hidden border-b border-line [scrollbar-gutter:stable]">
        <div className={COLUMNS}>
          <div />
          {days.map((day) => {
            const isToday = day === today;
            return (
              <div key={day} className={cn("flex flex-col gap-0.5 pt-2 pb-1.5", days.length === 1 ? "items-start pl-1" : "items-center")} data-day-head={day} data-today={isToday || undefined}>
                <span aria-hidden className={cn("w-8 text-center text-[11px] font-medium", isToday ? "text-cta-ink" : "text-muted")}>
                  {SHORT[new Date(`${day}T00:00:00Z`).getUTCDay()]}
                </span>
                <DayNumber day={day} today={today} onPick={days.length === 1 ? undefined : onPickDay} />
              </div>
            );
          })}
        </div>
        <AllDayRow
          days={days}
          timeZone={timeZone}
          items={items}
          colorOf={colorOf}
          taskColor={taskColor}
          expanded={expanded}
          onExpand={() => setExpanded((e) => !e)}
          onToggleTask={onToggleTask}
          onOpenEvent={onOpenEvent}
          onOpenBusy={onOpenBusy}
          draft={draft?.allDay ? draft : null}
          draftRef={draftRef}
          onCreate={onCreate}
        />
      </div>

      <div
        ref={scroller}
        className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
        data-week-hours
        data-view-body
        // Where the keyboard lands when the event it was on is deleted and none is left to go to.
        role="group"
        aria-label="Hours"
        tabIndex={-1}
        onPointerDownCapture={() => (dragged.current = false)}
      >
        <div className={COLUMNS} style={{ height: 24 * HOUR }}>
          <div className="relative" aria-hidden>
            {Array.from({ length: 23 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] whitespace-nowrap text-muted tabular-nums" style={{ top: (h + 1) * HOUR }}>
                {clockLabel((h + 1) * 60)}
              </span>
            ))}
          </div>
          {days.map((day, i) => {
            const made = shownDraft(day);
            return (
            <div
              key={day}
              className={cn(
                "relative border-l border-line bg-[linear-gradient(to_bottom,var(--line)_1px,transparent_1px)] bg-[length:100%_48px]",
                onCreate && "select-none",
              )}
              data-day={day}
              onPointerDown={(e) => startDrag(day, e)}
              onPointerMove={(e) => moveDrag(day, e)}
              onPointerUp={() => endDrag(day)}
              onPointerCancel={() => setDrag(null)}
            >
              {hours
                ? offHours(hours, day, timeZone).map((off) => (
                    <div
                      key={off.start}
                      data-off-hours
                      aria-hidden
                      className="pointer-events-none absolute inset-x-0 bg-surface/70"
                      style={{ top: px(off.start), height: px(off.end - off.start) }}
                    />
                  ))
                : null}
              <div className="absolute inset-y-0 right-0.5 left-0 md:right-3">
                {placeTimed(timed, day, timeZone).map((placed) => {
                  const item = timed.find((t) => t.id === placed.id)!;
                  const event = item.event;
                  return event ? (
                    <EventBlock
                      key={placed.id}
                      placed={placed}
                      event={event}
                      narrow={narrow}
                      color={colorOf(event.calendar)}
                      timeZone={timeZone}
                      // One part of an event over midnight doesn't drag; its editor moves it.
                      movable={Boolean(onMove && canMove?.(event)) && !placed.continuesBefore && !placed.continuesAfter}
                      moving={moving ? eventKey(moving.event) === eventKey(event) : false}
                      onGrab={grab}
                      onOpen={(ev, from) => {
                        if (dragged.current) {
                          dragged.current = false;
                          return;
                        }
                        onOpenEvent?.(ev, from);
                      }}
                      onEdit={onEdit}
                    />
                  ) : (
                    <BusyBlockView key={placed.id} placed={placed} busy={item.busy!} color={colorOf(item.busy!.calendar)} timeZone={timeZone} onOpen={onOpenBusy} />
                  );
                })}
              </div>
              {moving && moving.to.day === day ? <MovingBlock gesture={moving} color={colorOf(moving.event.calendar)} timeZone={timeZone} /> : null}
              {made ? (
                <div
                  ref={made.live ? undefined : draftRef}
                  data-draft
                  aria-hidden
                  className="pointer-events-none absolute right-0.5 left-0 z-30 flex flex-col overflow-hidden rounded-sm bg-cta px-1.5 py-1 text-xs leading-tight text-cta-fg shadow-md md:right-3"
                  style={{ top: px(made.start), height: Math.max(px(made.end - made.start) - 1, 14) }}
                >
                  <span className="font-medium">(No title)</span>
                  <span className="tabular-nums">
                    {clockLabel(made.start)} – {clockLabel(made.end % (24 * 60))}
                  </span>
                </div>
              ) : null}
              {line && line.index === i ? (
                <div className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-danger" style={{ top: (line.minutes / 60) * HOUR }} aria-hidden data-now-line>
                  <span className="absolute -top-[3px] -left-[5px] size-2 rounded-full bg-danger" />
                </div>
              ) : null}
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** A day's number, today's filled: a button that opens the day, or just the number where it's already open. */
export function DayNumber({ day, today, onPick, className }: { day: string; today: string; onPick?: (day: string) => void; className?: string }) {
  const isToday = day === today;
  const look = cn("grid size-8 shrink-0 place-items-center rounded-full text-base tabular-nums", isToday ? "bg-cta font-semibold text-cta-fg" : "text-ink", className);
  if (!onPick) {
    return (
      <span className={look}>
        <span aria-hidden>{Number(day.slice(8))}</span>
        <span className="sr-only">{longDay(day)}</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-label={longDay(day)}
      aria-current={isToday ? "date" : undefined}
      onClick={() => onPick(day)}
      className={cn(look, "outline-none focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-1", isToday ? "hover:brightness-110" : "hover:bg-surface-strong")}
    >
      {Number(day.slice(8))}
    </button>
  );
}

interface TimedItem {
  id: string;
  startsAt: string;
  endsAt: string;
  event?: WeekEvent;
  busy?: BusyBlock;
}

function timedItems(items: WeekItems): TimedItem[] {
  return [
    ...items.events.filter((e) => !e.allDay && e.startsAt && e.endsAt).map((e) => ({ id: `e:${eventKey(e)}`, startsAt: e.startsAt!, endsAt: e.endsAt!, event: e })),
    ...items.busy.filter((b) => !b.allDay && b.startsAt && b.endsAt).map((b) => ({ id: `b:${b.key}`, startsAt: b.startsAt!, endsAt: b.endsAt!, busy: b })),
  ];
}

const px = (minutes: number) => (minutes / 60) * HOUR;

function position(placed: Placed) {
  return {
    top: px(placed.top),
    height: Math.max(px(placed.height) - 1, 14),
    left: `${(placed.column / placed.columns) * 100}%`,
    width: `calc(${(placed.span / placed.columns) * 100}% - 2px)`,
  };
}

/** Where a dragged event lands if dropped now, with its new times. */
function MovingBlock({ gesture, color, timeZone }: { gesture: Gesture; color: CalendarColor; timeZone: string }) {
  const { to, event } = gesture;
  const at = timedAt(to.day, to.start, to.end, timeZone);
  return (
    <div
      data-moving
      aria-hidden
      className="pointer-events-none absolute right-0.5 left-0 z-30 flex flex-col overflow-hidden rounded-sm border-l-[3px] border-[var(--cal)] bg-[color-mix(in_srgb,var(--cal)_24%,var(--paper))] px-1.5 py-1 text-xs leading-tight text-ink shadow-md md:right-3"
      style={{ ...calendarColor(color), top: px(to.start), height: Math.max(px(to.end - to.start) - 1, 14) }}
    >
      <span className="truncate font-medium">{event.title}</span>
      <span className="tabular-nums text-ink-2">{timeRange(at.startsAt, at.endsAt, timeZone)}</span>
    </div>
  );
}

function EventBlock({
  placed,
  event,
  narrow,
  color,
  timeZone,
  movable = false,
  moving = false,
  onGrab,
  onOpen,
  onEdit,
}: {
  placed: Placed;
  event: WeekEvent;
  /** A phone's week: the block is the title alone. */
  narrow: boolean;
  color: CalendarColor;
  timeZone: string;
  /** Your own event: its body drags to move it and its bottom edge to change the end. */
  movable?: boolean;
  /** It's being dragged: the original stays, faded, under the drag. */
  moving?: boolean;
  onGrab?: (event: WeekEvent, e: React.PointerEvent<HTMLElement>) => void;
  onOpen?: (event: WeekEvent, from: HTMLElement) => void;
  onEdit?: (event: WeekEvent) => void;
}) {
  const done = Boolean(event.deadline?.done);
  const declined = event.myResponse === "no";
  const unanswered = event.myResponse === "needs_action";
  const Icon = done ? Check : KIND[event.kind].icon;
  const when = timeRange(event.startsAt!, event.endsAt!, timeZone);
  const day = zonedParts(new Date(event.startsAt!), timeZone).date;
  const height = px(placed.height);
  const compact = height < 36;
  const place = event.location ?? (event.videoUrl ? "Video call" : null);
  return (
    // Its text is its name: the title as shown, then, for a screen reader, the time, day and place in full.
    <button
      type="button"
      data-event-id={event.id}
      data-event-key={eventKey(event)}
      data-done={done || undefined}
      data-declined={declined || undefined}
      data-unanswered={unanswered || undefined}
      onClick={(e) => onOpen?.(event, e.currentTarget)}
      onDoubleClick={() => onEdit?.(event)}
      onPointerDown={movable ? (e) => onGrab?.(event, e) : undefined}
      style={{ ...position(placed), ...calendarColor(color), zIndex: 1 + placed.column }}
      className={cn(
        movable && "cursor-grab active:cursor-grabbing",
        moving && "opacity-40",
        "absolute flex flex-col overflow-hidden border-l-[3px] border-[var(--cal)] text-left leading-tight",
        narrow ? "px-1 text-[11px] md:px-1.5 md:text-xs" : "px-1.5 text-xs",
        "shadow-[0_0_0_1px_var(--paper)] transition-colors duration-[var(--dur-fast)] hover:bg-[color-mix(in_srgb,var(--cal)_21%,var(--paper))]",
        // An invitation waits for its answer outlined in dashes; one declined steps back, faded and struck through.
        unanswered
          ? "border border-dashed [border-left-style:solid] bg-paper text-ink"
          : declined
            ? "bg-[color-mix(in_srgb,var(--cal)_6%,var(--paper))] text-ink-2"
            : "bg-[color-mix(in_srgb,var(--cal)_13%,var(--paper))] text-ink",
        "outline-none focus-visible:ring-2 focus-visible:ring-cta",
        placed.continuesBefore ? "rounded-b-sm" : placed.continuesAfter ? "rounded-t-sm" : "rounded-sm",
        compact ? (narrow ? "py-0 md:justify-center" : "justify-center py-0") : narrow ? "py-0.5 md:py-1" : "py-1",
      )}
    >
      <span className="flex min-w-0 items-center gap-1 font-medium">
        <Icon aria-hidden className={cn("size-3 shrink-0 text-[var(--cal)]", narrow && "max-md:hidden")} />
        {/* On a phone's week a day is narrow: the title wraps, and the block's place says the time. */}
        <span
          className={cn("truncate", narrow && "max-md:line-clamp-4 max-md:whitespace-normal max-md:[overflow-wrap:anywhere]", (done || declined) && "text-ink-2 line-through")}
        >
          {event.title}
        </span>
        <span className="sr-only">
          , {when}, {longDay(day)}
          {event.visibility === "private" ? ", private" : ""}
          {place ? `, ${place}` : ""}
          {done ? ", done" : ""}
          {declined ? ", declined" : unanswered ? ", not answered" : ""}
        </span>
        {event.visibility === "private" ? <Lock aria-hidden className="size-3 shrink-0 text-muted" /> : null}
        {compact ? (
          <span aria-hidden className={cn("shrink-0 font-normal text-ink-2", narrow && "max-md:hidden")}>
            {when.split(" – ")[0]}
          </span>
        ) : null}
      </span>
      {compact ? null : (
        <span aria-hidden className={cn("truncate text-ink-2 tabular-nums", narrow && "max-md:hidden")}>
          {when}
        </span>
      )}
      {height >= 60 && place ? (
        <span aria-hidden className={cn("truncate text-muted", narrow && "max-md:hidden")}>
          {place}
        </span>
      ) : null}
      {movable ? <span data-resize aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" /> : null}
    </button>
  );
}

function BusyBlockView({
  placed,
  busy,
  color,
  timeZone,
  onOpen,
}: {
  placed: Placed;
  busy: BusyBlock;
  color: CalendarColor;
  timeZone: string;
  onOpen?: (busy: BusyBlock, from: HTMLElement) => void;
}) {
  const when = timeRange(busy.startsAt!, busy.endsAt!, timeZone);
  const day = zonedParts(new Date(busy.startsAt!), timeZone).date;
  return (
    <button
      type="button"
      data-busy
      aria-label={`Busy: ${busy.who.name}, ${when}, ${longDay(day)}`}
      onClick={(e) => onOpen?.(busy, e.currentTarget)}
      style={{ ...position(placed), ...calendarColor(color), zIndex: 1 + placed.column }}
      className="calendar-busy absolute flex overflow-hidden rounded-sm border border-dashed border-[color-mix(in_srgb,var(--cal)_55%,transparent)] px-1.5 py-1 text-left text-xs leading-tight font-medium text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cta"
    >
      Busy
    </button>
  );
}

type AllDayEntry =
  | (AllDayItem & { type: "event"; event: WeekEvent })
  | (AllDayItem & { type: "busy"; busy: BusyBlock })
  | (AllDayItem & { type: "task"; task: WeekTask });

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function AllDayRow({
  days,
  timeZone,
  items,
  colorOf,
  taskColor,
  expanded,
  onExpand,
  onToggleTask,
  onOpenEvent,
  onOpenBusy,
  draft,
  draftRef,
  onCreate,
}: {
  days: string[];
  timeZone: string;
  items: WeekItems | null;
  colorOf: (calendar: CalendarId) => CalendarColor;
  taskColor: CalendarColor;
  expanded: boolean;
  onExpand: () => void;
  onToggleTask: (task: WeekTask, done: boolean) => void;
  onOpenEvent?: (event: WeekEvent, from: HTMLElement) => void;
  onOpenBusy?: (busy: BusyBlock, from: HTMLElement) => void;
  draft: Extract<Draft, { allDay: true }> | null;
  draftRef?: Ref<HTMLDivElement>;
  onCreate?: (draft: Draft) => void;
}) {
  const entries: AllDayEntry[] = items
    ? [
        ...items.events.filter((e) => e.allDay).map((e): AllDayEntry => ({ id: `e:${eventKey(e)}`, startDate: e.startDate!, endDate: e.endDate!, type: "event", event: e })),
        ...items.busy.filter((b) => b.allDay).map((b): AllDayEntry => ({ id: `b:${b.key}`, startDate: b.startDate!, endDate: b.endDate!, type: "busy", busy: b })),
        ...items.tasks.map((t): AllDayEntry => {
          const day = zonedParts(new Date(t.dueAt), timeZone).date;
          return { id: `t:${t.id}`, startDate: day, endDate: nextDay(day), type: "task", task: t };
        }),
      ]
    : [];
  const { placed, more } = packAllDay(entries, days, expanded ? Number.MAX_SAFE_INTEGER : ALL_DAY_ROWS);
  const hidden = Object.keys(more).length > 0;
  return (
    <div className={COLUMNS}>
      <div className="flex items-end justify-end pr-2 pb-1 text-[10px] text-muted">{zoneLabel(days[0]!, timeZone)}</div>
      <div className="relative col-[2/-1] grid min-h-7 auto-rows-[22px] grid-cols-[repeat(var(--days),minmax(0,1fr))] gap-y-0.5 [&>:not([data-all-day-slots])]:relative [&>:not([data-all-day-slots])]:z-[1] bg-[linear-gradient(to_right,var(--line)_1px,transparent_1px)] bg-[length:calc(100%/var(--days))_100%] py-1">
        {onCreate ? (
          // Behind the chips: a click on a day's empty part of the row makes an all-day draft. The c key does it by keyboard.
          <div data-all-day-slots className="absolute inset-0 grid grid-cols-[repeat(var(--days),minmax(0,1fr))]" aria-hidden>
            {days.map((day) => (
              <div key={day} data-all-day-slot={day} className="cursor-default" onClick={() => onCreate({ allDay: true, day })} />
            ))}
          </div>
        ) : null}
        {draft && days.includes(draft.day) ? (
          <div
            ref={draftRef}
            data-draft
            aria-hidden
            style={{ gridColumn: days.indexOf(draft.day) + 1, gridRow: 1 }}
            className="relative z-10 mx-0.5 truncate rounded-sm bg-cta px-1.5 text-xs leading-5 font-medium text-cta-fg shadow-md"
          >
            (No title)
          </div>
        ) : null}
        {placed.map((p) => {
          const entry = entries.find((e) => e.id === p.id)!;
          const style = { gridColumn: `${p.start + 1} / span ${p.span}`, gridRow: p.row + 1 };
          if (entry.type === "task") return <TaskChip key={p.id} task={entry.task} color={taskColor} timeZone={timeZone} style={style} onToggle={onToggleTask} />;
          if (entry.type === "busy")
            return (
              <button
                key={p.id}
                type="button"
                data-busy
                aria-label={`Busy: ${entry.busy.who.name}, all day`}
                onClick={(e) => onOpenBusy?.(entry.busy, e.currentTarget)}
                style={{ ...style, ...calendarColor(colorOf(entry.busy.calendar)) }}
                className="calendar-busy mx-0.5 truncate rounded-sm border border-dashed border-[color-mix(in_srgb,var(--cal)_55%,transparent)] px-1.5 text-left text-xs leading-5 font-medium text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cta"
              >
                Busy
              </button>
            );
          // A done deadline steps back: lighter, struck through, with a check in place of its flag. A declined
          // invitation steps back too; one not yet answered is outlined in dashes.
          const done = Boolean(entry.event.deadline?.done);
          const declined = entry.event.myResponse === "no";
          const unanswered = entry.event.myResponse === "needs_action";
          const Icon = done ? Check : KIND[entry.event.kind].icon;
          return (
            <button
              key={p.id}
              type="button"
              data-event-id={entry.event.id}
              data-event-key={eventKey(entry.event)}
              data-done={done || undefined}
              data-declined={declined || undefined}
              data-unanswered={unanswered || undefined}
              aria-label={`${entry.event.title}, all day${done ? ", done" : ""}${declined ? ", declined" : unanswered ? ", not answered" : ""}`}
              onClick={(e) => onOpenEvent?.(entry.event, e.currentTarget)}
              style={{ ...style, ...calendarColor(colorOf(entry.event.calendar)) }}
              className={cn(
                "mx-0.5 flex min-w-0 items-center gap-1 rounded-sm px-1.5 text-left text-xs leading-5 font-medium outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-1",
                done || declined
                  ? "bg-[color-mix(in_srgb,var(--cal)_16%,var(--paper))] text-ink-2"
                  : unanswered
                    ? "border border-dashed border-[var(--cal)] bg-paper text-ink"
                    : "bg-[var(--cal)] text-[var(--paper)]",
              )}
            >
              <Icon aria-hidden className={cn("size-3 shrink-0", (done || declined || unanswered) && "text-[var(--cal)]")} />
              <span className={cn("truncate", (done || declined) && "line-through")}>{entry.event.title}</span>
            </button>
          );
        })}
        {days.map((day, d) =>
          more[day] ? (
            <button
              key={`more:${day}`}
              type="button"
              onClick={onExpand}
              style={{ gridColumn: d + 1, gridRow: ALL_DAY_ROWS }}
              className="mx-0.5 rounded-sm px-1.5 text-left text-xs font-medium text-ink-2 hover:bg-surface"
            >
              {more[day]} more
            </button>
          ) : null,
        )}
        {expanded && !hidden && entries.length > 0 ? (
          <button type="button" onClick={onExpand} className="col-span-full justify-self-start px-1.5 text-xs font-medium text-ink-2 hover:text-ink">
            Show less
          </button>
        ) : null}
      </div>
    </div>
  );
}

function TaskChip({
  task,
  color,
  timeZone,
  style,
  onToggle,
}: {
  task: WeekTask;
  color: CalendarColor;
  timeZone: string;
  style: React.CSSProperties;
  onToggle: (task: WeekTask, done: boolean) => void;
}) {
  const time = timeRange(task.dueAt, task.dueAt, timeZone).split(" – ")[1]!;
  return (
    <div
      style={{ ...style, ...calendarColor(color) }}
      className="mx-0.5 flex min-w-0 items-center gap-1.5 rounded-sm border border-[color-mix(in_srgb,var(--cal)_40%,transparent)] bg-paper px-1.5 text-xs leading-5 text-ink"
      data-task-id={task.id}
    >
      <Checkbox
        aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}
        checked={task.done}
        onCheckedChange={(v) => onToggle(task, v === true)}
        className="size-3.5 rounded-full border-[var(--cal)] data-[state=checked]:border-[var(--cal)] data-[state=checked]:bg-[var(--cal)]"
      />
      <span className={cn("truncate", task.done && "text-muted line-through")}>
        <span className="text-ink-2 tabular-nums">{time}</span> {task.title}
      </span>
    </div>
  );
}

/** The time now: the server's at first (so the page hydrates as it rendered), then the browser's, on each minute. */
function useNow(initial: string | null): string | null {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    let every = 0;
    const tick = () => setNow(new Date().toISOString());
    const first = window.setTimeout(() => {
      tick();
      every = window.setInterval(tick, 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);
  return now;
}
