-- M1 Clients: a conflict search, and whether somebody can open a client, take as long as the firm's records need and no more.
--
-- Postgres plans from what it last counted. Right after an import it can still take a table for a nearly empty one, and
-- then it reads the whole table where it should look one row up. Row-level security asks who may read each row it passes, so
-- a conflict search over 60 clients took ten seconds instead of a tenth, and over 200 it took minutes. Nothing here may be
-- answered by reading a table whole for each row of another, whatever Postgres last counted:
-- 1. The two questions row-level security asks of every client and matter look up by their own argument. By the column of
--    the row they were reading, Postgres could check every matter in the firm for each client.
-- 2. The search, the names it asks about and what it found look each record up by its id (offset 0 keeps that lookup from
--    being turned into a join that reads them all).
--
-- Every answer is the same as before. No table is locked and nothing is stored.

-- ───────────────────────────── 1. who can open it ─────────────────────────────
-- As 20261228001036's, which keeps their plans in plpgsql.
create or replace function private.can_read_matter(m uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = m and t.user_id = (select auth.uid()))
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
        or (x.access = 'team' and private.live_cover(x.id, wm.user_id) is not null)
        or (x.access = 'team' and private.live_grant(x.id, x.client_id, wm.user_id))
      )
  );
end;
$$;

-- As 20261228001036's. Who decides for a client that was merged is asked once, and not of every matter.
create or replace function private.can_read_client(c uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1
    from public.clients x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = c
      and (
        exists (select 1 from public.matters mm where mm.client_id = c and private.can_read_matter(mm.id))
        or (
          not exists (select 1 from public.matters mm where mm.client_id = c)
          and (
            not exists (select 1 from public.record_merges r where r.object = 'client' and r.merged_id = c)
            or coalesce((select bool_or(private.can_read_matter(mm.id)) from public.matters mm
                         where mm.client_id = (select private.decided_by('client', c))), true)
          )
        )
      )
  );
end;
$$;

-- ───────────────────────────── 2. the search ─────────────────────────────
-- As 20261228000810's.
create or replace function public.conflict_search(q text, ws uuid)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text,
  deleted boolean, removed boolean, alias text
)
language sql stable security invoker set search_path = '' as $$
  with needles as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
    from unnest(private.searched_words(array[q])) as w
  ),
  -- Other names that share a word with it: each record's best. Read under the reader's own policies, as the records are.
  others as materialized (
    select distinct on (o.person_id, o.client_id, o.party_id) o.person_id, o.client_id, o.party_id, o.alias, o.matched
    from (
      select a.person_id, a.client_id, a.party_id, a.alias,
        (select count(*) from needles n where a.alias_folded like n.pattern) as matched
      from public.name_aliases a
      where a.workspace_id = ws
    ) o
    where o.matched > 0
    order by o.person_id, o.client_id, o.party_id, o.matched desc, o.alias
  )
  -- Its own name first: another is given only when it fits better.
  select kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed,
    case when also > matched then alias end
  from (
    select 'client'::text, c.id, c.name, null::uuid, null::text, null::text, null::text, c.status::text,
      c.deleted_at is not null, false,
      (select count(*) from needles n where c.name_folded like n.pattern), o.alias, coalesce(o.matched, 0)
    from public.clients c
    left join others o on o.client_id = c.id
    where c.workspace_id = ws
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text,
      c.deleted_at is not null, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where c.name_folded like n.pattern), o.alias, coalesce(o.matched, 0)
    from public.matter_parties mp
    cross join lateral (select r.id, r.name, r.name_folded, r.status, r.deleted_at from public.clients r where r.id = mp.client_id offset 0) c
    cross join lateral (select r.id, r.name, r.number, r.deleted_at from public.matters r where r.id = mp.matter_id offset 0) m
    left join others o on o.client_id = c.id
    where mp.workspace_id = ws
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      p.deleted_at is not null, coalesce(mp.removed_at is not null or m.deleted_at is not null, false),
      (select count(*) from needles n where p.name_folded like n.pattern), o.alias, coalesce(o.matched, 0)
    from public.people p
    left join lateral (select r.matter_id, r.role, r.removed_at from public.matter_parties r where r.person_id = p.id offset 0) mp on true
    left join lateral (select r.id, r.name, r.number, r.deleted_at from public.matters r where r.id = mp.matter_id offset 0) m on true
    left join others o on o.person_id = p.id
    where p.workspace_id = ws
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      false, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where mp.organization_folded like n.pattern), o.alias, coalesce(o.matched, 0)
    from public.matter_parties mp
    cross join lateral (select r.id, r.name, r.number, r.deleted_at from public.matters r where r.id = mp.matter_id offset 0) m
    left join others o on o.party_id = mp.id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, matched, alias, also)
  where matched > 0 or also > 0
  order by greatest(matched, also) desc, deleted, removed, kind, name, matter_number nulls first
  limit 50
$$;

-- As 20261222100000's.
create or replace function private.searched_names(target uuid)
returns table (ord bigint, query text, role_as text, source jsonb)
language sql stable security invoker set search_path = '' as $$
  select 0::bigint, c.name, 'client'::text, jsonb_build_object('as', 'client', 'client_id', c.id)
  from public.matters m
  cross join lateral (select r.id, r.name from public.clients r where r.id = m.client_id offset 0) c
  where m.id = target
  union all
  select row_number() over (order by mp.created_at, mp.id),
         coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization),
         mp.role::text,
         jsonb_build_object('as', mp.role, 'party_id', mp.id)
  from public.matter_parties mp
  left join lateral (select r.first_name, r.last_name from public.people r where r.id = mp.person_id offset 0) pe on true
  left join lateral (select r.name from public.clients r where r.id = mp.client_id offset 0) c on true
  where mp.matter_id = target and mp.removed_at is null and private.searched_role(mp.role)
$$;

-- As 20261228000810's.
create or replace function public.matter_conflict_review(target uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  with searched as (
    select m.id, m.conflicts_hit_count from public.matters m where m.id = target
  ),
  kept as materialized (
    select e.kind, e.record_id, e.hit_matter_id, e.role, e.deleted, e.removed, e.source ->> 'as' as role_as,
           (e.source ->> 'client_id')::uuid as client_id, (e.source ->> 'party_id')::uuid as party_id
    from public.conflict_evidence e
    join searched s on s.id = e.matter_id
  ),
  -- Each row's name, in the order the search asks them: the client, the parties as they joined the matter,
  -- then an earlier search's.
  ranked as (
    select k.*,
           case k.role_as when 'client' then 0 when 'earlier' then 2 else 1 end as rank_as,
           (select sp.created_at from public.matter_parties sp where sp.id = k.party_id) as party_at
    from kept k
  ),
  -- Each hit once, under the first name the reader can see.
  first as (
    select distinct on (r.kind, r.record_id, r.hit_matter_id, r.role) r.*
    from ranked r
    order by r.kind, r.record_id, r.hit_matter_id, r.role, r.rank_as, r.party_at, r.party_id
  ),
  shown as (
    select f.rank_as, f.party_at, f.party_id, f.kind, f.record_id, f.hit_matter_id, f.role, f.deleted, f.removed, f.role_as,
           case f.role_as
             when 'earlier' then null
             when 'client' then (select sc.name from public.clients sc where sc.id = f.client_id)
             else (select coalesce(pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization)
                   from public.matter_parties sp
                   left join lateral (select r.name from public.clients r where r.id = sp.client_id offset 0) pc on true
                   left join lateral (select r.first_name, r.last_name from public.people r where r.id = sp.person_id offset 0) pp on true
                   where sp.id = f.party_id)
           end as query,
           coalesce(c.name, btrim(p.first_name || coalesce(' ' || p.last_name, '')), o.organization) as name,
           c.status::text as status, hm.name as matter_name, hm.number as matter_number,
           (select string_agg(a.alias, ', ' order by a.alias) from public.name_aliases a
            where a.client_id = c.id or a.person_id = p.id or a.party_id = o.id) as alias
    from first f
    left join lateral (select r.id, r.name, r.status from public.clients r where f.kind = 'client' and r.id = f.record_id offset 0) c on true
    left join lateral (select r.id, r.first_name, r.last_name from public.people r where f.kind = 'person' and r.id = f.record_id offset 0) p on true
    left join lateral (select r.id, r.organization from public.matter_parties r where f.kind = 'organization' and r.id = f.record_id offset 0) o on true
    left join lateral (select r.name, r.number from public.matters r where r.id = f.hit_matter_id offset 0) hm on true
  )
  select jsonb_build_object(
    'hits', coalesce((select jsonb_agg(jsonb_build_object(
                        'kind', x.kind, 'record_id', x.record_id, 'name', x.name,
                        'matter_id', x.hit_matter_id, 'matter_name', x.matter_name, 'matter_number', x.matter_number,
                        'role', x.role, 'status', x.status, 'deleted', x.deleted, 'removed', x.removed,
                        'query', x.query, 'as', x.role_as, 'alias', x.alias)
                        order by x.rank_as, x.party_at, x.party_id, x.name, x.matter_number, x.record_id)
                      from shown x), '[]'::jsonb),
    'hidden', greatest(coalesce((select s.conflicts_hit_count from searched s), 0) - (select count(*) from shown), 0),
    'sees_every_party', private.sees_every_party(target))
$$;
