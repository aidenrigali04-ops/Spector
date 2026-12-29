-- M3 Messages, Slice 7, the fourth of five (000530).

-- Reactions by when they were made: Activity looks for the latest. The lock is in a block as the second file's is (000531).
do $$ begin lock table public.message_reactions in access exclusive mode; end; $$;
create index message_reactions_latest_idx on public.message_reactions (workspace_id, created_at desc);
drop index public.message_reactions_workspace_idx;

-- Mentions by their message: deleting a message, as a retention limit does to thousands, read all of them for each.
create index message_mentions_message_idx on public.message_mentions (message_id);
