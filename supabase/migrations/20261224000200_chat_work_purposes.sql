-- A chat's AI calls for its Defense Report, readable by anyone who can open the chat.
--
-- A member reads only their own rows of the AI work log (an owner or admin, the firm's). So a chat shared with a
-- member showed its Defense Report with no AI calls. This function gives anyone who can open the chat (its owner, or
-- a member it is shared with, behind the matter's wall as ever) when each of that chat's calls started and what it
-- was for. It gives nothing else of a row: not who made the call, its tokens, its cost or its outcome.
-- No new table: no new policy.

create function private.chat_work_purposes(p_conversation uuid, p_since timestamptz, p_until timestamptz)
returns table (at timestamptz, purpose text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_conversation is null or not private.can_view_conversation(p_conversation) then
    raise exception 'chat not readable' using errcode = 'insufficient_privilege';
  end if;
  return query
    select w.at, w.purpose from public.ai_work_log w
    where w.conversation_id = p_conversation
      and (p_since is null or w.at >= p_since)
      and (p_until is null or w.at < p_until)
    order by w.at, w.id
    limit 500;
end;
$$;

-- Members may call it (refused by its body's check, never by a missing grant); anonymous callers may not.
revoke all on function private.chat_work_purposes(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function private.chat_work_purposes(uuid, timestamptz, timestamptz) to authenticated, service_role;
