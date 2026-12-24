import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { breadcrumbs, jsonLd, NO_PAGE, SITE_PAGES } from "../site-pages";
import { helpAt, helpPath, picturesOf, plainly } from "./cards";
import type { HelpArticle } from "./types";

/** What the browser, search engines and a shared link show for one answer. */
export function helpMetadata(slug: string): Metadata {
  const a = helpAt(slug);
  if (!a) return NO_PAGE;
  const title = `How to ${a.ask} | Spector help`;
  const image = { url: "/site/og/help.jpg", width: 1200, height: 630, alt: "Spector: Help" };
  return {
    metadataBase: siteUrl(),
    title: { absolute: title },
    description: a.short,
    alternates: { canonical: helpPath(slug) },
    robots: searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "article", siteName: "Spector", title, description: a.short, url: helpPath(slug), images: [image] },
    twitter: { card: "summary_large_image", title, description: a.short, images: [image.url] },
  };
}

export function helpJsonLd(a: HelpArticle): string {
  const at = (path: string) => new URL(path, siteUrl()).toString();
  const { shots, taken } = picturesOf(a.slug);
  const { name, path } = SITE_PAGES.help;
  return jsonLd([
    {
      "@type": "HowTo",
      name: `How to ${a.ask}`,
      description: a.short,
      url: at(helpPath(a.slug)),
      ...(taken ? { dateModified: taken } : {}),
      step: a.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: plainly(s.say), ...(shots[i] ? { image: at(shots[i].src) } : {}) })),
    },
    breadcrumbs([name, path], [`How to ${a.ask}`, helpPath(a.slug)]),
  ]);
}
