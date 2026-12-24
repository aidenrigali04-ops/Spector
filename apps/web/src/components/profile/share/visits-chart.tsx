"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { timesWord, type Visits } from "./visits";

const dayWords = (day: string, long = false) => new Intl.DateTimeFormat("en-US", { month: long ? "long" : "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** How often the page was opened on each of the last 30 days. The same numbers are in the list under it. */
export function VisitsChart({ days }: { days: Visits["days"] }) {
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(...days.map((d) => d.times));
  const busiest = days.findLastIndex((d) => d.times === most);
  const shown = at === null ? null : days[at]!;
  return (
    <figure className="mt-5">
      <div
        role="img"
        aria-label={`Times opened each day. The most was ${most.toLocaleString("en-US")}, on ${dayWords(days[busiest]!.day, true)}.`}
        className="relative pt-6"
        onPointerLeave={() => setAt(null)}
      >
        {shown && at !== null ? (
          <span
            className="pointer-events-none absolute top-0 z-1 rounded-sm bg-ink px-1.5 py-0.5 text-xs whitespace-nowrap text-paper"
            // Kept inside the chart: the first days lean right, the last lean left.
            style={{ left: `${((at + 0.5) / days.length) * 100}%`, transform: `translateX(-${(at / (days.length - 1)) * 100}%)` }}
          >
            {dayWords(shown.day)}: {shown.times === 0 ? "not opened" : timesWord(shown.times)}
          </span>
        ) : (
          <span className="pointer-events-none absolute top-1 text-xs text-ink-2 tabular-nums" style={{ left: `${((busiest + 0.5) / days.length) * 100}%`, transform: "translateX(-50%)" }}>
            {most.toLocaleString("en-US")}
          </span>
        )}
        <div className="flex h-20 items-end border-b border-line-strong">
          {days.map((d, i) => (
            // The whole column answers the pointer, not only the bar.
            <div key={d.day} className="flex h-full min-w-0 flex-1 items-end justify-center px-px" onPointerEnter={() => setAt(i)}>
              {d.times > 0 ? (
                <div className={cn("w-full max-w-4 rounded-t-[3px] bg-cta transition-opacity duration-[var(--dur-fast)]", at !== null && at !== i && "opacity-35")} style={{ height: `max(4px, ${(d.times / most) * 100}%)` }} />
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-1.5 flex justify-between text-xs text-muted">
        <span>{dayWords(days[0]!.day)}</span>
        <span>Today</span>
      </figcaption>
      <details className="mt-2 text-sm">
        <summary className="w-fit cursor-pointer text-cta-ink underline-offset-4 hover:underline">See each day</summary>
        <table className="mt-2 w-full max-w-xs">
          <thead className="sr-only">
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Times opened</th>
            </tr>
          </thead>
          <tbody>
            {days
              .filter((d) => d.times > 0)
              .reverse()
              .map((d) => (
                <tr key={d.day} className="border-t border-line first:border-t-0">
                  <th scope="row" className="py-1.5 text-left font-normal text-ink-2">
                    {dayWords(d.day, true)}
                  </th>
                  <td className="py-1.5 text-right text-ink tabular-nums">{d.times.toLocaleString("en-US")}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
