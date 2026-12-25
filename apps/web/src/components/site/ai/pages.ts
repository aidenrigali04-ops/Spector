import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { OFFER } from "../links";
import type { PageQuestion } from "../product/pages";
import { breadcrumbs, faqPage, jsonLd } from "../site-pages";

/*
 * The Legal AI pages: one for each thing a lawyer searches for by name. Each opens on a working sample instead of a
 * picture. The menus, the footer, the sitemap, robots.txt, llms.txt and the library's links read this list, so a new
 * page is added here once. `guides` are the articles each page hands a reader on to.
 */

export type AiSlug = "contract-review" | "contract-drafting" | "legal-assistant" | "document-review" | "lawyers" | "law-firms";

export interface AiPageInfo {
  name: string;
  path: `/features/${string}` | `/ai-for-${string}`;
  /** What people type to find it, first in the title and in the H1. */
  keyword: string;
  /** Up to 60 characters, and 140 to 160 for the description, so neither is cut in a search result. */
  title: string;
  description: string;
  /** What it does, in the words of a link to it. */
  line: string;
  guides: readonly [string, string, string, string, string, string];
}

export const AI_PAGES: Record<AiSlug, AiPageInfo> = {
  "contract-review": {
    name: "Contract review",
    path: "/features/ai-contract-review",
    keyword: "AI contract review",
    title: "AI Contract Review That Shows the Clause | Spector",
    description: "Attach a contract, ask what’s wrong with it, and get an answer that opens the exact words behind each point. Try AI contract review here on three samples.",
    line: "Ask what’s wrong, and see the words it rests on",
    guides: ["/clauses/non-disparagement", "/clauses/severability", "/clauses/limitation-of-liability", "/blog/how-to-redline-a-contract", "/clauses/integration", "/blog/how-to-use-ai-for-contract-review"],
  },
  "contract-drafting": {
    name: "Contract drafting",
    path: "/features/ai-contract-drafting",
    keyword: "AI contract drafting",
    title: "AI Contract Drafting From Your Templates | Spector",
    description: "AI contract drafting that starts from words you already trust. Names, dates and fees fill in from the matter, and a blank field stops it from being sent.",
    line: "Your templates, filled in from the matter",
    guides: ["/templates/letter-of-intent", "/templates/offer-letter", "/templates/independent-contractor-agreement", "/templates/service-agreement", "/templates/separation-agreement", "/blog/contract-lifecycle-management-software"],
  },
  "legal-assistant": {
    name: "Legal assistant",
    path: "/features/ai-legal-assistant",
    keyword: "AI legal assistant",
    title: "AI Legal Assistant That Shows Its Sources | Spector",
    description: "An AI legal assistant that answers from your matter, your documents and case law, shows where each point came from, and says so when it couldn’t check one.",
    line: "Answers from your matter, with their sources",
    guides: ["/blog/best-legal-ai", "/blog/chatgpt-for-lawyers", "/templates/legal-memo", "/templates/demand-letter", "/templates/case-brief", "/blog/ai-tools-for-paralegals"],
  },
  "document-review": {
    name: "Document review",
    path: "/features/ai-legal-document-review",
    keyword: "AI legal document review",
    title: "AI Legal Document Review, Page by Page | Spector",
    description: "AI legal document review that accounts for every page: which were read, which weren’t and why. It won’t say something is missing after reading part of a file.",
    line: "Every page of the records accounted for",
    guides: ["/blog/request-for-production-of-documents", "/templates/litigation-hold-letter", "/templates/deposition-summary", "/templates/medical-records-release-form", "/blog/document-management-for-lawyers", "/blog/legal-document-comparison-software"],
  },
  lawyers: {
    name: "AI for lawyers",
    path: "/ai-for-lawyers",
    keyword: "AI for lawyers",
    title: "AI for Lawyers Who Check Their Sources | Spector",
    description: "AI for lawyers who have to stand behind every citation. Try to spot the case that doesn’t exist, see what the ethics rules ask of you, and copy nine prompts.",
    line: "What to use it for, and what to check",
    guides: ["/blog/chatgpt-for-lawyers", "/blog/best-legal-ai", "/compare/harvey-ai-pricing", "/blog/generative-ai-for-lawyers", "/blog/legal-tech-ai", "/blog/ai-prompts-for-lawyers"],
  },
  "law-firms": {
    name: "AI for law firms",
    path: "/ai-for-law-firms",
    keyword: "AI for law firms",
    title: "AI for Law Firms That Keeps the Walls Up | Spector",
    description: "AI for law firms with ethical walls that hold in every answer and approval before anything is sent. Copy a one-page AI policy and the questions to ask vendors.",
    line: "Ethical walls that hold in every answer",
    guides: ["/blog/law-practice-management-software", "/blog/legal-workflow-automation", "/blog/law-firm-cybersecurity", "/blog/ai-for-small-law-firms", "/compare/harvey-ai-alternatives", "/blog/law-firm-onboarding"],
  },
};

export const AI_SLUGS = Object.keys(AI_PAGES) as AiSlug[];
/** The pages under /features, by the last part of their address. */
export const FEATURES = Object.fromEntries(AI_SLUGS.filter((s) => AI_PAGES[s].path.startsWith("/features/")).map((s) => [AI_PAGES[s].path.slice("/features/".length), s])) as Record<string, AiSlug>;

export function aiMetadata(slug: AiSlug): Metadata {
  const { title, description, path, keyword } = AI_PAGES[slug];
  const image = { url: `/site/og/ai-${slug}.jpg`, width: 1200, height: 630, alt: `Spector: ${keyword}` };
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

/** What each page tells a search engine: the software and its price, where it sits, and its questions. */
export function aiJsonLd(slug: AiSlug, questions: readonly PageQuestion[]): string {
  const { keyword, path, description } = AI_PAGES[slug];
  return jsonLd([
    {
      "@type": "SoftwareApplication",
      name: "Spector",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description,
      url: new URL(path, siteUrl()).toString(),
      offers: OFFER,
    },
    breadcrumbs([keyword, path]),
    faqPage(questions),
  ]);
}
