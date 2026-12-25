-- Agreements, slice 25: a chat that stays with its agreement.
--
-- 1. conversations.agreement_id: the agreement a chat was started beside. Such a chat is filed where its agreement is:
--    on its matter, or on its client alone while it has no matter.
-- 2. Integrity: it never moves to another agreement, and none is put on a chat that had none. An agreement stays filed
--    where it was made, but one with no matter can be filed under one later, and taken off it when that was the wrong
--    one (20261224012460). Its chats go with it both ways, except that coming off a matter leaves behind the chats of
--    whoever can't open that matter now: what they were told there was the matter's.
-- 3. The read rule: on top of the chat's own (its owner's or shared, behind its matter's wall or its client's), it's
--    read only while its agreement can be. Whoever loses the agreement loses the chat; an agreement in the trash takes
--    its chats with it until it's restored; one deleted for good takes them for good.

-- ───────────────────────────── 1. the column ─────────────────────────────
alter table public.conversations
  add column agreement_id uuid references public.agreements (id) on delete cascade;
create index conversations_agreement_id_idx on public.conversations (agreement_id, created_by) where agreement_id is not null;

-- ───────────────────────────── 2. integrity ─────────────────────────────
create or replace function private.check_conversation_agreement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.agreement_id is distinct from old.agreement_id
     -- Left behind: its agreement isn't on its matter any more.
     and not (new.agreement_id is null and new.matter_id is not null and not exists (
       select 1 from public.agreements a where a.id = old.agreement_id and a.matter_id = new.matter_id
     )) then
    raise exception 'a conversation cannot move to another agreement' using errcode = 'check_violation';
  end if;
  if new.agreement_id is null or (tg_op = 'UPDATE' and new.matter_id is not distinct from old.matter_id) then
    return new;
  end if;
  -- Where its agreement is filed. One the caller can't see fails as one that isn't there.
  if not exists (
    select 1 from public.agreements a
    where a.id = new.agreement_id and a.workspace_id = new.workspace_id
      and (tg_op = 'UPDATE' or a.deleted_at is null)
      and a.matter_id is not distinct from new.matter_id
      and new.client_id is not distinct from case when a.matter_id is null then a.client_id end
      and ((select auth.uid()) is null or private.can_see_linked(a.workspace_id, a.client_id, a.matter_id))
  ) then
    raise exception 'agreement not found' using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_conversation_agreement() from public, anon, authenticated;
create trigger conversations_check_agreement
  before insert or update of agreement_id, matter_id on public.conversations
  for each row execute function private.check_conversation_agreement();

-- As 20261206400000 defines it, with one way off a matter: its agreement came off it.
create or replace function private.check_conversation_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    (old.matter_id is not null and new.matter_id is distinct from old.matter_id and not exists (
      select 1 from public.agreements a where a.id = new.agreement_id and new.matter_id is null and a.matter_id is null
    ))
    or new.workspace_id is distinct from old.workspace_id
  ) then
    raise exception 'a conversation cannot move to another matter or firm' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  if new.matter_id is not null and not exists (
    select 1 from public.matters m where m.id = new.matter_id and m.workspace_id = new.workspace_id
  ) then
    raise exception 'matter % is not in workspace %', new.matter_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

-- As 20261224003900 defines it, with one more way off a client: its agreement was filed under one of the client's
-- matters, and the chat is on that matter now.
create or replace function private.check_conversation_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.client_id is not null and new.client_id is distinct from old.client_id
     and not exists (
       select 1 from public.record_merges r
       where r.object = 'client' and r.merged_id = old.client_id and r.kept_id = new.client_id
         and r.workspace_id = new.workspace_id and r.txid = pg_catalog.txid_current()
     )
     and not (new.client_id is null and exists (
       select 1 from public.agreements a
       where a.id = old.agreement_id and a.matter_id = new.matter_id and a.client_id = old.client_id
     )) then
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

create or replace function private.file_agreement_conversations()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.matter_id is not null then
    update public.conversations c set agreement_id = null
    where c.agreement_id = new.id and not private.agreement_member_reads_matter(c.created_by, old.matter_id);
    -- A client's chat is its owner's alone (20261224003900).
    delete from public.conversation_shares s using public.conversations c where c.agreement_id = new.id and s.conversation_id = c.id;
  end if;
  update public.conversations set matter_id = new.matter_id, client_id = case when new.matter_id is null then new.client_id end where agreement_id = new.id;
  return null;
end;
$$;
revoke all on function private.file_agreement_conversations() from public, anon, authenticated;
create trigger agreements_file_conversations after update of matter_id on public.agreements
  for each row when (old.matter_id is distinct from new.matter_id)
  execute function private.file_agreement_conversations();

-- ───────────────────────────── 3. the read rule ─────────────────────────────
-- The agreement half of the rule: there's none, or it's there and the caller can see it.
create or replace function private.can_read_conversation_agreement(agreement uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select agreement is null or exists (
    select 1 from public.agreements a
    where a.id = agreement and a.deleted_at is null and private.can_see_linked(a.workspace_id, a.client_id, a.matter_id)
  );
$$;
revoke all on function private.can_read_conversation_agreement(uuid) from public, anon;
grant execute on function private.can_read_conversation_agreement(uuid) to authenticated, service_role;

-- By id, as 20261224003900 defines them, with the agreement half added. Everything that follows a conversation by id
-- (messages, documents, shares, marks, recall, client notes, the work log) inherits it.
create or replace function private.can_read_conversation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = c
      and private.can_read_conversation_row(x.created_by, x.workspace_id, x.matter_id)
      and private.can_read_conversation_client(x.created_by, x.client_id)
      and private.can_read_conversation_agreement(x.agreement_id)
  );
$$;

create or replace function private.can_view_conversation(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations x
    where x.id = c
      and private.can_view_conversation_row(x.id, x.created_by, x.workspace_id, x.matter_id)
      and private.can_read_conversation_client(x.created_by, x.client_id)
      and private.can_read_conversation_agreement(x.agreement_id)
  );
$$;

-- Restrictive: on top of the owner's and the shared policies, for every command.
create policy conversations_agreement_scope on public.conversations as restrictive for all to authenticated
  using (private.can_read_conversation_agreement(agreement_id))
  with check (private.can_read_conversation_agreement(agreement_id));
