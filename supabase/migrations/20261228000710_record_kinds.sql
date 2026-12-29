-- M1, Firm setup slice 5 (docs/phases/phase-1-firm-setup.md): Word files, photos and scans as records, beside PDFs.
--
-- A record is still the file the firm received, kept as it came: its hash, size, kind and place in storage never change.
-- What's new is what that file can be. The server reads each kind page by page into evidence_pages, as it does a PDF:
-- a Word file has its own words and no picture of a page, a photo or a scan has the picture and no words of its own.

alter table public.evidence_files drop constraint evidence_files_content_type_check;
alter table public.evidence_files add constraint evidence_files_content_type_check check (content_type in (
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg', 'image/png', 'image/tiff'
));

-- As before (20261224000000), with the place in storage named for the kind of file it is.
create or replace function private.check_evidence_file()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_ws uuid;
  matter_deleted timestamptz;
begin
  if tg_op = 'INSERT' then
    perform private.refuse_unreadable_matter(new.matter_id);
    select m.workspace_id, m.deleted_at into matter_ws, matter_deleted from public.matters m where m.id = new.matter_id;
    if matter_ws is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
    if matter_deleted is not null then
      raise exception 'nothing new is filed on a deleted matter' using errcode = 'check_violation';
    end if;
    new.workspace_id := matter_ws;
    -- Any other kind is refused by the column's own check.
    new.storage_path := matter_ws::text || '/' || new.matter_id::text || '/' || new.id::text || case new.content_type
      when 'application/pdf' then '.pdf'
      when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then '.docx'
      when 'image/jpeg' then '.jpg'
      when 'image/png' then '.png'
      when 'image/tiff' then '.tif'
      else '' end;
    new.created_at := now();
    new.updated_by := null;
    new.updated_at := null;
    new.removed_at := null;
    new.removed_by := null;
    if private.is_member_session() then
      new.uploaded_by := (select auth.uid());
      new.status := 'queued';
      new.failure := null;
      new.page_count := null;
      new.pages_text := null;
      new.pages_ocr := null;
      new.pages_flagged := null;
      new.processed_at := null;
    end if;
    return new;
  end if;

  -- The original never changes, and a record never moves.
  if new.matter_id is distinct from old.matter_id or new.workspace_id is distinct from old.workspace_id
    or new.sha256 is distinct from old.sha256 or new.bytes is distinct from old.bytes
    or new.content_type is distinct from old.content_type or new.storage_path is distinct from old.storage_path
    or new.uploaded_by is distinct from old.uploaded_by or new.created_at is distinct from old.created_at
  then
    raise exception 'a record''s original never changes' using errcode = 'check_violation';
  end if;

  if private.is_member_session() then
    if new.status is distinct from old.status or new.failure is distinct from old.failure
      or new.page_count is distinct from old.page_count or new.pages_text is distinct from old.pages_text
      or new.pages_ocr is distinct from old.pages_ocr or new.pages_flagged is distinct from old.pages_flagged
      or new.processed_at is distinct from old.processed_at
    then
      raise exception 'only the server records processing' using errcode = 'insufficient_privilege';
    end if;
    if old.removed_at is not null and new.removed_at is null and old.removed_at < now() - interval '30 days' then
      raise exception 'a record removed more than 30 days ago can''t be restored' using errcode = 'check_violation';
    end if;
  end if;

  if new.removed_at is distinct from old.removed_at then
    if new.removed_at is not null then
      new.removed_at := now();
      new.removed_by := coalesce((select auth.uid()), new.removed_by);
    else
      new.removed_by := null;
    end if;
  else
    new.removed_by := old.removed_by;
  end if;

  if new.name is distinct from old.name or new.kind is distinct from old.kind
    or new.received_on is distinct from old.received_on or new.document_date is distinct from old.document_date
  then
    new.updated_by := coalesce((select auth.uid()), new.updated_by);
    new.updated_at := now();
  else
    new.updated_by := old.updated_by;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;
revoke all on function private.check_evidence_file() from public;

-- The private bucket takes them too. Skipped where there is no storage schema (the in-memory test database).
do $$
begin
  if exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    update storage.buckets
    set allowed_mime_types = array[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/jpeg', 'image/png', 'image/tiff'
    ]
    where id = 'evidence';
  end if;
end;
$$;
