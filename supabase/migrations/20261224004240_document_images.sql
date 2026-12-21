-- M4 Docs (Google Docs), Slice 3, Task 19 (docs/phases/m4-docs.md): images in documents.
--
-- 1. An image in a document is a row here and a file in the private bucket `document-images`. The document's
--    text holds only the row's id (the editor's `image` node: { imageId, alt, width }); the page asks
--    GET /api/docs/images/<id>, which checks the wall and sends a short-lived signed read.
-- 2. The database picks every file's path, `<workspace>/<document>/<image>.<png|jpg|gif|webp>`, from the row; the
--    server checks a path against that shape before signing anything for it.
-- 3. An image is read through its document's wall: a row shows to exactly those who can read its document.
-- 4. Uploading takes three steps. document_image_add makes the row for the document being edited and gives its
--    path, which the server signs an upload for. The browser puts the bytes there. The server then reads them
--    back, checks their size, hash and kind, and calls private.document_image_ready, which only the server may
--    call; until then the image isn't served. Bytes that don't match are thrown away with document_image_discard.
-- 5. An image pasted into another document is copied (document_image_copy): a new row for that document, and the
--    server copies the file. Pasted back into its own document, it's the same image.
-- 6. Nobody writes the table directly. Following main's Postgres 17 rule, members and anonymous callers may call
--    the public functions, and each refuses inside on its first statements. Marking an image ready is the
--    server's alone: it refuses a member's or a visitor's session, who would otherwise skip the check of the bytes.

create table public.document_images (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  document_id uuid not null,
  content_type text not null
    check (content_type in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
  bytes integer not null check (bytes between 1 and 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  width integer not null check (width between 1 and 20000),
  height integer not null check (height between 1 and 20000),
  storage_path text generated always as (
    workspace_id::text || '/' || document_id::text || '/' || id::text ||
    case content_type
      when 'image/png' then '.png'
      when 'image/jpeg' then '.jpg'
      when 'image/gif' then '.gif'
      else '.webp'
    end
  ) stored,
  uploaded_by uuid references auth.users (id) on delete set null,
  copied_from uuid references public.document_images (id) on delete set null,
  -- When the server checked the bytes: an image is served only from then on.
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index document_images_document_idx on public.document_images (document_id, workspace_id);
create index document_images_workspace_idx on public.document_images (workspace_id);
create index document_images_uploaded_by_idx on public.document_images (uploaded_by);
create index document_images_copied_from_idx on public.document_images (copied_from);

-- Read through the document's wall: the subquery reads public.documents under its own row-level security.
alter table public.document_images enable row level security;
revoke all on public.document_images from anon, authenticated;
grant select on public.document_images to authenticated;
grant all on public.document_images to service_role;
create policy document_images_select on public.document_images for select to authenticated
  using (exists (
    select 1 from public.documents d
    where d.id = document_images.document_id and d.workspace_id = document_images.workspace_id
  ));

-- The document the caller may add an image to: one they can read, not in the trash. Missing otherwise.
create or replace function private.document_for_image(doc uuid)
returns public.documents language plpgsql stable security definer set search_path = '' as $$
declare
  d public.documents;
begin
  select * into d from public.documents where id = doc;
  if not found or d.deleted_at is not null
    or not private.can_see_linked(d.workspace_id, d.client_id, d.matter_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return d;
end;
$$;
revoke all on function private.document_for_image(uuid) from public, anon;
grant execute on function private.document_for_image(uuid) to authenticated, service_role;

-- Starts an upload: the row for an image going into `doc`, and the path its bytes go to.
create or replace function public.document_image_add(
  doc uuid, content_type text, bytes integer, sha256 text, width integer, height integer
)
returns table (id uuid, storage_path text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  d public.documents;
  made public.document_images;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  d := private.document_for_image(doc);
  insert into public.document_images (workspace_id, document_id, content_type, bytes, sha256, width, height, uploaded_by)
  values (
    d.workspace_id, d.id, document_image_add.content_type, document_image_add.bytes,
    document_image_add.sha256, document_image_add.width, document_image_add.height, (select auth.uid())
  )
  returning * into made;
  return query select made.id, made.storage_path;
end;
$$;

-- Ends an upload or a copy, once the server has checked its bytes (or copied its file): the image is served from
-- now on. The server calls it for `by`, the person who started it, after reading the row as them; true when this
-- call made it ready.
create or replace function private.document_image_ready(image uuid, by uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  -- The session's role, not current_user, which inside a security-definer function is its owner whoever called it.
  if coalesce(nullif(current_setting('role', true), ''), 'none') in ('anon', 'authenticated') then
    raise exception 'only the server marks an image ready' using errcode = 'insufficient_privilege';
  end if;
  update public.document_images i set ready_at = now()
  where i.id = image and i.uploaded_by = by and i.ready_at is null;
  return found;
end;
$$;
revoke all on function private.document_image_ready(uuid, uuid) from public, anon;
grant execute on function private.document_image_ready(uuid, uuid) to anon, authenticated, service_role;

-- Throws away an upload whose bytes didn't check out, or never came: only its starter's, only before it was
-- ready. The path it had, for the server to remove the file; null when there was nothing to throw away.
create or replace function public.document_image_discard(image uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  gone text;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.document_images i
  where i.id = image and i.uploaded_by = (select auth.uid()) and i.ready_at is null
  returning i.storage_path into gone;
  return gone;
end;
$$;

-- An image pasted into `doc`: the same image when it's already that document's, otherwise a new row for `doc`
-- (ready once the server copies the file from `source_path`). The caller must be able to read the image and add
-- to `doc`, in the same firm.
create or replace function public.document_image_copy(image uuid, doc uuid)
returns table (id uuid, storage_path text, source_path text, copied boolean)
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  src public.document_images;
  made public.document_images;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  d := private.document_for_image(doc);
  select i.* into src from public.document_images i
  join public.documents s on s.id = i.document_id
  where i.id = image and i.ready_at is not null and i.workspace_id = d.workspace_id
    and private.can_see_linked(s.workspace_id, s.client_id, s.matter_id);
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if src.document_id = d.id then
    return query select src.id, src.storage_path, src.storage_path, false;
    return;
  end if;
  insert into public.document_images (workspace_id, document_id, content_type, bytes, sha256, width, height, uploaded_by, copied_from)
  values (d.workspace_id, d.id, src.content_type, src.bytes, src.sha256, src.width, src.height, (select auth.uid()), src.id)
  returning * into made;
  return query select made.id, made.storage_path, src.storage_path, true;
end;
$$;

revoke all on function public.document_image_add(uuid, text, integer, text, integer, integer) from public, anon;
revoke all on function public.document_image_discard(uuid) from public, anon;
revoke all on function public.document_image_copy(uuid, uuid) from public, anon;
grant execute on function public.document_image_add(uuid, text, integer, text, integer, integer) to anon, authenticated, service_role;
grant execute on function public.document_image_discard(uuid) to anon, authenticated, service_role;
grant execute on function public.document_image_copy(uuid, uuid) to anon, authenticated, service_role;

-- ───────────────────────────── storage ─────────────────────────────
-- A private bucket for the images. No member policies: the server signs every upload and read after checking
-- the wall. Skipped where there is no storage schema (the in-memory test database).
do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage')
    and exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets')
  then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('document-images', 'document-images', false, 10485760,
      array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end;
$$;
