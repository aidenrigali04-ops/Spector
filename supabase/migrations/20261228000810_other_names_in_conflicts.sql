-- M1 Clients and matters: a conflict search reads other names.
--
-- A client, a person or an organization can have other names (public.name_aliases): a maiden name, a trading name, the
-- name of a client that was merged into it. Until now only the recheck of a party who joins a cleared matter compared
-- them. The search didn't, so somebody known to the firm by another name wasn't found by it.
--
-- 1. public.conflict_search finds a record by any of its names. When another name fits better than its own, it says
--    which (`alias`). Other names are read as the record is: what's behind a wall isn't found by any name.
-- 2. A matter's own search asks about its client's and parties' other names too. What one of them found is kept under
--    the client or party it belongs to, so who may see it, and who may clear, stay as they were. A record that was merged
--    into one of them is no match for it.
-- 3. A name that a matter's client or party gets after its search (another one, a new one in place of the old, a merged
--    record's) isn't covered by that search: the matter says to search again, as when a party joins. A closed or deleted
--    matter too, for when it's back. Not for a name that would find the same as one the search asked about ("Acme Corp"
--    for "Acme Corporation").
-- 4. Matters searched before today, when other names weren't asked about, say so where one would find something else, or
--    where somebody has another name by now.
-- 5. The last search and an inquiry's matches are read back with each hit's other names, so a reader sees why it's there.
--    The matter's page reads its last search in a fraction of the time.

-- Every table this changes, at once and before anything else. One after another, they'd deadlock with somebody at
-- work: a change to a matter, say, writes a notice. It waits a tenth of a second for each, then lets go of them all and
-- tries again, for half a minute or so: Postgres looks for a deadlock only after a second.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.matters in exclusive mode;
      lock table public.name_aliases, public.clients, public.people, public.record_merges, public.matter_parties,
        public.conflict_evidence in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. the search ─────────────────────────────
-- The words a search looks for in some names, folded: each name's but filler ("The", "LLC"), or the whole name when it's
-- nothing else. The mark a web inquiry's lead gets when its name is taken is no part of its name (private.keep_merged_name).
create or replace function private.searched_words(names text[])
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct x.w), '{}')
  from (
    select private.fold(t.name) as name
    from unnest(names) as n
    cross join lateral (select btrim(regexp_replace(btrim(n), ' \(web inquiry( \d+)?\)$', '')) as name) t
    where length(t.name) >= 2
  ) f
  cross join lateral (
    select array(
      select w from regexp_split_to_table(f.name, '[[:space:][:punct:]“”‘’«»–—]+') as w
      where length(w) >= 2
        and w <> all (array[
          'the', 'and', 'of', 'for', 'llc', 'inc', 'co', 'corp', 'corporation', 'company', 'ltd', 'limited',
          'pllc', 'llp', 'lp', 'pc', 'pa', 'plc', 'group', 'holdings'
        ])
    ) as words
  ) s
  cross join lateral unnest(case when cardinality(s.words) > 0 then s.words else array[f.name] end) as x (w)
$$;
revoke all on function private.searched_words(text[]) from public, anon;
grant execute on function private.searched_words(text[]) to authenticated, service_role;

-- As before (20261211000000), with other names.
drop function public.conflict_search(text, uuid);
create function public.conflict_search(q text, ws uuid)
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
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    left join others o on o.client_id = c.id
    where mp.workspace_id = ws
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      p.deleted_at is not null, coalesce(mp.removed_at is not null or m.deleted_at is not null, false),
      (select count(*) from needles n where p.name_folded like n.pattern), o.alias, coalesce(o.matched, 0)
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    left join others o on o.person_id = p.id
    where p.workspace_id = ws
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      false, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where mp.organization_folded like n.pattern), o.alias, coalesce(o.matched, 0)
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    left join others o on o.party_id = mp.id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, matched, alias, also)
  where matched > 0 or also > 0
  order by greatest(matched, also) desc, deleted, removed, kind, name, matter_number nulls first
  limit 50
$$;
revoke all on function public.conflict_search(text, uuid) from public, anon;
grant execute on function public.conflict_search(text, uuid) to authenticated, service_role;

-- ───────────────────────────── 2. a matter's own search ─────────────────────────────
-- An organization has a row on a matter for each role it's had there: the ids of all of them, from one.
create or replace function private.same_party(rec uuid)
returns uuid[] language sql stable security invoker set search_path = '' as $$
  select array(
    select o.id from public.matter_parties mp
    join public.matter_parties o on o.matter_id = mp.matter_id and o.organization_folded = mp.organization_folded
    where mp.id = rec)
$$;
revoke all on function private.same_party(uuid) from public, anon;
grant execute on function private.same_party(uuid) to authenticated, service_role;

-- Every name a client, a person or an organization on a matter goes by: its own, and each other one with its row's id.
create or replace function private.goes_by(rec uuid)
returns table (name text, other uuid)
language sql stable security invoker set search_path = '' as $$
  select c.name, null::uuid from public.clients c where c.id = rec
  union all
  select concat_ws(' ', p.first_name, p.last_name), null from public.people p where p.id = rec
  union all
  select mp.organization, null from public.matter_parties mp where mp.id = rec and mp.organization is not null
  union all
  select a.alias, a.id from public.name_aliases a
  where a.client_id = rec or a.person_id = rec or a.party_id = any (private.same_party(rec))
$$;
revoke all on function private.goes_by(uuid) from public, anon;
grant execute on function private.goes_by(uuid) to authenticated, service_role;

-- As before (20261224003910), for a party who joins a cleared matter: an organization's other names are the same in each
-- role it's had there.
create or replace function private.party_names(party uuid)
returns table (name text, is_alias boolean)
language sql stable security definer set search_path = '' as $$
  select private.fold(coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization)), false
  from public.matter_parties mp
  left join public.people pe on pe.id = mp.person_id
  left join public.clients c on c.id = mp.client_id
  where mp.id = party and ((select auth.uid()) is null or private.can_read_matter(mp.matter_id))
  union
  select a.alias_folded, true
  from public.matter_parties mp
  join public.name_aliases a on a.person_id = mp.person_id or a.client_id = mp.client_id or a.party_id = any (private.same_party(mp.id))
  where mp.id = party and ((select auth.uid()) is null or private.can_read_matter(mp.matter_id))
$$;

-- As before (20261222100000), asking about other names after each name.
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

  -- `rec`: the client or person each name is of, or the party itself.
  with names as materialized (
    select n.ord, n.query, n.source, coalesce((n.source ->> 'client_id')::uuid, mp.client_id, mp.person_id, mp.id) as rec
    from private.searched_names(target) n
    left join public.matter_parties mp on mp.matter_id = target and mp.id = (n.source ->> 'party_id')::uuid
  ),
  -- Each name, then the others it goes by. What another name found is kept under the client or party it belongs to.
  asked_names as (
    select n.ord, 0 as later, n.query, n.source from names n
    union all
    select n.ord, 50, g.name, n.source
    from names n cross join lateral private.goes_by(n.rec) g
    where g.other is not null
  ),
  matched as (
    select n.ord, n.source, h.kind, h.record_id, h.matter_id, h.role, bool_or(h.deleted) as deleted, bool_or(h.removed) as removed,
           min(n.ord * 101 + n.later + h.nth) as nth
    from asked_names n
    cross join lateral public.conflict_search(n.query, matter_row.workspace_id)
      with ordinality as h (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, alias, nth)
    where h.matter_id is distinct from matter_row.id
      and not (h.kind = 'client' and h.record_id = matter_row.client_id and h.matter_id is null)
      -- Nor what was merged into the client or a party: they go by its name, and have its matters.
      and not (h.deleted and h.matter_id is null and exists (
        select 1 from names o where o.rec <> h.record_id and o.rec = private.merged_to(h.kind, h.record_id)))
    group by n.ord, n.source, h.kind, h.record_id, h.matter_id, h.role
  ),
  found as (
    select x.kind, x.record_id, x.matter_id, x.role, bool_or(x.deleted) as deleted, bool_or(x.removed) as removed,
           min(x.nth) as first, jsonb_agg(x.source order by x.ord) as sources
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

-- ───────────────────────────── 3. a name since ─────────────────────────────
-- Whether each of these names would find what one that was asked about did: a search goes by a name's words alone, so by
-- the same words. One with some of them finds something else: a search keeps its best fifty, and "la" is in every "Blake".
create or replace function private.looked_for(asked text[], named text[])
returns boolean language sql immutable set search_path = '' as $$
  select not exists (
    select 1
    from unnest(named) as n (name)
    cross join lateral (select private.searched_words(array[n.name]) as words) w
    where w.words <> '{}'
      and not exists (select 1 from unnest(asked) as a (name) where private.searched_words(array[a.name]) = w.words))
$$;
revoke all on function private.looked_for(text[], text[]) from public, anon;
grant execute on function private.looked_for(text[], text[]) to authenticated, service_role;

-- The matters that asked about these clients, people or organizations ask again. They're locked first, in one order and
-- whatever state each is in: a search that's running now may not have read the name, and says it covers it once it's done.
create or replace function private.search_again(records uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare
  touched uuid[];
begin
  select array_agg(x.id) into touched
  from (
    select m.id from public.matters m
    where m.id in (
      select t.id from public.matters t where t.client_id = any (records)
      union
      select mp.matter_id from public.matter_parties mp
      where mp.removed_at is null and private.searched_role(mp.role)
        and (mp.client_id = any (records) or mp.person_id = any (records) or mp.id = any (records)))
    order by m.id
    for no key update
  ) x;
  perform set_config('spector.conflicts_reopen', 'on', true);
  update public.matters m set conflicts_stale = true
  where m.id = any (touched) and m.conflicts_checked_at is not null and not m.conflicts_stale;
  perform set_config('spector.conflicts_reopen', '', true);
end;
$$;
revoke all on function private.search_again(uuid[]) from public, anon;
grant execute on function private.search_again(uuid[]) to authenticated, service_role;

create or replace function private.named_since_search()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec uuid;
  searched text[];
  named text[];
begin
  -- Not what the server records itself, as with a party (private.reopen_conflicts). A merge's names: merged_since_search.
  if auth.uid() is null or exists (select 1 from public.record_merges r where r.txid = pg_catalog.txid_current()) then
    return null;
  end if;
  if tg_table_name = 'name_aliases' then
    rec := coalesce(new.client_id, new.person_id, new.party_id);
    named := array[new.alias];
    searched := array(select g.name from private.goes_by(rec) g where g.other is distinct from new.id);
  else
    rec := new.id;
    if tg_table_name = 'clients' then
      named := array[new.name];
      searched := array[old.name];
    else
      named := array[concat_ws(' ', new.first_name, new.last_name)];
      searched := array[concat_ws(' ', old.first_name, old.last_name)];
    end if;
    searched := searched || array(select g.name from private.goes_by(rec) g where g.other is not null);
  end if;
  if not private.looked_for(searched, named) then
    perform private.search_again(array[rec] || private.same_party(rec));
  end if;
  return null;
end;
$$;
revoke all on function private.named_since_search() from public, anon, authenticated;
create trigger name_aliases_since_search
  after insert on public.name_aliases
  for each row execute function private.named_since_search();
create trigger clients_renamed_since_search
  after update on public.clients
  for each row when (old.name_folded is distinct from new.name_folded) execute function private.named_since_search();
create trigger people_renamed_since_search
  after update on public.people
  for each row when (old.name_folded is distinct from new.name_folded) execute function private.named_since_search();

-- Two records become one: the matters of each were searched under its own names, and now have the other's too. Before
-- anything moves, while it's known whose is whose.
create or replace function private.merged_since_search()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kept text[] := array(select g.name from private.goes_by(new.kept_id) g);
  gone text[] := array(select g.name from private.goes_by(new.merged_id) g);
begin
  -- What the merge changes, before the matters: a change to a party or a contact's name takes them in that order.
  perform 1 from public.matter_parties mp
  where mp.client_id in (new.kept_id, new.merged_id) or mp.person_id in (new.kept_id, new.merged_id)
  order by mp.id for update;
  perform 1 from public.people p where p.client_id = new.merged_id order by p.id for update;
  perform private.search_again(
    case when private.looked_for(kept, gone) then '{}'::uuid[] else array[new.kept_id] end
    || case when private.looked_for(gone, kept) then '{}'::uuid[] else array[new.merged_id] end);
  return null;
end;
$$;
revoke all on function private.merged_since_search() from public, anon, authenticated;
create trigger record_merges_since_search
  after insert on public.record_merges
  for each row execute function private.merged_since_search();

-- Where both records were on a matter in one role, the merge drops one of the two rows. What the matter's search found
-- under that one is kept under the other: nobody can read a hit whose party is gone, and nobody can search a matter
-- again, or clear it, while there's a hit they can't read.
create or replace function private.keep_dropped_partys_hits()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  stays uuid := (
    select k.id
    from public.record_merges r
    join public.matter_parties k on k.matter_id = old.matter_id and k.role = old.role and k.id <> old.id
      and case r.object when 'client' then k.client_id else k.person_id end in (r.kept_id, r.merged_id)
    where r.txid = pg_catalog.txid_current()
      and case r.object when 'client' then old.client_id else old.person_id end in (r.kept_id, r.merged_id)
    limit 1);
begin
  if stays is not null then
    insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, hit_matter_id, role, deleted, removed, source)
    select e.workspace_id, e.matter_id, e.checked_at, e.kind, e.record_id, e.hit_matter_id, e.role, e.deleted, e.removed,
           jsonb_set(e.source, '{party_id}', to_jsonb(stays))
    from public.conflict_evidence e
    where e.matter_id = old.matter_id and e.source ->> 'party_id' = old.id::text
    -- It may have found the same one.
    on conflict on constraint conflict_evidence_once do nothing;
    delete from public.conflict_evidence e where e.matter_id = old.matter_id and e.source ->> 'party_id' = old.id::text;
  end if;
  return null;
end;
$$;
revoke all on function private.keep_dropped_partys_hits() from public, anon, authenticated;
create trigger matter_parties_keep_hits
  after delete on public.matter_parties
  for each row execute function private.keep_dropped_partys_hits();

-- A party brought back in the role it had counts as searched (private.reopen_conflicts), but not under a name it got while
-- it was off the matter: another one, a new one in place of the old, or a merged record's.
create or replace function private.back_since_search()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec uuid := coalesce(new.client_id, new.person_id, new.id);
  rows_of uuid[] := private.same_party(new.id);
  since timestamptz := (select m.conflicts_checked_at from public.matters m where m.id = new.matter_id);
begin
  if auth.uid() is not null and (
       exists (select 1 from public.name_aliases a
               where (a.client_id = rec or a.person_id = rec or a.party_id = any (rows_of)) and a.created_at > since)
       or exists (select 1 from public.property_changes c
                  where c.record_id = rec and c.property in ('name', 'first_name', 'last_name') and c.changed_at > since
                    and private.fold(c.old_value #>> '{}') is distinct from private.fold(c.new_value #>> '{}'))
       or exists (select 1 from public.record_merges r where r.kept_id = rec and r.merged_at > since)) then
    perform private.search_again(array[new.id]);
  end if;
  return null;
end;
$$;
revoke all on function private.back_since_search() from public, anon, authenticated;
create trigger matter_parties_back_since_search
  after update of removed_at on public.matter_parties
  for each row when (old.removed_at is not null and new.removed_at is null) execute function private.back_since_search();

-- ───────────────────────────── 4. searched before today ─────────────────────────────
-- Those searches asked about each record's own name alone, the one it had then. A party that's off the matter now counts
-- too: put back, it counts as searched. Nobody touched these matters, so none counts as updated now.
alter table public.matters disable trigger matters_set_updated_at;
update public.matters m
set conflicts_stale = true
where m.conflicts_checked_at is not null and not m.conflicts_stale and exists (
  select 1
  from (
    select m.client_id as rec
    union
    select coalesce(mp.client_id, mp.person_id, mp.id) from public.matter_parties mp
    where mp.matter_id = m.id and (mp.removed_at is null or mp.removed_at > m.conflicts_checked_at) and private.searched_role(mp.role)
  ) x
  where not private.looked_for(
      array(select g.name from private.goes_by(x.rec) g where g.other is null),
      array(select g.name from private.goes_by(x.rec) g where g.other is not null))
    or exists (
      select 1 from public.property_changes c
      where c.record_id = x.rec and c.property in ('name', 'first_name', 'last_name') and c.changed_at > m.conflicts_checked_at
        -- As from now on, a change of capitals or accents alone asks nothing.
        and private.fold(c.old_value #>> '{}') is distinct from private.fold(c.new_value #>> '{}')));
alter table public.matters enable trigger matters_set_updated_at;

-- Hits under a party that an earlier merge dropped. Which name found them can't be told any more: they're kept as
-- 20261222100000 keeps those.
insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, hit_matter_id, role, deleted, removed, source)
select e.workspace_id, e.matter_id, e.checked_at, e.kind, e.record_id, e.hit_matter_id, e.role, e.deleted, e.removed, '{"as": "earlier"}'
from public.conflict_evidence e
where e.source ? 'party_id' and not exists (select 1 from public.matter_parties p where p.id = (e.source ->> 'party_id')::uuid)
on conflict on constraint conflict_evidence_once do nothing;
delete from public.conflict_evidence e
where e.source ? 'party_id' and not exists (select 1 from public.matter_parties p where p.id = (e.source ->> 'party_id')::uuid);

-- ───────────────────────────── 5. read back ─────────────────────────────
-- As before (20261222100000), with each hit's other names, where the reader can read them. The ids are taken out of
-- `source` before a record is looked up by one: in the lookup itself, the cast had every client and party checked for each hit.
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
                   left join public.clients pc on pc.id = sp.client_id
                   left join public.people pp on pp.id = sp.person_id
                   where sp.id = f.party_id)
           end as query,
           coalesce(c.name, btrim(p.first_name || coalesce(' ' || p.last_name, '')), o.organization) as name,
           c.status::text as status, hm.name as matter_name, hm.number as matter_number,
           (select string_agg(a.alias, ', ' order by a.alias) from public.name_aliases a
            where a.client_id = c.id or a.person_id = p.id or a.party_id = o.id) as alias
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
                        'query', x.query, 'as', x.role_as, 'alias', x.alias)
                        order by x.rank_as, x.party_at, x.party_id, x.name, x.matter_number, x.record_id)
                      from shown x), '[]'::jsonb),
    'hidden', greatest(coalesce((select s.conflicts_hit_count from searched s), 0) - (select count(*) from shown), 0),
    'sees_every_party', private.sees_every_party(target))
$$;

-- As before (20261224012910), with the other name that matched.
drop function public.intake_conflicts(uuid);
create function public.intake_conflicts(p_inquiry uuid)
returns table (
  query text, kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text,
  status text, alias text
)
language sql stable security invoker set search_path = '' as $$
  select n.name, h.kind, h.record_id, h.name, h.matter_id, h.matter_name, h.matter_number, h.role, h.status, h.alias
  from public.intake_inquiries i
  cross join lateral unnest(array_prepend(i.name, i.other_parties)) with ordinality as n(name, ord)
  cross join lateral public.conflict_search(n.name, i.workspace_id) h
  where i.id = p_inquiry and not private.intake_own_hit(i.client_id, h.kind, h.record_id, h.matter_id, h.deleted)
  order by n.ord
$$;
revoke all on function public.intake_conflicts(uuid) from public, anon;
grant execute on function public.intake_conflicts(uuid) to authenticated, service_role;
