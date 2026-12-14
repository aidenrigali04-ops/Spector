-- M4 Docs (Google Docs), Slice 2, Task 13 (docs/phases/m4-docs.md): one editor at a time.
--
-- What the database keeps true about who edits a document:
--
-- 1. A document has at most one lease, held by one person. It's theirs until 60 seconds after their editor's
--    last heartbeat; then anyone who can see the document may take it. The lease is the person's, not a tab's:
--    their second tab edits too, and the revision check (document_save) keeps those tabs from overwriting each
--    other. A document in the trash can't be leased.
-- 2. Someone reading asks to edit: one open request per person per document. It lasts while they're there: each
--    poll of their reader (made as them, through the walls) keeps it fresh, their reader leaving withdraws it, and
--    one quiet for 60 seconds has lapsed. Only the holder answers. Hand over moves the lease straight to the one
--    who asked, in the same step, so nobody else can take it in between; to a lapsed request, or to someone who
--    can't see the document any more, it closes the request and the lease stays. Taking a free lease closes the
--    taker's own open request.
-- 3. A save is refused while someone else holds a live lease (P0001 locked, with their name). Only then: a tab
--    that holds no lease (one opened before the lease existed, while a deploy waits for this migration to reach
--    the database) saves as before, and with no live lease the revision check is the guard.
-- 4. The lease and the requests sit behind the document's walls: a member who can see the document reads them,
--    nobody writes them directly, and each function checks the firm and the walls first. A document behind a
--    wall answers exactly as a missing one does (not_found, P0002).
--
-- The timings are the editor's too (packages/core/src/docs/locks.ts: LOCK_LEASE_MS 60 s; the editor renews every
-- 20 s and polls every 10 s). Change them together.

-- ───────────────────────────── the lease ─────────────────────────────
create table public.document_locks (
  document_id uuid primary key references public.documents (id) on delete cascade,
  holder_id uuid not null references auth.users (id) on delete cascade,
  acquired_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now()
);
create index document_locks_holder_idx on public.document_locks (holder_id);

-- ───────────────────────────── Ask to edit ─────────────────────────────
create table public.document_edit_requests (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  requester_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- The asker's last sign of being there: asking, or a poll of their reader. Quiet for 60 seconds, it has lapsed.
  asked_at timestamptz not null default now(),
  answered_at timestamptz,
  -- Hand over (true) or Keep editing (false); null while open, or when the one who asked took a free lease.
  handed_over boolean,
  check (handed_over is null or answered_at is not null)
);
create index document_edit_requests_document_idx on public.document_edit_requests (document_id);
create index document_edit_requests_requester_idx on public.document_edit_requests (requester_id);
create unique index document_edit_requests_open_idx on public.document_edit_requests (document_id, requester_id)
  where answered_at is null;

-- Read by whoever can see the document (the documents' own policy, through the subquery: can_see_linked); written
-- only by the functions below.
alter table public.document_locks enable row level security;
alter table public.document_edit_requests enable row level security;
revoke all on public.document_locks, public.document_edit_requests from anon, authenticated;
grant select on public.document_locks, public.document_edit_requests to authenticated;
grant all on public.document_locks, public.document_edit_requests to service_role;

create policy document_locks_select on public.document_locks for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_locks.document_id));
create policy document_edit_requests_select on public.document_edit_requests for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_edit_requests.document_id));

-- ───────────────────────────── functions ─────────────────────────────
-- Whether a document the caller may see is out of the trash. Signed in to no one, not in its firm, behind its
-- walls, or not there at all: not_found, the same every way.
create or replace function private.doc_lockable(doc uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  d record;
begin
  select x.workspace_id, x.client_id, x.matter_id, x.deleted_at into d from public.documents x where x.id = doc;
  if not found or (select auth.uid()) is null
    or not private.can_see_linked(d.workspace_id, d.client_id, d.matter_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return d.deleted_at is null;
end;
$$;
revoke all on function private.doc_lockable(uuid) from public, anon;
grant execute on function private.doc_lockable(uuid) to authenticated, service_role;

-- Whether `who` (not the caller) can see a document: a member of its firm who can read its matter and its client.
-- The same rule as private.can_see_linked (can_read_matter, can_read_client), which only asks for the caller;
-- document-locks.test.ts checks the two agree. Used at Hand over, for the one who asked.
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
                )
            )
          )
      ))
  );
$$;
revoke all on function private.document_visible_to(uuid, uuid) from public, anon;
grant execute on function private.document_visible_to(uuid, uuid) to authenticated, service_role;

-- Takes the lease when it's free or has lapsed (60 seconds after the last heartbeat), renews it when the caller
-- already holds it, and otherwise says who holds it and since when.
create or replace function public.document_lock_acquire(doc uuid)
returns table (held boolean, holder_name text, since timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  l public.document_locks;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  insert into public.document_locks as x (document_id, holder_id, acquired_at, heartbeat_at)
  values (doc, me, now(), now())
  on conflict (document_id) do update
    set holder_id = excluded.holder_id,
        acquired_at = case when x.holder_id = excluded.holder_id then x.acquired_at else excluded.acquired_at end,
        heartbeat_at = excluded.heartbeat_at
    -- 60 seconds: LOCK_LEASE_MS in packages/core/src/docs/locks.ts.
    where x.holder_id = excluded.holder_id or x.heartbeat_at <= now() - interval '60 seconds'
  returning x.* into l;
  if found then
    update public.document_edit_requests r set answered_at = now()
    where r.document_id = doc and r.requester_id = me and r.answered_at is null;
  else
    select x.* into l from public.document_locks x where x.document_id = doc;
    -- A reader's poll: their request is fresh again, unless it had lapsed (60 seconds: LOCK_LEASE_MS), when it
    -- closes rather than coming back.
    update public.document_edit_requests r set answered_at = now()
    where r.document_id = doc and r.requester_id = me and r.answered_at is null
      and r.asked_at <= now() - interval '60 seconds';
    update public.document_edit_requests r set asked_at = now()
    where r.document_id = doc and r.requester_id = me and r.answered_at is null;
  end if;
  return query
    select l.holder_id is not distinct from me, (select p.display_name from public.profiles p where p.id = l.holder_id),
           l.acquired_at;
end;
$$;

-- The holder's heartbeat. Anyone else: false, and nothing changes.
create or replace function public.document_lock_renew(doc uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.doc_lockable(doc);
  update public.document_locks x set heartbeat_at = now()
  where x.document_id = doc and x.holder_id = (select auth.uid());
  return found;
end;
$$;

-- The editor closing. The holder lets the lease go (true); anyone else holds nothing to let go (false). Either way
-- the caller's open request, if they asked, is withdrawn: they aren't there to be handed it.
create or replace function public.document_lock_release(doc uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  released boolean;
begin
  perform private.doc_lockable(doc);
  delete from public.document_locks x where x.document_id = doc and x.holder_id = (select auth.uid());
  released := found;
  update public.document_edit_requests r set answered_at = now()
  where r.document_id = doc and r.requester_id = (select auth.uid()) and r.answered_at is null;
  return released;
end;
$$;

-- Asks the holder to hand over: the caller's open request, made now or already there. The live holder has
-- nothing to ask for: null.
create or replace function public.document_edit_request(doc uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  asked uuid;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.document_locks l
    where l.document_id = doc and l.holder_id = me and l.heartbeat_at > now() - interval '60 seconds'
  ) then
    return null;
  end if;
  -- A request of theirs that had lapsed (60 seconds: LOCK_LEASE_MS) closes; asking now is a new one.
  update public.document_edit_requests r set answered_at = now()
  where r.document_id = doc and r.requester_id = me and r.answered_at is null
    and r.asked_at <= now() - interval '60 seconds';
  insert into public.document_edit_requests (document_id, requester_id) values (doc, me)
  on conflict (document_id, requester_id) where answered_at is null do update set asked_at = now()
  returning id into asked;
  return asked;
end;
$$;

-- The holder answers a request, once: Hand over (the lease is the asker's from now) or Keep editing. Anyone but
-- the holder, or a request already answered: false, and nothing changes. Hand over to a request that has lapsed
-- (its asker quiet for 60 seconds), or to someone who can't see the document any more: false, the request closes,
-- and the lease stays. The lease is locked first, so two answers can't both land.
create or replace function public.document_edit_answer(request uuid, hand_over boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.document_edit_requests;
begin
  select x.* into r from public.document_edit_requests x where x.id = request;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.doc_lockable(r.document_id);
  perform 1 from public.document_locks l where l.document_id = r.document_id and l.holder_id = me for update;
  if not found then
    return false;
  end if;
  if hand_over and r.answered_at is null and (
    -- 60 seconds: LOCK_LEASE_MS in packages/core/src/docs/locks.ts.
    r.asked_at <= now() - interval '60 seconds'
    or not private.document_visible_to(r.requester_id, r.document_id)
  ) then
    update public.document_edit_requests x set answered_at = now() where x.id = request and x.answered_at is null;
    return false;
  end if;
  update public.document_edit_requests x set answered_at = now(), handed_over = hand_over
  where x.id = request and x.answered_at is null;
  if not found then
    return false;
  end if;
  if hand_over then
    update public.document_locks l set holder_id = r.requester_id, acquired_at = now(), heartbeat_at = now()
    where l.document_id = r.document_id;
  end if;
  return true;
end;
$$;

revoke all on function public.document_lock_acquire(uuid) from public, anon;
revoke all on function public.document_lock_renew(uuid) from public, anon;
revoke all on function public.document_lock_release(uuid) from public, anon;
revoke all on function public.document_edit_request(uuid) from public, anon;
revoke all on function public.document_edit_answer(uuid, boolean) from public, anon;
-- Anonymous callers may reach them too, as main's public functions do (20261207500000_refuse_inside_record_work):
-- on the Postgres 17 image a call refused by a missing EXECUTE grant crashed the server. Each refuses inside on its
-- first statement instead: private.doc_lockable answers not_found to anyone not signed in.
grant execute on function public.document_lock_acquire(uuid) to anon, authenticated, service_role;
grant execute on function public.document_lock_renew(uuid) to anon, authenticated, service_role;
grant execute on function public.document_lock_release(uuid) to anon, authenticated, service_role;
grant execute on function public.document_edit_request(uuid) to anon, authenticated, service_role;
grant execute on function public.document_edit_answer(uuid, boolean) to anon, authenticated, service_role;

-- ───────────────────────────── saving ─────────────────────────────
-- As 20261222000000_documents.sql had it, with one refusal more: while someone else holds a live lease, nothing is
-- written (P0001 locked, detail { holder_name }). Security invoker still: a lease the saver can't see is behind the
-- document's walls, where the save finds no document. Replacing it keeps its grants.
create or replace function public.document_save(doc uuid, expected_revision integer, content jsonb, body_text text, attempt uuid default null)
returns integer language plpgsql set search_path = '' as $$
declare
  saved integer;
  d public.documents;
  holder text;
begin
  update public.documents x
  set content = document_save.content, body_text = document_save.body_text, revision = x.revision + 1,
      save_id = document_save.attempt
  where x.id = doc and x.revision = expected_revision and x.deleted_at is null
    and not exists (
      select 1 from public.document_locks l
      -- 60 seconds: LOCK_LEASE_MS in packages/core/src/docs/locks.ts.
      where l.document_id = x.id and l.holder_id is distinct from (select auth.uid())
        and l.heartbeat_at > now() - interval '60 seconds'
    )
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
  select p.display_name into holder
  from public.document_locks l left join public.profiles p on p.id = l.holder_id
  where l.document_id = doc and l.holder_id is distinct from (select auth.uid())
    and l.heartbeat_at > now() - interval '60 seconds';
  if found then
    raise exception 'locked' using errcode = 'P0001', detail = jsonb_build_object('holder_name', holder)::text;
  end if;
  raise exception 'stale' using errcode = 'P0001', detail = jsonb_build_object(
    'revision', d.revision,
    'updated_by_name', (select p.display_name from public.profiles p where p.id = d.updated_by),
    'updated_at', d.updated_at,
    'save_id', d.save_id)::text;
end;
$$;
