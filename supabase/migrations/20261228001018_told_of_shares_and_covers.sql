-- M1 Clients and matters, Firm setup slice 4b: whoever is given a share or a cover is told.
--
-- Both work from the moment they're given, and showed only in Settings, so nobody knew to look. Now:
--
-- 1. Whoever a matter, or a client's matters, are shared with hears of it, from whoever shared them. A new share in its place
--    brings its own notice, and one that somebody ends takes its notice along. Someone who
--    asked for the matter hears once: the answer (20261228000910) when it made the share, or this when a colleague had
--    shared it already. A merge that keeps somebody's share of the matters that moved tells them of each that's kept
--    to its team, only when they hadn't read of the share it came from.
-- 2. Whoever covers for a colleague hears of it from whoever set it up, and so does the colleague when that was somebody
--    else. It names no matter, and doesn't count them: until the cover starts, whoever covers can't open them. Once the
--    cover has ended, it's read.
-- Both come with a member's assignments, and are off when those are. Nobody hears of what they did themselves. Shares and
-- covers that stood before this tell nobody.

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
      lock table public.access_grants, public.covers, public.access_requests in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

alter table public.notifications
  add column access_grant_id uuid references public.access_grants (id) on delete cascade,
  add column cover_id uuid references public.covers (id) on delete cascade;
create index notifications_access_grant_idx on public.notifications (access_grant_id) where access_grant_id is not null;
create index notifications_cover_idx on public.notifications (cover_id) where cover_id is not null;

-- The kinds join the check that lists them, whatever other kinds it holds by now. A cover's has no record.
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
      case c.conname when 'notifications_kind_check' then 'ARRAY[''share''::text, ''cover''::text, ' else 'ARRAY[''cover''::text, ' end));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_share_pair check ((kind = 'share') = (access_grant_id is not null)),
  add constraint notifications_cover_pair check ((kind = 'cover') = (cover_id is not null)),
  add constraint notifications_cover_record check (kind <> 'cover' or (object is null and record_id is null));

-- ───────────────────────────── 1. a share ─────────────────────────────
create or replace function private.notify_share()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- One a merge makes of a client's share keeps the day that one was given. That one's notice goes with it, so this one
  -- tells when that was unread, and there's something to open that they couldn't without it.
  if new.created_at <> now() and not (
    exists (
      select 1 from public.notifications n join public.access_grants g on g.id = n.access_grant_id
      where n.user_id = new.grantee_id and n.read_at is null
        and g.client_id is not null and g.created_at = new.created_at and g.granted_by = new.granted_by)
    and (new.matter_id is null or exists (select 1 from public.matters m where m.id = new.matter_id and m.access = 'team'))) then
    return null;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_grant_id, actor_id)
  select new.workspace_id, new.grantee_id, 'share', case when new.matter_id is null then 'client' else 'matter' end,
    coalesce(new.matter_id, new.client_id), new.id, new.granted_by
  where private.hears(new.workspace_id, new.grantee_id, 'assignments');
  return null;
end;
$$;
revoke all on function private.notify_share() from public, anon, authenticated;
create trigger access_grants_notify after insert on public.access_grants
  for each row when (new.revoked_at is null and new.granted_by <> new.grantee_id) execute function private.notify_share();

create or replace function private.drop_share_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  share uuid;
begin
  if tg_table_name = 'access_requests' then
    share := new.grant_id;
  else
    share := new.id;
  end if;
  delete from public.notifications n where n.access_grant_id = share;
  return null;
end;
$$;
revoke all on function private.drop_share_notice() from public, anon, authenticated;
create trigger access_grants_drop_notice after update of revoked_at on public.access_grants
  for each row when (old.revoked_at is null and new.revoked_at is not null) execute function private.drop_share_notice();
create trigger access_requests_drop_share_notice after update of grant_id on public.access_requests
  for each row when (new.grant_id is not null and new.grant_id is distinct from old.grant_id) execute function private.drop_share_notice();

-- 20261228000910's, which now leaves out the answer to somebody who has heard of a share since they asked.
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
  -- A colleague shared it, or the client's matters, while they waited: that notice says so, and until when.
  if new.grant_id is null and private.agreement_member_reads_matter(new.requester_id, new.matter_id) and exists (
    select 1 from public.notifications n join public.access_grants g on g.id = n.access_grant_id
    join public.matters m on m.id = new.matter_id
    where n.user_id = new.requester_id and g.revoked_at is null and (g.ends_at is null or now() < g.ends_at)
      and (g.matter_id = m.id or g.client_id = m.client_id)) then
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

-- ───────────────────────────── 2. a cover ─────────────────────────────
create or replace function private.notify_cover()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    update public.notifications n set read_at = now() where n.cover_id = new.id and n.read_at is null;
    return null;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, cover_id, actor_id)
  select new.workspace_id, who, 'cover', new.id, new.granted_by
  from unnest(array[new.substitute_id, new.principal_id]) who
  where who <> new.granted_by and private.hears(new.workspace_id, who, 'assignments');
  return null;
end;
$$;
revoke all on function private.notify_cover() from public, anon, authenticated;
create trigger covers_notify after insert on public.covers
  for each row when (new.ended_at is null) execute function private.notify_cover();
-- Ended early or run out, a cover is settled once (private.finish_cover).
create trigger covers_read_notice after update of settled_at on public.covers
  for each row when (old.settled_at is null and new.settled_at is not null) execute function private.notify_cover();
