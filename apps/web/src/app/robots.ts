import type { MetadataRoute } from "next";
import { PUBLIC_PATHS, searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/** Everything is closed to crawlers until there's a real domain; then only the public pages open (lib/site-url.ts). */
export default function robots(): MetadataRoute.Robots {
  if (!searchEnginesAllowed()) return { rules: { userAgent: "*", disallow: "/" } };
  const base = siteUrl();
  return {
    rules: { userAgent: "*", allow: PUBLIC_PATHS.map((p) => (p === "/" ? "/$" : p)), disallow: "/" },
    sitemap: new URL("/sitemap.xml", base).toString(),
  };
}
