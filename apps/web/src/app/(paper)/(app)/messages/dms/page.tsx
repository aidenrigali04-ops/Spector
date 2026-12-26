import type { Metadata } from "next";
import { Suspense } from "react";
import { DirectScreen } from "@/components/messages/direct-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { directMessages, firmPeople } from "@/server/messages/people";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Direct messages" };

/** Direct and group messages, the latest first. */
export default function DirectMessagesPage() {
  return (
    <Suspense fallback={<ViewFrame title="Direct messages" busy />}>
      <DirectMessages />
    </Suspense>
  );
}

async function DirectMessages() {
  const [viewer, rows, people] = await Promise.all([getViewer(), directMessages(), firmPeople()]);
  return <DirectScreen rows={rows} people={people} me={viewer.id} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
