import type { CreditReason, Discount, DisplayStatus, InvoiceStatus, LineKind } from "@spector/core";
import type { Letterhead } from "./billing-letterhead";
import type { InvoiceTax } from "./billing-tax";

/*
 * Invoices as the screens and the PDF read them (M5, slice 1). Browser-safe: types and small formatters only.
 */

export interface InvoiceLine {
  /** Set on a stored line; a line just typed in the editor has none yet. */
  id?: string;
  kind: LineKind;
  /** The day the work was done (time lines), YYYY-MM-DD. */
  entryDate: string | null;
  timekeeperId: string | null;
  timekeeperName: string | null;
  description: string;
  /** Time lines: minutes worked, before rounding up to the firm's increment. */
  minutes: number | null;
  /** Other lines: how many. */
  quantity: number | null;
  /** Time lines: cents an hour. Other lines: cents each. */
  rateCents: number;
  amountCents: number;
  /** The time entry or expense the line bills (Slice 2a), when it came from recorded work. */
  timeEntryId?: string | null;
  expenseId?: string | null;
  /** Pre-bill review (Slice 2b). The line's full amount when it was written down or marked no charge, else null. */
  listCents?: number | null;
  /** How much was taken off; 0 on a no-charge line, which bills nothing. */
  writeDownCents?: number;
  noCharge?: boolean;
  /** Why, for the firm: never printed on the invoice. */
  adjustNote?: string | null;
  /** A time line's UTBMS codes, for a LEDES file: never printed on the invoice either. */
  taskCode?: string | null;
  activityCode?: string | null;
  /** False on a line marked Not taxed. Only matters on an invoice with a tax rate. */
  taxed?: boolean;
}

/** What a written-down or no-charge line says under its description, on the page and on the PDF. Null for a line as recorded. */
export function adjustmentText(line: Pick<InvoiceLine, "listCents" | "writeDownCents" | "noCharge">, money: (cents: number) => string): string | null {
  if (line.listCents === null || line.listCents === undefined) return null;
  if (line.noCharge) return `No charge (value ${money(line.listCents)})`;
  return `Courtesy discount of ${money(line.writeDownCents ?? 0)} from ${money(line.listCents)}`;
}

/** What stands under a line's words on the page and the PDF: what was taken off, and that an invoice's tax isn't on it. */
export function lineNote(line: Pick<InvoiceLine, "listCents" | "writeDownCents" | "noCharge" | "taxed">, hasTax: boolean, money: (cents: number) => string): string | null {
  return [adjustmentText(line, money), hasTax && line.taxed === false ? "Not taxed" : null].filter(Boolean).join(" · ") || null;
}

/** How much the lines' write-downs and no-charge lines took off the bill, in cents. */
export function writtenOffCents(lines: readonly Pick<InvoiceLine, "listCents" | "amountCents">[]): number {
  return lines.reduce((sum, l) => (l.listCents === null || l.listCents === undefined ? sum : sum + l.listCents - l.amountCents), 0);
}

/** Where a draft stands with its approver (Slice 2b). */
export interface InvoiceReview {
  requestedByName: string | null;
  requestedAt: string | null;
  requestNote: string | null;
  returnedByName: string | null;
  returnedAt: string | null;
  returnNote: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
}

export interface InvoiceRecipient {
  kind: "to" | "cc";
  name: string;
  email: string;
}

export type InvoiceEventType =
  | "created"
  | "edited"
  | "finalized"
  | "voided"
  | "marked_uncollectible"
  | "pdf_stored"
  | "approval_requested"
  | "approved"
  | "approval_returned"
  | "line_moved"
  | "line_split"
  | "repriced"
  | "sent"
  | "reminder_sent"
  | "receipt_sent"
  | "email_failed"
  | "reminders_paused"
  | "reminders_resumed"
  | "pay_link_created"
  | "viewed"
  | "payment_recorded"
  | "payment_processing"
  | "payment_succeeded"
  | "payment_failed"
  | "revised"
  | "credit_note_issued"
  | "credit_note_voided"
  | "credit_note_sent"
  | "refunded"
  | "refund_succeeded"
  | "refund_failed"
  | "refund_recorded"
  | "refund_sent"
  | "client_credit_applied"
  | "client_credit_returned"
  | "client_credit_taken_back"
  | "dispute_opened"
  | "dispute_responded"
  | "dispute_accepted"
  | "dispute_won"
  | "dispute_lost";

export interface InvoiceEvent {
  type: InvoiceEventType;
  actorName: string | null;
  at: string;
  details: Record<string, unknown>;
}

export interface InvoiceDetail {
  id: string;
  /** Null on a draft. */
  number: string | null;
  status: InvoiceStatus;
  displayStatus: DisplayStatus;
  daysPastDue: number;
  approval: "not_required" | "waiting" | "approved";
  /** A draft's version: a save names the one it read. */
  version: number;
  clientId: string;
  clientName: string;
  clientAddress: string | null;
  matterId: string;
  matterName: string;
  matterNumber: string | null;
  /** The matter's lead attorney, who approves its invoices. */
  leadName: string | null;
  /** "on_receipt", "net_30" or "date:YYYY-MM-DD" (core's termsToText). */
  terms: string;
  issuedOn: string | null;
  dueOn: string | null;
  memo: string | null;
  footer: string | null;
  discount: Discount | null;
  subtotalCents: number;
  discountCents: number;
  /** Its own copy of the firm's rate, or null for none. */
  tax: InvoiceTax | null;
  /** What the tax is on: the taxed lines, less their share of the discount. */
  taxableCents: number;
  taxCents: number;
  totalCents: number;
  amountPaidCents: number;
  /** What credit notes took off what was owed. The total and the lines stay as issued. */
  creditedCents: number;
  /** What the client's own credit, from an earlier invoice, paid of this one. */
  clientCreditCents: number;
  /** Whether the database keeps clients' credit yet. */
  keepsCredit: boolean;
  /** Credit kept from this invoice is used on its matter only, because not everyone at the firm sees that matter. */
  creditMatterOnly: boolean;
  amountDueCents: number;
  hasPdf: boolean;
  voidReason: string | null;
  createdAt: string;
  createdByName: string | null;
  duplicateOfNumber: string | null;
  /** The invoice this one replaces, voided when it was revised. */
  revisionOf: { id: string; number: string } | null;
  /** The billing run it was made in. */
  billingRunId: string | null;
  /** The invoice that replaces this one: a draft (no number yet) or issued. */
  revisedAs: { id: string; number: string | null } | null;
  lines: InvoiceLine[];
  recipients: InvoiceRecipient[];
  events: InvoiceEvent[];
  /** Whether the reader may finalize it: the lead attorney, an admin or the owner; anyone once it is approved, or where approval is off. */
  canFinalize: boolean;
  /** Whether the reader is one of the people who approve it. */
  canApprove: boolean;
  /** Whether the reader may give money up on it: whoever approves it, or anyone who sees it where approval is off. */
  canCredit: boolean;
  review: InvoiceReview;
  firm: InvoiceFirm;
}

/** A credit note on an invoice (Slice 4a). */
export interface CreditNote {
  id: string;
  /** "HO-2026-0412-CN-01". */
  number: string;
  status: "issued" | "void";
  /** The firm's own record: never shown to the client. */
  reason: CreditReason;
  /** What the client reads. */
  note: string | null;
  totalCents: number;
  /** How much of that is tax. */
  taxCents: number;
  /**
   * What it gave back of money already received: refunded, kept as the client's credit for their next invoice, or credit
   * of theirs this invoice had used. One that did any of these can't be voided.
   */
  refundedCents: number;
  keptCents: number;
  creditBackCents: number;
  issuedOn: string;
  issuedByName: string | null;
  voidReason: string | null;
  hasPdf: boolean;
  lines: { invoiceLineId: string | null; description: string; amountCents: number }[];
}

export interface InvoiceFirm {
  name: string;
  timeZone: string;
  /** Time is billed in steps of this many minutes, rounded up. */
  timeIncrementMinutes: number;
  paymentInstructions: string | null;
  /** The brand the firm has published, or null. */
  letterhead?: Letterhead | null;
}

/** What the PDF is drawn from: the same for the editor's preview and the stored file. */
export interface InvoiceDocData {
  draft: boolean;
  /** Void invoices keep their PDF; the page says VOID across it only when rendered after voiding. */
  number: string | null;
  /** The invoice this one replaces, printed under its number. */
  replacesNumber: string | null;
  issuedOn: string | null;
  dueOn: string | null;
  terms: string;
  clientName: string;
  clientAddress: string | null;
  recipients: InvoiceRecipient[];
  matterName: string;
  matterNumber: string | null;
  lines: InvoiceLine[];
  discount: Discount | null;
  subtotalCents: number;
  discountCents: number;
  tax: InvoiceTax | null;
  taxCents: number;
  totalCents: number;
  /** What the client's credit paid as it was issued. Credit given back later is on its credit note, not here. */
  clientCreditCents?: number;
  memo: string | null;
  footer: string | null;
  firm: InvoiceFirm;
  /** The letterhead's logo to draw, as a data URL. */
  logoSrc?: string | null;
}

export function docDataOf(inv: InvoiceDetail): InvoiceDocData {
  return {
    draft: inv.status === "draft",
    number: inv.number,
    replacesNumber: inv.revisionOf?.number ?? null,
    issuedOn: inv.issuedOn,
    dueOn: inv.dueOn,
    terms: inv.terms,
    clientName: inv.clientName,
    clientAddress: inv.clientAddress,
    recipients: inv.recipients,
    matterName: inv.matterName,
    matterNumber: inv.matterNumber,
    lines: inv.lines,
    discount: inv.discount,
    subtotalCents: inv.subtotalCents,
    discountCents: inv.discountCents,
    tax: inv.tax,
    taxCents: inv.taxCents,
    totalCents: inv.totalCents,
    clientCreditCents: Number(inv.events.find((e) => e.type === "client_credit_applied")?.details.amount_cents ?? 0),
    memo: inv.memo,
    footer: inv.footer,
    firm: inv.firm,
  };
}

/** The pill's colour for each status. The word is always shown with it. */
export const STATUS_TONES: Record<DisplayStatus, "neutral" | "blue" | "ok" | "warn" | "danger"> = {
  draft: "neutral",
  open: "blue",
  past_due: "danger",
  partially_paid: "warn",
  paid: "ok",
  credited: "neutral",
  void: "neutral",
  uncollectible: "neutral",
};

/** Under an expense on a draft that no recorded expense is behind: it was typed on the invoice. Never printed. */
export const TYPED_EXPENSE = "Not from a recorded expense";

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A calendar day (YYYY-MM-DD) as "Mar 25, 2026". */
export function formatDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`));
}

/** An instant as its day in the firm's time zone: "Mar 25, 2026". */
export function formatInstantDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(new Date(iso));
}

/** An instant as day and time in the firm's time zone: "Mar 25, 2026, 3:04 PM". */
export function formatInstant(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
}

/** What a draft's save sends: the fields and the lines, as typed. */
export interface DraftInput {
  terms: string;
  memo: string;
  footer: string;
  discount: Discount | null;
  /** The rate and the percentage as the editor shows them, or null for none. Left out, the draft keeps what it has. */
  tax?: { rateId: string; ppm: number } | null;
  recipients: InvoiceRecipient[];
  lines: {
    kind: LineKind;
    entryDate: string | null;
    timekeeperId: string | null;
    description: string;
    minutes: number | null;
    quantity: number | null;
    rateCents: number;
    /** The work the line bills, if any (Slice 2a). */
    timeEntryId?: string | null;
    expenseId?: string | null;
    /** Pre-bill review (Slice 2b): bill nothing, or take this much off, and why. */
    noCharge?: boolean;
    writeDownCents?: number;
    adjustNote?: string;
    /** A time line's UTBMS codes; null is none, whatever its time entry has. Left out, it takes its entry's. */
    taskCode?: string | null;
    activityCode?: string | null;
    /** False: no tax on it. Left out, it's taxed. */
    taxed?: boolean;
  }[];
}
