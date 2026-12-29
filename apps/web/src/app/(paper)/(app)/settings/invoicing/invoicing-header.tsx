import { clsx } from "clsx";
import Link from "next/link";
import { FOCUS_RING } from "@/components/ui";
import { SettingsHeader } from "../settings-ui";

/*
 * What the four pages of Settings, Invoicing start with (M5, Slice 5d): the settings themselves, the firm's expense
 * types, its flat fees and its sales tax rates.
 */

export type InvoicingTab = "general" | "expense-types" | "flat-fees" | "sales-tax";

const TABS: { tab: InvoicingTab; label: string; href: string }[] = [
  { tab: "general", label: "General", href: "/settings/invoicing" },
  { tab: "expense-types", label: "Expense types", href: "/settings/invoicing/expense-types" },
  { tab: "flat-fees", label: "Flat fees", href: "/settings/invoicing/flat-fees" },
  { tab: "sales-tax", label: "Sales tax", href: "/settings/invoicing/sales-tax" },
];

export function InvoicingHeader({ current }: { current: InvoicingTab }) {
  return (
    <>
      <SettingsHeader title="Invoicing">How the firm&apos;s invoices are numbered, what they say, how time is billed and when clients are reminded.</SettingsHeader>
      <nav aria-label="Invoicing settings" className="mb-6">
        <ul className="flex gap-5 border-b border-line max-sm:gap-4">
          {TABS.map((t) => (
            <li key={t.tab}>
              <Link
                href={t.href}
                aria-current={t.tab === current ? "page" : undefined}
                className={clsx(
                  "-mb-px inline-flex h-10 items-center border-b-2 text-sm transition-colors duration-[var(--dur-fast)]",
                  t.tab === current ? "border-cta font-medium text-cta-ink" : "border-transparent text-ink-2 hover:text-ink",
                  FOCUS_RING,
                )}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
