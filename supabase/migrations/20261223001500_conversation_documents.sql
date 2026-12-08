-- Brain phase 2: a chat's document is stored once with the model provider (Files API, owner approved
-- 2026-12-07) and sent by reference on later turns, so a reload no longer loses it and a follow-up reads it
-- from the prompt cache.
--
-- One row per document a chat was asked about: its name, its SHA-256 (the same hash the user message keeps),
-- its length, and `file_ref`, the stored file's reference. Never the document's text (Choice 5 holds) and never
-- a vendor name. The reference is server-side only: it must never reach the browser, so no member reads or
-- writes this table directly (no grant, no policy, row-level security on). The server reads and writes it on a
-- member's behalf (packages/db/src/repo/conversation-documents.ts), and only for a chat that member can read
-- (private.can_read_conversation, which follows the matter wall). A row goes with its chat; the app removes the
-- stored file when it deletes the chat.

create table public.conversation_documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  chars integer not null check (chars >= 0),
  file_ref text not null check (length(file_ref) between 1 and 200),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (conversation_id, sha256)
);
create index conversation_documents_latest_idx on public.conversation_documents (conversation_id, created_at desc);
create index conversation_documents_workspace_idx on public.conversation_documents (workspace_id);
create index conversation_documents_created_by_idx on public.conversation_documents (created_by);

alter table public.conversation_documents enable row level security;
revoke all on public.conversation_documents from anon, authenticated;
grant all on public.conversation_documents to service_role;
