import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityScreen } from "@/components/messages/activity-screen";
import { ViewFrame } from "@/components/messages/view-frame";
import { activityFeed } from "@/server/messages/activity";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Activity" };

/** Mentions, replies, reactions and reminders, newest first. */
export default function ActivityFeedPage() {
  return (
    <Suspense fallback={<ViewFrame title="Activity" busy />}>
      <ActivityFeed />
    </Suspense>
  );
}

async function ActivityFeed() {
  const [viewer, feed] = await Promise.all([getViewer(), activityFeed()]);
  return (
    <ViewFrame title="Activity">
      {feed ? (
        <ActivityScreen {...feed} me={viewer.id} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />
      ) : (
        <p className="px-5 py-6 text-sm text-muted">Activity is on its way. Try again in a few minutes.</p>
      )}
    </ViewFrame>
  );
}
