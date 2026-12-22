-- Track D, slice 3: doubtful scans.
--
-- A page's text is one reading of its image. This migration numbers the readings, keeps each earlier one when a
-- person corrects the text, and records a person's comparison of a passage with the page image against the exact
-- reading and span they looked at. A comparison is never carried to a later reading: a corrected page starts with
-- none.
--
-- evidence_pages.text_revision: 1 as first read, one more for each correction.
-- evidence_page_texts: the text a correction replaced, with who replaced it and why.
-- evidence_page_comparisons: "matches" or "differs", for one span of one reading, by one person.
--
-- Members read all three behind the matter's wall and write through the two functions below, which refuse inside:
-- a walled matter, a missing page and another firm's page all answer 'not_found'.

alter table public.evidence_pages
  add column text_revision integer not null default 1 check (text_revision >= 1);

-- ───────────────────────────── earlier readings ─────────────────────────────
create table public.evidence_page_texts (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.evidence_pages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  revision integer not null check (revision >= 1),
  text text not null check (length(text) <= 200000),
  replaced_reason text not null check (length(replaced_reason) between 1 and 300),
  replaced_by uuid not null references auth.users (id),
  replaced_at timestamptz not null default now(),
  unique (page_id, revision)
);
create index evidence_page_texts_workspace_idx on public.evidence_page_texts (workspace_id);
create index evidence_page_texts_replaced_by_idx on public.evidence_page_texts (replaced_by);

-- ───────────────────────────── comparisons with the image ─────────────────────────────
create table public.evidence_page_comparisons (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.evidence_pages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  revision integer not null check (revision >= 1),
  -- Character offsets in that reading's text, as a quote's span: start inclusive, end exclusive.
  span_start integer not null check (span_start >= 0),
  span_end integer not null,
  outcome text not null check (outcome in ('matches', 'differs')),
  compared_by uuid not null references auth.users (id),
  compared_at timestamptz not null default now(),
  constraint evidence_page_comparisons_span check (span_end > span_start)
);
create index evidence_page_comparisons_page_idx on public.evidence_page_comparisons (page_id, revision, compared_at desc);
create index evidence_page_comparisons_workspace_idx on public.evidence_page_comparisons (workspace_id);
create index evidence_page_comparisons_compared_by_idx on public.evidence_page_comparisons (compared_by);

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.evidence_page_texts enable row level security;
alter table public.evidence_page_comparisons enable row level security;
revoke all on public.evidence_page_texts from anon;
revoke all on public.evidence_page_comparisons from anon;
-- Members read; the functions below write.
revoke insert, update, delete, truncate on public.evidence_page_texts from authenticated;
revoke insert, update, delete, truncate on public.evidence_page_comparisons from authenticated;

create policy evidence_page_texts_select on public.evidence_page_texts for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy evidence_page_comparisons_select on public.evidence_page_comparisons for select to authenticated
  using ((select private.can_read_matter(matter_id)));

-- ───────────────────────────── a page changes only by a correction ─────────────────────────────
-- A page still never changes once written, except its text by `correct_record_page_text`, which names the page in
-- a setting that lasts for its own statement. Members hold no UPDATE on the table, so the setting alone opens nothing.
create or replace function private.check_evidence_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('spector.page_correction', true), '') = old.id::text
      and new.text_revision = old.text_revision + 1
      and new.id = old.id and new.file_id = old.file_id and new.workspace_id = old.workspace_id
      and new.matter_id = old.matter_id and new.page_no = old.page_no and new.text_source = old.text_source
      and new.quality = old.quality and new.quality_reason is not distinct from old.quality_reason
      and new.rotation = old.rotation and new.image_hash is not distinct from old.image_hash
      and new.duplicate_of is not distinct from old.duplicate_of and new.image_path is not distinct from old.image_path
      and new.created_at = old.created_at
    then
      return new;
    end if;
    raise exception 'a page never changes once written' using errcode = 'check_violation';
  end if;
  select f.workspace_id, f.matter_id into new.workspace_id, new.matter_id
  from public.evidence_files f where f.id = new.file_id;
  if new.workspace_id is null then
    raise exception 'record not found' using errcode = 'foreign_key_violation';
  end if;
  if new.duplicate_of is not null and not exists (
    select 1 from public.evidence_pages p where p.id = new.duplicate_of and p.matter_id = new.matter_id
  ) then
    raise exception 'a duplicate points at a page on the same matter' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  new.text_revision := 1;
  return new;
end;
$$;
revoke all on function private.check_evidence_page() from public;

-- ───────────────────────────── a person compares a passage with the image ─────────────────────────────
-- Returns 'saved', 'stale' (the text was corrected since the person opened it), 'invalid' or 'not_found'.
create or replace function public.compare_record_page(
  p_page uuid,
  p_revision integer,
  p_start integer,
  p_end integer,
  p_outcome text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  pg record;
begin
  if me is null or p_page is null then
    return 'not_found';
  end if;
  select p.id, p.workspace_id, p.matter_id, p.file_id, p.page_no, p.text, p.text_revision, p.quality, f.name, f.removed_at
    into pg
  from public.evidence_pages p
  join public.evidence_files f on f.id = p.file_id
  where p.id = p_page
  for share of p;
  if pg.id is null or pg.removed_at is not null or not private.can_read_matter(pg.matter_id) then
    return 'not_found';
  end if;
  -- Offsets count as the app counts them (UTF-16 units), never more than the text's bytes.
  if p_outcome is null or p_outcome not in ('matches', 'differs') or p_start is null or p_end is null
    or p_start < 0 or p_end <= p_start or pg.quality not in ('ok', 'low_confidence')
  then
    return 'invalid';
  end if;
  -- Before the span is measured: a span from an earlier, longer text is stale, not invalid.
  if p_revision is distinct from pg.text_revision then
    return 'stale';
  end if;
  if p_end > octet_length(pg.text) then
    return 'invalid';
  end if;
  insert into public.evidence_page_comparisons (page_id, workspace_id, matter_id, revision, span_start, span_end, outcome, compared_by)
  values (pg.id, pg.workspace_id, pg.matter_id, pg.text_revision, p_start, p_end, p_outcome, me);
  return 'saved';
end;
$$;
revoke all on function public.compare_record_page(uuid, integer, integer, integer, text) from public, anon;
grant execute on function public.compare_record_page(uuid, integer, integer, integer, text) to authenticated, service_role;

-- ───────────────────────────── a person corrects a page's text ─────────────────────────────
-- Keeps the reading it replaces, and gives the page its next revision. Neither the record's text nor the reason
-- (which may quote it) goes in the audit log.
-- Returns 'saved', 'stale' (someone else corrected it first), 'invalid' or 'not_found'.
create or replace function public.correct_record_page_text(
  p_page uuid,
  p_revision integer,
  p_text text,
  p_reason text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  pg record;
  why text := btrim(coalesce(p_reason, ''));
begin
  if me is null or p_page is null then
    return 'not_found';
  end if;
  select p.id, p.workspace_id, p.matter_id, p.file_id, p.page_no, p.text, p.text_revision, p.quality, f.name, f.removed_at
    into pg
  from public.evidence_pages p
  join public.evidence_files f on f.id = p.file_id
  where p.id = p_page
  for update of p;
  if pg.id is null or pg.removed_at is not null or not private.can_read_matter(pg.matter_id) then
    return 'not_found';
  end if;
  if p_text is null or length(btrim(p_text)) = 0 or length(p_text) > 200000
    or length(why) not between 1 and 300 or pg.quality not in ('ok', 'low_confidence')
  then
    return 'invalid';
  end if;
  if p_revision is distinct from pg.text_revision then
    return 'stale';
  end if;
  if p_text = pg.text then
    return 'invalid';
  end if;
  insert into public.evidence_page_texts (page_id, workspace_id, matter_id, revision, text, replaced_reason, replaced_by)
  values (pg.id, pg.workspace_id, pg.matter_id, pg.text_revision, pg.text, why, me);
  perform set_config('spector.page_correction', pg.id::text, true);
  update public.evidence_pages set text = p_text, text_revision = pg.text_revision + 1 where id = pg.id;
  perform set_config('spector.page_correction', '', true);
  return 'saved';
end;
$$;
revoke all on function public.correct_record_page_text(uuid, integer, text, text) from public, anon;
grant execute on function public.correct_record_page_text(uuid, integer, text, text) to authenticated, service_role;

-- ───────────────────────────── audit ─────────────────────────────
-- From triggers, as every audit line is. Neither the record's text nor a correction's reason (which may quote it)
-- goes in the audit log.
create or replace function private.audit_page_reading()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pg record;
begin
  select p.page_no, p.file_id, f.name into pg
  from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
  where p.id = new.page_id;
  if tg_table_name = 'evidence_page_comparisons' then
    perform private.audit(new.workspace_id, 'evidence.page_compared',
      format('Compared page %s of the record %s with its image: the text %s', pg.page_no, pg.name, new.outcome),
      'evidence_file', pg.file_id::text,
      jsonb_build_object('page', pg.page_no, 'revision', new.revision, 'start', new.span_start, 'end', new.span_end, 'outcome', new.outcome),
      new.compared_by, p_matter => new.matter_id);
  else
    perform private.audit(new.workspace_id, 'evidence.page_corrected',
      format('Corrected the text of page %s of the record %s', pg.page_no, pg.name),
      'evidence_file', pg.file_id::text,
      jsonb_build_object('page', pg.page_no, 'from_revision', new.revision, 'to_revision', new.revision + 1),
      new.replaced_by, p_matter => new.matter_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_page_reading() from public;

create trigger evidence_page_comparisons_audit after insert on public.evidence_page_comparisons
  for each row execute function private.audit_page_reading();
create trigger evidence_page_texts_audit after insert on public.evidence_page_texts
  for each row execute function private.audit_page_reading();
