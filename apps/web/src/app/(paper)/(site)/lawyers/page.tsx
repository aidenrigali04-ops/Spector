import { parseDirectoryQuery } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LawyerResults, LawyersSkeleton } from "@/components/directory/lawyer-results";
import { isSearching, LawyerSearch, Situations } from "@/components/directory/lawyer-search";
import { SitePage } from "@/components/directory/site-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { FIND_AREAS } from "@/components/site/find/areas";
import { Drawer } from "@/components/site/find/drawer";
import { NobodyYet } from "@/components/site/find/nobody-yet";
import { siteButton } from "@/components/site/buttons";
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
    <SitePage>
      <Shell className="pt-12 pb-20 md:pt-20">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
          <h1 className={H2}>
            Find a lawyer <Soft>for your case.</Soft>
          </h1>
          <p className="flex items-center gap-3.5 text-[14.5px] text-ink-2">
            Are you a lawyer?
            <Link href={SITE_LINKS.claimSignUp} className={siteButton("secondary", "whitespace-nowrap")}>
              Create free profile
            </Link>
          </p>
        </div>
        <p className={`${LEDE} mt-4 mb-8 max-w-[56ch]`}>
          We check every lawyer&rsquo;s bar admission against the state&rsquo;s records before they&rsquo;re listed.{" "}
          <Link href={SITE_LINKS.howWeCheck} className="font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
            See how
          </Link>
        </p>
        <Suspense fallback={<LawyersSkeleton />}>
          <KeepsEarly>
            <Results searchParams={searchParams} />
          </KeepsEarly>
        </Suspense>
      </Shell>
      <section aria-labelledby="first-title" className="pb-20 md:pb-28">
        <Shell>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
            <h2 id="first-title" className={H2}>
              First time? <Soft>Pull a folder.</Soft>
            </h2>
            <p className={`${LEDE} max-w-[42ch] lg:w-[400px] lg:shrink-0 lg:pb-1`}>What to bring to each kind of lawyer, how long you have, what it costs and what to ask.</p>
          </div>
          <Drawer brief label="What each kind of lawyer is for" areas={FIND_AREAS}>
            <Link href={SITE_LINKS.checkLawyer} className={siteButton("onBlue")}>
              Check a lawyer you know
            </Link>
          </Drawer>
        </Shell>
      </section>
    </SitePage>
  );
}

async function Results({ searchParams }: Pick<PageProps<"/lawyers">, "searchParams">) {
  await connection();
  const query = parseDirectoryQuery(await searchParams, "lawyer");
  const [{ entries, total }, choices] = await Promise.all([searchDirectory("lawyer", query), directoryChoices()]);
  if (choices.listed === 0) return <NobodyYet />;
  const changes = total === 0 ? await searchChanges(query) : [];
  return (
    <>
      <LawyerSearch query={query} />
      {isSearching(query) ? null : <Situations areas={choices.areas} />}
      <LawyerResults query={query} entries={entries} total={total} areas={choices.areas} languages={choices.languages} changes={changes} />
    </>
  );
}
