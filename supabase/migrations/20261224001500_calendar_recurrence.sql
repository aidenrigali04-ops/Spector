-- M2 Calendar (Google Calendar), slice 4b, task 1 (docs/phases/m2-calendar.md): repeating events.
--
-- 1. A series is one event with a rule: the subset of RFC 5545's RRULE that Google Calendar's Repeat menu makes
--    (daily, weekly on chosen days, monthly on a day or the nth weekday, yearly; every N; ending never, after N
--    times or on a day). Its occurrences are worked out by @spector/core, never stored. Only meetings, hearings,
--    depositions and consultations repeat.
-- 2. One occurrence changed or deleted on its own is an exception: an event pointing at its series by the
--    occurrence's original start (an ISO instant when timed, a date when all-day), as RECURRENCE-ID does. A
--    deleted occurrence is a deleted exception. Only the series' organizer makes one, and only they take one away,
--    outright, which brings the occurrence back as the series has it.
-- 3. A guest of a series answers one occurrence in event_occurrence_answers, never by adding a row to the
--    organizer's calendar, and the organizer hears with its date. Answering the series answers every occurrence.
--    A series guest copied onto an exception keeps their answer and isn't invited again. Out of office doesn't
--    decline a series or its copies.
-- 4. Busy time returns a series once, with what it takes to work out its occurrences.

-- ───────────────────────────── 1. series ─────────────────────────────
-- Whether a rule is one the Repeat menu makes, written as @spector/core's ruleText writes it: its parts in order,
-- INTERVAL only when more than 1, BYDAY as weekdays for weekly and as the nth weekday for monthly, at most 730
-- times.
create or replace function private.is_repeat_rule(r text)
returns boolean language sql immutable set search_path = '' as $$
  select length(r) <= 200
    and (
      r ~ '^FREQ=(DAILY|YEARLY)(;INTERVAL=([2-9]|[1-9][0-9]))?(;COUNT=[1-9][0-9]{0,2}|;UNTIL=[0-9]{8})?$'
      or r ~ '^FREQ=WEEKLY(;INTERVAL=([2-9]|[1-9][0-9]))?(;BYDAY=(SU|MO|TU|WE|TH|FR|SA)(,(SU|MO|TU|WE|TH|FR|SA)){0,6})?(;COUNT=[1-9][0-9]{0,2}|;UNTIL=[0-9]{8})?$'
      or r ~ '^FREQ=MONTHLY(;INTERVAL=([2-9]|[1-9][0-9]))?(;BYDAY=(-1|[1-4])(SU|MO|TU|WE|TH|FR|SA)|;BYMONTHDAY=([1-9]|[12][0-9]|3[01]))?(;COUNT=[1-9][0-9]{0,2}|;UNTIL=[0-9]{8})?$'
    )
    and coalesce(substring(r from ';COUNT=([0-9]+)$')::int, 1) <= 730;
$$;
revoke all on function private.is_repeat_rule(text) from public, anon;
grant execute on function private.is_repeat_rule(text) to authenticated, service_role;

alter table public.events
  -- The rule; null for an event that doesn't repeat.
  add column recurrence text,
  -- The day of the last occurrence on the event's clock (the UNTIL day for a rule ending on one, worked out by the
  -- app for one ending after N times), or null for never. Busy time reads a series only while it lasts.
  add column repeats_until date,
  -- An exception's series and the original start of the occurrence it stands for.
  add column series_id uuid,
  add column occurrence text,
  add constraint events_repeat_rule check (recurrence is null or private.is_repeat_rule(recurrence)),
  add constraint events_repeat_kind check ((recurrence is null and series_id is null) or kind in ('meeting', 'hearing', 'deposition', 'consultation')),
  add constraint events_repeats_until check (repeats_until is null or recurrence is not null),
  add constraint events_exception_pair check ((series_id is null) = (occurrence is null)),
  add constraint events_exception_once check (series_id is null or recurrence is null),
  add constraint events_occurrence_key check (occurrence is null or occurrence ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z)?$'),
  -- Deleted exceptions too: a deleted occurrence stays deleted until its exception is taken away.
  add constraint events_series_occurrence_key unique (series_id, occurrence),
  add constraint events_series_fkey foreign key (series_id, workspace_id) references public.events (id, workspace_id) on delete cascade;
create index events_series_idx on public.events (series_id, workspace_id) where series_id is not null;
create index events_repeating_idx on public.events (workspace_id) where recurrence is not null and deleted_at is null;

-- Before each write. An exception's place in its series never changes. A rule ending on a day sets repeats_until
-- to that day, one that never ends clears it, and neither may end before the series starts. A series keeps its
-- rule while it has exceptions (the app takes them away first). A new exception's series repeats, is live, has
-- the same organizer, and names the occurrence as its kind of event does.
create or replace function private.check_event_series()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s record;
  start_day date;
  until_text text;
begin
  if tg_op = 'UPDATE' and (new.series_id is distinct from old.series_id or new.occurrence is distinct from old.occurrence) then
    raise exception 'An occurrence''s place in its series can''t be changed.' using errcode = 'check_violation';
  end if;

  -- A rule the menu doesn't make is left to events_repeat_rule, which names itself.
  if new.recurrence is not null and private.is_repeat_rule(new.recurrence) then
    start_day := case when new.all_day then new.start_date else (new.starts_at at time zone new.time_zone)::date end;
    until_text := substring(new.recurrence from ';UNTIL=([0-9]{8})$');
    if until_text is not null then
      begin
        new.repeats_until := until_text::date;
      exception when others then
        raise exception 'The day it ends on isn''t a date.' using errcode = 'check_violation';
      end;
    elsif position(';COUNT=' in new.recurrence) = 0 then
      new.repeats_until := null;
    end if;
    if new.repeats_until < start_day then
      raise exception 'Ends before it starts.' using errcode = 'check_violation';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.recurrence is not null and new.recurrence is null
     and exists (select 1 from public.events x where x.series_id = new.id) then
    raise exception 'A series keeps repeating while one of its occurrences is changed or deleted.' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' and new.series_id is not null then
    select x.recurrence, x.organizer_id, x.all_day, x.deleted_at into s
    from public.events x where x.id = new.series_id and x.workspace_id = new.workspace_id;
    if found then -- else the foreign key refuses it
      if s.recurrence is null then
        raise exception 'Only a repeating event has occurrences.' using errcode = 'check_violation';
      end if;
      if s.organizer_id <> new.organizer_id then
        raise exception 'Only a series'' organizer changes one of its occurrences.' using errcode = 'check_violation';
      end if;
      if s.deleted_at is not null then
        raise exception 'The series is deleted.' using errcode = 'check_violation';
      end if;
      if (s.all_day and new.occurrence !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
         or (not s.all_day and new.occurrence !~ 'T') then
        raise exception 'An occurrence is named by its start: a day for an all-day series, an instant for a timed one.' using errcode = 'check_violation';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_event_series() from public, anon, authenticated;
-- After events_check (named to sort after it), so the time zone is known.
create trigger events_series_rules before insert or update on public.events
  for each row execute function private.check_event_series();

-- An event still goes to the trash and never away outright, except an exception, which its organizer takes away
-- to bring the occurrence back as the series has it. Its guests and notices go with it.
grant delete on public.events to authenticated;
create policy events_delete_exception on public.events for delete to authenticated
  using (series_id is not null and organizer_id = (select auth.uid()));

-- The keys of each series' exceptions, live or deleted, for someone who reads the series: what the week leaves out
-- of it when working out its occurrences, even an exception they can't read themselves (which shows as Busy, or
-- not at all). Keys only, never what changed.
create or replace function public.series_exceptions(ws uuid, series uuid[])
returns table (series_id uuid, occurrence text)
language sql stable security definer set search_path = '' as $$
  select o.series_id, o.occurrence
  from public.events s
  join public.events o on o.series_id = s.id
  where private.is_workspace_member(ws)
    and s.workspace_id = ws
    and s.id = any (series)
    and private.can_read_event(s.workspace_id, s.client_id, s.matter_id, s.visibility, s.organizer_id, s.id)
  order by o.series_id, o.occurrence
  limit 20000;
$$;
revoke all on function public.series_exceptions(uuid, uuid[]) from public, anon;
grant execute on function public.series_exceptions(uuid, uuid[]) to authenticated, service_role;

-- ───────────────────────────── 2. answers to one occurrence ─────────────────────────────
create table public.event_occurrence_answers (
  event_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  occurrence text not null check (occurrence ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z)?$'),
  user_id uuid not null,
  response text not null check (response in ('yes', 'no', 'maybe')),
  note text check (note is null or length(note) <= 300),
  responded_at timestamptz not null default now(),
  primary key (event_id, user_id, occurrence),
  foreign key (event_id, workspace_id) references public.events (id, workspace_id) on delete cascade,
  -- Only a guest of the series answers; taking them off it takes their answers too.
  foreign key (event_id, user_id) references public.event_guests (event_id, user_id) on delete cascade
);
create index event_occurrence_answers_event_idx on public.event_occurrence_answers (event_id, workspace_id);
create index event_occurrence_answers_workspace_idx on public.event_occurrence_answers (workspace_id);

-- Whether the person asking is a guest of a live series in their firm.
create or replace function private.can_answer_occurrence(evt uuid, ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws) and exists (
    select 1
    from public.events e
    join public.event_guests g on g.event_id = e.id and g.user_id = (select auth.uid())
    where e.id = evt and e.workspace_id = ws and e.recurrence is not null and e.deleted_at is null
  );
$$;
revoke all on function private.can_answer_occurrence(uuid, uuid) from public, anon;
grant execute on function private.can_answer_occurrence(uuid, uuid) to authenticated, service_role;

-- The note trimmed, and the database stamps when the answer changed.
create or replace function private.check_occurrence_answer()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.note := nullif(btrim(new.note), '');
  if tg_op = 'UPDATE' and new.response is not distinct from old.response and new.note is not distinct from old.note then
    new.responded_at := old.responded_at;
  else
    new.responded_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.check_occurrence_answer() from public, anon, authenticated;
create trigger event_occurrence_answers_check before insert or update on public.event_occurrence_answers
  for each row execute function private.check_occurrence_answer();

alter table public.event_occurrence_answers enable row level security;
revoke all on public.event_occurrence_answers from anon, authenticated;
grant select, delete on public.event_occurrence_answers to authenticated;
grant insert (event_id, workspace_id, occurrence, user_id, response, note) on public.event_occurrence_answers to authenticated;
grant update (response, note) on public.event_occurrence_answers to authenticated;
grant all on public.event_occurrence_answers to service_role;

-- The series' readers read its answers; a guest of it answers for themselves; the organizer clears them, as a
-- new time does.
create policy event_occurrence_answers_select on public.event_occurrence_answers for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_occurrence_answers.event_id and e.workspace_id = event_occurrence_answers.workspace_id));
create policy event_occurrence_answers_insert on public.event_occurrence_answers for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.can_answer_occurrence(event_id, workspace_id)));
create policy event_occurrence_answers_update on public.event_occurrence_answers for update to authenticated
  using (user_id = (select auth.uid()) and (select private.can_answer_occurrence(event_id, workspace_id)))
  with check (user_id = (select auth.uid()) and (select private.can_answer_occurrence(event_id, workspace_id)));
create policy event_occurrence_answers_delete on public.event_occurrence_answers for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.events e
      where e.id = event_occurrence_answers.event_id and e.workspace_id = event_occurrence_answers.workspace_id
        and e.organizer_id = (select auth.uid())
    )
  );

-- ───────────────────────────── 3. notices name the occurrence ─────────────────────────────
alter table public.notifications
  add column occurrence text,
  add constraint notifications_occurrence check (occurrence is null or (kind = 'rsvp' and length(occurrence) <= 30));

-- As before, with the occurrence an answer was to.
drop function private.notify_event(uuid, uuid, text, uuid, text, uuid);
create or replace function private.notify_event(ws uuid, recipient uuid, notice_kind text, evt uuid, notice_detail text, actor uuid, occ text default null)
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
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, event_id, detail, actor_id, occurrence)
  values (ws, recipient, notice_kind, obj, rec, evt, notice_detail, actor, occ);
end;
$$;
revoke all on function private.notify_event(uuid, uuid, text, uuid, text, uuid, text) from public, anon;
grant execute on function private.notify_event(uuid, uuid, text, uuid, text, uuid, text) to authenticated, service_role;

-- A guest's answer to one occurrence tells the organizer, with its date.
create or replace function private.notify_occurrence_answer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.response is not distinct from old.response then
    return null;
  end if;
  perform private.notify_event(
    new.workspace_id, (select e.organizer_id from public.events e where e.id = new.event_id), 'rsvp', new.event_id, new.response,
    (select auth.uid()), new.occurrence
  );
  return null;
end;
$$;
revoke all on function private.notify_occurrence_answer() from public, anon, authenticated;
create trigger event_occurrence_answers_notify after insert or update of response on public.event_occurrence_answers
  for each row execute function private.notify_occurrence_answer();

-- Inviting someone tells them, unless they're a series guest copied onto one of its changed occurrences: they were
-- invited already. A guest's own changed answer tells the organizer; answers copied by answering the series (one
-- level down) don't tell them again.
create or replace function private.notify_event_guest()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (
      select 1 from public.events x join public.event_guests sg on sg.event_id = x.series_id and sg.user_id = new.user_id
      where x.id = new.event_id
    ) then
      return null;
    end if;
    perform private.notify_event(new.workspace_id, new.user_id, 'invite', new.event_id, null, (select auth.uid()));
  elsif new.response is distinct from old.response and new.response <> 'needs_action' and pg_trigger_depth() = 1 then
    perform private.notify_event(
      new.workspace_id, (select e.organizer_id from public.events e where e.id = new.event_id), 'rsvp', new.event_id, new.response, (select auth.uid())
    );
  end if;
  return null;
end;
$$;

-- Answering the series answers every occurrence: the guest's copies on its exceptions take the answer and note,
-- and their answers to single occurrences go, even when the series' own answer stays as it was (Yes to all events
-- after a No to one week).
create or replace function private.answer_series_occurrences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.events e where e.id = new.event_id and e.recurrence is not null) then
    return null;
  end if;
  update public.event_guests g set response = new.response, note = new.note
  from public.events x
  where x.series_id = new.event_id and g.event_id = x.id and g.user_id = new.user_id
    and (g.response is distinct from new.response or g.note is distinct from new.note);
  delete from public.event_occurrence_answers a where a.event_id = new.event_id and a.user_id = new.user_id;
  return null;
end;
$$;
revoke all on function private.answer_series_occurrences() from public, anon, authenticated;
create trigger event_guests_answer_series after update of response, note on public.event_guests
  for each row execute function private.answer_series_occurrences();

-- ───────────────────────────── 4. guests of a series ─────────────────────────────
-- As before (20261224001400), with two changes on adding a guest: a series guest copied onto an exception keeps
-- their answer to that occurrence, else to the series; and out of office declines neither a series nor those copies.
create or replace function private.check_event_guest()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  e record;
  away_note text;
  kept record;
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

  select ev.kind, ev.organizer_id, ev.client_id, ev.matter_id, ev.recurrence, ev.series_id, ev.occurrence,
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

  -- A series guest copied onto one of its changed occurrences keeps what they said.
  if e.series_id is not null then
    select coalesce(a.response, sg.response) as response,
           case when a.response is not null then a.note else sg.note end as note,
           case when a.response is not null then a.responded_at else sg.responded_at end as responded_at
      into kept
    from public.event_guests sg
    left join public.event_occurrence_answers a on a.event_id = sg.event_id and a.user_id = sg.user_id and a.occurrence = e.occurrence
    where sg.event_id = e.series_id and sg.user_id = new.user_id;
    if found then
      if me is not null then
        new.response := kept.response;
        new.note := kept.note;
        new.responded_at := kept.responded_at;
      end if;
      return new;
    end if;
  end if;
  -- A series isn't declined for a time off: its guest answers each occurrence.
  if e.recurrence is not null then
    return new;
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

-- ───────────────────────────── 5. busy time ─────────────────────────────
-- busy_blocks and member_busy return a single event or an exception as before, its series live, and a series once,
-- while it lasts: its rule and zone, the keys of its exceptions (whose own rows come on their own, or not at all
-- when deleted), and for a guest their answer to the series and their answers to single occurrences. A guest who
-- declined the series still comes when they said yes or maybe to an occurrence. The app works out the occurrences
-- in the range. Times only, never what.
drop function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz);
create or replace function public.busy_blocks(ws uuid, members uuid[], range_from timestamptz, range_to timestamptz)
returns table (
  member_id uuid, all_day boolean, starts_at timestamptz, ends_at timestamptz, start_date date, end_date date,
  time_zone text, recurrence text, skips text[], answer text, answers jsonb
)
language sql stable security definer set search_path = '' as $$
  select x.member_id, e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date, e.time_zone, e.recurrence,
    case when e.recurrence is null then '{}'::text[]
      else array(select o.occurrence from public.events o where o.series_id = e.id order by o.occurrence) end,
    x.answer, x.answers
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  cross join lateral (
    select e.organizer_id as member_id, null::text as answer, '{}'::jsonb as answers
    union all
    select g.user_id, g.response, a.answers
    from public.event_guests g
    cross join lateral (
      select coalesce(jsonb_object_agg(o.occurrence, o.response), '{}'::jsonb) as answers
      from public.event_occurrence_answers o where o.event_id = g.event_id and o.user_id = g.user_id
    ) a
    where g.event_id = e.id and (g.response <> 'no' or a.answers @? '$.* ? (@ != "no")')
  ) x
  where private.is_workspace_member(ws)
    and e.workspace_id = ws
    and x.member_id = any (members)
    and e.deleted_at is null
    and e.kind <> 'deadline'
    and (e.series_id is null or exists (select 1 from public.events p where p.id = e.series_id and p.deleted_at is null))
    and case
      when e.recurrence is not null then
        (case when e.all_day then (e.start_date::timestamp at time zone w.timezone) < range_to else e.starts_at < range_to end)
        and (e.repeats_until is null or case
          when e.all_day then ((e.repeats_until + (e.end_date - e.start_date))::timestamp at time zone w.timezone) > range_from
          else ((e.repeats_until + 1)::timestamp at time zone e.time_zone) + (e.ends_at - e.starts_at) > range_from
        end)
      when e.all_day then (e.start_date::timestamp at time zone w.timezone) < range_to and (e.end_date::timestamp at time zone w.timezone) > range_from
      else e.starts_at < range_to and e.ends_at > range_from
    end
    and not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)
  order by coalesce(e.starts_at, e.start_date::timestamptz), x.member_id
  limit 2000;
$$;
revoke all on function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz) from public, anon;
grant execute on function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz) to authenticated, service_role;

-- Find a time names what's being edited so it isn't busy time against itself: a single event or an exception by
-- except_event, the whole series by except_event alone, or one of its occurrences by except_event and
-- except_occurrence (that occurrence joins the skips).
drop function public.member_busy(uuid, uuid[], timestamptz, timestamptz, uuid);
create or replace function public.member_busy(
  ws uuid, members uuid[], range_from timestamptz, range_to timestamptz, except_event uuid default null, except_occurrence text default null
)
returns table (
  member_id uuid, starts_at timestamptz, ends_at timestamptz, away boolean, all_day boolean, start_date date, end_date date,
  time_zone text, recurrence text, skips text[], answer text, answers jsonb
)
language sql stable security definer set search_path = '' as $$
  select x.member_id, lower(s.span), upper(s.span), e.kind = 'out_of_office', e.all_day, e.start_date, e.end_date, e.time_zone, e.recurrence,
    case when e.recurrence is null then '{}'::text[]
      else array(
        select o.occurrence from public.events o where o.series_id = e.id
        union
        select except_occurrence where except_occurrence is not null and e.id = except_event
        order by 1
      ) end,
    x.answer, x.answers
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  cross join lateral (select private.event_range(e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date, w.timezone) as span) s
  cross join lateral (
    select e.organizer_id as member_id, null::text as answer, '{}'::jsonb as answers
    union all
    select g.user_id, g.response, a.answers
    from public.event_guests g
    cross join lateral (
      select coalesce(jsonb_object_agg(o.occurrence, o.response), '{}'::jsonb) as answers
      from public.event_occurrence_answers o where o.event_id = g.event_id and o.user_id = g.user_id
    ) a
    where g.event_id = e.id and (g.response <> 'no' or a.answers @? '$.* ? (@ != "no")')
  ) x
  where private.is_workspace_member(ws)
    and e.workspace_id = ws
    and x.member_id = any (members)
    and e.deleted_at is null
    and e.kind <> 'deadline'
    and (e.id is distinct from except_event or (e.recurrence is not null and except_occurrence is not null))
    and (e.series_id is null or exists (select 1 from public.events p where p.id = e.series_id and p.deleted_at is null))
    and case
      when e.recurrence is not null then
        lower(s.span) < range_to
        and (e.repeats_until is null or case
          when e.all_day then ((e.repeats_until + (e.end_date - e.start_date))::timestamp at time zone w.timezone) > range_from
          else ((e.repeats_until + 1)::timestamp at time zone e.time_zone) + (e.ends_at - e.starts_at) > range_from
        end)
      else
        case
          when e.all_day then e.start_date <= (range_to at time zone w.timezone)::date and e.end_date >= (range_from at time zone w.timezone)::date
          else e.starts_at < range_to and e.ends_at > range_from
        end
        and s.span && tstzrange(range_from, range_to)
    end
  order by 2, 1
  limit 5000;
$$;
revoke all on function public.member_busy(uuid, uuid[], timestamptz, timestamptz, uuid, text) from public, anon;
grant execute on function public.member_busy(uuid, uuid[], timestamptz, timestamptz, uuid, text) to authenticated, service_role;
