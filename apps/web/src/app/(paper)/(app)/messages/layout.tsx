import { Suspense } from "react";
import { LiveProvider } from "@/components/messages/live";
import { MessagesRail } from "@/components/messages/messages-rail";
import { MessagesSidebar } from "@/components/messages/sidebar";
import { messagesSidebar } from "@/server/messages/sidebar";
import { getViewer } from "@/server/viewer";

/**
 * Messages, modeled on Slack: its own narrow rail, the sidebar of channels and direct messages, and the open
 * conversation. The frame is static; the sidebar streams in beside it.
 */
export default function MessagesLayout({ children }: LayoutProps<"/messages">) {
  return (
    <LiveProvider>
      <div className="flex min-h-0 flex-1">
        <MessagesRail />
        <Suspense fallback={<SidebarSkeleton />}>
          <SidebarLoader />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </LiveProvider>
  );
}

async function SidebarLoader() {
  const [viewer, data] = await Promise.all([getViewer(), messagesSidebar()]);
  return <MessagesSidebar firmName={viewer.firm.name} data={data} />;
}

function SidebarSkeleton() {
  return (
    <aside aria-busy="true" aria-label="Conversations" className="flex w-64 shrink-0 flex-col border-r border-line bg-paper max-md:hidden">
      <div className="h-[53px] shrink-0 border-b border-line" />
      <div className="flex flex-col gap-2 px-4 py-4">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className="h-4 rounded bg-surface" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
        ))}
      </div>
    </aside>
  );
}
