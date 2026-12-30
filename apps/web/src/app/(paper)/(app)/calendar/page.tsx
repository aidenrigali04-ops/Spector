import { openEventOf, openOccurrenceOf, parseCalendarQuery, zonedParts } from "@spector/core";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { CalendarView } from "@/components/calendar/calendar-page";
import { CalendarPrefsProvider } from "@/components/calendar/prefs";
import { aiFeatureOn } from "@/lib/ai-features";
import { calendarPreferences } from "@/server/calendar/preferences";
import { calendarWeek } from "@/server/calendar/week";
import { isPhone } from "@/server/phone";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Calendar" };

/**
 * Calendar, modeled on Google Calendar. The address is the state (`?view=` and `?date=` keep what's on screen;
 * `?event=` opens an event's card, as a deadline's reminder links, and `&at=` one occurrence of a repeating event).
 * It opens on the week, and on a phone on Schedule. The frame draws once the session and the person's preferences
 * (their zone, the firm's until they pick one; their week start) are known;
 * the events stream in after it.
 */
export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <Suspense fallback={<CalendarFallback />}>
      <Calendar searchParams={searchParams} />
    </Suspense>
  );
}

async function Calendar({ searchParams }: { searchParams: PageProps<"/calendar">["searchParams"] }) {
  const [params, viewer, request, prefs] = await Promise.all([searchParams, getViewer(), headers(), calendarPreferences()]);
  // The clock is read after the session, so the page isn't prerendered around it.
  const now = new Date();
  const { timeZone } = prefs;
  const today = zonedParts(now, timeZone).date;
  const phone = isPhone(request);
  const { view, date } = parseCalendarQuery(params, today, phone ? "schedule" : "week");
  const openEvent = openEventOf(params);
  const openAt = openOccurrenceOf(params);
  return (
    <CalendarPrefsProvider prefs={prefs}>
    <CalendarView
      key={viewer.id}
      view={view}
      date={date}
      phone={phone}
      today={today}
      timeZone={timeZone}
      viewerId={viewer.id}
      now={now.toISOString()}
      openEvent={openEvent}
      openAt={openAt}
      inWords={aiFeatureOn(process.env, "calendar-create")}
      prep={aiFeatureOn(process.env, "calendar-prep")}
      recap={aiFeatureOn(process.env, "meetings-recap")}
      week={calendarWeek(date, view, openEvent ? { id: openEvent, at: openAt } : null).catch(unread)}
    />
    </CalendarPrefsProvider>
  );
}

/** Days that can't be read are null: the frame stays, and offers to try again. */
function unread(error: unknown): null {
  unstable_rethrow(error);
  console.error("[spector] Couldn't read the calendar", error);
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
