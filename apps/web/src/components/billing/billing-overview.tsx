"use client";

import {
  AGING,
  agingDueRange,
  DEFAULT_INVOICE_QUERY,
  formatMoney,
  formatRate,
  invoiceQueryToParams,
  moneyTicks,
  OVERVIEW_PERIODS,
  ratePermille,
  shortMoney,
  WORK_AGES,
  type AgingKey,
  type InvoiceQuery,
  type OverviewPeriod,
} from "@spector/core";
import { clsx } from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Overview, RateRow } from "@/server/billing/overview";
import { BillingNav } from "./billing-nav";
import { EmptyState, FOCUS_RING, Segmented, Select, Table, TBody, TD, TH, THead, Tip } from "../ui";

const FRAME = "mx-auto flex w-full max-w-[1100px] flex-col gap-8 px-4 py-6 md:px-6";
const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const MONTH_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const monthOf = (month: string) => new Date(`${month}-01T00:00:00Z`);

/** The invoice list, narrowed: a figure here opens the invoices behind it. */
const invoicesAt = (query: Partial<InvoiceQuery>) => `/invoices?${invoiceQueryToParams({ ...DEFAULT_INVOICE_QUERY, tab: "outstanding", ...query })}`;
const invoices = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "invoice" : "invoices"}`;

/** The firm's billing at a glance: what is owed and how old it is, what came in, what isn't billed yet, and the rates. */
export function BillingOverview({ overview: o, period }: { overview: Overview; period: OverviewPeriod }) {
  const aged = AGING.map((a) => ({ ...a, ...o.aging[a.key] }));
  const owed = aged.reduce((s, a) => s + a.cents, 0);
  const overdue = owed - o.aging.current.cents;
  const overdueCount = aged.reduce((n, a) => n + (a.key === "current" ? 0 : a.count), 0);
  const work = o.unbilled && WORK_AGES.map((w) => ({ ...w, ...o.unbilled![w.key] }));
  const unbilled = work?.reduce((s, w) => s + w.cents, 0) ?? 0;
  const thisMonth = o.collected.at(-1)!;

  return (
    <div className={FRAME}>
      <div className="flex flex-col gap-4">
        <BillingNav current="overview" seesBilling />
        <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-line lg:grid-cols-4">
          <Figure label="Owed to the firm" cents={owed} href={invoicesAt({})} note={invoices(aged.reduce((n, a) => n + a.count, 0))} />
          <Figure label="Past due" cents={overdue} href={invoicesAt({ tab: "past_due" })} note={invoices(overdueCount)} danger={overdue > 0} />
          <Figure label={`Collected in ${MONTH.format(monthOf(thisMonth.month))}`} cents={thisMonth.cents} href="/invoices/payments" note="Into operating, less refunds" />
          {work ? <Figure label="Not billed yet" cents={unbilled} href={`/invoices/runs?through=${o.today}`} note="Time and expenses" /> : null}
        </dl>
      </div>

      <Section id="aging" title="What is owed, by age" note="Open invoices, by how long past the due date.">
        {owed === 0 ? (
          <EmptyState title="Nothing is owed">Open invoices appear here until they are paid.</EmptyState>
        ) : (
          <>
            <Bars rows={aged.map((a) => ({ key: a.key, label: a.label, cents: a.cents, note: invoices(a.count), href: a.count ? invoicesAt(agingDueRange(a.key, o.today)) : null }))} />
            <OwingTable overview={o} />
          </>
        )}
      </Section>

      <Collected months={o.collected} />

      {work ? (
        <Section
          id="unbilled"
          title="Not billed yet"
          note="Work on no invoice, at its recorded rate. On flat-fee, contingency and pro bono matters, only expenses."
          aside={
            <Link href={`/invoices/runs?through=${o.today}`} className={`text-sm text-cta-ink ${LINK}`}>
              Bill clients
            </Link>
          }
        >
          {/* By what there is, not by what it comes to: time with no rate yet is still to be billed. */}
          {work.every((w) => w.items === 0) ? <EmptyState title="Everything is billed" /> : <Bars rows={work.map((w) => ({ key: w.key, label: w.label, cents: w.cents, note: `${w.items.toLocaleString("en-US")} ${w.items === 1 ? "item" : "items"}`, href: null }))} />}
        </Section>
      ) : null}

      <Rates overview={o} period={period} />
    </div>
  );
}

function Figure({ label, cents, note, href, danger = false }: { label: string; cents: number; note: string; href: string; danger?: boolean }) {
  return (
    <div className="-mt-px -ml-px flex flex-col gap-0.5 border-t border-l border-line px-4 py-3">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="flex flex-col gap-0.5">
        <Link href={href} className={clsx("self-start text-lg font-semibold tabular-nums", danger ? "text-danger" : "text-ink", LINK)}>
          {formatMoney(cents)}
        </Link>
        <span className="text-xs text-muted">{note}</span>
      </dd>
    </div>
  );
}

function Section({ id, title, note, aside, children }: { id: string; title: string; note: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-0.5">
          <h2 id={id} className="text-base font-semibold text-ink">
            {title}
          </h2>
          <p className="max-w-2xl text-sm text-muted">{note}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Amounts side by side: each row says its own amount, so the bar only helps compare them. One grid, so every bar is drawn on the same width. */
function Bars({ rows }: { rows: { key: string; label: string; cents: number; note: string; href: string | null }[] }) {
  const most = Math.max(...rows.map((r) => r.cents), 1);
  return (
    <ul className="grid grid-cols-[7.5rem_1fr_auto] gap-x-3 gap-y-1 text-sm sm:grid-cols-[9rem_1fr_minmax(7rem,auto)_minmax(6rem,auto)]">
      {rows.map((r) => (
        <li key={r.key} className="col-span-full grid grid-cols-subgrid items-center py-1">
          <span className="text-ink-2">{r.label}</span>
          <span aria-hidden className="h-4">
            {r.cents > 0 ? <span className="block h-full min-w-0.5 rounded-r-xs bg-cta" style={{ width: `${(r.cents / most) * 100}%` }} /> : null}
          </span>
          <span className="text-right font-medium text-ink tabular-nums">
            {r.href ? (
              <Link href={r.href} className={LINK}>
                {formatMoney(r.cents)}
              </Link>
            ) : (
              formatMoney(r.cents)
            )}
          </span>
          <span className="hidden text-right text-muted tabular-nums sm:block">{r.note}</span>
        </li>
      ))}
    </ul>
  );
}

/** Who owes it, as an aged receivables report reads. */
function OwingTable({ overview: o }: { overview: Overview }) {
  const money = (cents: number) => (cents ? formatMoney(cents) : "—");
  return (
    <div className="flex flex-col gap-2">
      <Table label="What each client owes, by age">
        <THead>
          <tr>
            <TH>Client</TH>
            {AGING.map((a) => (
              <TH key={a.key} align="right">
                {a.label}
              </TH>
            ))}
            <TH align="right">Total</TH>
          </tr>
        </THead>
        <TBody>
          {o.owing.map((c) => (
            <tr key={c.clientId}>
              <TD className="min-w-36 font-medium">
                <Link href={invoicesAt({ clientId: c.clientId })} className={LINK}>
                  {c.clientName}
                </Link>
              </TD>
              {AGING.map((a) => (
                <TD key={a.key} numeric className={c.cents[a.key as AgingKey] ? undefined : "text-muted"}>
                  {money(c.cents[a.key as AgingKey])}
                </TD>
              ))}
              <TD numeric className="font-medium">
                {formatMoney(c.totalCents)}
              </TD>
            </tr>
          ))}
        </TBody>
      </Table>
      {o.owingClients > o.owing.length ? (
        <p className="text-sm text-muted">
          The {o.owing.length} clients who owe most, of {o.owingClients.toLocaleString("en-US")}.{" "}
          <Link href={invoicesAt({})} className={`text-cta-ink ${LINK}`}>
            See every open invoice
          </Link>
        </p>
      ) : null}
    </div>
  );
}

/** Twelve columns, one a month, each with its amount in a tip. Table shows the same months as rows. */
function Collected({ months }: { months: Overview["collected"] }) {
  const [asTable, setAsTable] = useState(false);
  const most = Math.max(...months.map((m) => m.cents), 0);
  const ticks = moneyTicks(most);
  const top = ticks.at(-1)! || 1;
  const latest = months.at(-1)!;
  return (
    <Section
      id="collected"
      title="Collected"
      note="Money into operating by the month it came, less what has gone back since. Money in trust isn't counted."
      aside={
        most > 0 ? (
          <Segmented
            aria-label="Show collected as"
            size="sm"
            value={asTable ? "table" : "chart"}
            onValueChange={(v) => setAsTable(v === "table")}
            options={[
              { value: "chart", label: "Chart" },
              { value: "table", label: "Table" },
            ]}
          />
        ) : null
      }
    >
      {most <= 0 ? (
        <EmptyState title="Nothing collected in the last 12 months">Payments into operating appear here by month.</EmptyState>
      ) : asTable ? (
        <Table label="Collected by month" className="max-w-md">
          <THead>
            <tr>
              <TH>Month</TH>
              <TH align="right">Collected</TH>
            </tr>
          </THead>
          <TBody>
            {[...months].reverse().map((m) => (
              <tr key={m.month}>
                <TD>{MONTH_YEAR.format(monthOf(m.month))}</TD>
                <TD numeric>{formatMoney(m.cents)}</TD>
              </tr>
            ))}
          </TBody>
        </Table>
      ) : (
        <div role="img" aria-label={`Collected by month. ${MONTH_YEAR.format(monthOf(latest.month))}: ${formatMoney(latest.cents)}. The most in a month: ${formatMoney(most)}. Choose Table for every month.`} className="grid grid-cols-[auto_1fr] gap-x-2">
          <div className="relative h-48 w-10 text-right text-xs text-muted tabular-nums">
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
                {shortMoney(t)}
              </span>
            ))}
          </div>
          <div className="relative h-48">
            {ticks.map((t) => (
              <span key={t} className={clsx("absolute inset-x-0 border-t", t === 0 ? "border-line-strong" : "border-line")} style={{ bottom: `${(t / top) * 100}%` }} />
            ))}
            <div className="absolute inset-0 grid grid-cols-12">
              {months.map((m) => (
                <Tip key={m.month} side="top" label={`${MONTH_YEAR.format(monthOf(m.month))}: ${formatMoney(m.cents)}`}>
                  {/* The whole slot answers to the pointer, not only the column. */}
                  <div className="group flex h-full items-end justify-center">
                    {m.cents > 0 ? <span className="w-full max-w-6 min-w-0 rounded-t-xs bg-cta transition-colors group-hover:bg-cta-press max-sm:mx-0.5" style={{ height: `max(2px, ${(m.cents / top) * 100}%)` }} /> : null}
                  </div>
                </Tip>
              ))}
            </div>
          </div>
          <span />
          <div className="grid grid-cols-12 pt-1.5 text-center text-xs text-muted">
            {months.map((m) => (
              <span key={m.month}>
                <span className="sm:hidden">{MONTH.format(monthOf(m.month)).slice(0, 1)}</span>
                <span className="max-sm:hidden">{MONTH.format(monthOf(m.month))}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}

/** Realization and collection, by who leads the matter or by practice area. */
function Rates({ overview: o, period }: { overview: Overview; period: OverviewPeriod }) {
  const router = useRouter();
  const [by, setBy] = useState<"lead" | "area">("lead");
  const [loading, load] = useTransition();
  const rows = by === "lead" ? o.byLead : o.byArea;
  const none = by === "lead" ? "No lead attorney" : "No practice area";
  const total = rows.reduce<RateRow>(
    (s, r) => ({
      ...s,
      workedCents: s.workedCents + r.workedCents,
      timeBilledCents: s.timeBilledCents + r.timeBilledCents,
      invoicedCents: s.invoicedCents + r.invoicedCents,
      collectedCents: s.collectedCents + r.collectedCents,
    }),
    { key: null, name: "All", workedCents: 0, timeBilledCents: 0, invoicedCents: 0, collectedCents: 0 },
  );
  const cells = (r: RateRow) => (
    <>
      <TD numeric>{formatMoney(r.workedCents)}</TD>
      <TD numeric>{formatMoney(r.timeBilledCents)}</TD>
      <TD numeric className="font-medium">
        {formatRate(ratePermille(r.timeBilledCents, r.workedCents))}
      </TD>
      <TD numeric>{formatMoney(r.invoicedCents)}</TD>
      <TD numeric>{formatMoney(r.collectedCents)}</TD>
      <TD numeric className="font-medium">
        {formatRate(ratePermille(r.collectedCents, r.invoicedCents))}
      </TD>
    </>
  );
  return (
    <Section
      id="rates"
      title="Realization and collection"
      note="Realization is what time was billed for, out of its worth at the recorded rate. Collection is what was paid, out of what was invoiced. For invoices issued in the period."
      aside={
        <div className="flex flex-wrap gap-2">
          <Segmented
            aria-label="Group by"
            value={by}
            onValueChange={setBy}
            options={[
              { value: "lead", label: "Lead attorney" },
              { value: "area", label: "Practice area" },
            ]}
          />
          <div className="w-44">
            <Select
              aria-label="Period"
              value={period}
              onValueChange={(v) => load(() => router.replace(v === "months12" ? "/invoices/overview" : `/invoices/overview?period=${v}`, { scroll: false }))}
              options={OVERVIEW_PERIODS.map((p) => ({ value: p.value, label: p.label }))}
            />
          </div>
        </div>
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="No invoices issued in this period">Choose a longer period.</EmptyState>
      ) : (
        <div aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : undefined}>
          <Table focusable label={by === "lead" ? "Realization and collection by lead attorney" : "Realization and collection by practice area"}>
            <THead>
              <tr>
                <TH>{by === "lead" ? "Lead attorney" : "Practice area"}</TH>
                <TH align="right">Time worked</TH>
                <TH align="right">Time billed</TH>
                <TH align="right">Realization</TH>
                <TH align="right">Invoiced</TH>
                <TH align="right">Collected</TH>
                <TH align="right">Collection</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <tr key={r.key ?? "none"}>
                  <TD className="font-medium">{r.name ?? none}</TD>
                  {cells(r)}
                </tr>
              ))}
              {rows.length > 1 ? (
                <tr className="font-medium">
                  <TD>All</TD>
                  {cells(total)}
                </tr>
              ) : null}
            </TBody>
          </Table>
        </div>
      )}
    </Section>
  );
}
