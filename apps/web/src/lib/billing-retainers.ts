import { formatMoney, paymentMethodLabel, type PaymentMethod, type PaymentStatus } from "@spector/core";
import { formatDay } from "./billing";
import { paymentLabel, type InvoicePayment } from "./billing-pay";
import type { EmailRecipient } from "./billing-email";
import type { Letterhead } from "./billing-letterhead";

/*
 * What the retainer screens (M5, Slice 5c) read: the firm's requests, one request, and the page its client pays from.
 * A request is asked and paid, never a balance: what is left of the money is in the firm's trust account. Safe in the
 * browser.
 */

export type RetainerStatus = "open" | "paid" | "canceled";
/** What a list says of a request. */
export type RetainerState = "waiting" | "part_paid" | "late" | "processing" | "paid" | "canceled";

export const RETAINER_STATE_LABELS: Record<RetainerState, string> = {
  waiting: "Waiting",
  part_paid: "Partly paid",
  late: "Late",
  processing: "Processing",
  paid: "Paid",
  canceled: "Canceled",
};

export const RETAINER_STATE_TONES: Record<RetainerState, "neutral" | "blue" | "ok" | "warn" | "danger"> = {
  waiting: "blue",
  part_paid: "warn",
  late: "danger",
  processing: "warn",
  paid: "ok",
  canceled: "neutral",
};

interface Standing {
  status: RetainerStatus;
  amountCents: number;
  receivedCents: number;
  /** Bank transfers on their way. */
  processingCents: number;
  dueOn: string;
}

/** What can still be paid: asked, less what came in and what is on its way. Nothing on a canceled one. */
export const retainerLeftCents = (r: Pick<Standing, "status" | "amountCents" | "receivedCents" | "processingCents">): number =>
  r.status === "canceled" ? 0 : Math.max(0, r.amountCents - r.receivedCents - r.processingCents);

export function retainerState(r: Standing, today: string): RetainerState {
  if (r.status !== "open") return r.status;
  // All of it is on its way: nothing is late, and there is nothing to chase.
  if (retainerLeftCents(r) === 0) return "processing";
  if (r.dueOn < today) return "late";
  return r.receivedCents > 0 ? "part_paid" : "waiting";
}

export interface RetainerRow extends Standing {
  id: string;
  state: RetainerState;
  askedOn: string;
  clientId: string;
  clientName: string;
  matterId: string;
  matterName: string;
}

export type RetainerEventType =
  | "asked"
  | "sent"
  | "viewed"
  | "payment_recorded"
  | "payment_processing"
  | "payment_succeeded"
  | "payment_failed"
  | "receipt_sent"
  | "email_failed"
  | "canceled";

export interface RetainerEvent {
  type: RetainerEventType;
  actorName: string | null;
  at: string;
  details: Record<string, unknown>;
}

export interface RetainerDetail extends RetainerRow {
  matterNumber: string | null;
  firmName: string;
  letterhead: Letterhead | null;
  /** The firm's words to the client. */
  note: string | null;
  recipients: EmailRecipient[];
  payments: InvoicePayment[];
  events: RetainerEvent[];
  /** An email about it is queued and hasn't gone yet. */
  emailWaiting: boolean;
  timeZone: string;
}

/** What asking on a matter starts from. */
export interface RetainerSetup {
  matterId: string;
  matterName: string;
  firmName: string;
  letterhead: Letterhead | null;
  /** The people a bill on this matter goes to. */
  contacts: EmailRecipient[];
  today: string;
  emailOn: boolean;
}

/** The page a request's client pays from. */
export interface RetainerPayView {
  status: "open" | "paid";
  firmName: string;
  clientName: string;
  matterName: string;
  matterNumber: string | null;
  askedOn: string;
  dueOn: string;
  pastDue: boolean;
  note: string | null;
  /** How to pay into the firm's trust account by check or wire: its own setting, never the invoices' instructions. */
  paymentInstructions: string | null;
  amountCents: number;
  receivedCents: number;
  leftCents: number;
  timeZone: string;
  paidAt: string | null;
  payments: { method: PaymentMethod; status: PaymentStatus; amountCents: number; receivedOn: string; cardLast4: string | null; settlesOn: string | null }[];
}

/** A link to a canceled request: it says so and nothing more. */
export interface RetainerPayCanceled {
  status: "canceled";
  firmName: string;
}

/** The addresses typed into one field, each once; `bad` is the first that isn't one. Names are kept from `known`. */
export function readRecipients(text: string, known: readonly EmailRecipient[]): { to: EmailRecipient[]; bad: string | null } {
  const to: EmailRecipient[] = [];
  for (const part of text.split(/[,;\s]+/)) {
    if (!part) continue;
    if (!/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(part)) return { to, bad: part };
    const key = part.toLowerCase();
    if (to.some((t) => t.email.toLowerCase() === key)) continue;
    to.push(known.find((k) => k.email.toLowerCase() === key) ?? { name: "", email: part });
  }
  return { to, bad: null };
}

/** One line of a request's timeline. */
export function retainerEventText(event: RetainerEvent): string {
  const who = event.actorName ?? "Someone";
  const cents = typeof event.details.amount_cents === "number" ? event.details.amount_cents : null;
  const amount = cents === null ? "a payment" : formatMoney(cents);
  const emails = Array.isArray(event.details.to) ? event.details.to.filter((e): e is string => typeof e === "string") : [];
  const to = emails.length ? ` to ${emails.join(", ")}` : "";
  const text = (key: string) => (typeof event.details[key] === "string" ? (event.details[key] as string) : null);
  const by = () => {
    const method = text("method") as PaymentMethod | null;
    return method ? ` by ${paymentLabel({ method, reference: text("reference"), cardLast4: text("card_last4") }, paymentMethodLabel).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : "";
  };
  switch (event.type) {
    case "asked":
      return `${who} asked for ${cents === null ? "a retainer" : amount}`;
    case "sent":
      return `${event.actorName ?? "Spector"} sent it by email${to}`;
    case "viewed":
      return "The client opened the payment page";
    case "payment_recorded":
      return `${who} recorded ${amount}${by()}, into trust`;
    case "payment_processing": {
      const settles = text("settles_on");
      return `A bank transfer of ${amount} started${settles ? `. It arrives by ${formatDay(settles)}` : ""}`;
    }
    case "payment_succeeded":
      return `The client paid ${amount}${by()}, into trust`;
    case "payment_failed": {
      const message = text("message");
      return `A payment of ${amount}${by()} failed${message ? `: ${message}` : ""}`;
    }
    case "receipt_sent":
      return `A receipt for ${amount} was sent${to}`;
    case "email_failed":
      return `${text("kind") === "retainer_receipt" ? "The receipt" : "The email"} could not be sent${to}`;
    case "canceled":
      return `${who} canceled it`;
  }
}
