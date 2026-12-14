-- M2 Calendar (Google Calendar), slice 4a, task 1 (docs/phases/m2-calendar.md): guests and their answers, out of
-- office declining invitations, working hours, and who is busy when.
--
-- 1. An event's guests are firm members who can open its client and matter. They read it, even a private one, and
--    change only their own answer and note. Only the organizer changes the guest list. Deadlines and out of office
--    take no guests.
-- 2. Out of office declines new invitations for its owner, with its message, unless that's turned off.
-- 3. Each member's working hours: 9 to 5, Monday to Friday, on the firm's clock, until they change them.
-- 4. Busy times, never titles: what a member organizes or hasn't declined. Find a time reads them.
-- 5. Inviting someone tells them; a guest's changed answer tells the organizer.

-- ───────────────────────────── 1. guests ─────────────────────────────
create table public.event_guests (
  event_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  response text not null default 'needs_action' check (response in ('needs_action', 'yes', 'no', 'maybe')),
  note text check (note is null or length(note) <= 300),
  responded_at timestamptz,
  added_by uuid default auth.uid() references auth.users (id),
  added_at timestamptz not null default now(),
  primary key (event_id, user_id),
  foreign key (event_id, workspace_id) references public.events (id, workspace_id) on delete cascade
);
create index event_guests_event_idx on public.event_guests (event_id, workspace_id);
create index event_guests_user_idx on public.event_guests (user_id, workspace_id);
create index event_guests_workspace_idx on public.event_guests (workspace_id);
create index event_guests_added_by_idx on public.event_guests (added_by);

-- Whether `who` (not the caller) can open a client and a matter: a member of the firm who can read both. The same
-- rule as private.can_see_linked (can_read_matter, can_read_client), which only asks for the caller;
-- calendar-people.test.ts checks the two agree, as document_visible_to's test does.
create or replace function private.linked_visible_to(who uuid, ws uuid, c uuid, m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = who
      and (m is null or exists (
        select 1 from public.matters x
        where x.id = m
          and (
            x.access = 'open'
            or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = who)
            or (x.access = 'team' and wm.role in ('owner', 'admin'))
          )
      ))
      and (c is null or exists (
        select 1 from public.clients cl
        where cl.id = c
          and (
            not exists (select 1 from public.matters mm where mm.client_id = cl.id)
            or exists (
              select 1 from public.matters mm
              where mm.client_id = cl.id
                and (
                  mm.access = 'open'
                  or exists (select 1 from public.matter_team t where t.matter_id = mm.id and t.user_id = who)
                  or (mm.access = 'team' and wm.role in ('owner', 'admin'))
                )
            )
          )
      ))
  );
$$;
revoke all on function private.linked_visible_to(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private.linked_visible_to(uuid, uuid, uuid, uuid) to authenticated, service_role;

-- The instants an event takes up: a timed one's own, an all-day one's from midnight to midnight on the firm's clock.
create or replace function private.event_range(all_day boolean, starts_at timestamptz, ends_at timestamptz, start_date date, end_date date, tz text)
returns tstzrange language sql stable set search_path = '' as $$
  select case
    when all_day then tstzrange(start_date::timestamp at time zone tz, end_date::timestamp at time zone tz)
    else tstzrange(starts_at, ends_at)
  end;
$$;
revoke all on function private.event_range(boolean, timestamptz, timestamptz, date, date, text) from public, anon;
grant execute on function private.event_range(boolean, timestamptz, timestamptz, date, date, text) to authenticated, service_role;

-- Before each write. Adding: the event takes guests, the guest isn't its organizer and can open its client and
-- matter (failing like a missing one, as a matter does), and a member's invitation starts unanswered, unless the
-- guest is out of office then with decline on, which answers No with its message. Answering: only the answer and
-- the note change, and the database stamps when.
create or replace function private.check_event_guest()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  e record;
  away_note text;
begin
  if tg_op = 'UPDATE' then
    if new.event_id <> old.event_id or new.user_id <> old.user_id or new.workspace_id <> old.workspace_id
       or new.added_by is distinct from old.added_by or new.added_at <> old.added_at then
      raise exception 'A guest''s event and person can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    new.note := nullif(btrim(new.note), '');
    if new.response is distinct from old.response or new.note is distinct from old.note then
      new.responded_at := now();
    else
      new.responded_at := old.responded_at;
    end if;
    return new;
  end if;

  select ev.kind, ev.organizer_id, ev.client_id, ev.matter_id,
         private.event_range(ev.all_day, ev.starts_at, ev.ends_at, ev.start_date, ev.end_date, w.timezone) as span
    into e
  from public.events ev join public.workspaces w on w.id = ev.workspace_id
  where ev.id = new.event_id and ev.workspace_id = new.workspace_id;
  if not found then
    return new; -- the foreign key refuses it
  end if;
  if e.kind in ('deadline', 'out_of_office') then
    raise exception 'A deadline or out of office has no guests.' using errcode = 'check_violation';
  end if;
  if new.user_id = e.organizer_id then
    raise exception 'The organizer isn''t a guest of their own event.' using errcode = 'check_violation';
  end if;
  if not private.linked_visible_to(new.user_id, new.workspace_id, e.client_id, e.matter_id) then
    raise exception 'insert or update on table "event_guests" violates foreign key constraint "event_guests_matter"'
      using errcode = 'foreign_key_violation', constraint = 'event_guests_matter',
        detail = 'The guest can''t open the event''s client or matter.';
  end if;

  -- A member's invitation starts unanswered. (A write with no one behind it, the seed, may answer for them.)
  if me is not null then
    new.added_by := me;
    new.response := 'needs_action';
    new.note := null;
    new.responded_at := null;
  end if;
  select o.decline_note into away_note
  from public.events o join public.workspaces w on w.id = o.workspace_id
  where o.workspace_id = new.workspace_id and o.organizer_id = new.user_id and o.kind = 'out_of_office'
    and o.deleted_at is null and o.decline_invites
    and private.event_range(o.all_day, o.starts_at, o.ends_at, o.start_date, o.end_date, w.timezone) && e.span
  order by o.created_at
  limit 1;
  if found then
    new.response := 'no';
    new.note := away_note;
    new.responded_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_event_guest() from public, anon, authenticated;
-- Named so the membership check runs first ("guest_member" sorts before "rules").
create trigger event_guests_guest_member before insert or update of user_id, workspace_id on public.event_guests
  for each row execute function private.require_firm_member('user_id', 'event_guests_user_id_fkey');
create trigger event_guests_rules before insert or update on public.event_guests
  for each row execute function private.check_event_guest();

alter table public.event_guests enable row level security;
revoke all on public.event_guests from anon, authenticated;
grant select, delete on public.event_guests to authenticated;
grant insert (event_id, workspace_id, user_id) on public.event_guests to authenticated;
grant update (response, note) on public.event_guests to authenticated;
grant all on public.event_guests to service_role;

-- The event's readers read its guests; its organizer adds and removes them; a guest answers for themselves.
create policy event_guests_select on public.event_guests for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_guests.event_id and e.workspace_id = event_guests.workspace_id));
create policy event_guests_insert on public.event_guests for insert to authenticated
  with check (exists (
    select 1 from public.events e
    where e.id = event_guests.event_id and e.workspace_id = event_guests.workspace_id
      and e.organizer_id = (select auth.uid()) and e.deleted_at is null
  ));
create policy event_guests_delete on public.event_guests for delete to authenticated
  using (exists (
    select 1 from public.events e
    where e.id = event_guests.event_id and e.workspace_id = event_guests.workspace_id and e.organizer_id = (select auth.uid())
  ));
create policy event_guests_answer on public.event_guests for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));

-- An event turned into a deadline or out of office loses its guests.
create or replace function private.drop_event_guests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.event_guests g where g.event_id = new.id;
  return null;
end;
$$;
revoke all on function private.drop_event_guests() from public, anon, authenticated;
create trigger events_drop_guests after update of kind on public.events
  for each row when (new.kind in ('deadline', 'out_of_office') and old.kind not in ('deadline', 'out_of_office'))
  execute function private.drop_event_guests();

-- ───────────────────────────── 2. who reads an event ─────────────────────────────
-- As before, plus its guests: someone who can open its client and matter, and it isn't someone else's private event
-- unless they're invited to it.
create or replace function private.can_read_event(ws uuid, c uuid, m uuid, visibility text, organizer uuid, event uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_see_linked(ws, c, m) and (
    visibility = 'default'
    or organizer = (select auth.uid())
    or exists (select 1 from public.event_guests g where g.event_id = event and g.user_id = (select auth.uid()))
  );
$$;
revoke all on function private.can_read_event(uuid, uuid, uuid, text, uuid, uuid) from public, anon;
grant execute on function private.can_read_event(uuid, uuid, uuid, text, uuid, uuid) to authenticated, service_role;

drop policy events_select on public.events;
create policy events_select on public.events for select to authenticated
  using ((select private.can_read_event(workspace_id, client_id, matter_id, visibility, organizer_id, id)));

-- A member's busy blocks now count the events they're a guest of and haven't declined, as well as their own. The
-- member whose calendar each block is on is `member_id`.
drop function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz);
create or replace function public.busy_blocks(ws uuid, members uuid[], range_from timestamptz, range_to timestamptz)
returns table (member_id uuid, all_day boolean, starts_at timestamptz, ends_at timestamptz, start_date date, end_date date)
language sql stable security definer set search_path = '' as $$
  select x.member_id, e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  cross join lateral (
    select e.organizer_id as member_id
    union
    select g.user_id from public.event_guests g where g.event_id = e.id and g.response <> 'no'
  ) x
  where private.is_workspace_member(ws)
    and e.workspace_id = ws
    and x.member_id = any (members)
    and e.deleted_at is null
    and e.kind <> 'deadline'
    and case
      when e.all_day then (e.start_date::timestamp at time zone w.timezone) < range_to and (e.end_date::timestamp at time zone w.timezone) > range_from
      else e.starts_at < range_to and e.ends_at > range_from
    end
    and not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)
  order by coalesce(e.starts_at, e.start_date::timestamptz), x.member_id
  limit 2000;
$$;
revoke all on function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz) to authenticated, service_role;

drop function private.can_read_event(uuid, uuid, uuid, text, uuid);

-- ───────────────────────────── 3. out of office declines invitations ─────────────────────────────
alter table public.events
  add column decline_invites boolean,
  add column decline_note text check (decline_note is null or length(decline_note) <= 300);
update public.events set decline_invites = true, decline_note = 'Out of office. I''ll reply when I''m back.' where kind = 'out_of_office';
alter table public.events
  add constraint events_decline_only check ((kind = 'out_of_office') = (decline_invites is not null) and (decline_note is null or kind = 'out_of_office'));

-- Out of office declines new invitations unless turned off, with its message (a default when none is given); any
-- other kind has neither.
create or replace function private.check_out_of_office()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'out_of_office' then
    new.decline_invites := coalesce(new.decline_invites, true);
    new.decline_note := coalesce(nullif(btrim(new.decline_note), ''), 'Out of office. I''ll reply when I''m back.');
  else
    new.decline_invites := null;
    new.decline_note := null;
  end if;
  return new;
end;
$$;
revoke all on function private.check_out_of_office() from public, anon, authenticated;
create trigger events_out_of_office before insert or update of kind, decline_invites, decline_note on public.events
  for each row execute function private.check_out_of_office();

-- ───────────────────────────── 4. working hours and busy times ─────────────────────────────
-- A member's own row; without one, 9 to 5, Monday to Friday, on the firm's clock. No days means hours are off.
create table public.calendar_settings (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  time_zone text not null,
  work_days smallint[] not null default '{1,2,3,4,5}' check (work_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  work_start time not null default '09:00',
  work_end time not null default '17:00',
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade,
  constraint calendar_settings_hours check (work_end > work_start)
);

create or replace function private.check_calendar_settings()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.time_zone;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_calendar_settings() from public, anon, authenticated;
create trigger calendar_settings_check before insert or update on public.calendar_settings
  for each row execute function private.check_calendar_settings();

alter table public.calendar_settings enable row level security;
revoke all on public.calendar_settings from anon, authenticated;
grant select, insert, update, delete on public.calendar_settings to authenticated;
grant all on public.calendar_settings to service_role;
create policy calendar_settings_own on public.calendar_settings for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));

-- Each named member's zone, days and hours, the defaults filled in. Firm members only.
create or replace function public.member_hours(ws uuid, members uuid[])
returns table (user_id uuid, time_zone text, work_days smallint[], work_start time, work_end time)
language sql stable security definer set search_path = '' as $$
  select wm.user_id,
    coalesce(s.time_zone, w.timezone),
    coalesce(s.work_days, '{1,2,3,4,5}'::smallint[]),
    coalesce(s.work_start, '09:00'::time),
    coalesce(s.work_end, '17:00'::time)
  from public.workspace_members wm
  join public.workspaces w on w.id = wm.workspace_id
  left join public.calendar_settings s on s.workspace_id = wm.workspace_id and s.user_id = wm.user_id
  where private.is_workspace_member(ws) and wm.workspace_id = ws and wm.user_id = any (members);
$$;
revoke all on function public.member_hours(uuid, uuid[]) from public, anon;
grant execute on function public.member_hours(uuid, uuid[]) to authenticated, service_role;

-- When each named member is busy in a range: the events they organize or are a guest of and haven't declined.
-- Deadlines are nobody's busy time. Times only, never what, except whether it's an out of office: that status is
-- meant for colleagues to see. Firm members only. Find a time names the event being edited as except_event, so the
-- event isn't busy time against itself.
create or replace function public.member_busy(ws uuid, members uuid[], range_from timestamptz, range_to timestamptz, except_event uuid default null)
returns table (member_id uuid, starts_at timestamptz, ends_at timestamptz, away boolean)
language sql stable security definer set search_path = '' as $$
  select x.member_id, lower(s.span), upper(s.span), e.kind = 'out_of_office'
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  cross join lateral (select private.event_range(e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date, w.timezone) as span) s
  cross join lateral (
    select e.organizer_id as member_id
    union
    select g.user_id from public.event_guests g where g.event_id = e.id and g.response <> 'no'
  ) x
  where private.is_workspace_member(ws)
    and e.workspace_id = ws
    and x.member_id = any (members)
    and e.deleted_at is null
    and e.kind <> 'deadline'
    and e.id is distinct from except_event
    and case
      when e.all_day then e.start_date <= (range_to at time zone w.timezone)::date and e.end_date >= (range_from at time zone w.timezone)::date
      else e.starts_at < range_to and e.ends_at > range_from
    end
    and s.span && tstzrange(range_from, range_to)
  order by 2, 1
  limit 5000;
$$;
revoke all on function public.member_busy(uuid, uuid[], timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.member_busy(uuid, uuid[], timestamptz, timestamptz, uuid) to authenticated, service_role;

-- ───────────────────────────── 5. invitations and answers in Notifications ─────────────────────────────
alter table public.notifications
  drop constraint notifications_kind_check,
  drop constraint notifications_record_needed,
  drop constraint notifications_event_pair,
  drop constraint notifications_stage_pair;
alter table public.notifications
  add constraint notifications_kind_check check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage', 'deadline', 'invite', 'rsvp')),
  add constraint notifications_record_needed check (kind in ('task', 'deadline', 'invite', 'rsvp') or record_id is not null),
  add constraint notifications_event_pair check ((kind in ('deadline', 'invite', 'rsvp')) = (event_id is not null)),
  add constraint notifications_stage_pair check ((kind in ('stage', 'rsvp')) = (detail is not null)),
  add constraint notifications_answer check (kind <> 'rsvp' or detail in ('yes', 'no', 'maybe'));

-- One notice about an event, on the same terms as private.notify: never about someone's own change, never with no
-- one behind it, only to a member, and only while their Assignments switch is on. Its record is the event's matter,
-- else its client, else none.
create or replace function private.notify_event(ws uuid, recipient uuid, notice_kind text, evt uuid, notice_detail text, actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  obj text;
  rec uuid;
begin
  if pg_trigger_depth() = 0 or recipient is null or actor is null or recipient = actor then
    return;
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = recipient) then
    return;
  end if;
  if exists (select 1 from public.notification_preferences p where p.workspace_id = ws and p.user_id = recipient and not p.assignments) then
    return;
  end if;
  select case when e.matter_id is not null then 'matter' when e.client_id is not null then 'client' end, coalesce(e.matter_id, e.client_id)
    into obj, rec
  from public.events e where e.id = evt;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, event_id, detail, actor_id)
  values (ws, recipient, notice_kind, obj, rec, evt, notice_detail, actor);
end;
$$;
revoke all on function private.notify_event(uuid, uuid, text, uuid, text, uuid) from public, anon;
grant execute on function private.notify_event(uuid, uuid, text, uuid, text, uuid) to authenticated, service_role;

create or replace function private.notify_event_guest()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_event(new.workspace_id, new.user_id, 'invite', new.event_id, null, (select auth.uid()));
  elsif new.response is distinct from old.response and new.response <> 'needs_action' then
    perform private.notify_event(
      new.workspace_id, (select e.organizer_id from public.events e where e.id = new.event_id), 'rsvp', new.event_id, new.response, (select auth.uid())
    );
  end if;
  return null;
end;
$$;
revoke all on function private.notify_event_guest() from public, anon, authenticated;
create trigger event_guests_notify after insert or update of response on public.event_guests
  for each row execute function private.notify_event_guest();
