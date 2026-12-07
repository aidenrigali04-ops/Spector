-- Conversations per member and matter (foundation skeleton, Part 2, C3).
--
-- A conversation belongs to the member who started it and, optionally, to one matter. It is readable only
-- by that member, and only while they are still a member of its firm and can read its matter: the wall
-- wins over authorship. Conversations are not shared in this slice. Replaces the workspace-wide policies
-- that let a whole firm read every conversation and message. Messages are never deleted on their own; a
-- conversation is kept until its member deletes it, and its messages go with it.

-- ───────────────────────────── columns ─────────────────────────────
alter table public.conversations
  add column matter_id uuid references public.matters (id) on delete cascade,
  add column summary text,
  add column summary_through timestamptz;
create index conversations_matter_id_idx on public.conversations (matter_id);
create index conversations_created_by_updated_idx on public.conversations (created_by, updated_at desc);

-- ───────────────────────────── integrity ─────────────────────────────
-- A conversation's matter is in its firm; once set, the matter never changes, and the firm never does.
create or replace function private.check_conversation_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    (old.matter_id is not null and new.matter_id is distinct from old.matter_id)
    or new.workspace_id is distinct from old.workspace_id
  ) then
    raise exception 'a conversation cannot move to another matter or firm' using errcode = 'check_violation';
  end if;
  if new.matter_id is not null and not exists (
    select 1 from public.matters m where m.id = new.matter_id and m.workspace_id = new.workspace_id
  ) then
    raise exception 'matter % is not in workspace %', new.matter_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger conversations_check_matter
  before insert or update of matter_id, workspace_id on public.conversations
  for each row execute function private.check_conversation_matter();

-- ───────────────────────────── the read rule ─────────────────────────────
-- On a row's own columns, so INSERT … RETURNING can see a row the statement has just written (as F3 does
-- for verification_runs). can_read_conversation(id) is the same rule by id; both use this one function.
create or replace function private.can_read_conversation_row(owner uuid, ws uuid, matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select owner = (select auth.uid())
    and private.is_workspace_member(ws)
    and (matter is null or private.can_read_matter(matter));
$$;

create or replace function private.can_read_conversation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = c and private.can_read_conversation_row(x.created_by, x.workspace_id, x.matter_id)
  );
$$;

do $$
declare
  f text;
begin
  foreach f in array array['can_read_conversation_row(uuid, uuid, uuid)', 'can_read_conversation(uuid)']
  loop
    execute format('revoke all on function private.%s from public', f);
    execute format('grant execute on function private.%s to authenticated, service_role', f);
  end loop;
end;
$$;

-- ───────────────────────────── row-level security ─────────────────────────────
drop policy conversations_member_all on public.conversations;
drop policy messages_member_all on public.messages;
-- conversations_insert_as_self and messages_insert_as_self (restrictive) stay.

create policy conversations_select on public.conversations for select to authenticated
  using (private.can_read_conversation_row(created_by, workspace_id, matter_id));
create policy conversations_insert on public.conversations for insert to authenticated
  with check (private.can_read_conversation_row(created_by, workspace_id, matter_id));
create policy conversations_update on public.conversations for update to authenticated
  using (private.can_read_conversation_row(created_by, workspace_id, matter_id))
  with check (private.can_read_conversation_row(created_by, workspace_id, matter_id));
create policy conversations_delete on public.conversations for delete to authenticated
  using (private.can_read_conversation_row(created_by, workspace_id, matter_id));

-- Messages follow their conversation. Assistant messages are written as the asking member, role 'assistant'.
-- No delete policy: a message goes only with its conversation.
create policy messages_select on public.messages for select to authenticated
  using ((select private.can_read_conversation(conversation_id)));
create policy messages_insert on public.messages for insert to authenticated
  with check (role in ('user', 'assistant') and (select private.can_read_conversation(conversation_id)));
create policy messages_update on public.messages for update to authenticated
  using ((select private.can_read_conversation(conversation_id)))
  with check (role in ('user', 'assistant') and (select private.can_read_conversation(conversation_id)));
