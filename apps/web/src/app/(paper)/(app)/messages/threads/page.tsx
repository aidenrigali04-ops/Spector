import { isDirect } from "@spector/core/messages";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ThreadsScreen } from "@/components/messages/threads-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { messagesSidebar } from "@/server/messages/sidebar";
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
  const [viewer, followed, sidebar] = await Promise.all([getViewer(), followedThreads(), messagesSidebar()]);
  return (
    <ViewFrame title="Threads" back>
      <ThreadsScreen
        {...followed}
        channels={sidebar.rows.flatMap((c) => (isDirect(c.kind) ? [] : [{ id: c.id, name: c.label }]))}
        me={{ id: viewer.id, name: viewer.name }}
        canModerate={administers(viewer.role)}
        timeZone={viewer.firm.timezone}
        now={new Date().toISOString()}
      />
    </ViewFrame>
  );
}
