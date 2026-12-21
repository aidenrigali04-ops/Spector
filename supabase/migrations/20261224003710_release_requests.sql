-- Approval before anything leaves (O: Firm operations, slice 1). Advice, a filing or a message to the client goes
-- out of the firm only as a package a lawyer approved: its document at the revision they read, who it goes to, the
-- attachments at their revisions, the facts it cites, its purpose and how long the approval lasts. Change any of
-- those and the approval no longer holds. An internal draft is labelled internal and never leaves. There is no email:
-- the package is handed off by copying it, as in the Agreements Outbox, and Spector records "Handed off", never
-- "Delivered"; whoever handed it off says later whether it arrived. Every step names who, when and which version.

-- ───────────────────────────── the package ─────────────────────────────
create table public.release_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid not null,
  kind text not null check (kind in ('advice', 'filing', 'client_message', 'internal')),
  title text not null check (length(title) between 1 and 200),
  purpose text not null check (length(purpose) between 1 and 1000),
  -- What is sent: a document of the matter (or of its client). Its revision is read live, and bound on approval.
  document_id uuid not null,
  status text not null default 'draft' check (status in (
    'draft', 'awaiting_approval', 'approved', 'handed_off', 'confirmed', 'failed', 'delivery_unknown')),
  -- Each request for approval is a round; a round is handed off at most once.
  round integer not null default 0 check (round >= 0),
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz,
  request_note text check (length(request_note) between 1 and 1000),
  approver_id uuid references auth.users (id) on delete set null,
  -- Until when an approval of this round holds; asked for with the request, and part of what is approved.
  expires_at timestamptz,
  -- The last decision: who, when, what, and of which version (the snapshot and its fingerprint).
  decision text check (decision in ('approved', 'changes')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (length(decision_note) between 1 and 1000),
  approved_snapshot jsonb check (approved_snapshot is null or jsonb_typeof(approved_snapshot) = 'object'),
  approved_fingerprint text check (approved_fingerprint ~ '^[0-9a-f]{64}$'),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'approved') <= (approved_fingerprint is not null and decision = 'approved')),
  check ((decision = 'changes') <= (decision_note is not null)),
  check ((status = 'awaiting_approval') <= (approver_id is not null and expires_at is not null)),
  check (kind <> 'internal' or status = 'draft'),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index release_requests_matter_idx on public.release_requests (matter_id, workspace_id, updated_at desc);
create index release_requests_client_idx on public.release_requests (client_id, workspace_id);
create index release_requests_workspace_idx on public.release_requests (workspace_id);
create index release_requests_document_idx on public.release_requests (document_id, workspace_id);
create index release_requests_approver_idx on public.release_requests (approver_id) where approver_id is not null;
create index release_requests_requested_by_idx on public.release_requests (requested_by) where requested_by is not null;
create index release_requests_decided_by_idx on public.release_requests (decided_by) where decided_by is not null;
create index release_requests_created_by_idx on public.release_requests (created_by) where created_by is not null;

-- Who it goes to: a name and where (an email, a court's filing system, a postal address).
create table public.release_recipients (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position integer not null check (position between 0 and 49),
  name text not null check (length(name) between 1 and 200),
  address text not null check (length(address) between 1 and 320),
  unique (release_id, position),
  foreign key (release_id, workspace_id) references public.release_requests (id, workspace_id) on delete cascade
);
create index release_recipients_release_idx on public.release_recipients (release_id, workspace_id);
create index release_recipients_workspace_idx on public.release_recipients (workspace_id);

-- What goes with it: other documents of the matter, at the revision they're at.
create table public.release_attachments (
  release_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  document_id uuid not null,
  primary key (release_id, document_id),
  foreign key (release_id, workspace_id) references public.release_requests (id, workspace_id) on delete cascade,
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index release_attachments_release_idx on public.release_attachments (release_id, workspace_id);
create index release_attachments_workspace_idx on public.release_attachments (workspace_id);
create index release_attachments_document_idx on public.release_attachments (document_id, workspace_id);

-- The matter's facts it relies on, as they read.
create table public.release_facts (
  release_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  fact_id uuid not null references public.matter_facts (id) on delete cascade,
  primary key (release_id, fact_id),
  foreign key (release_id, workspace_id) references public.release_requests (id, workspace_id) on delete cascade
);
create index release_facts_release_idx on public.release_facts (release_id, workspace_id);
create index release_facts_workspace_idx on public.release_facts (workspace_id);
create index release_facts_fact_idx on public.release_facts (fact_id);

-- Each hand-off: one per approved round, so two tries can't release the same version twice.
create table public.release_handoffs (
  release_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  round integer not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  how text not null check (how in ('copied', 'marked')),
  handed_off_by uuid references auth.users (id) on delete set null,
  handed_off_at timestamptz not null default now(),
  outcome text check (outcome in ('confirmed', 'failed', 'delivery_unknown')),
  outcome_note text check (length(outcome_note) between 1 and 1000),
  outcome_by uuid references auth.users (id) on delete set null,
  outcome_at timestamptz,
  primary key (release_id, round),
  check ((outcome is null) = (outcome_at is null)),
  foreign key (release_id, workspace_id) references public.release_requests (id, workspace_id) on delete cascade
);
create index release_handoffs_release_idx on public.release_handoffs (release_id, workspace_id);
create index release_handoffs_workspace_idx on public.release_handoffs (workspace_id);
create index release_handoffs_by_idx on public.release_handoffs (handed_off_by) where handed_off_by is not null;
create index release_handoffs_outcome_by_idx on public.release_handoffs (outcome_by) where outcome_by is not null;

-- The trail: every step, who took it, when, and against which version.
create table public.release_events (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in (
    'created', 'edited', 'approval_requested', 'approved', 'changes_requested', 'approval_voided',
    'handed_off', 'confirmed', 'failed', 'delivery_unknown')),
  actor_id uuid references auth.users (id) on delete set null,
  at timestamptz not null default now(),
  round integer not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  foreign key (release_id, workspace_id) references public.release_requests (id, workspace_id) on delete cascade
);
create index release_events_release_idx on public.release_events (release_id, workspace_id, at);
create index release_events_workspace_idx on public.release_events (workspace_id);
create index release_events_actor_idx on public.release_events (actor_id) where actor_id is not null;

-- Read with the matter; written only by the functions below.
alter table public.release_requests enable row level security;
alter table public.release_recipients enable row level security;
alter table public.release_attachments enable row level security;
alter table public.release_facts enable row level security;
alter table public.release_handoffs enable row level security;
alter table public.release_events enable row level security;
revoke all on public.release_requests, public.release_recipients, public.release_attachments, public.release_facts,
  public.release_handoffs, public.release_events from anon, authenticated;
grant select on public.release_requests, public.release_recipients, public.release_attachments, public.release_facts,
  public.release_handoffs, public.release_events to authenticated;
create policy release_requests_select on public.release_requests for select to authenticated
  using (private.can_see_linked(workspace_id, client_id, matter_id));
create policy release_recipients_select on public.release_recipients for select to authenticated
  using (exists (select 1 from public.release_requests r where r.id = release_id));
create policy release_attachments_select on public.release_attachments for select to authenticated
  using (exists (select 1 from public.release_requests r where r.id = release_id));
create policy release_facts_select on public.release_facts for select to authenticated
  using (exists (select 1 from public.release_requests r where r.id = release_id));
create policy release_handoffs_select on public.release_handoffs for select to authenticated
  using (exists (select 1 from public.release_requests r where r.id = release_id));
create policy release_events_select on public.release_events for select to authenticated
  using (exists (select 1 from public.release_requests r where r.id = release_id));

-- ───────────────────────────── what an approval is of ─────────────────────────────
-- The parts that matter to whoever receives it: its kind and purpose, the document at its revision, who it goes to,
-- each attachment at its revision, each cited fact as it reads, and until when the approval holds. Not the title,
-- which is the firm's own label. A document in the trash or moved to another matter reads differently too.
create or replace function private.release_snapshot(p_release uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  r public.release_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database reads a package this way' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.release_requests x where x.id = p_release;
  return jsonb_build_object(
    'kind', r.kind,
    'purpose', r.purpose,
    'expires_at', r.expires_at,
    'document', (select jsonb_build_object('id', d.id, 'revision', d.revision, 'matter_id', d.matter_id,
                                           'deleted', d.deleted_at is not null)
                 from public.documents d where d.id = r.document_id),
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'address', x.address) order by x.position)
                            from public.release_recipients x where x.release_id = r.id), '[]'::jsonb),
    'attachments', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'revision', d.revision, 'matter_id', d.matter_id,
                                                                 'deleted', d.deleted_at is not null) order by d.id)
                             from public.release_attachments a join public.documents d on d.id = a.document_id
                             where a.release_id = r.id), '[]'::jsonb),
    'facts', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'label', f.label, 'value', f.value)
                                        order by f.id)
                       from public.release_facts rf join public.matter_facts f on f.id = rf.fact_id
                       where rf.release_id = r.id), '[]'::jsonb));
end;
$$;
revoke all on function private.release_snapshot(uuid) from public, anon;
grant execute on function private.release_snapshot(uuid) to authenticated, service_role;

create or replace function private.release_fingerprint(p_snapshot jsonb)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_snapshot::text, 'UTF8')), 'hex');
$$;
revoke all on function private.release_fingerprint(jsonb) from public, anon;
grant execute on function private.release_fingerprint(jsonb) to authenticated, service_role;

-- Which parts read differently from the approved version: 'purpose', 'document', 'recipients', 'attachments',
-- 'facts', 'expires_at', 'kind'.
create or replace function private.release_changed(p_was jsonb, p_now jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}')
  from jsonb_object_keys(coalesce(p_was, '{}'::jsonb) || coalesce(p_now, '{}'::jsonb)) k
  where p_was -> k is distinct from p_now -> k;
$$;
revoke all on function private.release_changed(jsonb, jsonb) from public, anon;
grant execute on function private.release_changed(jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── who, and the trail ─────────────────────────────
-- The package, locked, for someone who can read its matter.
create or replace function private.release_for_member(p_release uuid)
returns public.release_requests language plpgsql security invoker set search_path = '' as $$
declare
  r public.release_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database fetches packages this way' using errcode = 'insufficient_privilege';
  end if;
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.release_requests x where x.id = p_release for update;
  if not found or not private.can_see_linked(r.workspace_id, r.client_id, r.matter_id) then
    raise exception 'That package isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'release_not_found';
  end if;
  return r;
end;
$$;
revoke all on function private.release_for_member(uuid) from public, anon;
grant execute on function private.release_for_member(uuid) to authenticated, service_role;

-- A lawyer of the firm (owner, admin or attorney) who can read the package's matter, as the walls stand now.
create or replace function private.release_can_approve(r public.release_requests, p_member uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who approves' using errcode = 'insufficient_privilege';
  end if;
  return p_member is not null and exists (
    select 1 from public.workspace_members m
    where m.workspace_id = r.workspace_id and m.user_id = p_member and m.role::text in ('owner', 'admin', 'attorney')
  ) and private.agreement_member_reads_matter(p_member, r.matter_id);
end;
$$;
revoke all on function private.release_can_approve(public.release_requests, uuid) from public, anon;
grant execute on function private.release_can_approve(public.release_requests, uuid) to authenticated, service_role;

create or replace function private.release_log(p_release uuid, p_kind text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  r public.release_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database writes the trail' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.release_requests x where x.id = p_release;
  insert into public.release_events (release_id, workspace_id, kind, actor_id, round, fingerprint, details)
  values (r.id, r.workspace_id, p_kind, auth.uid(), r.round,
          private.release_fingerprint(private.release_snapshot(r.id)), jsonb_strip_nulls(coalesce(p_details, '{}'::jsonb)));
end;
$$;
revoke all on function private.release_log(uuid, text, jsonb) from public, anon;
grant execute on function private.release_log(uuid, text, jsonb) to authenticated, service_role;

-- A document the package may send: of the same firm and client, on its matter or on the client with no matter; not
-- in the trash.
create or replace function private.release_document_ok(r public.release_requests, p_document uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database checks documents this way' using errcode = 'insufficient_privilege';
  end if;
  return exists (select 1 from public.documents d
                 where d.id = p_document and d.workspace_id = r.workspace_id and d.client_id = r.client_id
                   and (d.matter_id = r.matter_id or d.matter_id is null) and d.deleted_at is null);
end;
$$;
revoke all on function private.release_document_ok(public.release_requests, uuid) from public, anon;
grant execute on function private.release_document_ok(public.release_requests, uuid) to authenticated, service_role;

-- Edits happen in a draft (or after a failed hand-off). Once it's out, it's the record of what went.
create or replace function private.release_editable(r public.release_requests)
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database checks this' using errcode = 'insufficient_privilege';
  end if;
  if r.status in ('handed_off', 'confirmed', 'delivery_unknown') then
    raise exception 'It''s been handed off: start a new package to send something else.'
      using errcode = 'P0001', hint = 'release_out';
  end if;
end;
$$;
revoke all on function private.release_editable(public.release_requests) from public, anon;
grant execute on function private.release_editable(public.release_requests) to authenticated, service_role;

-- After an edit: if what an approval is of changed, a waiting request or an approval no longer holds, and the
-- package is a draft again; a failed one is a draft once it changes. Logged against the new version.
create or replace function private.release_after_edit(p_release uuid, p_before text, p_what text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  r public.release_requests;
  v_now jsonb;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database does this' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.release_requests x where x.id = p_release;
  v_now := private.release_snapshot(r.id);
  update public.release_requests set updated_at = now() where id = r.id;
  if private.release_fingerprint(v_now) = p_before then
    return;
  end if;
  perform private.release_log(r.id, 'edited', jsonb_build_object('what', p_what));
  if r.status in ('awaiting_approval', 'approved', 'failed') then
    update public.release_requests set status = 'draft' where id = r.id;
    if r.status <> 'failed' then
      perform private.release_log(r.id, 'approval_voided', jsonb_build_object(
        'was', r.status, 'changed', to_jsonb(private.release_changed(coalesce(r.approved_snapshot, '{}'::jsonb), v_now)),
        'what', p_what));
    end if;
  end if;
end;
$$;
revoke all on function private.release_after_edit(uuid, text, text) from public, anon;
grant execute on function private.release_after_edit(uuid, text, text) to authenticated, service_role;

-- ───────────────────────────── making and changing a package ─────────────────────────────
-- Anyone who can read a matter starts a package on it, from one of its documents (or its client's).
create or replace function public.create_release(
  p_matter uuid, p_kind text, p_title text, p_purpose text, p_document uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  m public.matters;
  r public.release_requests;
begin
  if me is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.matters x where x.id = p_matter;
  if not found or not private.can_see_linked(m.workspace_id, m.client_id, m.id) then
    raise exception 'That matter isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'release_not_found';
  end if;
  if p_kind is null or p_kind not in ('advice', 'filing', 'client_message', 'internal') then
    raise exception 'Say what it is: advice, a filing, a client message, or internal.' using errcode = '22023';
  end if;
  insert into public.release_requests (workspace_id, client_id, matter_id, kind, title, purpose, document_id, created_by)
  values (m.workspace_id, m.client_id, m.id, p_kind, btrim(p_title), btrim(p_purpose), p_document, me)
  returning * into r;
  if not private.release_document_ok(r, p_document) then
    raise exception 'Send a document of this matter.' using errcode = 'P0001', hint = 'release_document';
  end if;
  perform private.release_log(r.id, 'created', jsonb_build_object('kind', p_kind));
  return r.id;
end;
$$;
revoke all on function public.create_release(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.create_release(uuid, text, text, text, uuid) to authenticated, service_role;

-- The title, purpose, kind or document. Null leaves a part as it is.
create or replace function public.update_release(
  p_release uuid, p_title text default null, p_purpose text default null, p_document uuid default null,
  p_kind text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.release_requests := private.release_for_member(p_release);
  before text := private.release_fingerprint(private.release_snapshot(p_release));
begin
  perform private.release_editable(r);
  if p_document is not null and not private.release_document_ok(r, p_document) then
    raise exception 'Send a document of this matter.' using errcode = 'P0001', hint = 'release_document';
  end if;
  if p_kind is not null and p_kind not in ('advice', 'filing', 'client_message', 'internal') then
    raise exception 'Say what it is: advice, a filing, a client message, or internal.' using errcode = '22023';
  end if;
  -- Internal is a draft that stays in the firm: whatever was asked or approved for sending is over.
  if p_kind = 'internal' and r.status <> 'draft' then
    update public.release_requests set status = 'draft' where id = r.id;
  end if;
  update public.release_requests set
    title = coalesce(btrim(p_title), title), purpose = coalesce(btrim(p_purpose), purpose),
    document_id = coalesce(p_document, document_id), kind = coalesce(p_kind, kind)
  where id = r.id;
  perform private.release_after_edit(r.id, before, 'details');
end;
$$;
revoke all on function public.update_release(uuid, text, text, uuid, text) from public, anon;
grant execute on function public.update_release(uuid, text, text, uuid, text) to authenticated, service_role;

-- Who it goes to, the whole list: [{"name": ..., "address": ...}], in order.
create or replace function public.set_release_recipients(p_release uuid, p_recipients jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.release_requests := private.release_for_member(p_release);
  before text := private.release_fingerprint(private.release_snapshot(p_release));
  x jsonb;
  i integer := 0;
begin
  perform private.release_editable(r);
  if p_recipients is null or jsonb_typeof(p_recipients) <> 'array' or jsonb_array_length(p_recipients) > 50 then
    raise exception 'List up to 50 recipients.' using errcode = '22023';
  end if;
  delete from public.release_recipients where release_id = r.id;
  for x in select * from jsonb_array_elements(p_recipients) loop
    if nullif(btrim(x ->> 'name'), '') is null or nullif(btrim(x ->> 'address'), '') is null then
      raise exception 'Each recipient needs a name and where it goes.' using errcode = 'P0001', hint = 'release_recipient';
    end if;
    insert into public.release_recipients (release_id, workspace_id, position, name, address)
    values (r.id, r.workspace_id, i, btrim(x ->> 'name'), btrim(x ->> 'address'));
    i := i + 1;
  end loop;
  perform private.release_after_edit(r.id, before, 'recipients');
end;
$$;
revoke all on function public.set_release_recipients(uuid, jsonb) from public, anon;
grant execute on function public.set_release_recipients(uuid, jsonb) to authenticated, service_role;

-- What goes with it, the whole list.
create or replace function public.set_release_attachments(p_release uuid, p_documents uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.release_requests := private.release_for_member(p_release);
  before text := private.release_fingerprint(private.release_snapshot(p_release));
  d uuid;
begin
  perform private.release_editable(r);
  if coalesce(cardinality(p_documents), 0) > 50 then
    raise exception 'Attach up to 50 documents.' using errcode = '22023';
  end if;
  delete from public.release_attachments where release_id = r.id;
  foreach d in array coalesce(p_documents, '{}') loop
    if d = r.document_id or not private.release_document_ok(r, d) then
      raise exception 'Attach other documents of this matter.' using errcode = 'P0001', hint = 'release_document';
    end if;
    insert into public.release_attachments (release_id, workspace_id, document_id) values (r.id, r.workspace_id, d)
    on conflict do nothing;
  end loop;
  perform private.release_after_edit(r.id, before, 'attachments');
end;
$$;
revoke all on function public.set_release_attachments(uuid, uuid[]) from public, anon;
grant execute on function public.set_release_attachments(uuid, uuid[]) to authenticated, service_role;

-- The matter's facts it relies on, the whole list.
create or replace function public.set_release_facts(p_release uuid, p_facts uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.release_requests := private.release_for_member(p_release);
  before text := private.release_fingerprint(private.release_snapshot(p_release));
  f uuid;
begin
  perform private.release_editable(r);
  if coalesce(cardinality(p_facts), 0) > 100 then
    raise exception 'Cite up to 100 facts.' using errcode = '22023';
  end if;
  delete from public.release_facts where release_id = r.id;
  foreach f in array coalesce(p_facts, '{}') loop
    if not exists (select 1 from public.matter_facts x where x.id = f and x.matter_id = r.matter_id) then
      raise exception 'Cite facts of this matter.' using errcode = 'P0001', hint = 'release_fact';
    end if;
    insert into public.release_facts (release_id, workspace_id, fact_id) values (r.id, r.workspace_id, f)
    on conflict do nothing;
  end loop;
  perform private.release_after_edit(r.id, before, 'facts');
end;
$$;
revoke all on function public.set_release_facts(uuid, uuid[]) from public, anon;
grant execute on function public.set_release_facts(uuid, uuid[]) to authenticated, service_role;

-- A draft nobody has handed off goes away; one handed off is the record of what went.
create or replace function public.discard_release(p_release uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.release_requests := private.release_for_member(p_release);
begin
  if exists (select 1 from public.release_handoffs h where h.release_id = r.id) then
    raise exception 'It''s been handed off, so it stays on the record.' using errcode = 'P0001', hint = 'release_out';
  end if;
  delete from public.release_requests where id = r.id;
end;
$$;
revoke all on function public.discard_release(uuid) from public, anon;
grant execute on function public.discard_release(uuid) to authenticated, service_role;

-- ───────────────────────────── approval ─────────────────────────────
-- The lawyers who could approve a package, for someone who can read it: everyone but themselves.
create or replace function public.release_approvers(p_release uuid)
returns table (user_id uuid, name text, role text) language plpgsql stable security definer set search_path = '' as $$
declare
  r public.release_requests;
begin
  select * into r from public.release_requests x where x.id = p_release;
  if not found or not private.can_see_linked(r.workspace_id, r.client_id, r.matter_id) then
    raise exception 'That package isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'release_not_found';
  end if;
  return query
    select m.user_id, private.agreement_member_label(m.user_id), m.role::text
    from public.workspace_members m
    where m.workspace_id = r.workspace_id and m.user_id is distinct from auth.uid()
      and private.release_can_approve(r, m.user_id)
    order by 2, 1;
end;
$$;
revoke all on function public.release_approvers(uuid) from public, anon;
grant execute on function public.release_approvers(uuid) to authenticated, service_role;

-- Ask a lawyer who can read the matter (not yourself) to approve it, until a time (a week if not said, at most 90
-- days). Advice, filings and client messages only: internal drafts never leave. It needs someone to go to. An
-- approval that no longer holds (its document saved since, say) is asked about again the same way.
create or replace function public.request_release_approval(
  p_release uuid, p_approver uuid, p_note text default null, p_expires_at timestamptz default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.release_requests := private.release_for_member(p_release);
  v_until timestamptz := coalesce(p_expires_at, now() + interval '7 days');
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 1000)), '');
begin
  if r.kind = 'internal' then
    raise exception 'An internal draft stays in the firm: it isn''t approved for sending.'
      using errcode = 'P0001', hint = 'release_internal';
  end if;
  -- A draft, a failed hand-off, or an approval that no longer holds (it changed, ran out, or its lawyer can't now).
  if r.status = 'approved' and r.approved_fingerprint = private.release_fingerprint(private.release_snapshot(r.id))
     and r.expires_at > now() and private.release_can_approve(r, r.decided_by) then
    raise exception 'It''s approved as it is: hand it off.' using errcode = 'P0001', hint = 'release_current';
  end if;
  if r.status not in ('draft', 'failed', 'approved') then
    raise exception 'Only a draft is asked about: this one is %.', replace(r.status, '_', ' ')
      using errcode = 'P0001', hint = 'release_not_draft';
  end if;
  if p_approver is not distinct from me then
    raise exception 'Ask someone else: approving your own package checks nothing.' using errcode = 'P0001', hint = 'release_self';
  end if;
  if not private.release_can_approve(r, p_approver) then
    raise exception 'Only a lawyer who can open this matter approves it.' using errcode = 'P0001', hint = 'release_approver';
  end if;
  if not exists (select 1 from public.release_recipients x where x.release_id = r.id) then
    raise exception 'Say who it goes to first.' using errcode = 'P0001', hint = 'release_recipient';
  end if;
  if not private.release_document_ok(r, r.document_id) then
    raise exception 'Its document is in the trash or on another matter.' using errcode = 'P0001', hint = 'release_document';
  end if;
  if v_until <= now() or v_until > now() + interval '90 days' then
    raise exception 'An approval lasts from now up to 90 days.' using errcode = 'P0001', hint = 'release_expiry';
  end if;
  update public.release_requests set
    status = 'awaiting_approval', round = round + 1, requested_by = me, requested_at = now(), request_note = v_note,
    approver_id = p_approver, expires_at = v_until, updated_at = now(),
    -- A new round: the last decision is on the trail, not on the package.
    decision = null, decided_by = null, decided_at = null, decision_note = null,
    approved_snapshot = null, approved_fingerprint = null
  where id = r.id;
  perform private.release_log(r.id, 'approval_requested', jsonb_build_object(
    'approver', private.agreement_member_label(p_approver), 'approver_id', p_approver, 'note', v_note,
    'expires_at', v_until));
  return jsonb_build_object('status', 'awaiting_approval', 'approver_id', p_approver,
                            'fingerprint', private.release_fingerprint(private.release_snapshot(r.id)));
end;
$$;
revoke all on function public.request_release_approval(uuid, uuid, text, timestamptz) from public, anon;
grant execute on function public.request_release_approval(uuid, uuid, text, timestamptz) to authenticated, service_role;

-- Only the lawyer asked decides, while they still are one who can read the matter, of the version their page
-- showed (p_fingerprint): approve it, or ask for changes (saying what), which makes it a draft again.
create or replace function public.decide_release(
  p_release uuid, p_approve boolean, p_fingerprint text, p_note text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.release_requests := private.release_for_member(p_release);
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 1000)), '');
  snap jsonb;
  fp text;
begin
  if r.status <> 'awaiting_approval' then
    raise exception 'Nobody is waiting for an approval on this package.' using errcode = 'P0001', hint = 'release_not_pending';
  end if;
  if r.approver_id is distinct from me then
    raise exception '% was asked to approve it, not you.', coalesce(private.agreement_member_label(r.approver_id), 'Someone else')
      using errcode = 'P0001', hint = 'release_not_yours';
  end if;
  if not private.release_can_approve(r, me) then
    raise exception 'Only a lawyer who can open this matter approves it.' using errcode = 'P0001', hint = 'release_approver';
  end if;
  if p_approve is null then
    raise exception 'Approve it, or ask for changes.' using errcode = '22023';
  end if;
  snap := private.release_snapshot(r.id);
  fp := private.release_fingerprint(snap);
  if p_fingerprint is distinct from fp then
    raise exception 'It changed while you were reading it: have another look first.' using errcode = 'P0001', hint = 'release_changed';
  end if;
  if r.expires_at <= now() then
    raise exception 'The time it was asked for has passed: ask again.' using errcode = 'P0001', hint = 'release_expired';
  end if;
  if p_approve then
    if not private.release_document_ok(r, r.document_id) then
      raise exception 'Its document is in the trash or on another matter.' using errcode = 'P0001', hint = 'release_document';
    end if;
    update public.release_requests set status = 'approved', decision = 'approved', decided_by = me, decided_at = now(),
      decision_note = v_note, approved_snapshot = snap, approved_fingerprint = fp, updated_at = now()
    where id = r.id;
    perform private.release_log(r.id, 'approved', jsonb_build_object('note', v_note, 'expires_at', r.expires_at));
  else
    if v_note is null then
      raise exception 'Say what to change, so they know.' using errcode = 'P0001', hint = 'release_note_needed';
    end if;
    update public.release_requests set status = 'draft', decision = 'changes', decided_by = me, decided_at = now(),
      decision_note = v_note, approved_snapshot = null, approved_fingerprint = null, updated_at = now()
    where id = r.id;
    perform private.release_log(r.id, 'changes_requested', jsonb_build_object('note', v_note));
  end if;
  return jsonb_build_object('status', case when p_approve then 'approved' else 'draft' end, 'fingerprint', fp);
end;
$$;
revoke all on function public.decide_release(uuid, boolean, text, text) from public, anon;
grant execute on function public.decide_release(uuid, boolean, text, text) to authenticated, service_role;

-- ───────────────────────────── handing off ─────────────────────────────
-- Whoever can read the matter hands off an approved package, by copying it or marking it handed off. Checked again
-- now: they can still read it; the approver is still a lawyer who can; it's exactly the version approved (p_fingerprint
-- is what their page showed); the approval hasn't run out; its documents are still on the matter. Once per round:
-- a second try, however it arrives, is refused.
create or replace function public.hand_off_release(p_release uuid, p_fingerprint text, p_how text default 'copied')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.release_requests := private.release_for_member(p_release);
  snap jsonb;
  fp text;
  changed text[];
begin
  if p_how is null or p_how not in ('copied', 'marked') then
    raise exception 'Copy it, or mark it handed off.' using errcode = '22023';
  end if;
  if exists (select 1 from public.release_handoffs h where h.release_id = r.id and h.round = r.round) then
    raise exception 'This version was already handed off.' using errcode = 'P0001', hint = 'release_already_out';
  end if;
  if r.status <> 'approved' then
    raise exception 'Only an approved package is handed off: this one is %.', replace(r.status, '_', ' ')
      using errcode = 'P0001', hint = 'release_not_approved';
  end if;
  if not private.release_can_approve(r, r.decided_by) then
    raise exception 'Whoever approved it can''t open this matter as a lawyer any more: ask again.'
      using errcode = 'P0001', hint = 'release_approver_gone';
  end if;
  snap := private.release_snapshot(r.id);
  fp := private.release_fingerprint(snap);
  if fp is distinct from r.approved_fingerprint then
    changed := private.release_changed(r.approved_snapshot, snap);
    raise exception 'It changed after it was approved (%): ask again.', array_to_string(changed, ', ')
      using errcode = 'P0001', hint = 'release_stale', detail = array_to_string(changed, ',');
  end if;
  if p_fingerprint is distinct from fp then
    raise exception 'It changed while you were reading it: have another look first.' using errcode = 'P0001', hint = 'release_changed';
  end if;
  if r.expires_at <= now() then
    raise exception 'The approval ran out: ask again.' using errcode = 'P0001', hint = 'release_expired';
  end if;
  if not private.release_document_ok(r, r.document_id) then
    raise exception 'Its document is in the trash or on another matter.' using errcode = 'P0001', hint = 'release_document';
  end if;
  insert into public.release_handoffs (release_id, workspace_id, round, fingerprint, how, handed_off_by)
  values (r.id, r.workspace_id, r.round, fp, p_how, me);
  update public.release_requests set status = 'handed_off', updated_at = now() where id = r.id;
  perform private.release_log(r.id, 'handed_off', jsonb_build_object('how', p_how));
  return jsonb_build_object('status', 'handed_off', 'round', r.round, 'fingerprint', fp);
end;
$$;
revoke all on function public.hand_off_release(uuid, text, text) from public, anon;
grant execute on function public.hand_off_release(uuid, text, text) to authenticated, service_role;

-- What became of it, as the firm learns: it arrived (confirmed, with the receipt in the note), it didn't (failed:
-- fix it and ask again), or nobody knows yet. Unknown can still become either.
create or replace function public.record_release_outcome(p_release uuid, p_outcome text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.release_requests := private.release_for_member(p_release);
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 1000)), '');
begin
  if p_outcome is null or p_outcome not in ('confirmed', 'failed', 'delivery_unknown') then
    raise exception 'Say whether it arrived, failed, or nobody knows yet.' using errcode = '22023';
  end if;
  if r.status not in ('handed_off', 'delivery_unknown') or (r.status = 'delivery_unknown' and p_outcome = 'delivery_unknown') then
    raise exception 'Only a package handed off and not yet settled gets an outcome.' using errcode = 'P0001', hint = 'release_not_out';
  end if;
  update public.release_handoffs set outcome = p_outcome, outcome_note = v_note, outcome_by = me, outcome_at = now()
  where release_id = r.id and round = r.round;
  update public.release_requests set status = p_outcome, updated_at = now() where id = r.id;
  perform private.release_log(r.id, p_outcome, jsonb_build_object('note', v_note));
  return jsonb_build_object('status', p_outcome);
end;
$$;
revoke all on function public.record_release_outcome(uuid, text, text) from public, anon;
grant execute on function public.record_release_outcome(uuid, text, text) to authenticated, service_role;

-- ───────────────────────────── where it stands ─────────────────────────────
-- For someone who can read it: its live fingerprint, and whether an approval still holds (and if not, which parts
-- changed). Null when they can't.
create or replace function public.release_state(p_release uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.release_requests;
  snap jsonb;
  fp text;
begin
  select * into r from public.release_requests x where x.id = p_release;
  if not found or not private.can_see_linked(r.workspace_id, r.client_id, r.matter_id) then
    return null;
  end if;
  snap := private.release_snapshot(r.id);
  fp := private.release_fingerprint(snap);
  return jsonb_build_object(
    'status', r.status,
    'fingerprint', fp,
    'round', r.round,
    'current', r.status = 'approved' and r.approved_fingerprint = fp and r.expires_at > now()
               and private.release_can_approve(r, r.decided_by),
    'changed', case when r.status = 'approved' then to_jsonb(private.release_changed(r.approved_snapshot, snap)) else '[]'::jsonb end,
    'expired', r.expires_at is not null and r.expires_at <= now(),
    'can_decide', r.status = 'awaiting_approval' and r.approver_id = auth.uid() and private.release_can_approve(r, auth.uid()));
end;
$$;
revoke all on function public.release_state(uuid) from public, anon;
grant execute on function public.release_state(uuid) to authenticated, service_role;

-- The firm's audit log: each decision and hand-off.
create or replace function private.audit_release_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.release_requests;
begin
  select * into r from public.release_requests x where x.id = new.release_id;
  perform private.audit(new.workspace_id, 'release.' || new.kind,
    case new.kind
      when 'approval_requested' then format('Asked %s to approve the package %s', new.details ->> 'approver', r.title)
      when 'approved' then format('Approved the package %s', r.title)
      when 'changes_requested' then format('Asked for changes to the package %s', r.title)
      when 'approval_voided' then format('The approval of the package %s no longer holds', r.title)
      when 'handed_off' then format('Handed off the package %s', r.title)
      when 'confirmed' then format('Confirmed the package %s arrived', r.title)
      when 'failed' then format('Recorded that the package %s failed', r.title)
      else format('Recorded that the package %s may not have arrived', r.title)
    end,
    'release', r.id::text, jsonb_build_object('fingerprint', new.fingerprint, 'round', new.round),
    fallback_actor => new.actor_id, p_matter => r.matter_id, p_client => r.client_id);
  return null;
end;
$$;
revoke all on function private.audit_release_event() from public, anon, authenticated;
create trigger release_events_audit after insert on public.release_events
  for each row when (new.kind not in ('created', 'edited')) execute function private.audit_release_event();

-- A discarded draft leaves a line in the audit log.
create or replace function private.audit_release_discarded()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(old.workspace_id, 'release.discarded', format('Discarded the package %s', old.title),
    'release', old.id::text, '{}'::jsonb, p_matter => old.matter_id, p_client => old.client_id);
  return null;
end;
$$;
revoke all on function private.audit_release_discarded() from public, anon, authenticated;
create trigger release_requests_audit_discard after delete on public.release_requests
  for each row execute function private.audit_release_discarded();
