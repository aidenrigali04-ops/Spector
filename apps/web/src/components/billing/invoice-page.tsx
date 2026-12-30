"use client";

import { clsx } from "clsx";
import { billableMinutes, disputeIsOpen, formatHours, formatMoney, parseTerms, PAYMENT_METHODS, paymentMethodLabel, refundableCents, taxLabel, termsLabel, type LineKind, type PaymentMethod, type PrebillFinding } from "@spector/core";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { reviseInvoice } from "@/app/(paper)/(app)/invoices/correction-actions";
import { approveInvoice, deleteInvoiceDraft, duplicateInvoice, markInvoiceUncollectible, pauseInvoiceReminders, requestInvoiceApproval, returnInvoice, voidInvoice, type Done } from "@/app/(paper)/(app)/invoices/actions";
import { lineNote, writtenOffCents, formatDay, formatInstant, formatInstantDay, type CreditNote, type InvoiceDetail, type InvoiceEvent, type InvoiceLine } from "@/lib/billing";
import { reminderStepText } from "@/lib/billing-email";
import type { InvoiceDispute, InvoicePayment, InvoiceRefund } from "@/lib/billing-pay";
import type { MatterBudget } from "@/server/billing/budget";
import type { LedesSetup } from "@/server/billing/exports";
import { PageBody } from "../shell/page-body";
import { Button, Callout, Field, FOCUS_RING, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Table, TBody, TD, TH, THead, Textarea } from "../ui";
import { ActionDialog } from "./action-dialog";
import { IssueCreditNote } from "./credit-note-sheet";
import { DisputeNotice } from "./dispute";
import { InvoiceCreditNotes } from "./invoice-credit-notes";
import { InvoicePayments } from "./invoice-payments";
import { LedesDialog } from "./ledes-dialog";
import { BudgetNotice } from "./matter-budget";
import { isFault, PrebillItems } from "./prebill-findings";
import { SendInvoice } from "./send-invoice";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { WIDE } from "./phone-row";

const LINK = `rounded-sm hover:underline ${FOCUS_RING}`;

const SECTIONS: { kind: LineKind; title: string }[] = [
  { kind: "time", title: "Professional services" },
  { kind: "flat_fee", title: "Fees" },
  { kind: "expense", title: "Expenses" },
  { kind: "adjustment", title: "Adjustments" },
];

const REMINDER_HOLDS: InvoiceEvent["type"][] = ["reminders_paused", "reminders_resumed", "dispute_lost", "client_credit_taken_back"];

/** What the More menu opens. */
type Step = "revise" | "credit" | "ledes" | "uncollectible" | "void";

/**
 * One invoice: its amount and status, what can be done to it, who it bills, its lines, its payments, its credit notes
 * and what has happened to it.
 */
export function InvoicePage({
  invoice,
  readOnly = false,
  payments = [],
  refunds = null,
  disputes = [],
  creditNotes = [],
  today,
  payPath,
  emailOn = false,
  emailWaiting = false,
  sendNow = false,
  remindersOn = false,
  ledes = null,
  budget = null,
  findings = [],
  administers = false,
  draftsFor = null,
}: {
  invoice: InvoiceDetail;
  /** They can only look at its matter: they read it and download it, and change nothing. */
  readOnly?: boolean;
  payments?: InvoicePayment[];
  /** Null where the database has no refunds yet, so nothing offers one. */
  refunds?: InvoiceRefund[] | null;
  disputes?: InvoiceDispute[];
  creditNotes?: CreditNote[];
  today: string;
  payPath: string | null;
  /** Whether Spector can send email here. */
  emailOn?: boolean;
  /** Whether an email about this invoice is queued and not yet sent. */
  emailWaiting?: boolean;
  /** Open the send dialog on arrival, after "Finalize and send". */
  sendNow?: boolean;
  /** Whether the firm's payment reminders are on, as far as this person can see. */
  remindersOn?: boolean;
  /** What a LEDES file of it starts from; null where there can't be one. */
  ledes?: LedesSetup | null;
  /** A draft's matter's fee budget. */
  budget?: MatterBudget | null;
  /** What the pre-bill check found on a draft; null when it couldn't be checked. */
  findings?: PrebillFinding[] | null;
  /** Whether the reader is an owner or an admin. */
  administers?: boolean;
  /** Who is reading, where Spector can draft the note on a past-due invoice's email. */
  draftsFor?: string | null;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const draft = invoice.status === "draft";
  const faults = (findings ?? []).filter(isFault);
  const terms = parseTerms(invoice.terms);
  const termsText = terms ? termsLabel(terms) : "—";
  const writtenOff = writtenOffCents(invoice.lines);

  // Held back for this invoice: while a client's bank is deciding, and by the last of these on its timeline until someone
  // resumes them. private.reminders_paused is the same rule.
  const deciding = disputes.some((d) => disputeIsOpen(d.status));
  const held = invoice.events.filter((e) => REMINDER_HOLDS.includes(e.type)).at(-1)?.type ?? "reminders_resumed";
  const remindersPaused = deciding || held !== "reminders_resumed";
  const setPaused = (paused: boolean) => {
    setError(null);
    start(async () => {
      const r = await pauseInvoiceReminders(invoice.id, paused);
      if (!r.ok) return setError(r.message);
      router.refresh();
    });
  };

  const duplicate = () => {
    setError(null);
    start(async () => {
      const r = await duplicateInvoice(invoice.id);
      if (!r.ok) return setError(r.message);
      router.push("/invoices/" + r.id + "/edit");
    });
  };

  // What can still be corrected, and how: nothing received, it is voided or revised; otherwise a credit note, which
  // gives back what was already paid.
  const owing = invoice.status === "open" || invoice.status === "uncollectible";
  const processingCents = payments.reduce((sum, p) => sum + (p.status === "processing" ? p.amountCents : 0), 0);
  // Newest first: the order a credit note gives money back in.
  const refundable = refunds === null ? [] : payments.filter((p) => p.status === "succeeded" && refundableCents(p) > 0).reverse();
  const refundedCents = (refunds ?? []).reduce((sum, r) => sum + r.amountCents, 0);
  const keptCents = payments.reduce((sum, p) => sum + p.keptCents, 0);
  const takenBackCents = payments.reduce((sum, p) => sum + (p.disputeStatus === "lost" ? p.disputedCents : 0), 0);
  const canCredit =
    !readOnly && invoice.canCredit && ((owing && invoice.amountDueCents - processingCents > 0) || ((owing || invoice.status === "paid") && (refundable.length > 0 || invoice.clientCreditCents > 0)));
  const credited = invoice.creditedCents > 0;
  // One the client's credit paid in full has received nothing either: voiding it gives the credit back.
  const canVoid = !readOnly && invoice.amountPaidCents === 0 && (owing || (invoice.status === "paid" && invoice.clientCreditCents > 0 && !credited));

  // As the route says it (api/billing/invoices/[id]/reminder): past due, not held back, and not covered by what's on its way.
  const drafts = !readOnly && invoice.status === "open" && invoice.daysPastDue > 0 && !remindersPaused && processingCents < invoice.amountDueCents;

  const [step, setStep] = useState<Step | null>(null);
  const more = useRef<HTMLButtonElement>(null);
  const stepProps = (name: Step) => ({
    open: step === name,
    onOpenChange: (open: boolean) => setStep(open ? name : null),
    // The menu item that opened it is gone, so the keyboard goes back to the menu's button.
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      more.current?.focus();
    },
  });
  const choose = (name: Step) => () => {
    setReason("");
    setStep(name);
  };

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
            {invoice.revisionOf ? (
              <p className="text-sm text-muted">
                Replaces{" "}
                <Link href={`/invoices/${invoice.revisionOf.id}`} className={`text-ink-2 ${LINK}`}>
                  {invoice.revisionOf.number}
                </Link>
              </p>
            ) : null}
            {invoice.billingRunId ? (
              <p className="text-sm text-muted">
                Made in a{" "}
                <Link href={`/invoices/runs/${invoice.billingRunId}`} className={`text-ink-2 ${LINK}`}>
                  billing run
                </Link>
              </p>
            ) : null}
            {invoice.revisedAs ? (
              <p className="text-sm text-muted">
                Replaced by{" "}
                <Link href={`/invoices/${invoice.revisedAs.id}`} className={`text-ink-2 ${LINK}`}>
                  {invoice.revisedAs.number ?? "a draft"}
                </Link>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {draft && readOnly ? null : draft ? (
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
                <Menu>
                  <MenuTrigger asChild ref={more}>
                    <Button disabled={pending}>
                      More
                      <ChevronDown aria-hidden />
                    </Button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    {canVoid ? (
                      <MenuItem disabled={credited} onSelect={choose("revise")}>
                        <Blocked by={credited}>Revise invoice</Blocked>
                      </MenuItem>
                    ) : null}
                    {canCredit ? <MenuItem onSelect={choose("credit")}>Issue credit note</MenuItem> : null}
                    {readOnly ? null : <MenuItem onSelect={duplicate}>Duplicate</MenuItem>}
                    <MenuItem asChild>
                      <a href={`/invoices/${invoice.id}/pdf?download=1`}>Download PDF</a>
                    </MenuItem>
                    {ledes ? <MenuItem onSelect={choose("ledes")}>Export LEDES file</MenuItem> : null}
                    {!readOnly && invoice.status === "open" && remindersOn && !remindersPaused ? <MenuItem onSelect={() => setPaused(true)}>Pause reminders</MenuItem> : null}
                    {canVoid || (!readOnly && invoice.status === "open") ? <MenuSeparator /> : null}
                    {!readOnly && invoice.status === "open" ? <MenuItem onSelect={choose("uncollectible")}>Mark uncollectible</MenuItem> : null}
                    {canVoid ? (
                      <MenuItem destructive disabled={credited} onSelect={choose("void")}>
                        <Blocked by={credited}>Void invoice</Blocked>
                      </MenuItem>
                    ) : null}
                  </MenuContent>
                </Menu>
                <Button asChild>
                  <a href={`/invoices/${invoice.id}/pdf`} target="_blank" rel="noopener">
                    View PDF
                  </a>
                </Button>
                {!readOnly && (invoice.status === "open" || (invoice.status === "paid" && invoice.clientCreditCents > 0 && invoice.amountPaidCents === 0)) ? (
                  <SendInvoice invoice={invoice} emailOn={emailOn} payPath={payPath} openAtStart={sendNow} sentBefore={invoice.events.some((e) => e.type === "sent")} draftsFor={drafts ? draftsFor : null} />
                ) : null}
              </>
            )}
          </div>
        </div>
        {error ? <Callout tone="danger">{error}</Callout> : null}
        {draft ? <ApprovalCallout invoice={invoice} readOnly={readOnly} note={note} setNote={setNote} /> : null}
        {draft ? <BudgetNotice budget={budget} /> : null}
        {draft && findings === null ? <Callout tone="warn">This draft couldn&apos;t be checked against the rest of the file. Reload to try again.</Callout> : null}
        {draft && faults.length ? (
          <Callout tone="warn" title={faults.length === 1 ? "1 thing to check on this draft" : `${faults.length} things to check on this draft`}>
            <ul className="flex list-disc flex-col gap-1.5 pl-4">
              <PrebillItems findings={faults} lines={invoice.lines} />
            </ul>
          </Callout>
        ) : null}
        {invoice.status === "void" ? <Callout title="Voided">{invoice.voidReason}</Callout> : null}
        {disputes.map((d) => (
          <DisputeNotice key={d.id} invoice={invoice} readOnly={readOnly} dispute={d} payment={payments.find((p) => p.id === d.paymentId)} today={today} remindersOn={remindersOn} />
        ))}
        {invoice.status === "open" && remindersPaused && !deciding && (remindersOn || held === "reminders_paused") ? (
          <Callout
            title="Reminders are paused for this invoice"
            action={
              readOnly ? undefined : (
                <Button size="sm" onClick={() => setPaused(false)} disabled={pending}>
                  Resume reminders
                </Button>
              )
            }
          >
            {held === "reminders_paused" ? "" : "The client's bank took back money this invoice was paid with, so talk to the client first. "}No payment reminder goes to the client until they are resumed. Sending the invoice
            yourself still works.
          </Callout>
        ) : null}
        {emailWaiting ? (
          <Callout tone="warn" title="An email about this invoice hasn't gone out yet">
            The mail server didn&apos;t take it. Spector tries three times in all, and the history below says how it went.
          </Callout>
        ) : null}
      </div>

      <section aria-labelledby="invoice-summary" className="flex flex-col gap-3">
        <h2 id="invoice-summary" className="text-base font-semibold text-ink">
          Summary
        </h2>
        <dl className="grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-3 text-sm sm:grid-cols-[8rem_1fr] sm:gap-x-6">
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
              {kind === "time" ? <TimeLines lines={lines} increment={invoice.firm.timeIncrementMinutes} hasTax={invoice.tax !== null} /> : <OtherLines lines={lines} label={title} hasTax={invoice.tax !== null} />}
            </div>
          );
        })}
        <dl className="ml-auto flex w-full max-w-xs flex-col gap-1.5 text-sm">
          {writtenOff > 0 ? (
            <>
              <Total label="Before courtesy discounts" cents={invoice.subtotalCents + writtenOff} />
              <Total label="Courtesy discounts and no charge" cents={-writtenOff} />
            </>
          ) : null}
          <Total label="Subtotal" cents={invoice.subtotalCents} />
          {invoice.discountCents > 0 ? (
            <Total
              label={invoice.discount?.kind === "percent" ? `Discount (${(invoice.discount.basisPoints / 100).toString()}%)` : "Discount"}
              cents={-invoice.discountCents}
            />
          ) : null}
          {invoice.tax || invoice.taxCents > 0 ? <Total label={taxLabel(invoice.tax?.name ?? null, invoice.tax?.ppm ?? null)} cents={invoice.taxCents} /> : null}
          <Total label="Total" cents={invoice.totalCents} strong />
          {draft ? null : (
            <>
              {invoice.clientCreditCents > 0 ? <Total label="Paid by the client's credit" cents={invoice.clientCreditCents} /> : null}
              <Total label="Amount paid" cents={invoice.amountPaidCents + refundedCents + keptCents + takenBackCents} />
              {refundedCents > 0 ? <Total label="Refunded" cents={-refundedCents} /> : null}
              {keptCents > 0 ? <Total label="Kept as credit" cents={-keptCents} /> : null}
              {takenBackCents > 0 ? <Total label="Taken back by the client's bank" cents={-takenBackCents} /> : null}
              {credited ? <Total label="Credit notes" cents={-invoice.creditedCents} /> : null}
              <Total label="Amount due" cents={invoice.amountDueCents} strong />
            </>
          )}
        </dl>
      </section>

      {draft || !payPath ? null : <InvoicePayments invoice={invoice} readOnly={readOnly} payments={payments} refunds={refunds} today={today} payPath={payPath} />}

      <InvoiceCreditNotes invoice={invoice} readOnly={readOnly} notes={creditNotes} emailOn={emailOn} />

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

      {canVoid && !credited ? (
        <>
          <ActionDialog
            {...stepProps("revise")}
            title="Revise invoice"
            description={`${invoice.number} is voided, and a draft with the same lines opens for you to correct. The new invoice gets its own number and says which one it replaces.${invoice.clientCreditCents > 0 ? ` The client's ${formatMoney(invoice.clientCreditCents)} credit comes off the new one instead.` : ""}`}
            confirm="Void and revise"
            confirmVariant="primary"
            disabled={reason.trim() === ""}
            run={async () => {
              const r = await reviseInvoice(invoice.id, reason);
              if (r.ok) router.push(`/invoices/${r.id}/edit`);
              return r;
            }}
          >
            <Reason value={reason} onChange={setReason} />
          </ActionDialog>
          <ActionDialog
            {...stepProps("void")}
            title="Void invoice"
            description={`A void invoice keeps its number and is no longer owed.${invoice.clientCreditCents > 0 ? ` The ${formatMoney(invoice.clientCreditCents)} of credit it used goes back to the client's credit.` : ""} This can't be undone.`}
            confirm="Void invoice"
            confirmVariant="destructive"
            disabled={reason.trim() === ""}
            run={async () => {
              const r = await voidInvoice(invoice.id, reason);
              if (r.ok) router.refresh();
              return r;
            }}
          >
            <Reason value={reason} onChange={setReason} />
          </ActionDialog>
        </>
      ) : null}
      {invoice.status === "open" ? (
        <ActionDialog
          {...stepProps("uncollectible")}
          title="Mark as uncollectible?"
          description="The invoice stops counting as outstanding. It keeps its number and can still be paid or corrected."
          confirm="Mark uncollectible"
          confirmVariant="primary"
          run={async () => {
            const r = await markInvoiceUncollectible(invoice.id);
            if (r.ok) router.refresh();
            return r;
          }}
        />
      ) : null}
      {ledes ? <LedesDialog {...stepProps("ledes")} invoiceId={invoice.id} number={invoice.number ?? ""} setup={ledes} administers={administers} /> : null}
      {canCredit ? <IssueCreditNote {...stepProps("credit")} invoice={invoice} notes={creditNotes} refundable={refundable} processingCents={processingCents} emailOn={emailOn} /> : null}
    </PageBody>
  );
}

/** Why an invoice is voided or revised. */
function Reason({ value, onChange }: { value: string; onChange: (reason: string) => void }) {
  return (
    <Field label="Reason" hint="Up to 500 characters. It is kept with the invoice.">
      {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} value={value} maxLength={500} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

/** A menu item, with what to do first when a credit note stands in its way. */
function Blocked({ by, children }: { by: boolean; children: React.ReactNode }) {
  if (!by) return children;
  return (
    <span className="py-1.5">
      <span className="block">{children}</span>
      <span className="block text-xs text-muted">Void its credit note first</span>
    </span>
  );
}

/** What happened, in words. */
function eventText(event: InvoiceEvent): string {
  const who = event.actorName ?? "Someone";
  const detail = (key: string) => (typeof event.details[key] === "string" ? (event.details[key] as string) : null);
  switch (event.type) {
    case "created": {
      const replaces = detail("revision_of_number");
      if (replaces) return `${who} started this draft to replace ${replaces}`;
      const from = detail("duplicate_of_number");
      return from ? `${who} duplicated it from ${from}` : `${who} started this draft`;
    }
    case "edited":
      // The firm changed how it rounds time, and the draft was worked out again.
      if (typeof event.details.increment_minutes === "number") {
        const lowered = Number(event.details.write_downs_lowered ?? 0);
        const down = lowered === 1 ? " and lowered a write-down to its line's new amount" : lowered > 1 ? ` and lowered ${lowered} write-downs to their lines' new amounts` : "";
        return `${who} set time to round up to ${event.details.increment_minutes} minutes, which changed this draft${down}`;
      }
      return `${who} edited the draft`;
    case "finalized": {
      const number = detail("number");
      return number ? `${who} finalized it as ${number}` : `${who} finalized it`;
    }
    case "voided": {
      const reason = detail("reason");
      return reason ? `${who} voided it: ${reason}` : `${who} voided it`;
    }
    case "revised":
      return `${who} opened a draft to replace it`;
    case "credit_note_issued":
      return `${who} issued credit note ${detail("number") ?? ""} for ${money(event)}${givenBack(event)}`;
    case "credit_note_voided": {
      const reason = detail("reason");
      return `${who} voided credit note ${detail("number") ?? ""}${reason ? `: ${reason}` : ""}`;
    }
    case "credit_note_sent":
      return `${event.actorName ?? "Spector"} sent credit note ${detail("number") ?? ""} by email${toText(event)}`;
    case "refunded": {
      const reason = detail("reason");
      return `${who} refunded ${paymentText(event)}${event.details.to_trust === true ? ", back to trust" : event.details.from_account === "trust" ? ", out of trust" : ""}${reason ? `: ${reason}` : ""}`;
    }
    case "refund_succeeded":
      return `The refund of ${money(event)} arrived`;
    case "refund_failed": {
      const message = detail("message");
      return `The refund of ${money(event)} didn't go through${message ? `: ${message}` : ""}`;
    }
    case "refund_recorded":
      return `${who} sent the refund of ${paymentText(event)}`;
    case "client_credit_applied":
      return `The client's credit paid ${money(event)} of it`;
    case "client_credit_returned":
      return `${money(event)} went back to the client's credit`;
    case "client_credit_taken_back":
      return `${money(event)} of the client's credit used here was taken back: the payment it came from was lost to a dispute`;
    case "dispute_opened": {
      const by = detail("respond_by");
      return `The client's bank disputed ${paymentText(event)}${by ? `. Answer by ${formatDay(by)}` : ""}`;
    }
    case "dispute_responded": {
      const n = typeof event.details.files === "number" ? event.details.files : 0;
      return `${who} answered the dispute${n > 0 ? ` with ${n === 1 ? "1 file" : `${n} files`}` : ""}`;
    }
    case "dispute_accepted":
      return `${who} accepted the dispute`;
    case "dispute_won":
      return `The client's bank decided for the firm: the ${money(event)} stays paid`;
    case "dispute_lost":
      return `The client's bank took back ${money(event)}`;
    case "refund_sent":
      return `An email about the refund of ${money(event)} was sent${toText(event)}`;
    case "marked_uncollectible":
      return `${who} marked it uncollectible`;
    case "pdf_stored":
      return "The PDF was stored";
    case "sent":
      return `${event.actorName ?? "Spector"} sent it by email${toText(event)}`;
    case "reminder_sent": {
      const offset = typeof event.details.offset === "number" ? event.details.offset : null;
      return `A reminder was sent${offset === null ? "" : ` (${reminderStepText(offset)})`}${toText(event)}`;
    }
    case "receipt_sent":
      return `A receipt for ${money(event)} was sent${toText(event)}`;
    case "email_failed":
      return `${event.details.kind === "reminder" ? "A reminder" : event.details.kind === "receipt" ? "A receipt" : event.details.kind === "credit_note" ? "A credit note" : event.details.kind === "refund" ? "A refund notice" : "The invoice"} could not be emailed${toText(event)}, after three tries`;
    case "reminders_paused":
      return `${event.actorName ?? "Someone"} paused reminders for this invoice`;
    case "reminders_resumed":
      return `${event.actorName ?? "Someone"} resumed reminders for this invoice`;
    case "approval_requested":
      return `${who} asked for approval`;
    case "approved":
      return `${who} approved the draft`;
    case "approval_returned": {
      const note = detail("note");
      return note ? `${who} sent the draft back: ${note}` : `${who} sent the draft back`;
    }
    case "line_moved": {
      const note = detail("note");
      return `${who} moved ${event.details.kind === "expense" ? "an expense" : "time"} of ${money(event)} to another matter${note ? `: ${note}` : ""}`;
    }
    case "line_split":
      return `${who} split a time line in two`;
    case "repriced": {
      const n = typeof event.details.lines === "number" ? event.details.lines : 0;
      return `${who} updated ${n === 1 ? "1 time line" : `${n} time lines`} to the day's rates`;
    }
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

/** What a credit note gave back of money already received: ", with $250.00 refunded and $50.00 kept as credit". */
function givenBack(event: InvoiceEvent): string {
  const part = (key: string, words: string) => (typeof event.details[key] === "number" ? [`${formatMoney(event.details[key] as number)} ${words}`] : []);
  const parts = [...part("refunded_cents", "refunded"), ...part("kept_cents", "kept as credit"), ...part("credit_back_cents", "back to their credit")];
  return parts.length === 0 ? "" : `, with ${new Intl.ListFormat("en-US").format(parts)}`;
}

/** " to a@example.com and b@example.com", from an email event's recipients. */
function toText(event: InvoiceEvent): string {
  const to = Array.isArray(event.details.to) ? event.details.to.filter((t): t is string => typeof t === "string") : [];
  if (to.length === 0) return "";
  return ` to ${to.length === 1 ? to[0] : `${to.slice(0, -1).join(", ")} and ${to.at(-1)}`}`;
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

function TimeLines({ lines, increment, hasTax }: { lines: InvoiceLine[]; increment: number; hasTax: boolean }) {
  return (
    <Table label="Professional services">
      <THead>
        <tr>
          <TH className={WIDE}>Date</TH>
          <TH className={WIDE}>Timekeeper</TH>
          <TH>Description</TH>
          <TH align="right" className={WIDE}>
            Hours
          </TH>
          <TH align="right" className={WIDE}>
            Rate
          </TH>
          <TH align="right">Amount</TH>
        </tr>
      </THead>
      <TBody>
        {lines.map((l, i) => (
          <tr key={i}>
            <TD className={clsx("whitespace-nowrap text-ink-2", WIDE)}>{l.entryDate ? formatDay(l.entryDate) : "—"}</TD>
            <TD className={clsx("whitespace-nowrap text-ink-2", WIDE)}>{l.timekeeperName ?? "—"}</TD>
            <TD className="py-2 whitespace-pre-line">
              {l.description}
              <LineFacts of={[l.entryDate && formatDay(l.entryDate), l.timekeeperName, `${formatHours(billableMinutes(l.minutes ?? 0, increment))} h at ${formatMoney(l.rateCents)}`]} />
              <Adjusted line={l} hasTax={hasTax} />
            </TD>
            <TD numeric className={WIDE}>
              {formatHours(billableMinutes(l.minutes ?? 0, increment))}
            </TD>
            <TD numeric className={WIDE}>
              {formatMoney(l.rateCents)}
            </TD>
            <TD numeric>{l.noCharge ? "No charge" : formatMoney(l.amountCents)}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

function OtherLines({ lines, label, hasTax }: { lines: InvoiceLine[]; label: string; hasTax: boolean }) {
  return (
    <Table label={label}>
      <THead>
        <tr>
          <TH>Description</TH>
          <TH align="right" className={WIDE}>
            Qty
          </TH>
          <TH align="right" className={WIDE}>
            Each
          </TH>
          <TH align="right">Amount</TH>
        </tr>
      </THead>
      <TBody>
        {lines.map((l, i) => (
          <tr key={i}>
            <TD className="py-2 whitespace-pre-line">
              {l.description}
              {(l.quantity ?? 1) === 1 ? null : <LineFacts of={[`${l.quantity} × ${formatMoney(l.rateCents)}`]} />}
              <Adjusted line={l} hasTax={hasTax} />
            </TD>
            <TD numeric className={WIDE}>
              {l.quantity ?? 1}
            </TD>
            <TD numeric className={WIDE}>
              {formatMoney(l.rateCents)}
            </TD>
            <TD numeric>{l.noCharge ? "No charge" : formatMoney(l.amountCents)}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

/** What the hidden columns say, under a line's words on a phone, as the payment page has it. */
function LineFacts({ of }: { of: (string | null)[] }) {
  return <span className="hidden text-xs whitespace-normal text-muted max-sm:block">{of.filter(Boolean).join(" · ")}</span>;
}

/** Under an adjusted line, or one that isn't taxed: what the client sees, then the firm's reason, which the client does not. */
function Adjusted({ line, hasTax }: { line: InvoiceLine; hasTax: boolean }) {
  const text = lineNote(line, hasTax, formatMoney);
  if (!text) return null;
  return (
    <span className="mt-0.5 block text-xs text-muted">
      {text}
      {line.adjustNote ? ` · Firm note: ${line.adjustNote}` : ""}
    </span>
  );
}

/** Where a draft stands with its approver, and what the reader can do about it. */
function ApprovalCallout({ invoice, readOnly, note, setNote }: { invoice: InvoiceDetail; readOnly: boolean; note: string; setNote: (note: string) => void }) {
  const router = useRouter();
  const r = invoice.review;
  const day = (at: string | null) => (at ? ` on ${formatInstantDay(at, invoice.firm.timeZone)}` : "");
  const approver = invoice.leadName ?? "an admin";
  const done = (result: Done) => {
    if (result.ok) {
      setNote("");
      router.refresh();
    }
    return result;
  };
  if (invoice.approval === "not_required") return null;
  if (invoice.approval === "approved") {
    return (
      <Callout tone="ok" title={`Approved${r.approvedByName ? ` by ${r.approvedByName}` : ""}${day(r.approvedAt)}`}>
        It can be finalized from the editor. Any change to the draft means it needs approval again.
      </Callout>
    );
  }
  if (r.requestedAt && invoice.canApprove) {
    return (
      <Callout
        tone="info"
        title={`${r.requestedByName ?? "A colleague"} asked for your approval${day(r.requestedAt)}`}
        action={
          <div className="flex flex-wrap gap-2">
            <ActionDialog
              label="Send back"
              title="Send this draft back?"
              description="Say what to change. The person who prepared it sees your note on the draft."
              confirm="Send back"
              confirmVariant="primary"
              disabled={note.trim() === ""}
              run={async () => done(await returnInvoice(invoice.id, invoice.version, note))}
            >
              <Field label="What to change">
                {({ id }) => <Textarea id={id} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </ActionDialog>
            <ActionDialog
              label="Approve"
              triggerVariant="primary"
              title="Approve this draft?"
              description="It can then be finalized as it stands. Any change to it needs your approval again."
              confirm="Approve"
              confirmVariant="primary"
              run={async () => done(await approveInvoice(invoice.id, invoice.version))}
            />
          </div>
        }
      >
        {r.requestNote ? <span className="whitespace-pre-line">{r.requestNote}</span> : "Review the lines below, then approve it or send it back."}
      </Callout>
    );
  }
  if (r.requestedAt) {
    return (
      <Callout tone="info" title={`Waiting for ${approver}'s approval`}>
        {r.requestedByName ?? "A colleague"} asked{day(r.requestedAt)}. It can be finalized once it is approved.
      </Callout>
    );
  }
  if (r.returnNote) {
    return (
      <Callout tone="warn" title={`${r.returnedByName ?? "The approver"} sent this draft back${day(r.returnedAt)}`}>
        <span className="whitespace-pre-line">{r.returnNote}</span>
      </Callout>
    );
  }
  if (invoice.canApprove) return null;
  return (
    <Callout
      tone="info"
      title={`Needs ${approver}'s approval`}
      action={
        invoice.lines.length && !readOnly ? (
          <ActionDialog
            label="Request approval"
            title="Request approval"
            description={`${invoice.leadName ?? "The matter's lead attorney, an admin or the owner"} approves this invoice before it is finalized.`}
            confirm="Request approval"
            confirmVariant="primary"
            run={async () => done(await requestInvoiceApproval(invoice.id, invoice.version, note))}
          >
            <Field label="Note to the approver" optional>
              {({ id }) => <Textarea id={id} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </ActionDialog>
        ) : undefined
      }
    >
      The matter&apos;s lead attorney, an admin or the owner approves this invoice before it is finalized.
    </Callout>
  );
}
