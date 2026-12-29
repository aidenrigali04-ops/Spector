-- M5 Invoicing, Slice 5a: billing runs. A run makes a draft for each matter picked, with its unbilled work up to a day.
-- After that each is an ordinary invoice: the run only says which were made together.
--
-- What the database keeps true:
--
-- 1. A run is made once per key, and whole: every draft or none.
-- 2. A matter whoever runs it can't open is refused, and one a reader can't open is never listed or counted.
-- 3. The same work never lands on two invoices (private.write_invoice_lines locks and checks it), and what is billed is the
--    work as it stands once it is held.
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

-- As 20261224010150 has it, and two things more: a line that bills recorded time keeps who worked it after they leave the
-- firm, and keeps the task and activity codes it was recorded with.
create or replace function private.write_invoice_lines(p_invoice uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  step integer;
  kept jsonb;
  entry_ids uuid[];
  expense_ids uuid[];
begin
  select * into inv from public.invoices i where i.id = p_invoice;
  -- Members reach this through invoice_save_draft; a direct call is held to the same checks.
  if inv.id is null or (private.is_member_session() and not private.can_see_invoice_on(inv.workspace_id, inv.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  select b.time_increment_minutes into step from public.billing_settings b where b.workspace_id = inv.workspace_id;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then
    raise exception 'an invoice has up to 500 lines' using errcode = 'check_violation';
  end if;

  -- The work the lines name: each at most once, on this matter, and on no other invoice that isn't void.
  select coalesce(array_agg(nullif(x ->> 'time_entry_id', '')::uuid) filter (where nullif(x ->> 'time_entry_id', '') is not null), '{}'),
         coalesce(array_agg(nullif(x ->> 'expense_id', '')::uuid) filter (where nullif(x ->> 'expense_id', '') is not null), '{}')
    into entry_ids, expense_ids
  from jsonb_array_elements(p_lines) x;
  if cardinality(entry_ids) <> (select count(distinct u) from unnest(entry_ids) u)
     or cardinality(expense_ids) <> (select count(distinct u) from unnest(expense_ids) u) then
    raise exception 'the same work is on two lines' using errcode = 'check_violation';
  end if;
  -- Locked in a fixed order, so two drafts taking the same work can't both see it free.
  perform 1 from public.time_entries e where e.id = any(entry_ids) order by e.id for update;
  perform 1 from public.expenses x where x.id = any(expense_ids) order by x.id for update;
  if (select count(*) from public.time_entries e
      where e.id = any(entry_ids) and e.workspace_id = inv.workspace_id and e.matter_id = inv.matter_id
        and e.billable <> 'non_billable') <> cardinality(entry_ids)
     or (select count(*) from public.expenses x
         where x.id = any(expense_ids) and x.workspace_id = inv.workspace_id and x.matter_id = inv.matter_id) <> cardinality(expense_ids)
  then
    raise exception 'a line bills work on this invoice''s matter that can be billed' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
    where i.id <> p_invoice and i.status <> 'void'
      and (l.time_entry_id = any(entry_ids) or l.expense_id = any(expense_ids))
  ) then
    raise exception 'that work is already on another invoice' using errcode = 'check_violation';
  end if;

  -- Who the draft's lines already name, and who recorded the time they bill: someone who has since left the firm stays on
  -- the lines they worked.
  select coalesce(jsonb_object_agg(k.id, k.name), '{}'::jsonb) into kept
  from (select distinct on (n.id) n.id::text as id, n.name
        from (select l.timekeeper_id as id, l.timekeeper_name as name, 0 as rank, l.position
              from public.invoice_lines l where l.invoice_id = p_invoice and l.timekeeper_id is not null
              union all
              select e.timekeeper_id, coalesce(nullif(p.display_name, ''), 'Former member'), 1, 0
              from public.time_entries e left join public.profiles p on p.id = e.timekeeper_id
              where e.id = any(entry_ids)) n
        order by n.id, n.rank, n.position) k;
  delete from public.invoice_lines l where l.invoice_id = p_invoice;
  insert into public.invoice_lines
    (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description, minutes, quantity,
     rate_cents, amount_cents, task_code, activity_code, time_entry_id, expense_id, list_cents, write_down_cents, no_charge, adjust_note)
  select p_invoice, inv.workspace_id, (x.ord - 1)::int, k.kind,
         nullif(x.line ->> 'entry_date', '')::date,
         case when k.kind <> 'time' then null
              when tk.user_id is not null then tk.user_id
              when kept ? nullif(x.line ->> 'timekeeper_id', '') then (x.line ->> 'timekeeper_id')::uuid end,
         case when k.kind <> 'time' then null
              when tk.user_id is not null
              then coalesce(nullif((select p.display_name from public.profiles p where p.id = tk.user_id), ''), 'Former member')
              else kept ->> nullif(x.line ->> 'timekeeper_id', '') end,
         coalesce(x.line ->> 'description', ''),
         case when k.kind = 'time' then coalesce((x.line ->> 'minutes')::integer, 0) end,
         case when k.kind <> 'time' then coalesce((x.line ->> 'quantity')::integer, 1) end,
         coalesce((x.line ->> 'rate_cents')::bigint, 0),
         case when adj.nc then 0 else a.list - adj.wd end,
         -- A line keeps the codes its time was recorded with, whoever wrote the line.
         coalesce(nullif(x.line ->> 'task_code', ''), w.task_code), coalesce(nullif(x.line ->> 'activity_code', ''), w.activity_code),
         nullif(x.line ->> 'time_entry_id', '')::uuid, nullif(x.line ->> 'expense_id', '')::uuid,
         case when adj.nc or adj.wd > 0 then a.list end, adj.wd, adj.nc,
         case when adj.nc or adj.wd > 0 then nullif(left(btrim(coalesce(x.line ->> 'adjust_note', '')), 500), '') end
  from jsonb_array_elements(p_lines) with ordinality as x(line, ord)
  cross join lateral (select (x.line ->> 'kind')::public.invoice_line_kind as kind) k
  -- What the line comes to before any write-down, and the write-down itself: none on a no-charge line.
  cross join lateral (select private.line_amount_cents(k.kind,
           case when k.kind = 'time' then coalesce((x.line ->> 'minutes')::integer, 0) end,
           case when k.kind <> 'time' then coalesce((x.line ->> 'quantity')::integer, 1) end,
           coalesce((x.line ->> 'rate_cents')::bigint, 0), step) as list) a
  cross join lateral (select coalesce((x.line ->> 'no_charge')::boolean, false) as nc,
           case when coalesce((x.line ->> 'no_charge')::boolean, false) then 0
                else coalesce((x.line ->> 'write_down_cents')::bigint, 0) end as wd) adj
  -- A timekeeper is a member of the firm, someone the draft already names, or nobody.
  left join public.workspace_members tk
    on tk.workspace_id = inv.workspace_id and tk.user_id = nullif(x.line ->> 'timekeeper_id', '')::uuid
  left join public.time_entries w on w.id = nullif(x.line ->> 'time_entry_id', '')::uuid;
  perform private.total_invoice(p_invoice);
end;
$$;

-- Makes the drafts. A matter with nothing left to bill (someone billed it meanwhile) gets none.
create or replace function public.billing_run_create(p_workspace uuid, p_key uuid, p_through date, p_matters uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_run uuid;
  v_matter uuid;
  v_lines jsonb;
  v_made integer := 0;
  v_time uuid[];
  v_expenses uuid[];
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
    -- Held before it is read, in write_invoice_lines' order: an edit under way finishes first, and is what is billed.
    v_time := array(select e.id from public.time_entries e
                    where e.id in (select r.id from private.run_work(p_workspace, p_through, v_matter) r where r.kind = 'time') order by e.id for update);
    v_expenses := array(select x.id from public.expenses x
                        where x.id in (select r.id from private.run_work(p_workspace, p_through, v_matter) r where r.kind = 'expense') order by x.id for update);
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
    from (select r.* from private.run_work(p_workspace, p_through, v_matter) r
          where r.id = any(v_time) or r.id = any(v_expenses) order by r.day, r.created_at, r.id limit 500) w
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
