-- Firm people and the audit log (foundation skeleton, F1).
--
-- A firm is a workspace of kind 'org'. People at the same firm can read each other's profiles (names
-- on teams and in activity). The audit log is append-only: database triggers write the firm's changes
-- (clients, matters, teams, filing; F3), and the app writes only sign-in and sign-out, as the person.

-- ───────────────────────────── colleagues ─────────────────────────────
create or replace function private.shares_firm(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members me
    join public.workspaces w on w.id = me.workspace_id and w.kind = 'org'
    join public.workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = (select auth.uid()) and them.user_id = other
  );
$$;

revoke all on function private.shares_firm(uuid) from public;
grant execute on function private.shares_firm(uuid) to authenticated, service_role;

create policy profiles_select_firm on public.profiles for select to authenticated
  using ((select private.shares_firm(id)));

-- ───────────────────────────── audit log ─────────────────────────────
-- The subject ids carry no foreign keys, so a row outlives the client, matter, run or person it names.
create table public.audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id),
  actor_id uuid not null references auth.users (id),
  action text not null check (action in (
    'signed_in', 'signed_out', 'client_created', 'matter_created', 'matter_access_changed',
    'matter_team_added', 'matter_team_removed', 'check_filed'
  )),
  client_id uuid,
  matter_id uuid,
  run_id uuid,
  subject_user_id uuid,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index audit_events_matter_idx on public.audit_events (matter_id, at desc);
create index audit_events_workspace_idx on public.audit_events (workspace_id, at desc);
create index audit_events_actor_id_idx on public.audit_events (actor_id);

create trigger audit_events_no_update
  before update on public.audit_events
  for each row execute function private.forbid_update();
create trigger audit_events_no_delete
  before delete on public.audit_events
  for each row execute function private.forbid_update();
create trigger audit_events_no_truncate
  before truncate on public.audit_events
  for each statement execute function private.forbid_update();

alter table public.audit_events enable row level security;
revoke all on public.audit_events from anon;

-- The app writes sign-in and sign-out only, as the signed-in person, in a firm they belong to.
create policy audit_insert_session on public.audit_events for insert to authenticated
  with check (
    action in ('signed_in', 'signed_out')
    and actor_id = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
    and client_id is null and matter_id is null and run_id is null and subject_user_id is null
  );

-- Your own rows, or every row of a firm you own or administer. (F3 adds client and matter rows.)
create policy audit_select on public.audit_events for select to authenticated
  using (actor_id = (select auth.uid()) or (select private.is_workspace_admin(workspace_id)));
