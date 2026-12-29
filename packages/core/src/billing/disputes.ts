/*
 * Disputes (M5, Slice 4d): a client's bank takes a card payment back and asks the firm to answer. Browser-safe: the
 * simulated processor lives on the server, and `private.dispute_*` in the database keeps the same rules.
 */
import { formatMoney } from "./money";

/** The last four of the test card whose payments are disputed as soon as they succeed. */
export const DISPUTED_LAST4 = "0259";

/** What the processor charges the firm for each dispute, won or lost. Always from operating. */
export const DISPUTE_FEE_CENTS = 1500;

/** Text that makes a simulated bank decide against the firm, as Stripe's test value does. */
export const LOSING_EVIDENCE = "losing_evidence";
export const disputeLoses = (answer: string | null | undefined) => (answer ?? "").toLowerCase().includes(LOSING_EVIDENCE);

export const DISPUTE_REASONS = ["fraudulent", "unrecognized", "duplicate", "product_not_received", "credit_not_processed", "general"] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
/** Why the client's bank says the payment was disputed. */
export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  fraudulent: "The cardholder says they didn't make this payment",
  unrecognized: "The cardholder doesn't recognize this payment",
  duplicate: "The cardholder says they were charged twice",
  product_not_received: "The cardholder says they didn't get the services",
  credit_not_processed: "The cardholder says they were owed a refund",
  general: "The bank gave no reason",
};
/** What helps an answer to each. */
export const DISPUTE_REASON_HELP: Record<DisputeReason, string> = {
  fraudulent: "Show that the client was sent the invoice and paid it: when it went, how it was paid, and any message where they mention it.",
  unrecognized: "Show that the client was sent the invoice and paid it: when it went, how it was paid, and any message where they mention it.",
  duplicate: "Show that each payment was for a different invoice.",
  product_not_received: "Show that the services were agreed and given: the signed fee agreement and the dates of the work.",
  credit_not_processed: "Show that no refund was owed, or the refund you sent.",
  general: "Show that the client agreed to the fee and was sent the invoice.",
};

export const DISPUTE_STATUSES = ["needs_response", "under_review", "won", "lost"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const DISPUTE_STATUS_LABELS: Record<DisputeStatus, string> = {
  needs_response: "Needs a response",
  under_review: "With the bank",
  won: "Won",
  lost: "Lost",
};
export const disputeIsOpen = (s: DisputeStatus) => s === "needs_response" || s === "under_review";

export const DISPUTE_ANSWER_MAX = 5000;
export const DISPUTE_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export const DISPUTE_FILES_MAX = 5;
/** What can be sent, all files together: Stripe takes 4.5 MB, and the host a request of about as much, answer included. */
export const DISPUTE_FILES_BYTES = 4_000_000;
export const DISPUTE_FILES_TOO_BIG = "Files can be up to 4 MB in all.";

/** Why a file can't go to the bank with the ones already picked, or null. */
export function checkDisputeFile(file: { type: string; size: number }, others: readonly { size: number }[]): string | null {
  if (!(DISPUTE_FILE_TYPES as readonly string[]).includes(file.type)) return "The bank takes a PDF, JPEG or PNG.";
  if (file.size < 1) return "That file is empty.";
  if (others.length >= DISPUTE_FILES_MAX) return `The bank takes up to ${DISPUTE_FILES_MAX} files.`;
  if (others.reduce((sum, f) => sum + f.size, file.size) > DISPUTE_FILES_BYTES) return DISPUTE_FILES_TOO_BIG;
  return null;
}

export interface DisputeFacts {
  firmName: string;
  number: string;
  totalCents: number;
  issuedOn: string;
  sentOn?: string | null;
  paidCents: number;
  paidOn: string;
  last4: string | null;
}

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));

/**
 * The answer a person starts from: dates and amounts only. What the work was stays out, because a bank reads this and
 * the client's confidences aren't the firm's to give away. Nor does it say the client opened the invoice: Spector records
 * that the page was opened, by whoever had the link, someone at the firm included.
 */
export function disputeAnswer(f: DisputeFacts): string {
  return [
    `${f.firmName} issued invoice ${f.number} for ${formatMoney(f.totalCents)} on ${day(f.issuedOn)} for legal services.`,
    f.sentOn ? `It was emailed to the client on ${day(f.sentOn)}.` : null,
    `The client paid ${formatMoney(f.paidCents)} on ${day(f.paidOn)} on the invoice's payment page${f.last4 ? `, with the card ending ${f.last4}` : ""}.`,
  ]
    .filter(Boolean)
    .join("\n");
}
