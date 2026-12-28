-- M3 Messages, slice 4: channels people make and look after, the sidebar as each person arranges it, when they're
-- notified, and what a merge of two clients does to their channels.
--
-- As before, every write is a function that checks the caller, and a refusal is worded for people (42501, 22023, 22001).
-- A wall holds for owners and admins too: they manage only what they can open. What a person sets for themselves (levels,
-- mute, sections, preferences) only they can read.

-- What this changes is in use all day, so it's locked all at once or not yet. Taken one by one, as each change needs
-- them, a request holding one table and waiting for another would have this waiting for it, and one of the two would fail.
do $$
begin
  for attempt in 1..1500 loop
    begin
      lock table public.channels, public.channel_messages, public.channel_sidebar, public.message_prefs, public.message_drafts, public.member_status
        in access exclusive mode nowait;
      lock table public.channel_members, public.record_merges, public.matters, public.matter_team, public.workspace_members, public.workspaces
        in share row exclusive mode nowait;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.02);
    end;
  end loop;
  raise exception 'Messages is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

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

-- Whether the whole firm can open a channel: everyone in it, each asked as themselves (private.channel_readers, below).
create or replace function private.open_to_firm(ch uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  c public.channels;
  everyone uuid[];
begin
  select * into c from public.channels x where x.id = ch;
  if c.kind in ('general', 'open') then return true; end if;
  if c.id is null or c.kind not in ('client', 'matter') then return false; end if;
  everyone := array(select wm.user_id from public.workspace_members wm where wm.workspace_id = c.workspace_id);
  return cardinality(private.channel_readers(ch, everyone)) = cardinality(everyone);
end;
$$;
revoke all on function private.open_to_firm(uuid) from public, anon;
grant execute on function private.open_to_firm(uuid) to authenticated, service_role;

-- As slice 1's, but a record's channel steps aside only for one the whole firm can open. Its name is seen by everyone who
-- opens the record: with a number after it for a private channel's sake, it would tell them that there is one.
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
      select 1 from public.channels c where c.workspace_id = ws and c.name = candidate and c.id is distinct from self and private.open_to_firm(c.id)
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
-- The last merge into a client's channel: an open page starts over for each, because messages joined it out of sight.
-- In the header's own order, to the id: short of that the whole channel is read for it, asking for each message whether
-- it may be.
create index channel_messages_merged_idx on public.channel_messages (channel_id, created_at desc, id desc) where kind = 'merged';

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

-- Changes when the caller is added to a channel or taken out of one, or starts or stops managing one, for their open
-- pages to notice. It says nothing of which: they may not know the one that closed to them.
create or replace function private.my_channels_mark(ws uuid)
returns text language sql stable security definer set search_path = '' as $$
  select count(*) || ' ' || count(*) filter (where m.role = 'manager') || ' ' || coalesce(max(m.joined_at)::text, '') from public.channel_members m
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
    -- From where they'd read to: the index starts there, and not at the first message of a long channel.
    and m.created_at >= case when mk.id is null then '-infinity'::timestamptz else mk.created_at end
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
-- Holds the conversations someone is in, and those whose threads they follow, so none is merged into another while
-- their places in all of them move.
create or replace function private.hold_places(who uuid, ws uuid)
returns void language sql security invoker set search_path = '' as $$
  select 1 from public.channels c
  where c.workspace_id = ws and (exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = who)
                                 or exists (select 1 from public.thread_follows f where f.channel_id = c.id and f.user_id = who))
  order by c.id for key share of c;
$$;
revoke all on function private.hold_places(uuid, uuid) from public, anon;
grant execute on function private.hold_places(uuid, uuid) to authenticated, service_role;

-- Marks what's been said to the caller in a firm as read, their threads too, as far as they've been shown (`as_of`):
-- what comes while this is on its way stays new. Returns the places they were at.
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
    join public.channels c on c.id = cm.channel_id and c.archived_at is null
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

-- Puts the caller back at the places that function returned.
create or replace function public.message_restore_read(marks jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  perform private.hold_places(me, w.workspace_id) from public.workspace_members w where w.user_id = me;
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
  public.member_set_hours(uuid, text, time, time), public.message_mark_all_read(uuid, timestamptz), public.message_restore_read(jsonb) from public, anon;
grant execute on function public.message_set_prefs(uuid, jsonb), public.member_pause(uuid, timestamptz, timestamptz),
  public.member_set_hours(uuid, text, time, time), public.message_mark_all_read(uuid, timestamptz), public.message_restore_read(jsonb) to authenticated, service_role;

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

-- As slice 3's, but holding a thread's first message only against what else changes it. What points at it (a reaction, a
-- place someone has read to) needn't wait for a reply, or a reply for that.
create or replace function private.count_replies(root uuid)
returns void language sql security invoker set search_path = '' as $$
  -- Held first, so a reply being stored meanwhile is waited for and then counted.
  select 1 from public.channel_messages p where p.id = root for no key update;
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

-- As slice 3's, but with the channel locked first.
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

-- As slice 3's, with its locks in that order.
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
  -- Held, so two people telling the thread at once leave one reply. The channel first, as posting does: the one it's in
  -- by then, when it was merged into another in this moment.
  loop
    perform 1 from public.channels c where c.id = msg.channel_id for no key update;
    exit when found;
    select * into msg from public.channel_messages m where m.id = msg.id;
    if not found then raise exception 'That message isn''t there anymore.' using errcode = '42501'; end if;
  end loop;
  perform 1 from public.channel_messages m where m.id = root for no key update;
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

-- How much of a draft was written here, when the rest of it was being written in a channel that was merged into this one:
-- that part goes on being saved by a page that's still open there. Null when all of it was.
alter table public.message_drafts add column own_length integer;

-- As slice 3's, but what's being written in a channel as it's merged into another is saved there, after what they'd
-- begun in that one.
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
-- A message that moves with its channel hasn't changed: everyone's screens would fetch all of them at once.
drop trigger channel_messages_changed on public.channel_messages;
create trigger channel_messages_changed before update on public.channel_messages
  for each row when (old.channel_id is not distinct from new.channel_id) execute function private.message_changed();

-- Whether nothing has been said in a channel, by a message, a topic or a description: then there's nothing in it to keep
-- from anyone. Nor is there in the lines about who came and went, or the record's own names.
create or replace function private.channel_unused(ch uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.channels c where c.id = ch and c.topic is null and c.description is null)
     and not exists (select 1 from public.channel_messages m where m.channel_id = ch and m.kind in ('message', 'topic', 'described'))
     and not exists (select 1 from public.scheduled_messages x where x.channel_id = ch and x.sent_at is null and x.canceled_at is null);
$$;
revoke all on function private.channel_unused(uuid) from public, anon;
grant execute on function private.channel_unused(uuid) to authenticated, service_role;

-- What was said in a client's channel stays with the people who could read it when more than they are about to open the
-- client: from then on it's a private channel, archived, with all of them in it. It's kept for as long as it was.
alter table public.channels add column from_record boolean not null default false;

create or replace function private.close_client_channel(ch uuid, readers uuid[], who uuid, words text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.channel_members m where m.channel_id = ch and m.user_id <> all (readers);
  perform private.channel_add_members(ch, readers);
  update public.channels c set kind = 'private', client_id = null, from_record = true, archived_at = now() where c.id = ch;
  update public.channel_members m set role = 'manager'
  where m.channel_id = ch
    and m.user_id = (select x.user_id from public.channel_members x where x.channel_id = ch order by x.joined_at, x.user_id = who desc, x.user_id limit 1);
  perform private.channel_line(ch, 'merged', who, words);
end;
$$;
revoke all on function private.close_client_channel(uuid, uuid[], uuid, text) from public, anon;
grant execute on function private.close_client_channel(uuid, uuid[], uuid, text) to authenticated, service_role;

-- When a client is merged into another (merge_records inserts the row first, while each is open to whoever could open
-- it), nothing that was said in either's channel is opened to anyone who couldn't read it. merge_readers says who opens
-- each of the two, and who will open the one client they make. Those are to have been able to read a channel for it to go
-- on, unless nothing has been said in it:
-- - when both go on, the merged client's messages and everything on them go to the kept client's channel, in the order
--   they were said;
-- - when the kept client's alone does, the merged client's is closed;
-- - when the merged client's alone does, the kept client's is closed, and the client goes on in the merged one's;
-- - when neither does, both are closed, and the client goes on in a new one.
create or replace function private.merge_client_channels()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  gone public.channels;
  kept public.channels;
  called text;
  kept_readers uuid[];
  gone_readers uuid[];
  readers uuid[];
  kept_goes_on boolean;
  gone_goes_on boolean;
  in_kept uuid[];
  in_gone uuid[];
  line text := 'merged ' || new.merged_name || ' into this client.';
  next_id uuid;
  places jsonb;
  newest uuid;
begin
  -- Locked, so a message being posted to either is in it before the rest moves, and none is posted to the old one after.
  perform 1 from public.channels c where c.client_id in (new.merged_id, new.kept_id) order by c.id for update;
  select * into gone from public.channels c where c.client_id = new.merged_id;
  select * into kept from public.channels c where c.client_id = new.kept_id;
  if gone.id is null or kept.id is null then return null; end if;

  select coalesce(array_agg(r.member) filter (where r.opens_keep), '{}'), coalesce(array_agg(r.member) filter (where r.opens_gone), '{}'),
         coalesce(array_agg(r.member) filter (where r.opens_after), '{}')
  into kept_readers, gone_readers, readers from private.merge_readers('client', new.kept_id, new.merged_id) r;
  kept_goes_on := kept_readers @> readers or private.channel_unused(kept.id);
  gone_goes_on := gone_readers @> readers or private.channel_unused(gone.id);

  if not (kept_goes_on and gone_goes_on) then
    select c.name into called from public.clients c where c.id = new.kept_id;
    in_kept := array(select m.user_id from public.channel_members m where m.channel_id = kept.id);
    in_gone := array(select m.user_id from public.channel_members m where m.channel_id = gone.id);
    if not gone_goes_on then
      perform private.close_client_channel(gone.id, gone_readers, new.merged_by,
        'merged this client into ' || called || ', which more people can open. What was said here stays with the people who could read it.');
    end if;
    if kept_goes_on then
      perform private.channel_line(kept.id, 'merged', new.merged_by, line);
      return null;
    end if;
    perform private.close_client_channel(kept.id, kept_readers, new.merged_by,
      'merged ' || new.merged_name || ' into this client, so more people can open it. What was said here stays with the people who could read it, and the client has a new channel.');
    if gone_goes_on then
      next_id := gone.id;
      update public.channels c set client_id = new.kept_id, name = private.record_channel_name(new.workspace_id, called, null, gone.id) where c.id = gone.id;
    else
      insert into public.channels (workspace_id, kind, name, client_id, created_by)
      values (new.workspace_id, 'client', private.record_channel_name(new.workspace_id, called, null, null), new.kept_id, kept.created_by)
      returning id into next_id;
    end if;
    -- Whoever was in either goes on in it, with what they'd set for the one they were in.
    perform private.channel_add_members(next_id, in_kept || in_gone);
    insert into public.channel_prefs (channel_id, user_id, notify, muted, section_id)
    select distinct on (p.user_id) next_id, p.user_id, p.notify, p.muted, p.section_id from public.channel_prefs p
    join public.channel_members m on m.channel_id = next_id and m.user_id = p.user_id
    where p.channel_id in (kept.id, gone.id) order by p.user_id, p.channel_id = kept.id desc
    on conflict do nothing;
    perform private.channel_line(next_id, 'merged', new.merged_by, line);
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
  update public.message_drafts d
  set text = left(d.text || E'\n\n' || g.text, 40000), mentions = d.mentions || g.mentions, own_length = length(d.text), updated_at = now()
  from public.message_drafts g
  where d.channel_id = kept.id and d.thread_parent_id is null and g.channel_id = gone.id and g.thread_parent_id is null and g.user_id = d.user_id;
  delete from public.message_drafts g
  where g.channel_id = gone.id and g.thread_parent_id is null
    and exists (select 1 from public.message_drafts d where d.channel_id = kept.id and d.thread_parent_id is null and d.user_id = g.user_id);
  update public.message_drafts d set own_length = 0 where d.channel_id = gone.id;
  update public.message_drafts x set channel_id = kept.id where x.channel_id = gone.id;

  perform private.channel_line(kept.id, 'merged', new.merged_by,
    line || case when gone.last_message_at is not null then ' What was said in #' || gone.name || ' is here now.' else '' end);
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

-- Clients merged before this: whoever opens the client they went into could open their channels too. Nobody wrote down
-- who could before, so each that has something in it stays with the people in it.
do $$
declare
  c record;
begin
  for c in
    select ch.id, k.name as into_client, array(select m.user_id from public.channel_members m where m.channel_id = ch.id) as people
    from public.channels ch
    join public.clients x on x.id = ch.client_id
    join lateral (select r.kept_id from public.record_merges r
                  where r.object = 'client' and r.merged_id = x.id and r.merged_at = x.deleted_at order by r.id limit 1) r on true
    join public.clients k on k.id = r.kept_id
    where not private.channel_unused(ch.id)
  loop
    perform private.close_client_channel(c.id, private.channel_readers(c.id, c.people), null,
      'closed this channel, because its client was merged into ' || c.into_client || '. What was said here stays with the people in it.');
  end loop;
end;
$$;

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
-- A matter is closed and opened by its stage: its status changes in the same update without being named in it, so the
-- trigger goes by what changed.
create or replace trigger matters_follow_channel after update on public.matters
  for each row when ((old.name, old.number, old.lead_id, old.status, old.deleted_at) is distinct from (new.name, new.number, new.lead_id, new.status, new.deleted_at))
  execute function private.follow_matter();
-- The channels of those that were before this.
do $$
begin
  perform private.set_channel_archived(c.id, m.status = 'closed' or m.deleted_at is not null)
  from public.channels c
  join public.matters m on m.id = c.matter_id
  where (c.archived_at is not null) <> (m.status = 'closed' or m.deleted_at is not null);
end;
$$;

-- ───────────────────────────── how long messages are kept ─────────────────────────────
-- Which limit a channel goes by: its kind's, but for a client's that a merge closed, which goes by the records' as before.
create or replace function private.channel_scope(c public.channels)
returns text language sql immutable set search_path = '' as $$
  select case when c.from_record then 'records' else private.retention_scope(c.kind) end;
$$;
revoke all on function private.channel_scope(public.channels) from public, anon;
grant execute on function private.channel_scope(public.channels) to authenticated, service_role;

-- As slice 5's, by that.
create or replace function public.message_retention_preview(workspace_id uuid, scope text, days integer)
returns table (messages bigint, conversations bigint, held bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_workspace_admin(message_retention_preview.workspace_id) then
    raise exception 'Only an owner or admin can see what a limit would delete.' using errcode = '42501';
  end if;
  return query
  select count(m.id) filter (where not c.kept), count(distinct c.id) filter (where not c.kept and m.id is not null), count(m.id) filter (where c.told)
  from (
    select x.id, h.kept, h.kept and private.can_read_channel(x.id) as told
    from public.channels x cross join lateral (select private.channel_held(x.id) as kept) h
    where x.workspace_id = message_retention_preview.workspace_id and private.channel_scope(x) = message_retention_preview.scope
  ) c
  cross join lateral private.threads_past(c.id, message_retention_preview.days) t (id)
  join public.channel_messages m on (m.id = t.id or m.thread_parent_id = t.id) and m.kind = 'message' and m.deleted_at is null;
end;
$$;

-- As slice 5's, by that; and a channel that was made private goes by the private channels' limit from a day later.
create or replace function public.message_sweep()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  place record;
  days integer;
  roots uuid[];
  n integer := 0;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'Only the server deletes what''s past a limit.' using errcode = 'insufficient_privilege';
  end if;
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('spector.message_sweep')) then return 0; end if;
  for place in
    select c.id, c.matter_id, l.workspace_id, l.scope from public.retention_rules l
    join public.channels c on c.workspace_id = l.workspace_id and private.channel_scope(c) = l.scope
    where l.days is not null and l.starts_at <= now() and exists (select 1 from private.threads_past(c.id, l.days))
    order by c.id
  loop
    exit when n >= 2000;
    perform 1 from public.channels c where c.id = place.id for no key update;
    -- As it is by now: it may have been taken back while the others were gone through.
    select l.days into days from public.retention_rules l where l.workspace_id = place.workspace_id and l.scope = place.scope and l.starts_at <= now();
    continue when days is null or exists (
      select 1 from public.matter_holds h
      where h.matter_id = place.matter_id and (h.released_at is null or h.released_at > now() - interval '1 day')
    ) or exists (
      select 1 from public.channel_messages m where m.channel_id = place.id and m.kind = 'made_private' and m.created_at > now() - interval '1 day'
    );
    roots := array(select t.id from private.threads_past(place.id, days) t (id) limit 2000 - n);
    -- Asked again once they're locked: a reply that was on its way by then keeps its thread, and none can join now.
    perform 1 from public.channel_messages m where m.id = any (roots) order by m.id for update;
    roots := array(select t.id from private.threads_past(place.id, days) t (id) where t.id = any (roots));
    -- Whoever had read as far as one of these has read as far as the newest message before it that stays.
    update public.channel_members cm set last_read_message_id = (
      select b.id from public.channel_messages b
      where b.channel_id = cm.channel_id and (b.thread_parent_id is null or b.also_in_channel)
        and (b.created_at, b.id) < (mark.created_at, mark.id) and coalesce(b.thread_parent_id, b.id) <> all (roots)
      order by b.created_at desc, b.id desc limit 1
    )
    from public.channel_messages mark
    where cm.channel_id = place.id and mark.id = cm.last_read_message_id and coalesce(mark.thread_parent_id, mark.id) = any (roots);
    -- A message that was scheduled is kept there too, with what it said.
    delete from public.scheduled_messages s where s.sent_message_id = any (roots);
    delete from public.channel_messages m where m.id = any (roots);
    n := n + cardinality(roots);
  end loop;
  return n;
end;
$$;
