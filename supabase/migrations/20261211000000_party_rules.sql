-- M1 Clients and matters, slice 3: a matter's parties and their roles.
--
-- 1. A party comes off a matter by being marked removed, never deleted: removed_at and removed_by,
--    dated by the database as a client's deletion is. Undo clears them.
-- 2. One row for each name in each role on a matter. Adding someone again in a role they were removed
--    from brings that party back (add_matter_party), so a conflict search never lists them twice. The
--    same name can hold two roles; one role, once.
-- 3. The conflict search keeps removed parties, marked removed: someone who was once on the other side
--    is still a possible conflict. A matter's own search covers the parties on it now.
-- 4. A member's change that puts a new name in the matter's conflict search (an adverse party, opposing
--    counsel, co-counsel or a related party added, given that role, or brought back) means the last
--    search no longer covers the matter: conflicts_stale until the next search, and Cleared goes back
--    to In review. Clearing waits for a search that covers the parties, whatever the status was. The
--    server's writes (the seed, an import) are taken as they are.
-- 5. Walls hold. The audit line for a reopened search names no party: a party can be a client or person
--    behind another matter's wall, and everyone who reads this matter reads the line. A search run by
--    someone who can't see every party (one behind a wall) doesn't cover the matter, so it stays stale
--    until someone who can see them all runs it.

-- ───────────────────────────── 1. removed, dated by the database ─────────────────────────────
alter table public.matter_parties
  add column removed_at timestamptz,
  add column removed_by uuid references auth.users (id);
create index matter_parties_removed_by_idx on public.matter_parties (removed_by) where removed_by is not null;

create or replace function private.stamp_removal()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.removed_at is not null and auth.uid() is not null then
      raise exception 'A party is on the matter before it''s removed from it.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.removed_at is null then
    new.removed_by := null;
  elsif old.removed_at is null then
    new.removed_by := coalesce(auth.uid(), new.removed_by);
    -- A member's removal happens now. Only the server (imports, tests) dates one otherwise.
    if auth.uid() is not null then
      new.removed_at := now();
    end if;
  elsif new.removed_by is distinct from old.removed_by then
    raise exception 'Who removed a party can''t be changed.' using errcode = '42501';
  elsif new.removed_at is distinct from old.removed_at and auth.uid() is not null then
    raise exception 'When a party was removed can''t be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_removal() from public, anon, authenticated;

create trigger matter_parties_stamp_removal
  before insert or update on public.matter_parties
  for each row execute function private.stamp_removal();

-- ───────────────────────────── 4. a search that covers the parties ─────────────────────────────
alter table public.matters
  add column conflicts_stale boolean not null default false;
comment on column public.matters.conflicts_stale is
  'A name joined the matter''s conflict search after the last one ran: clearing waits for the next search.';

-- As main's (20261209001500_move_matter: clearing conflicts and signing the engagement are a lawyer's calls),
-- with the new rule: whether the last search covers the parties is the database's to say. A search says it
-- does; a party joining says it doesn't, and puts a cleared matter back In review, whoever added the party.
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
     and ((tg_op = 'INSERT' and (new.conflicts_checked_at is not null or new.conflicts_hits <> '[]'::jsonb))
       or (tg_op = 'UPDATE' and (new.conflicts_checked_at is distinct from old.conflicts_checked_at
                                 or new.conflicts_hits is distinct from old.conflicts_hits))) then
    raise exception 'A conflict search is recorded only by running one.' using errcode = '42501';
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

-- The roles a conflict search looks for, as check_matter_conflicts lists them.
create or replace function private.searched_role(role public.party_role)
returns boolean language sql immutable set search_path = '' as $$
  select role in ('adverse_party', 'opposing_counsel', 'co_counsel', 'related_party')
$$;

-- After a member's change to a party: a name the last search didn't cover sends the matter back.
-- Security definer, so a party joining reaches the matter's conflicts whoever can see the matter.
create or replace function private.reopen_conflicts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
begin
  if auth.uid() is null or new.removed_at is not null or not private.searched_role(new.role) then
    return null;
  end if;
  select * into m from public.matters t where t.id = new.matter_id and t.deleted_at is null for update;
  if not found then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    -- Searched before and searched now: one opposed role for another, or another column.
    if old.removed_at is null and private.searched_role(old.role) then
      return null;
    end if;
    -- Brought back in the role it had: the last search covered it if it was on the matter then.
    if old.removed_at is not null and old.role = new.role and m.conflicts_checked_at is not null
       and new.created_at <= m.conflicts_checked_at and old.removed_at > m.conflicts_checked_at then
      return null;
    end if;
  end if;
  -- Nothing searched or cleared yet: the first search will cover it.
  if m.conflicts_checked_at is null and m.conflicts_status <> 'cleared' then
    return null;
  end if;

  perform set_config('spector.conflicts_reopen', 'on', true);
  update public.matters t
  set conflicts_stale = m.conflicts_checked_at is not null,
      conflicts_status = case when t.conflicts_status = 'cleared' then 'in_review'::public.conflicts_status
                              else t.conflicts_status end
  where t.id = m.id;
  perform set_config('spector.conflicts_reopen', '', true);

  -- No name: the line is read by everyone who reads the matter, and the party may be behind another
  -- matter's wall. Its id leads to it for whoever can see it.
  if m.conflicts_status = 'cleared' then
    perform private.audit(m.workspace_id, 'matter.conflicts_reopened',
      format('Sent conflicts for %s (%s) back to review: a party was added as %s', m.name, m.number,
        replace(new.role::text, '_', ' ')),
      'matter', m.id::text, jsonb_build_object('party_id', new.id, 'role', new.role));
  end if;
  return null;
end;
$$;
revoke all on function private.reopen_conflicts() from public, anon, authenticated;

create trigger matter_parties_reopen_conflicts
  after insert or update of role, removed_at on public.matter_parties
  for each row execute function private.reopen_conflicts();

-- ───────────────────────────── 3. the conflict search ─────────────────────────────
-- As in record_guards, with removed parties kept and marked; live hits come first. A party on a deleted matter
-- is still found, marked as removed: no longer on a live matter, but once on the other side of one.
drop function public.conflict_search(text, uuid);
create function public.conflict_search(q text, ws uuid)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text,
  deleted boolean, removed boolean
)
language sql stable security invoker set search_path = '' as $$
  with folded as (
    select private.fold(btrim(q)) as text
    where length(btrim(q)) >= 2
  ),
  significant as (
    select distinct w
    from folded, regexp_split_to_table(folded.text, '[[:space:][:punct:]“”‘’«»–—]+') as w
    where length(w) >= 2
      and w <> all (array[
        'the', 'and', 'of', 'for', 'llc', 'inc', 'co', 'corp', 'corporation', 'company', 'ltd', 'limited',
        'pllc', 'llp', 'lp', 'pc', 'pa', 'plc', 'group', 'holdings'
      ])
  ),
  needles as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
    from significant
    union all
    -- Only filler words ("The Group"): look for the whole phrase instead.
    select '%' || replace(replace(replace(folded.text, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    from folded
    where not exists (select 1 from significant)
  )
  select kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed
  from (
    select 'client'::text, c.id, c.name, null::uuid, null::text, null::text, null::text, c.status::text,
      c.deleted_at is not null, false,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.clients c
    where c.workspace_id = ws
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text,
      c.deleted_at is not null, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.matter_parties mp
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      p.deleted_at is not null, coalesce(mp.removed_at is not null or m.deleted_at is not null, false),
      (select count(*) from needles n where p.name_folded like n.pattern)
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    where p.workspace_id = ws
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      false, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where mp.organization_folded like n.pattern)
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, matched)
  where matched > 0
  order by matched desc, deleted, removed, kind, name, matter_number nulls first
  limit 50
$$;

revoke all on function public.conflict_search(text, uuid) from public, anon;
grant execute on function public.conflict_search(text, uuid) to authenticated, service_role;

-- How many names a full search of a matter asks about: its client, and each party on it now in a searched
-- role. Security definer, so a search can tell whether it saw them all; to someone who can't read the matter
-- it says nothing (just the client).
create or replace function private.searched_name_count(target uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select 1 + count(*)::integer
  from public.matter_parties mp
  where mp.matter_id = target and mp.removed_at is null and private.searched_role(mp.role)
    and private.can_read_matter(target)
$$;
revoke all on function private.searched_name_count(uuid) from public, anon;
grant execute on function private.searched_name_count(uuid) to authenticated, service_role;

-- A matter's own search: the client and the parties on the matter now. A search that saw them all covers
-- them, so conflicts_stale is off again. One that couldn't (a party behind a wall the searcher isn't on)
-- leaves it on, and says partial: someone who can see every party runs it before conflicts are cleared.
create or replace function public.check_matter_conflicts(target uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  matter_row public.matters;
  asked jsonb;
  result_hits jsonb;
  seen integer;
  complete boolean;
  checked timestamptz := now();
begin
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('checked', false, 'reason', 'missing');
  end if;

  with names as (
    select 0::bigint as ord, c.name as query, 'client'::text as role_as
    from public.clients c
    where c.id = matter_row.client_id
    union all
    select row_number() over (order by mp.created_at, mp.id),
           coalesce(c.name, btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), mp.organization),
           mp.role::text
    from public.matter_parties mp
    left join public.people pe on pe.id = mp.person_id
    left join public.clients c on c.id = mp.client_id
    where mp.matter_id = matter_row.id
      and mp.removed_at is null
      and private.searched_role(mp.role)
  ),
  matched as (
    select n.ord, h.n as rank, h.kind, h.record_id, h.matter_id, h.role,
           (to_jsonb(h) - 'n') || jsonb_build_object('query', n.query, 'as', n.role_as) as hit
    from names n
    cross join lateral public.conflict_search(n.query, matter_row.workspace_id)
      with ordinality as h (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, n)
    where h.matter_id is distinct from matter_row.id
      and not (h.kind = 'client' and h.record_id = matter_row.client_id and h.matter_id is null)
  ),
  kept as (
    select distinct on (x.kind, x.record_id, x.matter_id, x.role) x.ord, x.rank, x.hit
    from matched x
    order by x.kind, x.record_id, x.matter_id, x.role, x.ord, x.rank
  )
  select coalesce((select jsonb_agg(k.hit order by k.ord, k.rank) from kept k), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('query', n.query, 'as', n.role_as) order by n.ord)
                   from names n where n.query is not null), '[]'::jsonb),
         (select count(*)::integer from names n where n.query is not null)
  into result_hits, asked, seen;
  -- A party the searcher can't see, or whose person or client they can't, has no name here.
  complete := seen >= private.searched_name_count(target);

  -- The search's own write, and what the audit log keeps of it.
  perform set_config('spector.conflicts_search', jsonb_build_object('queries', asked)::text, true);
  update public.matters t
  set conflicts_status = 'in_review', conflicts_checked_at = checked, conflicts_hits = result_hits,
      conflicts_stale = not complete
  where t.id = target;
  perform set_config('spector.conflicts_search', '', true);

  return jsonb_build_object('checked', true, 'hits', result_hits, 'checked_at', checked)
    || case when complete then '{}'::jsonb else jsonb_build_object('partial', true) end;
end;
$$;

revoke all on function public.check_matter_conflicts(uuid) from public, anon;
grant execute on function public.check_matter_conflicts(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. adding a party, and changing its role ─────────────────────────────
-- Adds a person, a client or an organization to a matter in a role. Someone removed from that role
-- comes back: the same party, not a second one. Answers {added, id} or {added: false, reason}:
-- missing (the matter), gone (the person or client), taken (already in that role), invalid.
create or replace function public.add_matter_party(
  target uuid,
  party_role public.party_role,
  person uuid default null,
  client uuid default null,
  org text default null
)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  m public.matters;
  existing public.matter_parties;
  saved_id uuid;
  org_name text := nullif(btrim(org), '');
begin
  if num_nonnulls(person, client, org_name) <> 1 or length(org_name) > 200 then
    return jsonb_build_object('added', false, 'reason', 'invalid');
  end if;
  select * into m from public.matters t where t.id = target and t.deleted_at is null;
  if not found then
    return jsonb_build_object('added', false, 'reason', 'missing');
  end if;
  if (person is not null and not exists (
        select 1 from public.people p where p.id = person and p.workspace_id = m.workspace_id and p.deleted_at is null))
     or (client is not null and not exists (
        select 1 from public.clients c where c.id = client and c.workspace_id = m.workspace_id and c.deleted_at is null)) then
    return jsonb_build_object('added', false, 'reason', 'gone');
  end if;

  select * into existing
  from public.matter_parties mp
  where mp.matter_id = m.id and mp.role = party_role
    and (mp.person_id = person or mp.client_id = client
         or (mp.organization is not null and private.fold(mp.organization) = private.fold(org_name)))
  for update;
  if found then
    if existing.removed_at is null then
      return jsonb_build_object('added', false, 'reason', 'taken');
    end if;
    update public.matter_parties mp set removed_at = null where mp.id = existing.id returning mp.id into saved_id;
  else
    insert into public.matter_parties (workspace_id, matter_id, role, person_id, client_id, organization)
    values (m.workspace_id, m.id, party_role, person, client, org_name)
    returning id into saved_id;
  end if;
  return jsonb_build_object('added', true, 'id', saved_id);
exception when unique_violation then
  -- Someone added the same name in the same role a moment before.
  return jsonb_build_object('added', false, 'reason', 'taken');
end;
$$;

revoke all on function public.add_matter_party(uuid, public.party_role, uuid, uuid, text) from public, anon;
grant execute on function public.add_matter_party(uuid, public.party_role, uuid, uuid, text) to authenticated, service_role;

-- Changes a party's role if it's still the role the person saw. Answers {changed, id} or
-- {changed: false, reason}: missing (removed, or gone), changed (with the role it has now), taken
-- (the name already holds that role). A name removed from the wanted role takes it back instead.
create or replace function public.change_party_role(party uuid, expected public.party_role, wanted public.party_role)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  current_party public.matter_parties;
  twin public.matter_parties;
begin
  select * into current_party from public.matter_parties mp where mp.id = party and mp.removed_at is null for update;
  if not found then
    return jsonb_build_object('changed', false, 'reason', 'missing');
  end if;
  if current_party.role <> expected then
    return jsonb_build_object('changed', false, 'reason', 'changed', 'role', current_party.role);
  end if;
  if expected = wanted then
    return jsonb_build_object('changed', true, 'id', current_party.id);
  end if;

  select * into twin
  from public.matter_parties mp
  where mp.matter_id = current_party.matter_id and mp.role = wanted and mp.id <> current_party.id
    and (mp.person_id = current_party.person_id or mp.client_id = current_party.client_id
         or private.fold(mp.organization) = private.fold(current_party.organization))
  for update;
  if found then
    if twin.removed_at is null then
      return jsonb_build_object('changed', false, 'reason', 'taken');
    end if;
    update public.matter_parties mp set removed_at = null where mp.id = twin.id;
    update public.matter_parties mp set removed_at = now() where mp.id = current_party.id;
    return jsonb_build_object('changed', true, 'id', twin.id);
  end if;

  update public.matter_parties mp set role = wanted where mp.id = current_party.id;
  return jsonb_build_object('changed', true, 'id', current_party.id);
exception when unique_violation then
  return jsonb_build_object('changed', false, 'reason', 'taken');
end;
$$;

revoke all on function public.change_party_role(uuid, public.party_role, public.party_role) from public, anon;
grant execute on function public.change_party_role(uuid, public.party_role, public.party_role) to authenticated, service_role;

-- ───────────────────────────── People: the roles held now ─────────────────────────────
-- As in person_index, with a party's roles only while it's on a live matter.
create or replace view public.person_index with (security_invoker = on) as
select
  p.id,
  'person'::text as record,
  p.workspace_id,
  concat_ws(' ', p.first_name, p.last_name) as name,
  p.name_folded as sort_name,
  p.email,
  p.phone,
  p.title,
  p.company,
  c.id as client_id,
  c.name as client_name,
  null::public.client_status as status,
  case when c.id is null then '{}'::text[] else p.client_roles end as contact_roles,
  coalesce(
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.person_id = p.id and mp.removed_at is null),
    '{}'::text[]
  ) as party_roles,
  p.last_activity_at,
  p.created_at,
  p.search_text || coalesce(' ' || c.name_folded, '') as search_text
from public.people p
left join public.clients c on c.id = p.client_id and c.deleted_at is null
where p.deleted_at is null
union all
select
  c.id,
  'client'::text,
  c.workspace_id,
  c.name,
  c.name_folded,
  c.email,
  c.phone,
  null::text,
  null::text,
  null::uuid,
  null::text,
  c.status,
  '{}'::text[],
  coalesce(
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.client_id = c.id and mp.removed_at is null),
    '{}'::text[]
  ),
  c.last_activity_at,
  c.created_at,
  c.search_text
from public.clients c
where c.kind = 'person' and c.deleted_at is null;

-- ───────────────────────────── the board: a search to run again ─────────────────────────────
-- matter_index as in matter_board, with conflicts_stale at its end: a card asks for a new search.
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
  coalesce(jsonb_array_length(m.conflicts_hits), 0) as conflicts_hit_count,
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
