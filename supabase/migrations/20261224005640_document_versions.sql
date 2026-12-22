-- M4 Docs, Slice 5 (docs/phases/m4-docs.md): version history, as Google Docs keeps it.
--
-- 1. A document keeps its versions: the text as it was at the end of each stretch of editing. One person's saves
--    within 30 minutes of the version's last save are one version, as Google Docs groups them; someone else's save,
--    a longer pause, or a name starts the next. A new document's first text is its first version.
-- 2. A version can be named ("Sent to opposing counsel"), and a named one is never added to: the next save starts a
--    new version. Naming is for whoever can open the document while it isn't in the trash.
-- 3. Restoring a version is a save of its text, so it becomes the newest version itself and the history is kept: the
--    page seals the newest version first (document_version_seal), so the restore never joins it.
-- 4. Versions are read by whoever can read the document; nobody writes them but the database.

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  document_id uuid not null,
  title text not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  body_text text not null default '',
  -- Whose saves these are. Null for a version the database made without a signed-in member (a seed, an import).
  author_id uuid references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  saved_at timestamptz not null default now(),
  -- The document's revision at this version's last save.
  revision integer not null default 0,
  name text check (name is null or length(name) between 1 and 100),
  named_by uuid references auth.users (id) on delete set null,
  named_at timestamptz,
  -- Kept apart from the next save, as a name keeps a version: sealed before a restore.
  sealed boolean not null default false,
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
-- Covers the document's foreign key, and finds its newest version at each save in order.
create index document_versions_document_idx on public.document_versions (document_id, workspace_id, saved_at desc);
create index document_versions_workspace_idx on public.document_versions (workspace_id);
create index document_versions_author_idx on public.document_versions (author_id) where author_id is not null;
create index document_versions_named_by_idx on public.document_versions (named_by) where named_by is not null;

alter table public.document_versions enable row level security;

-- Readable while its document is: the documents policy decides, walls and the trash included.
create policy document_versions_select on public.document_versions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));

revoke all on public.document_versions from anon, authenticated;
grant select on public.document_versions to authenticated;
grant all on public.document_versions to service_role;

-- ───────────────────────────── keeping versions ─────────────────────────────

-- After a document's text changes: the newest version takes it, when it's the same person's, unnamed and saved
-- within 30 minutes; else the text is a new version.
create or replace function private.document_keep_version()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  latest public.document_versions;
begin
  if tg_op = 'UPDATE' and new.content is not distinct from old.content then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    select * into latest from public.document_versions v
    where v.document_id = new.id and v.workspace_id = new.workspace_id
    order by v.saved_at desc, v.started_at desc
    limit 1
    for update;
    if found and latest.name is null and not latest.sealed and latest.author_id is not distinct from me
       and latest.saved_at > now() - interval '30 minutes' then
      update public.document_versions v
      set content = new.content, body_text = new.body_text, title = new.title, saved_at = now(),
          revision = new.revision
      where v.id = latest.id;
      return new;
    end if;
  end if;
  insert into public.document_versions (workspace_id, document_id, title, content, body_text, author_id, revision)
  values (new.workspace_id, new.id, new.title, new.content, new.body_text, me, new.revision);
  return new;
end;
$$;
revoke all on function private.document_keep_version() from public, anon, authenticated;

create trigger documents_keep_version
  after insert or update of content on public.documents
  for each row execute function private.document_keep_version();

-- Documents made before versions were kept: their text as it is now is their first version.
insert into public.document_versions (workspace_id, document_id, title, content, body_text, author_id, started_at,
                                      saved_at, revision)
select d.workspace_id, d.id, d.title, d.content, d.body_text, d.updated_by, d.updated_at, d.updated_at, d.revision
from public.documents d;

-- ───────────────────────────── naming ─────────────────────────────

-- Names a version (`name`, trimmed; null or empty takes the name off), for whoever can open its document while it
-- isn't in the trash: true. A version that isn't there, or isn't theirs to see: not_found (P0002). In the trash:
-- removed (P0001).
create or replace function public.document_version_name(version uuid, name text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v public.document_versions;
  kept text := nullif(btrim(name), '');
begin
  select * into v from public.document_versions x where x.id = version;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.doc_lockable(v.document_id) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  update public.document_versions x
  set name = kept,
      named_by = case when kept is null then null else (select auth.uid()) end,
      named_at = case when kept is null then null else now() end
  where x.id = v.id;
  return true;
end;
$$;

-- Names the document's current text: its newest version. The id of the version named.
create or replace function public.document_version_name_current(doc uuid, name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  newest uuid;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  select v.id into newest from public.document_versions v
  where v.document_id = doc
  order by v.saved_at desc, v.started_at desc
  limit 1;
  if newest is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform public.document_version_name(newest, name);
  return newest;
end;
$$;

-- Seals the document's newest version, so the next save starts a new one (before a restore). The id of the version
-- sealed.
create or replace function public.document_version_seal(doc uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  newest uuid;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  select v.id into newest from public.document_versions v
  where v.document_id = doc
  order by v.saved_at desc, v.started_at desc
  limit 1;
  if newest is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.document_versions v set sealed = true where v.id = newest;
  return newest;
end;
$$;

revoke all on function public.document_version_name(uuid, text) from public, anon;
revoke all on function public.document_version_seal(uuid) from public, anon;
grant execute on function public.document_version_seal(uuid) to anon, authenticated, service_role;
revoke all on function public.document_version_name_current(uuid, text) from public, anon;
grant execute on function public.document_version_name(uuid, text) to anon, authenticated, service_role;
grant execute on function public.document_version_name_current(uuid, text) to anon, authenticated, service_role;
