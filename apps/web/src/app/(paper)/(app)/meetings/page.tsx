import { parseMeetingView } from "@spector/core/meetings";
import type { Metadata } from "next";
import { Suspense } from "react";
import { MeetingsHome } from "@/components/meetings/meetings-home";
import { listMeetings } from "@/server/meetings/queries";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Meetings" };

/** Meetings (M7, slice 1): Upcoming, Needs review and Completed. The view is `?view=`. */
export default function MeetingsPage({ searchParams }: PageProps<"/meetings">) {
  return (
    <Suspense fallback={<MeetingsFallback />}>
      <Meetings searchParams={searchParams} />
    </Suspense>
  );
}

async function Meetings({ searchParams }: Pick<PageProps<"/meetings">, "searchParams">) {
  const [query, viewer] = await Promise.all([searchParams, getViewer()]);
  const view = parseMeetingView(query.view);
  const { meetings, counts } = await listMeetings(view);
  return <MeetingsHome view={view} counts={counts} meetings={meetings} timeZone={viewer.firm.timezone} />;
}

function MeetingsFallback() {
  return (
    <div className="mx-auto w-full max-w-[860px] px-4 pt-4 md:px-8" aria-busy>
      <div className="h-8 w-40 animate-pulse rounded bg-surface-strong" />
      <div className="mt-6 h-64 animate-pulse rounded-lg bg-surface" />
    </div>
  );
}
