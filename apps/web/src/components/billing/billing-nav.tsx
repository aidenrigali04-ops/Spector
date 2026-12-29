"use client";

import { clsx } from "clsx";
import { Settings } from "lucide-react";
import Link from "next/link";
import { FOCUS_RING } from "../ui";

/*
 * Billing's own tabs, as Stripe's sub-navigation: Invoices, Payments, Retainers, Time, Expenses, Rates and Overview.
 * Someone who doesn't see billing (a paralegal) has only their Time and Expenses. The firm's invoicing settings are at
 * the end, as QuickBooks' gear.
 */

export type BillingTab = "invoices" | "payments" | "retainers" | "time" | "expenses" | "rates" | "overview";

const TABS: { tab: BillingTab; label: string; href: string; money: boolean }[] = [
  { tab: "invoices", label: "Invoices", href: "/invoices", money: true },
  { tab: "payments", label: "Payments", href: "/invoices/payments", money: true },
  { tab: "retainers", label: "Retainers", href: "/invoices/retainers", money: true },
  { tab: "time", label: "Time", href: "/invoices/time", money: false },
  { tab: "expenses", label: "Expenses", href: "/invoices/expenses", money: false },
  { tab: "rates", label: "Rates", href: "/invoices/rates", money: true },
  { tab: "overview", label: "Overview", href: "/invoices/overview", money: true },
];

/** Where the tabs don't all fit (a phone), the one you're on is in view from the start. */
function showCurrent(nav: HTMLElement | null) {
  const here = nav?.querySelector("[aria-current]");
  if (!nav || !here) return;
  const past = here.getBoundingClientRect().right - nav.getBoundingClientRect().right;
  if (past > 0) nav.scrollLeft += past;
}

export function BillingNav({ current, seesBilling }: { current: BillingTab; seesBilling: boolean }) {
  return (
    <nav ref={showCurrent} aria-label="Billing" className="scroll-quiet -mx-1 -mt-3 overflow-x-auto px-1 pt-1">
      <ul className="flex w-max min-w-full gap-5 border-b border-line">
        {TABS.filter((t) => seesBilling || !t.money).map((t) => {
          const here = t.tab === current;
          return (
            <li key={t.tab}>
              <Link
                href={t.href}
                aria-current={here ? "page" : undefined}
                className={clsx(
                  "-mb-px inline-flex h-10 items-center border-b-2 text-sm transition-colors duration-[var(--dur-fast)]",
                  here ? "border-cta font-medium text-cta-ink" : "border-transparent text-ink-2 hover:text-ink",
                  FOCUS_RING,
                )}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
        {seesBilling ? (
          <li className="ml-auto">
            <Link href="/settings/invoicing" className={clsx("inline-flex h-10 items-center gap-1.5 text-sm text-ink-2 transition-colors duration-[var(--dur-fast)] hover:text-ink", FOCUS_RING)}>
              <Settings aria-hidden className="size-4" />
              Settings
            </Link>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
