import type { MetadataRoute } from "next";
import { SITE_PAGE_LIST } from "@/components/site/site-pages";
import { ARTICLE_PATHS, articlesIndexed, PAGE_FILES, PUBLIC_PATHS, searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/**
 * Everything is closed to crawlers until there's a real domain; then only the public pages open, and the article library
 * once the owner says so (lib/site-url.ts).
 */
export default function robots(): MetadataRoute.Robots {
  if (!searchEnginesAllowed()) return { rules: { userAgent: "*", disallow: "/" } };
  const articles = articlesIndexed();
  const open = PUBLIC_PATHS.filter((p) => articles || !ARTICLE_PATHS.includes(p));
  return {
    rules: {
      userAgent: "*",
      allow: [...open.map((p) => (p === "/" ? "/$" : p)), ...SITE_PAGE_LIST.map((p) => p.path), ...PAGE_FILES],
      // The articles' pictures are named because /site/, which holds every page's, is open. The longer rule wins.
      disallow: articles ? "/" : ["/", "/site/blog/"],
    },
    sitemap: new URL("/sitemap.xml", siteUrl()).toString(),
  };
}
