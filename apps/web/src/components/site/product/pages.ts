import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/*
 * The product pages: what each is called, how it reads in a search result, and its share picture. The menus, the
 * footer, the sitemap and "More of Spector" all read this list, so a new page is added here once.
 */

export type ProductSlug = "verify" | "docs" | "agreements" | "clients";

export interface ProductPageInfo {
  name: string;
  path: `/product/${ProductSlug}`;
  title: string;
  description: string;
  /** What it does, in the words of a link to it. */
  line: string;
}

export const PRODUCT_PAGES: Record<ProductSlug, ProductPageInfo> = {
  verify: {
    name: "Verify",
    path: "/product/verify",
    title: "Legal citation checker: check a brief before you file | Spector",
    description:
      "Spector runs six checks on every case you cite: that it exists, its name and court, the pin cite, the quotation word by word, whether it supports your point, and later treatment.",
    line: "Every citation checked against the opinion",
  },
  docs: {
    name: "Docs",
    path: "/product/docs",
    title: "Legal document editor with redlines and automatic numbering | Spector",
    description:
      "Write briefs and contracts in an editor built for law firms: legal numbering that renumbers itself, footnotes, a table of contents, suggested edits, version history, and Word files in and out.",
    line: "Briefs and contracts, with numbering that keeps up",
  },
  agreements: {
    name: "Agreements",
    path: "/product/agreements",
    title: "E-signatures for law firms: engagement letters and fee agreements | Spector",
    description:
      "Send an engagement letter your client can read and sign on a phone. Every signed copy comes with a certificate: who signed, when, from where, and a fingerprint of exactly what they signed.",
    line: "Engagement letters signed on any phone",
  },
  clients: {
    name: "Clients",
    path: "/product/clients",
    title: "Client intake and conflict checks for law firms | Spector",
    description:
      "Search every client, former client and opposing party before you take someone on. In Spector a matter can't open until its conflicts are cleared and its engagement letter is signed.",
    line: "Intake with the conflict check done first",
  },
};

export const PRODUCT_SLUGS = Object.keys(PRODUCT_PAGES) as ProductSlug[];

export interface PageQuestion {
  q: string;
  a: string;
}

export function productMetadata(slug: ProductSlug): Metadata {
  const { title, description, path, name } = PRODUCT_PAGES[slug];
  const image = { url: `/site/og/${slug}.jpg`, width: 1200, height: 630, alt: `Spector ${name}` };
  return {
    metadataBase: siteUrl(),
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    robots: searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", siteName: "Spector", title, description, url: path, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

/** What the page is, where it sits, and its questions, for search engines and AI assistants. Safe inside a script tag. */
export function productJsonLd(slug: ProductSlug, questions: PageQuestion[]): string {
  const { name, path, description } = PRODUCT_PAGES[slug];
  const base = siteUrl();
  const url = new URL(path, base).toString();
  const home = new URL("/", base).toString();
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "@id": `${url}#app`,
        name: `Spector ${name}`,
        url,
        description,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        audience: { "@type": "Audience", audienceType: "Lawyers and law firms" },
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free plan" },
        isPartOf: { "@type": "WebSite", name: "Spector", url: home },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Spector", item: home },
          { "@type": "ListItem", position: 2, name, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: questions.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      },
    ],
  }).replace(/</g, "\\u003c");
}
