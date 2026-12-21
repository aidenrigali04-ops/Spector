-- D1, the right matter: a chat may be about a client with no matter chosen yet.
--
-- 1. conversations.client_id: nullable. A chat is unfiled (both null), on a matter (matter_id; its client is the
--    matter's), or on a client alone (client_id). Never both: a matter chat's client is read through its matter, so
--    a client merge that moves the matter never leaves a stale copy behind.
-- 2. Integrity: the client is in the chat's firm, and once set it never changes, except to the kept client inside
--    the merge of exactly those two clients (merge_records writes record_merges first, in the same transaction).
-- 3. A client merge moves the merged client's chats to the kept client.
-- 4. The read rule: a client chat is read only by its owner, and only while they can read the client (a client
--    whose every matter is walled from them is not readable). Until client-aware sharing and recall exist, a client
--    chat is never shared: no share can be added, and an old share reads nothing.

-- ───────────────────────────── 1. the column ─────────────────────────────
alter table public.conversations
  add column client_id uuid references public.clients (id) on delete cascade,
  add constraint conversations_one_scope check (client_id is null or matter_id is null);
create index conversations_client_id_idx on public.conversations (client_id);

-- ───────────────────────────── 2. integrity ─────────────────────────────
create or replace function private.check_conversation_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.client_id is not null and new.client_id is distinct from old.client_id
     and not exists (
       select 1 from public.record_merges r
       where r.object = 'client' and r.merged_id = old.client_id and r.kept_id = new.client_id
         and r.workspace_id = new.workspace_id and r.txid = pg_catalog.txid_current()
     ) then
    raise exception 'a conversation cannot move to another client' using errcode = 'check_violation';
  end if;
  if new.client_id is not null and not exists (
    select 1 from public.clients c where c.id = new.client_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'client % is not in workspace %', new.client_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger conversations_check_client
  before insert or update of client_id, workspace_id on public.conversations
  for each row execute function private.check_conversation_client();

-- ───────────────────────────── 3. a client merge ─────────────────────────────
create or replace function private.move_client_conversations()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set client_id = new.kept_id
  where client_id = new.merged_id and workspace_id = new.workspace_id;
  return null;
end;
$$;

create trigger record_merges_move_client_conversations
  after insert on public.record_merges
  for each row when (new.object = 'client')
  execute function private.move_client_conversations();

-- ───────────────────────────── 4. the read rule ─────────────────────────────
-- The client half of the rule, on a row's own columns (as can_read_conversation_row is).
create or replace function private.can_read_conversation_client(owner uuid, client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select client is null or (owner = (select auth.uid()) and private.can_read_client(client));
$$;

-- By id, as 20261206200000 and 20261223001700 define them, with the client half added. Everything that follows a
-- conversation by id (messages, documents, shares, marks, recall, client notes, the work log) inherits it.
create or replace function private.can_read_conversation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = c
      and private.can_read_conversation_row(x.created_by, x.workspace_id, x.matter_id)
      and private.can_read_conversation_client(x.created_by, x.client_id)
  );
$$;

create or replace function private.can_view_conversation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = c
      and private.can_view_conversation_row(x.id, x.created_by, x.workspace_id, x.matter_id)
      and private.can_read_conversation_client(x.created_by, x.client_id)
  );
$$;

revoke all on function private.can_read_conversation_client(uuid, uuid) from public;
grant execute on function private.can_read_conversation_client(uuid, uuid) to authenticated, service_role;

-- Restrictive: on top of the owner's and the shared policies, for every command.
create policy conversations_client_scope on public.conversations as restrictive for all to authenticated
  using (private.can_read_conversation_client(created_by, client_id))
  with check (private.can_read_conversation_client(created_by, client_id));

-- No share is added to a client chat.
create policy conversation_shares_not_client on public.conversation_shares as restrictive for insert to authenticated
  with check (
    not exists (select 1 from public.conversations x where x.id = conversation_id and x.client_id is not null)
  );
