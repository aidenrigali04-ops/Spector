import "server-only";
import type { Queryable } from "@spector/db";
import type { ClientCreditList, ClientCreditRow } from "@/lib/billing-pay";
import { call, row, rows } from "@/server/sql";

/*
 * A client's credit (M5, slice 4c), read as the member: money the firm holds in operating for a client's next invoice.
 * The database shows each piece of it to whoever sees the invoice it came from.
 */

/** Whether the live database has it yet: a deploy's code is on for a few minutes before its migration. */
export async function hasClientCredit(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.client_credits') is not null as "on"`))?.on === true;
}

/** The credit a draft will use when it is finalized, before it is capped at the draft's total. */
export async function clientCreditAvailableOn(q: Queryable, invoiceId: string): Promise<number> {
  if (!(await hasClientCredit(q))) return 0;
  return Number(await call<number>(q, "public.client_credit_available($1)", [invoiceId]));
}

/** What the firm still holds, by client, oldest first: the order it is used in. The total counts what isn't listed. */
export async function readClientCreditsOn(q: Queryable, firmId: string): Promise<ClientCreditList> {
  if (!(await hasClientCredit(q))) return { credits: [], count: 0, totalCents: 0 };
  const found = await rows<ClientCreditRow & { count: number; totalCents: number }>(
    q,
    `select count(*) over ()::int as count, (sum(k.left_cents) over ())::float8 as "totalCents", k.id::text as id, k.left_cents::float8 as "leftCents", k.amount_cents::float8 as "amountCents", k.kept_on::text as "keptOn",
            i.id::text as "invoiceId", i.number as "invoiceNumber", c.id::text as "clientId", c.name as "clientName", m.name as "matterName",
            m.access <> 'open' as "matterOnly", private.can_credit(i.id) and not held.it as "canRefund", held.it as held,
            p.method::text as method, p.reference, p.card_last4 as "cardLast4"
       from public.client_credits k
       join public.invoices i on i.id = k.invoice_id
       join public.clients c on c.id = i.client_id
       join public.matters m on m.id = i.matter_id
       join public.payments p on p.id = k.payment_id
       -- Waiting for the client's bank to decide a dispute.
       cross join lateral (select coalesce((to_jsonb(k) ->> 'held')::boolean, false) as it) held
      where k.workspace_id = $1 and k.left_cents > 0
      order by c.name, k.created_at, k.id
      limit 200`,
    [firmId],
  );
  return { credits: found, count: found[0]?.count ?? 0, totalCents: found[0]?.totalCents ?? 0 };
}
