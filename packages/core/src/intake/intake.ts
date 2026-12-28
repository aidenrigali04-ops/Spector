import { addDays } from "../calendar/week";
import { suggestSlots, type WorkingHours } from "../calendar/people";
import { zonedParts } from "../crm/time";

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

/** What it's about and who else is involved: what every form asks. */
function parseCase(r: Record<string, unknown>, errors: Partial<Record<InquiryField, string>>): { summary: string; parties: string[] } {
  const summary = str(r.summary);
  if (!summary) errors.summary = "Tell the firm briefly what you need help with";
  else if (chars(summary) > INQUIRY_SUMMARY_MAX) errors.summary = `Keep this to ${INQUIRY_SUMMARY_MAX} characters`;

  const parties = splitParties(typeof r.otherParties === "string" ? r.otherParties : "");
  if (parties.length > INQUIRY_PARTIES_MAX) errors.otherParties = `List up to ${INQUIRY_PARTIES_MAX} people or businesses`;
  else if (parties.some((p) => chars(p) > INQUIRY_NAME_MAX)) errors.otherParties = `Keep each name to ${INQUIRY_NAME_MAX} characters`;
  return { summary, parties };
}

/** What a client answers on a form the firm sent them, which knows who they are. */
export type Answer = Pick<Inquiry, "id" | "summary" | "otherParties">;

/** A client's answer, checked as an inquiry is. */
export function parseAnswer(raw: unknown): { ok: true; answer: Answer } | { ok: false; errors: Partial<Record<InquiryField, string>> } {
  if (!raw || typeof raw !== "object") return { ok: false, errors: {} };
  const r = raw as Record<string, unknown>;
  const errors: Partial<Record<InquiryField, string>> = {};
  const { summary, parties } = parseCase(r, errors);
  const id = str(r.id);
  if (Object.keys(errors).length > 0 || !UUID.test(id)) return { ok: false, errors };
  return { ok: true, answer: { id: id.toLowerCase(), summary, otherParties: parties } };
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

  const { summary, parties } = parseCase(r, errors);

  if (Object.keys(errors).length > 0 || !kind) return { ok: false, errors };
  // A missing or broken id is the page's fault, not the inquirer's: refused without a field to point at.
  if (!UUID.test(id)) return { ok: false, errors: {} };
  return { ok: true, inquiry: { id: id.toLowerCase(), kind, name, email: email || null, phone: phone || null, summary, otherParties: parties } };
}

// ───────────────────────────── booking (Slice 2) ─────────────────────────────

/** A consultation is booked at least this long ahead, and at most this far (book_consultation checks the same). */
export const BOOKING_NOTICE_MS = 4 * 3_600_000;
export const BOOKING_HORIZON_DAYS = 30;
/** How many days of open times the form offers. */
export const BOOKING_DAYS = 14;

export interface BookingDay {
  /** The day on the attorney's clock, YYYY-MM-DD. */
  day: string;
  /** Each open start, ISO. */
  slots: string[];
}

/**
 * The open starts on each of the next `days` days (on the attorney's clock): inside their hours, free of everything
 * they're busy with, at least the notice ahead. Days with nothing open are left out.
 */
export function openSlots(input: {
  now: Date;
  hours: WorkingHours;
  busy: { from: string; to: string }[];
  minutes: number;
  days?: number;
}): BookingDay[] {
  const { now, hours, busy, minutes, days = BOOKING_DAYS } = input;
  if (hours.days.length === 0) return [];
  const after = new Date(now.getTime() + BOOKING_NOTICE_MS).toISOString();
  const horizon = now.getTime() + BOOKING_HORIZON_DAYS * 86_400_000;
  const first = zonedParts(now, hours.timeZone).date;
  const out: BookingDay[] = [];
  for (let i = 0; i < Math.min(days, BOOKING_HORIZON_DAYS); i++) {
    const day = addDays(first, i);
    const slots = suggestSlots({ day, timeZone: hours.timeZone, length: minutes, people: [{ busy, hours }], after, count: 96 })
      .map((s) => s.startsAt)
      .filter((s) => Date.parse(s) <= horizon);
    if (slots.length > 0) out.push({ day, slots });
  }
  return out;
}
