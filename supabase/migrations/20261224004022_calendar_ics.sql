-- M2 Calendar, slice 5d: importing a calendar file (.ics), and busy time that says only whether someone attends.
--
-- An imported event keeps the UID its file gave it, so importing the same file again finds what's already there
-- rather than doubling it. The UID is the organizer's own: two members who import the same invitation each get their
-- own copy, and an event in the trash doesn't count, so importing it again brings it back as new. Exceptions share
-- their series' UID and carry none of their own.

alter table public.events
  add column ics_uid text check (ics_uid is null or length(ics_uid) between 1 and 255);

create unique index events_ics_uid_key on public.events (workspace_id, organizer_id, ics_uid)
  where ics_uid is not null and series_id is null and deleted_at is null;

-- busy_blocks and member_busy are as 20261224002600 left them, except that a guest's answers come down to whether
-- they attend: `attends` for the series (always true for its organizer), and `attending`, the single occurrences
-- where that differs. A colleague shown a private or walled series as Busy learns nothing more about how anyone
-- answered it.
drop function public.busy_blocks(uuid, uuid[], timestamptz, timestamptz);
create function public.busy_blocks(ws uuid, members uuid[], range_from timestamptz, range_to timestamptz)
returns table (
  member_id uuid, all_day boolean, starts_at timestamptz, ends_at timestamptz, start_date date, end_date date,
  time_zone text, recurrence text, skips text[], attends boolean, attending jsonb
)
language sql stable security definer set search_path = '' as $$
  select x.member_id, e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date, e.time_zone, e.recurrence,
    case when e.recurrence is null then '{}'::text[]
      else array(select o.occurrence from public.events o where o.series_id = e.id order by o.occurrence) end,
    x.attends, x.attending
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  cross join lateral (
    select e.organizer_id as member_id, true as attends, '{}'::jsonb as attending
    union all
    select g.user_id, g.response <> 'no', a.attending
    from public.event_guests g
    cross join lateral (
      select coalesce(jsonb_object_agg(o.occurrence, o.response <> 'no'), '{}'::jsonb) as attending
      from public.event_occurrence_answers o
      where o.event_id = g.event_id and o.user_id = g.user_id and (o.response <> 'no') <> (g.response <> 'no')
    ) a
    where g.event_id = e.id and (g.response <> 'no' or a.attending <> '{}'::jsonb)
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

drop function public.member_busy(uuid, uuid[], timestamptz, timestamptz, uuid, text);
create function public.member_busy(
  ws uuid, members uuid[], range_from timestamptz, range_to timestamptz, except_event uuid default null, except_occurrence text default null
)
returns table (
  member_id uuid, starts_at timestamptz, ends_at timestamptz, away boolean, all_day boolean, start_date date, end_date date,
  time_zone text, recurrence text, skips text[], attends boolean, attending jsonb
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
    x.attends, x.attending
  from public.events e
  join public.workspaces w on w.id = e.workspace_id
  cross join lateral (select private.event_range(e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date, w.timezone) as span) s
  cross join lateral (
    select e.organizer_id as member_id, true as attends, '{}'::jsonb as attending
    union all
    select g.user_id, g.response <> 'no', a.attending
    from public.event_guests g
    cross join lateral (
      select coalesce(jsonb_object_agg(o.occurrence, o.response <> 'no'), '{}'::jsonb) as attending
      from public.event_occurrence_answers o
      where o.event_id = g.event_id and o.user_id = g.user_id and (o.response <> 'no') <> (g.response <> 'no')
    ) a
    where g.event_id = e.id and (g.response <> 'no' or a.attending <> '{}'::jsonb)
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
