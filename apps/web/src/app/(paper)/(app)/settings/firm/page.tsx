import type { Metadata } from "next";
import { Suspense } from "react";
import { ROLE_LABELS, getViewer } from "@/server/viewer";
import { DetailList, SettingsHeader, TableSkeleton } from "../settings-ui";

export const metadata: Metadata = { title: "Firm settings" };

export default function FirmSettingsPage() {
  return (
    <>
      <SettingsHeader title="Firm">
        Your firm&apos;s name and time zone. The time zone dates deadlines, the calendar and every log.
      </SettingsHeader>
      <Suspense fallback={<TableSkeleton rows={3} />}>
        <FirmDetails />
      </Suspense>
    </>
  );
}

async function FirmDetails() {
  const viewer = await getViewer();
  return (
    <DetailList
      rows={[
        { label: "Name", value: viewer.firm.name },
        { label: "Time zone", value: viewer.firm.timezone.replaceAll("_", " ") },
        { label: "Your role", value: ROLE_LABELS[viewer.role] },
      ]}
    />
  );
}
