-- Spector foundation schema (PLAN.md §5).
--
-- Tenancy model: every user row lives in a workspace (personal or org). Row-level security is
-- enabled on every table from the first migration. Child tables carry a denormalized workspace_id,
-- set by trigger from the parent (never trusted from the client), so every policy is one cheap
-- membership check. Legal sources (opinions, statutes) are shared, read-only to users, and written
-- only by the server (service role).

create extension if not exists vector with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ───────────────────────────── enums ─────────────────────────────
create type public.workspace_kind as enum ('personal', 'org');
create type public.member_role as enum ('owner', 'admin', 'member');
create type public.space_kind as enum ('course', 'matter');
create type public.persona as enum ('student', 'lawyer');
create type public.study_mode as enum ('learn', 'work');
create type public.message_role as enum ('user', 'assistant', 'system');
create type public.run_status as enum ('queued', 'running', 'completed', 'failed');
create type public.badge as enum ('verified', 'caution', 'unverified', 'out_of_coverage');
create type public.check_kind as enum (
  'existence', 'metadata', 'pin_cite', 'quote_fidelity', 'proposition_support', 'treatment'
);
create type public.check_outcome as enum (
  'pass', 'not_applicable', 'warn', 'uncertain', 'fail', 'out_of_coverage'
);
create type public.check_performer as enum ('code', 'auditor_model', 'tiebreaker_model', 'treatment_graph');
create type public.source_kind as enum (
  'opinion', 'statute', 'regulation', 'court_rule', 'user_document', 'record'
);

-- Spector-branded model ids only. Provider model names never reach the database.
create domain public.spector_model as text
  check (value in ('auto', 'lyxe', 'fyse', 'sylis', 'anton-3'));

-- ───────────────────────────── helpers ─────────────────────────────
create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ───────────────────────────── identity & tenancy ─────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  persona public.persona not null default 'student',
  default_mode public.study_mode not null default 'learn',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  kind public.workspace_kind not null,
  name text not null check (length(name) between 1 and 200),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
-- Exactly one personal workspace per user.
create unique index workspaces_one_personal_per_user on public.workspaces (created_by) where kind = 'personal';

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_id_idx on public.workspace_members (user_id);

-- Membership checks used by every policy. SECURITY DEFINER so policies on workspace_members do not
-- recurse; search_path is pinned so the function cannot be hijacked.
create or replace function private.is_workspace_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_workspace_admin(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin')
  );
$$;

revoke all on function private.is_workspace_member(uuid) from public;
revoke all on function private.is_workspace_admin(uuid) from public;
grant execute on function private.is_workspace_member(uuid) to authenticated, service_role;
grant execute on function private.is_workspace_admin(uuid) to authenticated, service_role;

-- The creator of any workspace becomes its owner.
create or replace function private.add_workspace_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role)
  values (new.id, new.created_by, 'owner');
  return new;
end;
$$;

create trigger workspaces_add_owner
  after insert on public.workspaces
  for each row execute function private.add_workspace_owner();

-- Every new user gets a profile and a personal workspace (their Case Vault lives here).
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));

  insert into public.workspaces (kind, name, created_by)
  values ('personal', 'Personal', new.id);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- ───────────────────────────── spaces & conversations ─────────────────────────────
create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.space_kind not null,
  name text not null check (length(name) between 1 and 200),
  jurisdiction text,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index spaces_workspace_id_idx on public.spaces (workspace_id);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete set null,
  title text,
  spector_model public.spector_model not null default 'auto',
  mode public.study_mode not null default 'work',
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_workspace_id_idx on public.conversations (workspace_id, updated_at desc);
create index conversations_space_id_idx on public.conversations (space_id);

create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function private.set_updated_at();

-- A conversation's space must be in the same workspace (no cross-tenant links).
create or replace function private.check_conversation_space()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.space_id is not null and not exists (
    select 1 from public.spaces s where s.id = new.space_id and s.workspace_id = new.workspace_id
  ) then
    raise exception 'space % is not in workspace %', new.space_id, new.workspace_id
      using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger conversations_check_space
  before insert or update of space_id, workspace_id on public.conversations
  for each row execute function private.check_conversation_space();

-- Messages form a tree (parent_id) so edit/regenerate create branches.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  parent_id uuid references public.messages (id) on delete cascade,
  role public.message_role not null,
  content jsonb not null,
  spector_model public.spector_model,
  run_id uuid,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);
create index messages_parent_id_idx on public.messages (parent_id);
create index messages_workspace_id_idx on public.messages (workspace_id);

-- ───────────────────────────── shared legal sources ─────────────────────────────
-- Public legal text cached from CourtListener / CAP / GovInfo. Read-only to users.
create table public.sources (
  id uuid primary key default gen_random_uuid(),
  kind public.source_kind not null,
  provider text not null,
  external_id text not null,
  citation text,
  case_name text,
  court text,
  jurisdiction text,
  decided_on date,
  url text,
  text text,
  content_sha256 text,
  fetched_at timestamptz not null default now(),
  unique (provider, external_id)
);
create index sources_citation_idx on public.sources (citation);

create table public.passages (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.sources (id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  page integer check (page > 0),
  paragraph integer check (paragraph > 0),
  text text not null,
  unique (source_id, ordinal)
);

-- ───────────────────────────── verification ─────────────────────────────
create table public.verification_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  space_id uuid references public.spaces (id) on delete set null,
  task text not null check (task in ('cite_check', 'answer', 'research', 'draft', 'brief', 'grade')),
  spector_model public.spector_model not null,
  status public.run_status not null default 'queued',
  document_name text,
  summary jsonb,
  created_by uuid not null default auth.uid() references auth.users (id),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index verification_runs_workspace_idx on public.verification_runs (workspace_id, started_at desc);
create index verification_runs_space_id_idx on public.verification_runs (space_id);

create table public.citations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.verification_runs (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  raw_text text not null,
  span_start integer,
  span_end integer,
  volume text,
  reporter text,
  page text,
  pin_cite text,
  case_name text,
  year text,
  court text,
  quoted_text text,
  proposition text,
  source_id uuid references public.sources (id) on delete set null,
  badge public.badge,
  badge_reasons text[] not null default '{}',
  created_at timestamptz not null default now(),
  check (span_end is null or span_start is null or span_end >= span_start)
);
create index citations_run_id_idx on public.citations (run_id);
create index citations_source_id_idx on public.citations (source_id);
create index citations_workspace_id_idx on public.citations (workspace_id);

-- A check may run more than once; the app keeps every result and takes the worst (PLAN.md §3.4).
create table public.check_results (
  id uuid primary key default gen_random_uuid(),
  citation_id uuid not null references public.citations (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.check_kind not null,
  outcome public.check_outcome not null,
  performed_by public.check_performer not null,
  reason text not null,
  evidence_passage_id uuid references public.passages (id) on delete set null,
  evidence_text text,
  diff text,
  created_at timestamptz not null default now()
);
create index check_results_citation_id_idx on public.check_results (citation_id);
create index check_results_evidence_passage_id_idx on public.check_results (evidence_passage_id);
create index check_results_workspace_id_idx on public.check_results (workspace_id);

-- Append-only event log: live panel, audit trail, AI-use certification, eval data.
create table public.run_events (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.verification_runs (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  seq integer not null check (seq >= 0),
  type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (run_id, seq)
);
create index run_events_workspace_id_idx on public.run_events (workspace_id);

create or replace function private.forbid_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end;
$$;

create trigger run_events_append_only
  before update on public.run_events
  for each row execute function private.forbid_update();

-- ───────────────────────────── denormalized workspace_id ─────────────────────────────
-- Children inherit workspace_id from their parent. Whatever the client sends is overwritten.
create or replace function private.inherit_workspace_id()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parent_ws uuid;
begin
  case tg_table_name
    when 'messages' then
      select c.workspace_id into parent_ws from public.conversations c where c.id = new.conversation_id;
    when 'citations' then
      select r.workspace_id into parent_ws from public.verification_runs r where r.id = new.run_id;
    when 'run_events' then
      select r.workspace_id into parent_ws from public.verification_runs r where r.id = new.run_id;
    when 'check_results' then
      select c.workspace_id into parent_ws from public.citations c where c.id = new.citation_id;
  end case;
  new.workspace_id := parent_ws;
  return new;
end;
$$;

create trigger messages_inherit_ws before insert or update of conversation_id, workspace_id on public.messages
  for each row execute function private.inherit_workspace_id();
create trigger citations_inherit_ws before insert or update of run_id, workspace_id on public.citations
  for each row execute function private.inherit_workspace_id();
create trigger run_events_inherit_ws before insert on public.run_events
  for each row execute function private.inherit_workspace_id();
create trigger check_results_inherit_ws before insert or update of citation_id, workspace_id on public.check_results
  for each row execute function private.inherit_workspace_id();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.spaces enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.sources enable row level security;
alter table public.passages enable row level security;
alter table public.verification_runs enable row level security;
alter table public.citations enable row level security;
alter table public.check_results enable row level security;
alter table public.run_events enable row level security;

-- Anonymous visitors get nothing from the database; the public checker runs server-side.
revoke all on all tables in schema public from anon;

-- profiles: your own only
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- workspaces
-- The creator clause lets INSERT … RETURNING see the new row before the owner trigger has run.
create policy workspaces_select_member on public.workspaces for select to authenticated
  using (created_by = (select auth.uid()) or (select private.is_workspace_member(id)));
create policy workspaces_insert_org on public.workspaces for insert to authenticated
  with check (kind = 'org' and created_by = (select auth.uid()));
create policy workspaces_update_admin on public.workspaces for update to authenticated
  using ((select private.is_workspace_admin(id))) with check ((select private.is_workspace_admin(id)));
create policy workspaces_delete_org_owner on public.workspaces for delete to authenticated
  using (kind = 'org' and created_by = (select auth.uid()));

-- workspace_members: members see the roster; admins manage it
create policy members_select on public.workspace_members for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
-- Ownership is never granted, changed or removed through the API (owner transfer is a server flow).
create policy members_insert_admin on public.workspace_members for insert to authenticated
  with check (role <> 'owner' and (select private.is_workspace_admin(workspace_id)));
create policy members_update_admin on public.workspace_members for update to authenticated
  using (role <> 'owner' and (select private.is_workspace_admin(workspace_id)))
  with check (role <> 'owner' and (select private.is_workspace_admin(workspace_id)));
create policy members_delete_admin_or_self on public.workspace_members for delete to authenticated
  using (
    role <> 'owner'
    and ((select private.is_workspace_admin(workspace_id)) or user_id = (select auth.uid()))
  );

-- Tenant tables: full access for members of the owning workspace.
do $$
declare
  t text;
begin
  foreach t in array array['spaces', 'conversations', 'messages', 'verification_runs', 'citations', 'check_results']
  loop
    execute format(
      'create policy %1$s_member_all on public.%1$I for all to authenticated
         using ((select private.is_workspace_member(workspace_id)))
         with check ((select private.is_workspace_member(workspace_id)))', t);
  end loop;
end;
$$;

-- Authorship cannot be forged: rows a user creates are stamped as theirs. (Assistant messages and
-- server-run verification are written with the service role, which bypasses RLS.)
do $$
declare
  t text;
begin
  foreach t in array array['spaces', 'conversations', 'messages', 'verification_runs']
  loop
    execute format(
      'create policy %1$s_insert_as_self on public.%1$I as restrictive for insert to authenticated
         with check (created_by = (select auth.uid()))', t);
  end loop;
end;
$$;

-- run_events: members can read and append; nobody can edit or delete individual events.
create policy run_events_select_member on public.run_events for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy run_events_insert_member on public.run_events for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)));

-- Shared legal sources: readable by signed-in users, written only by the server.
create policy sources_read on public.sources for select to authenticated using (true);
create policy passages_read on public.passages for select to authenticated using (true);
