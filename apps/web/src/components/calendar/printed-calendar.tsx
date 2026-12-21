import {
  clockLabel,
  exactTime,
  longDay,
  ownDays,
  REVIEW_LABEL,
  viewLabel,
  wallMinutes,
  zoneCity,
  zoneLabel,
  type CalendarView,
  type Clock,
} from "@spector/core";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { PrintButton } from "@/components/report/print-button";
import type { CalendarWeek, Named } from "@/server/calendar/week";
import { dayEntries, dayOf, entriesOn, timeOn, type DayEntry } from "./entries";
import { KIND } from "./kinds";

/*
 * The calendar on paper, or as a PDF (M2, Slice 5b): what the person's calendar shows, with no sidebar. Up to seven days
 * are columns on a sideways page, each day in order, so nothing is cut off at the end of an hour grid; a longer view is
 * a list. Paper has no colour to rely on: a deadline, Busy and a task each say so, and so does one that's done. It's
 * drawn black on white whatever the theme, as it prints.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];

export function PrintedCalendar({
  week,
  view,
  back,
  firm,
  viewer,
}: {
  week: CalendarWeek;
  view: CalendarView;
  /** The calendar as it was when Print was chosen. */
  back: string;
  firm: string;
  viewer: Named;
}) {
  const { timeZone } = week;
  const hours = week.prefs.clock;
  const days = ownDays(view, week.date, week.days);
  const columns = days.length <= 7;
  const entries = dayEntries(week, timeZone);
  const on = days.map((day) => ({ day, entries: entriesOn(entries, day) }));
  const title = viewLabel(view, week.date, week.prefs.weekStart);
  const shown = week.calendars.filter((c) => c.shown).map((c) => c.name);
  // As on screen: a deadline that isn't here must never read as none due.
  const deadlinesHidden = week.calendars.some((c) => c.id === "deadlines" && !c.shown);
  const width = columns && days.length > 1 ? "max-w-[1056px]" : "max-w-[816px]";
  return (
    <div className="min-h-dvh bg-desk py-6 print:min-h-0 print:bg-white print:py-0">
      <style>{`@page { size: ${columns && days.length > 1 ? "landscape" : "portrait"}; margin: 0.5in; }`}</style>
      <div className={`mx-auto mb-4 flex items-center gap-3 px-3 print:hidden ${width}`}>
        <Link href={back} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Calendar
        </Link>
        <span className="ml-auto" />
        <PrintButton />
      </div>
      <article
        aria-label={`Calendar, ${title}`}
        className={`mx-auto bg-white px-6 py-8 text-black shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] sm:px-10 print:max-w-none print:p-0 print:shadow-none ${width}`}
      >
        <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-black pb-2">
          <h1 className="text-xl font-semibold">{view === "year" ? `${title}, deadlines not yet done` : title}</h1>
          <p className="text-sm">{firm}</p>
        </header>
        {week.cut ? (
          <p className="mt-3 border border-black px-2 py-1 text-sm font-medium">
            {week.cut === "tasks"
              ? "Some tasks are missing: there were too many to print. Print fewer days to see them all."
              : week.cut === "busy"
                ? "Some busy times are missing: there were too many to print. Print fewer days to see them all."
                : "Some events are missing: there were too many to print. Deadlines come first. Print fewer days to see them all."}
          </p>
        ) : null}
        {deadlinesHidden ? (
          <p className="mt-3 border border-black px-2 py-1 text-sm font-medium">Deadlines aren&apos;t on this page: the Deadlines calendar is hidden. Show it and print again to have them all.</p>
        ) : null}
        {columns ? <Columns days={on} timeZone={timeZone} hours={hours} viewerId={viewer.id} /> : <List days={on} timeZone={timeZone} hours={hours} viewerId={viewer.id} />}
        <footer className="mt-4 grid gap-0.5 border-t border-neutral-400 pt-2 text-[11px] leading-4 text-neutral-600">
          <p>
            Printed by {viewer.name}, {exactTime(new Date(week.now), timeZone)}. Times are {zoneCity(timeZone)} ({[...new Set(days.map((d) => zoneLabel(d, timeZone)))].join(" and ")}).
          </p>
          {shown.length ? <p>Calendars: {shown.join(", ")}</p> : null}
        </footer>
      </article>
    </div>
  );
}

interface Day {
  day: string;
  entries: DayEntry[];
}
interface Drawn {
  days: Day[];
  timeZone: string;
  hours: Clock;
  viewerId: string;
}

/** Up to a week: a table, so the days' names are at the top of every page it runs to. */
function Columns({ days, timeZone, hours, viewerId }: Drawn) {
  return (
    <table className="mt-3 w-full table-fixed border-collapse text-xs leading-4">
      <thead>
        <tr>
          {days.map(({ day }) => (
            <th key={day} scope="col" className="border border-neutral-400 px-1.5 py-1 text-left text-sm font-semibold">
              {weekday(day)} {Number(day.slice(8))}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          {days.map(({ day, entries }) => (
            <td key={day} data-printed-day={day} className="h-40 border border-neutral-400 px-1.5 py-1 align-top">
              {entries.length ? (
                <ul className="grid gap-2">
                  {entries.map((entry) => {
                    const { label, title, note, struck } = saidOn(entry, day, viewerId);
                    return (
                      <li key={entry.id} data-printed-item className="break-inside-avoid">
                        <span className="block font-medium tabular-nums">{whenOn(entry, day, timeZone, hours)} </span>
                        {label ? <span className="block font-semibold">{label} </span> : null}
                        <span className={`block text-[13px] leading-[17px] ${struck ? "line-through" : ""}`}>{title} </span>
                        {note ? <span className="block text-neutral-600">{note}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <span className="sr-only">Nothing</span>
              )}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

/** A longer view: the days that have something, each a table, so a day that runs on to another page says its date there too. */
function List({ days, timeZone, hours, viewerId }: Drawn) {
  const listed = days.filter((d) => d.entries.length > 0);
  if (listed.length === 0) return <p className="py-10 text-center text-sm">Nothing on these days.</p>;
  return listed.map(({ day, entries }) => (
    <table key={day} data-printed-day={day} className="w-full break-inside-avoid border-b border-neutral-300 text-sm last:border-b-0">
      <thead>
        <tr>
          <th colSpan={2} className="pt-2.5 pb-1 text-left font-semibold">
            <h2>{longDay(day)}</h2>
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => {
          const { label, title, note, struck } = saidOn(entry, day, viewerId);
          return (
            <tr key={entry.id} data-printed-item className="break-inside-avoid align-top">
              <td className="w-40 pr-4 pb-2 tabular-nums">{whenOn(entry, day, timeZone, hours)} </td>
              <td className="pb-2">
                {label ? <span className="font-semibold">{label}: </span> : null}
                <span className={struck ? "line-through" : undefined}>{title} </span>
                {note ? <span className="block text-xs text-neutral-600">{note}</span> : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  ));
}

/** A task is due at a time; everything else is on for one. */
function whenOn(entry: DayEntry, day: string, timeZone: string, hours: Clock): string {
  return entry.type === "task" ? `Due ${clockLabel(wallMinutes(new Date(entry.task.dueAt), timeZone), hours)}` : timeOn(entry, day, timeZone, hours);
}

/** What an entry says on paper: what the screen's colours, icons and stripes say, in words. */
function saidOn(entry: DayEntry, day: string, viewerId: string): { label: string | null; title: string; note: string; struck: boolean } {
  if (entry.type === "busy") return { label: null, title: "Busy", note: entry.busy.who.name, struck: false };
  if (entry.type === "task") {
    const { task } = entry;
    return { label: task.done ? "Task, done" : "Task", title: task.title, note: task.matter?.name ?? task.client?.name ?? "", struck: task.done };
  }
  const { event } = entry;
  const done = Boolean(event.deadline?.done);
  const declined = event.myResponse === "no";
  const { n, of } = dayOf(entry, day);
  const kind = KIND[event.kind].label;
  // "Hearing: motion to compel" has said it's a hearing.
  const saysKind = new RegExp(`^${kind}\\b`, "i").test(event.title);
  const note = [
    event.matter?.name ?? event.client?.name,
    event.location ?? (event.videoUrl ? "Video call" : null),
    event.organizer.id === viewerId ? null : event.organizer.name,
    declined ? "You declined" : event.myResponse === "needs_action" ? "You haven't answered" : null,
  ].filter(Boolean);
  // A critical deadline not yet confirmed says so on paper too (Slice 7a).
  const review = event.deadline?.review;
  const unverified = review && !done && review.state !== "confirmed" ? REVIEW_LABEL[review.state].toLowerCase() : null;
  const label = done ? `${kind}, done` : unverified ? `${kind}, ${unverified}` : event.kind === "meeting" || saysKind ? null : kind;
  return { label, title: of > 1 ? `${event.title} (day ${n} of ${of})` : event.title, note: note.join(", "), struck: done || declined };
}
