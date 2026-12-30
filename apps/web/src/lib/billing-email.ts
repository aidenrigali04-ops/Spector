import { formatMoney } from "@spector/core";
import { formatDay } from "./billing";
import type { Letterhead } from "./billing-letterhead";

/*
 * The words of billing's emails (M5, slice 3b): an invoice, a reminder, a receipt, a credit note, a refund. Browser-safe, so the Send dialog
 * shows exactly what will go. The pay link and the PDF are added by the server when it sends. Nothing here names
 * bank details: how to pay by wire is never put in an email.
 */

export type BillingEmailKind = "invoice" | "reminder" | "receipt" | "credit_note" | "refund";

export interface EmailRecipient {
  name: string;
  email: string;
}

/** The firm's color and contact lines, from its published brand, and where its logo is in the email (a `cid:` address). */
export type EmailLetterhead = Pick<Letterhead, "color" | "contact"> & { picture?: { src: string; width?: number; height: number } };

export interface BillingEmailFacts {
  kind: BillingEmailKind;
  firmName: string;
  letterhead?: EmailLetterhead | null;
  number: string;
  matterName: string;
  totalCents: number;
  amountDueCents: number;
  /** Nothing is owed on a void invoice, whatever its amounts say. A refund's email can still be on its way out. */
  invoiceVoid?: boolean;
  /** What credit notes have taken off the invoice. */
  creditedCents?: number;
  /** What the client's own credit has paid of it. */
  clientCreditCents?: number;
  dueOn: string | null;
  /** The voided invoice this one replaces. */
  replacesNumber?: string | null;
  to: EmailRecipient[];
  /** Where the client views and pays the invoice; null when there is nothing to pay or no link can be made. */
  payUrl: string | null;
  /** The sender's own words, above the rest. */
  note?: string | null;
  /** Reminders: days from the due date (negative is before it). */
  reminderOffset?: number | null;
  /** Receipts: what was received, the day it was, and how ("Card ending 4242"). */
  amountCents?: number | null;
  paidOn?: string | null;
  paidBy?: string | null;
  /** Credit notes (their amount is `amountCents`): the number, and the firm's note to the client. */
  creditNumber?: string | null;
  creditNote?: string | null;
  /** Credit notes: how much of it the firm keeps for the client's next invoice, with any credit of theirs given back. */
  keptCents?: number;
  /** Refunds (their amount is `amountCents`): where it goes ("Card ending 4242"), and the day a bank transfer arrives. */
  refundTo?: string | null;
  refundArrivesOn?: string | null;
  /** Credit notes and refunds: a bank transfer on its way, which already covers its part of what is due. */
  processingCents?: number;
  /** Whether the PDF goes with it: the invoice's, or the credit note's own. */
  pdfAttached: boolean;
}

export interface BillingEmail {
  subject: string;
  text: string;
  html: string;
}

/** The reminder steps a firm can choose, as days from the due date. */
export const REMINDER_STEPS: readonly { offset: number; label: string }[] = [
  { offset: -7, label: "7 days before it is due" },
  { offset: -3, label: "3 days before it is due" },
  { offset: 0, label: "On the due date" },
  { offset: 7, label: "7 days past due" },
  { offset: 14, label: "14 days past due" },
  { offset: 30, label: "30 days past due" },
];

/** "3 days before the due date", "on the due date", "7 days after the due date". */
export function reminderStepText(offset: number): string {
  if (offset === 0) return "on the due date";
  const days = Math.abs(offset) === 1 ? "1 day" : `${Math.abs(offset)} days`;
  return offset < 0 ? `${days} before the due date` : `${days} after the due date`;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A header is one line: a name or number with a line break in it can't add another. */
const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ").trim();

function greeting(to: EmailRecipient[]): string {
  const named = to.length === 1 && to[0]!.name.trim() ? oneLine(to[0]!.name) : null;
  return named ? `Hello ${named},` : "Hello,";
}

/** The subject, the plain text and the HTML of one of billing's emails. */
export function billingEmail(f: BillingEmailFacts): BillingEmail {
  const firm = oneLine(f.firmName);
  const number = oneLine(f.number);
  const due = f.dueOn ? formatDay(f.dueOn) : null;
  const owed = formatMoney(f.amountDueCents);
  let subject: string;
  let lead: string;
  const facts: [string, string][] = [];
  if (f.kind === "receipt") {
    const paid = formatMoney(f.amountCents ?? 0);
    subject = `Receipt from ${firm}: ${paid} received on invoice ${number}`;
    lead = `${firm} received your payment of ${paid} on invoice ${number}. Thank you.`;
    facts.push(["Payment received", paid]);
    if (f.paidOn) facts.push(["Received on", formatDay(f.paidOn)]);
    if (f.paidBy) facts.push(["Paid by", oneLine(f.paidBy)]);
    facts.push(["Invoice", number], ["Balance remaining", owed]);
  } else if (f.kind === "credit_note") {
    const credit = formatMoney(f.amountCents ?? 0);
    const creditNumber = oneLine(f.creditNumber ?? "");
    const left = f.amountDueCents - (f.processingCents ?? 0);
    subject = `Credit note from ${firm}: ${credit} off invoice ${number}`;
    lead = `${firm} has issued credit note ${creditNumber} for ${credit} on invoice ${number}, for ${oneLine(f.matterName)}.${left > 0 ? "" : " Nothing more is due on this invoice."}${f.keptCents ? ` ${formatMoney(f.keptCents)} of it is kept as your credit, toward a later invoice.` : ""}`;
    if (f.creditNote?.trim()) lead += `\n\n${f.creditNote.trim()}`;
    facts.push(["Credit note", creditNumber], ["Credit", credit], ["Invoice", number]);
    if (f.keptCents) facts.push(["Kept as your credit", formatMoney(f.keptCents)]);
    if (f.processingCents) facts.push(["Bank transfer on its way", formatMoney(f.processingCents)]);
    facts.push(["Amount now due", formatMoney(left)]);
    if (due && left > 0) facts.push(["Due", due]);
  } else if (f.kind === "refund") {
    const refund = formatMoney(f.amountCents ?? 0);
    const left = f.amountDueCents - (f.processingCents ?? 0);
    const refundTo = f.refundTo ? oneLine(f.refundTo) : null;
    subject = `Refund from ${firm}: ${refund} on invoice ${number}`;
    lead = `${firm} has issued you a refund of ${refund} on invoice ${number}, for ${oneLine(f.matterName)}. ${f.refundArrivesOn ? `It should reach your bank by ${formatDay(f.refundArrivesOn)}.` : "Your bank may take a few days to show it."}`;
    facts.push(["Refund", refund]);
    if (refundTo) facts.push(["Refunded to", refundTo]);
    facts.push(["Invoice", number]);
    if (f.creditNumber) facts.push(["Credit note", oneLine(f.creditNumber)]);
    if (f.processingCents) facts.push(["Bank transfer on its way", formatMoney(f.processingCents)]);
    if (!f.invoiceVoid) {
      facts.push(["Amount now due", formatMoney(left)]);
      if (due && left > 0) facts.push(["Due", due]);
    }
  } else {
    if (f.kind === "invoice") {
      const covered = f.amountDueCents <= 0 && (f.clientCreditCents ?? 0) > 0;
      subject = covered ? `Invoice ${number} from ${firm}: paid by your credit` : `Invoice ${number} from ${firm}: ${owed} due${due ? ` ${due}` : ""}`;
      lead = `${firm} has sent you invoice ${number} for ${oneLine(f.matterName)}.${f.replacesNumber ? ` It replaces invoice ${oneLine(f.replacesNumber)}, which is void.` : ""}${covered ? " Your credit with the firm paid it, so nothing is due." : ""}`;
    } else if ((f.reminderOffset ?? 0) < 0) {
      subject = `Reminder: invoice ${number} from ${firm} is due${due ? ` ${due}` : " soon"}`;
      lead = `This is a reminder that invoice ${number} from ${firm} is due${due ? ` on ${due}` : " soon"}.`;
    } else if ((f.reminderOffset ?? 0) === 0) {
      subject = `Reminder: invoice ${number} from ${firm} is due today`;
      lead = `This is a reminder that invoice ${number} from ${firm} is due today.`;
    } else {
      subject = `Past due: invoice ${number} from ${firm}${due ? ` was due ${due}` : ""}`;
      const late = f.reminderOffset === 1 ? "1 day" : `${f.reminderOffset} days`;
      lead = `Our records show that invoice ${number} from ${firm}${due ? `, due on ${due},` : ""} is ${late} past due and has not been paid in full. If you have already sent payment, thank you, and please disregard this message.`;
    }
    facts.push(["Invoice", number], ["Amount due", owed]);
    if (f.amountDueCents !== f.totalCents) facts.push(["Invoice total", formatMoney(f.totalCents)]);
    if (f.creditedCents) facts.push(["Credited", formatMoney(f.creditedCents)]);
    if (f.clientCreditCents) facts.push(["Paid by your credit", formatMoney(f.clientCreditCents)]);
    if (due && f.amountDueCents > 0) facts.push(["Due", due]);
  }
  const note = f.note?.trim() || null;
  const attached = f.pdfAttached ? `The ${f.kind === "credit_note" ? "credit note" : "invoice"} is attached as a PDF.` : null;
  const close = "If you have a question about this invoice, reply to this email.";
  const pay = f.payUrl && f.amountDueCents - (f.kind === "credit_note" || f.kind === "refund" ? (f.processingCents ?? 0) : 0) > 0 ? f.payUrl : null;

  return compose({ to: f.to, note, lead, facts, pay: pay ? { url: pay, words: "View and pay online:", button: "View and pay invoice" } : null, attached, close, firm, letterhead: f.letterhead, subject });
}

/** What a mail app surely takes from a link. A longer email is copied, to be pasted. */
export const MAIL_LINK_MAX = 1900;

/** A link that opens an email in the sender's own mail app, to everyone it's for. Without its text, only who it's to and its subject. */
export function mailLink({ subject, text }: { subject: string; text?: string }, to: readonly EmailRecipient[], cc: readonly EmailRecipient[] = []): string {
  const list = (all: readonly EmailRecipient[]) => all.map((r) => encodeURIComponent(r.email).replace(/%40/g, "@")).join(",");
  const parts = [cc.length ? `cc=${list(cc)}` : null, `subject=${encodeURIComponent(subject)}`, text === undefined ? null : `body=${encodeURIComponent(text.replace(/\r?\n/g, "\r\n"))}`];
  return `mailto:${list(to)}?${parts.filter(Boolean).join("&")}`;
}

interface Parts {
  subject: string;
  to: EmailRecipient[];
  note: string | null;
  lead: string;
  facts: [string, string][];
  pay: { url: string; words: string; button: string } | null;
  attached: string | null;
  close: string;
  firm: string;
  letterhead?: EmailLetterhead | null;
}

/** The firm's logo, or its name in its color, over the email. */
function letterheadHtml({ color, picture }: EmailLetterhead, firm: string): string {
  const size = picture ? `${picture.width ? ` width="${picture.width}"` : ""} height="${picture.height}"` : "";
  return picture
    ? `<p style="margin:0 0 24px"><img src="${escape(picture.src)}" alt="${escape(firm)}"${size} style="display:block;border:0"></p>`
    : `<p style="margin:0 0 24px;font-size:18px;font-weight:bold;color:${color}">${escape(firm)}</p>`;
}

/** The same email as plain text and as HTML. */
function compose({ subject, to, note, lead, facts, pay, attached, close, firm, letterhead }: Parts): BillingEmail {
  const signed = [firm, letterhead?.contact].filter(Boolean).join("\n");
  const text = [
    greeting(to),
    note,
    lead,
    facts.map(([k, v]) => `${k}: ${v}`).join("\n"),
    pay ? `${pay.words}\n${pay.url}` : null,
    attached,
    close,
    signed,
  ]
    .filter((part): part is string => Boolean(part))
    .join("\n\n");

  const p = (inner: string) => `<p style="margin:0 0 16px">${inner}</p>`;
  const html = [
    `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">`,
    letterhead ? letterheadHtml(letterhead, firm) : "",
    p(escape(greeting(to))),
    note ? p(escape(note).replace(/\n/g, "<br>")) : "",
    p(escape(lead).replace(/\n/g, "<br>")),
    `<table role="presentation" style="border-collapse:collapse;margin:0 0 16px">${facts
      .map(([k, v]) => `<tr><td style="padding:2px 16px 2px 0;color:#555">${escape(k)}</td><td style="padding:2px 0;font-weight:bold">${escape(v)}</td></tr>`)
      .join("")}</table>`,
    pay ? p(`<a href="${escape(pay.url)}" style="display:inline-block;background:${letterhead?.color ?? "#1f4fd8"};color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px">${escape(pay.button)}</a>`) : "",
    attached ? p(escape(attached)) : "",
    p(escape(close)),
    p(escape(signed).replace(/\n/g, "<br>")),
    `</div>`,
  ].join("");
  return { subject, text, html };
}

/** A request for a retainer, and the receipt for a payment on one. */
export type RetainerEmailKind = "retainer" | "retainer_receipt";

export interface RetainerEmailFacts {
  kind: RetainerEmailKind;
  firmName: string;
  letterhead?: EmailLetterhead | null;
  matterName: string;
  /** What was asked for, and what is left of it to pay. */
  amountCents: number;
  leftCents: number;
  dueOn: string;
  to: EmailRecipient[];
  /** Where the client pays; null once there is nothing left to pay. */
  payUrl: string | null;
  /** The firm's words to the client. */
  note?: string | null;
  /** Receipts: what was received, the day it was, and how. */
  paidCents?: number | null;
  paidOn?: string | null;
  paidBy?: string | null;
}

const HELD = "It is held in trust for you until it is earned.";

/** The subject, the plain text and the HTML of an email about a retainer request. */
export function retainerEmail(f: RetainerEmailFacts): BillingEmail {
  const firm = oneLine(f.firmName);
  const matter = oneLine(f.matterName);
  const asked = formatMoney(f.amountCents);
  const left: [string, string][] = f.leftCents > 0 && f.leftCents !== f.amountCents ? [["Left to pay", formatMoney(f.leftCents)]] : [];
  const pay = f.payUrl && f.leftCents > 0 ? { url: f.payUrl, words: "Pay online:", button: "Pay retainer" } : null;
  if (f.kind === "retainer_receipt") {
    const paid = formatMoney(f.paidCents ?? 0);
    return compose({
      subject: `Receipt from ${firm}: ${paid} received for your retainer`,
      to: f.to,
      note: null,
      lead: `${firm} received your payment of ${paid} toward the retainer for ${matter}. ${HELD} Thank you.`,
      facts: [["Payment received", paid], ...(f.paidOn ? [["Received on", formatDay(f.paidOn)] as [string, string]] : []), ...(f.paidBy ? [["Paid by", oneLine(f.paidBy)] as [string, string]] : []), ["Retainer", asked], ...left],
      pay,
      attached: null,
      close: "If you have a question about this payment, reply to this email.",
      firm,
      letterhead: f.letterhead,
    });
  }
  return compose({
    subject: `Retainer request from ${firm}: ${formatMoney(f.leftCents)} for ${matter}`,
    to: f.to,
    note: f.note?.trim() || null,
    lead: `${firm} is asking for a retainer of ${asked} for ${matter}. ${HELD}`,
    facts: [["Retainer", asked], ...left, ["Please pay by", formatDay(f.dueOn)]],
    pay,
    attached: null,
    close: "If you have a question about this request, reply to this email.",
    firm,
    letterhead: f.letterhead,
  });
}
