-- M5 Invoicing, Slice 6c: time from the person's own day.
--
-- What the database keeps true:
--
-- 1. A time entry can say what it was logged from: a meeting, an event, a call or meeting written in Clients, a document,
--    an agreement or a task. It keeps the kind, the id and the day, and nothing it says: whoever reads the entry may not be
--    able to open what it came from.
-- 2. It is the person's own time, on the matter that thing is on, in the same firm, and they can open it. That is asked
--    once, when the entry is made.
-- 3. A person logs one entry from the same thing on the same day, whatever two tabs do at once: the index below says so.
--    The day is the day it was suggested for and stays when the entry's own date is changed, so moving an entry never
--    runs into another.
--
-- What happens after:
--
-- - The entry is deleted: its row goes, so the thing is suggested again.
-- - The thing is deleted, or goes to another matter: the entry stays as it is, and there is nothing to suggest. An id is kept
--   with no foreign key for that. (An entry's meeting, 20261228001570, still follows its own rule.)
-- - The entry goes to another matter: it still says what it is from, so the same work isn't suggested a second time.
-- - The entry becomes someone else's: it no longer says so. It was that person's day, and the other may have their own.
--
-- It replaces one function: public.time_entry_save (from 20261228001570), which keeps its signature.

-- The table this changes, before anything else, as 20261228001037 does.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.time_entries in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'This table is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── what an entry was logged from ─────────────────────────────
alter table public.time_entries
  add column from_kind text check (from_kind in ('meeting', 'event', 'activity', 'document', 'agreement', 'task')),
  add column from_id uuid,
  add column from_day date,
  add constraint time_entries_from check (num_nonnulls(from_kind, from_id, from_day) in (0, 3));
create unique index time_entries_from_once on public.time_entries (timekeeper_id, from_kind, from_id, from_day) where from_kind is not null;

create or replace function private.time_leaves_its_day()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.from_kind := null;
  new.from_id := null;
  new.from_day := null;
  return new;
end;
$$;
revoke all on function private.time_leaves_its_day() from public, anon, authenticated;
create trigger time_entries_leave_day before update of timekeeper_id on public.time_entries
  for each row when (new.timekeeper_id is distinct from old.timekeeper_id and new.from_kind is not null)
  execute function private.time_leaves_its_day();

-- Whether whoever asks can open this, and it is on this matter of this firm. False for anything else, a matter they
-- can't open included, so it tells nobody that something exists.
create or replace function private.time_from_ok(p_kind text, p_id uuid, ws uuid, p_matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws) and private.can_read_matter(p_matter) and case p_kind
    when 'meeting' then private.can_read_meeting(p_id)
      and exists (select 1 from public.meeting_sessions s where s.id = p_id and s.workspace_id = ws and s.matter_id = p_matter)
    when 'event' then private.can_open_record('event', p_id)
      and exists (select 1 from public.events e where e.id = p_id and e.workspace_id = ws and e.matter_id = p_matter and e.deleted_at is null)
    -- A call or a meeting written in Clients is the time of whoever wrote it.
    when 'activity' then exists (
      select 1 from public.activities a
      where a.id = p_id and a.workspace_id = ws and a.matter_id = p_matter and a.kind in ('call', 'meeting') and a.deleted_at is null
        and a.created_by = (select auth.uid()) and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id))
    when 'document' then private.can_open_record('document', p_id)
      and exists (select 1 from public.documents d where d.id = p_id and d.workspace_id = ws and d.matter_id = p_matter and d.deleted_at is null)
    when 'agreement' then exists (
      select 1 from public.agreements a
      where a.id = p_id and a.workspace_id = ws and a.matter_id = p_matter and a.deleted_at is null
        and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id))
    when 'task' then private.can_see_task(p_id)
      and exists (select 1 from public.tasks t where t.id = p_id and t.workspace_id = ws and t.matter_id = p_matter)
    else false
  end;
$$;
revoke all on function private.time_from_ok(text, uuid, uuid, uuid) from public, anon;
grant execute on function private.time_from_ok(text, uuid, uuid, uuid) to authenticated, service_role;

-- ───────────────────────────── recording it ─────────────────────────────
-- As in 20261228001570, and it takes what the entry was logged from.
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
  v_from text := nullif(p_fields ->> 'from_kind', '');
  v_from_id uuid := nullif(p_fields ->> 'from_id', '')::uuid;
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

  -- What it was logged from: something of their own day on this matter, that they can open. It is said once, when the
  -- entry is made. From a meeting, it is the entry's meeting too.
  if cur.id is null and (v_from is not null or v_from_id is not null) then
    if v_keeper is distinct from me or not coalesce(private.time_from_ok(v_from, v_from_id, ws, v_matter), false) then
      raise exception 'what this time is from was not found' using errcode = 'foreign_key_violation';
    end if;
    if v_from = 'meeting' then v_meeting := v_from_id; end if;
  end if;

  -- The meeting it was logged from: one they can open, on this matter. It is said once, when the entry is made.
  if cur.id is null and v_meeting is not null
     and not (private.can_read_meeting(v_meeting) and exists (select 1 from public.meeting_sessions s where s.id = v_meeting and s.matter_id = v_matter)) then
    raise exception 'meeting not found' using errcode = 'foreign_key_violation';
  end if;

  if cur.id is null then
    insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, narrative, billable,
                                     rate_cents, task_code, activity_code, meeting_id, from_kind, from_id, from_day, created_by, created_at, updated_at)
    values (ws, v_matter, m.client_id, v_keeper, v_day, coalesce((p_fields ->> 'minutes')::integer, 0),
            coalesce(p_fields ->> 'narrative', ''), coalesce((p_fields ->> 'billable')::public.billable_kind, 'billable'),
            v_rate, nullif(p_fields ->> 'task_code', ''), nullif(p_fields ->> 'activity_code', ''), v_meeting, v_from, v_from_id, case when v_from is not null then v_day end, me,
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
