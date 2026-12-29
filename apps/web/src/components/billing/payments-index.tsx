"use client";

import { formatMoney, paymentMethodLabel } from "@spector/core";
import Link from "next/link";
import { useState } from "react";
import { formatDay } from "@/lib/billing";
import { paymentLabel, type ClientCreditList, type PaymentListRow, type PaymentsSummary } from "@/lib/billing-pay";
import { PageBody } from "../shell/page-body";
import { Badge, Button, Callout, EmptyState, FOCUS_RING, Segmented, Table, TBody, TD, TH, THead } from "../ui";
import { BillingNav } from "./billing-nav";
import { ExportButton } from "./export-dialog";
import { ClientCredits } from "./client-credits";
import { ClockControls, DisputeNote, PaymentStatusBadge } from "./invoice-payments";
import { ReminderSettings } from "./reminder-settings";

/*
 * Payments (M5, slice 3a), after Stripe's Payments list: what came in this month, what is on its way, what the
 * card processor kept (always from operating) and what went into trust, then every payment and attempt.
 */

type Filter = "all" | "succeeded" | "processing" | "refunded" | "disputed" | "failed";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "succeeded", label: "Succeeded" },
  { value: "processing", label: "Processing" },
  { value: "refunded", label: "Refunded" },
  { value: "disputed", label: "Disputed" },
  { value: "failed", label: "Failed" },
];

const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;

export function PaymentsIndex({
  rows,
  summary,
  today,
  canMoveClock,
  clientCredit,
  reminders = null,
  emailOn = false,
  exportsOn = false,
}: {
  rows: PaymentListRow[];
  summary: PaymentsSummary;
  today: string;
  canMoveClock: boolean;
  /** Credit clients have left, for their next invoices. */
  clientCredit?: ClientCreditList;
  /** The firm's reminder schedule, for an owner or admin; null for anyone else. */
  reminders?: { on: boolean; offsets: number[] } | null;
  emailOn?: boolean;
  /** Whether the database can record an export yet. */
  exportsOn?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const shown =
    filter === "all" ? rows : rows.filter((p) => (filter === "refunded" ? p.refundedCents > 0 : filter === "disputed" ? p.disputeStatus !== null : p.status === filter));
  // Soonest first: what the firm loses by not answering.
  const waiting = rows.filter((p) => p.disputeRespondBy !== null).sort((a, b) => a.disputeRespondBy!.localeCompare(b.disputeRespondBy!));
  const disputed = rows.some((p) => p.disputeStatus !== null);
  return (
    <PageBody>
      <BillingNav current="payments" seesBilling />
      {canMoveClock ? <ClockControls today={today} /> : null}
      {reminders ? <ReminderSettings key={`${reminders.on}:${reminders.offsets.join(",")}`} on={reminders.on} offsets={reminders.offsets} emailOn={emailOn} /> : null}
      {waiting.length > 0 ? (
        <Callout
          tone="danger"
          title={waiting.length === 1 ? `A client's bank disputed ${formatMoney(waiting[0]!.disputeAmountCents ?? waiting[0]!.amountCents)}` : `${waiting.length} disputed payments need an answer`}
          action={
            <Button asChild size="sm">
              <Link href={`/invoices/${waiting[0]!.invoiceId}`}>Open {waiting.length === 1 ? "" : "the first, "}{waiting[0]!.invoiceNumber}</Link>
            </Button>
          }
        >
          {waiting.length === 1 ? "Answer" : "Answer the first"} by {formatDay(waiting[0]!.disputeRespondBy!)}, or the client gets the money back.
        </Callout>
      ) : null}
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4" aria-label="This month">
        <Figure label="Received this month" cents={summary.receivedThisMonthCents} note={
            [
              summary.refundedThisMonthCents > 0 ? `${formatMoney(summary.refundedThisMonthCents)} refunded` : null,
              summary.disputedThisMonthCents > 0 ? `${formatMoney(summary.disputedThisMonthCents)} held or taken back by banks` : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          } />
        <Figure label="Processing" cents={summary.processingCents} />
        <Figure
          label="Card fees this month"
          cents={summary.feesThisMonthCents + summary.disputeFeesThisMonthCents}
          note={summary.disputeFeesThisMonthCents > 0 ? `From operating · ${formatMoney(summary.disputeFeesThisMonthCents)} for disputes` : "From operating"}
        />
        <Figure label="Into trust this month" cents={summary.intoTrustThisMonthCents} note={summary.refundedFromTrustThisMonthCents > 0 ? `${formatMoney(summary.refundedFromTrustThisMonthCents)} refunded out of trust` : "Advances and retainers"} />
      </dl>
      {clientCredit ? <ClientCredits list={clientCredit} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented aria-label="Show payments" value={filter} onValueChange={setFilter} options={disputed ? FILTERS : FILTERS.filter((f) => f.value !== "disputed")} />
        {exportsOn && rows.length > 0 ? <ExportButton of={{ list: "payments", today, everyone: true }} /> : null}
      </div>
      {shown.length === 0 ? (
        <EmptyState title={rows.length === 0 ? "No payments yet" : "No payments here"}>
          {rows.length === 0 ? "Payments recorded on invoices and retainer requests, and those clients make from a payment link, appear here." : "Try another filter."}
        </EmptyState>
      ) : (
        <Table label="Payments">
          <THead>
            <tr>
              <TH align="right">Amount</TH>
              <TH>Status</TH>
              <TH>Method</TH>
              <TH>For</TH>
              <TH>Client</TH>
              <TH>Account</TH>
              <TH align="right">Fee</TH>
              <TH>Date</TH>
            </tr>
          </THead>
          <TBody>
            {shown.map((p) => (
              <tr key={p.id}>
                <TD numeric className="font-medium text-ink">
                  {formatMoney(p.amountCents)}
                </TD>
                <TD>
                  <PaymentStatusBadge payment={p} />
                </TD>
                <TD className="py-2">
                  <p className="text-ink">{paymentLabel(p, paymentMethodLabel)}</p>
                  {p.status === "failed" && p.failureMessage ? <p className="text-xs text-danger">{p.failureMessage}</p> : null}
                  {p.refundedCents > 0 && p.refundedCents < p.amountCents ? <p className="text-xs text-muted">{formatMoney(p.refundedCents)} refunded</p> : null}
                  {p.keptCents > 0 ? <p className="text-xs text-muted">{formatMoney(p.keptCents)} kept as credit</p> : null}
                  <DisputeNote payment={p} />
                  {p.refundNotSentCents > 0 ? <p className="text-xs text-danger">A refund of {formatMoney(p.refundNotSentCents)} didn&apos;t go through</p> : null}
                  {p.status === "processing" && p.settlesOn ? <p className="text-xs text-muted">Arrives by {formatDay(p.settlesOn)}</p> : null}
                </TD>
                <TD className="whitespace-nowrap">
                  <Link href={p.retainerId ? `/invoices/retainers/${p.retainerId}` : `/invoices/${p.invoiceId}`} className={`text-ink tabular-nums ${LINK}`}>
                    {p.retainerId ? "Retainer request" : (p.invoiceNumber ?? "Draft")}
                  </Link>
                </TD>
                <TD className="max-w-56 truncate text-ink-2" title={`${p.clientName} · ${p.matterName}`}>
                  {p.clientName}
                </TD>
                <TD className="whitespace-nowrap text-ink-2">{p.destination === "trust" ? <Badge tone="blue">Trust</Badge> : "Operating"}</TD>
                <TD numeric className="text-ink-2">
                  {p.feeCents + p.disputeFeeCents > 0 ? formatMoney(p.feeCents + p.disputeFeeCents) : "—"}
                </TD>
                <TD className="whitespace-nowrap text-ink-2">{formatDay(p.receivedOn)}</TD>
              </tr>
            ))}
          </TBody>
        </Table>
      )}
    </PageBody>
  );
}

function Figure({ label, cents, note }: { label: string; cents: number; note?: string }) {
  return (
    <div className="flex flex-col gap-1 bg-card px-4 py-3">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="text-xl font-semibold text-ink tabular-nums">{formatMoney(cents)}</dd>
      {note ? <dd className="text-xs text-muted">{note}</dd> : null}
    </div>
  );
}
