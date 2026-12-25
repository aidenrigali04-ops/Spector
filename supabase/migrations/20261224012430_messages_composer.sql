-- M3 Messages, Slice 2: the composer and the message (docs/phases/m3-messages.md).
--
-- Reactions, pins, the channel topic, drafts, scheduled sends and attached files. Every table reads through
-- private.can_read_channel, so removing someone from a conversation hides all of it from them at once, and every
-- write goes through a function that runs as the caller and refuses what they may not do.
--
-- A reaction or a pin moves its message's changed_at (the live stream's cursor), so open conversations redraw the
-- message with its reactions and pin state without a separate feed.

-- ───────────────────────────── reactions ─────────────────────────────
create table public.message_reactions (
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null check (length(emoji) between 1 and 16 and emoji !~ '[[:alnum:][:space:]<>&"'']'),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index message_reactions_workspace_idx on public.message_reactions (workspace_id);
create index message_reactions_channel_idx on public.message_reactions (channel_id);
create index message_reactions_user_idx on public.message_reactions (user_id, created_at desc);

alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated;
grant select on public.message_reactions to authenticated;
grant all on public.message_reactions to service_role;
create policy message_reactions_select on public.message_reactions for select to authenticated
  using (private.can_read_channel(channel_id));

-- Moves a message's live cursor (its changed_at trigger does the rest).
create or replace function private.message_touch(msg uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.channel_messages set changed_at = clock_timestamp() where id = msg;
$$;
revoke all on function private.message_touch(uuid) from public, anon;
grant execute on function private.message_touch(uuid) to authenticated, service_role;

-- Adds (`on`) or removes the caller's reaction. Reacting needs the conversation open to post in; a deleted message
-- takes no new reactions.
create or replace function public.message_react(message_id uuid, emoji text, "on" boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into msg from public.channel_messages m where m.id = message_react.message_id;
  if not found or not private.can_read_channel(msg.channel_id) then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  if "on" then
    if not private.can_post(msg.channel_id) then
      raise exception 'This channel is archived.' using errcode = '42501';
    end if;
    if msg.deleted_at is not null or msg.kind <> 'message' then
      raise exception 'That message isn''t there anymore.' using errcode = '22023';
    end if;
    insert into public.message_reactions (message_id, workspace_id, channel_id, user_id, emoji)
    values (msg.id, msg.workspace_id, msg.channel_id, me, message_react.emoji)
    on conflict do nothing;
  else
    delete from public.message_reactions r where r.message_id = msg.id and r.user_id = me and r.emoji = message_react.emoji;
  end if;
  perform private.message_touch(msg.id);
end;
$$;
revoke all on function public.message_react(uuid, text, boolean) from public, anon;
grant execute on function public.message_react(uuid, text, boolean) to authenticated, service_role;

-- ───────────────────────────── pins ─────────────────────────────
create table public.message_pins (
  message_id uuid primary key references public.channel_messages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  pinned_by uuid references auth.users (id) on delete set null,
  pinned_at timestamptz not null default now()
);
create index message_pins_workspace_idx on public.message_pins (workspace_id);
create index message_pins_channel_idx on public.message_pins (channel_id, pinned_at desc);
create index message_pins_pinned_by_idx on public.message_pins (pinned_by);

alter table public.message_pins enable row level security;
revoke all on public.message_pins from anon, authenticated;
grant select on public.message_pins to authenticated;
grant all on public.message_pins to service_role;
create policy message_pins_select on public.message_pins for select to authenticated
  using (private.can_read_channel(channel_id));

-- Pins or unpins a message; anyone who may post in the conversation may. A deleted message can't be pinned.
create or replace function public.message_pin(message_id uuid, pinned boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into msg from public.channel_messages m where m.id = message_pin.message_id;
  if not found or not private.can_read_channel(msg.channel_id) then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  if not private.can_post(msg.channel_id) then
    raise exception 'This channel is archived.' using errcode = '42501';
  end if;
  if pinned then
    if msg.deleted_at is not null or msg.kind <> 'message' then
      raise exception 'That message isn''t there anymore.' using errcode = '22023';
    end if;
    insert into public.message_pins (message_id, workspace_id, channel_id, pinned_by)
    values (msg.id, msg.workspace_id, msg.channel_id, me) on conflict do nothing;
  else
    delete from public.message_pins p where p.message_id = msg.id;
  end if;
  perform private.message_touch(msg.id);
end;
$$;
revoke all on function public.message_pin(uuid, boolean) from public, anon;
grant execute on function public.message_pin(uuid, boolean) to authenticated, service_role;

-- A deleted message drops its pin (its reactions stay in the record, as its text does in message_edits).
create or replace function private.unpin_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.message_pins where message_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.unpin_deleted() from public, anon, authenticated;
create trigger channel_messages_unpin_deleted after update of deleted_at on public.channel_messages
  for each row execute function private.unpin_deleted();

-- ───────────────────────────── topic ─────────────────────────────
-- Sets a channel's topic (up to 250 characters; empty clears it) and leaves a line in the channel. Not in a direct
-- message, and not in an archived channel.
create or replace function public.channel_set_topic(channel_id uuid, topic text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch public.channels;
  t text := nullif(btrim(coalesce(channel_set_topic.topic, '')), '');
  who text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into ch from public.channels c where c.id = channel_set_topic.channel_id;
  if not found or not private.can_post(ch.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if ch.kind in ('dm', 'group_dm') then
    raise exception 'Direct messages don''t have a topic.' using errcode = '22023';
  end if;
  if length(coalesce(t, '')) > 250 then
    raise exception 'A topic can be up to 250 characters.' using errcode = '22001';
  end if;
  if t is not distinct from ch.topic then return; end if;
  update public.channels set topic = t where id = ch.id;
  select coalesce(nullif(p.display_name, ''), p.email, 'Someone') into who from public.profiles p where p.id = me;
  perform private.channel_system_line(ch.id, 'topic',
    case when t is null then coalesce(who, 'Someone') || ' cleared the topic'
         else coalesce(who, 'Someone') || ' set the topic: ' || t end);
end;
$$;
revoke all on function public.channel_set_topic(uuid, text) from public, anon;
grant execute on function public.channel_set_topic(uuid, text) to authenticated, service_role;

-- ───────────────────────────── drafts ─────────────────────────────
-- One draft per person and conversation: what they typed (markup) and the people they picked to mention. Only its
-- writer sees it, and only while the conversation is open to them.
create table public.message_drafts (
  user_id uuid not null references auth.users (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  text text not null check (length(text) between 1 and 40000),
  mentions jsonb not null default '[]'::jsonb check (jsonb_typeof(mentions) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);
create index message_drafts_channel_idx on public.message_drafts (channel_id);
create index message_drafts_workspace_idx on public.message_drafts (workspace_id, user_id, updated_at desc);

alter table public.message_drafts enable row level security;
revoke all on public.message_drafts from anon, authenticated;
grant select on public.message_drafts to authenticated;
grant all on public.message_drafts to service_role;
create policy message_drafts_select on public.message_drafts for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- Saves the caller's draft for a conversation; empty text deletes it.
create or replace function public.message_save_draft(channel_id uuid, text text, mentions jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if coalesce(message_save_draft.text, '') = '' then
    delete from public.message_drafts d where d.user_id = me and d.channel_id = message_save_draft.channel_id;
    return;
  end if;
  if not private.can_read_channel(message_save_draft.channel_id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if length(message_save_draft.text) > 40000 then
    raise exception 'Messages can be up to 40,000 characters.' using errcode = '22001';
  end if;
  insert into public.message_drafts (user_id, channel_id, workspace_id, text, mentions, updated_at)
  select me, c.id, c.workspace_id, message_save_draft.text,
         case when jsonb_typeof(message_save_draft.mentions) = 'array' then message_save_draft.mentions else '[]'::jsonb end, now()
  from public.channels c where c.id = message_save_draft.channel_id
  on conflict on constraint message_drafts_pkey do update set text = excluded.text, mentions = excluded.mentions, updated_at = now();
end;
$$;
revoke all on function public.message_save_draft(uuid, text, jsonb) from public, anon;
grant execute on function public.message_save_draft(uuid, text, jsonb) to authenticated, service_role;

-- ───────────────────────────── scheduled sends ─────────────────────────────
-- A message waiting for its time. It's sent as its author, through message_post, so it's refused then if the
-- conversation closed to them meanwhile (the refusal is kept on the row).
create table public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  body jsonb not null,
  body_text text not null check (length(body_text) between 1 and 40000),
  send_at timestamptz not null,
  created_at timestamptz not null default now(),
  sent_message_id uuid references public.channel_messages (id) on delete set null,
  sent_at timestamptz,
  canceled_at timestamptz,
  failure text check (failure is null or length(failure) <= 300)
);
create index scheduled_messages_due_idx on public.scheduled_messages (send_at) where sent_at is null and canceled_at is null and failure is null;
create index scheduled_messages_author_idx on public.scheduled_messages (author_id, send_at);
create index scheduled_messages_workspace_idx on public.scheduled_messages (workspace_id);
create index scheduled_messages_channel_idx on public.scheduled_messages (channel_id);
create index scheduled_messages_sent_idx on public.scheduled_messages (sent_message_id);

alter table public.scheduled_messages enable row level security;
revoke all on public.scheduled_messages from anon, authenticated;
grant select on public.scheduled_messages to authenticated;
grant all on public.scheduled_messages to service_role;
create policy scheduled_messages_select on public.scheduled_messages for select to authenticated
  using (author_id = (select auth.uid()) and private.is_workspace_member(workspace_id));

-- Schedules a message from the caller, at least a minute ahead and at most a year.
create or replace function public.message_schedule(channel_id uuid, body jsonb, body_text text, send_at timestamptz)
returns public.scheduled_messages language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch public.channels;
  row public.scheduled_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into ch from public.channels c where c.id = message_schedule.channel_id;
  if not found or not private.can_post(ch.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  perform private.check_body(body, body_text);
  if send_at < now() + interval '30 seconds' or send_at > now() + interval '366 days' then
    raise exception 'Pick a time from a minute from now to a year ahead.' using errcode = '22023';
  end if;
  insert into public.scheduled_messages (workspace_id, channel_id, author_id, body, body_text, send_at)
  values (ch.workspace_id, ch.id, me, body, body_text, send_at)
  returning * into row;
  return row;
end;
$$;
revoke all on function public.message_schedule(uuid, jsonb, text, timestamptz) from public, anon;
grant execute on function public.message_schedule(uuid, jsonb, text, timestamptz) to authenticated, service_role;

create or replace function public.message_unschedule(scheduled_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  update public.scheduled_messages s set canceled_at = now()
  where s.id = message_unschedule.scheduled_id and s.author_id = me and s.sent_at is null and s.canceled_at is null;
  if not found then raise exception 'That message was already sent or canceled.' using errcode = '22023'; end if;
end;
$$;
revoke all on function public.message_unschedule(uuid) from public, anon;
grant execute on function public.message_unschedule(uuid) to authenticated, service_role;

-- Sends one due message as its author. Runs inside the caller's transaction; the author is set for this
-- transaction only, so message_post checks their access, not the caller's.
create or replace function private.deliver_scheduled(sid uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  s public.scheduled_messages;
  msg public.channel_messages;
  mark public.channel_members;
begin
  select * into s from public.scheduled_messages where id = sid and sent_at is null and canceled_at is null and failure is null
    and send_at <= now() for update skip locked;
  if not found then return false; end if;
  -- Posting marks the conversation read up to the new message. The author isn't there now, so what colleagues wrote
  -- since they last looked stays unread.
  select cm.* into mark from public.channel_members cm
  where cm.channel_id = s.channel_id and cm.user_id = s.author_id and exists (
    select 1 from public.channel_messages m
    left join public.channel_messages r on r.id = cm.last_read_message_id
    where m.channel_id = cm.channel_id and m.kind = 'message' and m.author_id is distinct from cm.user_id and m.deleted_at is null
      and (r.id is null or (m.created_at, m.id) > (r.created_at, r.id))
  );
  perform set_config('request.jwt.claims', json_build_object('sub', s.author_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', s.author_id::text, true);
  begin
    msg := public.message_post(s.channel_id, s.body, s.body_text, s.id);
    update public.channel_members cm set last_read_message_id = mark.last_read_message_id, last_read_at = mark.last_read_at
    where cm.channel_id = mark.channel_id and cm.user_id = mark.user_id;
    update public.scheduled_messages set sent_at = now(), sent_message_id = msg.id where id = s.id;
  exception when others then
    -- The database was only busy (a deadlock, a lock, its connections): the message stays due for the next try.
    if sqlstate like '40%' or sqlstate like '53%' or sqlstate like '57%' or sqlstate = '55P03' then return false; end if;
    -- A refusal is worded for people; anything else keeps the database's words to itself.
    update public.scheduled_messages
    set failure = case when sqlstate in ('42501', '22023', '22001') then left(sqlerrm, 300) else 'Something went wrong.' end
    where id = s.id;
  end;
  return true;
end;
$$;
revoke all on function private.deliver_scheduled(uuid) from public, anon;
grant execute on function private.deliver_scheduled(uuid) to authenticated, service_role;

-- The caller's own due messages (Messages calls this while it's open).
create or replace function public.message_send_due()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  sid uuid;
  n integer := 0;
begin
  if me is null then return 0; end if;
  -- Channel by channel, as message_send_all_due goes: a post holds its channel until the transaction ends, so two
  -- sweeps taking channels in different orders would wait for each other. Within one, in the order they were written.
  for sid in select d.id from (
               select s.id, s.channel_id, s.send_at, s.created_at from public.scheduled_messages s
               where s.author_id = me and s.sent_at is null and s.canceled_at is null and s.failure is null and s.send_at <= now()
               order by s.send_at, s.created_at, s.id limit 50
             ) d order by d.channel_id, d.send_at, d.created_at, d.id loop
    if private.deliver_scheduled(sid) then n := n + 1; end if;
  end loop;
  -- Restore the caller for anything after this in the transaction.
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', me::text, true);
  return n;
end;
$$;
revoke all on function public.message_send_due() from public, anon;
grant execute on function public.message_send_due() to authenticated, service_role;

-- Every firm's due messages: the server's alone (pg_cron, each minute).
create or replace function public.message_send_all_due()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  sid uuid;
  n integer := 0;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'Only the server sends every firm''s scheduled messages.' using errcode = 'insufficient_privilege';
  end if;
  for sid in select d.id from (
               select s.id, s.channel_id, s.send_at, s.created_at from public.scheduled_messages s
               where s.sent_at is null and s.canceled_at is null and s.failure is null and s.send_at <= now()
               order by s.send_at, s.created_at, s.id limit 500
             ) d order by d.channel_id, d.send_at, d.created_at, d.id loop
    if private.deliver_scheduled(sid) then n := n + 1; end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.message_send_all_due() from public, anon;
grant execute on function public.message_send_all_due() to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $cron$select cron.schedule('spector-messages-scheduled', '* * * * *', 'select public.message_send_all_due()')$cron$;
  end if;
end $$;

-- Drafts & sent reads a person's own messages, newest first.
create index channel_messages_author_idx on public.channel_messages (author_id, workspace_id, created_at desc)
  where kind = 'message' and deleted_at is null;

-- ───────────────────────────── files ─────────────────────────────
-- An attachment. The database picks its storage path (<workspace>/<channel>/<id>); the server signs the upload
-- and every read after checking the conversation. Attached to one message by its uploader; until then only the
-- uploader sees it.
create table public.message_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  message_id uuid references public.channel_messages (id) on delete cascade,
  uploaded_by uuid references auth.users (id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 255),
  mime text not null check (mime ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$' and length(mime) <= 100),
  size bigint not null check (size between 1 and 52428800),
  width integer check (width is null or width between 1 and 20000),
  height integer check (height is null or height between 1 and 20000),
  storage_path text not null,
  created_at timestamptz not null default now()
);
create index message_files_workspace_idx on public.message_files (workspace_id);
create index message_files_channel_idx on public.message_files (channel_id, created_at desc);
create index message_files_message_idx on public.message_files (message_id);
create index message_files_uploader_idx on public.message_files (uploaded_by);

alter table public.message_files enable row level security;
revoke all on public.message_files from anon, authenticated;
grant select on public.message_files to authenticated;
grant all on public.message_files to service_role;
create policy message_files_select on public.message_files for select to authenticated
  using (
    private.can_read_channel(channel_id)
    and case when message_id is null then uploaded_by = (select auth.uid())
        -- A deleted message takes its files off the screen with its words; the rows and objects stay with the firm.
        else exists (select 1 from public.channel_messages m where m.id = message_id and m.deleted_at is null) end
  );

-- Starts an upload: checks the conversation and the size, and returns the row with its storage path.
create or replace function public.message_file_start(channel_id uuid, name text, mime text, size bigint, width integer, height integer)
returns public.message_files language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch public.channels;
  f public.message_files;
  fid uuid := gen_random_uuid();
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into ch from public.channels c where c.id = message_file_start.channel_id;
  if not found or not private.can_post(ch.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if size > 52428800 then raise exception 'Files can be up to 50 MB.' using errcode = '22001'; end if;
  insert into public.message_files (id, workspace_id, channel_id, uploaded_by, name, mime, size, width, height, storage_path)
  values (fid, ch.workspace_id, ch.id, me, btrim(name), lower(mime), size, width, height,
          ch.workspace_id::text || '/' || ch.id::text || '/' || fid::text)
  returning * into f;
  return f;
end;
$$;
revoke all on function public.message_file_start(uuid, text, text, bigint, integer, integer) from public, anon;
grant execute on function public.message_file_start(uuid, text, text, bigint, integer, integer) to authenticated, service_role;

-- Posts a message with files. The text may be empty when there are files; each file must be the caller's own
-- upload to this conversation, not yet attached.
create or replace function public.message_post_files(channel_id uuid, body jsonb, body_text text, client_msg_id uuid, file_ids uuid[])
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch public.channels;
  msg public.channel_messages;
  n integer;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if client_msg_id is not null then
    select * into msg from public.channel_messages m where m.author_id = me and m.client_msg_id = message_post_files.client_msg_id;
    if found then return msg; end if;
  end if;
  if coalesce(cardinality(file_ids), 0) = 0 or cardinality(file_ids) > 10 then
    raise exception 'Attach from one to ten files.' using errcode = '22023';
  end if;
  select * into ch from public.channels c where c.id = message_post_files.channel_id;
  if not found or not private.can_post(ch.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  -- Locked, so a file can't be taken back while it's being sent.
  select count(*) into n from (
    select 1 from public.message_files f
    where f.id = any (file_ids) and f.channel_id = ch.id and f.uploaded_by = me and f.message_id is null
    for update
  ) ready;
  if n <> cardinality(array(select distinct unnest(file_ids))) then
    raise exception 'A file isn''t ready to send.' using errcode = '22023';
  end if;
  if length(coalesce(body_text, '')) > 40000 then
    raise exception 'Messages can be up to 40,000 characters.' using errcode = '22001';
  end if;
  if body is null or body ->> 'type' is distinct from 'doc' then
    raise exception 'A message needs a body.' using errcode = '22023';
  end if;
  insert into public.channel_messages (workspace_id, channel_id, author_id, author_kind, kind, body, body_text, client_msg_id)
  values (ch.workspace_id, ch.id, me, 'member', 'message', body, coalesce(body_text, ''), client_msg_id)
  returning * into msg;
  update public.message_files f set message_id = msg.id where f.id = any (file_ids);
  perform private.record_mentions(msg);
  perform private.channel_add_members(ch.id, array[me]);
  update public.channel_members cm set last_read_message_id = msg.id, last_read_at = now()
  where cm.channel_id = ch.id and cm.user_id = me;
  return msg;
end;
$$;
revoke all on function public.message_post_files(uuid, jsonb, text, uuid, uuid[]) from public, anon;
grant execute on function public.message_post_files(uuid, jsonb, text, uuid, uuid[]) to authenticated, service_role;

-- Takes back uploads that were never sent: the caller's own among these, and any they left behind a week ago.
-- Returns their storage paths. The server deletes the objects before it commits, so a file it couldn't delete keeps
-- its row and goes with a later call.
create or replace function public.message_files_discard(file_ids uuid[])
returns setof text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return query
    delete from public.message_files f
    where f.uploaded_by = me and f.message_id is null
      and (f.id = any (coalesce(message_files_discard.file_ids, '{}'::uuid[])) or f.created_at < now() - interval '7 days')
    returning f.storage_path;
end;
$$;
revoke all on function public.message_files_discard(uuid[]) from public, anon;
grant execute on function public.message_files_discard(uuid[]) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage')
    and exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets')
  then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('message-files', 'message-files', false, 52428800)
    on conflict (id) do nothing;
  end if;
end;
$$;
