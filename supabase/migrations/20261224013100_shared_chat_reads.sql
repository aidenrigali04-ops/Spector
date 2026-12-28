-- What a chat's answers read, so a shared chat stays behind the walls of everything it read (owner, 2026-12-27).
--
-- Since chat actions slice 1, an answer reads the firm's own records on the clients and matters a question is about:
-- the chat's matter, the names chosen in the box, and names written out in the words. A shared chat was read by the
-- people it is shared with under its own matter's wall alone (20261223001700), so an unfiled chat whose answer read
-- a walled matter could be read by someone walled off from it.
--
-- conversation_reads: one row per chat and client or matter an answer of it read. The chat's owner records them
-- (conversation_note_reads) before the answer is given; nobody changes or removes them. A matter read names its
-- matter; a client read names the client and the client's matters it listed.
--
-- The view rule: a member reads a chat shared with them only while they can read every client and matter it read,
-- as well as its own matter. The owner's own rule is unchanged.
--
-- The ids carry no foreign key on purpose: a client merged away stays named, and reading it follows the kept client
-- (private.can_read_client); one that is gone can't be read by anyone, so the chat stays hidden from the people it
-- was shared with rather than opening up.

-- ───────────────────────────── reads ─────────────────────────────
create table public.conversation_reads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  client_id uuid,
  matter_id uuid,
  created_at timestamptz not null default now(),
  constraint conversation_reads_one check (num_nonnulls(client_id, matter_id) = 1)
);
create unique index conversation_reads_client_key on public.conversation_reads (conversation_id, client_id) where client_id is not null;
create unique index conversation_reads_matter_key on public.conversation_reads (conversation_id, matter_id) where matter_id is not null;
create index conversation_reads_workspace_idx on public.conversation_reads (workspace_id);

alter table public.conversation_reads enable row level security;

-- The chat's owner sees what its answers read. Written only through conversation_note_reads; never changed or removed
-- (the chat's delete takes them with it).
create policy conversation_reads_select_owner on public.conversation_reads for select to authenticated
  using ((select private.can_read_conversation(conversation_id)));

-- ───────────────────────────── recording a read ─────────────────────────────
-- The owner of chat `c`, who can read it, records the clients and matters an answer read. Ids in another firm, or
-- that the owner can't read, are left out: nothing of them was read. Returns how many were new.
create or replace function public.conversation_note_reads(c uuid, client_ids uuid[], matter_ids uuid[])
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  ws uuid;
  added integer := 0;
  n integer;
begin
  select x.workspace_id into ws from public.conversations x
  where x.id = c and x.created_by = (select auth.uid()) and private.can_read_conversation(x.id);
  if ws is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;

  insert into public.conversation_reads (workspace_id, conversation_id, client_id)
  select ws, c, k.id from public.clients k
  where k.id = any (coalesce(client_ids, '{}')) and k.workspace_id = ws and private.can_read_client(k.id)
  on conflict (conversation_id, client_id) where client_id is not null do nothing;
  get diagnostics n = row_count;
  added := added + n;

  insert into public.conversation_reads (workspace_id, conversation_id, matter_id)
  select ws, c, m.id from public.matters m
  where m.id = any (coalesce(matter_ids, '{}')) and m.workspace_id = ws and private.can_read_matter(m.id)
  on conflict (conversation_id, matter_id) where matter_id is not null do nothing;
  get diagnostics n = row_count;
  return added + n;
end;
$$;

-- ───────────────────────────── the view rule ─────────────────────────────
-- Whether the caller can read every client and matter chat `c`'s answers read. A chat that read nothing: true.
create or replace function private.conversation_reads_open(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.conversation_reads r
    where r.conversation_id = c
      and not coalesce(
        case when r.matter_id is not null then private.can_read_matter(r.matter_id) else private.can_read_client(r.client_id) end,
        false
      )
  );
$$;

-- 20261223001700's rule, with what the chat read added to the shared branch.
create or replace function private.can_view_conversation_row(c uuid, owner uuid, ws uuid, matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_conversation_row(owner, ws, matter)
    or (
      private.is_workspace_member(ws)
      and (matter is null or private.can_read_matter(matter))
      and private.is_member_of(ws, owner)
      and exists (
        select 1 from public.conversation_shares s
        where s.conversation_id = c and s.workspace_id = ws
          and (s.member_id is null or s.member_id = (select auth.uid()))
      )
      and private.conversation_reads_open(c)
    );
$$;

-- ───────────────────────────── grants ─────────────────────────────
-- Members may call the rules (refused by their bodies' checks, never by a missing grant: on the Postgres 17 image a
-- signed-in caller without EXECUTE crashed the server, 2026-12-07); anonymous callers may not.
revoke all on function private.conversation_reads_open(uuid) from public, anon;
grant execute on function private.conversation_reads_open(uuid) to authenticated, service_role;
revoke all on function private.can_view_conversation_row(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private.can_view_conversation_row(uuid, uuid, uuid, uuid) to authenticated, service_role;
revoke all on function public.conversation_note_reads(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.conversation_note_reads(uuid, uuid[], uuid[]) to authenticated, service_role;

revoke all on public.conversation_reads from anon, authenticated;
grant select on public.conversation_reads to authenticated;
grant all on public.conversation_reads to service_role;
