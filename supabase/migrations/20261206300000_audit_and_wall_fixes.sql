-- Review fixes for clients, matters and the audit log (foundation skeleton, F1–F3 fix round 1).
--
-- 1. Every team and filing change leaves an audit row: team role changes, a check filed when it is
--    created, and a check taken out of a matter (on that matter's own trail). A team row never moves to
--    another person or matter: that is a removal and an addition.
-- 2. A client's name is unique only among the clients the person can read, so a walled client's name is
--    neither blocked nor confirmed.
-- 4. Members no longer append run events; the server writes them.
-- 5. A matter is created only under a client the person can read; a hidden client and a missing one fail
--    the same way.
-- 6. A filing row no longer names the matter the check came from.
-- 7. The server sets an audit row's time, and sign-in rows carry no detail.

-- ───────────────────────────── 1. audit actions ─────────────────────────────
alter table public.audit_events drop constraint audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (action in (
  'signed_in', 'signed_out', 'client_created', 'matter_created', 'matter_access_changed',
  'matter_team_added', 'matter_team_removed', 'matter_team_role_changed', 'check_filed', 'check_unfiled'
));

-- A team row keeps its matter and person.
create or replace function private.forbid_team_move()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.matter_id is distinct from old.matter_id or new.user_id is distinct from old.user_id then
    raise exception 'a team row cannot move to another matter or person' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger matter_team_no_move
  before update on public.matter_team
  for each row execute function private.forbid_team_move();

create or replace function private.audit_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  case tg_table_name
    when 'clients' then
      insert into public.audit_events (workspace_id, actor_id, action, client_id, detail)
      values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'client_created', new.id,
              jsonb_build_object('name', new.name));
    when 'matters' then
      if tg_op = 'INSERT' then
        insert into public.audit_events (workspace_id, actor_id, action, client_id, matter_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'matter_created', new.client_id, new.id,
                jsonb_build_object('access', new.access));
      elsif new.access is distinct from old.access then
        insert into public.audit_events (workspace_id, actor_id, action, client_id, matter_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'matter_access_changed', new.client_id, new.id,
                jsonb_build_object('from', old.access, 'to', new.access));
      end if;
    when 'matter_team' then
      if tg_op = 'INSERT' then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.added_by), 'matter_team_added', new.matter_id, new.user_id,
                jsonb_build_object('role', new.role));
      elsif tg_op = 'UPDATE' then
        if new.role is distinct from old.role then
          insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
          values (new.workspace_id, coalesce((select auth.uid()), new.added_by), 'matter_team_role_changed', new.matter_id,
                  new.user_id, jsonb_build_object('from', old.role, 'to', new.role));
        end if;
      else
        -- A team removed with its matter is not a person being taken off a team.
        if exists (select 1 from public.matters m where m.id = old.matter_id) then
          insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
          values (old.workspace_id, coalesce((select auth.uid()), old.added_by), 'matter_team_removed', old.matter_id, old.user_id,
                  jsonb_build_object('role', old.role));
        end if;
      end if;
    when 'verification_runs' then
      -- Taken out of a matter: on that matter's own trail. Filed: on the new matter's trail, naming no other matter.
      if tg_op = 'UPDATE' and old.matter_id is not null and new.matter_id is distinct from old.matter_id
        and exists (select 1 from public.matters m where m.id = old.matter_id)
      then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, run_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'check_unfiled', old.matter_id, new.id,
                jsonb_build_object('document_name', new.document_name));
      end if;
      if new.matter_id is not null and (tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id) then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, run_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.filed_by, new.created_by), 'check_filed', new.matter_id, new.id,
                jsonb_build_object('document_name', new.document_name));
      end if;
  end case;
  return null;
end;
$$;

drop trigger matter_team_audit on public.matter_team;
create trigger matter_team_audit after insert or update or delete on public.matter_team
  for each row execute function private.audit_change();

drop trigger verification_runs_audit on public.verification_runs;
create trigger verification_runs_audit after insert or update of matter_id on public.verification_runs
  for each row execute function private.audit_change();

-- ───────────────────────────── 2. client names ─────────────────────────────
drop index public.clients_workspace_name_idx;
create index clients_workspace_name_idx on public.clients (workspace_id, lower(name));

-- Security invoker on purpose: it sees only the clients the person can read, so a walled client's name
-- neither blocks nor confirms. (The server, with no RLS, sees every client.)
create or replace function private.client_name_free()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.clients c
    where c.workspace_id = new.workspace_id and lower(c.name) = lower(new.name) and c.id <> new.id
  ) then
    raise exception 'a client named % already exists', new.name using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

create trigger clients_name_free
  before insert or update of name, workspace_id on public.clients
  for each row execute function private.client_name_free();

-- ───────────────────────────── 4. run events ─────────────────────────────
drop policy run_events_insert_member on public.run_events;

-- ───────────────────────────── 5. matters under readable clients ─────────────────────────────
-- For a signed-in person, a client they can't read and one that doesn't exist give the same error.
create or replace function private.check_matter_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    new.client_id is distinct from old.client_id
    or new.workspace_id is distinct from old.workspace_id
    or new.created_by is distinct from old.created_by
  ) then
    raise exception 'a matter cannot move to another client or firm' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' and (select auth.uid()) is not null and not private.can_read_client(new.client_id) then
    raise exception 'client % is not in workspace %', new.client_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  if not exists (select 1 from public.clients c where c.id = new.client_id and c.workspace_id = new.workspace_id) then
    raise exception 'client % is not in workspace %', new.client_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

drop policy matters_insert on public.matters;
create policy matters_insert on public.matters for insert to authenticated
  with check (
    (select private.can_create_in_firm(workspace_id))
    and created_by = (select auth.uid())
    and (select private.can_read_client(client_id))
  );

-- ───────────────────────────── 7. audit time and detail ─────────────────────────────
create or replace function private.stamp_audit()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.at := now();
  if new.action in ('signed_in', 'signed_out') then
    new.detail := '{}'::jsonb;
  end if;
  return new;
end;
$$;

create trigger audit_events_stamp
  before insert on public.audit_events
  for each row execute function private.stamp_audit();
