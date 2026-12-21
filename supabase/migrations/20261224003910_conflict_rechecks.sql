-- O Firm operations, slice 6: conflicts when parties change.
--
-- Until now a party who joined a cleared matter's conflict search sent the matter back to In review on its
-- own (20261211000000, private.reopen_conflicts). Here that becomes a person's call:
--
-- 1. Names can have aliases (public.name_aliases): a person's, a client's, or an organization party's other
--    names. Each is read with the record it names, behind the same walls.
-- 2. A firm names its conflicts reviewer (workspaces.conflicts_reviewer_id): an owner, admin or attorney.
-- 3. Each clearing keeps the party set it covered (public.conflict_clearances, append-only, ids only): who
--    cleared it, when, and the search it rests on. Matters already cleared get one now, dated by their last
--    clearing in the audit log.
-- 4. When a party joins a cleared matter's search, the matter stays Cleared and goes on hold
--    (matters.conflicts_on_hold). A recheck (public.conflict_rechecks) compares the new party, with its
--    aliases, against the last cleared party set (the same record, the same name, a shared alias) and asks the
--    reviewer privately whether to reopen. Only those asked read it: the designated reviewer if they can read
--    the matter; else the firm's owners and admins who can; else the attorneys who can. The team sees the
--    hold and nothing else, and the audit line names no party.
-- 5. Nothing clears or reopens on its own. The asked reviewer decides with a reason, and must see every party:
--    reopen puts the matter In review (the earlier clearance is kept), and keep records a new clearance that
--    includes the party. Two clicks decide once. Anything else that takes the matter off Cleared (a search, a
--    conflict) answers the open rechecks as superseded; so does the party leaving the search.
-- 6. A matter on hold doesn't open: the stage move lists conflicts as its blocker.

-- ───────────────────────────── 1. aliases ─────────────────────────────
create table public.name_aliases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  person_id uuid,
  client_id uuid,
  -- An organization named only as a party has no record of its own: the alias hangs on the party.
  party_id uuid references public.matter_parties (id) on delete cascade,
  alias text not null constraint name_aliases_alias check (length(btrim(alias)) between 1 and 200),
  alias_folded text generated always as (private.fold(btrim(alias))) stored,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  constraint name_aliases_one_target check (num_nonnulls(person_id, client_id, party_id) = 1),
  foreign key (person_id, workspace_id) references public.people (id, workspace_id) on delete cascade,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);
create unique index name_aliases_once on public.name_aliases (coalesce(person_id, client_id, party_id), alias_folded);
create index name_aliases_workspace_idx on public.name_aliases (workspace_id);
create index name_aliases_person_idx on public.name_aliases (person_id, workspace_id) where person_id is not null;
create index name_aliases_client_idx on public.name_aliases (client_id, workspace_id) where client_id is not null;
create index name_aliases_party_idx on public.name_aliases (party_id) where party_id is not null;
create index name_aliases_created_by_idx on public.name_aliases (created_by);

-- A party's alias is an organization's, on a party of the same firm.
create or replace function private.check_alias_party()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.party_id is not null and not exists (
    select 1 from public.matter_parties mp
    where mp.id = new.party_id and mp.workspace_id = new.workspace_id and mp.organization is not null
  ) then
    raise exception 'Only an organization named as a party takes an alias of its own.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_alias_party() from public, anon, authenticated;
create trigger name_aliases_check_party
  before insert on public.name_aliases
  for each row execute function private.check_alias_party();

alter table public.name_aliases enable row level security;
revoke all on public.name_aliases from public, anon, authenticated;
grant select, insert, delete on public.name_aliases to authenticated;
grant all on public.name_aliases to service_role;

-- Read and written with the record it names, under the reader's own policies.
create or replace function private.alias_target_visible(p_person uuid, p_client uuid, p_party uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case
    when p_person is not null then exists (select 1 from public.people p where p.id = p_person)
    when p_client is not null then exists (select 1 from public.clients c where c.id = p_client)
    else exists (select 1 from public.matter_parties o where o.id = p_party)
  end
$$;
revoke all on function private.alias_target_visible(uuid, uuid, uuid) from public, anon;
grant execute on function private.alias_target_visible(uuid, uuid, uuid) to authenticated, service_role;

create policy name_aliases_select on public.name_aliases for select to authenticated
  using ((select private.is_workspace_member(workspace_id)) and private.alias_target_visible(person_id, client_id, party_id));
create policy name_aliases_insert on public.name_aliases for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)) and created_by = (select auth.uid())
              and private.alias_target_visible(person_id, client_id, party_id));
create policy name_aliases_delete on public.name_aliases for delete to authenticated
  using ((select private.is_workspace_member(workspace_id)) and private.alias_target_visible(person_id, client_id, party_id));

-- Adds an alias to a person, a client or an organization party. Answers {added, id} or {added: false, reason}:
-- invalid, missing (nothing the caller can see), taken (already one of its names).
create or replace function public.add_name_alias(kind text, target uuid, alias text)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  ws uuid;
  name_folded text;
  wanted text := btrim(coalesce(alias, ''));
  saved uuid;
begin
  if kind not in ('person', 'client', 'party') or length(wanted) not between 1 and 200 then
    return jsonb_build_object('added', false, 'reason', 'invalid');
  end if;
  if kind = 'person' then
    select p.workspace_id, private.fold(btrim(p.first_name || coalesce(' ' || p.last_name, ''))) into ws, name_folded
    from public.people p where p.id = target and p.deleted_at is null;
  elsif kind = 'client' then
    select c.workspace_id, private.fold(c.name) into ws, name_folded
    from public.clients c where c.id = target and c.deleted_at is null;
  else
    select mp.workspace_id, private.fold(mp.organization) into ws, name_folded
    from public.matter_parties mp where mp.id = target and mp.organization is not null;
  end if;
  if ws is null then
    return jsonb_build_object('added', false, 'reason', 'missing');
  end if;
  if private.fold(wanted) = name_folded then
    return jsonb_build_object('added', false, 'reason', 'taken');
  end if;
  insert into public.name_aliases (workspace_id, person_id, client_id, party_id, alias)
  values (ws, case when kind = 'person' then target end, case when kind = 'client' then target end,
          case when kind = 'party' then target end, wanted)
  returning id into saved;
  return jsonb_build_object('added', true, 'id', saved);
exception when unique_violation then
  return jsonb_build_object('added', false, 'reason', 'taken');
end;
$$;
revoke all on function public.add_name_alias(text, uuid, text) from public, anon;
grant execute on function public.add_name_alias(text, uuid, text) to authenticated, service_role;

create or replace function public.remove_name_alias(target uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.name_aliases a where a.id = target;
  return jsonb_build_object('removed', found);
end;
$$;
revoke all on function public.remove_name_alias(uuid) from public, anon;
grant execute on function public.remove_name_alias(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. the firm's conflicts reviewer ─────────────────────────────
alter table public.workspaces
  add column conflicts_reviewer_id uuid references auth.users (id) on delete set null;
create index workspaces_conflicts_reviewer_idx on public.workspaces (conflicts_reviewer_id) where conflicts_reviewer_id is not null;
comment on column public.workspaces.conflicts_reviewer_id is
  'Who is asked, privately, whether a party added after clearing reopens a matter''s conflict check.';
grant update (conflicts_reviewer_id) on public.workspaces to authenticated;

-- The reviewer is a lawyer of the firm: an owner, admin or attorney.
create or replace function private.check_conflicts_reviewer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.conflicts_reviewer_id is not null and new.conflicts_reviewer_id is distinct from old.conflicts_reviewer_id
     and not exists (
       select 1 from public.workspace_members wm
       where wm.workspace_id = new.id and wm.user_id = new.conflicts_reviewer_id and wm.role in ('owner', 'admin', 'attorney')) then
    raise exception 'The conflicts reviewer is one of the firm''s owners, admins or attorneys.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_conflicts_reviewer() from public, anon, authenticated;
create trigger workspaces_check_conflicts_reviewer
  before update of conflicts_reviewer_id on public.workspaces
  for each row execute function private.check_conflicts_reviewer();

create or replace function private.audit_conflicts_reviewer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  label text;
begin
  if new.conflicts_reviewer_id is not distinct from old.conflicts_reviewer_id then
    return null;
  end if;
  select coalesce(nullif(p.display_name, ''), p.email) into label from public.profiles p where p.id = new.conflicts_reviewer_id;
  perform private.audit(new.id, 'firm.conflicts_reviewer_changed',
    case when new.conflicts_reviewer_id is null then 'Removed the firm''s conflicts reviewer'
         else format('Made %s the firm''s conflicts reviewer', coalesce(label, 'a member')) end,
    'workspace', new.id::text, jsonb_build_object('reviewer_id', new.conflicts_reviewer_id, 'from', old.conflicts_reviewer_id));
  return null;
end;
$$;
revoke all on function private.audit_conflicts_reviewer() from public, anon, authenticated;
create trigger workspaces_audit_conflicts_reviewer
  after update of conflicts_reviewer_id on public.workspaces
  for each row execute function private.audit_conflicts_reviewer();

-- Who reads a matter, by the one read rule (private.can_read_matter), for any member rather than the caller.
-- Answered only to someone who reads it too (or the server).
create or replace function private.matter_readers(m uuid)
returns table (user_id uuid, role text)
language sql stable security definer set search_path = '' as $$
  select wm.user_id, wm.role::text
  from public.matters x
  join public.workspace_members wm on wm.workspace_id = x.workspace_id
  where x.id = m
    and ((select auth.uid()) is null or private.can_read_matter(m))
    and (
      x.access = 'open'
      or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
      or (x.access = 'team' and wm.role in ('owner', 'admin'))
    )
$$;
revoke all on function private.matter_readers(uuid) from public, anon;
grant execute on function private.matter_readers(uuid) to authenticated, service_role;

-- Who is asked about a party change on a matter: the designated reviewer, if they're still one of the firm's
-- lawyers and can read the matter; else its owners and admins who can; else its attorneys who can.
create or replace function private.asked_reviewers(m uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  with readers as (
    select r.user_id, r.role from private.matter_readers(m) r
  ),
  designated as (
    select r.user_id
    from readers r
    join public.matters x on x.id = m
    join public.workspaces w on w.id = x.workspace_id and w.conflicts_reviewer_id = r.user_id
    where r.role in ('owner', 'admin', 'attorney')
  )
  select user_id from designated
  union
  select r.user_id from readers r where r.role in ('owner', 'admin') and not exists (select 1 from designated)
  union
  select r.user_id from readers r
  where r.role = 'attorney' and not exists (select 1 from designated)
    and not exists (select 1 from readers o where o.role in ('owner', 'admin'))
$$;
revoke all on function private.asked_reviewers(uuid) from public, anon;
grant execute on function private.asked_reviewers(uuid) to authenticated, service_role;

create or replace function private.is_asked_reviewer(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) in (select private.asked_reviewers(m))
$$;
revoke all on function private.is_asked_reviewer(uuid) from public, anon;
grant execute on function private.is_asked_reviewer(uuid) to authenticated, service_role;

-- ───────────────────────────── 3. what each clearing covered ─────────────────────────────
create table public.conflict_clearances (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  -- cleared: someone marked the matter cleared. kept: a reviewer kept it cleared after a party change.
  -- before: a clearing made before clearings were kept, recorded when this migration ran.
  basis text not null constraint conflict_clearances_basis check (basis in ('cleared', 'kept', 'before')),
  recheck_id uuid,
  -- The search the clearing rests on.
  checked_at timestamptz,
  -- The parties in a searched role it covered. Ids only: a name can sit behind another matter's wall.
  party_ids uuid[] not null default '{}',
  decided_by uuid references auth.users (id),
  decided_at timestamptz not null default now(),
  constraint conflict_clearances_kept check ((basis = 'kept') = (recheck_id is not null))
);
create index conflict_clearances_matter_idx on public.conflict_clearances (matter_id, decided_at desc);
create index conflict_clearances_workspace_idx on public.conflict_clearances (workspace_id);
create index conflict_clearances_decided_by_idx on public.conflict_clearances (decided_by) where decided_by is not null;

alter table public.conflict_clearances enable row level security;
revoke all on public.conflict_clearances from public, anon, authenticated;
grant select on public.conflict_clearances to authenticated;
grant all on public.conflict_clearances to service_role;
create policy conflict_clearances_select on public.conflict_clearances for select to authenticated
  using ((select private.can_read_matter(matter_id)));

-- The parties a clearing covers now: each on the matter in a searched role.
create or replace function private.cleared_party_ids(m uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(mp.id order by mp.created_at, mp.id), '{}')
  from public.matter_parties mp
  where mp.matter_id = m and mp.removed_at is null and private.searched_role(mp.role)
$$;
revoke all on function private.cleared_party_ids(uuid) from public, anon;
grant execute on function private.cleared_party_ids(uuid) to authenticated, service_role;

insert into public.conflict_clearances (workspace_id, matter_id, basis, checked_at, party_ids, decided_by, decided_at)
select m.workspace_id, m.id, 'before', m.conflicts_checked_at, private.cleared_party_ids(m.id), last.actor_id,
       coalesce(last.at, m.updated_at)
from public.matters m
left join lateral (
  select a.actor_id, a.at from public.audit_events a
  where a.target_type = 'matter' and a.target_id = m.id::text and a.action = 'matter.conflicts_cleared'
  order by a.at desc limit 1
) last on true
where m.conflicts_status = 'cleared';

-- ───────────────────────────── 4. the hold and the rechecks ─────────────────────────────
alter table public.matters
  add column conflicts_on_hold boolean not null default false;
comment on column public.matters.conflicts_on_hold is
  'A party joined the search after conflicts were cleared: the conflicts reviewer decides whether to reopen.';

create table public.conflict_rechecks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  party_id uuid not null references public.matter_parties (id) on delete cascade,
  -- The role it joined the search in.
  role public.party_role not null,
  -- The clearing it's compared with.
  clearance_id uuid not null references public.conflict_clearances (id) on delete cascade,
  -- What the comparison found, as ids: [{as: 'client', client_id, basis} | {as: 'party', party_id, basis}], basis
  -- same_record, name or alias. Informs the reviewer; decides nothing.
  matches jsonb not null default '[]'::jsonb constraint conflict_rechecks_matches check (jsonb_typeof(matches) = 'array'),
  -- open, then reopened or kept by the reviewer, or superseded when the matter left Cleared or the party left
  -- the search some other way.
  status text not null default 'open'
    constraint conflict_rechecks_status check (status in ('open', 'reopened', 'kept', 'superseded')),
  reason text constraint conflict_rechecks_reason check (reason is null or length(btrim(reason)) between 1 and 2000),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  -- Who added the party.
  asked_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  constraint conflict_rechecks_decided check ((status = 'open') = (decided_at is null)),
  constraint conflict_rechecks_reasoned check (status not in ('reopened', 'kept') or (reason is not null and decided_by is not null))
);
alter table public.conflict_clearances
  add constraint conflict_clearances_recheck foreign key (recheck_id) references public.conflict_rechecks (id) on delete cascade;
create unique index conflict_rechecks_one_open on public.conflict_rechecks (party_id) where status = 'open';
create index conflict_rechecks_matter_idx on public.conflict_rechecks (matter_id, created_at);
create index conflict_rechecks_workspace_idx on public.conflict_rechecks (workspace_id);
create index conflict_rechecks_clearance_idx on public.conflict_rechecks (clearance_id);
create index conflict_rechecks_decided_by_idx on public.conflict_rechecks (decided_by) where decided_by is not null;
create index conflict_rechecks_asked_by_idx on public.conflict_rechecks (asked_by) where asked_by is not null;
create index conflict_clearances_recheck_idx on public.conflict_clearances (recheck_id) where recheck_id is not null;

alter table public.conflict_rechecks enable row level security;
revoke all on public.conflict_rechecks from public, anon, authenticated;
grant select on public.conflict_rechecks to authenticated;
grant update (status, reason) on public.conflict_rechecks to authenticated;
grant all on public.conflict_rechecks to service_role;
-- Only those asked read or answer it.
create policy conflict_rechecks_select on public.conflict_rechecks for select to authenticated
  using ((select private.is_asked_reviewer(matter_id)));
create policy conflict_rechecks_update on public.conflict_rechecks for update to authenticated
  using ((select private.is_asked_reviewer(matter_id))) with check ((select private.is_asked_reviewer(matter_id)));

-- A party's names, folded: its own and its aliases (the person's, the client's, or the party's).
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
  join public.name_aliases a on a.person_id = mp.person_id or a.client_id = mp.client_id or a.party_id = mp.id
  where mp.id = party and ((select auth.uid()) is null or private.can_read_matter(mp.matter_id))
$$;
revoke all on function private.party_names(uuid) from public, anon;
grant execute on function private.party_names(uuid) to authenticated, service_role;

-- The new party against a clearing's party set and the matter's client: the same record, the same name, or a
-- name one of them is also known by.
create or replace function private.recheck_matches(party uuid, clearance uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with p as (
    select mp.id, mp.person_id, mp.client_id from public.matter_parties mp where mp.id = party
  ),
  p_names as (select n.name, n.is_alias from private.party_names(party) n),
  cl as (select c.* from public.conflict_clearances c where c.id = clearance),
  cleared as (
    select q.id, q.person_id, q.client_id, q.created_at
    from cl, public.matter_parties q
    where q.id = any (cl.party_ids)
  ),
  party_hits as (
    select q.id, q.created_at,
      case
        when q.id = p.id or q.person_id = p.person_id or q.client_id = p.client_id then 'same_record'
        when exists (select 1 from p_names a, private.party_names(q.id) b where not a.is_alias and not b.is_alias and a.name = b.name) then 'name'
        when exists (select 1 from p_names a, private.party_names(q.id) b where a.name = b.name) then 'alias'
      end as basis
    from cleared q, p
  ),
  client_names as (
    select private.fold(c.name) as name, false as is_alias, c.id
    from cl join public.matters m on m.id = cl.matter_id join public.clients c on c.id = m.client_id
    union
    select a.alias_folded, true, a.client_id
    from cl join public.matters m on m.id = cl.matter_id join public.name_aliases a on a.client_id = m.client_id
  ),
  client_hit as (
    select (select c.id from client_names c limit 1) as id,
      case
        when p.client_id = (select c.id from client_names c limit 1) then 'same_record'
        when exists (select 1 from p_names a, client_names b where not a.is_alias and not b.is_alias and a.name = b.name) then 'name'
        when exists (select 1 from p_names a, client_names b where a.name = b.name) then 'alias'
      end as basis
    from p
  )
  select coalesce(
    (select jsonb_agg(x.j order by x.ord, x.at) from (
       select 0 as ord, null::timestamptz as at, jsonb_build_object('as', 'client', 'client_id', h.id, 'basis', h.basis) as j
       from client_hit h where h.basis is not null
       union all
       select 1, h.created_at, jsonb_build_object('as', 'party', 'party_id', h.id, 'basis', h.basis)
       from party_hits h where h.basis is not null
     ) x),
    '[]'::jsonb)
$$;
revoke all on function private.recheck_matches(uuid, uuid) from public, anon;
grant execute on function private.recheck_matches(uuid, uuid) to authenticated, service_role;

-- The hold is on while the matter is Cleared and a recheck is open.
create or replace function private.refresh_conflicts_hold(m uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('spector.conflicts_hold', 'on', true);
  update public.matters t
  set conflicts_on_hold = (t.conflicts_status = 'cleared'
                           and exists (select 1 from public.conflict_rechecks r where r.matter_id = t.id and r.status = 'open'))
  where t.id = m
    and t.conflicts_on_hold is distinct from (t.conflicts_status = 'cleared'
                                             and exists (select 1 from public.conflict_rechecks r where r.matter_id = t.id and r.status = 'open'));
  perform set_config('spector.conflicts_hold', '', true);
  -- Answered: the notices asking about it are dealt with.
  if not exists (select 1 from public.conflict_rechecks r where r.matter_id = m and r.status = 'open') then
    update public.notifications n set read_at = now()
    where n.kind = 'conflicts' and n.object = 'matter' and n.record_id = m and n.read_at is null;
  end if;
end;
$$;
revoke all on function private.refresh_conflicts_hold(uuid) from public, anon;
grant execute on function private.refresh_conflicts_hold(uuid) to authenticated, service_role;

-- Only the rechecks set the hold. Leaving Cleared lifts it.
create or replace function private.guard_conflicts_hold()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.conflicts_status = 'cleared' and new.conflicts_status <> 'cleared' then
    new.conflicts_on_hold := false;
    return new;
  end if;
  if auth.uid() is not null and coalesce(current_setting('spector.conflicts_hold', true), '') = ''
     and ((tg_op = 'INSERT' and new.conflicts_on_hold)
       or (tg_op = 'UPDATE' and new.conflicts_on_hold is distinct from old.conflicts_on_hold)) then
    raise exception 'A conflicts hold is set by a party change and lifted by the conflicts reviewer.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_conflicts_hold() from public, anon, authenticated;
create trigger matters_guard_conflicts_hold
  before insert or update on public.matters
  for each row execute function private.guard_conflicts_hold();

-- Each clearing is kept with the parties it covered. Leaving Cleared answers the open rechecks: the question
-- was whether to reopen, and the matter isn't cleared any more.
create or replace function private.track_conflicts_clearance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.conflicts_status = 'cleared' and (tg_op = 'INSERT' or old.conflicts_status is distinct from 'cleared') then
    insert into public.conflict_clearances (workspace_id, matter_id, basis, checked_at, party_ids, decided_by)
    values (new.workspace_id, new.id, 'cleared', new.conflicts_checked_at, private.cleared_party_ids(new.id), auth.uid());
  elsif tg_op = 'UPDATE' and old.conflicts_status = 'cleared' and new.conflicts_status <> 'cleared' then
    perform set_config('spector.recheck_system', 'on', true);
    update public.conflict_rechecks r
    set status = 'superseded', decided_at = now(), decided_by = auth.uid()
    where r.matter_id = new.id and r.status = 'open';
    perform set_config('spector.recheck_system', '', true);
    update public.notifications n set read_at = now()
    where n.kind = 'conflicts' and n.object = 'matter' and n.record_id = new.id and n.read_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.track_conflicts_clearance() from public, anon, authenticated;
create trigger matters_track_conflicts_clearance
  after insert or update of conflicts_status on public.matters
  for each row execute function private.track_conflicts_clearance();

-- As 20261211000000's, except for a cleared matter: it stays cleared, goes on hold, and the reviewer is asked.
create or replace function private.reopen_conflicts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
  last public.conflict_clearances;
  recheck uuid;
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
  perform set_config('spector.conflicts_hold', 'on', true);
  update public.matters t
  set conflicts_stale = m.conflicts_checked_at is not null,
      conflicts_on_hold = t.conflicts_on_hold or t.conflicts_status = 'cleared'
  where t.id = m.id;
  perform set_config('spector.conflicts_hold', '', true);
  perform set_config('spector.conflicts_reopen', '', true);

  if m.conflicts_status <> 'cleared' then
    return null;
  end if;

  -- Cleared: compared with the last clearing, and the reviewer asked. A clearing always exists for a cleared
  -- matter (this migration backfills them); one more is made if somehow it doesn't.
  select * into last from public.conflict_clearances c where c.matter_id = m.id order by c.decided_at desc, c.id desc limit 1;
  if not found then
    insert into public.conflict_clearances (workspace_id, matter_id, basis, checked_at, party_ids)
    values (m.workspace_id, m.id, 'before', m.conflicts_checked_at,
            array(select x from unnest(private.cleared_party_ids(m.id)) x where x <> new.id))
    returning * into last;
  end if;
  insert into public.conflict_rechecks (workspace_id, matter_id, party_id, role, clearance_id, matches, asked_by)
  values (m.workspace_id, m.id, new.id, new.role, last.id, private.recheck_matches(new.id, last.id), auth.uid())
  on conflict (party_id) where status = 'open' do nothing
  returning id into recheck;
  if recheck is null then
    return null;
  end if;

  -- Asked privately: the notice names the matter, which they read, and nothing else.
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, actor_id)
  select m.workspace_id, r, 'conflicts', 'matter', m.id, auth.uid()
  from private.asked_reviewers(m.id) r
  where r is distinct from auth.uid();

  -- No name: everyone who reads the matter reads the line, and the party may be behind another matter's wall.
  perform private.audit(m.workspace_id, 'matter.conflicts_held',
    format('Held conflicts for %s (%s) for the conflicts reviewer: a party was added as %s after they were cleared',
      m.name, m.number, replace(new.role::text, '_', ' ')),
    'matter', m.id::text, jsonb_build_object('party_id', new.id, 'role', new.role, 'recheck_id', recheck));
  return null;
end;
$$;

-- A party that leaves the search (removed, or given a role that isn't searched) answers its open recheck.
create or replace function private.retire_rechecks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.removed_at is null and private.searched_role(new.role) then
    return null;
  end if;
  if not exists (select 1 from public.conflict_rechecks r where r.party_id = new.id and r.status = 'open') then
    return null;
  end if;
  perform set_config('spector.recheck_system', 'on', true);
  update public.conflict_rechecks r
  set status = 'superseded', decided_at = now(), decided_by = auth.uid()
  where r.party_id = new.id and r.status = 'open';
  perform set_config('spector.recheck_system', '', true);
  perform private.refresh_conflicts_hold(new.matter_id);
  return null;
end;
$$;
revoke all on function private.retire_rechecks() from public, anon, authenticated;
create trigger matter_parties_retire_rechecks
  after update of role, removed_at on public.matter_parties
  for each row execute function private.retire_rechecks();

-- ───────────────────────────── 5. the reviewer's decision ─────────────────────────────
-- Runs as the reviewer, so whether they see every party is theirs to answer. An answered recheck stays as it is.
create or replace function private.guard_recheck_decision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('spector.recheck_system', true), '') <> '' or auth.uid() is null then
    return new;
  end if;
  if old.status <> 'open' then
    raise exception 'This party change has already been answered.' using errcode = '23514', detail = 'recheck_decided';
  end if;
  if new.status not in ('reopened', 'kept') then
    raise exception 'A party change is answered by reopening the conflict check or keeping it cleared.'
      using errcode = '23514', detail = 'recheck_invalid';
  end if;
  if nullif(btrim(coalesce(new.reason, '')), '') is null then
    raise exception 'Say why.' using errcode = '23514', detail = 'recheck_reason';
  end if;
  if not private.sees_every_party(new.matter_id) then
    raise exception 'A party change is answered by someone who can see every party on the matter.'
      using errcode = '23514', detail = 'conflicts_walled_party';
  end if;
  new.reason := btrim(new.reason);
  new.decided_by := auth.uid();
  new.decided_at := now();
  return new;
end;
$$;
revoke all on function private.guard_recheck_decision() from public, anon, authenticated;
create trigger conflict_rechecks_guard_decision
  before update on public.conflict_rechecks
  for each row execute function private.guard_recheck_decision();

-- What the answer does. Reopen: the matter goes In review (its next search covers the party), and the earlier
-- clearance stays. Keep: a new clearance that includes the party. Neither line holds the reason or a name: the
-- reason is kept on the recheck, for those asked.
create or replace function private.apply_recheck_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
  prior public.conflict_clearances;
begin
  if old.status <> 'open' or new.status not in ('reopened', 'kept') then
    return null;
  end if;
  select * into m from public.matters t where t.id = new.matter_id for update;
  if new.status = 'reopened' then
    if m.conflicts_status = 'cleared' then
      perform set_config('spector.conflicts_reopen', 'on', true);
      update public.matters t set conflicts_status = 'in_review' where t.id = m.id;
      perform set_config('spector.conflicts_reopen', '', true);
    end if;
    perform private.audit(m.workspace_id, 'matter.conflicts_reopened',
      format('Reopened the conflict check for %s (%s) after a party was added as %s', m.name, m.number,
        replace(new.role::text, '_', ' ')),
      'matter', m.id::text, jsonb_build_object('party_id', new.party_id, 'recheck_id', new.id, 'clearance_id', new.clearance_id));
  else
    select * into prior from public.conflict_clearances c where c.id = new.clearance_id;
    insert into public.conflict_clearances (workspace_id, matter_id, basis, recheck_id, checked_at, party_ids, decided_by, decided_at)
    values (m.workspace_id, m.id, 'kept', new.id, prior.checked_at,
            prior.party_ids || case when new.party_id = any (prior.party_ids) then '{}'::uuid[] else array[new.party_id] end,
            new.decided_by, new.decided_at);
    perform private.audit(m.workspace_id, 'matter.conflicts_kept',
      format('Kept conflicts cleared for %s (%s) after a party was added as %s', m.name, m.number,
        replace(new.role::text, '_', ' ')),
      'matter', m.id::text, jsonb_build_object('party_id', new.party_id, 'recheck_id', new.id, 'clearance_id', new.clearance_id));
  end if;
  perform private.refresh_conflicts_hold(m.id);
  return null;
end;
$$;
revoke all on function private.apply_recheck_decision() from public, anon, authenticated;
create trigger conflict_rechecks_apply_decision
  after update of status on public.conflict_rechecks
  for each row execute function private.apply_recheck_decision();

-- Answers a recheck: decision reopen or keep, with a reason. Answers {decided, status} or {decided: false, reason}:
-- missing (not one the caller was asked), decided (already answered, with how), reason (none given), walled (a
-- party the caller can't see), invalid.
create or replace function public.decide_conflict_recheck(target uuid, decision text, why text)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  answered text;
  current_status text;
begin
  if decision not in ('reopen', 'keep') then
    return jsonb_build_object('decided', false, 'reason', 'invalid');
  end if;
  if nullif(btrim(coalesce(why, '')), '') is null then
    return jsonb_build_object('decided', false, 'reason', 'reason');
  end if;
  if length(btrim(why)) > 2000 then
    return jsonb_build_object('decided', false, 'reason', 'invalid');
  end if;
  update public.conflict_rechecks r
  set status = case decision when 'reopen' then 'reopened' else 'kept' end, reason = why
  where r.id = target and r.status = 'open'
  returning r.status into answered;
  if answered is not null then
    return jsonb_build_object('decided', true, 'status', answered);
  end if;
  select r.status into current_status from public.conflict_rechecks r where r.id = target;
  if current_status is null then
    return jsonb_build_object('decided', false, 'reason', 'missing');
  end if;
  return jsonb_build_object('decided', false, 'reason', 'decided', 'status', current_status);
exception when check_violation then
  if sqlerrm like '%see every party%' then
    return jsonb_build_object('decided', false, 'reason', 'walled');
  end if;
  raise;
end;
$$;
revoke all on function public.decide_conflict_recheck(uuid, text, text) from public, anon;
grant execute on function public.decide_conflict_recheck(uuid, text, text) to authenticated, service_role;

-- ───────────────────────────── 6. reading it ─────────────────────────────
-- A matter's rechecks, for those asked: each with the party and what it matched, named only where the reader may
-- read the name, and the clearing it was compared with. Anyone else gets an empty list.
create or replace function public.matter_conflict_rechecks(target uuid)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'status', r.status, 'role', r.role, 'created_at', r.created_at,
    'party_id', r.party_id,
    'party_name', (select coalesce(pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization)
                   from public.matter_parties sp
                   left join public.clients pc on pc.id = sp.client_id
                   left join public.people pp on pp.id = sp.person_id
                   where sp.id = r.party_id),
    'aliases', coalesce((select jsonb_agg(a.alias order by a.created_at, a.id)
                         from public.matter_parties sp
                         join public.name_aliases a on a.person_id = sp.person_id or a.client_id = sp.client_id or a.party_id = sp.id
                         where sp.id = r.party_id), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_build_object(
                           'as', mt ->> 'as', 'basis', mt ->> 'basis',
                           'role', (select sp.role from public.matter_parties sp where sp.id = (mt ->> 'party_id')::uuid),
                           'name', case mt ->> 'as'
                             when 'client' then (select c.name from public.clients c where c.id = (mt ->> 'client_id')::uuid)
                             else (select coalesce(pc.name, btrim(pp.first_name || coalesce(' ' || pp.last_name, '')), sp.organization)
                                   from public.matter_parties sp
                                   left join public.clients pc on pc.id = sp.client_id
                                   left join public.people pp on pp.id = sp.person_id
                                   where sp.id = (mt ->> 'party_id')::uuid)
                           end) order by ord)
                         from jsonb_array_elements(r.matches) with ordinality as e (mt, ord)), '[]'::jsonb),
    'asked_by', (select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = r.asked_by),
    'decided_by', (select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = r.decided_by),
    'decided_at', r.decided_at, 'reason', r.reason,
    'clearance', (select jsonb_build_object('id', c.id, 'basis', c.basis, 'decided_at', c.decided_at,
                                            'decided_by', (select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = c.decided_by),
                                            'parties', cardinality(c.party_ids))
                  from public.conflict_clearances c where c.id = r.clearance_id)
  ) order by (r.status = 'open') desc, r.created_at desc, r.id), '[]'::jsonb)
  from public.conflict_rechecks r
  where r.matter_id = target
$$;
revoke all on function public.matter_conflict_rechecks(uuid) from public, anon;
grant execute on function public.matter_conflict_rechecks(uuid) to authenticated, service_role;

-- Who is asked about a matter's party changes, as names, for a reader of the matter: the team sees who decides,
-- not what's asked.
create or replace function public.matter_conflicts_reviewers(target uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.can_read_matter(target) then
    coalesce((select jsonb_agg(coalesce(nullif(p.display_name, ''), p.email) order by 1)
              from private.asked_reviewers(target) r join public.profiles p on p.id = r), '[]'::jsonb)
  else '[]'::jsonb end
$$;
revoke all on function public.matter_conflicts_reviewers(uuid) from public, anon;
grant execute on function public.matter_conflicts_reviewers(uuid) to authenticated, service_role;

-- ───────────────────────────── 7. the notice ─────────────────────────────
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage', 'deadline', 'invite', 'rsvp', 'sign', 'approval',
                  'agreement_signed', 'agreement_declined', 'agreement_expired', 'conflicts'));
alter table public.notifications add constraint notifications_conflicts_matter check (kind <> 'conflicts' or object = 'matter');

-- ───────────────────────────── 8. a matter on hold doesn't open ─────────────────────────────
create or replace function private.guard_matter_opening()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open')
     and (new.conflicts_status <> 'cleared' or new.engagement_status <> 'signed') then
    raise exception 'A matter opens only after its conflicts are cleared and its engagement is signed.'
      using errcode = '23514';
  end if;
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') and new.conflicts_on_hold then
    raise exception 'A matter on hold for a conflicts review opens once the reviewer has decided.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

-- As 20261211000300's, with a hold counted as conflicts not yet cleared.
create or replace function public.move_matter(target uuid, to_stage uuid, expected_stage uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  matter_row public.matters;
  dest record;
  is_work boolean;
  where_now uuid;
  tracked text;
  blockers text[];
  first_work text[];
  needed text[];
  last_by text;
  last_at timestamptz;
begin
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('moved', false, 'reason', 'missing');
  end if;

  select s.id, s.name, s.kind, s.required, p.kind as pipeline_kind, p.practice_area into dest
  from public.pipeline_stages s
  join public.pipelines p on p.id = s.pipeline_id
  where s.id = to_stage and s.workspace_id = matter_row.workspace_id;
  if not found then
    return jsonb_build_object('moved', false, 'reason', 'stale');
  end if;
  if dest.pipeline_kind = 'work'
     and (matter_row.status <> 'open'
          or private.fold(dest.practice_area) is distinct from private.fold(btrim(matter_row.practice_area))) then
    return jsonb_build_object('moved', false, 'reason', 'stale');
  end if;

  is_work := dest.pipeline_kind = 'work';
  where_now := case when is_work then matter_row.work_stage_id else matter_row.intake_stage_id end;
  tracked := case when is_work then 'work_stage_id' else 'intake_stage_id' end;
  if where_now is not distinct from to_stage then
    return jsonb_build_object('moved', true);
  end if;
  if where_now is distinct from expected_stage then
    select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
    from public.property_changes pc
    left join public.profiles p on p.id = pc.changed_by
    where pc.object = 'matter' and pc.record_id = target and pc.property = tracked
    order by pc.changed_at desc, pc.id desc
    limit 1;
    return jsonb_build_object('moved', false, 'reason', 'changed',
      'stage', (select jsonb_build_object('id', s.id, 'name', s.name) from public.pipeline_stages s where s.id = where_now),
      'by', last_by, 'at', last_at);
  end if;

  if dest.kind = 'open' then
    blockers := array_remove(array[
      case when matter_row.conflicts_status <> 'cleared' or matter_row.conflicts_on_hold then 'conflicts' end,
      case when matter_row.engagement_status <> 'signed' then 'engagement' end
    ], null);
    if cardinality(blockers) > 0 then
      return jsonb_build_object('moved', false, 'reason', 'not_ready', 'blockers', to_jsonb(blockers));
    end if;
    -- Where opening puts it, as place_matter does.
    select s.required into first_work
    from public.pipelines p
    join public.pipeline_stages s on s.pipeline_id = p.id
    where p.workspace_id = matter_row.workspace_id and p.kind = 'work'
      and private.fold(p.practice_area) = private.fold(btrim(matter_row.practice_area))
    order by s.position
    limit 1;
  end if;

  -- In the order the app lists the properties, whatever order the stages keep them in.
  select coalesce(array_agg(r order by array_position(
           array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id'], r)), '{}')
  into needed
  from (select unnest(dest.required) union select unnest(coalesce(first_work, '{}'))) asked (r)
  where case r
    when 'practice_area' then nullif(btrim(matter_row.practice_area), '') is null
    when 'jurisdiction' then nullif(btrim(matter_row.jurisdiction), '') is null
    when 'fee_terms' then matter_row.fee_terms is null
    when 'lead_id' then matter_row.lead_id is null
    when 'originating_id' then matter_row.originating_id is null
    else false
  end;
  if cardinality(needed) > 0 then
    return jsonb_build_object('moved', false, 'reason', 'required', 'missing', to_jsonb(needed));
  end if;

  if is_work then
    update public.matters t set work_stage_id = to_stage where t.id = target;
  else
    update public.matters t set intake_stage_id = to_stage where t.id = target;
  end if;
  return jsonb_build_object('moved', true);
end;
$$;
