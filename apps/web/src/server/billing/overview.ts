import "server-only";
import { agingKey, lastTwelveMonths, periodStart, workAgeKey, type AgingKey, type OverviewPeriod, type WorkAgeKey } from "@spector/core";
import type { Queryable } from "@spector/db";
import { row, rows } from "../sql";
import { hasBillingRuns } from "./runs";

/*
 * The billing Overview (M5, Slice 5b): what is owed and how old it is, what came in, what isn't billed yet, and how much
 * of the work's worth was billed and collected. Read as the signed-in member, so every figure is of the matters they
 * can open. It needs no functions of its own in the database.
 */

export interface Owing {
  clientId: string;
  clientName: string;
  cents: Record<AgingKey, number>;
  totalCents: number;
}

export interface RateRow {
  /** The lead attorney's id or the practice area; null for matters with none. */
  key: string | null;
  name: string | null;
  /** Hours at the rate they were recorded at. */
  workedCents: number;
  /** What those hours were billed for, after write-downs, discounts and credit notes. */
  timeBilledCents: number;
  /** Everything invoiced, less credit notes. */
  invoicedCents: number;
  collectedCents: number;
}

export interface Overview {
  today: string;
  aging: Record<AgingKey, { count: number; cents: number }>;
  /** Who owes it, most first. */
  owing: Owing[];
  owingClients: number;
  /** Money into operating by the month it came, less what has gone back of it since. */
  collected: { month: string; cents: number }[];
  /** Null until the database has billing runs, whose rule this shares. */
  unbilled: Record<WorkAgeKey, { items: number; cents: number }> | null;
  byLead: RateRow[];
  byArea: RateRow[];
}

/** Clients listed under what is owed. */
export const OWING_SHOWN = 25;

const noAging = (): Record<AgingKey, number> => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over_90: 0 });

export async function readOverviewOn(q: Queryable, firmId: string, period: OverviewPeriod): Promise<Overview> {
  const today = (await row<{ today: string }>(q, "select private.billing_today($1)::text as today", [firmId]))!.today;
  const months = lastTwelveMonths(today);
  const [open, received, work, rates] = await Promise.all([
    // One row a client and day, so the groups are core's and not written twice.
    rows<{ clientId: string; clientName: string; past: number; count: number; cents: number }>(
      q,
      `select i.client_id::text as "clientId", c.name as "clientName", ($2::date - i.due_on)::int as past, count(*)::int as count, sum(i.amount_due_cents)::float8 as cents
       from public.invoices i join public.clients c on c.id = i.client_id
       where i.workspace_id = $1 and i.status = 'open' and i.amount_due_cents > 0
       group by i.client_id, c.name, i.due_on`,
      [firmId, today],
    ),
    rows<{ month: string; cents: number }>(
      q,
      `select to_char(p.received_on, 'YYYY-MM') as month,
              sum(p.amount_cents - coalesce((to_jsonb(p) ->> 'refunded_cents')::bigint, 0) - coalesce((to_jsonb(p) ->> 'disputed_cents')::bigint, 0))::float8 as cents
       from public.payments p
       where p.workspace_id = $1 and p.status = 'succeeded' and p.destination = 'operating' and p.received_on >= $2::date
       group by 1`,
      [firmId, `${months[0]}-01`],
    ),
    hasBillingRuns(q).then((on) =>
      on
        ? rows<{ ago: number; items: number; cents: number }>(
            q,
            `select ($2::date - w.day)::int as ago, count(*)::int as items, sum(w.amount_cents)::float8 as cents from private.run_work($1, $2::date) w group by w.day`,
            [firmId, today],
          )
        : null,
    ),
    rows<{ leadId: string | null; leadName: string | null; area: string | null; worked: number; timeBilled: number; invoiced: number; collected: number }>(
      q,
      `select m.lead_id::text as "leadId", case when m.lead_id is not null then coalesce(nullif(p.display_name, ''), p.email, 'Former member') end as "leadName",
              nullif(btrim(m.practice_area), '') as area,
              sum(l.worked)::float8 as worked,
              -- A discount, an adjustment and a credit note take the same part of every line. Tax isn't fees, billed or given back.
              sum(case when l.lines > 0 then l.timed * greatest(i.total_cents - i.tax_cents - coalesce((to_jsonb(i) ->> 'credited_cents')::bigint, 0) + c.tax, 0) / l.lines else 0 end)::float8 as "timeBilled",
              sum(i.total_cents - coalesce((to_jsonb(i) ->> 'credited_cents')::bigint, 0))::float8 as invoiced,
              sum(i.amount_paid_cents + coalesce((to_jsonb(i) ->> 'client_credit_cents')::bigint, 0))::float8 as collected
       from public.invoices i
       join public.matters m on m.id = i.matter_id
       join public.billing_settings s on s.workspace_id = i.workspace_id
       left join public.profiles p on p.id = m.lead_id
       cross join lateral (
         select coalesce(sum(x.amount_cents) filter (where x.kind <> 'adjustment'), 0)::numeric as lines,
                coalesce(sum(x.amount_cents) filter (where x.kind = 'time'), 0)::numeric as timed,
                -- Time recorded before its person had a rate is worth what the invoice says, as a line with no entry is.
                coalesce(sum(case when e.id is null or e.rate_cents = 0 then coalesce(x.list_cents, x.amount_cents)
                                  else private.line_amount_cents('time', e.minutes, null, e.rate_cents, coalesce((to_jsonb(i) ->> 'time_increment_minutes')::integer, s.time_increment_minutes)) end)
                         filter (where x.kind = 'time'), 0) as worked
         from public.invoice_lines x left join public.time_entries e on e.id = x.time_entry_id
         where x.invoice_id = i.id
       ) l
       cross join lateral (
         select coalesce(sum((to_jsonb(n) ->> 'tax_cents')::bigint), 0) as tax from public.credit_notes n where n.invoice_id = i.id and n.status = 'issued'
       ) c
       where i.workspace_id = $1 and i.status in ('open', 'paid', 'uncollectible') and i.issued_on between $2::date and $3::date
       group by m.lead_id, p.display_name, p.email, 3`,
      [firmId, periodStart(period, today), today],
    ),
  ]);

  const aging = { current: { count: 0, cents: 0 }, d1_30: { count: 0, cents: 0 }, d31_60: { count: 0, cents: 0 }, d61_90: { count: 0, cents: 0 }, over_90: { count: 0, cents: 0 } };
  const clients = new Map<string, Owing>();
  for (const o of open) {
    const key = agingKey(Number(o.past));
    aging[key].count += Number(o.count);
    aging[key].cents += Number(o.cents);
    const client = clients.get(o.clientId) ?? { clientId: o.clientId, clientName: o.clientName, cents: noAging(), totalCents: 0 };
    client.cents[key] += Number(o.cents);
    client.totalCents += Number(o.cents);
    clients.set(o.clientId, client);
  }
  const owing = [...clients.values()].sort((a, b) => b.totalCents - a.totalCents || a.clientName.localeCompare(b.clientName));

  const unbilled = work && { w0_30: { items: 0, cents: 0 }, w31_60: { items: 0, cents: 0 }, w61_90: { items: 0, cents: 0 }, over_90: { items: 0, cents: 0 } };
  for (const w of work ?? []) {
    const at = unbilled![workAgeKey(Number(w.ago))];
    at.items += Number(w.items);
    at.cents += Number(w.cents);
  }

  const by = (keyOf: (r: (typeof rates)[number]) => { key: string | null; name: string | null }): RateRow[] => {
    const found = new Map<string | null, RateRow>();
    for (const r of rates) {
      const { key, name } = keyOf(r);
      const sum = found.get(key) ?? { key, name, workedCents: 0, timeBilledCents: 0, invoicedCents: 0, collectedCents: 0 };
      sum.workedCents += Number(r.worked);
      sum.timeBilledCents += Number(r.timeBilled);
      sum.invoicedCents += Number(r.invoiced);
      sum.collectedCents += Number(r.collected);
      found.set(key, sum);
    }
    return [...found.values()]
      .map((r) => ({ ...r, timeBilledCents: Math.round(r.timeBilledCents) }))
      .sort((a, b) => Number(a.key === null) - Number(b.key === null) || b.invoicedCents - a.invoicedCents || (a.name ?? "").localeCompare(b.name ?? ""));
  };

  const came = new Map(received.map((r) => [r.month, Number(r.cents)]));
  return {
    today,
    aging,
    owing: owing.slice(0, OWING_SHOWN),
    owingClients: owing.length,
    collected: months.map((month) => ({ month, cents: came.get(month) ?? 0 })),
    unbilled,
    byLead: by((r) => ({ key: r.leadId, name: r.leadName })),
    byArea: by((r) => ({ key: r.area, name: r.area })),
  };
}
