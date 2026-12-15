import { openEventOf, openOccurrenceOf, parseCalendarQuery, zonedParts } from "@spector/core";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { CalendarView } from "@/components/calendar/calendar-page";
import { calendarWeek } from "@/server/calendar/week";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Calendar" };

/**
 * Calendar, modeled on Google Calendar's week. The address is the state (`?date=` keeps the week; `?event=` opens
 * an event's card, as a deadline's reminder links, and `&at=` one occurrence of a repeating event). The frame
 * draws once the session and the firm's zone are known; the week's events stream in after it.
 */
export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <Suspense fallback={<CalendarFallback />}>
      <Calendar searchParams={searchParams} />
    </Suspense>
  );
}

async function Calendar({ searchParams }: { searchParams: PageProps<"/calendar">["searchParams"] }) {
  const [params, viewer] = await Promise.all([searchParams, getViewer()]);
  // The clock is read after the session, so the page isn't prerendered around it.
  const now = new Date();
  const timeZone = viewer.firm.timezone;
  const today = zonedParts(now, timeZone).date;
  const { date } = parseCalendarQuery(params, today);
  return (
    <CalendarView
      key={viewer.id}
      date={date}
      today={today}
      timeZone={timeZone}
      viewerId={viewer.id}
      now={now.toISOString()}
      openEvent={openEventOf(params)}
      openAt={openOccurrenceOf(params)}
      week={calendarWeek(date).catch(unread)}
    />
  );
}

/** A week that can't be read is null: the frame stays, and the grid offers to try again. */
function unread(error: unknown): null {
  unstable_rethrow(error);
  console.error("[spector] Couldn't read the calendar week", error);
  return null;
}

/** Until the session is read: the frame's shape, so nothing moves when the week arrives. */
function CalendarFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
      <header className="flex h-[53px] shrink-0 items-center gap-2 border-b border-line px-4 md:px-6">
        <ProductLogo product="calendar" size={28} />
        <h1 className="mr-2 text-xl font-semibold text-ink max-sm:sr-only">Calendar</h1>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-line md:block" />
        <div className="flex-1" />
      </div>
    </div>
  );
}
