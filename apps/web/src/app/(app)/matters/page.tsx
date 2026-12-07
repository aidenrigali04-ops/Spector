import { parseMatterQuery, type MatterQuery } from "@specter/core";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { CreateMatterProvider } from "@/components/crm/create-matter-sheet";
import {
  MatterActions,
  MatterResultsSkeleton,
  MattersIndexFallback,
  MattersLoadError,
  MattersTable,
  MatterToolbar,
  MatterViewTabs,
} from "@/components/crm/matters-index";
import { IndexStateProvider, RecordCount, RecordIndex } from "@/components/crm/record-index";
import { toSearchParams } from "@/lib/search-params";
import type { Option } from "@/server/crm/clients";
import { createMatterOptions, listMatters, matterFacets, mattersCount } from "@/server/crm/matters";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Matters" };

/**
 * Matters, modeled on HubSpot's deals index. The frame (title, actions) is static; the views,
 * filters and rows depend on the address and the firm, so each streams into a placeholder in its
 * own shape. The address is the whole state: a reload or a shared link shows the same list.
 */
export default function MattersPage({ searchParams }: PageProps<"/matters">) {
  // Create matter's choices start loading now, unawaited, so its sheet opens with them ready.
  return (
    <CreateMatterProvider options={createMatterOptions()}>
      <RecordIndex
        logo={<ProductLogo product="matters" size={28} />}
        title="Matters"
        count={
          <Suspense fallback={null}>
            <MatterTotal />
          </Suspense>
        }
        actions={<MatterActions />}
      >
        <Suspense fallback={<MattersIndexFallback />}>
          <MattersIndex searchParams={searchParams} />
        </Suspense>
      </RecordIndex>
    </CreateMatterProvider>
  );
}

async function MatterTotal() {
  const { total } = await mattersCount();
  return <RecordCount value={total} />;
}

async function MattersIndex({ searchParams }: { searchParams: PageProps<"/matters">["searchParams"] }) {
  const query = parseMatterQuery(toSearchParams(await searchParams));
  const [counts, facets] = await Promise.all([mattersCount(), matterFacets()]);
  return (
    <IndexStateProvider query={query}>
      <MatterViewTabs stalled={counts.stalled} />
      <MatterToolbar leads={facets.leads} practices={facets.practices} />
      <Suspense fallback={<MatterResultsSkeleton />}>
        <MatterResults query={query} firmIsEmpty={counts.total === 0} choices={{ attorneys: facets.leads, practices: facets.practices }} />
      </Suspense>
    </IndexStateProvider>
  );
}

async function MatterResults({
  query,
  firmIsEmpty,
  choices,
}: {
  query: MatterQuery;
  firmIsEmpty: boolean;
  /** For the cell edited in place: who can lead a matter. */
  choices: { attorneys: Option[]; practices: string[] };
}) {
  let loaded: [Awaited<ReturnType<typeof listMatters>>, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([listMatters(query), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load matters:", error);
    return <MattersLoadError />;
  }
  const [{ rows, total, page }, viewer] = loaded;
  return (
    <MattersTable
      rows={rows}
      total={total}
      page={page}
      pageSize={query.pageSize}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
      firmIsEmpty={firmIsEmpty}
      choices={choices}
    />
  );
}
