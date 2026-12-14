-- Track D, slice 1 (docs/phases/cr-case-review.md): a matter's records. The defensible core's evidence store.
--
-- A record is a file the firm received (medical records, bills, reports), filed on one matter. Its original sits in
-- private storage; its text is kept page by page so every statement Spector writes can point at a page and a passage
-- (PLAN.md §0). This reverses Choice 5 for matter records only (owner decision 2026-12-13); chat attachments keep it.
--
-- What the database keeps true about records, whatever a request says:
--
-- 1. Walls. A record follows its matter's wall (private.can_read_matter), and so do its pages. A walled matter's
--    records are zero rows, and filing on a walled matter fails exactly as on a missing one (23503).
-- 2. Originals are immutable. A record's file (its hash, size, type and storage path) never changes after upload,
--    and a page's text, source and reading never change once written. Only the server writes pages and processing
--    results; a member may correct the record's name, kind and dates (assistant authority) and remove or restore it.
-- 3. One copy per matter. The same file (by SHA-256) can't be filed twice on one matter while the first is live.
-- 4. Nothing new is filed on a deleted matter or another firm's matter.
-- 5. Removing is soft and comes back for 30 days; hard deletion (matter closure) is the server's alone. Upload,
--    removal, restore, deletion and metadata changes leave audit lines behind the matter's wall. No function a
--    member calls writes the log; the triggers do.
--
-- Postgres 17 rule (20261207500000): this migration adds no function a member calls, only triggers. The storage
-- bucket is private with no member policies: the server signs every upload and read after checking the wall.

-- ───────────────────────────── records ─────────────────────────────
create table public.evidence_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 300),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bigint not null check (bytes between 1 and 209715200),
  content_type text not null check (content_type = 'application/pdf'),
  storage_path text not null,
  kind text not null default 'unknown' check (kind in ('clinical', 'billing', 'other', 'unknown')),
  received_on date,
  document_date date,
  status text not null default 'queued' check (status in ('queued', 'processing', 'ready', 'failed')),
  failure text check (failure is null or length(failure) between 1 and 500),
  page_count integer check (page_count is null or page_count between 0 and 3000),
  pages_text integer check (pages_text is null or pages_text >= 0),
  pages_ocr integer check (pages_ocr is null or pages_ocr >= 0),
  pages_flagged integer check (pages_flagged is null or pages_flagged >= 0),
  processed_at timestamptz,
  uploaded_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz,
  removed_at timestamptz,
  removed_by uuid
);
create index evidence_files_matter_idx on public.evidence_files (matter_id, created_at);
create index evidence_files_uploaded_by_idx on public.evidence_files (uploaded_by);
create unique index evidence_files_one_copy on public.evidence_files (matter_id, sha256) where removed_at is null;

-- ───────────────────────────── pages ─────────────────────────────
create table public.evidence_pages (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.evidence_files (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  page_no integer not null check (page_no between 1 and 3000),
  text text not null default '' check (length(text) <= 200000),
  text_source text not null check (text_source in ('layer', 'ocr', 'none')),
  quality text not null check (quality in ('ok', 'low_confidence', 'unreadable', 'blank', 'duplicate')),
  quality_reason text check (quality_reason is null or length(quality_reason) between 1 and 300),
  rotation integer not null default 0 check (rotation in (0, 90, 180, 270)),
  image_hash text check (image_hash is null or image_hash ~ '^[0-9a-f]{16}$'),
  duplicate_of uuid references public.evidence_pages (id) on delete set null,
  image_path text,
  created_at timestamptz not null default now(),
  unique (file_id, page_no),
  -- A flagged page says why; an ok page has text.
  constraint evidence_pages_reason check (quality <> 'ok' or length(btrim(text)) > 0),
  constraint evidence_pages_flag_reason check (quality = 'ok' or quality_reason is not null),
  constraint evidence_pages_duplicate check ((quality = 'duplicate') = (duplicate_of is not null))
);
create index evidence_pages_matter_idx on public.evidence_pages (matter_id);
create index evidence_pages_workspace_idx on public.evidence_pages (workspace_id);
create index evidence_files_workspace_idx on public.evidence_files (workspace_id);
create index evidence_pages_duplicate_of_idx on public.evidence_pages (duplicate_of);
create index evidence_pages_hash_idx on public.evidence_pages (matter_id, image_hash) where image_hash is not null;

-- ───────────────────────────── integrity ─────────────────────────────
-- A member session is one that switched to the authenticated or anon role (the Data API, asMember).
create or replace function private.is_member_session()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('role', true), 'none') not in ('none', 'service_role')
$$;
revoke all on function private.is_member_session() from public;
grant execute on function private.is_member_session() to authenticated, service_role;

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
    new.storage_path := matter_ws::text || '/' || new.matter_id::text || '/' || new.id::text || '.pdf';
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

create trigger evidence_files_check
  before insert or update on public.evidence_files
  for each row execute function private.check_evidence_file();

-- A page takes its record's firm and matter, and never changes once written.
create or replace function private.check_evidence_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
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
  return new;
end;
$$;
revoke all on function private.check_evidence_page() from public;

create trigger evidence_pages_check
  before insert or update on public.evidence_pages
  for each row execute function private.check_evidence_page();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.evidence_files enable row level security;
alter table public.evidence_pages enable row level security;
revoke all on public.evidence_files from anon;
revoke all on public.evidence_pages from anon;
-- Members read pages; only the server writes them.
revoke insert, update, delete, truncate on public.evidence_pages from authenticated;
-- Members never hard-delete a record: closing a matter is the server's.
revoke delete, truncate on public.evidence_files from authenticated;

create policy evidence_files_select on public.evidence_files for select to authenticated
  using ((select private.can_read_matter(matter_id)));

create policy evidence_files_insert on public.evidence_files for insert to authenticated
  with check (uploaded_by = (select auth.uid()) and (select private.can_read_matter(matter_id)));

create policy evidence_files_update on public.evidence_files for update to authenticated
  using ((select private.can_read_matter(matter_id)))
  with check ((select private.can_read_matter(matter_id)));

create policy evidence_pages_select on public.evidence_pages for select to authenticated
  using ((select private.can_read_matter(matter_id)));

-- ───────────────────────────── audit ─────────────────────────────
create or replace function private.audit_evidence_file()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.audit(new.workspace_id, 'evidence.uploaded', format('Uploaded the record %s', new.name),
      'evidence_file', new.id::text, jsonb_build_object('bytes', new.bytes), new.uploaded_by, p_matter => new.matter_id);
  elsif tg_op = 'UPDATE' then
    if old.removed_at is null and new.removed_at is not null then
      perform private.audit(new.workspace_id, 'evidence.removed', format('Removed the record %s', new.name),
        'evidence_file', new.id::text, '{}'::jsonb, new.removed_by, p_matter => new.matter_id);
    elsif old.removed_at is not null and new.removed_at is null then
      perform private.audit(new.workspace_id, 'evidence.restored', format('Restored the record %s', new.name),
        'evidence_file', new.id::text, jsonb_build_object('removed_at', old.removed_at), p_matter => new.matter_id);
    end if;
    if new.name is distinct from old.name or new.kind is distinct from old.kind
      or new.received_on is distinct from old.received_on or new.document_date is distinct from old.document_date
    then
      perform private.audit(new.workspace_id, 'evidence.details_changed', format('Changed the details of the record %s', new.name),
        'evidence_file', new.id::text,
        jsonb_strip_nulls(jsonb_build_object(
          'name', case when new.name is distinct from old.name then jsonb_build_object('from', old.name, 'to', new.name) end,
          'kind', case when new.kind is distinct from old.kind then jsonb_build_object('from', old.kind, 'to', new.kind) end,
          'received_on', case when new.received_on is distinct from old.received_on
            then jsonb_build_object('from', old.received_on, 'to', new.received_on) end,
          'document_date', case when new.document_date is distinct from old.document_date
            then jsonb_build_object('from', old.document_date, 'to', new.document_date) end)),
        new.updated_by, p_matter => new.matter_id);
    end if;
  elsif exists (select 1 from public.matters m where m.id = old.matter_id) then
    -- Records deleted with their matter are not a person deleting a record.
    perform private.audit(old.workspace_id, 'evidence.deleted', format('Deleted the record %s', old.name),
      'evidence_file', old.id::text, jsonb_build_object('sha256', old.sha256), old.uploaded_by, p_matter => old.matter_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_evidence_file() from public;

create trigger evidence_files_audit
  after insert or update or delete on public.evidence_files
  for each row execute function private.audit_evidence_file();

-- ───────────────────────────── storage ─────────────────────────────
-- A private bucket for originals and page images. No member policies: the server signs uploads and reads after
-- checking the wall. Skipped where there is no storage schema (the in-memory test database).
do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage')
    and exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets')
  then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('evidence', 'evidence', false, 209715200, array['application/pdf', 'image/png'])
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ───────────────────────────── AI work log ─────────────────────────────
-- Transcribing a scanned page of a record (OCR) is logged like every other model call.
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (purpose in (
  'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'suggest_next', 'support_audit',
  'support_tiebreak', 'treatment_classify', 'read_record_page', 'unspecified'
));
