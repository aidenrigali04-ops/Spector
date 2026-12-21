import "server-only";
import type { BrandFontId } from "@spector/core";
import type { Inquiry, InquiryKind } from "@spector/core/intake";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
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

export type SubmitResult = { ok: true } | { ok: false; error: "not_found" | "busy" | "invalid" | "unavailable" };

/** Sends an inquiry. The result says only whether it was taken: never anything about the firm's clients. */
export async function submitInquiry(address: string, inquiry: Inquiry): Promise<SubmitResult> {
  if (!isPortalAddress(address)) return { ok: false, error: "not_found" };
  try {
    await asServer((q) =>
      q.query("select public.submit_intake($1, $2, $3, $4, $5, $6, $7, $8)", [
        address,
        inquiry.id,
        inquiry.kind,
        inquiry.name,
        inquiry.email,
        inquiry.phone,
        inquiry.summary,
        inquiry.otherParties,
      ]),
    );
    return { ok: true };
  } catch (err) {
    const hint = (err as { hint?: unknown } | null)?.hint;
    if (hint === "intake_not_found") return { ok: false, error: "not_found" };
    if (hint === "intake_busy") return { ok: false, error: "busy" };
    if (hint === "intake_invalid") return { ok: false, error: "invalid" };
    console.error("[spector] An intake inquiry failed", err);
    return { ok: false, error: "unavailable" };
  }
}

// ───────────────────────────── staff ─────────────────────────────

export type IntakeReview = "pending" | "clear" | "conflict";

/** An inquiry as staff see it on the lead's record. */
export interface InquiryView {
  id: string;
  kind: InquiryKind;
  /** The name exactly as the inquirer gave it (the lead's may carry a mark when the name was taken). */
  name: string;
  email: string | null;
  phone: string | null;
  summary: string;
  otherParties: string[];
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
}

interface InquiryRow {
  id: string;
  kind: InquiryKind;
  name: string;
  email: string | null;
  phone: string | null;
  summary: string;
  other_parties: string[];
  possible_conflict: boolean;
  matches_client: boolean;
  review: IntakeReview;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  hidden: number | null;
}

/** The inquiry that created this lead, or null when it didn't come from the form (or the reader can't read it). */
export async function inquiryForClient(clientId: string): Promise<InquiryView | null> {
  return asViewer(async (q) => {
    const inq = await row<InquiryRow>(
      q,
      `select i.id, i.kind, i.name, i.email, i.phone, i.summary, i.other_parties, i.possible_conflict, i.matches_client,
              i.review, coalesce(nullif(p.display_name, ''), p.email) as reviewed_by, i.reviewed_at, i.created_at,
              public.intake_hidden_hits(i.id) as hidden
       from public.intake_inquiries i left join public.profiles p on p.id = i.reviewed_by
       where i.client_id = $1`,
      [clientId],
    );
    if (!inq) return null;
    const hits = await rows<ConflictRow & { query: string }>(q, "select * from public.intake_conflicts($1)", [inq.id]);
    const searches = [inq.name, ...inq.other_parties].map((query) => ({
      query,
      hits: hits.filter((h) => h.query === query).map(toConflictHit),
    }));
    return {
      id: inq.id,
      kind: inq.kind,
      name: inq.name,
      email: inq.email,
      phone: inq.phone,
      summary: inq.summary,
      otherParties: inq.other_parties,
      possibleConflict: inq.possible_conflict,
      matchesClient: inq.matches_client,
      review: inq.review,
      reviewedBy: inq.reviewed_by,
      reviewedAt: inq.reviewed_at,
      createdAt: inq.created_at,
      searches,
      hidden: inq.hidden ?? 0,
    };
  });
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
