-- M1 Clients: a conflict search takes as long as what it finds, and adding a client no longer than that.
--
-- Both compared a name with the firm's only after row-level security had said who may open each record: Postgres won't let
-- a comparison go before a policy unless it's one that can't give anything away, and LIKE and lower() aren't. So one search
-- asked about every client, person and organization in the firm, and one new client about every client, some 35 millionths
-- of a second each. For one that's nothing. An import does both for each new client, and 500 of them into a firm of 4,000
-- names took more than a minute.
--
-- 1 and 2. The search compares the names first and puts what matches in order. Who may open a record is asked from the top,
--    until there are the fifty it shows, and those are then read under the reader's own policies, as before.
-- 3. Whether a client's name is taken goes by the folded name first, a plain comparison that an index answers.
--
-- What a search finds is the same: the same records, for the same reader, in the same order. Where two hits were equal in
-- all it's ordered by, which came first was up to Postgres; now it's settled by their ids. A name is taken when it was
-- before, for the same person, and nobody is told of a client they can't open.
--
-- No table is changed or locked, and nothing is stored.

-- ───────────────────────────── 1. what matches, in order ─────────────────────────────
-- Every line a search of the firm could show, the best first: a client by itself, a client, person or organization on a
-- matter, and a person by themselves, which is shown only when none of their matters is (`on_matters`: they have some).
-- `alias_id`: the other name that fits better than their own. It's for a caller the walls don't apply to, which is what the
-- two below are when they ask, and refuses anybody else (a grant left out would do more than refuse: 20261207500000).
create or replace function private.conflict_lines(patterns text[], ws uuid)
returns table (kind text, record_id uuid, party_id uuid, alias_id uuid, on_matters boolean)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  if row_security_active('public.clients') then
    raise exception 'A member searches with conflict_search' using errcode = '42501';
  end if;
  return query
  -- Each record's best other name.
  with others as materialized (
    select distinct on (a.person_id, a.client_id, a.party_id) a.person_id, a.client_id, a.party_id, a.id, x.matched
    from public.name_aliases a
    cross join lateral (select count(*) as matched from unnest(patterns) as n (pattern) where a.alias_folded like n.pattern) x
    where a.workspace_id = ws and a.alias_folded like any (patterns)
    order by a.person_id, a.client_id, a.party_id, x.matched desc, a.alias
  ),
  found as materialized (
    select 'client'::text as kind, c.id, c.name, c.deleted_at is not null as deleted, o.id as alias_id, coalesce(o.matched, 0) as also,
      (select count(*) from unnest(patterns) as n (pattern) where c.name_folded like n.pattern) as matched
    from public.clients c
    left join others o on o.client_id = c.id
    where c.workspace_id = ws and (c.name_folded like any (patterns) or o.id is not null)
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), p.deleted_at is not null, o.id, coalesce(o.matched, 0),
      (select count(*) from unnest(patterns) as n (pattern) where p.name_folded like n.pattern)
    from public.people p
    left join others o on o.person_id = p.id
    where p.workspace_id = ws and (p.name_folded like any (patterns) or o.id is not null)
  )
  select l.kind, l.record_id, l.party_id, case when l.also > l.matched then l.alias_id end, l.on_matters
  from (
    select f.kind, f.id, null::uuid, f.alias_id, f.also, f.matched, f.deleted, false, f.name, null::text, null::uuid, null::text,
      f.kind = 'person' and exists (select 1 from public.matter_parties r where r.person_id = f.id)
    from found f
    union all
    select f.kind, f.id, mp.id, f.alias_id, f.also, f.matched, f.deleted, mp.removed_at is not null or m.deleted_at is not null,
      f.name, m.number, m.id, mp.role::text, true
    from found f
    cross join lateral (
      select r.id, r.matter_id, r.role, r.removed_at from public.matter_parties r where f.kind = 'client' and r.client_id = f.id and r.workspace_id = ws
      union all
      select r.id, r.matter_id, r.role, r.removed_at from public.matter_parties r where f.kind = 'person' and r.person_id = f.id
    ) mp
    cross join lateral (select r.id, r.number, r.deleted_at from public.matters r where r.id = mp.matter_id offset 0) m
    union all
    select 'organization', mp.id, mp.id, o.id, coalesce(o.matched, 0),
      (select count(*) from unnest(patterns) as n (pattern) where mp.organization_folded like n.pattern),
      false, mp.removed_at is not null or m.deleted_at is not null, mp.organization, m.number, m.id, mp.role::text, true
    from public.matter_parties mp
    left join others o on o.party_id = mp.id
    cross join lateral (select r.id, r.number, r.deleted_at from public.matters r where r.id = mp.matter_id offset 0) m
    where mp.workspace_id = ws and mp.organization is not null and (mp.organization_folded like any (patterns) or o.id is not null)
  ) l (kind, record_id, party_id, alias_id, also, matched, deleted, removed, name, matter_number, matter_id, role, on_matters)
  order by greatest(l.matched, l.also) desc, l.deleted, l.removed, l.kind, l.name, l.matter_number nulls first,
    l.record_id, l.matter_id, l.role, l.party_id;
end;
$$;
revoke all on function private.conflict_lines(text[], uuid) from public, anon;
grant execute on function private.conflict_lines(text[], uuid) to authenticated, service_role;

-- The first fifty of them that a member can open, by the questions the policies ask, in their own firm.
create or replace function private.own_conflict_lines(patterns text[], ws uuid)
returns table (kind text, record_id uuid, party_id uuid, alias_id uuid, ord bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.is_workspace_member(ws) then
    return;
  end if;
  return query
  select l.kind, l.record_id, l.party_id, l.alias_id, l.ord
  from private.conflict_lines(patterns, ws) with ordinality as l (kind, record_id, party_id, alias_id, on_matters, ord)
  where case
    when l.party_id is not null then
      (select private.can_see_linked(r.workspace_id, r.client_id, r.matter_id) from public.matter_parties r where r.id = l.party_id)
      and (l.kind <> 'person' or private.can_read_person(l.record_id))
    when l.kind = 'client' then private.can_read_client(l.record_id)
    else private.can_read_person(l.record_id) and not (l.on_matters and exists (
      select 1 from public.matter_parties r where r.person_id = l.record_id and private.can_see_linked(r.workspace_id, r.client_id, r.matter_id)))
  end
  order by l.ord
  limit 50;
end;
$$;
revoke all on function private.own_conflict_lines(text[], uuid) from public, anon;
grant execute on function private.own_conflict_lines(text[], uuid) to authenticated, service_role;

-- ───────────────────────────── 2. the search ─────────────────────────────
-- As 20261228001038's. Each line's records are looked up by their ids, under the reader's own policies.
create or replace function public.conflict_search(q text, ws uuid)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text,
  deleted boolean, removed boolean, alias text
)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
declare
  patterns text[] := array(
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    from unnest(private.searched_words(array[q])) as w);
  kinds text[];
  records uuid[];
  parties uuid[];
  aliases uuid[];
begin
  if cardinality(patterns) = 0 then
    return;
  end if;
  -- An inquiry's search, and any other that runs past the walls, isn't a member's: it's of the firm it's sent to.
  if row_security_active('public.clients') then
    select array_agg(l.kind order by l.ord), array_agg(l.record_id order by l.ord), array_agg(l.party_id order by l.ord), array_agg(l.alias_id order by l.ord)
      into kinds, records, parties, aliases
    from private.own_conflict_lines(patterns, ws) l;
  else
    select array_agg(l.kind order by l.ord), array_agg(l.record_id order by l.ord), array_agg(l.party_id order by l.ord), array_agg(l.alias_id order by l.ord)
      into kinds, records, parties, aliases
    from (
      select x.* from private.conflict_lines(patterns, ws) with ordinality as x (kind, record_id, party_id, alias_id, on_matters, ord)
      where x.party_id is not null or not x.on_matters
      order by x.ord
      limit 50
    ) l;
  end if;
  if kinds is null then
    return;
  end if;

  return query
  select l.kind, l.record_id,
    case l.kind when 'client' then c.name when 'person' then p.first_name || coalesce(' ' || p.last_name, '') else mp.organization end,
    m.id, m.name, m.number, mp.role::text, c.status::text,
    coalesce(c.deleted_at, p.deleted_at) is not null,
    coalesce(mp.removed_at is not null or m.deleted_at is not null, false),
    a.alias
  from unnest(kinds, records, parties, aliases) with ordinality as l (kind, record_id, party_id, alias_id, ord)
  left join lateral (select r.id, r.name, r.status, r.deleted_at from public.clients r where l.kind = 'client' and r.id = l.record_id offset 0) c on true
  left join lateral (select r.id, r.first_name, r.last_name, r.deleted_at from public.people r where l.kind = 'person' and r.id = l.record_id offset 0) p on true
  left join lateral (select r.id, r.organization, r.role, r.matter_id, r.removed_at from public.matter_parties r where r.id = l.party_id offset 0) mp on true
  left join lateral (select r.id, r.name, r.number, r.deleted_at from public.matters r where r.id = mp.matter_id offset 0) m on true
  left join lateral (select r.alias from public.name_aliases r where r.id = l.alias_id offset 0) a on true
  where case l.kind when 'client' then c.id when 'person' then p.id else mp.id end is not null
    and (l.party_id is null or m.id is not null)
  order by l.ord;
end;
$$;

-- ───────────────────────────── 3. a taken name ─────────────────────────────
-- As 20261206900200's, which says why this isn't a unique index and what the lock is for: a client the person can't open
-- neither blocks a name nor shows that it's there. Two names that are the same but for case are the same folded, so the
-- folded one narrows it down to one or two, and the rule is still lower(name). All but two letters: an å can also be typed as
-- the sign for an ångström, and the small letter of a Turkish İ is an i with a dot of its own (U+0307), and neither folds
-- to the same as the other way to write it. A name with one of those is compared as before. Deleted clients count, as they
-- did; apart, so that each half has its index.
create or replace function private.client_name_free()
returns trigger language plpgsql set search_path = '' as $$
declare
  folded text := private.fold(new.name);
  taken boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.workspace_id::text || '/' || pg_catalog.lower(new.name), 0)
  );
  if position('å' in lower(new.name)) > 0 or position('i' || chr(775) in lower(new.name)) > 0 then
    taken := exists (
      select 1 from public.clients c
      where c.workspace_id = new.workspace_id and lower(c.name) = lower(new.name) and c.id <> new.id
    );
  else
    taken := exists (
      select 1 from public.clients c
      where c.workspace_id = new.workspace_id and c.name_folded = folded and c.deleted_at is null
        and lower(c.name) = lower(new.name) and c.id <> new.id
    ) or exists (
      select 1 from public.clients c
      where c.workspace_id = new.workspace_id and c.name_folded = folded and c.deleted_at is not null
        and lower(c.name) = lower(new.name) and c.id <> new.id
    );
  end if;
  if taken then
    raise exception 'a client named % already exists', new.name using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;
