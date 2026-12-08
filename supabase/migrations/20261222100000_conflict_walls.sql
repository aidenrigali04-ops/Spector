-- M1 Clients and matters, slice 3 review (N1, N3): a conflict search's results keep to the walls.
--
-- 20261211000000's header says walls hold for a matter's parties. They didn't for its search: the next full
-- search, which only someone who can see every party may run, wrote each name it searched and each name it
-- found onto the matter and into its audit line, and everyone who reads the matter reads both. A party can
-- be the client of another matter's wall, and a hit can be on a walled matter.
--
-- 1. A matter's stored hits, and the audit lines of its searches, hold ids, not names. Each hit lists the
--    names that found it, as ids too: the matter's client, or a party on the matter.
-- 2. public.matter_conflict_review gives a reader the matter's last search with the names they may read. A hit
--    whose record or matter they can't read is left out, and so is one that only names they can't see found.
--    It says how many it left out, and whether the reader can see every name a full search asks about now.
-- 3. A search that can't see every party writes nothing. It used to replace the last full search's hits and
--    leave the matter stale; now the full search, and the status it led to, stand.
-- 4. Conflicts are cleared only by someone who can see every party and everything the search found.
--    Anyone with the say can still call it a conflict.
-- 5. A client's conflict check (made, or renamed) keeps its hits as ids in its audit line, which everyone who
--    reads the client reads.
-- 6. Searches stored before this are rewritten as ids. Their audit lines can't be: the log is append-only.

-- ───────────────────────────── 1. what a search asks about ─────────────────────────────
-- The names a matter's full conflict search asks about, as the caller can see them: the client's, then each
-- party's on it now in a searched role, in the order they joined. A party behind a wall isn't returned, and one
-- whose person the caller can't read comes back with no name. `source` is what the search keeps of it.
create or replace function private.searched_names(target uuid)
returns table (ord bigint, query text, role_as text, source jsonb)
language sql stable security invoker set search_path = '' as $$
  select 0::bigint, c.name, 'client'::text, jsonb_build_object('as', 'client', 'client_id', c.id)
  from public.matters m
  join public.clients c on c.id = m.client_id
  where m.id = target
  union all
  select row_number() over (order by mp.created_at, mp.id),
         coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization),
         mp.role::text,
         jsonb_build_object('as', mp.role, 'party_id', mp.id)
  from public.matter_parties mp
  left join public.people pe on pe.id = mp.person_id
  left join public.clients c on c.id = mp.client_id
  where mp.matter_id = target and mp.removed_at is null and private.searched_role(mp.role)
$$;
revoke all on function private.searched_names(uuid) from public, anon;
grant execute on function private.searched_names(uuid) to authenticated, service_role;

-- Whether the caller can see every name a full search of the matter asks about.
create or replace function private.sees_every_party(target uuid)
returns boolean
language sql stable security invoker set search_path = '' as $$
  select count(*) filter (where n.query is not null) >= private.searched_name_count(target)
  from private.searched_names(target) n
$$;
revoke all on function private.sees_every_party(uuid) from public, anon;
grant execute on function private.sees_every_party(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. the search ─────────────────────────────
-- A matter's own search: the client and the parties on the matter now, by someone who can see them all. It
-- covers them, so conflicts_stale is off again. Each hit once, with every name that found it; the hits in the
-- order their first name was searched, and as conflict_search ranks them under it.
create or replace function public.check_matter_conflicts(target uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  matter_row public.matters;
  asked jsonb;
  result_hits jsonb;
  checked timestamptz := now();
begin
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('checked', false, 'reason', 'missing');
  end if;
  -- One that can't see a party (behind a wall the caller isn't on) doesn't cover the matter, so it isn't kept.
  if not private.sees_every_party(target) then
    return jsonb_build_object('checked', false, 'reason', 'partial');
  end if;

  with names as (
    select n.ord, n.query, n.source from private.searched_names(target) n
  ),
  matched as (
    select n.ord, h.nth, n.source, h.kind, h.record_id, h.matter_id, h.role, h.deleted, h.removed
    from names n
    cross join lateral public.conflict_search(n.query, matter_row.workspace_id)
      with ordinality as h (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, nth)
    where h.matter_id is distinct from matter_row.id
      and not (h.kind = 'client' and h.record_id = matter_row.client_id and h.matter_id is null)
  ),
  found as (
    select x.kind, x.record_id, x.matter_id, x.role, bool_or(x.deleted) as deleted, bool_or(x.removed) as removed,
           min(x.ord * 100 + x.nth) as first, jsonb_agg(x.source order by x.ord) as sources
    from matched x
    group by x.kind, x.record_id, x.matter_id, x.role
  )
  select coalesce((select jsonb_agg(jsonb_build_object('kind', f.kind, 'record_id', f.record_id, 'matter_id', f.matter_id,
                                                       'role', f.role, 'deleted', f.deleted, 'removed', f.removed,
                                                       'sources', f.sources) order by f.first)
                   from found f), '[]'::jsonb),
         coalesce((select jsonb_agg(n.source order by n.ord) from names n), '[]'::jsonb)
  into result_hits, asked;

  -- The search's own write, and what the audit log keeps of it (private.audit_matter): ids only.
  perform set_config('spector.conflicts_search', jsonb_build_object('queries', asked)::text, true);
  update public.matters t
  set conflicts_status = 'in_review', conflicts_checked_at = checked, conflicts_hits = result_hits, conflicts_stale = false
  where t.id = target;
  perform set_config('spector.conflicts_search', '', true);

  return jsonb_build_object('checked', true, 'hits', result_hits, 'checked_at', checked);
end;
$$;

comment on column public.matters.conflicts_hits is
  'The last full conflict search''s hits, as ids: kind, record_id, matter_id, role, deleted, removed, and the names '
  'that found each (sources). Read through public.matter_conflict_review, which names only what the reader may read.';

-- ───────────────────────────── 3. reading it ─────────────────────────────
-- A matter's last conflict search as the caller may see it. Each hit comes with its record's name and its
-- matter's, under the first name that found it which the caller can see. A hit is left out when the caller
-- can't read its record or its matter, or when no name they can see found it; `hidden` counts those.
-- `sees_every_party`: whether the caller can see every name a full search of the matter asks about now.
create or replace function public.matter_conflict_review(target uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with stored as (
    select s.hit, s.ord
    from public.matters m
    cross join lateral jsonb_array_elements(m.conflicts_hits) with ordinality as s (hit, ord)
    where m.id = target
  ),
  shown as (
    select s.ord, s.hit, src.query, src.role_as,
           coalesce(c.name, btrim(p.first_name || coalesce(' ' || p.last_name, '')), o.organization) as name,
           c.status::text as status, hm.name as matter_name, hm.number as matter_number
    from stored s
    cross join lateral (
      select coalesce(sc.name, pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization) as query,
             f.source ->> 'as' as role_as
      from jsonb_array_elements(coalesce(s.hit -> 'sources', '[]'::jsonb)) with ordinality as f (source, nth)
      left join public.clients sc on f.source ->> 'as' = 'client' and sc.id = (f.source ->> 'client_id')::uuid
      left join public.matter_parties sp on sp.id = (f.source ->> 'party_id')::uuid and sp.matter_id = target
      left join public.clients pc on pc.id = sp.client_id
      left join public.people pp on pp.id = sp.person_id
      where coalesce(sc.name, pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization) is not null
      order by f.nth
      limit 1
    ) src
    left join public.clients c on s.hit ->> 'kind' = 'client' and c.id = (s.hit ->> 'record_id')::uuid
    left join public.people p on s.hit ->> 'kind' = 'person' and p.id = (s.hit ->> 'record_id')::uuid
    left join public.matter_parties o on s.hit ->> 'kind' = 'organization' and o.id = (s.hit ->> 'record_id')::uuid
    left join public.matters hm on hm.id = (s.hit ->> 'matter_id')::uuid
    where coalesce(c.id, p.id, o.id) is not null
      and (s.hit ->> 'matter_id' is null or hm.id is not null)
  )
  select jsonb_build_object(
    'hits', coalesce((select jsonb_agg(jsonb_build_object(
                        'kind', x.hit -> 'kind', 'record_id', x.hit -> 'record_id', 'name', x.name,
                        'matter_id', x.hit -> 'matter_id', 'matter_name', x.matter_name, 'matter_number', x.matter_number,
                        'role', x.hit -> 'role', 'status', x.status, 'deleted', x.hit -> 'deleted', 'removed', x.hit -> 'removed',
                        'query', x.query, 'as', x.role_as) order by x.ord)
                      from shown x), '[]'::jsonb),
    'hidden', (select count(*) from stored) - (select count(*) from shown),
    'sees_every_party', private.sees_every_party(target))
$$;
revoke all on function public.matter_conflict_review(uuid) from public, anon;
grant execute on function public.matter_conflict_review(uuid) to authenticated, service_role;

-- ───────────────────────────── 4. clearing ─────────────────────────────
-- After guard_matter_conflicts (trigger names sort): who may decide, and whether a search covers the parties,
-- come first. Then: the person clearing sees every party and everything the search found.
create or replace function private.guard_conflicts_clearing()
returns trigger language plpgsql set search_path = '' as $$
declare
  review jsonb;
begin
  if auth.uid() is null or new.conflicts_status <> 'cleared' or old.conflicts_status = 'cleared' then
    return new;
  end if;
  review := public.matter_conflict_review(new.id);
  if not (review ->> 'sees_every_party')::boolean or (review ->> 'hidden')::integer > 0 then
    raise exception 'Conflicts are cleared by someone who can see every party on the matter and everything its search found.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_conflicts_clearing() from public, anon, authenticated;

-- ───────────────────────────── 5. a client's conflict check ─────────────────────────────
-- A conflict search's hits as ids, for an audit line.
create or replace function private.conflict_hit_ids(hits jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', h -> 'kind', 'record_id', h -> 'record_id', 'matter_id', h -> 'matter_id', 'role', h -> 'role',
           'deleted', coalesce(h -> 'deleted', 'false'::jsonb), 'removed', coalesce(h -> 'removed', 'false'::jsonb)) order by x.ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(hits, '[]'::jsonb)) with ordinality as x (h, ord)
$$;
revoke all on function private.conflict_hit_ids(jsonb) from public, anon;
grant execute on function private.conflict_hit_ids(jsonb) to authenticated, service_role;

-- As 20261209000100's, with the hits as ids.
create or replace function private.audit_client()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  conflict_check jsonb := nullif(current_setting('spector.conflict_check', true), '')::jsonb;
begin
  if conflict_check is null then
    return null;
  end if;
  perform private.audit(new.workspace_id, 'client.conflicts_checked',
    format('Searched for conflicts before adding %s', new.name),
    'client', new.id::text,
    jsonb_build_object('conflict_check', conflict_check || jsonb_build_object('hits', private.conflict_hit_ids(conflict_check -> 'hits'))),
    new.created_by);
  return null;
end;
$$;

-- As 20261209000900's, with the hits as ids.
create or replace function private.audit_client_rename()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  given jsonb := nullif(current_setting('spector.conflict_check', true), '')::jsonb;
  evidence jsonb;
begin
  if given is not null and given ->> 'query' = btrim(new.name) then
    evidence := given;
  else
    select jsonb_build_object('query', btrim(new.name), 'hits', coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb)) into evidence
    from public.conflict_search(new.name, new.workspace_id) h
    where not (h.kind = 'client' and h.record_id = new.id);
  end if;
  perform private.audit(new.workspace_id, 'client.renamed', format('Renamed the client %s to %s', old.name, new.name),
    'client', new.id::text,
    jsonb_build_object('from', old.name, 'to', new.name,
      'conflict_check', evidence || jsonb_build_object('hits', private.conflict_hit_ids(evidence -> 'hits'))));
  return null;
end;
$$;

-- ───────────────────────────── 6. searches already stored ─────────────────────────────
-- Each hit as ids, with the name that found it: the client, or the party on the matter in that role with that
-- name. One whose party can't be matched keeps no name, so nobody sees it until the matter is searched again.
-- A hit already in this form stays as it is, so running this twice changes nothing.
update public.matters m
set conflicts_hits = (
  select coalesce(jsonb_agg(case when h.hit ? 'sources' then h.hit else jsonb_build_object(
           'kind', h.hit -> 'kind', 'record_id', h.hit -> 'record_id', 'matter_id', h.hit -> 'matter_id', 'role', h.hit -> 'role',
           'deleted', coalesce(h.hit -> 'deleted', 'false'::jsonb), 'removed', coalesce(h.hit -> 'removed', 'false'::jsonb),
           'sources', case
             when coalesce(h.hit ->> 'as', 'client') = 'client'
               then jsonb_build_array(jsonb_build_object('as', 'client', 'client_id', m.client_id))
             else coalesce((
               select jsonb_agg(jsonb_build_object('as', mp.role, 'party_id', mp.id) order by mp.created_at, mp.id)
               from public.matter_parties mp
               left join public.clients c on c.id = mp.client_id
               left join public.people pe on pe.id = mp.person_id
               where mp.matter_id = m.id and mp.role::text = h.hit ->> 'as'
                 and coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization) = h.hit ->> 'query'
             ), '[]'::jsonb)
           end) end order by h.ord), '[]'::jsonb)
  from jsonb_array_elements(m.conflicts_hits) with ordinality as h (hit, ord)
)
where m.conflicts_hits <> '[]'::jsonb
  and exists (select 1 from jsonb_array_elements(m.conflicts_hits) e where not e ? 'sources');

create trigger matters_guard_conflicts_clearing
  before update of conflicts_status on public.matters
  for each row execute function private.guard_conflicts_clearing();
