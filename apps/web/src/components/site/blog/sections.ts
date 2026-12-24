import type { AiSlug } from "../ai/pages";
import type { ProductSlug } from "../product/pages";

/* What the library is divided into. Safe in the browser: the hubs' filter reads it. */

export type Section = "blog" | "compare" | "clauses" | "templates";

/** `hub` is the section's own page. The product already uses /templates for a firm's own, so that hub sits under the blog. */
export const SECTIONS: Record<Section, { name: string; one: string; hub: string; title: [string, string]; lead: string; searchTitle: string; description: string }> = {
  blog: {
    name: "Guides",
    one: "Guide",
    hub: "/blog",
    title: ["Written for lawyers,", "sourced like a brief."],
    lead: "Running a firm, choosing software, drafting, and using AI with care. Prices are dated, and the law links to where it’s written.",
    searchTitle: "Blog: guides for lawyers and law firms",
    description: "Guides for lawyers on software, billing, intake, contracts and using AI with care. Prices carry the date we checked them, and facts link to their source.",
  },
  templates: {
    name: "Templates",
    one: "Template",
    hub: "/blog/templates",
    title: ["Legal templates,", "with the reasons left in."],
    lead: "Read the whole document, see what each clause is for, and take it as a Word file. No email needed.",
    searchTitle: "Free legal templates in Word and PDF",
    description: "Free contract and law firm templates you can read in full and download in Word or PDF, with notes on what each clause does and where state law changes it.",
  },
  clauses: {
    name: "Clauses",
    one: "Clause",
    hub: "/clauses",
    title: ["Contract clauses,", "one at a time."],
    lead: "What each clause does, when a court won’t enforce it, and wording to copy for either side of the table.",
    searchTitle: "Contract clauses explained, with sample language",
    description: "What common contract clauses do, when courts refuse to enforce them, the warning signs in review, and sample language you can copy for either side.",
  },
  compare: {
    name: "Comparisons",
    one: "Comparison",
    hub: "/compare",
    title: ["Legal software,", "compared fairly."],
    lead: "What it costs, what it does and who it suits, including when that isn’t us. Prices carry the date we checked them.",
    searchTitle: "Legal software comparisons and pricing",
    description: "Legal software compared: published prices with the date we checked them, what each product does, and which kind of firm it suits.",
  },
};
export const isSection = (s: string): s is Section => s in SECTIONS;

/** What an article is about, and the page about Spector nearest to it: a product, or one of the Legal AI pages. */
export const PILLARS = {
  "Legal AI": { page: "legal-assistant", see: "See how it answers", ask: "Try it on a file you already know", line: "Ask about a matter, and Spector shows where each point came from, or says it couldn’t check one." },
  "Contracts and drafting": { page: "contract-drafting", see: "See how drafting works", ask: "Draft it in an editor built for law firms", line: "Legal numbering that renumbers itself, suggested edits, version history, and Word files in and out." },
  "Clauses and review": { page: "contract-review", see: "Try a review", ask: "Read a contract with its sources beside you", line: "Ask Spector about a contract on a matter, and each answer names the passage it came from." },
  "Clients and intake": { page: "clients", see: "See Clients", ask: "Take on a client with the conflict check done", line: "An intake form’s answers become a lead with the conflict search already run, and a lawyer clears it." },
  "Fees and billing": { page: "invoices", see: "See Invoices", ask: "Turn time on a matter into an invoice", line: "Track time in tenths, set rates by matter, client or lawyer, and approve the invoice before it goes." },
  "Running a firm": { page: "matters", see: "See Matters", ask: "Keep each matter’s work in one place", line: "People, documents, deadlines, discovery and billing on one matter, with a lawyer’s approval before anything leaves the firm." },
  Litigation: { page: "verify", see: "See Verify", ask: "Check the citations before you file", line: "Spector looks up each case you cite, compares each quotation word by word, and shows you what needs another look." },
} as const satisfies Record<string, { page: ProductSlug | AiSlug; see: string; ask: string; line: string }>;
export type Pillar = keyof typeof PILLARS;
/** A subject has its own address in the library: /blog#legal-ai opens on Legal AI. */
export const subjectHash = (p: Pillar) => `#${p.toLowerCase().replaceAll(" ", "-")}`;
export const subjectAt = (hash: string) => (Object.keys(PILLARS) as Pillar[]).find((p) => subjectHash(p) === hash) ?? null;
/** A list has a search and a choice of subject from this many articles. With fewer, a reader sees them all anyway. */
export const FILTERS_FROM = 12;

export interface ArticleCard {
  section: Section;
  slug: string;
  path: string;
  title: string;
  /** The sentence under the title. */
  standfirst: string;
  pillar: Pillar;
  /** ISO date. */
  date: string;
  minutes: number;
}

export const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Quotation marks and apostrophes as a printer sets them. The files are typed with straight ones. */
export const curly = (s: string) =>
  s
    .replace(/(^|[\s([])"/g, "$1“")
    .replace(/"/g, "”")
    .replace(/(^|[\s([])'(?=\w)/g, "$1‘")
    .replace(/'/g, "’");
