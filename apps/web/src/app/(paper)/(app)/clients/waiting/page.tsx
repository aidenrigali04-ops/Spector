import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { MyTasksLoadError, MyTasksSkeleton } from "@/components/crm/my-tasks";
import { WaitingListView } from "@/components/crm/waiting-list";
import { parseWaitingQuery, waitingList } from "@/server/crm/follow-through";
import { firmMembers } from "@/server/crm/members";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Waiting on" };

/** The firm's waiting list and promises (M1 Slice 8). The tab and the matter are in the address. */
export default function WaitingPage({ searchParams }: PageProps<"/clients/waiting">) {
  return (
    <Suspense fallback={<MyTasksSkeleton />}>
      <WaitingLoader searchParams={searchParams} />
    </Suspense>
  );
}

async function WaitingLoader({ searchParams }: Pick<PageProps<"/clients/waiting">, "searchParams">) {
  const query = parseWaitingQuery(await searchParams);
  let loaded: [Awaited<ReturnType<typeof waitingList>>, Awaited<ReturnType<typeof getViewer>>, Awaited<ReturnType<typeof firmMembers>>];
  try {
    loaded = await Promise.all([waitingList(query), getViewer(), firmMembers()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the waiting list:", error);
    return <MyTasksLoadError />;
  }
  const [list, viewer, members] = loaded;
  return (
    <WaitingListView
      tab={query.tab}
      list={list}
      review={Boolean(query.review)}
      members={members.map((m) => ({ id: m.id, name: m.name }))}
      canReview={viewer.role === "owner" || viewer.role === "admin" || viewer.role === "attorney"}
      timeZone={viewer.firm.timezone}
      now={new Date().toISOString()}
    />
  );
}
