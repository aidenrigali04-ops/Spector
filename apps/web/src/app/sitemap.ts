import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { AI_PAGES, AI_SLUGS } from "@/components/site/ai/pages";
import { changedOn, openArticles } from "@/components/site/blog/library";
import { SECTIONS } from "@/components/site/blog/sections";
import { FIND_AREAS, FIND_STATES, findPath } from "@/components/site/find/areas";
import { EFFECTIVE } from "@/components/site/legal/facts";
import { ARTICLES as HELP } from "@/components/site/help/articles";
import { helpPath, picturesOf } from "@/components/site/help/cards";
import { PRODUCT_PAGES, PRODUCT_SLUGS } from "@/components/site/product/pages";
import { SITE_PAGE_LIST, SITE_PAGES } from "@/components/site/site-pages";
import { openLibrary, templatePath, type Template } from "@/components/site/templates/catalog";
import { SHELVES } from "@/components/site/templates/library";
import { RELEASES } from "@/components/site/templates/releases";
import { TOOL_LIST } from "@/components/site/tools/tools";
import { connectorOn } from "@/lib/connector/settings";
import { articlesIndexed, searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { lawyerSlugs, listedAreasAndStates } from "@/server/directory";
import { publicFirmSlugs } from "@/server/firm-page";

/** The day the newest of these came out: a search engine learns from it which shelves to read again. */
const lastDay = (templates: Template[]) => templates.flatMap((t) => RELEASES.get(t.slug) ?? []).sort().at(-1);

/** The public pages, every lawyer in the directory once search engines are let in, and the articles once theirs are. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = siteUrl();
  const [library, articles] = await Promise.all([openLibrary(), openArticles()]);
  const [lawyers, firms, places] = searchEnginesAllowed() ? await Promise.all([lawyerSlugs(), publicFirmSlugs(), listedAreasAndStates()]) : [[], [], []];
  // A state's page is worth finding once someone is listed on it.
  const inState = places.flatMap((p) => {
    const area = FIND_AREAS.find((a) => a.id === p.area);
    const state = FIND_STATES.find((s) => s.code === p.state);
    return area && state ? [findPath(area, state)] : [];
  });
  return [
    { url: new URL("/", base).toString(), changeFrequency: "weekly", priority: 1 },
    ...PRODUCT_SLUGS.map((s) => ({ url: new URL(PRODUCT_PAGES[s].path, base).toString(), changeFrequency: "monthly" as const, priority: 0.9 })),
    ...AI_SLUGS.map((s) => ({ url: new URL(AI_PAGES[s].path, base).toString(), changeFrequency: "monthly" as const, priority: 0.9 })),
    ...TOOL_LIST.map((t) => ({ url: new URL(t.path, base).toString(), changeFrequency: "monthly" as const, priority: 0.8 })),
    // The connector's page is a 404 while the connector is off.
    ...SITE_PAGE_LIST.filter((p) => p.path !== SITE_PAGES.connect.path || connectorOn(process.env)).map((p) => ({ url: new URL(p.path, base).toString(), changeFrequency: "monthly" as const, priority: p.priority })),
    { url: new URL("/claim", base).toString(), changeFrequency: "monthly", priority: 0.8 },
    { url: new URL("/claim/interns", base).toString(), changeFrequency: "monthly", priority: 0.7 },
    { url: new URL("/lawyers", base).toString(), changeFrequency: "daily", priority: 0.9 },
    ...FIND_AREAS.map((a) => ({ url: new URL(findPath(a), base).toString(), changeFrequency: "monthly" as const, priority: 0.9 })),
    ...inState.map((path) => ({ url: new URL(path, base).toString(), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...SHELVES.map((s) => ({ url: new URL(templatePath(s), base).toString(), lastModified: lastDay(library.on(s)), changeFrequency: "weekly" as const, priority: 0.8 })),
    ...library.all.map((t) => ({ url: new URL(templatePath(t), base).toString(), lastModified: lastDay([t]), changeFrequency: "monthly" as const, priority: 0.7 })),
    ...(articlesIndexed() ? articles.open : []).map((s) => ({ url: new URL(SECTIONS[s].hub, base).toString(), changeFrequency: "weekly" as const, priority: 0.8 })),
    ...(articlesIndexed() ? articles.all : []).map((a) => ({ url: new URL(a.path, base).toString(), lastModified: changedOn(a), changeFrequency: "monthly" as const, priority: 0.7, images: [new URL(`/site/blog/${a.slug}-1280.webp`, base).toString()] })),
    ...HELP.map((a) => ({ url: new URL(helpPath(a.slug), base).toString(), lastModified: picturesOf(a.slug).taken || undefined, changeFrequency: "monthly" as const, priority: 0.4 })),
    // Drafts stay out until they take effect.
    ...(EFFECTIVE ? ["/terms", "/privacy"] : []).map((path) => ({ url: new URL(path, base).toString(), changeFrequency: "yearly" as const, priority: 0.2 })),
    ...lawyers.map((slug) => ({ url: new URL(`/lawyers/${slug}`, base).toString(), changeFrequency: "weekly" as const, priority: 0.6 })),
    ...firms.map((slug) => ({ url: new URL(`/firms/${slug}`, base).toString(), changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
