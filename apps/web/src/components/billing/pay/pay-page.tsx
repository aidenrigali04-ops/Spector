"use client";

import { billableMinutes, formatHours, formatMoney, paymentMethodLabel, taxLabel } from "@spector/core";
import { CircleCheck, Clock, Download, Landmark, CreditCard } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { authenticateCard, payByBankTransfer, payByCard, payPageOpened } from "@/app/(paper)/(pay)/pay/[token]/actions";
import { SpectorWordmark } from "@/components/brand/logos";
import { Button, Callout, Card, Dialog, FOCUS_RING, Field, Input, Segmented, Skeleton } from "@/components/ui";
import { formatDay, formatInstant } from "@/lib/billing";
import type { Letterhead } from "@/lib/billing-letterhead";
import { paymentLabel, type PayResult, type PayView } from "@/lib/billing-pay";
import type { PaidOn } from "@/server/billing/provider";
import { PayPageFirm, PayPageFrom } from "./letterhead";

/*
 * The page a client pays from (M5, slice 3a), after Stripe's hosted invoice page: the invoice on the left (who it's
 * from, what's due and by when, the lines, Download invoice), the payment on the right. Test mode until a real
 * processor is connected: only the processor's public test cards are taken and no money moves.
 */

const TEST_CARDS = [
  { number: "4242 4242 4242 4242", outcome: "Succeeds" },
  { number: "4000 0000 0000 0002", outcome: "Declined" },
  { number: "4000 0000 0000 3220", outcome: "Asks to authenticate" },
  { number: "4000 0000 0000 5126", outcome: "Succeeds; a refund to it fails" },
  { number: "4000 0000 0000 0259", outcome: "Succeeds; then disputed" },
] as const;

/** A payment on a retainer request is in trust: refunding it and disputing it aren't simulated, so neither card is offered. */
const RETAINER_CARDS = TEST_CARDS.slice(0, 3);

const newKey = () => crypto.randomUUID();

export function PayPage({ token, view, letterhead, online }: { token: string; view: PayView; letterhead: Letterhead | null; online: boolean }) {
  useEffect(() => {
    void payPageOpened(token);
  }, [token]);

  const payable = view.amountDueCents - view.processingCents;
  return (
    <>
      {online ? <TestModeBanner /> : null}
      <main className="mx-auto grid w-full max-w-[1040px] flex-1 grid-cols-1 gap-8 px-4 py-8 md:grid-cols-[minmax(0,1fr)_400px] md:grid-rows-[auto_1fr] md:gap-y-6 md:px-6 md:py-12">
        <InvoiceHead token={token} view={view} letterhead={letterhead} />
        <div className="flex min-w-0 flex-col gap-4 md:sticky md:top-6 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start">
          {view.status === "paid" ? (
            <PaidPanel view={view} />
          ) : payable <= 0 ? (
            <ProcessingPanel cents={view.processingCents} settlesOn={view.payments.find((p) => p.status === "processing")?.settlesOn ?? null} />
          ) : online ? (
            <PayPanel token={token} firmName={view.firmName} payable={payable} />
          ) : (
            <OfflinePanel title={`${formatMoney(payable)} due`} firmName={view.firmName}>
                {view.paymentInstructions ? "Pay one of the ways below." : `Ask ${view.firmName} how to pay.`}
              </OfflinePanel>
          )}
          <Refunds view={view} />
          {view.paymentInstructions && view.status !== "paid" ? <OtherWays online={online}>{view.paymentInstructions}</OtherWays> : null}
        </div>
        <InvoiceSide view={view} letterhead={letterhead} />
      </main>
    </>
  );
}

/** Outside the firm's theme: Spector's mark keeps its own color. */
export function PayPageFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-[1040px] items-center gap-2 px-4 pb-8 text-xs text-muted md:px-6">
      <span>Payments by</span>
      <SpectorWordmark size={14} />
    </footer>
  );
}

/** Where the page can't take a payment yet. */
export function OfflinePanel({ title, firmName, children }: { title: string; firmName: string; children: string }) {
  return (
    <Card className="items-start gap-2 p-5" data-testid="pay-offline">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      <p className="text-sm text-ink-2">
        {firmName} doesn&apos;t take card or bank payments on this page yet. {children}
      </p>
    </Card>
  );
}

/** The firm's own words on paying by check or wire. */
export function OtherWays({ online, children }: { online: boolean; children: string }) {
  return (
    <section aria-labelledby="other-ways" className="flex flex-col gap-1 px-1 text-sm">
      <h2 id="other-ways" className="font-medium text-ink">
        {online ? "Other ways to pay" : "How to pay"}
      </h2>
      <p className="whitespace-pre-line text-ink-2">{children}</p>
    </section>
  );
}

export function TestModeBanner() {
  return (
    <aside aria-label="Test mode" className="border-b border-warn-line bg-warn-soft px-4 py-2 text-center text-sm text-ink">
      <span className="font-semibold">Test mode.</span> No real money moves. Pay with a test card or a test bank transfer.
    </aside>
  );
}

/** Who it's from and what's due. On a phone, paying comes right under it. */
function InvoiceHead({ token, view, letterhead }: { token: string; view: PayView; letterhead: Letterhead | null }) {
  const credited = view.creditedCents > 0;
  return (
    <section aria-labelledby="pay-invoice" className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-1">
        <PayPageFirm token={token} name={view.firmName} letterhead={letterhead} />
        <h1 id="pay-invoice" className="text-sm text-ink-2">
          Invoice {view.number}
        </h1>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-4xl font-semibold text-ink tabular-nums" data-testid="pay-amount">
          {formatMoney(view.status === "paid" ? (credited ? view.amountDueCents : view.totalCents) : view.amountDueCents)}
        </p>
        <p className={`text-sm ${view.pastDue ? "font-medium text-danger" : "text-ink-2"}`}>
          {view.status === "paid" ? (credited ? "Nothing is due" : "Paid") : view.pastDue ? `Past due · was due ${formatDay(view.dueOn)}` : `Due ${formatDay(view.dueOn)}`}
        </p>
      </div>
      {view.hasPdf ? (
        <a href={`/pay/${token}/pdf`} className={`inline-flex items-center gap-1.5 self-start rounded-sm text-sm font-medium text-cta-ink hover:underline ${FOCUS_RING}`}>
          <Download aria-hidden className="size-4" />
          Download invoice
        </a>
      ) : null}
    </section>
  );
}

/** The invoice itself. */
function InvoiceSide({ view, letterhead }: { view: PayView; letterhead: Letterhead | null }) {
  const address = view.billTo?.client_address ?? null;
  const refunded = view.refunds.reduce((sum, r) => sum + r.amountCents, 0);
  const takenBack = view.payments.reduce((sum, p) => sum + p.takenBackCents, 0);
  const paid = view.amountPaidCents + refunded + view.keptCents + takenBack;
  return (
    <section aria-label="The invoice" className="flex min-w-0 flex-col gap-6">
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">To</dt>
        <dd className="min-w-0 text-ink">
          <p>{view.billTo?.client_name ?? view.clientName}</p>
          {address ? <p className="whitespace-pre-line text-ink-2">{address}</p> : null}
        </dd>
        <dt className="text-muted">From</dt>
        <PayPageFrom name={view.firmName} letterhead={letterhead} />
        <dt className="text-muted">Matter</dt>
        <dd className="text-ink">{view.matterNumber ? `${view.matterNumber} · ${view.matterName}` : view.matterName}</dd>
        <dt className="text-muted">Issued</dt>
        <dd className="text-ink">{formatDay(view.issuedOn)}</dd>
      </dl>
      <Card className="p-0">
        <h2 className="border-b border-line px-4 py-3 text-sm font-medium text-ink">Invoice details</h2>
        <ul className="flex flex-col divide-y divide-line">
          {view.lines.map((l, i) => (
            <li key={i} className="flex gap-4 px-4 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-line text-ink">{l.description}</p>
                <p className="text-xs text-muted">{lineDetail(l, view.timeIncrementMinutes, view.taxName !== null)}</p>
              </div>
              <p className="shrink-0 text-ink tabular-nums">{formatMoney(l.amountCents)}</p>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-1.5 border-t border-line px-4 py-3 text-sm">
          <Sum label="Subtotal" cents={view.subtotalCents} />
          {view.discountCents > 0 ? <Sum label="Discount" cents={-view.discountCents} /> : null}
          {view.taxName || view.taxCents > 0 ? <Sum label={taxLabel(view.taxName, view.taxPpm)} cents={view.taxCents} /> : null}
          <Sum label="Total" cents={view.totalCents} strong />
          {view.creditNotes.map((n) => (
            <Sum key={n.number} label={`Credit note ${n.number}`} cents={-n.totalCents} />
          ))}
          {view.clientCreditCents > 0 ? <Sum label="Paid by your credit" cents={-view.clientCreditCents} /> : null}
          {paid > 0 ? <Sum label="Paid" cents={-paid} /> : null}
          {refunded > 0 ? <Sum label="Refunded" cents={refunded} /> : null}
          {view.keptCents > 0 ? <Sum label="Kept as your credit" cents={view.keptCents} /> : null}
          {takenBack > 0 ? <Sum label="Returned to you by your bank" cents={takenBack} /> : null}
          <Sum label="Amount due" cents={view.amountDueCents} strong />
        </dl>
      </Card>
      {view.memo ? <p className="whitespace-pre-line text-sm text-ink-2">{view.memo}</p> : null}
      {view.footer ? <p className="whitespace-pre-line text-xs text-muted">{view.footer}</p> : null}
    </section>
  );
}

function lineDetail(l: PayView["lines"][number], increment: number, hasTax: boolean): string {
  const parts: string[] = [];
  if (l.entryDate) parts.push(formatDay(l.entryDate));
  if (l.timekeeperName) parts.push(l.timekeeperName);
  if (l.kind === "time") parts.push(`${formatHours(billableMinutes(l.minutes ?? 0, increment))} h at ${formatMoney(l.rateCents)}`);
  else if ((l.quantity ?? 1) !== 1) parts.push(`${l.quantity} × ${formatMoney(l.rateCents)}`);
  if (hasTax && !l.taxed) parts.push("Not taxed");
  return parts.join(" · ");
}

export function Sum({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "font-semibold text-ink" : "text-ink-2"}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatMoney(cents)}</dd>
    </div>
  );
}

/** Card or bank transfer, for what is due now. */
export function PayPanel({ token, on = "invoice", firmName, payable }: { token: string; on?: PaidOn; firmName: string; payable: number }) {
  const [method, setMethod] = useState<"card" | "bank_transfer">("card");
  return (
    <Card className="gap-4 p-5">
      <h2 className="text-base font-semibold text-ink">Pay {formatMoney(payable)}</h2>
      <Segmented
        aria-label="Payment method"
        fill
        value={method}
        onValueChange={setMethod}
        options={[
          { value: "card", label: "Card" },
          { value: "bank_transfer", label: "Bank transfer" },
        ]}
      />
      {method === "card" ? <CardForm token={token} on={on} payable={payable} /> : <BankTransfer token={token} on={on} payable={payable} firmName={firmName} />}
    </Card>
  );
}

function CardForm({ token, on, payable }: { token: string; on: PaidOn; payable: number }) {
  const cards = on === "retainer" ? RETAINER_CARDS : TEST_CARDS;
  const router = useRouter();
  const [key, setKey] = useState(newKey);
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);
  const [pending, start] = useTransition();
  const hintId = useId();

  const settle = (r: PayResult) => {
    if (!r.ok) {
      setError(r.message);
      if (r.changed) router.refresh();
      return;
    }
    if (r.status === "failed") {
      setError(r.message ?? "The payment failed.");
      setKey(newKey());
      // It may have failed because the amount changed: show the one a new try would charge.
      router.refresh();
      return;
    }
    if (r.status === "requires_action") return setAuthenticating(true);
    router.refresh();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const problem = cardProblem(cards, number, expiry, cvc);
    if (problem) return setError(problem);
    setError(null);
    start(async () => settle(await payByCard(token, key, number, payable, on)));
  };

  const answer = (approved: boolean) => {
    start(async () => {
      const r = await authenticateCard(token, key, approved, on);
      setAuthenticating(false);
      settle(r);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <Field label="Card number">
        {({ id, describedBy }) => (
          <Input
            id={id}
            aria-describedby={[describedBy, hintId].filter(Boolean).join(" ")}
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="1234 1234 1234 1234"
            leading={<CreditCard aria-hidden className="size-4" />}
            value={number}
            maxLength={23}
            onChange={(e) => setNumber(groupDigits(e.target.value))}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Expiry">
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} inputMode="numeric" autoComplete="cc-exp" placeholder="MM / YY" value={expiry} maxLength={7} onChange={(e) => setExpiry(formatExpiry(e.target.value))} />
          )}
        </Field>
        <Field label="CVC">
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} inputMode="numeric" autoComplete="cc-csc" placeholder="123" value={cvc} maxLength={4} onChange={(e) => setCvc(e.target.value.replace(/\D/g, "").slice(0, 4))} />
          )}
        </Field>
      </div>
      <div id={hintId} className="flex flex-col gap-1 rounded-md bg-surface px-3 py-2 text-xs text-ink-2">
        <p className="font-medium text-ink">Test cards</p>
        {cards.map((c) => (
          <button
            key={c.number}
            type="button"
            className={`flex min-h-6 items-center justify-between gap-3 rounded-sm text-left hover:text-ink ${FOCUS_RING}`}
            onClick={() => {
              setNumber(c.number);
              setExpiry("12 / 34");
              setCvc("123");
              setError(null);
            }}
          >
            <span className="font-mono tabular-nums">{c.number}</span>
            <span className="text-muted">{c.outcome}</span>
          </button>
        ))}
      </div>
      {error ? (
        <Callout tone="danger">
          {error}
        </Callout>
      ) : null}
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Paying…" : `Pay ${formatMoney(payable)}`}
      </Button>
      <Dialog
        open={authenticating}
        onOpenChange={(o) => {
          if (!o && !pending) answer(false);
        }}
        title="Confirm this payment"
        description={`Test mode: your bank asks you to confirm a payment of ${formatMoney(payable)}. A real bank shows its own page here.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={pending} onClick={() => answer(false)}>
              Fail authentication
            </Button>
            <Button variant="primary" disabled={pending} onClick={() => answer(true)}>
              Complete authentication
            </Button>
          </div>
        }
      />
    </form>
  );
}

function BankTransfer({ token, on, payable, firmName }: { token: string; on: PaidOn; payable: number; firmName: string }) {
  const router = useRouter();
  const [key] = useState(newKey);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pay = () => {
    if (pending) return;
    setError(null);
    start(async () => {
      const r = await payByBankTransfer(token, key, payable, on);
      if (!r.ok) {
        setError(r.message);
        if (r.changed) router.refresh();
        return;
      }
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-start gap-3 rounded-md border border-line px-3 py-2.5">
        <Landmark aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
        <div className="flex flex-col">
          <p className="font-medium text-ink">Test Bank •••• 6789</p>
          <p className="text-ink-2">Arrives in 3 business days. {on === "retainer" ? "The request" : "The invoice"} shows as processing until then.</p>
        </div>
      </div>
      <p className="text-xs text-muted">
        By paying, you authorize {firmName} to debit {formatMoney(payable)} from this account once.
      </p>
      {error ? (
        <Callout tone="danger">
          {error}
        </Callout>
      ) : null}
      <Button variant="primary" size="lg" onClick={pay} disabled={pending}>
        {pending ? "Starting…" : `Pay ${formatMoney(payable)} by bank transfer`}
      </Button>
    </div>
  );
}

/** Paid: the receipt, kept on the page. */
function PaidPanel({ view }: { view: PayView }) {
  const received = view.payments.filter((p) => p.status === "succeeded");
  return (
    <Card className="items-start gap-4 p-5" data-testid="pay-paid">
      <CircleCheck aria-hidden className="size-8 text-ok" />
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-ink">{view.creditedCents > 0 ? "Nothing is due" : "Paid in full"}</h2>
        <p className="text-sm text-ink-2">
          {view.creditedCents > 0
            ? `${view.firmName} credited ${formatMoney(view.creditedCents)} on this invoice.${view.keptCents > 0 ? ` ${formatMoney(view.keptCents)} was kept as your credit, toward a later invoice.` : ""}${received.length > 0 ? " Thank you for your payment." : ""}`
            : view.clientCreditCents > 0 && view.clientCreditCents >= view.totalCents
              ? "Your credit with the firm paid it. Nothing is due."
              : `${view.paidAt ? `Paid ${formatInstant(view.paidAt, view.timeZone)}. ` : ""}Thank you.`}
        </p>
      </div>
      {received.length > 0 ? (
        <ul className="flex w-full flex-col divide-y divide-line border-t border-line text-sm">
          {received.map((p, i) => (
            <li key={i} className="flex justify-between gap-4 py-2">
              <span className="text-ink-2">
                {formatDay(p.receivedOn)} · {paymentLabel({ method: p.method, reference: null, cardLast4: p.cardLast4 }, paymentMethodLabel)}
                {p.takenBackCents > 0 ? " · Returned by your bank" : ""}
              </span>
              <span className="text-ink tabular-nums">{formatMoney(p.amountCents)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/** What the firm has given back, and how: a refund still on its way says so. */
function Refunds({ view }: { view: PayView }) {
  if (view.refunds.length === 0) return null;
  return (
    <section aria-labelledby="pay-refunds" className="flex flex-col gap-1 px-1 text-sm">
      <h2 id="pay-refunds" className="font-medium text-ink">
        {view.refunds.length === 1 ? "Refund" : "Refunds"}
      </h2>
      <ul className="flex flex-col divide-y divide-line">
        {view.refunds.map((r, i) => (
          <li key={i} className="flex justify-between gap-4 py-2">
            <span className="text-ink-2">
              {formatDay(r.refundedOn)} · {r.toTrust ? "Back to trust" : paymentLabel({ method: r.method, reference: null, cardLast4: r.cardLast4 }, paymentMethodLabel)}
              {r.status === "pending" ? " · On its way" : ""}
            </span>
            <span className="text-ink tabular-nums">{formatMoney(r.amountCents)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A bank transfer is on its way for everything due: nothing more to pay. */
export function ProcessingPanel({ cents, settlesOn }: { cents: number; settlesOn: string | null }) {
  return (
    <Card className="items-start gap-3 p-5" data-testid="pay-processing">
      <Clock aria-hidden className="size-8 text-warn" />
      <h2 className="text-base font-semibold text-ink">Payment on its way</h2>
      <p className="text-sm text-ink-2">
        A bank transfer of {formatMoney(cents)} is processing
        {settlesOn ? ` and should arrive by ${formatDay(settlesOn)}` : ""}. Nothing more is due now.
      </p>
    </Card>
  );
}

function groupDigits(v: string): string {
  return v
    .replace(/\D/g, "")
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ");
}

function formatExpiry(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d;
}

/** What's wrong with the card's fields, checked before anything is sent; null when they look right. */
function cardProblem(cards: readonly { number: string }[], number: string, expiry: string, cvc: string): string | null {
  const digits = number.replace(/\D/g, "");
  if (digits.length < 12) return "Enter the card number.";
  if (!cards.some((c) => c.number.replace(/\s/g, "") === digits)) return "This is test mode: use one of the test cards below.";
  const m = /^(\d{2}) \/ (\d{2})$/.exec(expiry);
  if (!m) return "Enter the expiry as MM / YY.";
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  const now = new Date();
  if (month < 1 || month > 12 || year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return "The card's expiry has passed.";
  if (cvc.length < 3) return "Enter the CVC.";
  return null;
}

export function PayPageNotice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <SpectorWordmark size={22} />
      <h1 className="text-lg font-semibold text-ink">{title}</h1>
      <p className="text-sm text-muted">{children}</p>
    </main>
  );
}

export function PayPageSkeleton() {
  return (
    <main className="mx-auto grid w-full max-w-[1040px] flex-1 grid-cols-1 gap-8 px-4 py-12 md:grid-cols-[minmax(0,1fr)_400px] md:px-6" aria-busy>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-48 w-full" />
      </div>
      <Skeleton className="h-80 w-full" />
    </main>
  );
}
