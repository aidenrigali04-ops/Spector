-- M3 Messages, slice 1, task 7: what live delivery reads.
--
-- The app reaches the database through Supabase's transaction pooler (and PGlite locally), where LISTEN/NOTIFY and
-- Realtime's per-user policies aren't available, so live updates are read, not pushed: the browser holds one
-- server-sent-events stream per tab, and the server reads, as the viewer, what changed since its cursor. Row-level
-- security (private.can_read_channel) decides every row, so a removed member stops receiving the moment they're
-- removed. This migration adds the change cursor on messages, typing, and presence.

-- ───────────────────────────── the change cursor ─────────────────────────────
-- When a message last changed: posted, edited or deleted. A stream asks for everything changed after its cursor.
alter table public.channel_messages add column changed_at timestamptz not null default clock_timestamp();
create index channel_messages_changed_idx on public.channel_messages (workspace_id, changed_at, id);

create or replace function private.message_changed()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.changed_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function private.message_changed() from public, anon, authenticated;
create trigger channel_messages_changed before update on public.channel_messages
  for each row execute function private.message_changed();

-- ───────────────────────────── typing ─────────────────────────────
-- Who is typing where: one row per person and conversation, refreshed at most every three seconds while they type
-- and cleared when they send. A row older than six seconds means they stopped.
create table public.channel_typing (
  channel_id uuid not null references public.channels (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default clock_timestamp(),
  primary key (channel_id, user_id)
);
create index channel_typing_workspace_idx on public.channel_typing (workspace_id, at);
create index channel_typing_user_idx on public.channel_typing (user_id);

alter table public.channel_typing enable row level security;
revoke all on public.channel_typing from anon, authenticated;
grant select on public.channel_typing to authenticated;
grant all on public.channel_typing to service_role;
create policy channel_typing_select on public.channel_typing for select to authenticated
  using (private.can_read_channel(channel_id));

-- Marks the caller as typing in a conversation they may post in; `typing = false` clears it (on send, on leaving).
create or replace function public.channel_set_typing(channel_id uuid, typing boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not typing then
    delete from public.channel_typing t where t.channel_id = channel_set_typing.channel_id and t.user_id = me;
    return;
  end if;
  if not private.can_post(channel_set_typing.channel_id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  insert into public.channel_typing (channel_id, workspace_id, user_id, at)
  select c.id, c.workspace_id, me, clock_timestamp() from public.channels c where c.id = channel_set_typing.channel_id
  on conflict on constraint channel_typing_pkey do update set at = excluded.at;
end;
$$;
revoke all on function public.channel_set_typing(uuid, boolean) from public, anon;
grant execute on function public.channel_set_typing(uuid, boolean) to authenticated, service_role;

-- ───────────────────────────── presence ─────────────────────────────
-- Active while a tab is in use; away after ten minutes without input or while hidden. A tab reports every thirty
-- seconds; someone not heard from in ninety is away.
create table public.member_presence (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  state text not null check (state in ('active', 'away')),
  seen_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index member_presence_workspace_idx on public.member_presence (workspace_id, seen_at);

alter table public.member_presence enable row level security;
revoke all on public.member_presence from anon, authenticated;
grant select on public.member_presence to authenticated;
grant all on public.member_presence to service_role;
-- Colleagues in the same firm see each other's presence; nothing else about them.
create policy member_presence_select on public.member_presence for select to authenticated
  using (private.is_workspace_member(workspace_id));

create or replace function public.member_report_presence(workspace_id uuid, state text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not private.is_workspace_member(member_report_presence.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  if state not in ('active', 'away') then
    raise exception 'unknown presence' using errcode = '22023';
  end if;
  insert into public.member_presence (workspace_id, user_id, state, seen_at)
  values (member_report_presence.workspace_id, me, member_report_presence.state, clock_timestamp())
  on conflict on constraint member_presence_pkey do update set state = excluded.state, seen_at = excluded.seen_at;
end;
$$;
revoke all on function public.member_report_presence(uuid, text) from public, anon;
grant execute on function public.member_report_presence(uuid, text) to authenticated, service_role;
