import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { PRICE, TRIAL_DAYS } from "./links";

/*
 * The site's standalone pages: what each is called, where it is and how it reads in a search result. The footer, the
 * sitemap and robots.txt read this list, so a new page is added here once. Product pages have their own list in
 * product/pages.ts, and articles their own files (blog/library.ts).
 */

export interface SitePageInfo {
  name: string;
  path: `/${string}`;
  title: string;
  description: string;
  /** How much it matters beside the others, for the sitemap. */
  priority: number;
}

export const SITE_PAGES = {
  pricing: {
    name: "Pricing",
    path: "/pricing",
    title: `Spector pricing: $${PRICE} a month after ${TRIAL_DAYS} days free`,
    description: `One price for all of Spector: answers with sources, citation checks, documents, e-signatures, clients, matters, deadlines and billing. $${PRICE} a month after a ${TRIAL_DAYS}-day free trial, with no card to start.`,
    priority: 0.9,
  },
  contact: {
    name: "Contact",
    path: "/contact",
    title: "Contact Spector: ask a question or get a price for your firm",
    description: "Write to Spector about pricing for your firm, moving your clients and matters in, or something that isn’t working. A person reads every letter and replies by email.",
    priority: 0.5,
  },
  check: {
    name: "Check a lawyer",
    path: "/check-a-lawyer",
    title: "Check if a lawyer is licensed, in any state | Spector",
    description: "Pick a state and open its official lawyer record, free. See what Active, Inactive and Suspended mean, and how Spector checks a lawyer before listing them.",
    priority: 0.8,
  },
  templates: {
    name: "Legal templates",
    path: "/legal-templates",
    title: "Free legal templates in plain English, for Word and PDF | Spector",
    description: "Leases, NDAs, wills, start-up papers, court forms and letters, written in plain English. Fill one in on the page and download it in Word. Free, no account.",
    priority: 0.9,
  },
  citations: {
    name: "Citation checker",
    path: "/citation-checker",
    title: "Free legal citation checker: is that case real? | Spector",
    description: "Type a citation or paste a whole brief, and see whose case is printed on that page. Free, no account, and your brief never leaves your browser.",
    priority: 0.9,
  },
  connect: {
    name: "Spector in your AI assistant",
    path: "/connect",
    title: "Check what ChatGPT, Claude or Cursor writes: Spector for your AI assistant",
    description: "Add Spector to ChatGPT, Claude or Cursor. It checks every citation your assistant writes, fixes misquotes and marks what it can’t confirm. Free for 7 days, no account.",
    priority: 0.9,
  },
  help: {
    name: "Help",
    path: "/help",
    title: "Spector help: how do I do that?",
    description: "Finish the question, and see the answer on Spector’s own screen: clients, matters, documents, signatures, invoices, deadlines and citation checks, step by step.",
    priority: 0.5,
  },
} as const satisfies Record<string, SitePageInfo>;

/** An address on the site with nothing behind it. */
export const NO_PAGE: Metadata = { title: { absolute: "Page not found | Spector" }, robots: { index: false, follow: false } };

export type SitePageKey = keyof typeof SITE_PAGES;
export const SITE_PAGE_LIST: SitePageInfo[] = Object.values(SITE_PAGES);

/** What the browser, search engines and a shared link show. The share picture is public/site/og/<key>.jpg. */
export function sitePageMetadata(key: SitePageKey): Metadata {
  const { name, path, title, description } = SITE_PAGES[key];
  const image = { url: `/site/og/${key}.jpg`, width: 1200, height: 630, alt: `Spector: ${name}` };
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

/** Structured data, safe inside a script tag. */
export const jsonLd = (graph: object[]) => JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");

/** Where a page sits under the home page: each step is a name and a path. */
export function breadcrumbs(...steps: [name: string, path: string][]): object {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [["Spector", "/"], ...steps].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: new URL(path!, siteUrl()).toString() })),
  };
}

export const faqPage = (questions: readonly { q: string; a: string }[]): object => ({
  "@type": "FAQPage",
  mainEntity: questions.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});
