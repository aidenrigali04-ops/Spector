-- M5 Invoicing, Slice 5d: task and activity codes (UTBMS) that people choose.
--
-- What the database keeps true:
--
-- 1. A draft's line has the codes it names, and none when it names none. A line that says nothing about codes, as a billing
--    run's, has the ones its time was recorded with.
-- 2. Whether a matter's time is asked for codes: litigation and bankruptcy, and any matter of a client with a LEDES client
--    code. Whoever can open the matter may ask; they don't see the code itself.
-- 3. A time entry can say which meeting it was logged from: one on its own matter, that the person can open. Once either
--    of them is on another matter, it no longer does.
--
-- It replaces two functions: private.write_invoice_lines (from 20261228001550) and public.time_entry_save (from
-- 20261224005450).

-- Every table this changes, at once and before anything else, as 20261228001037 does.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.time_entries in access exclusive mode;
      lock table public.meeting_sessions in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── the meeting an entry came from ─────────────────────────────
alter table public.time_entries add column meeting_id uuid references public.meeting_sessions (id) on delete set null;
create index time_entries_meeting_idx on public.time_entries (meeting_id);

-- However an entry moves (its sheet, a draft's line), it leaves its meeting behind.
create or replace function private.time_leaves_meeting()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.meeting_id := null;
  return new;
end;
$$;
revoke all on function private.time_leaves_meeting() from public, anon, authenticated;
create trigger time_entries_leave_meeting before update of matter_id on public.time_entries
  for each row when (new.matter_id is distinct from old.matter_id and new.meeting_id is not null)
  execute function private.time_leaves_meeting();

-- And a meeting that is filed under another matter leaves its time behind.
create or replace function private.meeting_leaves_time()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.time_entries e set meeting_id = null where e.meeting_id = new.id and e.matter_id is distinct from new.matter_id;
  return null;
end;
$$;
revoke all on function private.meeting_leaves_time() from public, anon, authenticated;
create trigger meeting_sessions_leave_time after update of matter_id on public.meeting_sessions
  for each row when (new.matter_id is distinct from old.matter_id)
  execute function private.meeting_leaves_time();

-- ───────────────────────────── whether a matter's time takes codes ─────────────────────────────
create or replace function private.matter_takes_codes(p_matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matters m
    where m.id = p_matter and (not private.is_member_session() or private.can_read_matter(m.id))
      and (coalesce(m.practice_area, '') ~* '(litigat|bankrupt)'
           or exists (select 1 from public.matters x join public.matter_billing b on b.matter_id = x.id
                      where x.client_id = m.client_id and b.ledes_client_code is not null))
  );
$$;
revoke all on function private.matter_takes_codes(uuid) from public, anon;
grant execute on function private.matter_takes_codes(uuid) to authenticated, service_role;

-- ───────────────────────────── a draft's lines ─────────────────────────────
-- As 20261228001550 has it, but for the two codes.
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
         -- A line that names its codes has those, none included. One that says nothing has the ones its time was recorded with.
         case when x.line ? 'task_code' then nullif(x.line ->> 'task_code', '') else w.task_code end,
         case when x.line ? 'activity_code' then nullif(x.line ->> 'activity_code', '') else w.activity_code end,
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
revoke all on function private.write_invoice_lines(uuid, jsonb) from public, anon;
grant execute on function private.write_invoice_lines(uuid, jsonb) to authenticated, service_role;

-- ───────────────────────────── a time entry ─────────────────────────────
-- As 20261224005450 has it, and the meeting.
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
  v_meeting uuid := nullif(p_fields ->> 'meeting_id', '')::uuid;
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

  -- The meeting it was logged from: one they can open, on this matter. It is said once, when the entry is made.
  if cur.id is null and v_meeting is not null
     and not (private.can_read_meeting(v_meeting) and exists (select 1 from public.meeting_sessions s where s.id = v_meeting and s.matter_id = v_matter)) then
    raise exception 'meeting not found' using errcode = 'foreign_key_violation';
  end if;

  if cur.id is null then
    insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, narrative, billable,
                                     rate_cents, task_code, activity_code, meeting_id, created_by, created_at, updated_at)
    values (ws, v_matter, m.client_id, v_keeper, v_day, coalesce((p_fields ->> 'minutes')::integer, 0),
            coalesce(p_fields ->> 'narrative', ''), coalesce((p_fields ->> 'billable')::public.billable_kind, 'billable'),
            v_rate, nullif(p_fields ->> 'task_code', ''), nullif(p_fields ->> 'activity_code', ''), v_meeting, me,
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
