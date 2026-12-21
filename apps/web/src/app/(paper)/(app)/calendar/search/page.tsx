import { zonedParts } from "@spector/core";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { CalendarCrumbs } from "@/components/calendar/calendar-trash";
import { EventSearch } from "@/components/calendar/event-search";
import { CalendarPrefsProvider } from "@/components/calendar/prefs";
import { calendarPrefsOn } from "@/server/calendar/preferences";
import { listCalendars, type Named } from "@/server/calendar/week";
import { isPhone } from "@/server/phone";
import { asViewer } from "@/server/sql";

export const metadata: Metadata = { title: "Search the calendar" };

/**
 * The calendar's search (`/` on the calendar). The address is only the page: what's looked for stays in the tab and is
 * posted, so a client's name isn't kept in history or logs.
 */
export default function CalendarSearchPage() {
  return (
    <>
      <CalendarCrumbs here="Search" />
      <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
        <Search />
      </Suspense>
    </>
  );
}

async function Search() {
  const [request, { viewer, calendars, prefs }] = await Promise.all([
    headers(),
    asViewer(async (q, viewer) => ({ viewer, calendars: await listCalendars(q, viewer), prefs: await calendarPrefsOn(q, viewer) })),
  ]);
  // The clock is read after the session, so the page isn't prerendered around it.
  const today = zonedParts(new Date(), prefs.timeZone).date;
  const named = (group: "firm" | "matters"): Named[] => calendars.filter((c) => c.group === group).map((c) => ({ id: c.id.slice(7), name: c.name }));
  return (
    <CalendarPrefsProvider prefs={prefs}>
    <EventSearch
      key={viewer.id}
      viewerId={viewer.id}
      today={today}
      timeZone={prefs.timeZone}
      phone={isPhone(request)}
      people={named("firm")}
      matters={named("matters")}
    />
    </CalendarPrefsProvider>
  );
}
