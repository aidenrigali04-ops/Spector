-- M2 Calendar (Google Calendar), slice 3, task 1 (docs/phases/m2-calendar.md): deadlines.
--
-- 1. A deadline has a responsible attorney (its organizer unless someone else is named), usually a backup, the rule
--    it comes from and the trigger it counts from (a name, a date and, when it was counted, how many days). Only a
--    deadline has these. Marking it done stamps who and when, from the database; deleting it needs a reason.
-- 2. The responsible and backup attorneys change a deadline, as its organizer can.
-- 3. Reminders: an hourly job tells both attorneys at 7, 3 and 1 days before and on the morning itself (from 7 AM on
--    the firm's clock), sending the most urgent reminder not yet sent, once. deadline_reminders keeps what was sent;
--    moving the date starts again. Reminders are notices of their own kind, readable while the deadline is.
-- 4. Marking done, reopening, deleting (with its reason) and restoring a deadline go to the audit log.

-- ───────────────────────────── 1. the deadline's fields ─────────────────────────────
alter table public.events
  add column responsible_id uuid references auth.users (id),
  add column backup_id uuid references auth.users (id),
  add column rule text check (rule is null or length(btrim(rule)) between 1 and 500),
  add column trigger_event text check (trigger_event is null or length(btrim(trigger_event)) between 1 and 200),
  add column trigger_date date,
  add column count_days integer check (count_days is null or (count_days between -999 and 999 and count_days <> 0)),
  add column done_at timestamptz,
  add column done_by uuid references auth.users (id),
  add column deleted_reason text check (deleted_reason is null or length(btrim(deleted_reason)) between 1 and 500);
create index events_responsible_idx on public.events (responsible_id) where responsible_id is not null;
create index events_backup_idx on public.events (backup_id) where backup_id is not null;
create index events_done_by_idx on public.events (done_by) where done_by is not null;
create index events_trigger_idx on public.events (matter_id, trigger_date) where kind = 'deadline' and trigger_date is not null and deleted_at is null;

-- Deadlines written before this: their organizer is responsible, and a deleted one keeps a reason.
update public.events set responsible_id = organizer_id where kind = 'deadline';
update public.events set deleted_reason = 'Deleted before reasons were asked' where kind = 'deadline' and deleted_at is not null;

alter table public.events
  add constraint events_deadline_only check (
    kind = 'deadline' or (
      responsible_id is null and backup_id is null and rule is null and trigger_event is null and trigger_date is null
      and count_days is null and done_at is null and done_by is null
    )
  ),
  add constraint events_deadline_responsible check (kind <> 'deadline' or responsible_id is not null),
  add constraint events_deadline_backup check (backup_id is null or backup_id <> responsible_id),
  add constraint events_deadline_trigger check ((trigger_event is null) = (trigger_date is null) and (count_days is null or trigger_date is not null)),
  add constraint events_deadline_done check ((done_at is null) = (done_by is null)),
  add constraint events_deadline_reason check (kind <> 'deadline' or deleted_at is null or deleted_reason is not null),
  -- A private event is its organizer's alone to read, so a deadline that names anyone else can't be private.
  add constraint events_private_deadline check (
    kind <> 'deadline' or visibility <> 'private' or (responsible_id = organizer_id and backup_id is null)
  );

create trigger events_responsible_member before insert or update of responsible_id, workspace_id on public.events
  for each row execute function private.require_firm_member('responsible_id', 'events_responsible_id_fkey');
create trigger events_backup_member before insert or update of backup_id, workspace_id on public.events
  for each row execute function private.require_firm_member('backup_id', 'events_backup_id_fkey');

-- Before each write, after check_event: a deadline's responsible attorney defaults to its organizer; another kind
-- loses the deadline's stamps; done is stamped by the database, never the request; a move to another day drops the
-- count it no longer keeps; a deletion carries its reason, which a restore clears and nothing else changes.
create or replace function private.check_deadline()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if new.kind <> 'deadline' then
    new.done_at := null;
    new.done_by := null;
    new.deleted_reason := null;
    return new;
  end if;
  new.responsible_id := coalesce(new.responsible_id, new.organizer_id);
  if tg_op = 'INSERT' then
    -- A member creates a deadline open. (A write with no one behind it, the seed, may set both stamps.)
    if me is not null and (new.done_at is not null or new.done_by is not null) then
      raise exception 'A deadline is created open.' using errcode = 'check_violation';
    end if;
    new.deleted_reason := null;
    return new;
  end if;

  if new.done_at is distinct from old.done_at then
    if new.done_at is null then
      new.done_by := null;
    elsif old.done_at is null then
      new.done_at := now();
      new.done_by := coalesce(me, new.done_by);
    else
      new.done_at := old.done_at;
      new.done_by := old.done_by;
    end if;
  elsif new.done_by is distinct from old.done_by and (old.kind = 'deadline' or new.done_by is not null) then
    raise exception 'Who marked a deadline done can''t be changed.' using errcode = 'insufficient_privilege';
  end if;

  -- Moved to another day with the same count and trigger date (a drag, a typed date), it no longer counts from them.
  if new.count_days is not null and new.count_days = old.count_days and new.trigger_date = old.trigger_date
     and private.deadline_due(new) is distinct from private.deadline_due(old) then
    new.count_days := null;
  end if;

  if new.deleted_at is null then
    new.deleted_reason := null;
  elsif old.deleted_at is null then
    new.deleted_reason := nullif(btrim(new.deleted_reason), '');
    if new.deleted_reason is null then
      raise exception 'Say why the deadline is being deleted.' using errcode = 'check_violation';
    end if;
  elsif new.deleted_reason is distinct from old.deleted_reason then
    raise exception 'Why a deadline was deleted can''t be changed.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function private.check_deadline() from public, anon, authenticated;
create trigger events_deadline_check before insert or update on public.events
  for each row execute function private.check_deadline();

-- ───────────────────────────── 2. who changes a deadline ─────────────────────────────
drop policy events_update on public.events;
create policy events_update on public.events for update to authenticated
  using (
    (organizer_id = (select auth.uid()) or (kind = 'deadline' and (select auth.uid()) in (responsible_id, backup_id)))
    and (select private.can_see_linked(workspace_id, client_id, matter_id))
  )
  with check (
    (organizer_id = (select auth.uid()) or (kind = 'deadline' and (select auth.uid()) in (responsible_id, backup_id)))
    and (select private.can_see_linked(workspace_id, client_id, matter_id))
  );

-- ───────────────────────────── 3. reminders ─────────────────────────────
-- One row per reminder sent: the deadline, to whom, and at which stage (7, 3, 1 or 0 days before). Kept for the job
-- alone: members read and write none of it.
create table public.deadline_reminders (
  event_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  stage smallint not null check (stage in (0, 1, 3, 7)),
  sent_at timestamptz not null default now(),
  primary key (event_id, user_id, stage),
  foreign key (event_id, workspace_id) references public.events (id, workspace_id) on delete cascade
);
create index deadline_reminders_event_idx on public.deadline_reminders (event_id, workspace_id);
create index deadline_reminders_user_idx on public.deadline_reminders (user_id);
create index deadline_reminders_workspace_idx on public.deadline_reminders (workspace_id);

alter table public.deadline_reminders enable row level security;
revoke all on public.deadline_reminders from anon, authenticated;
grant all on public.deadline_reminders to service_role;

-- The day a deadline is due on the firm's clocks: its date, or a timed one's day there.
create or replace function private.deadline_due(e public.events)
returns date language sql stable security definer set search_path = '' as $$
  select case when e.all_day then e.start_date else (e.starts_at at time zone w.timezone)::date end
  from public.workspaces w where w.id = e.workspace_id;
$$;
revoke all on function private.deadline_due(public.events) from public, anon;
grant execute on function private.deadline_due(public.events) to authenticated, service_role;

-- After a change: a deadline due on another day starts its reminders again, and someone no longer responsible or
-- backup loses theirs (whoever is named next hears the current stage at the next run).
create or replace function private.reset_deadline_reminders()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'deadline' or private.deadline_due(new) is distinct from private.deadline_due(old) then
    delete from public.deadline_reminders where event_id = new.id;
  else
    delete from public.deadline_reminders r
    where r.event_id = new.id and r.user_id is distinct from new.responsible_id and r.user_id is distinct from new.backup_id;
  end if;
  return null;
end;
$$;
revoke all on function private.reset_deadline_reminders() from public, anon, authenticated;
create trigger events_reset_deadline_reminders after update of kind, all_day, starts_at, start_date, responsible_id, backup_id on public.events
  for each row when (old.kind = 'deadline') execute function private.reset_deadline_reminders();

-- ───────────────────────────── 3. reminders as notices ─────────────────────────────
-- The applied checks are found in the catalog (most have no name) and written again, named, with the deadline's.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and contype = 'c'
  loop
    execute format('alter table public.notifications drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.notifications
  add column event_id uuid references public.events (id) on delete cascade,
  add column days_left smallint;
create index notifications_event_idx on public.notifications (event_id) where event_id is not null;

alter table public.notifications
  add constraint notifications_kind_check check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage', 'deadline')),
  add constraint notifications_object_check check (object is null or object in ('client', 'person', 'matter')),
  add constraint notifications_detail_check check (detail is null or length(detail) <= 200),
  add constraint notifications_record_pair check ((object is null) = (record_id is null)),
  add constraint notifications_record_needed check (kind in ('task', 'deadline') or record_id is not null),
  add constraint notifications_activity_pair check ((kind in ('mention', 'activity')) = (activity_id is not null)),
  add constraint notifications_task_pair check ((kind = 'task') = (task_id is not null)),
  add constraint notifications_stage_pair check ((kind = 'stage') = (detail is not null)),
  add constraint notifications_matter_kinds check (kind not in ('team', 'stage') or object = 'matter'),
  add constraint notifications_event_pair check ((kind = 'deadline') = (event_id is not null)),
  add constraint notifications_days_pair check ((kind = 'deadline') = (days_left is not null) and (days_left is null or days_left between 0 and 7));

-- Readable while its record is, its note or task is live, and its deadline is live and readable. Invoker: the
-- activity, task and event are read through their own row-level security, as the reader, so a wall or a private
-- event hides the reminder too.
create or replace function private.notification_visible(ws uuid, obj text, rec uuid, act uuid, tsk uuid, evt uuid)
returns boolean language sql stable set search_path = '' as $$
  select (rec is null or private.can_see_record(ws, obj, rec))
    and (act is null or exists (select 1 from public.activities a where a.id = act and a.deleted_at is null))
    and (tsk is null or exists (select 1 from public.tasks t where t.id = tsk and t.deleted_at is null))
    and (evt is null or exists (select 1 from public.events e where e.id = evt and e.deleted_at is null));
$$;
revoke all on function private.notification_visible(uuid, text, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private.notification_visible(uuid, text, uuid, uuid, uuid, uuid) to authenticated, service_role;

drop policy notifications_own_select on public.notifications;
drop policy notifications_own_update on public.notifications;
create policy notifications_own_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id, event_id));
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id, event_id))
  with check (user_id = (select auth.uid()));
drop function private.notification_visible(uuid, text, uuid, uuid, uuid);

-- The job. For each firm past 7 AM on its clock, each open, live deadline due within a week gets, for its
-- responsible and backup attorneys still in the firm, the most urgent reminder not yet sent: 7 days, 3, 1, or the
-- day itself. Reminders can't be turned off. Returns how many notices it made. Only the server runs it (granted to
-- members like every function, and refused inside: 20261207500000).
create or replace function public.send_deadline_reminders(as_of timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  made integer;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'Only the server sends deadline reminders.' using errcode = 'insufficient_privilege';
  end if;
  with due as (
    select e.id, e.workspace_id, e.matter_id, e.client_id, e.responsible_id, e.backup_id,
      private.deadline_due(e) - (as_of at time zone w.timezone)::date as days_left
    from public.events e
    join public.workspaces w on w.id = e.workspace_id
    where e.kind = 'deadline' and e.deleted_at is null and e.done_at is null
      and extract(hour from (as_of at time zone w.timezone)) >= 7
  ),
  who as (
    select d.*, u.user_id,
      case when d.days_left = 0 then 0 when d.days_left = 1 then 1 when d.days_left <= 3 then 3 else 7 end::smallint as stage
    from due d
    cross join lateral (values (d.responsible_id), (d.backup_id)) as u (user_id)
    where d.days_left between 0 and 7
      and u.user_id is not null
      and exists (select 1 from public.workspace_members m where m.workspace_id = d.workspace_id and m.user_id = u.user_id)
  ),
  sent as (
    insert into public.deadline_reminders (event_id, workspace_id, user_id, stage)
    select id, workspace_id, user_id, stage from who
    on conflict do nothing
    returning event_id, user_id, stage
  )
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, event_id, days_left)
  select w.workspace_id, w.user_id, 'deadline',
    case when w.matter_id is not null then 'matter' when w.client_id is not null then 'client' end,
    coalesce(w.matter_id, w.client_id), w.id, w.days_left
  from who w
  join sent s on s.event_id = w.id and s.user_id = w.user_id and s.stage = w.stage;
  get diagnostics made = row_count;
  return made;
end;
$$;
revoke all on function public.send_deadline_reminders(timestamptz) from public, anon;
grant execute on function public.send_deadline_reminders(timestamptz) to authenticated, service_role;

-- Every hour, where pg_cron is there (the hosted database and the local stack). PGlite has none; its tests call the
-- job themselves.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $cron$select cron.schedule('spector-deadline-reminders', '5 * * * *', 'select public.send_deadline_reminders()')$cron$;
  end if;
end $$;

-- ───────────────────────────── 4. the audit log ─────────────────────────────
create or replace function private.audit_deadline()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  act text;
  said text;
begin
  if actor is null or new.kind <> 'deadline' or old.kind <> 'deadline' then
    return null;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    act := 'event.deadline_deleted';
    said := format('Deleted the deadline %s: %s', new.title, new.deleted_reason);
  elsif old.deleted_at is not null and new.deleted_at is null then
    act := 'event.deadline_restored';
    said := format('Restored the deadline %s', new.title);
  elsif old.done_at is null and new.done_at is not null then
    act := 'event.deadline_done';
    said := format('Marked %s done', new.title);
  elsif old.done_at is not null and new.done_at is null then
    act := 'event.deadline_reopened';
    said := format('Reopened %s', new.title);
  else
    return null;
  end if;
  insert into public.audit_events (workspace_id, actor_id, action, client_id, matter_id, summary, target_type, target_id, detail)
  values (
    new.workspace_id, actor, act, new.client_id, new.matter_id, left(said, 500), 'event', new.id::text,
    jsonb_strip_nulls(jsonb_build_object('title', new.title, 'reason', case when act = 'event.deadline_deleted' then new.deleted_reason end))
  );
  return null;
end;
$$;
revoke all on function private.audit_deadline() from public, anon, authenticated;
create trigger events_audit_deadline after update of deleted_at, done_at on public.events
  for each row execute function private.audit_deadline();
