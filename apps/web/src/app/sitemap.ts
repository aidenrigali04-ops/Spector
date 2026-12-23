import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { postPath, POSTS } from "@/components/site/blog/posts";
import { EFFECTIVE } from "@/components/site/legal/facts";
import { PRODUCT_PAGES, PRODUCT_SLUGS } from "@/components/site/product/pages";
import { SITE_PAGE_LIST } from "@/components/site/site-pages";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { lawyerSlugs } from "@/server/directory";
import { publicFirmSlugs } from "@/server/firm-page";

/** The public pages, and every lawyer in the directory once search engines are let in. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = siteUrl();
  const [lawyers, firms] = searchEnginesAllowed() ? await Promise.all([lawyerSlugs(), publicFirmSlugs()]) : [[], []];
  return [
    { url: new URL("/", base).toString(), changeFrequency: "weekly", priority: 1 },
    ...PRODUCT_SLUGS.map((s) => ({ url: new URL(PRODUCT_PAGES[s].path, base).toString(), changeFrequency: "monthly" as const, priority: 0.9 })),
    ...SITE_PAGE_LIST.map((p) => ({ url: new URL(p.path, base).toString(), changeFrequency: "monthly" as const, priority: p.priority })),
    { url: new URL("/claim", base).toString(), changeFrequency: "monthly", priority: 0.8 },
    { url: new URL("/claim/interns", base).toString(), changeFrequency: "monthly", priority: 0.7 },
    { url: new URL("/lawyers", base).toString(), changeFrequency: "daily", priority: 0.9 },
    { url: new URL("/blog", base).toString(), changeFrequency: "weekly", priority: 0.7 },
    ...POSTS.map((p) => ({ url: new URL(postPath(p), base).toString(), lastModified: p.date, changeFrequency: "yearly" as const, priority: 0.7 })),
    // Drafts stay out until they take effect.
    ...(EFFECTIVE ? ["/terms", "/privacy"] : []).map((path) => ({ url: new URL(path, base).toString(), changeFrequency: "yearly" as const, priority: 0.2 })),
    ...lawyers.map((slug) => ({ url: new URL(`/lawyers/${slug}`, base).toString(), changeFrequency: "weekly" as const, priority: 0.6 })),
    ...firms.map((slug) => ({ url: new URL(`/firms/${slug}`, base).toString(), changeFrequency: "weekly" as const, priority: 0.6 })),
  ];
}
