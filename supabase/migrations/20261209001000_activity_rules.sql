-- From the shell branch's 20261207000600_activity_rules.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2: notes, calls and meetings as a person writes them.
--
-- A note, a call's notes and a meeting's notes can @mention colleagues. A mention is someone the
-- firm can reach, so each one must be a member of the activity's firm, refused with the error a
-- missing foreign key gives (23503) and the same words whether the id is another firm's member or
-- no one: the refusal says nothing about who exists. A colleague who has since left stays mentioned
-- in what was written before, so an edit only checks the mentions it adds.
create or replace function private.check_mentions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before uuid[] := '{}';
begin
  if tg_op = 'UPDATE' then
    before := coalesce(old.mentions, '{}');
  end if;
  if exists (
    select 1
    from unnest(coalesce(new.mentions, '{}')) as m(user_id)
    where m.user_id <> all (before)
      and not exists (select 1 from public.workspace_members w where w.workspace_id = new.workspace_id and w.user_id = m.user_id)
  ) then
    raise exception 'A mention must be a member of the firm.' using errcode = '23503';
  end if;
  return new;
end;
$$;

revoke all on function private.check_mentions() from public, anon, authenticated;

create trigger activities_check_mentions
  before insert or update of mentions on public.activities
  for each row execute function private.check_mentions();

-- What a note, call or meeting says, when it happened and what it's about are its author's: "Note
-- by Rachel Lee" means Rachel wrote it, so only she can change or delete it. Anyone in the firm can
-- still pin it (a pin is the record's, not the note's). The server (no signed-in person) can, for
-- imports and cleanup. Roles that may correct a colleague's log arrive with firm setup and access.
create or replace function private.check_activity_author()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() is distinct from old.created_by then
    raise exception 'Only the colleague who logged this can change it.' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function private.check_activity_author() from public, anon, authenticated;

create trigger activities_author_only
  before update of kind, client_id, matter_id, person_id, occurred_at, title, body, direction, outcome, duration_minutes, mentions, deleted_at
  or delete on public.activities
  for each row execute function private.check_activity_author();

-- The timeline gives every note, call and meeting its mentions, so the app can show them on each.
create or replace function public.timeline(
  target_object text,
  target_id uuid,
  kinds text[] default null,
  by_member uuid default null,
  before_at timestamptz default null,
  before_key text default null,
  size integer default 50,
  pinned_only boolean default false
)
returns table (
  key text,
  kind text,
  id uuid,
  at timestamptz,
  by_id uuid,
  by_name text,
  title text,
  body text,
  matter_id uuid,
  matter_number text,
  person_id uuid,
  data jsonb,
  pinned boolean
)
language sql stable security invoker set search_path = '' as $$
  with items as (
    select a.kind::text as kind, a.id, a.occurred_at as at, a.created_by as by_id, a.title, a.body,
           a.matter_id, a.person_id,
           case a.kind
             when 'call' then jsonb_build_object('direction', a.direction, 'outcome', a.outcome, 'duration_minutes', a.duration_minutes)
             when 'meeting' then jsonb_build_object('duration_minutes', a.duration_minutes)
             else '{}'::jsonb
           end || jsonb_build_object('mentions', to_jsonb(coalesce(a.mentions, '{}'))) as data
    from public.activities a
    where a.deleted_at is null
      and ((target_object = 'client' and a.client_id = target_id) or (target_object = 'person' and a.person_id = target_id))
    union all
    select 'task', t.id, t.completed_at, t.completed_by, t.title, coalesce(t.notes, ''), t.matter_id, t.person_id, '{}'::jsonb
    from public.tasks t
    where t.deleted_at is null and t.completed_at is not null
      and ((target_object = 'client' and t.client_id = target_id) or (target_object = 'person' and t.person_id = target_id))
    union all
    -- An email thread, by the latest message in it. Its colleague is the mailbox's owner.
    select 'email', m.id, m.last_message_at, b.owner_id, m.subject, coalesce(last.body_text, ''), m.matter_id, null::uuid,
           jsonb_build_object(
             'messages', counted.n,
             'last_from', coalesce(nullif(last.from_name, ''), last.from_address, ''),
             'last_inbound', coalesce(last.direction::text = 'inbound', false)
           )
    from public.mail_threads m
    join public.mailboxes b on b.id = m.mailbox_id
    cross join lateral (select count(*)::int as n from public.mail_messages x where x.thread_id = m.id) counted
    left join lateral (
      select x.direction, x.from_name, x.from_address, x.body_text
      from public.mail_messages x where x.thread_id = m.id
      order by x.sent_at desc limit 1
    ) last on true
    where target_object = 'client' and m.client_id = target_id
  ),
  keyed as (
    select i.kind || ':' || i.id::text as key, i.* from items i
  ),
  pin as (
    select rp.activity_id from public.record_pins rp where rp.object = target_object and rp.record_id = target_id
  )
  select k.key, k.kind, k.id, k.at, k.by_id,
         case when k.by_id is null then null else coalesce(nullif(p.display_name, ''), p.email, 'Former member') end,
         k.title, k.body, k.matter_id, mt.number, k.person_id, k.data,
         k.kind = 'note' and k.id in (select pin.activity_id from pin)
  from keyed k
  left join public.profiles p on p.id = k.by_id
  left join public.matters mt on mt.id = k.matter_id
  where (kinds is null or k.kind = any (kinds))
    and (by_member is null or k.by_id = by_member)
    and (before_at is null or (k.at, k.key) < (before_at, before_key))
    and (not pinned_only or (k.kind = 'note' and k.id in (select pin.activity_id from pin)))
  order by k.at desc, k.key desc
  limit least(greatest(coalesce(size, 50), 1), 200)
$$;

revoke all on function public.timeline(text, uuid, text[], uuid, timestamptz, text, integer, boolean) from public, anon;
grant execute on function public.timeline(text, uuid, text[], uuid, timestamptz, text, integer, boolean) to anon, authenticated, service_role;
