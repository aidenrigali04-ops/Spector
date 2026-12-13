-- Client notes added from a chat (2026-12-09, chat recall and client context, PR 3).
--
-- A member highlights part of an answer and adds it to a client as a note. The note is an ordinary
-- `activities` row (kind 'note') that also names the chat and the message it came from, so the client's
-- timeline can link back. Those notes, with the client's pinned note, become context for chats on the
-- client's matters (packages/db/src/repo/client-notes.ts).
--
-- 1. Two nullable columns. Their foreign keys stay inside the note's firm, and deleting the chat or the
--    message clears the link, never the note: the note is the firm's record of the client now.
-- 2. A note's source is checked as it is written: a note about a client, from a message in that chat, which
--    the writer can read (`can_read_conversation`, so walls and shares hold). A source can't be changed later.
-- RLS is unchanged: activities_linked_all already decides who sees and writes a note about a client.

-- ───────────────────────────── 1. the columns ─────────────────────────────
alter table public.conversations add constraint conversations_id_workspace_key unique (id, workspace_id);
alter table public.messages add constraint messages_id_workspace_key unique (id, workspace_id);

alter table public.activities
  add column source_conversation_id uuid,
  add column source_message_id uuid,
  add constraint activities_source_conversation_fkey foreign key (source_conversation_id, workspace_id)
    references public.conversations (id, workspace_id) on delete set null (source_conversation_id),
  add constraint activities_source_message_fkey foreign key (source_message_id, workspace_id)
    references public.messages (id, workspace_id) on delete set null (source_message_id);

-- Whole indexes over each foreign key's columns: they serve the keys' checks and the set-null on delete.
create index activities_source_conversation_idx on public.activities (source_conversation_id, workspace_id);
create index activities_source_message_idx on public.activities (source_message_id, workspace_id);

-- ───────────────────────────── 2. the source is checked ─────────────────────────────
create or replace function private.check_activity_source()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- Only the database clears a source (its chat or message was deleted); nobody points a note elsewhere.
    if (new.source_conversation_id is distinct from old.source_conversation_id and new.source_conversation_id is not null)
      or (new.source_message_id is distinct from old.source_message_id and new.source_message_id is not null) then
      raise exception 'Where a note came from can''t be changed.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.source_conversation_id is null and new.source_message_id is null then
    return new;
  end if;
  if new.kind <> 'note' or new.client_id is null or new.source_conversation_id is null or new.source_message_id is null then
    raise exception 'Only a note about a client can come from a chat, and it names the chat and the answer.' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.messages x
    where x.id = new.source_message_id and x.conversation_id = new.source_conversation_id and x.workspace_id = new.workspace_id
  ) or (auth.uid() is not null and not private.can_read_conversation(new.source_conversation_id)) then
    raise exception 'That chat isn''t available.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.check_activity_source() from public, anon, authenticated;

create trigger activities_check_source
  before insert or update of source_conversation_id, source_message_id on public.activities
  for each row execute function private.check_activity_source();
