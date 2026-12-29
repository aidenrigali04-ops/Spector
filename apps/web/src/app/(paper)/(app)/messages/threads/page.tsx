import type { Metadata } from "next";
import { Suspense } from "react";
import { ThreadsScreen } from "@/components/messages/threads-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { followedThreads } from "@/server/messages/threads";
import { administers, getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Threads" };

/** Every thread the viewer follows, with what is new in each. */
export default function ThreadsPage() {
  return (
    <Suspense fallback={<ViewFrame title="Threads" back busy />}>
      <Threads />
    </Suspense>
  );
}

async function Threads() {
  const [viewer, followed] = await Promise.all([getViewer(), followedThreads()]);
  return (
    <ViewFrame title="Threads" back>
      <ThreadsScreen
        {...followed}
        me={{ id: viewer.id, name: viewer.name }}
        canModerate={administers(viewer.role)}
        timeZone={viewer.firm.timezone}
        now={new Date().toISOString()}
      />
    </ViewFrame>
  );
}
