-- M2 Calendar, slice 7b: an amended scheduling order, entered by hand (master reference W08). Synthetic data only.
--
-- 1. Someone who can read a matter prepares a group: the order's name and date, the order it amends (in words, until
--    the records store), whether it supersedes or adds, and for each event or deadline on the matter that moves, its
--    old date and new one, plus any new deadlines. Unchanged ones aren't listed.
-- 2. Someone who may change every event in the group (its organizer, or a deadline's responsible or backup attorney)
--    approves it. It applies in one transaction or not at all. An event changed since the group was prepared keeps
--    the group pending, and says which. A rejected group changes nothing.
-- 3. Groups and their rows are kept: the matter's history of orders. Only these functions write them.

-- ───────────────────────────── 1. the tables ─────────────────────────────
create table public.schedule_changes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  order_title text not null check (length(btrim(order_title)) between 1 and 300),
  order_date date not null,
  -- The order it amends, named in words until the records store can link it.
  amends text check (amends is null or length(btrim(amends)) between 1 and 300),
  kind text not null check (kind in ('supersedes', 'adds')),
  prepared_by uuid references auth.users (id) on delete set null,
  state text not null default 'pending' check (state in ('pending', 'applied', 'rejected')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decided_note text check (decided_note is null or length(btrim(decided_note)) between 1 and 500),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  unique (id, workspace_id),
  check ((state = 'pending') = (decided_at is null)),
  check (decided_note is null or state = 'rejected')
);
create index schedule_changes_matter_idx on public.schedule_changes (matter_id, workspace_id, created_at desc);
create index schedule_changes_workspace_idx on public.schedule_changes (workspace_id);
create index schedule_changes_prepared_by_idx on public.schedule_changes (prepared_by) where prepared_by is not null;
create index schedule_changes_decided_by_idx on public.schedule_changes (decided_by) where decided_by is not null;

create table public.schedule_change_rows (
  id uuid primary key default gen_random_uuid(),
  change_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- A new deadline the order adds; else an event on the matter that moves.
  adds boolean not null,
  -- The event that moves (null once it's purged from the trash); the one a new row made, once applied.
  event_id uuid,
  new_event_id uuid,
  -- The event's title when the group was prepared, or the new deadline's.
  title text not null check (length(btrim(title)) between 1 and 300),
  old_date date,
  new_date date not null,
  -- The event as it was when the group was prepared (the md5 of its row): any change since keeps the group pending.
  seen text check (seen is null or seen ~ '^[0-9a-f]{32}$'),
  position smallint not null,
  foreign key (change_id, workspace_id) references public.schedule_changes (id, workspace_id) on delete cascade,
  foreign key (event_id, workspace_id) references public.events (id, workspace_id) on delete set null (event_id),
  foreign key (new_event_id, workspace_id) references public.events (id, workspace_id) on delete set null (new_event_id),
  check (adds = (old_date is null)),
  check (adds = (seen is null)),
  check (not adds or event_id is null),
  check (adds or new_event_id is null),
  check (old_date is null or old_date <> new_date)
);
create index schedule_change_rows_change_idx on public.schedule_change_rows (change_id, workspace_id, position);
create index schedule_change_rows_workspace_idx on public.schedule_change_rows (workspace_id);
create index schedule_change_rows_event_idx on public.schedule_change_rows (event_id, workspace_id) where event_id is not null;
create index schedule_change_rows_new_event_idx on public.schedule_change_rows (new_event_id, workspace_id) where new_event_id is not null;

alter table public.schedule_changes enable row level security;
alter table public.schedule_change_rows enable row level security;
revoke all on public.schedule_changes, public.schedule_change_rows from anon, authenticated;
grant select on public.schedule_changes, public.schedule_change_rows to authenticated;
grant all on public.schedule_changes, public.schedule_change_rows to service_role;

-- Read while the matter is: a wall hides its orders too.
create policy schedule_changes_select on public.schedule_changes for select to authenticated
  using ((select private.can_see_linked(workspace_id, null, matter_id)));
create policy schedule_change_rows_select on public.schedule_change_rows for select to authenticated
  using (exists (select 1 from public.schedule_changes c where c.id = change_id));

-- ───────────────────────────── 2. preparing ─────────────────────────────
-- Whether this person may change this event: its organizer, or a deadline's responsible or backup attorney. Always
-- true or false: a deadline with no backup, or no one signed in, is false, never null (a null here once let a refused
-- event through `not may_change_event(...)`).
create or replace function private.may_change_event(e public.events, who uuid)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(e.organizer_id = who or (e.kind = 'deadline' and (e.responsible_id = who or e.backup_id = who)), false);
$$;
revoke all on function private.may_change_event(public.events, uuid) from public, anon;
grant execute on function private.may_change_event(public.events, uuid) to authenticated, service_role;

-- Prepares a group on a matter the person can read. `changes` lists {"event": id, "date": "YYYY-MM-DD"} for an event
-- that moves and {"title": text, "date": …} for a new deadline. An event listed at its own date is left out: it
-- isn't changing. Returns the group's id.
create or replace function public.prepare_schedule_change(
  target_matter uuid, title text, ordered date, amends text, kind text, changes jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  m public.matters;
  change uuid;
  item jsonb;
  e public.events;
  day date;
  was date;
  n smallint := 0;
  seen uuid[] := '{}';
begin
  select * into m from public.matters where id = target_matter and deleted_at is null;
  if me is null or not found or not private.is_workspace_member(m.workspace_id)
     or not private.can_see_linked(m.workspace_id, null, m.id) then
    raise exception 'That matter isn''t there.' using errcode = 'no_data_found';
  end if;
  if nullif(btrim(title), '') is null then
    raise exception 'Name the order.' using errcode = 'check_violation';
  end if;
  if ordered is null then
    raise exception 'Give the order''s date.' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 200 then
    raise exception 'List up to 200 changes.' using errcode = 'check_violation';
  end if;

  insert into public.schedule_changes (workspace_id, matter_id, order_title, order_date, amends, kind, prepared_by)
  values (m.workspace_id, m.id, btrim(title), ordered, nullif(btrim(amends), ''), kind, me)
  returning id into change;

  for item in select value from jsonb_array_elements(changes) loop
    begin
      day := (item ->> 'date')::date;
    exception when others then
      day := null;
    end;
    if day is null then
      raise exception 'Give each change its new date.' using errcode = 'check_violation';
    end if;
    if item ? 'event' then
      select * into e from public.events
      where id = (item ->> 'event')::uuid and workspace_id = m.workspace_id and deleted_at is null;
      if not found or e.matter_id is distinct from m.id
         or not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id) then
        raise exception 'An event listed isn''t on this matter.' using errcode = 'check_violation';
      end if;
      if e.recurrence is not null or e.series_id is not null then
        raise exception '% repeats: change it on the calendar.', e.title using errcode = 'check_violation';
      end if;
      if e.id = any (seen) then
        raise exception '% is listed twice.', e.title using errcode = 'check_violation';
      end if;
      seen := seen || e.id;
      was := private.deadline_due(e);
      if was <> day then
        n := n + 1;
        insert into public.schedule_change_rows (change_id, workspace_id, adds, event_id, title, old_date, new_date, seen, position)
        values (change, m.workspace_id, false, e.id, e.title, was, day, md5(e::text), n);
      end if;
    else
      if nullif(btrim(item ->> 'title'), '') is null or length(btrim(item ->> 'title')) > 300 then
        raise exception 'Name each new deadline, in up to 300 characters.' using errcode = 'check_violation';
      end if;
      n := n + 1;
      insert into public.schedule_change_rows (change_id, workspace_id, adds, title, new_date, position)
      values (change, m.workspace_id, true, btrim(item ->> 'title'), day, n);
    end if;
  end loop;
  if n = 0 then
    raise exception 'Nothing changes: give at least one new date or new deadline.' using errcode = 'check_violation';
  end if;
  return change;
end;
$$;
revoke all on function public.prepare_schedule_change(uuid, text, date, text, text, jsonb) from public, anon;
grant execute on function public.prepare_schedule_change(uuid, text, date, text, text, jsonb) to authenticated, service_role;

-- ───────────────────────────── 3. deciding ─────────────────────────────
-- A pending group the person can read, locked; refused otherwise.
create or replace function private.pending_schedule_change(target uuid)
returns public.schedule_changes language plpgsql security definer set search_path = '' as $$
declare
  c public.schedule_changes;
begin
  -- Seen first, then locked: someone who can't see the order can't hold its lock either.
  select * into c from public.schedule_changes where id = target;
  if (select auth.uid()) is null or not found or not private.can_see_linked(c.workspace_id, null, c.matter_id) then
    raise exception 'That order isn''t there.' using errcode = 'no_data_found';
  end if;
  select * into c from public.schedule_changes where id = target for update;
  if c.state <> 'pending' then
    raise exception 'That order was already %.', c.state using errcode = 'object_not_in_prerequisite_state';
  end if;
  return c;
end;
$$;
revoke all on function private.pending_schedule_change(uuid) from public, anon;
grant execute on function private.pending_schedule_change(uuid) to authenticated, service_role;

-- The titles of the group's events this person may not change, in order. Nothing for a group the caller can't see,
-- so it names no event across a wall.
create or replace function private.schedule_change_refused(target uuid, who uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r.title order by r.position), '{}')
  from public.schedule_change_rows r
  join public.schedule_changes c on c.id = r.change_id
  left join public.events e on e.id = r.event_id
  where r.change_id = target and not r.adds and (e.id is null or not private.may_change_event(e, who))
    and private.can_see_linked(c.workspace_id, null, c.matter_id);
$$;
revoke all on function private.schedule_change_refused(uuid, uuid) from public, anon;
grant execute on function private.schedule_change_refused(uuid, uuid) to authenticated, service_role;

-- Applies every row of a pending group, or none. Refuses someone who may not change every event in it, and a group
-- whose events changed since it was prepared (it stays pending). Moved deadlines lose a count they no longer keep
-- and, being critical, wait for their check again (7a). New deadlines are the approver's. Returns how many rows.
create or replace function public.apply_schedule_change(target uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.schedule_changes;
  r public.schedule_change_rows;
  e public.events;
  refused text[];
  changed text[] := '{}';
  shift integer;
  made uuid;
  n integer := 0;
begin
  c := private.pending_schedule_change(target);
  refused := private.schedule_change_refused(target, me);
  if cardinality(refused) > 0 then
    raise exception 'Only someone who may change every event approves the order. You may not change: %.', array_to_string(refused, ', ')
      using errcode = 'insufficient_privilege';
  end if;
  -- Lock every event first, then see what changed since the group was prepared.
  perform 1 from public.events where id in (select event_id from public.schedule_change_rows where change_id = target) for update;
  select coalesce(array_agg(r2.title order by r2.position), '{}') into changed
  from public.schedule_change_rows r2 left join public.events e2 on e2.id = r2.event_id
  where r2.change_id = target and not r2.adds
    and (e2.id is null or e2.deleted_at is not null or md5(e2::text) is distinct from r2.seen);
  if cardinality(changed) > 0 then
    raise exception 'Changed since the order was prepared: %. Prepare it again.', array_to_string(changed, ', ')
      using errcode = 'serialization_failure';
  end if;

  for r in select * from public.schedule_change_rows where change_id = target order by position loop
    if r.adds then
      insert into public.events (workspace_id, kind, title, matter_id, organizer_id, created_by, all_day, start_date, end_date, time_zone, responsible_id)
      select c.workspace_id, 'deadline', r.title, c.matter_id, me, me, true, r.new_date, r.new_date + 1, w.timezone, me
      from public.workspaces w where w.id = c.workspace_id
      returning id into made;
      update public.schedule_change_rows set new_event_id = made where id = r.id;
    else
      select * into e from public.events where id = r.event_id;
      shift := r.new_date - r.old_date;
      if e.all_day then
        update public.events set start_date = start_date + shift, end_date = end_date + shift where id = e.id;
      else
        update public.events
        set starts_at = ((starts_at at time zone time_zone) + make_interval(days => shift)) at time zone time_zone,
            ends_at = ((ends_at at time zone time_zone) + make_interval(days => shift)) at time zone time_zone
        where id = e.id;
      end if;
    end if;
    n := n + 1;
  end loop;

  update public.schedule_changes set state = 'applied', decided_by = me, decided_at = now() where id = target;
  insert into public.audit_events (workspace_id, actor_id, action, matter_id, summary, target_type, target_id, detail)
  values (c.workspace_id, me, 'event.schedule_change_applied', c.matter_id,
    left(format('Applied %s: %s %s', c.order_title, n, case when n = 1 then 'change' else 'changes' end), 500),
    'schedule_change', c.id::text, jsonb_build_object('order', c.order_title, 'rows', n));
  return n;
end;
$$;
revoke all on function public.apply_schedule_change(uuid) from public, anon;
grant execute on function public.apply_schedule_change(uuid) to authenticated, service_role;

-- Rejects a pending group, with an optional reason: its preparer withdraws it, or someone who may approve it turns it
-- down. Nothing on the calendar changes, and the old dates' reminders keep running.
create or replace function public.reject_schedule_change(target uuid, reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.schedule_changes;
begin
  c := private.pending_schedule_change(target);
  if c.prepared_by is distinct from me and cardinality(private.schedule_change_refused(target, me)) > 0 then
    raise exception 'Only whoever prepared the order, or someone who may approve it, rejects it.' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(reason)) > 500 then
    raise exception 'Keep the reason to 500 characters.' using errcode = 'check_violation';
  end if;
  update public.schedule_changes
  set state = 'rejected', decided_by = me, decided_at = now(), decided_note = nullif(btrim(reason), '')
  where id = target;
  insert into public.audit_events (workspace_id, actor_id, action, matter_id, summary, target_type, target_id, detail)
  values (c.workspace_id, me, 'event.schedule_change_rejected', c.matter_id, left(format('Rejected %s', c.order_title), 500),
    'schedule_change', c.id::text, jsonb_strip_nulls(jsonb_build_object('order', c.order_title, 'reason', nullif(btrim(reason), ''))));
end;
$$;
revoke all on function public.reject_schedule_change(uuid, text) from public, anon;
grant execute on function public.reject_schedule_change(uuid, text) to authenticated, service_role;
