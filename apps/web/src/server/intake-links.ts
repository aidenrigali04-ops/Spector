import "server-only";
import type { Answer, InquiryKind } from "@spector/core/intake";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import { canSend } from "./agreements/queries";
import { viewOnlyWords } from "./crm/view-only";
import { isPortalAddress } from "./intake";
import { keepAnswers, NO_MORE, type MoreAnswers } from "./intake-answers";
import { formChoices, type FormChoice } from "./intake-forms";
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
  /** What there is to send; empty for a firm with only Spector's own form. */
  forms: FormChoice[];
  /** The client's practice area: its form is the one to send unless someone picks another. */
  practiceArea: string | null;
  /** The newest link that still opens: who made it (null once they've left), when, until when it works, and the firm's form it opens (null for Spector's own). */
  waiting: { by: string | null; at: string; until: string; form: string | null } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{64}$/;

/** `form`: one of the firm's live forms, or null for Spector's own. */
export async function sendIntakeForm(clientId: string, form: string | null = null): Promise<FormLinkResult> {
  if (form !== null && !UUID.test(form)) return { ok: false, message: "That form isn't live any more. Choose another." };
  if (!UUID.test(clientId)) return { ok: false, message: "That client isn't there any more." };
  try {
    const l = await asViewer((q) => call<{ address: string; token: string; expires_at: string }>(q, form ? "public.send_intake_form($1, $2)" : "public.send_intake_form($1)", form ? [clientId, form] : [clientId]));
    return { ok: true, link: { path: `/intake/${l.address}/${l.token}`, expiresAt: new Date(l.expires_at).toISOString() } };
  } catch (err) {
    unstable_rethrow(err);
    const e = err as { hint?: unknown; message?: unknown } | null;
    // The database's refusals are written for people.
    if (typeof e?.hint === "string" && e.hint.startsWith("intake_") && typeof e.message === "string") return { ok: false, message: e.message };
    const looks = viewOnlyWords(err);
    if (looks) return { ok: false, message: looks };
    console.error("[spector] A link to the intake form couldn't be made", err);
    return { ok: false, message: "The link couldn't be made. Try again." };
  }
}

/** Null for a client the reader can't see. */
export async function clientIntake(clientId: string): Promise<ClientIntake | null> {
  if (!UUID.test(clientId)) return null;
  const [forms, found] = await Promise.all([formChoices(), linkOf(clientId)]);
  if (!found) return null;
  const { link, by, at, until, role, ...rest } = found;
  // A firm with forms has the column that says which one a link opens: they come with the same migration.
  const sent = link && forms.length ? await asViewer((q) => row<{ form: string | null }>(q, "select form_id as form from public.intake_links where id = $1", [link])) : null;
  return { ...rest, forms, canSend: canSend(role), canPublish: administers(role), waiting: at && until ? { by, at, until, form: sent?.form ?? null } : null };
}

function linkOf(clientId: string) {
  return asViewer(async (q, viewer) => {
    const found = await row<{ open: boolean; practiceArea: string | null; link: string | null; by: string | null; at: string | null; until: string | null }>(
      q,
      `select exists (select 1 from public.brand_kits k where k.workspace_id = c.workspace_id and k.stage = 'published') as open,
              c.practice_area as "practiceArea", l.id as link, l.by, to_jsonb(l.created_at) #>> '{}' as at, to_jsonb(l.expires_at) #>> '{}' as until
       from public.clients c
       left join lateral (
         select x.id, coalesce(nullif(p.display_name, ''), p.email) as by, x.created_at, x.expires_at
         from public.intake_links x left join public.profiles p on p.id = x.sent_by
         where x.client_id = c.id and x.answered_at is null and x.expires_at > now()
         order by x.created_at desc, x.id limit 1
       ) l on true
       where c.id = $1 and c.workspace_id = $2 and c.deleted_at is null`,
      [clientId, viewer.firm.id],
    );
    return found && { ...found, role: viewer.role };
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

/** Who a link is for, to greet them by, and which of the firm's forms it opens (null for Spector's own); that it's been answered; or null when it opens nothing. */
export type OpenLink = { answered: true } | { answered: false; name: string; kind: InquiryKind; lead: boolean; form?: string | null };

async function server<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

const shaped = (address: string, token: string) => isPortalAddress(address) && TOKEN.test(token);

export async function openIntakeLink(address: string, token: string): Promise<OpenLink | null> {
  return shaped(address, token) ? server((q) => call<OpenLink | null>(q, "public.intake_link($1, $2)", [address, token])) : null;
}

export type AnswerResult = { ok: true; booking: string | null } | { ok: false; error: "link" | "answered" | "invalid" | "unavailable" };

const REFUSED: Record<string, "link" | "answered" | "invalid"> = { intake_link: "link", intake_answered: "answered", intake_invalid: "invalid" };

/** What they answered, with the token they book a consultation with (null for the same answer sent again). */
export async function answerIntakeLink(address: string, token: string, answer: Answer, more: MoreAnswers = NO_MORE): Promise<AnswerResult> {
  if (!shaped(address, token)) return { ok: false, error: "link" };
  try {
    const booking = await server(async (q) => {
      const made = await call<string | null>(q, "public.answer_intake_link($1, $2, $3, $4, $5)", [address, token, answer.id, answer.summary, answer.otherParties]);
      if (made) await keepAnswers(q, answer.id, more);
      return made;
    });
    return { ok: true, booking };
  } catch (err) {
    const known = REFUSED[String((err as { hint?: unknown } | null)?.hint)];
    if (known) return { ok: false, error: known };
    console.error("[spector] An intake answer failed", err);
    return { ok: false, error: "unavailable" };
  }
}
