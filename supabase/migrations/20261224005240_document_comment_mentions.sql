-- M4 Docs, Slice 4, Task 21 (docs/phases/m4-docs.md): @mentions in comments, and Assign to.
--
-- 1. A comment keeps whom it mentions (the server reads "@Name" from its text against the firm's members, as M1's
--    notes do). Whoever is newly mentioned, other than its author, gets a notice of kind 'comment' that opens the
--    document at the thread. Members only, and only while they want mentions (notification_preferences.mentions).
--    A notice is only as readable as its comment: someone who can't read the document reads none of its notices,
--    and a deleted comment takes its notices with it.
-- 2. A new thread can be assigned to someone it mentions, as Google Docs' "Assign to": that makes an M1 task for
--    them, on the document's matter (else its client), and M1's task trigger tells them. Resolving the thread
--    completes the task; reopening it opens the task again. The assignee hears of it once, as the task.
--    Only someone who can open the document can be assigned it (not_reader), and deleting the thread, or the
--    document for good, deletes its task if it isn't done.

-- ───────────────────────────── 1. what a comment keeps ─────────────────────────────
alter table public.document_comments
  add column mentions uuid[] not null default '{}' check (cardinality(mentions) <= 50),
  add column assignee_id uuid references auth.users (id),
  add column task_id uuid references public.tasks (id) on delete set null,
  add constraint document_comments_assigned_thread check (thread_id is null or (assignee_id is null and task_id is null));
create index document_comments_assignee_idx on public.document_comments (assignee_id) where assignee_id is not null;
create index document_comments_task_idx on public.document_comments (task_id) where task_id is not null;

-- The firm's members among `wanted`, each once, in order; none for someone outside the firm.
create or replace function private.document_comment_members(ws uuid, wanted uuid[])
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(w.id order by w.n), '{}')
  from (
    select distinct on (u.id) u.id, u.n
    from unnest(coalesce(wanted, '{}')) with ordinality as u (id, n)
    where private.is_workspace_member(ws)
      and exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = u.id)
    order by u.id, u.n
  ) w;
$$;
revoke all on function private.document_comment_members(uuid, uuid[]) from public, anon;
grant execute on function private.document_comment_members(uuid, uuid[]) to anon, authenticated, service_role;

-- ───────────────────────────── 2. the notices ─────────────────────────────
alter table public.notifications
  add column document_comment_id uuid references public.document_comments (id) on delete cascade;
create index notifications_document_comment_idx on public.notifications (document_comment_id)
  where document_comment_id is not null;

-- 'comment' joins each check that lists the kinds, whatever other kinds the modules have added by now.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname = 'notifications_kind_check'
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname,
      replace(c.def, 'ARRAY[', 'ARRAY[''comment''::text, '));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_comment_pair check ((kind = 'comment') = (document_comment_id is not null));

-- Readable while its comment is: the comment's own policy reads it through its document's, behind the walls.
drop policy notifications_own_select on public.notifications;
drop policy notifications_own_update on public.notifications;
create policy notifications_own_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id, event_id)
    and (agreement_id is null or exists (select 1 from public.agreements a where a.id = agreement_id and a.deleted_at is null))
    and (document_comment_id is null or exists (select 1 from public.document_comments c where c.id = document_comment_id)));
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id, event_id)
    and (agreement_id is null or exists (select 1 from public.agreements a where a.id = agreement_id and a.deleted_at is null))
    and (document_comment_id is null or exists (select 1 from public.document_comments c where c.id = document_comment_id)))
  with check (user_id = (select auth.uid()));

-- Whoever a comment newly mentions, other than its author and the one it's assigned to (who hears of the task).
create or replace function private.notify_document_comment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  actor uuid := auth.uid();
  who uuid;
begin
  if actor is null then
    return null;
  end if;
  select * into d from public.documents x where x.id = new.document_id;
  for who in
    select m from unnest(new.mentions) m
    except select m from unnest(case when tg_op = 'UPDATE' then old.mentions else '{}'::uuid[] end) m
  loop
    if who = actor or who is not distinct from new.assignee_id then
      continue;
    end if;
    if not exists (select 1 from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.user_id = who) then
      continue;
    end if;
    if exists (select 1 from public.notification_preferences p
               where p.workspace_id = new.workspace_id and p.user_id = who and not p.mentions) then
      continue;
    end if;
    insert into public.notifications (workspace_id, user_id, kind, object, record_id, document_comment_id, actor_id)
    values (new.workspace_id, who, 'comment',
            case when d.matter_id is not null then 'matter' else 'client' end,
            coalesce(d.matter_id, d.client_id), new.id, actor);
  end loop;
  return null;
end;
$$;
revoke all on function private.notify_document_comment() from public, anon, authenticated;

create trigger document_comments_notify
  after insert or update of mentions on public.document_comments
  for each row execute function private.notify_document_comment();

-- ───────────────────────────── 3. the functions, with mentions ─────────────────────────────
-- Each takes the mentions its text makes; the old forms (without them) are gone, and a call without them
-- mentions no one, so a page still open from before this keeps working.
drop function public.document_comment_add(uuid, jsonb, text);
drop function public.document_comment_reply(uuid, text);
drop function public.document_comment_edit(uuid, text);

-- Whether `who` can open a document: private.document_visible_to (document_locks) asked before covers existed; a live
-- cover of a team matter reads it too now, as private.can_read_matter does (matter_cover).
create or replace function private.document_visible_to(who uuid, doc uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.documents d
    join public.workspace_members wm on wm.workspace_id = d.workspace_id and wm.user_id = who
    where d.id = doc
      and (d.matter_id is null or exists (
        select 1 from public.matters x
        where x.id = d.matter_id
          and (
            x.access = 'open'
            or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = who)
            or (x.access = 'team' and wm.role in ('owner', 'admin'))
            or (x.access = 'team' and private.live_cover(x.id, who) is not null)
          )
      ))
      and (d.client_id is null or exists (
        select 1 from public.clients c
        where c.id = d.client_id
          and (
            not exists (select 1 from public.matters mm where mm.client_id = c.id)
            or exists (
              select 1 from public.matters mm
              where mm.client_id = c.id
                and (
                  mm.access = 'open'
                  or exists (select 1 from public.matter_team t where t.matter_id = mm.id and t.user_id = who)
                  or (mm.access = 'team' and wm.role in ('owner', 'admin'))
                  or (mm.access = 'team' and private.live_cover(mm.id, who) is not null)
                )
            )
          )
      ))
  );
$$;

-- A new thread on `doc`, on the text `anchor` quotes. Only the anchor's own keys are kept. `assignee`, one of the
-- members it mentions (not_mentioned, P0001, for anyone else) who can open the document (not_reader, P0001), gets a
-- task for it.
create or replace function public.document_comment_add(
  doc uuid, anchor jsonb, body text, mentions uuid[] default '{}', assignee uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  named uuid[];
  made uuid;
  task uuid;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  select * into d from public.documents x where x.id = doc;
  named := private.document_comment_members(d.workspace_id, mentions);
  if assignee is not null and not (assignee = any (named)) then
    raise exception 'not_mentioned' using errcode = 'P0001';
  end if;
  if assignee is not null and not private.document_visible_to(assignee, d.id) then
    raise exception 'not_reader' using errcode = 'P0001';
  end if;
  if assignee is not null then
    insert into public.tasks (workspace_id, title, notes, assignee_id, client_id, matter_id)
    values (d.workspace_id,
            left(regexp_replace(btrim(body), '\s+', ' ', 'g'), 300),
            left('From a comment on “' || d.title || '”.', 5000),
            assignee, d.client_id, d.matter_id)
    returning id into task;
  end if;
  insert into public.document_comments (workspace_id, document_id, author_id, body, anchor, mentions, assignee_id, task_id)
  values (d.workspace_id, d.id, (select auth.uid()), body,
          jsonb_build_object('quote', anchor -> 'quote', 'prefix', anchor -> 'prefix', 'suffix', anchor -> 'suffix',
                             'from', anchor -> 'from', 'to', anchor -> 'to'),
          named, assignee, task)
  returning id into made;
  return made;
end;
$$;

-- A reply in the thread of `comment` (a reply to a reply joins the same thread). Replying reopens a resolved
-- thread, and its task. A thread takes at most 200 replies (too_many, P0001).
create or replace function public.document_comment_reply(comment uuid, body text, mentions uuid[] default '{}')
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
  insert into public.document_comments (workspace_id, document_id, thread_id, author_id, body, mentions)
  values (c.workspace_id, c.document_id, thread, (select auth.uid()), body,
          private.document_comment_members(c.workspace_id, mentions))
  returning id into made;
  update public.document_comments t set resolved_at = null, resolved_by = null
  where t.id = thread and t.resolved_at is not null;
  if found then
    perform private.document_comment_task_done(thread, false);
  end if;
  return made;
end;
$$;

-- Its author changes a comment's text, and whom it mentions: someone newly mentioned hears of it. Anyone else:
-- false, and nothing changes.
create or replace function public.document_comment_edit(comment uuid, body text, mentions uuid[] default '{}')
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c public.document_comments := private.document_comment_open(comment);
begin
  if c.author_id is distinct from (select auth.uid()) then
    return false;
  end if;
  update public.document_comments x
  set body = document_comment_edit.body, edited_at = now(),
      mentions = private.document_comment_members(c.workspace_id, document_comment_edit.mentions)
  where x.id = c.id;
  return true;
end;
$$;

-- A thread's task, done (true) or open again (false), as the thread is resolved or reopened. A task already
-- deleted, or already as asked, is left alone. Only for a thread the caller can read (document_comment_open).
create or replace function private.document_comment_task_done(thread uuid, done boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.document_comment_open(thread);
  update public.tasks t
  set completed_at = case when done then now() end,
      completed_by = case when done then (select auth.uid()) end,
      updated_at = now()
  from public.document_comments c
  where c.id = thread and t.id = c.task_id and t.deleted_at is null
    and (t.completed_at is null) = done;
end;
$$;
revoke all on function private.document_comment_task_done(uuid, boolean) from public, anon;
grant execute on function private.document_comment_task_done(uuid, boolean) to anon, authenticated, service_role;

-- Resolves a thread (true) or reopens it (false), and its task with it. A reply isn't a thread: false.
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
  perform private.document_comment_task_done(c.id, resolved);
  return true;
end;
$$;

-- A thread deleted (by its author, or with its document, for good) takes its task with it, unless it's done.
create or replace function private.document_comment_drop_task()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.tasks t set deleted_at = now()
  where t.id = old.task_id and t.completed_at is null and t.deleted_at is null;
  return old;
end;
$$;
revoke all on function private.document_comment_drop_task() from public, anon, authenticated;
create trigger document_comments_drop_task
  after delete on public.document_comments
  for each row when (old.task_id is not null) execute function private.document_comment_drop_task();

revoke all on function public.document_comment_add(uuid, jsonb, text, uuid[], uuid) from public, anon;
revoke all on function public.document_comment_reply(uuid, text, uuid[]) from public, anon;
revoke all on function public.document_comment_edit(uuid, text, uuid[]) from public, anon;
grant execute on function public.document_comment_add(uuid, jsonb, text, uuid[], uuid) to anon, authenticated, service_role;
grant execute on function public.document_comment_reply(uuid, text, uuid[]) to anon, authenticated, service_role;
grant execute on function public.document_comment_edit(uuid, text, uuid[]) to anon, authenticated, service_role;
