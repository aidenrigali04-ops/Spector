/*
 * The public intake form (Phase 3, Slice 1): what an inquirer sends, checked the same way in the browser and on the
 * server before the database checks it again. Limits match public.intake_inquiries.
 */

export type InquiryKind = "person" | "organization";
export type InquiryField = "kind" | "name" | "email" | "phone" | "summary" | "otherParties";

export interface Inquiry {
  /** Made when the form opens, so the same form sent twice is one inquiry. */
  id: string;
  kind: InquiryKind;
  name: string;
  email: string | null;
  phone: string | null;
  summary: string;
  /** Anyone else involved, one per line on the form. */
  otherParties: string[];
}

export const INQUIRY_NAME_MAX = 200;
export const INQUIRY_SUMMARY_MAX = 4000;
export const INQUIRY_PHONE_MAX = 40;
export const INQUIRY_PARTIES_MAX = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const chars = (s: string) => [...s].length;

/** The other people or businesses, one per line: blanks and repeats left out. */
export function splitParties(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim();
    const key = name.toLowerCase();
    if (chars(name) < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** What the form sent, checked. Each error is said as the form shows it, under its field. */
export function parseInquiry(raw: unknown): { ok: true; inquiry: Inquiry } | { ok: false; errors: Partial<Record<InquiryField, string>> } {
  if (!raw || typeof raw !== "object") return { ok: false, errors: {} };
  const r = raw as Record<string, unknown>;
  const errors: Partial<Record<InquiryField, string>> = {};

  const id = str(r.id);
  const kind = r.kind === "organization" ? "organization" : r.kind === "person" ? "person" : null;
  if (!kind) errors.kind = "Choose whether this is for you or a business";

  const name = str(r.name);
  if (!name) errors.name = kind === "organization" ? "Add the business's name" : "Add your name";
  else if (chars(name) > INQUIRY_NAME_MAX) errors.name = `Keep the name to ${INQUIRY_NAME_MAX} characters`;

  const email = str(r.email);
  const phone = str(r.phone);
  if (email && (!EMAIL.test(email) || email.length > 254)) errors.email = "Enter a full email address";
  if (phone && (chars(phone) > INQUIRY_PHONE_MAX || !/\d/.test(phone))) errors.phone = "Enter a phone number";
  if (!email && !phone) errors.email = "Add an email or a phone number so the firm can reach you";

  const summary = str(r.summary);
  if (!summary) errors.summary = "Tell the firm briefly what you need help with";
  else if (chars(summary) > INQUIRY_SUMMARY_MAX) errors.summary = `Keep this to ${INQUIRY_SUMMARY_MAX} characters`;

  const parties = splitParties(typeof r.otherParties === "string" ? r.otherParties : "");
  if (parties.length > INQUIRY_PARTIES_MAX) errors.otherParties = `List up to ${INQUIRY_PARTIES_MAX} people or businesses`;
  else if (parties.some((p) => chars(p) > INQUIRY_NAME_MAX)) errors.otherParties = `Keep each name to ${INQUIRY_NAME_MAX} characters`;

  if (Object.keys(errors).length > 0 || !kind) return { ok: false, errors };
  // A missing or broken id is the page's fault, not the inquirer's: refused without a field to point at.
  if (!UUID.test(id)) return { ok: false, errors: {} };
  return { ok: true, inquiry: { id: id.toLowerCase(), kind, name, email: email || null, phone: phone || null, summary, otherParties: parties } };
}
