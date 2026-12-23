import { parseDirectoryQuery } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LawyerResults, LawyersSkeleton } from "@/components/directory/lawyer-results";
import { isSearching, LawyerSearch, Situations } from "@/components/directory/lawyer-search";
import { SitePage } from "@/components/directory/site-page";
import { H2, LEDE, Shell, Soft } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { directoryChoices, searchChanges, searchDirectory } from "@/server/directory";

const TITLE = "Find a lawyer | Spector";
const DESCRIPTION = "Lawyers by practice area, place and language. Every bar admission is checked before a lawyer is listed.";

export function generateMetadata(): Metadata {
  return {
    metadataBase: siteUrl(),
    title: { absolute: TITLE },
    description: DESCRIPTION,
    alternates: { canonical: SITE_LINKS.directory },
    robots: searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", siteName: "Spector", title: TITLE, description: DESCRIPTION, url: SITE_LINKS.directory },
  };
}

/** /lawyers: the public directory (S4). Only lawyers whose bar admission has been checked, in an order that changes daily. */
export default function LawyersPage({ searchParams }: PageProps<"/lawyers">) {
  return (
    <SitePage side="clients" at="directory">
      <Shell className="pt-12 pb-20 md:pt-20">
        <h1 className={H2}>
          Find a lawyer <Soft>for your case.</Soft>
        </h1>
        <p className={`${LEDE} mt-4 mb-8 max-w-[56ch]`}>Say what happened in your own words. We check every lawyer&rsquo;s bar admission against the state&rsquo;s records before they&rsquo;re listed.</p>
        <Suspense fallback={<LawyersSkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
        <p className="mt-14 border-t border-line-strong pt-6 text-[15px] text-ink-2">
          Are you a lawyer?{" "}
          <Link href={SITE_LINKS.claim} className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
            Claim your free profile
          </Link>
        </p>
      </Shell>
    </SitePage>
  );
}

async function Results({ searchParams }: Pick<PageProps<"/lawyers">, "searchParams">) {
  await connection();
  const query = parseDirectoryQuery(await searchParams, "lawyer");
  const [{ entries, total }, choices] = await Promise.all([searchDirectory("lawyer", query), directoryChoices()]);
  const changes = total === 0 ? await searchChanges(query) : [];
  return (
    <>
      <LawyerSearch query={query} />
      {isSearching(query) ? null : <Situations areas={choices.areas} />}
      <LawyerResults query={query} entries={entries} total={total} areas={choices.areas} languages={choices.languages} changes={changes} />
    </>
  );
}
