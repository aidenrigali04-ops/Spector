import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import type { PageQuestion } from "../product/pages";
import { breadcrumbs, faqPage, jsonLd } from "../site-pages";

/*
 * The free tools under /tools. The menus, the footer, the sitemap and llms.txt read this list, so a new tool is added
 * here once.
 */
export interface ToolInfo {
  name: string;
  /** For the menu and the footer, where a line has room for two words. */
  short: string;
  path: `/tools/${string}`;
  keyword: string;
  /** Up to 60 characters, and 140 to 160 for the description. */
  title: string;
  description: string;
  /** What it does, in the words of a link to it. */
  line: string;
  guides: readonly [string, string, string, string, string, string];
}
export const TOOLS = {
  "billable-hours": {
    name: "Billable hours calculator",
    short: "Hours calculator",
    path: "/tools/billable-hours-calculator",
    keyword: "Billable hours calculator",
    title: "Billable Hours Calculator for Lawyers | Spector",
    description: "Free billable hours calculator for lawyers. Set your annual target, weeks off and utilization to see the hours you need each day and when you’d go home.",
    line: "What your target means for a Tuesday",
    guides: ["/blog/law-firm-realization-rate", "/blog/law-firm-kpis", "/templates/attorney-timesheet", "/blog/law-firm-time-tracking-software", "/blog/law-firm-billing-software", "/blog/alternative-fee-arrangements"],
  },
} as const satisfies Record<string, ToolInfo>;
export type ToolKey = keyof typeof TOOLS;
export const TOOL_LIST: ToolInfo[] = Object.values(TOOLS);

export function toolMetadata(key: ToolKey): Metadata {
  const { title, description, path, name } = TOOLS[key];
  const image = { url: `/site/og/tool-${key}.jpg`, width: 1200, height: 630, alt: `Spector: ${name}` };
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

/** The tool itself, free to use in a browser, where it sits, and its questions. */
export function toolJsonLd(key: ToolKey, questions: readonly PageQuestion[]): string {
  const { name, path, description } = TOOLS[key];
  return jsonLd([
    {
      "@type": "WebApplication",
      name,
      url: new URL(path, siteUrl()).toString(),
      description,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    breadcrumbs([name, path]),
    faqPage(questions),
  ]);
}
