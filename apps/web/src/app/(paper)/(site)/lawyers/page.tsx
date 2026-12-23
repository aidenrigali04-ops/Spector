import { parseDirectoryQuery } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DirectoryResults, DirectorySearch, DirectorySkeleton } from "@/components/directory/directory-list";
import { SitePage } from "@/components/directory/site-page";
import { H2, LEDE, Shell, Soft } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { searchDirectory } from "@/server/directory";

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

/** /lawyers: the public directory (S4). Only lawyers whose bar admission has been checked, in name order. */
export default function LawyersPage({ searchParams }: PageProps<"/lawyers">) {
  return (
    <SitePage>
      <Shell className="pt-14 pb-20 md:pt-20">
        <h1 className={H2}>
          Find a lawyer <Soft>for your case.</Soft>
        </h1>
        <p className={`${LEDE} mt-4 mb-8 max-w-[52ch]`}>
          Every lawyer here has had a bar admission checked against the state&rsquo;s records. No one pays to be listed or to rank higher.
        </p>
        <Suspense fallback={<DirectorySkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
        <p className="mt-6 text-[14px] text-ink-2">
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
  const query = parseDirectoryQuery(await searchParams);
  const { entries, total } = await searchDirectory("lawyer", query);
  return (
    <>
      <DirectorySearch kind="lawyer" query={query} />
      <DirectoryResults kind="lawyer" query={query} entries={entries} total={total} empty="The first profiles are being checked now." />
    </>
  );
}
