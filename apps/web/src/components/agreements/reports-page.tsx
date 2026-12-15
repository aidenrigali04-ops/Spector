"use client";

import {
  durationText,
  money,
  rateText,
  REPORT_PERIOD_LABELS,
  REPORT_PERIODS,
  reportHref,
  type AgreementReport,
  type ReportLine,
  type ReportPeriod,
} from "@spector/core/agreements";
import { BarChart3, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmptyState, Segmented, Skeleton, Table, TBody, TD, TH, THead, Tip } from "../ui";

/*
 * Agreements' reports, as PandaDoc's: of what was sent in the period, the headline numbers, how far it got (sent,
 * viewed, signed), where the rest are, and the same by owner and by template. One series throughout, in the
 * accent; the tables below are the figures in full.
 */

const SENT_WHEN: Record<ReportPeriod, string> = { "30d": "in the last 30 days", "90d": "in the last 90 days", year: "this year", all: "so far" };

/** "$5,000", or "$5,000 + €1,200" when signed agreements are in more than one currency. */
export function valueText(value: ReportLine["value"]): string | null {
  if (value.length === 0) return null;
  return value.map((v) => money(v.cents, v.currency)).join(" + ");
}

export function ReportsPage({ report }: { report: AgreementReport }) {
  const router = useRouter();
  const firm = report.firm;
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1120px] px-4 pt-4 pb-12 md:px-8">
        <Link href="/agreements" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Agreements
        </Link>
        <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">Reports</h1>
            <p className="mt-0.5 max-w-[60ch] text-sm text-muted">
              Agreements sent {SENT_WHEN[report.period]}, and what has become of them since.
            </p>
          </div>
          <Segmented<ReportPeriod>
            aria-label="Period"
            value={report.period}
            onValueChange={(v) => router.replace(reportHref(v), { scroll: false })}
            options={REPORT_PERIODS.map((p) => ({ value: p, label: REPORT_PERIOD_LABELS[p] }))}
          />
        </header>

        {firm.sent === 0 ? (
          <EmptyState className="mt-8" art={<BarChart3 aria-hidden className="size-6 text-icon" />} title="Nothing sent in this period">
            {report.period === "all" ? "Reports fill in once an agreement goes out for signature." : "Try a longer period, or All time."}
          </EmptyState>
        ) : (
          <>
            <section aria-label="Headline numbers" className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Sent" value={String(firm.sent)} note={firm.open > 0 ? `${firm.open} still out for signature` : "None still out"} />
              <Stat label="Signed" value={String(firm.completed)} note={`${rateText(firm.completed, firm.sent)} of those sent`} />
              <Stat label="Time to sign" value={durationText(firm.medianSeconds) ?? "—"} note="Median, from sending to the last signature" />
              <Stat label="Value signed" value={valueText(firm.value) ?? "—"} note="Of the signed agreements with a value" />
            </section>

            <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <section aria-labelledby="funnel" className="rounded-md border border-line bg-paper px-4 py-4">
                <h2 id="funnel" className="text-sm font-medium text-ink">
                  From sent to signed
                </h2>
                <Funnel line={firm} />
              </section>
              <section aria-labelledby="rest" className="rounded-md border border-line bg-paper px-4 py-4">
                <h2 id="rest" className="text-sm font-medium text-ink">
                  Where the rest are
                </h2>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  {(
                    [
                      ["Out for signature", firm.open],
                      ["Declined", firm.declined],
                      ["Expired", firm.expired],
                      ["Voided", firm.voided],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label}>
                      <dt className="text-xs text-muted">{label}</dt>
                      <dd className="mt-0.5 text-lg font-semibold text-ink tabular-nums">{n}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>

            <Breakdown title="By owner" first="Owner" lines={report.byOwner} />
            <Breakdown title="By template" first="Template" lines={report.byTemplate} />
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-md border border-line bg-paper px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{note}</p>
    </div>
  );
}

/** Sent, viewed, signed: one bar each, as a share of those sent, labelled with the count and the share. */
export function Funnel({ line }: { line: ReportLine }) {
  const steps = [
    { label: "Sent", n: line.sent, tip: `${line.sent} sent` },
    { label: "Viewed", n: line.viewed, tip: `${line.viewed} of ${line.sent} opened by someone they were sent to` },
    { label: "Signed", n: line.completed, tip: `${line.completed} of ${line.sent} signed by everyone` },
  ];
  return (
    <ol className="mt-3 flex flex-col gap-3">
      {steps.map((s) => {
        const share = line.sent > 0 ? s.n / line.sent : 0;
        return (
          <li key={s.label} className="grid grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-sm">
            <span className="text-ink-2">{s.label}</span>
            <Tip label={s.tip} side="top">
              {/* The hit target is the whole track, taller than the bar. The count and share beside it say it in words. */}
              <span className="flex h-6 items-center" aria-hidden>
                <span className="block h-2.5 w-full overflow-hidden rounded-r-[4px] bg-surface">
                  <span className="block h-full rounded-r-[4px] bg-cta" style={{ width: `${Math.round(share * 100)}%` }} />
                </span>
              </span>
            </Tip>
            <span className="text-right text-ink tabular-nums">
              {s.n} <span className="text-muted">· {rateText(s.n, line.sent)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Breakdown({ title, first, lines }: { title: string; first: string; lines: ReportLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section aria-label={title} className="mt-6">
      <h2 className="text-sm font-medium text-ink">{title}</h2>
      <Table label={title} className="mt-2 rounded-md border border-line bg-paper">
        <THead>
          <tr>
            <TH>{first}</TH>
            <TH align="right">Sent</TH>
            <TH align="right">Viewed</TH>
            <TH align="right">Signed</TH>
            <TH align="right">Signed rate</TH>
            <TH align="right">Out</TH>
            <TH align="right">Time to sign</TH>
            <TH align="right">Value signed</TH>
          </tr>
        </THead>
        <TBody>
          {lines.map((l, i) => (
            <tr key={l.id ?? `none-${i}`}>
              <TD className="font-medium">{l.name}</TD>
              <TD numeric>{l.sent}</TD>
              <TD numeric>{l.viewed}</TD>
              <TD numeric>{l.completed}</TD>
              <TD numeric>{rateText(l.completed, l.sent) ?? "—"}</TD>
              <TD numeric>{l.open}</TD>
              <TD numeric>{durationText(l.medianSeconds) ?? <span className="text-faint">—</span>}</TD>
              <TD numeric>{valueText(l.value) ?? <span className="text-faint">—</span>}</TD>
            </tr>
          ))}
        </TBody>
      </Table>
    </section>
  );
}

export function ReportsPageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 pt-4 md:px-8" role="status" aria-busy aria-label="Loading the reports">
      <Skeleton className="h-7 w-32" />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <Skeleton className="mt-6 h-40 w-full" />
    </div>
  );
}
