-- F track, slice 3: durable events and resume.
--
-- An event is written in the same transaction as the change it reports, by a trigger on that change. It holds ids,
-- the state and revision before and after, who did it and what caused it: never a note's text or a document's body.
-- Each consumer subscribed to the event's topic gets one job for it. A worker claims a job under a lease; a worker
-- that dies loses the lease and another picks the job up from its last checkpoint. Before any work, the job's
-- event is checked against the record as it now stands and against what its actor may still see: superseded work
-- is skipped and says why, and work for someone whose access was taken away is cancelled.
--
-- A job can ask a person to decide (it starts a review run and waits). It never decides: only a signed-in member's
-- own call does that. One switch stops every new claim; nothing already written is lost by it.
--
-- Everything here is the server's. Members reach two things: the firm's recovery list (jobs that ran out of
-- tries, time or budget; owners and admins only) and its Retry.

-- ───────────────────────────── a run started by a job ─────────────────────────────
alter table public.workflow_runs drop constraint workflow_runs_origin_check;
alter table public.workflow_runs add constraint workflow_runs_origin_check check (origin in ('person', 'fixture', 'job'));

-- The part of starting a run that does not depend on who is asking: the checks on each proposal, and the rows.
create or replace function private.workflow_run_insert(ws uuid, c uuid, p_matter uuid, p_title text, p_items jsonb, p_origin text, actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  run uuid;
  item jsonb;
  n integer := 0;
  prop uuid;
begin
  -- A member's session gets here only through workflow_run_create: as themselves, never as a job, and only for a
  -- client or matter they can see.
  if pg_catalog.pg_trigger_depth() = 0 and private.is_member_session()
     and (actor is distinct from (select auth.uid()) or coalesce(p_origin, '') = 'job'
          or not private.is_workspace_member(ws) or not private.can_see_linked(ws, c, p_matter)) then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 200 or coalesce(p_origin, '') not in ('person', 'fixture', 'job')
     or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'a run takes a title and one to fifty proposals' using errcode = 'check_violation';
  end if;
  insert into public.workflow_runs (workspace_id, client_id, matter_id, title, origin, created_by)
  values (ws, c, p_matter, btrim(p_title), p_origin, actor) returning id into run;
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
    values (ws, run, n, item ->> 'kind', c, p_matter, coalesce(item ->> 'requiredRole', 'member'), actor)
    returning id into prop;
    insert into public.workflow_proposal_revisions (proposal_id, workspace_id, revision, payload, sources, written_by)
    values (prop, ws, 1, item -> 'payload', coalesce(item -> 'sources', '[]'::jsonb), actor);
    n := n + 1;
  end loop;
  return run;
end;
$$;
revoke all on function private.workflow_run_insert(uuid, uuid, uuid, text, jsonb, text, uuid) from public, anon;
grant execute on function private.workflow_run_insert(uuid, uuid, uuid, text, jsonb, text, uuid) to authenticated, service_role;

-- As before (20261224005800), over the shared part above.
create or replace function public.workflow_run_create(p_client uuid, p_matter uuid, p_title text, p_items jsonb, p_origin text default 'person')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  c uuid;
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
  -- A signed-in member's run is a person's, whatever the call says.
  if private.is_member_session() or coalesce(p_origin, '') = 'job' then
    p_origin := 'person';
  end if;
  return private.workflow_run_insert(ws, c, p_matter, p_title, p_items, p_origin, (select auth.uid()));
end;
$$;

-- ───────────────────────────── tables ─────────────────────────────
create table public.workflow_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  topic text not null check (topic ~ '^[a-z_]+\.[a-z_]+$' and length(topic) <= 60),
  subject_kind text not null check (subject_kind ~ '^[a-z_]+$' and length(subject_kind) <= 40),
  subject_id uuid not null,
  client_id uuid,
  matter_id uuid,
  -- The record's state and revision before and after: short words and counters, never its content.
  previous_state text check (previous_state is null or length(previous_state) <= 40),
  state text check (state is null or length(state) <= 40),
  previous_revision text check (previous_revision is null or length(previous_revision) <= 40),
  revision text check (revision is null or length(revision) <= 40),
  actor_id uuid references auth.users (id),
  -- What made it: the table or function the change came through, and that row's id.
  cause text not null check (cause ~ '^[a-z_.]+$' and length(cause) <= 60),
  cause_id text check (cause_id is null or length(cause_id) <= 60),
  -- The same change reported twice is one event.
  dedupe_key text not null check (length(dedupe_key) <= 300),
  occurred_at timestamptz not null default now(),
  unique (workspace_id, dedupe_key),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index workflow_events_subject_idx on public.workflow_events (workspace_id, subject_kind, subject_id, topic, id);
create index workflow_events_client_idx on public.workflow_events (client_id, workspace_id);
create index workflow_events_matter_idx on public.workflow_events (matter_id, workspace_id);
create index workflow_events_actor_idx on public.workflow_events (actor_id);

-- Who listens. A new version of a consumer is a new row: its jobs never mix with the old version's.
create table public.workflow_consumers (
  name text not null check (name ~ '^[a-z][a-z0-9_.-]*$' and length(name) <= 60),
  version integer not null check (version >= 1),
  -- What the work is, in the words the recovery list shows an owner: "Follow-up after a signed agreement".
  label text not null check (length(btrim(label)) between 1 and 120),
  topics text[] not null check (cardinality(topics) between 1 and 20),
  enabled boolean not null default true,
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  max_elapsed_seconds integer not null default 86400 check (max_elapsed_seconds between 1 and 2592000),
  -- Money a job may spend, in cents. Nothing by default.
  max_cost_cents integer not null default 0 check (max_cost_cents >= 0),
  created_at timestamptz not null default now(),
  primary key (name, version)
);

-- The one switch. Stopped: no worker claims anything; jobs, checkpoints and receipts stay as they are.
create table public.workflow_settings (
  id boolean primary key default true check (id),
  claims_stopped boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.workflow_settings (id) values (true);

create table public.workflow_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  event_id bigint not null references public.workflow_events (id) on delete cascade,
  consumer text not null,
  consumer_version integer not null,
  -- The event's topic, kept here for the recovery list (members never read events).
  topic text not null,
  label text not null,
  client_id uuid,
  matter_id uuid,
  -- Whose permissions the work runs under: the event's actor. Losing sight of the client or matter cancels it.
  on_behalf_of uuid references auth.users (id),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'waiting', 'done', 'skipped', 'cancelled', 'exhausted')),
  -- Why it ended without doing the work, or ran out: superseded, access_revoked, attempts, elapsed, cost…
  reason text check (reason is null or length(reason) <= 120),
  attempts integer not null default 0 check (attempts >= 0),
  lease_owner text check (lease_owner is null or length(lease_owner) <= 120),
  lease_until timestamptz,
  -- Where the work got to, written before every wait: ids and step names, not content.
  checkpoint jsonb not null default '{}'::jsonb check (jsonb_typeof(checkpoint) = 'object' and pg_column_size(checkpoint) <= 16384),
  waiting_for text check (waiting_for is null or waiting_for in ('time', 'decision')),
  wait_until timestamptz,
  -- The review run a waiting job asked a person to decide.
  run_id uuid references public.workflow_runs (id) on delete set null,
  cost_cents integer not null default 0 check (cost_cents >= 0),
  last_error text check (last_error is null or length(last_error) <= 300),
  -- The elapsed-time limit counts from here: when the job was made, or last sent back by Retry.
  clock_from timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (event_id, consumer, consumer_version),
  foreign key (consumer, consumer_version) references public.workflow_consumers (name, version) on delete cascade,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index workflow_jobs_workspace_idx on public.workflow_jobs (workspace_id, status);
create index workflow_jobs_event_idx on public.workflow_jobs (event_id);
create index workflow_jobs_claim_idx on public.workflow_jobs (consumer, consumer_version, status, created_at);
create index workflow_jobs_client_idx on public.workflow_jobs (client_id, workspace_id);
create index workflow_jobs_matter_idx on public.workflow_jobs (matter_id, workspace_id);
create index workflow_jobs_actor_idx on public.workflow_jobs (on_behalf_of);
create index workflow_jobs_run_idx on public.workflow_jobs (run_id);

alter table public.workflow_events enable row level security;
alter table public.workflow_consumers enable row level security;
alter table public.workflow_settings enable row level security;
alter table public.workflow_jobs enable row level security;

-- The recovery list: an owner or admin sees the firm's jobs that ran out, behind the matter's wall. Nothing else
-- here is a member's to read.
create policy workflow_jobs_recovery on public.workflow_jobs for select to authenticated
  using (
    status = 'exhausted'
    and exists (select 1 from public.workspace_members wm
                where wm.workspace_id = workflow_jobs.workspace_id and wm.user_id = (select auth.uid()) and wm.role in ('owner', 'admin'))
    and (client_id is null or (select private.can_see_linked(workspace_id, client_id, matter_id)))
  );

revoke all on public.workflow_events, public.workflow_consumers, public.workflow_settings, public.workflow_jobs from anon, authenticated;
-- The columns the recovery list shows. A checkpoint, and whose access the job runs under, stay the server's.
grant select (id, workspace_id, consumer, consumer_version, topic, label, client_id, matter_id, status, reason, attempts, last_error, updated_at)
  on public.workflow_jobs to authenticated;
grant all on public.workflow_events, public.workflow_consumers, public.workflow_settings, public.workflow_jobs to service_role;

-- ───────────────────────────── writing an event ─────────────────────────────
-- Called by triggers, in the transaction of the change they report. Returns the event's id, or null when this
-- change was already reported. The same change is the same topic, record, revision and state: a source whose
-- state can come round again (sent, withdrawn, sent) must give a revision that moves each time.
create or replace function private.workflow_emit(
  ws uuid, p_topic text, p_kind text, p_id uuid, p_client uuid, p_matter uuid,
  p_previous_state text, p_state text, p_previous_revision text, p_revision text,
  p_actor uuid, p_cause text, p_cause_id text
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  made bigint;
begin
  if pg_catalog.pg_trigger_depth() = 0 and private.is_member_session() then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  insert into public.workflow_events
    (workspace_id, topic, subject_kind, subject_id, client_id, matter_id, previous_state, state, previous_revision, revision,
     actor_id, cause, cause_id, dedupe_key)
  values (ws, p_topic, p_kind, p_id, p_client, p_matter, p_previous_state, p_state, p_previous_revision, p_revision,
     p_actor, p_cause, p_cause_id,
     p_topic || '|' || p_kind || '|' || p_id::text || '|' || coalesce(p_revision, '') || '|' || coalesce(p_state, ''))
  on conflict (workspace_id, dedupe_key) do nothing
  returning id into made;
  return made;
end;
$$;
revoke all on function private.workflow_emit(uuid, text, text, uuid, uuid, uuid, text, text, text, text, uuid, text, text) from public, anon;
grant execute on function private.workflow_emit(uuid, text, text, uuid, uuid, uuid, text, text, text, text, uuid, text, text) to authenticated, service_role;

-- The server's way in (a product without a trigger yet, and tests).
create or replace function public.workflow_event_emit(
  ws uuid, p_topic text, p_kind text, p_id uuid, p_client uuid, p_matter uuid,
  p_previous_state text, p_state text, p_previous_revision text, p_revision text,
  p_actor uuid, p_cause text, p_cause_id text
)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if private.is_member_session() then
    raise exception 'only the server writes events' using errcode = 'insufficient_privilege';
  end if;
  return private.workflow_emit(ws, p_topic, p_kind, p_id, p_client, p_matter, p_previous_state, p_state, p_previous_revision, p_revision, p_actor, p_cause, p_cause_id);
end;
$$;
revoke all on function public.workflow_event_emit(uuid, text, text, uuid, uuid, uuid, text, text, text, text, uuid, text, text) from public, anon;
grant execute on function public.workflow_event_emit(uuid, text, text, uuid, uuid, uuid, text, text, text, text, uuid, text, text) to authenticated, service_role;

-- A new event: one job for each consumer that listens to its topic.
create or replace function private.workflow_enqueue()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workflow_jobs (workspace_id, event_id, consumer, consumer_version, topic, label, client_id, matter_id, on_behalf_of)
  select new.workspace_id, new.id, c.name, c.version, new.topic, c.label, new.client_id, new.matter_id, new.actor_id
  from public.workflow_consumers c
  where c.enabled and new.topic = any (c.topics)
  on conflict (event_id, consumer, consumer_version) do nothing;
  return new;
end;
$$;
revoke all on function private.workflow_enqueue() from public;
create trigger workflow_events_enqueue after insert on public.workflow_events
  for each row execute function private.workflow_enqueue();

-- The first source: a change saved through the review panel (slice 2's outbox row), in that same transaction.
create or replace function private.workflow_emit_from_outbox()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.workflow_emit(
    new.workspace_id, new.topic, new.payload ->> 'resultKind', (new.payload ->> 'resultId')::uuid,
    (new.payload ->> 'clientId')::uuid, (new.payload ->> 'matterId')::uuid,
    null, 'created', null, '1', (new.payload ->> 'by')::uuid, 'workflow_receipt', new.receipt_id::text);
  return new;
end;
$$;
revoke all on function private.workflow_emit_from_outbox() from public;
create trigger workflow_outbox_emit after insert on public.workflow_outbox
  for each row execute function private.workflow_emit_from_outbox();

-- ───────────────────────────── the record as it now stands ─────────────────────────────
-- A subject's state now, in the word an event would carry; null for a kind this doesn't know (no check is made)
-- and 'gone' for one that is deleted or missing.
create or replace function private.workflow_subject_state(ws uuid, p_kind text, p_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  s text;
begin
  if pg_catalog.pg_trigger_depth() = 0 and private.is_member_session() then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  case p_kind
    when 'agreement' then
      select case when g.deleted_at is null then g.status else 'gone' end into s from public.agreements g where g.id = p_id and g.workspace_id = ws;
    when 'task' then
      select case when t.deleted_at is not null then 'gone' when t.completed_at is not null then 'done' else 'created' end into s
      from public.tasks t where t.id = p_id and t.workspace_id = ws;
    when 'note' then
      select case when a.deleted_at is null then 'created' else 'gone' end into s from public.activities a where a.id = p_id and a.workspace_id = ws;
    else
      return null;
  end case;
  return coalesce(s, 'gone');
end;
$$;
revoke all on function private.workflow_subject_state(uuid, text, uuid) from public, anon;
grant execute on function private.workflow_subject_state(uuid, text, uuid) to authenticated, service_role;

create or replace function private.workflow_server_only()
returns void language plpgsql set search_path = '' as $$
begin
  if private.is_member_session() then
    raise exception 'only the server runs jobs' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function private.workflow_server_only() from public, anon;
grant execute on function private.workflow_server_only() to authenticated, service_role;

-- ───────────────────────────── claiming ─────────────────────────────
-- Claims one job for a worker, under a lease, or returns null: nothing to do, the consumer is off, or claims are
-- stopped. A job is claimable when it is queued, when it waits on a time that has come or on a review run with
-- nothing left to decide, or when it was running and its worker's lease ran out (the worker died: the next one
-- carries on from the checkpoint).
--
-- Before a job is handed over it is checked, and ended here if the work should not happen:
--   cancelled / access_revoked   its actor left the firm or can no longer see the client or matter
--   skipped   / superseded       the record has moved on from the state the event reported, or a later event
--                                reports the same state (or, for a record this can't read, any later event)
--   exhausted / attempts|elapsed it ran out of tries or time (it goes to the recovery list)
create or replace function public.workflow_job_claim(p_consumer text, p_version integer, p_worker text, p_lease_seconds integer default 60)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.workflow_consumers;
  j public.workflow_jobs;
  e public.workflow_events;
  now_state text;
  fresh boolean;
  clock timestamptz;
begin
  perform private.workflow_server_only();
  if length(coalesce(p_worker, '')) not between 1 and 120 or coalesce(p_lease_seconds, 0) not between 1 and 3600 then
    raise exception 'a claim takes a worker name and a lease of 1 to 3600 seconds' using errcode = 'check_violation';
  end if;
  -- Anything waiting for someone who has lost access is cancelled now, whichever consumer it is for and
  -- whether or not claims are stopped: it would otherwise wait for good.
  update public.workflow_jobs w
  set status = 'cancelled', reason = 'access_revoked', lease_owner = null, lease_until = null, finished_at = now(), updated_at = now()
  where w.status in ('queued', 'waiting') and w.on_behalf_of is not null
    and not private.linked_visible_to(w.on_behalf_of, w.workspace_id, w.client_id, w.matter_id);

  if (select s.claims_stopped from public.workflow_settings s) then
    return null;
  end if;
  select * into c from public.workflow_consumers k where k.name = p_consumer and k.version = p_version;
  if c.name is null or not c.enabled then
    return null;
  end if;

  loop
    select * into j from public.workflow_jobs w
    where w.consumer = p_consumer and w.consumer_version = p_version
      and (
        (w.status = 'queued' and (w.wait_until is null or w.wait_until <= now()))
        or (w.status = 'running' and w.lease_until < now())
        or (w.status = 'waiting' and w.waiting_for = 'time' and w.wait_until <= now())
        or (w.status = 'waiting' and w.waiting_for = 'decision'
            and not exists (select 1 from public.workflow_proposals p where p.run_id = w.run_id and p.status in ('pending', 'failed')))
      )
    order by w.created_at, w.id
    limit 1
    for update skip locked;
    if j.id is null then
      return null;
    end if;
    select * into e from public.workflow_events ev where ev.id = j.event_id;

    if j.on_behalf_of is not null
       and not private.linked_visible_to(j.on_behalf_of, j.workspace_id, j.client_id, j.matter_id) then
      update public.workflow_jobs w set status = 'cancelled', reason = 'access_revoked', lease_owner = null, lease_until = null,
        finished_at = now(), updated_at = now() where w.id = j.id;
      continue;
    end if;

    now_state := private.workflow_subject_state(e.workspace_id, e.subject_kind, e.subject_id);
    -- Where the record's state can be read, that decides: an event that arrives late about an earlier status is
    -- the stale one, whatever order they were written in. Otherwise the newest event about the record wins.
    -- A job coming back from a person's decision is not checked again: they decided knowing how things stood.
    if j.run_id is null and ((e.state is not null and now_state is not null and now_state is distinct from e.state)
       or exists (select 1 from public.workflow_events later
                  where later.workspace_id = e.workspace_id and later.subject_kind = e.subject_kind and later.subject_id = e.subject_id
                    and later.topic = e.topic and later.id > e.id
                    and (now_state is null or e.state is null or later.state is not distinct from e.state))) then
      update public.workflow_jobs w set status = 'skipped', reason = 'superseded', lease_owner = null, lease_until = null,
        finished_at = now(), updated_at = now() where w.id = j.id;
      continue;
    end if;

    -- Picking a job up after a wait is the same try carrying on, and the time it waited is not time it ran.
    fresh := j.status in ('queued', 'running');
    clock := case when j.status = 'waiting' then j.clock_from + (now() - j.updated_at) else j.clock_from end;
    if (fresh and j.attempts >= c.max_attempts) or now() - clock > make_interval(secs => c.max_elapsed_seconds) then
      update public.workflow_jobs w set status = 'exhausted',
        reason = case when fresh and j.attempts >= c.max_attempts then 'attempts' else 'elapsed' end,
        lease_owner = null, lease_until = null, updated_at = now() where w.id = j.id;
      continue;
    end if;

    update public.workflow_jobs w
    set status = 'running', attempts = w.attempts + case when fresh then 1 else 0 end, clock_from = clock, lease_owner = p_worker, lease_until = now() + make_interval(secs => p_lease_seconds),
        waiting_for = null, wait_until = null, updated_at = now()
    where w.id = j.id returning * into j;
    return jsonb_build_object(
      'id', j.id, 'attempt', j.attempts, 'checkpoint', j.checkpoint, 'runId', j.run_id, 'onBehalfOf', j.on_behalf_of,
      'firmId', j.workspace_id, 'clientId', j.client_id, 'matterId', j.matter_id,
      'event', jsonb_build_object(
        'id', e.id, 'topic', e.topic, 'subjectKind', e.subject_kind, 'subjectId', e.subject_id,
        'previousState', e.previous_state, 'state', e.state, 'previousRevision', e.previous_revision, 'revision', e.revision,
        'actorId', e.actor_id, 'cause', e.cause, 'causeId', e.cause_id, 'occurredAt', e.occurred_at));
  end loop;
end;
$$;
revoke all on function public.workflow_job_claim(text, integer, text, integer) from public, anon;
grant execute on function public.workflow_job_claim(text, integer, text, integer) to authenticated, service_role;

-- The job, locked, if this worker still holds its lease; else null (another worker has it now, or it ended).
create or replace function private.workflow_job_held(p_job uuid, p_worker text)
returns public.workflow_jobs language plpgsql security definer set search_path = '' as $$
declare
  j public.workflow_jobs;
begin
  perform private.workflow_server_only();
  select * into j from public.workflow_jobs w where w.id = p_job for update;
  if j.id is null or j.status <> 'running' or j.lease_owner is distinct from p_worker or j.lease_until < now() then
    return null;
  end if;
  return j;
end;
$$;
revoke all on function private.workflow_job_held(uuid, text) from public, anon;
grant execute on function private.workflow_job_held(uuid, text) to authenticated, service_role;

-- Saves where the work got to, renews the lease, and counts what it has spent. With p_wait_seconds the job is
-- put down until then. Returns 'ok', 'lost' (the lease is someone else's now: stop) or 'exhausted' (over budget).
create or replace function public.workflow_job_checkpoint(
  p_job uuid, p_worker text, p_checkpoint jsonb, p_wait_seconds integer default null, p_cost_cents integer default 0, p_lease_seconds integer default 60
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  j public.workflow_jobs;
  cap integer;
begin
  j := private.workflow_job_held(p_job, p_worker);
  if j.id is null then
    return 'lost';
  end if;
  if p_checkpoint is null or jsonb_typeof(p_checkpoint) <> 'object' or coalesce(p_cost_cents, 0) < 0
     or (p_wait_seconds is not null and p_wait_seconds not between 0 and 2592000) or coalesce(p_lease_seconds, 0) not between 1 and 3600 then
    raise exception 'a checkpoint is an object, with a wait and a cost that are not negative' using errcode = 'check_violation';
  end if;
  select k.max_cost_cents into cap from public.workflow_consumers k where k.name = j.consumer and k.version = j.consumer_version;
  if j.cost_cents + coalesce(p_cost_cents, 0) > cap then
    update public.workflow_jobs w set status = 'exhausted', reason = 'cost', checkpoint = p_checkpoint,
      cost_cents = j.cost_cents + coalesce(p_cost_cents, 0), lease_owner = null, lease_until = null, updated_at = now()
    where w.id = j.id;
    return 'exhausted';
  end if;
  update public.workflow_jobs w
  set checkpoint = p_checkpoint, cost_cents = j.cost_cents + coalesce(p_cost_cents, 0), updated_at = now(),
      status = case when p_wait_seconds is null then 'running' else 'waiting' end,
      waiting_for = case when p_wait_seconds is null then null else 'time' end,
      wait_until = case when p_wait_seconds is null then null else now() + make_interval(secs => p_wait_seconds) end,
      lease_owner = case when p_wait_seconds is null then p_worker end,
      lease_until = case when p_wait_seconds is null then now() + make_interval(secs => p_lease_seconds) end
  where w.id = j.id;
  return 'ok';
end;
$$;
revoke all on function public.workflow_job_checkpoint(uuid, text, jsonb, integer, integer, integer) from public, anon;
grant execute on function public.workflow_job_checkpoint(uuid, text, jsonb, integer, integer, integer) to authenticated, service_role;

-- Asks a person to decide: starts a review run in the actor's name and puts the job down until every proposal in
-- it is decided. A job proposes; it has no way to approve. Returns the run's id, or null when the lease is lost.
create or replace function public.workflow_job_ask(p_job uuid, p_worker text, p_title text, p_items jsonb, p_checkpoint jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  j public.workflow_jobs;
  c uuid;
  run uuid;
begin
  j := private.workflow_job_held(p_job, p_worker);
  if j.id is null then
    return null;
  end if;
  if j.on_behalf_of is null or j.client_id is null then
    raise exception 'a job with no actor or client has nobody to ask' using errcode = 'check_violation';
  end if;
  if j.run_id is not null then
    raise exception 'this job has already asked' using errcode = 'check_violation';
  end if;
  if not private.linked_visible_to(j.on_behalf_of, j.workspace_id, j.client_id, j.matter_id) then
    update public.workflow_jobs w set status = 'cancelled', reason = 'access_revoked', lease_owner = null, lease_until = null,
      finished_at = now(), updated_at = now() where w.id = j.id;
    return null;
  end if;
  c := j.client_id;
  run := private.workflow_run_insert(j.workspace_id, c, j.matter_id, p_title, p_items, 'job', j.on_behalf_of);
  update public.workflow_jobs w
  set status = 'waiting', waiting_for = 'decision', wait_until = null, run_id = run, checkpoint = coalesce(p_checkpoint, '{}'::jsonb),
      lease_owner = null, lease_until = null, updated_at = now()
  where w.id = j.id;
  return run;
end;
$$;
revoke all on function public.workflow_job_ask(uuid, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.workflow_job_ask(uuid, text, text, jsonb, jsonb) to authenticated, service_role;

-- Ends a job: done, or skipped with the reason. False when the lease is lost (the other worker's result stands).
create or replace function public.workflow_job_finish(p_job uuid, p_worker text, p_outcome text, p_reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  j public.workflow_jobs;
begin
  j := private.workflow_job_held(p_job, p_worker);
  if j.id is null then
    return false;
  end if;
  if coalesce(p_outcome, '') not in ('done', 'skipped') or (p_outcome = 'skipped' and length(btrim(coalesce(p_reason, ''))) = 0) then
    raise exception 'a job ends done, or skipped with a reason' using errcode = 'check_violation';
  end if;
  update public.workflow_jobs w set status = p_outcome, reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 120),
    lease_owner = null, lease_until = null, finished_at = now(), updated_at = now()
  where w.id = j.id;
  return true;
end;
$$;
revoke all on function public.workflow_job_finish(uuid, text, text, text) from public, anon;
grant execute on function public.workflow_job_finish(uuid, text, text, text) to authenticated, service_role;

-- A try that failed: back in the queue after a pause that doubles each time, or onto the recovery list when the
-- tries are used up. Returns 'retry', 'exhausted' or 'lost'. The error is a short code or sentence, never content.
create or replace function public.workflow_job_fail(p_job uuid, p_worker text, p_error text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  j public.workflow_jobs;
  cap integer;
begin
  j := private.workflow_job_held(p_job, p_worker);
  if j.id is null then
    return 'lost';
  end if;
  select k.max_attempts into cap from public.workflow_consumers k where k.name = j.consumer and k.version = j.consumer_version;
  if j.attempts >= cap then
    update public.workflow_jobs w set status = 'exhausted', reason = 'attempts', last_error = left(coalesce(p_error, 'failed'), 300),
      lease_owner = null, lease_until = null, updated_at = now() where w.id = j.id;
    return 'exhausted';
  end if;
  update public.workflow_jobs w set status = 'queued', last_error = left(coalesce(p_error, 'failed'), 300),
    wait_until = now() + make_interval(secs => least(3600, 30 * power(2, j.attempts - 1)::integer)),
    lease_owner = null, lease_until = null, updated_at = now() where w.id = j.id;
  return 'retry';
end;
$$;
revoke all on function public.workflow_job_fail(uuid, text, text) from public, anon;
grant execute on function public.workflow_job_fail(uuid, text, text) to authenticated, service_role;

-- ───────────────────────────── recovery ─────────────────────────────
-- Retry, from the recovery list: an owner or admin who can see the job's client or matter sends an exhausted job
-- back to the queue with its tries, clock and spend reset. Its checkpoint is kept, so it carries on, not over.
-- Returns true; null when there is no such job for this member.
create or replace function public.workflow_job_retry(p_job uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  j public.workflow_jobs;
begin
  if (select auth.uid()) is null then
    return null;
  end if;
  if not exists (
    select 1 from public.workflow_jobs w
    join public.workspace_members wm on wm.workspace_id = w.workspace_id and wm.user_id = (select auth.uid()) and wm.role in ('owner', 'admin')
    where w.id = p_job and w.status = 'exhausted'
      and (w.client_id is null or private.can_see_linked(w.workspace_id, w.client_id, w.matter_id))
  ) then
    return null;
  end if;
  select * into j from public.workflow_jobs w where w.id = p_job for update;
  if j.id is null or j.status <> 'exhausted' then
    return null;
  end if;
  update public.workflow_jobs w set status = 'queued', reason = null, attempts = 0, cost_cents = 0, clock_from = now(),
    wait_until = null, waiting_for = null, lease_owner = null, lease_until = null, updated_at = now()
  where w.id = j.id;
  return true;
end;
$$;
revoke all on function public.workflow_job_retry(uuid) from public, anon;
grant execute on function public.workflow_job_retry(uuid) to authenticated, service_role;

-- A Retry goes in the firm's audit log, behind the matter's wall.
create or replace function private.audit_workflow_retry()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'workflow.job_retried', 'Sent a stopped background job back to the queue',
    'workflow_job', new.id::text, jsonb_build_object('consumer', new.consumer, 'version', new.consumer_version, 'stopped', old.reason),
    null, new.matter_id, new.client_id);
  return new;
end;
$$;
revoke all on function private.audit_workflow_retry() from public;
create trigger workflow_jobs_retry_audit
  after update of status on public.workflow_jobs
  for each row when (old.status = 'exhausted' and new.status = 'queued')
  execute function private.audit_workflow_retry();

-- ───────────────────────────── the server's settings ─────────────────────────────
create or replace function public.workflow_claims_stop(p_stopped boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.workflow_server_only();
  update public.workflow_settings s set claims_stopped = coalesce(p_stopped, true), updated_at = now();
  return coalesce(p_stopped, true);
end;
$$;
revoke all on function public.workflow_claims_stop(boolean) from public, anon;
grant execute on function public.workflow_claims_stop(boolean) to authenticated, service_role;

-- Registers a consumer version (or changes its limits). Its jobs are made for events from now on.
create or replace function public.workflow_consumer_set(
  p_name text, p_version integer, p_label text, p_topics text[], p_enabled boolean default true,
  p_max_attempts integer default 5, p_max_elapsed_seconds integer default 86400, p_max_cost_cents integer default 0
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.workflow_server_only();
  insert into public.workflow_consumers (name, version, label, topics, enabled, max_attempts, max_elapsed_seconds, max_cost_cents)
  values (p_name, p_version, btrim(p_label), p_topics, coalesce(p_enabled, true), p_max_attempts, p_max_elapsed_seconds, p_max_cost_cents)
  on conflict (name, version) do update
    set label = excluded.label, topics = excluded.topics, enabled = excluded.enabled, max_attempts = excluded.max_attempts,
        max_elapsed_seconds = excluded.max_elapsed_seconds, max_cost_cents = excluded.max_cost_cents;
end;
$$;
revoke all on function public.workflow_consumer_set(text, integer, text, text[], boolean, integer, integer, integer) from public, anon;
grant execute on function public.workflow_consumer_set(text, integer, text, text[], boolean, integer, integer, integer) to authenticated, service_role;
