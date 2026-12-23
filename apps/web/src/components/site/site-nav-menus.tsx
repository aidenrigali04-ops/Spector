import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductLogo as BrandLogo, SpectorMark, type Product } from "@/components/brand/logos";
import { ProductLogo } from "./demo/marks";
import { SITE_LINKS } from "./links";
import { PRODUCT_PAGES } from "./product/pages";

/*
 * What the site's top menus hold. Solution lists the products by their own logos; Use cases and Resources are plain
 * words. Every link goes somewhere that exists today: a product page, a section of the landing page, /claim, sign-up or sign-in.
 */

export interface MenuItem {
  href: string;
  title: string;
  body: string;
  /** A product's logo, shown in a tile beside the words. */
  logo?: ReactNode;
}

export interface MenuGroup {
  label: string;
  items: MenuItem[];
}

export interface Menu {
  id: "solution" | "use-cases" | "resources";
  label: string;
  groups: MenuGroup[];
  /** The panel's width on wide screens. */
  width: string;
  feature?: "chat" | "profile";
}

const logo = (product: Product) => <BrandLogo product={product} size={22} />;

export const MENUS: Menu[] = [
  {
    id: "solution",
    label: "Solution",
    width: "w-[920px]",
    feature: "chat",
    groups: [
      {
        label: "Research and drafting",
        items: [
          { href: PRODUCT_PAGES.verify.path, title: "Verify", body: "Every citation checked against the opinion", logo: logo("verify") },
          { href: PRODUCT_PAGES.docs.path, title: "Docs", body: "Draft and review with Spector beside you", logo: logo("docs") },
          { href: PRODUCT_PAGES.agreements.path, title: "Agreements", body: "Engagement letters signed on any phone", logo: logo("agreements") },
          { href: PRODUCT_PAGES.portal.path, title: "Client portal", body: "Intake, booking and signing in your name", logo: <ProductLogo product="portal" size={22} /> },
        ],
      },
      {
        label: "Running the practice",
        items: [
          { href: PRODUCT_PAGES.clients.path, title: "Clients", body: "Intake and a conflict check on every request", logo: logo("clients") },
          { href: PRODUCT_PAGES.matters.path, title: "Matters", body: "Each matter's work in one place", logo: logo("matters") },
          { href: PRODUCT_PAGES.calendar.path, title: "Calendar", body: "Deadlines counted, then confirmed", logo: logo("calendar") },
          { href: PRODUCT_PAGES.invoices.path, title: "Invoices", body: "Time on a matter becomes an invoice", logo: logo("invoices") },
        ],
      },
    ],
  },
  {
    id: "use-cases",
    label: "Use cases",
    width: "w-[880px]",
    groups: [
      {
        label: "Who it's for",
        items: [
          { href: PRODUCT_PAGES.solo.path, title: "Solo lawyers", body: "Your whole practice in one workspace" },
          { href: PRODUCT_PAGES["small-firms"].path, title: "Small firms", body: "Shared matters, each in their own role" },
          { href: PRODUCT_PAGES["large-firms"].path, title: "Larger firms", body: "Walls and conflicts across every matter" },
        ],
      },
      {
        label: "What you'll do",
        items: [
          { href: PRODUCT_PAGES.verify.path, title: "Check a brief before filing", body: "Quotes and pin cites matched to the opinion" },
          { href: "/#demo", title: "Review a contract", body: "Risky clauses flagged with their source" },
          { href: PRODUCT_PAGES.clients.path, title: "Take on a new client", body: "From inquiry to signed engagement letter" },
        ],
      },
      {
        label: "Get found",
        items: [
          { href: SITE_LINKS.claim, title: "Claim your profile", body: "A free page clients can find you by" },
          { href: `${SITE_LINKS.claim}#requests`, title: "Get consultation requests", body: "Straight to your workspace" },
          { href: SITE_LINKS.claimIntern, title: "Claim an intern profile", body: "For law students firms can hire" },
          { href: SITE_LINKS.directory, title: "Find a lawyer", body: "The directory, by practice and place" },
        ],
      },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    width: "w-[760px]",
    feature: "profile",
    groups: [
      {
        label: "Learn",
        items: [
          { href: "/#demo", title: "Product tour", body: "Watch the workspace play through a matter" },
          { href: PRODUCT_PAGES.security.path, title: "Security", body: "How Spector keeps client work confidential" },
          { href: SITE_LINKS.blog, title: "Blog", body: "Research, drafting and AI, with sources" },
          { href: "/#faq", title: "Questions lawyers ask", body: "Answers about Spector and profiles" },
        ],
      },
      {
        label: "Get started",
        items: [
          { href: SITE_LINKS.startFree, title: "Start free", body: "The workspace and a profile, free" },
          { href: "/#plans", title: "Talk to us", body: "Set up a plan for your firm" },
          { href: SITE_LINKS.signIn, title: "Sign in", body: "Back to your workspace" },
        ],
      },
    ],
  },
];

/** Solution's feature card: the chat itself, answering from a matter with its sources. */
export function ChatFeature({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/#demo"
      onClick={onNavigate}
      className="group/feature flex h-full flex-col justify-between gap-5 rounded-xl bg-desk p-5 ring-1 ring-[rgb(14_20_34/0.05)] transition-colors hover:bg-[#eceef3]"
    >
      <span>
        <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          <SpectorMark size={20} /> Spector
        </span>
        <span className="mt-1 block text-[13px] leading-5 text-ink-2">One chat that knows your clients, matters and documents.</span>
      </span>
      <span aria-hidden="true" className="flex flex-col gap-2 rounded-lg bg-paper p-3 text-[12px] shadow-[0_1px_2px_rgb(10_20_50/0.06)] ring-1 ring-line">
        <span className="ml-auto max-w-[85%] rounded-lg bg-surface px-2.5 py-1.5 text-ink">What&rsquo;s still open on Ellis?</span>
        <span className="text-ink">
          <b className="font-semibold">The reply brief is due Monday.</b> Three of its four citations need you.
        </span>
        <span className="flex w-fit items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-ink-2">
          <BrandLogo product="docs" size={12} /> Reply brief, draft 3
        </span>
      </span>
      <span className="text-[13px] font-medium text-cta-ink group-hover/feature:underline">See it work</span>
    </Link>
  );
}

/** Resources' feature card: a profile in the directory, verified. */
export function ProfileFeature({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href={SITE_LINKS.claim}
      onClick={onNavigate}
      className="group/feature flex h-full flex-col justify-between gap-5 rounded-xl bg-desk p-5 ring-1 ring-[rgb(14_20_34/0.05)] transition-colors hover:bg-[#eceef3]"
    >
      <span>
        <span className="block text-[15px] font-semibold text-ink">Free lawyer profiles</span>
        <span className="mt-1 block text-[13px] leading-5 text-ink-2">Be found by practice area and place. Free for every lawyer.</span>
      </span>
      <span aria-hidden="true" className="flex items-center gap-3 rounded-lg bg-paper p-3 shadow-[0_1px_2px_rgb(10_20_50/0.06)] ring-1 ring-line">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-[12px] font-semibold text-ink-2">EP</span>
        <span className="min-w-0 text-[12px]">
          <span className="block font-semibold text-ink">Elena Park</span>
          <span className="flex items-center gap-1 whitespace-nowrap text-cta-ink">
            <BadgeCheck className="size-3.5 shrink-0" /> Bar admission verified
          </span>
        </span>
      </span>
      <span className="text-[13px] font-medium text-cta-ink group-hover/feature:underline">Claim your profile</span>
    </Link>
  );
}
