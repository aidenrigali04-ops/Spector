-- Firm, team: whoever is invited to a firm joins or declines it, and a person is in one firm at a time.
--
-- 1. What belongs to a person at a firm (their settings, channels, follows and notices) hangs off public.member_anchors
--    instead of the membership itself. An anchor starts and ends with its membership, except while that is set aside.
-- 2. A workspace somebody has to themselves is set aside when they join a firm: its membership goes to
--    public.memberships_aside, so every rule that asks who's a member says no, and nothing else in it changes. It comes
--    back by itself when they're in no firm any more. Neither move is somebody leaving or joining: no log line says so,
--    their public page stays up, and what they were given there stays theirs.
-- 3. Nobody joins a second firm. Whoever is in two already stays in both.
-- 4. What has to be finished first, before a workspace can be set aside (private.open_work).
-- 5. The invitation, for the person invited: public.my_invitations and public.answer_invitation. Whoever sent it gets a
--    notice of the answer, and the firm's log keeps it. public.firm_team says which invitations have ended.
-- 6. While a workspace is set aside, the links that work without signing in open nothing (intake forms, booking, the
--    portal, signing and paying), and its public page takes no requests. public.paused_firm names the firm, for the page
--    to say so. The link to a copy of a signed agreement (agreement_copy) still opens.
-- 7. A private event moved to a day still to come drops the guests asked before they last joined the firm, as joining
--    does for the events still to come then (20261229000105).

-- Every table this changes, at once and before anything else: one after another, they'd deadlock with people working.
do $$
declare
  usual text := current_setting('lock_timeout');
  busy text;
begin
  select string_agg(distinct format('%s', c.conrelid::regclass), ', ') into busy
  from pg_catalog.pg_constraint c where c.contype = 'f' and c.confrelid = 'public.workspace_members'::regclass;
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      execute format('lock table public.workspace_members, public.events, %s in access exclusive mode', busy);
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. what belongs to a person at a firm ─────────────────────────────
create table public.member_anchors (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (workspace_id, user_id)
);
create index member_anchors_user_idx on public.member_anchors (user_id);
alter table public.member_anchors enable row level security;
revoke all on public.member_anchors from anon, authenticated;
comment on table public.member_anchors is
  'One row for each membership, kept while it is set aside. A table that goes when somebody leaves a firm references this, never workspace_members.';

-- The memberships of workspaces set aside, to put back as they were.
create table public.memberships_aside (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  joined_at timestamptz not null,
  -- The firm they joined. Empty once that firm is gone.
  for_firm uuid references public.workspaces (id) on delete set null,
  set_aside_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index memberships_aside_user_idx on public.memberships_aside (user_id);
create index memberships_aside_for_firm_idx on public.memberships_aside (for_firm) where for_firm is not null;
alter table public.memberships_aside enable row level security;
revoke all on public.memberships_aside from anon, authenticated;
grant select on public.memberships_aside to authenticated;
create policy memberships_aside_select_own on public.memberships_aside for select to authenticated
  using (user_id = (select auth.uid()));

insert into public.member_anchors (workspace_id, user_id) select m.workspace_id, m.user_id from public.workspace_members m;

-- Every foreign key to a membership, found in the catalog, so it covers each one whatever its name.
do $$
declare
  fk record;
begin
  for fk in
    select c.conname, c.conrelid::regclass as child, pg_catalog.pg_get_constraintdef(c.oid) as def
    from pg_catalog.pg_constraint c where c.contype = 'f' and c.confrelid = 'public.workspace_members'::regclass
  loop
    if fk.def !~ 'REFERENCES (public\.)?workspace_members\(workspace_id, user_id\) ON DELETE CASCADE$' then
      raise exception '% on % is not one this moves: %', fk.conname, fk.child, fk.def;
    end if;
    execute format('alter table %s drop constraint %I', fk.child, fk.conname);
    execute format('alter table %s add constraint %I %s', fk.child, fk.conname,
                   regexp_replace(fk.def, 'REFERENCES (public\.)?workspace_members', 'REFERENCES public.member_anchors'));
  end loop;
end;
$$;

-- ───────────────────────────── 2. setting a workspace aside ─────────────────────────────
-- Whether a membership is on its way out or back: outside answer_invitation and bring_back, nobody has both rows, so a
-- membership that comes or goes while its row stands here is a move.
create or replace function private.membership_moving(ws uuid, person uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships_aside a where a.workspace_id = ws and a.user_id = person);
$$;
revoke all on function private.membership_moving(uuid, uuid) from public;
grant execute on function private.membership_moving(uuid, uuid) to anon, authenticated, service_role;

create or replace function private.workspace_aside(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships_aside a where a.workspace_id = ws);
$$;
revoke all on function private.workspace_aside(uuid) from public, anon;
grant execute on function private.workspace_aside(uuid) to authenticated, service_role;

-- What happens as somebody joins or leaves doesn't happen as a workspace is set aside or comes back.
drop trigger workspace_members_keep_an_owner on public.workspace_members;
create trigger workspace_members_keep_an_owner before update of role or delete on public.workspace_members
  for each row when (not private.membership_moving(old.workspace_id, old.user_id)) execute function private.keep_an_owner();
drop trigger member_profiles_withdraw_on_leave on public.workspace_members;
create trigger member_profiles_withdraw_on_leave after delete on public.workspace_members
  for each row when (not private.membership_moving(old.workspace_id, old.user_id)) execute function private.withdraw_profiles_on_leave();
drop trigger workspace_members_tell_requests on public.workspace_members;
create trigger workspace_members_tell_requests after delete on public.workspace_members
  for each row when (not private.membership_moving(old.workspace_id, old.user_id)) execute function private.tell_requests_again();
drop trigger workspace_members_join_firm_channel on public.workspace_members;
create trigger workspace_members_join_firm_channel after insert on public.workspace_members
  for each row when (not private.membership_moving(new.workspace_id, new.user_id)) execute function private.join_firm_channel();
drop trigger workspace_members_clear_old_places on public.workspace_members;
create trigger workspace_members_clear_old_places after insert on public.workspace_members
  for each row when (not private.membership_moving(new.workspace_id, new.user_id)) execute function private.clear_old_places();

-- As before (20261210000000), but for a move.
create or replace function private.audit_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := coalesce(new.workspace_id, old.workspace_id);
  member uuid := coalesce(new.user_id, old.user_id);
  member_name text;
  named text := nullif(current_setting('spector.member_event', true), '');
begin
  if not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org') or private.membership_moving(ws, member) then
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

-- Somebody has left. Named to run before the others: what goes with a membership went before them until now, and
-- private.tell_requests_again reads the notices that are left.
create or replace function private.drop_member_anchor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.member_anchors a where a.workspace_id = old.workspace_id and a.user_id = old.user_id;
  return null;
end;
$$;
revoke all on function private.drop_member_anchor() from public, anon, authenticated;
create trigger a_workspace_members_drop_anchor after delete on public.workspace_members
  for each row when (not private.membership_moving(old.workspace_id, old.user_id)) execute function private.drop_member_anchor();

-- In no firm any more, they get back what was set aside, as it was. An account being deleted gets nothing back.
create or replace function private.bring_back()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a public.memberships_aside;
begin
  if not exists (select 1 from auth.users u where u.id = old.user_id)
    or exists (select 1 from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org' where m.user_id = old.user_id)
  then
    return null;
  end if;
  for a in select * from public.memberships_aside x where x.user_id = old.user_id order by x.joined_at, x.workspace_id for update loop
    insert into public.workspace_members (workspace_id, user_id, role, created_at) values (a.workspace_id, a.user_id, a.role, a.joined_at);
    delete from public.memberships_aside x where x.workspace_id = a.workspace_id and x.user_id = a.user_id;
    -- Not in the name of whoever took them off the firm: nobody there knows of this workspace.
    insert into public.audit_events (workspace_id, actor_id, actor_label, action, summary)
    values (a.workspace_id, a.user_id, 'Spector', 'workspace.brought_back', 'Brought the workspace back: its owner is in no other firm');
  end loop;
  return null;
end;
$$;
revoke all on function private.bring_back() from public, anon, authenticated;
create trigger workspace_members_bring_back after delete on public.workspace_members
  for each row when (not private.membership_moving(old.workspace_id, old.user_id)) execute function private.bring_back();

-- ───────────────────────────── 3. one firm at a time ─────────────────────────────
create or replace function private.start_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.membership_moving(new.workspace_id, new.user_id)
    and exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.kind = 'org')
  then
    -- Waits for whoever is setting this workspace aside, and for another answer of the same person's.
    perform 1 from public.workspaces w where w.id = new.workspace_id for key share;
    if private.workspace_aside(new.workspace_id) then
      raise exception 'This workspace is set aside.' using errcode = 'check_violation';
    end if;
    perform private.lock_account(new.user_id);
    if exists (select 1 from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
               where m.user_id = new.user_id and m.workspace_id <> new.workspace_id)
      and not exists (select 1 from public.workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.user_id)
    then
      raise exception 'They are in another firm.' using errcode = 'check_violation';
    end if;
  end if;
  insert into public.member_anchors (workspace_id, user_id) values (new.workspace_id, new.user_id) on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.start_membership() from public, anon, authenticated;
create trigger workspace_members_start before insert on public.workspace_members
  for each row execute function private.start_membership();

-- ───────────────────────────── 4. what has to be finished first ─────────────────────────────
-- How many of each are still open, leaving out the ones there are none of: {"matters": 3, "invoices": 1}. Money a client
-- has in trust is asked about as a matter closes (Spector keeps no trust balance), so an open matter stands for it.
create or replace function private.open_work(firms uuid[])
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database counts a workspace''s work' using errcode = 'insufficient_privilege';
  end if;
  return (
    select coalesce(jsonb_object_agg(x.kind, x.n) filter (where x.n > 0), '{}'::jsonb)
    from (
      select 'matters' as kind, count(*) as n from public.matters m
      where m.workspace_id = any (firms) and m.deleted_at is null and m.status <> 'closed'
      union all
      -- A deadline, a day in court or a consultation, or anything else on a client or matter. A series counts once.
      select 'dates', count(distinct coalesce(e.series_id, e.id)) from public.events e
      where e.workspace_id = any (firms) and e.deleted_at is null and e.kind <> 'out_of_office' and e.done_at is null
        and (e.kind <> 'meeting' or e.client_id is not null or e.matter_id is not null)
        and (e.series_id is null or not exists (select 1 from public.events s where s.id = e.series_id and s.deleted_at is not null))
        and case when e.recurrence is not null then e.repeats_until is null or e.repeats_until >= current_date
                 else coalesce(e.ends_at, (e.end_date + 1)::timestamptz) > now() end
      union all
      select 'agreements', count(*) from public.agreements a
      where a.workspace_id = any (firms) and a.deleted_at is null and a.status in ('sent', 'viewed') and (a.expires_at is null or a.expires_at > now())
      union all
      select 'invoices', count(*) from public.invoices i
      where i.workspace_id = any (firms) and i.status = 'open' and i.amount_due_cents > 0
      union all
      select 'retainers', count(*) from public.retainer_requests r where r.workspace_id = any (firms) and r.status = 'open'
      union all
      select 'credits', count(*) from public.client_credits c where c.workspace_id = any (firms) and c.left_cents > 0
      union all
      -- A bank still deciding can take the money back, and there's a day to answer by.
      select 'disputes', count(*) from public.payment_disputes d where d.workspace_id = any (firms) and d.status in ('needs_response', 'under_review')
    ) x);
end;
$$;
revoke all on function private.open_work(uuid[]) from public, anon, authenticated;
grant execute on function private.open_work(uuid[]) to service_role;

-- ───────────────────────────── 5. the invitation ─────────────────────────────
-- The notices, beside whatever other kinds the checks hold by now (as 20261228001578). `detail` is who answered: the name
-- of somebody who joined, and only the email that was typed for somebody who declined.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_detail_kind', 'notifications_record_needed')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname,
                   replace(c.def, 'ARRAY[', 'ARRAY[''invite_joined''::text, ''invite_declined''::text, '));
  end loop;
end $$;
alter table public.notifications add constraint notifications_invite_says check (
  case when kind in ('invite_joined', 'invite_declined') then object is null and detail is not null else true end is true);

-- The firm the caller is in now, for the page to say what joining another would do: null in none, "own" when it's theirs
-- alone (with what's open in it), or "firm" (with who can take them off, or that they're its only owner).
create or replace function private.standing_now(person uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  mine uuid[];
  shared uuid;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database says where somebody is' using errcode = 'insufficient_privilege';
  end if;
  select array_agg(m.workspace_id order by m.created_at, m.workspace_id),
         (array_agg(m.workspace_id order by m.created_at, m.workspace_id)
            filter (where exists (select 1 from public.workspace_members o where o.workspace_id = m.workspace_id and o.user_id <> person)))[1]
    into mine, shared
  from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
  where m.user_id = person;
  if mine is null then
    return null;
  end if;
  if shared is null then
    return jsonb_build_object('in', 'own', 'firm', (select w.name from public.workspaces w where w.id = mine[1]), 'open', private.open_work(mine));
  end if;
  return (
    select jsonb_build_object('in', 'firm', 'firm', w.name,
      'only_owner', me.role = 'owner' and not exists (
        select 1 from public.workspace_members o where o.workspace_id = w.id and o.user_id <> person and o.role = 'owner'),
      'ask', coalesce((
        select jsonb_agg(x.name order by x.role <> 'owner', x.created_at) from (
          select coalesce(nullif(p.display_name, ''), p.email) as name, o.role, o.created_at
          from public.workspace_members o join public.profiles p on p.id = o.user_id
          where o.workspace_id = w.id and o.user_id <> person and (o.role = 'owner' or (o.role = 'admin' and me.role <> 'owner'))
          order by o.role <> 'owner', o.created_at limit 2) x), '[]'::jsonb))
    from public.workspaces w join public.workspace_members me on me.workspace_id = w.id and me.user_id = person
    where w.id = shared);
end;
$$;
revoke all on function private.standing_now(uuid) from public, anon, authenticated;
grant execute on function private.standing_now(uuid) to service_role;

-- The caller's invitations, newest first, and where they are now (null too when nobody has invited them: nothing asks).
-- `ask` is who can send an ended one again: whoever sent it, while they may give that role, or else the firm's owner.
create or replace function public.my_invitations()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  found_ones jsonb;
begin
  select jsonb_agg(jsonb_build_object(
      'firm_id', i.workspace_id, 'firm', w.name, 'role', i.role, 'invited_at', i.invited_at,
      'by', (select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = i.invited_by),
      'ended', not private.invite_still_good(i.workspace_id, me),
      'ask', (select coalesce(nullif(p.display_name, ''), p.email)
              from public.workspace_members m join public.profiles p on p.id = m.user_id
              where m.workspace_id = i.workspace_id and (m.role = 'owner' or (m.role = 'admin' and i.role <> 'owner' and m.user_id = i.invited_by))
              order by m.user_id is distinct from i.invited_by, m.created_at limit 1))
    order by i.invited_at desc, i.workspace_id) into found_ones
  from public.member_invites i join public.workspaces w on w.id = i.workspace_id
  where i.user_id = me;
  return jsonb_build_object('invitations', coalesce(found_ones, '[]'::jsonb),
                            'now', case when found_ones is not null then private.standing_now(me) end);
end;
$$;
revoke all on function public.my_invitations() from public;
grant execute on function public.my_invitations() to anon, authenticated, service_role;

-- Joins the firm, or declines. What it came to: 'joined', 'declined', 'gone' (taken back, or answered already), 'ended',
-- 'in_a_firm' (they have to leave the one they're in first) or 'open_work'. Only the first two change anything.
create or replace function public.answer_invitation(ws uuid, joining boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.team_caller();
  inv public.member_invites;
  place record;
  mine uuid[];
  firm text;
  who text;
begin
  if joining is null then
    raise exception 'Say whether they join.' using errcode = 'invalid_parameter_value';
  end if;
  perform private.lock_account(me);
  -- The firm, against its being set aside meanwhile, and their own, against somebody joining it: in one order for everyone.
  for place in
    select w.id from public.workspaces w
    where w.id = ws or (w.kind = 'org' and exists (select 1 from public.workspace_members m where m.workspace_id = w.id and m.user_id = me))
    order by w.id
  loop
    if place.id = ws then
      perform 1 from public.workspaces w where w.id = place.id for key share;
    else
      perform 1 from public.workspaces w where w.id = place.id for update;
    end if;
  end loop;
  select * into inv from public.member_invites i where i.workspace_id = ws and i.user_id = me for update;
  if inv.user_id is null then
    -- A second click finds the first one's answer.
    return case when joining and exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = me) then 'joined' else 'gone' end;
  end if;

  if not joining then
    select u.email into who from auth.users u where u.id = me;
    delete from public.member_invites i where i.workspace_id = ws and i.user_id = me;
    -- The firm knows the email it typed and nothing else about the account.
    insert into public.audit_events (workspace_id, actor_id, actor_label, action, summary, target_type, target_id, detail)
    values (ws, me, left(coalesce(who, 'Someone'), 200), 'member.invite_declined',
            left(format('%s declined to join as %s', coalesce(who, 'Someone'), inv.role), 500), 'member', me::text, jsonb_build_object('role', inv.role));
  else
    if not private.invite_still_good(ws, me) then
      return 'ended';
    end if;
    select array_agg(m.workspace_id) into mine
    from public.workspace_members m join public.workspaces w on w.id = m.workspace_id and w.kind = 'org' where m.user_id = me;
    if exists (select 1 from public.workspace_members o where o.workspace_id = any (mine) and o.user_id <> me) then
      return 'in_a_firm';
    end if;
    if private.open_work(mine) <> '{}'::jsonb then
      return 'open_work';
    end if;
    select w.name into firm from public.workspaces w where w.id = ws;
    insert into public.memberships_aside (workspace_id, user_id, role, joined_at, for_firm)
    select m.workspace_id, m.user_id, m.role, m.created_at, ws from public.workspace_members m where m.user_id = me and m.workspace_id = any (mine);
    insert into public.audit_events (workspace_id, actor_id, action, summary)
    select x, me, 'workspace.set_aside', left(format('Set the workspace aside to join %s', firm), 500) from unnest(mine) x;
    delete from public.workspace_members m where m.user_id = me and m.workspace_id = any (mine);

    perform set_config('spector.member_event', 'member.joined', true);
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, me, inv.role);
    perform set_config('spector.member_event', '', true);
    delete from public.member_invites i where i.workspace_id = ws and i.user_id = me;
    select coalesce(nullif(p.display_name, ''), p.email) into who from public.profiles p where p.id = me;
  end if;

  insert into public.notifications (workspace_id, user_id, kind, detail, actor_id)
  select ws, m.user_id, case when joining then 'invite_joined' else 'invite_declined' end, left(coalesce(who, 'Someone'), 200), me
  from public.workspace_members m where m.workspace_id = ws and m.user_id = inv.invited_by;
  return case when joining then 'joined' else 'declined' end;
end;
$$;
revoke all on function public.answer_invitation(uuid, boolean) from public;
grant execute on function public.answer_invitation(uuid, boolean) to anon, authenticated, service_role;

-- As before (20261210000000), and whether an invitation has ended: over 7 days old, or its sender may no longer give the role.
drop function public.firm_team(uuid);
create function public.firm_team(ws uuid)
returns table (user_id uuid, role public.member_role, name text, email text, title text, invited boolean, added_at timestamptz, ended boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.team_caller();
  if not private.is_workspace_member(ws) or not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org') then
    return;
  end if;
  return query
    select x.user_id, x.role, x.name, x.email, x.title, x.invited, x.added_at, x.ended
    from (
      select m.user_id, m.role, coalesce(nullif(p.display_name, ''), p.email, '') as name, coalesce(p.email, '') as email,
             p.title, false as invited, m.created_at as added_at, false as ended
      from public.workspace_members m left join public.profiles p on p.id = m.user_id
      where m.workspace_id = ws
      union all
      select i.user_id, i.role, '', coalesce(u.email, ''), null, true, i.invited_at, not private.invite_still_good(ws, i.user_id)
      from public.member_invites i join auth.users u on u.id = i.user_id
      where i.workspace_id = ws and private.is_workspace_admin(ws)
    ) x
    order by x.added_at, x.user_id;
end;
$$;
revoke all on function public.firm_team(uuid) from public;
grant execute on function public.firm_team(uuid) to anon, authenticated, service_role;

-- ───────────────────────────── 6. links while a workspace is set aside ─────────────────────────────
-- Each is where every page of its kind finds the firm, the invoice, the request or the agreement.
create or replace function private.intake_firm(p_address text)
returns uuid language sql stable security invoker set search_path = '' as $$
  select k.workspace_id
  from public.brand_kits k
  join public.workspaces w on w.id = k.workspace_id and w.kind = 'org'
  where k.stage = 'published' and k.portal_address = lower(btrim(p_address)) and not private.workspace_aside(k.workspace_id)
$$;

create or replace function private.invoice_for_token(p_token text)
returns public.invoices language sql stable security definer set search_path = '' as $$
  select i.* from public.invoice_pay_links l join public.invoices i on i.id = l.invoice_id
  where p_token is not null and length(p_token) between 20 and 200 and l.token_hash = sha256(convert_to(p_token, 'UTF8'))
    and not private.workspace_aside(i.workspace_id);
$$;

create or replace function private.retainer_for_token(p_token text)
returns uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database opens a pay link' using errcode = 'insufficient_privilege';
  end if;
  return (select l.retainer_id from public.retainer_pay_links l join public.retainer_requests r on r.id = l.retainer_id
          where p_token is not null and length(p_token) between 20 and 200 and l.token_hash = sha256(convert_to(p_token, 'UTF8'))
            and not private.workspace_aside(r.workspace_id));
end;
$$;

-- As before (20261224003200), but for a workspace set aside.
create or replace function private.agreement_by_token(p_token text, out rec public.agreement_recipients, out ag public.agreements)
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  sitting public.agreement_host_sessions;
  key text := nullif(current_setting('spector.access_key', true), '');
begin
  perform private.agreement_server_only();
  perform set_config('spector.in_person', '', true);
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  h := private.agreement_token_hash(p_token);
  select * into rec from public.agreement_recipients r where r.token_hash = h;
  if rec.id is null then
    select * into sitting from public.agreement_host_sessions s where s.token_hash = h and s.expires_at > now();
    if sitting.id is not null then
      select * into rec from public.agreement_recipients r where r.id = sitting.recipient_id and r.token_hash = sitting.link_hash;
    end if;
  end if;
  if rec.id is null or private.workspace_aside(rec.workspace_id) then
    rec := null;
    return;
  end if;
  select * into ag from public.agreements a where a.id = rec.agreement_id and a.deleted_at is null for update;
  if ag.id is null then
    rec := null;
    return;
  end if;
  -- Read again under the lock: a second request for the same link (a double click) sees what the first did, and a
  -- link changed meanwhile (a revert, a recipient changed) opens nothing.
  if sitting.id is null then
    select * into rec from public.agreement_recipients r where r.id = rec.id and r.token_hash = h for update;
  else
    select * into rec from public.agreement_recipients r
    where r.id = rec.id and r.token_hash = sitting.link_hash
      and exists (select 1 from public.agreement_host_sessions s
                  where s.id = sitting.id and s.token_hash = h and s.expires_at > now())
    for update;
  end if;
  if rec.id is null then
    rec := null;
    ag := null;
    return;
  end if;
  if sitting.id is null
     and exists (select 1 from public.agreement_access_codes c where c.recipient_id = rec.id)
     and not exists (select 1 from public.agreement_access_grants g
                     where g.recipient_id = rec.id and g.key_hash = private.agreement_token_hash(coalesce(key, ''))
                       and g.link_hash = h and g.expires_at > now()) then
    raise exception 'Enter the access code to open this agreement.' using errcode = 'P0001', hint = 'signing_locked';
  end if;
  if sitting.id is not null then
    perform set_config('spector.in_person', sitting.id::text, true);
  end if;
  if ag.status in ('sent', 'viewed') and ag.expires_at is not null and ag.expires_at < now() then
    update public.agreements set status = 'expired' where id = ag.id returning * into ag;
    perform private.agreement_log(ag, 'expired');
  end if;
end;
$$;

-- A public page stays up, and takes no requests: nobody would hear of one. As before (20261224011390) but for that.
create or replace function public.request_consultation(p_slug text, p_name text, p_email text, p_phone text, p_message text, p_others text[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  made uuid;
  mail text := lower(btrim(p_email));
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server saves consultation requests' using errcode = 'insufficient_privilege';
  end if;
  select v.user_id into target
    from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id
    where v.slug = p_slug and v.status = 'published' and v.content ->> 'kind' = 'lawyer' and m.open_to_requests
      and not private.workspace_aside(v.workspace_id);
  if target is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('spector:consult:' || mail, 0));
  if (select count(*) from public.profile_requests r where lower(r.from_email) = mail and r.created_at > now() - interval '1 day') >= 10
     or (select count(*) from public.profile_requests r where lower(r.from_email) = mail and r.to_user = target and r.created_at > now() - interval '1 day') >= 3 then
    return null;
  end if;
  insert into public.profile_requests (to_user, kind, from_name, from_email, from_phone, message, other_parties)
    values (target, 'consultation', btrim(p_name), mail, nullif(btrim(p_phone), ''), btrim(p_message),
      (select coalesce(array_agg(distinct left(btrim(x), 200)) filter (where length(btrim(x)) >= 2), '{}') from unnest(coalesce(p_others, '{}')) x))
    returning id into made;
  return made;
end;
$$;

-- As before (20261224011290), but for that too.
create or replace function public.invite_to_interview(ws uuid, p_slug text, p_message text, p_times timestamptz[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target uuid;
  made uuid;
begin
  if me is null or not private.is_member_of(ws, me)
     or not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org')
     or exists (select 1 from public.member_profiles m where m.user_id = me and m.law_student) then
    raise exception 'Only a firm invites students to interview.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_times), 0) not between 1 and 3 or exists (select 1 from unnest(p_times) t where t is null or t <= now()) then
    raise exception 'Offer one to three times that haven''t passed.' using errcode = '22023';
  end if;
  select v.user_id into target
    from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id
    where v.slug = p_slug and v.status = 'published' and v.content ->> 'kind' = 'student' and m.open_to_requests
      and not private.workspace_aside(v.workspace_id);
  if target is null then
    raise exception 'That student isn''t taking requests.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spector:invite:' || ws::text, 0));
  if exists (select 1 from public.profile_requests r where r.from_workspace = ws and r.to_user = target and r.status = 'new') then
    raise exception 'Your firm already has an invitation waiting.' using errcode = '23505';
  end if;
  if (select count(*) from public.profile_requests r where r.from_workspace = ws and r.created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many invitations today.' using errcode = '54000';
  end if;
  insert into public.profile_requests (to_user, kind, from_user, from_workspace, from_name, from_email, from_firm, message, times)
    select target, 'interview', me, ws, coalesce(nullif(btrim(p.display_name), ''), p.email), p.email, w.name, btrim(p_message), p_times
    from public.profiles p, public.workspaces w where p.id = me and w.id = ws
    returning id into made;
  return made;
end;
$$;

-- The name of the firm a link belongs to while its workspace is set aside, for the page to say so; null otherwise, as for
-- a link nobody made. p_kind: 'address' (intake, booking and the portal), 'pay', 'sign', or 'assistant' (the secret's
-- SHA-256, which is all the server keeps of it).
create or replace function public.paused_firm(p_kind text, p_key text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  hash text;
begin
  perform private.agreement_server_only();
  if p_key is null or length(p_key) > 200 then
    return null;
  end if;
  if p_kind = 'sign' then
    hash := private.agreement_token_hash(p_key);
  end if;
  return (
    select w.name from public.memberships_aside a join public.workspaces w on w.id = a.workspace_id
    where case p_kind
      when 'address' then exists (
        select 1 from public.brand_kits k where k.workspace_id = w.id and k.stage = 'published' and k.portal_address = lower(btrim(p_key)))
      when 'pay' then exists (
        select 1 from public.invoice_pay_links l join public.invoices i on i.id = l.invoice_id
        where i.workspace_id = w.id and l.token_hash = sha256(convert_to(p_key, 'UTF8')))
        or exists (
        select 1 from public.retainer_pay_links l join public.retainer_requests r on r.id = l.retainer_id
        where r.workspace_id = w.id and l.token_hash = sha256(convert_to(p_key, 'UTF8')))
      when 'sign' then exists (
        select 1 from public.agreement_recipients r
        where r.workspace_id = w.id
          and (r.token_hash = hash or exists (select 1 from public.agreement_host_sessions s where s.recipient_id = r.id and s.token_hash = hash)))
      when 'assistant' then exists (
        select 1 from public.connector_links l
        where l.kind = 'member' and l.firm_id = w.id and l.owner_id = a.user_id and l.revoked_at is null and l.token_hash = p_key)
      else false end
    limit 1);
end;
$$;
revoke all on function public.paused_firm(text, text) from public;
grant execute on function public.paused_firm(text, text) to anon, authenticated, service_role;

-- ───────────────────────────── 7. private events ─────────────────────────────
create or replace function private.drop_guests_from_before()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is null and (case when new.recurrence is not null then new.repeats_until is null or new.repeats_until >= current_date
                                     else coalesce(new.ends_at, (new.end_date + 1)::timestamptz) > now() end) then
    delete from public.event_guests g using public.workspace_members wm
    where g.event_id = new.id and wm.workspace_id = g.workspace_id and wm.user_id = g.user_id and g.added_at < wm.created_at;
  end if;
  return null;
end;
$$;
revoke all on function private.drop_guests_from_before() from public, anon, authenticated;
create trigger events_drop_guests_from_before
  after update of starts_at, ends_at, start_date, end_date, recurrence, repeats_until, visibility, deleted_at on public.events
  for each row when (new.visibility <> 'default') execute function private.drop_guests_from_before();
