-- M4 Docs (Google Docs), Slice 4, Task 20 (docs/phases/m4-docs.md): comments.
--
-- What the database keeps true about a document's comments:
--
-- 1. A thread is a comment on a stretch of a document's text, with replies under it. It remembers its text by an
--    anchor (the quote, a little of the text either side, and where it was: packages/core/src/docs/comments.ts),
--    not by a mark in the document, so anyone who can read the document may comment while someone else edits.
-- 2. Comments sit behind the document's walls: whoever can read the document reads its comments and their
--    reactions. Nobody writes them directly; each function checks the firm and the walls first
--    (private.doc_lockable), and a document behind a wall answers as a missing one does (not_found, P0002). A
--    document in the trash takes no comment, reply, edit, resolve or reaction (removed, P0001).
-- 3. Only a comment's author edits or deletes it; deleting a thread's first comment deletes the thread. Anyone who
--    can read the document replies, resolves or reopens a thread, and reacts. A reply to a resolved thread reopens it.
-- 4. Only the person editing moves anchors, after a save: refused while someone else holds the document's live
--    lease (locked, P0001), as a save is.
-- 5. Following main's Postgres 17 rule, members and anonymous callers may call every function, and each refuses
--    inside: an anonymous caller finds no document (P0002).
--
-- The limits are the editor's too (packages/core/src/docs/comments.ts). Change them together.

create table public.document_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  document_id uuid not null,
  -- Null for a thread's first comment; a reply names its thread's first comment.
  thread_id uuid,
  author_id uuid not null default auth.uid() references auth.users (id),
  body text not null check (length(body) between 1 and 5000 and btrim(body) <> ''),
  -- A thread's: { quote, prefix, suffix, from, to }.
  anchor jsonb,
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id),
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, document_id),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade,
  foreign key (thread_id, document_id) references public.document_comments (id, document_id) on delete cascade,
  check ((thread_id is null) = (anchor is not null)),
  check ((resolved_at is null) = (resolved_by is null)),
  check (thread_id is null or resolved_at is null),
  check (anchor is null or (
    jsonb_typeof(anchor) = 'object'
    and jsonb_typeof(anchor -> 'quote') = 'string' and length(anchor ->> 'quote') between 1 and 10000
    and jsonb_typeof(anchor -> 'prefix') = 'string' and length(anchor ->> 'prefix') <= 32
    and jsonb_typeof(anchor -> 'suffix') = 'string' and length(anchor ->> 'suffix') <= 32
    and jsonb_typeof(anchor -> 'from') = 'number' and jsonb_typeof(anchor -> 'to') = 'number'
    and (anchor ->> 'from') ~ '^[0-9]{1,9}$' and (anchor ->> 'to') ~ '^[0-9]{1,9}$'
    and (anchor ->> 'to')::integer > (anchor ->> 'from')::integer
  ))
);
create index document_comments_document_idx on public.document_comments (document_id, workspace_id, created_at);
create index document_comments_thread_idx on public.document_comments (thread_id, document_id) where thread_id is not null;
create index document_comments_author_idx on public.document_comments (author_id);
create index document_comments_resolved_by_idx on public.document_comments (resolved_by) where resolved_by is not null;
create index document_comments_workspace_idx on public.document_comments (workspace_id);

create table public.document_comment_reactions (
  comment_id uuid not null references public.document_comments (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🎉', '👀', '✅')),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id, emoji)
);
create index document_comment_reactions_user_idx on public.document_comment_reactions (user_id);

-- Read by whoever can read the document (the documents' own policy, through the subquery); written only by the
-- functions below.
alter table public.document_comments enable row level security;
alter table public.document_comment_reactions enable row level security;
revoke all on public.document_comments, public.document_comment_reactions from anon, authenticated;
grant select on public.document_comments, public.document_comment_reactions to authenticated;
grant all on public.document_comments, public.document_comment_reactions to service_role;

create policy document_comments_select on public.document_comments for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_comments.document_id));
create policy document_comment_reactions_select on public.document_comment_reactions for select to authenticated
  using (exists (select 1 from public.document_comments c where c.id = document_comment_reactions.comment_id));

-- A new thread on `doc`, on the text `anchor` quotes. Only the anchor's own keys are kept.
create or replace function public.document_comment_add(doc uuid, anchor jsonb, body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  made uuid;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  insert into public.document_comments (workspace_id, document_id, author_id, body, anchor)
  select d.workspace_id, d.id, (select auth.uid()), body,
         jsonb_build_object('quote', anchor -> 'quote', 'prefix', anchor -> 'prefix', 'suffix', anchor -> 'suffix',
                            'from', anchor -> 'from', 'to', anchor -> 'to')
  from public.documents d where d.id = doc
  returning id into made;
  return made;
end;
$$;

-- A comment, behind its document's walls: missing (P0002) when there's no such comment or the caller can't read
-- its document; removed (P0001) when the document is in the trash.
create or replace function private.document_comment_open(comment uuid)
returns public.document_comments language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments;
begin
  select x.* into c from public.document_comments x where x.id = comment;
  if not found or (select auth.uid()) is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.doc_lockable(c.document_id) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  return c;
end;
$$;
revoke all on function private.document_comment_open(uuid) from public, anon;
grant execute on function private.document_comment_open(uuid) to anon, authenticated, service_role;

-- A reply in the thread of `comment` (a reply to a reply joins the same thread). Replying reopens a resolved
-- thread. A thread takes at most 200 replies (too_many, P0001).
create or replace function public.document_comment_reply(comment uuid, body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments := private.document_comment_open(comment);
  thread uuid := coalesce(c.thread_id, c.id);
  made uuid;
begin
  perform 1 from public.document_comments t where t.id = thread for update;
  if (select count(*) from public.document_comments r where r.thread_id = thread) >= 200 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  insert into public.document_comments (workspace_id, document_id, thread_id, author_id, body)
  values (c.workspace_id, c.document_id, thread, (select auth.uid()), body)
  returning id into made;
  update public.document_comments t set resolved_at = null, resolved_by = null
  where t.id = thread and t.resolved_at is not null;
  return made;
end;
$$;

-- Its author changes a comment's text. Anyone else: false, and nothing changes.
create or replace function public.document_comment_edit(comment uuid, body text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments := private.document_comment_open(comment);
begin
  if c.author_id is distinct from (select auth.uid()) then
    return false;
  end if;
  update public.document_comments x set body = document_comment_edit.body, edited_at = now() where x.id = c.id;
  return true;
end;
$$;

-- Its author deletes a comment; a thread's first comment takes its thread with it. Anyone else: false.
create or replace function public.document_comment_delete(comment uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments := private.document_comment_open(comment);
begin
  if c.author_id is distinct from (select auth.uid()) then
    return false;
  end if;
  delete from public.document_comments x where x.id = c.id;
  return true;
end;
$$;

-- Resolves a thread (true) or reopens it (false). A reply isn't a thread: false.
create or replace function public.document_comment_resolve(comment uuid, resolved boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments := private.document_comment_open(comment);
begin
  if c.thread_id is not null then
    return false;
  end if;
  update public.document_comments x
  set resolved_at = case when resolved then coalesce(x.resolved_at, now()) end,
      resolved_by = case when resolved then coalesce(x.resolved_by, (select auth.uid())) end
  where x.id = c.id;
  return true;
end;
$$;

-- Adds (true) or takes back (false) the caller's reaction to a comment.
create or replace function public.document_comment_react(comment uuid, emoji text, reacted boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments := private.document_comment_open(comment);
begin
  if reacted then
    insert into public.document_comment_reactions (comment_id, user_id, emoji)
    values (c.id, (select auth.uid()), emoji)
    on conflict do nothing;
  else
    delete from public.document_comment_reactions r
    where r.comment_id = c.id and r.user_id = (select auth.uid()) and r.emoji = document_comment_react.emoji;
  end if;
  return true;
end;
$$;

-- The person editing writes back where `doc`'s threads are now, after a save: [{ id, anchor }], at most 1000.
-- Refused while someone else holds the live lease. Threads of another document, and replies, are left alone.
-- How many threads moved.
create or replace function public.document_comments_reanchor(doc uuid, anchors jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  moved integer;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  if jsonb_typeof(anchors) is distinct from 'array' or jsonb_array_length(anchors) > 1000 then
    raise exception 'invalid' using errcode = '22023';
  end if;
  -- 60 seconds: LOCK_LEASE_MS in packages/core/src/docs/locks.ts.
  if exists (
    select 1 from public.document_locks l
    where l.document_id = doc and l.holder_id <> (select auth.uid()) and l.heartbeat_at > now() - interval '60 seconds'
  ) then
    raise exception 'locked' using errcode = 'P0001';
  end if;
  update public.document_comments c
  set anchor = jsonb_build_object('quote', e.value -> 'anchor' -> 'quote', 'prefix', e.value -> 'anchor' -> 'prefix',
                                  'suffix', e.value -> 'anchor' -> 'suffix', 'from', e.value -> 'anchor' -> 'from',
                                  'to', e.value -> 'anchor' -> 'to')
  from jsonb_array_elements(anchors) e
  where c.document_id = doc and c.thread_id is null and c.id::text = e.value ->> 'id';
  get diagnostics moved = row_count;
  return moved;
end;
$$;

revoke all on function public.document_comment_add(uuid, jsonb, text) from public, anon;
revoke all on function public.document_comment_reply(uuid, text) from public, anon;
revoke all on function public.document_comment_edit(uuid, text) from public, anon;
revoke all on function public.document_comment_delete(uuid) from public, anon;
revoke all on function public.document_comment_resolve(uuid, boolean) from public, anon;
revoke all on function public.document_comment_react(uuid, text, boolean) from public, anon;
revoke all on function public.document_comments_reanchor(uuid, jsonb) from public, anon;
grant execute on function public.document_comment_add(uuid, jsonb, text) to anon, authenticated, service_role;
grant execute on function public.document_comment_reply(uuid, text) to anon, authenticated, service_role;
grant execute on function public.document_comment_edit(uuid, text) to anon, authenticated, service_role;
grant execute on function public.document_comment_delete(uuid) to anon, authenticated, service_role;
grant execute on function public.document_comment_resolve(uuid, boolean) to anon, authenticated, service_role;
grant execute on function public.document_comment_react(uuid, text, boolean) to anon, authenticated, service_role;
grant execute on function public.document_comments_reanchor(uuid, jsonb) to anon, authenticated, service_role;
