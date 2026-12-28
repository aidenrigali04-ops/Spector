-- M3 Messages, slice 4: more of what a channel says about itself.
--
-- Enum values only, alone in this file: Postgres can't use a value in the transaction that adds it, so the functions
-- that write these come in the next migration.

alter type public.message_kind add value if not exists 'described';
alter type public.message_kind add value if not exists 'made_private';
alter type public.message_kind add value if not exists 'merged';
