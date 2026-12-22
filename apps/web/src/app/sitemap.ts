import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** The public pages. Lawyer and firm profiles join it with the directory (S4). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    { url: new URL("/", base).toString(), changeFrequency: "weekly", priority: 1 },
    { url: new URL("/claim", base).toString(), changeFrequency: "monthly", priority: 0.8 },
    { url: new URL("/claim/interns", base).toString(), changeFrequency: "monthly", priority: 0.7 },
  ];
}
