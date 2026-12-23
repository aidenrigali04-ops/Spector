import type { Channel, CounselNoteKind, Instruction, Negotiation, NegotiationDecision, OfferEvent, OfferKind } from "@spector/db";
import { money } from "@spector/core/agreements";
import type { BadgeTone } from "../ui";

/** The words and tones the negotiation timeline uses, the same everywhere. */
export const OFFER_KIND: Record<OfferKind, string> = {
  offer: "Offer",
  counteroffer: "Counteroffer",
  expiry_amended: "Expiry amended",
  withdrawn: "Withdrawn",
};

export const DECISION: Record<NegotiationDecision, { label: string; tone: BadgeTone }> = {
  empty: { label: "No offers yet", tone: "neutral" },
  awaiting_instruction: { label: "Waiting for the client's instruction", tone: "warn" },
  instructed: { label: "Client instructed", tone: "ok" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export const INSTRUCTION: Record<Instruction, string> = {
  accept: "Accept",
  reject: "Reject",
  counter: "Counter",
  hold: "Hold",
  other: "Other",
};

export const CHANNEL: Record<Channel, string> = {
  meeting: "In a meeting",
  phone: "By phone",
  video: "By video call",
  email: "By email",
  letter: "By letter",
  message: "By message",
  other: "Another way",
};

export const NOTE_KIND: Record<CounselNoteKind, string> = { assessment: "Assessment", advice: "Advice to the client" };

/** "$250,000.00", or an em dash for none. */
export function amount(cents: number | null, currency = "USD"): string {
  return cents === null ? "—" : money(cents, currency);
}

/**
 * Reads a typed amount ("250000", "$250,000.50") as whole cents. Empty is null; anything else unreadable, negative
 * or with more than two decimals is false.
 */
export function parseAmount(input: string): number | null | false {
  const t = input.trim().replace(/^\$/, "").replaceAll(",", "");
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return false;
  const [whole, frac = ""] = t.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : false;
}

/** A datetime-local value (the browser's own zone) as an ISO instant, or null when empty or unreadable. */
export function localToIso(value: string): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Now, as a datetime-local value in the browser's zone. */
export function nowLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** The terms an entry carries, in one line. */
export function termsLine(e: Pick<OfferEvent, "amountCents" | "currency" | "paymentTerms" | "conditions" | "otherTerms">): string {
  return [e.amountCents === null ? null : amount(e.amountCents, e.currency), e.paymentTerms, e.conditions, e.otherTerms].filter(Boolean).join(" · ");
}

const cell = (v: string | number | null): string => {
  const s = v === null ? "" : String(v);
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/**
 * The negotiation's timeline and the client's instructions as CSV, for anyone who can open the matter. It is built
 * from the timeline and the instructions only: counsel's assessment and advice are never in it, whoever exports.
 */
export function timelineCsv(n: Pick<Negotiation, "events" | "instructions">): string {
  const rows: (string | number | null)[][] = [
    ["Entry", "Revision", "Kind", "Made by or said by", "Amount", "Payment terms", "Conditions or details", "Other terms", "Expires", "Source or how", "When given", "Corrects revision", "Logged by", "Logged at"],
  ];
  for (const e of n.events) {
    rows.push([
      "Timeline",
      e.revision,
      OFFER_KIND[e.kind],
      e.madeBy === "ours" ? "Our side" : "Other side",
      e.amountCents === null ? null : amount(e.amountCents, e.currency),
      e.paymentTerms,
      e.conditions,
      e.otherTerms,
      e.expiresAt,
      e.source,
      null,
      e.correctsRevision,
      e.loggedByName,
      e.loggedAt,
    ]);
  }
  for (const c of n.instructions) {
    rows.push([
      "Client instruction",
      c.answersRevision,
      INSTRUCTION[c.instruction],
      c.speaker,
      c.counterCents === null ? null : amount(c.counterCents),
      null,
      c.detail,
      null,
      null,
      CHANNEL[c.channel],
      c.givenAt,
      null,
      c.recordedByName,
      c.recordedAt,
    ]);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
