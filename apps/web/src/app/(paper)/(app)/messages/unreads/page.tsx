import type { Metadata } from "next";
import { Suspense } from "react";
import { UnreadsScreen } from "@/components/messages/unreads-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { aiFeatureOn } from "@/lib/ai-features";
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
  const [viewer, unread] = await Promise.all([getViewer(), unreadConversations()]);
  return (
    <UnreadsScreen
      {...unread}
      me={{ id: viewer.id, name: viewer.name }}
      canModerate={administers(viewer.role)}
      timeZone={viewer.firm.timezone}
      now={new Date().toISOString()}
      catchUp={aiFeatureOn(process.env, "messages-catch-up")}
    />
  );
}
