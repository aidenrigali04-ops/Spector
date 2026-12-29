import { isDirect, waitingIn } from "@spector/core/messages";
import { Suspense } from "react";
import { AskProvider } from "@/components/messages/ask";
import { Connection } from "@/components/messages/connection";
import { LiveProvider } from "@/components/messages/live";
import { MessagesRail, Rail } from "@/components/messages/messages-rail";
import { NamesProvider } from "@/components/messages/names";
import { SearchProvider } from "@/components/messages/search-box";
import { MessagesSidebar } from "@/components/messages/sidebar";
import { TitleCount } from "@/components/messages/title-count";
import { badges } from "@/server/messages/activity";
import { firmPeople } from "@/server/messages/people";
import { messagePrefs } from "@/server/messages/prefs";
import { messagesSidebar } from "@/server/messages/sidebar";
import { getViewer } from "@/server/viewer";

/**
 * Messages, modeled on Slack: its own narrow rail, the sidebar of channels and direct messages, and the open
 * conversation. The frame is static; what's yours in the rail and the sidebar streams in beside it. On a phone one of
 * them shows at a time: at /messages/home the sidebar takes the whole width, which leaves the page beside it none.
 */
export default function MessagesLayout({ children }: LayoutProps<"/messages">) {
  return (
    <LiveProvider>
      <NamesProvider>
        <SearchProvider>
          <AskProvider>
            <Suspense fallback={null}>
              <Connection />
            </Suspense>
            <TitleCount />
            <div className="flex min-h-0 flex-1 max-md:flex-col">
              <Suspense fallback={<Rail />}>
                <RailLoader />
              </Suspense>
              <div className="flex min-h-0 min-w-0 flex-1 max-md:overflow-clip">
                <Suspense fallback={<SidebarSkeleton />}>
                  <SidebarLoader />
                </Suspense>
                <div className="flex min-w-0 flex-1 flex-col">{children}</div>
              </div>
            </div>
          </AskProvider>
        </SearchProvider>
      </NamesProvider>
    </LiveProvider>
  );
}

async function RailLoader() {
  const [viewer, data, counts] = await Promise.all([getViewer(), messagesSidebar(), badges()]);
  const dms = data.rows.reduce((n, r) => (isDirect(r.kind) ? n + waitingIn(r) : n), 0);
  return <MessagesRail me={{ id: viewer.id, name: viewer.name }} counts={{ ...counts, dms }} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}

async function SidebarLoader() {
  const [viewer, data, prefs, counts, people] = await Promise.all([getViewer(), messagesSidebar(), messagePrefs(), badges(), firmPeople()]);
  return <MessagesSidebar firmName={viewer.firm.name} data={data} prefs={prefs} unreadThreads={counts.threads} due={counts.due} people={people} me={viewer.id} />;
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
