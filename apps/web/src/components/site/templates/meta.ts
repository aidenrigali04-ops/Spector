import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { SITE_LINKS } from "../links";
import { breadcrumbs, faqPage, jsonLd } from "../site-pages";
import { findTemplate, TEMPLATES, templatePath, type Template } from "./catalog";
import { inSentence } from "./format";
import type { Shelf } from "./library";

/* What search engines and a shared link show for the template library. All of it is said on the page too. */

/** What people ask before using one, on the library's page and in its structured data. */
export const QUESTIONS = [
  { q: "Are they really free?", a: "Yes. Fill one in here and download it in Word, or print it, with no account and no card. Lawyers who run their practice on Spector pay for the workspace, and that’s the business." },
  { q: "Will it hold up?", a: "A clear document signed by the right people usually does. What sinks one is missing something your state asks for, like a witness, a notary or exact words, so each page says how its document has to be signed and where states differ." },
  { q: "Do I need a lawyer?", a: "Often not, for something small between people who agree. Get one when there’s a house, a child, a business or real money in it, or when the other side has one." },
  { q: "Who sees what I type?", a: "Nobody. Your answers stay in this browser tab, and the Word file is made on your own computer. They leave it only if you choose to bring the document into Spector." },
  { q: "Who writes them?", a: "Spector does, working from the statutes and court rules each page links to. They’re general forms, not advice about your situation." },
];

const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, s.lastIndexOf(" ", max - 1)).replace(/[,.;:]$/, "")}…`);

function metadata({ title, description, path, picture, alt }: { title: string; description: string; path: string; picture: string; alt: string }): Metadata {
  const image = { url: `/site/og/${picture}.jpg`, width: 1200, height: 630, alt };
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

export function templateMetadata(t: Template): Metadata {
  const long = `${t.name} template, free in Word or PDF`;
  return metadata({
    title: long.length <= 50 ? `${long} | Spector` : long.length <= 64 ? long : `${t.name} template | Spector`,
    description: cut(`${t.use} Fill it in on the page, with a plain-words note beside each part, then download it in Word or print it. Free, no account.`, 170),
    path: templatePath(t),
    picture: `templates-${t.shelf.slug}`,
    alt: `Spector: ${t.name}`,
  });
}

export function shelfMetadata(s: Shelf): Metadata {
  const name = s.title.replaceAll("*", "");
  const names = TEMPLATES.filter((t) => t.shelf === s).map((t) => t.name);
  return metadata({
    title: `${name}: ${names.length} free templates | Spector`,
    description: cut(`${s.lead} ${names.slice(0, 6).join(", ")}${names.length > 6 ? " and more" : ""}.`, 170),
    path: templatePath(s),
    picture: `templates-${s.slug}`,
    alt: `Spector: ${name}`,
  });
}

/** A template named by its slug, as its page says it. */
const said = (slug: string) => {
  const t = findTemplate(slug);
  return t ? inSentence(t.name) : slug;
};

const address = (path: string) => new URL(path, siteUrl()).toString();

export function templateData(t: Template): string {
  return jsonLd([
    {
      "@type": "DigitalDocument",
      name: t.name,
      ...(t.also.length ? { alternateName: t.also } : {}),
      description: t.use,
      url: address(templatePath(t)),
      isAccessibleForFree: true,
      inLanguage: "en-US",
      publisher: { "@type": "Organization", name: "Spector", url: address("/") },
    },
    breadcrumbs(["Legal templates", SITE_LINKS.templates], [t.shelf.name, templatePath(t.shelf)], [t.name, templatePath(t)]),
    ...(t.questions.length ? [faqPage(t.questions.map(({ q, a }) => ({ q, a: a.replace(/\[([a-z0-9-]+)\]/g, (_, slug: string) => said(slug)) })))] : []),
  ]);
}

/** The library, or one shelf of it: where it sits and everything on it. */
export function libraryData(shelf?: Shelf): string {
  const list = shelf ? TEMPLATES.filter((t) => t.shelf === shelf) : TEMPLATES;
  const path = shelf ? templatePath(shelf) : SITE_LINKS.templates;
  return jsonLd([
    {
      "@type": "CollectionPage",
      name: shelf ? shelf.title.replaceAll("*", "") : "Legal templates",
      url: address(path),
      mainEntity: { "@type": "ItemList", numberOfItems: list.length, itemListElement: list.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, url: address(templatePath(t)) })) },
    },
    breadcrumbs(["Legal templates", SITE_LINKS.templates], ...(shelf ? [[shelf.name, templatePath(shelf)] as [string, string]] : [])),
    ...(shelf ? [] : [faqPage(QUESTIONS)]),
  ]);
}
