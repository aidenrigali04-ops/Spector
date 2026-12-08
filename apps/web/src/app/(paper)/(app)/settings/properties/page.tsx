import type { Metadata } from "next";
import { Suspense } from "react";
import { firmProperties } from "@/server/crm/custom-properties";
import { administers, getViewer } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";
import { PropertiesSettings } from "./properties-settings";

export const metadata: Metadata = { title: "Properties" };

export default function PropertiesPage() {
  return (
    <Suspense
      fallback={
        <>
          <SettingsHeader title="Properties">
            The firm&apos;s own fields on clients, people and matters. Every record has them in All properties, and Record layouts picks those its About card shows.
          </SettingsHeader>
          <TableSkeleton rows={4} />
        </>
      }
    >
      <Properties />
    </Suspense>
  );
}

async function Properties() {
  const [viewer, client, person, matter] = await Promise.all([getViewer(), firmProperties("client"), firmProperties("person"), firmProperties("matter")]);
  return <PropertiesSettings properties={{ client, person, matter }} canManage={administers(viewer.role)} />;
}
