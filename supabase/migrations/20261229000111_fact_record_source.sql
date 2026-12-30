-- Track D: a source for a fact somebody typed in.
--
-- A fact typed on the fact sheet has no source, so an attorney can't mark it verified, and nobody can open what it rests
-- on. Now a person can link it to a passage of the matter's records. It's a version of the fact like any other change:
-- the one before it is kept, an answer that read that one still says so, and two people can't overwrite each other.
--
-- matter_facts.source_kind and fact_versions.source_kind can be 'record': the reference is the passage's place in the
-- Records viewer, the title is the file's name, and source_quote is the passage's words, copied from the page.
-- fact_versions.cause can be 'sourced' (a passage was linked, or another one in its place) and 'unsourced' (the link was
-- taken off). Neither asks for a reason: the passage says it.
--
-- Only public.fact_set_source writes a 'record' source. It checks that the page is one of the fact's own matter and that
-- the words are on it, so a fact can't be added, by the app or through the Data API, with a record it doesn't come from.
-- What a fact already came with stays: one copied from a chat, a check or a case, or approved from a document, keeps
-- that source and gets no other.

-- Both tables at once and before anything else, in the order a change to a fact takes them. It waits a tenth of a second
-- for them, then lets go and tries again, so it can't deadlock with somebody at work.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.matter_facts, public.fact_versions in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

alter table public.matter_facts drop constraint matter_facts_source_kind_check;
alter table public.matter_facts add constraint matter_facts_source_kind_check
  check (source_kind in ('case', 'check', 'chat', 'record'));
alter table public.fact_versions drop constraint fact_versions_source_kind_check;
alter table public.fact_versions add constraint fact_versions_source_kind_check
  check (source_kind in ('case', 'check', 'chat', 'record'));
alter table public.fact_versions drop constraint fact_versions_cause_check;
alter table public.fact_versions add constraint fact_versions_cause_check
  check (cause in ('created', 'corrected', 'classified', 'retired', 'restored', 'baseline', 'sourced', 'unsourced'));
alter table public.fact_versions drop constraint fact_versions_reason;
alter table public.fact_versions add constraint fact_versions_reason
  check (cause in ('created', 'baseline', 'sourced', 'unsourced') or reason is not null);

-- ───────────────────────────── the fact's own row ─────────────────────────────
-- As in 20261224004600, with two rules added. A new fact never has a record as its source. And a fact's source changes
-- without its value only to what its new version says, when that version is one that links or unlinks a passage.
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
    if new.source_kind = 'record' then
      raise exception 'a record is linked to a fact once the fact is there' using errcode = 'check_violation';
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
    if ((new.source_quote is distinct from old.source_quote
          and not (new.source_quote is null and new.value is distinct from old.value))
      or ((new.source_kind is distinct from old.source_kind
            or new.source_ref is distinct from old.source_ref
            or new.source_title is distinct from old.source_title)
          and not (new.source_kind is null and new.value is distinct from old.value)))
      and not exists (
        select 1 from public.fact_versions v
        where v.id = new.current_version_id and v.id is distinct from old.current_version_id and v.fact_id = new.id
          and v.cause in ('sourced', 'unsourced') and new.value = old.value
          and v.source_quote is not distinct from new.source_quote and v.source_kind is not distinct from new.source_kind
          and v.source_ref is not distinct from new.source_ref and v.source_title is not distinct from new.source_title)
    then
      raise exception 'a fact''s source and quote cannot be changed' using errcode = 'check_violation';
    end if;
    if new.kind is not distinct from old.kind and new.label is not distinct from old.label
      and new.value is not distinct from old.value and new.classification is not distinct from old.classification
      and new.retired_at is not distinct from old.retired_at and new.retired_by is not distinct from old.retired_by
      and new.source_quote is not distinct from old.source_quote and new.source_kind is not distinct from old.source_kind
      and new.source_ref is not distinct from old.source_ref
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

-- ───────────────────────────── linking a passage ─────────────────────────────
-- Links a fact to a passage of the matter's records: the page, where the passage starts and ends on it, and its words as
-- the person saw them. `p_page` null takes the link off. Another passage can take the place of one linked here before.
--
-- The words must be the page's own at that place now, so a page that was corrected or read again while somebody was
-- choosing answers 'moved'. A verified fact goes back to 'unresolved': the attorney checked it against the other source,
-- or against one it no longer has.
--
-- Returns 'saved', 'conflict', 'invalid', 'has_source' (it came with one), 'no_page', 'moved' or 'not_found'.
create or replace function public.fact_set_source(
  p_fact uuid,
  p_expected_version uuid,
  p_page uuid,
  p_start integer,
  p_end integer,
  p_quote text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  f public.matter_facts := private.lock_fact(p_fact);
  page record;
  new_kind text;
  new_ref text;
  new_title text;
  new_quote text;
  stands text;
  next_seq integer;
  made uuid := gen_random_uuid();
begin
  if f.id is null then
    return 'not_found';
  end if;
  if f.retired_at is not null then
    return 'invalid';
  end if;
  if p_expected_version is distinct from f.current_version_id then
    return 'conflict';
  end if;
  if f.source_kind is distinct from 'record' and (f.source_kind is not null or f.source_quote is not null) then
    return 'has_source';
  end if;

  if p_page is not null then
    if p_start is null or p_end is null or p_start < 0 or p_end <= p_start
      or p_quote is null or length(p_quote) not between 1 and 1000 or p_quote !~ '\S'
    then
      return 'invalid';
    end if;
    -- A removed record's page isn't there to link, nor one with no text of its own (blank, unreadable, a repeat).
    select p.page_no, p.text, p.text_revision, e.id as file_id, e.name into page
    from public.evidence_pages p
    join public.evidence_files e on e.id = p.file_id
    where p.id = p_page and e.matter_id = f.matter_id and e.workspace_id = f.workspace_id and e.removed_at is null
      and p.quality in ('ok', 'low_confidence', 'typed');
    if page.file_id is null then
      return 'no_page';
    end if;
    if substr(page.text, p_start + 1, p_end - p_start) is distinct from p_quote then
      return 'moved';
    end if;
    new_kind := 'record';
    new_title := page.name;
    new_quote := p_quote;
    new_ref := format('/matters/%s/records/%s?p=%s&s=%s-%s&r=%s#passage',
      f.matter_id, page.file_id, page.page_no, p_start, p_end, page.text_revision);
  end if;
  if new_ref is not distinct from f.source_ref then
    return 'invalid';
  end if;

  stands := case when f.classification = 'verified' then 'unresolved' else f.classification end;
  select coalesce(max(v.seq), 0) + 1 into next_seq from public.fact_versions v where v.fact_id = f.id;
  insert into public.fact_versions
    (id, fact_id, workspace_id, matter_id, seq, prior_version_id, kind, label, value, classification,
     source_quote, source_kind, source_ref, source_title, cause, retired, actor_id)
  values
    (made, f.id, f.workspace_id, f.matter_id, next_seq, f.current_version_id, f.kind, f.label, f.value, stands,
     new_quote, new_kind, new_ref, new_title, case when p_page is null then 'unsourced' else 'sourced' end, false, (select auth.uid()));
  update public.matter_facts
  set source_quote = new_quote, source_kind = new_kind, source_ref = new_ref, source_title = new_title,
      classification = stands, current_version_id = made
  where id = f.id;
  return 'saved';
end;
$$;
revoke all on function public.fact_set_source(uuid, uuid, uuid, integer, integer, text) from public, anon;
grant execute on function public.fact_set_source(uuid, uuid, uuid, integer, integer, text) to authenticated, service_role;

-- ───────────────────────────── audit ─────────────────────────────
-- As in 20261224004600, with a line for a source linked or taken off: the fact's label, never the passage or the file.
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
  elsif new.cause = 'sourced' then
    perform private.audit(new.workspace_id, 'fact.sourced', format('Linked a source to the fact %s', new.label),
      'matter', new.matter_id::text, jsonb_build_object('label', new.label), new.actor_id);
  elsif new.cause = 'unsourced' then
    perform private.audit(new.workspace_id, 'fact.unsourced', format('Took the source off the fact %s', new.label),
      'matter', new.matter_id::text, jsonb_build_object('label', new.label), new.actor_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_fact_version() from public;
