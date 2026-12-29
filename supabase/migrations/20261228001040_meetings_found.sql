-- M7 Meetings, redesign R5: ⌘K finds meetings by their titles and their notes, and Meetings' own lists and search read
-- the same way.
--
-- Whether a meeting is the caller's to read takes a millisecond to ask, and row-level security asks it of every row a
-- query passes over: at a firm with 20,000 meetings a search took 22 seconds, and the folders in the sidebar 7. These
-- functions look first at which meetings are meant, and then ask about those, once for each client and matter they're on.
-- The rule is the one the policies have, and packages/db/test/meetings-found.test.ts holds the two together.

-- ───────────────────────────── 1. words ─────────────────────────────
-- Saving a note waits while the words are read, so both tables are taken at once or not yet: holding one while waiting for
-- the other could stop someone's save, or this. It waits a tenth of a second for each, then lets go of both and tries
-- again, for half a minute or so: Postgres looks for a deadlock only after a second.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.meeting_sessions, public.meeting_notes in share mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'Meetings is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- Titles and notes as Messages' search reads its messages: without case, accents or signs.
create index meeting_sessions_words_idx on public.meeting_sessions using gin (to_tsvector('simple', private.search_words(title)));
create index meeting_notes_words_idx on public.meeting_notes using gin (to_tsvector('simple', private.search_words(body)));

-- ───────────────────────────── 2. which of these may I open ─────────────────────────────
-- The meetings among these that the caller can open, as meeting_sessions_select has it. Many meetings are on the same
-- few matters, and an event is nearly always where its meeting is and anyone's there to see, so little is left to ask.
create or replace function private.open_meetings(among uuid[])
returns setof uuid
-- Not as the caller plans its own queries: under meetings_in's setting each check below would be planned again every time.
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'auto' as $$
declare
  nothing constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  return query
  with asked as materialized (
    select s.id, s.workspace_id, s.event_id, s.client_id, s.matter_id, coalesce(s.client_id, nothing) as c, coalesce(s.matter_id, nothing) as m
    from public.meeting_sessions s where s.id = any (among)
  ), places as materialized (
    select p.workspace_id, p.c, p.m
    from (select distinct a.workspace_id, a.client_id, a.matter_id, a.c, a.m from asked a offset 0) p
    where private.can_see_linked(p.workspace_id, p.client_id, p.matter_id)
  )
  select a.id
  from asked a
  join places p on p.workspace_id = a.workspace_id and p.c = a.c and p.m = a.m
  left join public.events e on e.id = a.event_id
  where case
    when a.event_id is null then true
    when e.visibility = 'default' and (e.workspace_id, e.client_id, e.matter_id) is not distinct from (a.workspace_id, a.client_id, a.matter_id) then true
    else private.can_open_meeting_event(a.event_id)
  end;
end;
$$;
revoke all on function private.open_meetings(uuid[]) from public, anon;
grant execute on function private.open_meetings(uuid[]) to authenticated, service_role;

-- ───────────────────────────── 3. lists and searches ─────────────────────────────
-- The newest meetings in a folder ('home' has those that have started, 'all' every one) that the caller can open, at
-- most `take`. With `terms`, each for to_tsquery, the ones that have every term in the title or in a note the caller can
-- read; `by_title` when the title alone has them all, and those come first when `titles_first`.
create or replace function private.meetings_in(ws uuid, folder text, matter uuid, terms text[], titles_first boolean, take integer)
returns table (id uuid, by_title boolean)
-- Planned for the words it's given, so their index is used.
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  hits uuid[];
  titled boolean[];
  given integer := 0;
  added integer;
  first integer := 1;
  size integer := greatest(take, 1) * 3;
begin
  if me is null or not private.is_workspace_member(ws) then return; end if;
  with said as (
    select t.n, x.id, x.title
    from unnest(terms) with ordinality t (words, n)
    cross join lateral (
      select s.id, true from public.meeting_sessions s
      where s.workspace_id = ws and to_tsvector('simple', private.search_words(s.title)) @@ to_tsquery('simple', t.words)
      union all
      select nt.session_id, false from public.meeting_notes nt
      where nt.workspace_id = ws and to_tsvector('simple', private.search_words(nt.body)) @@ to_tsquery('simple', t.words)
        and (nt.author_id = me or nt.visibility = 'matter')
    ) x (id, title)
  ), found as (
    select w.id, count(distinct w.n) filter (where w.title) = cardinality(terms) as by_title
    from said w group by w.id having count(distinct w.n) = cardinality(terms)
  ), listed as (
    select s.id, s.starts_at, coalesce(f.by_title, false) as by_title
    from public.meeting_sessions s
    left join found f on f.id = s.id
    where s.workspace_id = ws and (terms is null or f.id is not null)
      and case folder
        when 'home' then s.starts_at <= now()
        when 'all' then true
        when 'shared' then s.organizer_id <> me
        when 'mine' then s.organizer_id = me or s.id in (select nt.session_id from public.meeting_notes nt where nt.author_id = me)
        when 'unfiled' then s.matter_id is null and s.state <> 'canceled'
        when 'matter' then s.matter_id = matter
        else false
      end
  )
  select array_agg(l.id order by (titles_first and l.by_title) desc, l.starts_at desc, l.id),
         array_agg(l.by_title order by (titles_first and l.by_title) desc, l.starts_at desc, l.id)
  into hits, titled from listed l;
  -- From the top, a few at a time, until there are enough the caller can open.
  while first <= cardinality(hits) and given < take loop
    return query
    select h.id, h.by_title
    from unnest(hits[first:first + size - 1], titled[first:first + size - 1]) with ordinality h (id, by_title, n)
    join private.open_meetings(hits[first:first + size - 1]) o (id) on o.id = h.id
    order by h.n limit take - given;
    get diagnostics added = row_count;
    given := given + added;
    first := first + size;
    size := size * 10;
  end loop;
end;
$$;
revoke all on function private.meetings_in(uuid, text, uuid, text[], boolean, integer) from public, anon;
grant execute on function private.meetings_in(uuid, text, uuid, text[], boolean, integer) to authenticated, service_role;

-- ───────────────────────────── 4. folders ─────────────────────────────
-- The sidebar's folders: the matters met on most recently, at most `most`, and how many meetings each has that the caller
-- can open; and a row with no matter for the meetings filed to none. Canceled ones don't count.
create or replace function private.meeting_folders(ws uuid, most integer)
returns table (matter_id uuid, name text, meetings integer) language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f record;
  given integer := 0;
begin
  if not private.is_workspace_member(ws) then return; end if;
  return query
  select null::uuid, null::text, count(*)::integer
  from private.open_meetings(array(select s.id from public.meeting_sessions s where s.workspace_id = ws and s.matter_id is null and s.state <> 'canceled'));
  for f in
    select mt.id, mt.name, mt.client_id, count(*)::integer as meetings
    from public.meeting_sessions s
    join public.matters mt on mt.id = s.matter_id
    left join public.events e on e.id = s.event_id
    where s.workspace_id = ws and s.state <> 'canceled'
      -- What's asked of the matter below holds for a meeting that is where its matter is, and its event with it.
      and case when s.client_id is not distinct from mt.client_id then true else private.can_see_linked(s.workspace_id, s.client_id, s.matter_id) end
      and case
        when s.event_id is null then true
        when e.visibility = 'default' and (e.workspace_id, e.client_id, e.matter_id) is not distinct from (s.workspace_id, mt.client_id, mt.id) then true
        else private.can_open_meeting_event(s.event_id)
      end
    group by mt.id
    order by max(s.starts_at) desc, mt.name, mt.id
  loop
    exit when given >= most;
    if private.can_see_linked(ws, f.client_id, f.id) then
      matter_id := f.id; name := f.name; meetings := f.meetings;
      return next;
      given := given + 1;
    end if;
  end loop;
end;
$$;
revoke all on function private.meeting_folders(uuid, integer) from public, anon;
grant execute on function private.meeting_folders(uuid, integer) to authenticated, service_role;
