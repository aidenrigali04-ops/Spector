import type { Metadata } from "next";
import { Suspense } from "react";
import { AccessSettings } from "@/components/access/access-settings";
import { accessPageOn } from "@/server/access";
import { asViewer } from "@/server/sql";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";

export const metadata: Metadata = { title: "Access" };

export default function AccessPage() {
  return (
    <>
      <SettingsHeader title="Access">
        Who can open which matter and client beyond its team: requests waiting for you, shares that end on a day, and the
        firm&apos;s review of who sees each client.
      </SettingsHeader>
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const viewer = await getViewer();
  const admin = administers(viewer.role);
  const page = await asViewer((q) => accessPageOn(q, { id: viewer.id, firmId: viewer.firm.id, admin }));
  return <AccessSettings page={page} firmId={viewer.firm.id} timeZone={viewer.firm.timezone} />;
}
