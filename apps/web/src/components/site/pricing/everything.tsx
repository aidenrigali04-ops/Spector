"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useState } from "react";
import { ProductLogo as BrandLogo, SpectorMark, type Product } from "@/components/brand/logos";
import { ProductLogo } from "../demo/marks";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS } from "../links";
import { PRODUCT_PAGES } from "../product/pages";

const logo = (product: Product) => <BrandLogo product={product} size={26} />;

/** Every part of Spector, each with a real screen of it (public/site/try-*.webp). */
const PARTS = [
  { id: "ask", name: "Chat", line: "Ask about a case and see the page it came from", href: SITE_LINKS.demo, mark: <SpectorMark size={26} /> },
  { id: "verify", name: "Verify", line: "Every citation checked against the opinion", href: PRODUCT_PAGES.verify.path, mark: logo("verify") },
  { id: "docs", name: "Docs", line: "Briefs and contracts, from your templates or ours", href: PRODUCT_PAGES.docs.path, mark: logo("docs") },
  { id: "agreements", name: "Agreements", line: "Letters your clients sign on a phone", href: PRODUCT_PAGES.agreements.path, mark: logo("agreements") },
  { id: "clients", name: "Clients", line: "Intake, with the conflict search done first", href: PRODUCT_PAGES.clients.path, mark: logo("clients") },
  { id: "matters", name: "Matters", line: "Each case’s people, papers and dates", href: PRODUCT_PAGES.matters.path, mark: logo("matters") },
  { id: "calendar", name: "Calendar", line: "Court deadlines, counted and confirmed", href: PRODUCT_PAGES.calendar.path, mark: logo("calendar") },
  { id: "meetings", name: "Meetings", line: "Notes, and who promised what by when", href: PRODUCT_PAGES.meetings.path, mark: logo("meetings") },
  { id: "messages", name: "Messages", line: "A channel for every client and matter", href: PRODUCT_PAGES.messages.path, mark: logo("messages") },
  { id: "invoices", name: "Invoices", line: "Time on a matter becomes a bill", href: PRODUCT_PAGES.invoices.path, mark: logo("invoices") },
  { id: "portal", name: "Client portal", line: "Intake, booking and signing in your firm’s name", href: PRODUCT_PAGES.portal.path, mark: <ProductLogo product="portal" size={26} /> },
] as const;

export function Everything() {
  const [on, setOn] = useState<(typeof PARTS)[number]["id"]>("ask");
  return (
    <section aria-labelledby="all-title" className={SECTION_Y}>
      <Shell>
        <h2 id="all-title" className={H2}>
          All of it, <Soft>from the first day.</Soft>
        </h2>
        <p className={`${LEDE} mt-4 max-w-[52ch]`}>There&rsquo;s one plan, so there&rsquo;s nothing to unlock later.</p>
        <div className="mt-9 grid gap-x-12 lg:mt-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <ul className="border-t border-line-strong">
            {PARTS.map((p) => (
              <li key={p.id} className="border-b border-line-strong">
                <Link
                  href={p.href}
                  onPointerEnter={() => setOn(p.id)}
                  onFocus={() => setOn(p.id)}
                  className={clsx(
                    "flex items-center gap-4 py-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                    on === p.id ? "text-ink lg:text-cta-ink" : "text-ink",
                  )}
                >
                  <span aria-hidden="true" className="grid size-[26px] shrink-0 place-items-center">
                    {p.mark}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[19px] leading-6 font-medium tracking-[-0.022em]">{p.name}</span>
                    <span className="block text-[14.5px] leading-[1.45] text-ink-2">{p.line}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div aria-hidden="true" className="max-lg:hidden">
            <div className="sticky top-28">
              <div className="site-float relative aspect-[1656/1000] overflow-hidden rounded-[18px] bg-paper">
                {PARTS.map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element -- a sized still of a real screen; the optimizer isn't available on this deployment.
                  <img
                    key={p.id}
                    src={`/site/try-${p.id}.webp`}
                    alt=""
                    width={1656}
                    height={1000}
                    loading="lazy"
                    decoding="async"
                    className={clsx("absolute inset-0 size-full object-cover object-top transition-opacity duration-200 motion-reduce:transition-none", on === p.id ? "opacity-100" : "opacity-0")}
                  />
                ))}
              </div>
              <SampleNote>Screens from a sample firm. Its people and cases are fictional.</SampleNote>
            </div>
          </div>
        </div>
      </Shell>
    </section>
  );
}
