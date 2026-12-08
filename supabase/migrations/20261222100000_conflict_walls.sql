-- M1 Clients and matters, slice 3 review (N1, N3): a conflict search's results keep to the walls.
--
-- 20261211000000's header says walls hold for a matter's parties. They didn't for its search: the next full
-- search, which only someone who can see every party may run, wrote each name it searched and each name it
-- found onto the matter and into its audit line, and everyone who reads the matter reads both. A party can
-- be the client of another matter's wall, and a hit can be on a walled matter. Ids alone aren't enough: an id
-- beside the name that found it tells a reader that a walled matter exists, the roles on it, and words of a
-- walled party's name.
--
-- 1. What a search found is kept in public.conflict_evidence, one row for each hit and each name that found
--    it. Its policy is the reading rule: a reader selects a row only when they can read the searched matter,
--    the hit's record and matter, and the name that found it. The matter keeps only how many hits there were
--    (conflicts_hit_count); conflicts_hits is gone. Audit lines keep the count, when, and the names searched
--    (this matter's own client and parties, as ids). A client's conflict check keeps its count.
-- 2. public.matter_conflict_review gives a reader the matter's last search with the names they may read, and
--    how many hits they can't see. It reads conflict_evidence under the reader's own policy.
-- 3. A search that can't see every party, or every hit of the last search, writes nothing: the last full
--    search, and the status it led to, stand. Someone who sees everything may still search again.
-- 4. Conflicts are cleared only by someone who can see every party and everything the search found.
--    Anyone with the say can still call it a conflict.
-- 5. A rename made outside update_property runs no search past the walls: its line says it wasn't searched.
-- 6. Searches stored before this move to conflict_evidence, each hit under the name that found it, or under
--    "an earlier search" when that name can't be matched now (a party renamed or removed since).
-- 7. Audit lines written before this, which hold names, are shown only to the person who wrote them. They
--    stay in the log unchanged (it's append-only); whether to redact them is the owner's call (OPEN-ITEMS).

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

-- ───────────────────────────── 2. where a search's results are kept ─────────────────────────────
alter table public.matters
  add column conflicts_hit_count integer not null default 0 constraint matters_conflicts_hit_count check (conflicts_hit_count >= 0);
comment on column public.matters.conflicts_hit_count is
  'How many hits the last full conflict search found. What they are is in public.conflict_evidence.';

-- Each hit of a matter's last full search, once for each name that found it (`source`: the matter's client,
-- a party on it, or "earlier" for one stored before sources were kept). Nothing in a row says where it sits
-- among the others, a random id included: a reader who sees only some rows can't tell where the hidden ones
-- are, or which names found a hit they can see as well. The review orders them as it reads them.
create table public.conflict_evidence (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  checked_at timestamptz not null,
  kind text not null constraint conflict_evidence_kind check (kind in ('client', 'person', 'organization')),
  record_id uuid not null,
  hit_matter_id uuid,
  role text,
  deleted boolean not null default false,
  removed boolean not null default false,
  source jsonb not null constraint conflict_evidence_source check (
    source ->> 'as' = 'earlier'
    or (source ->> 'as' = 'client' and source ? 'client_id')
    or (source ->> 'as' not in ('client', 'earlier') and source ? 'party_id')),
  constraint conflict_evidence_once unique nulls not distinct (matter_id, kind, record_id, hit_matter_id, role, source)
);
create index conflict_evidence_workspace_idx on public.conflict_evidence (workspace_id);

alter table public.conflict_evidence enable row level security;
revoke all on public.conflict_evidence from public, anon, authenticated;
grant select on public.conflict_evidence to authenticated;
grant all on public.conflict_evidence to service_role;

-- The reading rule. A row is selected only by someone who reads the searched matter, the hit's record, the
-- matter the hit is on (if any), and the name that found it: the client's, or a party's on the searched
-- matter whose name they can see. "An earlier search" names nothing. Members never write it: the search's
-- own write does (private.keep_conflict_evidence).
create policy conflict_evidence_select on public.conflict_evidence for select to authenticated
  using (
    exists (select 1 from public.matters m where m.id = conflict_evidence.matter_id)
    and case conflict_evidence.kind
          when 'client' then exists (select 1 from public.clients c where c.id = conflict_evidence.record_id)
          when 'person' then exists (select 1 from public.people p where p.id = conflict_evidence.record_id)
          else exists (select 1 from public.matter_parties o where o.id = conflict_evidence.record_id)
        end
    and (conflict_evidence.hit_matter_id is null
         or exists (select 1 from public.matters hm where hm.id = conflict_evidence.hit_matter_id))
    and case conflict_evidence.source ->> 'as'
          when 'earlier' then true
          when 'client' then exists (select 1 from public.clients sc where sc.id = (conflict_evidence.source ->> 'client_id')::uuid)
          else exists (
            select 1 from public.matter_parties sp
            left join public.clients pc on pc.id = sp.client_id
            left join public.people pp on pp.id = sp.person_id
            where sp.id = (conflict_evidence.source ->> 'party_id')::uuid and sp.matter_id = conflict_evidence.matter_id
              and coalesce(pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization) is not null)
        end
  );

-- The search's own write keeps what it found: the hits it passes in spector.conflicts_search. Security
-- definer, so the search, which runs as the person searching, keeps rows they couldn't write themselves. A
-- write that records a search some other way (the server's) leaves none: there was nothing found to keep.
create or replace function private.keep_conflict_evidence()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  search jsonb := nullif(current_setting('spector.conflicts_search', true), '')::jsonb;
begin
  if new.conflicts_checked_at is not distinct from old.conflicts_checked_at then
    return null;
  end if;
  delete from public.conflict_evidence e where e.matter_id = new.id;
  insert into public.conflict_evidence
    (workspace_id, matter_id, checked_at, kind, record_id, hit_matter_id, role, deleted, removed, source)
  select new.workspace_id, new.id, new.conflicts_checked_at, h.hit ->> 'kind', (h.hit ->> 'record_id')::uuid,
         (h.hit ->> 'matter_id')::uuid, h.hit ->> 'role', coalesce((h.hit ->> 'deleted')::boolean, false),
         coalesce((h.hit ->> 'removed')::boolean, false), s.source
  from jsonb_array_elements(coalesce(search -> 'hits', '[]'::jsonb)) as h (hit)
  cross join lateral jsonb_array_elements(h.hit -> 'sources') as s (source);
  return null;
end;
$$;
revoke all on function private.keep_conflict_evidence() from public, anon, authenticated;

-- ───────────────────────────── 3. the search ─────────────────────────────
-- A matter's own search: the client and the parties on the matter now, by someone who can see them all and
-- everything the last search found. It covers them, so conflicts_stale is off again. Each hit once, with
-- every name that found it; the hits in the order their first name was searched, and as conflict_search
-- ranks them under it.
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
  -- One that can't see a party (behind a wall the caller isn't on) doesn't cover the matter, and one that
  -- can't see what the last search found would wipe it: neither is kept.
  if not private.sees_every_party(target) or (public.matter_conflict_review(target) ->> 'hidden')::integer > 0 then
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

  -- The search's own write. private.keep_conflict_evidence keeps the hits; the audit line keeps the count
  -- and the names asked about (private.audit_matter).
  perform set_config('spector.conflicts_search', jsonb_build_object('queries', asked, 'hits', result_hits)::text, true);
  update public.matters t
  set conflicts_status = 'in_review', conflicts_checked_at = checked, conflicts_hit_count = jsonb_array_length(result_hits),
      conflicts_stale = false
  where t.id = target;
  perform set_config('spector.conflicts_search', '', true);

  -- All of it is the caller's to see: they searched it.
  return jsonb_build_object('checked', true, 'hits', result_hits, 'checked_at', checked);
end;
$$;

-- As 20261211000000's, guarding the count where it guarded the hits: a search is recorded only by running one.
create or replace function private.guard_matter_conflicts()
returns trigger language plpgsql set search_path = '' as $$
declare
  searching boolean := coalesce(current_setting('spector.conflicts_search', true), '') <> '';
  reopening boolean := coalesce(current_setting('spector.conflicts_reopen', true), '') <> '';
begin
  if auth.uid() is not null and not private.can_create_in_firm(new.workspace_id) and (
       (tg_op = 'INSERT' and (new.conflicts_status <> 'not_started' or new.engagement_status = 'signed'))
       or (tg_op = 'UPDATE' and (
         (new.conflicts_status is distinct from old.conflicts_status
          and not (new.conflicts_status = 'in_review' and (searching or reopening)))
         or (new.engagement_status is distinct from old.engagement_status
             and 'signed' in (new.engagement_status, old.engagement_status))))) then
    raise exception 'Only the firm''s attorneys, admins and owners clear conflicts or sign an engagement.'
      using errcode = '42501';
  end if;
  if auth.uid() is not null and not searching
     and ((tg_op = 'INSERT' and (new.conflicts_checked_at is not null or new.conflicts_hit_count <> 0))
       or (tg_op = 'UPDATE' and (new.conflicts_checked_at is distinct from old.conflicts_checked_at
                                 or new.conflicts_hit_count is distinct from old.conflicts_hit_count))) then
    raise exception 'A conflict search is recorded only by running one.' using errcode = '42501';
  end if;
  -- The server may record a search some other way; what that search found isn't kept (no evidence is), so
  -- nor is how many.
  if auth.uid() is null and not searching and tg_op = 'UPDATE'
     and new.conflicts_checked_at is distinct from old.conflicts_checked_at then
    new.conflicts_hit_count := 0;
  end if;
  if auth.uid() is not null and not searching and not reopening
     and ((tg_op = 'INSERT' and new.conflicts_stale)
       or (tg_op = 'UPDATE' and new.conflicts_stale is distinct from old.conflicts_stale)) then
    raise exception 'Whether a conflict search covers the parties is recorded only by the search and the parties.'
      using errcode = '42501';
  end if;
  if new.conflicts_status = 'cleared' and (new.conflicts_checked_at is null or new.conflicts_stale)
     and (tg_op = 'INSERT' or old.conflicts_status is distinct from 'cleared') then
    raise exception 'Conflicts are cleared only after a conflict search that covers the matter''s parties.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- As 20261209001500's: each search is kept with how many it found and the names it asked about (this
-- matter's client and parties, as ids), and each clearing with the count it cleared. What was found is in
-- conflict_evidence, for those who may read it.
create or replace function private.audit_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  hit_count integer;
  search jsonb;
begin
  -- Creation is logged by the applied trigger (matter_created).
  if tg_op = 'INSERT' then
    return null;
  end if;

  if new.status is distinct from old.status then
    perform private.audit(new.workspace_id, 'matter.status_changed',
      format('Moved %s from %s to %s', new.name, old.status, new.status),
      'matter', new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;

  if new.conflicts_checked_at is not null and new.conflicts_checked_at is distinct from old.conflicts_checked_at then
    hit_count := new.conflicts_hit_count;
    search := nullif(current_setting('spector.conflicts_search', true), '')::jsonb;
    perform private.audit(new.workspace_id, 'matter.conflicts_checked',
      format('Checked conflicts for %s (%s): %s', new.name, new.number,
        case hit_count when 0 then 'no possible conflicts' when 1 then '1 possible conflict'
          else hit_count || ' possible conflicts' end),
      'matter', new.id::text,
      jsonb_build_object('count', hit_count, 'checked_at', new.conflicts_checked_at)
        || case when search is null then '{}'::jsonb else jsonb_build_object('queries', search -> 'queries') end);
  end if;

  if new.conflicts_status = 'cleared' and old.conflicts_status is distinct from 'cleared' then
    perform private.audit(new.workspace_id, 'matter.conflicts_cleared',
      format('Cleared conflicts for %s (%s)', new.name, new.number),
      'matter', new.id::text,
      jsonb_build_object('count', new.conflicts_hit_count, 'checked_at', new.conflicts_checked_at));
  end if;
  return null;
end;
$$;

-- ───────────────────────────── 4. reading it ─────────────────────────────
-- A matter's last conflict search as the caller may see it: the rows of conflict_evidence its policy gives
-- them, each hit once, under the first name that found it, with its record's name and its matter's. `hidden`
-- counts the hits they can't see. `sees_every_party`: whether the caller can see every name a full search of
-- the matter asks about now. On a matter they can't read: nothing, nothing hidden, and no.
create or replace function public.matter_conflict_review(target uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with searched as (
    select m.id, m.conflicts_hit_count from public.matters m where m.id = target
  ),
  -- Each row's name, in the order the search asks them: the client, the parties as they joined the matter,
  -- then an earlier search's.
  ranked as (
    select e.*,
           case e.source ->> 'as' when 'client' then 0 when 'earlier' then 2 else 1 end as rank_as,
           (select sp.created_at from public.matter_parties sp where sp.id = (e.source ->> 'party_id')::uuid) as party_at,
           e.source ->> 'party_id' as party_key
    from public.conflict_evidence e
    join searched s on s.id = e.matter_id
  ),
  -- Each hit once, under the first name the reader can see.
  first as (
    select distinct on (r.kind, r.record_id, r.hit_matter_id, r.role) r.*
    from ranked r
    order by r.kind, r.record_id, r.hit_matter_id, r.role, r.rank_as, r.party_at, r.party_key
  ),
  shown as (
    select f.rank_as, f.party_at, f.party_key, f.kind, f.record_id, f.hit_matter_id, f.role, f.deleted, f.removed, f.source ->> 'as' as role_as,
           case f.source ->> 'as'
             when 'earlier' then null
             when 'client' then (select sc.name from public.clients sc where sc.id = (f.source ->> 'client_id')::uuid)
             else (select coalesce(pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization)
                   from public.matter_parties sp
                   left join public.clients pc on pc.id = sp.client_id
                   left join public.people pp on pp.id = sp.person_id
                   where sp.id = (f.source ->> 'party_id')::uuid)
           end as query,
           coalesce(c.name, btrim(p.first_name || coalesce(' ' || p.last_name, '')), o.organization) as name,
           c.status::text as status, hm.name as matter_name, hm.number as matter_number
    from first f
    left join public.clients c on f.kind = 'client' and c.id = f.record_id
    left join public.people p on f.kind = 'person' and p.id = f.record_id
    left join public.matter_parties o on f.kind = 'organization' and o.id = f.record_id
    left join public.matters hm on hm.id = f.hit_matter_id
  )
  select jsonb_build_object(
    'hits', coalesce((select jsonb_agg(jsonb_build_object(
                        'kind', x.kind, 'record_id', x.record_id, 'name', x.name,
                        'matter_id', x.hit_matter_id, 'matter_name', x.matter_name, 'matter_number', x.matter_number,
                        'role', x.role, 'status', x.status, 'deleted', x.deleted, 'removed', x.removed,
                        'query', x.query, 'as', x.role_as)
                        order by x.rank_as, x.party_at, x.party_key, x.name, x.matter_number, x.record_id)
                      from shown x), '[]'::jsonb),
    'hidden', greatest(coalesce((select s.conflicts_hit_count from searched s), 0) - (select count(*) from shown), 0),
    'sees_every_party', private.sees_every_party(target))
$$;
revoke all on function public.matter_conflict_review(uuid) from public, anon;
grant execute on function public.matter_conflict_review(uuid) to authenticated, service_role;

-- ───────────────────────────── 5. clearing ─────────────────────────────
-- After guard_matter_conflicts (trigger names sort): who may decide, and whether a search covers the parties,
-- come first. Then: the person clearing sees every party and everything the search found. Each refusal says
-- which (its detail), so the app can say who clears.
create or replace function private.guard_conflicts_clearing()
returns trigger language plpgsql set search_path = '' as $$
declare
  review jsonb;
begin
  if auth.uid() is null or new.conflicts_status <> 'cleared' or old.conflicts_status = 'cleared' then
    return new;
  end if;
  review := public.matter_conflict_review(new.id);
  if not (review ->> 'sees_every_party')::boolean then
    raise exception 'Conflicts are cleared by someone who can see every party on the matter.'
      using errcode = '23514', detail = 'conflicts_walled_party';
  end if;
  if (review ->> 'hidden')::integer > 0 then
    raise exception 'Conflicts are cleared by someone who can see everything the conflict search found.'
      using errcode = '23514', detail = 'conflicts_hidden_hits';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_conflicts_clearing() from public, anon, authenticated;

-- ───────────────────────────── 6. a client's conflict check ─────────────────────────────
-- As 20261209000100's: the check made when a client is added is kept as its name and how many it found.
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
    jsonb_build_object('conflict_check', jsonb_build_object(
      'query', conflict_check -> 'query', 'count', jsonb_array_length(coalesce(conflict_check -> 'hits', '[]'::jsonb)))),
    new.created_by);
  return null;
end;
$$;

-- As 20261209000900's: a rename's check is kept as the new name and how many it found. A rename made some
-- other way than update_property, which searches as the person renaming, isn't searched here: a search in
-- this definer step would see past every wall.
create or replace function private.audit_client_rename()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  given jsonb := nullif(current_setting('spector.conflict_check', true), '')::jsonb;
  evidence jsonb;
begin
  if given is not null and given ->> 'query' = btrim(new.name) then
    evidence := jsonb_build_object('query', given -> 'query', 'count', jsonb_array_length(coalesce(given -> 'hits', '[]'::jsonb)));
  else
    evidence := jsonb_build_object('query', btrim(new.name), 'count', null, 'reason', 'not searched');
  end if;
  perform private.audit(new.workspace_id, 'client.renamed', format('Renamed the client %s to %s', old.name, new.name),
    'client', new.id::text,
    jsonb_build_object('from', old.name, 'to', new.name, 'conflict_check', evidence));
  return null;
end;
$$;

-- ───────────────────────────── 7. audit lines written before this ─────────────────────────────
-- The conflict lines written before this hold the names searched and found. They stay in the log as they
-- are; only the person who wrote one reads it now. A line written since holds ids and counts, and is read as
-- before (audit_select).
create policy audit_hide_named_conflicts on public.audit_events as restrictive for select to authenticated
  using (
    actor_id = (select auth.uid())
    -- A line without those keys gives null, not false: coalesced, so it isn't hidden.
    or not coalesce(
      action in ('matter.conflicts_checked', 'matter.conflicts_cleared', 'client.conflicts_checked', 'client.renamed')
      and (detail #> '{hits,0}' ? 'name'
           or detail #> '{queries,0}' ? 'query'
           or detail #> '{conflict_check,hits,0}' ? 'name'),
      false)
  );

-- ───────────────────────────── 8. searches already stored ─────────────────────────────
-- Each stored hit moves to conflict_evidence under the name that found it: the client, or each party on the
-- matter in that role with that name. One whose party can't be matched now is kept under "an earlier search".
-- The matter keeps its count. No matter trigger fires: nothing about the matter changes but where its search
-- is kept, so it isn't "updated", placed again, or logged.
alter table public.matters disable trigger user;

insert into public.conflict_evidence
  (workspace_id, matter_id, checked_at, kind, record_id, hit_matter_id, role, deleted, removed, source)
select m.workspace_id, m.id, coalesce(m.conflicts_checked_at, m.updated_at), h.hit ->> 'kind', (h.hit ->> 'record_id')::uuid,
       (h.hit ->> 'matter_id')::uuid, h.hit ->> 'role', coalesce((h.hit ->> 'deleted')::boolean, false),
       coalesce((h.hit ->> 'removed')::boolean, false), s.source
from public.matters m
cross join lateral jsonb_array_elements(m.conflicts_hits) as h (hit)
cross join lateral (
  select coalesce(case
    -- Hits kept with their names' ids already (this change's first form, on a database that ran it).
    when h.hit ? 'sources' then nullif(h.hit -> 'sources', '[]'::jsonb)
    when coalesce(h.hit ->> 'as', 'client') = 'client'
      then jsonb_build_array(jsonb_build_object('as', 'client', 'client_id', m.client_id))
    else (
      select jsonb_agg(jsonb_build_object('as', mp.role, 'party_id', mp.id) order by mp.created_at, mp.id)
      from public.matter_parties mp
      left join public.clients c on c.id = mp.client_id
      left join public.people pe on pe.id = mp.person_id
      where mp.matter_id = m.id and mp.role::text = h.hit ->> 'as'
        and coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization) = h.hit ->> 'query')
  end, '[{"as": "earlier"}]'::jsonb) as sources
) x
cross join lateral jsonb_array_elements(x.sources) as s (source)
where m.conflicts_hits <> '[]'::jsonb
-- The same hit under the same name twice in an old search is kept once.
on conflict on constraint conflict_evidence_once do nothing;

update public.matters m
   set conflicts_hit_count = (select count(*) from (select distinct e.kind, e.record_id, e.hit_matter_id, e.role
                                                    from public.conflict_evidence e where e.matter_id = m.id) d)
 where m.conflicts_hits <> '[]'::jsonb;

alter table public.matters enable trigger user;

-- ───────────────────────────── 9. the hits leave the matter ─────────────────────────────
-- matter_index as in 20261211000000, its count read from the matter.
create or replace view public.matter_index with (security_invoker = on) as
select
  m.id,
  m.workspace_id,
  m.number,
  m.name,
  m.name_folded as sort_name,
  m.status,
  m.client_id,
  c.name as client_name,
  c.kind as client_kind,
  c.name_folded as client_sort_name,
  m.practice_area,
  m.jurisdiction,
  m.fee_terms,
  m.lead_id,
  l.display_name as lead_name,
  m.originating_id,
  o.display_name as originating_name,
  m.conflicts_status,
  m.engagement_status,
  m.opened_on,
  m.closed_on,
  m.intake_stage_id,
  i.name as intake_stage,
  m.intake_entered_at,
  m.work_stage_id,
  w.name as work_stage,
  m.work_entered_at,
  shown.id as stage_id,
  shown.name as stage_name,
  shown.entered_at as stage_entered_at,
  shown.limit_days as stalled_after_days,
  -- Whole days on the firm's calendar since the matter entered the stage, past the stage's limit: on
  -- the limit's own day it hasn't stalled yet, and on the day after it has (core's isStalled).
  coalesce(
    (now() at time zone f.timezone)::date - (shown.entered_at at time zone f.timezone)::date > shown.limit_days,
    false
  ) as stalled,
  next_task.title as next_task_title,
  next_task.due_at as next_task_due,
  -- As on the record: the latest live note, call or meeting, completed task, or filed thread; never past now.
  (
    select max(least(a.at, now())) from (
      select x.occurred_at as at from public.activities x
        where x.matter_id = m.id and x.workspace_id = m.workspace_id and x.deleted_at is null
      union all
      select t.completed_at from public.tasks t
        where t.matter_id = m.id and t.workspace_id = m.workspace_id and t.deleted_at is null and t.completed_at is not null
      union all
      select th.last_message_at from public.mail_threads th
        where th.matter_id = m.id and th.workspace_id = m.workspace_id
    ) a
  ) as last_activity_at,
  m.created_at,
  m.updated_at,
  m.search_text || ' ' || c.name_folded as search_text,
  -- How many names the last conflict search found: a board card asks for their review.
  m.conflicts_hit_count,
  -- A name joined the search after the last one ran: the card asks for a new search.
  m.conflicts_stale
from public.matters m
join public.workspaces f on f.id = m.workspace_id
join public.clients c on c.id = m.client_id
join public.pipeline_stages i on i.id = m.intake_stage_id
left join public.pipeline_stages w on w.id = m.work_stage_id
left join public.profiles l on l.id = m.lead_id
left join public.profiles o on o.id = m.originating_id
cross join lateral (
  select
    coalesce(w.id, i.id) as id,
    coalesce(w.name, i.name) as name,
    coalesce(m.work_entered_at, m.intake_entered_at) as entered_at,
    case when w.id is null then i.stalled_after_days else w.stalled_after_days end as limit_days
) shown
-- The next task: the soonest one still open, a dated one before one with no date.
left join lateral (
  select t.title, t.due_at
  from public.tasks t
  where t.matter_id = m.id and t.workspace_id = m.workspace_id and t.completed_at is null and t.deleted_at is null
  order by t.due_at asc nulls last, t.created_at, t.id
  limit 1
) next_task on true
where m.deleted_at is null;

alter table public.matters drop column conflicts_hits;

create trigger matters_conflict_evidence
  after update of conflicts_checked_at on public.matters
  for each row execute function private.keep_conflict_evidence();

create trigger matters_guard_conflicts_clearing
  before update of conflicts_status on public.matters
  for each row execute function private.guard_conflicts_clearing();
