-- Chats in the shell's list: pinned and archived per member, and shared inside the firm (owner, 2026-12-08).
--
-- conversation_marks: one row per member and chat they have pinned or archived. A mark is the member's own: it
-- changes only their list, never the chat or anyone else's list, and it never moves the chat's updated_at.
--
-- conversation_shares: the chat's owner shares it with named members of the firm (member_id) or with the whole
-- firm (member_id null). Signed in only, never a public link. A shared chat is read-only for the people it is
-- shared with: they read its messages and nothing else. Every write (a message, a title, a matter, a delete, a
-- share) stays the owner's, under the policies of 20261206200000_conversations_by_matter, which are unchanged.
--
-- The wall still wins: a member reads a shared chat only while they are a member of its firm, its owner still is,
-- and they can read its matter (private.can_read_matter). Filing a shared chat on a matter someone can't read
-- hides it from them, as it does every other row on that matter.

-- ───────────────────────────── shares ─────────────────────────────
-- The table first: the rule below reads it.
create table public.conversation_shares (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  -- Null: everyone at the firm.
  member_id uuid references auth.users (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index conversation_shares_member_key on public.conversation_shares (conversation_id, member_id) where member_id is not null;
create unique index conversation_shares_firm_key on public.conversation_shares (conversation_id) where member_id is null;
create index conversation_shares_member_idx on public.conversation_shares (member_id);
create index conversation_shares_workspace_idx on public.conversation_shares (workspace_id);
create index conversation_shares_created_by_idx on public.conversation_shares (created_by);

-- ───────────────────────────── the view rule ─────────────────────────────
-- `u` is a member of `ws`, asked by someone who is one too (so nobody learns another firm's people).
create or replace function private.is_member_of(ws uuid, u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(ws)
    and exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = u);
$$;

-- On a row's own columns, as can_read_conversation_row is. The owner's rule, or a share to this member or to
-- the whole firm; either way the matter wall applies.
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
    );
$$;

create or replace function private.can_view_conversation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = c and private.can_view_conversation_row(x.id, x.created_by, x.workspace_id, x.matter_id)
  );
$$;

-- ───────────────────────────── share policies ─────────────────────────────
-- Grants are made below, once the policies exist.
alter table public.conversation_shares enable row level security;

-- The owner sees and manages the chat's shares; a member sees the share made to them.
create policy conversation_shares_select on public.conversation_shares for select to authenticated
  using (private.can_read_conversation(conversation_id) or member_id = (select auth.uid()));
-- Only the owner shares, only inside the chat's firm, only with someone else who is a member of it.
create policy conversation_shares_insert on public.conversation_shares for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.can_read_conversation(conversation_id)
    and exists (select 1 from public.conversations x where x.id = conversation_id and x.workspace_id = conversation_shares.workspace_id)
    and (member_id is null or (member_id <> (select auth.uid()) and private.is_member_of(workspace_id, member_id)))
  );
create policy conversation_shares_delete on public.conversation_shares for delete to authenticated
  using (private.can_read_conversation(conversation_id));

-- ───────────────────────────── marks ─────────────────────────────
create table public.conversation_marks (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  pinned_at timestamptz,
  archived_at timestamptz,
  primary key (conversation_id, user_id)
);
create index conversation_marks_user_idx on public.conversation_marks (user_id, workspace_id);
create index conversation_marks_workspace_idx on public.conversation_marks (workspace_id);

alter table public.conversation_marks enable row level security;

-- A member's own marks, on chats they can still see.
create policy conversation_marks_own on public.conversation_marks for all to authenticated
  using (user_id = (select auth.uid()) and private.can_view_conversation(conversation_id))
  with check (
    user_id = (select auth.uid())
    and private.can_view_conversation(conversation_id)
    and exists (select 1 from public.conversations x where x.id = conversation_id and x.workspace_id = conversation_marks.workspace_id)
  );

-- ───────────────────────────── reading a shared chat ─────────────────────────────
-- Permissive select policies beside the owner's: they add the shared chats to what a member reads, and nothing
-- to what they may write (update, delete and insert keep the owner's policies alone).
create policy conversations_select_shared on public.conversations for select to authenticated
  using (private.can_view_conversation_row(id, created_by, workspace_id, matter_id));
create policy messages_select_shared on public.messages for select to authenticated
  using ((select private.can_view_conversation(conversation_id)));

-- ───────────────────────────── grants ─────────────────────────────
-- Members may call the rules (refused by their bodies' checks, never by a missing grant: on the Postgres 17 image a
-- signed-in caller without EXECUTE crashed the server, 2026-12-07); anonymous callers may not.
do $$
declare
  f text;
begin
  foreach f in array array[
    'is_member_of(uuid, uuid)',
    'can_view_conversation_row(uuid, uuid, uuid, uuid)',
    'can_view_conversation(uuid)'
  ]
  loop
    execute format('revoke all on function private.%s from public, anon', f);
    execute format('grant execute on function private.%s to authenticated, service_role', f);
  end loop;
end;
$$;

revoke all on public.conversation_shares from anon, authenticated;
grant select, delete on public.conversation_shares to authenticated;
grant insert (workspace_id, conversation_id, member_id) on public.conversation_shares to authenticated;
grant all on public.conversation_shares to service_role;

revoke all on public.conversation_marks from anon, authenticated;
grant select, delete on public.conversation_marks to authenticated;
grant insert (conversation_id, workspace_id, pinned_at, archived_at) on public.conversation_marks to authenticated;
grant update (pinned_at, archived_at) on public.conversation_marks to authenticated;
grant all on public.conversation_marks to service_role;
