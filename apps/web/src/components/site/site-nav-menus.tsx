import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductLogo as BrandLogo, SpectorMark, type Product } from "@/components/brand/logos";
import { AI_PAGES } from "./ai/pages";
import { ProductLogo } from "./demo/marks";
import { SITE_LINKS } from "./links";
import { PRACTICES, PRODUCT_PAGES } from "./product/pages";
import { TOOLS } from "./tools/tools";

/*
 * What the site's top menus hold. Solution lists the products by their own logos with a few words each; every other
 * menu is titles alone, so it reads at a glance (owner, 2026-12-23). Every link goes somewhere that exists today.
 */

export interface MenuItem {
  href: string;
  title: string;
  body?: string;
  /** A product's logo, shown in a tile beside the words. */
  logo?: ReactNode;
}

export interface MenuGroup {
  label: string;
  items: MenuItem[];
}

export interface Menu {
  id: "solution" | "use-cases" | "directory" | "resources";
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
    width: "w-[820px]",
    feature: "chat",
    groups: [
      {
        label: "Working on a case",
        items: [
          { href: PRODUCT_PAGES.verify.path, title: "Verify", body: "Check every citation", logo: logo("verify") },
          // The connector: Spector inside the assistant a lawyer already uses. It carries Spector's own mark.
          { href: SITE_LINKS.connect, title: "AI connector", body: "In ChatGPT and Claude", logo: <SpectorMark size={22} /> },
          { href: PRODUCT_PAGES.docs.path, title: "Docs", body: "Draft and review", logo: logo("docs") },
          { href: PRODUCT_PAGES.agreements.path, title: "Agreements", body: "Send and sign", logo: logo("agreements") },
          { href: PRODUCT_PAGES.meetings.path, title: "Meetings", body: "Notes and promises", logo: logo("meetings") },
          { href: PRODUCT_PAGES.messages.path, title: "Messages", body: "A channel per matter", logo: logo("messages") },
        ],
      },
      {
        label: "Running the practice",
        items: [
          { href: PRODUCT_PAGES.clients.path, title: "Clients", body: "Intake and conflicts", logo: logo("clients") },
          { href: PRODUCT_PAGES.matters.path, title: "Matters", body: "Each case in one place", logo: logo("matters") },
          { href: PRODUCT_PAGES.calendar.path, title: "Calendar", body: "Deadlines, counted", logo: logo("calendar") },
          { href: PRODUCT_PAGES.invoices.path, title: "Invoices", body: "Time into bills", logo: logo("invoices") },
          { href: PRODUCT_PAGES.portal.path, title: "Client portal", body: "Intake and booking", logo: <ProductLogo product="portal" size={22} /> },
        ],
      },
    ],
  },
  {
    id: "use-cases",
    label: "Use cases",
    width: "w-[600px]",
    groups: [
      {
        label: "Who it’s for",
        items: [
          { href: PRODUCT_PAGES.solo.path, title: "Solo lawyers" },
          { href: PRODUCT_PAGES["small-firms"].path, title: "Small firms" },
          { href: PRODUCT_PAGES["large-firms"].path, title: "Larger firms" },
        ],
      },
      {
        label: "Practice areas",
        items: PRACTICES.map((s) => ({ href: PRODUCT_PAGES[s].path, title: PRODUCT_PAGES[s].name })),
      },
      {
        label: "What you’ll do",
        items: [
          { href: AI_PAGES["contract-review"].path, title: "Review a contract" },
          { href: AI_PAGES["contract-drafting"].path, title: "Draft a contract" },
          { href: AI_PAGES["document-review"].path, title: "Read the records" },
          { href: AI_PAGES["legal-assistant"].path, title: "Ask about a matter" },
        ],
      },
    ],
  },
  {
    id: "directory",
    label: "Directory",
    width: "w-[720px]",
    feature: "profile",
    groups: [
      {
        label: "Lawyers",
        items: [
          { href: SITE_LINKS.directory, title: "Find a lawyer" },
          { href: SITE_LINKS.checkLawyer, title: "Check a lawyer" },
          { href: SITE_LINKS.claimSignUp, title: "Create free profile" },
        ],
      },
      {
        label: "Interns",
        items: [
          { href: SITE_LINKS.interns, title: "Find an intern" },
          { href: SITE_LINKS.internSignUp, title: "Create intern profile" },
        ],
      },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    width: "w-[420px]",
    groups: [
      {
        label: "Free tools",
        items: [
          { href: SITE_LINKS.templates, title: "Legal templates" },
          { href: SITE_LINKS.citations, title: "Citation checker" },
          { href: SITE_LINKS.connect, title: "Spector in ChatGPT and Claude" },
          { href: TOOLS["billable-hours"].path, title: TOOLS["billable-hours"].short },
          { href: SITE_LINKS.demo, title: "Sample firm" },
        ],
      },
      {
        label: "Learn",
        items: [
          { href: SITE_LINKS.blog, title: "Blog" },
          { href: AI_PAGES.lawyers.path, title: AI_PAGES.lawyers.name },
          { href: PRODUCT_PAGES.security.path, title: "Security" },
          { href: SITE_LINKS.help, title: "Help" },
          { href: SITE_LINKS.contact, title: "Contact" },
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
        <span className="mt-1 block text-[13px] leading-5 text-ink-2">One chat that knows your cases.</span>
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

/** Directory's feature card: a profile in it, verified. */
export function ProfileFeature({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href={SITE_LINKS.claim}
      onClick={onNavigate}
      className="group/feature flex h-full flex-col justify-between gap-5 rounded-xl bg-desk p-5 ring-1 ring-[rgb(14_20_34/0.05)] transition-colors hover:bg-[#eceef3]"
    >
      <span>
        <span className="block text-[15px] font-semibold text-ink">Are you a lawyer?</span>
        <span className="mt-1 block text-[13px] leading-5 text-ink-2">Be found by clients, free.</span>
      </span>
      <span aria-hidden="true" className="flex items-center gap-3.5 rounded-lg bg-paper p-3.5 shadow-[0_1px_2px_rgb(10_20_50/0.06)] ring-1 ring-line">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small portrait, already sized. */}
        <img src="/site/elena-park.webp" alt="" width={48} height={48} loading="lazy" className="size-12 shrink-0 rounded-lg object-cover" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <span className="truncate">Elena Park</span>
            <BadgeCheck className="size-4 shrink-0 text-cta" />
          </span>
          <span className="mt-0.5 block truncate text-[12.5px] text-ink-2">Family lawyer, Brooklyn</span>
        </span>
      </span>
      <span className="text-[13px] font-medium text-cta-ink group-hover/feature:underline">See how it works</span>
    </Link>
  );
}
