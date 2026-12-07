import { parseClientQuery, type ClientQuery } from "@specter/core";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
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
import { IndexStateProvider, RecordCount, RecordIndex } from "@/components/crm/record-index";
import { clientCounts, clientFacets, createClientOptions, listClients, type Option } from "@/server/crm/clients";
import { getViewer } from "@/server/viewer";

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
        <Suspense fallback={<ClientsIndexFallback />}>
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

type SearchParams = Awaited<PageProps<"/clients">["searchParams"]>;

function toSearchParams(raw: SearchParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value])
      params.append(key, v);
  }
  return params;
}

async function ClientsIndex({
  searchParams,
}: {
  searchParams: PageProps<"/clients">["searchParams"];
}) {
  const query = parseClientQuery(toSearchParams(await searchParams));
  const [counts, facets] = await Promise.all([clientCounts(), clientFacets()]);
  return (
    <IndexStateProvider query={query}>
      <ClientViewTabs attention={counts.attention} />
      <ClientToolbar attorneys={facets.attorneys} practices={facets.practices} />
      <Suspense fallback={<ClientResultsSkeleton />}>
        <ClientResults query={query} firmIsEmpty={counts.total === 0} choices={facets} />
      </Suspense>
    </IndexStateProvider>
  );
}

async function ClientResults({
  query,
  firmIsEmpty,
  choices,
}: {
  query: ClientQuery;
  firmIsEmpty: boolean;
  /** For cells edited in place: the attorneys who can be picked, and the firm's practice areas. */
  choices: { attorneys: Option[]; practices: string[] };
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
    />
  );
}
