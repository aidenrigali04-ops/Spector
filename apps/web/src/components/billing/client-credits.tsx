"use client";

import { formatMoney, parseMoney, paymentMethodLabel } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { refundClientCredit } from "@/app/(paper)/(app)/invoices/correction-actions";
import { formatDay } from "@/lib/billing";
import { paymentLabel, type ClientCreditList, type ClientCreditRow } from "@/lib/billing-pay";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Field, FOCUS_RING, Input, Sheet, Table, TBody, TD, TH, THead, Textarea } from "../ui";
import { firmSends, REFUND_REFERENCE, refundedText, refundWay } from "./refund-sheet";

/*
 * Client credit (M5, slice 4c), after QuickBooks' credits: money the firm holds in operating for a client's next
 * invoice, by the payment it came from. It is used by itself; here it can go back to the client instead.
 */

const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;

export function ClientCredits({ list: { credits, count, totalCents } }: { list: ClientCreditList }) {
  if (credits.length === 0) return null;
  const canRefund = credits.some((c) => c.canRefund);
  return (
    <section aria-labelledby="client-credit" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id="client-credit" className="text-base font-semibold text-ink">
          Client credit
        </h2>
        <p className="text-sm text-ink-2">
          {formatMoney(totalCents)} in operating. It comes off the client&apos;s next invoice it can be used on, when you finalize that.
          {count > credits.length ? ` Showing the first ${credits.length} of ${count}.` : ""}
        </p>
      </div>
      <Table label="Client credit">
        <THead>
          <tr>
            <TH align="right">Left</TH>
            <TH>Client</TH>
            <TH>From</TH>
            <TH>Used on</TH>
            <TH>Kept</TH>
            {canRefund ? (
              <TH>
                <span className="sr-only">Actions</span>
              </TH>
            ) : null}
          </tr>
        </THead>
        <TBody>
          {credits.map((c) => (
            <tr key={c.id}>
              <TD numeric className="py-2">
                <p className="font-medium text-ink">{formatMoney(c.leftCents)}</p>
                {c.leftCents < c.amountCents ? <p className="text-xs text-muted">of {formatMoney(c.amountCents)}</p> : null}
              </TD>
              <TD className="max-w-56 truncate text-ink" title={c.clientName}>
                <Link href={`/clients/${c.clientId}`} className={LINK}>
                  {c.clientName}
                </Link>
              </TD>
              <TD className="py-2">
                <Link href={`/invoices/${c.invoiceId}`} className={`text-ink tabular-nums ${LINK}`}>
                  {c.invoiceNumber}
                </Link>
                <p className="text-xs text-muted">{paymentLabel(c, paymentMethodLabel)}</p>
              </TD>
              <TD className="max-w-56 truncate text-ink-2" title={c.matterOnly ? c.matterName : undefined}>
                {c.held ? "On hold: its payment is disputed" : c.matterOnly ? `${c.matterName} only` : "Any matter"}
              </TD>
              <TD className="whitespace-nowrap text-ink-2">{formatDay(c.keptOn)}</TD>
              {canRefund ? <TD className="w-20 py-1.5 text-right">{c.canRefund ? <RefundCredit credit={c} /> : null}</TD> : null}
            </tr>
          ))}
        </TBody>
      </Table>
    </section>
  );
}

function RefundCredit({ credit }: { credit: ClientCreditRow }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button size="sm" aria-label={`Refund ${credit.clientName}'s ${formatMoney(credit.leftCents)} credit from ${credit.invoiceNumber}`}>
          Refund
        </Button>
      }
      title="Refund credit"
      description={`${credit.clientName} · ${formatMoney(credit.leftCents)} left from ${credit.invoiceNumber}`}
    >
      {/* Mounted with the sheet, so each opening starts clean and with its own key. */}
      <RefundCreditForm credit={credit} close={() => setOpen(false)} />
    </Sheet>
  );
}

function RefundCreditForm({ credit, close }: { credit: ClientCreditRow; close: () => void }) {
  const router = useRouter();
  const { notify } = useShell();
  const [key] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(() => formatMoney(credit.leftCents).replace(/^\$/, ""));
  const [why, setWhy] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cents = parseMoney(amount);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (cents === null || cents <= 0) return setError("Enter how much to refund.");
    if (cents > credit.leftCents) return setError(`This credit has ${formatMoney(credit.leftCents)} left.`);
    if (why.trim() === "") return setError("Say why it is refunded.");
    setError(null);
    start(async () => {
      const r = await refundClientCredit(credit.id, key, { amountCents: cents, reason: why.trim(), reference: reference.trim() });
      if (!r.ok) return setError(r.message);
      close();
      notify(refundedText(r.refund));
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <Field label="Amount" hint={`Up to ${formatMoney(credit.leftCents)}. ${refundWay(credit)}`}>
        {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" leading="$" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>
      <Field label="Reason" hint="For the firm's records. The client doesn't see it.">
        {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />}
      </Field>
      {firmSends(credit) ? (
        <Field label={REFUND_REFERENCE[credit.method] ?? "Reference"} optional>
          {({ id }) => <Input id={id} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
      ) : null}
      <p className="text-xs text-muted">No invoice changes. The credit note that kept this money stands.</p>
      {error ? <Callout tone="danger">{error}</Callout> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {cents !== null && cents > 0 ? `Refund ${formatMoney(cents)}` : "Refund"}
        </Button>
      </div>
    </form>
  );
}
