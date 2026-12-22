-- Sharing a document (M4 Slice 5b): who may edit it, comment on it, or only read it.
--
-- Sharing narrows what someone may do with a document; it never widens who can open it. Who can open one is the
-- matter's and the client's walls, as before (documents_linked_all): a share names a member who can already open
-- it and says what they may do there. Everyone else who can open it gets the document's general access, which is
-- Editor until someone changes it, so every document works as it did before this migration.
--
--   * The owner always edits.
--   * Someone with a share has their share's role: Viewer, Commenter or Editor.
--   * Anyone else who can open it has the general access.
--
-- Editors change the text, the title, the page setup, the trash, the lease, and who has which access. Commenters
-- comment, reply, react and resolve. Viewers read. The database refuses the rest (P0001 read_only), whatever the
-- client shows: triggers check the role on each table that holds a document's writes, so every function that
-- writes them, today's and later ones, is held to it.

alter table public.documents add column general_role text not null default 'editor'
  constraint documents_general_role_check check (general_role in ('viewer', 'commenter', 'editor'));

-- As 20261222000000_documents.sql had it, with general access among the quiet columns: changing who may do what
-- isn't an edit, so the document's "last edited" stays as it was. Replacing it keeps its grants and trigger.
create or replace function private.doc_touch()
returns trigger language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  -- What saying who and when, removing, general access and the generated columns change: not an edit by themselves.
  quiet constant text[] := '{updated_at,updated_by,search_text,title_key,deleted_at,deleted_by,general_role}';
begin
  if tg_op = 'INSERT' then
    if me is not null then
      new.created_at := now();
      new.updated_at := now();
      new.updated_by := me;
      new.revision := 0;
      new.save_id := null;
      new.deleted_at := null;
      new.deleted_by := null;
    else
      new.updated_by := coalesce(new.updated_by, new.created_by);
    end if;
    return new;
  end if;

  if me is not null and new.created_at is distinct from old.created_at then
    raise exception 'When a document was made can''t be changed.' using errcode = '42501';
  end if;
  -- Until handing a document over is a feature of its own, nobody signed in changes who owns it.
  if me is not null and new.owner_id is distinct from old.owner_id then
    raise exception 'Who owns a document can''t be changed.' using errcode = '42501';
  end if;
  if (to_jsonb(new) - quiet) is distinct from (to_jsonb(old) - quiet) then
    new.updated_at := now();
    new.updated_by := coalesce(me, new.updated_by);
  elsif me is not null
        and (new.updated_at is distinct from old.updated_at or new.updated_by is distinct from old.updated_by) then
    raise exception 'Who last changed a document, and when, can''t be set.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create table public.document_shares (
  document_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('viewer', 'commenter', 'editor')),
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (document_id, user_id),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index document_shares_document_idx on public.document_shares (document_id, workspace_id);
create index document_shares_workspace_idx on public.document_shares (workspace_id);
create index document_shares_user_idx on public.document_shares (user_id);
create index document_shares_added_by_idx on public.document_shares (added_by) where added_by is not null;

alter table public.document_shares enable row level security;
revoke all on public.document_shares from anon, authenticated;
grant select on public.document_shares to authenticated;
grant all on public.document_shares to service_role;
-- Anyone who can open the document sees who it's shared with, as Google Docs' Share dialog shows them. Writes go
-- through document_share and document_general_access.
create policy document_shares_select on public.document_shares for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_shares.document_id));

-- ───────────────────────────── the role ─────────────────────────────
-- What `who` may do with a document: 'editor', 'commenter' or 'viewer'; null when they can't open it. A caller
-- learns it only for a document they can open themselves (the Share dialog shows the same).
create or replace function private.document_role_of(who uuid, doc uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when d.owner_id = who then 'editor'
    else coalesce((select s.role from public.document_shares s where s.document_id = d.id and s.user_id = who),
                  d.general_role)
  end
  from public.documents d
  where d.id = doc
    and private.document_visible_to(who, doc)
    and ((select auth.uid()) is null or private.document_visible_to((select auth.uid()), doc));
$$;
revoke all on function private.document_role_of(uuid, uuid) from public, anon;
grant execute on function private.document_role_of(uuid, uuid) to authenticated, service_role;

-- Refuses (P0001 read_only) when `who` may do less than `needed` with the document. Nobody signed in (the service
-- role, a migration) and someone who can't open it pass here: the walls answer those elsewhere, as before.
create or replace function private.document_require_role(who uuid, doc uuid, needed text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  r text;
begin
  if (select auth.uid()) is null or who is null then
    return;
  end if;
  r := private.document_role_of(who, doc);
  if r is null then
    return;
  end if;
  if (needed = 'editor' and r <> 'editor') or (needed = 'commenter' and r = 'viewer') then
    raise exception 'read_only' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.document_require_role(uuid, uuid, text) from public, anon;
grant execute on function private.document_require_role(uuid, uuid, text) to authenticated, service_role;

-- ───────────────────────────── the checks ─────────────────────────────
-- Every column a member writes is an editor's: the text and its revision, the title, the page setup, where it's
-- filed, its template, the trash and general access. One move is anyone's: merging two clients moves every
-- document of one to the other, whoever's they are (merge_records, behind private.merging).
create or replace function private.document_writes_need_editor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Only merge_records can make private.merging true (it writes the row it reads, in this transaction).
  if new.client_id is distinct from old.client_id and private.merging('client', old.client_id, new.client_id) then
    return new;
  end if;
  perform private.document_require_role((select auth.uid()), new.id, 'editor');
  return new;
end;
$$;
revoke all on function private.document_writes_need_editor() from public, anon, authenticated;
create trigger documents_need_editor
  before update of title, content, body_text, revision, save_id, page_setup, client_id, matter_id, template_id,
    deleted_at, general_role on public.documents
  for each row execute function private.document_writes_need_editor();

-- The lease, and asking for it: editors. Checked for the person who'd hold it, so a hand-over to someone who is
-- no longer an editor is refused too, and a heartbeat stops once its holder isn't one.
create or replace function private.document_lease_needs_editor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role(new.holder_id, new.document_id, 'editor');
  return new;
end;
$$;
revoke all on function private.document_lease_needs_editor() from public, anon, authenticated;
create trigger document_locks_need_editor before insert or update on public.document_locks
  for each row execute function private.document_lease_needs_editor();

create or replace function private.document_ask_needs_editor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role(new.requester_id, new.document_id, 'editor');
  return new;
end;
$$;
revoke all on function private.document_ask_needs_editor() from public, anon, authenticated;
create trigger document_edit_requests_need_editor before insert on public.document_edit_requests
  for each row execute function private.document_ask_needs_editor();

-- Commenting, replying, editing one's comment, resolving and reacting: commenters and editors. Deleting one's
-- own comment stays anyone's. Moving a thread with the text (its anchor) is the editor's, after their save.
create or replace function private.document_comment_needs_commenter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role((select auth.uid()), new.document_id, 'commenter');
  return new;
end;
$$;
revoke all on function private.document_comment_needs_commenter() from public, anon, authenticated;
create trigger document_comments_need_commenter
  before insert or update of body, resolved_at on public.document_comments
  for each row execute function private.document_comment_needs_commenter();

create or replace function private.document_anchor_needs_editor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role((select auth.uid()), new.document_id, 'editor');
  return new;
end;
$$;
revoke all on function private.document_anchor_needs_editor() from public, anon, authenticated;
create trigger document_comments_anchor_needs_editor before update of anchor on public.document_comments
  for each row execute function private.document_anchor_needs_editor();

-- A picture in the text: editors. Make a copy copies the pictures into the copy, which is its maker's own.
create or replace function private.document_image_needs_editor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role((select auth.uid()), new.document_id, 'editor');
  return new;
end;
$$;
revoke all on function private.document_image_needs_editor() from public, anon, authenticated;
create trigger document_images_need_editor before insert on public.document_images
  for each row execute function private.document_image_needs_editor();

create or replace function private.document_reaction_needs_commenter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role((select auth.uid()),
    (select c.document_id from public.document_comments c where c.id = new.comment_id), 'commenter');
  return new;
end;
$$;
revoke all on function private.document_reaction_needs_commenter() from public, anon, authenticated;
create trigger document_comment_reactions_need_commenter before insert on public.document_comment_reactions
  for each row execute function private.document_reaction_needs_commenter();

-- Naming a version and sealing the newest (before a restore) are an editor's (version history, 5a).
create or replace function private.document_version_needs_editor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_require_role((select auth.uid()), new.document_id, 'editor');
  return new;
end;
$$;
revoke all on function private.document_version_needs_editor() from public, anon, authenticated;
create trigger document_versions_need_editor before update of name, sealed on public.document_versions
  for each row execute function private.document_version_needs_editor();

-- Moving a document: editors, as 20261222000000_documents.sql had it otherwise. Replacing it keeps its grants.
create or replace function public.document_move(doc uuid, client uuid, matter uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform private.document_require_role((select auth.uid()), doc, 'editor');
  update public.documents x set client_id = document_move.client, matter_id = document_move.matter
  where x.id = doc and x.deleted_at is null;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- ───────────────────────────── changing who has access ─────────────────────────────
-- Leases and requests of people who are no longer editors end, so an editor isn't kept waiting on them.
create or replace function private.document_drop_non_editors(doc uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Only for a document the caller can open: to anyone else, every role reads as none.
  perform private.doc_lockable(doc);
  delete from public.document_locks l
  where l.document_id = doc and private.document_role_of(l.holder_id, doc) is distinct from 'editor';
  update public.document_edit_requests r set answered_at = now()
  where r.document_id = doc and r.answered_at is null
    and private.document_role_of(r.requester_id, doc) is distinct from 'editor';
end;
$$;
revoke all on function private.document_drop_non_editors(uuid) from public, anon;
grant execute on function private.document_drop_non_editors(uuid) to authenticated, service_role;

-- Gives `person` a role on the document, or takes their share away (role null: they have the general access
-- again). Editors only. The owner's role is theirs (P0001 owner); someone who can't open the document can't be
-- given a share (P0001 cant_open): sharing never opens a wall.
create or replace function public.document_share(doc uuid, person uuid, role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  d public.documents;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  if private.document_role_of(me, doc) is distinct from 'editor' then
    raise exception 'read_only' using errcode = 'P0001';
  end if;
  if role is not null and role not in ('viewer', 'commenter', 'editor') then
    raise exception 'invalid' using errcode = '22023';
  end if;
  select * into d from public.documents x where x.id = doc;
  if person is not distinct from d.owner_id then
    raise exception 'owner' using errcode = 'P0001';
  end if;
  if person is null or not private.document_visible_to(person, doc) then
    raise exception 'cant_open' using errcode = 'P0001';
  end if;
  if role is null then
    delete from public.document_shares s where s.document_id = doc and s.user_id = person;
  else
    insert into public.document_shares as s (document_id, workspace_id, user_id, role, added_by)
    values (doc, d.workspace_id, person, role, me)
    on conflict (document_id, user_id) do update
      set role = excluded.role, added_by = excluded.added_by, added_at = now()
      where s.role is distinct from excluded.role;
  end if;
  perform private.document_drop_non_editors(doc);
end;
$$;

-- What everyone without a share may do: Viewer, Commenter or Editor. Editors only.
create or replace function public.document_general_access(doc uuid, role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  if private.document_role_of((select auth.uid()), doc) is distinct from 'editor' then
    raise exception 'read_only' using errcode = 'P0001';
  end if;
  if role is null or role not in ('viewer', 'commenter', 'editor') then
    raise exception 'invalid' using errcode = '22023';
  end if;
  update public.documents x set general_role = document_general_access.role
  where x.id = doc and x.general_role is distinct from document_general_access.role;
  perform private.document_drop_non_editors(doc);
end;
$$;

revoke all on function public.document_share(uuid, uuid, text) from public, anon;
revoke all on function public.document_general_access(uuid, text) from public, anon;
-- Anonymous callers reach them too, as main's public functions do (20261207500000_refuse_inside_record_work), and
-- are refused inside: private.doc_lockable answers not_found to anyone not signed in.
grant execute on function public.document_share(uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.document_general_access(uuid, text) to anon, authenticated, service_role;
