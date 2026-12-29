"use client";

import { CREDIT_REASON_LABELS, CREDIT_REASONS, formatMoney, parseMoney, paymentMethodLabel, refundableCents, type CreditReason } from "@spector/core";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { issueCreditNote, recordRefundSent, refundPayment, type RefundSentInput, type RefundsSent } from "@/app/(paper)/(app)/invoices/correction-actions";
import { formatDay, type InvoiceDetail } from "@/lib/billing";
import { paymentLabel, type InvoicePayment, type InvoiceRefund } from "@/lib/billing-pay";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Field, Input, Segmented, Sheet, Textarea } from "../ui";

/*
 * Refund (M5, slice 4b), after Stripe's, for a law firm: how much of a payment goes back, whether the client still
 * owes it (the invoice opens again) or not (a credit note goes with it), and which account it leaves. The money goes
 * back the way it came. A card or bank payment is refunded by the processor; the firm sends a check, wire or cash.
 */

const typed = (cents: number) => formatMoney(cents).replace(/^\$/, "");

/** Whether the firm sends the money back itself. */
export const firmSends = (p: Pick<InvoicePayment, "method">) => p.method !== "card" && p.method !== "bank_transfer";

export const REFUND_REFERENCE: Partial<Record<InvoicePayment["method"], string>> = { check: "Check number", wire: "Wire reference", cash: "Reference", trust_transfer: "Reference" };

/** How a payment's money goes back, in one sentence. */
export function refundWay(p: Pick<InvoicePayment, "method" | "cardLast4">): string {
  switch (p.method) {
    case "card":
      return `It goes back to the client's card${p.cardLast4 ? ` ending ${p.cardLast4}` : ""}.`;
    case "bank_transfer":
      return "It goes back to the client's bank account in about three business days.";
    case "trust_transfer":
      return "It goes back into trust for this client. Make the transfer at your bank; Spector records it.";
    case "check":
      return "You send the client a check. Spector records it.";
    case "wire":
      return "You send the client a wire. Spector records it.";
    default:
      return "You give the client the money. Spector records it.";
  }
}

/** What to tell the member once refunds are made: "$400.00 refunded", or when it arrives. */
export function refundedText(r: RefundsSent): string {
  if (!r.onItsWay) return `${formatMoney(r.cents)} refunded`;
  return `Refund of ${formatMoney(r.cents)} is on its way${r.arrivesOn ? `, arriving by ${formatDay(r.arrivesOn)}` : ""}`;
}

/** The Refund button on a payment, and the form it opens. */
export function RefundPayment({ invoice, payment }: { invoice: InvoiceDetail; payment: InvoicePayment }) {
  const [open, setOpen] = useState(false);
  const label = paymentLabel(payment, paymentMethodLabel);
  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button size="sm" aria-label={`Refund the ${formatMoney(payment.amountCents)} payment, ${label}`}>
          Refund
        </Button>
      }
      title="Refund payment"
      description={`${label} · received ${formatDay(payment.receivedOn)} · ${formatMoney(refundableCents(payment))} left to refund`}
    >
      {/* Mounted with the sheet, so each opening starts clean and with its own key. */}
      <RefundForm invoice={invoice} payment={payment} close={() => setOpen(false)} />
    </Sheet>
  );
}

type After = "settled" | "owed";

function RefundForm({ invoice, payment, close }: { invoice: InvoiceDetail; payment: InvoicePayment; close: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [key] = useState(() => crypto.randomUUID());
  const left = refundableCents(payment);
  const [amount, setAmount] = useState(() => typed(left));
  const [after, setAfter] = useState<After>("settled");
  const [creditReason, setCreditReason] = useState<CreditReason>("billing_error");
  const [note, setNote] = useState("");
  const [why, setWhy] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cents = parseMoney(amount);
  const shown = cents !== null && cents > 0 ? formatMoney(cents) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (cents === null || cents <= 0) return setError("Enter how much to refund.");
    if (cents > left) return setError(`This payment has ${formatMoney(left)} left to refund.`);
    if (after === "owed" && why.trim() === "") return setError("Say why it is refunded.");
    setError(null);
    const part = { paymentId: payment.id, amountCents: cents, reference: reference.trim() };
    start(async () => {
      const r =
        after === "owed"
          ? await refundPayment(invoice.id, key, { ...part, reason: why.trim() })
          : await issueCreditNote(invoice.id, key, {
              reason: creditReason,
              note: note.trim(),
              lines: [{ invoiceLineId: null, description: `Refund of the payment received ${formatDay(payment.receivedOn)}`, amountCents: cents }],
              refunds: [part],
            });
      if (!r.ok) return setError(r.message);
      close();
      if (r.refund) notify(refundedText(r.refund));
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} onChange={() => setError(null)} className="flex flex-col gap-5" noValidate>
      <Field label="Amount" hint={`Up to ${formatMoney(left)}. ${refundWay(payment)}`}>
        {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" leading="$" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">Does the client still owe this amount?</span>
        <Segmented
          aria-label="Does the client still owe this amount?"
          fill
          value={after}
          onValueChange={setAfter}
          options={[
            { value: "settled", label: "No, credit it" },
            { value: "owed", label: "Yes, they still owe it" },
          ]}
        />
        <p className="text-xs text-muted">
          {after === "settled"
            ? `A credit note${shown ? ` for ${shown}` : ""} goes with the refund, so nothing more is owed for it.`
            : `The invoice asks for ${shown ?? "it"} again${invoice.dueOn ? `. It was due ${formatDay(invoice.dueOn)}` : ""}.`}
        </p>
      </div>

      {after === "settled" ? (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">Reason</span>
            <Segmented aria-label="Reason" fill value={creditReason} onValueChange={setCreditReason} options={CREDIT_REASONS.map((value) => ({ value, label: CREDIT_REASON_LABELS[value] }))} />
            <p className="text-xs text-muted">For the firm&apos;s records. The client doesn&apos;t see it.</p>
          </div>
          <Field label="Note to the client" optional hint="Printed on the credit note.">
            {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </>
      ) : (
        <Field label="Reason" hint="For the firm's records. The client doesn't see it.">
          {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />}
        </Field>
      )}

      {firmSends(payment) ? (
        <Field label={REFUND_REFERENCE[payment.method] ?? "Reference"} optional>
          {({ id }) => <Input id={id} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
      ) : null}

      {payment.destination === "trust" ? (
        <Callout tone="info" title="Out of trust">
          This payment went into trust, so its refund comes out of trust.
        </Callout>
      ) : null}
      {payment.feeCents > 0 ? <p className="text-xs text-muted">The {formatMoney(payment.feeCents)} card fee isn&apos;t returned. It stays a cost to operating.</p> : null}

      {error ? <Callout tone="danger">{error}</Callout> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {shown ? `Refund ${shown}` : "Refund"}
        </Button>
      </div>
    </form>
  );
}

const SENT_METHODS: { value: RefundSentInput["method"]; label: string }[] = [
  { value: "check", label: "Check" },
  { value: "wire", label: "Wire" },
  { value: "cash", label: "Cash" },
];

/** A refund the client's bank refused: how the firm sent it instead. */
export function RecordRefundSent({ refund, today }: { refund: InvoiceRefund; today: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<RefundSentInput["method"]>("check");
  const [reference, setReference] = useState("");
  const [sentOn, setSentOn] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!sentOn || sentOn > today || sentOn < refund.refundedOn) return setError(`Choose a day from ${formatDay(refund.refundedOn)} to today.`);
    setError(null);
    start(async () => {
      const r = await recordRefundSent(refund.id, { method, reference: reference.trim(), sentOn });
      if (!r.ok) return setError(r.message);
      setOpen(false);
      notify(`Refund of ${formatMoney(refund.amountCents)} recorded`);
      router.refresh();
    });
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setMethod("check");
          setReference("");
          setSentOn(today);
          setError(null);
        }
        setOpen(o);
      }}
      trigger={<Button size="sm">Record how you sent it</Button>}
      title="Record a refund you sent"
      description={`${formatMoney(refund.amountCents)} owed back to the client${refund.fromAccount === "trust" ? ", out of trust" : ""}`}
    >
      <form onSubmit={submit} onChange={() => setError(null)} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Method</span>
          <Segmented aria-label="Method" fill value={method} onValueChange={setMethod} options={SENT_METHODS} />
        </div>
        <Field label="Date sent">
          {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="date" min={refund.refundedOn} max={today} value={sentOn} onChange={(e) => setSentOn(e.target.value)} />}
        </Field>
        <Field label={REFUND_REFERENCE[method] ?? "Reference"} optional>
          {({ id }) => <Input id={id} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            Record refund
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
