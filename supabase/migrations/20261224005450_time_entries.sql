-- M5 Invoicing, Slice 2a: time, expenses and rates.
--
-- A timekeeper's rates (a default, with client and matter overrides, each from a date), time entries, expenses, a
-- timer per person, and the link from an invoice line to the work it bills. Whether work is unbilled, on a draft or
-- billed is worked out from its line's invoice and never stored: removing the line or voiding the invoice frees it.
-- Members write nothing directly; every change goes through a function that checks who asks.

create type public.billable_kind as enum ('billable', 'no_charge', 'non_billable');

-- ───────────────────────────── who records ─────────────────────────────
-- Everyone who works on matters records their own time: owners, admins, attorneys, paralegals and billing. Staff don't.
create or replace function private.records_time(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = (select auth.uid())
      and wm.role in ('owner', 'admin', 'attorney', 'paralegal', 'billing')
  );
$$;
revoke all on function private.records_time(uuid) from public, anon;
grant execute on function private.records_time(uuid) to authenticated, service_role;

-- ───────────────────────────── rates ─────────────────────────────
create table public.billing_rates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  timekeeper_id uuid not null references auth.users (id) on delete cascade,
  -- At most one of the two: neither is the timekeeper's default.
  client_id uuid references public.clients (id) on delete cascade,
  matter_id uuid references public.matters (id) on delete cascade,
  -- Cents an hour, up to $999,999.99.
  rate_cents bigint not null check (rate_cents between 0 and 99999999),
  effective_from date not null,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  constraint billing_rates_scope check (client_id is null or matter_id is null),
  constraint billing_rates_one unique nulls not distinct (workspace_id, timekeeper_id, client_id, matter_id, effective_from)
);
create index billing_rates_timekeeper_idx on public.billing_rates (timekeeper_id);
create index billing_rates_client_idx on public.billing_rates (client_id);
create index billing_rates_matter_idx on public.billing_rates (matter_id);
create index billing_rates_created_by_idx on public.billing_rates (created_by);

-- The rate in force for a timekeeper on a matter on a day: the matter's, then the client's, then the default, each
-- the latest that started on or before the day. Null when there is none.
create or replace function private.rate_for(ws uuid, p_timekeeper uuid, p_matter uuid, p_day date)
returns bigint language sql stable security definer set search_path = '' as $$
  select r.rate_cents
  from public.billing_rates r
  join public.matters m on m.id = p_matter and m.workspace_id = ws
  where r.workspace_id = ws and r.timekeeper_id = p_timekeeper and r.effective_from <= p_day
    and (r.matter_id = p_matter
         or (r.matter_id is null and r.client_id = m.client_id)
         or (r.matter_id is null and r.client_id is null))
  order by (r.matter_id is not null) desc, (r.client_id is not null) desc, r.effective_from desc
  limit 1;
$$;
revoke all on function private.rate_for(uuid, uuid, uuid, date) from public, anon;
grant execute on function private.rate_for(uuid, uuid, uuid, date) to authenticated, service_role;

-- Sets a rate (admins and the owner). The same timekeeper, scope and day again replaces the rate.
create or replace function public.billing_set_rate(
  p_workspace uuid, p_timekeeper uuid, p_client uuid, p_matter uuid, p_rate_cents bigint, p_from date
)
returns public.billing_rates language plpgsql security definer set search_path = '' as $$
declare
  saved public.billing_rates;
begin
  if not private.is_workspace_admin(p_workspace) then
    raise exception 'only an admin or the owner sets rates' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = p_workspace and wm.user_id = p_timekeeper)
     or (p_client is not null and not exists (select 1 from public.clients c where c.id = p_client and c.workspace_id = p_workspace))
     or (p_matter is not null and not exists (select 1 from public.matters m where m.id = p_matter and m.workspace_id = p_workspace))
  then
    raise exception 'that timekeeper, client or matter is not in this firm' using errcode = 'foreign_key_violation';
  end if;
  if p_client is not null and p_matter is not null then
    raise exception 'a rate is for a client or a matter, not both' using errcode = 'check_violation';
  end if;
  insert into public.billing_rates (workspace_id, timekeeper_id, client_id, matter_id, rate_cents, effective_from, created_by)
  values (p_workspace, p_timekeeper, p_client, p_matter, p_rate_cents, coalesce(p_from, private.billing_today(p_workspace)), (select auth.uid()))
  on conflict on constraint billing_rates_one do update set rate_cents = excluded.rate_cents, created_by = excluded.created_by,
    created_at = now()
  returning * into saved;
  return saved;
end;
$$;
revoke all on function public.billing_set_rate(uuid, uuid, uuid, uuid, bigint, date) from public, anon;
grant execute on function public.billing_set_rate(uuid, uuid, uuid, uuid, bigint, date) to authenticated, service_role;

create or replace function public.billing_delete_rate(p_rate uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.billing_rates;
begin
  select * into r from public.billing_rates b where b.id = p_rate;
  if r.id is null or not private.is_workspace_admin(r.workspace_id) then
    raise exception 'only an admin or the owner changes rates' using errcode = 'insufficient_privilege';
  end if;
  delete from public.billing_rates b where b.id = p_rate;
end;
$$;
revoke all on function public.billing_delete_rate(uuid) from public, anon;
grant execute on function public.billing_delete_rate(uuid) to authenticated, service_role;

-- Every rate change is on the firm's audit log, with the rate.
create or replace function private.audit_billing_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.billing_rates := case when tg_op = 'DELETE' then old else new end;
  who text;
begin
  -- The firm itself is going: nothing to log.
  if not exists (select 1 from public.workspaces w where w.id = r.workspace_id) then
    return null;
  end if;
  select coalesce(nullif(p.display_name, ''), p.email) into who from public.profiles p where p.id = r.timekeeper_id;
  perform private.audit(r.workspace_id,
    case when tg_op = 'DELETE' then 'billing.rate_deleted' else 'billing.rate_set' end,
    case when tg_op = 'DELETE' then 'Deleted ' else 'Set ' end || coalesce(who, 'a timekeeper') || '''s rate'
      || case when r.matter_id is not null then ' on a matter' when r.client_id is not null then ' for a client' else '' end
      || ' from ' || to_char(r.effective_from, 'Mon FMDD, YYYY'),
    'billing_rate', r.id::text, jsonb_build_object('rate_cents', r.rate_cents), r.created_by, r.matter_id, r.client_id);
  return null;
end;
$$;
revoke all on function private.audit_billing_rate() from public;
create trigger billing_rates_audit
  after insert or update or delete on public.billing_rates
  for each row execute function private.audit_billing_rate();

-- ───────────────────────────── time and expenses ─────────────────────────────
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  client_id uuid not null references public.clients (id),
  timekeeper_id uuid not null references auth.users (id),
  work_date date not null,
  -- As worked, before rounding up to the firm's increment.
  minutes integer not null check (minutes between 1 and 1440),
  narrative text not null default '' check (length(narrative) <= 2000),
  billable public.billable_kind not null default 'billable',
  -- Cents an hour, taken from the rate in force when the entry was made.
  rate_cents bigint not null default 0 check (rate_cents between 0 and 99999999),
  task_code text check (task_code is null or task_code ~ '^[A-Z][0-9]{3}$'),
  activity_code text check (activity_code is null or activity_code ~ '^[A-Z][0-9]{3}$'),
  version integer not null default 1,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  unique (id, workspace_id)
);
create index time_entries_workspace_day_idx on public.time_entries (workspace_id, work_date);
create index time_entries_matter_idx on public.time_entries (matter_id, workspace_id);
create index time_entries_client_idx on public.time_entries (client_id);
create index time_entries_timekeeper_idx on public.time_entries (timekeeper_id, work_date);
create index time_entries_created_by_idx on public.time_entries (created_by);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  client_id uuid not null references public.clients (id),
  -- Who spent it.
  spent_by uuid not null references auth.users (id),
  incurred_on date not null,
  expense_type text not null default 'other'
    check (expense_type in ('filing_fee', 'court_reporter', 'courier', 'copies', 'travel', 'expert', 'other')),
  description text not null check (length(btrim(description)) between 1 and 2000),
  quantity integer not null default 1 check (quantity between 1 and 100000),
  unit_cents bigint not null check (unit_cents between 0 and 9999999999),
  billable boolean not null default true,
  -- In the receipts bucket, at <firm>/<expense>/<file>.
  receipt_path text,
  version integer not null default 1,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  unique (id, workspace_id),
  constraint expenses_receipt check (receipt_path is null or receipt_path like workspace_id::text || '/' || id::text || '/%')
);
create index expenses_workspace_day_idx on public.expenses (workspace_id, incurred_on);
create index expenses_matter_idx on public.expenses (matter_id, workspace_id);
create index expenses_client_idx on public.expenses (client_id);
create index expenses_spent_by_idx on public.expenses (spent_by);
create index expenses_created_by_idx on public.expenses (created_by);

-- One timer a person. Paused when run_started_at is null; elapsed_seconds is what ran before the current run.
create table public.timers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  narrative text not null default '' check (length(narrative) <= 2000),
  run_started_at timestamptz,
  elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
  started_at timestamptz not null default now(),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index timers_workspace_idx on public.timers (workspace_id);
create index timers_matter_idx on public.timers (matter_id, workspace_id);

-- An invoice line remembers the work it bills.
alter table public.invoice_lines
  add column time_entry_id uuid,
  add column expense_id uuid,
  add constraint invoice_lines_time_entry_fk foreign key (time_entry_id, workspace_id) references public.time_entries (id, workspace_id),
  add constraint invoice_lines_expense_fk foreign key (expense_id, workspace_id) references public.expenses (id, workspace_id),
  add constraint invoice_lines_work check (
    (time_entry_id is null or (kind = 'time' and expense_id is null))
    and (expense_id is null or kind = 'expense')
  );
create index invoice_lines_time_entry_idx on public.invoice_lines (time_entry_id, workspace_id);
create index invoice_lines_expense_idx on public.invoice_lines (expense_id, workspace_id);

-- Where a piece of work stands: on an invoice that isn't void (a draft, or finalized), or unbilled.
create or replace function private.work_invoice(p_entry uuid, p_expense uuid)
returns table (invoice_id uuid, invoice_status public.invoice_status, invoice_number text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.status, i.number
  from public.invoice_lines l
  join public.invoices i on i.id = l.invoice_id
  where i.status <> 'void'
    and ((p_entry is not null and l.time_entry_id = p_entry) or (p_expense is not null and l.expense_id = p_expense))
  limit 1;
$$;
revoke all on function private.work_invoice(uuid, uuid) from public, anon;
grant execute on function private.work_invoice(uuid, uuid) to authenticated, service_role;

alter table public.billing_rates enable row level security;
alter table public.time_entries enable row level security;
alter table public.expenses enable row level security;
alter table public.timers enable row level security;
revoke all on public.billing_rates, public.time_entries, public.expenses, public.timers from anon;
revoke insert, update, delete, truncate on public.billing_rates, public.time_entries, public.expenses, public.timers from authenticated;
grant select on public.billing_rates, public.time_entries, public.expenses, public.timers to authenticated;

-- Rates: whoever sees billing, and each timekeeper their own.
create policy billing_rates_select on public.billing_rates for select to authenticated
  using ((select private.can_see_billing(workspace_id)) or (timekeeper_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id))));
-- Work: your own, or the matter's when you see billing and can open the matter.
create policy time_entries_select on public.time_entries for select to authenticated
  using ((timekeeper_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
         or (select private.can_see_invoice_on(workspace_id, matter_id)));
create policy expenses_select on public.expenses for select to authenticated
  using ((spent_by = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
         or (select private.can_see_invoice_on(workspace_id, matter_id)));
create policy timers_select on public.timers for select to authenticated
  using (user_id = (select auth.uid()));

-- Each entry and expense with its amount and where it stands with billing. Security invoker: the caller's own
-- access to time_entries and expenses decides the rows.
create view public.work_items with (security_invoker = true) as
  select 'time'::text as kind, e.id, e.workspace_id, e.matter_id, e.client_id, e.timekeeper_id as person_id,
         coalesce(nullif(p.display_name, ''), p.email, 'Former member') as person_name,
         e.work_date as day, e.minutes, null::integer as quantity, e.rate_cents,
         case when e.billable = 'billable'
              then private.line_amount_cents('time', e.minutes, null, e.rate_cents, s.time_increment_minutes) else 0 end as amount_cents,
         e.narrative as description, e.billable::text as billable, null::text as expense_type, null::text as receipt_path,
         case when w.invoice_id is null then 'unbilled' when w.invoice_status = 'draft' then 'on_draft' else 'billed' end as state,
         w.invoice_id, w.invoice_number, e.version, e.created_at
  from public.time_entries e
  join public.billing_settings s on s.workspace_id = e.workspace_id
  left join public.profiles p on p.id = e.timekeeper_id
  left join lateral private.work_invoice(e.id, null) w on true
  union all
  select 'expense', x.id, x.workspace_id, x.matter_id, x.client_id, x.spent_by,
         coalesce(nullif(p.display_name, ''), p.email, 'Former member'),
         x.incurred_on, null, x.quantity, x.unit_cents,
         case when x.billable then x.quantity * x.unit_cents else 0 end,
         x.description, case when x.billable then 'billable' else 'non_billable' end, x.expense_type, x.receipt_path,
         case when w.invoice_id is null then 'unbilled' when w.invoice_status = 'draft' then 'on_draft' else 'billed' end,
         w.invoice_id, w.invoice_number, x.version, x.created_at
  from public.expenses x
  left join public.profiles p on p.id = x.spent_by
  left join lateral private.work_invoice(null, x.id) w on true;
revoke all on public.work_items from anon;
grant select on public.work_items to authenticated;

-- ───────────────────────────── writing time ─────────────────────────────
-- Records or edits a time entry. A new entry (p_entry null) takes matter_id, and may take timekeeper_id (yours by
-- default; someone else's only for an admin or the owner), work_date (today on the firm's clock), minutes, narrative,
-- billable, rate_cents (only someone who sees billing may set it; otherwise the rate in force) and the codes. An edit
-- names the version it read; a key left out keeps what is there. Work on an invoice doesn't change.
create or replace function public.time_entry_save(p_entry uuid, p_version integer, p_fields jsonb)
returns public.time_entries language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  cur public.time_entries;
  ws uuid;
  v_matter uuid;
  v_keeper uuid;
  v_day date;
  v_rate bigint;
  m public.matters;
  saved public.time_entries;
begin
  p_fields := coalesce(p_fields, '{}'::jsonb);
  if jsonb_typeof(p_fields) <> 'object' then
    raise exception 'fields is an object' using errcode = 'check_violation';
  end if;
  if p_entry is not null then
    select * into cur from public.time_entries e where e.id = p_entry for update;
    if cur.id is null or not private.is_workspace_member(cur.workspace_id) then
      raise exception 'entry not found' using errcode = 'foreign_key_violation';
    end if;
    if not (cur.timekeeper_id = me or cur.created_by = me or private.is_workspace_admin(cur.workspace_id)) then
      raise exception 'someone else''s time is theirs to change' using errcode = 'insufficient_privilege';
    end if;
    if cur.version is distinct from p_version then
      raise exception 'this entry changed since it was read' using errcode = 'SP409';
    end if;
    if exists (select 1 from private.work_invoice(cur.id, null)) then
      raise exception 'work on an invoice does not change: remove it from the invoice first' using errcode = 'check_violation';
    end if;
    ws := cur.workspace_id;
  end if;

  v_matter := coalesce(nullif(p_fields ->> 'matter_id', '')::uuid, cur.matter_id);
  select * into m from public.matters mm where mm.id = v_matter;
  if m.id is null or (ws is not null and m.workspace_id <> ws) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  ws := m.workspace_id;
  if not private.records_time(ws) then
    raise exception 'staff record no time' using errcode = 'insufficient_privilege';
  end if;
  if not private.can_read_matter(m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;

  v_keeper := coalesce(nullif(p_fields ->> 'timekeeper_id', '')::uuid, cur.timekeeper_id, me);
  if v_keeper is distinct from coalesce(cur.timekeeper_id, me) and not private.is_workspace_admin(ws) then
    raise exception 'only an admin or the owner records someone else''s time' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = v_keeper) then
    raise exception 'the timekeeper is not in this firm' using errcode = 'foreign_key_violation';
  end if;
  v_day := coalesce(nullif(p_fields ->> 'work_date', '')::date, cur.work_date, private.billing_today(ws));

  -- The rate: as given, by someone who sees billing; else kept, unless the matter, timekeeper or day changed.
  if p_fields ? 'rate_cents' and private.can_see_billing(ws) then
    v_rate := (p_fields ->> 'rate_cents')::bigint;
  elsif cur.id is not null and cur.matter_id = v_matter and cur.timekeeper_id = v_keeper and cur.work_date = v_day then
    v_rate := cur.rate_cents;
  else
    v_rate := coalesce(private.rate_for(ws, v_keeper, v_matter, v_day), 0);
  end if;

  if cur.id is null then
    insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, narrative, billable,
                                     rate_cents, task_code, activity_code, created_by, created_at, updated_at)
    values (ws, v_matter, m.client_id, v_keeper, v_day, coalesce((p_fields ->> 'minutes')::integer, 0),
            coalesce(p_fields ->> 'narrative', ''), coalesce((p_fields ->> 'billable')::public.billable_kind, 'billable'),
            v_rate, nullif(p_fields ->> 'task_code', ''), nullif(p_fields ->> 'activity_code', ''), me,
            private.billing_now(ws), private.billing_now(ws))
    returning * into saved;
  else
    update public.time_entries e set
      matter_id = v_matter, client_id = m.client_id, timekeeper_id = v_keeper, work_date = v_day,
      minutes = case when p_fields ? 'minutes' then (p_fields ->> 'minutes')::integer else e.minutes end,
      narrative = case when p_fields ? 'narrative' then coalesce(p_fields ->> 'narrative', '') else e.narrative end,
      billable = case when p_fields ? 'billable' then (p_fields ->> 'billable')::public.billable_kind else e.billable end,
      rate_cents = v_rate,
      task_code = case when p_fields ? 'task_code' then nullif(p_fields ->> 'task_code', '') else e.task_code end,
      activity_code = case when p_fields ? 'activity_code' then nullif(p_fields ->> 'activity_code', '') else e.activity_code end,
      version = e.version + 1,
      updated_at = private.billing_now(ws)
    where e.id = cur.id
    returning * into saved;
  end if;
  return saved;
end;
$$;
revoke all on function public.time_entry_save(uuid, integer, jsonb) from public, anon;
grant execute on function public.time_entry_save(uuid, integer, jsonb) to authenticated, service_role;

create or replace function public.time_entry_delete(p_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cur public.time_entries;
begin
  select * into cur from public.time_entries e where e.id = p_entry for update;
  if cur.id is null or not private.is_workspace_member(cur.workspace_id) then
    raise exception 'entry not found' using errcode = 'foreign_key_violation';
  end if;
  if not (cur.timekeeper_id = (select auth.uid()) or cur.created_by = (select auth.uid()) or private.is_workspace_admin(cur.workspace_id)) then
    raise exception 'someone else''s time is theirs to delete' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from private.work_invoice(cur.id, null)) then
    raise exception 'work on an invoice does not change: remove it from the invoice first' using errcode = 'check_violation';
  end if;
  -- A line on a void invoice still names it, and keeps the record: such an entry stays.
  if exists (select 1 from public.invoice_lines l where l.time_entry_id = cur.id) then
    raise exception 'work that was on an invoice is kept on its record' using errcode = 'check_violation';
  end if;
  delete from public.time_entries e where e.id = cur.id;
end;
$$;
revoke all on function public.time_entry_delete(uuid) from public, anon;
grant execute on function public.time_entry_delete(uuid) to authenticated, service_role;

-- Records or edits an expense: matter_id, expense_type, description, quantity, unit_cents, billable, incurred_on
-- (today by default), receipt_path (<firm>/<expense>/<file>). Yours, or anyone's for an admin or the owner.
create or replace function public.expense_save(p_expense uuid, p_version integer, p_fields jsonb)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  cur public.expenses;
  ws uuid;
  v_matter uuid;
  m public.matters;
  saved public.expenses;
begin
  p_fields := coalesce(p_fields, '{}'::jsonb);
  if jsonb_typeof(p_fields) <> 'object' then
    raise exception 'fields is an object' using errcode = 'check_violation';
  end if;
  if p_expense is not null then
    select * into cur from public.expenses x where x.id = p_expense for update;
    if cur.id is null or not private.is_workspace_member(cur.workspace_id) then
      raise exception 'expense not found' using errcode = 'foreign_key_violation';
    end if;
    if not (cur.spent_by = me or cur.created_by = me or private.is_workspace_admin(cur.workspace_id)) then
      raise exception 'someone else''s expense is theirs to change' using errcode = 'insufficient_privilege';
    end if;
    if cur.version is distinct from p_version then
      raise exception 'this expense changed since it was read' using errcode = 'SP409';
    end if;
    -- A receipt can still be attached to work on a draft or an invoice; nothing else changes.
    if exists (select 1 from private.work_invoice(null, cur.id)) and (p_fields - 'receipt_path') <> '{}'::jsonb then
      raise exception 'work on an invoice does not change: remove it from the invoice first' using errcode = 'check_violation';
    end if;
    ws := cur.workspace_id;
  end if;

  v_matter := coalesce(nullif(p_fields ->> 'matter_id', '')::uuid, cur.matter_id);
  select * into m from public.matters mm where mm.id = v_matter;
  if m.id is null or (ws is not null and m.workspace_id <> ws) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  ws := m.workspace_id;
  if not private.records_time(ws) then
    raise exception 'staff record no expenses' using errcode = 'insufficient_privilege';
  end if;
  if not private.can_read_matter(m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;

  if cur.id is null then
    insert into public.expenses (workspace_id, matter_id, client_id, spent_by, incurred_on, expense_type, description, quantity,
                                 unit_cents, billable, created_by, created_at, updated_at)
    values (ws, v_matter, m.client_id, me, coalesce(nullif(p_fields ->> 'incurred_on', '')::date, private.billing_today(ws)),
            coalesce(nullif(p_fields ->> 'expense_type', ''), 'other'), coalesce(p_fields ->> 'description', ''),
            coalesce((p_fields ->> 'quantity')::integer, 1), coalesce((p_fields ->> 'unit_cents')::bigint, 0),
            coalesce((p_fields ->> 'billable')::boolean, true), me, private.billing_now(ws), private.billing_now(ws))
    returning * into saved;
    if p_fields ? 'receipt_path' then
      update public.expenses x set receipt_path = nullif(p_fields ->> 'receipt_path', '') where x.id = saved.id returning * into saved;
    end if;
  else
    update public.expenses x set
      matter_id = v_matter, client_id = m.client_id,
      incurred_on = case when p_fields ? 'incurred_on' then (p_fields ->> 'incurred_on')::date else x.incurred_on end,
      expense_type = case when p_fields ? 'expense_type' then p_fields ->> 'expense_type' else x.expense_type end,
      description = case when p_fields ? 'description' then coalesce(p_fields ->> 'description', '') else x.description end,
      quantity = case when p_fields ? 'quantity' then (p_fields ->> 'quantity')::integer else x.quantity end,
      unit_cents = case when p_fields ? 'unit_cents' then (p_fields ->> 'unit_cents')::bigint else x.unit_cents end,
      billable = case when p_fields ? 'billable' then (p_fields ->> 'billable')::boolean else x.billable end,
      receipt_path = case when p_fields ? 'receipt_path' then nullif(p_fields ->> 'receipt_path', '') else x.receipt_path end,
      version = x.version + 1,
      updated_at = private.billing_now(ws)
    where x.id = cur.id
    returning * into saved;
  end if;
  return saved;
end;
$$;
revoke all on function public.expense_save(uuid, integer, jsonb) from public, anon;
grant execute on function public.expense_save(uuid, integer, jsonb) to authenticated, service_role;

create or replace function public.expense_delete(p_expense uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cur public.expenses;
begin
  select * into cur from public.expenses x where x.id = p_expense for update;
  if cur.id is null or not private.is_workspace_member(cur.workspace_id) then
    raise exception 'expense not found' using errcode = 'foreign_key_violation';
  end if;
  if not (cur.spent_by = (select auth.uid()) or cur.created_by = (select auth.uid()) or private.is_workspace_admin(cur.workspace_id)) then
    raise exception 'someone else''s expense is theirs to delete' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.invoice_lines l where l.expense_id = cur.id) then
    raise exception 'work on an invoice does not change: remove it from the invoice first' using errcode = 'check_violation';
  end if;
  delete from public.expenses x where x.id = cur.id;
end;
$$;
revoke all on function public.expense_delete(uuid) from public, anon;
grant execute on function public.expense_delete(uuid) to authenticated, service_role;

-- ───────────────────────────── the timer ─────────────────────────────
-- The seconds a timer has run, now.
create or replace function private.timer_seconds(t public.timers)
returns integer language sql stable set search_path = '' as $$
  select t.elapsed_seconds + coalesce(greatest(0, extract(epoch from (now() - t.run_started_at)))::integer, 0);
$$;
revoke all on function private.timer_seconds(public.timers) from public, anon;
grant execute on function private.timer_seconds(public.timers) to authenticated, service_role;

-- Stops your timer into a time entry on its matter (at least a minute, at most a day). The narrative replaces the
-- timer's when given. Null when you have no timer.
create or replace function public.timer_stop(p_narrative text default null)
returns public.time_entries language plpgsql security definer set search_path = '' as $$
declare
  t public.timers;
  saved public.time_entries;
begin
  select * into t from public.timers x where x.user_id = (select auth.uid()) for update;
  if t.user_id is null then
    return null;
  end if;
  delete from public.timers x where x.user_id = t.user_id;
  saved := public.time_entry_save(null, null, jsonb_build_object(
    'matter_id', t.matter_id,
    'minutes', least(1440, greatest(1, ceil(private.timer_seconds(t) / 60.0)::integer)),
    'narrative', coalesce(p_narrative, t.narrative)));
  return saved;
end;
$$;
revoke all on function public.timer_stop(text) from public, anon;
grant execute on function public.timer_stop(text) to authenticated, service_role;

-- Starts your timer on a matter. One running already is stopped into an entry first.
create or replace function public.timer_start(p_matter uuid, p_narrative text default '')
returns public.timers language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
  t public.timers;
begin
  select * into m from public.matters mm where mm.id = p_matter;
  if m.id is null or not private.is_workspace_member(m.workspace_id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.records_time(m.workspace_id) then
    raise exception 'staff record no time' using errcode = 'insufficient_privilege';
  end if;
  if not private.can_read_matter(m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  perform public.timer_stop(null);
  insert into public.timers (user_id, workspace_id, matter_id, narrative, run_started_at, elapsed_seconds, started_at)
  values ((select auth.uid()), m.workspace_id, m.id, coalesce(p_narrative, ''), now(), 0, now())
  returning * into t;
  return t;
end;
$$;
revoke all on function public.timer_start(uuid, text) from public, anon;
grant execute on function public.timer_start(uuid, text) to authenticated, service_role;

create or replace function public.timer_pause()
returns public.timers language plpgsql security definer set search_path = '' as $$
declare
  t public.timers;
begin
  update public.timers x set elapsed_seconds = private.timer_seconds(x), run_started_at = null
  where x.user_id = (select auth.uid()) and x.run_started_at is not null
  returning * into t;
  return t;
end;
$$;
revoke all on function public.timer_pause() from public, anon;
grant execute on function public.timer_pause() to authenticated, service_role;

create or replace function public.timer_resume()
returns public.timers language plpgsql security definer set search_path = '' as $$
declare
  t public.timers;
begin
  update public.timers x set run_started_at = now()
  where x.user_id = (select auth.uid()) and x.run_started_at is null
  returning * into t;
  return t;
end;
$$;
revoke all on function public.timer_resume() from public, anon;
grant execute on function public.timer_resume() to authenticated, service_role;

-- Edits the running timer's narrative.
create or replace function public.timer_note(p_narrative text)
returns public.timers language plpgsql security definer set search_path = '' as $$
declare
  t public.timers;
begin
  update public.timers x set narrative = coalesce(p_narrative, '')
  where x.user_id = (select auth.uid())
  returning * into t;
  return t;
end;
$$;
revoke all on function public.timer_note(text) from public, anon;
grant execute on function public.timer_note(text) to authenticated, service_role;

create or replace function public.timer_discard()
returns void language sql security definer set search_path = '' as $$
  delete from public.timers x where x.user_id = (select auth.uid());
$$;
revoke all on function public.timer_discard() from public, anon;
grant execute on function public.timer_discard() to authenticated, service_role;

-- ───────────────────────────── lines that bill work ─────────────────────────────
-- Slice 1's line writer, now keeping each line's time_entry_id and expense_id. Work on a line must be on the
-- invoice's matter, billable or no-charge, and on no other invoice that isn't void; it is locked while it is.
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

  -- Who the draft's lines already name: someone who has since left the firm stays on the lines they worked.
  select coalesce(jsonb_object_agg(k.id, k.name), '{}'::jsonb) into kept
  from (select distinct on (l.timekeeper_id) l.timekeeper_id::text as id, l.timekeeper_name as name
        from public.invoice_lines l where l.invoice_id = p_invoice and l.timekeeper_id is not null
        order by l.timekeeper_id, l.position) k;
  delete from public.invoice_lines l where l.invoice_id = p_invoice;
  insert into public.invoice_lines
    (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description, minutes, quantity,
     rate_cents, amount_cents, task_code, activity_code, time_entry_id, expense_id)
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
         private.line_amount_cents(k.kind,
           case when k.kind = 'time' then coalesce((x.line ->> 'minutes')::integer, 0) end,
           case when k.kind <> 'time' then coalesce((x.line ->> 'quantity')::integer, 1) end,
           coalesce((x.line ->> 'rate_cents')::bigint, 0), step),
         nullif(x.line ->> 'task_code', ''), nullif(x.line ->> 'activity_code', ''),
         nullif(x.line ->> 'time_entry_id', '')::uuid, nullif(x.line ->> 'expense_id', '')::uuid
  from jsonb_array_elements(p_lines) with ordinality as x(line, ord)
  cross join lateral (select (x.line ->> 'kind')::public.invoice_line_kind as kind) k
  -- A timekeeper is a member of the firm, someone the draft already names, or nobody.
  left join public.workspace_members tk
    on tk.workspace_id = inv.workspace_id and tk.user_id = nullif(x.line ->> 'timekeeper_id', '')::uuid;
  perform private.total_invoice(p_invoice);
end;
$$;
revoke all on function private.write_invoice_lines(uuid, jsonb) from public, anon;
grant execute on function private.write_invoice_lines(uuid, jsonb) to authenticated, service_role;

-- A duplicate of a void invoice bills its work again: a line keeps its time entry or expense when that work isn't
-- on another live invoice (the entries are locked first, as write_invoice_lines locks them, so two duplicates can't
-- both claim it). Otherwise the line is copied without its work, as Slice 1 copied every line, and the work stays
-- where it is. Without this, the copy would bill the hours while the work still read as unbilled.
create or replace function public.invoice_duplicate(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  src public.invoices;
  s public.billing_settings;
  inv public.invoices;
begin
  select * into src from public.invoices i where i.id = p_invoice;
  if src.id is null or not private.can_see_invoice_on(src.workspace_id, src.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  select * into s from public.billing_settings b where b.workspace_id = src.workspace_id;
  perform 1 from public.time_entries t
    where t.id in (select l.time_entry_id from public.invoice_lines l where l.invoice_id = src.id) order by t.id for update;
  perform 1 from public.expenses x
    where x.id in (select l.expense_id from public.invoice_lines l where l.invoice_id = src.id) order by x.id for update;
  insert into public.invoices (workspace_id, client_id, matter_id, approval, terms, memo, footer, discount_kind, discount_value,
                               duplicate_of, created_by, created_at, updated_at)
  values (src.workspace_id, src.client_id, src.matter_id,
          case when s.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end,
          src.terms, src.memo, src.footer, src.discount_kind, src.discount_value, src.id, (select auth.uid()),
          private.billing_now(src.workspace_id), private.billing_now(src.workspace_id))
  returning * into inv;
  insert into public.invoice_recipients (invoice_id, workspace_id, position, kind, name, email)
  select inv.id, inv.workspace_id, r.position, r.kind, r.name, r.email from public.invoice_recipients r where r.invoice_id = src.id;
  insert into public.invoice_lines (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description,
                                    minutes, quantity, rate_cents, amount_cents, task_code, activity_code, time_entry_id, expense_id)
  select inv.id, inv.workspace_id, l.position, l.kind, l.entry_date, l.timekeeper_id, l.timekeeper_name, l.description,
         l.minutes, l.quantity, l.rate_cents,
         private.line_amount_cents(l.kind, l.minutes, l.quantity, l.rate_cents, s.time_increment_minutes),
         l.task_code, l.activity_code,
         case when l.time_entry_id is not null and not exists (select 1 from private.work_invoice(l.time_entry_id, null)) then l.time_entry_id end,
         case when l.expense_id is not null and not exists (select 1 from private.work_invoice(null, l.expense_id)) then l.expense_id end
  from public.invoice_lines l where l.invoice_id = src.id;
  perform private.total_invoice(inv.id);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'created', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('duplicate_of', src.id, 'duplicate_of_number', src.number));
  select * into inv from public.invoices i where i.id = inv.id;
  return inv;
end;
$$;
revoke all on function public.invoice_duplicate(uuid) from public, anon;
grant execute on function public.invoice_duplicate(uuid) to authenticated, service_role;

-- ───────────────────────────── storage ─────────────────────────────
-- A private bucket for expense receipts. No member policies: the server reads and writes after checking who asks.
do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage')
    and exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets')
  then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('receipts', 'receipts', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg', 'image/heic', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end;
$$;
