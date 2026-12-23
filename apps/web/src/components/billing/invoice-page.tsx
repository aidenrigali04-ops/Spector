"use client";

import { billableMinutes, formatHours, formatMoney, parseTerms, PAYMENT_METHODS, paymentMethodLabel, termsLabel, type LineKind, type PaymentMethod } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { deleteInvoiceDraft, duplicateInvoice, markInvoiceUncollectible, voidInvoice, type Done } from "@/app/(paper)/(app)/invoices/actions";
import { formatDay, formatInstant, type InvoiceDetail, type InvoiceEvent, type InvoiceLine } from "@/lib/billing";
import type { InvoicePayment } from "@/lib/billing-pay";
import { PageBody } from "../shell/page-body";
import { Button, Callout, Dialog, Field, FOCUS_RING, Table, TBody, TD, TH, THead, Textarea, type ButtonVariant } from "../ui";
import { InvoicePayments } from "./invoice-payments";
import { InvoiceStatusBadge } from "./invoices-index";

const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;

const SECTIONS: { kind: LineKind; title: string }[] = [
  { kind: "time", title: "Professional services" },
  { kind: "flat_fee", title: "Fees" },
  { kind: "expense", title: "Expenses" },
  { kind: "adjustment", title: "Adjustments" },
];

/**
 * One invoice: its amount and status, what can be done to it, who it bills, its lines, its payments and what has
 * happened to it.
 */
export function InvoicePage({ invoice, payments = [], today, payPath }: { invoice: InvoiceDetail; payments?: InvoicePayment[]; today: string; payPath: string | null }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const draft = invoice.status === "draft";
  const terms = parseTerms(invoice.terms);
  const termsText = terms ? termsLabel(terms) : "—";

  const duplicate = () => {
    setError(null);
    start(async () => {
      const r = await duplicateInvoice(invoice.id);
      if (!r.ok) return setError(r.message);
      router.push("/invoices/" + r.id + "/edit");
    });
  };

  const voidDialog = (
    <ActionDialog
      label="Void"
      triggerVariant="danger"
      title="Void invoice"
      description="A void invoice keeps its number and is no longer owed. This can't be undone."
      confirm="Void invoice"
      confirmVariant="destructive"
      disabled={reason.trim() === ""}
      run={async () => {
        const r = await voidInvoice(invoice.id, reason);
        if (r.ok) router.refresh();
        return r;
      }}
    >
      <Field label="Reason" hint="Up to 500 characters. It is kept with the invoice.">
        {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </ActionDialog>
  );

  return (
    <PageBody>
      <div className="flex flex-col gap-3">
        <Link href="/invoices" className={`self-start text-sm text-ink-2 ${LINK}`}>
          ← Invoices
        </Link>
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="mr-auto flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-3xl font-semibold text-ink tabular-nums">{formatMoney(invoice.totalCents)}</p>
              <InvoiceStatusBadge status={invoice.displayStatus} daysPastDue={invoice.daysPastDue} />
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
              {draft || !invoice.number ? <span>Draft</span> : <CopyNumber number={invoice.number} />}
              <span aria-hidden>·</span>
              <Link href={`/clients/${invoice.clientId}`} className={LINK}>
                {invoice.clientName}
              </Link>
              <span aria-hidden>·</span>
              <Link href={`/matters/${invoice.matterId}`} className={LINK}>
                {invoice.matterName}
              </Link>
            </div>
            {invoice.duplicateOfNumber ? <p className="text-sm text-muted">Duplicated from {invoice.duplicateOfNumber}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {draft ? (
              <>
                <ActionDialog
                  label="Delete draft"
                  triggerVariant="danger"
                  title="Delete this draft?"
                  description="The draft and its lines are removed. This can't be undone."
                  confirm="Delete draft"
                  confirmVariant="destructive"
                  run={async () => {
                    const r = await deleteInvoiceDraft(invoice.id);
                    if (r.ok) router.push("/invoices");
                    return r;
                  }}
                />
                <Button asChild variant="primary">
                  <Link href={`/invoices/${invoice.id}/edit`}>Edit invoice</Link>
                </Button>
              </>
            ) : (
              <>
                {(invoice.status === "open" || invoice.status === "uncollectible") && invoice.amountPaidCents === 0 ? voidDialog : null}
                {invoice.status === "open" ? (
                  <ActionDialog
                    label="Mark uncollectible"
                    title="Mark as uncollectible?"
                    description="The invoice stops counting as outstanding. It keeps its number and can still be voided."
                    confirm="Mark uncollectible"
                    confirmVariant="primary"
                    run={async () => {
                      const r = await markInvoiceUncollectible(invoice.id);
                      if (r.ok) router.refresh();
                      return r;
                    }}
                  />
                ) : null}
                <Button onClick={duplicate} disabled={pending}>
                  Duplicate
                </Button>
                <Button asChild>
                  <a href={`/invoices/${invoice.id}/pdf`} target="_blank" rel="noopener">
                    View PDF
                  </a>
                </Button>
                <Button asChild>
                  <a href={`/invoices/${invoice.id}/pdf?download=1`}>Download PDF</a>
                </Button>
              </>
            )}
          </div>
        </div>
        {error ? <Callout tone="danger">{error}</Callout> : null}
        {draft && !invoice.canFinalize ? (
          <Callout tone="info" title={invoice.leadName ? `Needs ${invoice.leadName}'s approval` : "Needs an admin's approval"}>
            The matter&apos;s lead attorney, an admin or the owner finalizes this invoice.
          </Callout>
        ) : null}
        {invoice.status === "void" ? <Callout title="Voided">{invoice.voidReason}</Callout> : null}
      </div>

      <section aria-labelledby="invoice-summary" className="flex flex-col gap-3">
        <h2 id="invoice-summary" className="text-base font-semibold text-ink">
          Summary
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[8rem_1fr]">
          <Term label="Bill to">
            <p className="font-medium">{invoice.clientName}</p>
            {invoice.clientAddress ? <p className="whitespace-pre-line text-ink-2">{invoice.clientAddress}</p> : null}
            {invoice.recipients.map((r, i) => (
              <p key={i} className="text-ink-2">
                {r.name ? `${r.name} <${r.email}>` : r.email}
                {r.kind === "cc" ? <span className="ml-1.5 text-muted">Cc</span> : null}
              </p>
            ))}
          </Term>
          <Term label="Issued">{draft ? "On finalizing" : invoice.issuedOn ? formatDay(invoice.issuedOn) : "—"}</Term>
          <Term label="Due">{draft ? termsText : invoice.dueOn ? formatDay(invoice.dueOn) : "—"}</Term>
          <Term label="Terms">{termsText}</Term>
          {invoice.memo ? (
            <Term label="Memo">
              <p className="whitespace-pre-line">{invoice.memo}</p>
            </Term>
          ) : null}
          {invoice.footer ? (
            <Term label="Footer">
              <p className="whitespace-pre-line">{invoice.footer}</p>
            </Term>
          ) : null}
        </dl>
      </section>

      <section aria-labelledby="invoice-lines" className="flex flex-col gap-4">
        <h2 id="invoice-lines" className="text-base font-semibold text-ink">
          Lines
        </h2>
        {invoice.lines.length === 0 ? <p className="text-sm text-muted">No lines yet.</p> : null}
        {SECTIONS.map(({ kind, title }) => {
          const lines = invoice.lines.filter((l) => l.kind === kind);
          if (lines.length === 0) return null;
          return (
            <div key={kind} className="flex flex-col gap-1.5">
              <h3 className="text-sm font-medium text-ink">{title}</h3>
              {kind === "time" ? <TimeLines lines={lines} increment={invoice.firm.timeIncrementMinutes} /> : <OtherLines lines={lines} label={title} />}
            </div>
          );
        })}
        <dl className="ml-auto flex w-full max-w-xs flex-col gap-1.5 text-sm">
          <Total label="Subtotal" cents={invoice.subtotalCents} />
          {invoice.discountCents > 0 ? (
            <Total
              label={invoice.discount?.kind === "percent" ? `Discount (${(invoice.discount.basisPoints / 100).toString()}%)` : "Discount"}
              cents={-invoice.discountCents}
            />
          ) : null}
          {invoice.taxCents > 0 ? <Total label="Tax" cents={invoice.taxCents} /> : null}
          <Total label="Total" cents={invoice.totalCents} strong />
          {draft ? null : (
            <>
              <Total label="Amount paid" cents={invoice.amountPaidCents} />
              <Total label="Amount due" cents={invoice.amountDueCents} strong />
            </>
          )}
        </dl>
      </section>

      {draft || !payPath ? null : <InvoicePayments invoice={invoice} payments={payments} today={today} payPath={payPath} />}

      <section aria-labelledby="invoice-timeline" className="flex flex-col gap-3">
        <h2 id="invoice-timeline" className="text-base font-semibold text-ink">
          Timeline
        </h2>
        <ol className="flex flex-col gap-2 text-sm">
          {[...invoice.events]
            .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
            .map((event, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 gap-y-0.5">
                <time dateTime={event.at} className="w-44 shrink-0 text-muted tabular-nums">
                  {formatInstant(event.at, invoice.firm.timeZone)}
                </time>
                <span className="min-w-0 text-ink">{eventText(event)}</span>
              </li>
            ))}
        </ol>
      </section>
    </PageBody>
  );
}

/** What happened, in words. */
function eventText(event: InvoiceEvent): string {
  const who = event.actorName ?? "Someone";
  const detail = (key: string) => (typeof event.details[key] === "string" ? (event.details[key] as string) : null);
  switch (event.type) {
    case "created": {
      const from = detail("duplicate_of_number");
      return from ? `${who} duplicated it from ${from}` : `${who} started this draft`;
    }
    case "edited":
      return `${who} edited the draft`;
    case "finalized": {
      const number = detail("number");
      return number ? `${who} finalized it as ${number}` : `${who} finalized it`;
    }
    case "voided": {
      const reason = detail("reason");
      return reason ? `${who} voided it: ${reason}` : `${who} voided it`;
    }
    case "marked_uncollectible":
      return `${who} marked it uncollectible`;
    case "pdf_stored":
      return "The PDF was stored";
    case "pay_link_created":
      return `${who} made the payment link`;
    case "viewed":
      return "The client opened the payment page";
    case "payment_recorded":
      return `${who} recorded ${paymentText(event)}`;
    case "payment_processing":
      return `A bank transfer of ${money(event)} started`;
    case "payment_succeeded":
      return `Received ${paymentText(event)}`;
    case "payment_failed": {
      const message = detail("message");
      return `A payment of ${money(event)} failed${message ? `: ${message}` : ""}`;
    }
  }
}

function money(event: InvoiceEvent): string {
  const cents = event.details.amount_cents;
  return typeof cents === "number" ? formatMoney(cents) : "a payment";
}

/** "$1,200.00 by check (Check 4418) into trust". */
function paymentText(event: InvoiceEvent): string {
  const method = typeof event.details.method === "string" && (PAYMENT_METHODS as readonly string[]).includes(event.details.method) ? (event.details.method as PaymentMethod) : null;
  const last4 = typeof event.details.card_last4 === "string" ? event.details.card_last4 : null;
  const reference = typeof event.details.reference === "string" ? event.details.reference : null;
  const how = method === "card" ? (last4 ? ` by card •••• ${last4}` : " by card") : method ? ` by ${paymentMethodLabel(method).toLowerCase()}` : "";
  const trust = event.details.destination === "trust" ? " into trust" : "";
  return `${money(event)}${how}${reference ? ` (${reference})` : ""}${trust}`;
}

/** The number, which a press copies. */
function CopyNumber({ number }: { number: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        aria-label={`${number}, copy invoice number`}
        title="Copy invoice number"
        onClick={() => {
          void navigator.clipboard?.writeText(number).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
        className={`rounded-sm font-medium text-ink tabular-nums hover:underline ${FOCUS_RING}`}
      >
        {number}
      </button>
      <span aria-live="polite" className="text-xs text-muted">
        {copied ? "Copied" : null}
      </span>
    </span>
  );
}

function Term({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </>
  );
}

function Total({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "border-t border-line pt-1.5 font-semibold text-ink" : "text-ink-2"}`}>
      <dt>{label}</dt>
      <dd className="text-right tabular-nums">{formatMoney(cents)}</dd>
    </div>
  );
}

function TimeLines({ lines, increment }: { lines: InvoiceLine[]; increment: number }) {
  return (
    <Table label="Professional services">
      <THead>
        <tr>
          <TH>Date</TH>
          <TH>Timekeeper</TH>
          <TH>Description</TH>
          <TH align="right">Hours</TH>
          <TH align="right">Rate</TH>
          <TH align="right">Amount</TH>
        </tr>
      </THead>
      <TBody>
        {lines.map((l, i) => (
          <tr key={i}>
            <TD className="whitespace-nowrap text-ink-2">{l.entryDate ? formatDay(l.entryDate) : "—"}</TD>
            <TD className="whitespace-nowrap text-ink-2">{l.timekeeperName ?? "—"}</TD>
            <TD className="py-2 whitespace-pre-line">{l.description}</TD>
            <TD numeric>{formatHours(billableMinutes(l.minutes ?? 0, increment))}</TD>
            <TD numeric>{formatMoney(l.rateCents)}</TD>
            <TD numeric>{formatMoney(l.amountCents)}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

function OtherLines({ lines, label }: { lines: InvoiceLine[]; label: string }) {
  return (
    <Table label={label}>
      <THead>
        <tr>
          <TH>Description</TH>
          <TH align="right">Qty</TH>
          <TH align="right">Each</TH>
          <TH align="right">Amount</TH>
        </tr>
      </THead>
      <TBody>
        {lines.map((l, i) => (
          <tr key={i}>
            <TD className="py-2 whitespace-pre-line">{l.description}</TD>
            <TD numeric>{l.quantity ?? 1}</TD>
            <TD numeric>{formatMoney(l.rateCents)}</TD>
            <TD numeric>{formatMoney(l.amountCents)}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

/** A button that asks before it acts: the dialog shows what the action answered when it was refused. */
function ActionDialog({
  label,
  triggerVariant = "secondary",
  title,
  description,
  confirm,
  confirmVariant,
  disabled = false,
  run,
  children,
}: {
  label: string;
  triggerVariant?: ButtonVariant;
  title: string;
  description: string;
  confirm: string;
  confirmVariant: ButtonVariant;
  disabled?: boolean;
  run: () => Promise<Done>;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await run();
      if (!r.ok) return setError(r.message);
      setOpen(false);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setError(null);
      }}
      trigger={<Button variant={triggerVariant}>{label}</Button>}
      title={title}
      description={description}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        {children}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant={confirmVariant} disabled={pending || disabled}>
            {confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
