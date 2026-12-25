import { OFFER } from "../links";
import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/*
 * The product pages: what each is called, how it reads in a search result, and its share picture. The menus, the
 * footer, the sitemap and "More of Spector" all read this list, so a new page is added here once.
 */

export type ProductSlug = "verify" | "docs" | "agreements" | "clients" | "calendar" | "invoices" | "matters" | "meetings" | "messages" | "portal" | "security" | "solo" | "small-firms" | "large-firms" | PracticeSlug;
/** The kinds of practice with a page of their own, in the order the menus list them. */
export type PracticeSlug = "litigation" | "family-law" | "estate-planning" | "real-estate" | "business-law";

export interface ProductPageInfo {
  name: string;
  /** Products are under /product, and pages for a kind of firm under /for. */
  path: `/product/${string}` | `/for/${string}`;
  /** The three pages a reader of this one would want next. */
  next: [ProductSlug, ProductSlug, ProductSlug];
  title: string;
  description: string;
  /** What it does, in the words of a link to it. */
  line: string;
}

export const PRODUCT_PAGES: Record<ProductSlug, ProductPageInfo> = {
  verify: {
    name: "Verify",
    path: "/product/verify",
    next: ["docs", "matters", "security"],
    title: "Legal citation checker: check a brief before you file | Spector",
    description:
      "Spector runs six checks on every case you cite: that it exists, its name and court, the pin cite, the quotation word by word, whether it supports your point, and later treatment.",
    line: "Every citation checked against the opinion",
  },
  docs: {
    name: "Docs",
    path: "/product/docs",
    next: ["verify", "agreements", "matters"],
    title: "Legal document editor with redlines and automatic numbering | Spector",
    description:
      "Write briefs and contracts in an editor built for law firms: legal numbering that renumbers itself, footnotes, a table of contents, suggested edits, version history, and Word files in and out.",
    line: "Briefs and contracts, with numbering that keeps up",
  },
  agreements: {
    name: "Agreements",
    path: "/product/agreements",
    next: ["clients", "portal", "invoices"],
    title: "E-signatures for law firms: engagement letters and fee agreements | Spector",
    description:
      "Send an engagement letter your client can read and sign on a phone. Every signed copy comes with a certificate: who signed, when, from where, and a fingerprint of exactly what they signed.",
    line: "Engagement letters signed on any phone",
  },
  clients: {
    name: "Clients",
    path: "/product/clients",
    next: ["matters", "agreements", "calendar"],
    title: "Client intake and conflict checks for law firms | Spector",
    description:
      "Search every client, former client and opposing party before you take someone on. In Spector a matter can't open until its conflicts are cleared and its engagement letter is signed.",
    line: "Intake with the conflict check done first",
  },
  calendar: {
    name: "Calendar",
    path: "/product/calendar",
    next: ["meetings", "matters", "invoices"],
    title: "Legal calendar and deadline tracking for law firms | Spector",
    description:
      "Count court deadlines from the day that triggers them, move them together when it changes, and have a second attorney confirm each one. Reminders go to two lawyers, and walled matters show only as busy.",
    line: "Deadlines counted, then confirmed by a second lawyer",
  },
  invoices: {
    name: "Invoices",
    path: "/product/invoices",
    next: ["matters", "calendar", "agreements"],
    title: "Legal time tracking and billing software | Spector",
    description:
      "Track time in tenths of an hour, set rates by matter, client or lawyer, and turn unbilled work into an invoice the lead attorney approves. No work is billed twice, and a final invoice can’t be changed.",
    line: "Time on a matter becomes an invoice",
  },
  matters: {
    name: "Matters",
    path: "/product/matters",
    next: ["messages", "calendar", "docs"],
    title: "Matter management software for law firms | Spector",
    description:
      "Everything about a case in one place: its people, documents, deadlines, discovery, offers and theory, with Spector ready to answer from any of it and show you the page it came from.",
    line: "Each matter’s work in one place",
  },
  meetings: {
    name: "Meetings",
    path: "/product/meetings",
    next: ["calendar", "matters", "agreements"],
    title: "Meeting notes for lawyers, with tasks and consent | Spector",
    description:
      "Take notes on a client call, an interview or deposition prep. Turn what somebody promised into a task with an owner and a due date, and keep what you really think in a block only you can read.",
    line: "Notes, and who promised what by when",
  },
  messages: {
    name: "Messages",
    path: "/product/messages",
    next: ["matters", "security", "meetings"],
    title: "Law firm chat, with a channel for every matter | Spector",
    description:
      "Every client and matter gets its own channel, open only to the people working on it. Talk about a case where the case is, and keep a record of what was changed or taken down.",
    line: "A channel for every client and matter",
  },
  portal: {
    name: "Client portal",
    path: "/product/client-portal",
    next: ["agreements", "clients", "calendar"],
    title: "Client intake, booking and signing in your firm’s name | Spector",
    description:
      "Clients ask for help, book a consultation, and read and sign their engagement letter on a phone, on pages that carry your firm’s name and color. No account, no password, nothing to install.",
    line: "Intake, booking and signing in your firm’s name",
  },
  security: {
    name: "Security",
    path: "/product/security",
    next: ["matters", "verify", "large-firms"],
    title: "Law firm security: ethical walls, approvals and an audit log | Spector",
    description:
      "Ethical walls enforced in the database, approval before anything leaves the firm, two-step sign-in, and a record of who did what. What Spector does to protect client confidences, and what it doesn’t do yet.",
    line: "Walls, approvals and a record of who did what",
  },
  solo: {
    name: "Solo lawyers",
    path: "/for/solo-lawyers",
    next: ["verify", "clients", "invoices"],
    title: "Practice management software for solo lawyers | Spector",
    description:
      "Run your whole practice from one workspace: intake and conflicts, engagement letters, documents, deadlines, time and invoices, with every citation checked before you file. Free for 7 days.",
    line: "Your whole practice in one workspace",
  },
  "small-firms": {
    name: "Small firms",
    path: "/for/small-firms",
    next: ["matters", "calendar", "invoices"],
    title: "Law firm software for small firms | Spector",
    description:
      "One place for a small firm’s clients, matters, documents, calendar and billing. Everyone sees what their role needs, a colleague can cover a matter until a set date, and nothing goes out unapproved.",
    line: "Shared matters, with everyone in their own role",
  },
  "large-firms": {
    name: "Larger firms",
    path: "/for/large-firms",
    next: ["security", "clients", "matters"],
    title: "Ethical walls, conflicts and AI for larger law firms | Spector",
    description:
      "Conflict checks across every client and party, ethical walls that hold in search, chat and reports, approvals, and an audit log of people and AI. Bring your client list in and try it on one practice group.",
    line: "Walls and conflicts that hold across hundreds of matters",
  },
  litigation: {
    name: "Litigation",
    path: "/for/litigation",
    next: ["calendar", "verify", "matters"],
    title: "Litigation software: deadlines, discovery and briefs | Spector",
    description:
      "Say when your client was served and see the first 90 days of a federal case, with the rule behind each date. Then track discovery, draft and check your briefs in one workspace.",
    line: "Deadlines, discovery and briefs",
  },
  "family-law": {
    name: "Family law",
    path: "/for/family-law",
    next: ["portal", "agreements", "calendar"],
    title: "Family law software: parenting time, papers and clients | Spector",
    description:
      "Count the nights each parent has in a year, see where the count changes child support, and put the schedule in a parenting plan. One workspace for family lawyers and their clients.",
    line: "Parenting time, papers and clients",
  },
  "estate-planning": {
    name: "Estate planning",
    path: "/for/estate-planning",
    next: ["docs", "agreements", "clients"],
    title: "Estate planning software: wills, trusts and who signs | Spector",
    description:
      "Draft the will, the trust and the powers of attorney, find every paper that still names someone who has died, and see who has to be in the room to sign in CA, FL, NY and TX.",
    line: "Wills, trusts and who signs them",
  },
  "real-estate": {
    name: "Real estate",
    path: "/for/real-estate",
    next: ["docs", "matters", "agreements"],
    title: "Real estate law software: legal descriptions and closings | Spector",
    description:
      "Paste a legal description, see it drawn and find out whether it closes. Then keep the closing list, the leases and the deed in one workspace, each item with the person you're waiting for.",
    line: "Legal descriptions, leases and closings",
  },
  "business-law": {
    name: "Business law",
    path: "/for/business-law",
    next: ["docs", "agreements", "invoices"],
    title: "Business law software: contracts and redlines | Spector",
    description:
      "Redline a contract, compare any two versions, see what your client agreed to last time and what a SAFE does to who owns the company. One workspace for business lawyers.",
    line: "Contracts, redlines and company papers",
  },
};

export const PRODUCT_SLUGS = Object.keys(PRODUCT_PAGES) as ProductSlug[];

/** The parts of Spector, the pages for a kind of firm, and the ones for a kind of practice. */
export const PRODUCTS = PRODUCT_SLUGS.filter((s) => PRODUCT_PAGES[s].path.startsWith("/product/"));
export const PRACTICES: PracticeSlug[] = ["litigation", "family-law", "estate-planning", "real-estate", "business-law"];
export const AUDIENCES = PRODUCT_SLUGS.filter((s) => PRODUCT_PAGES[s].path.startsWith("/for/") && !PRACTICES.some((p) => p === s));

export interface PageQuestion {
  q: string;
  a: string;
}

export function productMetadata(slug: ProductSlug): Metadata {
  const { title, description, path, name } = PRODUCT_PAGES[slug];
  const image = { url: `/site/og/${slug}.jpg`, width: 1200, height: 630, alt: `Spector: ${name}` };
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

/** What the page is, where it sits, and its questions, for search engines and AI assistants. Safe inside a script tag. */
export function productJsonLd(slug: ProductSlug, questions: PageQuestion[]): string {
  const { name, path, description } = PRODUCT_PAGES[slug];
  const base = siteUrl();
  const url = new URL(path, base).toString();
  const home = new URL("/", base).toString();
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "@id": `${url}#app`,
        name: path.startsWith("/for/") ? "Spector" : `Spector ${name}`,
        url,
        description,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        audience: { "@type": "Audience", audienceType: "Lawyers and law firms" },
        offers: OFFER,
        isPartOf: { "@type": "WebSite", name: "Spector", url: home },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Spector", item: home },
          { "@type": "ListItem", position: 2, name, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: questions.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      },
    ],
  }).replace(/</g, "\\u003c");
}
