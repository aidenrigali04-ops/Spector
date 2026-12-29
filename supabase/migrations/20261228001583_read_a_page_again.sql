-- Case Review: a page left unread can be read later.
--
-- A page whose image wasn't read (its client had declined AI use) is stored as unreadable, with no text. Until now that
-- was for good: a page never changes once written, except its text by a person's correction, and a person can't correct
-- a page that was never read. Here the server may give it what a later reading found, as the page's next revision.
--
-- Only a page that is still unreadable, still has no text, and is still at the revision the reader saw. Its history
-- keeps that it was unread and why, as a correction keeps the text it replaced. What it is stays as it was: its record,
-- number, image, hash and rotation, and what it repeats.
--
-- No new table and no new right for a member: they may reach the function, as every other, and its first statement refuses
-- anyone who isn't the server (why it isn't left to a missing grant: 20261207500000).

-- ───────────────────────────── a page changes by a correction, or by its first reading ─────────────────────────────
-- As 20261228000610's, with the second case. Each names its page in a setting of its own, which lasts for its own
-- statement. Members hold no UPDATE on the table, so a setting alone opens nothing.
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
      )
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

-- ───────────────────────────── the server reads a page that was left unread ─────────────────────────────
-- `p_member` is who asked for it. Returns 'saved', 'stale' (it has been read since, or its text changed), 'invalid' or
-- 'not_found': one on a record that was removed meanwhile too. A page read and found illegible is saved too: its reason is then the page's, no longer the client's choice.
create or replace function private.read_unread_page(
  p_page uuid,
  p_revision integer,
  p_member uuid,
  p_text text,
  p_source text,
  p_quality text,
  p_reason text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  pg record;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server reads a page' using errcode = 'insufficient_privilege';
  end if;
  select p.id, p.workspace_id, p.matter_id, p.text, p.text_revision, p.quality, p.quality_reason, f.removed_at into pg
  from public.evidence_pages p
  join public.evidence_files f on f.id = p.file_id
  where p.id = p_page
  for update of p;
  if pg.id is null or pg.removed_at is not null then
    return 'not_found';
  end if;
  if p_revision is distinct from pg.text_revision or pg.quality <> 'unreadable' or pg.text <> '' then
    return 'stale';
  end if;
  if p_member is null or p_text is null or p_quality is null or p_source is null
    or p_quality not in ('ok', 'low_confidence', 'unreadable')
    -- A page that was read has text, and one that couldn't be has none, so nothing on it can back a statement.
    or (p_quality = 'unreadable') <> (p_text = '') or (p_quality = 'unreadable') <> (p_source = 'none')
  then
    return 'invalid';
  end if;
  insert into public.evidence_page_texts (page_id, workspace_id, matter_id, revision, text, replaced_reason, replaced_by)
  values (pg.id, pg.workspace_id, pg.matter_id, pg.text_revision, pg.text, coalesce(pg.quality_reason, 'It wasn''t read'), p_member);
  perform set_config('spector.page_reading', pg.id::text, true);
  update public.evidence_pages
  set text = p_text, text_source = p_source, quality = p_quality, quality_reason = p_reason, text_revision = pg.text_revision + 1
  where id = pg.id;
  perform set_config('spector.page_reading', '', true);
  return 'saved';
end;
$$;
revoke all on function private.read_unread_page(uuid, integer, uuid, text, text, text, text) from public;
grant execute on function private.read_unread_page(uuid, integer, uuid, text, text, text, text) to anon, authenticated, service_role;

-- ───────────────────────────── audit ─────────────────────────────
-- As 20261224004500's. A reading isn't a correction, and a long scan has hundreds of pages: asking for it is one line,
-- written with the asking. An earlier text is empty only there, since a correction is of a page that has text.
create or replace function private.audit_page_reading()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pg record;
begin
  if tg_table_name = 'evidence_page_texts' then
    if new.text = '' then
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
