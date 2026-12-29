/*
 * Invoice dates (M5), on the firm's calendar. A day is "YYYY-MM-DD" in the firm's time zone: an entry made at
 * 11:30 pm in New York belongs to that day, though it is already tomorrow in UTC. Browser-safe.
 */

import { addDays } from "../calendar/week";

export const NET_DAYS = [15, 30, 45, 60] as const;
export type Terms = { kind: "on_receipt" } | { kind: "net"; days: (typeof NET_DAYS)[number] } | { kind: "date"; date: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether text is a real calendar day, "2026-12-06". */
export function isDay(text: string): boolean {
  if (!DAY.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** The firm's calendar day at an instant. */
export function firmDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** When an invoice issued on a day is due: that day on receipt, so many days on for Net terms, or the date set. */
export function dueDate(issuedOn: string, terms: Terms): string {
  if (terms.kind === "on_receipt") return issuedOn;
  if (terms.kind === "net") return addDays(issuedOn, terms.days);
  return terms.date;
}

/** Terms as stored: "on_receipt", "net_30", or "date:2027-01-15". */
export function termsToText(terms: Terms): string {
  return terms.kind === "on_receipt" ? "on_receipt" : terms.kind === "net" ? `net_${terms.days}` : `date:${terms.date}`;
}

/** Stored terms read back; null for anything else. */
export function parseTerms(text: string): Terms | null {
  if (text === "on_receipt") return { kind: "on_receipt" };
  const net = /^net_(\d+)$/.exec(text);
  if (net) {
    const days = Number(net[1]);
    return (NET_DAYS as readonly number[]).includes(days) ? { kind: "net", days: days as (typeof NET_DAYS)[number] } : null;
  }
  const date = /^date:(.+)$/.exec(text);
  return date && isDay(date[1]!) ? { kind: "date", date: date[1]! } : null;
}

/** Terms in words: "Due on receipt", "Net 30", "Due Jan 15, 2027". */
export function termsLabel(terms: Terms): string {
  if (terms.kind === "on_receipt") return "Due on receipt";
  if (terms.kind === "net") return `Net ${terms.days}`;
  return `Due ${new Date(`${terms.date}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}`;
}

/** Past due from the firm's midnight after the due date: the whole due day is on time. */
export function isPastDue(dueOn: string, now: Date, timeZone: string): boolean {
  return firmDate(now, timeZone) > dueOn;
}

/** How many of the firm's days past the due date; 0 when it isn't past due. */
export function daysPastDue(dueOn: string, now: Date, timeZone: string): number {
  const today = firmDate(now, timeZone);
  if (today <= dueOn) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / 86_400_000);
}

export const INVOICE_STATUSES = ["draft", "open", "paid", "void", "uncollectible"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export type DisplayStatus = InvoiceStatus | "past_due" | "partially_paid" | "credited";

export const DISPLAY_STATUS_LABELS: Record<DisplayStatus, string> = {
  draft: "Draft",
  open: "Open",
  past_due: "Past due",
  partially_paid: "Partially paid",
  paid: "Paid",
  credited: "Credited",
  void: "Void",
  uncollectible: "Uncollectible",
};

/**
 * The status an invoice shows. Stored: draft, open, paid, void, uncollectible. Derived and never stored: an
 * open invoice after its due date is past due (which comes first), and one with a payment on it is partially paid.
 * One that credit notes closed with nothing paid is credited: "Paid" would say money came in. The client's own credit,
 * money from an earlier invoice, does pay.
 */
export function displayStatus(
  invoice: { status: InvoiceStatus; dueOn: string | null; amountPaidCents: number; creditedCents?: number; clientCreditCents?: number },
  now: Date,
  timeZone: string,
): DisplayStatus {
  if (invoice.status === "paid" && invoice.amountPaidCents === 0 && !invoice.clientCreditCents && (invoice.creditedCents ?? 0) > 0) return "credited";
  if (invoice.status !== "open") return invoice.status;
  if (invoice.dueOn && isPastDue(invoice.dueOn, now, timeZone)) return "past_due";
  return invoice.amountPaidCents > 0 ? "partially_paid" : "open";
}
