import { parsePersonQuery, type PersonQuery } from "@spector/core";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import {
  PeopleActions,
  PeopleIndexFallback,
  PeopleLoadError,
  PeopleResultsSkeleton,
  PeopleTable,
  PeopleToolbar,
  PeopleViewTabs,
} from "@/components/crm/people-index";
import { FirmPropertiesProvider } from "@/components/crm/custom-index";
import { IndexStateProvider, RecordCount, RecordIndex } from "@/components/crm/record-index";
import { SavedViews } from "@/components/crm/view-tabs";
import { toSearchParams } from "@/lib/search-params";
import { indexProperties } from "@/server/crm/custom-properties";
import { canFilterInWords } from "@/server/crm/filter-words";
import { firmSegments } from "@/server/crm/filters";
import { listPeople, peopleCount } from "@/server/crm/people";
import { resolveView, tabsFor, viewsFor } from "@/server/crm/views";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "People" };

/**
 * People, modeled on HubSpot's contacts index: the firm's client contacts, individual clients, and
 * the parties and counsel on its matters. The frame is static; the views, filters and rows depend
 * on the address, so each streams into a placeholder in its own shape. The address is the whole
 * state: a reload or a shared link shows the same list.
 */
export default function PeoplePage({ searchParams }: PageProps<"/clients/people">) {
  return (
    <RecordIndex
      logo={<ProductLogo product="clients" size={28} />}
      title="People"
      count={
        <Suspense fallback={null}>
          <PeopleTotal />
        </Suspense>
      }
      actions={<PeopleActions />}
    >
      <Suspense fallback={<PeopleIndexFallback inWords={canFilterInWords()} />}>
        <PeopleIndex searchParams={searchParams} />
      </Suspense>
    </RecordIndex>
  );
}

async function PeopleTotal() {
  return <RecordCount value={await peopleCount()} />;
}

async function PeopleIndex({ searchParams }: { searchParams: PageProps<"/clients/people">["searchParams"] }) {
  const address = toSearchParams(await searchParams);
  const [{ query, missing }, views, tabs, viewer, segments, own] = await Promise.all([
    resolveView("person", address, parsePersonQuery),
    viewsFor("person"),
    tabsFor("person"),
    getViewer(),
    firmSegments("person"),
    indexProperties("person"),
  ]);
  return (
    <FirmPropertiesProvider defs={own.defs} members={own.members}>
      <IndexStateProvider query={query} noun={["person", "people"]}>
        <SavedViews object="person" firm={viewer.firm.name} views={views} tabs={tabs} missing={missing}>
          <PeopleViewTabs />
          <PeopleToolbar segments={segments.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} inWords={canFilterInWords()} />
          <Suspense fallback={<PeopleResultsSkeleton cols={query.cols} />}>
            <PeopleResults query={query} />
          </Suspense>
        </SavedViews>
      </IndexStateProvider>
    </FirmPropertiesProvider>
  );
}

async function PeopleResults({ query }: { query: PersonQuery }) {
  let loaded: [Awaited<ReturnType<typeof listPeople>>, Awaited<ReturnType<typeof getViewer>>, number];
  try {
    loaded = await Promise.all([listPeople(query), getViewer(), peopleCount()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load people:", error);
    return <PeopleLoadError />;
  }
  const [{ rows, total, page }, viewer, everyone] = loaded;
  return (
    <PeopleTable
      rows={rows}
      total={total}
      page={page}
      pageSize={query.pageSize}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
      firmHasNoOne={everyone === 0}
    />
  );
}
