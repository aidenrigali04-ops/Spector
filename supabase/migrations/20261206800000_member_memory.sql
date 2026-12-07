-- Answer preferences and remembered items (C6).
--
-- Each belongs to one member and nobody else reads, adds, changes or deletes it: every policy requires
-- user_id = auth.uid() and membership of the row's firm. A remembered item saved in a matter chat belongs
-- to that matter (Choice 9): it also needs can_read_matter, so a member walled off later stops seeing it
-- and it never reaches another matter's chat. For a signed-in person, a walled matter's id and a missing
-- one fail the same way ('matter not found', 23503), ahead of row-level security. An item never changes;
-- the member deletes it. conversations.summary and summary_through already exist
-- (20261206200000_conversations_by_matter).

create table public.member_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  answer_length text not null default 'standard' check (answer_length in ('short', 'standard')),
  default_jurisdiction text check (length(default_jurisdiction) between 1 and 120),
  citation_style text not null default 'bluebook' check (citation_style in ('bluebook', 'plain')),
  updated_at timestamptz not null default now()
);
create index member_preferences_workspace_id_idx on public.member_preferences (workspace_id);

create table public.member_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid references public.matters (id) on delete cascade,
  text text not null check (length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index member_memories_user_idx on public.member_memories (user_id, workspace_id, created_at desc);
create index member_memories_matter_id_idx on public.member_memories (matter_id);
create index member_memories_workspace_id_idx on public.member_memories (workspace_id);

-- ───────────────────────────── integrity ─────────────────────────────
-- A matter item takes its matter's firm; an unreadable matter fails like a missing one. Items never change.
create or replace function private.check_member_memory()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'a remembered item cannot change' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  if new.matter_id is not null then
    perform private.refuse_unreadable_matter(new.matter_id);
    select m.workspace_id into new.workspace_id from public.matters m where m.id = new.matter_id;
    if new.workspace_id is null then
      raise exception 'matter not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_member_memory() from public;

create trigger member_memories_check
  before insert or update on public.member_memories
  for each row execute function private.check_member_memory();

create or replace function private.touch_member_preferences()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_member_preferences() from public;

create trigger member_preferences_touch
  before insert or update on public.member_preferences
  for each row execute function private.touch_member_preferences();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.member_preferences enable row level security;
alter table public.member_memories enable row level security;
revoke all on public.member_preferences from anon;
revoke all on public.member_memories from anon;

create policy member_preferences_select on public.member_preferences for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
create policy member_preferences_insert on public.member_preferences for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
create policy member_preferences_update on public.member_preferences for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
create policy member_preferences_delete on public.member_preferences for delete to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));

-- The read rule for an item, on its own columns.
create or replace function private.can_use_memory_row(owner uuid, ws uuid, matter uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select owner = (select auth.uid())
    and private.is_workspace_member(ws)
    and (matter is null or private.can_read_matter(matter));
$$;
revoke all on function private.can_use_memory_row(uuid, uuid, uuid) from public;
grant execute on function private.can_use_memory_row(uuid, uuid, uuid) to authenticated, service_role;

create policy member_memories_select on public.member_memories for select to authenticated
  using (private.can_use_memory_row(user_id, workspace_id, matter_id));
create policy member_memories_insert on public.member_memories for insert to authenticated
  with check (private.can_use_memory_row(user_id, workspace_id, matter_id));
create policy member_memories_delete on public.member_memories for delete to authenticated
  using (private.can_use_memory_row(user_id, workspace_id, matter_id));
-- No update policy: an item never changes.
