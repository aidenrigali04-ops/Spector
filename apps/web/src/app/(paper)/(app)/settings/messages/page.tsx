import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordsSettings } from "@/components/messages/records-settings";
import { activeHolds } from "@/server/messages/holds";
import { messageLimits } from "@/server/messages/retention";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesSettingsPage() {
  return (
    <>
      <SettingsHeader title="Messages">How long the firm keeps what&apos;s said in Messages, and the matters on legal hold.</SettingsHeader>
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Records />
      </Suspense>
    </>
  );
}

async function Records() {
  const [viewer, limits, holds] = await Promise.all([getViewer(), messageLimits(), activeHolds()]);
  if (!limits) return <p className="text-sm text-muted">These settings aren&apos;t ready yet. Try again in a few minutes.</p>;
  return <RecordsSettings limits={limits} holds={holds} manage={administers(viewer.role)} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
