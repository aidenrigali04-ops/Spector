-- M5 Invoicing, Slice 5a: billing runs. A run makes a draft for each matter picked, with its unbilled work up to a day.
-- After that each is an ordinary invoice: the run only says which were made together.
--
-- What the database keeps true:
--
-- 1. A run is made once per key, and whole: every draft or none.
-- 2. A matter whoever runs it can't open is refused, and one a reader can't open is never listed or counted.
-- 3. The same work never lands on two invoices (private.write_invoice_lines locks and checks it).
-- 4. Time goes on the draft only where the matter is billed by the hour. Elsewhere only its expenses do.
-- 5. An invoice holds 500 lines: the oldest work goes first, and the rest stays unbilled.

-- As 20261228001010 does: the tables this changes, at once and before anything else.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.invoices in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

create table public.billing_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Work up to and including this day.
  through_date date not null,
  key uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, key)
);
create index billing_runs_newest_idx on public.billing_runs (workspace_id, created_at desc);
create index billing_runs_created_by_idx on public.billing_runs (created_by) where created_by is not null;

alter table public.invoices
  add column billing_run_id uuid,
  add constraint invoices_billing_run_fkey foreign key (billing_run_id, workspace_id) references public.billing_runs (id, workspace_id);
create index invoices_billing_run_idx on public.invoices (billing_run_id, workspace_id) where billing_run_id is not null;

alter table public.billing_runs enable row level security;
revoke all on public.billing_runs from anon, authenticated;
grant select on public.billing_runs to authenticated;
-- Whoever can open one of its invoices: a run of nothing but matters they can't open doesn't exist for them.
create policy billing_runs_read on public.billing_runs for select to authenticated using (
  exists (select 1 from public.invoices i where i.billing_run_id = billing_runs.id));

-- Whether a matter's time is billed by the hour, as core's runBillsTime has it.
create or replace function private.run_bills_time(p_terms public.fee_terms)
returns boolean language sql immutable set search_path = '' as $$
  select p_terms is null or p_terms in ('hourly', 'retainer');
$$;

-- What a run could still bill on the matters the reader sees billing on: each piece of work up to a day that is on no
-- invoice, or only on a void one.
create or replace function private.run_work(p_workspace uuid, p_through date, p_matter uuid default null)
returns table (matter_id uuid, kind text, id uuid, day date, created_at timestamptz, minutes integer, amount_cents bigint)
language sql stable security definer set search_path = '' as $$
  with m as (
    select x.id, private.run_bills_time(x.fee_terms) as bills_time
    from public.matters x
    join public.clients c on c.id = x.client_id and c.deleted_at is null
    where x.workspace_id = p_workspace and x.deleted_at is null and (p_matter is null or x.id = p_matter)
      and private.can_see_invoice_on(x.workspace_id, x.id)
  )
  select e.matter_id, 'time', e.id, e.work_date, e.created_at, e.minutes,
         case when e.billable = 'billable' then private.line_amount_cents('time', e.minutes, null, e.rate_cents, s.time_increment_minutes) else 0 end
  from m join public.time_entries e on e.matter_id = m.id and e.workspace_id = p_workspace
  join public.billing_settings s on s.workspace_id = p_workspace
  where m.bills_time and e.work_date <= p_through and e.billable <> 'non_billable'
    and not exists (select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
                    where l.time_entry_id = e.id and i.status <> 'void')
  union all
  select x.matter_id, 'expense', x.id, x.incurred_on, x.created_at, null, x.quantity * x.unit_cents
  from m join public.expenses x on x.matter_id = m.id and x.workspace_id = p_workspace
  where x.billable and x.incurred_on <= p_through
    and not exists (select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
                    where l.expense_id = x.id and i.status <> 'void');
$$;
revoke all on function private.run_bills_time(public.fee_terms) from public, anon;
revoke all on function private.run_work(uuid, date, uuid) from public, anon;
grant execute on function private.run_bills_time(public.fee_terms) to authenticated, service_role;
grant execute on function private.run_work(uuid, date, uuid) to authenticated, service_role;

-- The matters a run could bill, each with what it would bill and the newest draft it already has.
create or replace function public.billing_run_candidates(p_workspace uuid, p_through date)
returns table (matter_id uuid, matter_number text, matter_name text, client_id uuid, client_name text, lead_id uuid, practice_area text,
               fee_terms text, closed boolean, items integer, minutes bigint, time_cents bigint, expense_cents bigint, oldest date, draft_id uuid)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.number, m.name, c.id, c.name, m.lead_id, m.practice_area, m.fee_terms::text, m.status::text = 'closed',
         w.items, w.minutes, w.time_cents, w.expense_cents, w.oldest,
         (select i.id from public.invoices i where i.matter_id = m.id and i.status = 'draft' order by i.created_at desc, i.id limit 1)
  from (
    select r.matter_id, count(*)::integer as items, coalesce(sum(r.minutes), 0)::bigint as minutes,
           coalesce(sum(r.amount_cents) filter (where r.kind = 'time'), 0)::bigint as time_cents,
           coalesce(sum(r.amount_cents) filter (where r.kind = 'expense'), 0)::bigint as expense_cents, min(r.day) as oldest
    from private.run_work(p_workspace, p_through) r
    group by r.matter_id
  ) w
  join public.matters m on m.id = w.matter_id
  join public.clients c on c.id = m.client_id
  order by c.name, m.number nulls last, m.name, m.id;
$$;
revoke all on function public.billing_run_candidates(uuid, date) from public, anon;
grant execute on function public.billing_run_candidates(uuid, date) to authenticated, service_role;

-- Makes the drafts. A matter with nothing left to bill (someone billed it meanwhile) gets none.
create or replace function public.billing_run_create(p_workspace uuid, p_key uuid, p_through date, p_matters uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_run uuid;
  v_matter uuid;
  v_lines jsonb;
  v_made integer := 0;
  inv public.invoices;
begin
  if not private.can_see_billing(p_workspace) then
    raise exception 'only those who see billing start a run' using errcode = 'insufficient_privilege';
  end if;
  if p_key is null or p_through is null then
    raise exception 'a run takes a key and a day' using errcode = 'check_violation';
  end if;
  if p_through > private.billing_today(p_workspace) then
    raise exception 'a run bills work up to today at the latest' using errcode = 'check_violation';
  end if;
  if cardinality(coalesce(p_matters, '{}')) not between 1 and 200 or array_position(p_matters, null) is not null then
    raise exception 'a run bills 1 to 200 matters' using errcode = 'check_violation';
  end if;
  -- One run at a time in a firm: a second waits, then bills what the first left.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('spector:billing-run:' || p_workspace::text, 0));
  insert into public.billing_runs (workspace_id, through_date, key, created_by)
  values (p_workspace, p_through, p_key, (select auth.uid()))
  on conflict (workspace_id, key) do nothing
  returning id into v_run;
  if v_run is null then
    select r.id into v_run from public.billing_runs r where r.workspace_id = p_workspace and r.key = p_key and r.created_by = (select auth.uid());
    if v_run is null then
      raise exception 'that key belongs to another run' using errcode = 'check_violation';
    end if;
    return v_run;
  end if;

  for v_matter in select distinct x from unnest(p_matters) x order by x loop
    if not exists (select 1 from public.matters m where m.id = v_matter and m.workspace_id = p_workspace and m.deleted_at is null)
       or not private.can_see_invoice_on(p_workspace, v_matter) then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    -- As the editor's "Add unbilled work" writes them: time at its entry's rate, an expense at its cost, and time
    -- recorded as no charge keeps its rate and bills nothing.
    select jsonb_agg(
             case when w.kind = 'time' then jsonb_build_object(
                    'kind', 'time', 'entry_date', e.work_date, 'timekeeper_id', e.timekeeper_id, 'description', e.narrative,
                    'minutes', e.minutes, 'rate_cents', e.rate_cents, 'time_entry_id', e.id, 'no_charge', e.billable = 'no_charge')
                  else jsonb_build_object(
                    'kind', 'expense', 'description', x.description, 'quantity', x.quantity, 'rate_cents', x.unit_cents, 'expense_id', x.id) end
             order by w.kind desc, w.day, w.created_at, w.id)
      into v_lines
    from (select r.* from private.run_work(p_workspace, p_through, v_matter) r order by r.day, r.created_at, r.id limit 500) w
    left join public.time_entries e on w.kind = 'time' and e.id = w.id
    left join public.expenses x on w.kind = 'expense' and x.id = w.id;
    continue when v_lines is null;
    inv := public.invoice_create_draft(v_matter);
    update public.invoices i set billing_run_id = v_run where i.id = inv.id;
    perform private.write_invoice_lines(inv.id, v_lines);
    v_made := v_made + 1;
  end loop;
  if v_made = 0 then
    raise exception 'nothing is left to bill on those matters' using errcode = 'check_violation';
  end if;
  return v_run;
end;
$$;
revoke all on function public.billing_run_create(uuid, uuid, date, uuid[]) from public, anon;
grant execute on function public.billing_run_create(uuid, uuid, date, uuid[]) to authenticated, service_role;

-- How much work up to a run's day its matters still have on no invoice: what didn't fit, or was recorded since.
create or replace function public.billing_run_left(p_run uuid)
returns table (matter_id uuid, items integer)
language sql stable security invoker set search_path = '' as $$
  select w.matter_id, count(*)::integer
  from public.billing_runs r
  join public.invoices i on i.billing_run_id = r.id
  cross join lateral private.run_work(r.workspace_id, r.through_date, i.matter_id) w
  where r.id = p_run
  group by w.matter_id;
$$;
revoke all on function public.billing_run_left(uuid) from public, anon;
grant execute on function public.billing_run_left(uuid) to authenticated, service_role;
