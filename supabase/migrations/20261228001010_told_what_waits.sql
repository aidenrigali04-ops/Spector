-- M1 Clients and matters: whoever something waits on is told.
--
-- These waited until somebody looked for them. Now:
--
-- 1. An inquiry from the firm's own form reaches its owners, its admins and whoever takes its consultations since
--    20261228000140. One that came before that, and still waits, reaches them now. Whoever was told of an inquiry has it
--    read once the lead it made is deleted.
-- 2. A package that needs a lawyer's approval before it leaves the firm (O, slice 1) reaches the lawyer asked, and the
--    answer reaches whoever asked. One notice stands at a time: the next step, an edit that takes the question back
--    included, reads the one before.
-- 3. A check on a matter's closing that's given to somebody (O, slice 5) reaches them. Answered, given to somebody else,
--    or once the matter is closed, it's read.
-- 4. A matter's new lead, its attorney or one of its team's, hears of the requests for access already waiting on it
--    (20261228000910), once they can open it. Whoever doesn't answer for it any more has them no longer.
-- 2, 3 and 4 come with a member's assignments, and are off when those are. Nobody hears of what they did themselves.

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
      lock table public.release_requests, public.clients, public.matter_closing_owners, public.matter_closing_answers,
        public.matter_closings, public.matters, public.matter_team in share row exclusive mode;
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
alter table public.notifications add column release_id uuid references public.release_requests (id) on delete cascade;
create index notifications_release_idx on public.notifications (release_id) where release_id is not null;

-- The kinds join the checks that list them, whatever other kinds those hold by now. `detail` says what became of the
-- package (asked, approved or changes), or which check it is.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_detail_kind')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname,
      replace(c.def, 'ARRAY[', 'ARRAY[''release''::text, ''closing_check''::text, '));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_release_pair check ((kind = 'release') = (release_id is not null)),
  add constraint notifications_waits_record check (
    case kind when 'release' then object = 'matter' when 'closing_check' then object = 'matter' else true end),
  add constraint notifications_waits_detail check (
    case kind when 'release' then detail in ('asked', 'approved', 'changes')
              when 'closing_check' then detail is not null else true end is true);

-- Whether a member hears of what's given to them, or of what comes from outside.
create or replace function private.hears(ws uuid, who uuid, what text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = who)
    and not exists (
      select 1 from public.notification_preferences p
      where p.workspace_id = ws and p.user_id = who and not case what when 'requests' then p.requests else p.assignments end);
$$;
revoke all on function private.hears(uuid, uuid, text) from public, anon;
grant execute on function private.hears(uuid, uuid, text) to authenticated, service_role;

-- ───────────────────────────── 1. an inquiry ─────────────────────────────
create or replace function private.read_inquiries_of_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set read_at = now()
  where n.kind = 'inquiry' and n.read_at is null
    and n.inquiry_id in (select i.id from public.intake_inquiries i where i.client_id = new.id);
  return null;
end;
$$;
revoke all on function private.read_inquiries_of_deleted() from public, anon, authenticated;
create trigger clients_read_inquiries after update of deleted_at on public.clients
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.read_inquiries_of_deleted();

-- ───────────────────────────── 2. a package's approval ─────────────────────────────
create or replace function private.notify_release()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
  actor uuid;
  what text;
begin
  update public.notifications n set read_at = now() where n.release_id = new.id and n.read_at is null;
  if new.status = 'awaiting_approval' then
    who := new.approver_id;
    actor := new.requested_by;
    what := 'asked';
  elsif old.status = 'awaiting_approval' and new.decision is not null then
    who := new.requested_by;
    actor := new.decided_by;
    what := new.decision;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, release_id, detail, actor_id)
  select new.workspace_id, who, 'release', 'matter', new.matter_id, new.id, what, actor
  where who <> actor and private.hears(new.workspace_id, who, 'assignments');
  return null;
end;
$$;
revoke all on function private.notify_release() from public, anon, authenticated;
create trigger release_requests_notify after update of status on public.release_requests
  for each row when (new.status is distinct from old.status) execute function private.notify_release();

-- ───────────────────────────── 3. a closing check ─────────────────────────────
create or replace function private.notify_closing_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter uuid;
begin
  select c.matter_id into matter from public.matter_closings c where c.id = new.closing_id;
  update public.notifications n set read_at = now()
  where n.kind = 'closing_check' and n.object = 'matter' and n.record_id = matter and n.detail = new.kind and n.read_at is null;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, detail, actor_id)
  select new.workspace_id, new.owner_id, 'closing_check', 'matter', matter, new.kind, new.given_by
  where new.owner_id <> new.given_by and private.hears(new.workspace_id, new.owner_id, 'assignments');
  return null;
end;
$$;
revoke all on function private.notify_closing_check() from public, anon, authenticated;
create trigger matter_closing_owners_notify after insert on public.matter_closing_owners
  for each row execute function private.notify_closing_check();
create trigger matter_closing_owners_notify_given after update of owner_id on public.matter_closing_owners
  for each row when (new.owner_id is distinct from old.owner_id) execute function private.notify_closing_check();

create or replace function private.read_closing_checks()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter uuid;
  one text;
begin
  if tg_table_name = 'matter_closings' then
    matter := new.matter_id;
  else
    select c.matter_id into matter from public.matter_closings c where c.id = new.closing_id;
    one := new.kind;
  end if;
  update public.notifications n set read_at = now()
  where n.kind = 'closing_check' and n.object = 'matter' and n.record_id = matter and n.read_at is null
    and (one is null or n.detail = one);
  return null;
end;
$$;
revoke all on function private.read_closing_checks() from public, anon, authenticated;
create trigger matter_closing_answers_read_check after insert on public.matter_closing_answers
  for each row when (new.answer <> 'taken_back') execute function private.read_closing_checks();
create trigger matter_closings_read_checks after update of state on public.matter_closings
  for each row when (old.state = 'open' and new.state <> 'open') execute function private.read_closing_checks();

-- ───────────────────────────── 4. a new lead ─────────────────────────────
create or replace function private.notify_lead_of_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
  matter uuid;
begin
  if tg_table_name = 'matters' then
    who := new.lead_id;
    matter := new.id;
  else
    who := new.user_id;
    matter := new.matter_id;
    -- Whoever joins as a member is told only if they're its lead attorney, who can open it from now on.
    if new.role <> 'lead' and not exists (select 1 from public.matters m where m.id = matter and m.lead_id = who) then
      return null;
    end if;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id)
  select r.workspace_id, who, 'access_request', 'matter', matter, r.id, r.requester_id
  from public.access_requests r
  where r.matter_id = matter and r.status = 'pending' and r.requester_id <> who
    and private.answers_for(who, matter) and private.hears(r.workspace_id, who, 'assignments')
    and not exists (select 1 from public.notifications n where n.access_request_id = r.id and n.user_id = who);
  return null;
end;
$$;
revoke all on function private.notify_lead_of_requests() from public, anon, authenticated;
create trigger matters_tell_lead_of_requests after update of lead_id on public.matters
  for each row when (new.lead_id is not null and new.lead_id is distinct from old.lead_id) execute function private.notify_lead_of_requests();
create trigger matter_team_tell_lead_of_requests after insert or update of role on public.matter_team
  for each row execute function private.notify_lead_of_requests();

-- Whoever led it, or was one of its team's leads, and answers for it no more: what they haven't read goes, so that it's
-- told again if they come back to it.
create or replace function private.drop_requests_not_theirs()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
  matter uuid;
begin
  if tg_table_name = 'matters' then
    who := old.lead_id;
    matter := new.id;
  else
    who := old.user_id;
    matter := old.matter_id;
  end if;
  delete from public.notifications n
  where n.user_id = who and n.kind = 'access_request' and n.object = 'matter' and n.record_id = matter and n.read_at is null
    and not private.answers_for(who, matter);
  return null;
end;
$$;
revoke all on function private.drop_requests_not_theirs() from public, anon, authenticated;
create trigger matters_drop_requests after update of lead_id on public.matters
  for each row when (old.lead_id is not null and new.lead_id is distinct from old.lead_id) execute function private.drop_requests_not_theirs();
create trigger matter_team_drop_requests after update of role on public.matter_team
  for each row when (old.role = 'lead' and new.role <> 'lead') execute function private.drop_requests_not_theirs();

-- ───────────────────────────── what's already waiting ─────────────────────────────
-- The inquiries, by private.notify_inquiry's rule (20261228000220) for one from the firm's form.
insert into public.notifications (workspace_id, user_id, kind, object, record_id, inquiry_id, created_at)
select i.workspace_id, m.user_id, 'inquiry', 'client', i.client_id, i.id, i.created_at
from public.intake_inquiries i
join public.clients c on c.id = i.client_id and c.deleted_at is null
join public.workspace_members m on m.workspace_id = i.workspace_id
where i.source = 'form' and i.review = 'pending' and private.hears(i.workspace_id, m.user_id, 'requests')
  and (m.role in ('owner', 'admin') or m.user_id = (select a.attorney from private.intake_attorney(i.workspace_id) a))
  and not exists (select 1 from public.notifications n where n.inquiry_id = i.id);
insert into public.notifications (workspace_id, user_id, kind, object, record_id, release_id, detail, actor_id, created_at)
select r.workspace_id, r.approver_id, 'release', 'matter', r.matter_id, r.id, 'asked', r.requested_by, r.requested_at
from public.release_requests r
where r.status = 'awaiting_approval' and r.approver_id <> r.requested_by and private.hears(r.workspace_id, r.approver_id, 'assignments');
