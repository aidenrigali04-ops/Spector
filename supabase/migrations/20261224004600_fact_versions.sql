-- Track D, slice 4: fact history.
--
-- A fact on a matter's fact sheet is now a line of versions. Every correction, every change of what kind of
-- statement it is, and its retirement append a version; nothing is overwritten and nothing is deleted through
-- the editor. An answer stores the version it read, so an old answer is never shown beside a newer value.
--
-- fact_versions: one row per version of a fact: its sequence, the version before it, the kind, label and value,
-- its classification, its source, why it was made, who made it and when.
-- matter_facts.current_version_id: the fact's newest version. matter_facts.classification mirrors that version's.
-- matter_facts.retired_at / retired_by: a retired fact stays on the matter, out of the fact sheet and out of chat.
--
-- Classifications: 'verified' (a fact checked against a source, by an owner, admin or attorney), 'client_reported',
-- 'attorney_interpretation', 'unresolved' (nobody has said). A fact that existed before this migration starts
-- 'unresolved': its old "approved by" was the person who typed it, never a verification, and none is invented.
--
-- Members read versions behind the matter's wall. They add a fact as before (an insert; the database writes its
-- first version) and change one only through the functions below, which lock the fact, compare the version the
-- person was looking at, and answer 'conflict' when someone else got there first. A walled matter's fact, a
-- missing one and another firm's all answer 'not_found'.

-- ───────────────────────────── versions ─────────────────────────────
create table public.fact_versions (
  id uuid primary key default gen_random_uuid(),
  fact_id uuid not null references public.matter_facts (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  seq integer not null check (seq >= 1),
  prior_version_id uuid references public.fact_versions (id),
  kind text not null check (kind in ('party', 'court', 'jurisdiction', 'key_date', 'position', 'other')),
  label text not null check (length(label) between 1 and 120),
  value text not null check (length(value) between 1 and 1000),
  classification text not null check (classification in ('verified', 'client_reported', 'attorney_interpretation', 'unresolved')),
  source_quote text,
  source_kind text check (source_kind in ('case', 'check', 'chat')),
  source_ref text,
  source_title text,
  -- What made this version: the fact was added, its words corrected, its classification decided, it was retired or
  -- brought back, or it is the baseline written for a fact that existed before versions did.
  cause text not null check (cause in ('created', 'corrected', 'classified', 'retired', 'restored', 'baseline')),
  reason text check (reason is null or length(reason) between 1 and 300),
  retired boolean not null default false,
  -- Null only for a baseline: nobody made it.
  actor_id uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (fact_id, seq),
  constraint fact_versions_first check ((seq = 1) = (prior_version_id is null)),
  constraint fact_versions_actor check ((cause = 'baseline') = (actor_id is null)),
  constraint fact_versions_reason check (cause in ('created', 'baseline') or reason is not null)
);
create index fact_versions_workspace_idx on public.fact_versions (workspace_id);
create index fact_versions_matter_idx on public.fact_versions (matter_id);
create index fact_versions_prior_idx on public.fact_versions (prior_version_id);
create index fact_versions_actor_idx on public.fact_versions (actor_id);

alter table public.matter_facts
  add column current_version_id uuid,
  add column classification text not null default 'unresolved'
    check (classification in ('verified', 'client_reported', 'attorney_interpretation', 'unresolved')),
  add column retired_at timestamptz,
  add column retired_by uuid references auth.users (id);
-- Deferred: a new fact names its first version before that version's row is written, in the same statement.
alter table public.matter_facts
  add constraint matter_facts_current_version_fkey foreign key (current_version_id)
    references public.fact_versions (id) deferrable initially deferred;
create index matter_facts_current_version_idx on public.matter_facts (current_version_id);
create index matter_facts_retired_by_idx on public.matter_facts (retired_by);

alter table public.fact_versions enable row level security;
revoke all on public.fact_versions from anon;
-- Members read; the database writes.
revoke insert, update, delete, truncate on public.fact_versions from authenticated;
create policy fact_versions_select on public.fact_versions for select to authenticated
  using ((select private.can_read_matter(matter_id)));

-- A version never changes once written, and is removed only with its fact.
create or replace function private.check_fact_version()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'a fact''s version never changes' using errcode = 'check_violation';
end;
$$;
revoke all on function private.check_fact_version() from public;
create trigger fact_versions_frozen before update on public.fact_versions
  for each row execute function private.check_fact_version();

-- ───────────────────────────── the fact's own row ─────────────────────────────
-- Members add a fact by insert, as before. Every later change goes through the functions below, so the direct
-- update and delete a member had are withdrawn (the matter's own deletion still removes its facts).
revoke update, delete on public.matter_facts from authenticated;
drop policy if exists matter_facts_update on public.matter_facts;
drop policy if exists matter_facts_delete on public.matter_facts;

-- matter_facts' integrity trigger (20261223001300), now version-aware. A new fact is never 'verified' (that is a
-- later decision by someone allowed to make it) and gets the id its first version will have. An update that only
-- sets the version pointer (the baseline backfill) leaves "last changed" alone, so an older answer's fact still
-- reads as unchanged; any other update stamps who and when.
create or replace function private.check_matter_fact()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.refuse_unreadable_matter(new.matter_id);
    select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
    if new.workspace_id is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    if new.classification = 'verified' then
      raise exception 'a new fact is not verified' using errcode = 'check_violation';
    end if;
    new.created_at := now();
    new.updated_by := null;
    new.updated_at := null;
    new.retired_at := null;
    new.retired_by := null;
    new.current_version_id := gen_random_uuid();
  else
    if new.matter_id is distinct from old.matter_id
      or new.workspace_id is distinct from old.workspace_id
      or new.approved_by is distinct from old.approved_by
      or new.created_at is distinct from old.created_at
    then
      raise exception 'a fact cannot move to another matter or change who approved it' using errcode = 'check_violation';
    end if;
    if (new.source_quote is distinct from old.source_quote
          and not (new.source_quote is null and new.value is distinct from old.value))
      or ((new.source_kind is distinct from old.source_kind
            or new.source_ref is distinct from old.source_ref
            or new.source_title is distinct from old.source_title)
          and not (new.source_kind is null and new.value is distinct from old.value))
    then
      raise exception 'a fact''s source and quote cannot be changed' using errcode = 'check_violation';
    end if;
    if new.kind is not distinct from old.kind and new.label is not distinct from old.label
      and new.value is not distinct from old.value and new.classification is not distinct from old.classification
      and new.retired_at is not distinct from old.retired_at and new.retired_by is not distinct from old.retired_by
      and new.source_quote is not distinct from old.source_quote and new.source_kind is not distinct from old.source_kind
    then
      new.updated_by := old.updated_by;
      new.updated_at := old.updated_at;
    else
      new.updated_by := coalesce((select auth.uid()), new.updated_by);
      new.updated_at := now();
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_matter_fact() from public;

-- A new fact's first version, written with the fact.
create or replace function private.first_fact_version()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.fact_versions
    (id, fact_id, workspace_id, matter_id, seq, kind, label, value, classification,
     source_quote, source_kind, source_ref, source_title, cause, actor_id)
  values
    (new.current_version_id, new.id, new.workspace_id, new.matter_id, 1, new.kind, new.label, new.value, new.classification,
     new.source_quote, new.source_kind, new.source_ref, new.source_title, 'created', coalesce((select auth.uid()), new.approved_by));
  return null;
end;
$$;
revoke all on function private.first_fact_version() from public;
create trigger matter_facts_first_version after insert on public.matter_facts
  for each row execute function private.first_fact_version();

-- ───────────────────────────── changing a fact ─────────────────────────────
-- One place appends a version and moves the pointer, inside the caller's transaction and under its row lock.
create or replace function private.append_fact_version(
  f public.matter_facts,
  p_kind text,
  p_label text,
  p_value text,
  p_classification text,
  p_cause text,
  p_reason text,
  p_retired boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  next_seq integer;
  made uuid := gen_random_uuid();
  keeps_source boolean := p_value = f.value;
begin
  -- Members may execute this (20261207500000) and are refused here: only the functions below call it, each naming
  -- the fact it has locked in a setting that lasts for its own transaction.
  if coalesce(current_setting('spector.fact_change', true), '') <> f.id::text then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('spector.fact_change', '', true);
  select coalesce(max(v.seq), 0) + 1 into next_seq from public.fact_versions v where v.fact_id = f.id;
  insert into public.fact_versions
    (id, fact_id, workspace_id, matter_id, seq, prior_version_id, kind, label, value, classification,
     source_quote, source_kind, source_ref, source_title, cause, reason, retired, actor_id)
  values
    (made, f.id, f.workspace_id, f.matter_id, next_seq, f.current_version_id, p_kind, p_label, p_value, p_classification,
     case when keeps_source then f.source_quote end, case when keeps_source then f.source_kind end,
     case when keeps_source then f.source_ref end, case when keeps_source then f.source_title end,
     p_cause, p_reason, p_retired, me);
  update public.matter_facts
  set kind = p_kind, label = p_label, value = p_value, classification = p_classification,
      source_quote = case when keeps_source then source_quote end,
      source_kind = case when keeps_source then source_kind end,
      source_ref = case when keeps_source then source_ref end,
      source_title = case when keeps_source then source_title end,
      retired_at = case when p_retired then coalesce(retired_at, now()) end,
      retired_by = case when p_retired then coalesce(retired_by, me) end,
      current_version_id = made
  where id = f.id;
  return made;
end;
$$;
revoke all on function private.append_fact_version(public.matter_facts, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function private.append_fact_version(public.matter_facts, text, text, text, text, text, text, boolean) to authenticated, service_role;

-- The fact as the caller may change it, locked; null when they can't read it (walled, missing, another firm's).
create or replace function private.lock_fact(p_fact uuid)
returns public.matter_facts language plpgsql security definer set search_path = '' as $$
declare
  f public.matter_facts;
begin
  if (select auth.uid()) is null or p_fact is null then
    return null;
  end if;
  select * into f from public.matter_facts x where x.id = p_fact for update;
  if f.id is null or not private.can_read_matter(f.matter_id) then
    return null;
  end if;
  return f;
end;
$$;
revoke all on function private.lock_fact(uuid) from public, anon;
grant execute on function private.lock_fact(uuid) to authenticated, service_role;

-- Corrects a fact's kind, label or value. A changed value drops the source that backed the old one, and any
-- correction sends a 'verified' fact back to 'unresolved': the attorney verified it as it read then.
-- Returns 'saved', 'conflict', 'invalid' or 'not_found'.
create or replace function public.fact_correct(
  p_fact uuid,
  p_expected_version uuid,
  p_kind text,
  p_label text,
  p_value text,
  p_reason text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  f public.matter_facts := private.lock_fact(p_fact);
  why text := btrim(coalesce(p_reason, ''));
begin
  if f.id is null then
    return 'not_found';
  end if;
  if p_kind is null or p_kind not in ('party', 'court', 'jurisdiction', 'key_date', 'position', 'other')
    or p_label is null or length(p_label) not between 1 and 120
    or p_value is null or length(p_value) not between 1 and 1000
    or length(why) not between 1 and 300 or f.retired_at is not null
  then
    return 'invalid';
  end if;
  if p_expected_version is distinct from f.current_version_id then
    return 'conflict';
  end if;
  if p_kind = f.kind and p_label = f.label and p_value = f.value then
    return 'invalid';
  end if;
  perform set_config('spector.fact_change', f.id::text, true);
  perform private.append_fact_version(f, p_kind, p_label, p_value,
    case when f.classification = 'verified' then 'unresolved' else f.classification end,
    'corrected', why, false);
  return 'saved';
end;
$$;
revoke all on function public.fact_correct(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.fact_correct(uuid, uuid, text, text, text, text) to authenticated, service_role;

-- Decides what kind of statement a fact is. 'verified' needs an owner, admin or attorney, and a source that isn't
-- a chat answer (a note copied from chat keeps its origin: it is never promoted by relabelling it).
-- Returns 'saved', 'conflict', 'invalid', 'needs_attorney', 'needs_source' or 'not_found'.
create or replace function public.fact_classify(
  p_fact uuid,
  p_expected_version uuid,
  p_classification text,
  p_reason text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  f public.matter_facts := private.lock_fact(p_fact);
  why text := btrim(coalesce(p_reason, ''));
  my_role text;
begin
  if f.id is null then
    return 'not_found';
  end if;
  if p_classification is null or p_classification not in ('verified', 'client_reported', 'attorney_interpretation', 'unresolved')
    or length(why) not between 1 and 300 or f.retired_at is not null
  then
    return 'invalid';
  end if;
  if p_expected_version is distinct from f.current_version_id then
    return 'conflict';
  end if;
  if p_classification = f.classification then
    return 'invalid';
  end if;
  if p_classification = 'verified' then
    select wm.role::text into my_role from public.workspace_members wm
    where wm.workspace_id = f.workspace_id and wm.user_id = (select auth.uid());
    if my_role is null or my_role not in ('owner', 'admin', 'attorney') then
      return 'needs_attorney';
    end if;
    if f.source_kind = 'chat' or (f.source_kind is null and f.source_quote is null) then
      return 'needs_source';
    end if;
  end if;
  perform set_config('spector.fact_change', f.id::text, true);
  perform private.append_fact_version(f, f.kind, f.label, f.value, p_classification, 'classified', why, false);
  return 'saved';
end;
$$;
revoke all on function public.fact_classify(uuid, uuid, text, text) from public, anon;
grant execute on function public.fact_classify(uuid, uuid, text, text) to authenticated, service_role;

-- Retires a fact, or brings a retired one back. Returns 'saved', 'conflict', 'invalid' or 'not_found'.
create or replace function public.fact_set_retired(
  p_fact uuid,
  p_expected_version uuid,
  p_retired boolean,
  p_reason text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  f public.matter_facts := private.lock_fact(p_fact);
  why text := btrim(coalesce(p_reason, ''));
begin
  if f.id is null then
    return 'not_found';
  end if;
  if p_retired is null or length(why) not between 1 and 300 then
    return 'invalid';
  end if;
  if p_expected_version is distinct from f.current_version_id then
    return 'conflict';
  end if;
  if p_retired = (f.retired_at is not null) then
    return 'invalid';
  end if;
  perform set_config('spector.fact_change', f.id::text, true);
  perform private.append_fact_version(f, f.kind, f.label, f.value, f.classification,
    case when p_retired then 'retired' else 'restored' end, why, p_retired);
  return 'saved';
end;
$$;
revoke all on function public.fact_set_retired(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.fact_set_retired(uuid, uuid, boolean, text) to authenticated, service_role;

-- ───────────────────────────── audit ─────────────────────────────
-- Adding and correcting a fact keep their lines from matter_facts' own trigger. A decision about what a fact is,
-- its retirement and its return are new lines, written from the version that records them.
create or replace function private.audit_fact_version()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.cause = 'classified' then
    perform private.audit(new.workspace_id, 'fact.classified',
      format('Marked the fact %s as %s', new.label, replace(new.classification, '_', ' ')),
      'matter', new.matter_id::text, jsonb_build_object('label', new.label, 'classification', new.classification), new.actor_id);
  elsif new.cause = 'retired' then
    perform private.audit(new.workspace_id, 'fact.retired', format('Retired the fact %s', new.label),
      'matter', new.matter_id::text, jsonb_build_object('label', new.label), new.actor_id);
  elsif new.cause = 'restored' then
    perform private.audit(new.workspace_id, 'fact.restored', format('Brought back the fact %s', new.label),
      'matter', new.matter_id::text, jsonb_build_object('label', new.label), new.actor_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_fact_version() from public;
create trigger fact_versions_audit after insert on public.fact_versions
  for each row execute function private.audit_fact_version();

-- ───────────────────────────── baseline for facts that came before ─────────────────────────────
-- One 'baseline' version per fact that has none, `batch` facts at a time, so a large firm's backfill can stop and
-- start. It invents nothing: the classification is 'unresolved', nobody is named as having made the version, and
-- "last changed" on the fact is untouched. Returns how many it wrote; 0 means done. Running it again writes nothing.
create or replace function private.backfill_fact_versions(batch integer default 500)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  f record;
  made uuid;
  done integer := 0;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'postgres', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  for f in
    select x.* from public.matter_facts x
    where x.current_version_id is null
    order by x.created_at, x.id
    limit greatest(1, least(coalesce(batch, 500), 5000))
    for update skip locked
  loop
    made := gen_random_uuid();
    insert into public.fact_versions
      (id, fact_id, workspace_id, matter_id, seq, kind, label, value, classification,
       source_quote, source_kind, source_ref, source_title, cause, retired, actor_id, created_at)
    values
      (made, f.id, f.workspace_id, f.matter_id, 1, f.kind, f.label, f.value, 'unresolved',
       f.source_quote, f.source_kind, f.source_ref, f.source_title, 'baseline', false, null, now());
    update public.matter_facts set current_version_id = made where id = f.id;
    done := done + 1;
  end loop;
  return done;
end;
$$;
revoke all on function private.backfill_fact_versions(integer) from public, anon;
grant execute on function private.backfill_fact_versions(integer) to authenticated, service_role;

-- Matters whose facts and first versions don't match one for one; empty when the backfill is whole.
create or replace function private.fact_version_gaps()
returns table (matter_id uuid, facts bigint, first_versions bigint)
language sql stable security definer set search_path = '' as $$
  select f.matter_id, count(*) as facts,
         count(*) filter (where exists (select 1 from public.fact_versions v where v.fact_id = f.id and v.seq = 1)) as first_versions
  from public.matter_facts f
  where coalesce(current_setting('role', true), 'none') in ('none', 'postgres', 'service_role')
  group by f.matter_id
  having count(*) <> count(*) filter (where exists (select 1 from public.fact_versions v where v.fact_id = f.id and v.seq = 1))
$$;
revoke all on function private.fact_version_gaps() from public, anon;
grant execute on function private.fact_version_gaps() to authenticated, service_role;

do $$
begin
  while private.backfill_fact_versions(500) > 0 loop
    null;
  end loop;
  if exists (select 1 from private.fact_version_gaps()) then
    raise exception 'fact version backfill left a matter without a first version for every fact';
  end if;
end;
$$;

-- The backfill's pointers are checked now: a table with a deferred check still waiting can't be altered.
set constraints public.matter_facts_current_version_fkey immediate;

-- From here on every fact has a version.
alter table public.matter_facts alter column current_version_id set not null;
