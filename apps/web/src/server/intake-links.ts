import "server-only";
import type { Answer, InquiryKind } from "@spector/core/intake";
import { unstable_rethrow } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import { canSend } from "./agreements/queries";
import { isPortalAddress } from "./intake";
import { asViewer, call, row } from "./sql";
import { administers } from "./viewer";

/*
 * The intake form, sent to a client the firm has (Phase 3). A member makes a link and passes it on: Spector sends nothing,
 * and shows a link once. The client has no account: what they open and answer runs as the app's own connection, through
 * the database's functions, which find the client by the link.
 */

/** A link to pass on, shown once: only its hash is kept. */
export interface FormLink {
  path: string;
  expiresAt: string;
}
export type FormLinkResult = { ok: true; link: FormLink } | { ok: false; message: string };

/** What a client's page says about the form: whether it can be sent, and one that's waiting for an answer. */
export interface ClientIntake {
  /** The firm's form has an address once its brand is published. */
  open: boolean;
  /** The firm's lawyers send it. */
  canSend: boolean;
  /** Owners and admins publish the brand. */
  canPublish: boolean;
  /** The newest link that still opens: who made it (null once they've left), when, and until when it works. */
  waiting: { by: string | null; at: string; until: string } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{64}$/;

export async function sendIntakeForm(clientId: string): Promise<FormLinkResult> {
  if (!UUID.test(clientId)) return { ok: false, message: "That client isn't there any more." };
  try {
    const l = await asViewer((q) => call<{ address: string; token: string; expires_at: string }>(q, "public.send_intake_form($1)", [clientId]));
    return { ok: true, link: { path: `/intake/${l.address}/${l.token}`, expiresAt: new Date(l.expires_at).toISOString() } };
  } catch (err) {
    unstable_rethrow(err);
    const e = err as { hint?: unknown; message?: unknown } | null;
    // The database's refusals are written for people.
    if (typeof e?.hint === "string" && e.hint.startsWith("intake_") && typeof e.message === "string") return { ok: false, message: e.message };
    console.error("[spector] A link to the intake form couldn't be made", err);
    return { ok: false, message: "The link couldn't be made. Try again." };
  }
}

/** Null for a client the reader can't see. */
export async function clientIntake(clientId: string): Promise<ClientIntake | null> {
  if (!UUID.test(clientId)) return null;
  return asViewer(async (q, viewer) => {
    const found = await row<{ open: boolean; by: string | null; at: string | null; until: string | null }>(
      q,
      `select exists (select 1 from public.brand_kits k where k.workspace_id = c.workspace_id and k.stage = 'published') as open,
              l.by, to_jsonb(l.created_at) #>> '{}' as at, to_jsonb(l.expires_at) #>> '{}' as until
       from public.clients c
       left join lateral (
         select coalesce(nullif(p.display_name, ''), p.email) as by, x.created_at, x.expires_at
         from public.intake_links x left join public.profiles p on p.id = x.sent_by
         where x.client_id = c.id and x.answered_at is null and x.expires_at > now()
         order by x.created_at desc, x.id limit 1
       ) l on true
       where c.id = $1 and c.workspace_id = $2 and c.deleted_at is null`,
      [clientId, viewer.firm.id],
    );
    if (!found) return null;
    return {
      open: found.open,
      canSend: canSend(viewer.role),
      canPublish: administers(viewer.role),
      waiting: found.at && found.until ? { by: found.by, at: found.at, until: found.until } : null,
    };
  });
}

/** The firm's form, as Create client offers it: ready to send, or waiting for its brand, which the viewer may publish or not. */
export type FormReady = "ready" | "publish" | "unpublished";

export async function formReady(): Promise<FormReady> {
  return asViewer(async (q, viewer) => {
    const kit = await row<{ found: number }>(q, "select 1 as found from public.brand_kits where workspace_id = $1 and stage = 'published'", [viewer.firm.id]);
    return kit ? "ready" : administers(viewer.role) ? "publish" : "unpublished";
  });
}

// ───────────────────────────── the client's side ─────────────────────────────

/** Who a link is for, to greet them by; that it's been answered; or null when it opens nothing. */
export type OpenLink = { answered: true } | { answered: false; name: string; kind: InquiryKind; lead: boolean };

async function asServer<T>(sql: string, params: unknown[]): Promise<T> {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer((q) => call<T>(q, sql, params));
}

const shaped = (address: string, token: string) => isPortalAddress(address) && TOKEN.test(token);

export async function openIntakeLink(address: string, token: string): Promise<OpenLink | null> {
  return shaped(address, token) ? asServer<OpenLink | null>("public.intake_link($1, $2)", [address, token]) : null;
}

export type AnswerResult = { ok: true; booking: string | null } | { ok: false; error: "link" | "answered" | "invalid" | "unavailable" };

const REFUSED: Record<string, "link" | "answered" | "invalid"> = { intake_link: "link", intake_answered: "answered", intake_invalid: "invalid" };

/** What they answered, with the token they book a consultation with (null for the same answer sent again). */
export async function answerIntakeLink(address: string, token: string, answer: Answer): Promise<AnswerResult> {
  if (!shaped(address, token)) return { ok: false, error: "link" };
  try {
    const booking = await asServer<string | null>("public.answer_intake_link($1, $2, $3, $4, $5)", [address, token, answer.id, answer.summary, answer.otherParties]);
    return { ok: true, booking };
  } catch (err) {
    const known = REFUSED[String((err as { hint?: unknown } | null)?.hint)];
    if (known) return { ok: false, error: known };
    console.error("[spector] An intake answer failed", err);
    return { ok: false, error: "unavailable" };
  }
}
