import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { HubspotImport, HubspotImportSkeleton } from "@/components/crm/hubspot-import";
import { ImportsCrumbs } from "@/components/crm/import-history";
import { RecordIndex } from "@/components/crm/record-index";
import { EmptyState } from "@/components/ui";
import { connectableTool } from "@/lib/integrations/settings";
import { hubspotSetup } from "@/server/crm/hubspot-setup";

export const metadata: Metadata = { title: "Bring in from HubSpot" };

/** Reading HubSpot goes through this page's actions, and a big account takes a while. */
export const maxDuration = 300;

/** HubSpot's companies and contacts, brought into Clients. Reached from HubSpot's page in Integrations, or from Import. */
export default function HubspotImportPage() {
  if (!connectableTool("hubspot", process.env)) notFound();
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Bring in from HubSpot">
      <ImportsCrumbs run="HubSpot" />
      <Suspense fallback={<HubspotImportSkeleton />}>
        <Loader />
      </Suspense>
    </RecordIndex>
  );
}

const TROUBLE = {
  off: ["HubSpot can't be used here", "It isn't turned on for this copy of Spector."],
  not_connected: ["HubSpot isn't connected", "Connect it from Integrations on the chat box, then come back here."],
  expired: ["HubSpot stopped accepting the connection", "Open HubSpot in Integrations on the chat box and connect it again."],
  failed: ["HubSpot didn't answer", "Nothing was brought in. Reload the page to try again."],
  not_allowed: ["You can't bring clients in", "Only the firm's owners, admins and attorneys import clients and people."],
} as const;

async function Loader() {
  let loaded: Awaited<ReturnType<typeof hubspotSetup>>;
  try {
    loaded = await hubspotSetup();
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't open the HubSpot import", error instanceof Error ? error.name : "error");
    loaded = { ok: false, why: "failed" };
  }
  if (loaded.ok) return <HubspotImport setup={loaded.setup} />;
  const [title, said] = TROUBLE[loaded.why];
  return <EmptyState title={title}>{said}</EmptyState>;
}
