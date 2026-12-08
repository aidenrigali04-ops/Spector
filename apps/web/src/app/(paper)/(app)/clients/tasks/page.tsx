import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { MyTasks, MyTasksLoadError, MyTasksSkeleton } from "@/components/crm/my-tasks";
import { firmMembers } from "@/server/crm/members";
import { listMyTasks, mattersByClient, type MyTask } from "@/server/crm/tasks";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "My tasks" };

/**
 * My tasks, as HubSpot's task list: what's assigned to you on any client, open ones grouped by when
 * they're due (in the firm's days), and the ones you finished. The view is in the address.
 */
export default function MyTasksPage({ searchParams }: PageProps<"/clients/tasks">) {
  return (
    <Suspense fallback={<MyTasksSkeleton />}>
      <MyTasksLoader searchParams={searchParams} />
    </Suspense>
  );
}

async function MyTasksLoader({ searchParams }: Pick<PageProps<"/clients/tasks">, "searchParams">) {
  const { view } = await searchParams;
  const completed = view === "completed";
  let loaded: [MyTask[], MyTask[], Awaited<ReturnType<typeof getViewer>>, Awaited<ReturnType<typeof firmMembers>>];
  try {
    loaded = await Promise.all([listMyTasks("open"), completed ? listMyTasks("done") : Promise.resolve([]), getViewer(), firmMembers()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load My tasks:", error);
    return <MyTasksLoadError />;
  }
  const [open, done, viewer, members] = loaded;
  const shown = completed ? done : open;
  // Editing a task offers its client's matters for About.
  let matters: Awaited<ReturnType<typeof mattersByClient>> = {};
  try {
    matters = await mattersByClient([...new Set(shown.flatMap((t) => (t.client ? [t.client.id] : [])))]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the matters for My tasks:", error);
  }
  return (
    <MyTasks
      view={completed ? "completed" : "open"}
      open={open}
      done={done}
      matters={matters}
      members={members.map((m) => ({ id: m.id, name: m.name }))}
      viewerId={viewer.id}
      timeZone={viewer.firm.timezone}
      now={new Date().toISOString()}
    />
  );
}
