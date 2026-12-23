import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MeetingPage } from "@/components/meetings/meeting-page";
import { firmMembers } from "@/server/crm/members";
import { meetingDetail } from "@/server/meetings/queries";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Meeting" };

/** One meeting and its notes. A meeting the person can't open is "not found", the same as a missing one. */
export default function MeetingDetailPage({ params }: PageProps<"/meetings/[id]">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-6 h-96 w-full max-w-[760px] animate-pulse rounded-lg bg-surface" aria-busy />}>
      <Meeting params={params} />
    </Suspense>
  );
}

async function Meeting({ params }: Pick<PageProps<"/meetings/[id]">, "params">) {
  const [{ id }, viewer] = await Promise.all([params, getViewer()]);
  const [meeting, members] = await Promise.all([meetingDetail(id), firmMembers()]);
  if (!meeting) notFound();
  // The clock is read after the session, so the page isn't prerendered around it.
  return <MeetingPage key={meeting.id} meeting={meeting} now={new Date().toISOString()} viewerId={viewer.id} members={members.map(({ id: memberId, name }) => ({ id: memberId, name }))} />;
}
