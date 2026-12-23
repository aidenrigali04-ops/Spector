-- F track, slice 2: review once, commit once.
--
-- A run is a set of proposed changes about one client or one matter. Each proposal has numbered revisions that
-- never change once written; a decision names the revision it was made on, and an approved revision is applied
-- exactly once: the task or note, the decision, the receipt, the audit line and the outbox row are written in one
-- transaction, under a lock on the proposal. A second click, a second tab or a retry gets the first receipt back.
--
-- Members read these tables and never write them: every write goes through the functions below, which check, as
-- row-level security would, that the member can see the client or matter and may do what the proposal asks.
-- Nothing here calls a model: proposals come from a person or a fixture.

-- ───────────────────────────── tables ─────────────────────────────
create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid,
  title text not null check (length(btrim(title)) between 1 and 200),
  origin text not null default 'person' check (origin in ('person', 'fixture')),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);
create index workflow_runs_workspace_idx on public.workflow_runs (workspace_id, created_at desc);
create index workflow_runs_client_idx on public.workflow_runs (client_id, workspace_id);
create index workflow_runs_matter_idx on public.workflow_runs (matter_id, workspace_id);
create index workflow_runs_created_by_idx on public.workflow_runs (created_by);

create table public.workflow_proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  run_id uuid not null,
  position integer not null check (position >= 0),
  kind text not null check (kind in ('task.create', 'note.create')),
  -- Where the change lands: the run's client, and the run's matter or none.
  client_id uuid not null,
  matter_id uuid,
  -- Who may approve it: anyone who can see it, or an attorney (owner, admin or attorney).
  required_role text not null default 'member' check (required_role in ('member', 'attorney')),
  -- The current revision. An edit adds one; a decision on an older one is refused.
  revision integer not null default 1 check (revision >= 1),
  status text not null default 'pending' check (status in ('pending', 'applied', 'skipped', 'failed')),
  -- Why the last try to apply it failed, in words for the panel.
  failure text check (failure is null or length(failure) between 1 and 300),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (run_id, position),
  foreign key (run_id, workspace_id) references public.workflow_runs (id, workspace_id) on delete cascade,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);
create index workflow_proposals_workspace_idx on public.workflow_proposals (workspace_id);
create index workflow_proposals_run_idx on public.workflow_proposals (run_id, workspace_id);
create index workflow_proposals_client_idx on public.workflow_proposals (client_id, workspace_id);
create index workflow_proposals_matter_idx on public.workflow_proposals (matter_id, workspace_id);
create index workflow_proposals_created_by_idx on public.workflow_proposals (created_by);

-- What one revision proposes, and what it was read from. Never changed once written.
create table public.workflow_proposal_revisions (
  proposal_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  revision integer not null check (revision >= 1),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 65536),
  -- [{ kind, id, revision }]: the rows this was drawn from, as the scoped readers named them.
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array' and jsonb_array_length(sources) <= 20),
  written_by uuid not null default auth.uid() references auth.users (id),
  written_at timestamptz not null default now(),
  primary key (proposal_id, revision),
  foreign key (proposal_id, workspace_id) references public.workflow_proposals (id, workspace_id) on delete cascade
);
create index workflow_proposal_revisions_workspace_idx on public.workflow_proposal_revisions (workspace_id);
create index workflow_proposal_revisions_proposal_idx on public.workflow_proposal_revisions (proposal_id, workspace_id);
create index workflow_proposal_revisions_written_by_idx on public.workflow_proposal_revisions (written_by);

-- One decision per revision. The request id is the caller's own: the same id again is the same request.
create table public.workflow_decisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  proposal_id uuid not null,
  revision integer not null,
  decision text not null check (decision in ('approve', 'skip')),
  request_id uuid not null,
  decided_by uuid not null default auth.uid() references auth.users (id),
  decided_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (proposal_id, revision),
  unique (workspace_id, request_id),
  foreign key (proposal_id, revision) references public.workflow_proposal_revisions (proposal_id, revision) on delete cascade,
  foreign key (proposal_id, workspace_id) references public.workflow_proposals (id, workspace_id) on delete cascade
);
create index workflow_decisions_proposal_idx on public.workflow_decisions (proposal_id, workspace_id);
create index workflow_decisions_decided_by_idx on public.workflow_decisions (decided_by);

-- What an approved revision made. One per proposal, ever: an applied proposal is closed.
create table public.workflow_receipts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  proposal_id uuid not null unique,
  revision integer not null,
  decision_id uuid not null,
  result_kind text not null check (result_kind in ('task', 'note')),
  result_id uuid not null,
  applied_by uuid not null default auth.uid() references auth.users (id),
  applied_at timestamptz not null default now(),
  foreign key (proposal_id, workspace_id) references public.workflow_proposals (id, workspace_id) on delete cascade,
  foreign key (decision_id, workspace_id) references public.workflow_decisions (id, workspace_id) on delete cascade
);
create index workflow_receipts_workspace_idx on public.workflow_receipts (workspace_id);
create index workflow_receipts_proposal_idx on public.workflow_receipts (proposal_id, workspace_id);
create index workflow_receipts_decision_idx on public.workflow_receipts (decision_id, workspace_id);
create index workflow_receipts_applied_by_idx on public.workflow_receipts (applied_by);

-- What happened, for whoever acts on it next (slice 3 gives it consumers). Written with the change, or not at all.
create table public.workflow_outbox (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  topic text not null check (topic in ('task.created', 'note.created')),
  proposal_id uuid not null,
  receipt_id uuid not null references public.workflow_receipts (id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (proposal_id, workspace_id) references public.workflow_proposals (id, workspace_id) on delete cascade
);
create index workflow_outbox_workspace_idx on public.workflow_outbox (workspace_id, id);
create index workflow_outbox_proposal_idx on public.workflow_outbox (proposal_id, workspace_id);
create index workflow_outbox_receipt_idx on public.workflow_outbox (receipt_id);

-- ───────────────────────────── who reads ─────────────────────────────
-- A run and everything under it follow the client or matter they are about. The outbox is the server's alone.
alter table public.workflow_runs enable row level security;
alter table public.workflow_proposals enable row level security;
alter table public.workflow_proposal_revisions enable row level security;
alter table public.workflow_decisions enable row level security;
alter table public.workflow_receipts enable row level security;
alter table public.workflow_outbox enable row level security;

create policy workflow_runs_select on public.workflow_runs for select to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)));
create policy workflow_proposals_select on public.workflow_proposals for select to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)));
create policy workflow_proposal_revisions_select on public.workflow_proposal_revisions for select to authenticated
  using (exists (select 1 from public.workflow_proposals p where p.id = proposal_id));
create policy workflow_decisions_select on public.workflow_decisions for select to authenticated
  using (exists (select 1 from public.workflow_proposals p where p.id = proposal_id));
create policy workflow_receipts_select on public.workflow_receipts for select to authenticated
  using (exists (select 1 from public.workflow_proposals p where p.id = proposal_id));

revoke all on public.workflow_runs, public.workflow_proposals, public.workflow_proposal_revisions,
  public.workflow_decisions, public.workflow_receipts, public.workflow_outbox from anon, authenticated;
grant select on public.workflow_runs, public.workflow_proposals, public.workflow_proposal_revisions,
  public.workflow_decisions, public.workflow_receipts to authenticated;
grant all on public.workflow_runs, public.workflow_proposals, public.workflow_proposal_revisions,
  public.workflow_decisions, public.workflow_receipts, public.workflow_outbox to service_role;

-- Revisions, decisions and receipts are a record: nothing changes or removes one, short of the firm itself going.
create or replace function private.keep_workflow_record()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.workspaces w where w.id = old.workspace_id)
       or not exists (select 1 from public.workflow_proposals p where p.id = old.proposal_id) then
      return old;
    end if;
  end if;
  raise exception 'a workflow record is never changed' using errcode = 'check_violation';
end;
$$;
revoke all on function private.keep_workflow_record() from public;
create trigger workflow_proposal_revisions_keep before update or delete on public.workflow_proposal_revisions
  for each row execute function private.keep_workflow_record();
create trigger workflow_decisions_keep before update or delete on public.workflow_decisions
  for each row execute function private.keep_workflow_record();
create trigger workflow_receipts_keep before update or delete on public.workflow_receipts
  for each row execute function private.keep_workflow_record();

-- ───────────────────────────── helpers ─────────────────────────────
create or replace function private.workflow_stamp(t timestamptz)
returns text language sql immutable set search_path = '' as $$
  select to_char(t at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;
revoke all on function private.workflow_stamp(timestamptz) from public, anon;
grant execute on function private.workflow_stamp(timestamptz) to authenticated, service_role;

-- A source's revision now, as the scoped readers give it, when this member can still read it; else null.
create or replace function private.workflow_source_now(ws uuid, p_kind text, p_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  rev text;
begin
  if not private.is_workspace_member(ws) then
    return null;
  end if;
  case p_kind
    when 'client' then
      select private.workflow_stamp(c.updated_at) into rev from public.clients c
      where c.id = p_id and c.workspace_id = ws and c.deleted_at is null and private.can_see_linked(ws, c.id, null);
    when 'matter' then
      select private.workflow_stamp(m.updated_at) into rev from public.matters m
      where m.id = p_id and m.workspace_id = ws and m.deleted_at is null and private.can_read_matter(m.id);
    when 'note', 'activity' then
      select private.workflow_stamp(a.updated_at) into rev from public.activities a
      where a.id = p_id and a.workspace_id = ws and a.deleted_at is null and private.can_see_linked(ws, a.client_id, a.matter_id)
        and (a.person_id is null or private.can_read_person(a.person_id));
    when 'task' then
      select t.revision::text into rev from public.tasks t
      where t.id = p_id and t.workspace_id = ws and t.deleted_at is null and private.can_see_linked(ws, t.client_id, t.matter_id)
        and (t.person_id is null or private.can_read_person(t.person_id));
    when 'event' then
      select private.workflow_stamp(e.updated_at) into rev from public.events e
      where e.id = p_id and e.workspace_id = ws and e.deleted_at is null
        and private.can_read_event(ws, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id);
    when 'agreement' then
      select g.revision::text into rev from public.agreements g
      where g.id = p_id and g.workspace_id = ws and g.deleted_at is null and private.can_see_linked(ws, g.client_id, g.matter_id);
    when 'record' then
      select private.workflow_stamp(coalesce(f.updated_at, f.created_at)) into rev from public.evidence_files f
      where f.id = p_id and f.workspace_id = ws and f.removed_at is null and private.can_read_matter(f.matter_id);
    when 'record_page' then
      select pg.text_revision::text into rev from public.evidence_pages pg
      where pg.id = p_id and pg.workspace_id = ws and private.can_read_matter(pg.matter_id);
    when 'doc' then
      select d.revision::text into rev from public.documents d
      where d.id = p_id and d.workspace_id = ws and d.deleted_at is null and private.can_see_linked(ws, d.client_id, d.matter_id);
    else
      rev := null;
  end case;
  return rev;
end;
$$;
revoke all on function private.workflow_source_now(uuid, text, uuid) from public, anon;
grant execute on function private.workflow_source_now(uuid, text, uuid) to authenticated, service_role;

-- A payload a proposal of this kind may carry: the right keys, of the right types. The table's own rules (lengths,
-- a marked note on a matter, an assignee in the firm) are checked when it is applied.
create or replace function private.workflow_payload_ok(p_kind text, p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when p_kind = 'task.create' then
      (select count(*) = 0 from jsonb_object_keys(p) k where k not in ('title', 'notes', 'dueAt', 'remindAt', 'assigneeId'))
      and jsonb_typeof(p -> 'title') = 'string' and length(btrim(p ->> 'title')) between 1 and 300
      and coalesce(jsonb_typeof(p -> 'notes'), 'null') in ('string', 'null') and length(coalesce(p ->> 'notes', '')) <= 5000
      and coalesce(jsonb_typeof(p -> 'dueAt'), 'null') in ('string', 'null')
      and coalesce(jsonb_typeof(p -> 'remindAt'), 'null') in ('string', 'null')
      and jsonb_typeof(p -> 'assigneeId') = 'string'
      and (p ->> 'assigneeId') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    when p_kind = 'note.create' then
      (select count(*) = 0 from jsonb_object_keys(p) k where k not in ('body', 'marked', 'mentions'))
      and jsonb_typeof(p -> 'body') = 'string' and length(btrim(p ->> 'body')) between 1 and 20000
      and coalesce(p ->> 'marked', 'offer') in ('offer', 'medical', 'strategy')
      and coalesce(jsonb_typeof(p -> 'mentions'), 'array') = 'array' and jsonb_array_length(coalesce(p -> 'mentions', '[]'::jsonb)) <= 50
    else false
  end
$$;
revoke all on function private.workflow_payload_ok(text, jsonb) from public, anon;
grant execute on function private.workflow_payload_ok(text, jsonb) to authenticated, service_role;

create or replace function private.workflow_sources_ok(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select p is not null and jsonb_typeof(p) = 'array' and jsonb_array_length(p) <= 20 and not exists (
    select 1 from jsonb_array_elements(p) s
    where jsonb_typeof(s) <> 'object'
      or coalesce(s ->> 'kind', '') not in ('client', 'matter', 'note', 'activity', 'task', 'event', 'agreement', 'record', 'record_page', 'doc')
      or coalesce(s ->> 'id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      or jsonb_typeof(s -> 'revision') <> 'string' or length(s ->> 'revision') > 40
  )
$$;
revoke all on function private.workflow_sources_ok(jsonb) from public, anon;
grant execute on function private.workflow_sources_ok(jsonb) to authenticated, service_role;

-- This member may approve a proposal that asks for this role.
create or replace function private.workflow_role_ok(ws uuid, p_required text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = (select auth.uid())
      and (p_required = 'member' or wm.role in ('owner', 'admin', 'attorney'))
  )
$$;
revoke all on function private.workflow_role_ok(uuid, text) from public, anon;
grant execute on function private.workflow_role_ok(uuid, text) to authenticated, service_role;

-- ───────────────────────────── a run ─────────────────────────────
-- Starts a run about a client (p_matter null) or a matter, with its proposals:
-- p_items = [{ kind, payload, sources?, requiredRole? }]. Returns the run's id; null when the member cannot see
-- the client or matter (the same as one that is not there).
create or replace function public.workflow_run_create(p_client uuid, p_matter uuid, p_title text, p_items jsonb, p_origin text default 'person')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  c uuid;
  run uuid;
  item jsonb;
  n integer := 0;
  prop uuid;
begin
  if (select auth.uid()) is null then
    return null;
  end if;
  if p_matter is not null then
    select m.workspace_id, m.client_id into ws, c from public.matters m
    where m.id = p_matter and m.deleted_at is null and private.can_read_matter(m.id) and private.is_workspace_member(m.workspace_id);
    if ws is null or (p_client is not null and p_client <> c) then
      return null;
    end if;
  else
    select cl.workspace_id, cl.id into ws, c from public.clients cl
    where cl.id = p_client and cl.deleted_at is null and private.is_workspace_member(cl.workspace_id)
      and private.can_see_linked(cl.workspace_id, cl.id, null);
    if ws is null then
      return null;
    end if;
  end if;
  -- A signed-in member's run is a person's, whatever the call says: only the server labels one a fixture.
  if private.is_member_session() then
    p_origin := 'person';
  end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 200 or coalesce(p_origin, '') not in ('person', 'fixture')
     or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'a run takes a title and one to fifty proposals' using errcode = 'check_violation';
  end if;
  insert into public.workflow_runs (workspace_id, client_id, matter_id, title, origin, created_by)
  values (ws, c, p_matter, btrim(p_title), p_origin, (select auth.uid())) returning id into run;
  for item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) <> 'object' or not private.workflow_payload_ok(item ->> 'kind', item -> 'payload')
       or not private.workflow_sources_ok(coalesce(item -> 'sources', '[]'::jsonb))
       or coalesce(item ->> 'requiredRole', 'member') not in ('member', 'attorney') then
      raise exception 'proposal % cannot be read', n + 1 using errcode = 'check_violation';
    end if;
    if item ->> 'kind' = 'note.create' and item -> 'payload' ->> 'marked' is not null and p_matter is null then
      raise exception 'a marked note is about a matter' using errcode = 'check_violation';
    end if;
    insert into public.workflow_proposals (workspace_id, run_id, position, kind, client_id, matter_id, required_role, created_by)
    values (ws, run, n, item ->> 'kind', c, p_matter, coalesce(item ->> 'requiredRole', 'member'), (select auth.uid()))
    returning id into prop;
    insert into public.workflow_proposal_revisions (proposal_id, workspace_id, revision, payload, sources, written_by)
    values (prop, ws, 1, item -> 'payload', coalesce(item -> 'sources', '[]'::jsonb), (select auth.uid()));
    n := n + 1;
  end loop;
  return run;
end;
$$;
revoke all on function public.workflow_run_create(uuid, uuid, text, jsonb, text) from public, anon;
grant execute on function public.workflow_run_create(uuid, uuid, text, jsonb, text) to authenticated, service_role;

-- ───────────────────────────── an edit ─────────────────────────────
-- Writes a new revision of a proposal that is not applied. Whatever was decided on the old revision no longer
-- counts: the proposal is pending again. Returns the new revision; null when the member cannot see the proposal.
-- SP409: someone else changed it first (p_revision is not the current one), or it is already applied.
create or replace function public.workflow_proposal_edit(p_proposal uuid, p_revision integer, p_payload jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  prop public.workflow_proposals;
  kept jsonb;
begin
  if (select auth.uid()) is null then
    return null;
  end if;
  -- Access first, then the lock (and access again under it): someone who can't see it never holds its row.
  if not exists (select 1 from public.workflow_proposals p where p.id = p_proposal and private.is_workspace_member(p.workspace_id)
                 and private.can_see_linked(p.workspace_id, p.client_id, p.matter_id)) then
    return null;
  end if;
  select * into prop from public.workflow_proposals p where p.id = p_proposal for update;
  if prop.id is null or not private.is_workspace_member(prop.workspace_id)
     or not private.can_see_linked(prop.workspace_id, prop.client_id, prop.matter_id) then
    return null;
  end if;
  if prop.status = 'applied' or prop.revision is distinct from p_revision then
    raise exception 'this proposal changed since it was read' using errcode = 'SP409';
  end if;
  if not private.workflow_payload_ok(prop.kind, p_payload) then
    raise exception 'that cannot be saved' using errcode = 'check_violation';
  end if;
  if prop.kind = 'note.create' and p_payload ->> 'marked' is not null and prop.matter_id is null then
    raise exception 'a marked note is about a matter' using errcode = 'check_violation';
  end if;
  select r.sources into kept from public.workflow_proposal_revisions r where r.proposal_id = prop.id and r.revision = prop.revision;
  insert into public.workflow_proposal_revisions (proposal_id, workspace_id, revision, payload, sources, written_by)
  values (prop.id, prop.workspace_id, prop.revision + 1, p_payload, coalesce(kept, '[]'::jsonb), (select auth.uid()));
  update public.workflow_proposals p set revision = prop.revision + 1, status = 'pending', failure = null, updated_at = now()
  where p.id = prop.id;
  return prop.revision + 1;
end;
$$;
revoke all on function public.workflow_proposal_edit(uuid, integer, jsonb) from public, anon;
grant execute on function public.workflow_proposal_edit(uuid, integer, jsonb) to authenticated, service_role;

-- ───────────────────────────── a decision ─────────────────────────────
-- Decides one revision of a proposal, and for an approval applies it, all in this one transaction.
--
-- Returns null when the member cannot see the proposal. Otherwise:
--   { outcome: 'applied', replay, receipt: { id, resultKind, resultId, revision } }
--   { outcome: 'skipped', replay }
--   { outcome: 'failed', failure }            the change could not be made; nothing was written but the reason
--   { outcome: 'source_changed', sources }    something it was drawn from changed or can no longer be read
-- Raises SP409 when the revision is not the current one, the request id was used for something else, or the
-- revision was already decided the other way; SP403 when the member's role may not approve it.
--
-- The same request id again, and any approval of an applied revision, gets the first receipt back: two tabs make
-- one task.
create or replace function public.workflow_decide(p_proposal uuid, p_revision integer, p_request uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prop public.workflow_proposals;
  rev public.workflow_proposal_revisions;
  prior public.workflow_decisions;
  rec public.workflow_receipts;
  dec uuid;
  made uuid;
  made_kind text;
  stale jsonb;
  why text;
  me uuid := (select auth.uid());
begin
  if me is null or p_request is null or coalesce(p_decision, '') not in ('approve', 'skip') or p_revision is null then
    if me is null then
      return null;
    end if;
    raise exception 'a decision takes a revision, a request id and approve or skip' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.workflow_proposals p where p.id = p_proposal and private.is_workspace_member(p.workspace_id)
                 and private.can_see_linked(p.workspace_id, p.client_id, p.matter_id)) then
    return null;
  end if;
  select * into prop from public.workflow_proposals p where p.id = p_proposal for update;
  if prop.id is null or not private.is_workspace_member(prop.workspace_id)
     or not private.can_see_linked(prop.workspace_id, prop.client_id, prop.matter_id) then
    return null;
  end if;

  -- The same request again: the same answer, if it is the same request.
  select * into prior from public.workflow_decisions d where d.workspace_id = prop.workspace_id and d.request_id = p_request;
  if prior.id is not null then
    if prior.proposal_id <> prop.id or prior.revision <> p_revision or prior.decision <> p_decision then
      raise exception 'this request id was used for another decision' using errcode = 'SP409';
    end if;
    if prior.decision = 'skip' then
      return jsonb_build_object('outcome', 'skipped', 'replay', true);
    end if;
    select * into rec from public.workflow_receipts r where r.proposal_id = prop.id;
    return jsonb_build_object('outcome', 'applied', 'replay', true, 'receipt',
      jsonb_build_object('id', rec.id, 'resultKind', rec.result_kind, 'resultId', rec.result_id, 'revision', rec.revision));
  end if;

  if prop.revision <> p_revision then
    raise exception 'this proposal changed since it was read' using errcode = 'SP409';
  end if;
  select * into prior from public.workflow_decisions d where d.proposal_id = prop.id and d.revision = p_revision;
  if prior.id is not null then
    if prior.decision <> p_decision then
      raise exception 'this revision was already decided' using errcode = 'SP409';
    end if;
    if prior.decision = 'skip' then
      return jsonb_build_object('outcome', 'skipped', 'replay', true);
    end if;
    select * into rec from public.workflow_receipts r where r.proposal_id = prop.id;
    return jsonb_build_object('outcome', 'applied', 'replay', true, 'receipt',
      jsonb_build_object('id', rec.id, 'resultKind', rec.result_kind, 'resultId', rec.result_id, 'revision', rec.revision));
  end if;

  if not private.workflow_role_ok(prop.workspace_id, prop.required_role) then
    raise exception 'this proposal is approved by an attorney' using errcode = 'SP403';
  end if;

  if p_decision = 'skip' then
    insert into public.workflow_decisions (workspace_id, proposal_id, revision, decision, request_id, decided_by)
    values (prop.workspace_id, prop.id, p_revision, 'skip', p_request, me);
    update public.workflow_proposals p set status = 'skipped', failure = null, updated_at = now() where p.id = prop.id;
    return jsonb_build_object('outcome', 'skipped', 'replay', false);
  end if;

  select * into rev from public.workflow_proposal_revisions r where r.proposal_id = prop.id and r.revision = p_revision;

  -- What it was drawn from must still read the same.
  select jsonb_agg(jsonb_build_object('kind', s ->> 'kind', 'id', s ->> 'id')) into stale
  from jsonb_array_elements(rev.sources) s
  where private.workflow_source_now(prop.workspace_id, s ->> 'kind', (s ->> 'id')::uuid) is distinct from (s ->> 'revision');
  if stale is not null then
    return jsonb_build_object('outcome', 'source_changed', 'sources', stale);
  end if;

  -- The command is rebuilt from the stored revision, never from the request.
  begin
    if prop.kind = 'task.create' then
      insert into public.tasks (workspace_id, title, notes, due_at, remind_at, assignee_id, client_id, matter_id, created_by)
      values (
        prop.workspace_id, btrim(rev.payload ->> 'title'), nullif(btrim(coalesce(rev.payload ->> 'notes', '')), ''),
        (rev.payload ->> 'dueAt')::timestamptz, (rev.payload ->> 'remindAt')::timestamptz, (rev.payload ->> 'assigneeId')::uuid,
        case when prop.matter_id is null then prop.client_id end, prop.matter_id, me)
      returning id into made;
      made_kind := 'task';
    else
      insert into public.activities (workspace_id, kind, client_id, matter_id, body, mentions, marked, created_by)
      values (
        prop.workspace_id, 'note', case when prop.matter_id is null then prop.client_id end, prop.matter_id,
        btrim(rev.payload ->> 'body'),
        coalesce((select array_agg(wm.user_id) from public.workspace_members wm
                  where wm.workspace_id = prop.workspace_id
                    and wm.user_id in (select x::uuid from jsonb_array_elements_text(coalesce(rev.payload -> 'mentions', '[]'::jsonb)) x)), '{}'::uuid[]),
        rev.payload ->> 'marked', me)
      returning id into made;
      made_kind := 'note';
    end if;
  exception
    when foreign_key_violation then
      why := 'The colleague or matter this names was removed. Edit it and try again.';
    when check_violation or not_null_violation or invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
      why := 'This can''t be saved as written. Edit it and try again.';
    when insufficient_privilege then
      why := 'Your access doesn''t cover adding this here. A colleague on the matter can approve it.';
  end;
  if why is not null then
    update public.workflow_proposals p set status = 'failed', failure = why, updated_at = now() where p.id = prop.id;
    return jsonb_build_object('outcome', 'failed', 'failure', why);
  end if;

  insert into public.workflow_decisions (workspace_id, proposal_id, revision, decision, request_id, decided_by)
  values (prop.workspace_id, prop.id, p_revision, 'approve', p_request, me) returning id into dec;
  insert into public.workflow_receipts (workspace_id, proposal_id, revision, decision_id, result_kind, result_id, applied_by)
  values (prop.workspace_id, prop.id, p_revision, dec, made_kind, made, me) returning * into rec;
  insert into public.workflow_outbox (workspace_id, topic, proposal_id, receipt_id, payload)
  values (prop.workspace_id, made_kind || '.created', prop.id, rec.id,
    jsonb_build_object('resultKind', made_kind, 'resultId', made, 'runId', prop.run_id, 'clientId', prop.client_id,
                       'matterId', prop.matter_id, 'by', me));
  update public.workflow_proposals p set status = 'applied', failure = null, updated_at = now() where p.id = prop.id;
  return jsonb_build_object('outcome', 'applied', 'replay', false, 'receipt',
    jsonb_build_object('id', rec.id, 'resultKind', rec.result_kind, 'resultId', rec.result_id, 'revision', rec.revision));
end;
$$;
revoke all on function public.workflow_decide(uuid, integer, uuid, text) from public, anon;
grant execute on function public.workflow_decide(uuid, integer, uuid, text) to authenticated, service_role;

-- ───────────────────────────── audit ─────────────────────────────
-- A decision goes in the firm's audit log, behind the matter's wall. No proposed text goes there.
create or replace function private.audit_workflow_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prop public.workflow_proposals;
begin
  select * into prop from public.workflow_proposals p where p.id = new.proposal_id;
  perform private.audit(
    new.workspace_id,
    'workflow.' || case new.decision when 'approve' then 'approved' else 'skipped' end,
    case new.decision
      when 'approve' then 'Approved a proposed ' || case prop.kind when 'task.create' then 'task' else 'note' end
      else 'Skipped a proposed ' || case prop.kind when 'task.create' then 'task' else 'note' end
    end,
    'workflow_proposal', new.proposal_id::text,
    jsonb_build_object('revision', new.revision, 'kind', prop.kind, 'run', prop.run_id),
    new.decided_by, prop.matter_id, prop.client_id);
  return new;
end;
$$;
revoke all on function private.audit_workflow_decision() from public;
create trigger workflow_decisions_audit
  after insert on public.workflow_decisions
  for each row execute function private.audit_workflow_decision();
