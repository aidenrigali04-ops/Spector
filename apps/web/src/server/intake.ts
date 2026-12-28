import "server-only";
import { defaultHours, type BrandFontId, type WorkingHours } from "@spector/core";
import { BOOKING_DAYS, openSlots, type BookingDay, type FormAnswer, type Inquiry, type InquiryKind } from "@spector/core/intake";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import { keepAnswers, NO_MORE, type MoreAnswers } from "./intake-answers";
import { busyOccurrences, instantsOf } from "./calendar/series";
import { toConflictHit, type ConflictHit, type ConflictRow } from "./crm/conflicts";
import { asViewer, call, pgDetail, row, rows } from "./sql";

/*
 * The intake form (Phase 3, Slice 1). The public side has no account: it runs as the app's own connection, and the
 * database's intake functions (which refuse any member) find the firm by its published portal address. The staff
 * side reads an inquiry as the signed-in member, under the lead's walls.
 */

/** What the public form shows of a firm: its name and published brand. */
export interface IntakeForm {
  firm: string;
  color: string;
  font: BrandFontId;
  footer: string;
  privacy_url: string | null;
  /** The light logo as a data URL, or null. */
  logo: string | null;
}

const ADDRESS = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** True for something shaped like a portal address; anything else opens nothing. */
export function isPortalAddress(address: string): boolean {
  return address.length >= 3 && address.length <= 40 && ADDRESS.test(address);
}

async function asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

/** The form at a portal address, or null when no firm has published that address. */
export async function intakeForm(address: string): Promise<IntakeForm | null> {
  if (!isPortalAddress(address)) return null;
  return asServer((q) => call<IntakeForm | null>(q, "public.intake_form($1)", [address]));
}

/** The firm's own phone, for someone who has just written to it: while its public page is published, as anyone finds it there. */
export async function intakePhone(address: string): Promise<string | null> {
  if (!isPortalAddress(address)) return null;
  try {
    return await asServer(async (q) => {
      const found = await q.query<{ phone: string | null }>(
        `select f.phone from public.brand_kits k join public.firm_pages f on f.workspace_id = k.workspace_id
         where k.stage = 'published' and k.portal_address = $1 and f.published`,
        [address],
      );
      return found.rows[0]?.phone ?? null;
    });
  } catch (err) {
    // The form is whole without it.
    console.error("[spector] The firm's phone couldn't be read for its intake form", err);
    return null;
  }
}

export type SubmitResult = { ok: true } | { ok: false; error: "not_found" | "busy" | "invalid" | "unavailable" };

/**
 * Sends an inquiry, with the booking token the first send gets (null for a resend of the same form). The token is
 * for the server alone: the action keeps it in a cookie the page's scripts can't read.
 */
export async function submitInquiryForToken(address: string, inquiry: Inquiry, more: MoreAnswers = NO_MORE): Promise<(SubmitResult & { ok: false }) | { ok: true; token: string | null }> {
  if (!isPortalAddress(address)) return { ok: false, error: "not_found" };
  try {
    const token = await asServer(async (q) => {
      const made = await call<string | null>(q, "public.submit_intake($1, $2, $3, $4, $5, $6, $7, $8)", [
        address,
        inquiry.id,
        inquiry.kind,
        inquiry.name,
        inquiry.email,
        inquiry.phone,
        inquiry.summary,
        inquiry.otherParties,
      ]);
      // Null for the same form sent twice: what it answered is kept already.
      if (made) await keepAnswers(q, inquiry.id, more);
      return made;
    });
    return { ok: true, token };
  } catch (err) {
    return { ok: false, error: submitError(err) };
  }
}

function submitError(err: unknown): "not_found" | "busy" | "invalid" | "unavailable" {
  const hint = (err as { hint?: unknown } | null)?.hint;
  if (hint === "intake_not_found") return "not_found";
  if (hint === "intake_busy") return "busy";
  if (hint === "intake_invalid") return "invalid";
  console.error("[spector] An intake inquiry failed", err);
  return "unavailable";
}

/** Sends an inquiry. The result says only whether it was taken: never anything about the firm's clients. */
export async function submitInquiry(address: string, inquiry: Inquiry): Promise<SubmitResult> {
  const r = await submitInquiryForToken(address, inquiry);
  return r.ok ? { ok: true } : r;
}

// ───────────────────────────── booking (Slice 2) ─────────────────────────────

const TOKEN = /^[0-9a-f]{64}$/;

/** A booked consultation, as the inquirer and staff see it. */
export interface Booked {
  startsAt: string;
  endsAt: string;
  timeZone: string;
}

/** What the booking step shows: the open times, the length, the clock they're on, or the booking already made. */
export interface BookingOptions {
  minutes: number;
  timeZone: string;
  days: BookingDay[];
  booked: Booked | null;
}

interface Availability {
  minutes: number;
  hours: { time_zone: string | null; work_days: number[]; work_start: string; work_end: string } | null;
  busy: Parameters<typeof busyOccurrences>[0][];
  firm_zone: string;
  booked: { starts_at: string; ends_at: string; time_zone: string } | null;
}

/** The open times for a token, or null when the token opens nothing. */
export async function bookingOptions(address: string, token: string, now: Date = new Date()): Promise<BookingOptions | null> {
  if (!isPortalAddress(address) || !TOKEN.test(token)) return null;
  const from = now.toISOString();
  const to = new Date(now.getTime() + (BOOKING_DAYS + 1) * 86_400_000).toISOString();
  const a = await asServer((q) => call<Availability | null>(q, "public.intake_availability($1, $2, $3, $4)", [address, token, from, to]));
  if (!a) return null;
  const zone = a.hours?.time_zone ?? a.firm_zone;
  const hours: WorkingHours = a.hours
    ? { timeZone: zone, days: a.hours.work_days, start: a.hours.work_start.slice(0, 5), end: a.hours.work_end.slice(0, 5) }
    : defaultHours(zone);
  // Repeating events are expanded here: the database checks only the ones that don't repeat.
  const busy = a.busy.flatMap((b) => busyOccurrences(b, { from, to, timeZone: a.firm_zone }).map((o) => instantsOf(o, a.firm_zone)));
  const booked = a.booked ? { startsAt: new Date(a.booked.starts_at).toISOString(), endsAt: new Date(a.booked.ends_at).toISOString(), timeZone: a.booked.time_zone } : null;
  return { minutes: a.minutes, timeZone: zone, days: booked ? [] : openSlots({ now, hours, busy, minutes: a.minutes }), booked };
}

export type BookResult = { ok: true; booked: Booked } | { ok: false; error: "link" | "booked" | "taken" | "unavailable" };

/** Books a consultation at one of the open times. A time no longer open (taken a moment ago) is refused. */
export async function bookConsultation(address: string, token: string, startsAt: string): Promise<BookResult> {
  const options = await bookingOptions(address, token);
  if (!options) return { ok: false, error: "link" };
  if (options.booked) return { ok: false, error: "booked" };
  const at = new Date(startsAt);
  if (Number.isNaN(at.getTime()) || !options.days.some((d) => d.slots.includes(at.toISOString()))) return { ok: false, error: "taken" };
  try {
    const b = await asServer((q) =>
      call<{ starts_at: string; ends_at: string; time_zone: string }>(q, "public.book_consultation($1, $2, $3)", [address, token, at.toISOString()]),
    );
    return { ok: true, booked: { startsAt: new Date(b.starts_at).toISOString(), endsAt: new Date(b.ends_at).toISOString(), timeZone: b.time_zone } };
  } catch (err) {
    const hint = (err as { hint?: unknown } | null)?.hint;
    if (hint === "intake_link") return { ok: false, error: "link" };
    if (hint === "intake_booked") return { ok: false, error: "booked" };
    if (hint === "intake_slot") return { ok: false, error: "taken" };
    console.error("[spector] Booking a consultation failed", err);
    return { ok: false, error: "unavailable" };
  }
}

// ───────────────────────────── staff ─────────────────────────────

export type IntakeReview = "pending" | "clear" | "conflict";

/** An inquiry as staff see it on the lead's record. */
export interface InquiryView {
  id: string;
  /** The firm's own intake form, the lawyer's published page, or a form the firm sent to a client it had. */
  source: "form" | "profile" | "sent";
  kind: InquiryKind;
  /** The name exactly as the inquirer gave it (the lead's may carry a mark when the name was taken). */
  name: string;
  email: string | null;
  phone: string | null;
  summary: string;
  otherParties: string[];
  /** Who each of them is to the inquirer, by name, where they said. */
  partyRoles: Record<string, string>;
  /** The firm's form they answered, by its name then; null for Spector's own. */
  form: string | null;
  /** What they answered on it, each with the question as it was asked. */
  answers: FormAnswer[];
  possibleConflict: boolean;
  matchesClient: boolean;
  review: IntakeReview;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  /** Each name the inquiry gave, and what the reader's conflict search finds for it. */
  searches: { query: string; hits: ConflictHit[] }[];
  /** Matches the reader can't see (behind walls they aren't inside). */
  hidden: number;
  /** The consultation the inquirer booked, while it's on the calendar. */
  booked: Booked | null;
}

interface InquiryRow {
  id: string;
  source: "form" | "profile" | "sent";
  kind: InquiryKind;
  name: string;
  email: string | null;
  phone: string | null;
  summary: string;
  other_parties: string[];
  party_roles: Record<string, string>;
  form_name: string | null;
  answers: FormAnswer[];
  possible_conflict: boolean;
  matches_client: boolean;
  review: IntakeReview;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  hidden: number | null;
  booked_starts_at: string | null;
  booked_ends_at: string | null;
  booked_zone: string | null;
}

/**
 * The inquiries that made this lead, the latest first: none when it didn't come from the form (or the reader can't read
 * it), and more than one once leads from the same person are merged.
 */
export async function inquiriesForClient(clientId: string): Promise<InquiryView[]> {
  return asViewer(async (q) => {
    // `source` is read off the row as JSON, so a client's record still opens on a database without the column yet
    // (20261224011390): a merge is live before its migrations. The same for what they answered (20261228000320).
    const inquiries = await rows<InquiryRow>(
      q,
      `select i.id, coalesce(to_jsonb(i) ->> 'source', 'form') as source, i.kind, i.name, i.email, i.phone, i.summary, i.other_parties,
              coalesce(to_jsonb(i) -> 'party_roles', '{}') as party_roles, to_jsonb(i) ->> 'form_name' as form_name, coalesce(to_jsonb(i) -> 'answers', '[]') as answers, i.possible_conflict, i.matches_client,
              i.review, coalesce(nullif(p.display_name, ''), p.email) as reviewed_by, i.reviewed_at, i.created_at,
              public.intake_hidden_hits(i.id) as hidden,
              e.starts_at as booked_starts_at, e.ends_at as booked_ends_at, e.time_zone as booked_zone
       from public.intake_inquiries i left join public.profiles p on p.id = i.reviewed_by
       left join public.events e on e.id = i.event_id and e.deleted_at is null
       where i.client_id = $1
       order by i.created_at desc, i.id`,
      [clientId],
    );
    const views: InquiryView[] = [];
    for (const inq of inquiries) views.push(await viewOf(q, inq));
    return views;
  });
}

async function viewOf(q: Queryable, inq: InquiryRow): Promise<InquiryView> {
  const hits = await rows<ConflictRow & { query: string }>(q, "select * from public.intake_conflicts($1)", [inq.id]);
  const searches = [inq.name, ...inq.other_parties].map((query) => ({
    query,
    hits: hits.filter((h) => h.query === query).map(toConflictHit),
  }));
  return {
    id: inq.id,
    source: inq.source,
    kind: inq.kind,
    name: inq.name,
    email: inq.email,
    phone: inq.phone,
    summary: inq.summary,
    otherParties: inq.other_parties,
    partyRoles: inq.party_roles,
    form: inq.form_name,
    answers: inq.answers,
    possibleConflict: inq.possible_conflict,
    matchesClient: inq.matches_client,
    review: inq.review,
    reviewedBy: inq.reviewed_by,
    reviewedAt: inq.reviewed_at,
    createdAt: inq.created_at,
    searches,
    hidden: inq.hidden ?? 0,
    booked:
      inq.booked_starts_at && inq.booked_ends_at
        ? { startsAt: new Date(inq.booked_starts_at).toISOString(), endsAt: new Date(inq.booked_ends_at).toISOString(), timeZone: inq.booked_zone ?? "UTC" }
        : null,
  };
}

export type ReviewResult = { ok: true } | { ok: false; error: "hidden_hits" | "not_found" | "unavailable" };

/** Staff's answer to an inquiry's conflict check. */
export async function reviewInquiry(inquiryId: string, review: "clear" | "conflict"): Promise<ReviewResult> {
  try {
    const updated = await asViewer((q) =>
      rows<{ id: string }>(q, "update public.intake_inquiries set review = $2 where id = $1 returning id", [inquiryId, review]),
    );
    return updated.length > 0 ? { ok: true } : { ok: false, error: "not_found" };
  } catch (err) {
    unstable_rethrow(err);
    if (pgDetail(err) === "intake_hidden_hits") return { ok: false, error: "hidden_hits" };
    console.error("[spector] Reviewing an inquiry failed", err);
    return { ok: false, error: "unavailable" };
  }
}

// ───────────────────────────── consultation settings ─────────────────────────────

export const CONSULT_MINUTES = [15, 30, 45, 60] as const;
export type ConsultMinutes = (typeof CONSULT_MINUTES)[number];

/** Who takes consultations booked from the form, and for how long, as the firm sees it. */
export interface IntakeSettings {
  /** The member named; null means the owner takes them. */
  consultWith: string | null;
  /** Who takes them now (the named member, else the owner), by name. */
  takenBy: string | null;
  minutes: ConsultMinutes;
}

export async function intakeSettings(): Promise<IntakeSettings> {
  return asViewer(async (q, viewer) => {
    const r = await row<{ consult_with: string | null; attorney: string | null; minutes: number; taken_by: string | null }>(
      q,
      `select s.consult_with, a.attorney, a.minutes, coalesce(nullif(p.display_name, ''), p.email) as taken_by
       from private.intake_attorney($1) a
       left join public.intake_settings s on s.workspace_id = $1
       left join public.profiles p on p.id = a.attorney`,
      [viewer.firm.id],
    );
    return { consultWith: r?.consult_with ?? null, takenBy: r?.taken_by ?? null, minutes: (r?.minutes ?? 30) as ConsultMinutes };
  });
}

export type SaveSettingsResult = { ok: true } | { ok: false; error: "forbidden" | "not_member" | "unavailable" };

/** Saves who takes consultations and for how long. Owners and admins only (the database's rule). */
export async function saveIntakeSettings(consultWith: string | null, minutes: ConsultMinutes): Promise<SaveSettingsResult> {
  try {
    const saved = await asViewer((q, viewer) =>
      rows<{ ok: number }>(
        q,
        `insert into public.intake_settings (workspace_id, consult_with, consult_minutes) values ($1, $2, $3)
         on conflict (workspace_id) do update set consult_with = excluded.consult_with, consult_minutes = excluded.consult_minutes
         returning 1 as ok`,
        [viewer.firm.id, consultWith, minutes],
      ),
    );
    return saved.length > 0 ? { ok: true } : { ok: false, error: "forbidden" };
  } catch (err) {
    unstable_rethrow(err);
    const code = (err as { code?: unknown } | null)?.code;
    if (code === "42501") return { ok: false, error: "forbidden" };
    if (code === "23503") return { ok: false, error: "not_member" };
    console.error("[spector] Saving intake settings failed", err);
    return { ok: false, error: "unavailable" };
  }
}
