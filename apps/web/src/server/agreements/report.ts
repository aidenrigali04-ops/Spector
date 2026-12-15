import "server-only";
import type { AgreementReport, ReportLine, ReportPeriod } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import type { AgreementReader } from "./queries";

/*
 * The numbers behind Agreements' reports and the chat's agreement_report: the agreements sent in a period, as the
 * reader can see them (a walled matter's stay out), and what has become of each since. One pass groups them three
 * ways at once: the firm, each owner and each template.
 */

type CountRow = {
  by_owner: boolean;
  by_template: boolean;
  owner_id: string | null;
  template_id: string | null;
  name: string | null;
  sent: number;
  viewed: number;
  completed: number;
  declined: number;
  expired: number;
  voided: number;
  open: number;
  median_seconds: number | null;
};
type ValueRow = { by_owner: boolean; by_template: boolean; owner_id: string | null; template_id: string | null; currency: string; cents: string };

/** Where a period starts (`period` and `tz` are its parameters): null for all time; "this year" in the firm's time. */
const since = (period: string, tz: string) => `
  case ${period}::text
    when '30d' then now() - interval '30 days'
    when '90d' then now() - interval '90 days'
    when 'year' then date_trunc('year', now() at time zone ${tz}::text) at time zone ${tz}::text
  end`;

/** The agreements sent since the period began, whether each was opened, and how long the signed ones took. */
const SENT = `
  with bounds as (select ${since("$2", "$3")} as since),
  sent as (
    select a.id, a.owner_id, a.template_id, a.status, a.currency, a.value_cents,
           extract(epoch from a.completed_at - a.sent_at)::float8 as took,
           -- Opened by someone it went out to: signed or declined by everyone it needed, or viewed by a recipient
           -- outside the firm. A lawyer signing first in Spector opens it too, but hasn't been sent it.
           a.status in ('completed', 'declined')
             or exists (select 1 from public.agreement_recipients r
                        where r.agreement_id = a.id and r.viewed_at is not null
                          and not exists (select 1 from public.workspace_members wm join public.profiles p on p.id = wm.user_id
                                          where wm.workspace_id = a.workspace_id and lower(p.email) = lower(r.email))) as viewed
    from public.agreements a, bounds b
    where a.workspace_id = $1 and a.deleted_at is null and a.sent_at is not null
      and (b.since is null or a.sent_at >= b.since)
  )`;

export async function agreementReportOn(q: Queryable, reader: AgreementReader, period: ReportPeriod): Promise<AgreementReport> {
  const params = [reader.firm.id, period, reader.firm.timezone];
  const [bounds, counts, values] = await Promise.all([
    q.query<{ since: string | null }>(`select to_jsonb(${since("$1", "$2")}) #>> '{}' as since`, [period, reader.firm.timezone]),
    q.query<CountRow>(
      `${SENT},
       grouped as (
         select grouping(s.owner_id) = 0 as by_owner, grouping(s.template_id) = 0 as by_template, s.owner_id, s.template_id,
                count(*)::int as sent,
                count(*) filter (where s.viewed)::int as viewed,
                count(*) filter (where s.status = 'completed')::int as completed,
                count(*) filter (where s.status = 'declined')::int as declined,
                count(*) filter (where s.status = 'expired')::int as expired,
                count(*) filter (where s.status = 'voided')::int as voided,
                count(*) filter (where s.status in ('sent', 'viewed'))::int as open,
                percentile_cont(0.5) within group (order by s.took) filter (where s.status = 'completed' and s.took is not null) as median_seconds
         from sent s
         group by grouping sets ((), (s.owner_id), (s.template_id))
       )
       select g.*,
              case when g.by_owner then coalesce(nullif(p.display_name, ''), p.email, 'Former member')
                   when g.by_template then t.name end as name
       from grouped g
       left join public.profiles p on g.by_owner and p.id = g.owner_id
       left join public.agreement_templates t on g.by_template and t.id = g.template_id
       order by g.sent desc, name nulls last`,
      params,
    ),
    q.query<ValueRow>(
      `${SENT}
       select grouping(s.owner_id) = 0 as by_owner, grouping(s.template_id) = 0 as by_template, s.owner_id, s.template_id,
              s.currency, sum(s.value_cents)::text as cents
       from sent s
       where s.status = 'completed' and s.value_cents is not null
       group by grouping sets ((s.currency), (s.owner_id, s.currency), (s.template_id, s.currency))
       order by s.currency`,
      params,
    ),
  ]);

  const keyOf = (r: { by_owner: boolean; by_template: boolean; owner_id: string | null; template_id: string | null }) =>
    r.by_owner ? `owner:${r.owner_id}` : r.by_template ? `template:${r.template_id ?? ""}` : "firm";
  const valueOf = new Map<string, ReportLine["value"]>();
  for (const v of values.rows) {
    const key = keyOf(v);
    valueOf.set(key, [...(valueOf.get(key) ?? []), { currency: v.currency, cents: Number(v.cents) }]);
  }
  const line = (r: CountRow, name: string, id: string | null): ReportLine => ({
    id,
    name,
    sent: r.sent,
    viewed: r.viewed,
    completed: r.completed,
    declined: r.declined,
    expired: r.expired,
    voided: r.voided,
    open: r.open,
    medianSeconds: r.median_seconds === null ? null : Number(r.median_seconds),
    value: valueOf.get(keyOf(r)) ?? [],
  });

  const firmRow = counts.rows.find((r) => !r.by_owner && !r.by_template);
  const empty: CountRow = {
    by_owner: false,
    by_template: false,
    owner_id: null,
    template_id: null,
    name: null,
    sent: 0,
    viewed: 0,
    completed: 0,
    declined: 0,
    expired: 0,
    voided: 0,
    open: 0,
    median_seconds: null,
  };
  return {
    period,
    since: bounds.rows[0]?.since ?? null,
    firm: line(firmRow ?? empty, reader.firm.name, null),
    byOwner: counts.rows.filter((r) => r.by_owner).map((r) => line(r, r.name ?? "Former member", r.owner_id)),
    // Agreements started from a blank page, or from a template since deleted, are one line, last.
    byTemplate: counts.rows
      .filter((r) => r.by_template)
      .map((r) => line(r, r.template_id && r.name ? r.name : "No template", r.template_id && r.name ? r.template_id : null))
      .sort((a, b) => Number(a.id === null) - Number(b.id === null)),
  };
}
