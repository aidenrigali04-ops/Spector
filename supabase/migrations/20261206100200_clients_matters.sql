-- Clients, matters, matter teams and access levels (foundation skeleton, F3).
--
-- One function decides every matter read: private.can_read_matter. Row-level security on matters, their
-- teams, filed checks and the audit log is built on it, so an ethical wall is enforced in the database.
-- Walled means the team only, owners and admins included. Changes to clients, matters, teams, access and
-- filing are written to the audit log by triggers, so no code path can skip them.

-- ───────────────────────────── enums ─────────────────────────────
create type public.client_kind as enum ('person', 'organization');
create type public.matter_access as enum ('open', 'team', 'walled');
create type public.matter_team_role as enum ('lead', 'member');

-- ───────────────────────────── tables ─────────────────────────────
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  kind public.client_kind not null,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);
create unique index clients_workspace_name_idx on public.clients (workspace_id, lower(name));
create index clients_created_by_idx on public.clients (created_by);

create table public.matters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null references public.clients (id),
  name text not null check (length(name) between 1 and 200),
  access public.matter_access not null default 'team',
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);
create index matters_workspace_id_idx on public.matters (workspace_id);
create index matters_client_id_idx on public.matters (client_id);
create index matters_created_by_idx on public.matters (created_by);

create table public.matter_team (
  matter_id uuid not null references public.matters (id) on delete cascade,
  workspace_id uuid not null,
  user_id uuid not null references auth.users (id),
  role public.matter_team_role not null default 'member',
  added_by uuid not null default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (matter_id, user_id)
);
create index matter_team_user_id_idx on public.matter_team (user_id);

alter table public.verification_runs
  add column run_ref text unique,
  add column mode text check (mode in ('quick', 'thorough')),
  add column pasted boolean not null default false,
  add column matter_id uuid references public.matters (id) on delete set null,
  add column filed_by uuid references auth.users (id),
  add column filed_at timestamptz;
create index verification_runs_matter_id_idx on public.verification_runs (matter_id);
create index verification_runs_filed_by_idx on public.verification_runs (filed_by);

-- ───────────────────────────── the one read rule ─────────────────────────────
-- The caller is a member of the matter's firm and: the matter is open, or they are on its team, or it is
-- team-only and they are the firm's owner or an admin. Walled: the team only.
create or replace function private.can_read_matter(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
      )
  );
$$;

-- A client is readable by a firm member when it has no matters yet, or at least one they can read.
create or replace function private.can_read_client(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.clients x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = c
      and (
        not exists (select 1 from public.matters mm where mm.client_id = x.id)
        or exists (select 1 from public.matters mm where mm.client_id = x.id and private.can_read_matter(mm.id))
      )
  );
$$;

-- Managing a matter (its team and access): readable, and its team's lead or the firm's owner or an admin.
create or replace function private.can_manage_matter(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_matter(m) and exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        wm.role in ('owner', 'admin')
        or exists (
          select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id and t.role = 'lead'
        )
      )
  );
$$;

-- Creating clients and matters: the firm's owner, admins and attorneys.
create or replace function private.can_create_in_firm(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members wm
    join public.workspaces w on w.id = wm.workspace_id and w.kind = 'org'
    where wm.workspace_id = ws and wm.user_id = (select auth.uid()) and wm.role in ('owner', 'admin', 'attorney')
  );
$$;

-- A check: filed, readable with its matter; unfiled, only by the person who ran it.
create or replace function private.can_read_run(r uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.verification_runs x
    where x.id = r
      and case
        when x.matter_id is not null then private.can_read_matter(x.matter_id)
        else x.created_by = (select auth.uid()) and private.is_workspace_member(x.workspace_id)
      end
  );
$$;

create or replace function private.can_read_citation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.citations x where x.id = c and private.can_read_run(x.run_id));
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'can_read_matter(uuid)', 'can_read_client(uuid)', 'can_manage_matter(uuid)', 'can_create_in_firm(uuid)',
    'can_read_run(uuid)', 'can_read_citation(uuid)'
  ]
  loop
    execute format('revoke all on function private.%s from public', f);
    execute format('grant execute on function private.%s to authenticated, service_role', f);
  end loop;
end;
$$;

-- ───────────────────────────── integrity triggers ─────────────────────────────
-- A matter's client is in its firm, and a matter never moves to another client or firm.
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
  if not exists (select 1 from public.clients c where c.id = new.client_id and c.workspace_id = new.workspace_id) then
    raise exception 'client % is not in workspace %', new.client_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger matters_check_client
  before insert or update on public.matters
  for each row execute function private.check_matter_client();

-- A matter's creator leads its team.
create or replace function private.add_matter_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by)
  values (new.id, new.workspace_id, new.created_by, 'lead', new.created_by);
  return new;
end;
$$;

-- Team rows take the matter's firm, and only the firm's members join a team.
create or replace function private.check_matter_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
  if not exists (
    select 1 from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.user_id = new.user_id
  ) then
    raise exception 'user % is not a member of the matter''s firm', new.user_id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger matter_team_check
  before insert or update on public.matter_team
  for each row execute function private.check_matter_team();

-- A matter always has a lead. (Deleting the matter itself takes its team with it.)
create or replace function private.keep_a_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'lead'
    and (tg_op = 'DELETE' or new.role <> 'lead' or new.matter_id <> old.matter_id)
    and exists (select 1 from public.matters m where m.id = old.matter_id)
    and not exists (
      select 1 from public.matter_team t
      where t.matter_id = old.matter_id and t.user_id <> old.user_id and t.role = 'lead'
    )
  then
    raise exception 'A matter needs at least one lead.' using errcode = 'check_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger matter_team_keep_a_lead
  before update or delete on public.matter_team
  for each row execute function private.keep_a_lead();

-- A check is filed only to a matter in its own firm; filing stamps who and when.
create or replace function private.check_run_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matter_id is not null and not exists (
    select 1 from public.matters m where m.id = new.matter_id and m.workspace_id = new.workspace_id
  ) then
    raise exception 'matter % is not in workspace %', new.matter_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  if tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id then
    if new.matter_id is null then
      new.filed_by := null;
      new.filed_at := null;
    else
      new.filed_by := coalesce((select auth.uid()), new.filed_by, new.created_by);
      new.filed_at := now();
    end if;
  end if;
  return new;
end;
$$;

create trigger verification_runs_check_matter
  before insert or update of matter_id, workspace_id on public.verification_runs
  for each row execute function private.check_run_matter();

-- ───────────────────────────── audit triggers ─────────────────────────────
-- The actor is the signed-in person; a server write (the seed) falls back to the row's author.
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
      elsif tg_op = 'DELETE' then
        -- A team removed with its matter is not a person being taken off a team.
        if exists (select 1 from public.matters m where m.id = old.matter_id) then
          insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
          values (old.workspace_id, coalesce((select auth.uid()), old.added_by), 'matter_team_removed', old.matter_id, old.user_id,
                  jsonb_build_object('role', old.role));
        end if;
      end if;
    when 'verification_runs' then
      if new.matter_id is not null and new.matter_id is distinct from old.matter_id then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, run_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.filed_by, new.created_by), 'check_filed', new.matter_id, new.id,
                jsonb_build_object('document_name', new.document_name, 'from_matter_id', old.matter_id));
      end if;
  end case;
  return null;
end;
$$;

-- Trigger names fire in name order: "matters_audit" before "matters_lead", so the trail reads
-- "matter created" then "lead added".
create trigger clients_audit after insert on public.clients
  for each row execute function private.audit_change();
create trigger matters_audit after insert or update of access on public.matters
  for each row execute function private.audit_change();
create trigger matters_lead after insert on public.matters
  for each row execute function private.add_matter_lead();
create trigger matter_team_audit after insert or delete on public.matter_team
  for each row execute function private.audit_change();
create trigger verification_runs_audit after update of matter_id on public.verification_runs
  for each row execute function private.audit_change();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.clients enable row level security;
alter table public.matters enable row level security;
alter table public.matter_team enable row level security;
revoke all on public.clients, public.matters, public.matter_team from anon;

-- clients: no update or delete through the API in this slice.
create policy clients_select on public.clients for select to authenticated
  using ((select private.can_read_client(id)));
create policy clients_insert on public.clients for insert to authenticated
  with check ((select private.can_create_in_firm(workspace_id)) and created_by = (select auth.uid()));

-- matters: no delete through the API. The integrity trigger keeps client, firm and author fixed.
create policy matters_select on public.matters for select to authenticated
  using ((select private.can_read_matter(id)));
create policy matters_insert on public.matters for insert to authenticated
  with check ((select private.can_create_in_firm(workspace_id)) and created_by = (select auth.uid()));
create policy matters_update on public.matters for update to authenticated
  using ((select private.can_manage_matter(id)))
  with check (true);

create policy matter_team_select on public.matter_team for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy matter_team_insert on public.matter_team for insert to authenticated
  with check ((select private.can_manage_matter(matter_id)));
create policy matter_team_update on public.matter_team for update to authenticated
  using ((select private.can_manage_matter(matter_id)))
  with check ((select private.can_manage_matter(matter_id)));
create policy matter_team_delete on public.matter_team for delete to authenticated
  using ((select private.can_manage_matter(matter_id)));

-- Checks: filed ones follow their matter, unfiled ones their author. Replaces the workspace-wide policies.
drop policy verification_runs_member_all on public.verification_runs;
drop policy citations_member_all on public.citations;
drop policy check_results_member_all on public.check_results;
drop policy run_events_select_member on public.run_events;

-- Row columns, not can_read_run(id): INSERT … RETURNING must see a row the statement has just written.
create policy verification_runs_select on public.verification_runs for select to authenticated
  using (
    case
      when matter_id is not null then (select private.can_read_matter(matter_id))
      else created_by = (select auth.uid()) and (select private.is_workspace_member(workspace_id))
    end
  );
create policy verification_runs_insert on public.verification_runs for insert to authenticated
  with check (
    (select private.is_workspace_member(workspace_id))
    and (matter_id is null or (select private.can_read_matter(matter_id)))
  );
create policy verification_runs_update on public.verification_runs for update to authenticated
  using ((select private.can_read_run(id)))
  with check (matter_id is null or (select private.can_read_matter(matter_id)));
create policy verification_runs_delete on public.verification_runs for delete to authenticated
  using (created_by = (select auth.uid()));

create policy citations_select on public.citations for select to authenticated
  using ((select private.can_read_run(run_id)));
create policy citations_insert on public.citations for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)) and (select private.can_read_run(run_id)));
create policy citations_update on public.citations for update to authenticated
  using ((select private.can_read_run(run_id)))
  with check ((select private.can_read_run(run_id)));
create policy citations_delete on public.citations for delete to authenticated
  using ((select private.can_read_run(run_id)));

create policy check_results_select on public.check_results for select to authenticated
  using ((select private.can_read_citation(citation_id)));
create policy check_results_insert on public.check_results for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)) and (select private.can_read_citation(citation_id)));
create policy check_results_update on public.check_results for update to authenticated
  using ((select private.can_read_citation(citation_id)))
  with check ((select private.can_read_citation(citation_id)));
create policy check_results_delete on public.check_results for delete to authenticated
  using ((select private.can_read_citation(citation_id)));

create policy run_events_select on public.run_events for select to authenticated
  using ((select private.can_read_run(run_id)));

-- The audit log: matter rows follow the matter, client rows the client, the rest stay with the actor and
-- the firm's owner and admins.
drop policy audit_select on public.audit_events;
create policy audit_select on public.audit_events for select to authenticated
  using (
    case
      when matter_id is not null then (select private.can_read_matter(matter_id))
      when client_id is not null then (select private.can_read_client(client_id))
      else actor_id = (select auth.uid()) or (select private.is_workspace_admin(workspace_id))
    end
  );
