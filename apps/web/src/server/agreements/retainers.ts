import "server-only";
import type { Queryable } from "@spector/db";
import type { AgreementRetainer, SigningRetainer, UnaskedWhy } from "@/lib/agreement-retainers";
import { emailOn } from "@/server/billing/email";
import { registerRetainerLinkOn } from "@/server/billing/retainers";
import { call, row } from "../sql";

/*
 * A retainer asked for in the agreement (Agreements, Slice 29): set as it's sent (public.agreement_retainer_set), asked
 * for by the database when the last person signs, and paid from the client's own signing page.
 */

type Env = Record<string, string | undefined>;

/** Whether the live database has these yet: a deploy's code is on for a few minutes before its migration. */
export async function hasAgreementRetainers(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.agreement_retainers') is not null as "on"`))?.on === true;
}

interface Raw {
  matterId: string;
  canAsk: boolean;
  canAskNow: boolean;
  askedSince: boolean;
  amountCents: number | null;
  dueInDays: number;
  unasked: UnaskedWhy | null;
  requestId: string | null;
  status: "open" | "paid" | "canceled";
  dueOn: string;
  receivedCents: number;
}

/** What an agreement asks for; null for one with no matter, or whose matter's billing the reader doesn't see. */
export async function agreementRetainerOn(q: Queryable, agreementId: string, env: Env = process.env): Promise<AgreementRetainer | null> {
  if (!(await hasAgreementRetainers(q))) return null;
  const r = await row<Raw>(
    q,
    `select a.matter_id::text as "matterId",
            a.status = 'draft' and private.agreement_can_send(a.workspace_id) and m.status <> 'closed' and m.deleted_at is null and not private.views_matter_only(m.id) as "canAsk",
            a.status = 'completed' and x.stopped_by is distinct from 'nobody' and m.status <> 'closed' and m.deleted_at is null and not private.views_matter_only(m.id) as "canAskNow",
            exists (select 1 from public.retainer_requests o where o.matter_id = a.matter_id and o.status <> 'canceled' and o.created_at > a.completed_at) as "askedSince",
            x.amount_cents::float8 as "amountCents", x.due_in_days as "dueInDays", x.stopped_by as "unasked",
            r.id::text as "requestId", r.status, r.due_on::text as "dueOn", r.received_cents::float8 as "receivedCents"
     from public.agreements a join public.matters m on m.id = a.matter_id
     left join public.agreement_retainers x on x.agreement_id = a.id
     left join public.retainer_requests r on r.id = x.retainer_id
     where a.id = $1 and private.can_see_invoice_on(a.workspace_id, a.matter_id)`,
    [agreementId],
  );
  if (!r) return null;
  return {
    matterId: r.matterId,
    canAsk: r.canAsk,
    canAskNow: r.canAskNow && r.unasked !== null,
    emailOn: emailOn(env),
    asks:
      r.amountCents === null
        ? null
        : {
            amountCents: r.amountCents,
            dueInDays: r.dueInDays,
            unasked: r.unasked,
            askedSince: r.unasked !== null && r.askedSince,
            request: r.requestId ? { id: r.requestId, status: r.status, dueOn: r.dueOn, receivedCents: r.receivedCents } : null,
          },
  };
}

/** Sets what a draft asks for as it's sent, or that it asks for nothing: what an earlier sending asked for goes. */
export async function setAgreementRetainerOn(
  q: Queryable,
  agreementId: string,
  asks: { amount_cents: number; due_in_days: number } | null,
  env: Env = process.env,
): Promise<void> {
  if (!(await hasAgreementRetainers(q))) {
    if (asks) throw Object.assign(new Error("Retainers can't be asked for here yet. Try again in a few minutes, or send it without one."), { hint: "agreement_not_ready" });
    return;
  }
  await q.query("select public.agreement_retainer_set($1, $2, $3, $4)", [agreementId, asks?.amount_cents ?? null, asks?.due_in_days ?? 0, emailOn(env)]);
}

/** Asks now for what couldn't be asked for as it was signed, in the reader's own name. */
export async function askRetainerNowOn(q: Queryable, agreementId: string, env: Env = process.env): Promise<void> {
  await q.query("select public.agreement_retainer_ask($1, $2)", [agreementId, emailOn(env)]);
}

interface RawSigning {
  amount_cents: number;
  due_in_days: number;
  request: { id: string; status: "open" | "paid" | "canceled"; due_on: string; left_cents: number } | null;
}

/**
 * What the client is asked for, for the signing link of someone who signs as the client: the server's own read, with the
 * link's access key already set. Once it's asked for, with the page it's paid on, whose link is registered here.
 */
export async function signingRetainerOn(q: Queryable, token: string, inPerson: boolean, env: Env = process.env): Promise<SigningRetainer | null> {
  if (!(await hasAgreementRetainers(q))) return null;
  const r = await call<RawSigning | null>(q, "public.agreement_retainer_for_signing($1)", [token]);
  if (!r) return null;
  const { request } = r;
  // Never on the firm's own device: it stays open there, for whoever holds it next.
  const pays = request?.status === "open" && request.left_cents > 0 && !inPerson;
  return {
    amountCents: Number(r.amount_cents),
    dueInDays: r.due_in_days,
    request: request && {
      status: request.status,
      dueOn: request.due_on,
      leftCents: Number(request.left_cents),
      payPath: pays ? await registerRetainerLinkOn(q, request.id, env) : null,
    },
  };
}
