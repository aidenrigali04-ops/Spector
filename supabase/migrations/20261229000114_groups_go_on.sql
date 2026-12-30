-- Messages: a group message goes on as a new one. When somebody it was opened with isn't in it anymore, and things have
-- been said in it, opening it again with the same people starts a fresh group. The old one stays as it was for those in
-- it: they read it and search it, nobody posts in it, and it says where the conversation went on. What each had set for
-- it (muted, what notifies them, its section) comes along, and so does what they were writing. A direct message between
-- two people is always the same one.

-- The mark is on the old group, which only those in it can read. The new one says nothing of the old.
alter table public.channels
  add column replaced_by uuid references public.channels (id) deferrable initially deferred,
  add constraint channels_replaced check (replaced_by is null or (kind = 'group_dm' and replaced_by <> id and archived_at is not null));
create unique index channels_replaced_by_idx on public.channels (replaced_by) where replaced_by is not null;

-- One live conversation for the same people.
drop index public.channels_dm_key_idx;
create unique index channels_dm_key_idx on public.channels (workspace_id, dm_key) where dm_key is not null and replaced_by is null;

create or replace function public.channel_open_dm(workspace_id uuid, people uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  who uuid[];
  key text;
  ch uuid;
  was public.channels;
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
  loop
    -- Locked as private.post_message locks it: a message on its way is in it by now, or waits and is refused.
    select c.* into was from public.channels c
    where c.workspace_id = channel_open_dm.workspace_id and c.dm_key = key and c.replaced_by is null for no key update;
    if not found then
      insert into public.channels (workspace_id, kind, dm_key, created_by)
      values (channel_open_dm.workspace_id, case when cardinality(who) > 2 then 'group_dm' else 'dm' end::public.channel_kind, key, me)
      on conflict do nothing returning id into ch;
      exit when ch is not null;
      continue; -- Somebody else has just opened it, or started it afresh.
    end if;
    ch := was.id;
    if was.kind = 'group_dm'
      and exists (select 1 from public.channel_messages m where m.channel_id = was.id)
      and exists (select 1 from unnest(who) p where not exists (select 1 from public.channel_members cm where cm.channel_id = was.id and cm.user_id = p))
    then
      ch := gen_random_uuid();
      update public.channels c set replaced_by = ch, archived_at = now() where c.id = was.id;
      insert into public.channels (id, workspace_id, kind, dm_key, created_by) values (ch, was.workspace_id, 'group_dm', key, me);
      perform private.channel_add_members(ch, who);
      insert into public.channel_prefs (channel_id, user_id, notify, muted, section_id)
      select ch, cp.user_id, cp.notify, cp.muted, cp.section_id from public.channel_prefs cp
      where cp.channel_id = was.id and (cp.notify is not null or cp.muted or cp.section_id is not null);
      -- What they'd begun to write goes there too, all of it from the old one (own_length). A reply stays with its thread.
      update public.message_drafts d set channel_id = ch, own_length = 0
      where d.channel_id = was.id and d.thread_parent_id is null
        and exists (select 1 from public.channel_members cm where cm.channel_id = was.id and cm.user_id = d.user_id);
      -- The old one says so, and a page that's open on it hears of it.
      perform private.channel_line(was.id, 'archived', me, 'started a new group with the same people');
    end if;
    exit;
  end loop;
  -- Someone who left the firm and came back is in a conversation of two again.
  perform private.channel_add_members(ch, who);
  return ch;
end;
$$;

-- The group a group goes on as now, which may itself have gone on.
create or replace function private.group_now(ch uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  with recursive goes (id, step) as (
    select ch, 0
    union all
    select c.replaced_by, g.step + 1 from goes g join public.channels c on c.id = g.id where c.replaced_by is not null
  )
  select g.id from goes g order by g.step desc limit 1;
$$;
revoke all on function private.group_now(uuid) from public, anon, authenticated;

-- 20261228000131's, which also saves what a page still open on the old group has there in the new one.
create or replace function public.message_save_draft(channel_id uuid, text text, mentions jsonb, thread_parent_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch uuid := private.channel_now(message_save_draft.channel_id);
  moved boolean := ch is distinct from message_save_draft.channel_id;
  words text := coalesce(message_save_draft.text, '');
  named jsonb := case when jsonb_typeof(message_save_draft.mentions) = 'array' then message_save_draft.mentions else '[]'::jsonb end;
  own text := '';
  begun public.message_drafts;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- Held, so it isn't merged into another in this moment. When it was, what's written goes where the rest went.
  perform 1 from public.channels c where c.id = ch for key share;
  if not found then
    ch := private.channel_now(message_save_draft.channel_id);
    moved := ch is distinct from message_save_draft.channel_id;
  end if;
  if message_save_draft.thread_parent_id is null then
    -- A group held as whoever starts it afresh holds it: that's done by now, or waits for this.
    perform 1 from public.channels c where c.id = ch and c.kind = 'group_dm' for share;
    ch := private.group_now(ch);
    moved := ch is distinct from message_save_draft.channel_id;
  end if;
  if moved then
    -- What they'd begun in the one it went to stays, and what they're writing in the old one goes after it.
    select * into begun from public.message_drafts d
    where d.user_id = me and d.channel_id = ch and d.thread_parent_id is not distinct from message_save_draft.thread_parent_id;
    if found then
      own := left(begun.text, coalesce(begun.own_length, length(begun.text)));
      named := (select coalesce(jsonb_agg(distinct n), '[]'::jsonb) from jsonb_array_elements(begun.mentions || named) n);
    end if;
  end if;
  if words = '' and own = '' then
    delete from public.message_drafts d
    where d.user_id = me and d.channel_id = ch and d.thread_parent_id is not distinct from message_save_draft.thread_parent_id;
    return;
  end if;
  if not private.can_read_channel(ch) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if message_save_draft.thread_parent_id is not null and not exists (
    select 1 from public.channel_messages m
    where m.id = message_save_draft.thread_parent_id and m.channel_id = ch and m.thread_parent_id is null
  ) then
    raise exception 'That message isn''t there anymore.' using errcode = '22023';
  end if;
  if length(words) > 40000 then
    raise exception 'Messages can be up to 40,000 characters.' using errcode = '22001';
  end if;
  insert into public.message_drafts (user_id, channel_id, workspace_id, thread_parent_id, text, mentions, own_length, updated_at)
  select me, c.id, c.workspace_id, message_save_draft.thread_parent_id,
         left(own || case when own <> '' and words <> '' then E'\n\n' else '' end || words, 40000), named,
         case when moved and words <> '' then length(own) end, now()
  from public.channels c where c.id = ch
  on conflict on constraint message_drafts_one do update
  set text = excluded.text, mentions = excluded.mentions, own_length = excluded.own_length, updated_at = now();
end;
$$;

-- 20261228001033's, which also lists a group that went on as another: until it's read, and until the new one shows.
create or replace function private.my_sidebar()
returns table (
  channel_id uuid, workspace_id uuid, kind public.channel_kind, name text, topic text, client_id uuid, matter_id uuid, is_private boolean,
  unread_count integer, mention_count integer, last_message_at timestamptz, last_read_message_id uuid, dm_members uuid[],
  muted boolean, notify text, section_id uuid
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  return query
  with mine as materialized (
    select c.*, cm.last_read_message_id, nx.id is not null and nx.last_message_at is null and nx.created_by is distinct from me as only_here
    from public.workspace_members wm
    join public.channel_members cm on cm.workspace_id = wm.workspace_id and cm.user_id = wm.user_id
    join public.channels c on c.id = cm.channel_id
    left join public.channels nx on nx.id = c.replaced_by
    where wm.user_id = me
      and (c.archived_at is null or nx.id is not null)
      and (c.kind not in ('dm', 'group_dm') or c.last_message_at is not null or c.created_by = me)
      and private.can_read_channel(c.id)
  )
  select
    c.id, c.workspace_id, c.kind, c.name, c.topic, c.client_id, c.matter_id, c.kind in ('private', 'dm', 'group_dm'),
    case when uf.id is not null then greatest(u.unread, 1) else u.unread end, u.mentions, c.last_message_at, c.last_read_message_id,
    case when c.kind in ('dm', 'group_dm') then
      array(select k.id from unnest(string_to_array(c.dm_key, ':')::uuid[]) k (id) where k.id <> me order by k.id)
    end,
    coalesce(cp.muted, false), cp.notify, cp.section_id
  from mine c
  left join public.channel_prefs cp on cp.channel_id = c.id and cp.user_id = me
  left join public.channel_messages mk on mk.id = c.last_read_message_id
  left join public.channel_messages uf on uf.id = cp.unread_from and uf.deleted_at is null
    and (mk.id is null or (uf.created_at, uf.id) > (mk.created_at, mk.id))
  -- In a muted conversation, @here and @channel don't count.
  cross join lateral (
    select
      count(*)::int as unread,
      count(*) filter (where exists (
        select 1 from public.message_mentions mm
        where mm.message_id = m.id and (mm.member_id = me or (mm.special in ('here', 'channel') and not coalesce(cp.muted, false)))
      ))::int as mentions
    from public.channel_messages m
    where m.channel_id = c.id
      and m.kind = 'message'
      and m.deleted_at is null
      and (m.thread_parent_id is null or m.also_in_channel)
      and m.author_id is distinct from me
      and m.created_at >= coalesce(mk.created_at, '-infinity')
      and (mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id))
  ) u
  where c.archived_at is null or c.only_here or u.unread > 0 or uf.id is not null;
end;
$$;

-- 20261228000131's, which also reads those.
create or replace function public.message_mark_all_read(workspace_id uuid, as_of timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  places jsonb;
  threads jsonb;
begin
  if me is null or not private.is_workspace_member(message_mark_all_read.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  perform private.hold_places(me, message_mark_all_read.workspace_id);
  with newest as (
    select cm.channel_id, cm.last_read_message_id as was, n.id
    from public.channel_members cm
    join public.channels c on c.id = cm.channel_id and (c.archived_at is null or c.replaced_by is not null)
    left join public.channel_messages mk on mk.id = cm.last_read_message_id
    cross join lateral (
      select m.id, m.created_at from public.channel_messages m
      where m.channel_id = c.id and (m.thread_parent_id is null or m.also_in_channel) and m.created_at <= message_mark_all_read.as_of
      order by m.created_at desc, m.id desc limit 1
    ) n
    where cm.user_id = me and cm.workspace_id = message_mark_all_read.workspace_id
      and (mk.id is null or (mk.created_at, mk.id) < (n.created_at, n.id))
      -- Someone walled off since is still in the channel's list: what's said there now isn't theirs to hear of.
      and private.can_read_channel(cm.channel_id)
  ), moved as (
    update public.channel_members cm set last_read_message_id = newest.id, last_read_at = now()
    from newest where cm.channel_id = newest.channel_id and cm.user_id = me
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', newest.channel_id, 'was', newest.was)), '[]'::jsonb) into places from newest;
  with behind as (
    select f.parent_id, f.last_read_at as was, least(p.last_reply_at, message_mark_all_read.as_of) as upto
    from public.thread_follows f join public.channel_messages p on p.id = f.parent_id
    where f.user_id = me and f.workspace_id = message_mark_all_read.workspace_id
      and p.last_reply_at > f.last_read_at and message_mark_all_read.as_of > f.last_read_at
      and private.can_read_channel(p.channel_id)
  ), moved as (
    update public.thread_follows f set last_read_at = behind.upto
    from behind where f.parent_id = behind.parent_id and f.user_id = me
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', behind.parent_id, 'was', behind.was)), '[]'::jsonb) into threads from behind;
  return jsonb_build_object('places', places, 'threads', threads);
end;
$$;

-- 20261228000131's, with the words for a group that went on. A message scheduled for it isn't sent on: it was written for
-- whoever was there.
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
  -- Locked before anything is asked, as whatever changes a channel locks it: someone being taken out of it, or it being
  -- made private, archived or merged into another in this moment, is done by now or waits for this message. What was on
  -- its way to a channel that was merged goes where the rest went.
  select * into c from public.channels x where x.id = ch for no key update;
  if not found then
    select * into c from public.channels x where x.id = private.channel_now(ch) for no key update;
  end if;
  if not found or not private.can_read_channel(c.id) then
    raise exception 'That conversation isn''t open to you.' using errcode = '42501';
  end if;
  if c.replaced_by is not null then
    raise exception 'This conversation goes on in a new group. Send it there.' using errcode = '42501';
  elsif c.archived_at is not null then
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
    where m.id = parent for no key update of r;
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
