-- M1 Clients and matters, Firm setup slice 4b (its first half): asking for access tells somebody.
--
-- A request for access (20261224012310) waited in Settings → Access until somebody looked there. Now:
--
-- 1. Whoever answers for the matter hears of it: its lead attorney and its team's leads, while they can open it. With
--    none of those to hear it (its only lead has left the firm, or turned these notices off), the owners and admins who
--    can. Nobody outside a wall hears of what's behind it.
-- 2. Whoever asked hears the answer. Approved, the notice names the matter, which they can open now, and who approved
--    it. Declined, it names neither: a request never says which matter it was for, or who answers for it. If they can
--    open the matter by then, that's what they hear, with whoever shared it. Someone on its team heard that they were
--    added (private.notify_team), and hears nothing more. Nobody hears of an answer they gave themselves.
-- 3. A notice is one request's. Once that's answered or taken back, it's read for everyone who could have answered.
-- 4. When the last person told of a request leaves the firm, whoever answers for the matter now is told.
-- Both kinds come with a member's assignments, and are off when those are.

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
      lock table public.notifications in access exclusive mode;
      lock table public.access_requests, public.workspace_members in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── the notices ─────────────────────────────
alter table public.notifications add column access_request_id uuid references public.access_requests (id) on delete cascade;
create index notifications_access_request_idx on public.notifications (access_request_id) where access_request_id is not null;

-- The two kinds join the check that lists them, whatever other kinds it holds by now. A declined answer has no record.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_record_needed')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname, replace(c.def, 'ARRAY[',
      case c.conname when 'notifications_kind_check' then 'ARRAY[''access_request''::text, ''access_answer''::text, ' else 'ARRAY[''access_answer''::text, ' end));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_access_pair check ((kind in ('access_request', 'access_answer')) = (access_request_id is not null));

-- ───────────────────────────── who hears of a request ─────────────────────────────
-- Both are asked of other members, so only the database asks them: granted, and refusing inside, as
-- private.agreement_member_reads_matter does.
--
-- Whether somebody answers for a matter: private.can_decide_access, of whoever isn't signed in.
create or replace function private.answers_for(who uuid, p_matter uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who answers for a matter' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.matters m
    join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = who
    where m.id = p_matter and private.agreement_member_reads_matter(who, m.id)
      and (wm.role in ('owner', 'admin') or m.lead_id = who or exists (
        select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = who and t.role = 'lead')));
end;
$$;
revoke all on function private.answers_for(uuid, uuid) from public, anon;
grant execute on function private.answers_for(uuid, uuid) to authenticated, service_role;

create or replace function private.access_answerers(p_matter uuid)
returns setof uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who answers for a matter' using errcode = 'insufficient_privilege';
  end if;
  return query
    with can as (
      select wm.user_id, wm.user_id is not distinct from m.lead_id or exists (
               select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = wm.user_id and t.role = 'lead') as leads
      from public.matters m
      join public.workspace_members wm on wm.workspace_id = m.workspace_id
      where m.id = p_matter and private.answers_for(wm.user_id, m.id)
        and not exists (select 1 from public.notification_preferences p
                        where p.workspace_id = m.workspace_id and p.user_id = wm.user_id and not p.assignments)
    )
    select c.user_id from can c where c.leads or not exists (select 1 from can l where l.leads);
end;
$$;
revoke all on function private.access_answerers(uuid) from public, anon;
grant execute on function private.access_answerers(uuid) to authenticated, service_role;

-- ───────────────────────────── telling them ─────────────────────────────
create or replace function private.notify_access_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  opened_by uuid := new.decided_by;
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id)
    select new.workspace_id, who, 'access_request', 'matter', new.matter_id, new.id, new.requester_id
    from private.access_answerers(new.matter_id) who
    where who <> new.requester_id;
    return null;
  end if;

  update public.notifications n set read_at = now()
  where n.access_request_id = new.id and n.kind = 'access_request' and n.read_at is null;
  if new.status not in ('approved', 'declined') or new.decided_by = new.requester_id
     or exists (select 1 from public.matter_team t where t.matter_id = new.matter_id and t.user_id = new.requester_id) then
    return null;
  end if;
  if new.status = 'declined' then
    -- Shared with them while they waited: by whoever did. Null when they can open it some other way.
    opened_by := (
      select g.granted_by from public.access_grants g join public.matters m on m.id = new.matter_id
      where g.grantee_id = new.requester_id and g.revoked_at is null and (g.ends_at is null or now() < g.ends_at)
        and (g.matter_id = m.id or g.client_id = m.client_id)
      order by g.created_at desc, g.id desc limit 1);
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id)
  select new.workspace_id, wm.user_id, 'access_answer', told.object, told.matter, new.id, told.by
  from public.workspace_members wm
  -- Nothing of it on a declined one, unless they can open it.
  left join (select 'matter' as object, new.matter_id as matter, opened_by as by) told
    on new.status = 'approved' or private.agreement_member_reads_matter(new.requester_id, new.matter_id)
  where wm.workspace_id = new.workspace_id and wm.user_id = new.requester_id and not exists (
    select 1 from public.notification_preferences p where p.workspace_id = wm.workspace_id and p.user_id = wm.user_id and not p.assignments);
  return null;
end;
$$;
revoke all on function private.notify_access_request() from public, anon, authenticated;
create trigger access_requests_notify after insert on public.access_requests
  for each row when (new.status = 'pending') execute function private.notify_access_request();
create trigger access_requests_notify_answered after update of status on public.access_requests
  for each row when (old.status = 'pending' and new.status <> 'pending') execute function private.notify_access_request();

-- Their notices went with them. Not for somebody who asked and has left themselves.
create or replace function private.tell_requests_again()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id)
  select r.workspace_id, who, 'access_request', 'matter', r.matter_id, r.id, r.requester_id
  from public.access_requests r
  join public.workspace_members asks on asks.workspace_id = r.workspace_id and asks.user_id = r.requester_id
  cross join lateral private.access_answerers(r.matter_id) who
  where r.workspace_id = old.workspace_id and r.status = 'pending' and who <> r.requester_id
    and not exists (select 1 from public.notifications n where n.access_request_id = r.id and n.kind = 'access_request');
  return null;
end;
$$;
revoke all on function private.tell_requests_again() from public, anon, authenticated;
create trigger workspace_members_tell_requests after delete on public.workspace_members
  for each row execute function private.tell_requests_again();

-- What members read of a request: not who answered it, nor what they wrote down with the answer. The audit log says who,
-- to whoever can open the matter.
revoke select on public.access_requests from authenticated;
grant select (id, workspace_id, requester_id, matter_id, source, from_matter_id, note, status, outcome, grant_id, decided_at, created_at)
  on public.access_requests to authenticated;

-- Requests already waiting, from when they were made.
insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id, created_at)
select r.workspace_id, who, 'access_request', 'matter', r.matter_id, r.id, r.requester_id, r.created_at
from public.access_requests r cross join lateral private.access_answerers(r.matter_id) who
where r.status = 'pending' and who <> r.requester_id;
