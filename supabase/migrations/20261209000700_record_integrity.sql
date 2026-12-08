-- From the shell branch's 20261207000300_record_integrity.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2: what a client's record relies on.
--
-- 1. Pins per record. A note about a matter shows on its client's timeline too, but pinning it
--    there doesn't pin it on the matter: each record (client, person, matter) has one pin of its
--    own, as in HubSpot. This replaces activities.pinned, whose one-per-client index counted the
--    notes on a client's matters and people against the client's single pin.
-- 2. Who did what stays as it happened. A member can't rewrite who created a record, who completed
--    a task or who deleted a record, and nobody moves a record to another firm.
-- 3. Delete and restore. A client who had matters, or a person who is a party on one, stays for
--    conflict checks: delete is for mistakes and leads that went nowhere. A deleted record can be
--    restored for 90 days. Both are in the audit log.
-- 4. Last activity moves back as well as forward: when the latest call is deleted, a task is
--    reopened or a thread is unfiled, it becomes the latest of what's left.
-- 5. Linking an activity or task to a matter or person looks only in the row's own firm, so
--    another firm's record is refused exactly as one that doesn't exist.

-- ───────────────────────────── 1. pins per record ─────────────────────────────
create table public.record_pins (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('client', 'person', 'matter')),
  record_id uuid not null,
  activity_id uuid not null,
  pinned_by uuid not null default auth.uid() references auth.users (id),
  pinned_at timestamptz not null default now(),
  primary key (object, record_id),
  foreign key (activity_id, workspace_id) references public.activities (id, workspace_id) on delete cascade
);
create index record_pins_workspace_idx on public.record_pins (workspace_id);
create index record_pins_activity_idx on public.record_pins (activity_id, workspace_id);
create index record_pins_pinned_by_idx on public.record_pins (pinned_by);

-- Only a live note about the record can be pinned there. Whoever pins it, now, is who pinned it.
create or replace function private.check_pin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a public.activities;
begin
  select * into a from public.activities where id = new.activity_id and workspace_id = new.workspace_id;
  -- The CASE sits in parentheses: PL/pgSQL ends an IF's condition at the first THEN outside them.
  if a.id is null or a.kind <> 'note' or a.deleted_at is not null or new.record_id is distinct from (case new.object
      when 'client' then a.client_id
      when 'person' then a.person_id
      when 'matter' then a.matter_id
    end) then
    raise exception 'Only a note about this record can be pinned to it.' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    new.pinned_by := coalesce(auth.uid(), new.pinned_by);
    new.pinned_at := now();
  end if;
  return new;
end;
$$;

create trigger record_pins_check
  before insert or update on public.record_pins
  for each row execute function private.check_pin();

alter table public.record_pins enable row level security;
revoke all on public.record_pins from anon;
-- A pin follows its record: those who can see the record see and change its pin.
create policy record_pins_record_all on public.record_pins for all to authenticated
  using ((select private.can_see_record(workspace_id, object, record_id)))
  with check ((select private.can_see_record(workspace_id, object, record_id)));
create policy record_pins_insert_as_self on public.record_pins as restrictive for insert to authenticated
  with check (pinned_by = (select auth.uid()));

-- Each client's pinned note becomes the client's pin; then the old flag goes, with its index and check.
insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by, pinned_at)
select a.workspace_id, 'client', a.client_id, a.id, a.created_by, a.updated_at
from public.activities a
where a.pinned and a.kind = 'note' and a.deleted_at is null and a.client_id is not null
on conflict do nothing;

alter table public.activities drop column pinned;

-- ───────────────────────────── 2. who did what ─────────────────────────────
create or replace function private.keep_attribution()
returns trigger language plpgsql set search_path = '' as $$
declare
  was jsonb := to_jsonb(old);
  now_ jsonb := to_jsonb(new);
begin
  if now_ -> 'workspace_id' is distinct from was -> 'workspace_id'
     or now_ -> 'created_by' is distinct from was -> 'created_by'
     -- A task's completer changes only as it's completed or reopened, which the completion trigger decides.
     or (tg_table_name = 'tasks' and now_ -> 'completed_by' is distinct from was -> 'completed_by'
         and now_ -> 'completed_at' is not distinct from was -> 'completed_at')
  then
    raise exception 'Who created, completed or deleted a record, and its firm, can''t be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger clients_keep_attribution before update on public.clients
  for each row execute function private.keep_attribution();
create trigger people_keep_attribution before update on public.people
  for each row execute function private.keep_attribution();
create trigger activities_keep_attribution before update on public.activities
  for each row execute function private.keep_attribution();
create trigger tasks_keep_attribution before update on public.tasks
  for each row execute function private.keep_attribution();
create trigger matter_parties_keep_attribution before update on public.matter_parties
  for each row execute function private.keep_attribution();

-- Whoever deletes a client or person is who deleted it: the database says so, not the request.
create or replace function private.stamp_deletion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is null then
    new.deleted_by := null;
  elsif old.deleted_at is null then
    new.deleted_by := coalesce(auth.uid(), new.deleted_by);
  elsif new.deleted_by is distinct from old.deleted_by then
    raise exception 'Who created, completed or deleted a record, and its firm, can''t be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger clients_stamp_deletion before update of deleted_at, deleted_by on public.clients
  for each row execute function private.stamp_deletion();
create trigger people_stamp_deletion before update of deleted_at, deleted_by on public.people
  for each row execute function private.stamp_deletion();

-- ───────────────────────────── 3. delete and restore ─────────────────────────────
-- Security definer: a client stays if it had any matter, including one the person can't see.
create or replace function private.check_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    if tg_table_name = 'clients' then
      if exists (select 1 from public.matters m where m.client_id = new.id and m.workspace_id = new.workspace_id) then
        raise exception 'has_matters' using errcode = 'P0001',
          hint = 'The firm keeps every client it has represented so conflict checks can find them. Mark it as a former client instead.';
      end if;
      if exists (select 1 from public.matter_parties p where p.client_id = new.id and p.workspace_id = new.workspace_id) then
        raise exception 'is_party' using errcode = 'P0001', hint = 'A party on a matter stays so conflict checks can find it.';
      end if;
    elsif tg_table_name = 'people'
          and exists (select 1 from public.matter_parties p where p.person_id = new.id and p.workspace_id = new.workspace_id) then
      raise exception 'is_party' using errcode = 'P0001', hint = 'A party on a matter stays so conflict checks can find it.';
    end if;
  elsif old.deleted_at is not null and new.deleted_at is null
        and auth.uid() is not null and old.deleted_at < now() - interval '90 days' then
    raise exception 'restore_expired' using errcode = 'P0001', hint = 'A deleted record can be restored for 90 days.';
  end if;
  return new;
end;
$$;

create trigger clients_check_deletion before update of deleted_at on public.clients
  for each row execute function private.check_deletion();
create trigger people_check_deletion before update of deleted_at on public.people
  for each row execute function private.check_deletion();

create or replace function private.audit_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ jsonb := to_jsonb(new);
  kind text := case tg_table_name when 'clients' then 'client' when 'matters' then 'matter' else 'person' end;
  label text := coalesce(row_ ->> 'name', concat_ws(' ', row_ ->> 'first_name', row_ ->> 'last_name'))
    || coalesce(' (' || (row_ ->> 'number') || ')', '');
  -- A person's line sits behind their client's wall (a matter's and a client's behind their own).
  behind_client uuid := case when kind = 'person' then (row_ ->> 'client_id')::uuid end;
begin
  if old.deleted_at is null and new.deleted_at is not null then
    perform private.audit(new.workspace_id, kind || '.deleted', format('Deleted the %s %s', kind, label),
      kind, new.id::text, '{}'::jsonb, new.deleted_by, null, behind_client);
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform private.audit(new.workspace_id, kind || '.restored', format('Restored the %s %s', kind, label),
      kind, new.id::text, jsonb_build_object('deleted_at', old.deleted_at), null, null, behind_client);
  end if;
  return null;
end;
$$;

create trigger clients_audit_deletion after update of deleted_at on public.clients
  for each row execute function private.audit_deletion();
create trigger people_audit_deletion after update of deleted_at on public.people
  for each row execute function private.audit_deletion();

-- ───────────────────────────── 4. last activity, recomputed ─────────────────────────────
-- The latest live note, call or meeting, completed task, or filed thread; never past now.
create or replace function private.recompute_client_activity(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Members may execute this (a missing grant crashed the Postgres 17 image, 20261207500000); they are refused
  -- here unless the call comes from a trigger on their own write. The server and migrations may call it.
  if pg_catalog.pg_trigger_depth() = 0 and coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  update public.clients c set last_activity_at = (
    select max(least(s.at, now())) from (
      select a.occurred_at as at from public.activities a
        where a.client_id = target and a.workspace_id = c.workspace_id and a.deleted_at is null
      union all
      select t.completed_at from public.tasks t
        where t.client_id = target and t.workspace_id = c.workspace_id and t.deleted_at is null and t.completed_at is not null
      union all
      select m.last_message_at from public.mail_threads m
        where m.client_id = target and m.workspace_id = c.workspace_id
    ) s
  )
  where c.id = target;
end;
$$;

create or replace function private.recompute_person_activity(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Members may execute this (a missing grant crashed the Postgres 17 image, 20261207500000); they are refused
  -- here unless the call comes from a trigger on their own write. The server and migrations may call it.
  if pg_catalog.pg_trigger_depth() = 0 and coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  update public.people p set last_activity_at = (
    select max(least(s.at, now())) from (
      select a.occurred_at as at from public.activities a
        where a.person_id = target and a.workspace_id = p.workspace_id and a.deleted_at is null
      union all
      select t.completed_at from public.tasks t
        where t.person_id = target and t.workspace_id = p.workspace_id and t.deleted_at is null and t.completed_at is not null
    ) s
  )
  where p.id = target;
end;
$$;

revoke all on function private.recompute_client_activity(uuid) from public, anon;
revoke all on function private.recompute_person_activity(uuid) from public, anon;
grant execute on function private.recompute_client_activity(uuid) to authenticated, service_role;
grant execute on function private.recompute_person_activity(uuid) to authenticated, service_role;

-- After a change that can take activity away (or move it), recompute the records it was and is on.
create or replace function private.recompute_after_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else '{}'::jsonb end;
  now_ jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else '{}'::jsonb end;
  target uuid;
begin
  for target in
    select distinct v::uuid from unnest(array[was ->> 'client_id', now_ ->> 'client_id']) v where v is not null
  loop
    perform private.recompute_client_activity(target);
  end loop;
  for target in
    select distinct v::uuid from unnest(array[was ->> 'person_id', now_ ->> 'person_id']) v where v is not null
  loop
    perform private.recompute_person_activity(target);
  end loop;
  return null;
end;
$$;

create trigger activities_recompute_last_activity
  after update of deleted_at, occurred_at, client_id, person_id, matter_id or delete on public.activities
  for each row execute function private.recompute_after_change();
create trigger tasks_recompute_last_activity
  after update of completed_at, deleted_at, client_id, person_id, matter_id or delete on public.tasks
  for each row execute function private.recompute_after_change();
create trigger mail_threads_recompute_last_activity
  after update of client_id, last_message_at or delete on public.mail_threads
  for each row execute function private.recompute_after_change();

-- ───────────────────────────── 5. links stay in the firm ─────────────────────────────
create or replace function private.link_to_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matter_id is not null then
    select m.client_id into new.client_id from public.matters m
    where m.id = new.matter_id and m.workspace_id = new.workspace_id;
  elsif new.client_id is null and new.person_id is not null then
    select p.client_id into new.client_id from public.people p
    where p.id = new.person_id and p.workspace_id = new.workspace_id;
  end if;
  return new;
end;
$$;
