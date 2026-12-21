import type { Metadata } from "next";
import { Suspense } from "react";
import { NewMeeting } from "@/components/meetings/new-meeting";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "New meeting" };

/** Starts a meeting: a title, a time and, if it's for one, a client or matter. */
export default function NewMeetingPage() {
  return (
    <Suspense fallback={<div className="mx-auto mt-6 h-80 w-full max-w-[640px] animate-pulse rounded-lg bg-surface" aria-busy />}>
      <New />
    </Suspense>
  );
}

async function New() {
  const viewer = await getViewer();
  // The clock is read after the session, so the page isn't prerendered around it.
  return <NewMeeting now={new Date().toISOString()} timeZone={viewer.firm.timezone} />;
}
