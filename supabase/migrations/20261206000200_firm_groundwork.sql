-- Phase 0 groundwork (Product Development Plan, Phase 0): the firm and its people, the audit log,
-- the AI work log, minimal clients and matters, and a synthetic mailbox.
--
-- The audit log and the AI work log are append-only for everyone, the server included. They outlive
-- the people they mention, so they keep names as they were at the time instead of cascading from
-- users. A workspace with history cannot be deleted; closing a firm's account will be its own
-- retention flow (Phase 1).
--
-- Clients and matters are deliberately minimal. Phase 1 adds matter access (open to the firm, team
-- only, walled), matter teams and ethical walls on top of these tables.

-- ───────────────────────────── people ─────────────────────────────
alter table public.profiles
  add column email text,
  add column title text check (title is null or length(title) between 1 and 120);

update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;

-- New users also get their email and, when whoever invited them supplied one, their job title.
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, email, title)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    new.email,
    nullif(new.raw_user_meta_data ->> 'title', '')
  );

  insert into public.workspaces (kind, name, created_by)
  values ('personal', 'Personal', new.id);

  return new;
end;
$$;

-- A profile's email always follows the sign-in email.
create or replace function private.sync_profile_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.sync_profile_email();

-- People edit their own name and title; the email column is theirs to read, not to set.
revoke update on public.profiles from authenticated;
grant update (display_name, title, persona, default_mode) on public.profiles to authenticated;

-- Colleagues: anyone who shares a workspace with you can see your name, title and email.
create or replace function private.shares_workspace_with(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members mine
    join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = other
  );
$$;
revoke all on function private.shares_workspace_with(uuid) from public;
grant execute on function private.shares_workspace_with(uuid) to authenticated, service_role;

create policy profiles_select_colleague on public.profiles for select to authenticated
  using (private.shares_workspace_with(id));

-- ───────────────────────────── the firm ─────────────────────────────
-- The firm's time zone dates its deadlines and calendar. The app validates the name against the
-- IANA list; the database only checks the shape.
alter table public.workspaces
  add column timezone text not null default 'America/New_York'
    check (timezone ~ '^[A-Za-z]+(/[A-Za-z0-9_+\-]+){0,2}$');

-- Admins rename the firm and set its time zone; nothing else about a workspace changes after creation.
revoke update on public.workspaces from authenticated;
grant update (name, timezone) on public.workspaces to authenticated;

-- A membership row can change its role and nothing else.
revoke update on public.workspace_members from authenticated;
grant update (role) on public.workspace_members to authenticated;

-- ───────────────────────────── audit log ─────────────────────────────
create table public.audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id),
  -- Who did it, with their name and email as they were. No foreign key, so the record survives
  -- the person leaving. A null actor is Specter itself.
  actor_id uuid,
  actor_label text not null check (length(actor_label) between 1 and 200),
  actor_email text,
  -- Dotted and lower case, from general to specific: auth.signed_in, member.role_changed, ai.run.
  action text not null check (action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  target_type text,
  target_id text,
  -- One sentence a partner can read without looking anything up.
  summary text not null check (length(summary) between 1 and 500),
  details jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text check (user_agent is null or length(user_agent) <= 500),
  created_at timestamptz not null default now()
);
create index audit_events_workspace_created_idx on public.audit_events (workspace_id, created_at desc, id desc);
create index audit_events_actor_created_idx on public.audit_events (actor_id, created_at desc) where actor_id is not null;

create trigger audit_events_append_only
  before update or delete on public.audit_events
  for each row execute function private.forbid_update();
create trigger audit_events_no_truncate
  before truncate on public.audit_events
  for each statement execute function private.forbid_update();

-- Writes one event as the signed-in user, or as `fallback_actor` when the server writes on
-- someone's behalf, or as Specter when there is neither.
create or replace function private.audit(
  ws uuid,
  action text,
  summary text,
  target_type text default null,
  target_id text default null,
  details jsonb default '{}'::jsonb,
  fallback_actor uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := coalesce((select auth.uid()), fallback_actor);
  actor_name text;
  actor_mail text;
begin
  select coalesce(nullif(p.display_name, ''), p.email), p.email into actor_name, actor_mail
  from public.profiles p where p.id = actor;

  insert into public.audit_events
    (workspace_id, actor_id, actor_label, actor_email, action, summary, target_type, target_id, details)
  values (
    ws, actor,
    coalesce(actor_name, case when actor is null then 'Specter' else 'Former member' end),
    actor_mail, action, summary, target_type, target_id, coalesce(details, '{}'::jsonb)
  );
end;
$$;
revoke all on function private.audit(uuid, text, text, text, text, jsonb, uuid) from public;

-- Firm workspaces: created, renamed, time zone changed. Personal workspaces are not audited.
create or replace function private.audit_workspace()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'org' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.audit(new.id, 'firm.created', format('Created %s', new.name),
      'workspace', new.id::text, '{}'::jsonb, new.created_by);
  else
    if new.name is distinct from old.name then
      perform private.audit(new.id, 'firm.renamed', format('Renamed the firm from %s to %s', old.name, new.name),
        'workspace', new.id::text, jsonb_build_object('from', old.name, 'to', new.name));
    end if;
    if new.timezone is distinct from old.timezone then
      perform private.audit(new.id, 'firm.timezone_changed',
        format('Changed the firm''s time zone from %s to %s', old.timezone, new.timezone),
        'workspace', new.id::text, jsonb_build_object('from', old.timezone, 'to', new.timezone));
    end if;
  end if;
  return null;
end;
$$;

create trigger workspaces_audit
  after insert or update of name, timezone on public.workspaces
  for each row execute function private.audit_workspace();

-- Firm membership: added, role changed, removed.
create or replace function private.audit_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := coalesce(new.workspace_id, old.workspace_id);
  member uuid := coalesce(new.user_id, old.user_id);
  member_name text;
begin
  -- Skip personal workspaces, and firms being deleted (their rows are already gone).
  if not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org') then
    return null;
  end if;
  select coalesce(nullif(p.display_name, ''), p.email) into member_name from public.profiles p where p.id = member;
  member_name := coalesce(member_name, 'a former member');

  if tg_op = 'INSERT' then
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

create trigger workspace_members_audit
  after insert or delete or update of role on public.workspace_members
  for each row execute function private.audit_membership();

-- ───────────────────────────── clients and matters ─────────────────────────────
create type public.client_kind as enum ('person', 'organization');
create type public.matter_status as enum ('intake', 'open', 'closed');

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.client_kind not null,
  name text not null check (length(name) between 1 and 200),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+$'),
  phone text check (phone is null or length(phone) <= 40),
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets child tables prove they point at a client in their own workspace.
  unique (id, workspace_id)
);
create index clients_workspace_name_idx on public.clients (workspace_id, name);
create index clients_created_by_idx on public.clients (created_by);

create table public.matters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  -- The firm's own matter number, unique within the firm.
  number text not null check (number ~ '^[A-Za-z0-9][A-Za-z0-9./-]{0,39}$'),
  name text not null check (length(name) between 1 and 200),
  practice_area text check (practice_area is null or length(practice_area) <= 80),
  status public.matter_status not null default 'intake',
  -- Where an open matter stands, in the lawyer's words: Drafting, Negotiating, Diligence.
  stage text check (stage is null or length(stage) <= 80),
  -- The lead attorney must be a member of the firm. Removing a member who leads matters fails until
  -- their matters have a new lead, so no matter is ever left without one.
  lead_id uuid,
  opened_on date not null default current_date,
  closed_on date,
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, number),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id),
  check ((status = 'closed') = (closed_on is not null)),
  check (closed_on is null or closed_on >= opened_on)
);
create index matters_client_idx on public.matters (client_id, workspace_id);
create index matters_lead_idx on public.matters (workspace_id, lead_id);
create index matters_created_by_idx on public.matters (created_by);

create trigger clients_set_updated_at
  before update on public.clients
  for each row execute function private.set_updated_at();
create trigger matters_set_updated_at
  before update on public.matters
  for each row execute function private.set_updated_at();

create or replace function private.audit_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'client.created', format('Added the client %s', new.name),
    'client', new.id::text, '{}'::jsonb, new.created_by);
  return null;
end;
$$;

create trigger clients_audit
  after insert on public.clients
  for each row execute function private.audit_client();

create or replace function private.audit_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.workspace_id, 'matter.opened', format('Opened %s (%s)', new.name, new.number),
      'matter', new.id::text, jsonb_build_object('status', new.status), new.created_by);
  elsif new.status is distinct from old.status then
    perform private.audit(new.workspace_id, 'matter.status_changed',
      format('Moved %s from %s to %s', new.name, old.status, new.status),
      'matter', new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return null;
end;
$$;

create trigger matters_audit
  after insert or update of status on public.matters
  for each row execute function private.audit_matter();

-- ───────────────────────────── AI work log ─────────────────────────────
create type public.ai_run_status as enum ('succeeded', 'refused', 'failed');
create type public.ai_run_source as enum ('live', 'replay', 'sample');

create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id),
  -- Who asked. Like the audit log, the work log keeps their name and outlives their membership.
  user_id uuid not null,
  user_label text not null check (length(user_label) between 1 and 200),
  feature text not null check (feature ~ '^[a-z][a-z_]*$'),
  matter_id uuid,
  -- live: Claude answered this request. replay: a recorded response was played back, at no charge.
  -- sample: a hand-written stand-in was played back. No model produced it, so it carries no usage.
  source public.ai_run_source not null,
  -- For a replay or sample, the recording played back: feature@version, plus a hash of the input if
  -- it had one.
  recording text check (recording ~ '^[a-z][a-z_]*@[0-9]+(-[0-9a-f]{12})?$'),
  status public.ai_run_status not null,
  -- The model the gateway asked for, and the one that produced the answer; they differ when a
  -- refusal fallback took over. Provider model ids are stored on purpose: a firm must be able to
  -- tell a client or a court exactly which AI produced a piece of work. Screens show plain names.
  requested_model text not null,
  model text not null,
  effort text not null check (effort in ('low', 'medium', 'high', 'xhigh', 'max')),
  -- Totals across every attempt the API made. Output includes thinking.
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  thinking_tokens integer not null default 0 check (thinking_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  -- What the run cost at list prices. Replayed runs were free; this is what they cost when recorded.
  -- Never more than it cost: an attempt the API didn't say it billed is left out.
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  latency_ms integer not null check (latency_ms >= 0),
  fell_back boolean not null default false,
  -- Per-attempt usage when the API ran more than one model (a refusal, then a fallback).
  attempts jsonb not null default '[]'::jsonb check (jsonb_typeof(attempts) = 'array'),
  -- The person's request (never the system prompt) and the structured output.
  request text not null check (length(request) <= 20000),
  output jsonb,
  error text check (error is null or length(error) <= 500),
  created_at timestamptz not null default now(),
  check (thinking_tokens <= output_tokens),
  check ((source <> 'live') = (recording is not null)),
  check (source <> 'sample' or (input_tokens = 0 and output_tokens = 0 and cache_read_tokens = 0
    and cache_write_tokens = 0 and cost_usd = 0 and attempts = '[]'::jsonb)),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);
create index ai_runs_workspace_created_idx on public.ai_runs (workspace_id, created_at desc);
create index ai_runs_user_created_idx on public.ai_runs (user_id, created_at desc);
create index ai_runs_matter_idx on public.ai_runs (matter_id, workspace_id) where matter_id is not null;

create trigger ai_runs_append_only
  before update or delete on public.ai_runs
  for each row execute function private.forbid_update();
create trigger ai_runs_no_truncate
  before truncate on public.ai_runs
  for each statement execute function private.forbid_update();

-- Every AI run lands in the audit log too, attributed to the person who asked.
create or replace function private.audit_ai_run()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  asker_email text;
begin
  select p.email into asker_email from public.profiles p where p.id = new.user_id;
  insert into public.audit_events
    (workspace_id, actor_id, actor_label, actor_email, action, summary, target_type, target_id, details)
  values (
    new.workspace_id, new.user_id, new.user_label, asker_email, 'ai.run',
    format('Ran %s%s', replace(new.feature, '_', ' '),
      case new.status when 'succeeded' then '' else format(' (%s)', new.status) end),
    'ai_run', new.id::text,
    jsonb_build_object('model', new.model, 'source', new.source, 'status', new.status, 'cost_usd', new.cost_usd)
  );
  return null;
end;
$$;

create trigger ai_runs_audit
  after insert on public.ai_runs
  for each row execute function private.audit_ai_run();

-- ───────────────────────────── synthetic mailbox ─────────────────────────────
-- Locally, email comes from a synthetic mailbox; Gmail and Outlook replace it once Specter is
-- hosted. A mailbox belongs to one member. When they leave the firm, their mailbox goes with them
-- (Phase 3 keeps threads filed to a client on the client record).
create table public.mailboxes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  owner_id uuid not null,
  address text not null check (address ~ '^[^@\s]+@[^@\s]+$'),
  provider text not null default 'synthetic' check (provider in ('synthetic', 'gmail', 'outlook')),
  created_at timestamptz not null default now(),
  unique (workspace_id, address),
  unique (id, workspace_id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index mailboxes_owner_idx on public.mailboxes (workspace_id, owner_id);

create table public.mail_threads (
  id uuid primary key default gen_random_uuid(),
  mailbox_id uuid not null,
  workspace_id uuid not null,
  subject text not null check (length(subject) <= 500),
  -- Filing: a thread can belong to a client, or to one of its matters.
  client_id uuid,
  matter_id uuid,
  last_message_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (mailbox_id, workspace_id) references public.mailboxes (id, workspace_id) on delete cascade,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);
create index mail_threads_mailbox_idx on public.mail_threads (mailbox_id, workspace_id, last_message_at desc);
create index mail_threads_client_idx on public.mail_threads (client_id, workspace_id);
create index mail_threads_matter_idx on public.mail_threads (matter_id, workspace_id);

create table public.mail_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null,
  workspace_id uuid not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  from_name text,
  from_address text not null check (from_address ~ '^[^@\s]+@[^@\s]+$'),
  to_addresses text[] not null default '{}',
  cc_addresses text[] not null default '{}',
  sent_at timestamptz not null,
  body_text text not null,
  created_at timestamptz not null default now(),
  foreign key (thread_id, workspace_id) references public.mail_threads (id, workspace_id) on delete cascade
);
create index mail_messages_thread_idx on public.mail_messages (thread_id, workspace_id, sent_at);

-- Filing a thread to a matter files it to that matter's client as well.
create or replace function private.file_thread_to_matter_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matter_id is not null then
    select m.client_id into new.client_id from public.matters m where m.id = new.matter_id;
  end if;
  return new;
end;
$$;

create trigger mail_threads_file_to_client
  before insert or update of matter_id, client_id on public.mail_threads
  for each row execute function private.file_thread_to_matter_client();

create or replace function private.audit_thread_filing()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  place text;
begin
  if new.client_id is not distinct from old.client_id and new.matter_id is not distinct from old.matter_id then
    return null;
  end if;
  if new.matter_id is not null then
    select format('%s (%s)', m.name, m.number) into place from public.matters m where m.id = new.matter_id;
  elsif new.client_id is not null then
    select c.name into place from public.clients c where c.id = new.client_id;
  end if;
  perform private.audit(new.workspace_id, 'mail.thread_filed',
    case when place is null then format('Unfiled the email "%s"', new.subject)
         else format('Filed the email "%s" to %s', new.subject, place) end,
    'mail_thread', new.id::text,
    jsonb_build_object('client_id', new.client_id, 'matter_id', new.matter_id));
  return null;
end;
$$;

create trigger mail_threads_audit_filing
  after update of client_id, matter_id on public.mail_threads
  for each row execute function private.audit_thread_filing();

create or replace function private.owns_mailbox(mb uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mailboxes m where m.id = mb and m.owner_id = (select auth.uid()));
$$;

create or replace function private.owns_thread(th uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mail_threads t join public.mailboxes m on m.id = t.mailbox_id
    where t.id = th and m.owner_id = (select auth.uid())
  );
$$;

revoke all on function private.owns_mailbox(uuid) from public;
revoke all on function private.owns_thread(uuid) from public;
grant execute on function private.owns_mailbox(uuid) to authenticated, service_role;
grant execute on function private.owns_thread(uuid) to authenticated, service_role;

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.audit_events enable row level security;
alter table public.ai_runs enable row level security;
alter table public.clients enable row level security;
alter table public.matters enable row level security;
alter table public.mailboxes enable row level security;
alter table public.mail_threads enable row level security;
alter table public.mail_messages enable row level security;

-- Anonymous visitors get nothing, now and for tables added later.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- Audit log and AI work log: owners and admins read the firm's; everyone reads their own while they
-- are a member. Only the server writes, and nobody edits or deletes.
create policy audit_events_select on public.audit_events for select to authenticated
  using (
    (select private.is_workspace_admin(workspace_id))
    or (actor_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  );
create policy ai_runs_select on public.ai_runs for select to authenticated
  using (
    (select private.is_workspace_admin(workspace_id))
    or (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  );
revoke insert, update, delete, truncate on public.audit_events, public.ai_runs from authenticated;
revoke update, delete, truncate on public.audit_events, public.ai_runs from service_role;

-- Clients and matters: every member of the firm, until Phase 1 brings matter access and walls.
create policy clients_member_all on public.clients for all to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));
create policy matters_member_all on public.matters for all to authenticated
  using ((select private.is_workspace_member(workspace_id)))
  with check ((select private.is_workspace_member(workspace_id)));
create policy clients_insert_as_self on public.clients as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy matters_insert_as_self on public.matters as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));

-- Mailbox: its owner reads it and files its threads. Mail arrives through the server.
create policy mailboxes_select_own on public.mailboxes for select to authenticated
  using (owner_id = (select auth.uid()));
create policy mail_threads_select_own on public.mail_threads for select to authenticated
  using (private.owns_mailbox(mailbox_id));
create policy mail_threads_file_own on public.mail_threads for update to authenticated
  using (private.owns_mailbox(mailbox_id))
  with check (private.owns_mailbox(mailbox_id));
create policy mail_messages_select_own on public.mail_messages for select to authenticated
  using (private.owns_thread(thread_id));

revoke insert, update, delete on public.mailboxes, public.mail_messages from authenticated;
revoke insert, update, delete on public.mail_threads from authenticated;
grant update (client_id, matter_id) on public.mail_threads to authenticated;
