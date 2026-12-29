import { placeLine, practiceLabel } from "@spector/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CountVisit } from "@/components/directory/count-visit";
import { publicPhotoSrc, stateName, whoLine } from "@/components/directory/person";
import { ProfileSkeleton, ProfileView } from "@/components/directory/profile-view";
import { ConsultationForm } from "@/components/directory/request-forms";
import { SitePage } from "@/components/directory/site-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { siteButton } from "@/components/site/buttons";
import { Shell } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { NO_PAGE } from "@/components/site/site-pages";
import { mapHref, telHref } from "@/lib/reach";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { profileAt, type PublishedProfile } from "@/server/directory";

type Props = PageProps<"/lawyers/[slug]">;

function describe(p: PublishedProfile): string {
  const c = p.content;
  const place = placeLine(c.city, c.state);
  return [
    `${whoLine(c) || "Attorney"}${place ? ` in ${place}` : ""}.`,
    c.practiceAreas ? `${c.practiceAreas.map(practiceLabel).join(", ")}.` : c.headline,
    c.languages ? `Speaks ${c.languages.join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const p = await profileAt("lawyer", (await params).slug);
  if (!p) return NO_PAGE;
  const place = placeLine(p.content.city, p.content.state);
  const title = `${p.content.name}${p.admissions.length > 0 ? `, attorney${place ? ` in ${place}` : ""}` : ""} | Spector`;
  const description = describe(p);
  const indexable = p.listed && searchEnginesAllowed();
  return {
    metadataBase: siteUrl(),
    title: { absolute: title },
    description,
    alternates: { canonical: `/lawyers/${p.slug}` },
    robots: { index: indexable, follow: indexable },
    openGraph: { type: "profile", siteName: "Spector", title, description, url: `/lawyers/${p.slug}` },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** A lawyer's public page (S4), from their live published copy. By link it works unlisted and unindexed. */
export default function LawyerPage({ params }: Props) {
  return (
    <SitePage>
      <Shell className="pt-8">
        <Link href={SITE_LINKS.directory} className="text-[14px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
          All lawyers
        </Link>
      </Shell>
      <Suspense fallback={<ProfileSkeleton />}>
        <KeepsEarly>
          <Lawyer params={params} />
        </KeepsEarly>
      </Suspense>
    </SitePage>
  );
}

/** The facts search engines read, only what the page shows. */
function structuredData(p: PublishedProfile) {
  const c = p.content;
  const url = new URL(`/lawyers/${p.slug}`, siteUrl()).toString();
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    mainEntity: {
      "@type": "Person",
      name: c.name,
      url,
      jobTitle: c.title ?? "Attorney",
      description: c.headline ?? undefined,
      image: c.photo ? new URL(publicPhotoSrc(c.photo), siteUrl()).toString() : undefined,
      worksFor: c.firm ? { "@type": "LegalService", name: c.firm, url: p.firmSlug ? new URL(`/firms/${p.firmSlug}`, siteUrl()).toString() : undefined } : undefined,
      telephone: c.phone,
      address: c.city || c.state ? { "@type": "PostalAddress", streetAddress: c.street, addressLocality: c.city, addressRegion: c.state, addressCountry: "US" } : undefined,
      knowsAbout: c.practiceAreas?.map(practiceLabel),
      knowsLanguage: c.languages,
      email: c.email,
      hasCredential: [
        ...p.admissions.map((a) => ({ "@type": "EducationalOccupationalCredential", credentialCategory: "Bar admission", name: `Admitted to practice in ${stateName(a.state)}` })),
        ...(c.certifications ?? []).map((x) => ({ "@type": "EducationalOccupationalCredential", credentialCategory: "Certification", name: x.field, recognizedBy: { "@type": "Organization", name: x.by } })),
      ],
    },
  };
}

async function Lawyer({ params }: Pick<Props, "params">) {
  await connection();
  const p = await profileAt("lawyer", (await params).slug);
  if (!p) notFound();
  const first = p.content.name.split(" ")[0];
  return (
    <>
      {/* `<` is escaped so nothing a person typed can close the script. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(p)).replace(/</g, "\\u003c") }} />
      <CountVisit slug={p.slug} />
      <ProfileView
        profile={p}
        notice={
          p.admissions.length === 0 ? (
            <p className="mt-6 rounded-xl bg-surface px-4 py-3 text-[14px] text-ink-2">Bar admission not verified yet. Spector hasn&rsquo;t confirmed that this person is a lawyer.</p>
          ) : null
        }
      >
        {p.open ? (
          <ConsultationForm slug={p.slug} name={p.content.name} />
        ) : (
          <section className="site-card rounded-[20px] p-6">
            <h2 className="text-[17px] font-medium text-ink">Not taking new clients</h2>
            <p className="mt-1 text-[14.5px] leading-6 text-ink-2">{first} isn&rsquo;t taking requests right now. You can still look through the directory.</p>
          </section>
        )}
        <Reach content={p.content} />
        <a href={`/lawyers/${p.slug}/contact`} download className={siteButton("secondary", "w-full")}>
          Save contact
        </a>
      </ProfileView>
    </>
  );
}

/** Phone, email and office, each a press away. */
function Reach({ content: c }: { content: PublishedProfile["content"] }) {
  const link = "font-medium text-cta-ink underline-offset-4 hover:underline";
  const place = placeLine(c.city, c.state);
  if (!c.phone && !c.email && !c.street) return null;
  return (
    <address className="flex flex-col gap-2 px-1 text-[15px] leading-6 not-italic">
      {c.phone ? (
        <a href={telHref(c.phone)} className={link}>
          {c.phone}
        </a>
      ) : null}
      {c.email ? (
        <a href={`mailto:${c.email}`} className={`truncate ${link}`}>
          {c.email}
        </a>
      ) : null}
      {c.street ? (
        <a href={mapHref(c)} target="_blank" rel="noreferrer" className={link}>
          {[c.street, place].filter(Boolean).join(", ")}
          <span className="sr-only"> (map, in a new tab)</span>
        </a>
      ) : null}
    </address>
  );
}
