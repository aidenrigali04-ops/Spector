"use client";

import { fullDate, monthLabel, type CalendarColor, type CalendarId, type WeekStart } from "@spector/core";
import { useLayoutEffect, useRef } from "react";
import { Tip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { dayEntries, type WeekItems } from "./entries";
import { calendarColor } from "./kinds";

/*
 * A year (M2, Slice 5a): twelve months, with each day that has a deadline not yet done marked, so a lawyer sees the
 * year's due dates at once. Google's year marks nothing. A day opens Day, and a month's name opens Month.
 */

const INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
/** The deadlines a marked day names before it counts the rest. */
const NAMED = 3;

interface Due {
  titles: string[];
  calendar: CalendarId;
}

const named = (titles: string[]) => (titles.length > NAMED ? `${titles.slice(0, NAMED).join(", ")} and ${titles.length - NAMED} more` : titles.join(", "));

export function YearView({
  days,
  date,
  today,
  timeZone,
  weekStart,
  items,
  colorOf,
  onPickDay,
  onPickMonth,
}: {
  /** The year's days. */
  days: string[];
  /** The day the address names: its month is the one in view where they don't all fit. */
  date: string;
  today: string;
  timeZone: string;
  weekStart: WeekStart;
  /** The year's deadlines; null while they load. */
  items: WeekItems | null;
  colorOf: (calendar: CalendarId) => CalendarColor;
  onPickDay: (day: string) => void;
  /** A month's name, with its 1st. */
  onPickMonth: (first: string) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const due = new Map<string, Due>();
  for (const e of items ? dayEntries(items, timeZone) : []) {
    if (e.type !== "event" || e.event.kind !== "deadline" || e.event.deadline?.done) continue;
    const on = due.get(e.startDate);
    if (on) on.titles.push(e.event.title);
    else due.set(e.startDate, { titles: [e.event.title], calendar: e.event.calendar });
  }
  const months = new Map<string, string[]>();
  for (const day of days) months.set(day.slice(0, 7), [...(months.get(day.slice(0, 7)) ?? []), day]);

  // A phone shows a few months at a time: it starts at the date's own.
  const month = date.slice(0, 7);
  useLayoutEffect(() => {
    const el = body.current;
    const at = el?.querySelector<HTMLElement>(`[data-year-month="${month}"]`);
    if (el && at && at.offsetTop + at.offsetHeight > el.clientHeight) el.scrollTop = at.offsetTop - 8;
  }, [month]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-calendar-view>
      <div
        ref={body}
        data-view-body
        role="group"
        aria-label="Year"
        tabIndex={-1}
        className="scroll-quiet relative grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] content-start gap-x-6 gap-y-6 overflow-y-auto px-4 py-4 outline-none max-md:pb-20 md:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] md:gap-x-10 md:px-6"
      >
        {[...months].map(([key, its]) => {
          const first = its[0]!;
          const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() - weekStart + 7) % 7;
          return (
            <section key={key} data-year-month={key} aria-label={monthLabel(first)}>
              <h3 className="mb-1">
                <button
                  type="button"
                  onClick={() => onPickMonth(first)}
                  className="rounded-sm px-1.5 py-0.5 text-sm font-semibold text-ink outline-none hover:bg-surface-strong focus-visible:ring-2 focus-visible:ring-cta"
                >
                  {monthLabel(first).split(" ")[0]}
                </button>
              </h3>
              <div className="grid grid-cols-7 text-center text-[10px] font-medium text-muted" aria-hidden>
                {INITIALS.map((_, i) => (
                  <span key={i} className="py-1">
                    {INITIALS[(i + weekStart) % 7]}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-0.5">
                {its.map((day, i) => (
                  <YearDay key={day} day={day} today={today} column={i === 0 ? lead + 1 : undefined} due={due.get(day)} colorOf={colorOf} onPick={onPickDay} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function YearDay({
  day,
  today,
  column,
  due,
  colorOf,
  onPick,
}: {
  day: string;
  today: string;
  /** Where the month's 1st starts. */
  column?: number;
  due?: Due;
  colorOf: (calendar: CalendarId) => CalendarColor;
  onPick: (day: string) => void;
}) {
  const isToday = day === today;
  const button = (
    <button
      type="button"
      data-year-day
      data-due={due ? true : undefined}
      aria-label={due ? `${fullDate(day)}. Due: ${named(due.titles)}` : fullDate(day)}
      aria-current={isToday ? "date" : undefined}
      onClick={() => onPick(day)}
      style={{ ...(column ? { gridColumnStart: column } : {}), ...(due ? calendarColor(colorOf(due.calendar)) : {}) }}
      className={cn(
        "relative mx-auto grid size-7 place-items-center rounded-full text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-cta",
        isToday ? "bg-cta font-semibold text-cta-fg" : due ? "bg-[color-mix(in_srgb,var(--cal)_13%,var(--paper))] font-semibold text-ink hover:bg-[color-mix(in_srgb,var(--cal)_24%,var(--paper))]" : "text-ink hover:bg-surface-strong",
      )}
    >
      {Number(day.slice(8))}
      {due ? <span aria-hidden className="absolute bottom-0.5 size-1 rounded-full bg-[var(--cal)]" /> : null}
    </button>
  );
  return due ? <Tip label={`Due: ${named(due.titles)}`}>{button}</Tip> : button;
}
