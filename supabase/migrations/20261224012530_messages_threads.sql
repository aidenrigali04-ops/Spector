-- M3 Messages, Slice 3: threads, direct messages, statuses, Later, Activity, and tasks from messages
-- (docs/phases/m3-messages.md).
--
-- A reply is a message with a parent, in its parent's conversation, so private.can_read_channel decides it like any
-- other. A reply that wasn't also sent to the conversation stays out of that conversation's list, order, unread count
-- and read marker: whatever reads a conversation's own messages asks for `thread_parent_id is null or also_in_channel`.
--
-- What's personal (the threads you follow, Later, drafts, when you last looked at Activity) is read by its owner alone,
-- and only while the conversation is open to them. Every write goes through a function that runs as the caller and
-- refuses what they may not do.

-- ───────────────────────────── replies ─────────────────────────────
alter table public.channel_messages
  add column thread_parent_id uuid references public.channel_messages (id) on delete cascade,
  add column also_in_channel boolean not null default false,
  -- Kept on the thread's first message: how many replies stand, when the last came, and who wrote the latest ones
  -- (up to three people, the latest first).
  add column reply_count integer not null default 0 check (reply_count >= 0),
  add column last_reply_at timestamptz,
  add column reply_authors uuid[] not null default '{}',
  add constraint channel_messages_also_a_reply check (thread_parent_id is not null or not also_in_channel);
create index channel_messages_thread_idx on public.channel_messages (thread_parent_id, created_at, id) where thread_parent_id is not null;

-- Recounts a thread from its replies. Its first message changes with it, so open conversations redraw the line under it.
create or replace function private.count_replies(root uuid)
returns void language sql security invoker set search_path = '' as $$
  -- Held first, so a reply being stored meanwhile is waited for and then counted.
  select 1 from public.channel_messages p where p.id = root for update;
  update public.channel_messages p
  set reply_count = r.n, last_reply_at = r.latest, reply_authors = r.who
  from (
    select count(*)::int as n, max(m.created_at) as latest,
           array(select x.author_id from public.channel_messages x
                 where x.thread_parent_id = root and x.kind = 'message' and x.deleted_at is null and x.author_id is not null
                 group by x.author_id order by max(x.created_at) desc limit 3) as who
    from public.channel_messages m
    where m.thread_parent_id = root and m.kind = 'message' and m.deleted_at is null
  ) r
  where p.id = root;
$$;
revoke all on function private.count_replies(uuid) from public, anon;
grant execute on function private.count_replies(uuid) to authenticated, service_role;

-- ───────────────────────────── following a thread ─────────────────────────────
-- Who follows a thread, and how far they've read it. A row stays when someone turns its notifications off, so being
-- mentioned again doesn't turn them back on.
create table public.thread_follows (
  parent_id uuid not null references public.channel_messages (id) on delete cascade,
  user_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  following boolean not null default true,
  last_read_at timestamptz not null default clock_timestamp(),
  primary key (parent_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index thread_follows_user_idx on public.thread_follows (workspace_id, user_id);
create index thread_follows_channel_idx on public.thread_follows (channel_id);

alter table public.thread_follows enable row level security;
revoke all on public.thread_follows from anon, authenticated;
grant select on public.thread_follows to authenticated;
grant all on public.thread_follows to service_role;
create policy thread_follows_select on public.thread_follows for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- People who start following a thread now, with everything up to `since` counted as read.
create or replace function private.follow_thread(root public.channel_messages, people uuid[], since timestamptz)
returns void language sql security invoker set search_path = '' as $$
  insert into public.thread_follows (parent_id, user_id, workspace_id, channel_id, last_read_at)
  select root.id, wm.user_id, root.workspace_id, root.channel_id, since
  from public.workspace_members wm
  where wm.workspace_id = root.workspace_id and wm.user_id = any (people)
  on conflict (parent_id, user_id) do nothing;
$$;
revoke all on function private.follow_thread(public.channel_messages, uuid[], timestamptz) from public, anon;
grant execute on function private.follow_thread(public.channel_messages, uuid[], timestamptz) to authenticated, service_role;

-- ───────────────────────────── what a conversation's own messages are ─────────────────────────────
-- @here and @channel reach a conversation, so a reply kept to its thread doesn't carry them.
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
  if k not in ('dm', 'group_dm') and (msg.thread_parent_id is null or msg.also_in_channel) then
    insert into public.message_mentions (message_id, workspace_id, channel_id, special)
    select distinct msg.id, msg.workspace_id, msg.channel_id, n.node -> 'attrs' ->> 'id'
    from jsonb_path_query(msg.body, 'lax $.** ? (@.type == "mention")') n(node)
    where n.node -> 'attrs' ->> 'id' in ('here', 'channel');
  end if;
end;
$$;

-- Joins people to a channel, with their read marker at its newest message so history doesn't count as unread.
create or replace function private.channel_add_members(ch uuid, people uuid[])
returns void language sql security invoker set search_path = '' as $$
  insert into public.channel_members (channel_id, workspace_id, user_id, last_read_message_id, last_read_at)
  select c.id, c.workspace_id, wm.user_id,
         (select m.id from public.channel_messages m
          where m.channel_id = c.id and (m.thread_parent_id is null or m.also_in_channel)
          order by m.created_at desc, m.id desc limit 1),
         now()
  from public.channels c
  join public.workspace_members wm on wm.workspace_id = c.workspace_id and wm.user_id = any (people)
  where c.id = ch
  on conflict (channel_id, user_id) do nothing;
$$;

-- The newest message's time, for the sidebar's order.
create or replace function private.touch_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Once per statement, so a bulk insert (a seed, an import) touches each channel once.
  update public.channels c set last_message_at = greatest(coalesce(c.last_message_at, a.newest), a.newest)
  from (select channel_id, max(created_at) as newest from added
        where kind = 'message' and (thread_parent_id is null or also_in_channel) group by channel_id) a
  where c.id = a.channel_id;
  return null;
end;
$$;

-- Moves your read marker forward to a message. It never moves back.
create or replace function public.channel_mark_read(channel_id uuid, message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.channel_messages;
begin
  select * into target from public.channel_messages m
  where m.id = channel_mark_read.message_id and m.channel_id = channel_mark_read.channel_id
    and (m.thread_parent_id is null or m.also_in_channel);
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

-- Per viewer: each live channel they're in, with unread messages after their read marker (never their own), and
-- mentions of them among those. A direct message nothing has been said in shows only to whoever opened it. Its people
-- are who it was opened with (dm_key), so it stays theirs, and never looks like a note to yourself, once one has left
-- the firm.
create or replace view public.channel_sidebar with (security_invoker = true) as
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
    array(select k.id from unnest(string_to_array(c.dm_key, ':')::uuid[]) k (id) where k.id <> cm.user_id order by k.id)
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
    and (m.thread_parent_id is null or m.also_in_channel)
    and m.author_id is distinct from cm.user_id
    and (mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id))
) u on true
where cm.user_id = (select auth.uid())
  and c.archived_at is null
  and (c.kind not in ('dm', 'group_dm') or c.last_message_at is not null or c.created_by = cm.user_id);

-- ───────────────────────────── posting ─────────────────────────────
-- Posts as the caller: to a conversation, or to a thread in it (`parent`), with files or without. A repeated
-- client_msg_id returns the message already posted. It runs as its caller, so only the functions below reach the tables.
create or replace function private.post_message(ch uuid, doc jsonb, words text, client_key uuid, files uuid[], parent uuid, also boolean)
returns public.channel_messages language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.channels;
  root public.channel_messages;
  msg public.channel_messages;
  n integer;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if client_key is not null then
    select * into msg from public.channel_messages m where m.author_id = me and m.client_msg_id = client_key;
    if found then return msg; end if;
  end if;
  select * into c from public.channels x where x.id = ch;
  if not found or not private.can_read_channel(c.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if c.archived_at is not null then
    raise exception 'This channel is archived.' using errcode = '42501';
  end if;

  if coalesce(cardinality(files), 0) = 0 then
    perform private.check_body(doc, words);
  else
    if cardinality(files) > 10 then raise exception 'Attach from one to ten files.' using errcode = '22023'; end if;
    -- Locked, so a file can't be taken back while it's being sent.
    perform 1 from public.message_files f
    where f.id = any (files) and f.channel_id = c.id and f.uploaded_by = me and f.message_id is null for update;
    get diagnostics n = row_count;
    if n <> cardinality(array(select distinct unnest(files))) then
      raise exception 'A file isn''t ready to send.' using errcode = '22023';
    end if;
    -- Beside a file, the text may be empty.
    if length(coalesce(words, '')) > 40000 then
      raise exception 'Messages can be up to 40,000 characters.' using errcode = '22001';
    end if;
    if doc is null or doc ->> 'type' is distinct from 'doc' then
      raise exception 'A message needs a body.' using errcode = '22023';
    end if;
  end if;

  if parent is not null then
    -- A reply to a reply joins its thread. Locked, so two replies at once are both counted, in the order they came.
    select r.* into root from public.channel_messages m
    join public.channel_messages r on r.id = coalesce(m.thread_parent_id, m.id)
    where m.id = parent for update of r;
    if not found or root.channel_id <> c.id or root.kind <> 'message' then
      raise exception 'That message isn''t there anymore.' using errcode = '22023';
    end if;
    if root.deleted_at is not null and root.reply_count = 0 then
      raise exception 'That message was deleted.' using errcode = '22023';
    end if;
  end if;

  insert into public.channel_messages
    (workspace_id, channel_id, author_id, author_kind, kind, body, body_text, client_msg_id, thread_parent_id, also_in_channel)
  values (c.workspace_id, c.id, me, 'member', 'message', doc, coalesce(words, ''), client_key, root.id, root.id is not null and coalesce(also, false))
  returning * into msg;
  if coalesce(cardinality(files), 0) > 0 then
    update public.message_files f set message_id = msg.id where f.id = any (files);
  end if;
  perform private.record_mentions(msg);
  -- Posting in a channel joins it.
  perform private.channel_add_members(c.id, array[me]);

  if root.id is null then
    -- Your own message is read. A reply leaves the marker alone: the conversation may not be what you're looking at.
    update public.channel_members cm set last_read_message_id = msg.id, last_read_at = now()
    where cm.channel_id = c.id and cm.user_id = me;
    return msg;
  end if;
  -- Whoever started the thread or is mentioned in it follows it from here, and in a direct message everyone does. What
  -- was said before this reply counts as read.
  perform private.follow_thread(
    root,
    array(select mm.member_id from public.message_mentions mm where mm.message_id in (root.id, msg.id) and mm.member_id is not null)
      || root.author_id
      || case when c.kind in ('dm', 'group_dm') then array(select cm.user_id from public.channel_members cm where cm.channel_id = c.id) else '{}'::uuid[] end,
    coalesce(root.last_reply_at, root.created_at)
  );
  -- Its writer follows it, again if they'd stopped, and has read it.
  insert into public.thread_follows as f (parent_id, user_id, workspace_id, channel_id, last_read_at)
  values (root.id, me, c.workspace_id, c.id, msg.created_at)
  on conflict (parent_id, user_id) do update set following = true, last_read_at = greatest(f.last_read_at, excluded.last_read_at);
  perform private.count_replies(root.id);
  return msg;
end;
$$;
revoke all on function private.post_message(uuid, jsonb, text, uuid, uuid[], uuid, boolean) from public, anon;
grant execute on function private.post_message(uuid, jsonb, text, uuid, uuid[], uuid, boolean) to authenticated, service_role;

create or replace function public.message_post(channel_id uuid, body jsonb, body_text text, client_msg_id uuid)
returns public.channel_messages language sql security definer set search_path = '' as $$
  select private.post_message($1, $2, $3, $4, null, null, false);
$$;

create or replace function public.message_post_files(channel_id uuid, body jsonb, body_text text, client_msg_id uuid, file_ids uuid[])
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(cardinality(file_ids), 0) = 0 then raise exception 'Attach from one to ten files.' using errcode = '22023'; end if;
  return private.post_message(channel_id, body, body_text, client_msg_id, file_ids, null, false);
end;
$$;

-- Replies to a message, in its thread; `also_in_channel` shows the reply in the conversation too.
create or replace function public.message_reply(parent_id uuid, body jsonb, body_text text, client_msg_id uuid, file_ids uuid[], also_in_channel boolean)
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  select m.channel_id into ch from public.channel_messages m where m.id = message_reply.parent_id;
  if ch is null or not private.can_read_channel(ch) then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  return private.post_message(ch, body, body_text, client_msg_id, file_ids, message_reply.parent_id, message_reply.also_in_channel);
end;
$$;
revoke all on function public.message_reply(uuid, jsonb, text, uuid, uuid[], boolean) from public, anon;
grant execute on function public.message_reply(uuid, jsonb, text, uuid, uuid[], boolean) to authenticated, service_role;

-- Deletes a message: its row stays, its text moves into its history. Authors delete their own; owners and admins any.
-- A thread keeps its replies when its first message goes.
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
  if msg.thread_parent_id is not null then perform private.count_replies(msg.thread_parent_id); end if;
end;
$$;

-- Changes a message's words, keeping what it said before. Whom an edit mentions in a reply follows its thread, as if the
-- reply had mentioned them from the start.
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
  if msg.thread_parent_id is not null then
    perform private.follow_thread(
      root,
      array(select mm.member_id from public.message_mentions mm where mm.message_id = msg.id and mm.member_id is not null),
      msg.created_at - interval '1 microsecond'
    ) from public.channel_messages root where root.id = msg.thread_parent_id;
  end if;
  return msg;
end;
$$;

-- ───────────────────────────── reading a thread, and marking unread ─────────────────────────────
-- Moves your place in a thread forward to one of its messages.
create or replace function public.thread_mark_read(message_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.channel_messages;
begin
  select * into target from public.channel_messages m where m.id = thread_mark_read.message_id;
  if not found or not private.can_read_channel(target.channel_id) then
    raise exception 'That message isn''t open to you.' using errcode = '42501';
  end if;
  update public.thread_follows f set last_read_at = target.created_at
  where f.parent_id = coalesce(target.thread_parent_id, target.id) and f.user_id = me and f.last_read_at < target.created_at;
end;
$$;
revoke all on function public.thread_mark_read(uuid) from public, anon;
grant execute on function public.thread_mark_read(uuid) to authenticated, service_role;

-- Starts or stops following a thread, by any message in it.
create or replace function public.thread_set_following(message_id uuid, following boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into target from public.channel_messages m where m.id = thread_set_following.message_id;
  if not found or not private.can_read_channel(target.channel_id) or target.kind <> 'message' then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  insert into public.thread_follows as f (parent_id, user_id, workspace_id, channel_id, following)
  values (coalesce(target.thread_parent_id, target.id), me, target.workspace_id, target.channel_id, thread_set_following.following)
  on conflict (parent_id, user_id) do update set following = excluded.following;
end;
$$;
revoke all on function public.thread_set_following(uuid, boolean) from public, anon;
grant execute on function public.thread_set_following(uuid, boolean) to authenticated, service_role;

-- Marks a message and what came after it unread: in its thread, or in the conversation it shows in.
create or replace function public.message_mark_unread(message_id uuid, in_thread boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into target from public.channel_messages m where m.id = message_mark_unread.message_id;
  if not found or not private.can_read_channel(target.channel_id) then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  if target.thread_parent_id is not null and (in_thread or not target.also_in_channel) then
    insert into public.thread_follows as f (parent_id, user_id, workspace_id, channel_id, last_read_at)
    values (target.thread_parent_id, me, target.workspace_id, target.channel_id, target.created_at - interval '1 microsecond')
    on conflict (parent_id, user_id) do update set following = true, last_read_at = excluded.last_read_at;
    return;
  end if;
  update public.channel_members cm
  set last_read_at = now(), last_read_message_id = (
    select b.id from public.channel_messages b
    where b.channel_id = target.channel_id and (b.thread_parent_id is null or b.also_in_channel)
      and (b.created_at, b.id) < (target.created_at, target.id)
    order by b.created_at desc, b.id desc limit 1
  )
  where cm.channel_id = target.channel_id and cm.user_id = me;
  if not found then
    raise exception 'You''re not in this channel yet, so nothing in it counts as unread. Post in it to join.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.message_mark_unread(uuid, boolean) from public, anon;
grant execute on function public.message_mark_unread(uuid, boolean) to authenticated, service_role;

-- ───────────────────────────── drafts for threads ─────────────────────────────
-- A person has one draft for a conversation, and one for each of its threads.
alter table public.message_drafts drop constraint message_drafts_pkey;
alter table public.message_drafts
  add column id uuid primary key default gen_random_uuid(),
  add column thread_parent_id uuid references public.channel_messages (id) on delete cascade,
  add constraint message_drafts_one unique nulls not distinct (user_id, channel_id, thread_parent_id);
create index message_drafts_thread_idx on public.message_drafts (thread_parent_id) where thread_parent_id is not null;

-- Saves the caller's draft for a conversation, or for a thread in it; empty text deletes it.
drop function public.message_save_draft(uuid, text, jsonb);
create function public.message_save_draft(channel_id uuid, text text, mentions jsonb, thread_parent_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if coalesce(message_save_draft.text, '') = '' then
    delete from public.message_drafts d
    where d.user_id = me and d.channel_id = message_save_draft.channel_id
      and d.thread_parent_id is not distinct from message_save_draft.thread_parent_id;
    return;
  end if;
  if not private.can_read_channel(message_save_draft.channel_id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if message_save_draft.thread_parent_id is not null and not exists (
    select 1 from public.channel_messages m
    where m.id = message_save_draft.thread_parent_id and m.channel_id = message_save_draft.channel_id and m.thread_parent_id is null
  ) then
    raise exception 'That message isn''t there anymore.' using errcode = '22023';
  end if;
  if length(message_save_draft.text) > 40000 then
    raise exception 'Messages can be up to 40,000 characters.' using errcode = '22001';
  end if;
  insert into public.message_drafts (user_id, channel_id, workspace_id, thread_parent_id, text, mentions, updated_at)
  select me, c.id, c.workspace_id, message_save_draft.thread_parent_id, message_save_draft.text,
         case when jsonb_typeof(message_save_draft.mentions) = 'array' then message_save_draft.mentions else '[]'::jsonb end, now()
  from public.channels c where c.id = message_save_draft.channel_id
  on conflict on constraint message_drafts_one do update set text = excluded.text, mentions = excluded.mentions, updated_at = now();
end;
$$;
revoke all on function public.message_save_draft(uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.message_save_draft(uuid, text, jsonb, uuid) to authenticated, service_role;

-- ───────────────────────────── direct messages ─────────────────────────────
-- Opens the caller's conversation with these people, the one there already or a new one: one other person is a direct
-- message, two to eight a group, no one but themselves a note. Everyone in it is in the firm.
create or replace function public.channel_open_dm(workspace_id uuid, people uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  who uuid[];
  key text;
  ch uuid;
begin
  if me is null or not private.is_workspace_member(channel_open_dm.workspace_id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  who := array(select distinct p from unnest(coalesce(people, '{}'::uuid[]) || me) p where p is not null order by p);
  if cardinality(who) > 9 then
    raise exception 'A group message can have up to nine people, you included.' using errcode = '22023';
  end if;
  if (select count(*) from public.workspace_members wm where wm.workspace_id = channel_open_dm.workspace_id and wm.user_id = any (who)) <> cardinality(who) then
    raise exception 'Everyone in a direct message has to be in your firm.' using errcode = '22023';
  end if;
  key := array_to_string(who, ':');
  insert into public.channels (workspace_id, kind, dm_key, created_by)
  values (channel_open_dm.workspace_id, case when cardinality(who) > 2 then 'group_dm' else 'dm' end::public.channel_kind, key, me)
  on conflict do nothing returning id into ch;
  if ch is null then
    select c.id into ch from public.channels c where c.workspace_id = channel_open_dm.workspace_id and c.dm_key = key;
  end if;
  -- Someone who left the firm and came back is in it again.
  perform private.channel_add_members(ch, who);
  return ch;
end;
$$;
revoke all on function public.channel_open_dm(uuid, uuid[]) from public, anon;
grant execute on function public.channel_open_dm(uuid, uuid[]) to authenticated, service_role;

-- ───────────────────────────── statuses ─────────────────────────────
-- What a person's colleagues see beside their name, until it clears; and whether they've set themselves as away.
create table public.member_status (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  emoji text check (length(emoji) between 1 and 16 and emoji !~ '[[:alnum:][:space:]<>&"'']'),
  text text check (length(btrim(text)) between 1 and 100),
  clears_at timestamptz,
  away boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

alter table public.member_status enable row level security;
revoke all on public.member_status from anon, authenticated;
grant select on public.member_status to authenticated;
grant all on public.member_status to service_role;
create policy member_status_select on public.member_status for select to authenticated
  using (private.is_workspace_member(workspace_id));

-- Sets the caller's status; no emoji and no text clears it.
create or replace function public.member_set_status(workspace_id uuid, emoji text, text text, clears_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  words text := nullif(btrim(coalesce(member_set_status.text, '')), '');
begin
  if me is null or not private.is_workspace_member(member_set_status.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  if length(words) > 100 then raise exception 'A status can be up to 100 characters.' using errcode = '22001'; end if;
  if member_set_status.clears_at <= now() then raise exception 'That time has passed. Choose another.' using errcode = '22023'; end if;
  insert into public.member_status as s (workspace_id, user_id, emoji, text, clears_at)
  values (member_set_status.workspace_id, me, nullif(member_set_status.emoji, ''), words,
          case when words is not null or nullif(member_set_status.emoji, '') is not null then member_set_status.clears_at end)
  on conflict on constraint member_status_pkey
  do update set emoji = excluded.emoji, text = excluded.text, clears_at = excluded.clears_at, updated_at = now();
end;
$$;
revoke all on function public.member_set_status(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.member_set_status(uuid, text, text, timestamptz) to authenticated, service_role;

create or replace function public.member_set_away(workspace_id uuid, away boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not private.is_workspace_member(member_set_away.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  insert into public.member_status as s (workspace_id, user_id, away)
  values (member_set_away.workspace_id, me, coalesce(member_set_away.away, false))
  on conflict on constraint member_status_pkey do update set away = excluded.away, updated_at = now();
end;
$$;
revoke all on function public.member_set_away(uuid, boolean) from public, anon;
grant execute on function public.member_set_away(uuid, boolean) to authenticated, service_role;

-- ───────────────────────────── Later ─────────────────────────────
create table public.saved_messages (
  user_id uuid not null references auth.users (id) on delete cascade,
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  state text not null default 'in_progress' check (state in ('in_progress', 'archived', 'completed')),
  -- Due once it has passed. Only what's in progress is still to be reminded about.
  remind_at timestamptz,
  saved_at timestamptz not null default now(),
  primary key (user_id, message_id),
  constraint saved_messages_reminder check (remind_at is null or state = 'in_progress')
);
create index saved_messages_message_idx on public.saved_messages (message_id);
create index saved_messages_workspace_idx on public.saved_messages (workspace_id, user_id, saved_at desc);
create index saved_messages_channel_idx on public.saved_messages (channel_id);
create index saved_messages_due_idx on public.saved_messages (user_id, remind_at) where remind_at is not null;

alter table public.saved_messages enable row level security;
revoke all on public.saved_messages from anon, authenticated;
grant select on public.saved_messages to authenticated;
grant all on public.saved_messages to service_role;
create policy saved_messages_select on public.saved_messages for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- Puts a message in the caller's Later, moves it between In progress, Archived and Completed, or (no state) takes it out.
create or replace function public.message_save(message_id uuid, state text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if message_save.state is null then
    delete from public.saved_messages s where s.user_id = me and s.message_id = message_save.message_id;
    return;
  end if;
  if message_save.state not in ('in_progress', 'archived', 'completed') then
    raise exception 'unknown state' using errcode = '22023';
  end if;
  select * into msg from public.channel_messages m where m.id = message_save.message_id;
  if not found or not private.can_read_channel(msg.channel_id) or msg.kind <> 'message' then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  insert into public.saved_messages as s (user_id, message_id, workspace_id, channel_id, state)
  values (me, msg.id, msg.workspace_id, msg.channel_id, message_save.state)
  on conflict on constraint saved_messages_pkey
  do update set state = excluded.state, remind_at = case when excluded.state = 'in_progress' then s.remind_at end;
end;
$$;
revoke all on function public.message_save(uuid, text) from public, anon;
grant execute on function public.message_save(uuid, text) to authenticated, service_role;

-- Reminds the caller about a message at a time, saving it for later; no time takes the reminder off.
create or replace function public.message_remind(message_id uuid, remind_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if message_remind.remind_at is null then
    update public.saved_messages s set remind_at = null where s.user_id = me and s.message_id = message_remind.message_id;
    return;
  end if;
  if message_remind.remind_at < now() or message_remind.remind_at > now() + interval '366 days' then
    raise exception 'Pick a time from now to a year ahead.' using errcode = '22023';
  end if;
  perform public.message_save(message_remind.message_id, 'in_progress');
  update public.saved_messages s set remind_at = message_remind.remind_at where s.user_id = me and s.message_id = message_remind.message_id;
end;
$$;
revoke all on function public.message_remind(uuid, timestamptz) from public, anon;
grant execute on function public.message_remind(uuid, timestamptz) to authenticated, service_role;

-- ───────────────────────────── Activity ─────────────────────────────
-- A person's own settings for Messages in a firm. So far, when they last looked at Activity; someone who never has is
-- up to date with what came before they joined.
create table public.message_prefs (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  activity_seen_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

alter table public.message_prefs enable row level security;
revoke all on public.message_prefs from anon, authenticated;
grant select on public.message_prefs to authenticated;
grant all on public.message_prefs to service_role;
create policy message_prefs_select on public.message_prefs for select to authenticated
  using (user_id = (select auth.uid()) and private.is_workspace_member(workspace_id));

create or replace function public.message_see_activity(workspace_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not private.is_workspace_member(message_see_activity.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  insert into public.message_prefs (workspace_id, user_id) values (message_see_activity.workspace_id, me)
  on conflict on constraint message_prefs_pkey do update set activity_seen_at = now();
end;
$$;
revoke all on function public.message_see_activity(uuid) from public, anon;
grant execute on function public.message_see_activity(uuid) to authenticated, service_role;

-- Everyone here already starts from today: what was said before Activity existed isn't news.
insert into public.message_prefs (workspace_id, user_id)
select wm.workspace_id, wm.user_id from public.workspace_members wm on conflict do nothing;

-- ───────────────────────────── tasks from messages ─────────────────────────────
-- A task made from a message, or linked to it. It keeps the version of the message it was made from (when it was last
-- edited, or else posted) and who linked it. Never a direct message's: those are tied to nothing. `shared` marks the
-- reply that told the thread, which holds only this reference; its card is drawn for each reader from the task itself.
create table public.message_tasks (
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  task_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  message_version timestamptz not null,
  shared boolean not null default false,
  linked_by uuid references auth.users (id) on delete set null,
  linked_at timestamptz not null default now(),
  primary key (message_id, task_id),
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete cascade
);
create index message_tasks_task_idx on public.message_tasks (task_id, workspace_id);
create index message_tasks_workspace_idx on public.message_tasks (workspace_id);
create index message_tasks_channel_idx on public.message_tasks (channel_id);
create index message_tasks_linked_by_idx on public.message_tasks (linked_by);

alter table public.message_tasks enable row level security;
revoke all on public.message_tasks from anon, authenticated;
grant select on public.message_tasks to authenticated;
grant all on public.message_tasks to service_role;
-- For someone who may read the conversation and open the task (the tasks' own policy decides that part).
create policy message_tasks_select on public.message_tasks for select to authenticated
  using (private.can_read_channel(channel_id) and exists (select 1 from public.tasks t where t.id = task_id));

-- Whether the caller may open a task: what the tasks' own policy asks.
create or replace function private.can_see_task(task uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tasks t
    where t.id = task and t.deleted_at is null
      and private.can_see_linked(t.workspace_id, t.client_id, t.matter_id)
      and (t.person_id is null or private.can_read_person(t.person_id))
  );
$$;
revoke all on function private.can_see_task(uuid) from public, anon;
grant execute on function private.can_see_task(uuid) to authenticated, service_role;

-- How many of these people couldn't open a task; with a channel, of those among them who read that channel. Each check
-- is made as the person themselves, so it answers what their own reads would. Only for a task the caller may open.
create or replace function private.task_hidden_from(task uuid, people uuid[], ch uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  claims text := current_setting('request.jwt.claims', true);
  sub text := current_setting('request.jwt.claim.sub', true);
  who uuid;
  n integer := 0;
begin
  if not private.can_see_task(task) then
    raise exception 'That task isn''t there anymore.' using errcode = '42501';
  end if;
  foreach who in array coalesce(people, '{}'::uuid[]) loop
    perform set_config('request.jwt.claim.sub', who::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::text, true);
    if (ch is null or private.can_read_channel(ch)) and not private.can_see_task(task) then n := n + 1; end if;
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return n;
end;
$$;
revoke all on function private.task_hidden_from(uuid, uuid[], uuid) from public, anon;
grant execute on function private.task_hidden_from(uuid, uuid[], uuid) to authenticated, service_role;

-- Links a task to a message, once however often it's asked. `seen` is the version of the message the caller was
-- looking at: if it was edited since, they read it again first.
create or replace function public.message_link_task(message_id uuid, task_id uuid, seen timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
  t public.tasks;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- Held while the link is made, so an edit is either seen here or comes after.
  select * into msg from public.channel_messages m where m.id = message_link_task.message_id for update;
  if not found or not private.can_read_channel(msg.channel_id) or msg.kind <> 'message' or msg.deleted_at is not null then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  if exists (select 1 from public.channels c where c.id = msg.channel_id and c.kind in ('dm', 'group_dm')) then
    raise exception 'A direct message can''t be linked to a task.' using errcode = '22023';
  end if;
  if coalesce(msg.edited_at, msg.created_at) is distinct from message_link_task.seen then
    raise exception 'This message was edited. Read it again, then link the task.' using errcode = '22023';
  end if;
  select * into t from public.tasks x where x.id = message_link_task.task_id and x.workspace_id = msg.workspace_id;
  if not found or not private.can_see_task(t.id) then
    raise exception 'That task isn''t there anymore.' using errcode = '42501';
  end if;
  if private.task_hidden_from(t.id, array[t.assignee_id]) > 0 then
    raise exception 'The owner can''t open this task''s client or matter. Pick someone who can.' using errcode = '22023';
  end if;
  insert into public.message_tasks (message_id, task_id, workspace_id, channel_id, message_version, linked_by)
  values (msg.id, t.id, msg.workspace_id, msg.channel_id, coalesce(msg.edited_at, msg.created_at), me)
  on conflict do nothing;
  perform private.message_touch(msg.id);
end;
$$;
revoke all on function public.message_link_task(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.message_link_task(uuid, uuid, timestamptz) to authenticated, service_role;

-- Tells a message's thread about its task, once: a reply that holds a reference and nothing of the task. Refused, with
-- how many it would leave out, unless everyone who reads the conversation may open the task.
create or replace function public.message_share_task(message_id uuid, task_id uuid, client_msg_id uuid)
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  msg public.channel_messages;
  root uuid;
  reply public.channel_messages;
  n integer;
begin
  select * into msg from public.channel_messages m where m.id = message_share_task.message_id;
  if not found or not private.can_read_channel(msg.channel_id) or msg.deleted_at is not null then
    raise exception 'That message isn''t there anymore.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.message_tasks l where l.message_id = msg.id and l.task_id = message_share_task.task_id) then
    raise exception 'Link the task to the message first.' using errcode = '22023';
  end if;
  root := coalesce(msg.thread_parent_id, msg.id);
  -- Held, so two people telling the thread at once leave one reply.
  perform 1 from public.channel_messages m where m.id = root for update;
  select r.* into reply from public.message_tasks l join public.channel_messages r on r.id = l.message_id
  where l.task_id = message_share_task.task_id and l.shared and r.thread_parent_id = root and r.deleted_at is null limit 1;
  if found then return reply; end if;

  n := private.task_hidden_from(message_share_task.task_id, array(select wm.user_id from public.workspace_members wm where wm.workspace_id = msg.workspace_id), msg.channel_id);
  if n > 0 then
    raise exception '%', case when n = 1 then '1 person who reads this channel can''t open the task, so nothing was posted.'
                              else n || ' people who read this channel can''t open the task, so nothing was posted.' end
      using errcode = '22023';
  end if;
  reply := private.post_message(
    msg.channel_id,
    '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Linked a task to this message."}]}]}'::jsonb,
    'Linked a task to this message.', message_share_task.client_msg_id, null, root, false
  );
  insert into public.message_tasks (message_id, task_id, workspace_id, channel_id, message_version, shared, linked_by)
  values (reply.id, message_share_task.task_id, reply.workspace_id, reply.channel_id, reply.created_at, true, me)
  on conflict do nothing;
  return reply;
end;
$$;
revoke all on function public.message_share_task(uuid, uuid, uuid) from public, anon;
grant execute on function public.message_share_task(uuid, uuid, uuid) to authenticated, service_role;
