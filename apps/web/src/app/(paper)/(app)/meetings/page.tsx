import { parseMeetingsAddress } from "@spector/core/meetings";
import type { Metadata } from "next";
import { Suspense } from "react";
import { MeetingsHome } from "@/components/meetings/meetings-home";
import { meetingsHome } from "@/server/meetings/home";

export const metadata: Metadata = { title: "Meetings" };

/**
 * Meetings home (redesign R1): Coming up from the calendar, then past meetings by day, with the Meetings sidebar.
 * A folder is `?in=shared|mine|unfiled` or `?matter=<id>`; a search is `?q=`.
 */
export default function MeetingsPage({ searchParams }: PageProps<"/meetings">) {
  return (
    <Suspense fallback={<MeetingsFallback />}>
      <Meetings searchParams={searchParams} />
    </Suspense>
  );
}

async function Meetings({ searchParams }: Pick<PageProps<"/meetings">, "searchParams">) {
  const { folder, q } = parseMeetingsAddress(await searchParams);
  const data = await meetingsHome(folder, q);
  return <MeetingsHome data={data} folder={folder} q={q} />;
}

function MeetingsFallback() {
  return (
    <div className="flex min-h-0 flex-1" aria-busy>
      <div className="hidden w-60 shrink-0 border-r border-line md:block" />
      <div className="mx-auto w-full max-w-[780px] px-4 pt-7 md:px-10">
        <div className="h-8 w-40 animate-pulse rounded bg-surface-strong" />
        <div className="mt-5 h-48 animate-pulse rounded-xl bg-surface" />
      </div>
    </div>
  );
}
