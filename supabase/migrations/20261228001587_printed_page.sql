-- Case Review: the number printed on a page, which is what people cite it by ("12", or a production number such as
-- "SMITH 000123"), kept with the page so that a citation can give it beside the file's own page.
--
-- It's read by code from the PDF's text layer and never guessed: a page has one only where it says so itself ("Page 4 of
-- 12") or where the page before or after it goes on counting. Every other page has none, and so has a scan, unless a
-- number was stamped on it as text. A citation without one reads as it always has. A page read from now on gets its
-- number as it's read. One read before has none until somebody opens it, which reads the number from the original
-- already; then it's kept (2 below).
--
-- The text comes from a file somebody else made, so only the two shapes a number has are let in: digits, or capitals and
-- digits. No line break, control character or direction mark can be part of one.

alter table public.evidence_pages
  add column printed_page text
  constraint evidence_pages_printed_check check (
    printed_page is null
    or (length(printed_page) <= 40 and printed_page ~ '^([0-9]{1,4}|[A-Z][A-Z0-9_.&-]*[ _-]?[0-9]{4,10})$')
  );
comment on column public.evidence_pages.printed_page is
  'The number printed on the page, read by code from the PDF''s text layer; null when it has none, or none was found.';

-- ───────────────────────────── 1. a page's row ─────────────────────────────
-- As in 20261228001584, with the number: it can be added once, alone, and no other change touches it.
create or replace function private.check_evidence_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- The number printed on the page is added once, by the server, and nothing else changes with it. (What search reads is
    -- worked out by the database after this.)
    if coalesce(current_setting('spector.page_number', true), '') = old.id::text
      and old.printed_page is null and new.printed_page is not null
      and to_jsonb(new) - array['printed_page', 'search', 'unshown_search'] = to_jsonb(old) - array['printed_page', 'search', 'unshown_search']
    then
      return new;
    end if;
    if new.text_revision = old.text_revision + 1
      and new.id = old.id and new.file_id = old.file_id and new.workspace_id = old.workspace_id
      and new.matter_id = old.matter_id and new.page_no = old.page_no
      and new.rotation = old.rotation and new.image_hash is not distinct from old.image_hash
      and new.duplicate_of is not distinct from old.duplicate_of and new.image_path is not distinct from old.image_path
      and new.unshown is not distinct from old.unshown
      and new.printed_page is not distinct from old.printed_page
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

-- ───────────────────────────── 2. a page read before this ─────────────────────────────
-- Keeps the number of a page that has none, once. True when it was kept; false when the page has one, or is gone. It isn't
-- a new reading of the page: its text and its revision stay, and so does every citation of it.
create or replace function private.keep_printed_page(p_page uuid, p_printed text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  kept boolean;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server reads a page' using errcode = 'insufficient_privilege';
  end if;
  if p_page is null or p_printed is null then
    return false;
  end if;
  perform set_config('spector.page_number', p_page::text, true);
  update public.evidence_pages set printed_page = p_printed where id = p_page and printed_page is null;
  kept := found;
  perform set_config('spector.page_number', '', true);
  return kept;
end;
$$;
revoke all on function private.keep_printed_page(uuid, text) from public;
grant execute on function private.keep_printed_page(uuid, text) to anon, authenticated, service_role;
