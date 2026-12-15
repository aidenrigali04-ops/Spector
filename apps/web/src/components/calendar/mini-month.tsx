"use client";

import { fullDate, monthGrid, monthLabel, shiftMonth, type WeekStart } from "@spector/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";

const INITIALS = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * The month beside the grid, as Google Calendar's: the days on screen shaded, today filled, and any day a click
 * away. Its arrows browse months without moving the calendar; it follows when what's on screen leaves its month.
 */
export function MiniMonth({
  date,
  today,
  shown,
  weekStart,
  onPick,
}: {
  /** The day on screen. */
  date: string;
  today: string;
  /** The days on screen, shaded. */
  shown: string[];
  weekStart: WeekStart;
  onPick: (date: string) => void;
}) {
  const [browsing, setBrowsing] = useState<{ from: string; month: string } | null>(null);
  // Browsing holds until the day on screen changes; then the month follows it again.
  const month = browsing && browsing.from === date ? browsing.month : shiftMonth(date, 0);
  const browse = (by: number) => setBrowsing({ from: date, month: shiftMonth(month, by) });
  const initials = weekStart === 1 ? [...INITIALS.slice(1), INITIALS[0]!] : INITIALS;
  const inMonth = month.slice(0, 7);
  const onScreen = new Set(shown);
  return (
    <section aria-label="Pick a day" className="select-none">
      <div className="flex items-center justify-between pl-2">
        <h3 className="text-sm font-medium text-ink" aria-live="polite">
          {monthLabel(month)}
        </h3>
        <div className="flex">
          <IconButton label="Previous month" size="sm" onClick={() => browse(-1)}>
            <ChevronLeft />
          </IconButton>
          <IconButton label="Next month" size="sm" onClick={() => browse(1)}>
            <ChevronRight />
          </IconButton>
        </div>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-[10px] font-medium text-muted" aria-hidden>
        {initials.map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div className="grid gap-y-0.5">
        {monthGrid(month, weekStart).map((week) => (
          <div key={week[0]} className="grid grid-cols-7">
            {week.map((day, d) => {
              const isToday = day === today;
              const isShown = onScreen.has(day);
              return (
                // The shade runs unbroken along a row, rounded where the days on screen begin and end.
                <div
                  key={day}
                  data-on-screen={isShown || undefined}
                  className={cn(
                    "grid place-items-center",
                    isShown && "bg-cta-soft",
                    isShown && (d === 0 || !onScreen.has(week[d - 1]!)) && "rounded-l-full",
                    isShown && (d === 6 || !onScreen.has(week[d + 1]!)) && "rounded-r-full",
                  )}
                >
                  <button
                    type="button"
                    aria-label={fullDate(day)}
                    aria-current={isToday ? "date" : undefined}
                    onClick={() => onPick(day)}
                    className={cn(
                      "grid size-7 place-items-center rounded-full text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-cta",
                      isToday ? "bg-cta font-semibold text-cta-fg" : "hover:bg-surface-strong",
                      // Another month's date is still a date to pick: muted, which keeps AA, not faint, which is for disabled text.
                      !isToday && (day.startsWith(inMonth) ? "text-ink" : "text-muted"),
                    )}
                  >
                    {Number(day.slice(8))}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
