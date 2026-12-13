import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { ImportHistorySkeleton, ImportRunView, ImportsCrumbs } from "@/components/crm/import-history";
import { RecordIndex } from "@/components/crm/record-index";
import { EmptyState } from "@/components/ui";
import { importRun } from "@/server/crm/imports";
import { getViewer } from "@/server/viewer";

export async function generateMetadata({ params }: PageProps<"/clients/imports/[id]">): Promise<Metadata> {
  const { id } = await params;
  try {
    const opened = await importRun(id);
    return { title: opened ? `Import of ${opened.run.fileName}` : "Import not found" };
  } catch (error) {
    unstable_rethrow(error);
    return { title: "Import" };
  }
}

/** One import: its rows by outcome, the rows not imported to download, and Undo import. */
export default function ImportRunPage({ params }: PageProps<"/clients/imports/[id]">) {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title="Import history">
      <Suspense fallback={<ImportHistorySkeleton />}>
        <ImportRunLoader params={params} />
      </Suspense>
    </RecordIndex>
  );
}

async function ImportRunLoader({ params }: Pick<PageProps<"/clients/imports/[id]">, "params">) {
  const { id } = await params;
  let loaded: [Awaited<ReturnType<typeof importRun>>, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([importRun(id), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load an import:", error);
    return <EmptyState title="Couldn't load this import">It didn&apos;t load. Reload the page to try again.</EmptyState>;
  }
  const [opened, viewer] = loaded;
  if (!opened) notFound();
  return (
    <>
      <ImportsCrumbs run={opened.run.fileName} />
      <h2 className="px-4 pt-1 text-base font-semibold text-ink md:px-6">{opened.run.fileName}</h2>
      <ImportRunView run={opened.run} rows={opened.rows} now={new Date().toISOString()} timeZone={viewer.firm.timezone} />
    </>
  );
}
