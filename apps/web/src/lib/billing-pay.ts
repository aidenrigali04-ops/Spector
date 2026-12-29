import type { DisputeReason, DisputeStatus, LineKind, PaymentDestination, PaymentMethod, PaymentStatus, RefundStatus } from "@spector/core";

/*
 * What the screens of getting paid (M5, slice 3a) read: an invoice's payments, the firm's Payments list, and the
 * pay page a client opens from the link. Types only, safe in the browser.
 */

/** One payment, as the firm sees it. */
export interface InvoicePayment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountCents: number;
  destination: PaymentDestination;
  feeCents: number;
  receivedOn: string;
  reference: string | null;
  cardLast4: string | null;
  settlesOn: string | null;
  failureMessage: string | null;
  createdByName: string | null;
  createdAt: string;
  /** What has gone back to the client from it, on its way or arrived. */
  refundedCents: number;
  /** What the firm keeps of it as the client's credit, used since or not. */
  keptCents: number;
  /** What the client's bank holds of it while it decides a dispute, or took back when the firm lost one. */
  disputedCents: number;
  /** How much its dispute is for: what hadn't been refunded. */
  disputeAmountCents: number | null;
  /** Where its dispute stands, and the last day to answer it. Null when it was never disputed. */
  disputeStatus: DisputeStatus | null;
  /** What the processor charged for the dispute, from operating. */
  disputeFeeCents: number;
  disputeRespondBy: string | null;
}

/** A dispute: a client's bank asking for a payment back, as the firm sees it. */
export interface InvoiceDispute {
  id: string;
  paymentId: string;
  status: DisputeStatus;
  reason: DisputeReason;
  amountCents: number;
  /** How much of it had been kept as the client's credit: the rest is what the payment paid on this invoice. */
  creditCents: number;
  /** The processor's fee, always from operating. */
  feeCents: number;
  openedOn: string;
  /** The last day the bank takes an answer. */
  respondBy: string;
  /** The day the bank is expected to decide, once it has the answer. */
  decidesOn: string | null;
  closedOn: string | null;
  answer: string | null;
  respondedOn: string | null;
  respondedByName: string | null;
  /** The firm let the bank keep the money. */
  accepted: boolean;
  files: { id: string; name: string; sizeBytes: number }[];
}

/** Money given back from one payment, as the firm sees it. */
export interface InvoiceRefund {
  id: string;
  paymentId: string;
  creditNoteId: string | null;
  amountCents: number;
  status: RefundStatus;
  method: PaymentMethod;
  fromAccount: PaymentDestination;
  /** A transfer from trust goes back into trust. */
  toTrust: boolean;
  /** The firm's own record. */
  reason: string | null;
  reference: string | null;
  refundedOn: string;
  settlesOn: string | null;
  failureMessage: string | null;
  createdByName: string | null;
}

/** A row of the Payments list: a payment with the invoice it paid, or the retainer request it was for. */
export interface PaymentListRow extends InvoicePayment {
  invoiceId: string | null;
  retainerId: string | null;
  invoiceNumber: string | null;
  clientName: string;
  matterName: string;
  /** Refunds of it the client's bank refused, still to be sent another way. */
  refundNotSentCents: number;
}

/** Credit a client has left: part of a payment, held in operating for their next invoice. */
export interface ClientCreditRow {
  id: string;
  leftCents: number;
  amountCents: number;
  keptOn: string;
  /** The invoice it was paid on. */
  invoiceId: string;
  invoiceNumber: string | null;
  clientId: string;
  clientName: string;
  matterName: string;
  /** Access to the matter is limited, so only its own invoices use this credit. */
  matterOnly: boolean;
  /** The payment it came from is disputed: it can't be used or refunded until the client's bank decides. */
  held: boolean;
  canRefund: boolean;
  method: PaymentMethod;
  reference: string | null;
  cardLast4: string | null;
}

export interface ClientCreditList {
  /** Up to 200 of them. */
  credits: ClientCreditRow[];
  /** All of them, listed or not. */
  count: number;
  totalCents: number;
}

export interface PaymentsSummary {
  /** Succeeded this month, by the day received. */
  receivedThisMonthCents: number;
  /** Bank transfers on their way. */
  processingCents: number;
  /** Card fees this month, all charged to operating. */
  feesThisMonthCents: number;
  /** Fees for disputes opened this month, also charged to operating. */
  disputeFeesThisMonthCents: number;
  /** Of what was received this month, what clients' banks hold or took back. */
  disputedThisMonthCents: number;
  /** Into trust this month (retainers and advances). */
  intoTrustThisMonthCents: number;
  /** Refunded this month, by the day it was refunded; and how much of it came out of trust. */
  refundedThisMonthCents: number;
  refundedFromTrustThisMonthCents: number;
}

/** What a payment page shows of its invoice: the client-facing fields only. */
export interface PayView {
  status: "open" | "paid" | "uncollectible";
  number: string;
  firmName: string;
  clientName: string;
  matterName: string;
  matterNumber: string | null;
  issuedOn: string;
  dueOn: string;
  pastDue: boolean;
  billTo: { client_name?: string; client_address?: string | null } | null;
  memo: string | null;
  footer: string | null;
  paymentInstructions: string | null;
  timeIncrementMinutes: number;
  timeZone: string;
  subtotalCents: number;
  discountCents: number;
  /** The tax's name and percentage, when the invoice has one. */
  taxName: string | null;
  taxPpm: number | null;
  taxCents: number;
  totalCents: number;
  amountPaidCents: number;
  /** What credit notes took off, and each one. */
  creditedCents: number;
  creditNotes: { number: string; issuedOn: string; totalCents: number }[];
  /** What the client's own credit paid of it, and what the firm holds of its payments as credit for their next one. */
  clientCreditCents: number;
  keptCents: number;
  amountDueCents: number;
  /** Bank transfers on their way: not yet paid, no longer payable. */
  processingCents: number;
  hasPdf: boolean;
  paidAt: string | null;
  lines: {
    kind: LineKind;
    entryDate: string | null;
    timekeeperName: string | null;
    description: string;
    minutes: number | null;
    quantity: number | null;
    rateCents: number;
    amountCents: number;
    taxed: boolean;
  }[];
  /** What went back to the client. One their bank refused is still on its way to them. */
  refunds: { method: PaymentMethod; status: "pending" | "succeeded"; amountCents: number; refundedOn: string; cardLast4: string | null; toTrust: boolean }[];
  payments: { method: PaymentMethod; status: PaymentStatus; amountCents: number; receivedOn: string; cardLast4: string | null; settlesOn: string | null; /** What the client's bank took back of it. */ takenBackCents: number }[];
}

/** A link to a void invoice: it says so, and whether a corrected one was issued in its place. */
export interface PayViewVoid {
  status: "void";
  number: string;
  firmName: string;
  replaced: boolean;
}

/** What the pay page's actions answer. */
export type PayResult =
  | { ok: true; status: "succeeded" | "processing" | "requires_action" | "failed"; message?: string; settlesOn?: string | null }
  /** `changed`: the page showed an amount that is no longer the one due, so it reads the invoice again. */
  | { ok: false; message: string; changed?: true };

/** How a payment is described in a list: "Check 4418", "Visa •••• 4242", "Transfer from trust". */
export function paymentLabel(p: Pick<InvoicePayment, "method" | "reference" | "cardLast4">, methodLabel: (m: PaymentMethod) => string): string {
  if (p.method === "card") return p.cardLast4 ? `Card •••• ${p.cardLast4}` : "Card";
  const base = methodLabel(p.method);
  if (!p.reference) return base;
  return p.reference.toLowerCase().startsWith(base.toLowerCase()) ? p.reference : `${base} · ${p.reference}`;
}
