-- The shell's Phase 0 groundwork (its 20261206000200_firm_groundwork), rewritten on top of the applied schema.
-- The shell's migrations were never applied anywhere hosted; they overlapped what was (member_role,
-- audit_events, profiles policies, clients, matters). This keeps the applied objects and adds what the shell's
-- screens need:
--   - profiles: email (follows the sign-in email) and job title;
--   - workspaces: the firm's time zone; members may change only a membership's role;
--   - audit_events (applied, 20261206100100): the shell's dotted actions and its summary, actor label and
--     target, written by private.audit; the applied actions, triggers and read rule stay as they were;
--   - firm and membership changes in the audit log;
--   - clients: email, phone, updated_at; matters: number, practice area, status, lead, opened and closed dates;
--   - the synthetic mailbox (mailboxes, mail_threads, mail_messages).
-- Not taken: the shell's ai_runs table and its gateway. The AI work log (ai_work_log) and the spend ledger are
-- the record of AI use. The shell's open-to-every-member policies on clients and matters are not taken either:
-- matter access and walls (20261206100200 and later) decide who sees what.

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

-- ───────────────────────────── the firm ─────────────────────────────
-- The firm's time zone dates its deadlines and calendar. The app validates the name against the IANA list; the
-- database only checks the shape.
alter table public.workspaces
  add column timezone text not null default 'America/New_York'
    check (timezone ~ '^[A-Za-z]+(/[A-Za-z0-9_+\-]+){0,2}$');

-- Nothing about a workspace but its name and time zone changes after creation.
revoke update on public.workspaces from authenticated;
grant update (name, timezone) on public.workspaces to authenticated;

-- A membership row can change its role and nothing else.
revoke update on public.workspace_members from authenticated;
grant update (role) on public.workspace_members to authenticated;

-- ───────────────────────────── audit log ─────────────────────────────
-- The applied log keeps its columns, actions and read rule. The shell's events add a sentence for the log
-- screen, the actor's name as it was, and what they touched. Its actions are dotted ("client.renamed").
alter table public.audit_events
  add column summary text check (summary is null or length(summary) between 1 and 500),
  add column actor_label text check (actor_label is null or length(actor_label) between 1 and 200),
  add column target_type text check (target_type is null or length(target_type) between 1 and 40),
  add column target_id text check (target_id is null or length(target_id) <= 80);

alter table public.audit_events drop constraint audit_events_action_check;
alter table public.audit_events add constraint audit_events_action_check check (
  action in (
    'signed_in', 'signed_out', 'client_created', 'matter_created', 'matter_access_changed',
    'matter_team_added', 'matter_team_removed', 'matter_team_role_changed', 'check_filed', 'check_unfiled',
    'matter_fact_added', 'matter_fact_changed', 'matter_fact_removed'
  )
  or action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'
);

-- The applied triggers write no sentence or name; this fills them in so the log screen reads every event.
create or replace function private.fill_audit_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  client_name text;
  matter_label text;
  subject text;
begin
  -- A member writes their own sign-in and sign-out lines (audit_insert_session). What those lines say is the
  -- database's, never the request's: no summary, name or target of the member's choosing.
  if new.action in ('signed_in', 'signed_out') then
    new.summary := null;
    new.actor_label := null;
    new.target_type := null;
    new.target_id := null;
    -- A member's own line carries no detail of their choosing, and happened now.
    if (select auth.uid()) is not null then
      new.detail := '{}'::jsonb;
      new.at := now();
    end if;
  end if;
  if new.actor_label is null then
    select coalesce(nullif(p.display_name, ''), p.email) into new.actor_label from public.profiles p where p.id = new.actor_id;
    new.actor_label := left(coalesce(new.actor_label, 'Former member'), 200);
  end if;
  if new.summary is null then
    select c.name into client_name from public.clients c where c.id = new.client_id;
    select m.name || coalesce(' (' || m.number || ')', '') into matter_label from public.matters m where m.id = new.matter_id;
    select coalesce(nullif(p.display_name, ''), p.email) into subject from public.profiles p where p.id = new.subject_user_id;
    new.summary := left(case new.action
      when 'signed_in' then 'Signed in'
      when 'signed_out' then 'Signed out'
      when 'client_created' then format('Added the client %s', coalesce(client_name, 'a client'))
      when 'matter_created' then format('Added the matter %s', coalesce(matter_label, 'a matter'))
      when 'matter_access_changed' then format('Changed who can see %s', coalesce(matter_label, 'a matter'))
      when 'matter_team_added' then format('Added %s to the team on %s', coalesce(subject, 'someone'), coalesce(matter_label, 'a matter'))
      when 'matter_team_removed' then format('Removed %s from the team on %s', coalesce(subject, 'someone'), coalesce(matter_label, 'a matter'))
      when 'matter_team_role_changed' then format('Changed %s''s role on %s', coalesce(subject, 'someone'), coalesce(matter_label, 'a matter'))
      when 'check_filed' then format('Filed a check to %s', coalesce(matter_label, 'a matter'))
      when 'check_unfiled' then format('Took a check off %s', coalesce(matter_label, 'a matter'))
      when 'matter_fact_added' then format('Added a fact to %s', coalesce(matter_label, 'a matter'))
      when 'matter_fact_changed' then format('Changed a fact on %s', coalesce(matter_label, 'a matter'))
      when 'matter_fact_removed' then format('Removed a fact from %s', coalesce(matter_label, 'a matter'))
      else initcap(replace(replace(new.action, '.', ' '), '_', ' '))
    end, 500);
  end if;
  if new.target_type is null and new.matter_id is not null then
    new.target_type := 'matter';
    new.target_id := new.matter_id::text;
  elsif new.target_type is null and new.client_id is not null then
    new.target_type := 'client';
    new.target_id := new.client_id::text;
  end if;
  return new;
end;
$$;
revoke all on function private.fill_audit_event() from public;

create trigger audit_events_fill
  before insert on public.audit_events
  for each row execute function private.fill_audit_event();

-- Writes one event as the signed-in user, or as `fallback_actor` when the server writes on someone's behalf. With
-- neither, the row names the firm's creator (actor_id is required) and reads "Spector".
-- An event about a matter or a client carries its id (from the target, or p_matter and p_client), so the applied
-- read rule (audit_select) puts it behind the same wall as the record: walled means owners and admins too.
create or replace function private.audit(
  ws uuid,
  action text,
  summary text,
  target_type text default null,
  target_id text default null,
  details jsonb default '{}'::jsonb,
  fallback_actor uuid default null,
  p_matter uuid default null,
  p_client uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := coalesce((select auth.uid()), fallback_actor);
  label text;
  on_matter uuid := coalesce(p_matter, case when target_type = 'matter' then target_id::uuid end);
  on_client uuid := coalesce(p_client, case when target_type = 'client' then target_id::uuid end);
begin
  -- Members may execute this (a missing grant crashed the Postgres 17 image, 20261207500000); they are refused
  -- here unless the call comes from a trigger on their own write. The server and migrations may call it.
  if pg_catalog.pg_trigger_depth() = 0 and coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  if actor is null then
    select w.created_by into actor from public.workspaces w where w.id = ws;
    label := 'Spector';
  else
    select coalesce(nullif(p.display_name, ''), p.email) into label from public.profiles p where p.id = actor;
    label := coalesce(label, 'Former member');
  end if;
  insert into public.audit_events
    (workspace_id, actor_id, action, summary, actor_label, target_type, target_id, detail, matter_id, client_id)
  values (ws, actor, action, left(summary, 500), left(label, 200), target_type, target_id, coalesce(details, '{}'::jsonb),
    on_matter, on_client);
end;
$$;
revoke all on function private.audit(uuid, text, text, text, text, jsonb, uuid, uuid, uuid) from public, anon;
grant execute on function private.audit(uuid, text, text, text, text, jsonb, uuid, uuid, uuid) to authenticated, service_role;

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

-- Firm membership: added, role changed, removed. A membership removed with its firm leaves no line.
create or replace function private.audit_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := coalesce(new.workspace_id, old.workspace_id);
  member uuid := coalesce(new.user_id, old.user_id);
  member_name text;
begin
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
-- The applied tables gain the shell's contact details and matter properties. Creation stays audited by the
-- applied trigger (client_created, matter_created).
create type public.matter_status as enum ('intake', 'open', 'closed');

alter table public.clients
  add column email text check (email is null or email ~ '^[^@\s]+@[^@\s]+$'),
  add column phone text check (phone is null or length(phone) <= 40),
  add column updated_at timestamptz not null default now(),
  add constraint clients_id_workspace_key unique (id, workspace_id);

-- Matters made before this migration keep working: they are open matters, numbered in the order they were made.
alter table public.matters
  add column number text check (number ~ '^[A-Za-z0-9][A-Za-z0-9./-]{0,39}$'),
  add column practice_area text check (practice_area is null or length(practice_area) <= 80),
  add column status public.matter_status not null default 'intake',
  add column stage text check (stage is null or length(stage) <= 80),
  add column lead_id uuid,
  add column opened_on date default current_date,
  add column closed_on date,
  add column updated_at timestamptz not null default now();

update public.matters m
set number = n.number, status = 'open', opened_on = (m.created_at at time zone 'America/New_York')::date
from (
  select x.id, format('%s-%s', to_char(x.created_at, 'YYYY'),
    lpad((row_number() over (partition by x.workspace_id order by x.created_at, x.id))::text, 4, '0')) as number
  from public.matters x
) n
where n.id = m.id;

alter table public.matters
  alter column number set not null,
  add constraint matters_workspace_number_key unique (workspace_id, number),
  add constraint matters_id_workspace_key unique (id, workspace_id),
  add constraint matters_client_workspace_fkey foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  add constraint matters_lead_member foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id),
  add constraint matters_closed_on_check check ((status = 'closed') = (closed_on is not null)),
  add constraint matters_dates_check check (closed_on is null or closed_on >= opened_on);
create index matters_client_workspace_idx on public.matters (client_id, workspace_id);
create index matters_lead_idx on public.matters (workspace_id, lead_id);

-- A matter made without a number (the chat's own matter form, a server write) gets the firm's next one:
-- <year>-<four digits>, counting the firm's matters.
create or replace function private.number_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n integer;
  candidate text;
begin
  if new.number is not null then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('matter-number/' || new.workspace_id::text, 0));
  select count(*) + 1 into n from public.matters m where m.workspace_id = new.workspace_id;
  loop
    candidate := format('%s-%s', to_char(now(), 'YYYY'), lpad(n::text, 4, '0'));
    exit when not exists (select 1 from public.matters m where m.workspace_id = new.workspace_id and m.number = candidate);
    n := n + 1;
  end loop;
  new.number := candidate;
  return new;
end;
$$;

create trigger matters_number
  before insert on public.matters
  for each row execute function private.number_matter();

create trigger clients_set_updated_at
  before update on public.clients
  for each row execute function private.set_updated_at();
create trigger matters_set_updated_at
  before update on public.matters
  for each row execute function private.set_updated_at();

-- A client made after a conflict search keeps the search's evidence in the log (public.create_client sets it).
create or replace function private.audit_client()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  conflict_check text := nullif(current_setting('spector.conflict_check', true), '');
begin
  if conflict_check is null then
    return null;
  end if;
  perform private.audit(new.workspace_id, 'client.conflicts_checked',
    format('Searched for conflicts before adding %s', new.name),
    'client', new.id::text, jsonb_build_object('conflict_check', conflict_check::jsonb), new.created_by);
  return null;
end;
$$;

create trigger clients_audit_conflict_check
  after insert on public.clients
  for each row execute function private.audit_client();

-- A matter's status changes are logged (its creation is, by the applied trigger).
create or replace function private.audit_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform private.audit(new.workspace_id, 'matter.status_changed',
      format('Moved %s from %s to %s', new.name, old.status, new.status),
      'matter', new.id::text, jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return null;
end;
$$;

-- Not named matters_audit: that is the applied trigger that logs access changes.
create trigger matters_audit_pipeline
  after update of status on public.matters
  for each row execute function private.audit_matter();

-- Members who can read a matter may edit it (the shell's record and board). Changing who can see it stays with
-- the matter's leads and the firm's owners and admins (the applied matters_update policy and this trigger).
create policy matters_update_readers on public.matters for update to authenticated
  using ((select private.can_read_matter(id)))
  with check ((select private.can_read_matter(id)));

create or replace function private.guard_matter_access()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and new.access is distinct from old.access and not private.can_manage_matter(new.id) then
    raise exception 'Only the matter''s leads and the firm''s owners and admins change who can see it.'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger matters_guard_access
  before update of access on public.matters
  for each row execute function private.guard_matter_access();

-- Clients: whoever can read one may edit it. Deleting is a soft delete (deleted_at), added later.
create policy clients_update_readers on public.clients for update to authenticated
  using ((select private.can_read_client(id)))
  with check ((select private.is_workspace_member(workspace_id)));

-- ───────────────────────────── synthetic mailbox ─────────────────────────────
-- Locally, email comes from a synthetic mailbox; Gmail and Outlook replace it once Spector is
-- hosted. A mailbox belongs to one member. When they leave the firm, their mailbox goes with them
-- (Phase 3 keeps threads filed to a client on the client record).
create table public.mailboxes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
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
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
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
create index mail_threads_workspace_idx on public.mail_threads (workspace_id);

create table public.mail_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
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
create index mail_messages_workspace_idx on public.mail_messages (workspace_id);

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
    jsonb_build_object('client_id', new.client_id, 'matter_id', new.matter_id), null,
    -- Behind the wall of where it was filed (or, unfiled, where it was).
    coalesce(new.matter_id, old.matter_id),
    case when coalesce(new.matter_id, old.matter_id) is null then coalesce(new.client_id, old.client_id) end);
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


alter table public.mailboxes enable row level security;
alter table public.mail_threads enable row level security;
alter table public.mail_messages enable row level security;
revoke all on public.mailboxes, public.mail_threads, public.mail_messages from anon;

-- Mailbox: its owner reads it and files its threads. Mail arrives through the server.
create policy mailboxes_select_own on public.mailboxes for select to authenticated
  using (owner_id = (select auth.uid()));
create policy mail_threads_select_own on public.mail_threads for select to authenticated
  using (private.owns_mailbox(mailbox_id));
-- A member files only to a matter and a client they can read: the walls hold for email too.
create policy mail_threads_file_own on public.mail_threads for update to authenticated
  using (private.owns_mailbox(mailbox_id))
  with check (
    private.owns_mailbox(mailbox_id)
    and (matter_id is null or private.can_read_matter(matter_id))
    and (client_id is null or private.can_read_client(client_id))
  );
create policy mail_messages_select_own on public.mail_messages for select to authenticated
  using (private.owns_thread(thread_id));

revoke insert, update, delete on public.mailboxes, public.mail_messages from authenticated;
revoke insert, update, delete on public.mail_threads from authenticated;
grant update (client_id, matter_id) on public.mail_threads to authenticated;
