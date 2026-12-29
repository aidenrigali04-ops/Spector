import { formatMoney } from "@spector/core";
import { clsx } from "clsx";
import Link from "next/link";
import type { MoneyBar as Bar } from "@/server/billing/invoices";
import { FOCUS_RING } from "../ui";

/*
 * QuickBooks' money bar above the invoices: unpaid (overdue, then not due yet), each opening its tab, and what was
 * received in the last 30 days, which opens Payments. Whatever the filters: it's the firm's position, not the list's.
 */

const pct = (part: number, whole: number) => (whole > 0 ? Math.max(part > 0 ? 3 : 0, Math.round((part / whole) * 100)) : 0);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function MoneyBar({ bar, hrefOf }: { bar: Bar; hrefOf: (tab: "past_due" | "outstanding") => string }) {
  const unpaid = bar.overdue.cents + bar.notDue.cents;
  const overduePct = pct(bar.overdue.cents, unpaid);
  const figure = (href: string, cents: number, label: string, tone: string) => (
    <Link href={href} className={clsx("group rounded-sm", FOCUS_RING)}>
      <span className={clsx("block text-base font-semibold tabular-nums group-hover:underline", tone)}>{formatMoney(cents)}</span>
      <span className="text-xs text-muted">{label}</span>
    </Link>
  );
  return (
    <section aria-label="Money owed and collected" className="grid gap-4 rounded-lg border border-line bg-card p-4 md:grid-cols-[2fr_1fr]">
      <div>
        <p className="text-xs font-medium text-muted">
          Unpaid <span className="ml-1 text-ink tabular-nums">{formatMoney(unpaid)}</span>
        </p>
        <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface" aria-hidden>
          <div className="bg-danger-mark" style={{ width: `${overduePct}%` }} />
          <div className="bg-cta/70" style={{ width: `${unpaid > 0 ? 100 - overduePct : 0}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
          {figure(hrefOf("past_due"), bar.overdue.cents, `${plural(bar.overdue.count, "invoice")} overdue`, "text-danger")}
          {figure(hrefOf("outstanding"), bar.notDue.cents, `${plural(bar.notDue.count, "invoice")} not due yet`, "text-ink")}
        </div>
      </div>
      <div className="border-line md:border-l md:pl-4">
        <p className="text-xs font-medium text-muted">Received, last 30 days</p>
        <div className="mt-2 h-2 rounded-full bg-ok-mark/70" aria-hidden />
        <div className="mt-2">{figure("/invoices/payments", bar.received30.cents, `on ${plural(bar.received30.count, "invoice")}`, "text-ok")}</div>
      </div>
    </section>
  );
}
