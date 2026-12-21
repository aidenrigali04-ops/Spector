"use client";

import { addDays, clockLabel, longDay, REVIEW_LABEL, timeRange, wallMinutes, type CalendarColor, type CalendarId, type Clock } from "@spector/core";
import { Check, CircleAlert, Lock, ShieldQuestion } from "lucide-react";
import type { CSSProperties, PointerEvent } from "react";
import { Checkbox } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { BusyBlock, WeekEvent, WeekTask } from "@/server/calendar/week";
import { nextDay, type DayEntry } from "./entries";
import { calendarColor, KIND } from "./kinds";
import { useCalendarPrefs } from "./prefs";
import { eventKey } from "./occurrence";

/*
 * An item as one line on a day: a filled bar for an all-day event, a dot, the time and the title for a timed one,
 * stripes for Busy, and a checkbox for a task. The row above the hours and the month are drawn with these.
 */

/** What every view's items answer to. */
export interface ItemActions {
  colorOf: (calendar: CalendarId) => CalendarColor;
  taskColor: CalendarColor;
  onToggleTask: (task: WeekTask, done: boolean) => void;
  onOpenEvent?: (event: WeekEvent, from: HTMLElement) => void;
  onOpenBusy?: (busy: BusyBlock, from: HTMLElement) => void;
  /** A double-click on an event: its editor. */
  onEdit?: (event: WeekEvent) => void;
}

/**
 * How an event looks for where it stands. A done deadline steps back: lighter, struck through, with a check in place
 * of its flag. A declined invitation steps back too; one not yet answered is outlined in dashes.
 */
export function standing(event: WeekEvent) {
  const done = Boolean(event.deadline?.done);
  const declined = event.myResponse === "no";
  const unanswered = event.myResponse === "needs_action";
  // A critical deadline not yet confirmed (Slice 7a) says so wherever it's drawn.
  const review = event.deadline?.review;
  const unverified = review && !done && review.state !== "confirmed" ? review.state : null;
  return {
    done,
    declined,
    unanswered,
    unverified,
    Icon: done ? Check : KIND[event.kind].icon,
    /** For a screen reader, after the title and the time. */
    said: `${event.visibility === "private" ? ", private" : ""}${done ? ", done" : ""}${declined ? ", declined" : unanswered ? ", not answered" : ""}${unverified ? `, ${REVIEW_LABEL[unverified].toLowerCase()}` : ""}`,
    data: {
      "data-event-id": event.id,
      "data-event-key": eventKey(event),
      "data-done": done || undefined,
      "data-declined": declined || undefined,
      "data-unanswered": unanswered || undefined,
      "data-review": unverified ?? undefined,
    },
  };
}

/** The mark of a critical deadline not yet confirmed: a question for pending, an alert when dates disagree. */
export function ReviewMark({ state, filled = false, className }: { state: "pending" | "disagree"; filled?: boolean; className?: string }) {
  const Mark = state === "disagree" ? CircleAlert : ShieldQuestion;
  return <Mark aria-hidden data-review-mark className={cn("size-3 shrink-0", !filled && (state === "disagree" ? "text-danger-mark" : "text-warn-mark"), className)} />;
}

/** When it is, for a screen reader: in a month nothing else says which day a chip is on. */
function whenSaid({ timed, startDate, endDate }: DayEntry, timeZone: string, hours: Clock): string {
  const first = longDay(startDate);
  const last = longDay(addDays(endDate, -1));
  if (!timed) return first === last ? `all day, ${first}` : `all day, ${first} to ${last}`;
  if (first === last) return `${timeRange(timed.startsAt, timed.endsAt, timeZone, hours)}, ${first}`;
  const clock = (at: string) => clockLabel(wallMinutes(new Date(at), timeZone), hours);
  return `${clock(timed.startsAt)}, ${first} to ${clock(timed.endsAt)}, ${last}`;
}

export function ItemChip({
  entry,
  timeZone,
  style,
  movable = false,
  moving = false,
  compact = false,
  onGrab,
  ...on
}: ItemActions & {
  entry: DayEntry;
  timeZone: string;
  style?: CSSProperties;
  /** Your own timed event, in the month: it drags to another day. */
  movable?: boolean;
  /** It's being dragged: the original stays, faded, under the drag. */
  moving?: boolean;
  /** A month's day on a phone has room for the title alone. */
  compact?: boolean;
  onGrab?: (event: WeekEvent, e: PointerEvent<HTMLElement>) => void;
}) {
  const { clock: hours } = useCalendarPrefs();
  if (entry.type === "task") return <TaskChip task={entry.task} color={on.taskColor} timeZone={timeZone} style={style} onToggle={on.onToggleTask} />;
  // One of a day or more is drawn across its days, as an all-day one is.
  const bar = !entry.timed || entry.endDate > nextDay(entry.startDate);
  const time = entry.timed ? clockLabel(wallMinutes(new Date(entry.timed.startsAt), timeZone), hours) : null;
  const when = whenSaid(entry, timeZone, hours);
  if (entry.type === "busy") {
    return (
      <button
        type="button"
        data-busy
        aria-label={`Busy: ${entry.busy.who.name}, ${when}`}
        onClick={(e) => on.onOpenBusy?.(entry.busy, e.currentTarget)}
        style={{ ...style, ...calendarColor(on.colorOf(entry.busy.calendar)) }}
        className="calendar-busy mx-0.5 truncate rounded-sm border border-dashed border-[color-mix(in_srgb,var(--cal)_55%,transparent)] px-1.5 text-left text-xs leading-5 font-medium text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cta"
      >
        {time ? <span className={cn("mr-1 font-normal tabular-nums", compact && "max-md:hidden")}>{time}</span> : null}
        Busy
      </button>
    );
  }
  const { event } = entry;
  const { done, declined, unanswered, unverified, Icon, said, data } = standing(event);
  const faded = done || declined;
  const common = {
    type: "button" as const,
    ...data,
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => on.onOpenEvent?.(event, e.currentTarget),
    onDoubleClick: on.onEdit ? () => on.onEdit?.(event) : undefined,
    style: { ...style, ...calendarColor(on.colorOf(event.calendar)) },
  };
  if (bar) {
    return (
      <button
        {...common}
        aria-label={`${event.title}, ${when}${said}`}
        className={cn(
          "mx-0.5 flex min-w-0 items-center gap-1 rounded-sm px-1.5 text-left text-xs leading-5 font-medium outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-1",
          faded
            ? "bg-[color-mix(in_srgb,var(--cal)_16%,var(--paper))] text-ink-2"
            : unanswered
              ? "border border-dashed border-[var(--cal)] bg-paper text-ink"
              : "bg-[var(--cal)] text-[var(--paper)]",
        )}
      >
        <Icon aria-hidden className={cn("size-3 shrink-0", (faded || unanswered) && "text-[var(--cal)]", compact && "max-md:hidden")} />
        <span className={cn("truncate", compact && "max-md:text-clip", faded && "line-through")}>{event.title}</span>
        {unverified ? <ReviewMark state={unverified} filled={!faded && !unanswered} className={cn(compact && "max-md:hidden")} /> : null}
      </button>
    );
  }
  return (
    <button
      {...common}
      onPointerDown={movable ? (e) => onGrab?.(event, e) : undefined}
      className={cn(
        "mx-0.5 flex min-w-0 items-center gap-1.5 rounded-sm px-1.5 text-left text-xs leading-5 text-ink outline-none transition-colors duration-[var(--dur-fast)] hover:bg-surface-strong focus-visible:ring-2 focus-visible:ring-cta",
        compact && "max-md:bg-[color-mix(in_srgb,var(--cal)_16%,var(--paper))] max-md:px-1",
        movable && "cursor-grab active:cursor-grabbing",
        moving && "opacity-40",
      )}
    >
      {/* A deadline keeps its flag, so it's never taken for a call. An unanswered invitation's dot is hollow. */}
      {event.kind === "deadline" ? (
        <Icon aria-hidden className={cn("size-3 shrink-0 text-[var(--cal)]", compact && "max-md:hidden")} />
      ) : (
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full border border-[var(--cal)]", !unanswered && "bg-[var(--cal)]", faded && "opacity-50", compact && "max-md:hidden")} />
      )}
      <span aria-hidden className={cn("shrink-0 text-ink-2 tabular-nums", compact && "max-md:hidden")}>
        {time}
      </span>
      <span className={cn("truncate font-medium", compact && "max-md:text-clip", faded && "text-ink-2 line-through")}>{event.title}</span>
      <span className="sr-only">
        , {when}
        {said}
      </span>
      {unverified ? <ReviewMark state={unverified} className={cn(compact && "max-md:hidden")} /> : null}
      {event.visibility === "private" ? <Lock aria-hidden className={cn("size-3 shrink-0 text-muted", compact && "max-md:hidden")} /> : null}
    </button>
  );
}

export function TaskChip({
  task,
  color,
  timeZone,
  style,
  onToggle,
}: {
  task: WeekTask;
  color: CalendarColor;
  timeZone: string;
  style?: CSSProperties;
  onToggle: (task: WeekTask, done: boolean) => void;
}) {
  const { clock: hours } = useCalendarPrefs();
  const time = clockLabel(wallMinutes(new Date(task.dueAt), timeZone), hours);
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
