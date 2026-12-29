import { parseDocsHomeQuery, type DocsHomeQuery } from "@spector/core/docs";
import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { CreateClientProvider } from "@/components/crm/create-client-dialog";
import { IndexStateProvider } from "@/components/crm/record-index";
import {
  DocsHome,
  DocsHomeLoadError,
  DocsHomeSkeleton,
  RecentsLoadError,
  RecentsSkeleton,
} from "@/components/docs/docs-home";
import { Recents } from "@/components/docs/recents";
import {
  docsFilterLabels,
  firmHasClients,
  listRecentDocuments,
  listTemplates,
  type HomeTemplate,
} from "@/server/docs/queries";
import { toSearchParams } from "@/lib/search-params";
import { createClientOptions, type CreateClientOptions } from "@/server/crm/clients";
import { aiFeatureOn } from "@/lib/ai-features";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Docs" };

/**
 * The Docs home, modeled on Google Docs': search, "Start a new document", then recent documents.
 * The search, the strip and the templates come first; the recents stream in below them. The address
 * holds the search, filters, sort and layout, so a reload or a shared link shows the same list.
 */
export default function DocsPage({ searchParams }: PageProps<"/docs">) {
  return (
    <Suspense fallback={<DocsHomeSkeleton />}>
      <DocsHomeLoader searchParams={searchParams} />
    </Suspense>
  );
}

/** Create client's choices where the home won't offer it: nothing to read. */
const NO_CREATE_CLIENT: CreateClientOptions = { attorneys: [], practices: [], viewerId: "", form: "unpublished", forms: [] };

async function DocsHomeLoader({ searchParams }: Pick<PageProps<"/docs">, "searchParams">) {
  const query = parseDocsHomeQuery(toSearchParams(await searchParams));
  let loaded: [Awaited<ReturnType<typeof getViewer>>, HomeTemplate[], boolean];
  try {
    loaded = await Promise.all([getViewer(), listTemplates(), firmHasClients()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the Docs home:", error);
    return <DocsHomeLoadError />;
  }
  const [viewer, templates, hasClients] = loaded;
  // A firm with no client yet can add one from here, since every document is filed under one. The
  // provider is always there, so the page keeps its shape (and an open dialog) when that changes.
  return (
    <CreateClientProvider
      options={hasClients ? Promise.resolve(NO_CREATE_CLIENT) : createClientOptions()}
    >
      <IndexStateProvider query={query} noun={["document", "documents"]}>
        <DocsHome
          viewerId={viewer.id}
          templates={templates}
          mayApprove={viewer.role === "owner" || viewer.role === "admin"}
          hasClients={hasClients}
          drafts={aiFeatureOn(process.env, "docs-draft")}
        >
          <Suspense fallback={<RecentsSkeleton />}>
            <RecentsLoader query={query} />
          </Suspense>
        </DocsHome>
      </IndexStateProvider>
    </CreateClientProvider>
  );
}

async function RecentsLoader({ query }: { query: DocsHomeQuery }) {
  let loaded: [
    Awaited<ReturnType<typeof listRecentDocuments>>,
    Awaited<ReturnType<typeof docsFilterLabels>>,
  ];
  try {
    loaded = await Promise.all([listRecentDocuments(query), docsFilterLabels(query)]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load recent documents:", error);
    return <RecentsLoadError />;
  }
  const [{ docs, more }, labels] = loaded;
  return <Recents docs={docs} more={more} labels={labels} />;
}
