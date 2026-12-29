"use client";

import { allocateReturn, CREDIT_REASON_LABELS, CREDIT_REASONS, creditableByLine, formatMoney, parseMoney, paymentMethodLabel, refundableCents, taxLabel, type CreditReason, type CreditReturn } from "@spector/core";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { issueCreditNote, sendCreditNote, type CreditNoteInput } from "@/app/(paper)/(app)/invoices/correction-actions";
import { formatDay, type CreditNote, type InvoiceDetail } from "@/lib/billing";
import { paymentLabel, type InvoicePayment } from "@/lib/billing-pay";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Checkbox, Field, Input, Segmented, Sheet, Textarea } from "../ui";
import { firmSends, REFUND_REFERENCE, refundedText } from "./refund-sheet";

/*
 * Issue credit note (M5, slice 4a), after Stripe's: pick the lines and how much of each, or another amount; say why
 * (for the firm) and what the client should read; see what the invoice comes to before issuing it. What it takes past
 * the amount owed was already paid, so it goes back to the client (slice 4b), from the newest payment first, or stays
 * as their credit for the next invoice (slice 4c).
 */

/** An amount as it is typed: "1,250.00", without the dollar sign the field already shows. */
const typed = (cents: number) => formatMoney(cents).replace(/^\$/, "");

export function IssueCreditNote({
  open,
  onOpenChange,
  onCloseAutoFocus,
  invoice,
  notes,
  refundable,
  processingCents,
  emailOn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  invoice: InvoiceDetail;
  notes: CreditNote[];
  /** Payments with something left to give back, newest first. */
  refundable: InvoicePayment[];
  /** Bank transfers on their way: that part is already covered. */
  processingCents: number;
  emailOn: boolean;
}) {
  const owed = invoice.amountDueCents - processingCents;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={onCloseAutoFocus}
      width={560}
      title="Issue credit note"
      description={`${invoice.number ?? "Invoice"} · ${invoice.clientName} · ${owed > 0 ? `${formatMoney(owed)} owed` : "nothing owed"}`}
    >
      {/* Mounted with the sheet, so each opening starts clean and with its own key. */}
      <CreditForm invoice={invoice} notes={notes} refundable={refundable} owed={owed} processingCents={processingCents} emailOn={emailOn} close={() => onOpenChange(false)} />
    </Sheet>
  );
}

function CreditForm({
  invoice,
  notes,
  refundable,
  owed,
  processingCents,
  emailOn,
  close,
}: {
  invoice: InvoiceDetail;
  notes: CreditNote[];
  refundable: InvoicePayment[];
  owed: number;
  processingCents: number;
  emailOn: boolean;
  close: () => void;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const [key] = useState(() => crypto.randomUUID());
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [otherFor, setOtherFor] = useState("");
  const [otherAmount, setOtherAmount] = useState("");
  const [reason, setReason] = useState<CreditReason>("billing_error");
  const [note, setNote] = useState("");
  const to = invoice.recipients.filter((r) => r.kind === "to");
  const canEmail = emailOn && to.length > 0;
  const [email, setEmail] = useState(canEmail);
  /** The number of each check or wire the firm sends back, by its payment. */
  const [references, setReferences] = useState<Record<string, string>>({});
  const [how, setHow] = useState<CreditReturn>("refund");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const taxed = invoice.taxCents > 0;
  // What each line can still give back: its share of the total, its tax with it, less what credit notes that stand already gave.
  const lines = useMemo(() => {
    const shares = creditableByLine(
      invoice.lines.map((l) => l.amountCents),
      invoice.totalCents,
      { taxCents: invoice.taxCents, taxed: invoice.lines.map((l) => l.taxed !== false) },
    );
    const given = new Map<string, number>();
    for (const n of notes) if (n.status === "issued") for (const l of n.lines) if (l.invoiceLineId) given.set(l.invoiceLineId, (given.get(l.invoiceLineId) ?? 0) + l.amountCents);
    return invoice.lines.flatMap((line, i) => {
      const left = shares[i]! - (line.id ? (given.get(line.id) ?? 0) : 0);
      return line.id && left > 0 ? [{ id: line.id, line, left, full: invoice.taxCents > 0 ? shares[i]! : line.amountCents }] : [];
    });
  }, [invoice.lines, invoice.totalCents, invoice.taxCents, notes]);

  const other = otherAmount.trim() === "" ? 0 : parseMoney(otherAmount);
  const amounts = lines.filter((l) => l.id in picked).map((l) => ({ ...l, cents: parseMoney(picked[l.id]!) }));
  const total = amounts.reduce((sum, l) => sum + (l.cents ?? 0), 0) + (other ?? 0);
  // Past what is owed, the client has already paid it: that part goes back, or is kept for their next invoice.
  const returnable = refundable.map((p) => ({ ...p, keepable: invoice.keepsCredit && p.destination === "operating" && p.method !== "trust_transfer" }));
  const canReturn = refundable.reduce((sum, p) => sum + refundableCents(p), 0) + invoice.clientCreditCents;
  const returnCents = Math.max(0, total - owed);
  const canKeep = returnable.some((p) => p.keepable);
  const plan = allocateReturn(returnable, invoice.clientCreditCents, returnCents, canKeep ? how : "refund") ?? { refunds: [], keeps: [], creditBackCents: 0 };
  const parts = plan.refunds;
  const refundCents = parts.reduce((sum, p) => sum + p.amountCents, 0);
  const keptCents = plan.keeps.reduce((sum, p) => sum + p.amountCents, 0);

  const problem = (): string | null => {
    for (const l of amounts) {
      if (l.cents === null || l.cents <= 0) return `Enter how much of “${short(l.line.description)}” to credit.`;
      if (l.cents > l.left) return `“${short(l.line.description)}” can be credited for up to ${formatMoney(l.left)}.`;
    }
    if (other === null || other < 0) return "Enter the other amount in dollars, like 250.00.";
    if (other > 0 && otherFor.trim() === "") return "Say what the other amount is for.";
    if (other === 0 && otherFor.trim() !== "") return "Enter the other amount, or clear what it is for.";
    if (total <= 0) return "Choose a line to credit, or enter another amount.";
    if (total > owed + canReturn)
      return canReturn > 0 ? `That's more than this invoice can give back: ${formatMoney(owed + canReturn)}, counting what was paid.` : `That's more than the ${formatMoney(owed)} still owed.`;
    return null;
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const wrong = problem();
    if (wrong) return setError(wrong);
    setError(null);
    const input: CreditNoteInput = {
      reason,
      note: note.trim(),
      lines: [
        ...amounts.map((l) => ({ invoiceLineId: l.id, description: l.line.description.trim(), amountCents: l.cents! })),
        ...(other ? [{ invoiceLineId: null, description: otherFor.trim(), amountCents: other }] : []),
      ],
      refunds: parts.map((p) => ({ ...p, reference: (references[p.paymentId] ?? "").trim() })),
      keeps: plan.keeps,
      creditBackCents: plan.creditBackCents,
    };
    start(async () => {
      const r = await issueCreditNote(invoice.id, key, input);
      if (!r.ok) return setError(r.message);
      const sent = email && canEmail ? await sendCreditNote(r.id) : null;
      close();
      if (sent && !sent.ok) notify(`${r.number} was issued, but not emailed. ${sent.message}`, { tone: "danger" });
      else if (sent && !sent.sent) notify(`${r.number} was issued. The mail server didn't take the email yet; Spector will try again.`, { tone: "danger" });
      else
        notify(
          [`${r.number} issued${sent ? " and emailed" : ""}`, r.refund ? refundedText(r.refund) : null, keptCents > 0 ? `${formatMoney(keptCents)} kept as ${invoice.clientName}'s credit` : null]
            .filter(Boolean)
            .join(". "),
        );
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} onChange={() => setError(null)} className="flex flex-col gap-5" noValidate>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink">What to credit</legend>
        {taxed ? <p className="text-xs text-muted">Amounts include {taxLabel(invoice.tax?.name ?? null, invoice.tax?.ppm ?? null)}. The credit note says how much of it is tax.</p> : null}
        {lines.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
            {lines.map(({ id, line, left, full }) => {
              const on = id in picked;
              const name = line.description.trim() || "Invoice line";
              return (
                <li key={id} className="flex items-start gap-3 px-3 py-2.5">
                  <label className="flex min-w-0 flex-1 items-start gap-3 text-sm">
                    <Checkbox
                      className="mt-0.5"
                      checked={on}
                      onCheckedChange={(c) =>
                        setPicked((was) => {
                          const next = { ...was };
                          if (c === true) next[id] = typed(left);
                          else delete next[id];
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-ink">{name}</span>
                      <span className="block text-xs text-muted">
                        {[line.entryDate ? formatDay(line.entryDate) : null, line.timekeeperName, left === full ? formatMoney(left) : `${formatMoney(left)} left of ${formatMoney(full)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </label>
                  {on ? (
                    <div className="w-32 shrink-0">
                      <Input
                        aria-label={`Credit on ${short(name)}`}
                        inputMode="decimal"
                        inputSize="sm"
                        leading="$"
                        value={picked[id]}
                        onChange={(e) => setPicked((was) => ({ ...was, [id]: e.target.value }))}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <Field label="Another amount, for" optional>
              {({ id }) => <Input id={id} maxLength={2000} placeholder="Goodwill credit" value={otherFor} onChange={(e) => setOtherFor(e.target.value)} />}
            </Field>
          </div>
          <div className="w-32 shrink-0">
            <Field label="Amount">{({ id }) => <Input id={id} inputMode="decimal" leading="$" value={otherAmount} onChange={(e) => setOtherAmount(e.target.value)} />}</Field>
          </div>
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">Reason</span>
        <Segmented aria-label="Reason" fill className="max-sm:grid max-sm:grid-cols-2" value={reason} onValueChange={setReason} options={CREDIT_REASONS.map((value) => ({ value, label: CREDIT_REASON_LABELS[value] }))} />
        <p className="text-xs text-muted">For the firm&apos;s records. The client doesn&apos;t see it.</p>
      </div>

      <Field label="Note to the client" optional hint="Printed on the credit note.">
        {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>

      {canEmail ? (
        <label className="flex items-start gap-2.5 text-sm text-ink">
          <Checkbox className="mt-0.5" checked={email} onCheckedChange={(c) => setEmail(c === true)} />
          <span className="min-w-0 break-words">Email it to {to.map((r) => r.email).join(", ")}</span>
        </label>
      ) : (
        <p className="text-xs text-muted">
          {emailOn ? "This invoice names nobody under Bill to, so it can't be emailed." : "Email isn't set up yet."} You can download the credit note once it is issued.
        </p>
      )}

      {returnCents > 0 && total <= owed + canReturn ? (
        <section aria-labelledby="credit-refund" className="flex flex-col gap-2">
          <h3 id="credit-refund" className="text-sm font-medium text-ink">
            {canKeep ? `What to do with the ${formatMoney(returnCents)} already paid` : "Goes back to the client"}
          </h3>
          {canKeep ? (
            <Segmented
              aria-label="What to do with the money already paid"
              fill
              value={how}
              onValueChange={setHow}
              options={[
                { value: "refund", label: "Refund it" },
                { value: "keep", label: "Keep it as their credit" },
              ]}
            />
          ) : null}
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
            {parts.map((part) => {
              const p = refundable.find((x) => x.id === part.paymentId)!;
              const label = paymentLabel(p, paymentMethodLabel);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="text-ink">{label}</span>
                    <span className="block text-xs text-muted">
                      {[`Received ${formatDay(p.receivedOn)}`, p.destination === "trust" ? "out of trust" : p.method === "trust_transfer" ? "back to trust" : null, firmSends(p) ? "you send it" : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {firmSends(p) ? (
                    <div className="w-36 shrink-0">
                      <Input
                        aria-label={`${REFUND_REFERENCE[p.method] ?? "Reference"} for the refund of ${label}`}
                        placeholder={REFUND_REFERENCE[p.method] ?? "Reference"}
                        inputSize="sm"
                        maxLength={200}
                        value={references[p.id] ?? ""}
                        onChange={(e) => setReferences((was) => ({ ...was, [p.id]: e.target.value }))}
                      />
                    </div>
                  ) : null}
                  <span className="shrink-0 text-ink tabular-nums">{formatMoney(part.amountCents)}</span>
                </li>
              );
            })}
            {plan.keeps.map((part) => {
              const p = refundable.find((x) => x.id === part.paymentId)!;
              return <Kept key={p.id} label={paymentLabel(p, paymentMethodLabel)} detail={`Received ${formatDay(p.receivedOn)} · stays in operating`} cents={part.amountCents} />;
            })}
            {plan.creditBackCents > 0 ? <Kept label="Credit this invoice used" detail="Theirs to use again" cents={plan.creditBackCents} /> : null}
          </ul>
          <p className="text-xs text-muted">
            {parts.length > 0 ? "Card and bank payments are refunded when you issue this. A card fee isn't returned. " : null}
            {keptCents > 0 ? `Credit comes off their next invoice${invoice.creditMatterOnly ? " for this matter" : ""} by itself, and you can still refund it from Payments. If your state's rules put money you haven't earned in trust, refund it instead. ` : null}
            This credit note can&apos;t be voided.
          </p>
        </section>
      ) : null}

      <dl className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm" aria-live="polite">
        <Row label="Owed now" cents={owed} />
        <Row label="This credit note" cents={-total} />
        {refundCents > 0 ? <Row label="Refunded to the client" cents={refundCents} /> : null}
        {keptCents + plan.creditBackCents > 0 ? <Row label="Kept as their credit" cents={keptCents + plan.creditBackCents} /> : null}
        <Row label="Owed after" cents={owed - total + returnCents} strong />
      </dl>
      {processingCents > 0 ? <p className="text-xs text-muted">A bank transfer of {formatMoney(processingCents)} is on its way, so that part isn&apos;t credited.</p> : null}

      {error ? <Callout tone="danger">{error}</Callout> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {total > 0 ? `Issue credit note for ${formatMoney(total)}` : "Issue credit note"}
        </Button>
      </div>
    </form>
  );
}

/** Money that stays with the firm for the client's next invoice. */
function Kept({ label, detail, cents }: { label: string; detail: string; cents: number }) {
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 text-sm">
      <span className="min-w-0 flex-1">
        <span className="text-ink">{label}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
      <span className="shrink-0 text-ink tabular-nums">{formatMoney(cents)}</span>
    </li>
  );
}

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text);

function Row({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "font-semibold text-ink" : "text-ink-2"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatMoney(cents)}</dd>
    </div>
  );
}
