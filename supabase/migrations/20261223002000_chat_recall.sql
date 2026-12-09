-- Chat recall (docs/superpowers/specs/2026-12-09-chat-recall-and-client-context-design.md): a member refers to
-- earlier work ("the landlord agreement from last chat", "the clause you wrote earlier", or a chat picked with @)
-- and Spector finds it among the chats they can already open.
--
--   1. public.message_plain_text(content): a stored message as plain text. The member's question; a general
--      answer's text; a fixed-order answer's bottom line, reasons and next step. Pure (no table read), so it is
--      immutable and callable by anyone: there is nothing to refuse.
--   2. messages.search: that text as an English tsvector, generated and GIN-indexed, for full-text search.
--   3. messages.recalled_from: the chats an answer drew recalled material from, for audit and reloads.
--
-- No policy changes: every read stays under the messages and conversations rules (own chats, chats shared with
-- the member, and the matter wall over both), so recall never reaches a chat the member couldn't open.

create or replace function public.message_plain_text(content jsonb)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case
    when content->>'kind' is null and jsonb_typeof(content->'text') = 'string' then content->>'text'
    when content->>'kind' = 'answer' and content->'answer'->>'kind' = 'general' then coalesce(content->'answer'->>'text', '')
    when content->>'kind' = 'answer' then concat_ws(
      E'\n',
      nullif(content->'answer'->>'bottomLine', ''),
      (select string_agg(w->>'point', E'\n')
         from jsonb_array_elements(case when jsonb_typeof(content->'answer'->'why') = 'array' then content->'answer'->'why' else '[]'::jsonb end) w
         where jsonb_typeof(w) = 'object' and coalesce(w->>'point', '') <> ''),
      nullif(content->'answer'->>'nextStep', '')
    )
    else ''
  end;
$$;

revoke all on function public.message_plain_text(jsonb) from public;
grant execute on function public.message_plain_text(jsonb) to anon, authenticated, service_role;

alter table public.messages
  add column search tsvector generated always as (to_tsvector('english'::regconfig, public.message_plain_text(content))) stored,
  add column recalled_from uuid[] not null default '{}';

create index messages_search_idx on public.messages using gin (search);
