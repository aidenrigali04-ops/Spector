import { placeLine, practiceLabel } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { areasOf, FirmView } from "@/components/directory/firm-view";
import { SitePage } from "@/components/directory/site-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { Shell } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { NO_PAGE } from "@/components/site/site-pages";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { firmAt, type PublishedFirm } from "@/server/firm-page";

type Props = PageProps<"/firms/[slug]">;

const languagesOf = (f: PublishedFirm) => [...new Set(f.lawyers.flatMap((l) => l.content.languages ?? []))];

function describe(f: PublishedFirm): string {
  const place = placeLine(f.city, f.state);
  const areas = areasOf(f).map(practiceLabel).join(", ");
  return [
    f.headline ? `${f.headline.replace(/[.!?]$/, "")}.` : `Law firm${place ? ` in ${place}` : ""}.`,
    areas ? `${areas}.` : null,
    f.lawyers.length === 1 ? `Meet ${f.lawyers[0]!.content.name}.` : `Meet its ${f.lawyers.length} lawyers, each with a checked bar admission.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const f = await firmAt((await params).slug);
  if (!f) return NO_PAGE;
  const place = placeLine(f.city, f.state);
  const title = `${f.name}${place ? `, law firm in ${place}` : ""} | Spector`;
  const description = describe(f);
  const url = `/firms/${f.slug}`;
  const indexable = searchEnginesAllowed();
  return {
    metadataBase: siteUrl(),
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    robots: { index: indexable, follow: indexable },
    openGraph: { type: "website", siteName: "Spector", title, description, url },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** A firm's public page (S11): only while it's published and one of its lawyers is in the directory. */
export default function FirmPage({ params }: Props) {
  return (
    <SitePage>
      <Shell className="pt-8">
        <Link href={SITE_LINKS.directory} className="text-[14px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
          All lawyers
        </Link>
      </Shell>
      <Suspense fallback={<Loading />}>
        <KeepsEarly>
          <Firm params={params} />
        </KeepsEarly>
      </Suspense>
    </SitePage>
  );
}

/** The facts search engines read, only what the page shows. */
function structuredData(f: PublishedFirm) {
  const at = (path: string) => new URL(path, siteUrl()).toString();
  return {
    "@context": "https://schema.org",
    "@type": "LegalService",
    "@id": `${at(`/firms/${f.slug}`)}#firm`,
    name: f.name,
    url: at(`/firms/${f.slug}`),
    sameAs: f.website ?? undefined,
    description: f.headline ?? undefined,
    logo: f.logo ? at(`/api/directory/logos/${f.slug}`) : undefined,
    telephone: f.phone ?? undefined,
    foundingDate: f.founded ? String(f.founded) : undefined,
    address:
      f.street || f.city || f.state
        ? { "@type": "PostalAddress", streetAddress: f.street ?? undefined, addressLocality: f.city ?? undefined, addressRegion: f.state ?? undefined, addressCountry: "US" }
        : undefined,
    knowsAbout: areasOf(f).map(practiceLabel),
    knowsLanguage: languagesOf(f),
    employee: f.lawyers.map((l) => ({ "@type": "Person", name: l.content.name, jobTitle: l.content.title ?? "Attorney", url: at(`/lawyers/${l.slug}`) })),
  };
}

async function Firm({ params }: Pick<Props, "params">) {
  await connection();
  const firm = await firmAt((await params).slug);
  if (!firm) notFound();
  return (
    <>
      {/* `<` is escaped so nothing a person typed can close the script. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(firm)).replace(/</g, "\\u003c") }} />
      <FirmView firm={firm} />
    </>
  );
}

function Loading() {
  return (
    <Shell className="pt-5 pb-24">
      <div aria-busy="true" className="h-[500px] rounded-[14px] bg-[#e3e9f4]">
        <span className="sr-only">Loading</span>
      </div>
    </Shell>
  );
}
