import { calendarHref, parseCalendarQuery, zonedParts } from "@spector/core";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { PrintedCalendar } from "@/components/calendar/printed-calendar";
import { calendarPreferences } from "@/server/calendar/preferences";
import { calendarWeek } from "@/server/calendar/week";
import { isPhone } from "@/server/phone";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Print calendar", robots: { index: false } };

/** The calendar's days on paper, on a page with no sidebar so it prints clean: the view and date its address names. */
export default function PrintCalendarPage({ searchParams }: PageProps<"/calendar/print">) {
  return (
    <Suspense fallback={null}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({ searchParams }: { searchParams: PageProps<"/calendar/print">["searchParams"] }) {
  const [params, viewer, request, prefs] = await Promise.all([searchParams, getViewer(), headers(), calendarPreferences()]);
  // The clock is read after the session, so the page isn't prerendered around it.
  const today = zonedParts(new Date(), prefs.timeZone).date;
  const asked = parseCalendarQuery(params, today);
  return (
    <PrintedCalendar
      week={await calendarWeek(asked.date, asked.view)}
      view={asked.view}
      back={calendarHref(asked, { today, home: isPhone(request) ? "schedule" : "week" })}
      firm={viewer.firm.name}
      viewer={{ id: viewer.id, name: viewer.name }}
    />
  );
}
