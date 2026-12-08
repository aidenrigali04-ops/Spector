import { matterQueryToParams, parseMatterQuery, type MatterQuery } from "@spector/core";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { CreateMatterProvider } from "@/components/crm/create-matter-sheet";
import { MatterBoardSkeleton, MattersBoard } from "@/components/crm/matters-board";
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
import { getBoard } from "@/server/crm/board";
import type { Option } from "@/server/crm/clients";
import { createMatterOptions, listMatters, matterFacets, mattersCount } from "@/server/crm/matters";
import { administers, getViewer } from "@/server/viewer";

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
  const [counts, facets, viewer] = await Promise.all([mattersCount(), matterFacets(), getViewer()]);
  return (
    <IndexStateProvider query={query}>
      <MatterViewTabs stalled={counts.stalled} />
      <MatterToolbar
        leads={facets.leads}
        practices={facets.practices}
        pipelines={facets.pipelines}
        canEditStages={administers(viewer.role)}
        timeZone={viewer.firm.timezone}
      />
      {/* Keyed apart, so switching layouts shows the other's shape at once rather than holding the old one. */}
      {query.layout === "board" ? (
        <Suspense key="board" fallback={<MatterBoardSkeleton />}>
          <BoardResults query={query} choices={{ attorneys: facets.leads, practices: facets.practices }} />
        </Suspense>
      ) : (
        <Suspense key="table" fallback={<MatterResultsSkeleton />}>
          <MatterResults query={query} firmIsEmpty={counts.total === 0} choices={{ attorneys: facets.leads, practices: facets.practices }} />
        </Suspense>
      )}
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

/** The board: a column for each stage of the pipeline the address names, with the index's filters. */
async function BoardResults({ query, choices }: { query: MatterQuery; choices: { attorneys: Option[]; practices: string[] } }) {
  let loaded: [Awaited<ReturnType<typeof getBoard>>, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([getBoard(query), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the board:", error);
    return <MattersLoadError />;
  }
  const [board, viewer] = loaded;
  return (
    <MattersBoard
      // Another pipeline or filter is another board: what this one loaded and moved starts over.
      key={matterQueryToParams(query).toString()}
      board={board}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
      choices={choices}
    />
  );
}
