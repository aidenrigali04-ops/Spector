import type { Metadata } from "next";
import { Suspense } from "react";
import { LaterScreen } from "@/components/messages/later-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { savedForLater } from "@/server/messages/later";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Later" };

/** What the viewer saved, with its reminders. */
export default function SavedForLaterPage() {
  return (
    <Suspense fallback={<ViewFrame title="Later" back busy />}>
      <SavedForLater />
    </Suspense>
  );
}

async function SavedForLater() {
  const [viewer, later] = await Promise.all([getViewer(), savedForLater()]);
  return (
    <ViewFrame title="Later" back>
      <LaterScreen {...later} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />
    </ViewFrame>
  );
}
