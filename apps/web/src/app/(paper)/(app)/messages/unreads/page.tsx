import { isDirect } from "@spector/core/messages";
import type { Metadata } from "next";
import { Suspense } from "react";
import { UnreadsScreen } from "@/components/messages/unreads-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { messagesSidebar } from "@/server/messages/sidebar";
import { unreadConversations } from "@/server/messages/unreads";
import { administers, getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Unreads" };

/** Everything new in the viewer's conversations, on one page. */
export default function UnreadsPage() {
  return (
    <Suspense fallback={<ViewFrame title="Unreads" back busy />}>
      <Unreads />
    </Suspense>
  );
}

async function Unreads() {
  const [viewer, unread, sidebar] = await Promise.all([getViewer(), unreadConversations(), messagesSidebar()]);
  return (
    <UnreadsScreen
      {...unread}
      channels={sidebar.rows.flatMap((c) => (isDirect(c.kind) ? [] : [{ id: c.id, name: c.label }]))}
      me={{ id: viewer.id, name: viewer.name }}
      canModerate={administers(viewer.role)}
      timeZone={viewer.firm.timezone}
      now={new Date().toISOString()}
    />
  );
}
