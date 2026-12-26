-- M3 Messages, Slice 5: search, how long messages are kept, and legal holds (docs/phases/m3-messages.md).
--
-- A search starts from the conversations private.can_read_channel opens to the caller, so nothing else is looked at or
-- counted. A firm's limits delete messages for good, with their files. A legal hold on a matter stops that, and every
-- other way to delete what's in its channel.

-- ───────────────────────────── the words a message is found by ─────────────────────────────
-- A text as words with spaces between them, as `wordsIn` in @spector/core splits it: without case, accents or
-- apostrophes, and every other mark a space, so "nda_v2.docx" and "5.1" are found by their parts.
create or replace function private.search_words(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select pg_catalog.regexp_replace(
    pg_catalog.translate(private.fold(t), $c$!"#$%&()*+,-./:;<=>?@[\]^_`{|}~'’‘ʼ$c$, repeat(' ', 31)),
    '[\u00A1-\u00A9\u00AB-\u00B1\u00B4\u00B6-\u00B8\u00BB\u00BF\u00D7\u00F7\u2000-\u2BFF\u3000-\u3004\u3008-\u3020\uFE00-\uFE0F\uFF01-\uFF0F\U0001F000-\U0001FAFF]+',
    ' ', 'g'
  )
$$;
revoke all on function private.search_words(text) from public, anon;
grant execute on function private.search_words(text) to authenticated, service_role;

alter table public.channel_messages
  alter column search set expression as (to_tsvector('simple', private.search_words(body_text)));
-- A file is found by its name.
alter table public.message_files
  add column search tsvector generated always as (to_tsvector('simple', private.search_words(name))) stored;
create index message_files_search_idx on public.message_files using gin (search);

-- ───────────────────────────── search ─────────────────────────────
-- Messages, or the files sent with them, in the conversations open to the caller. `words` is a to_tsquery of what to
-- look for; null looks at everything the rest lets through. A null list is no filter, and an empty one lets nothing
-- through. `newest` orders by time; otherwise a better match goes first, a message losing up to three quarters of its
-- weight with age, half of that every 90 days.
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
begin
  if me is null or not private.is_workspace_member(message_search.workspace_id) then return; end if;
  return query
  with places as materialized (
    select c.id, string_to_array(c.dm_key, ':')::uuid[] as people
    from public.channels c
    where c.workspace_id = message_search.workspace_id
      and (message_search.channels is null or c.id = any (message_search.channels))
      and (message_search.not_channels is null or c.id <> all (message_search.not_channels))
      and private.can_read_channel(c.id)
  )
  select m.id, f.id, count(*) over ()
  from places p
  join public.channel_messages m on m.channel_id = p.id
  left join public.message_files f on message_search.files and f.message_id = m.id
  where m.kind = 'message' and m.deleted_at is null
    and (not message_search.files or f.id is not null)
    and (q is null or case when message_search.files then f.search @@ q else m.search @@ q end)
    and (message_search.authors is null or m.author_id = any (message_search.authors))
    and (message_search.not_authors is null or m.author_id is null or m.author_id <> all (message_search.not_authors))
    and (message_search.since is null or m.created_at >= message_search.since)
    and (message_search.until is null or m.created_at < message_search.until)
    -- Said to someone: in a direct message with them, by anyone else, or mentioning them. A note to yourself is to you.
    and (message_search.addressed is null
      or exists (select 1 from public.message_mentions mm where mm.message_id = m.id and mm.member_id = any (message_search.addressed))
      or exists (select 1 from unnest(message_search.addressed) a where a = any (p.people) and (a is distinct from m.author_id or cardinality(p.people) = 1)))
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
  order by
    case when newest or q is null then 0
         else ts_rank(case when message_search.files then f.search else m.search end, q, 1)
              * (0.25 + 0.75 * power(0.5, greatest(extract(epoch from now() - m.created_at), 0) / (86400 * 90))) end desc,
    m.created_at desc, m.id desc, f.name, f.id
  limit least(greatest(take, 1), 100) offset greatest(skip, 0);
end;
$$;
revoke all on function public.message_search(uuid, boolean, text, uuid[], uuid[], uuid[], uuid[], uuid[], text[], text[], timestamptz, timestamptz, boolean, integer, integer) from public, anon;
grant execute on function public.message_search(uuid, boolean, text, uuid[], uuid[], uuid[], uuid[], uuid[], text[], text[], timestamptz, timestamptz, boolean, integer, integer) to authenticated, service_role;

-- ───────────────────────────── legal holds ─────────────────────────────
-- While a matter is on hold, nothing in its channel can be deleted, and neither can the matter. A released hold stays
-- on record. Everyone who can open the matter sees it's on hold, and why.
create table public.matter_holds (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  placed_by uuid references auth.users (id) on delete set null,
  placed_at timestamptz not null default now(),
  released_by uuid references auth.users (id) on delete set null,
  released_at timestamptz,
  constraint matter_holds_released check (released_at >= placed_at)
);
create unique index matter_holds_active_idx on public.matter_holds (matter_id) where released_at is null;
create index matter_holds_matter_idx on public.matter_holds (matter_id, placed_at desc);
create index matter_holds_workspace_idx on public.matter_holds (workspace_id);
create index matter_holds_placed_by_idx on public.matter_holds (placed_by);
create index matter_holds_released_by_idx on public.matter_holds (released_by);

alter table public.matter_holds enable row level security;
revoke all on public.matter_holds from anon, authenticated;
grant select on public.matter_holds to authenticated;
grant all on public.matter_holds to service_role;
create policy matter_holds_select on public.matter_holds for select to authenticated
  using (private.can_read_matter(matter_id));

create or replace function private.channel_held(ch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.channels c join public.matter_holds h on h.matter_id = c.matter_id
    where c.id = ch and h.released_at is null
  );
$$;
revoke all on function private.channel_held(uuid) from public, anon;
grant execute on function private.channel_held(uuid) to authenticated, service_role;

-- The matter, for an owner or admin who can open it. A wall holds for them too.
create or replace function private.matter_for_records(matter uuid, refusal text)
returns public.matters language plpgsql stable security invoker set search_path = '' as $$
declare
  m public.matters;
begin
  select * into m from public.matters x where x.id = matter;
  if not found or not private.can_read_matter(m.id) then
    raise exception 'That matter isn''t open to you.' using errcode = '42501';
  end if;
  if not private.is_workspace_admin(m.workspace_id) then
    raise exception '%', refusal using errcode = '42501';
  end if;
  return m;
end;
$$;
revoke all on function private.matter_for_records(uuid, text) from public, anon;
grant execute on function private.matter_for_records(uuid, text) to authenticated, service_role;

create or replace function public.matter_place_hold(matter_id uuid, reason text)
returns public.matter_holds language plpgsql security definer set search_path = '' as $$
declare
  m public.matters := private.matter_for_records(matter_place_hold.matter_id, 'Only an owner or admin can place a legal hold.');
  why text := btrim(coalesce(matter_place_hold.reason, ''));
  h public.matter_holds;
begin
  if m.deleted_at is not null then
    raise exception 'This matter was deleted. Restore it first.' using errcode = '22023';
  end if;
  if why = '' then raise exception 'Say why this matter is on hold.' using errcode = '22023'; end if;
  if length(why) > 500 then raise exception 'A reason can be up to 500 characters.' using errcode = '22001'; end if;
  -- Waits for a limit that's deleting from the channel right now; the next one sees the hold.
  perform 1 from public.channels c where c.matter_id = m.id for no key update;
  insert into public.matter_holds (workspace_id, matter_id, reason, placed_by) values (m.workspace_id, m.id, why, (select auth.uid()))
  on conflict do nothing returning * into h;
  if h.id is null then raise exception 'This matter is already on legal hold.' using errcode = '22023'; end if;
  return h;
end;
$$;

create or replace function public.matter_release_hold(matter_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.matters := private.matter_for_records(matter_release_hold.matter_id, 'Only an owner or admin can release a legal hold.');
begin
  update public.matter_holds h set released_at = now(), released_by = (select auth.uid()) where h.matter_id = m.id and h.released_at is null;
  if not found then raise exception 'This matter isn''t on legal hold.' using errcode = '22023'; end if;
end;
$$;
revoke all on function public.matter_place_hold(uuid, text), public.matter_release_hold(uuid) from public, anon;
grant execute on function public.matter_place_hold(uuid, text), public.matter_release_hold(uuid) to authenticated, service_role;

-- A matter on hold can't be deleted, to be restored or for good.
create or replace function private.keep_held()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.matter_holds h where h.matter_id = old.id and h.released_at is null) then
    raise exception 'on_hold' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.keep_held() from public, anon, authenticated;
create trigger matters_keep_held before delete on public.matters
  for each row execute function private.keep_held();
create trigger matters_keep_held_listed before update of deleted_at on public.matters
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.keep_held();

create or replace function private.audit_hold()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  label text;
begin
  select m.name || coalesce(' (' || m.number || ')', '') into label from public.matters m where m.id = new.matter_id;
  if tg_op = 'INSERT' then
    perform private.audit(new.workspace_id, 'matter.hold_placed', format('Put %s on legal hold', label),
      'matter', new.matter_id::text, jsonb_build_object('reason', new.reason), new.placed_by);
  elsif old.released_at is null and new.released_at is not null then
    perform private.audit(new.workspace_id, 'matter.hold_released', format('Released the legal hold on %s', label),
      'matter', new.matter_id::text, jsonb_build_object('placed_at', new.placed_at), new.released_by);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_hold() from public, anon, authenticated;
create trigger matter_holds_audit after insert or update of released_at on public.matter_holds
  for each row execute function private.audit_hold();

-- As in Slice 3, and not in the channel of a matter on hold.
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
  if private.channel_held(msg.channel_id) then
    raise exception 'This matter is on legal hold, so nothing in its channel can be deleted.' using errcode = '42501';
  end if;

  insert into public.message_edits (workspace_id, message_id, body, body_text, replaced_by, reason)
  values (msg.workspace_id, msg.id, msg.body, msg.body_text, me, 'deleted');
  update public.channel_messages m
  set body = '{"type":"doc","content":[]}'::jsonb, body_text = '', deleted_at = clock_timestamp(), deleted_by = me
  where m.id = msg.id;
  delete from public.message_mentions mm where mm.message_id = msg.id;
  if msg.thread_parent_id is not null then perform private.count_replies(msg.thread_parent_id); end if;
end;
$$;

-- ───────────────────────────── files to remove ─────────────────────────────
-- Where the files of messages that are gone were kept. The server removes each from storage, then its row here.
create table public.message_file_removals (
  storage_path text primary key,
  queued_at timestamptz not null default now()
);
create index message_file_removals_queued_idx on public.message_file_removals (queued_at);
alter table public.message_file_removals enable row level security;
revoke all on public.message_file_removals from anon, authenticated;
grant all on public.message_file_removals to service_role;

create or replace function private.queue_file_removals()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.message_file_removals (storage_path) select g.storage_path from gone g on conflict do nothing;
  return null;
end;
$$;
revoke all on function private.queue_file_removals() from public, anon, authenticated;
create trigger message_files_queue_removal after delete on public.message_files
  referencing old table as gone for each statement execute function private.queue_file_removals();

-- ───────────────────────────── how long messages are kept ─────────────────────────────
-- A firm's limit for each kind of conversation, in days; none, or null, keeps them forever.
create table public.retention_rules (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  scope text not null check (scope in ('records', 'public', 'private', 'direct')),
  days integer check (days between 1 and 36500),
  -- Nothing goes before this, so a limit set by mistake can be taken back.
  starts_at timestamptz not null default now() + interval '1 day',
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (workspace_id, scope)
);
create index retention_rules_set_by_idx on public.retention_rules (set_by);

alter table public.retention_rules enable row level security;
revoke all on public.retention_rules from anon, authenticated;
grant select on public.retention_rules to authenticated;
grant all on public.retention_rules to service_role;
create policy retention_rules_select on public.retention_rules for select to authenticated
  using (private.is_workspace_member(workspace_id));

-- Which limit a conversation goes by, as `retentionScope` in @spector/core says.
create or replace function private.retention_scope(kind public.channel_kind)
returns text language sql immutable set search_path = '' as $$
  select case when kind in ('client', 'matter') then 'records' when kind in ('dm', 'group_dm') then 'direct'
              when kind = 'private' then 'private' else 'public' end;
$$;
-- "90 days", "1 year": `daysText` in @spector/core.
create or replace function private.days_text(days integer)
returns text language sql immutable set search_path = '' as $$
  select case when days % 365 = 0 then days / 365 || case when days = 365 then ' year' else ' years' end
              else days || case when days = 1 then ' day' else ' days' end end;
$$;
-- The threads in a conversation that are past a limit: a message with all its replies, once the last is that old.
create or replace function private.threads_past(ch uuid, days integer)
returns setof uuid language sql stable security invoker set search_path = '' as $$
  select m.id from public.channel_messages m
  where m.channel_id = ch and m.thread_parent_id is null and m.created_at < now() - make_interval(days => days)
    and not exists (select 1 from public.channel_messages r where r.thread_parent_id = m.id and r.created_at >= now() - make_interval(days => days));
$$;
revoke all on function private.retention_scope(public.channel_kind), private.days_text(integer), private.threads_past(uuid, integer) from public, anon;
grant execute on function private.retention_scope(public.channel_kind), private.days_text(integer), private.threads_past(uuid, integer) to authenticated, service_role;

-- Sets a limit, or takes it away (no days). It starts a day later.
create or replace function public.message_set_retention(workspace_id uuid, scope text, days integer)
returns public.retention_rules language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  rule public.retention_rules;
begin
  if me is null or not private.is_workspace_admin(message_set_retention.workspace_id) then
    raise exception 'Only an owner or admin can change how long messages are kept.' using errcode = '42501';
  end if;
  if message_set_retention.scope is null or message_set_retention.scope not in ('records', 'public', 'private', 'direct') then
    raise exception 'unknown kind of conversation' using errcode = '22023';
  end if;
  if message_set_retention.days not between 1 and 36500 then
    raise exception 'Choose from one day to a hundred years.' using errcode = '22023';
  end if;
  insert into public.retention_rules as r (workspace_id, scope, days, set_by)
  values (message_set_retention.workspace_id, message_set_retention.scope, message_set_retention.days, me)
  on conflict on constraint retention_rules_pkey
  do update set days = excluded.days, starts_at = excluded.starts_at, set_by = excluded.set_by, set_at = now()
  where r.days is distinct from excluded.days;
  select * into rule from public.retention_rules r
  where r.workspace_id = message_set_retention.workspace_id and r.scope = message_set_retention.scope;
  return rule;
end;
$$;
revoke all on function public.message_set_retention(uuid, text, integer) from public, anon;
grant execute on function public.message_set_retention(uuid, text, integer) to authenticated, service_role;

create or replace function private.audit_retention()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  which text := case new.scope when 'records' then 'messages in client and matter channels' when 'public' then 'messages in public channels'
                               when 'private' then 'messages in private channels' else 'direct messages' end;
  was integer := case when tg_op = 'UPDATE' then old.days end;
begin
  if new.days is not distinct from was then return null; end if;
  perform private.audit(new.workspace_id, 'messages.retention_changed',
    case when new.days is null then format('Set %s to be kept forever', which)
         else format('Set %s to be deleted after %s', which, private.days_text(new.days)) end,
    'workspace', new.workspace_id::text, jsonb_build_object('scope', new.scope, 'from', was, 'to', new.days), new.set_by);
  return null;
end;
$$;
revoke all on function private.audit_retention() from public, anon, authenticated;
create trigger retention_rules_audit after insert or update of days on public.retention_rules
  for each row execute function private.audit_retention();

-- What a limit would take if it started now: how many messages in how many conversations, and how many a hold keeps, of
-- the holds the caller can see: a wall holds for owners and admins too.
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
    where x.workspace_id = message_retention_preview.workspace_id and private.retention_scope(x.kind) = message_retention_preview.scope
  ) c
  cross join lateral private.threads_past(c.id, message_retention_preview.days) t (id)
  join public.channel_messages m on (m.id = t.id or m.thread_parent_id = t.id) and m.kind = 'message' and m.deleted_at is null;
end;
$$;
revoke all on function public.message_retention_preview(uuid, text, integer) from public, anon;
grant execute on function public.message_retention_preview(uuid, text, integer) to authenticated, service_role;

-- Deletes what's past its firm's limit, up to 2,000 threads at a time: the server's alone (pg_cron every ten minutes,
-- and the app now and then). A conversation is locked while it's gone through, and skipped while its matter is on hold
-- and for a day after, so a hold released by mistake can be placed again. Returns how many threads went.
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
    join public.channels c on c.workspace_id = l.workspace_id and private.retention_scope(c.kind) = l.scope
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
revoke all on function public.message_sweep() from public, anon;
grant execute on function public.message_sweep() to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $cron$select cron.schedule('spector-messages-limits', '*/10 * * * *', 'select public.message_sweep()')$cron$;
  end if;
end $$;

-- ───────────────────────────── exports ─────────────────────────────
-- Every file sent in a matter's channel, those of deleted messages too, which nobody sees in the app. The rest of an
-- export is read as whoever asks for it.
create or replace function public.message_export_files(matter_id uuid)
returns setof public.message_files language plpgsql stable security definer set search_path = '' as $$
declare
  m public.matters := private.matter_for_records(message_export_files.matter_id, 'Only an owner or admin can export a matter''s messages.');
begin
  return query
    select f.* from public.message_files f join public.channels c on c.id = f.channel_id
    where c.matter_id = m.id and f.message_id is not null order by f.created_at, f.id;
end;
$$;
revoke all on function public.message_export_files(uuid) from public, anon;
grant execute on function public.message_export_files(uuid) to authenticated, service_role;
