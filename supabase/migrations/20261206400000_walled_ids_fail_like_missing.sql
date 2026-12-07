-- A walled matter's id fails exactly like a missing one (foundation skeleton, F1–F3 fix round 2).
--
-- Security-definer BEFORE triggers run ahead of row-level security. When they checked only that a matter
-- exists in the firm, a walled matter passed the trigger and then failed RLS (42501), while a missing one
-- failed the trigger (23503): the difference told a walled person the matter exists. For a signed-in person,
-- these triggers now refuse any matter they cannot read with one fixed error, the same for a missing id.
-- Server writes (no auth.uid()) keep their checks and messages.
--
-- Also: a message's parent must be in the same conversation; another conversation's message and a missing
-- one fail the same way.

-- The one error for a matter a signed-in person can't use, whether it is walled or doesn't exist.
create or replace function private.refuse_unreadable_matter(m uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if m is not null and (select auth.uid()) is not null and not private.can_read_matter(m) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
end;
$$;
revoke all on function private.refuse_unreadable_matter(uuid) from public;
grant execute on function private.refuse_unreadable_matter(uuid) to authenticated, service_role;

-- ───────────────────────────── matter_team ─────────────────────────────
create or replace function private.check_matter_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A person's own insert only (trigger depth 1): a new matter's lead row, added by the matter's own
  -- trigger before its creator can read it, is not refused.
  if tg_op = 'INSERT' and pg_trigger_depth() = 1 then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
  if not exists (
    select 1 from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.user_id = new.user_id
  ) then
    raise exception 'user % is not a member of the matter''s firm', new.user_id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- ───────────────────────────── verification_runs ─────────────────────────────
create or replace function private.check_run_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  if new.matter_id is not null and not exists (
    select 1 from public.matters m where m.id = new.matter_id and m.workspace_id = new.workspace_id
  ) then
    raise exception 'matter % is not in workspace %', new.matter_id, new.workspace_id using errcode = 'foreign_key_violation';
  end if;
  if tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id then
    if new.matter_id is null then
      new.filed_by := null;
      new.filed_at := null;
    else
      new.filed_by := coalesce((select auth.uid()), new.filed_by, new.created_by);
      new.filed_at := now();
    end if;
  end if;
  return new;
end;
$$;

-- ───────────────────────────── conversations ─────────────────────────────
create or replace function private.check_conversation_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (
    (old.matter_id is not null and new.matter_id is distinct from old.matter_id)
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

-- ───────────────────────────── messages ─────────────────────────────
-- Runs before the foreign key check, so a missing parent and another conversation's message fail alike.
create or replace function private.check_message_parent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and not exists (
    select 1 from public.messages p where p.id = new.parent_id and p.conversation_id = new.conversation_id
  ) then
    raise exception 'parent message not found' using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger messages_check_parent
  before insert or update of parent_id, conversation_id on public.messages
  for each row execute function private.check_message_parent();
