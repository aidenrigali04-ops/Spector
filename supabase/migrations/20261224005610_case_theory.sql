-- Case theory and intake assumptions (O: Firm operations, slice 7). No AI: people write and decide everything.
--
-- Case theory: a matter's claimed issues (with priorities), its working assumptions and the evidence it leans on,
-- private to the firm's lawyers who can open the matter. An attorney publishes each version with a reason; nothing
-- is edited in place, and restoring an old version publishes it again as a new one. A change produces a review list
-- (each open task and coming deadline, each issue added or dropped, and any new work someone proposes) for a lawyer
-- to mark still relevant, reassess, newly important or new work. It never cancels, completes or moves anything.
--
-- Intake assumptions: what the firm took for granted when it took the matter, each Known, Unknown, Investigable or
-- Confirmed absent, with where it came from, the decision it affects, an owner and a follow-up. Every change is kept,
-- so the original stands beside the current; a revisit at a milestone records how they all stood. Missing
-- information never rejects or closes anything by itself.

-- ───────────────────────────── case theory ─────────────────────────────
create table public.case_theory_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid not null,
  version integer not null check (version >= 1),
  -- [{"title": ..., "priority": "high" | "medium" | "low"}]
  issues jsonb not null default '[]'::jsonb check (jsonb_typeof(issues) = 'array'),
  -- ["...", ...]
  assumptions jsonb not null default '[]'::jsonb check (jsonb_typeof(assumptions) = 'array'),
  -- [{"label": ..., "note": ...}]
  evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence) = 'array'),
  reason text not null check (length(reason) between 1 and 1000),
  restored_from uuid references public.case_theory_versions (id) on delete set null,
  published_by uuid default auth.uid() references auth.users (id) on delete set null,
  published_at timestamptz not null default now(),
  unique (matter_id, version),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index case_theory_versions_matter_idx on public.case_theory_versions (matter_id, workspace_id);
create index case_theory_versions_client_idx on public.case_theory_versions (client_id, workspace_id);
create index case_theory_versions_workspace_idx on public.case_theory_versions (workspace_id);
create index case_theory_versions_restored_idx on public.case_theory_versions (restored_from) where restored_from is not null;
create index case_theory_versions_published_by_idx on public.case_theory_versions (published_by) where published_by is not null;

-- What a version's change asks the team to look at again. Pointers to tasks and deadlines only: never their owner.
create table public.theory_review_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  version_id uuid not null,
  source text not null check (source in ('task', 'deadline', 'issue_added', 'issue_removed', 'proposal')),
  task_id uuid references public.tasks (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  label text not null check (length(label) between 1 and 300),
  verdict text check (verdict in ('still_relevant', 'reassess', 'newly_important', 'new_work')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((decided_at is null) = (decided_by is null)),
  check (source <> 'proposal' or verdict = 'new_work'),
  foreign key (version_id, workspace_id) references public.case_theory_versions (id, workspace_id) on delete cascade
);
create index theory_review_items_version_idx on public.theory_review_items (version_id, workspace_id, created_at);
create index theory_review_items_workspace_idx on public.theory_review_items (workspace_id);
create index theory_review_items_task_idx on public.theory_review_items (task_id) where task_id is not null;
create index theory_review_items_event_idx on public.theory_review_items (event_id) where event_id is not null;
create index theory_review_items_decided_by_idx on public.theory_review_items (decided_by) where decided_by is not null;
create index theory_review_items_created_by_idx on public.theory_review_items (created_by) where created_by is not null;

-- A lawyer of the firm (owner, admin or attorney) who can open the matter: who reads and writes its theory.
create or replace function private.theory_reader(p_matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_matter(p_matter) and exists (
    select 1 from public.matters m
    join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = (select auth.uid())
    where m.id = p_matter and wm.role::text in ('owner', 'admin', 'attorney'));
$$;
revoke all on function private.theory_reader(uuid) from public;
grant execute on function private.theory_reader(uuid) to authenticated, service_role;

alter table public.case_theory_versions enable row level security;
alter table public.theory_review_items enable row level security;
revoke all on public.case_theory_versions, public.theory_review_items from anon, authenticated;
grant select on public.case_theory_versions, public.theory_review_items to authenticated;
create policy case_theory_versions_select on public.case_theory_versions for select to authenticated
  using (private.theory_reader(matter_id) and private.can_see_linked(workspace_id, client_id, matter_id));
create policy theory_review_items_select on public.theory_review_items for select to authenticated
  using (exists (select 1 from public.case_theory_versions v where v.id = version_id));

-- The theory's parts, checked and tidied: issues with a title and a priority, assumptions as short lines, evidence
-- with a label and an optional note. Blank entries dropped.
create or replace function private.theory_clean(p_issues jsonb, p_assumptions jsonb, p_evidence jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  x jsonb;
  issues jsonb := '[]'::jsonb;
  assumptions jsonb := '[]'::jsonb;
  evidence jsonb := '[]'::jsonb;
  t text;
begin
  if jsonb_typeof(coalesce(p_issues, '[]')) <> 'array' or jsonb_typeof(coalesce(p_assumptions, '[]')) <> 'array'
     or jsonb_typeof(coalesce(p_evidence, '[]')) <> 'array' then
    raise exception 'Issues, assumptions and evidence are lists.' using errcode = '22023';
  end if;
  for x in select * from jsonb_array_elements(coalesce(p_issues, '[]')) loop
    t := nullif(btrim(x ->> 'title'), '');
    continue when t is null;
    if length(t) > 200 then
      raise exception 'Keep each issue under 200 characters.' using errcode = '22023';
    end if;
    if coalesce(x ->> 'priority', '') not in ('high', 'medium', 'low') then
      raise exception 'Give each issue a priority: high, medium or low.' using errcode = '22023';
    end if;
    issues := issues || jsonb_build_array(jsonb_build_object('title', t, 'priority', x ->> 'priority'));
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_assumptions, '[]')) loop
    t := nullif(btrim(x #>> '{}'), '');
    continue when t is null;
    if length(t) > 500 then
      raise exception 'Keep each assumption under 500 characters.' using errcode = '22023';
    end if;
    assumptions := assumptions || jsonb_build_array(t);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_evidence, '[]')) loop
    t := nullif(btrim(x ->> 'label'), '');
    continue when t is null;
    if length(t) > 200 or length(coalesce(x ->> 'note', '')) > 1000 then
      raise exception 'Keep evidence labels under 200 characters and notes under 1,000.' using errcode = '22023';
    end if;
    evidence := evidence || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('label', t, 'note', nullif(btrim(x ->> 'note'), ''))));
  end loop;
  if jsonb_array_length(issues) > 50 or jsonb_array_length(assumptions) > 50 or jsonb_array_length(evidence) > 100 then
    raise exception 'Up to 50 issues, 50 assumptions and 100 pieces of evidence.' using errcode = '22023';
  end if;
  return jsonb_build_object('issues', issues, 'assumptions', assumptions, 'evidence', evidence);
end;
$$;
revoke all on function private.theory_clean(jsonb, jsonb, jsonb) from public, anon;
grant execute on function private.theory_clean(jsonb, jsonb, jsonb) to authenticated, service_role;

-- Writes the next version, refusing one that wasn't read from the latest (p_base: the version the page showed, 0
-- for none), and builds its review list when it changes an earlier one. Returns the new version's id and number.
create or replace function private.theory_write(
  p_matter uuid, p_parts jsonb, p_reason text, p_base integer, p_restored_from uuid
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  m public.matters;
  latest public.case_theory_versions;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id uuid;
  v_number integer;
  was_titles text[];
  now_titles text[];
  items integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database writes theories' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.matters x where x.id = p_matter for update;
  if not found or not private.can_see_linked(m.workspace_id, m.client_id, m.id) then
    raise exception 'That matter isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'theory_not_found';
  end if;
  if not private.theory_reader(m.id) then
    raise exception 'Only the matter''s lawyers write its case theory.' using errcode = 'P0001', hint = 'theory_not_lawyer';
  end if;
  if v_reason is null then
    raise exception 'Say why it changed.' using errcode = 'P0001', hint = 'theory_reason';
  end if;
  if length(v_reason) > 1000 then
    raise exception 'Keep the reason under 1,000 characters.' using errcode = '22023';
  end if;
  select * into latest from public.case_theory_versions x where x.matter_id = m.id order by x.version desc limit 1;
  if coalesce(latest.version, 0) <> coalesce(p_base, -1) then
    raise exception 'Someone published a newer version while you were writing: have another look first.'
      using errcode = 'P0001', hint = 'theory_stale';
  end if;
  v_number := coalesce(latest.version, 0) + 1;
  insert into public.case_theory_versions
    (workspace_id, client_id, matter_id, version, issues, assumptions, evidence, reason, restored_from, published_by)
  values (m.workspace_id, m.client_id, m.id, v_number, p_parts -> 'issues', p_parts -> 'assumptions', p_parts -> 'evidence',
          v_reason, p_restored_from, auth.uid())
  returning id into v_id;

  -- A change of an earlier version: everything in flight on the matter is put in front of the team again.
  if latest.id is not null then
    insert into public.theory_review_items (workspace_id, version_id, source, task_id, label)
    select m.workspace_id, v_id, 'task', t.id, t.title from public.tasks t
    where t.matter_id = m.id and t.completed_at is null and t.deleted_at is null
    order by t.due_at nulls last, t.created_at;
    insert into public.theory_review_items (workspace_id, version_id, source, event_id, label)
    select m.workspace_id, v_id, 'deadline', e.id, e.title from public.events e
    where e.matter_id = m.id and e.kind = 'deadline' and e.done_at is null and e.deleted_at is null
      and coalesce(e.starts_at::date, e.start_date) >= current_date
    order by coalesce(e.starts_at::date, e.start_date);
    select coalesce(array_agg(lower(i ->> 'title')), '{}') into was_titles from jsonb_array_elements(latest.issues) i;
    select coalesce(array_agg(lower(i ->> 'title')), '{}') into now_titles from jsonb_array_elements(p_parts -> 'issues') i;
    insert into public.theory_review_items (workspace_id, version_id, source, label, verdict)
    select m.workspace_id, v_id, 'issue_added', i ->> 'title', 'newly_important'
    from jsonb_array_elements(p_parts -> 'issues') i where not lower(i ->> 'title') = any (was_titles);
    insert into public.theory_review_items (workspace_id, version_id, source, label, verdict)
    select m.workspace_id, v_id, 'issue_removed', i ->> 'title', 'reassess'
    from jsonb_array_elements(latest.issues) i where not lower(i ->> 'title') = any (now_titles);
    select count(*) into items from public.theory_review_items r where r.version_id = v_id;
  end if;
  return jsonb_build_object('id', v_id, 'version', v_number, 'review_items', items);
end;
$$;
revoke all on function private.theory_write(uuid, jsonb, text, integer, uuid) from public, anon;
grant execute on function private.theory_write(uuid, jsonb, text, integer, uuid) to authenticated, service_role;

-- An attorney publishes the theory as it now stands, with a reason.
create or replace function public.publish_case_theory(
  p_matter uuid, p_issues jsonb, p_assumptions jsonb, p_evidence jsonb, p_reason text, p_base integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return private.theory_write(p_matter, private.theory_clean(p_issues, p_assumptions, p_evidence), p_reason, p_base, null);
end;
$$;
revoke all on function public.publish_case_theory(uuid, jsonb, jsonb, jsonb, text, integer) from public, anon;
grant execute on function public.publish_case_theory(uuid, jsonb, jsonb, jsonb, text, integer) to authenticated, service_role;

-- An older version, published again as the newest (with a reason): the history keeps every step.
create or replace function public.restore_case_theory(p_version uuid, p_reason text, p_base integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  old public.case_theory_versions;
begin
  select * into old from public.case_theory_versions x where x.id = p_version;
  if not found or not private.can_see_linked(old.workspace_id, old.client_id, old.matter_id) or not private.theory_reader(old.matter_id) then
    raise exception 'That version isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'theory_not_found';
  end if;
  return private.theory_write(old.matter_id,
    jsonb_build_object('issues', old.issues, 'assumptions', old.assumptions, 'evidence', old.evidence),
    p_reason, p_base, old.id);
end;
$$;
revoke all on function public.restore_case_theory(uuid, text, integer) from public, anon;
grant execute on function public.restore_case_theory(uuid, text, integer) to authenticated, service_role;

-- A lawyer marks a review item: still relevant, reassess, newly important or new work. Nothing else changes.
create or replace function public.mark_theory_review(p_item uuid, p_verdict text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.theory_review_items;
  v public.case_theory_versions;
begin
  select * into r from public.theory_review_items x where x.id = p_item for update;
  select * into v from public.case_theory_versions x where x.id = r.version_id;
  if r.id is null or not private.can_see_linked(v.workspace_id, v.client_id, v.matter_id) or not private.theory_reader(v.matter_id) then
    raise exception 'That review item isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'theory_not_found';
  end if;
  if p_verdict is null or p_verdict not in ('still_relevant', 'reassess', 'newly_important', 'new_work') then
    raise exception 'Mark it still relevant, reassess, newly important or new work.' using errcode = '22023';
  end if;
  if r.source = 'proposal' and p_verdict <> 'new_work' then
    raise exception 'A proposal is new work.' using errcode = '22023';
  end if;
  update public.theory_review_items set verdict = p_verdict, decided_by = auth.uid(), decided_at = now() where id = r.id;
end;
$$;
revoke all on function public.mark_theory_review(uuid, text) from public, anon;
grant execute on function public.mark_theory_review(uuid, text) to authenticated, service_role;

-- New work a lawyer proposes because of the change: a line on the review list, never a task by itself.
create or replace function public.propose_theory_work(p_version uuid, p_label text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.case_theory_versions;
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_id uuid;
begin
  select * into v from public.case_theory_versions x where x.id = p_version;
  if not found or not private.can_see_linked(v.workspace_id, v.client_id, v.matter_id) or not private.theory_reader(v.matter_id) then
    raise exception 'That version isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'theory_not_found';
  end if;
  if v_label is null or length(v_label) > 300 then
    raise exception 'Say what the work is, in under 300 characters.' using errcode = '22023';
  end if;
  insert into public.theory_review_items (workspace_id, version_id, source, label, verdict, decided_by, decided_at)
  values (v.workspace_id, v.id, 'proposal', v_label, 'new_work', auth.uid(), now())
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.propose_theory_work(uuid, text) from public, anon;
grant execute on function public.propose_theory_work(uuid, text) to authenticated, service_role;

-- ───────────────────────────── intake assumptions ─────────────────────────────
create table public.intake_assumptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid not null,
  question text not null check (length(question) between 1 and 300),
  state text not null check (state in ('known', 'unknown', 'investigable', 'confirmed_absent')),
  value text check (length(value) between 1 and 1000),
  origin text check (length(origin) between 1 and 300),
  affects text check (length(affects) between 1 and 300),
  owner_id uuid references auth.users (id) on delete set null,
  follow_up date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (state <> 'known' or value is not null),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index intake_assumptions_matter_idx on public.intake_assumptions (matter_id, workspace_id, created_at);
create index intake_assumptions_client_idx on public.intake_assumptions (client_id, workspace_id);
create index intake_assumptions_workspace_idx on public.intake_assumptions (workspace_id);
create index intake_assumptions_owner_idx on public.intake_assumptions (owner_id) where owner_id is not null;
create index intake_assumptions_created_by_idx on public.intake_assumptions (created_by) where created_by is not null;
create index intake_assumptions_updated_by_idx on public.intake_assumptions (updated_by) where updated_by is not null;

-- Every state an assumption has been in, the first one its original.
create table public.intake_assumption_revisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  assumption_id uuid not null,
  state text not null check (state in ('known', 'unknown', 'investigable', 'confirmed_absent')),
  value text,
  origin text,
  affects text,
  owner_id uuid references auth.users (id) on delete set null,
  follow_up date,
  changed_by uuid default auth.uid() references auth.users (id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (assumption_id, workspace_id) references public.intake_assumptions (id, workspace_id) on delete cascade
);
create index intake_assumption_revisions_assumption_idx on public.intake_assumption_revisions (assumption_id, workspace_id, changed_at);
create index intake_assumption_revisions_workspace_idx on public.intake_assumption_revisions (workspace_id);
create index intake_assumption_revisions_owner_idx on public.intake_assumption_revisions (owner_id) where owner_id is not null;
create index intake_assumption_revisions_changed_by_idx on public.intake_assumption_revisions (changed_by) where changed_by is not null;

-- A revisit at a milestone: how every assumption stood then.
create table public.intake_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid not null,
  milestone text not null check (length(milestone) between 1 and 200),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'array'),
  reviewed_by uuid default auth.uid() references auth.users (id) on delete set null,
  reviewed_at timestamptz not null default now(),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index intake_reviews_matter_idx on public.intake_reviews (matter_id, workspace_id, reviewed_at);
create index intake_reviews_client_idx on public.intake_reviews (client_id, workspace_id);
create index intake_reviews_workspace_idx on public.intake_reviews (workspace_id);
create index intake_reviews_reviewed_by_idx on public.intake_reviews (reviewed_by) where reviewed_by is not null;

alter table public.intake_assumptions enable row level security;
alter table public.intake_assumption_revisions enable row level security;
alter table public.intake_reviews enable row level security;
revoke all on public.intake_assumptions, public.intake_assumption_revisions, public.intake_reviews from anon, authenticated;
grant select on public.intake_assumptions, public.intake_assumption_revisions, public.intake_reviews to authenticated;
create policy intake_assumptions_select on public.intake_assumptions for select to authenticated
  using (private.can_see_linked(workspace_id, client_id, matter_id));
create policy intake_assumption_revisions_select on public.intake_assumption_revisions for select to authenticated
  using (exists (select 1 from public.intake_assumptions a where a.id = assumption_id));
create policy intake_reviews_select on public.intake_reviews for select to authenticated
  using (private.can_see_linked(workspace_id, client_id, matter_id));

-- An owner is a member who can open the matter.
create or replace function private.intake_owner_ok(m public.matters, p_owner uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database checks owners' using errcode = 'insufficient_privilege';
  end if;
  return p_owner is null or (
    exists (select 1 from public.workspace_members w where w.workspace_id = m.workspace_id and w.user_id = p_owner)
    and private.agreement_member_reads_matter(p_owner, m.id));
end;
$$;
revoke all on function private.intake_owner_ok(public.matters, uuid) from public, anon;
grant execute on function private.intake_owner_ok(public.matters, uuid) to authenticated, service_role;

create or replace function private.intake_matter(p_matter uuid)
returns public.matters language plpgsql security invoker set search_path = '' as $$
declare
  m public.matters;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database fetches matters this way' using errcode = 'insufficient_privilege';
  end if;
  select * into m from public.matters x where x.id = p_matter;
  if not found or auth.uid() is null or not private.can_see_linked(m.workspace_id, m.client_id, m.id) then
    raise exception 'That matter isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'intake_not_found';
  end if;
  return m;
end;
$$;
revoke all on function private.intake_matter(uuid) from public, anon;
grant execute on function private.intake_matter(uuid) to authenticated, service_role;

create or replace function private.intake_check(p_state text, p_value text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_state is null or p_state not in ('known', 'unknown', 'investigable', 'confirmed_absent') then
    raise exception 'Say whether it''s known, unknown, investigable or confirmed absent.' using errcode = '22023';
  end if;
  if p_state = 'known' and nullif(btrim(coalesce(p_value, '')), '') is null then
    raise exception 'Say what is known.' using errcode = 'P0001', hint = 'intake_value';
  end if;
end;
$$;
revoke all on function private.intake_check(text, text) from public, anon;
grant execute on function private.intake_check(text, text) to authenticated, service_role;

-- Anyone who can open the matter adds an assumption.
create or replace function public.add_intake_assumption(
  p_matter uuid, p_question text, p_state text, p_value text default null, p_origin text default null,
  p_affects text default null, p_owner uuid default null, p_follow_up date default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  m public.matters := private.intake_matter(p_matter);
  a public.intake_assumptions;
begin
  perform private.intake_check(p_state, p_value);
  if not private.intake_owner_ok(m, p_owner) then
    raise exception 'Its owner is someone who can open this matter.' using errcode = 'P0001', hint = 'intake_owner';
  end if;
  insert into public.intake_assumptions (workspace_id, client_id, matter_id, question, state, value, origin, affects, owner_id, follow_up)
  values (m.workspace_id, m.client_id, m.id, btrim(p_question), p_state, nullif(btrim(coalesce(p_value, '')), ''),
          nullif(btrim(coalesce(p_origin, '')), ''), nullif(btrim(coalesce(p_affects, '')), ''), p_owner, p_follow_up)
  returning * into a;
  insert into public.intake_assumption_revisions (workspace_id, assumption_id, state, value, origin, affects, owner_id, follow_up)
  values (a.workspace_id, a.id, a.state, a.value, a.origin, a.affects, a.owner_id, a.follow_up);
  return a.id;
end;
$$;
revoke all on function public.add_intake_assumption(uuid, text, text, text, text, text, uuid, date) from public, anon;
grant execute on function public.add_intake_assumption(uuid, text, text, text, text, text, uuid, date) to authenticated, service_role;

-- Its state as it is now: the earlier ones stay in its history.
create or replace function public.update_intake_assumption(
  p_assumption uuid, p_state text, p_value text default null, p_origin text default null,
  p_affects text default null, p_owner uuid default null, p_follow_up date default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.intake_assumptions;
  m public.matters;
begin
  select * into a from public.intake_assumptions x where x.id = p_assumption for update;
  if not found then
    raise exception 'That assumption isn''t there, or is behind a wall.' using errcode = 'P0002', hint = 'intake_not_found';
  end if;
  m := private.intake_matter(a.matter_id);
  perform private.intake_check(p_state, p_value);
  if not private.intake_owner_ok(m, p_owner) then
    raise exception 'Its owner is someone who can open this matter.' using errcode = 'P0001', hint = 'intake_owner';
  end if;
  update public.intake_assumptions set state = p_state, value = nullif(btrim(coalesce(p_value, '')), ''),
    origin = nullif(btrim(coalesce(p_origin, '')), ''), affects = nullif(btrim(coalesce(p_affects, '')), ''),
    owner_id = p_owner, follow_up = p_follow_up, updated_by = auth.uid(), updated_at = now()
  where id = a.id
  returning * into a;
  insert into public.intake_assumption_revisions (workspace_id, assumption_id, state, value, origin, affects, owner_id, follow_up)
  values (a.workspace_id, a.id, a.state, a.value, a.origin, a.affects, a.owner_id, a.follow_up);
end;
$$;
revoke all on function public.update_intake_assumption(uuid, text, text, text, text, uuid, date) from public, anon;
grant execute on function public.update_intake_assumption(uuid, text, text, text, text, uuid, date) to authenticated, service_role;

-- A revisit at a milestone (filing, discovery's close, mediation…): how each assumption stood, original and now.
create or replace function public.revisit_intake_assumptions(p_matter uuid, p_milestone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  m public.matters := private.intake_matter(p_matter);
  v_milestone text := nullif(btrim(coalesce(p_milestone, '')), '');
  v_id uuid;
begin
  if v_milestone is null or length(v_milestone) > 200 then
    raise exception 'Name the milestone, in under 200 characters.' using errcode = '22023';
  end if;
  insert into public.intake_reviews (workspace_id, client_id, matter_id, milestone, snapshot)
  values (m.workspace_id, m.client_id, m.id, v_milestone, coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'question', a.question, 'state', a.state, 'value', a.value,
      'original', (select jsonb_build_object('state', r.state, 'value', r.value) from public.intake_assumption_revisions r
                   where r.assumption_id = a.id order by r.changed_at, r.id limit 1)) order by a.created_at)
    from public.intake_assumptions a where a.matter_id = m.id), '[]'::jsonb))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.revisit_intake_assumptions(uuid, text) from public, anon;
grant execute on function public.revisit_intake_assumptions(uuid, text) to authenticated, service_role;

-- ───────────────────────────── the audit log ─────────────────────────────
create or replace function private.audit_case_theory()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'case_theory.published',
    case when new.restored_from is null then format('Published version %s of the case theory', new.version)
         else format('Restored an earlier case theory as version %s', new.version) end,
    'matter', new.matter_id::text, jsonb_build_object('version', new.version), fallback_actor => new.published_by,
    p_matter => new.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_case_theory() from public, anon, authenticated;
create trigger case_theory_versions_audit after insert on public.case_theory_versions
  for each row execute function private.audit_case_theory();

create or replace function private.audit_intake_assumption_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'intake.revisited', format('Revisited the intake assumptions at %s', new.milestone),
    'matter', new.matter_id::text, '{}'::jsonb, fallback_actor => new.reviewed_by, p_matter => new.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_intake_assumption_review() from public, anon, authenticated;
create trigger intake_reviews_audit after insert on public.intake_reviews
  for each row execute function private.audit_intake_assumption_review();
