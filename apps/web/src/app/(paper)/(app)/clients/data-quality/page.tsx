import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { DataQualityCrumbs, DataQualityList, DataQualitySkeleton } from "@/components/crm/data-quality";
import { RecordIndex } from "@/components/crm/record-index";
import { EmptyState } from "@/components/ui";
import { canCleanUp } from "@/server/crm/cleanup";
import { dataQuality, type DataQuality } from "@/server/crm/data-quality";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Data quality" };

/**
 * The data quality list (Task 33c), from the Clients and People indexes' Actions: formatting fixes, people at a
 * client with no role, clients gone quiet, and what Spector proposes when asked, as the signed-in person can see them. The frame shows at once;
 * the list streams in.
 */
export default function DataQualityPage() {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Data quality">
      <DataQualityCrumbs />
      <p className="px-4 pt-1 text-sm text-muted md:px-6">Suggestions to tidy the firm&apos;s clients and people. Nothing changes until you accept one.</p>
      <Suspense fallback={<DataQualitySkeleton />}>
        <DataQualityLoader />
      </Suspense>
    </RecordIndex>
  );
}

async function DataQualityLoader() {
  let loaded: [DataQuality, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([dataQuality(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the data quality list:", error);
    return <EmptyState title="Couldn't load the data quality list">The list didn&apos;t load. Reload the page to try again.</EmptyState>;
  }
  const [data, viewer] = loaded;
  return <DataQualityList data={data} now={new Date().toISOString()} timeZone={viewer.firm.timezone} looks={canCleanUp()} />;
}
