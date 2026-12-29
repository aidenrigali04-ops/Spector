"use client";

import { DESTINATION_LABELS, formatMoney, parseMoney, paymentMethodLabel, PAYMENT_STATUS_LABELS, REFUND_STATUS_LABELS, refundableCents, type PaymentStatus, type RefundStatus } from "@spector/core";
import { ExternalLink, Link2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import type { Done } from "@/app/(paper)/(app)/invoices/actions";
import { advanceBillingClock, invoicePayLink, recordPayment, type RecordPaymentInput } from "@/app/(paper)/(app)/invoices/payments/actions";
import { useShell } from "@/components/shell/shell-context";
import { formatDay, type InvoiceDetail } from "@/lib/billing";
import { paymentLabel, type InvoicePayment, type InvoiceRefund } from "@/lib/billing-pay";
import { Badge, Button, Callout, FOCUS_RING, Field, Input, Segmented, Sheet, Table, TBody, TD, TH, THead, type BadgeTone } from "../ui";
import { RecordRefundSent, RefundPayment } from "./refund-sheet";

/*
 * An invoice's payments (M5, slice 3a): every payment and attempt with what went back of it (slice 4b), Record payment for money received outside
 * Spector (QuickBooks' Receive payment), and the payment link the client pays from. Lawyers' rules on the form:
 * money for an advance can go into trust; a transfer from trust pays an earned invoice into operating.
 */

const STATUS_TONE: Record<PaymentStatus, BadgeTone> = {
  requires_payment_method: "neutral",
  requires_action: "neutral",
  processing: "warn",
  succeeded: "ok",
  failed: "danger",
};

/** A payment's status, as Stripe says it: one that went back, in full or in part, says so. */
export function PaymentStatusBadge({ payment: p }: { payment: Pick<InvoicePayment, "status" | "amountCents" | "refundedCents" | "disputeStatus"> }) {
  if (p.disputeStatus === "lost") return <Badge tone="danger">Dispute lost</Badge>;
  if (p.disputeStatus !== null && p.disputeStatus !== "won") return <Badge tone="danger">Disputed</Badge>;
  if (p.refundedCents > 0) return <Badge tone="neutral">{p.refundedCents < p.amountCents ? "Partly refunded" : "Refunded"}</Badge>;
  return <Badge tone={STATUS_TONE[p.status]}>{PAYMENT_STATUS_LABELS[p.status]}</Badge>;
}

/** Where a payment's dispute stands, under the payment in a list. */
export function DisputeNote({ payment: p }: { payment: Pick<InvoicePayment, "disputeStatus" | "disputeRespondBy" | "disputedCents"> }) {
  if (p.disputeStatus === null) return null;
  if (p.disputeRespondBy) return <p className="text-xs text-danger">Answer the client&apos;s bank by {formatDay(p.disputeRespondBy)}</p>;
  if (p.disputeStatus === "won") return <p className="text-xs text-muted">Dispute won</p>;
  if (p.disputeStatus === "lost") return <p className="text-xs text-danger">The client&apos;s bank took back {formatMoney(p.disputedCents)}</p>;
  return <p className="text-xs text-muted">The client&apos;s bank is deciding</p>;
}

const REFUND_TONE: Record<RefundStatus, BadgeTone> = { pending: "warn", succeeded: "ok", failed: "danger" };

export function InvoicePayments({
  invoice,
  readOnly = false,
  payments,
  refunds,
  today,
  payPath,
}: {
  invoice: InvoiceDetail;
  readOnly?: boolean;
  payments: InvoicePayment[];
  /** Null where the database has no refunds yet. */
  refunds: InvoiceRefund[] | null;
  today: string;
  payPath: string;
}) {
  const payable = !readOnly && (invoice.status === "open" || invoice.status === "uncollectible");
  const shown = payments.filter((p) => p.status !== "requires_payment_method");
  const failed = (refunds ?? []).filter((r) => r.status === "failed");
  const canRefund = (p: InvoicePayment) => !readOnly && refunds !== null && invoice.canCredit && invoice.status !== "void" && p.status === "succeeded" && refundableCents(p) > 0;
  const actions = shown.some(canRefund);
  return (
    <section aria-labelledby="invoice-payments" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="invoice-payments" className="mr-auto text-base font-semibold text-ink">
          Payments
        </h2>
        {payable ? <PayLinkButtons path={payPath} makeLink={() => invoicePayLink(invoice.id)} /> : null}
        {payable && invoice.amountDueCents > 0 ? (
          <RecordPayment
            dueCents={invoice.amountDueCents}
            description={`${invoice.number ?? "Invoice"} · ${invoice.clientName} · ${formatMoney(invoice.amountDueCents)} due`}
            today={today}
            onRecord={(key, input) => recordPayment(invoice.id, key, input)}
          />
        ) : null}
      </div>
      {failed.map((r) => (
        <Callout key={r.id} tone="danger" title={`A refund of ${formatMoney(r.amountCents)} didn't go through`} action={invoice.canCredit && !readOnly ? <RecordRefundSent refund={r} today={today} /> : null}>
          {r.failureMessage} The client is still owed this money: send it another way, then record it here.
        </Callout>
      ))}
      {shown.length === 0 ? (
        <p className="text-sm text-muted">No payments yet.</p>
      ) : (
        <Table label="Payments">
          <THead>
            <tr>
              <TH>Date</TH>
              <TH>Method</TH>
              <TH>Account</TH>
              <TH>Status</TH>
              <TH align="right">Amount</TH>
              {actions ? (
                <TH>
                  <span className="sr-only">Actions</span>
                </TH>
              ) : null}
            </tr>
          </THead>
          <TBody>
            {shown.map((p) => (
              <Fragment key={p.id}>
                <tr>
                  <TD className="whitespace-nowrap text-ink-2">{formatDay(p.receivedOn)}</TD>
                  <TD className="py-2">
                    <p className="text-ink">{paymentLabel(p, paymentMethodLabel)}</p>
                    {p.feeCents > 0 ? <p className="text-xs text-muted">Card fee {formatMoney(p.feeCents)}, from operating</p> : null}
                    {p.disputeFeeCents > 0 ? <p className="text-xs text-muted">Dispute fee {formatMoney(p.disputeFeeCents)}, from operating</p> : null}
                    {p.keptCents > 0 ? <p className="text-xs text-muted">{formatMoney(p.keptCents)} kept as the client&apos;s credit</p> : null}
                    <DisputeNote payment={p} />
                    {p.status === "failed" && p.failureMessage ? <p className="text-xs text-danger">{p.failureMessage}</p> : null}
                    {p.status === "processing" && p.settlesOn ? <p className="text-xs text-muted">Arrives by {formatDay(p.settlesOn)}</p> : null}
                  </TD>
                  <TD className="whitespace-nowrap text-ink-2">{p.destination === "trust" ? <Badge tone="blue">Trust</Badge> : "Operating"}</TD>
                  <TD>
                    <PaymentStatusBadge payment={p} />
                  </TD>
                  <TD numeric>{formatMoney(p.amountCents)}</TD>
                  {actions ? <TD className="w-20 py-1.5 text-right">{canRefund(p) ? <RefundPayment invoice={invoice} payment={p} /> : null}</TD> : null}
                </tr>
                {(refunds ?? [])
                  .filter((r) => r.paymentId === p.id)
                  .map((r) => (
                    <RefundRow key={r.id} refund={r} payment={p} actions={actions} />
                  ))}
              </Fragment>
            ))}
          </TBody>
        </Table>
      )}
      <Link href="/invoices/payments" className={`self-start rounded-sm text-sm text-ink-2 hover:underline ${FOCUS_RING}`}>
        All payments
      </Link>
    </section>
  );
}

/** Money that went back, under the payment it came from. */
function RefundRow({ refund: r, payment, actions }: { refund: InvoiceRefund; payment: InvoicePayment; actions: boolean }) {
  // One sent another way after it was refused went back by that; the rest, the way the payment came.
  const by = r.method === "card" ? paymentLabel(payment, paymentMethodLabel) : paymentLabel({ method: r.method, reference: r.reference, cardLast4: null }, paymentMethodLabel);
  return (
    <tr>
      <TD className="whitespace-nowrap text-ink-2">{formatDay(r.refundedOn)}</TD>
      <TD className="py-2 pl-6">
        <p className="text-ink">Refund · {by}</p>
        {r.reason ? <p className="text-xs text-muted">{r.reason}</p> : null}
        {r.status === "failed" && r.failureMessage ? <p className="text-xs text-danger">{r.failureMessage}</p> : null}
        {r.status === "pending" && r.settlesOn ? <p className="text-xs text-muted">Arrives by {formatDay(r.settlesOn)}</p> : null}
      </TD>
      <TD className="whitespace-nowrap text-ink-2">{r.toTrust ? "Back to trust" : r.fromAccount === "trust" ? <Badge tone="blue">Trust</Badge> : "Operating"}</TD>
      <TD>
        <Badge tone={REFUND_TONE[r.status]}>{REFUND_STATUS_LABELS[r.status]}</Badge>
      </TD>
      <TD numeric>{formatMoney(-r.amountCents)}</TD>
      {actions ? <TD /> : null}
    </tr>
  );
}

/** Copy the link, or open the page as the client sees it. Each makes the link work first (and stores an invoice's PDF). */
export function PayLinkButtons({ path, makeLink }: { path: string; makeLink: () => Promise<Done<{ path: string }>> }) {
  const { notify } = useShell();
  const [pending, start] = useTransition();
  const fail = (message: string) => notify(`Couldn't make the payment link. ${message}`, { tone: "danger" });

  const copy = () => {
    // Written now, inside the press, so the browser allows it; the link works once it is registered just after.
    void navigator.clipboard?.writeText(`${window.location.origin}${path}`).then(
      () => undefined,
      () => undefined,
    );
    start(async () => {
      const r = await makeLink();
      if (!r.ok) return fail(r.message);
      notify("Payment link copied");
    });
  };

  const open = () => {
    // Opened inside the press (a popup opened after waiting is blocked), pointed at the page once it is registered.
    const tab = window.open("about:blank", "_blank");
    start(async () => {
      const r = await makeLink();
      if (!r.ok) {
        tab?.close();
        return fail(r.message);
      }
      if (tab) {
        tab.opener = null;
        tab.location.href = `${window.location.origin}${r.path}`;
      } else window.location.href = r.path;
    });
  };

  return (
    <>
      <Button size="sm" onClick={copy} disabled={pending}>
        <Link2 aria-hidden className="size-4" />
        Copy payment link
      </Button>
      <Button size="sm" onClick={open} disabled={pending}>
        <ExternalLink aria-hidden className="size-4" />
        Open payment page
      </Button>
    </>
  );
}

type Method = RecordPaymentInput["method"];
const METHODS: { value: Method; label: string }[] = [
  { value: "check", label: "Check" },
  { value: "wire", label: "Wire" },
  { value: "cash", label: "Cash" },
  { value: "trust_transfer", label: "From trust" },
];
const REFERENCE_LABEL: Record<Method, string> = {
  check: "Check number",
  wire: "Wire reference",
  cash: "Reference",
  trust_transfer: "Reference",
};

/**
 * QuickBooks' Receive payment: in full or in part, by check, wire or cash. An invoice's can also be a transfer from trust,
 * and says which account it goes to; one on a retainer request (`intoTrust`) always goes into trust.
 */
export function RecordPayment({
  dueCents,
  description,
  today,
  intoTrust = false,
  onRecord,
}: {
  dueCents: number;
  description: string;
  today: string;
  intoTrust?: boolean;
  onRecord: (key: string, input: RecordPaymentInput) => Promise<Done>;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(() => formatMoney(dueCents).replace(/^\$/, ""));
  const [method, setMethod] = useState<Method>("check");
  const [receivedOn, setReceivedOn] = useState(today);
  const [reference, setReference] = useState("");
  const [destination, setDestination] = useState<"operating" | "trust">("operating");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setKey(crypto.randomUUID());
    setAmount(formatMoney(dueCents).replace(/^\$/, ""));
    setMethod("check");
    setReceivedOn(today);
    setReference("");
    setDestination("operating");
    setError(null);
  };

  const cents = parseMoney(amount);
  const fromTrust = method === "trust_transfer";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (cents === null || cents <= 0) return setError("Enter an amount.");
    if (cents > dueCents) return setError(`The amount is more than the ${formatMoney(dueCents)} ${intoTrust ? "left to pay" : "due"}.`);
    if (!receivedOn || receivedOn > today) return setError("The date received can't be after today.");
    setError(null);
    start(async () => {
      const r = await onRecord(key, { method, amountCents: cents, receivedOn, reference: reference.trim(), destination: intoTrust ? "trust" : fromTrust ? "operating" : destination });
      if (!r.ok) return setError(r.message);
      setOpen(false);
      notify(`Recorded ${formatMoney(cents)}`);
      router.refresh();
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (o) reset();
        setOpen(o);
      }}
      trigger={
        <Button size="sm" variant="primary">
          Record payment
        </Button>
      }
      title="Record payment"
      description={description}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Amount" hint={`Up to ${formatMoney(dueCents)}. Less records a partial payment.`}>
          {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" leading="$" value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink" id="record-method">
            Method
          </span>
          <Segmented aria-label="Method" fill value={method} onValueChange={setMethod} options={intoTrust ? METHODS.filter((m) => m.value !== "trust_transfer") : METHODS} />
        </div>
        <Field label="Date received">
          {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="date" max={today} value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />}
        </Field>
        <Field label={REFERENCE_LABEL[method]} hint={`Optional. Shown on the ${intoTrust ? "request" : "invoice"}'s payments and the firm's records.`}>
          {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
        {intoTrust ? (
          <Callout tone="info" title="Into trust">
            A retainer is the client&apos;s money until the firm earns it, so it is recorded as deposited to the trust account.
          </Callout>
        ) : fromTrust ? (
          <Callout tone="info" title="Into operating">
            A transfer from trust pays this earned invoice from money the firm already holds for the client, so it goes into the operating account.
          </Callout>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Deposit to</span>
            <Segmented
              aria-label="Deposit to"
              fill
              value={destination}
              onValueChange={setDestination}
              options={[
                { value: "operating", label: DESTINATION_LABELS.operating },
                { value: "trust", label: DESTINATION_LABELS.trust },
              ]}
            />
            <p className="text-xs text-muted">
              {destination === "trust"
                ? "Trust holds money the firm hasn't earned yet, such as an advance or a retainer. Processing fees never come from trust."
                : "Operating holds earned fees: the usual place for an invoice's payment."}
            </p>
          </div>
        )}
        {error ? (
          <Callout tone="danger">
            {error}
          </Callout>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {cents && cents > 0 ? `Record ${formatMoney(cents)}` : "Record payment"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** The simulated clock's controls, on this computer only (Stripe's test clocks). */
export function ClockControls({ today }: { today: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [to, setTo] = useState("");
  const [pending, start] = useTransition();
  const advance = (input: { days: 1 | 7 } | { to: string }) =>
    start(async () => {
      const r = await advanceBillingClock(input);
      if (!r.ok) return notify(`The clock didn't move. ${r.message}`, { tone: "danger" });
      notify(r.settled > 0 ? `Billing clock moved. ${r.settled} bank transfer${r.settled === 1 ? "" : "s"} settled.` : "Billing clock moved.");
      setTo("");
      router.refresh();
    });
  return (
    <section data-local-only="" aria-labelledby="billing-clock" className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-line-strong px-3 py-2 text-sm">
      <h2 id="billing-clock" className="mr-1 font-medium text-ink">
        Test clock
      </h2>
      <span className="mr-auto text-ink-2">
        Billing today is <span className="font-medium text-ink">{formatDay(today)}</span>. It only moves forward.
      </span>
      <Button size="sm" disabled={pending} onClick={() => advance({ days: 1 })}>
        Advance 1 day
      </Button>
      <Button size="sm" disabled={pending} onClick={() => advance({ days: 7 })}>
        Advance 1 week
      </Button>
      <form
        className="flex flex-wrap items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (to) advance({ to });
        }}
      >
        <label htmlFor="clock-to" className="sr-only">
          Advance to a date
        </label>
        <Input id="clock-to" type="date" inputSize="sm" min={today} value={to} onChange={(e) => setTo(e.target.value)} />
        <Button size="sm" type="submit" disabled={pending || !to}>
          Advance to date
        </Button>
      </form>
    </section>
  );
}
