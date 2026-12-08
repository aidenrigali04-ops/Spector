-- M4 Docs (Google Docs): documents, what each person has of them (stars, last opened), page setup and
-- Spector's starter templates. One migration for what was built as three and applied nowhere shared.
--
-- What the database keeps true about documents, whatever a request says:
--
-- 1. Walls. A document is filed under a client, and optionally on one of that client's matters, and it
--    sits behind their walls as activities and tasks do (private.can_see_linked). So do the reader's own
--    stars and last-opened times, the index and the template counts. A member can't file on a matter or
--    under a client they can't read: it fails exactly as a missing one does (23503).
-- 2. A document filed on a matter is that matter's client's. A matter never changes client
--    (private.check_matter_client), so its documents never have to follow one.
-- 3. Nothing new is filed under a deleted client or on a deleted matter, and another firm's matter is
--    refused by name. What's already filed there stays readable and can be moved away.
-- 4. A member can't put a colleague's name, or another time, on a change or a removal: who and when are
--    the database's to say. A document's owner is one of the firm's people, and no member changes it.
-- 5. Removing is soft: a removed document keeps its row and comes back for 30 days. Removing, restoring
--    and moving are audited, and each line carries a matter and client, so the log sits behind the same
--    wall. A move writes two lines, where it was and where it went, each naming only its own place. No
--    function a member calls writes the log; the triggers do.
-- 6. A save names the revision it read: if someone saved since, nothing is written, and the refusal
--    says who, when and with which attempt, so an editor whose answer was lost can tell its own save.
-- 7. Titles sort as people read them: case and accents aside, numbers by their value.
-- 8. Page setup (paper, orientation, margins in inches, pageless) is a known shape with sane values.
-- 9. Spector's five starters ship here with their text. How often a firm used one is counted from its own
--    documents; nothing is shared between firms. A firm's own templates come with their writes, later.

-- ───────────────────────────── a title's sort key ─────────────────────────────
-- Folded, with each run of digits padded to 12 places, so "Exhibit 2" comes before "Exhibit 10".
-- Byte order ("C"), so the database and anyone checking it agree on the order.
create or replace function private.doc_title_key(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select coalesce(string_agg(
    case when r.m[1] ~ '^[0-9]' then lpad(r.m[1], greatest(length(r.m[1]), 12), '0') else r.m[1] end,
    '' order by r.n), '')
  from regexp_matches(private.fold(coalesce(t, '')), '[0-9]+|[^0-9]+', 'g') with ordinality as r (m, n)
$$;
revoke all on function private.doc_title_key(text) from public;
grant execute on function private.doc_title_key(text) to authenticated, service_role;

-- ───────────────────────────── page setup's check ─────────────────────────────
-- As Google Docs' File > Page setup: the paper (Letter, Legal or A4), its orientation, the four margins
-- in inches and whether it's pageless. A known size and orientation, each margin a number from a quarter
-- inch to four inches, at least an inch of text across and down the page, and no other fields.
create or replace function private.doc_page_setup_ok(s jsonb)
returns boolean language plpgsql immutable parallel safe set search_path = '' as $$
declare
  m jsonb;
  side text;
  w numeric;
  h numeric;
  turned numeric;
begin
  if s is null or jsonb_typeof(s) <> 'object' then
    return false;
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(s) k) is distinct from array['margins', 'orientation', 'pageless', 'size'] then
    return false;
  end if;
  if jsonb_typeof(s -> 'size') <> 'string' or jsonb_typeof(s -> 'orientation') <> 'string'
     or jsonb_typeof(s -> 'pageless') <> 'boolean' or jsonb_typeof(s -> 'margins') <> 'object' then
    return false;
  end if;

  m := s -> 'margins';
  if (select array_agg(k order by k) from jsonb_object_keys(m) k) is distinct from array['bottom', 'left', 'right', 'top'] then
    return false;
  end if;
  foreach side in array array['top', 'right', 'bottom', 'left'] loop
    if jsonb_typeof(m -> side) <> 'number' or (m ->> side)::numeric not between 0.25 and 4 then
      return false;
    end if;
  end loop;

  -- The paper in inches, as @spector/core/docs' PAPER_SIZES has it.
  case s ->> 'size'
    when 'letter' then w := 8.5; h := 11;
    when 'legal' then w := 8.5; h := 14;
    when 'a4' then w := 8.27; h := 11.69;
    else return false;
  end case;
  case s ->> 'orientation'
    when 'portrait' then null;
    when 'landscape' then turned := w; w := h; h := turned;
    else return false;
  end case;

  return w - (m ->> 'left')::numeric - (m ->> 'right')::numeric >= 1
     and h - (m ->> 'top')::numeric - (m ->> 'bottom')::numeric >= 1;
end;
$$;
revoke all on function private.doc_page_setup_ok(jsonb) from public;
grant execute on function private.doc_page_setup_ok(jsonb) to authenticated, service_role;

-- ───────────────────────────── templates ─────────────────────────────
-- Spector's starters have no firm (workspace_id is null) and every signed-in member reads them. Each has
-- a fixed id (below), which a later migration that changes one names, and no two share a name. A
-- template carries its plain text, which document_create copies in the same write.
create table public.document_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  source text not null check (source in ('firm', 'spector')),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  body_text text not null default '',
  created_at timestamptz not null default now(),
  check ((source = 'spector') = (workspace_id is null))
);
create index document_templates_workspace_idx on public.document_templates (workspace_id);
create unique index document_templates_starter_name_idx on public.document_templates (name) where workspace_id is null;

alter table public.document_templates enable row level security;
revoke all on public.document_templates from anon;
create policy document_templates_select on public.document_templates for select to authenticated
  using (workspace_id is null or (select private.is_workspace_member(workspace_id)));
revoke insert, update, delete, truncate on public.document_templates from authenticated;

-- ───────────────────────────── documents ─────────────────────────────
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid,
  title text not null default 'Untitled document' check (length(title) between 1 and 200),
  title_key text collate "C" generated always as (private.doc_title_key(title)) stored,
  -- The editor's document (ProseMirror JSON) and its plain text, which search reads.
  content jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb
    check (jsonb_typeof(content) = 'object'),
  body_text text not null default '',
  search_text text generated always as (private.fold(title) || ' ' || private.fold(body_text)) stored,
  -- Letter, portrait, 1-inch margins, on pages, until someone changes it. The firm's own default comes
  -- with the brand kit.
  page_setup jsonb not null
    default '{"size": "letter", "orientation": "portrait", "margins": {"top": 1, "right": 1, "bottom": 1, "left": 1}, "pageless": false}'::jsonb
    constraint documents_page_setup_check check (private.doc_page_setup_ok(page_setup)),
  template_id uuid references public.document_templates (id) on delete set null,
  owner_id uuid not null default auth.uid() references auth.users (id),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id),
  -- Counts saves. A save names the revision it read; if someone saved since, it is refused.
  revision integer not null default 0,
  -- The attempt that made this revision, as its save named it.
  save_id uuid,
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);
create index documents_recent_idx on public.documents (workspace_id, updated_at desc);
create index documents_title_idx on public.documents (workspace_id, title_key);
create index documents_client_idx on public.documents (client_id, workspace_id);
create index documents_matter_idx on public.documents (matter_id, workspace_id) where matter_id is not null;
create index documents_owner_idx on public.documents (owner_id);
create index documents_created_by_idx on public.documents (created_by);
create index documents_updated_by_idx on public.documents (updated_by) where updated_by is not null;
create index documents_template_idx on public.documents (template_id) where template_id is not null;
create index documents_deleted_by_idx on public.documents (deleted_by) where deleted_by is not null;

-- Title, as people see it: trimmed, never empty, at most 200 characters. Markup is just text.
create or replace function private.doc_normalize()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.title := regexp_replace(left(regexp_replace(coalesce(new.title, ''), '^\s+|\s+$', '', 'g'), 200), '\s+$', '');
  if new.title = '' then
    new.title := 'Untitled document';
  end if;
  return new;
end;
$$;
revoke all on function private.doc_normalize() from public, anon, authenticated;
create trigger documents_normalize before insert or update on public.documents
  for each row execute function private.doc_normalize();

-- Filing. A matter belongs to one client, and a document filed on it is that client's: filing on a
-- matter alone names the client, and naming another client's matter is refused. Security invoker, so
-- the matter and client are read as the member reads them.
create or replace function private.doc_check_filing()
returns trigger language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  matter_client uuid;
  matter_deleted timestamptz;
  new_matter boolean := tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id;
  new_client boolean;
begin
  -- A member files only on a matter they can read: a walled one fails as a missing one does.
  if me is not null and new.matter_id is not null and new_matter then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  if new.matter_id is not null then
    select m.client_id, m.deleted_at into matter_client, matter_deleted from public.matters m
    where m.id = new.matter_id and m.workspace_id = new.workspace_id;
    if not found then
      raise exception 'A document is filed on a matter of its own firm.' using errcode = '23503';
    end if;
    if new.client_id is null then
      new.client_id := matter_client;
    elsif new.client_id <> matter_client then
      raise exception 'A document is filed on a matter of its own client.' using errcode = '23514';
    end if;
  end if;
  -- The server (the seed, tests) may; a member files only under a client they can read (one they can't
  -- fails as a missing one does), and only where the client and matter are live.
  if me is not null then
    new_client := tg_op = 'INSERT' or new.client_id is distinct from old.client_id;
    if new_client and new.client_id is not null and not private.can_read_client(new.client_id) then
      raise exception 'client not found' using errcode = '23503';
    end if;
    if new.matter_id is not null and matter_deleted is not null and new_matter then
      raise exception 'A document isn''t filed on a deleted matter.' using errcode = '23514';
    end if;
    if new_client and exists (select 1 from public.clients c
                              where c.id = new.client_id and c.workspace_id = new.workspace_id and c.deleted_at is not null) then
      raise exception 'A document isn''t filed under a deleted client.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.doc_check_filing() from public, anon, authenticated;
create trigger documents_check_filing before insert or update of client_id, matter_id on public.documents
  for each row execute function private.doc_check_filing();

-- Who last changed it and when. A member's new document is theirs, now, unsaved and not removed. Removing
-- and restoring are not edits: the document keeps its place in the recents.
create or replace function private.doc_touch()
returns trigger language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  -- What saying who and when, removing and the generated columns change: not an edit by themselves.
  quiet constant text[] := '{updated_at,updated_by,search_text,title_key,deleted_at,deleted_by}';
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
revoke all on function private.doc_touch() from public, anon, authenticated;
create trigger documents_touch before insert or update on public.documents
  for each row execute function private.doc_touch();

-- Its firm and author never change, and who removed it and when are the database's to say, as for
-- clients and matters.
create trigger documents_keep_attribution before update on public.documents
  for each row execute function private.keep_attribution();
create trigger documents_stamp_deletion before update of deleted_at, deleted_by on public.documents
  for each row execute function private.stamp_deletion();
-- Its owner is one of the firm's people, as a matter's lead is (20261210000000): "zz_" so it runs after every
-- other BEFORE trigger, and it fails as the foreign key it stands beside would.
create trigger zz_documents_owner_id_fkey before insert or update of owner_id, workspace_id on public.documents
  for each row execute function private.require_firm_member('owner_id', 'documents_owner_id_fkey');

-- A removed document comes back for 30 days (clients and matters keep 90). The server (no signed-in user)
-- may restore any.
create or replace function private.doc_check_restore()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null and new.deleted_at is null
     and auth.uid() is not null and old.deleted_at < now() - interval '30 days' then
    raise exception 'expired' using errcode = 'P0001', hint = 'A removed document can be restored for 30 days.';
  end if;
  return new;
end;
$$;
revoke all on function private.doc_check_restore() from public, anon, authenticated;
create trigger documents_check_restore before update of deleted_at on public.documents
  for each row execute function private.doc_check_restore();

-- The audit log: removed, restored and moved, each behind the document's wall. A move is two lines, as a
-- check's filing is: one behind where the document was, naming that place, and one behind where it went,
-- naming that one. Neither names the other place, so no line shows a reader a client or matter they can't
-- read: someone walled off from a client reads that a document left their matter, never where it went.
create or replace function private.audit_document()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was text;
  went text;
begin
  if old.deleted_at is null and new.deleted_at is not null then
    perform private.audit(new.workspace_id, 'document.deleted', format('Removed the document %s', new.title),
      'document', new.id::text, '{}'::jsonb, new.deleted_by,
      p_matter => new.matter_id, p_client => new.client_id);
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform private.audit(new.workspace_id, 'document.restored', format('Restored the document %s', new.title),
      'document', new.id::text, jsonb_build_object('deleted_at', old.deleted_at),
      p_matter => new.matter_id, p_client => new.client_id);
  end if;

  if new.client_id is distinct from old.client_id or new.matter_id is distinct from old.matter_id then
    if old.matter_id is not null then
      select m.number || ' · ' || m.name into was from public.matters m where m.id = old.matter_id;
    else
      select c.name into was from public.clients c where c.id = old.client_id;
    end if;
    if new.matter_id is not null then
      select m.number || ' · ' || m.name into went from public.matters m where m.id = new.matter_id;
    else
      select c.name into went from public.clients c where c.id = new.client_id;
    end if;
    -- Its readers knew the document by its old title.
    perform private.audit(new.workspace_id, 'document.moved', format('Moved the document %s from %s', old.title, was),
      'document', new.id::text,
      jsonb_build_object('from', jsonb_build_object('client_id', old.client_id, 'matter_id', old.matter_id)),
      new.updated_by,
      p_matter => old.matter_id, p_client => old.client_id);
    perform private.audit(new.workspace_id, 'document.moved', format('Moved the document %s to %s', new.title, went),
      'document', new.id::text,
      jsonb_build_object('to', jsonb_build_object('client_id', new.client_id, 'matter_id', new.matter_id)),
      new.updated_by,
      p_matter => new.matter_id, p_client => new.client_id);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_document() from public, anon, authenticated;
create trigger documents_audit after update of deleted_at, client_id, matter_id on public.documents
  for each row execute function private.audit_document();

alter table public.documents enable row level security;
revoke all on public.documents from anon;
create policy documents_linked_all on public.documents for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)));
-- Nobody writes a document in someone else's name.
create policy documents_insert_as_self on public.documents as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()) and owner_id = (select auth.uid()));
-- Removing is soft, so it can be audited and undone.
revoke delete, truncate on public.documents from authenticated;

-- ───────────────────────────── per-person state ─────────────────────────────
create table public.document_user_state (
  document_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  starred boolean not null default false,
  last_opened_at timestamptz,
  primary key (document_id, user_id),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index document_user_state_document_idx on public.document_user_state (document_id, workspace_id);
create index document_user_state_workspace_idx on public.document_user_state (workspace_id);
create index document_user_state_user_idx on public.document_user_state (user_id);

-- Your own rows, on documents you can read: a star on a document now behind a wall stays, unseen.
alter table public.document_user_state enable row level security;
revoke all on public.document_user_state from anon;
create policy document_user_state_own on public.document_user_state for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.documents d
                where d.id = document_user_state.document_id and d.workspace_id = document_user_state.workspace_id)
  )
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.documents d
                where d.id = document_user_state.document_id and d.workspace_id = document_user_state.workspace_id)
  );

-- ───────────────────────────── the index ─────────────────────────────
-- Removed documents are listed too, with deleted_at: readers filter. my_last_opened_at and starred are
-- the reader's own. Security invoker, so it shows only what the reader may see.
create view public.document_index with (security_invoker = on) as
select
  d.id,
  d.workspace_id,
  d.title,
  d.client_id,
  c.name as client_name,
  d.matter_id,
  m.number as matter_number,
  m.name as matter_title,
  d.owner_id,
  o.display_name as owner_name,
  d.updated_at,
  u.display_name as updated_by_name,
  s.last_opened_at as my_last_opened_at,
  coalesce(s.starred, false) as starred,
  d.deleted_at,
  x.display_name as deleted_by_name,
  d.search_text,
  d.title_key
from public.documents d
join public.clients c on c.id = d.client_id and c.workspace_id = d.workspace_id
left join public.matters m on m.id = d.matter_id and m.workspace_id = d.workspace_id
left join public.profiles o on o.id = d.owner_id
left join public.profiles u on u.id = d.updated_by
left join public.profiles x on x.id = d.deleted_by
left join public.document_user_state s on s.document_id = d.id and s.user_id = (select auth.uid());
revoke all on public.document_index from anon;
grant select on public.document_index to authenticated, service_role;

-- How many of the firm's documents were started from each template, the trash's included: "most used" is
-- the firm's own. Security invoker, so a member counts only the documents they can read.
create view public.document_template_uses with (security_invoker = on) as
select d.workspace_id, d.template_id, count(*)::integer as uses
from public.documents d
where d.template_id is not null
group by d.workspace_id, d.template_id;
revoke all on public.document_template_uses from anon;
grant select on public.document_template_uses to authenticated, service_role;

-- ───────────────────────────── functions ─────────────────────────────
-- Each is security invoker: the walls decide what it reaches, and a document a member can't read answers
-- exactly as a missing one does (not_found). As main's public functions are, each may be called by anyone
-- and refuses inside: an anonymous caller reaches no table.

-- A template's content and its text, in one write; named after the template unless a title is given.
create or replace function public.document_create(ws uuid, client uuid, matter uuid, title text, template uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  tpl public.document_templates;
  created uuid;
begin
  if template is not null then
    select * into tpl from public.document_templates t
    where t.id = template and (t.workspace_id is null or t.workspace_id = ws);
    if not found then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, template_id)
  values (ws, client, matter, coalesce(title, tpl.name),
    coalesce(tpl.content, '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb), coalesce(tpl.body_text, ''), template)
  returning id into created;
  return created;
end;
$$;

-- Saves only what the person read. A refusal says who saved the newer revision, when, and with which
-- attempt: an editor that never heard back from its own save sees its own attempt there, and carries on.
create or replace function public.document_save(doc uuid, expected_revision integer, content jsonb, body_text text, attempt uuid default null)
returns integer language plpgsql set search_path = '' as $$
declare
  saved integer;
  d public.documents;
begin
  update public.documents x
  set content = document_save.content, body_text = document_save.body_text, revision = x.revision + 1,
      save_id = document_save.attempt
  where x.id = doc and x.revision = expected_revision and x.deleted_at is null
  returning x.revision into saved;
  if found then
    return saved;
  end if;
  select * into d from public.documents x where x.id = doc;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  elsif d.deleted_at is not null then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  raise exception 'stale' using errcode = 'P0001', detail = jsonb_build_object(
    'revision', d.revision,
    'updated_by_name', (select p.display_name from public.profiles p where p.id = d.updated_by),
    'updated_at', d.updated_at,
    'save_id', d.save_id)::text;
end;
$$;

create or replace function public.document_rename(doc uuid, title text)
returns text language plpgsql set search_path = '' as $$
declare
  stored text;
begin
  update public.documents x set title = document_rename.title
  where x.id = doc and x.deleted_at is null returning x.title into stored;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return stored;
end;
$$;

-- Filing on a matter files it on the matter's client; a client alone unfiles the matter.
create or replace function public.document_move(doc uuid, client uuid, matter uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update public.documents x set client_id = document_move.client, matter_id = document_move.matter
  where x.id = doc and x.deleted_at is null;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Make a copy keeps the text and the page setup.
create or replace function public.document_copy(doc uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  copied uuid;
begin
  insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, page_setup)
  select x.workspace_id, x.client_id, x.matter_id, 'Copy of ' || x.title, x.content, x.body_text, x.page_setup
  from public.documents x where x.id = doc and x.deleted_at is null
  returning id into copied;
  if copied is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return copied;
end;
$$;

create or replace function public.document_remove(doc uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update public.documents x set deleted_at = now() where x.id = doc and x.deleted_at is null;
  if not found and not exists (select 1 from public.documents x where x.id = doc) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.document_restore(doc uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update public.documents x set deleted_at = null where x.id = doc and x.deleted_at is not null;
  if not found and not exists (select 1 from public.documents x where x.id = doc) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.document_opened(doc uuid)
returns void language plpgsql set search_path = '' as $$
begin
  insert into public.document_user_state (document_id, workspace_id, user_id, last_opened_at)
  select x.id, x.workspace_id, auth.uid(), now() from public.documents x where x.id = doc
  on conflict (document_id, user_id) do update set last_opened_at = excluded.last_opened_at;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.document_star(doc uuid, "on" boolean)
returns void language plpgsql set search_path = '' as $$
begin
  insert into public.document_user_state (document_id, workspace_id, user_id, starred)
  select x.id, x.workspace_id, auth.uid(), "on" from public.documents x where x.id = doc
  on conflict (document_id, user_id) do update set starred = excluded.starred;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Page setup is an edit like renaming: whoever may edit the document may, and the document says who
-- changed it last and when. It isn't a save of the text, so it leaves the revision alone: a text save
-- that read the document before still lands. Returns the setup as stored.
create or replace function public.document_page_setup(doc uuid, setup jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  stored jsonb;
begin
  update public.documents x set page_setup = document_page_setup.setup
  where x.id = doc and x.deleted_at is null
  returning x.page_setup into stored;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return stored;
end;
$$;

revoke all on function public.document_create(uuid, uuid, uuid, text, uuid) from public, anon;
revoke all on function public.document_save(uuid, integer, jsonb, text, uuid) from public, anon;
revoke all on function public.document_rename(uuid, text) from public, anon;
revoke all on function public.document_move(uuid, uuid, uuid) from public, anon;
revoke all on function public.document_copy(uuid) from public, anon;
revoke all on function public.document_remove(uuid) from public, anon;
revoke all on function public.document_restore(uuid) from public, anon;
revoke all on function public.document_opened(uuid) from public, anon;
revoke all on function public.document_star(uuid, boolean) from public, anon;
revoke all on function public.document_page_setup(uuid, jsonb) from public, anon;
grant execute on function public.document_create(uuid, uuid, uuid, text, uuid) to anon, authenticated, service_role;
grant execute on function public.document_save(uuid, integer, jsonb, text, uuid) to anon, authenticated, service_role;
grant execute on function public.document_rename(uuid, text) to anon, authenticated, service_role;
grant execute on function public.document_move(uuid, uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.document_copy(uuid) to anon, authenticated, service_role;
grant execute on function public.document_remove(uuid) to anon, authenticated, service_role;
grant execute on function public.document_restore(uuid) to anon, authenticated, service_role;
grant execute on function public.document_opened(uuid) to anon, authenticated, service_role;
grant execute on function public.document_star(uuid, boolean) to anon, authenticated, service_role;
grant execute on function public.document_page_setup(uuid, jsonb) to anon, authenticated, service_role;

-- ───────────────────────────── the starters ─────────────────────────────
-- Spector's five, with their ids and text. The ids and content are Docs' STARTER_TEMPLATES
-- (packages/db/seed/docs.ts) and body_text is bodyText of it (packages/core/src/docs/text.ts: one line per
-- block), which search reads and documents copy. Change them together; a later change names a starter by id.
insert into public.document_templates (id, name, source, content, body_text) values
('d0c57a27-0000-4000-8000-000000000001', 'Mutual NDA', 'spector',
$doc${"type":"doc","content":[
{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Mutual NDA"}]},
{"type":"paragraph","content":[{"type":"text","text":"This Mutual Non-Disclosure Agreement (the \"Agreement\") is entered into as of [Date] between [Client name] and [Other party] (each a \"Party\"), in connection with a possible commercial relationship between them concerning [Matter]."}]},
{"type":"paragraph","content":[{"type":"text","text":"Each Party expects to share confidential information with the other so that both can evaluate that relationship. Each wishes to protect what it shares, and the Parties agree as follows."}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Definitions"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"\"Confidential Information\" means all non-public information that one Party (the \"Discloser\") gives the other (the \"Recipient\"), in any form, that is marked confidential or that a reasonable person would understand to be confidential from its nature and the circumstances of disclosure, including business plans, pricing, customer lists, source code, designs and financial statements."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Confidential Information does not include information that the Recipient can show is or becomes public through no act or omission of the Recipient, was lawfully known to the Recipient before disclosure, is lawfully received from a third party free of any duty of confidentiality, or is developed independently without use of the Discloser's information."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"\"Representatives\" means a Party's officers, employees, attorneys, accountants and professional advisers who need to know Confidential Information for the Purpose and who are bound by duties of confidentiality at least as protective as those in this Agreement."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"\"Purpose\" means the Parties' evaluation and negotiation of a possible transaction relating to [Matter], and no other use."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Obligations of the Recipient"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will use the Discloser's Confidential Information only for the Purpose and will not disclose it to anyone other than its Representatives, each of whom it will direct to comply with this Agreement and for whose breach it remains responsible."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will protect Confidential Information with at least the care it uses for its own information of similar importance, and in no event less than reasonable care."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will tell the Discloser promptly in writing on learning of any unauthorized use or disclosure, and will cooperate to regain possession of the information and to prevent further misuse."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If the law or a court order requires the Recipient to disclose Confidential Information, it will give the Discloser prompt notice, where the law allows, so that the Discloser may seek a protective order, and will disclose only the portion that it is legally required to disclose."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Recipient will not reverse engineer any software, sample or prototype it receives, and will make copies of Confidential Information only as the Purpose requires, each copy keeping the Discloser's proprietary legends."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Term and return of information"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Agreement applies to Confidential Information disclosed during [Term] from the date above. Each Party's obligations continue for three years after the last disclosure, and for any trade secret for as long as it remains a trade secret under applicable law."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Either Party may end further disclosures on thirty days' written notice to the other. Ending disclosures does not end the Recipient's duties for information already received."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Within [Number of] days after the Discloser asks in writing, the Recipient will return or destroy the Discloser's Confidential Information and confirm that it has done so in writing, except that it may keep copies that the law requires it to keep and copies held in routine electronic backups, which stay subject to this Agreement."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"All Confidential Information remains the property of the Discloser. Nothing in this Agreement grants the Recipient any license or other right in it, and the Discloser makes no warranty about its accuracy or completeness."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"General terms"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules, and the state and federal courts located in New York County have exclusive jurisdiction over any dispute arising from it."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each Party agrees that a breach of this Agreement may cause the Discloser irreparable harm for which money damages would be an inadequate remedy, and that the Discloser may seek an injunction without posting a bond, in addition to any other remedy."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Neither Party is obliged to disclose any particular information or to enter into any transaction with the other, and each may end its discussions at any time."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Agreement is the Parties' entire agreement about its subject and replaces earlier discussions on it. It may be changed only in a writing signed by both Parties, and may be signed in counterparts, including by electronic signature."}]}]}]},
{"type":"paragraph","content":[{"type":"text","text":"Signed by the Parties' authorized representatives as of the date above."}]},
{"type":"paragraph","content":[{"type":"text","text":"[Client name]: Signature ____________________  Name ____________________  Title ____________________"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Other party]: Signature ____________________  Name ____________________  Title ____________________"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Attorney name]","marks":[{"type":"bold"}]}]},
{"type":"paragraph","content":[{"type":"text","text":"[Firm name]"}]},
{"type":"paragraph","content":[{"type":"text","text":"[attorney email]"}]},
{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}
]}$doc$::jsonb,
$text$Mutual NDA
This Mutual Non-Disclosure Agreement (the "Agreement") is entered into as of [Date] between [Client name] and [Other party] (each a "Party"), in connection with a possible commercial relationship between them concerning [Matter].
Each Party expects to share confidential information with the other so that both can evaluate that relationship. Each wishes to protect what it shares, and the Parties agree as follows.
Definitions
"Confidential Information" means all non-public information that one Party (the "Discloser") gives the other (the "Recipient"), in any form, that is marked confidential or that a reasonable person would understand to be confidential from its nature and the circumstances of disclosure, including business plans, pricing, customer lists, source code, designs and financial statements.
Confidential Information does not include information that the Recipient can show is or becomes public through no act or omission of the Recipient, was lawfully known to the Recipient before disclosure, is lawfully received from a third party free of any duty of confidentiality, or is developed independently without use of the Discloser's information.
"Representatives" means a Party's officers, employees, attorneys, accountants and professional advisers who need to know Confidential Information for the Purpose and who are bound by duties of confidentiality at least as protective as those in this Agreement.
"Purpose" means the Parties' evaluation and negotiation of a possible transaction relating to [Matter], and no other use.
Obligations of the Recipient
The Recipient will use the Discloser's Confidential Information only for the Purpose and will not disclose it to anyone other than its Representatives, each of whom it will direct to comply with this Agreement and for whose breach it remains responsible.
The Recipient will protect Confidential Information with at least the care it uses for its own information of similar importance, and in no event less than reasonable care.
The Recipient will tell the Discloser promptly in writing on learning of any unauthorized use or disclosure, and will cooperate to regain possession of the information and to prevent further misuse.
If the law or a court order requires the Recipient to disclose Confidential Information, it will give the Discloser prompt notice, where the law allows, so that the Discloser may seek a protective order, and will disclose only the portion that it is legally required to disclose.
The Recipient will not reverse engineer any software, sample or prototype it receives, and will make copies of Confidential Information only as the Purpose requires, each copy keeping the Discloser's proprietary legends.
Term and return of information
This Agreement applies to Confidential Information disclosed during [Term] from the date above. Each Party's obligations continue for three years after the last disclosure, and for any trade secret for as long as it remains a trade secret under applicable law.
Either Party may end further disclosures on thirty days' written notice to the other. Ending disclosures does not end the Recipient's duties for information already received.
Within [Number of] days after the Discloser asks in writing, the Recipient will return or destroy the Discloser's Confidential Information and confirm that it has done so in writing, except that it may keep copies that the law requires it to keep and copies held in routine electronic backups, which stay subject to this Agreement.
All Confidential Information remains the property of the Discloser. Nothing in this Agreement grants the Recipient any license or other right in it, and the Discloser makes no warranty about its accuracy or completeness.
General terms
This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws rules, and the state and federal courts located in New York County have exclusive jurisdiction over any dispute arising from it.
Each Party agrees that a breach of this Agreement may cause the Discloser irreparable harm for which money damages would be an inadequate remedy, and that the Discloser may seek an injunction without posting a bond, in addition to any other remedy.
Neither Party is obliged to disclose any particular information or to enter into any transaction with the other, and each may end its discussions at any time.
This Agreement is the Parties' entire agreement about its subject and replaces earlier discussions on it. It may be changed only in a writing signed by both Parties, and may be signed in counterparts, including by electronic signature.
Signed by the Parties' authorized representatives as of the date above.
[Client name]: Signature ____________________  Name ____________________  Title ____________________
[Other party]: Signature ____________________  Name ____________________  Title ____________________
[Attorney name]
[Firm name]
[attorney email]
(212) 555-0100$text$),
('d0c57a27-0000-4000-8000-000000000002', 'Engagement letter', 'spector',
$doc${"type":"doc","content":[
{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Engagement letter"}]},
{"type":"paragraph","content":[{"type":"text","text":"Dear [Client name]:"}]},
{"type":"paragraph","content":[{"type":"text","text":"Thank you for choosing [Firm name]. This letter confirms the terms on which we will represent you in [Matter]. Please read it carefully, sign where indicated and return it to us. Our work begins when we have your signed copy and the retainer described below."}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Scope of the engagement"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We will represent you in [Matter] (the \"Matter\"). Our engagement is limited to the Matter. It does not include appeals, tax advice, or any other matter unless we agree to it in writing."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"[Attorney name] will be primarily responsible for your Matter. Other lawyers and paralegals of the firm may assist when that serves you well and keeps fees reasonable."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We will keep you reasonably informed, answer your questions promptly and consult you on significant decisions. The decision whether to settle, and on what terms, is always yours."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We cannot guarantee any outcome. Anything we say about the likely result is our professional opinion only and is not a promise."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You agree to give us complete and accurate information, to respond promptly to our requests, and to tell us right away of any change in your address, contact details or the facts."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Fees, retainer and billing"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Our fees are based on the time we spend, at the hourly rates in effect when the work is done. [Attorney name]'s rate is $525 an hour, associates' rates are $375 and paralegals' are $185, and time is recorded in tenths of an hour."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We ask for an advance retainer of [Amount]. We hold it in our attorney trust account and apply it to our invoices, and we will ask you to replenish it when it falls below one third of its original amount."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Expenses such as court filing fees, transcripts, couriers and experts are billed at our cost. We will ask for your approval before incurring any single expense above $1,000."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We invoice monthly, itemized by date, timekeeper and task, and invoices are payable within thirty days. Please raise any question about an invoice within thirty days of receiving it so that we can resolve it promptly."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If we disagree about a fee, you may have the right to arbitration under Part 137 of the Rules of the Chief Administrator of the Courts of the State of New York. We will give you the details on request."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Ending the engagement and your file"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"You may end our engagement at any time by written notice. You remain responsible for fees and expenses incurred up to that date."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We may withdraw as the Rules of Professional Conduct allow, for example if our invoices go unpaid or you insist on a course we consider improper. We would give you reasonable notice and take steps to protect your interests."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Unless we agree otherwise, our engagement ends when we have completed the work described above and sent our final invoice."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"We keep your file for seven years after the Matter closes and may then destroy it without further notice, unless you ask us for it first."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Email is convenient but not perfectly secure. Please tell us if you would like us to use another method for sensitive documents."}]}]}]},
{"type":"paragraph","content":[{"type":"text","text":"If these terms are acceptable, please sign below and return a copy to us with the retainer."}]},
{"type":"paragraph","content":[{"type":"text","text":"Agreed and accepted: [Client name]"}]},
{"type":"paragraph","content":[{"type":"text","text":"By ____________________  Date ____________________"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Attorney name]","marks":[{"type":"bold"}]}]},
{"type":"paragraph","content":[{"type":"text","text":"[Firm name]"}]},
{"type":"paragraph","content":[{"type":"text","text":"[attorney email]"}]},
{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}
]}$doc$::jsonb,
$text$Engagement letter
Dear [Client name]:
Thank you for choosing [Firm name]. This letter confirms the terms on which we will represent you in [Matter]. Please read it carefully, sign where indicated and return it to us. Our work begins when we have your signed copy and the retainer described below.
Scope of the engagement
We will represent you in [Matter] (the "Matter"). Our engagement is limited to the Matter. It does not include appeals, tax advice, or any other matter unless we agree to it in writing.
[Attorney name] will be primarily responsible for your Matter. Other lawyers and paralegals of the firm may assist when that serves you well and keeps fees reasonable.
We will keep you reasonably informed, answer your questions promptly and consult you on significant decisions. The decision whether to settle, and on what terms, is always yours.
We cannot guarantee any outcome. Anything we say about the likely result is our professional opinion only and is not a promise.
You agree to give us complete and accurate information, to respond promptly to our requests, and to tell us right away of any change in your address, contact details or the facts.
Fees, retainer and billing
Our fees are based on the time we spend, at the hourly rates in effect when the work is done. [Attorney name]'s rate is $525 an hour, associates' rates are $375 and paralegals' are $185, and time is recorded in tenths of an hour.
We ask for an advance retainer of [Amount]. We hold it in our attorney trust account and apply it to our invoices, and we will ask you to replenish it when it falls below one third of its original amount.
Expenses such as court filing fees, transcripts, couriers and experts are billed at our cost. We will ask for your approval before incurring any single expense above $1,000.
We invoice monthly, itemized by date, timekeeper and task, and invoices are payable within thirty days. Please raise any question about an invoice within thirty days of receiving it so that we can resolve it promptly.
If we disagree about a fee, you may have the right to arbitration under Part 137 of the Rules of the Chief Administrator of the Courts of the State of New York. We will give you the details on request.
Ending the engagement and your file
You may end our engagement at any time by written notice. You remain responsible for fees and expenses incurred up to that date.
We may withdraw as the Rules of Professional Conduct allow, for example if our invoices go unpaid or you insist on a course we consider improper. We would give you reasonable notice and take steps to protect your interests.
Unless we agree otherwise, our engagement ends when we have completed the work described above and sent our final invoice.
We keep your file for seven years after the Matter closes and may then destroy it without further notice, unless you ask us for it first.
Email is convenient but not perfectly secure. Please tell us if you would like us to use another method for sensitive documents.
If these terms are acceptable, please sign below and return a copy to us with the retainer.
Agreed and accepted: [Client name]
By ____________________  Date ____________________
[Attorney name]
[Firm name]
[attorney email]
(212) 555-0100$text$),
('d0c57a27-0000-4000-8000-000000000003', 'Demand letter', 'spector',
$doc${"type":"doc","content":[
{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Demand letter"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Date]"}]},
{"type":"paragraph","content":[{"type":"text","text":"VIA EMAIL AND OVERNIGHT COURIER"}]},
{"type":"paragraph","content":[{"type":"text","text":"Re: [Client name] and [Other party]: [Matter]"}]},
{"type":"paragraph","content":[{"type":"text","text":"Dear Sir or Madam:"}]},
{"type":"paragraph","content":[{"type":"text","text":"This firm represents [Client name] in the matter above. We write to demand that [Other party] pay the amount described below, and cure the breaches we describe, within [Number of] days of the date of this letter."}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"The facts"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"[Client name] agreed in writing to provide goods and services to [Other party] on the terms of the parties' agreement, and [Client name] has performed every material obligation it undertook."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"[Other party] accepted delivery and the benefit of that performance, and did not object to the quality or timing of any of it before the invoices became overdue."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Despite repeated written and oral requests, including emails from [Client name]'s accounting staff, [Other party] has not paid the outstanding invoices, which total [Amount] before interest and costs."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"On two occasions [Other party]'s representatives acknowledged the debt and promised payment. No payment followed."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Interest on the overdue amount runs under the agreement and under CPLR 5004 at the statutory rate of nine percent a year."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Our client's claims"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"[Other party]'s failure to pay is a breach of contract. [Client name] is entitled to the unpaid balance, interest and, where the agreement provides for it, the reasonable attorneys' fees and costs it incurs to collect."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"In the alternative, [Other party] has been unjustly enriched by keeping the benefit of [Client name]'s performance without paying for it, and in equity and good conscience it should not be allowed to do so."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"[Other party]'s conduct may support further claims, and [Client name] reserves all of them."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This letter is not a complete statement of the facts or of [Client name]'s claims, and nothing in it waives any right or remedy, all of which are reserved."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"What [Client name] requires"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Within [Number of] days of the date of this letter, pay [Amount] by wire transfer. We will send wire instructions on request, which you should confirm by telephone before sending funds."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Preserve all documents, emails, text messages and other records about the agreement, [Client name]'s performance and the invoices, including those on personal devices and accounts. Destroying them after you receive this letter may lead to sanctions."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Direct all communications about this matter to the undersigned, and do not contact [Client name] or its staff directly."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"If we do not receive payment in full, we are authorized to begin an action without further notice and to seek all available relief."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"[Client name] would prefer to resolve this without litigation. If you or your counsel would like to talk, please call us at (212) 555-0100."}]}]}]},
{"type":"paragraph","content":[{"type":"text","text":"Very truly yours,"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Attorney name]","marks":[{"type":"bold"}]}]},
{"type":"paragraph","content":[{"type":"text","text":"[Firm name]"}]},
{"type":"paragraph","content":[{"type":"text","text":"[attorney email]"}]},
{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}
]}$doc$::jsonb,
$text$Demand letter
[Date]
VIA EMAIL AND OVERNIGHT COURIER
Re: [Client name] and [Other party]: [Matter]
Dear Sir or Madam:
This firm represents [Client name] in the matter above. We write to demand that [Other party] pay the amount described below, and cure the breaches we describe, within [Number of] days of the date of this letter.
The facts
[Client name] agreed in writing to provide goods and services to [Other party] on the terms of the parties' agreement, and [Client name] has performed every material obligation it undertook.
[Other party] accepted delivery and the benefit of that performance, and did not object to the quality or timing of any of it before the invoices became overdue.
Despite repeated written and oral requests, including emails from [Client name]'s accounting staff, [Other party] has not paid the outstanding invoices, which total [Amount] before interest and costs.
On two occasions [Other party]'s representatives acknowledged the debt and promised payment. No payment followed.
Interest on the overdue amount runs under the agreement and under CPLR 5004 at the statutory rate of nine percent a year.
Our client's claims
[Other party]'s failure to pay is a breach of contract. [Client name] is entitled to the unpaid balance, interest and, where the agreement provides for it, the reasonable attorneys' fees and costs it incurs to collect.
In the alternative, [Other party] has been unjustly enriched by keeping the benefit of [Client name]'s performance without paying for it, and in equity and good conscience it should not be allowed to do so.
[Other party]'s conduct may support further claims, and [Client name] reserves all of them.
This letter is not a complete statement of the facts or of [Client name]'s claims, and nothing in it waives any right or remedy, all of which are reserved.
What [Client name] requires
Within [Number of] days of the date of this letter, pay [Amount] by wire transfer. We will send wire instructions on request, which you should confirm by telephone before sending funds.
Preserve all documents, emails, text messages and other records about the agreement, [Client name]'s performance and the invoices, including those on personal devices and accounts. Destroying them after you receive this letter may lead to sanctions.
Direct all communications about this matter to the undersigned, and do not contact [Client name] or its staff directly.
If we do not receive payment in full, we are authorized to begin an action without further notice and to seek all available relief.
[Client name] would prefer to resolve this without litigation. If you or your counsel would like to talk, please call us at (212) 555-0100.
Very truly yours,
[Attorney name]
[Firm name]
[attorney email]
(212) 555-0100$text$),
('d0c57a27-0000-4000-8000-000000000004', 'Motion to dismiss', 'spector',
$doc${"type":"doc","content":[
{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Motion to dismiss"}]},
{"type":"paragraph","content":[{"type":"text","text":"SUPREME COURT OF THE STATE OF NEW YORK, COUNTY OF NEW YORK"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Matter]: Memorandum of law in support of the motion to dismiss the complaint"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Client name], by its attorneys [Firm name], moves under CPLR 3211(a)(1) and (a)(7) for an order dismissing the complaint of [Other party] for failure to state a cause of action, and for such other relief as the court finds just."}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Preliminary statement"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The complaint pleads conclusions, not facts. On this motion the court accepts the facts alleged as true and gives the plaintiff every favorable inference, but allegations that are bare legal conclusions, or that documentary evidence flatly contradicts, are not entitled to that consideration. Leon v. Martinez, 84 N.Y.2d 83, 87-88 (1994)."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The first cause of action, for breach of contract, does not identify a single provision of the agreement that [Client name] is said to have breached."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The remaining causes of action restate the contract claim in other words and are barred because a written agreement governs the subject."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Background"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The facts below come from the complaint and the agreement attached to it, and are assumed true for this motion only."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The agreement contains an integration clause, a limit on each party's liability and a requirement that a party claiming breach give written notice and thirty days to cure."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The complaint alleges no written notice and no opportunity to cure, and it alleges no loss that the agreement does not exclude."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Argument"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point I. The contract claim fails. A claim for breach of contract requires an agreement, the plaintiff's own performance, the defendant's breach and resulting damages, and the complaint pleads the last three only in conclusory terms."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point II. The tort claims are duplicative. A tort claim that merely restates a claim for breach of contract, without a duty independent of the contract, is not viable."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point III. The documentary evidence conclusively refutes the claims. The agreement's notice-and-cure clause is a condition of suit that the plaintiff did not satisfy, and CPLR 3211(a)(1) requires dismissal."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Point IV. The unjust enrichment claim is barred, because a valid written contract governs the subject matter of the dispute and the plaintiff may not recover in quasi-contract for it."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Conclusion"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"For these reasons [Client name] respectfully requests that the court dismiss the complaint in its entirety, with prejudice, and grant such other relief as is just."}]}]}]},
{"type":"paragraph","content":[{"type":"text","text":"Dated: New York, New York, [Date]"}]},
{"type":"paragraph","content":[{"type":"text","text":"Respectfully submitted,"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Attorney name]","marks":[{"type":"bold"}]}]},
{"type":"paragraph","content":[{"type":"text","text":"[Firm name]"}]},
{"type":"paragraph","content":[{"type":"text","text":"[attorney email]"}]},
{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}
]}$doc$::jsonb,
$text$Motion to dismiss
SUPREME COURT OF THE STATE OF NEW YORK, COUNTY OF NEW YORK
[Matter]: Memorandum of law in support of the motion to dismiss the complaint
[Client name], by its attorneys [Firm name], moves under CPLR 3211(a)(1) and (a)(7) for an order dismissing the complaint of [Other party] for failure to state a cause of action, and for such other relief as the court finds just.
Preliminary statement
The complaint pleads conclusions, not facts. On this motion the court accepts the facts alleged as true and gives the plaintiff every favorable inference, but allegations that are bare legal conclusions, or that documentary evidence flatly contradicts, are not entitled to that consideration. Leon v. Martinez, 84 N.Y.2d 83, 87-88 (1994).
The first cause of action, for breach of contract, does not identify a single provision of the agreement that [Client name] is said to have breached.
The remaining causes of action restate the contract claim in other words and are barred because a written agreement governs the subject.
Background
The facts below come from the complaint and the agreement attached to it, and are assumed true for this motion only.
The agreement contains an integration clause, a limit on each party's liability and a requirement that a party claiming breach give written notice and thirty days to cure.
The complaint alleges no written notice and no opportunity to cure, and it alleges no loss that the agreement does not exclude.
Argument
Point I. The contract claim fails. A claim for breach of contract requires an agreement, the plaintiff's own performance, the defendant's breach and resulting damages, and the complaint pleads the last three only in conclusory terms.
Point II. The tort claims are duplicative. A tort claim that merely restates a claim for breach of contract, without a duty independent of the contract, is not viable.
Point III. The documentary evidence conclusively refutes the claims. The agreement's notice-and-cure clause is a condition of suit that the plaintiff did not satisfy, and CPLR 3211(a)(1) requires dismissal.
Point IV. The unjust enrichment claim is barred, because a valid written contract governs the subject matter of the dispute and the plaintiff may not recover in quasi-contract for it.
Conclusion
For these reasons [Client name] respectfully requests that the court dismiss the complaint in its entirety, with prejudice, and grant such other relief as is just.
Dated: New York, New York, [Date]
Respectfully submitted,
[Attorney name]
[Firm name]
[attorney email]
(212) 555-0100$text$),
('d0c57a27-0000-4000-8000-000000000005', 'Lease amendment', 'spector',
$doc${"type":"doc","content":[
{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Lease amendment"}]},
{"type":"paragraph","content":[{"type":"text","text":"FIRST AMENDMENT TO LEASE"}]},
{"type":"paragraph","content":[{"type":"text","text":"This First Amendment to Lease (the \"Amendment\") is made as of [Date] between [Other party] (\"Landlord\") and [Client name] (\"Tenant\"), and amends the lease between them for the premises described in [Matter] (the \"Lease\"). Capitalized terms not defined here have the meanings the Lease gives them."}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Term and rent"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The Term is extended for [Term] (the \"Extension Term\") beginning on the day after the current expiration date, on the terms of the Lease as amended by this Amendment."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Base Rent during the Extension Term is [Amount] per month, increasing by three percent on each anniversary of the first day of the Extension Term."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord grants Tenant one month of abated Base Rent at the start of the Extension Term, provided Tenant is not then in default beyond any notice and cure period."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord will keep holding Tenant's security deposit on the terms of the Lease and of Section 7-103 of the New York General Obligations Law."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tenant's share of operating expenses and real estate taxes continues as the Lease provides, except that annual increases in controllable operating expenses will not exceed five percent over the prior year."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Premises and use"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord's approval of Tenant's alterations will not be unreasonably withheld, conditioned or delayed, and an alteration is deemed approved if Landlord does not respond within fifteen business days after a complete request."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"The permitted use remains general office use and now includes ancillary storage and a pantry for Tenant's staff."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord will finish its planned work on the building lobby and elevators within ninety days, and if it does not, Tenant will receive a day-for-day credit against Base Rent."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Before marketing any adjacent space on Tenant's floor to others, Landlord will offer it to Tenant, who will have fifteen business days to accept on the terms offered."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months' written notice and payment of the unamortized cost of Landlord's allowance and commission."}]}]}]},
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"General provisions"}]},
{"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Except as this Amendment changes it, the Lease is unchanged and remains in full force. If the Lease and this Amendment conflict, this Amendment controls."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each party confirms that it has authority to sign this Amendment, and Landlord confirms that any consent its mortgagee requires has been obtained."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Each party states that it dealt with no broker about this Amendment other than one it has named to the other in writing, and will indemnify the other against any other broker's claim."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"Landlord confirms that the Lease is in effect, that rent is paid through the month in which this Amendment is signed, and that it knows of no default by Tenant."}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"This Amendment is governed by New York law and may be signed in counterparts, including by electronic signature."}]}]}]},
{"type":"paragraph","content":[{"type":"text","text":"Landlord: [Other party]  By ____________________  Date ____________________"}]},
{"type":"paragraph","content":[{"type":"text","text":"Tenant: [Client name]  By ____________________  Date ____________________"}]},
{"type":"paragraph","content":[{"type":"text","text":"[Attorney name]","marks":[{"type":"bold"}]}]},
{"type":"paragraph","content":[{"type":"text","text":"[Firm name]"}]},
{"type":"paragraph","content":[{"type":"text","text":"[attorney email]"}]},
{"type":"paragraph","content":[{"type":"text","text":"(212) 555-0100"}]}
]}$doc$::jsonb,
$text$Lease amendment
FIRST AMENDMENT TO LEASE
This First Amendment to Lease (the "Amendment") is made as of [Date] between [Other party] ("Landlord") and [Client name] ("Tenant"), and amends the lease between them for the premises described in [Matter] (the "Lease"). Capitalized terms not defined here have the meanings the Lease gives them.
Term and rent
The Term is extended for [Term] (the "Extension Term") beginning on the day after the current expiration date, on the terms of the Lease as amended by this Amendment.
Base Rent during the Extension Term is [Amount] per month, increasing by three percent on each anniversary of the first day of the Extension Term.
Landlord grants Tenant one month of abated Base Rent at the start of the Extension Term, provided Tenant is not then in default beyond any notice and cure period.
Landlord will keep holding Tenant's security deposit on the terms of the Lease and of Section 7-103 of the New York General Obligations Law.
Tenant's share of operating expenses and real estate taxes continues as the Lease provides, except that annual increases in controllable operating expenses will not exceed five percent over the prior year.
Premises and use
Landlord's approval of Tenant's alterations will not be unreasonably withheld, conditioned or delayed, and an alteration is deemed approved if Landlord does not respond within fifteen business days after a complete request.
The permitted use remains general office use and now includes ancillary storage and a pantry for Tenant's staff.
Landlord will finish its planned work on the building lobby and elevators within ninety days, and if it does not, Tenant will receive a day-for-day credit against Base Rent.
Before marketing any adjacent space on Tenant's floor to others, Landlord will offer it to Tenant, who will have fifteen business days to accept on the terms offered.
Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months' written notice and payment of the unamortized cost of Landlord's allowance and commission.
General provisions
Except as this Amendment changes it, the Lease is unchanged and remains in full force. If the Lease and this Amendment conflict, this Amendment controls.
Each party confirms that it has authority to sign this Amendment, and Landlord confirms that any consent its mortgagee requires has been obtained.
Each party states that it dealt with no broker about this Amendment other than one it has named to the other in writing, and will indemnify the other against any other broker's claim.
Landlord confirms that the Lease is in effect, that rent is paid through the month in which this Amendment is signed, and that it knows of no default by Tenant.
This Amendment is governed by New York law and may be signed in counterparts, including by electronic signature.
Landlord: [Other party]  By ____________________  Date ____________________
Tenant: [Client name]  By ____________________  Date ____________________
[Attorney name]
[Firm name]
[attorney email]
(212) 555-0100$text$);
