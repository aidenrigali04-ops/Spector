"use client";

import { addDays, clockLabel, longDay, timeRange, wallMinutes } from "@spector/core";
import { Lock } from "lucide-react";
import { Button, Checkbox, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { WeekEvent } from "@/server/calendar/week";
import { standing, type ItemActions } from "./chips";
import { dayEntries, entriesOn, type DayEntry, type WeekItems } from "./entries";
import { calendarColor } from "./kinds";
import { DayNumber } from "./week-grid";

/*
 * The calendar as a list (M2, Slice 5a), and what a phone opens on: four weeks from the date, the days that have
 * something and always today. An event of several days is on each of them, saying which day it is.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "December 16". */
const monthDay = (day: string) => longDay(day).split(", ")[1]!;
const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export function ScheduleView({
  days,
  today,
  timeZone,
  items,
  onPickDay,
  onNext,
  ...on
}: ItemActions & {
  /** The four weeks listed. */
  days: string[];
  today: string;
  timeZone: string;
  /** Null while they load. */
  items: WeekItems | null;
  /** A day's number, which opens the day. */
  onPickDay?: (day: string) => void;
  /** On to the next four weeks. */
  onNext?: () => void;
}) {
  const entries = items ? dayEntries(items, timeZone) : [];
  const listed = items ? days.map((day) => ({ day, entries: entriesOn(entries, day) })).filter((d) => d.entries.length > 0 || d.day === today) : [];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-calendar-view>
      <div data-view-body role="group" aria-label="Schedule" tabIndex={-1} aria-busy={items ? undefined : true} className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-2 outline-none max-md:pb-20 md:px-4">
        {items ? null : <Loading />}
        {listed.map(({ day, entries }) => (
          <section key={day} data-schedule-day aria-label={longDay(day)} className="flex gap-2 border-b border-line py-2 md:gap-4">
            <h3 className="flex w-12 shrink-0 flex-col items-center md:w-28 md:flex-row md:items-center md:gap-2 md:self-start">
              <DayNumber day={day} today={today} onPick={onPickDay} />
              <span aria-hidden className={cn("text-[11px] font-medium", day === today ? "text-cta-ink" : "text-muted")}>
                {WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}
                <span className="max-md:hidden">, {monthDay(day).slice(0, 3)}</span>
              </span>
            </h3>
            {entries.length ? (
              <ul className="grid min-w-0 flex-1">
                {entries.map((entry) => (
                  <li key={entry.id}>
                    <Line entry={entry} day={day} timeZone={timeZone} {...on} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2 py-1.5 text-sm text-muted">Nothing today</p>
            )}
          </section>
        ))}
        {items && listed.every((d) => d.entries.length === 0) && !days.includes(today) ? (
          <p className="px-2 pt-10 text-center text-sm text-muted">
            Nothing from {monthDay(days[0]!)} to {monthDay(days.at(-1)!)}.
          </p>
        ) : null}
        {items && onNext ? (
          <div className="flex justify-center py-5">
            <Button variant="secondary" size="sm" onClick={onNext}>
              Next 4 weeks
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const LINE =
  "grid w-full grid-cols-[0.875rem_minmax(0,1fr)] items-baseline gap-x-2.5 rounded-sm px-2 py-1.5 text-left text-sm md:grid-cols-[8.5rem_0.875rem_minmax(0,1fr)]";
const OPENS = `${LINE} outline-none transition-colors duration-[var(--dur-fast)] hover:bg-surface focus-visible:ring-2 focus-visible:ring-cta`;
/** The time: beside the title, and above it on a phone. */
const TIME = "text-ink-2 tabular-nums max-md:col-start-2 max-md:text-xs";
const MARK = "col-start-1 flex self-center max-md:row-start-2 md:col-start-2";
const TEXT = "min-w-0 max-md:col-start-2 max-md:row-start-2";

/** When an entry is, on one of its days: a call over midnight has an evening and a morning. */
function timeOn(entry: DayEntry, day: string, timeZone: string): string {
  if (!entry.timed) return "All day";
  const { startsAt, endsAt } = entry.timed;
  const clock = (at: string) => clockLabel(wallMinutes(new Date(at), timeZone));
  if (entry.endDate === addDays(day, 1)) return entry.startDate === day ? timeRange(startsAt, endsAt, timeZone) : `Until ${clock(endsAt)}`;
  if (entry.startDate !== day) return "All day";
  return Date.parse(endsAt) - Date.parse(startsAt) < 86_400_000 ? timeRange(startsAt, endsAt, timeZone) : `From ${clock(startsAt)}`;
}

function Line({ entry, day, timeZone, ...on }: ItemActions & { entry: DayEntry; day: string; timeZone: string }) {
  if (entry.type === "task") {
    const { task } = entry;
    const about = task.matter?.name ?? task.client?.name;
    return (
      <div data-task-id={task.id} style={calendarColor(on.taskColor)} className={LINE}>
        <span className={TIME}>{clockLabel(wallMinutes(new Date(task.dueAt), timeZone))}</span>
        <span className={MARK}>
          <Checkbox
            aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}
            checked={task.done}
            onCheckedChange={(v) => on.onToggleTask(task, v === true)}
            className="size-3.5 rounded-full border-[var(--cal)] data-[state=checked]:border-[var(--cal)] data-[state=checked]:bg-[var(--cal)]"
          />
        </span>
        <span className={TEXT}>
          <span className={cn("font-medium text-ink", task.done && "text-muted line-through")}>{task.title}</span>
          {about ? <span className="block truncate text-xs text-muted">{about}</span> : null}
        </span>
      </div>
    );
  }
  const time = <span className={TIME}>{timeOn(entry, day, timeZone)}</span>;
  if (entry.type === "busy") {
    return (
      <button type="button" data-busy style={calendarColor(on.colorOf(entry.busy.calendar))} onClick={(e) => on.onOpenBusy?.(entry.busy, e.currentTarget)} className={OPENS}>
        {time}
        <span aria-hidden className={MARK}>
          <span className="calendar-busy size-3 rounded-full border border-dashed border-[var(--cal)]" />
        </span>
        <span className={TEXT}>
          <span className="font-medium text-ink-2">Busy</span>
          <span className="block truncate text-xs text-muted">{entry.busy.who.name}</span>
        </span>
      </button>
    );
  }
  const { event } = entry;
  const { done, declined, unanswered, Icon, said, data } = standing(event);
  const count = daysFrom(entry.startDate, entry.endDate);
  const about = aboutOf(event);
  return (
    <button
      type="button"
      {...data}
      style={calendarColor(on.colorOf(event.calendar))}
      onClick={(e) => on.onOpenEvent?.(event, e.currentTarget)}
      onDoubleClick={on.onEdit ? () => on.onEdit?.(event) : undefined}
      className={cn(OPENS, unanswered && "outline-1 -outline-offset-1 outline-dashed outline-[var(--cal)]")}
    >
      {time}
      <span aria-hidden className={MARK}>
        <Icon className="size-3.5 text-[var(--cal)]" />
      </span>
      <span className={TEXT}>
        <span className={cn("font-medium text-ink", (done || declined) && "text-ink-2 line-through")}>
          {event.title}
          {count > 1 && !(entry.timed && count === 2) ? ` (day ${daysFrom(entry.startDate, day) + 1} of ${count})` : ""}
        </span>
        <span className="sr-only">{said}</span>
        {event.visibility === "private" ? <Lock aria-hidden className="ml-1 inline size-3 text-muted" /> : null}
        {about ? <span className="block truncate text-xs text-muted">{about}</span> : null}
      </span>
    </button>
  );
}

/** What an event is about and where: its matter (or client), and its place. */
function aboutOf(event: WeekEvent): string {
  return [event.matter?.name ?? event.client?.name, event.location ?? (event.videoUrl ? "Video call" : null)].filter(Boolean).join(", ");
}

function Loading() {
  return (
    <div aria-hidden className="grid gap-4 py-4">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-2">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-4 w-2/3 max-w-md" />
        </div>
      ))}
    </div>
  );
}
