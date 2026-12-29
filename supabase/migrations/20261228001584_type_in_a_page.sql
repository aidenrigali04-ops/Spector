-- Case Review: a person can type in a page nobody could read.
--
-- A page that couldn't be read is stored with no text, so nothing on it is found or cited, and until now only a later
-- reading by the server could give it some. Here somebody who works on the matter types what the page says. No model is
-- asked anything.
--
-- 1. Such a page says so itself: its quality and its source are both 'typed', for good. A correction of it later changes
--    its text and nothing else, so it stays typed. What finds pages to quote for chat, the AI features and the connector
--    asks for 'ok' and 'low_confidence' by name, so it leaves the page out until it's changed to say a person typed it.
--    The record search, the reviews and the review tables take any page with text: they get the page's quality with it,
--    and say so from the change this comes with.
-- 2. Only by `type_in_record_page`, only for a page that's still unreadable and has no text, and only by a signed-in
--    person who can open the matter and isn't there just to look.
-- 3. Its history keeps that it was unread and why, who typed it and when, as for a correction, and the firm's audit
--    log gets a line of its own. Neither has the words typed.
--
-- No new table.

-- ───────────────────────────── 1. a page that was typed in ─────────────────────────────
alter table public.evidence_pages
  drop constraint evidence_pages_quality_check,
  drop constraint evidence_pages_text_source_check,
  add constraint evidence_pages_quality_check check (quality in ('ok', 'low_confidence', 'unreadable', 'blank', 'duplicate', 'typed')),
  add constraint evidence_pages_text_source_check check (text_source in ('layer', 'ocr', 'none', 'typed')),
  add constraint evidence_pages_typed_check check ((quality = 'typed') = (text_source = 'typed') and (quality <> 'typed' or text <> ''));

-- As 20261228001583's, with a third way for a page to change, and no page written as typed from the start.
create or replace function private.check_evidence_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.text_revision = old.text_revision + 1
      and new.id = old.id and new.file_id = old.file_id and new.workspace_id = old.workspace_id
      and new.matter_id = old.matter_id and new.page_no = old.page_no
      and new.rotation = old.rotation and new.image_hash is not distinct from old.image_hash
      and new.duplicate_of is not distinct from old.duplicate_of and new.image_path is not distinct from old.image_path
      and new.unshown is not distinct from old.unshown
      and new.created_at = old.created_at
      and (
        (coalesce(current_setting('spector.page_correction', true), '') = old.id::text
          and new.text_source = old.text_source and new.quality = old.quality
          and new.quality_reason is not distinct from old.quality_reason)
        or (coalesce(current_setting('spector.page_reading', true), '') = old.id::text
          and old.quality = 'unreadable' and old.text = ''
          and new.quality in ('ok', 'low_confidence', 'unreadable'))
        or (coalesce(current_setting('spector.page_typing', true), '') = old.id::text
          and old.quality = 'unreadable' and old.text = ''
          and new.quality = 'typed')
      )
    then
      return new;
    end if;
    raise exception 'a page never changes once written' using errcode = 'check_violation';
  end if;
  if new.quality = 'typed' then
    raise exception 'a page is typed in only where it couldn''t be read' using errcode = 'check_violation';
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

-- ───────────────────────────── 2. a person types in a page ─────────────────────────────
-- Returns 'saved', 'stale' (it has been read or typed in since the person opened it), 'invalid' or 'not_found' (no such
-- page, its record was removed, or the person can't open its matter: the same answer for each). Somebody who can only
-- look at the matter is refused as everywhere else, in the same words.
create or replace function public.type_in_record_page(
  p_page uuid,
  p_revision integer,
  p_text text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  pg record;
begin
  if me is null then
    raise exception 'only a signed-in person types in a page' using errcode = 'insufficient_privilege';
  end if;
  select p.id, p.workspace_id, p.matter_id, p.file_id, p.page_no, p.text, p.text_revision, p.quality, p.quality_reason, f.name, f.removed_at
    into pg
  from public.evidence_pages p
  join public.evidence_files f on f.id = p.file_id
  where p.id = p_page
  for update of p;
  if pg.id is null or pg.removed_at is not null or not private.can_read_matter(pg.matter_id) then
    return 'not_found';
  end if;
  -- The guard on the history row below says so too; here it's asked before anything else is answered.
  if private.views_matter_only(pg.matter_id) then
    raise exception 'You can view this matter, not change it.' using errcode = '42501', hint = 'view_only';
  end if;
  if p_text is null or length(btrim(p_text, E' \t\r\n')) = 0 or length(p_text) > 200000 then
    return 'invalid';
  end if;
  if p_revision is distinct from pg.text_revision or pg.quality <> 'unreadable' or pg.text <> '' then
    return 'stale';
  end if;
  -- Named before the history row, whose trigger writes the log's line (3 below).
  perform set_config('spector.page_typing', pg.id::text, true);
  insert into public.evidence_page_texts (page_id, workspace_id, matter_id, revision, text, replaced_reason, replaced_by)
  values (pg.id, pg.workspace_id, pg.matter_id, pg.text_revision, pg.text, coalesce(nullif(left(pg.quality_reason, 300), ''), 'It couldn''t be read'), me);
  update public.evidence_pages
  set text = p_text, text_source = 'typed', quality = 'typed',
    quality_reason = 'A person typed in this page''s text, because Spector couldn''t read the page.', text_revision = pg.text_revision + 1
  where id = pg.id;
  perform set_config('spector.page_typing', '', true);
  return 'saved';
end;
$$;
-- Everyone may reach it and its first statement refuses whoever isn't signed in (why: 20261207500000).
revoke all on function public.type_in_record_page(uuid, integer, text) from public;
grant execute on function public.type_in_record_page(uuid, integer, text) to anon, authenticated, service_role;

-- ───────────────────────────── 3. the firm's log ─────────────────────────────
-- As 20261228001583's: a page's first text writes no line of its own when the server read it, and one when a person typed
-- it. The words typed aren't in it.
create or replace function private.audit_page_reading()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pg record;
  typed boolean := false;
begin
  if tg_table_name = 'evidence_page_texts' then
    typed := new.text = '' and coalesce(current_setting('spector.page_typing', true), '') = new.page_id::text;
    if new.text = '' and not typed then
      return null;
    end if;
  end if;
  select p.page_no, p.file_id, f.name into pg
  from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
  where p.id = new.page_id;
  if tg_table_name = 'evidence_page_comparisons' then
    perform private.audit(new.workspace_id, 'evidence.page_compared',
      format('Compared page %s of the record %s with its image: the text %s', pg.page_no, pg.name, new.outcome),
      'evidence_file', pg.file_id::text,
      jsonb_build_object('page', pg.page_no, 'revision', new.revision, 'start', new.span_start, 'end', new.span_end, 'outcome', new.outcome),
      new.compared_by, p_matter => new.matter_id);
  elsif typed then
    perform private.audit(new.workspace_id, 'evidence.page_typed',
      format('Typed in the text of page %s of the record %s, which couldn''t be read', pg.page_no, pg.name),
      'evidence_file', pg.file_id::text,
      jsonb_build_object('page', pg.page_no, 'from_revision', new.revision, 'to_revision', new.revision + 1),
      new.replaced_by, p_matter => new.matter_id);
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

-- ───────────────────────────── 4. a typed page is compared and corrected as one that was read ─────────────────────────────
-- Both as 20261224004500's, with 'typed' among the pages that have a text to compare or correct.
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
    or p_start < 0 or p_end <= p_start or pg.quality not in ('ok', 'low_confidence', 'typed')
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
    or length(why) not between 1 and 300 or pg.quality not in ('ok', 'low_confidence', 'typed')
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
