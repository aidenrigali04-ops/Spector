-- M3 Messages, slice 4: channels people make and look after, the sidebar as each person arranges it, when they're
-- notified, and what a merge of two clients does to their channels.
--
-- As before, every write is a function that checks the caller, and a refusal is worded for people (42501, 22023, 22001).
-- A wall holds for owners and admins too: they manage only what they can open. What a person sets for themselves (levels,
-- mute, sections, preferences) only they can read.

-- ───────────────────────────── names ─────────────────────────────
-- Two public channels never share a name. A private channel, or a record's behind a wall, can have the name of one its
-- maker can't see: saying it's taken would tell them it exists.
drop index public.channels_name_idx;
create index channels_name_idx on public.channels (workspace_id, name) where name is not null;
create unique index channels_public_name_idx on public.channels (workspace_id, name) where kind in ('general', 'open');

-- The name to store for what someone typed, once it's a name and no channel they can see has it.
create or replace function private.free_channel_name(ws uuid, typed text, self uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  slug text := private.channel_slug(typed);
begin
  if slug is null then raise exception 'Give the channel a name, with a letter or a number in it.' using errcode = '22023'; end if;
  if exists (
    select 1 from public.channels c where c.workspace_id = ws and c.name = slug and c.id is distinct from self and private.can_read_channel(c.id)
  ) then
    raise exception 'There''s already a channel called #%.', slug using errcode = '22023';
  end if;
  return slug;
end;
$$;
revoke all on function private.free_channel_name(uuid, text, uuid) from public, anon;
grant execute on function private.free_channel_name(uuid, text, uuid) to authenticated, service_role;

-- ───────────────────────────── what a channel says about itself ─────────────────────────────
create or replace function private.member_label(u uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = u), 'a former member');
$$;

-- A line about someone: what they did, or what `did` did to them, whose id goes in the body so the line can name them
-- as they're called when it's read. Without a person it's Spector's.
create or replace function private.channel_line(ch uuid, k public.message_kind, who uuid, words text, did uuid default null)
returns void language sql security invoker set search_path = '' as $$
  insert into public.channel_messages (workspace_id, channel_id, author_id, author_kind, kind, body, body_text)
  select c.workspace_id, c.id, who, case when who is null then 'system' else 'member' end::public.author_kind, k,
         '{"type":"doc","content":[]}'::jsonb || case when did is null then '{}'::jsonb else jsonb_build_object('by', did) end, words
  from public.channels c where c.id = ch;
$$;
revoke all on function private.member_label(uuid), private.channel_line(uuid, public.message_kind, uuid, text, uuid) from public, anon;
grant execute on function private.member_label(uuid), private.channel_line(uuid, public.message_kind, uuid, text, uuid) to authenticated, service_role;

-- Who was added to a channel, for them: Activity says so.
create index channel_messages_joined_idx on public.channel_messages (author_id, created_at desc) where kind = 'joined';

-- ───────────────────────────── who may do what ─────────────────────────────
-- Managers, and the firm's owners and admins, look after a channel they can open. A record's channel and #firm-general
-- have no managers of their own.
create or replace function private.can_manage_channel(ch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_channel(ch) and exists (
    select 1 from public.channels c
    where c.id = ch and c.kind not in ('dm', 'group_dm') and (
      private.is_workspace_admin(c.workspace_id)
      or (c.kind in ('open', 'private') and exists (
        select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = (select auth.uid()) and m.role = 'manager'
      ))
    )
  );
$$;
revoke all on function private.can_manage_channel(uuid) from public, anon;
grant execute on function private.can_manage_channel(uuid) to authenticated, service_role;

-- Which of these people may open a channel, each asked as themselves: a client's or a matter's channel is open to
-- whoever may open the record. Only about a channel the caller may open.
create or replace function private.channel_readers(ch uuid, people uuid[])
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  claims text := current_setting('request.jwt.claims', true);
  sub text := current_setting('request.jwt.claim.sub', true);
  who uuid;
  may uuid[] := '{}';
begin
  if (select auth.uid()) is not null and not private.can_read_channel(ch) then return may; end if;
  foreach who in array array(select distinct p from unnest(coalesce(people, '{}'::uuid[])) p where p is not null) loop
    perform set_config('request.jwt.claim.sub', who::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who, 'role', 'authenticated')::text, true);
    if private.can_read_channel(ch) then may := may || who; end if;
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return may;
end;
$$;
revoke all on function private.channel_readers(uuid, uuid[]) from public, anon;
grant execute on function private.channel_readers(uuid, uuid[]) to authenticated, service_role;

-- The channel someone means to change, locked, or why they can't. `managing` asks for its managers, owners and admins.
create or replace function private.channel_to_change(ch uuid, managing boolean)
returns public.channels language plpgsql security invoker set search_path = '' as $$
declare
  c public.channels;
begin
  if (select auth.uid()) is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into c from public.channels x where x.id = ch for no key update;
  if not found or not private.can_read_channel(c.id) then
    raise exception 'That channel isn''t open to you.' using errcode = '42501';
  end if;
  if c.kind in ('dm', 'group_dm') then
    raise exception 'That''s for channels, not direct messages.' using errcode = '22023';
  end if;
  if managing and not private.can_manage_channel(c.id) then
    raise exception 'Only the people who manage this channel can do that.' using errcode = '42501';
  end if;
  return c;
end;
$$;
revoke all on function private.channel_to_change(uuid, boolean) from public, anon;
grant execute on function private.channel_to_change(uuid, boolean) to authenticated, service_role;

-- A channel people made always has someone to look after it: when its last manager goes, whoever has been in it longest.
-- A private one nobody is left in is archived.
create or replace function private.keep_managed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.channels c where c.id = old.channel_id and c.kind in ('open', 'private'))
     or exists (select 1 from public.channel_members m where m.channel_id = old.channel_id and m.role = 'manager') then
    return null;
  end if;
  update public.channel_members m set role = 'manager'
  where m.channel_id = old.channel_id
    and m.user_id = (select x.user_id from public.channel_members x where x.channel_id = old.channel_id order by x.joined_at, x.user_id limit 1);
  if not found then
    update public.channels c set archived_at = now() where c.id = old.channel_id and c.kind = 'private' and c.archived_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.keep_managed() from public, anon, authenticated;
create trigger channel_members_keep_managed after delete on public.channel_members
  for each row execute function private.keep_managed();

-- The channels made before this (the demo firm's): whoever made one manages it, or else whoever has been in it longest.
update public.channel_members m set role = 'manager'
from public.channels c
where c.id = m.channel_id and c.kind in ('open', 'private')
  and m.user_id = (select x.user_id from public.channel_members x where x.channel_id = c.id order by x.user_id = c.created_by desc, x.joined_at, x.user_id limit 1);

-- ───────────────────────────── making a channel, joining and leaving ─────────────────────────────
-- Adds people to a channel in `did`'s name (or their own), with a line for each who wasn't in it. Returns who they are.
create or replace function private.bring_in(ch uuid, people uuid[], did uuid)
returns uuid[] language plpgsql security invoker set search_path = '' as $$
declare
  fresh uuid[] := array(
    select wm.user_id from public.channels c
    join public.workspace_members wm on wm.workspace_id = c.workspace_id and wm.user_id = any (people)
    where c.id = ch and not exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = wm.user_id)
    order by array_position(people, wm.user_id)
  );
  who uuid;
begin
  perform private.channel_add_members(ch, fresh);
  foreach who in array fresh loop
    if who = did then perform private.channel_line(ch, 'joined', who, 'joined');
    else perform private.channel_line(ch, 'joined', who, 'was added by ' || private.member_label(did), did);
    end if;
  end loop;
  return fresh;
end;
$$;
revoke all on function private.bring_in(uuid, uuid[], uuid) from public, anon;
grant execute on function private.bring_in(uuid, uuid[], uuid) to authenticated, service_role;

create or replace function public.channel_create(workspace_id uuid, name text, description text, private boolean, people uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  slug text;
  about text := nullif(btrim(coalesce(channel_create.description, '')), '');
  ch uuid;
begin
  if me is null or not private.is_workspace_member(channel_create.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  slug := private.free_channel_name(channel_create.workspace_id, channel_create.name, null);
  if length(about) > 250 then raise exception 'A description can be up to 250 characters.' using errcode = '22001'; end if;
  insert into public.channels (workspace_id, kind, name, description, created_by)
  values (channel_create.workspace_id, case when channel_create.private then 'private' else 'open' end::public.channel_kind, slug, about, me)
  returning id into ch;
  perform private.channel_add_members(ch, array[me]);
  update public.channel_members m set role = 'manager' where m.channel_id = ch and m.user_id = me;
  perform private.bring_in(ch, channel_create.people, me);
  return ch;
exception when unique_violation then
  -- Someone made one by that name in the same moment.
  raise exception 'There''s already a channel called #%.', slug using errcode = '22023';
end;
$$;

create or replace function public.channel_join(channel_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.channels := private.channel_to_change(channel_join.channel_id, false);
begin
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = '42501'; end if;
  perform private.bring_in(c.id, array[(select auth.uid())], (select auth.uid()));
end;
$$;

-- Takes someone out of a channel, and stops its threads for them. The line says who did it when it wasn't them.
create or replace function private.take_out(ch uuid, who uuid, did uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if who = did then perform private.channel_line(ch, 'left', who, 'left');
  else perform private.channel_line(ch, 'left', who, 'was removed by ' || private.member_label(did), did);
  end if;
  delete from public.thread_follows f where f.channel_id = ch and f.user_id = who;
  delete from public.channel_members m where m.channel_id = ch and m.user_id = who;
end;
$$;
revoke all on function private.take_out(uuid, uuid, uuid) from public, anon;
grant execute on function private.take_out(uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.channel_leave(channel_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.channels := private.channel_to_change(channel_leave.channel_id, false);
begin
  if c.kind = 'general' then raise exception 'Everyone in the firm is in #%.', c.name using errcode = '22023'; end if;
  if not exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = me) then return; end if;
  perform private.take_out(c.id, me, me);
end;
$$;

-- Anyone in a channel adds colleagues to it, and so does whoever manages it. A record's channel takes only people who
-- may open the record. Returns who wasn't in it before.
create or replace function public.channel_add(channel_id uuid, people uuid[])
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.channels := private.channel_to_change(channel_add.channel_id, false);
  who uuid[] := array(select distinct p from unnest(coalesce(people, '{}'::uuid[])) p where p is not null);
begin
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = '42501'; end if;
  if not exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = me) and not private.can_manage_channel(c.id) then
    raise exception 'Join the channel to add people to it.' using errcode = '42501';
  end if;
  if (select count(*) from public.workspace_members wm where wm.workspace_id = c.workspace_id and wm.user_id = any (who)) <> cardinality(who) then
    raise exception 'Only people in your firm can be added.' using errcode = '22023';
  end if;
  if c.kind in ('client', 'matter') and cardinality(private.channel_readers(c.id, who)) <> cardinality(who) then
    raise exception 'Only people who can open this % can be in its channel.', c.kind using errcode = '42501';
  end if;
  return private.bring_in(c.id, who, me);
end;
$$;

create or replace function public.channel_remove(channel_id uuid, user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.channels := private.channel_to_change(channel_remove.channel_id, true);
begin
  if c.kind = 'general' then raise exception 'Everyone in the firm is in #%.', c.name using errcode = '22023'; end if;
  if channel_remove.user_id = me then
    perform public.channel_leave(c.id);
    return;
  end if;
  if not exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = channel_remove.user_id) then return; end if;
  perform private.take_out(c.id, channel_remove.user_id, me);
end;
$$;

-- Makes someone in the channel one of its managers, or not anymore. It keeps at least one.
create or replace function public.channel_set_manager(channel_id uuid, user_id uuid, manager boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.channels := private.channel_to_change(channel_set_manager.channel_id, true);
begin
  if c.kind not in ('open', 'private') then
    raise exception 'Owners and admins manage this channel.' using errcode = '22023';
  end if;
  update public.channel_members m set role = case when channel_set_manager.manager then 'manager' else 'member' end
  where m.channel_id = c.id and m.user_id = channel_set_manager.user_id;
  if not found then raise exception 'They aren''t in this channel.' using errcode = '22023'; end if;
  if not exists (select 1 from public.channel_members m where m.channel_id = c.id and m.role = 'manager') then
    raise exception 'A channel needs someone to manage it. Choose someone else first.' using errcode = '22023';
  end if;
end;
$$;

-- ───────────────────────────── a channel's name, topic and description ─────────────────────────────
create or replace function public.channel_rename(channel_id uuid, name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  c public.channels := private.channel_to_change(channel_rename.channel_id, true);
  slug text;
begin
  if c.kind = 'general' then raise exception '#% keeps its name.', c.name using errcode = '22023'; end if;
  if c.kind in ('client', 'matter') then
    raise exception 'This channel has its %''s name. Rename the % and the channel follows.', c.kind, c.kind using errcode = '22023';
  end if;
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = '42501'; end if;
  slug := private.free_channel_name(c.workspace_id, channel_rename.name, c.id);
  if slug = c.name then return slug; end if;
  update public.channels x set name = slug where x.id = c.id;
  perform private.channel_line(c.id, 'renamed', (select auth.uid()), format('renamed the channel from #%s to #%s', c.name, slug));
  return slug;
exception when unique_violation then
  raise exception 'There''s already a channel called #%.', slug using errcode = '22023';
end;
$$;

-- Sets a channel's topic (up to 250 characters; empty clears it) and leaves a line in the channel. Not in a direct
-- message, and not in an archived channel. The line is its setter's, not Spector's, as it was before slice 4.
create or replace function public.channel_set_topic(channel_id uuid, topic text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ch public.channels;
  t text := nullif(btrim(coalesce(channel_set_topic.topic, '')), '');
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
  perform private.channel_line(ch.id, 'topic', me, case when t is null then 'cleared the topic' else 'set the topic: ' || t end);
end;
$$;

create or replace function public.channel_describe(channel_id uuid, description text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.channels := private.channel_to_change(channel_describe.channel_id, false);
  about text := nullif(btrim(coalesce(channel_describe.description, '')), '');
begin
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = '42501'; end if;
  if length(about) > 250 then raise exception 'A description can be up to 250 characters.' using errcode = '22001'; end if;
  if about is not distinct from c.description then return; end if;
  update public.channels x set description = about where x.id = c.id;
  perform private.channel_line(c.id, 'described', (select auth.uid()), case when about is null then 'cleared the description' else 'set the description: ' || about end);
end;
$$;

-- ───────────────────────────── private, and archived ─────────────────────────────
-- From here on only the people in it can open it, or know it's there. There's no way back.
create or replace function public.channel_make_private(channel_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.channels := private.channel_to_change(channel_make_private.channel_id, true);
begin
  if c.kind = 'private' then return; end if;
  if c.kind = 'general' then raise exception 'Everyone in the firm is in #%.', c.name using errcode = '22023'; end if;
  if c.kind in ('client', 'matter') then
    raise exception 'Whoever can open the % can open its channel.', c.kind using errcode = '22023';
  end if;
  if c.archived_at is not null then raise exception 'This channel is archived.' using errcode = '42501'; end if;
  if not exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = me) then
    raise exception 'Join the channel first. Once it''s private, only the people in it can open it.' using errcode = '22023';
  end if;
  update public.channels x set kind = 'private' where x.id = c.id;
  perform private.channel_line(c.id, 'made_private', me, 'made this channel private');
end;
$$;

create or replace function public.channel_archive(channel_id uuid, archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.channels := private.channel_to_change(channel_archive.channel_id, true);
begin
  if c.kind = 'general' then raise exception '#% can''t be archived.', c.name using errcode = '22023'; end if;
  if c.kind in ('client', 'matter') then
    raise exception 'This channel is archived when its % is %.', c.kind, case c.kind when 'matter' then 'closed' else 'deleted' end using errcode = '22023';
  end if;
  if coalesce(channel_archive.archived, false) = (c.archived_at is not null) then return; end if;
  update public.channels x set archived_at = case when channel_archive.archived then now() end where x.id = c.id;
  if channel_archive.archived then perform private.channel_line(c.id, 'archived', (select auth.uid()), 'archived this channel');
  else perform private.channel_line(c.id, 'unarchived', (select auth.uid()), 'unarchived this channel');
  end if;
end;
$$;

revoke all on function public.channel_create(uuid, text, text, boolean, uuid[]), public.channel_join(uuid), public.channel_leave(uuid),
  public.channel_add(uuid, uuid[]), public.channel_remove(uuid, uuid), public.channel_set_manager(uuid, uuid, boolean),
  public.channel_rename(uuid, text), public.channel_describe(uuid, text), public.channel_make_private(uuid), public.channel_archive(uuid, boolean)
  from public, anon;
grant execute on function public.channel_create(uuid, text, text, boolean, uuid[]), public.channel_join(uuid), public.channel_leave(uuid),
  public.channel_add(uuid, uuid[]), public.channel_remove(uuid, uuid), public.channel_set_manager(uuid, uuid, boolean),
  public.channel_rename(uuid, text), public.channel_describe(uuid, text), public.channel_make_private(uuid), public.channel_archive(uuid, boolean)
  to authenticated, service_role;

-- ───────────────────────────── finding one ─────────────────────────────
-- The firm's channels the caller can open, by name and a few at a time, with those whose name begins with the words
-- first. The words are looked for before access is, one channel at a time until there are enough: a firm has a channel
-- for every client and matter. `show` is all, mine, team (made by people), clients, matters or archived.
create or replace function public.channel_find(
  workspace_id uuid, words text, show text, after_name text default null, after_id uuid default null, at_most integer default 50
)
returns table (id uuid, name text, kind public.channel_kind, about text, record text, members integer, joined boolean, archived boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  said text := lower(btrim(coalesce(channel_find.words, '')));
  slug text := coalesce(private.channel_slug(channel_find.words), '');
begin
  if me is null or not private.is_workspace_member(channel_find.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  return query
  select f.id, f.name, f.kind, f.about, f.record,
    case when f.kind in ('general', 'open', 'private') then (select count(*)::integer from public.channel_members m where m.channel_id = f.id) end,
    exists (select 1 from public.channel_members m where m.channel_id = f.id and m.user_id = me),
    f.archived
  from (
    select c.id, c.name, c.kind, coalesce(c.description, c.topic) as about, coalesce(cl.name, mt.name) as record,
      c.archived_at is not null as archived, left(c.name, length(slug)) <> slug as inside
    from public.channels c
    left join public.clients cl on cl.id = c.client_id
    left join public.matters mt on mt.id = c.matter_id
    where c.workspace_id = channel_find.workspace_id and c.name is not null
      and (c.archived_at is not null) = (channel_find.show = 'archived')
      and case channel_find.show
        when 'mine' then exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = me)
        when 'team' then c.kind in ('general', 'open', 'private')
        when 'clients' then c.kind = 'client'
        when 'matters' then c.kind = 'matter'
        else true
      end
      and (said = '' or (slug <> '' and position(slug in c.name) > 0)
        or position(said in lower(concat_ws(' ', c.description, c.topic, cl.name, mt.name, mt.number))) > 0)
      and (channel_find.after_name is null
        or (left(c.name, length(slug)) <> slug, c.name, c.id) > (left(channel_find.after_name, length(slug)) <> slug, channel_find.after_name, channel_find.after_id))
    order by 7, 2, 1
    offset 0
  ) f
  where private.can_read_channel(f.id)
  order by f.inside, f.name, f.id
  limit least(greatest(channel_find.at_most, 1), 100);
end;
$$;
revoke all on function public.channel_find(uuid, text, text, text, uuid, integer) from public, anon;
grant execute on function public.channel_find(uuid, text, text, text, uuid, integer) to authenticated, service_role;

-- Changes when the caller is added to a channel or taken out of one, for their open pages to notice. It says nothing of
-- which: they may not know the one that closed to them.
create or replace function private.my_channels_mark(ws uuid)
returns text language sql stable security definer set search_path = '' as $$
  select count(*) || ' ' || coalesce(max(m.joined_at)::text, '') from public.channel_members m
  where m.user_id = (select auth.uid()) and m.workspace_id = ws;
$$;
revoke all on function private.my_channels_mark(uuid) from public, anon;
grant execute on function private.my_channels_mark(uuid) to authenticated, service_role;

-- A colleague who joins the firm is in #firm-general, which says so once anything has been said there.
create or replace function private.join_firm_channel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch uuid;
begin
  select c.id into ch from public.channels c where c.workspace_id = new.workspace_id and c.kind = 'general';
  if ch is null then return null; end if;
  perform private.channel_add_members(ch, array[new.user_id]);
  if exists (select 1 from public.channel_messages m where m.channel_id = ch and m.kind = 'message') then
    perform private.channel_line(ch, 'joined', new.user_id, 'joined');
  end if;
  return null;
end;
$$;

-- ───────────────────────────── the matter's team ─────────────────────────────
-- Someone added to a matter's team is in its channel from then on, quietly, as its lead is. Someone who leaves it stays
-- in the channel for as long as they may open the matter.
create or replace function private.follow_matter_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.channel_add_members(c.id, array[new.user_id]) from public.channels c where c.matter_id = new.matter_id;
  return null;
end;
$$;
revoke all on function private.follow_matter_team() from public, anon, authenticated;
create trigger matter_team_follow_channel after insert on public.matter_team
  for each row execute function private.follow_matter_team();
-- The teams there are.
do $$
begin
  perform private.channel_add_members(c.id, t.people)
  from (select matter_id, array_agg(user_id) as people from public.matter_team group by matter_id) t
  join public.channels c on c.matter_id = t.matter_id;
end;
$$;

-- ───────────────────────────── the sidebar ─────────────────────────────
-- A person's own sections, in their order.
create table public.sidebar_sections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 40),
  position integer not null,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index sidebar_sections_user_idx on public.sidebar_sections (workspace_id, user_id, position);

-- What a person set for a conversation they're in, until they leave it: when it notifies them (null goes by their own
-- preference), whether it's muted, and which of their sections it's in.
create table public.channel_prefs (
  channel_id uuid not null,
  user_id uuid not null,
  notify text check (notify in ('all', 'mentions', 'nothing')),
  muted boolean not null default false,
  section_id uuid,
  primary key (channel_id, user_id),
  foreign key (channel_id, user_id) references public.channel_members (channel_id, user_id) on delete cascade,
  -- Their own section, and no one else's.
  foreign key (section_id, user_id) references public.sidebar_sections (id, user_id) on delete set null (section_id)
);
create index channel_prefs_user_idx on public.channel_prefs (user_id);
create index channel_prefs_section_idx on public.channel_prefs (section_id, user_id) where section_id is not null;

alter table public.sidebar_sections enable row level security;
alter table public.channel_prefs enable row level security;
revoke all on public.sidebar_sections, public.channel_prefs from anon, authenticated;
grant select on public.sidebar_sections, public.channel_prefs to authenticated;
grant all on public.sidebar_sections, public.channel_prefs to service_role;
create policy sidebar_sections_select on public.sidebar_sections for select to authenticated
  using (user_id = (select auth.uid()) and private.is_workspace_member(workspace_id));
create policy channel_prefs_select on public.channel_prefs for select to authenticated
  using (user_id = (select auth.uid()) and private.can_read_channel(channel_id));

-- The caller's row for a conversation they're in, there to be changed.
create or replace function private.my_channel_prefs(ch uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.can_read_channel(ch) then raise exception 'That conversation isn''t open to you.' using errcode = '42501'; end if;
  insert into public.channel_prefs (channel_id, user_id)
  select m.channel_id, m.user_id from public.channel_members m where m.channel_id = ch and m.user_id = me
  on conflict do nothing;
  if not exists (select 1 from public.channel_prefs p where p.channel_id = ch and p.user_id = me) then
    raise exception 'Join the channel first.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.my_channel_prefs(uuid) from public, anon;
grant execute on function private.my_channel_prefs(uuid) to authenticated, service_role;

create or replace function public.channel_set_notify(channel_id uuid, level text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.my_channel_prefs(channel_set_notify.channel_id);
  update public.channel_prefs p set notify = channel_set_notify.level where p.channel_id = channel_set_notify.channel_id and p.user_id = (select auth.uid());
end;
$$;

create or replace function public.channel_set_muted(channel_id uuid, muted boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.my_channel_prefs(channel_set_muted.channel_id);
  update public.channel_prefs p set muted = channel_set_muted.muted where p.channel_id = channel_set_muted.channel_id and p.user_id = (select auth.uid());
end;
$$;

-- Puts a conversation in one of the caller's sections, or back where it began.
create or replace function public.sidebar_place(channel_id uuid, section_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  perform private.my_channel_prefs(sidebar_place.channel_id);
  if sidebar_place.section_id is not null and not exists (
    select 1 from public.sidebar_sections s join public.channels c on c.workspace_id = s.workspace_id
    where s.id = sidebar_place.section_id and s.user_id = me and c.id = sidebar_place.channel_id
  ) then
    raise exception 'That section isn''t there anymore.' using errcode = '22023';
  end if;
  update public.channel_prefs p set section_id = sidebar_place.section_id where p.channel_id = sidebar_place.channel_id and p.user_id = me;
end;
$$;

-- Names a section, making it (last in their order) when it's new.
create or replace function public.sidebar_save_section(workspace_id uuid, section_id uuid, name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  label text := btrim(coalesce(sidebar_save_section.name, ''));
  found_id uuid;
  held integer;
  last integer;
begin
  if me is null or not private.is_workspace_member(sidebar_save_section.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  if label = '' then raise exception 'Give the section a name.' using errcode = '22023'; end if;
  if length(label) > 40 then raise exception 'A section''s name can be up to 40 characters.' using errcode = '22001'; end if;
  if sidebar_save_section.section_id is not null then
    update public.sidebar_sections s set name = label where s.id = sidebar_save_section.section_id and s.user_id = me returning s.id into found_id;
    if found_id is null then raise exception 'That section isn''t there anymore.' using errcode = '22023'; end if;
    return found_id;
  end if;
  select count(*), coalesce(max(s.position), 0) into held, last from public.sidebar_sections s
  where s.workspace_id = sidebar_save_section.workspace_id and s.user_id = me;
  if held >= 50 then raise exception 'You can have up to 50 sections.' using errcode = '22023'; end if;
  insert into public.sidebar_sections (workspace_id, user_id, name, position)
  values (sidebar_save_section.workspace_id, me, label, last + 1) returning id into found_id;
  return found_id;
end;
$$;

-- What was in it goes back to Channels and Direct messages.
create or replace function public.sidebar_delete_section(section_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.sidebar_sections s where s.id = $1 and s.user_id = (select auth.uid());
$$;

-- Puts the caller's sections in this order; one that isn't in it goes last.
create or replace function public.sidebar_order_sections(workspace_id uuid, section_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.sidebar_sections s set position = o.n
  from (
    select x.id, (row_number() over (order by array_position($2, x.id) nulls last, x.position, x.created_at))::int as n
    from public.sidebar_sections x where x.workspace_id = $1 and x.user_id = (select auth.uid())
  ) o
  where s.id = o.id and s.position is distinct from o.n;
$$;

revoke all on function public.channel_set_notify(uuid, text), public.channel_set_muted(uuid, boolean), public.sidebar_place(uuid, uuid),
  public.sidebar_save_section(uuid, uuid, text), public.sidebar_delete_section(uuid), public.sidebar_order_sections(uuid, uuid[]) from public, anon;
grant execute on function public.channel_set_notify(uuid, text), public.channel_set_muted(uuid, boolean), public.sidebar_place(uuid, uuid),
  public.sidebar_save_section(uuid, uuid, text), public.sidebar_delete_section(uuid), public.sidebar_order_sections(uuid, uuid[]) to authenticated, service_role;

-- As slice 3's, with what the viewer set for each conversation. In a muted one, @here and @channel don't count.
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
  end as dm_members,
  coalesce(cp.muted, false) as muted,
  cp.notify,
  cp.section_id
from public.channel_members cm
join public.channels c on c.id = cm.channel_id
left join public.channel_prefs cp on cp.channel_id = cm.channel_id and cp.user_id = cm.user_id
left join public.channel_messages mk on mk.id = cm.last_read_message_id
left join lateral (
  select
    count(*) as unread_count,
    count(*) filter (where exists (
      select 1 from public.message_mentions mm
      where mm.message_id = m.id and (mm.member_id = cm.user_id or (mm.special in ('here', 'channel') and not coalesce(cp.muted, false)))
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

-- ───────────────────────────── preferences, and pausing ─────────────────────────────
alter table public.message_prefs
  -- When Spector notifies them of a conversation's messages, unless they chose otherwise there.
  add column notify text not null default 'mentions' check (notify in ('all', 'mentions', 'nothing')),
  add column threads boolean not null default true,
  -- Whether a notification says who wrote and what.
  add column previews boolean not null default true,
  add column sort text not null default 'name' check (sort in ('name', 'recent')),
  add column unreads_only boolean not null default false,
  -- The sections they closed: 'channels', 'direct', 'spector', or one of their own.
  add column shut text[] not null default '{}' check (cardinality(shut) <= 60),
  -- Where a conversation opens: at the newest message, which reads it; where they left off; or at the newest, leaving
  -- what's unread to them.
  add column reading text not null default 'newest' check (reading in ('newest', 'left_off', 'newest_unread')),
  add column announce boolean not null default true;

-- Changes the preferences that are in `changes`, and leaves the others.
create or replace function public.message_set_prefs(workspace_id uuid, changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c jsonb := message_set_prefs.changes;
begin
  if me is null or not private.is_workspace_member(message_set_prefs.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  if jsonb_typeof(c) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(c) k where k not in ('notify', 'threads', 'previews', 'sort', 'unreads_only', 'shut', 'reading', 'announce')) then
    raise exception 'unknown preference' using errcode = '22023';
  end if;
  -- Someone who never looked at Activity is up to date with what came before they joined, and stays so.
  insert into public.message_prefs (workspace_id, user_id, activity_seen_at)
  select wm.workspace_id, wm.user_id, wm.created_at from public.workspace_members wm
  where wm.workspace_id = message_set_prefs.workspace_id and wm.user_id = me
  on conflict do nothing;
  update public.message_prefs p set
    notify = coalesce(c ->> 'notify', p.notify),
    threads = coalesce((c ->> 'threads')::boolean, p.threads),
    previews = coalesce((c ->> 'previews')::boolean, p.previews),
    sort = coalesce(c ->> 'sort', p.sort),
    unreads_only = coalesce((c ->> 'unreads_only')::boolean, p.unreads_only),
    shut = case when jsonb_typeof(c -> 'shut') = 'array' then array(select jsonb_array_elements_text(c -> 'shut')) else p.shut end,
    reading = coalesce(c ->> 'reading', p.reading),
    announce = coalesce((c ->> 'announce')::boolean, p.announce)
  where p.workspace_id = message_set_prefs.workspace_id and p.user_id = me;
end;
$$;

-- A colleague's status says when their notifications are paused: until a time, or outside their hours, which are read on
-- the firm's clocks. `awake_until` is them saying they're here during hours that are quiet.
alter table public.member_status
  add column paused_until timestamptz,
  add column awake_until timestamptz,
  add column hours_days text check (hours_days in ('every', 'weekdays')),
  add column hours_from time,
  add column hours_to time,
  add constraint member_status_hours check ((hours_days is null) = (hours_from is null) and (hours_days is null) = (hours_to is null));

-- Pauses the caller's notifications until a time, or (no time) stops pausing, until `awake` when it's their quiet hours.
create or replace function public.member_pause(workspace_id uuid, until timestamptz, awake timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not private.is_workspace_member(member_pause.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  if member_pause.until <= now() or member_pause.until > now() + interval '366 days' then
    raise exception 'Pick a time from now to a year ahead.' using errcode = '22023';
  end if;
  insert into public.member_status as s (workspace_id, user_id, paused_until, awake_until)
  values (member_pause.workspace_id, me, member_pause.until, case when member_pause.until is null then member_pause.awake end)
  on conflict on constraint member_status_pkey do update set paused_until = excluded.paused_until, awake_until = excluded.awake_until, updated_at = now();
end;
$$;

-- The hours the caller is notified in; no days turns the schedule off.
create or replace function public.member_set_hours(workspace_id uuid, days text, from_time time, to_time time)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not private.is_workspace_member(member_set_hours.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  if days is not null and (from_time is null or to_time is null) then
    raise exception 'Choose when your notifications start and stop.' using errcode = '22023';
  end if;
  insert into public.member_status as s (workspace_id, user_id, hours_days, hours_from, hours_to)
  values (member_set_hours.workspace_id, me, days, case when days is not null then from_time end, case when days is not null then to_time end)
  on conflict on constraint member_status_pkey
  do update set hours_days = excluded.hours_days, hours_from = excluded.hours_from, hours_to = excluded.hours_to, awake_until = null, updated_at = now();
end;
$$;

-- ───────────────────────────── everything read ─────────────────────────────
-- Marks everything said to the caller in a firm as read, their threads too, and returns the places they were at.
create or replace function public.message_mark_all_read(workspace_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  places jsonb;
  threads jsonb;
begin
  if me is null or not private.is_workspace_member(message_mark_all_read.workspace_id) then
    raise exception 'not a member of this firm' using errcode = '42501';
  end if;
  with newest as (
    select cm.channel_id, cm.last_read_message_id as was, n.id
    from public.channel_members cm
    join public.channels c on c.id = cm.channel_id and c.archived_at is null
    cross join lateral (
      select m.id from public.channel_messages m
      where m.channel_id = c.id and (m.thread_parent_id is null or m.also_in_channel)
      order by m.created_at desc, m.id desc limit 1
    ) n
    where cm.user_id = me and cm.workspace_id = message_mark_all_read.workspace_id and cm.last_read_message_id is distinct from n.id
  ), moved as (
    update public.channel_members cm set last_read_message_id = newest.id, last_read_at = now()
    from newest where cm.channel_id = newest.channel_id and cm.user_id = me
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', newest.channel_id, 'was', newest.was)), '[]'::jsonb) into places from newest;
  with behind as (
    select f.parent_id, f.last_read_at as was, p.last_reply_at
    from public.thread_follows f join public.channel_messages p on p.id = f.parent_id
    where f.user_id = me and f.workspace_id = message_mark_all_read.workspace_id and p.last_reply_at > f.last_read_at
  ), moved as (
    update public.thread_follows f set last_read_at = behind.last_reply_at
    from behind where f.parent_id = behind.parent_id and f.user_id = me
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', behind.parent_id, 'was', behind.was)), '[]'::jsonb) into threads from behind;
  return jsonb_build_object('places', places, 'threads', threads);
end;
$$;

-- Puts the caller back at the places that function returned.
create or replace function public.message_restore_read(marks jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  update public.channel_members cm set last_read_message_id = p.was
  from jsonb_to_recordset(case when jsonb_typeof(marks -> 'places') = 'array' then marks -> 'places' else '[]'::jsonb end) p (id uuid, was uuid)
  where cm.channel_id = p.id and cm.user_id = me
    and (p.was is null or exists (select 1 from public.channel_messages m where m.id = p.was and m.channel_id = p.id));
  update public.thread_follows f set last_read_at = t.was
  from jsonb_to_recordset(case when jsonb_typeof(marks -> 'threads') = 'array' then marks -> 'threads' else '[]'::jsonb end) t (id uuid, was timestamptz)
  where f.parent_id = t.id and f.user_id = me and t.was < f.last_read_at;
end;
$$;

revoke all on function public.message_set_prefs(uuid, jsonb), public.member_pause(uuid, timestamptz, timestamptz),
  public.member_set_hours(uuid, text, time, time), public.message_mark_all_read(uuid), public.message_restore_read(jsonb) from public, anon;
grant execute on function public.message_set_prefs(uuid, jsonb), public.member_pause(uuid, timestamptz, timestamptz),
  public.member_set_hours(uuid, text, time, time), public.message_mark_all_read(uuid), public.message_restore_read(jsonb) to authenticated, service_role;

-- ───────────────────────────── two clients merged ─────────────────────────────
-- Where a channel's messages went when its client was merged into another, so links to it still open.
create table public.channel_redirects (
  from_id uuid primary key,
  channel_id uuid not null references public.channels (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade
);
create index channel_redirects_channel_idx on public.channel_redirects (channel_id);
create index channel_redirects_workspace_idx on public.channel_redirects (workspace_id);
alter table public.channel_redirects enable row level security;
revoke all on public.channel_redirects from anon, authenticated;
grant select on public.channel_redirects to authenticated;
grant all on public.channel_redirects to service_role;
create policy channel_redirects_select on public.channel_redirects for select to authenticated
  using (private.can_read_channel(channel_id));

create or replace function private.channel_now(ch uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select r.channel_id from public.channel_redirects r where r.from_id = ch), ch);
$$;
revoke all on function private.channel_now(uuid) from public, anon;
grant execute on function private.channel_now(uuid) to authenticated, service_role;

-- What someone was writing, or trying again to send, goes to where the messages went.
create or replace function public.message_post(channel_id uuid, body jsonb, body_text text, client_msg_id uuid)
returns public.channel_messages language sql security definer set search_path = '' as $$
  select private.post_message(private.channel_now($1), $2, $3, $4, null, null, false);
$$;

create or replace function public.message_post_files(channel_id uuid, body jsonb, body_text text, client_msg_id uuid, file_ids uuid[])
returns public.channel_messages language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(cardinality(file_ids), 0) = 0 then raise exception 'Attach from one to ten files.' using errcode = '22023'; end if;
  return private.post_message(private.channel_now(channel_id), body, body_text, client_msg_id, file_ids, null, false);
end;
$$;

-- A message that moves with its channel hasn't changed: everyone's screens would fetch all of them at once.
drop trigger channel_messages_changed on public.channel_messages;
create trigger channel_messages_changed before update on public.channel_messages
  for each row when (old.channel_id is not distinct from new.channel_id) execute function private.message_changed();

-- When a client is merged into another (merge_records inserts the row first, while each is still open to whoever could
-- open it), its channel's messages and everything on them go to the kept client's channel, in the order they were said.
-- If anyone could open one of the two and not the other, nothing moves: the merged client is left without its matters,
-- which would open its channel to the whole firm, so it stays with the people in it as a private, archived channel.
create or replace function private.merge_client_channels()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  gone public.channels;
  kept public.channels;
  everyone uuid[];
  readers uuid[];
  others uuid[];
  places jsonb;
  newest uuid;
begin
  -- Locked, so a message being posted to either is in it before the rest moves, and none is posted to the old one after.
  perform 1 from public.channels c where c.client_id in (new.merged_id, new.kept_id) order by c.id for update;
  select * into gone from public.channels c where c.client_id = new.merged_id;
  select * into kept from public.channels c where c.client_id = new.kept_id;
  if gone.id is null or kept.id is null then return null; end if;

  everyone := array(select wm.user_id from public.workspace_members wm where wm.workspace_id = new.workspace_id);
  readers := private.channel_readers(gone.id, everyone);
  others := private.channel_readers(kept.id, everyone);
  if not (readers @> others and others @> readers) then
    delete from public.channel_members m where m.channel_id = gone.id and m.user_id <> all (readers);
    update public.channels c set kind = 'private', client_id = null where c.id = gone.id;
    update public.channel_members m set role = 'manager'
    where m.channel_id = gone.id and m.user_id = (select x.user_id from public.channel_members x where x.channel_id = gone.id order by x.joined_at, x.user_id limit 1);
    perform private.set_channel_archived(gone.id, true);
    return null;
  end if;

  -- Each person's place in each of the two, and whether anything after it was unread to them.
  select jsonb_agg(jsonb_build_object('who', m.user_id, 'kept', m.channel_id = kept.id, 'since', m.joined_at, 'mark', mk.id, 'at', mk.created_at, 'behind', exists (
    select 1 from public.channel_messages x
    where x.channel_id = m.channel_id and x.kind = 'message' and x.deleted_at is null and x.author_id is distinct from m.user_id
      and (x.thread_parent_id is null or x.also_in_channel) and (mk.id is null or (x.created_at, x.id) > (mk.created_at, mk.id))
  ))) into places
  from public.channel_members m left join public.channel_messages mk on mk.id = m.last_read_message_id
  where m.channel_id in (gone.id, kept.id);

  update public.channel_messages x set channel_id = kept.id where x.channel_id = gone.id;
  update public.message_mentions x set channel_id = kept.id where x.channel_id = gone.id;
  update public.message_reactions x set channel_id = kept.id where x.channel_id = gone.id;
  update public.message_pins x set channel_id = kept.id where x.channel_id = gone.id;
  update public.message_files x set channel_id = kept.id where x.channel_id = gone.id;
  update public.message_tasks x set channel_id = kept.id where x.channel_id = gone.id;
  update public.thread_follows x set channel_id = kept.id where x.channel_id = gone.id;
  update public.saved_messages x set channel_id = kept.id where x.channel_id = gone.id;
  update public.scheduled_messages x set channel_id = kept.id where x.channel_id = gone.id;
  -- One draft for a conversation: what they'd begun in each, one after the other.
  update public.message_drafts d set text = left(d.text || E'\n\n' || g.text, 40000), mentions = d.mentions || g.mentions, updated_at = now()
  from public.message_drafts g
  where d.channel_id = kept.id and d.thread_parent_id is null and g.channel_id = gone.id and g.thread_parent_id is null and g.user_id = d.user_id;
  delete from public.message_drafts g
  where g.channel_id = gone.id and g.thread_parent_id is null
    and exists (select 1 from public.message_drafts d where d.channel_id = kept.id and d.thread_parent_id is null and d.user_id = g.user_id);
  update public.message_drafts x set channel_id = kept.id where x.channel_id = gone.id;

  perform private.channel_line(kept.id, 'merged', new.merged_by,
    'merged ' || new.merged_name || ' into this client.' || case when gone.last_message_at is not null then ' What was said in #' || gone.name || ' is here now.' else '' end);
  select m.id into newest from public.channel_messages m
  where m.channel_id = kept.id and (m.thread_parent_id is null or m.also_in_channel) order by m.created_at desc, m.id desc limit 1;

  -- Whoever was only in the merged client's channel joins, with what they'd set for it.
  insert into public.channel_members (channel_id, workspace_id, user_id, joined_at)
  select kept.id, new.workspace_id, p.who, p.since from jsonb_to_recordset(places) p (who uuid, kept boolean, since timestamptz)
  where not p.kept on conflict on constraint channel_members_pkey do nothing;
  insert into public.channel_prefs (channel_id, user_id, notify, muted, section_id)
  select kept.id, x.user_id, x.notify, x.muted, x.section_id from public.channel_prefs x
  where x.channel_id = gone.id
    and not exists (select 1 from jsonb_to_recordset(places) p (who uuid, kept boolean) where p.who = x.user_id and p.kept);
  -- Someone with something unread in both is at the earlier place, and with it in one of them, at their place there.
  -- Whoever was up to date in both still is.
  update public.channel_members m set last_read_message_id = place.mark, last_read_at = now()
  from (
    select distinct on (p.who) p.who, case when p.behind then p.mark else newest end as mark
    from jsonb_to_recordset(places) p (who uuid, mark uuid, at timestamptz, behind boolean)
    order by p.who, p.behind desc, p.at nulls first
  ) place
  where m.channel_id = kept.id and m.user_id = place.who;

  update public.channels c set last_message_at = greatest(c.last_message_at, gone.last_message_at) where c.id = kept.id;
  update public.channel_redirects r set channel_id = kept.id where r.channel_id = gone.id;
  insert into public.channel_redirects (from_id, channel_id, workspace_id) values (gone.id, kept.id, new.workspace_id);
  delete from public.channels c where c.id = gone.id;
  return null;
end;
$$;
revoke all on function private.merge_client_channels() from public, anon, authenticated;
create trigger record_merges_move_messages after insert on public.record_merges
  for each row when (new.object = 'client') execute function private.merge_client_channels();

-- As slice 1's, with a line when a record's new name changes its channel's; and a client restored after a merge, whose
-- messages stay where they went, has a channel again.
create or replace function private.follow_client()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch public.channels;
  called text;
begin
  select * into ch from public.channels where client_id = new.id;
  if ch.id is null then
    if new.deleted_at is null and old.deleted_at is not null then
      insert into public.channels (workspace_id, kind, name, client_id, created_by)
      values (new.workspace_id, 'client', private.record_channel_name(new.workspace_id, new.name, null, null), new.id, new.created_by)
      returning * into ch;
      perform private.channel_add_members(ch.id, array_remove(array[coalesce(new.responsible_id, new.created_by), new.originating_id], null));
    end if;
    return null;
  end if;
  if new.name is distinct from old.name then
    called := private.record_channel_name(new.workspace_id, new.name, null, ch.id);
    if called <> ch.name then
      update public.channels set name = called where id = ch.id;
      perform private.channel_line(ch.id, 'renamed', (select auth.uid()), format('renamed the channel from #%s to #%s', ch.name, called));
    end if;
  end if;
  if new.responsible_id is distinct from old.responsible_id and new.responsible_id is not null then
    perform private.channel_add_members(ch.id, array[new.responsible_id]);
  end if;
  if (new.deleted_at is null) <> (old.deleted_at is null) then
    perform private.set_channel_archived(ch.id, new.deleted_at is not null);
  end if;
  return null;
end;
$$;

create or replace function private.follow_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ch public.channels;
  called text;
begin
  select * into ch from public.channels where matter_id = new.id;
  if ch.id is null then return null; end if;
  if new.name is distinct from old.name or new.number is distinct from old.number then
    called := private.record_channel_name(new.workspace_id, new.name, new.number, ch.id);
    if called <> ch.name then
      update public.channels set name = called where id = ch.id;
      perform private.channel_line(ch.id, 'renamed', (select auth.uid()), format('renamed the channel from #%s to #%s', ch.name, called));
    end if;
  end if;
  if new.lead_id is distinct from old.lead_id and new.lead_id is not null then
    perform private.channel_add_members(ch.id, array[new.lead_id]);
  end if;
  if (new.status = 'closed' or new.deleted_at is not null) <> (old.status = 'closed' or old.deleted_at is not null) then
    perform private.set_channel_archived(ch.id, new.status = 'closed' or new.deleted_at is not null);
  end if;
  return null;
end;
$$;
