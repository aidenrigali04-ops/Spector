import "server-only";
import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { breadcrumbs, faqPage, jsonLd, NO_PAGE } from "../site-pages";
import { documentOf, openArticles, type Article } from "./library";
import { SECTIONS, type ArticleCard, type Section } from "./sections";

/* How the library reads to a search engine, an AI assistant and a shared link. */

const robots = (allowed = true) => (allowed && searchEnginesAllowed() ? { index: true, follow: true, "max-image-preview": "large" as const, "max-snippet": -1 } : { index: false, follow: false });
const at = (path: string) => new URL(path, siteUrl()).toString();
/** The company behind every page, by one id, so a search engine reads one Spector. */
export const ORG = () => ({ "@type": "Organization", "@id": `${at("/")}#spector`, name: "Spector", url: at("/"), logo: at("/brand/spector-logo-badge.png") });

/** What the head of an article's page says, or a missing page's when its day hasn't come. */
export async function articleMetadata(section: Section, slug: string): Promise<Metadata> {
  const a = (await openArticles()).find(section, slug);
  return a ? metadataOf(a) : NO_PAGE;
}
function metadataOf(a: Article): Metadata {
  const image = { url: `/site/blog/og/${a.slug}.jpg`, width: 1200, height: 630, alt: a.title };
  return {
    metadataBase: siteUrl(),
    title: { absolute: `${a.searchTitle} | Spector` },
    description: a.description,
    alternates: { canonical: a.path },
    robots: robots(),
    openGraph: { type: "article", siteName: "Spector", title: a.title, description: a.description, url: a.path, publishedTime: a.date, modifiedTime: a.updated, section: a.pillar, images: [image] },
    twitter: { card: "summary_large_image", title: a.title, description: a.description, images: [image.url] },
  };
}

/** `inHub`: its section has a list page today, so the trail goes through it. */
export function articleJsonLd(a: Article, questions: { q: string; a: string }[], inHub: boolean): string {
  const url = at(a.path);
  const hub = SECTIONS[a.section];
  const steps: [string, string][] = [["Blog", "/blog"], ...(inHub ? [[hub.name, hub.hub] as [string, string]] : []), [a.title, a.path]];
  return jsonLd([
    {
      "@type": a.section === "blog" ? "BlogPosting" : "Article",
      "@id": `${url}#article`,
      headline: a.title,
      description: a.description,
      image: [at(`/site/blog/og/${a.slug}.jpg`), at(`/site/blog/${a.slug}-1280.webp`)],
      datePublished: a.date,
      dateModified: a.updated,
      wordCount: a.words,
      inLanguage: "en-US",
      isAccessibleForFree: true,
      keywords: a.keyword,
      articleSection: a.pillar,
      author: ORG(),
      publisher: ORG(),
      mainEntityOfPage: { "@type": "WebPage", "@id": url, ...(a.reviewedBy ? { reviewedBy: { "@type": "Person", name: a.reviewedBy }, lastReviewed: a.reviewedAt } : {}) },
      ...(documentOf(a.slug) ? { encoding: ["docx", "pdf"].map((x) => ({ "@type": "MediaObject", contentUrl: at(`/library/${a.slug}.${x}`), encodingFormat: x === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })) } : {}),
    },
    ...(a.section === "clauses" ? [{ "@type": "DefinedTerm", name: a.keyword, description: a.description, url }] : []),
    ...(questions.length ? [faqPage(questions)] : []),
    breadcrumbs(...steps),
  ]);
}

export async function hubMetadata(section: Section): Promise<Metadata> {
  if (!(await openArticles()).open.includes(section)) return NO_PAGE;
  const { searchTitle: title, description, hub } = SECTIONS[section];
  const image = "/site/blog/og/library.jpg";
  return {
    metadataBase: siteUrl(),
    title: { absolute: `${title} | Spector` },
    description,
    alternates: { canonical: hub },
    robots: robots(),
    openGraph: { type: "website", siteName: "Spector", title, description, url: hub, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export function hubJsonLd(section: Section, cards: ArticleCard[]): string {
  const { name, description, hub } = SECTIONS[section];
  return jsonLd([
    { "@type": "CollectionPage", name: section === "blog" ? "Spector blog" : name, description, url: at(hub), publisher: ORG() },
    { "@type": "ItemList", itemListElement: cards.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: at(c.path), name: c.title })) },
    breadcrumbs(["Blog", "/blog"], ...(section === "blog" ? [] : [[name, hub] as [string, string]])),
  ]);
}
