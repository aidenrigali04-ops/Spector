import { parseClientQuery, type ClientQuery } from "@spector/core";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { ProductLogo } from "@/components/brand/logos";
import {
  ClientActions,
  ClientResultsSkeleton,
  ClientsIndexFallback,
  ClientsLoadError,
  ClientsTable,
  ClientToolbar,
  ClientViewTabs,
} from "@/components/crm/clients-index";
import { CreateClientProvider } from "@/components/crm/create-client-dialog";
import { FirmPropertiesProvider } from "@/components/crm/custom-index";
import { IndexStateProvider, RecordCount, RecordIndex } from "@/components/crm/record-index";
import { SavedViews } from "@/components/crm/view-tabs";
import { viewerSeesBilling } from "@/server/billing/invoices";
import { clientCounts, clientFacets, createClientOptions, listClients, type Option } from "@/server/crm/clients";
import { indexProperties } from "@/server/crm/custom-properties";
import { canFilterInWords } from "@/server/crm/filter-words";
import { firmSegments } from "@/server/crm/filters";
import { checkHubspot, updatesMember } from "@/server/crm/hubspot-updates";
import { resolveView, tabsFor, viewsFor } from "@/server/crm/views";
import { getViewer } from "@/server/viewer";
import { connectableTool } from "@/lib/integrations/settings";
import { toSearchParams } from "@/lib/search-params";

export const metadata: Metadata = { title: "Clients" };

/**
 * Clients, modeled on HubSpot's companies index. The frame (title, actions) is static; the views,
 * filters and rows depend on the address and the firm, so each streams into a placeholder in its
 * own shape. The address is the whole state: a reload or a shared link shows the same list.
 */
export default function ClientsPage({ searchParams }: PageProps<"/clients">) {
  // Create client's choices start loading now, unawaited, so its sheet opens with them ready.
  return (
    <CreateClientProvider options={createClientOptions()}>
      <RecordIndex
        logo={<ProductLogo product="clients" size={28} />}
        title="Clients"
        count={
          <Suspense fallback={null}>
            <ClientTotal />
          </Suspense>
        }
        actions={<ClientActions />}
      >
        <Suspense fallback={<ClientsIndexFallback inWords={canFilterInWords()} />}>
          <ClientsIndex searchParams={searchParams} />
        </Suspense>
      </RecordIndex>
    </CreateClientProvider>
  );
}

async function ClientTotal() {
  const { total } = await clientCounts();
  return <RecordCount value={total} />;
}

async function ClientsIndex({
  searchParams,
}: {
  searchParams: PageProps<"/clients">["searchParams"];
}) {
  const address = toSearchParams(await searchParams);
  const [{ query, missing }, views, tabs, viewer, counts, facets, segments, own, seesBilling] = await Promise.all([
    resolveView("client", address, parseClientQuery),
    viewsFor("client"),
    tabsFor("client"),
    getViewer(),
    clientCounts(),
    clientFacets(),
    firmSegments("client"),
    indexProperties("client"),
    viewerSeesBilling(),
  ]);
  // Who they are is read before: nobody is signed in once the page has been sent. The page neither waits for it nor hears of it.
  if (connectableTool("hubspot", process.env)) after(() => checkHubspot(updatesMember(viewer)));
  return (
    <FirmPropertiesProvider defs={own.defs} members={own.members}>
      <IndexStateProvider query={query} noun={["client", "clients"]}>
        <SavedViews object="client" firm={viewer.firm.name} views={views} tabs={tabs} missing={missing}>
          <ClientViewTabs attention={counts.attention} />
          <ClientToolbar attorneys={facets.attorneys} practices={facets.practices} segments={segments.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} inWords={canFilterInWords()} />
          <Suspense fallback={<ClientResultsSkeleton cols={query.cols} view={query.view} seesBilling={seesBilling} />}>
            <ClientResults query={query} firmIsEmpty={counts.total === 0} choices={facets} seesBilling={seesBilling} />
          </Suspense>
        </SavedViews>
      </IndexStateProvider>
    </FirmPropertiesProvider>
  );
}

async function ClientResults({
  query,
  firmIsEmpty,
  choices,
  seesBilling,
}: {
  query: ClientQuery;
  firmIsEmpty: boolean;
  /** For cells edited in place: the attorneys who can be picked, and the firm's practice areas. */
  choices: { attorneys: Option[]; practices: string[] };
  seesBilling: boolean;
}) {
  let loaded: [Awaited<ReturnType<typeof listClients>>, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([listClients(query), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load clients:", error);
    return <ClientsLoadError />;
  }
  const [{ rows, total, page }, viewer] = loaded;
  return (
    <ClientsTable
      rows={rows}
      total={total}
      page={page}
      pageSize={query.pageSize}
      now={new Date().toISOString()}
      timeZone={viewer.firm.timezone}
      firmIsEmpty={firmIsEmpty}
      choices={choices}
      seesBilling={seesBilling}
    />
  );
}
