-- Team invites (Phase 1, firm setup and access): owners and admins invite people, change their roles, resend or
-- cancel an invite, and remove people. Supabase Auth makes the account and sends the Invite email (the app calls
-- its admin API); the database keeps the rules and the audit trail:
--   1. Who may change the roster. Owners and admins add, change and remove people at an org firm. Only an owner
--      grants, changes or removes the owner role. Nobody changes their own role. A personal workspace's roster
--      can't be changed through the API. These replace 20261204000000's three roster policies.
--   2. A firm keeps at least one owner: the last owner can't be removed or demoted (a trigger, so the server's own
--      writes keep it too). Deleting a whole firm, or an account, still takes its memberships with it.
--   3. Removing someone is never blocked by what they did. The shell merge's foreign keys from clients, matters and
--      tasks to workspace_members (responsible, originating, lead, assignee) refused the delete. They become a check
--      on write: a new or changed value must be a member, and an old value stays, naming the former member.
--   4. The app's calls: public.firm_team (the roster with each person's status) and public.add_firm_member,
--      change_member_role, remove_firm_member, cancel_member_invite, note_member_invite_resent. Each runs as its
--      definer and checks the caller itself. Every one is executable by anon and authenticated and refuses inside
--      (a call without EXECUTE crashes the Supabase PG17 image; 20261207500000).
--   5. Audit: invites, resends and cancelled invites are their own events (member.invited, member.invite_resent,
--      member.invite_cancelled); role changes and removals stay member.role_changed and member.removed.
--   6. Invite limits share the sign-in attempt table: buckets per firm and per member.

-- ───────────────────────────── 1. who may change the roster ─────────────────────────────
create or replace function private.is_workspace_owner(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;
revoke all on function private.is_workspace_owner(uuid) from public;
grant execute on function private.is_workspace_owner(uuid) to anon, authenticated, service_role;

-- Whether the caller may manage a membership that has (or would have) `target_role` at an org firm.
create or replace function private.can_manage_member(ws uuid, target_role public.member_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org')
    and private.is_workspace_admin(ws)
    and (target_role <> 'owner' or private.is_workspace_owner(ws));
$$;
revoke all on function private.can_manage_member(uuid, public.member_role) from public;
grant execute on function private.can_manage_member(uuid, public.member_role) to anon, authenticated, service_role;

drop policy if exists members_insert_admin on public.workspace_members;
drop policy if exists members_update_admin on public.workspace_members;
drop policy if exists members_delete_admin_or_self on public.workspace_members;

create policy members_insert_admin on public.workspace_members for insert to authenticated
  with check ((select private.can_manage_member(workspace_id, role)));

-- The old row decides who may touch it; the new row, what it may become. Never your own.
create policy members_update_admin on public.workspace_members for update to authenticated
  using (user_id <> (select auth.uid()) and (select private.can_manage_member(workspace_id, role)))
  with check (user_id <> (select auth.uid()) and (select private.can_manage_member(workspace_id, role)));

-- An admin removes others (an owner only by an owner); anyone may leave an org firm (the last owner can't: §2).
create policy members_delete_admin_or_self on public.workspace_members for delete to authenticated
  using (
    (select private.can_manage_member(workspace_id, role))
    or (
      user_id = (select auth.uid())
      and exists (select 1 from public.workspaces w where w.id = workspace_id and w.kind = 'org')
    )
  );

-- ───────────────────────────── 2. the last owner ─────────────────────────────
-- The constant the app matches (packages/db LAST_OWNER_COPY).
create or replace function private.keep_an_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A cascade (a firm or an account deleted) runs inside the foreign key's own trigger: let it through.
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if old.role <> 'owner' or (tg_op = 'UPDATE' and new.role = 'owner') then
    return coalesce(new, old);
  end if;
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id and w.kind = 'org') then
    return coalesce(new, old);
  end if;
  -- One owner change at a time per firm, so two owners can't demote each other at once.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('firm-owners/' || old.workspace_id::text, 0));
  if not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = old.workspace_id and m.role = 'owner' and m.user_id <> old.user_id
  ) then
    raise exception 'A firm needs at least one owner.' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.keep_an_owner() from public;

create trigger workspace_members_keep_an_owner
  before update of role or delete on public.workspace_members
  for each row execute function private.keep_an_owner();

-- ───────────────────────────── 3. removal is never blocked ─────────────────────────────
-- tg_argv[0]: the column naming a member; tg_argv[1]: the constraint this replaces (named in the error, which reads
-- as the foreign key's did: SQLSTATE 23503).
create or replace function private.require_firm_member()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  col text := tg_argv[0];
  person uuid := (to_jsonb(new) ->> col)::uuid;
  ws uuid := (to_jsonb(new) ->> 'workspace_id')::uuid;
begin
  if person is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
    and person is not distinct from (to_jsonb(old) ->> col)::uuid
    and ws is not distinct from (to_jsonb(old) ->> 'workspace_id')::uuid then
    return new;
  end if;
  -- Held until commit, as a foreign key would, so the member can't be removed under this write.
  perform 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = person for key share;
  if not found then
    raise exception 'insert or update on table "%" violates foreign key constraint "%"', tg_table_name, tg_argv[1]
      using errcode = 'foreign_key_violation', detail = format('%s is not a member of the firm.', col);
  end if;
  return new;
end;
$$;
revoke all on function private.require_firm_member() from public;

-- Every foreign key to workspace_members that refuses a delete (no action or restrict) becomes the check above.
-- Found in the catalog, so it covers each one the earlier migrations made whatever its name.
do $$
declare
  fk record;
  col text;
begin
  for fk in
    select c.conname, c.conrelid, c.conkey
    from pg_catalog.pg_constraint c
    where c.contype = 'f'
      and c.confrelid = 'public.workspace_members'::regclass
      and c.confdeltype in ('a', 'r')
  loop
    select a.attname into col
    from unnest(fk.conkey) as k(attnum)
    join pg_catalog.pg_attribute a on a.attrelid = fk.conrelid and a.attnum = k.attnum
    where a.attname <> 'workspace_id';
    execute format('alter table %s drop constraint %I', fk.conrelid::regclass, fk.conname);
    -- "zz_" so it runs after every other BEFORE trigger that might fill the column in.
    execute format(
      'create trigger %I before insert or update of %I, workspace_id on %s for each row execute function private.require_firm_member(%L, %L)',
      left('zz_' || fk.conname, 63), col, fk.conrelid::regclass, col, fk.conname
    );
  end loop;
end;
$$;

-- ───────────────────────────── 5. audit ─────────────────────────────
-- 20261209000100's membership trigger, with the event the app names for this change (spector.member_event, set
-- by the functions below for one statement): an invite instead of an add, a cancelled invite instead of a removal.
create or replace function private.audit_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := coalesce(new.workspace_id, old.workspace_id);
  member uuid := coalesce(new.user_id, old.user_id);
  member_name text;
  named text := nullif(current_setting('spector.member_event', true), '');
begin
  if not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org') then
    return null;
  end if;
  select coalesce(nullif(p.display_name, ''), p.email) into member_name from public.profiles p where p.id = member;
  member_name := coalesce(member_name, 'a former member');

  if tg_op = 'INSERT' and named = 'member.invited' then
    perform private.audit(ws, 'member.invited', format('Invited %s as %s', member_name, new.role),
      'member', member::text, jsonb_build_object('role', new.role));
  elsif tg_op = 'INSERT' then
    perform private.audit(ws, 'member.added', format('Added %s as %s', member_name, new.role),
      'member', member::text, jsonb_build_object('role', new.role));
  elsif tg_op = 'UPDATE' then
    perform private.audit(ws, 'member.role_changed',
      format('Changed %s from %s to %s', member_name, old.role, new.role),
      'member', member::text, jsonb_build_object('from', old.role, 'to', new.role));
  elsif named = 'member.invite_cancelled' then
    perform private.audit(ws, 'member.invite_cancelled', format('Cancelled the invite for %s', member_name),
      'member', member::text, jsonb_build_object('role', old.role));
  else
    perform private.audit(ws, 'member.removed', format('Removed %s', member_name),
      'member', member::text, jsonb_build_object('role', old.role));
  end if;
  return null;
end;
$$;

-- ───────────────────────────── 4. the app's calls ─────────────────────────────
-- Whether an account has never signed in. Read from the row as JSON: the local stand-in for auth.users has no
-- last_sign_in_at, and there everyone counts as signed in. Security invoker: it answers only for callers that may
-- read auth.users (the functions below, as their definer); a member calling it is refused by auth.users itself.
create or replace function private.never_signed_in(person uuid)
returns boolean language sql stable set search_path = '' as $$
  select coalesce((
    select case when j ? 'last_sign_in_at' then (j ->> 'last_sign_in_at') is null else false end
    from auth.users u cross join lateral (select to_jsonb(u) as j) x
    where u.id = person
  ), false);
$$;
revoke all on function private.never_signed_in(uuid) from public;
grant execute on function private.never_signed_in(uuid) to anon, authenticated, service_role;

-- The caller, refused unless signed in.
create or replace function private.team_caller()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  return me;
end;
$$;
revoke all on function private.team_caller() from public;
grant execute on function private.team_caller() to anon, authenticated, service_role;

-- The firm's people with their status, for anyone at the firm (empty for anyone else). `invited`: they have not
-- signed in yet.
create or replace function public.firm_team(ws uuid)
returns table (user_id uuid, role public.member_role, name text, email text, title text, invited boolean, added_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.team_caller();
  if not private.is_workspace_member(ws) or not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org') then
    return;
  end if;
  return query
    select m.user_id, m.role, coalesce(nullif(p.display_name, ''), p.email, ''), coalesce(p.email, ''), p.title,
           private.never_signed_in(m.user_id), m.created_at
    from public.workspace_members m left join public.profiles p on p.id = m.user_id
    where m.workspace_id = ws
    order by m.created_at, m.user_id;
end;
$$;
revoke all on function public.firm_team(uuid) from public;
grant execute on function public.firm_team(uuid) to anon, authenticated, service_role;

-- The copy the app matches (packages/db repo/team.ts).
create or replace function private.team_refuse(reason text)
returns void language plpgsql volatile set search_path = '' as $$
begin
  raise exception '%', reason using errcode = 'insufficient_privilege';
end;
$$;
revoke all on function private.team_refuse(text) from public;
grant execute on function private.team_refuse(text) to anon, authenticated, service_role;

-- The membership `person` holds at `ws`, or null.
create or replace function private.member_role_at(ws uuid, person uuid)
returns public.member_role language sql stable security definer set search_path = '' as $$
  select m.role from public.workspace_members m where m.workspace_id = ws and m.user_id = person;
$$;
revoke all on function private.member_role_at(uuid, uuid) from public;
grant execute on function private.member_role_at(uuid, uuid) to anon, authenticated, service_role;

-- Adds `person` (an existing account) to the firm; `invited` marks one Supabase Auth has just invited.
create or replace function public.add_firm_member(ws uuid, person uuid, new_role public.member_role, invited boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.team_caller();
  if not private.can_manage_member(ws, new_role) then
    perform private.team_refuse('Only owners and admins can add people, and only an owner can add an owner.');
  end if;
  if private.member_role_at(ws, person) is not null then
    raise exception 'They are already in the firm.' using errcode = 'unique_violation';
  end if;
  perform set_config('spector.member_event', case when invited then 'member.invited' else 'member.added' end, true);
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, person, new_role);
  perform set_config('spector.member_event', '', true);
end;
$$;
revoke all on function public.add_firm_member(uuid, uuid, public.member_role, boolean) from public;
grant execute on function public.add_firm_member(uuid, uuid, public.member_role, boolean) to anon, authenticated, service_role;

create or replace function public.change_member_role(ws uuid, person uuid, new_role public.member_role)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  current_role_held public.member_role := private.member_role_at(ws, person);
begin
  if person = me then
    perform private.team_refuse('You can''t change your own role.');
  end if;
  if current_role_held is null or not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  if not (private.can_manage_member(ws, current_role_held) and private.can_manage_member(ws, new_role)) then
    perform private.team_refuse('Only owners and admins can change roles, and only an owner can change an owner.');
  end if;
  if new_role = current_role_held then
    return;
  end if;
  update public.workspace_members set role = new_role where workspace_id = ws and user_id = person;
end;
$$;
revoke all on function public.change_member_role(uuid, uuid, public.member_role) from public;
grant execute on function public.change_member_role(uuid, uuid, public.member_role) to anon, authenticated, service_role;

-- Removes someone who has joined. What they did stays, under their name.
create or replace function public.remove_firm_member(ws uuid, person uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  held public.member_role := private.member_role_at(ws, person);
begin
  if person = me then
    perform private.team_refuse('You can''t remove yourself.');
  end if;
  if held is null or not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  if not private.can_manage_member(ws, held) then
    perform private.team_refuse('Only owners and admins can remove people, and only an owner can remove an owner.');
  end if;
  delete from public.workspace_members where workspace_id = ws and user_id = person;
end;
$$;
revoke all on function public.remove_firm_member(uuid, uuid) from public;
grant execute on function public.remove_firm_member(uuid, uuid) to anon, authenticated, service_role;

-- Cancels an invite nobody has taken up: the membership goes. True when the account may be deleted as well (it
-- has never signed in and belongs to no other firm); the app then deletes it through Supabase Auth.
create or replace function public.cancel_member_invite(ws uuid, person uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  held public.member_role;
begin
  perform private.team_caller();
  held := private.member_role_at(ws, person);
  if held is null or not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  if not private.can_manage_member(ws, held) then
    perform private.team_refuse('Only owners and admins can cancel invites, and only an owner can cancel an owner''s.');
  end if;
  if not private.never_signed_in(person) then
    perform private.team_refuse('They have already joined. Remove them instead.');
  end if;
  perform set_config('spector.member_event', 'member.invite_cancelled', true);
  delete from public.workspace_members where workspace_id = ws and user_id = person;
  perform set_config('spector.member_event', '', true);
  return not exists (
    select 1 from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
    where m.user_id = person
  );
end;
$$;
revoke all on function public.cancel_member_invite(uuid, uuid) from public;
grant execute on function public.cancel_member_invite(uuid, uuid) to anon, authenticated, service_role;

-- Logs an invite sent again (Supabase Auth sends it). Only for someone still invited.
create or replace function public.note_member_invite_resent(ws uuid, person uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  held public.member_role;
  person_name text;
begin
  perform private.team_caller();
  held := private.member_role_at(ws, person);
  if held is null or not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  if not private.can_manage_member(ws, held) then
    perform private.team_refuse('Only owners and admins can resend invites, and only an owner can resend an owner''s.');
  end if;
  if not private.never_signed_in(person) then
    perform private.team_refuse('They have already joined.');
  end if;
  select coalesce(nullif(p.display_name, ''), p.email, 'someone') into person_name from public.profiles p where p.id = person;
  perform private.audit(ws, 'member.invite_resent', format('Sent the invite to %s again', coalesce(person_name, 'someone')),
    'member', person::text, jsonb_build_object('role', held));
end;
$$;
revoke all on function public.note_member_invite_resent(uuid, uuid) from public;
grant execute on function public.note_member_invite_resent(uuid, uuid) to anon, authenticated, service_role;

-- ───────────────────────────── 6. invite limits ─────────────────────────────
-- Still only hashed buckets; "firm" and "member" key a limit to a firm or to one person in it.
alter table public.auth_attempt_counts drop constraint auth_attempt_counts_bucket_check;
alter table public.auth_attempt_counts
  add constraint auth_attempt_counts_bucket_check check (bucket ~ '^[a-z_]{1,24}:(ip|email|email_ip|firm|member):[0-9a-f]{64}$');
