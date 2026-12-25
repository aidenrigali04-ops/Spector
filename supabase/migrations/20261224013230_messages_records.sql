-- M3 Messages, Slice 7: a message is found by the records its chips name, the firm's log says who deleted one, and
-- Messages stays quick in a firm with thousands of conversations (docs/phases/m3-messages.md).

-- ───────────────────────────── the records a message names ─────────────────────────────
-- A chip holds a record's kind and id, and never its name (server/messages/chips.ts). These rows say which messages
-- name which records, so that a search can find them. Only the database reads them: a row by itself would tell someone
-- that a conversation closed to them is about a client.
create table public.message_records (
  message_id uuid not null references public.channel_messages (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('client', 'matter', 'document', 'event')),
  record_id uuid not null,
  primary key (message_id, kind, record_id)
);
create index message_records_record_idx on public.message_records (workspace_id, kind, record_id);
alter table public.message_records enable row level security;
revoke all on public.message_records from anon, authenticated;
grant all on public.message_records to service_role;

create or replace function private.record_chips()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    delete from public.message_records r where r.message_id = new.id;
  end if;
  insert into public.message_records (message_id, workspace_id, kind, record_id)
  select distinct new.id, new.workspace_id, n #>> '{attrs,kind}', (n #>> '{attrs,id}')::uuid
  from jsonb_path_query(new.body, 'lax $.** ? (@.type == "record")') n
  where n #>> '{attrs,kind}' in ('client', 'matter', 'document', 'event')
    and n #>> '{attrs,id}' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$';
  return null;
end;
$$;
revoke all on function private.record_chips() from public, anon, authenticated;
create trigger channel_messages_chips after insert on public.channel_messages
  for each row when (new.body @? 'lax $.** ? (@.type == "record")') execute function private.record_chips();
create trigger channel_messages_chips_changed after update of body on public.channel_messages
  for each row when (new.body is distinct from old.body) execute function private.record_chips();

-- Those written between the merge and this migration.
insert into public.message_records (message_id, workspace_id, kind, record_id)
select distinct m.id, m.workspace_id, n #>> '{attrs,kind}', (n #>> '{attrs,id}')::uuid
from public.channel_messages m cross join lateral jsonb_path_query(m.body, 'lax $.** ? (@.type == "record")') n
where m.body @? 'lax $.** ? (@.type == "record")'
  and n #>> '{attrs,kind}' in ('client', 'matter', 'document', 'event')
  and n #>> '{attrs,id}' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$';

-- Whether the caller may open a record: what row-level security says of its table.
create or replace function private.can_open_record(kind text, record uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(case can_open_record.kind
    when 'client' then private.can_read_client(record)
    when 'matter' then private.can_read_matter(record)
    when 'document' then (select private.can_see_linked(d.workspace_id, d.client_id, d.matter_id) from public.documents d where d.id = record)
    when 'event' then (
      select private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)
      from public.events e where e.id = record)
  end, false)
$$;
revoke all on function private.can_open_record(text, uuid) from public, anon;
grant execute on function private.can_open_record(text, uuid) to authenticated, service_role;

-- ───────────────────────────── reading in a large firm ─────────────────────────────
-- Row-level security asks of each row whether the caller may read its conversation. That's quick for a page of messages,
-- and slow for what goes through hundreds of conversations or thousands of messages: these ask once for each
-- conversation, and leave out what's said in those that aren't the caller's.

-- The question itself, as in Slice 1. In plpgsql its plan is kept; as an SQL function it was made anew for every row.
create or replace function private.can_read_channel(ch uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  c public.channels;
begin
  select x.* into c from public.channels x where x.id = ch;
  if not found or not private.is_workspace_member(c.workspace_id) then return false; end if;
  return case c.kind
    when 'general' then true
    when 'open' then true
    when 'client' then private.can_read_client(c.client_id)
    when 'matter' then private.can_read_matter(c.matter_id)
    else exists (select 1 from public.channel_members m where m.channel_id = c.id and m.user_id = (select auth.uid()))
  end;
end;
$$;

-- Which of these conversations the caller may read, each asked once however often it's named.
create or replace function private.open_channels(among uuid[])
returns setof uuid
-- Not planned anew where it's called from (message_search is, for its filters): that would be done for each one.
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'auto' as $$
begin
  return query select c.id from (select distinct a.id from unnest(among) a (id) offset 0) c where private.can_read_channel(c.id);
end;
$$;
revoke all on function private.open_channels(uuid[]) from public, anon;
grant execute on function private.open_channels(uuid[]) to authenticated, service_role;

-- ───────────────────────────── search ─────────────────────────────
-- Text as it's matched, the same as in Slice 5. Nearly all of a firm's text is plain English, which has no accents to
-- fold and none of the signs the pattern looks for: it no longer goes through either.
create or replace function private.search_words(t text)
returns text language plpgsql immutable parallel safe set search_path = '' as $$
begin
  if pg_catalog.octet_length(t) = pg_catalog.length(t) then
    return pg_catalog.translate(pg_catalog.lower(t), $c$!"#$%&()*+,-./:;<=>?@[\]^_`{|}~'$c$, pg_catalog.repeat(' ', 31));
  end if;
  return pg_catalog.regexp_replace(
    pg_catalog.translate(private.fold(t), $c$!"#$%&()*+,-./:;<=>?@[\]^_`{|}~'’‘ʼ$c$, pg_catalog.repeat(' ', 31)),
    '[\u00A1-\u00A9\u00AB-\u00B1\u00B4\u00B6-\u00B8\u00BB\u00BF\u00D7\u00F7\u2000-\u2BFF\u3000-\u3004\u3008-\u3020\uFE00-\uFE0F\uFF01-\uFF0F\U0001F000-\U0001FAFF]+',
    ' ', 'g'
  );
end;
$$;

-- The channels with these words (a to_tsquery) in what they're called or are about, or in the name of their matter or
-- its client. Whoever may open a matter may open its client (can_read_client), so neither name is news to them.
create or replace function private.channels_called(ws uuid, words text)
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
declare
  q tsquery := to_tsquery('simple', words);
begin
  if not private.is_workspace_member(ws) then return; end if;
  return query
  -- By their words first: whether they're the caller's to see is only asked of those that have them.
  select x.id from (
    select c.id from public.channels c
    left join public.matters mt on mt.id = c.matter_id
    left join public.clients cl on cl.id = coalesce(c.client_id, mt.client_id)
    where c.workspace_id = ws and c.name is not null
      and to_tsvector('simple', private.search_words(concat_ws(' ', c.name, c.topic, cl.name, mt.name, mt.number))) @@ q
    offset 0
  ) x where private.can_read_channel(x.id);
end;
$$;
revoke all on function private.channels_called(uuid, text) from public, anon;
grant execute on function private.channels_called(uuid, text) to authenticated, service_role;

-- As in Slice 5, and a chip's record counts as words of the message: by the name it has now, for a caller who may open
-- it. To anyone else the chip says nothing, whether they look for that name or leave it out.
create or replace function public.message_search(
  workspace_id uuid, files boolean, words text,
  channels uuid[], not_channels uuid[], authors uuid[], not_authors uuid[], addressed uuid[],
  has text[], "is" text[], since timestamptz, until timestamptz,
  newest boolean, take integer, skip integer
)
returns table (message_id uuid, file_id uuid, total bigint)
-- Planned for the filters it's given, so the words' index is used.
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  me uuid := (select auth.uid());
  q tsquery := case when words is not null then to_tsquery('simple', words) end;
  any_word tsquery;
  -- The messages whose chips name a record that has any of the words, and what those records are called.
  chipped uuid[] := '{}';
  chip_words tsvector[] := '{}';
begin
  if me is null or not private.is_workspace_member(message_search.workspace_id) then return; end if;
  if q is not null and not files then
    any_word := to_tsquery('simple', translate(regexp_replace(words, '&|<->', '|', 'g'), '!', ''));
    with named as (
      -- A client that was merged is the one it went into, until it's restored.
      select r.kind, r.record_id, case when gone.id is null then r.record_id else private.merged_to('client', gone.id) end as now_id
      from (select distinct mr.kind, mr.record_id from public.message_records mr where mr.workspace_id = message_search.workspace_id) r
      left join public.clients gone on r.kind = 'client' and gone.id = r.record_id and gone.deleted_at is not null
    ), called as materialized (
      select r.kind, r.record_id, r.now_id, coalesce(cl.name, mt.name, dc.title, ev.title) as name
      from named r
      left join public.clients cl on r.kind = 'client' and cl.id = r.now_id and cl.deleted_at is null
      left join public.matters mt on r.kind = 'matter' and mt.id = r.record_id and mt.deleted_at is null
      left join public.documents dc on r.kind = 'document' and dc.id = r.record_id and dc.deleted_at is null
      left join public.events ev on r.kind = 'event' and ev.id = r.record_id and ev.deleted_at is null
    ), found as materialized (
      select c.* from called c where to_tsvector('simple', private.search_words(c.name)) @@ any_word
    ), theirs as materialized (
      select f.* from found f where private.can_open_record(f.kind, f.now_id)
    )
    select coalesce(array_agg(x.id), '{}'), coalesce(array_agg(x.words), '{}') into chipped, chip_words
    from (
      select r.message_id as id, to_tsvector('simple', private.search_words(string_agg(t.name, ' '))) as words
      from theirs t
      join public.message_records r on r.workspace_id = message_search.workspace_id and r.kind = t.kind and r.record_id = t.record_id
      group by r.message_id
    ) x;
  end if;
  return query
  -- What has the words, and then whether the caller may read where it was said.
  with hits as materialized (
    select m.id, f.id as file, f.name, m.channel_id, m.author_id, m.created_at,
           case when newest or q is null then 0
                else ts_rank(case when message_search.files then f.search when n.id is not null then m.search || n.words else m.search end, q, 1)
                     -- In floats: as numerics, as extract gives them, this was nearly all of a search's time.
                     * (0.25 + 0.75 * power(0.5::float8, greatest(extract(epoch from now() - m.created_at)::float8, 0) / (86400 * 90))) end as rank
    from public.channel_messages m
    left join public.message_files f on message_search.files and f.message_id = m.id
    left join unnest(chipped, chip_words) n (id, words) on n.id = m.id
    where m.workspace_id = message_search.workspace_id and m.kind = 'message' and m.deleted_at is null
      and (not message_search.files or f.id is not null)
      and (q is null or case when message_search.files then f.search @@ q
                             else (m.search @@ q or m.id = any (chipped)) and (n.id is null or (m.search || n.words) @@ q) end)
      and (message_search.channels is null or m.channel_id = any (message_search.channels))
      and (message_search.not_channels is null or m.channel_id <> all (message_search.not_channels))
      and (message_search.authors is null or m.author_id = any (message_search.authors))
      and (message_search.not_authors is null or m.author_id is null or m.author_id <> all (message_search.not_authors))
      and (message_search.since is null or m.created_at >= message_search.since)
      and (message_search.until is null or m.created_at < message_search.until)
      and (message_search.has is null or (
        ('link' <> all (message_search.has) or m.body_text ~* 'https?://[^[:space:]/?#]')
        and ('file' <> all (message_search.has) or exists (select 1 from public.message_files x where x.message_id = m.id))
        and ('pin' <> all (message_search.has) or exists (select 1 from public.message_pins x where x.message_id = m.id))
        and ('reaction' <> all (message_search.has) or exists (select 1 from public.message_reactions x where x.message_id = m.id))
        -- Only a task the caller may open.
        and ('task' <> all (message_search.has) or exists (select 1 from public.message_tasks x where x.message_id = m.id and private.can_see_task(x.task_id)))
      ))
      and (message_search.is is null or (
        ('thread' <> all (message_search.is) or m.thread_parent_id is not null or m.reply_count > 0)
        and ('saved' <> all (message_search.is) or exists (select 1 from public.saved_messages x where x.message_id = m.id and x.user_id = me))
      ))
  ), places as materialized (
    select c.id, string_to_array(c.dm_key, ':')::uuid[] as people
    from private.open_channels((select array_agg(h.channel_id) from hits h)) o (id) join public.channels c on c.id = o.id
  )
  select h.id, h.file, count(*) over ()
  from hits h join places p on p.id = h.channel_id
  -- Said to someone: in a direct message with them, by anyone else, or mentioning them. A note to yourself is to you.
  where message_search.addressed is null
    or exists (select 1 from public.message_mentions mm where mm.message_id = h.id and mm.member_id = any (message_search.addressed))
    or exists (select 1 from unnest(message_search.addressed) a where a = any (p.people) and (a is distinct from h.author_id or cardinality(p.people) = 1))
  order by h.rank desc, h.created_at desc, h.id desc, h.name, h.file
  limit least(greatest(take, 1), 100) offset greatest(skip, 0);
end;
$$;

-- ───────────────────────────── marked unread ─────────────────────────────
-- What you wrote isn't new to you, so a conversation marked unread from a message of your own (a note to yourself, say)
-- would still count as read. The message it was marked from keeps it unread, until you've read past it.
alter table public.channel_prefs add column unread_from uuid references public.channel_messages (id) on delete set null;
create index channel_prefs_unread_from_idx on public.channel_prefs (unread_from) where unread_from is not null;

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
  perform private.my_channel_prefs(target.channel_id);
  update public.channel_prefs p set unread_from = target.id where p.channel_id = target.channel_id and p.user_id = me;
end;
$$;

-- ───────────────────────────── the sidebar, and Activity ─────────────────────────────
-- The sidebar, as in Slice 4, and with what's marked unread from a message of the reader's own.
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
    select c.*, cm.last_read_message_id
    from public.workspace_members wm
    join public.channel_members cm on cm.workspace_id = wm.workspace_id and cm.user_id = wm.user_id
    join public.channels c on c.id = cm.channel_id
    where wm.user_id = me
      and c.archived_at is null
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
  ) u;
end;
$$;
revoke all on function private.my_sidebar() from public, anon;
grant execute on function private.my_sidebar() to authenticated, service_role;

create or replace view public.channel_sidebar with (security_invoker = true) as
select s.channel_id, s.workspace_id, s.kind, s.name, s.topic, s.client_id, s.matter_id, s.is_private, s.unread_count, s.mention_count,
       s.last_message_at, s.last_read_message_id, s.dm_members, s.muted, s.notify, s.section_id
from private.my_sidebar() s;

-- Reactions by when they were made: Activity looks for the latest.
create index message_reactions_latest_idx on public.message_reactions (workspace_id, created_at desc);
drop index public.message_reactions_workspace_idx;

-- What's the caller's to know, the newest of each kind: mentions, the latest reply in each thread they follow, reactions
-- to what they wrote, being added to a channel, and reminders whose time has come. All of it from the last 90 days, or
-- what came since they last looked.
create or replace function private.activity_found(ws uuid, unseen boolean, most integer)
returns table (kind text, id uuid, at timestamptz, who uuid[], emoji text[], unread boolean)
-- Planned for how far back it looks.
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  -- Someone who never looked is up to date with what came before they joined.
  seen timestamptz := (
    select coalesce(mp.activity_seen_at, wm.created_at) from public.workspace_members wm
    left join public.message_prefs mp on mp.workspace_id = wm.workspace_id and mp.user_id = wm.user_id
    where wm.workspace_id = ws and wm.user_id = me);
  since timestamptz := case when unseen then seen else now() - interval '90 days' end;
begin
  if seen is null then return; end if;
  return query
  with news as materialized (
    -- @here and @channel reach the people in a channel; a mention by name, anyone who may read it.
    select 'mention' as kind, m.id, m.channel_id, m.created_at as at, array[m.author_id] as who, null::text[] as emoji,
           m.created_at > seen and case when m.thread_parent_id is null or m.also_in_channel
             then mk.id is null or (m.created_at, m.id) > (mk.created_at, mk.id)
             else m.created_at > coalesce(f.last_read_at, '-infinity') end as unread
    from (
      select mm.message_id from public.message_mentions mm where mm.member_id = me and mm.workspace_id = ws
      union
      select mm.message_id from public.channel_members cm join public.message_mentions mm on mm.channel_id = cm.channel_id and mm.special is not null
      where cm.user_id = me and cm.workspace_id = ws
    ) x
    join public.channel_messages m on m.id = x.message_id
    left join public.channel_members cm on cm.channel_id = m.channel_id and cm.user_id = me
    left join public.channel_messages mk on mk.id = cm.last_read_message_id
    left join public.thread_follows f on f.parent_id = m.thread_parent_id and f.user_id = me
    where m.author_id is distinct from me and m.deleted_at is null and m.created_at > since
    union all
    select 'thread', r.id, p.channel_id, r.created_at, array[r.author_id], null, r.created_at > seen and r.created_at > f.last_read_at
    from public.thread_follows f
    join public.channel_messages p on p.id = f.parent_id
    cross join lateral (
      select m.id, m.created_at, m.author_id from public.channel_messages m
      where m.thread_parent_id = p.id and m.kind = 'message' and m.deleted_at is null and m.author_id <> me
      order by m.created_at desc, m.id desc limit 1
    ) r
    where f.user_id = me and f.workspace_id = ws and f.following and p.last_reply_at > since and r.created_at > since
    union all
    select 'reaction', m.id, m.channel_id, max(r.created_at), array_agg(r.user_id order by r.created_at desc), array_agg(r.emoji order by r.created_at desc), max(r.created_at) > seen
    from public.channel_messages m join public.message_reactions r on r.message_id = m.id
    where m.author_id = me and m.workspace_id = ws and m.kind = 'message' and m.deleted_at is null and m.created_at > now() - interval '90 days'
      and r.workspace_id = ws and r.user_id <> me
      -- One that's seen is on a message with a new one: all of them are named.
      and exists (select 1 from public.message_reactions n where n.message_id = m.id and n.user_id <> me and n.created_at > since)
    group by m.id
    union all
    -- The channel's line about it, while they're in the channel.
    select 'added', m.id, m.channel_id, m.created_at, array[(m.body ->> 'by')::uuid], null, m.created_at > seen
    from public.channel_messages m join public.channel_members cm on cm.channel_id = m.channel_id and cm.user_id = me
    where m.author_id = me and m.workspace_id = ws and m.kind = 'joined' and m.body ->> 'by' is not null and m.created_at > since
    union all
    select 'reminder', s.message_id, s.channel_id, s.remind_at, '{}', null, s.remind_at > seen
    from public.saved_messages s
    where s.user_id = me and s.workspace_id = ws and s.state = 'in_progress' and s.remind_at <= now()
  )
  select r.kind, r.id, r.at, r.who, r.emoji, r.unread
  from (
    select n.*, row_number() over (partition by n.kind order by n.at desc, n.id) as place
    from news n join private.open_channels((select array_agg(x.channel_id) from news x)) o (id) on o.id = n.channel_id
  ) r
  where r.place <= most
  order by r.at desc, r.id;
end;
$$;
revoke all on function private.activity_found(uuid, boolean, integer) from public, anon;
grant execute on function private.activity_found(uuid, boolean, integer) to authenticated, service_role;

-- The numbers on Messages' rail: threads they follow with a reply they haven't read (their own is read as it's sent, so
-- one of theirs is there only when they marked it unread); mentions and due reminders they haven't seen, and whether
-- there's more they haven't; and the reminders whose time has come.
create or replace function private.message_badges(ws uuid)
returns table (threads integer, activity integer, more boolean, due integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
begin
  return query
  with news as materialized (
    select f.kind in ('mention', 'reminder') as loud from private.activity_found(ws, true, 50) f where f.unread
  ), places as materialized (
    select f.channel_id, 1 as threads, 0 as due from public.thread_follows f
    where f.user_id = me and f.workspace_id = ws and f.following and exists (
      select 1 from public.channel_messages m
      where m.thread_parent_id = f.parent_id and m.created_at > f.last_read_at and m.kind = 'message' and m.deleted_at is null)
    union all
    select s.channel_id, 0, 1 from public.saved_messages s
    where s.user_id = me and s.workspace_id = ws and s.state = 'in_progress' and s.remind_at <= now()
  )
  select coalesce(sum(p.threads), 0)::int, (select count(*)::int from news n where n.loud), exists (select 1 from news n where not n.loud), coalesce(sum(p.due), 0)::int
  from places p join private.open_channels((select array_agg(x.channel_id) from places x)) o (id) on o.id = p.channel_id;
end;
$$;
revoke all on function private.message_badges(uuid) from public, anon;
grant execute on function private.message_badges(uuid) to authenticated, service_role;

-- What the caller has read, as a mark that's another one after they read something, mark it unread, follow a thread or
-- look at Activity. Their other windows go by it. It says nothing of what they read.
create or replace function private.my_reads_mark(ws uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  return concat_ws(' ',
    (select sum(uuid_hash_extended(m.last_read_message_id, 0)) from public.channel_members m where m.user_id = me and m.workspace_id = ws),
    (select count(*) || ' ' || sum((date_part('epoch', f.last_read_at) * 1000000)::bigint) from public.thread_follows f
     where f.user_id = me and f.workspace_id = ws and f.following),
    (select p.activity_seen_at from public.message_prefs p where p.user_id = me and p.workspace_id = ws));
end;
$$;
revoke all on function private.my_reads_mark(uuid) from public, anon;
grant execute on function private.my_reads_mark(uuid) to authenticated, service_role;

-- ───────────────────────────── the firm's log ─────────────────────────────
-- Who deleted a message, and where. What it said stays in message_edits, as an edit's does. One in a private channel or
-- a direct message has no line: the log would tell people outside it that something was said there.
create or replace function private.audit_message_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(
    new.workspace_id, 'message.deleted',
    format('Deleted a message%s in #%s',
      case when m.author_id is distinct from new.replaced_by
           then ' by ' || coalesce((select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = m.author_id), 'Spector') else '' end,
      c.name),
    'message', m.id::text, '{}'::jsonb, new.replaced_by, c.matter_id, c.client_id)
  from public.channel_messages m join public.channels c on c.id = m.channel_id
  where m.id = new.message_id and c.kind in ('general', 'open', 'client', 'matter');
  return null;
end;
$$;
revoke all on function private.audit_message_deleted() from public, anon, authenticated;
create trigger message_edits_audit after insert on public.message_edits
  for each row when (new.reason = 'deleted') execute function private.audit_message_deleted();
