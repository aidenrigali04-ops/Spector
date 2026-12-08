-- Team invites (Phase 1, firm setup and access): owners and admins invite people, change their roles, resend or
-- cancel an invite, and remove people. Supabase Auth makes the account and sends the Invite email (the app calls
-- its admin API); the database keeps the rules and the audit trail:
--   1. Who may change the roster. Owners and admins invite (§3), change and remove people at an org firm. Only an owner
--      grants, changes or removes the owner role. Nobody changes their own role. A personal workspace's roster
--      can't be changed through the API. These replace 20261204000000's three roster policies.
--   2. A firm keeps at least one owner: the last owner can't be removed or demoted (a trigger, so the server's own
--      writes keep it too). Deleting a whole firm, or an account, still takes its memberships with it.
--   3. An invite is not a membership. public.member_invites holds it, readable by the firm's owners and admins and
--      written only by the functions below; the firm sees the same row whether or not the email had an account. An
--      invite that made the account (it was unused when invited) becomes a membership at the person's first sign-in
--      (a trigger on auth.users.last_sign_in_at), if it is under 7 days old and whoever sent it may still grant that
--      role. An invite to an account that already existed never joins by itself: the person has to accept it, and
--      the screen for that isn't built yet (docs/OPEN-ITEMS.md). Joining never stops a sign-in.
--   4. Removing someone keeps the firm's records. The foreign keys from clients, matters, tasks and mailboxes to
--      workspace_members refused the delete (or, for mailboxes, deleted the mail with it). Each becomes a check on
--      write (a new or changed value must be a member) plus a foreign key to the account: old values keep naming
--      the former member; if the account itself is deleted, nullable ones are cleared and the rest refuse it.
--   5. Removed people lose what their own id still reached: the audit rows they wrote and their mailbox.
--   6. The app's calls: public.firm_team (people and invites), invite_firm_member, change_member_role,
--      remove_firm_member, cancel_member_invite, note_member_invite_resent. Each runs as its definer, locks the
--      row it changes and checks the caller itself. Every one is executable by anon and authenticated and refuses
--      inside (a call without EXECUTE crashes the Supabase PG17 image; 20261207500000).
--   7. Audit: member.invited, member.invite_resent, member.invite_cancelled and member.joined; role changes and
--      removals stay member.role_changed and member.removed.
--   8. Invite limits share the sign-in attempt table: buckets per firm and per member.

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

-- Nobody adds a membership through the API: people join by taking up an invite (§3), and a firm's creator is made
-- its owner by the database (private.add_workspace_owner).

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


-- ───────────────────────────── 3. invites ─────────────────────────────
-- Supabase's auth.users has last_sign_in_at; the local stand-in (packages/db supabase-shim.sql) didn't. Added only
-- where it is missing, so the hosted table is never altered.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'last_sign_in_at'
  ) then
    alter table auth.users add column last_sign_in_at timestamptz;
  end if;
end;
$$;

create table public.member_invites (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  invited_by uuid references auth.users (id) on delete set null,
  invited_at timestamptz not null default now(),
  -- The account was made for this invite (unused when invited): it joins at first sign-in without asking.
  auto_join boolean not null default false,
  primary key (workspace_id, user_id)
);
create index member_invites_user_idx on public.member_invites (user_id);
create index member_invites_invited_by_idx on public.member_invites (invited_by);

alter table public.member_invites enable row level security;
revoke all on public.member_invites from anon;
revoke insert, update, delete, truncate on public.member_invites from authenticated;

-- Owners and admins see their firm's invites. Nobody writes them but the functions below.
create policy member_invites_select_admin on public.member_invites for select to authenticated
  using ((select private.is_workspace_admin(workspace_id)));

-- Whether the invite to `person` at `ws` may still become a membership: under 7 days old, and its sender still at
-- the firm with the right to grant that role (an owner for owner, an owner or admin otherwise).
create or replace function private.invite_still_good(ws uuid, person uuid)
returns boolean language plpgsql stable set search_path = '' as $$
begin
  -- Security invoker, refusing a member or visitor calling it directly (the sign-in trigger calls it as its definer).
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the server checks invites' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.member_invites i
    join public.workspace_members s on s.workspace_id = i.workspace_id and s.user_id = i.invited_by
    where i.workspace_id = ws and i.user_id = person
      and i.invited_at > now() - interval '7 days'
      and (s.role = 'owner' or (s.role = 'admin' and i.role <> 'owner'))
  );
end;
$$;
revoke all on function private.invite_still_good(uuid, uuid) from public;
grant execute on function private.invite_still_good(uuid, uuid) to anon, authenticated, service_role;

-- A first sign-in takes up the invites that made the account and are still good. Runs inside Supabase's own sign-in
-- update, so it never raises: an invite that can't be taken up stays, without a membership, and the sign-in goes on.
create or replace function private.join_invited_firms()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  inv record;
begin
  for inv in
    select i.workspace_id, i.role from public.member_invites i
    where i.user_id = new.id and i.auto_join and i.invited_at <= new.last_sign_in_at
  loop
    begin
      if private.invite_still_good(inv.workspace_id, new.id) then
        perform set_config('spector.member_event', 'member.joined', true);
        insert into public.workspace_members (workspace_id, user_id, role)
        values (inv.workspace_id, new.id, inv.role)
        on conflict (workspace_id, user_id) do nothing;
        delete from public.member_invites where workspace_id = inv.workspace_id and user_id = new.id;
        perform set_config('spector.member_event', '', true);
      end if;
    exception when others then
      perform set_config('spector.member_event', '', true);
      raise warning 'spector: invite to % not taken up at sign-in: %', inv.workspace_id, sqlerrm;
    end;
  end loop;
  return null;
exception when others then
  raise warning 'spector: invites not taken up at sign-in: %', sqlerrm;
  return null;
end;
$$;
revoke all on function private.join_invited_firms() from public;

create trigger on_auth_user_signed_in
  after update of last_sign_in_at on auth.users
  for each row when (new.last_sign_in_at is not null and new.last_sign_in_at is distinct from old.last_sign_in_at)
  execute function private.join_invited_firms();

-- ───────────────────────────── 4. removal keeps the firm's records ─────────────────────────────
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
  -- The key-share lock makes a removal running at the same moment wait for this write to commit; the removal then
  -- goes ahead and this value names a former member, as older ones do.
  perform 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = person for key share;
  if not found then
    raise exception 'insert or update on table "%" violates foreign key constraint "%"', tg_table_name, tg_argv[1]
      using errcode = 'foreign_key_violation', detail = format('%s is not a member of the firm.', col);
  end if;
  return new;
end;
$$;
revoke all on function private.require_firm_member() from public;

-- Every foreign key to workspace_members that refuses a delete (no action or restrict), and the mailboxes' one that
-- cascades, becomes the check above and a foreign key to the account. Found in the catalog, so it covers each one
-- the earlier migrations made whatever its name. (follows still cascades: a person's follows go with them.)
do $$
declare
  fk record;
  col text;
  nullable boolean;
begin
  for fk in
    select c.conname, c.conrelid, c.conkey
    from pg_catalog.pg_constraint c
    where c.contype = 'f'
      and c.confrelid = 'public.workspace_members'::regclass
      and (c.confdeltype in ('a', 'r') or c.conrelid = 'public.mailboxes'::regclass)
  loop
    select a.attname, not a.attnotnull into col, nullable
    from unnest(fk.conkey) as k(attnum)
    join pg_catalog.pg_attribute a on a.attrelid = fk.conrelid and a.attnum = k.attnum
    where a.attname <> 'workspace_id';
    execute format('alter table %s drop constraint %I', fk.conrelid::regclass, fk.conname);
    execute format(
      'alter table %s add constraint %I foreign key (%I) references auth.users (id) on delete %s',
      fk.conrelid::regclass, left(fk.conname || '_account', 63), col, case when nullable then 'set null' else 'no action' end
    );
    -- An account's deletion looks these up by the column alone.
    execute format('create index if not exists %I on %s (%I)', left(fk.conname || '_account_idx', 63), fk.conrelid::regclass, col);
    -- "zz_" so it runs after every other BEFORE trigger that might fill the column in.
    execute format(
      'create trigger %I before insert or update of %I, workspace_id on %s for each row execute function private.require_firm_member(%L, %L)',
      left('zz_' || fk.conname, 63), col, fk.conrelid::regclass, col, fk.conname
    );
  end loop;
end;
$$;

-- ───────────────────────────── 5. removed people lose what their id reached ─────────────────────────────
-- 20261206100200's read rule, with the actor's own rows only while they are at the firm.
drop policy audit_select on public.audit_events;
create policy audit_select on public.audit_events for select to authenticated
  using (
    case
      when matter_id is not null then (select private.can_read_matter(matter_id))
      when client_id is not null then (select private.can_read_client(client_id))
      else (select private.is_workspace_member(workspace_id))
        and (actor_id = (select auth.uid()) or (select private.is_workspace_admin(workspace_id)))
    end
  );

-- A mailbox is read and filed by its owner while they are at the firm (20261209000100's rules, plus that).
create or replace function private.owns_mailbox(mb uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mailboxes m
    join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = m.owner_id
    where m.id = mb and m.owner_id = (select auth.uid())
  );
$$;

create or replace function private.owns_thread(th uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mail_threads t
    join public.mailboxes m on m.id = t.mailbox_id
    join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = m.owner_id
    where t.id = th and m.owner_id = (select auth.uid())
  );
$$;

drop policy mailboxes_select_own on public.mailboxes;
create policy mailboxes_select_own on public.mailboxes for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));

-- ───────────────────────────── 7. audit ─────────────────────────────
-- 20261209000100's membership trigger, plus the person taking up an invite (spector.member_event, set by
-- private.join_invited_firms for one statement): logged as theirs.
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

  if tg_op = 'INSERT' and named = 'member.joined' then
    perform private.audit(ws, 'member.joined', format('%s joined as %s', member_name, new.role),
      'member', member::text, jsonb_build_object('role', new.role), member);
  elsif tg_op = 'INSERT' then
    perform private.audit(ws, 'member.added', format('Added %s as %s', member_name, new.role),
      'member', member::text, jsonb_build_object('role', new.role));
  elsif tg_op = 'UPDATE' then
    perform private.audit(ws, 'member.role_changed',
      format('Changed %s from %s to %s', member_name, old.role, new.role),
      'member', member::text, jsonb_build_object('from', old.role, 'to', new.role));
  else
    perform private.audit(ws, 'member.removed', format('Removed %s', member_name),
      'member', member::text, jsonb_build_object('role', old.role));
  end if;
  return null;
end;
$$;

-- ───────────────────────────── 6. the app's calls ─────────────────────────────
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

-- The copy the app matches (packages/db repo/team.ts).
create or replace function private.team_refuse(reason text)
returns void language plpgsql volatile set search_path = '' as $$
begin
  raise exception '%', reason using errcode = 'insufficient_privilege';
end;
$$;
revoke all on function private.team_refuse(text) from public;
grant execute on function private.team_refuse(text) to anon, authenticated, service_role;

-- One change at a time to a person's place in any firm: an invite, a cancelled invite's account deletion. Security
-- invoker, and refuses a member or visitor calling it directly (the functions here call it as their definer, the
-- server as itself: postgres or service_role).
create or replace function private.lock_account(person uuid)
returns void language plpgsql volatile set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the server locks accounts' using errcode = 'insufficient_privilege';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('account/' || person::text, 0));
end;
$$;
revoke all on function private.lock_account(uuid) from public;
grant execute on function private.lock_account(uuid) to anon, authenticated, service_role;

-- The firm's people, and for its owners and admins also the people invited. An invite shows only the email typed
-- for it: nothing about an account the person may already have.
create or replace function public.firm_team(ws uuid)
returns table (user_id uuid, role public.member_role, name text, email text, title text, invited boolean, added_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.team_caller();
  if not private.is_workspace_member(ws) or not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org') then
    return;
  end if;
  return query
    select x.user_id, x.role, x.name, x.email, x.title, x.invited, x.added_at
    from (
      select m.user_id, m.role, coalesce(nullif(p.display_name, ''), p.email, '') as name, coalesce(p.email, '') as email,
             p.title, false as invited, m.created_at as added_at
      from public.workspace_members m left join public.profiles p on p.id = m.user_id
      where m.workspace_id = ws
      union all
      select i.user_id, i.role, '', coalesce(u.email, ''), null, true, i.invited_at
      from public.member_invites i join auth.users u on u.id = i.user_id
      where i.workspace_id = ws and private.is_workspace_admin(ws)
    ) x
    order by x.added_at, x.user_id;
end;
$$;
revoke all on function public.firm_team(uuid) from public;
grant execute on function public.firm_team(uuid) to anon, authenticated, service_role;

-- Invites `person` (an account: just made by Supabase Auth's invite, or one that already existed) as `new_role`.
create or replace function public.invite_firm_member(ws uuid, person uuid, new_role public.member_role)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  person_email text;
begin
  if not private.can_manage_member(ws, new_role) then
    perform private.team_refuse('Only owners and admins can invite people, and only an owner can invite an owner.');
  end if;
  perform private.lock_account(person);
  if exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = person)
    or exists (select 1 from public.member_invites i where i.workspace_id = ws and i.user_id = person) then
    raise exception 'They are already in the firm.' using errcode = 'unique_violation';
  end if;
  insert into public.member_invites (workspace_id, user_id, role, invited_by, auto_join)
  values (ws, person, new_role, me, private.unused_account(person));
  select u.email into person_email from auth.users u where u.id = person;
  -- Written here, not through private.audit, which refuses calls from a member's session outside a trigger
  -- (20261209000100). The audit triggers fill in the actor's name and the time.
  insert into public.audit_events (workspace_id, actor_id, action, summary, target_type, target_id, detail)
  values (ws, (select auth.uid()), 'member.invited', left(format('Invited %s as %s', coalesce(person_email, 'someone'), new_role), 500), 'member', person::text, jsonb_build_object('role', new_role));
end;
$$;
revoke all on function public.invite_firm_member(uuid, uuid, public.member_role) from public;
grant execute on function public.invite_firm_member(uuid, uuid, public.member_role) to anon, authenticated, service_role;

-- Changes a member's role. The row is locked and its role read in the same step, so a change made meanwhile (an
-- owner promoting them) is the one checked.
create or replace function public.change_member_role(ws uuid, person uuid, new_role public.member_role)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  held public.member_role;
begin
  if person = me then
    perform private.team_refuse('You can''t change your own role.');
  end if;
  if not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  select m.role into held from public.workspace_members m where m.workspace_id = ws and m.user_id = person for update;
  if held is null then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  if not (private.can_manage_member(ws, held) and private.can_manage_member(ws, new_role)) then
    perform private.team_refuse('Only owners and admins can change roles, and only an owner can change an owner.');
  end if;
  if new_role = held then
    return;
  end if;
  update public.workspace_members set role = new_role where workspace_id = ws and user_id = person;
end;
$$;
revoke all on function public.change_member_role(uuid, uuid, public.member_role) from public;
grant execute on function public.change_member_role(uuid, uuid, public.member_role) to anon, authenticated, service_role;

-- Removes someone who has joined (locked and checked as above). What they did stays, under their name.
create or replace function public.remove_firm_member(ws uuid, person uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  held public.member_role;
begin
  if person = me then
    perform private.team_refuse('You can''t remove yourself.');
  end if;
  if not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  select m.role into held from public.workspace_members m where m.workspace_id = ws and m.user_id = person for update;
  if held is null then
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

-- The invite `person` holds at `ws`, locked, after checking the caller may manage it; refuses otherwise.
create or replace function private.managed_invite(ws uuid, person uuid, verb text)
returns public.member_role language plpgsql volatile security definer set search_path = '' as $$
declare
  held public.member_role;
begin
  perform private.team_caller();
  if not private.is_workspace_member(ws) then
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  select i.role into held from public.member_invites i where i.workspace_id = ws and i.user_id = person for update;
  if held is null then
    if exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = person) then
      perform private.team_refuse('They have already joined.');
    end if;
    perform private.team_refuse('They aren''t in the firm.');
  end if;
  if not private.can_manage_member(ws, held) then
    perform private.team_refuse(format('Only owners and admins can %s invites, and only an owner can %s an owner''s.', verb, verb));
  end if;
  return held;
end;
$$;
revoke all on function private.managed_invite(uuid, uuid, text) from public;
grant execute on function private.managed_invite(uuid, uuid, text) to anon, authenticated, service_role;

-- Cancels an invite. True when the account may be deleted as well: it has never signed in and is in no firm and
-- invited to none. The app deletes it through Supabase Auth only after checking again under the account's lock
-- (packages/db deleteUnusedAccount).
create or replace function public.cancel_member_invite(ws uuid, person uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  held public.member_role := private.managed_invite(ws, person, 'cancel');
  person_email text;
begin
  delete from public.member_invites where workspace_id = ws and user_id = person;
  select u.email into person_email from auth.users u where u.id = person;
  -- Written here, not through private.audit, which refuses calls from a member's session outside a trigger
  -- (20261209000100). The audit triggers fill in the actor's name and the time.
  insert into public.audit_events (workspace_id, actor_id, action, summary, target_type, target_id, detail)
  values (ws, (select auth.uid()), 'member.invite_cancelled', left(format('Cancelled the invite for %s', coalesce(person_email, 'someone')), 500), 'member', person::text, jsonb_build_object('role', held));
  return private.unused_account(person);
end;
$$;

-- Never signed in, in no org firm and invited to none: an account made for an invite and nothing else. Security
-- invoker, and refuses a member or visitor calling it directly (cancel_member_invite calls it as its definer, the
-- server as itself).
create or replace function private.unused_account(person uuid)
returns boolean language plpgsql stable set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the server reads sign-in times' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((select u.last_sign_in_at is null from auth.users u where u.id = person), false)
    and not exists (
      select 1 from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
      where m.user_id = person
    )
    and not exists (select 1 from public.member_invites i where i.user_id = person);
end;
$$;
revoke all on function private.unused_account(uuid) from public;
grant execute on function private.unused_account(uuid) to anon, authenticated, service_role;
revoke all on function public.cancel_member_invite(uuid, uuid) from public;
grant execute on function public.cancel_member_invite(uuid, uuid) to anon, authenticated, service_role;

-- Renews an invite (the app has asked Supabase Auth to send it again, which it does for an account made by an
-- invite): it counts from now, as from the caller. Only for someone still invited.
create or replace function public.note_member_invite_resent(ws uuid, person uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  held public.member_role := private.managed_invite(ws, person, 'resend');
  person_email text;
begin
  update public.member_invites set invited_at = now(), invited_by = me where workspace_id = ws and user_id = person;
  select u.email into person_email from auth.users u where u.id = person;
  -- Written here, not through private.audit, which refuses calls from a member's session outside a trigger
  -- (20261209000100). The audit triggers fill in the actor's name and the time.
  insert into public.audit_events (workspace_id, actor_id, action, summary, target_type, target_id, detail)
  values (ws, (select auth.uid()), 'member.invite_resent', left(format('Renewed the invite for %s', coalesce(person_email, 'someone')), 500), 'member', person::text, jsonb_build_object('role', held));
end;
$$;
revoke all on function public.note_member_invite_resent(uuid, uuid) from public;
grant execute on function public.note_member_invite_resent(uuid, uuid) to anon, authenticated, service_role;

-- ───────────────────────────── 8. invite limits ─────────────────────────────
-- Still only hashed buckets; "firm" and "member" key a limit to a firm or to one person in it.
alter table public.auth_attempt_counts drop constraint auth_attempt_counts_bucket_check;
alter table public.auth_attempt_counts
  add constraint auth_attempt_counts_bucket_check check (bucket ~ '^[a-z_]{1,24}:(ip|email|email_ip|firm|member):[0-9a-f]{64}$');
