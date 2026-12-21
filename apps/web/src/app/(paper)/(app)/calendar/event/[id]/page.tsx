import { openOccurrenceOf } from "@spector/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EventEditor, EventEditorFallback } from "@/components/calendar/event-editor";
import { CalendarPrefsProvider } from "@/components/calendar/prefs";
import { eventForEdit } from "@/server/calendar/event";
import { calendarPreferences } from "@/server/calendar/preferences";
import { firmMembers } from "@/server/crm/members";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Event" };

/**
 * An event in the full editor: its organizer (and a deadline's responsible and backup attorneys) edit it; anyone
 * else who can read it sees it read-only. One occurrence of a repeating event is `?at=` its original start.
 */
export default function EventPage({ params, searchParams }: PageProps<"/calendar/event/[id]">) {
  return (
    <Suspense fallback={<EventEditorFallback />}>
      <Event params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Event({ params, searchParams }: Pick<PageProps<"/calendar/event/[id]">, "params" | "searchParams">) {
  const [{ id }, query, viewer, prefs] = await Promise.all([params, searchParams, getViewer(), calendarPreferences()]);
  const at = openOccurrenceOf(query) ?? undefined;
  const [event, members] = await Promise.all([eventForEdit(id, at), firmMembers()]);
  if (!event) notFound();
  return (
    <CalendarPrefsProvider prefs={prefs}>
      <EventEditor key={`${event.id}@${event.occurrence ?? ""}`} event={event} timeZone={prefs.timeZone} members={members.map(({ id, name }) => ({ id, name }))} viewerId={viewer.id} />
    </CalendarPrefsProvider>
  );
}
