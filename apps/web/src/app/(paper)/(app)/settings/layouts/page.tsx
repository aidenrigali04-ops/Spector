import type { Metadata } from "next";
import { Suspense } from "react";
import { firmProperties } from "@/server/crm/custom-properties";
import { recordLayout } from "@/server/crm/layouts";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";
import { LayoutSettings } from "./layout-settings";

export const metadata: Metadata = { title: "Record layouts" };

export default function LayoutsPage() {
  return (
    <Suspense
      fallback={
        <>
          <SettingsHeader title="Record layouts">
            Which of the firm&apos;s own properties a record&apos;s About card shows, and in what order. Spector&apos;s own come first, and every property is
            one click away in All properties.
          </SettingsHeader>
          <TableSkeleton rows={4} />
        </>
      }
    >
      <Layouts />
    </Suspense>
  );
}

async function Layouts() {
  const [viewer, client, person, matter, clientLayout, personLayout, matterLayout] = await Promise.all([
    getViewer(),
    firmProperties("client"),
    firmProperties("person"),
    firmProperties("matter"),
    recordLayout("client"),
    recordLayout("person"),
    recordLayout("matter"),
  ]);
  return (
    <LayoutSettings
      properties={{ client, person, matter }}
      layouts={{ client: clientLayout, person: personLayout, matter: matterLayout }}
      canManage={administers(viewer.role)}
    />
  );
}
