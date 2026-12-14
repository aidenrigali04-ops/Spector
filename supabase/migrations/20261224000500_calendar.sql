-- M2 Calendar (Google Calendar), slice 1, task 1 (docs/phases/m2-calendar.md): events, each person's
-- calendar list, and busy blocks.
--
-- 1. An event belongs to its firm and its organizer, and usually to a client or a matter (a matter's event
--    carries the matter's client). A timed event is two instants and the zone it was set in; an all-day
--    event is two dates, the end exclusive, as in iCalendar.
-- 2. Colleagues read each other's events, as in a firm on Google Workspace. A private event, or one on a
--    client or matter someone can't open, reaches them only through busy_blocks: its times, never its title.
--    A matter someone can't use fails like a missing one (20261206400000).
-- 3. Only the organizer changes an event, and deleting one is a soft delete, until delegated access arrives
--    in Phase 1. Who created it, who organizes it and its firm never change.
-- 4. Each person's calendar list says which calendars they show and in which colour. A calendar is a lens
--    over events (yours, a colleague's, Deadlines, Tasks, a matter's), not a table, so there's nothing to share.

-- ───────────────────────────── 1. events ─────────────────────────────
create type public.event_kind as enum ('meeting', 'hearing', 'deposition', 'deadline', 'consultation', 'out_of_office');

create table public.events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.event_kind not null default 'meeting',
  title text not null check (length(btrim(title)) between 1 and 300),
  description text check (description is null or length(description) <= 10000),
  location text check (location is null or length(location) <= 500),
  video_url text check (video_url is null or (length(video_url) <= 2000 and video_url ~ '^https://')),
  client_id uuid,
  matter_id uuid,
  -- The member whose calendar it's on, a member when set (checked below, as 20261210000000 does). Removing
  -- a member keeps their events, as it keeps the firm's other records.
  organizer_id uuid not null default auth.uid() references auth.users (id),
  visibility text not null default 'default' check (visibility in ('default', 'private')),
  -- A hearing's court, judge and courtroom; a deposition's deponent and court reporter.
  court text check (court is null or length(court) <= 200),
  judge text check (judge is null or length(judge) <= 200),
  courtroom text check (courtroom is null or length(courtroom) <= 100),
  deponent text check (deponent is null or length(deponent) <= 200),
  court_reporter text check (court_reporter is null or length(court_reporter) <= 200),
  all_day boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  start_date date,
  end_date date,
  time_zone text not null,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  constraint events_when check (
    case
      when all_day then start_date is not null and end_date is not null and starts_at is null and ends_at is null and end_date > start_date
      else starts_at is not null and ends_at is not null and start_date is null and end_date is null and ends_at > starts_at
    end
  )
);
create index events_timed_idx on public.events (workspace_id, starts_at) where deleted_at is null and not all_day;
create index events_all_day_idx on public.events (workspace_id, start_date) where deleted_at is null and all_day;
create index events_organizer_idx on public.events (organizer_id);
create index events_matter_idx on public.events (matter_id, workspace_id);
create index events_client_idx on public.events (client_id, workspace_id);
create index events_created_by_idx on public.events (created_by);
create index events_deleted_by_idx on public.events (deleted_by);

-- Whether the person asking reads an event: they can open its client and matter, and it isn't someone
-- else's private event.
create or replace function private.can_read_event(ws uuid, c uuid, m uuid, visibility text, organizer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_see_linked(ws, c, m) and (visibility = 'default' or organizer = (select auth.uid()));
$$;
revoke all on function private.can_read_event(uuid, uuid, uuid, text, uuid) from public, anon;
grant execute on function private.can_read_event(uuid, uuid, uuid, text, uuid) to authenticated, service_role;

-- Before each write: a known time zone, a matter the person can use (failing like a missing one), the
-- matter's client filled in or matched, who and when kept, and the deletion stamped.
create or replace function private.check_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_client uuid;
begin
  perform now() at time zone new.time_zone;
  if new.matter_id is not null and (tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id) then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  if new.matter_id is not null then
    select m.client_id into matter_client from public.matters m where m.id = new.matter_id and m.workspace_id = new.workspace_id;
    if found then
      if new.client_id is null then
        new.client_id := matter_client;
      elsif new.client_id <> matter_client then
        raise exception 'An event on a matter is for that matter''s client.' using errcode = 'check_violation';
      end if;
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id or new.created_by <> old.created_by or new.organizer_id <> old.organizer_id or new.created_at <> old.created_at then
      raise exception 'Who created or organizes an event, and its firm, can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    if new.deleted_at is distinct from old.deleted_at then
      new.deleted_by := case when new.deleted_at is null then null else (select auth.uid()) end;
    elsif new.deleted_by is distinct from old.deleted_by then
      raise exception 'Who deleted an event can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    new.updated_at := now();
  elsif new.deleted_at is not null then
    raise exception 'An event is created live.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_event() from public, anon, authenticated;
create trigger events_check before insert or update on public.events
  for each row execute function private.check_event();
create trigger events_organizer_member before insert or update of organizer_id, workspace_id on public.events
  for each row execute function private.require_firm_member('organizer_id', 'events_organizer_id_fkey');

alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
-- No delete: deleting an event is a soft delete, kept for the trash.
grant select, insert, update on public.events to authenticated;
grant all on public.events to service_role;

create policy events_select on public.events for select to authenticated
  using ((select private.can_read_event(workspace_id, client_id, matter_id, visibility, organizer_id)));
create policy events_insert on public.events for insert to authenticated
  with check (
    organizer_id = (select auth.uid()) and created_by = (select auth.uid())
    and (select private.can_see_linked(workspace_id, client_id, matter_id))
  );
create policy events_update on public.events for update to authenticated
  using (organizer_id = (select auth.uid()) and (select private.can_see_linked(workspace_id, client_id, matter_id)))
  with check (organizer_id = (select auth.uid()) and (select private.can_see_linked(workspace_id, client_id, matter_id)));

-- ───────────────────────────── 2. busy blocks ─────────────────────────────
-- For a firm's members, the times of their live events in a range that the person asking can't read: a
-- colleague's private event, or one behind a wall. Times only. Another firm gets nothing. All-day events
-- run from midnight to midnight on the firm's clocks. A deadline is a date something is due, not
-- time someone is taken up, so it's nobody's busy time.
create or replace function public.busy_blocks(ws uuid, members uuid[], range_from timestamptz, range_to timestamptz)
returns table (organizer_id uuid, all_day boolean, starts_at timestamptz, ends_at timestamptz, start_date date, end_date date)
language sql stable security definer set search_path = '' as $$
  select e.organizer_id, e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  where private.is_workspace_member(ws)
    and e.workspace_id = ws
    and e.organizer_id = any (members)
    and e.deleted_at is null
    and e.kind <> 'deadline'
    and case
      when e.all_day then (e.start_date::timestamp at time zone w.timezone) < range_to and (e.end_date::timestamp at time zone w.timezone) > range_from
      else e.starts_at < range_to and e.ends_at > range_from
    end
    and not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id)
  order by coalesce(e.starts_at, e.start_date::timestamptz), e.organizer_id
  limit 2000;
$$;
revoke all on function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz) to authenticated, service_role;

-- ───────────────────────────── 3. each person's calendar list ─────────────────────────────
create table public.calendar_list (
  user_id uuid not null default auth.uid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  calendar text not null check (calendar ~ '^(me|deadlines|tasks|(member|matter):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'),
  shown boolean not null default true,
  -- One of the calendar palette's names; none means the calendar's own default.
  color text check (color is null or color in ('blue', 'teal', 'green', 'amber', 'red', 'pink', 'violet', 'slate')),
  position integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, workspace_id, calendar),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index calendar_list_member_idx on public.calendar_list (workspace_id, user_id);

alter table public.calendar_list enable row level security;
revoke all on public.calendar_list from anon, authenticated;
grant select, insert, update, delete on public.calendar_list to authenticated;
grant all on public.calendar_list to service_role;
create policy calendar_list_own on public.calendar_list for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
