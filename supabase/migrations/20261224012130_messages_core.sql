-- M3 Messages, slice 1, task 1: channels, their members, messages with their edit history, and mentions.
--
-- One function decides every read: private.can_read_channel. The firm channel and open channels are read by
-- every member of the firm; a client's or a matter's channel by whoever may open that client or matter (so a
-- walled matter's channel stays with its team); private channels and direct messages by their members only.
-- Writes go through message_post, message_edit, message_delete and channel_mark_read, which run as the
-- caller and refuse what the caller may not do. Nothing is erased: a delete keeps the row, and every earlier
-- version of a message stays in message_edits, which nobody may change.

create type public.channel_kind as enum ('general', 'client', 'matter', 'open', 'private', 'dm', 'group_dm');
create type public.message_kind as enum ('message', 'joined', 'left', 'topic', 'renamed', 'archived', 'unarchived');
create type public.author_kind as enum ('member', 'spector', 'system');

-- ───────────────────────────── tables ─────────────────────────────
create table public.channels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.channel_kind not null,
  name text check (name is null or name ~ '^[a-z0-9_][a-z0-9_-]{0,79}$'),
  topic text check (topic is null or length(topic) <= 250),
  description text check (description is null or length(description) <= 250),
  client_id uuid references public.clients (id) on delete cascade,
  matter_id uuid references public.matters (id) on delete cascade,
  dm_key text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  last_message_at timestamptz,
  constraint channels_named check ((kind in ('dm', 'group_dm')) = (name is null)),
  constraint channels_dm_key check ((kind in ('dm', 'group_dm')) = (dm_key is not null)),
  constraint channels_client check ((kind = 'client') = (client_id is not null)),
  constraint channels_matter check ((kind = 'matter') = (matter_id is not null))
);
create unique index channels_name_idx on public.channels (workspace_id, name) where name is not null;
create unique index channels_dm_key_idx on public.channels (workspace_id, dm_key) where dm_key is not null;
create unique index channels_general_idx on public.channels (workspace_id) where kind = 'general';
create unique index channels_client_idx on public.channels (client_id) where client_id is not null;
create unique index channels_matter_idx on public.channels (matter_id) where matter_id is not null;
create index channels_created_by_idx on public.channels (created_by);

create table public.channel_members (
  channel_id uuid not null references public.channels (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  role text not null default 'member' check (role in ('member', 'manager')),
  joined_at timestamptz not null default now(),
  last_read_message_id uuid,
  last_read_at timestamptz,
  primary key (channel_id, user_id),
  -- Only members of the firm can be in a channel, and leaving the firm leaves its channels.
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index channel_members_user_idx on public.channel_members (workspace_id, user_id);

create table public.channel_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  author_id uuid references auth.users (id),
  author_kind public.author_kind not null default 'member',
  kind public.message_kind not null default 'message',
  body jsonb not null default '{"type":"doc","content":[]}'::jsonb check (jsonb_typeof(body) = 'object'),
  body_text text not null default '' check (length(body_text) <= 40000),
  search tsvector generated always as (to_tsvector('simple', private.fold(body_text))) stored,
  client_msg_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id),
  constraint channel_messages_author check ((author_kind = 'member') = (author_id is not null))
);
create unique index channel_messages_client_msg_idx on public.channel_messages (author_id, client_msg_id) where client_msg_id is not null;
create index channel_messages_channel_idx on public.channel_messages (channel_id, created_at, id);
create index channel_messages_workspace_idx on public.channel_messages (workspace_id, created_at);
create index channel_messages_search_idx on public.channel_messages using gin (search);
create index channel_messages_deleted_by_idx on public.channel_messages (deleted_by);

alter table public.channel_members
  add constraint channel_members_last_read foreign key (last_read_message_id) references public.channel_messages (id) on delete set null;
create index channel_members_last_read_idx on public.channel_members (last_read_message_id);

-- Every earlier version of a message: what it said before an edit, or before it was deleted.
create table public.message_edits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  body jsonb not null,
  body_text text not null,
  replaced_at timestamptz not null default clock_timestamp(),
  replaced_by uuid not null references auth.users (id),
  reason text not null check (reason in ('edited', 'deleted'))
);
create index message_edits_message_idx on public.message_edits (message_id, replaced_at);
create index message_edits_replaced_by_idx on public.message_edits (replaced_by);
create index message_edits_workspace_idx on public.message_edits (workspace_id);

-- Each person, @here or @channel a message mentions, taken from the body by message_post itself.
create table public.message_mentions (
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  member_id uuid references auth.users (id),
  special text check (special in ('here', 'channel')),
  constraint message_mentions_one check ((member_id is null) <> (special is null))
);
create unique index message_mentions_member_idx on public.message_mentions (message_id, member_id) where member_id is not null;
create unique index message_mentions_special_idx on public.message_mentions (message_id, special) where special is not null;
create index message_mentions_member_lookup_idx on public.message_mentions (member_id, channel_id);
create index message_mentions_channel_idx on public.message_mentions (channel_id);
create index message_mentions_workspace_idx on public.message_mentions (workspace_id);

-- ───────────────────────────── the one access check ─────────────────────────────
create or replace function private.can_read_channel(ch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.channels c
    where c.id = ch
      and private.is_workspace_member(c.workspace_id)
      and case c.kind
        when 'general' then true
        when 'open' then true
        when 'client' then private.can_read_client(c.client_id)
        when 'matter' then private.can_read_matter(c.matter_id)
        else exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = (select auth.uid()))
      end
  );
$$;

-- Posting: readable and not archived. (A private channel is readable only by its members already.)
create or replace function private.can_post(ch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_channel(ch)
     and exists (select 1 from public.channels c where c.id = ch and c.archived_at is null);
$$;

revoke all on function private.can_read_channel(uuid) from public, anon;
revoke all on function private.can_post(uuid) from public, anon;
grant execute on function private.can_read_channel(uuid) to authenticated, service_role;
grant execute on function private.can_post(uuid) to authenticated, service_role;

-- ───────────────────────────── names ─────────────────────────────
-- A channel name from any title: lower case, accents folded, every other run of characters a hyphen.
create or replace function private.channel_slug(t text)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(trim(both '-' from regexp_replace(private.fold(coalesce(t, '')), '[^a-z0-9_]+', '-', 'g')), 80), '');
$$;

-- A record channel's name: its title, then the matter number when taken, then a counter. `self` is skipped,
-- so a rename can keep its own name.
create or replace function private.record_channel_name(ws uuid, title text, num text, self uuid)
returns text language plpgsql stable set search_path = '' as $$
declare
  base text := coalesce(private.channel_slug(title), 'channel');
  candidate text := base;
  n int := 1;
  taken boolean;
begin
  loop
    select exists (
      select 1 from public.channels c where c.workspace_id = ws and c.name = candidate and c.id is distinct from self
    ) into taken;
    exit when not taken;
    if n = 1 and private.channel_slug(num) is not null then
      candidate := left(base, 79 - length(private.channel_slug(num))) || '-' || private.channel_slug(num);
    else
      candidate := left(base, 75) || '-' || (n + 1)::text;
    end if;
    n := n + 1;
  end loop;
  return candidate;
end;
$$;
revoke all on function private.channel_slug(text) from public, anon;
revoke all on function private.record_channel_name(uuid, text, text, uuid) from public, anon;
grant execute on function private.channel_slug(text) to authenticated, service_role;
grant execute on function private.record_channel_name(uuid, text, text, uuid) to authenticated, service_role;

-- ───────────────────────────── bookkeeping ─────────────────────────────
-- The helpers below run as their caller. Members may execute them, as every function here (a call refused by a
-- missing EXECUTE grant crashed the Postgres 17 image: 20261207500000), but a member calling one directly is
-- refused by the table grants inside it; only the definer triggers and write functions reach the tables.
-- Joins people to a channel, with their read marker at its newest message so history doesn't count as unread.
create or replace function private.channel_add_members(ch uuid, people uuid[])
returns void language sql security invoker set search_path = '' as $$
  insert into public.channel_members (channel_id, workspace_id, user_id, last_read_message_id, last_read_at)
  select c.id, c.workspace_id, wm.user_id,
         (select m.id from public.channel_messages m where m.channel_id = c.id order by m.created_at desc, m.id desc limit 1),
         now()
  from public.channels c
  join public.workspace_members wm on wm.workspace_id = c.workspace_id and wm.user_id = any (people)
  where c.id = ch
  on conflict (channel_id, user_id) do nothing;
$$;
revoke all on function private.channel_add_members(uuid, uuid[]) from public, anon;
grant execute on function private.channel_add_members(uuid, uuid[]) to authenticated, service_role;

-- A line the system writes into a channel: archived, unarchived, renamed.
create or replace function private.channel_system_line(ch uuid, k public.message_kind, txt text)
returns void language sql security invoker set search_path = '' as $$
  insert into public.channel_messages (workspace_id, channel_id, author_kind, kind, body_text)
  select c.workspace_id, c.id, 'system', k, txt from public.channels c where c.id = ch;
$$;
revoke all on function private.channel_system_line(uuid, public.message_kind, text) from public, anon;
grant execute on function private.channel_system_line(uuid, public.message_kind, text) to authenticated, service_role;

-- Every firm has #firm-general with all its members in it. (A personal workspace has no colleagues to talk to.)
create or replace function private.open_firm_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  insert into public.channels (workspace_id, kind, name, description, created_by)
  values (new.id, 'general', 'firm-general', 'The whole firm, in one place.', new.created_by)
  on conflict do nothing
  returning id into ch;
  if ch is not null then
    perform private.channel_add_members(ch, array(select user_id from public.workspace_members where workspace_id = new.id));
  end if;
  return null;
end;
$$;
revoke all on function private.open_firm_channel() from public, anon, authenticated;
create trigger workspaces_open_firm_channel after insert on public.workspaces
  for each row when (new.kind = 'org') execute function private.open_firm_channel();

create or replace function private.join_firm_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.channel_add_members(c.id, array[new.user_id])
  from public.channels c where c.workspace_id = new.workspace_id and c.kind = 'general';
  return null;
end;
$$;
revoke all on function private.join_firm_channel() from public, anon, authenticated;
create trigger workspace_members_join_firm_channel after insert on public.workspace_members
  for each row execute function private.join_firm_channel();

-- A client's channel: the client's name, with its responsible attorney in it (its creator until one is set).
create or replace function private.open_client_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  insert into public.channels (workspace_id, kind, name, client_id, created_by, archived_at)
  values (new.workspace_id, 'client', private.record_channel_name(new.workspace_id, new.name, null, null), new.id, new.created_by,
          case when new.deleted_at is not null then now() end)
  returning id into ch;
  perform private.channel_add_members(ch, array_remove(array[coalesce(new.responsible_id, new.created_by), new.originating_id], null));
  return null;
end;
$$;
revoke all on function private.open_client_channel() from public, anon, authenticated;
create trigger clients_open_channel after insert on public.clients
  for each row execute function private.open_client_channel();

-- A matter's channel: the matter's title (with its number when taken), with its lead and originating attorney.
create or replace function private.open_matter_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  insert into public.channels (workspace_id, kind, name, matter_id, created_by, archived_at)
  values (new.workspace_id, 'matter', private.record_channel_name(new.workspace_id, new.name, new.number, null), new.id, new.created_by,
          case when new.status = 'closed' or new.deleted_at is not null then now() end)
  returning id into ch;
  perform private.channel_add_members(ch, array_remove(array[coalesce(new.lead_id, new.created_by), new.originating_id], null));
  return null;
end;
$$;
revoke all on function private.open_matter_channel() from public, anon, authenticated;
create trigger matters_open_channel after insert on public.matters
  for each row execute function private.open_matter_channel();

-- Archives or unarchives a record's channel, with a line saying so.
create or replace function private.set_channel_archived(ch uuid, archived boolean)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if archived then
    update public.channels set archived_at = now() where id = ch and archived_at is null;
    if found then perform private.channel_system_line(ch, 'archived', 'archived this channel'); end if;
  else
    update public.channels set archived_at = null where id = ch and archived_at is not null;
    if found then perform private.channel_system_line(ch, 'unarchived', 'unarchived this channel'); end if;
  end if;
end;
$$;
revoke all on function private.set_channel_archived(uuid, boolean) from public, anon;
grant execute on function private.set_channel_archived(uuid, boolean) to authenticated, service_role;

-- Record channels follow their record: its name, its new attorneys, closing, deleting and restoring.
create or replace function private.follow_client()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  select id into ch from public.channels where client_id = new.id;
  if ch is null then return null; end if;
  if new.name is distinct from old.name then
    update public.channels set name = private.record_channel_name(new.workspace_id, new.name, null, ch) where id = ch;
  end if;
  if new.responsible_id is distinct from old.responsible_id and new.responsible_id is not null then
    perform private.channel_add_members(ch, array[new.responsible_id]);
  end if;
  if (new.deleted_at is null) <> (old.deleted_at is null) then
    perform private.set_channel_archived(ch, new.deleted_at is not null);
  end if;
  return null;
end;
$$;
revoke all on function private.follow_client() from public, anon, authenticated;
create trigger clients_follow_channel after update of name, responsible_id, deleted_at on public.clients
  for each row execute function private.follow_client();

create or replace function private.follow_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  select id into ch from public.channels where matter_id = new.id;
  if ch is null then return null; end if;
  if new.name is distinct from old.name or new.number is distinct from old.number then
    update public.channels set name = private.record_channel_name(new.workspace_id, new.name, new.number, ch) where id = ch;
  end if;
  if new.lead_id is distinct from old.lead_id and new.lead_id is not null then
    perform private.channel_add_members(ch, array[new.lead_id]);
  end if;
  if (new.status = 'closed' or new.deleted_at is not null) <> (old.status = 'closed' or old.deleted_at is not null) then
    perform private.set_channel_archived(ch, new.status = 'closed' or new.deleted_at is not null);
  end if;
  return null;
end;
$$;
revoke all on function private.follow_matter() from public, anon, authenticated;
create trigger matters_follow_channel after update of name, number, lead_id, status, deleted_at on public.matters
  for each row execute function private.follow_matter();

-- The newest message's time, for the sidebar's order.
create or replace function private.touch_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Once per statement, so a bulk insert (a seed, an import) touches each channel once.
  update public.channels c set last_message_at = greatest(coalesce(c.last_message_at, a.newest), a.newest)
  from (select channel_id, max(created_at) as newest from added where kind = 'message' group by channel_id) a
  where c.id = a.channel_id;
  return null;
end;
$$;
revoke all on function private.touch_channel() from public, anon, authenticated;
create trigger channel_messages_touch_channel after insert on public.channel_messages
  referencing new table as added for each statement execute function private.touch_channel();

-- Earlier versions are append-only for everyone.
create or replace function private.message_edits_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Removing a whole firm, client or matter takes its channels, their messages and these with it: that delete
  -- arrives through the foreign keys, one trigger deep. Nothing else may change or remove a row.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'Earlier versions of a message are kept as they are.' using errcode = '42501';
end;
$$;
revoke all on function private.message_edits_append_only() from public, anon, authenticated;
create trigger message_edits_append_only before update or delete on public.message_edits
  for each row execute function private.message_edits_append_only();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.channel_messages enable row level security;
alter table public.message_edits enable row level security;
alter table public.message_mentions enable row level security;

revoke all on public.channels, public.channel_members, public.channel_messages, public.message_edits, public.message_mentions
  from anon, authenticated;
grant select on public.channels, public.channel_members, public.channel_messages, public.message_edits, public.message_mentions
  to authenticated;
grant all on public.channels, public.channel_members, public.channel_messages, public.message_edits, public.message_mentions
  to service_role;

create policy channels_select on public.channels for select to authenticated
  using (private.can_read_channel(id));
create policy channel_members_select on public.channel_members for select to authenticated
  using (private.can_read_channel(channel_id));
create policy channel_messages_select on public.channel_messages for select to authenticated
  using (private.can_read_channel(channel_id));
create policy message_mentions_select on public.message_mentions for select to authenticated
  using (private.can_read_channel(channel_id));
-- Earlier versions: the author, and the firm's owners and admins.
create policy message_edits_select on public.message_edits for select to authenticated
  using (exists (
    select 1 from public.channel_messages m
    where m.id = message_id
      and private.can_read_channel(m.channel_id)
      and (m.author_id = (select auth.uid()) or private.is_workspace_admin(m.workspace_id))
  ));

-- ───────────────────────────── writes ─────────────────────────────
-- The people, @here and @channel a body mentions. @here and @channel mean nothing in a direct message.
create or replace function private.record_mentions(msg public.channel_messages)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  k public.channel_kind;
begin
  select kind into k from public.channels where id = msg.channel_id;
  delete from public.message_mentions where message_id = msg.id;
  insert into public.message_mentions (message_id, workspace_id, channel_id, member_id)
  select distinct msg.id, msg.workspace_id, msg.channel_id, wm.user_id
  from jsonb_path_query(msg.body, 'lax $.** ? (@.type == "mention")') n(node)
  join public.workspace_members wm on wm.workspace_id = msg.workspace_id and wm.user_id::text = n.node -> 'attrs' ->> 'id';
  if k not in ('dm', 'group_dm') then
    insert into public.message_mentions (message_id, workspace_id, channel_id, special)
    select distinct msg.id, msg.workspace_id, msg.channel_id, n.node -> 'attrs' ->> 'id'
    from jsonb_path_query(msg.body, 'lax $.** ? (@.type == "mention")') n(node)
    where n.node -> 'attrs' ->> 'id' in ('here', 'channel');
  end if;
end;
$$;
revoke all on function private.record_mentions(public.channel_messages) from public, anon;
grant execute on function private.record_mentions(public.channel_messages) to authenticated, service_role;

create or replace function private.check_body(p_body jsonb, p_body_text text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_body is null or jsonb_typeof(p_body) <> 'object' or p_body ->> 'type' is distinct from 'doc' then
    raise exception 'A message needs a body.' using errcode = '22023';
  end if;
  if length(coalesce(p_body_text, '')) > 40000 then
    raise exception 'Messages can be up to 40,000 characters.' using errcode = '22001';
  end if;
  if btrim(coalesce(p_body_text, '')) = '' then
    raise exception 'A message can''t be empty.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.check_body(jsonb, text) from public, anon;
grant execute on function private.check_body(jsonb, text) to authenticated, service_role;

-- Posts as the caller. A repeated client_msg_id returns the message already posted.
create or replace function public.message_post(channel_id uuid, body jsonb, body_text text, client_msg_id uuid)
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch public.channels;
  msg public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if client_msg_id is not null then
    select * into msg from public.channel_messages m where m.author_id = me and m.client_msg_id = message_post.client_msg_id;
    if found then return msg; end if;
  end if;
  select * into ch from public.channels c where c.id = message_post.channel_id;
  if not found or not private.can_read_channel(ch.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if ch.archived_at is not null then
    raise exception 'This channel is archived.' using errcode = '42501';
  end if;
  perform private.check_body(body, body_text);

  insert into public.channel_messages (workspace_id, channel_id, author_id, author_kind, kind, body, body_text, client_msg_id)
  values (ch.workspace_id, ch.id, me, 'member', 'message', body, body_text, client_msg_id)
  returning * into msg;
  perform private.record_mentions(msg);
  -- Posting in a channel joins it, with your own message read.
  perform private.channel_add_members(ch.id, array[me]);
  update public.channel_members cm set last_read_message_id = msg.id, last_read_at = now()
  where cm.channel_id = ch.id and cm.user_id = me;
  return msg;
end;
$$;

-- Edits your own message, keeping what it said before.
create or replace function public.message_edit(message_id uuid, body jsonb, body_text text)
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
begin
  select * into msg from public.channel_messages m where m.id = message_edit.message_id for update;
  if not found or not private.can_read_channel(msg.channel_id) then
    raise exception 'That message isn''t open to you.' using errcode = '42501';
  end if;
  if msg.author_id is distinct from me or msg.kind <> 'message' then
    raise exception 'Only the person who wrote a message can edit it.' using errcode = '42501';
  end if;
  if msg.deleted_at is not null then
    raise exception 'That message was deleted.' using errcode = '42501';
  end if;
  if not private.can_post(msg.channel_id) then
    raise exception 'This channel is archived.' using errcode = '42501';
  end if;
  perform private.check_body(body, body_text);
  if msg.body = body then return msg; end if;

  insert into public.message_edits (workspace_id, message_id, body, body_text, replaced_by, reason)
  values (msg.workspace_id, msg.id, msg.body, msg.body_text, me, 'edited');
  update public.channel_messages m
  set body = message_edit.body, body_text = message_edit.body_text, edited_at = clock_timestamp()
  where m.id = msg.id returning * into msg;
  perform private.record_mentions(msg);
  return msg;
end;
$$;

-- Deletes a message: its row stays, its text moves into its history. Authors delete their own; owners and
-- admins any.
create or replace function public.message_delete(message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
begin
  select * into msg from public.channel_messages m where m.id = message_delete.message_id for update;
  if not found or not private.can_read_channel(msg.channel_id) then
    raise exception 'That message isn''t open to you.' using errcode = '42501';
  end if;
  if msg.kind <> 'message' or not (msg.author_id = me or private.is_workspace_admin(msg.workspace_id)) then
    raise exception 'Only the person who wrote a message, or an admin, can delete it.' using errcode = '42501';
  end if;
  if msg.deleted_at is not null then return; end if;

  insert into public.message_edits (workspace_id, message_id, body, body_text, replaced_by, reason)
  values (msg.workspace_id, msg.id, msg.body, msg.body_text, me, 'deleted');
  update public.channel_messages m
  set body = '{"type":"doc","content":[]}'::jsonb, body_text = '', deleted_at = clock_timestamp(), deleted_by = me
  where m.id = msg.id;
  delete from public.message_mentions mm where mm.message_id = msg.id;
end;
$$;

-- Moves your read marker forward to a message. It never moves back.
create or replace function public.channel_mark_read(channel_id uuid, message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.channel_messages;
begin
  select * into target from public.channel_messages m where m.id = channel_mark_read.message_id and m.channel_id = channel_mark_read.channel_id;
  if not found or not private.can_read_channel(target.channel_id) then
    raise exception 'That message isn''t open to you.' using errcode = '42501';
  end if;
  update public.channel_members cm
  set last_read_message_id = target.id, last_read_at = now()
  where cm.channel_id = target.channel_id and cm.user_id = me
    and (cm.last_read_message_id is null or exists (
      select 1 from public.channel_messages r
      where r.id = cm.last_read_message_id and (r.created_at, r.id) < (target.created_at, target.id)
    ));
end;
$$;

revoke all on function public.message_post(uuid, jsonb, text, uuid) from public, anon;
revoke all on function public.message_edit(uuid, jsonb, text) from public, anon;
revoke all on function public.message_delete(uuid) from public, anon;
revoke all on function public.channel_mark_read(uuid, uuid) from public, anon;
grant execute on function public.message_post(uuid, jsonb, text, uuid) to authenticated, service_role;
grant execute on function public.message_edit(uuid, jsonb, text) to authenticated, service_role;
grant execute on function public.message_delete(uuid) to authenticated, service_role;
grant execute on function public.channel_mark_read(uuid, uuid) to authenticated, service_role;

-- ───────────────────────────── the sidebar ─────────────────────────────
-- Per viewer: each live channel they're in, with unread messages after their read marker (never their own),
-- and mentions of them among those.
create view public.channel_sidebar with (security_invoker = true) as
select
  c.id as channel_id,
  c.workspace_id,
  c.kind,
  c.name,
  c.topic,
  c.client_id,
  c.matter_id,
  c.kind in ('private', 'dm', 'group_dm') as is_private,
  coalesce(u.unread_count, 0)::int as unread_count,
  coalesce(u.mention_count, 0)::int as mention_count,
  c.last_message_at,
  cm.last_read_message_id,
  case when c.kind in ('dm', 'group_dm') then
    array(select o.user_id from public.channel_members o where o.channel_id = c.id and o.user_id <> cm.user_id order by o.user_id)
  end as dm_members
from public.channel_members cm
join public.channels c on c.id = cm.channel_id
left join public.channel_messages mk on mk.id = cm.last_read_message_id
left join lateral (
  select
    count(*) as unread_count,
    count(*) filter (where exists (
      select 1 from public.message_mentions mm
      where mm.message_id = m.id and (mm.member_id = cm.user_id or mm.special in ('here', 'channel'))
    )) as mention_count
  from public.channel_messages m
  where m.channel_id = c.id
    and m.kind = 'message'
    and m.deleted_at is null
    and m.author_id is distinct from cm.user_id
    and (mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id))
) u on true
where cm.user_id = (select auth.uid())
  and c.archived_at is null;

revoke all on public.channel_sidebar from anon, authenticated;
grant select on public.channel_sidebar to authenticated;
grant select on public.channel_sidebar to service_role;

-- ───────────────────────────── the firms already here ─────────────────────────────
do $$
declare
  w record;
  c record;
  m record;
begin
  for w in select id, created_by from public.workspaces where kind = 'org' loop
    insert into public.channels (workspace_id, kind, name, description, created_by)
    values (w.id, 'general', 'firm-general', 'The whole firm, in one place.', w.created_by)
    on conflict do nothing;
  end loop;
  insert into public.channel_members (channel_id, workspace_id, user_id)
  select ch.id, ch.workspace_id, wm.user_id
  from public.channels ch join public.workspace_members wm on wm.workspace_id = ch.workspace_id
  where ch.kind = 'general'
  on conflict do nothing;

  for c in select * from public.clients order by created_at, id loop
    insert into public.channels (workspace_id, kind, name, client_id, created_by, archived_at)
    values (c.workspace_id, 'client', private.record_channel_name(c.workspace_id, c.name, null, null), c.id, c.created_by,
            case when c.deleted_at is not null then now() end);
    perform private.channel_add_members((select id from public.channels where client_id = c.id),
      array_remove(array[coalesce(c.responsible_id, c.created_by), c.originating_id], null));
  end loop;

  for m in select * from public.matters order by created_at, id loop
    insert into public.channels (workspace_id, kind, name, matter_id, created_by, archived_at)
    values (m.workspace_id, 'matter', private.record_channel_name(m.workspace_id, m.name, m.number, null), m.id, m.created_by,
            case when m.status = 'closed' or m.deleted_at is not null then now() end);
    perform private.channel_add_members((select id from public.channels where matter_id = m.id),
      array_remove(array[coalesce(m.lead_id, m.created_by), m.originating_id], null));
  end loop;
end $$;
