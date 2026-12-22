-- M7 Meetings, slice 3 (docs/phases/m7-meetings.md): Calendar and the matter.
--
-- 1. One meeting per real calendar occurrence. A meeting opened from an event is keyed on the event, a repeating
--    event's by its series and the occurrence's original start (as an exception keeps it), so moving the event, or
--    one time of a series, keeps the link. A meeting can still be made with no event.
-- 2. public.meeting_for_event finds that meeting or makes it, as the person asking: only someone who can open the
--    event (its client and matter, and a private event's organizer and guests) gets one. Two people opening it at
--    once get the same meeting. While it's still to come it follows the event's time.
-- 3. Reading a meeting made from an event also takes reading the event, so a colleague who sees only that someone
--    is busy then can't open its notes, whatever their matter access.
-- 4. The timeline of a client and of a matter lists their meetings, at their start, once started (not canceled).
-- 5. Changing a meeting's matter is confirmed in the app, and the database checks the new matter as it always does.

-- ───────────────────────────── 1. the link ─────────────────────────────
alter table public.meeting_sessions
  -- The event, a repeating one's series; and which time of the series, as its occurrence key (null for a one-off).
  add column event_id uuid,
  add column occurrence text check (occurrence is null or length(occurrence) between 10 and 40),
  -- An event emptied from the trash leaves its meetings, unlinked.
  add constraint meeting_sessions_event_fkey foreign key (event_id, workspace_id) references public.events (id, workspace_id)
    on delete set null (event_id);
create unique index meeting_sessions_event_key on public.meeting_sessions (event_id, (coalesce(occurrence, ''))) where event_id is not null;
create index meeting_sessions_event_idx on public.meeting_sessions (event_id, workspace_id) where event_id is not null;

-- Before a meeting is made or changed: a link is made only to an event the person can open, to a series' own row,
-- and never changed after (an event emptied from the trash takes it away).
create or replace function private.check_meeting_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  e public.events;
begin
  if tg_op = 'UPDATE' then
    if (new.event_id is distinct from old.event_id and new.event_id is not null) or new.occurrence is distinct from old.occurrence then
      raise exception 'A meeting''s calendar event can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.event_id is null then
    if new.occurrence is not null then
      raise exception 'An occurrence is a time of an event.' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  select * into e from public.events where id = new.event_id and workspace_id = new.workspace_id;
  if not found or e.series_id is not null or (e.recurrence is null) <> (new.occurrence is null)
     or ((select auth.uid()) is not null
         and not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)) then
    raise exception 'That event can''t be found.' using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_event() from public, anon, authenticated;
create trigger meeting_sessions_event before insert or update of event_id, occurrence on public.meeting_sessions
  for each row execute function private.check_meeting_event();

-- ───────────────────────────── 2. finding or making it ─────────────────────────────
-- `e` is any event row the card shows: a one-off, a series (with `at`, the occurrence's key), or an exception
-- (which carries its own key). Returns the meeting's id.
create or replace function public.meeting_for_event(e uuid, at text default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  opened public.events;
  root public.events;
  src public.events;
  key text;
  starts timestamptz;
  ends timestamptz;
  runner uuid;
  made uuid;
begin
  select * into opened from public.events where id = e and deleted_at is null;
  if not found or me is null
     or not private.can_read_event(opened.workspace_id, opened.client_id, opened.matter_id, opened.visibility, opened.organizer_id, opened.id) then
    raise exception 'That event can''t be found.' using errcode = 'no_data_found';
  end if;
  if opened.kind not in ('meeting', 'hearing', 'deposition', 'consultation') then
    raise exception 'Only a meeting, hearing, deposition or consultation has meeting notes.' using errcode = 'check_violation';
  end if;

  if opened.series_id is not null then
    -- One time of a series, changed on its own: its own times, the series' key.
    select * into root from public.events where id = opened.series_id;
    key := opened.occurrence;
    src := opened;
  elsif opened.recurrence is not null then
    root := opened;
    key := at;
    if key is null or length(key) not between 10 and 40
       or (root.all_day and key !~ '^\d{4}-\d{2}-\d{2}$') or (not root.all_day and key !~ '^\d{4}-\d{2}-\d{2}T') then
      raise exception 'Which time of the repeating event isn''t clear.' using errcode = 'check_violation';
    end if;
    -- The time as changed on its own, if it was (a deleted time has no meeting).
    select * into src from public.events x where x.series_id = root.id and x.occurrence = key;
    if found and src.deleted_at is not null then
      raise exception 'That event can''t be found.' using errcode = 'no_data_found';
    end if;
    if not found then
      src := root;
      if root.all_day then
        starts := key::date::timestamp at time zone root.time_zone;
        ends := (key::date + (root.end_date - root.start_date))::timestamp at time zone root.time_zone;
      else
        starts := key::timestamptz;
        ends := starts + (root.ends_at - root.starts_at);
      end if;
    end if;
  else
    root := opened;
    key := null;
    src := opened;
  end if;
  if starts is null then
    if src.all_day then
      starts := src.start_date::timestamp at time zone src.time_zone;
      ends := src.end_date::timestamp at time zone src.time_zone;
    else
      starts := src.starts_at;
      ends := src.ends_at;
    end if;
  end if;

  -- The event's organizer runs its meeting, unless they've left the firm.
  runner := case when exists (select 1 from public.workspace_members wm where wm.workspace_id = root.workspace_id and wm.user_id = root.organizer_id)
                 then root.organizer_id else me end;
  insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, organizer_id, starts_at, ends_at, time_zone, created_by, event_id, occurrence)
  values (root.workspace_id, left(src.title, 300), src.client_id, src.matter_id, runner, starts, ends, root.time_zone, me, root.id, key)
  on conflict (event_id, (coalesce(occurrence, ''))) where event_id is not null do nothing
  returning id into made;
  if made is not null then
    return made;
  end if;
  select ms.id into made from public.meeting_sessions ms where ms.event_id = root.id and coalesce(ms.occurrence, '') = coalesce(key, '');
  -- Still to come, it follows the event when the event moved.
  update public.meeting_sessions ms set starts_at = starts, ends_at = ends
  where ms.id = made and ms.state = 'scheduled' and (ms.starts_at, ms.ends_at) is distinct from (starts, ends);
  return made;
end;
$$;
revoke all on function public.meeting_for_event(uuid, text) from public, anon;
grant execute on function public.meeting_for_event(uuid, text) to authenticated, service_role;

-- ───────────────────────────── 3. reading takes the event ─────────────────────────────
-- Whether the person asking may open a meeting's event, if it has one.
create or replace function private.can_open_meeting_event(ev uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select ev is null or exists (
    select 1 from public.events e
    where e.id = ev and private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)
  );
$$;
revoke all on function private.can_open_meeting_event(uuid) from public, anon;
grant execute on function private.can_open_meeting_event(uuid) to authenticated, service_role;

drop policy meeting_sessions_select on public.meeting_sessions;
create policy meeting_sessions_select on public.meeting_sessions for select to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)) and private.can_open_meeting_event(event_id));

create or replace function private.can_read_meeting(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meeting_sessions ms
    where ms.id = s and private.can_see_linked(ms.workspace_id, ms.client_id, ms.matter_id) and private.can_open_meeting_event(ms.event_id)
  );
$$;

-- runs_meeting reads the session as its definer: it too takes the event.
create or replace function private.runs_meeting(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meeting_sessions ms
    where ms.id = s and ms.organizer_id = (select auth.uid())
      and private.can_see_linked(ms.workspace_id, ms.client_id, ms.matter_id) and private.can_open_meeting_event(ms.event_id)
  );
$$;

-- ───────────────────────────── 4. the timeline ─────────────────────────────
-- main's latest (20261224002500_agreements_in_clients.sql), unchanged but for the branch that adds meetings.
create or replace function public.timeline(
  target_object text,
  target_id uuid,
  kinds text[] default null,
  by_member uuid default null,
  before_at timestamptz default null,
  before_key text default null,
  size integer default 50,
  pinned_only boolean default false
)
returns table (
  key text,
  kind text,
  id uuid,
  at timestamptz,
  by_id uuid,
  by_name text,
  title text,
  body text,
  matter_id uuid,
  matter_number text,
  person_id uuid,
  data jsonb,
  pinned boolean
)
language sql stable security invoker set search_path = '' as $$
  with items as (
    select a.kind::text as kind, a.id::text as ref, a.id, a.occurred_at as at, a.created_by as by_id, a.title, a.body,
           a.matter_id, a.person_id,
           case a.kind
             when 'call' then jsonb_build_object('direction', a.direction, 'outcome', a.outcome, 'duration_minutes', a.duration_minutes)
             when 'meeting' then jsonb_build_object('duration_minutes', a.duration_minutes)
             else '{}'::jsonb
           end || jsonb_build_object('mentions', to_jsonb(coalesce(a.mentions, '{}'))) as data
    from public.activities a
    where a.deleted_at is null
      and ((target_object = 'client' and a.client_id = target_id)
        or (target_object = 'person' and a.person_id = target_id)
        or (target_object = 'matter' and a.matter_id = target_id))
    union all
    select 'task', t.id::text, t.id, t.completed_at, t.completed_by, t.title, coalesce(t.notes, ''), t.matter_id, t.person_id, '{}'::jsonb
    from public.tasks t
    where t.deleted_at is null and t.completed_at is not null
      and ((target_object = 'client' and t.client_id = target_id)
        or (target_object = 'person' and t.person_id = target_id)
        or (target_object = 'matter' and t.matter_id = target_id))
    union all
    -- An email thread, by the latest message in it. Its colleague is the mailbox's owner.
    select 'email', m.id::text, m.id, m.last_message_at, b.owner_id, m.subject, coalesce(last.body_text, ''), m.matter_id, null::uuid,
           jsonb_build_object(
             'messages', counted.n,
             'last_from', coalesce(nullif(last.from_name, ''), last.from_address, ''),
             'last_inbound', coalesce(last.direction::text = 'inbound', false)
           )
    from public.mail_threads m
    join public.mailboxes b on b.id = m.mailbox_id
    cross join lateral (select count(*)::int as n from public.mail_messages x where x.thread_id = m.id) counted
    left join lateral (
      select x.direction, x.from_name, x.from_address, x.body_text
      from public.mail_messages x where x.thread_id = m.id
      order by x.sent_at desc limit 1
    ) last on true
    where (target_object = 'client' and m.client_id = target_id)
       or (target_object = 'matter' and m.matter_id = target_id)
    union all
    -- A move between stages. A matter placed in its first work stage as it opens hasn't moved there:
    -- its move to Open says so. Its id is the matter's, for opening it.
    select 'stage', lpad(pc.id::text, 19, '0'), sm.id, pc.changed_at, pc.changed_by,
           'Moved to ' || coalesce(ts.name, 'a stage since removed'), '', sm.id, null::uuid,
           jsonb_build_object('from', fs.name, 'to', ts.name, 'pipeline', tp.name,
             'matter_number', sm.number, 'matter_name', sm.name)
    from public.property_changes pc
    join public.matters sm on sm.id = pc.record_id
    left join public.pipeline_stages ts on ts.id::text = pc.new_value #>> '{}'
    left join public.pipelines tp on tp.id = ts.pipeline_id
    left join public.pipeline_stages fs on fs.id::text = pc.old_value #>> '{}'
    where pc.object = 'matter'
      and jsonb_typeof(pc.new_value) = 'string'
      and (pc.property = 'intake_stage_id' or (pc.property = 'work_stage_id' and jsonb_typeof(pc.old_value) = 'string'))
      and sm.deleted_at is null
      and ((target_object = 'matter' and sm.id = target_id) or (target_object = 'client' and sm.client_id = target_id))
    union all
    -- A merge, on both records.
    select 'merge', r.id::text,
           case when r.kept_id = target_id then r.merged_id else r.kept_id end,
           r.merged_at, r.merged_by,
           case when r.kept_id = target_id then 'Merged ' || r.merged_name || ' into this record'
                else 'Merged into ' || coalesce(kept.name, 'another record') end,
           '', null::uuid, null::uuid,
           jsonb_build_object(
             'role', case when r.kept_id = target_id then 'kept' else 'merged' end,
             'other_id', case when r.kept_id = target_id then r.merged_id else r.kept_id end,
             'other_name', case when r.kept_id = target_id then r.merged_name else kept.name end,
             'moved', r.moved,
             'took', to_jsonb(r.took))
    from public.record_merges r
    left join lateral (
      select c.name from public.clients c where r.object = 'client' and c.id = r.kept_id
      union all
      select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email)
      from public.people p where r.object = 'person' and p.id = r.kept_id
    ) kept on true
    where r.object = target_object and (r.kept_id = target_id or r.merged_id = target_id)
    union all
    -- An agreement, once everyone has signed it: on its client, its matter, and the people at the client who
    -- signed it, at the moment it completed. Its colleague is whoever sent it; who signed, its value and the
    -- signed copy's fingerprint come with it. Read as the member, so a walled matter's agreement stays walled.
    select 'agreement', ag.id::text, ag.id, ag.completed_at, ag.sent_by, ag.title, '', ag.matter_id,
           (select r.person_id from public.agreement_recipients r
            where r.agreement_id = ag.id and r.person_id is not null and r.role in ('signer', 'approver')
            order by r.signing_order, r.created_at limit 1),
           jsonb_build_object(
             'signers', coalesce((select jsonb_agg(r.name order by r.completed_at, r.signing_order)
                                  from public.agreement_recipients r
                                  where r.agreement_id = ag.id and r.status in ('signed', 'approved')), '[]'::jsonb),
             'value_cents', ag.value_cents,
             'currency', ag.currency,
             'hash', ag.content_hash)
    from public.agreements ag
    -- Found through the record's own index (client, matter, or the person's place on it), not by scanning
    -- every completed agreement. A person shows it only if they were asked to sign or approve it: a copy
    -- sent to them isn't something they did.
    where ag.id in (
            select x.id from public.agreements x where target_object = 'client' and x.client_id = target_id
            union all
            select x.id from public.agreements x where target_object = 'matter' and x.matter_id = target_id
            union all
            select r.agreement_id from public.agreement_recipients r
            where target_object = 'person' and r.person_id = target_id and r.role in ('signer', 'approver'))
      and ag.status = 'completed' and ag.completed_at is not null and ag.deleted_at is null
    union all
    -- A meeting from Meetings (M7), once it has started and unless it was canceled: on its client and its matter,
    -- at its start. Its colleague is whoever runs it. Read as the member, so a walled matter's meeting, or one
    -- whose calendar event they can't open, stays out (meeting_sessions' own policy).
    select 'session', ms.id::text, ms.id, ms.starts_at, ms.organizer_id, ms.title, '', ms.matter_id, null::uuid,
           jsonb_build_object('ends_at', ms.ends_at, 'state', ms.state)
    from public.meeting_sessions ms
    where ms.state <> 'canceled' and ms.starts_at <= now()
      and ((target_object = 'client' and ms.client_id = target_id) or (target_object = 'matter' and ms.matter_id = target_id))
  ),
  keyed as (
    select i.kind || ':' || i.ref as key, i.* from items i
  ),
  pin as (
    select rp.activity_id from public.record_pins rp where rp.object = target_object and rp.record_id = target_id
  )
  select k.key, k.kind, k.id, k.at, k.by_id,
         case when k.by_id is null then null else coalesce(nullif(p.display_name, ''), p.email, 'Former member') end,
         k.title, k.body, k.matter_id, mt.number, k.person_id, k.data,
         k.kind = 'note' and k.id in (select pin.activity_id from pin)
  from keyed k
  left join public.profiles p on p.id = k.by_id
  left join public.matters mt on mt.id = k.matter_id
  where (kinds is null or k.kind = any (kinds))
    and (by_member is null or k.by_id = by_member)
    and (before_at is null or (k.at, k.key) < (before_at, before_key))
    and (not pinned_only or (k.kind = 'note' and k.id in (select pin.activity_id from pin)))
  order by k.at desc, k.key desc
  limit least(greatest(coalesce(size, 50), 1), 200)
$$;
