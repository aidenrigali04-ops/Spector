-- M1 Firm setup, slice 4b (V5): a share to look at and not work on, for messages and chat.
--
-- The guard of 20261228001551 on the channel a matter or a client has, on sharing a chat, and on checks filed on a matter.
-- They read the channel and don't write in it. A chat of their own about the matter is theirs, and so are what they've
-- read, follow, saved and began to write. Nothing gives the level yet.
--
-- 1. What stays theirs: how far they've read, leaving, a file they didn't send, calling off a message they scheduled.
-- 2. The guard. A message somebody scheduled before their share was narrowed isn't sent: it says why, to them alone.

-- Every table this changes, at once and before anything else, as in 20261228001551.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.channels, public.channel_members, public.channel_messages, public.message_edits, public.channel_redirects,
        public.channel_typing, public.message_files, public.message_mentions, public.message_pins, public.message_records,
        public.message_reactions, public.message_tasks, public.scheduled_messages, public.conversations, public.conversation_shares,
        public.verification_runs, public.check_results, public.citations, public.run_events
        in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. what stays theirs ─────────────────────────────
-- As 20261228001559's, and what somebody does for themself in a channel, and with a chat of their own.
create or replace function private.says_for_themself(p_table text, p_op text, me uuid, p_new jsonb, p_old jsonb)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case p_table
    when 'event_guests' then
      p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
      and p_new - array['response', 'note', 'responded_at'] = p_old - array['response', 'note', 'responded_at']
    when 'event_occurrence_answers' then
      (p_new is null or (p_new ->> 'user_id')::uuid is not distinct from me) and (p_old is null or (p_old ->> 'user_id')::uuid is not distinct from me)
    when 'meeting_participants' then
      p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
      and p_new - array['attendance', 'attendance_source', 'attendance_marked_by', 'attendance_marked_at']
        = p_old - array['attendance', 'attendance_source', 'attendance_marked_by', 'attendance_marked_at']
    when 'meeting_consents' then
      p_op = 'INSERT' and exists (select 1 from public.meeting_participants p where p.id = (p_new ->> 'participant_id')::uuid and p.user_id = me)
    when 'meeting_notes' then
      (p_new is null or ((p_new ->> 'author_id')::uuid = me and p_new ->> 'visibility' = 'private'))
      and (p_old is null or ((p_old ->> 'author_id')::uuid = me and p_old ->> 'visibility' = 'private'))
    when 'timers' then
      p_op in ('UPDATE', 'DELETE') and (p_old ->> 'user_id')::uuid = me
      and (p_new is null or (p_new ->> 'user_id' = p_old ->> 'user_id' and p_new ->> 'matter_id' = p_old ->> 'matter_id'))
    when 'channel_members' then
      -- What they've read, and leaving. Joining, and who manages it, is the channel's.
      (p_op = 'DELETE' and (p_old ->> 'user_id')::uuid = me)
      or (p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
        and p_new - array['last_read_message_id', 'last_read_at'] = p_old - array['last_read_message_id', 'last_read_at'])
    when 'channel_messages' then
      -- The line that says they left.
      p_op = 'INSERT' and p_new ->> 'kind' = 'left' and (p_new ->> 'author_id')::uuid = me and not (p_new -> 'body' ? 'by')
    when 'channel_typing' then
      p_op = 'DELETE' and (p_old ->> 'user_id')::uuid = me
    when 'message_files' then
      p_op = 'DELETE' and (p_old ->> 'uploaded_by')::uuid = me and p_old ->> 'message_id' is null
    when 'scheduled_messages' then
      -- Calling it off; and what's put on it when it comes due, which is done as them: it wasn't sent, and why.
      p_op = 'UPDATE' and (p_old ->> 'author_id')::uuid = me
      and p_new - array['canceled_at', 'sent_at', 'sent_message_id', 'failure'] = p_old - array['canceled_at', 'sent_at', 'sent_message_id', 'failure']
    when 'conversations' then
      -- A chat is its owner's, about a matter they view too. Putting one they've shared on the matter shares it there.
      p_op <> 'UPDATE'
      or (p_new ->> 'matter_id' is not distinct from p_old ->> 'matter_id' and p_new ->> 'client_id' is not distinct from p_old ->> 'client_id')
      or not exists (select 1 from public.conversation_shares s where s.conversation_id = (p_old ->> 'id')::uuid)
    when 'conversation_shares' then
      -- Only its owner may, by the table's own rule.
      p_op = 'DELETE'
    else false
  end;
$$;
revoke all on function private.says_for_themself(text, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function private.says_for_themself(text, text, uuid, jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── 2. the guard ─────────────────────────────
do $$
declare
  t text;
  p text[];
begin
  foreach t in array array['channels', 'conversations', 'verification_runs'] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer()', t);
    execute format('create trigger a_view_only_after after insert or update on public.%I for each row execute function private.refuse_viewer()', t);
  end loop;
  foreach p slice 1 in array array[
    ['channel_members', 'channels', 'channel_id'],
    ['channel_messages', 'channels', 'channel_id'],
    ['channel_redirects', 'channels', 'channel_id'],
    ['channel_typing', 'channels', 'channel_id'],
    ['message_files', 'channels', 'channel_id'],
    ['message_mentions', 'channels', 'channel_id'],
    ['message_pins', 'channels', 'channel_id'],
    ['message_reactions', 'channels', 'channel_id'],
    ['message_tasks', 'channels', 'channel_id'],
    ['scheduled_messages', 'channels', 'channel_id'],
    ['conversation_shares', 'conversations', 'conversation_id'],
    ['citations', 'verification_runs', 'run_id'],
    ['run_events', 'verification_runs', 'run_id']
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer(''parent'', %L, %L)', p[1], p[2], p[3]);
  end loop;
  create trigger a_view_only before insert or update or delete on public.message_edits
    for each row execute function private.refuse_viewer('parent', 'channel_messages', 'message_id', 'channels', 'channel_id');
  create trigger a_view_only before insert or update or delete on public.message_records
    for each row execute function private.refuse_viewer('parent', 'channel_messages', 'message_id', 'channels', 'channel_id');
  create trigger a_view_only before insert or update or delete on public.check_results
    for each row execute function private.refuse_viewer('parent', 'citations', 'citation_id', 'verification_runs', 'run_id');
end;
$$;
