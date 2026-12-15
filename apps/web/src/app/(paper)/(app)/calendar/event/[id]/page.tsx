import { openOccurrenceOf } from "@spector/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EventEditor, EventEditorFallback } from "@/components/calendar/event-editor";
import { eventForEdit } from "@/server/calendar/event";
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
  const [{ id }, query, viewer] = await Promise.all([params, searchParams, getViewer()]);
  const at = openOccurrenceOf(query) ?? undefined;
  const [event, members] = await Promise.all([eventForEdit(id, at), firmMembers()]);
  if (!event) notFound();
  return (
    <EventEditor key={`${event.id}@${event.occurrence ?? ""}`} event={event} timeZone={viewer.firm.timezone} members={members.map(({ id, name }) => ({ id, name }))} viewerId={viewer.id} />
  );
}
