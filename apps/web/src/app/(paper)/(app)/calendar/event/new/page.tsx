import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { EventEditor, EventEditorFallback } from "@/components/calendar/event-editor";
import { copyOf, newEvent } from "@/components/calendar/event-form";
import { CalendarPrefsProvider } from "@/components/calendar/prefs";
import { aiFeatureOn } from "@/lib/ai-features";
import { calendarPreferences } from "@/server/calendar/preferences";
import { eventForEdit, matterLink } from "@/server/calendar/event";
import { firmMembers } from "@/server/crm/members";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "New event" };

/**
 * A new event in the full editor. The address carries what quick create had, or what the c key asks for
 * (`?start=&end=&allDay=&title=&kind=&location=&description=&matter=&guest=`, a guest once each); what's missing starts at the next half hour.
 * `?copy=<id>&at=<key>` is Duplicate on an event's card: a copy of an event the person can read (Slice 6).
 */
export default function NewEventPage({ searchParams }: PageProps<"/calendar/event/new">) {
  return (
    <Suspense fallback={<EventEditorFallback />}>
      <NewEvent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewEvent({ searchParams }: Pick<PageProps<"/calendar/event/new">, "searchParams">) {
  const [params, viewer, prefs] = await Promise.all([searchParams, getViewer(), calendarPreferences()]);
  // The clock is read after the session, so the page isn't prerendered around it.
  const now = new Date();
  const { timeZone } = prefs;
  // A matter that can't be read leaves the event without one; it never stops the event being made.
  const copy = typeof params.copy === "string" ? params.copy : undefined;
  const at = typeof params.at === "string" ? params.at : undefined;
  const [linked, members, original] = await Promise.all([
    matterLink(params.matter).catch((error: unknown) => {
      unstable_rethrow(error);
      console.error("[spector] Couldn't read a new event's matter", error);
      return null;
    }),
    firmMembers(),
    // One that can't be read, or a deadline, opens a new event as if nothing were copied.
    copy ? eventForEdit(copy, at) : Promise.resolve(null),
  ]);
  const named = members.map(({ id, name }) => ({ id, name }));
  const me = { id: viewer.id, name: viewer.name };
  const event = (original && copyOf(original, me)) ?? { ...newEvent(params, now, timeZone, me, named), ...linked };
  return (
    <CalendarPrefsProvider prefs={prefs}>
      <EventEditor key={JSON.stringify(params)} event={event} timeZone={timeZone} members={named} viewerId={viewer.id} inWords={aiFeatureOn(process.env, "calendar-create")} />
    </CalendarPrefsProvider>
  );
}
