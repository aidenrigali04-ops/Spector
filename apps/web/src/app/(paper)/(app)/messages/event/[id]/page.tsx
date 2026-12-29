import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { eventOnCalendar } from "@/server/messages/chips";
import { isId } from "@/server/messages/write";

/** An event named in a message: its card on the calendar, on the day it's on, or is next on. */
export default function MessageEventPage({ params }: PageProps<"/messages/event/[id]">) {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <Go params={params} />
    </Suspense>
  );
}

async function Go({ params }: { params: PageProps<"/messages/event/[id]">["params"] }): Promise<null> {
  const { id } = await params;
  const there = isId(id) ? await eventOnCalendar(id) : null;
  if (!there) notFound();
  redirect(there);
  return null;
}
