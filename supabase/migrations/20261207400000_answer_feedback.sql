-- Chat phase 1: feedback on answers, and the work log's purpose for general answers.
--
-- 1. answer_feedback: a member's thumbs up or down on an assistant message, with an optional reason and an
--    optional sentence (its index in the answer, for "this sentence is wrong"). Stored per firm behind the
--    walls. It is not eval data: that needs go-live and each firm's opt-in.
--    - A member writes only as themselves, only on an assistant message of a chat they can read.
--    - A member reads only their own rows, and only while they can read the chat: the wall follows the chat's
--      current matter (as the work log's does), so a chat filed later into a walled matter hides its feedback
--      from anyone walled off from it, the author included.
--    - Append-only for members: no update, no delete (the server's own deletes go with the chat: a deleted
--      chat's messages, and their feedback, cascade). Nothing for anon.
--    The chat and the firm come from the message (a trigger), never from the caller's row.
-- 2. The work log names a new purpose, chat_general (a chat's free-text general answer).

-- ───────────────────────────── 1. answer_feedback ─────────────────────────────
create table public.answer_feedback (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  member_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  rating text not null check (rating in ('up', 'down')),
  reason text check (reason is null or length(reason) between 1 and 1000),
  sentence_index integer check (sentence_index is null or sentence_index between 0 and 999),
  created_at timestamptz not null default now()
);

create index answer_feedback_message_idx on public.answer_feedback (message_id, created_at desc);
create index answer_feedback_conversation_idx on public.answer_feedback (conversation_id);
create index answer_feedback_member_idx on public.answer_feedback (member_id, created_at desc);
create index answer_feedback_workspace_idx on public.answer_feedback (workspace_id, created_at desc);

-- The chat and firm are the message's; the time is the database's. Only an assistant message of a chat the
-- member can read takes feedback; any other id (unknown, a question, someone else's chat) is refused alike.
create or replace function private.stamp_answer_feedback()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  msg record;
begin
  select m.conversation_id, m.workspace_id, m.role::text as role into msg
    from public.messages m where m.id = new.message_id;
  if not found or msg.role <> 'assistant' or not private.can_read_conversation(msg.conversation_id) then
    raise exception 'feedback is given on an answer you can read' using errcode = 'insufficient_privilege';
  end if;
  new.conversation_id := msg.conversation_id;
  new.workspace_id := msg.workspace_id;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.stamp_answer_feedback() from public;

create trigger answer_feedback_stamp
  before insert on public.answer_feedback
  for each row execute function private.stamp_answer_feedback();

alter table public.answer_feedback enable row level security;
revoke all on public.answer_feedback from anon;
revoke update, delete, truncate, references, trigger on public.answer_feedback from authenticated;

create policy answer_feedback_insert on public.answer_feedback for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
    and (select private.can_read_conversation(conversation_id))
  );

-- can_read_conversation reads the chat's current matter: the wall follows filing.
create policy answer_feedback_select on public.answer_feedback for select to authenticated
  using (
    member_id = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
    and private.can_read_conversation(conversation_id)
  );

-- ───────────────────────────── 2. the work log's purposes ─────────────────────────────
alter table public.ai_work_log drop constraint ai_work_log_purpose_check;
alter table public.ai_work_log add constraint ai_work_log_purpose_check check (purpose in (
  'route', 'compose', 'chat_general', 'summarize', 'propose_facts', 'support_audit', 'support_tiebreak',
  'treatment_classify', 'unspecified'
));
