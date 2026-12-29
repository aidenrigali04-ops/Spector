import { parseDirectoryQuery } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { DirectoryResults, DirectorySearch, DirectorySkeleton } from "@/components/directory/directory-list";
import { SitePage } from "@/components/directory/site-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { siteButton } from "@/components/site/buttons";
import { H2, LEDE, Shell, Soft } from "@/components/site/heading";
import { SITE_LINKS, START_TRIAL } from "@/components/site/links";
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
          <KeepsEarly>
            <Results searchParams={searchParams} />
          </KeepsEarly>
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
      <div className="grid gap-4 md:grid-cols-2">
        <Way
          title={student ? "Firms find you by your page" : "Are you a law student?"}
          body={student ? "This list is for firms. Yours is on it once your page is published." : "Make a page with your studies and experience. Firms find it and invite you to interview."}
          note={student ? null : "Free. About two minutes."}
        >
          <Link href={student ? "/settings/profile" : SITE_LINKS.internSignUp} className={siteButton("primary")}>
            {student ? "Open your page" : "Create intern profile"}
          </Link>
        </Way>
        {student ? null : (
          <Way title="Is your firm hiring?" body="Students share their pages with firms, not with everyone, so sign in to search them." note="No account yet? It’s free for 7 days.">
            <Link href={SITE_LINKS.signIn} className={siteButton("secondary")}>
              Sign in
            </Link>
            <Link href={SITE_LINKS.startFree} className={siteButton("secondary")}>
              {START_TRIAL}
            </Link>
          </Way>
        )}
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

/** One of the two people who come here, and what each does next. */
function Way({ title, body, note, children }: { title: string; body: string; note: string | null; children: ReactNode }) {
  return (
    <section className="site-card flex flex-col rounded-[20px] p-7 md:p-9">
      <h2 className="text-[24px] leading-tight font-medium tracking-[-0.03em] text-ink">{title}</h2>
      <p className="mt-3 mb-7 max-w-[42ch] text-[16px] leading-7 text-ink-2">{body}</p>
      <div className="mt-auto flex flex-wrap gap-3">{children}</div>
      {note ? <p className="mt-4 text-[14px] text-muted">{note}</p> : null}
    </section>
  );
}
