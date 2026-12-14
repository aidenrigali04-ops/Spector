import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { ImportHistory, ImportHistorySkeleton, ImportsCrumbs } from "@/components/crm/import-history";
import { RecordIndex } from "@/components/crm/record-index";
import { EmptyState } from "@/components/ui";
import { importHistory, type ImportRun } from "@/server/crm/imports";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Import history" };

/**
 * Import history, from the Clients and People indexes' Actions: a person's own imports, or every import in the
 * firm for its owners and admins. The frame shows at once; the list streams in.
 */
export default function ImportHistoryPage() {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Import history">
      <ImportsCrumbs />
      <p className="px-4 pt-1 text-sm text-muted md:px-6">
        Each import of clients or people, with every row&apos;s outcome. An import can be undone once.
      </p>
      <Suspense fallback={<ImportHistorySkeleton />}>
        <ImportHistoryLoader />
      </Suspense>
    </RecordIndex>
  );
}

async function ImportHistoryLoader() {
  let loaded: [ImportRun[], Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([importHistory(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load Import history:", error);
    return <EmptyState title="Couldn't load Import history">The list of imports didn&apos;t load. Reload the page to try again.</EmptyState>;
  }
  const [runs, viewer] = loaded;
  return <ImportHistory runs={runs} limited={runs.length === 200} now={new Date().toISOString()} timeZone={viewer.firm.timezone} />;
}
