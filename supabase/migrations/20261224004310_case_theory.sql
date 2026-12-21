-- O: Firm operations, slice 7. Case theory and intake assumptions (docs/phases/o-firm-operations.md).
--
-- 1. A matter's case theory is private to its attorneys and its team: the firm's owners, admins and attorneys who
--    read the matter, and anyone on the matter's team. A paralegal who reads an open matter but isn't on its team
--    doesn't see it. Only an owner, admin or attorney publishes.
-- 2. case_theory_versions keeps every published version, append-only: its issues, priorities, assumptions and
--    evidence, the reason, who published it and when, and the version it was published on. Restoring an old version
--    publishes a new one with the old content; nothing is ever overwritten.
-- 3. Each version after the first makes a review list (theory_reviews) of the matter's open tasks and deadlines, for
--    someone on the matter to mark still relevant, reassess or newly important, and to propose new work. Nothing
--    here cancels, completes or moves a task or a deadline.
-- 4. intake_assumptions is the intake checklist: each item Known, Unknown, Investigable or Confirmed absent, with its
--    origin, the decision it affects, an owner and a follow-up. Every change keeps a revision, so the original stands
--    beside the current state. assumption_revisits records a look at the assumptions at a milestone. Missing
--    information never rejects or changes a matter.
-- 5. Publishing, restoring and revisiting go to the audit log, without the theory's content or the reasons.

-- ───────────────────────────── 1. who reads and publishes a theory ─────────────────────────────
create or replace function private.reads_theory(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_matter(m) and exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        wm.role in ('owner', 'admin', 'attorney')
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
      )
  );
$$;
revoke all on function private.reads_theory(uuid) from public, anon;
grant execute on function private.reads_theory(uuid) to authenticated, service_role;

create or replace function private.publishes_theory(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_matter(m) and exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m and wm.role in ('owner', 'admin', 'attorney')
  );
$$;
revoke all on function private.publishes_theory(uuid) from public, anon;
grant execute on function private.publishes_theory(uuid) to authenticated, service_role;

-- What the signed-in member may do with a matter's theory: 'publish', 'read', or null.
create or replace function public.case_theory_access(target uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select case when private.publishes_theory(target) then 'publish' when private.reads_theory(target) then 'read' end;
$$;
revoke all on function public.case_theory_access(uuid) from public, anon;
grant execute on function public.case_theory_access(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. versions ─────────────────────────────
-- The shape @spector/core's TheoryContentSchema checks: {summary, issues: [{key, title, priority, assumptions[], evidence[]}]}.
create or replace function private.theory_lines_ok(lines jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(lines) = 'array'
    and jsonb_array_length(lines) <= 30
    and not exists (
      select 1 from jsonb_array_elements(lines) l
      where jsonb_typeof(l) <> 'string' or length(btrim(l #>> '{}')) not between 1 and 1000
    );
$$;
revoke all on function private.theory_lines_ok(jsonb) from public, anon;
grant execute on function private.theory_lines_ok(jsonb) to authenticated, service_role;

create or replace function private.theory_content_ok(content jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(content) = 'object'
    and (content - array['summary', 'issues']) = '{}'::jsonb
    and jsonb_typeof(content -> 'summary') = 'string'
    and length(content ->> 'summary') <= 5000
    and jsonb_typeof(content -> 'issues') = 'array'
    and jsonb_array_length(content -> 'issues') <= 50
    and not exists (
      select 1 from jsonb_array_elements(content -> 'issues') i
      where jsonb_typeof(i) <> 'object'
        or (i - array['key', 'title', 'priority', 'assumptions', 'evidence']) <> '{}'::jsonb
        or jsonb_typeof(i -> 'key') <> 'string' or length(i ->> 'key') not between 1 and 64
        or jsonb_typeof(i -> 'title') <> 'string' or length(btrim(i ->> 'title')) not between 1 and 300
        or coalesce(i ->> 'priority', '') not in ('high', 'medium', 'low')
        or not coalesce(private.theory_lines_ok(i -> 'assumptions'), false)
        or not coalesce(private.theory_lines_ok(i -> 'evidence'), false)
    )
    and (
      select count(distinct i ->> 'key') = count(*) from jsonb_array_elements(content -> 'issues') i
    );
$$;
revoke all on function private.theory_content_ok(jsonb) from public, anon;
grant execute on function private.theory_content_ok(jsonb) to authenticated, service_role;

create table public.case_theory_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  version integer not null check (version > 0),
  content jsonb not null check (private.theory_content_ok(content)),
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  -- The version this one was restored from, when it was a restore.
  restored_from uuid,
  published_by uuid not null default auth.uid() references auth.users (id),
  published_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (matter_id, version),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (restored_from, workspace_id) references public.case_theory_versions (id, workspace_id)
);
create index case_theory_versions_matter_idx on public.case_theory_versions (matter_id, workspace_id);
create index case_theory_versions_workspace_idx on public.case_theory_versions (workspace_id);
create index case_theory_versions_restored_idx on public.case_theory_versions (restored_from, workspace_id) where restored_from is not null;
create index case_theory_versions_published_by_idx on public.case_theory_versions (published_by);

alter table public.case_theory_versions enable row level security;
create policy case_theory_versions_select on public.case_theory_versions for select to authenticated
  using ((select private.reads_theory(matter_id)));
create policy case_theory_versions_insert on public.case_theory_versions for insert to authenticated
  with check ((select private.publishes_theory(matter_id)) and published_by = (select auth.uid()));
revoke update, delete on public.case_theory_versions from authenticated, anon;

-- Before each version: the firm is the matter's, the version is the next one, and a member publishes as themselves.
create or replace function private.check_theory_version()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  latest integer;
  source_matter uuid;
begin
  select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
  if new.workspace_id is null then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  if (select auth.uid()) is not null then
    new.published_by := (select auth.uid());
  end if;
  new.published_at := now();
  select coalesce(max(v.version), 0) into latest from public.case_theory_versions v where v.matter_id = new.matter_id;
  if new.version <> latest + 1 then
    raise exception 'the theory has a newer version' using errcode = 'serialization_failure', detail = 'theory_stale';
  end if;
  if new.restored_from is not null then
    select v.matter_id into source_matter from public.case_theory_versions v where v.id = new.restored_from;
    if source_matter is distinct from new.matter_id then
      raise exception 'a theory restores only its own versions' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_theory_version() from public, anon, authenticated;
create trigger case_theory_versions_check before insert on public.case_theory_versions
  for each row execute function private.check_theory_version();

-- ───────────────────────────── 3. the review list ─────────────────────────────
create table public.theory_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  version_id uuid not null,
  kind text not null check (kind in ('task', 'deadline', 'proposal')),
  task_id uuid,
  event_id uuid,
  -- What the item was when the list was made, so the list reads the same after the task or deadline changes.
  title text not null check (length(btrim(title)) between 1 and 300),
  due_at timestamptz,
  due_date date,
  verdict text check (verdict in ('still_relevant', 'reassess', 'newly_important', 'proposed')),
  note text check (note is null or length(btrim(note)) between 1 and 1000),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (kind = 'task' or task_id is null),
  check (kind = 'deadline' or event_id is null),
  check ((kind = 'proposal') = (verdict is not distinct from 'proposed')),
  check ((decided_at is null) = (decided_by is null)),
  check (kind = 'proposal' or (verdict is null) = (decided_at is null)),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (version_id, workspace_id) references public.case_theory_versions (id, workspace_id) on delete cascade,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete set null (task_id),
  foreign key (event_id, workspace_id) references public.events (id, workspace_id) on delete set null (event_id)
);
create index theory_reviews_version_idx on public.theory_reviews (version_id, workspace_id);
create index theory_reviews_matter_idx on public.theory_reviews (matter_id, workspace_id);
create index theory_reviews_workspace_idx on public.theory_reviews (workspace_id);
create index theory_reviews_task_idx on public.theory_reviews (task_id, workspace_id) where task_id is not null;
create index theory_reviews_event_idx on public.theory_reviews (event_id, workspace_id) where event_id is not null;
create index theory_reviews_decided_by_idx on public.theory_reviews (decided_by);
create index theory_reviews_created_by_idx on public.theory_reviews (created_by);

alter table public.theory_reviews enable row level security;
create policy theory_reviews_select on public.theory_reviews for select to authenticated
  using ((select private.reads_theory(matter_id)));
-- Members add only proposals; the list itself is made by the database when a version is published.
create policy theory_reviews_propose on public.theory_reviews for insert to authenticated
  with check (kind = 'proposal' and created_by = (select auth.uid()) and (select private.reads_theory(matter_id)));
create policy theory_reviews_decide on public.theory_reviews for update to authenticated
  using ((select private.reads_theory(matter_id)))
  with check ((select private.reads_theory(matter_id)));
revoke update, delete on public.theory_reviews from authenticated, anon;
grant update (verdict, note) on public.theory_reviews to authenticated;

-- Before each proposal: it's on the matter's latest version, and stamped by the database.
create or replace function private.check_theory_proposal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'proposal' then
    if (select auth.uid()) is not null and pg_catalog.pg_trigger_depth() <= 1 then
      raise exception 'the review list is made by publishing' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  select v.workspace_id, v.matter_id into new.workspace_id, new.matter_id from public.case_theory_versions v where v.id = new.version_id;
  if new.matter_id is null then
    raise exception 'version not found' using errcode = 'foreign_key_violation';
  end if;
  if new.version_id <> (select v.id from public.case_theory_versions v where v.matter_id = new.matter_id order by v.version desc limit 1) then
    raise exception 'propose work on the latest version' using errcode = 'check_violation', detail = 'theory_stale';
  end if;
  new.created_by := coalesce((select auth.uid()), new.created_by);
  new.created_at := now();
  new.verdict := 'proposed';
  new.decided_by := new.created_by;
  new.decided_at := new.created_at;
  new.task_id := null;
  new.event_id := null;
  return new;
end;
$$;
revoke all on function private.check_theory_proposal() from public, anon, authenticated;
create trigger theory_reviews_check before insert on public.theory_reviews
  for each row execute function private.check_theory_proposal();

-- Before each decision: a proposal stays a proposal, a verdict is one of the three, and who and when are stamped.
create or replace function private.check_theory_verdict()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.kind = 'proposal' then
    if new.verdict is distinct from 'proposed' then
      raise exception 'a proposal has no verdict' using errcode = 'check_violation', detail = 'review_invalid';
    end if;
  elsif new.verdict is null or new.verdict not in ('still_relevant', 'reassess', 'newly_important') then
    raise exception 'say whether it is still relevant, to reassess or newly important' using errcode = 'check_violation', detail = 'review_invalid';
  end if;
  new.decided_by := coalesce((select auth.uid()), new.decided_by);
  new.decided_at := now();
  return new;
end;
$$;
revoke all on function private.check_theory_verdict() from public, anon, authenticated;
create trigger theory_reviews_verdict before update on public.theory_reviews
  for each row execute function private.check_theory_verdict();

-- After each version: the audit line, and (after the first) the review list of open tasks and deadlines.
create or replace function private.after_theory_version()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
  restored integer;
begin
  select * into m from public.matters x where x.id = new.matter_id;
  if new.restored_from is not null then
    select v.version into restored from public.case_theory_versions v where v.id = new.restored_from;
  end if;
  perform private.audit(m.workspace_id,
    case when new.restored_from is null then 'matter.theory_published' else 'matter.theory_restored' end,
    case
      when new.restored_from is null then format('Published version %s of the case theory for %s (%s)', new.version, m.name, m.number)
      else format('Restored version %s of the case theory for %s (%s) as version %s', restored, m.name, m.number, new.version)
    end,
    'matter', m.id::text,
    jsonb_build_object('version_id', new.id, 'version', new.version, 'restored_from', new.restored_from),
    new.published_by);
  if new.version > 1 then
    insert into public.theory_reviews (workspace_id, matter_id, version_id, kind, task_id, title, due_at, created_by)
    select new.workspace_id, new.matter_id, new.id, 'task', t.id, t.title, t.due_at, new.published_by
    from public.tasks t
    where t.matter_id = new.matter_id and t.completed_at is null and t.deleted_at is null
    order by t.due_at nulls last, t.created_at;
    -- Deadlines anyone on the matter reads: a private one is its organizer's alone.
    insert into public.theory_reviews (workspace_id, matter_id, version_id, kind, event_id, title, due_at, due_date, created_by)
    select new.workspace_id, new.matter_id, new.id, 'deadline', e.id, e.title, e.starts_at, e.start_date, new.published_by
    from public.events e
    where e.matter_id = new.matter_id and e.kind = 'deadline' and e.done_at is null and e.deleted_at is null
      and e.visibility = 'default'
    order by coalesce(e.start_date::timestamptz, e.starts_at);
  end if;
  return null;
end;
$$;
revoke all on function private.after_theory_version() from public, anon, authenticated;
create trigger case_theory_versions_after after insert on public.case_theory_versions
  for each row execute function private.after_theory_version();

-- Publishes a new version of a matter's theory, on the version the attorney edited (base: 0 for the first).
-- Answers {published, id, version} or {published: false, reason: invalid | reason | missing | stale | unchanged, latest}.
create or replace function public.publish_case_theory(target uuid, content jsonb, why text, base integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  latest public.case_theory_versions;
  made public.case_theory_versions;
begin
  if not coalesce(private.publishes_theory(target), false) then
    return jsonb_build_object('published', false, 'reason', 'missing');
  end if;
  if why is null or length(btrim(why)) not between 1 and 1000 then
    return jsonb_build_object('published', false, 'reason', 'reason');
  end if;
  if content is null or not private.theory_content_ok(content) or base is null or base < 0 then
    return jsonb_build_object('published', false, 'reason', 'invalid');
  end if;
  select * into latest from public.case_theory_versions v where v.matter_id = target order by v.version desc limit 1;
  if coalesce(latest.version, 0) <> base then
    return jsonb_build_object('published', false, 'reason', 'stale', 'latest', coalesce(latest.version, 0));
  end if;
  if latest.id is not null and latest.content = content then
    return jsonb_build_object('published', false, 'reason', 'unchanged', 'latest', latest.version);
  end if;
  begin
    insert into public.case_theory_versions (matter_id, workspace_id, version, content, reason)
    values (target, (select m.workspace_id from public.matters m where m.id = target), base + 1, content, btrim(why))
    returning * into made;
  exception when unique_violation or serialization_failure then
    return jsonb_build_object('published', false, 'reason', 'stale',
      'latest', (select max(v.version) from public.case_theory_versions v where v.matter_id = target));
  end;
  return jsonb_build_object('published', true, 'id', made.id, 'version', made.version);
end;
$$;
revoke all on function public.publish_case_theory(uuid, jsonb, text, integer) from public, anon;
grant execute on function public.publish_case_theory(uuid, jsonb, text, integer) to authenticated, service_role;

-- Restores an old version by publishing its content as a new one. The old version stays as it was.
create or replace function public.restore_case_theory(source uuid, why text, base integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  old_version public.case_theory_versions;
  latest integer;
  made public.case_theory_versions;
begin
  select * into old_version from public.case_theory_versions v where v.id = source;
  if old_version.id is null or not coalesce(private.publishes_theory(old_version.matter_id), false) then
    return jsonb_build_object('published', false, 'reason', 'missing');
  end if;
  if why is null or length(btrim(why)) not between 1 and 1000 then
    return jsonb_build_object('published', false, 'reason', 'reason');
  end if;
  select coalesce(max(v.version), 0) into latest from public.case_theory_versions v where v.matter_id = old_version.matter_id;
  if base is null or latest <> base then
    return jsonb_build_object('published', false, 'reason', 'stale', 'latest', latest);
  end if;
  if old_version.version = latest then
    return jsonb_build_object('published', false, 'reason', 'unchanged', 'latest', latest);
  end if;
  begin
    insert into public.case_theory_versions (matter_id, workspace_id, version, content, reason, restored_from)
    values (old_version.matter_id, old_version.workspace_id, latest + 1, old_version.content, btrim(why), old_version.id)
    returning * into made;
  exception when unique_violation or serialization_failure then
    return jsonb_build_object('published', false, 'reason', 'stale',
      'latest', (select max(v.version) from public.case_theory_versions v where v.matter_id = old_version.matter_id));
  end;
  return jsonb_build_object('published', true, 'id', made.id, 'version', made.version);
end;
$$;
revoke all on function public.restore_case_theory(uuid, text, integer) from public, anon;
grant execute on function public.restore_case_theory(uuid, text, integer) to authenticated, service_role;

-- Marks a review item. Answers {decided} or {decided: false, reason: invalid | missing}.
create or replace function public.decide_theory_review(target uuid, verdict text, why text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  found_id uuid;
begin
  if verdict is null or verdict not in ('still_relevant', 'reassess', 'newly_important')
     or (why is not null and length(btrim(why)) not between 1 and 1000) then
    return jsonb_build_object('decided', false, 'reason', 'invalid');
  end if;
  update public.theory_reviews r
  set verdict = decide_theory_review.verdict, note = nullif(btrim(why), '')
  where r.id = target and r.kind <> 'proposal'
  returning r.id into found_id;
  if found_id is null then
    return jsonb_build_object('decided', false, 'reason', 'missing');
  end if;
  return jsonb_build_object('decided', true);
end;
$$;
revoke all on function public.decide_theory_review(uuid, text, text) from public, anon;
grant execute on function public.decide_theory_review(uuid, text, text) to authenticated, service_role;

-- Proposes new work on the latest version. It's a note on the list, not a task: someone makes the task by hand.
create or replace function public.propose_theory_work(target uuid, title text, why text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  latest public.case_theory_versions;
  made uuid;
begin
  select * into latest from public.case_theory_versions v where v.matter_id = target order by v.version desc limit 1;
  if latest.id is null or not coalesce(private.reads_theory(target), false) then
    return jsonb_build_object('proposed', false, 'reason', 'missing');
  end if;
  if title is null or length(btrim(title)) not between 1 and 300 or (why is not null and length(btrim(why)) > 1000) then
    return jsonb_build_object('proposed', false, 'reason', 'invalid');
  end if;
  insert into public.theory_reviews (workspace_id, matter_id, version_id, kind, title, note, created_by)
  values (latest.workspace_id, target, latest.id, 'proposal', btrim(title), nullif(btrim(why), ''), (select auth.uid()))
  returning id into made;
  return jsonb_build_object('proposed', true, 'id', made);
end;
$$;
revoke all on function public.propose_theory_work(uuid, text, text) from public, anon;
grant execute on function public.propose_theory_work(uuid, text, text) to authenticated, service_role;

-- A matter's theory for the Theory tab: every version (newest first) and the latest version's review list. Null
-- for anyone who doesn't read the theory.
create or replace function public.matter_case_theory(target uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when private.reads_theory(target) then jsonb_build_object(
    'access', public.case_theory_access(target),
    'versions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'version', v.version,
        'content', v.content,
        'reason', v.reason,
        'publishedBy', coalesce(p.display_name, 'Someone'),
        'publishedAt', v.published_at,
        'restoredFrom', (select r.version from public.case_theory_versions r where r.id = v.restored_from)
      ) order by v.version desc)
      from public.case_theory_versions v
      left join public.profiles p on p.id = v.published_by
      where v.matter_id = target
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'kind', r.kind,
        'title', r.title,
        'dueAt', r.due_at,
        'dueDate', r.due_date,
        'linked', coalesce(r.task_id, r.event_id) is not null,
        'verdict', r.verdict,
        'note', r.note,
        'decidedBy', dp.display_name,
        'decidedAt', r.decided_at
      ) order by case r.kind when 'task' then 0 when 'deadline' then 1 else 2 end, r.created_at, r.title)
      from public.theory_reviews r
      left join public.profiles dp on dp.id = r.decided_by
      where r.version_id = (select v.id from public.case_theory_versions v where v.matter_id = target order by v.version desc limit 1)
    ), '[]'::jsonb)
  ) end;
$$;
revoke all on function public.matter_case_theory(uuid) from public, anon;
grant execute on function public.matter_case_theory(uuid) to authenticated, service_role;

-- ───────────────────────────── 4. intake assumptions ─────────────────────────────
create table public.intake_assumptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  topic text not null check (length(btrim(topic)) between 1 and 200),
  state text not null default 'unknown' check (state in ('known', 'unknown', 'investigable', 'confirmed_absent')),
  -- What is known: required when Known, a note of what's been learned so far otherwise.
  value text check (value is null or length(btrim(value)) between 1 and 1000),
  origin text check (origin is null or length(btrim(origin)) between 1 and 300),
  affects text check (affects is null or length(btrim(affects)) between 1 and 300),
  owner_id uuid references auth.users (id),
  follow_up date,
  revision integer not null default 1 check (revision > 0),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null default auth.uid() references auth.users (id),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (state <> 'known' or value is not null),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index intake_assumptions_matter_idx on public.intake_assumptions (matter_id, workspace_id);
create index intake_assumptions_workspace_idx on public.intake_assumptions (workspace_id);
create index intake_assumptions_owner_idx on public.intake_assumptions (owner_id) where owner_id is not null;
create index intake_assumptions_created_by_idx on public.intake_assumptions (created_by);
create index intake_assumptions_updated_by_idx on public.intake_assumptions (updated_by);

create table public.assumption_revisits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  milestone text not null check (length(btrim(milestone)) between 1 and 200),
  note text check (note is null or length(btrim(note)) between 1 and 1000),
  revisited_by uuid not null default auth.uid() references auth.users (id),
  revisited_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index assumption_revisits_matter_idx on public.assumption_revisits (matter_id, workspace_id);
create index assumption_revisits_workspace_idx on public.assumption_revisits (workspace_id);
create index assumption_revisits_by_idx on public.assumption_revisits (revisited_by);

create table public.intake_assumption_revisions (
  assumption_id uuid not null,
  revision integer not null check (revision > 0),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  topic text not null,
  state text not null,
  value text,
  origin text,
  affects text,
  owner_id uuid references auth.users (id),
  follow_up date,
  -- The revisit this change was made in, when it was.
  revisit_id uuid,
  changed_by uuid not null references auth.users (id),
  changed_at timestamptz not null,
  primary key (assumption_id, revision),
  foreign key (assumption_id, workspace_id) references public.intake_assumptions (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (revisit_id, workspace_id) references public.assumption_revisits (id, workspace_id) on delete set null (revisit_id)
);
create index intake_assumption_revisions_assumption_idx on public.intake_assumption_revisions (assumption_id, workspace_id);
create index intake_assumption_revisions_matter_idx on public.intake_assumption_revisions (matter_id, workspace_id);
create index intake_assumption_revisions_workspace_idx on public.intake_assumption_revisions (workspace_id);
create index intake_assumption_revisions_revisit_idx on public.intake_assumption_revisions (revisit_id, workspace_id) where revisit_id is not null;
create index intake_assumption_revisions_owner_idx on public.intake_assumption_revisions (owner_id) where owner_id is not null;
create index intake_assumption_revisions_changed_by_idx on public.intake_assumption_revisions (changed_by);

alter table public.intake_assumptions enable row level security;
alter table public.assumption_revisits enable row level security;
alter table public.intake_assumption_revisions enable row level security;

create policy intake_assumptions_select on public.intake_assumptions for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy intake_assumptions_insert on public.intake_assumptions for insert to authenticated
  with check ((select private.can_read_matter(matter_id)) and created_by = (select auth.uid()));
create policy intake_assumptions_update on public.intake_assumptions for update to authenticated
  using ((select private.can_read_matter(matter_id)))
  with check ((select private.can_read_matter(matter_id)));
revoke update, delete on public.intake_assumptions from authenticated, anon;
grant update (topic, state, value, origin, affects, owner_id, follow_up) on public.intake_assumptions to authenticated;

create policy assumption_revisits_select on public.assumption_revisits for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy assumption_revisits_insert on public.assumption_revisits for insert to authenticated
  with check ((select private.can_read_matter(matter_id)) and revisited_by = (select auth.uid()));
revoke update, delete on public.assumption_revisits from authenticated, anon;

create policy intake_assumption_revisions_select on public.intake_assumption_revisions for select to authenticated
  using ((select private.can_read_matter(matter_id)));
revoke insert, update, delete on public.intake_assumption_revisions from authenticated, anon;

-- Before each assumption is written: the firm is the matter's, the owner is at the firm, the matter stays put, and
-- the revision counts every real change.
create or replace function private.check_assumption()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
    if new.workspace_id is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    new.revision := 1;
    new.created_by := coalesce((select auth.uid()), new.created_by);
    new.created_at := now();
  else
    new.matter_id := old.matter_id;
    new.workspace_id := old.workspace_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if (new.topic, new.state, new.value, new.origin, new.affects, new.owner_id, new.follow_up)
       is not distinct from (old.topic, old.state, old.value, old.origin, old.affects, old.owner_id, old.follow_up) then
      new.revision := old.revision;
      new.updated_by := old.updated_by;
      new.updated_at := old.updated_at;
      return new;
    end if;
    new.revision := old.revision + 1;
  end if;
  new.topic := btrim(new.topic);
  new.value := nullif(btrim(new.value), '');
  new.origin := nullif(btrim(new.origin), '');
  new.affects := nullif(btrim(new.affects), '');
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  new.updated_at := now();
  if new.owner_id is not null and not exists (
    select 1 from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.user_id = new.owner_id
  ) then
    raise exception 'the owner must be at the firm' using errcode = 'check_violation', detail = 'assumption_owner';
  end if;
  return new;
end;
$$;
revoke all on function private.check_assumption() from public, anon, authenticated;
create trigger intake_assumptions_check before insert or update on public.intake_assumptions
  for each row execute function private.check_assumption();

-- After each change: keep the revision, tagged with the revisit it was made in (public.revisit_assumptions sets it).
create or replace function private.keep_assumption_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  visit uuid := nullif(current_setting('spector.assumption_revisit', true), '')::uuid;
begin
  if tg_op = 'UPDATE' and new.revision = old.revision then
    return null;
  end if;
  if visit is not null and not exists (
    select 1 from public.assumption_revisits r
    where r.id = visit and r.matter_id = new.matter_id and r.revisited_by = new.updated_by
  ) then
    visit := null;
  end if;
  insert into public.intake_assumption_revisions
    (assumption_id, revision, workspace_id, matter_id, topic, state, value, origin, affects, owner_id, follow_up, revisit_id, changed_by, changed_at)
  values
    (new.id, new.revision, new.workspace_id, new.matter_id, new.topic, new.state, new.value, new.origin, new.affects, new.owner_id, new.follow_up, visit, new.updated_by, new.updated_at);
  return null;
end;
$$;
revoke all on function private.keep_assumption_revision() from public, anon, authenticated;
create trigger intake_assumptions_revision after insert or update on public.intake_assumptions
  for each row execute function private.keep_assumption_revision();

-- Before each revisit: the firm is the matter's, and who and when are stamped. After it: the audit line.
create or replace function private.check_revisit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
  if new.workspace_id is null then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  new.revisited_by := coalesce((select auth.uid()), new.revisited_by);
  new.revisited_at := now();
  new.milestone := btrim(new.milestone);
  new.note := nullif(btrim(new.note), '');
  return new;
end;
$$;
revoke all on function private.check_revisit() from public, anon, authenticated;
create trigger assumption_revisits_check before insert on public.assumption_revisits
  for each row execute function private.check_revisit();

create or replace function private.audit_revisit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
begin
  select * into m from public.matters x where x.id = new.matter_id;
  perform private.audit(m.workspace_id, 'matter.assumptions_revisited',
    format('Revisited the intake assumptions for %s (%s) at %s', m.name, m.number, new.milestone),
    'matter', m.id::text, jsonb_build_object('revisit_id', new.id), new.revisited_by);
  return null;
end;
$$;
revoke all on function private.audit_revisit() from public, anon, authenticated;
create trigger assumption_revisits_audit after insert on public.assumption_revisits
  for each row execute function private.audit_revisit();

-- Adds an assumption. Answers {added, id} or {added: false, reason: invalid | missing | known | owner}.
create or replace function public.add_intake_assumption(target uuid, item jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  made uuid;
begin
  if not coalesce(private.can_read_matter(target), false) then
    return jsonb_build_object('added', false, 'reason', 'missing');
  end if;
  begin
    insert into public.intake_assumptions (matter_id, workspace_id, topic, state, value, origin, affects, owner_id, follow_up)
    values (
      target, (select m.workspace_id from public.matters m where m.id = target),
      item ->> 'topic', coalesce(item ->> 'state', 'unknown'), nullif(btrim(item ->> 'value'), ''),
      nullif(btrim(item ->> 'origin'), ''), nullif(btrim(item ->> 'affects'), ''),
      (item ->> 'ownerId')::uuid, (item ->> 'followUp')::date
    )
    returning id into made;
  exception
    when check_violation then
      return jsonb_build_object('added', false, 'reason',
        case when coalesce(item ->> 'state', '') = 'known' and coalesce(btrim(item ->> 'value'), '') = '' then 'known'
             when sqlerrm like '%owner%' then 'owner' else 'invalid' end);
    when not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
      return jsonb_build_object('added', false, 'reason', 'invalid');
  end;
  return jsonb_build_object('added', true, 'id', made);
end;
$$;
revoke all on function public.add_intake_assumption(uuid, jsonb) from public, anon;
grant execute on function public.add_intake_assumption(uuid, jsonb) to authenticated, service_role;

-- Changes an assumption, on the revision the member saw. Answers {saved, revision} or
-- {saved: false, reason: invalid | missing | known | owner | stale, revision}.
create or replace function public.update_intake_assumption(target uuid, item jsonb, seen integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current public.intake_assumptions;
  after_revision integer;
begin
  select * into current from public.intake_assumptions a where a.id = target;
  if current.id is null then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;
  if seen is null or current.revision <> seen then
    return jsonb_build_object('saved', false, 'reason', 'stale', 'revision', current.revision);
  end if;
  begin
    update public.intake_assumptions a set
      topic = coalesce(item ->> 'topic', a.topic),
      state = coalesce(item ->> 'state', a.state),
      value = case when item ? 'value' then nullif(btrim(item ->> 'value'), '') else a.value end,
      origin = case when item ? 'origin' then nullif(btrim(item ->> 'origin'), '') else a.origin end,
      affects = case when item ? 'affects' then nullif(btrim(item ->> 'affects'), '') else a.affects end,
      owner_id = case when item ? 'ownerId' then (item ->> 'ownerId')::uuid else a.owner_id end,
      follow_up = case when item ? 'followUp' then (item ->> 'followUp')::date else a.follow_up end
    where a.id = target and a.revision = seen
    returning a.revision into after_revision;
  exception
    when check_violation then
      return jsonb_build_object('saved', false, 'reason',
        case when sqlerrm like '%owner%' then 'owner'
             when coalesce(item ->> 'state', current.state) = 'known' then 'known' else 'invalid' end);
    when not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
      return jsonb_build_object('saved', false, 'reason', 'invalid');
  end;
  if after_revision is null then
    return jsonb_build_object('saved', false, 'reason', 'stale',
      'revision', (select a.revision from public.intake_assumptions a where a.id = target));
  end if;
  return jsonb_build_object('saved', true, 'revision', after_revision);
end;
$$;
revoke all on function public.update_intake_assumption(uuid, jsonb, integer) from public, anon;
grant execute on function public.update_intake_assumption(uuid, jsonb, integer) to authenticated, service_role;

-- Revisits the assumptions at a milestone: records the look, and applies each change ({id, seen, item}) in it.
-- All or nothing. Answers {revisited, id, changed} or {revisited: false, reason: invalid | missing | stale | known |
-- owner, id (the assumption)}.
create or replace function public.revisit_assumptions(target uuid, milestone text, why text, changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  visit uuid;
  change jsonb;
  answer jsonb;
  changed integer := 0;
begin
  if not coalesce(private.can_read_matter(target), false) then
    return jsonb_build_object('revisited', false, 'reason', 'missing');
  end if;
  if milestone is null or length(btrim(milestone)) not between 1 and 200
     or (why is not null and length(btrim(why)) > 1000)
     or jsonb_typeof(coalesce(changes, '[]'::jsonb)) <> 'array' then
    return jsonb_build_object('revisited', false, 'reason', 'invalid');
  end if;
  insert into public.assumption_revisits (matter_id, workspace_id, milestone, note)
  values (target, (select m.workspace_id from public.matters m where m.id = target), milestone, nullif(btrim(why), ''))
  returning id into visit;
  perform set_config('spector.assumption_revisit', visit::text, true);
  for change in select * from jsonb_array_elements(coalesce(changes, '[]'::jsonb)) loop
    if not exists (select 1 from public.intake_assumptions a where a.id = (change ->> 'id')::uuid and a.matter_id = target) then
      raise exception 'not this matter' using errcode = 'P0001', detail = 'missing:' || coalesce(change ->> 'id', '');
    end if;
    answer := public.update_intake_assumption((change ->> 'id')::uuid, change -> 'item', (change ->> 'seen')::integer);
    if not (answer ->> 'saved')::boolean then
      raise exception 'change refused' using errcode = 'P0001', detail = (answer ->> 'reason') || ':' || (change ->> 'id');
    end if;
    changed := changed + 1;
  end loop;
  perform set_config('spector.assumption_revisit', '', true);
  return jsonb_build_object('revisited', true, 'id', visit, 'changed', changed);
exception
  when sqlstate 'P0001' then
    declare
      detail_text text;
    begin
      get stacked diagnostics detail_text = pg_exception_detail;
      return jsonb_build_object('revisited', false, 'reason', split_part(detail_text, ':', 1), 'id', split_part(detail_text, ':', 2));
    end;
  when invalid_text_representation then
    return jsonb_build_object('revisited', false, 'reason', 'invalid');
end;
$$;
revoke all on function public.revisit_assumptions(uuid, text, text, jsonb) from public, anon;
grant execute on function public.revisit_assumptions(uuid, text, text, jsonb) to authenticated, service_role;

-- A matter's assumptions: each with its original (revision 1) beside its current state, and the revisits. Null for
-- anyone who doesn't read the matter.
create or replace function public.matter_intake_assumptions(target uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when private.can_read_matter(target) then jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'topic', a.topic,
        'state', a.state,
        'value', a.value,
        'origin', a.origin,
        'affects', a.affects,
        'ownerId', a.owner_id,
        'ownerName', op.display_name,
        'followUp', a.follow_up,
        'revision', a.revision,
        'updatedBy', coalesce(up.display_name, 'Someone'),
        'updatedAt', a.updated_at,
        'original', (
          select jsonb_build_object('state', r.state, 'value', r.value, 'by', coalesce(rp.display_name, 'Someone'), 'at', r.changed_at)
          from public.intake_assumption_revisions r
          left join public.profiles rp on rp.id = r.changed_by
          where r.assumption_id = a.id and r.revision = 1
        )
      ) order by a.created_at, a.topic)
      from public.intake_assumptions a
      left join public.profiles op on op.id = a.owner_id
      left join public.profiles up on up.id = a.updated_by
      where a.matter_id = target
    ), '[]'::jsonb),
    'revisits', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id,
        'milestone', v.milestone,
        'note', v.note,
        'by', coalesce(vp.display_name, 'Someone'),
        'at', v.revisited_at,
        'changed', (select count(*) from public.intake_assumption_revisions r where r.revisit_id = v.id)
      ) order by v.revisited_at desc)
      from public.assumption_revisits v
      left join public.profiles vp on vp.id = v.revisited_by
      where v.matter_id = target
    ), '[]'::jsonb)
  ) end;
$$;
revoke all on function public.matter_intake_assumptions(uuid) from public, anon;
grant execute on function public.matter_intake_assumptions(uuid) to authenticated, service_role;
