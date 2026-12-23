import { parseDirectoryQuery } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DirectoryResults, DirectorySearch, DirectorySkeleton } from "@/components/directory/directory-list";
import { SitePage } from "@/components/directory/site-page";
import { siteButton } from "@/components/site/buttons";
import { H2, LEDE, Shell, Soft } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { internViewer, searchDirectory } from "@/server/directory";

export const metadata: Metadata = {
  title: { absolute: "Find an intern | Spector" },
  description: "Law students looking for an internship or a first job, for firms on Spector.",
  robots: { index: false, follow: false },
};

/** /interns: law students looking for work (S4). The list is for people signed in at a firm, never the open web. */
export default function InternsPage({ searchParams }: PageProps<"/interns">) {
  return (
    <SitePage>
      <Shell className="pt-14 pb-20 md:pt-20">
        <h1 className={H2}>
          Find an intern <Soft>who fits your firm.</Soft>
        </h1>
        <p className={`${LEDE} mt-4 mb-8 max-w-[52ch]`}>Law students by interest, place and the season they&rsquo;re free. Open a page and invite them to interview.</p>
        <Suspense fallback={<DirectorySkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </Shell>
    </SitePage>
  );
}

async function Results({ searchParams }: Pick<PageProps<"/interns">, "searchParams">) {
  await connection();
  const viewer = await internViewer();
  if (viewer.kind !== "firm") {
    const student = viewer.kind === "student";
    return (
      <div className="site-card rounded-[20px] px-6 py-12 text-center">
        <h2 className="text-[20px] font-medium tracking-[-0.02em] text-ink">{student ? "This list is for firms" : "Sign in to search"}</h2>
        <p className="mx-auto mt-2 max-w-[46ch] text-[15px] leading-6 text-ink-2">
          {student ? "Firms find you here once your own page is published." : "Students share their pages with firms, not with everyone, so the list needs a Spector account."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {student ? (
            <Link href="/settings/profile" className={siteButton("primary")}>
              Open your profile
            </Link>
          ) : (
            <>
              <Link href={SITE_LINKS.signIn} className={siteButton("primary")}>
                Sign in
              </Link>
              <Link href={SITE_LINKS.claimIntern} className={siteButton("secondary")}>
                I&rsquo;m a law student
              </Link>
            </>
          )}
        </div>
      </div>
    );
  }
  const query = parseDirectoryQuery(await searchParams);
  const { entries, total } = await searchDirectory("student", query);
  return (
    <>
      <DirectorySearch kind="student" query={query} />
      <DirectoryResults kind="student" query={query} entries={entries} total={total} empty="Students appear here as they publish their pages." />
    </>
  );
}
