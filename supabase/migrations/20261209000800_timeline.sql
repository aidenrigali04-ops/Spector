-- From the shell branch's 20261207000400_timeline.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 slice 2: one timeline for a client or a person, a page at a time.
--
-- The record read the latest 200 activities, tasks and threads separately and merged them in the
-- app, so anything older was out of reach. This reads them as one list, newest first, filtered by
-- kind or by the colleague who logged each item, and paged by (at, key): two items at the same
-- moment are told apart by their key, so no page repeats or skips one. It runs as the person
-- asking, so the firm's rules apply, and an email thread appears only to its mailbox's owner.
-- The record's pinned note is flagged; `pinned_only` reads it alone, so it can sit on top of the
-- first page however old it is.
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
             else jsonb_build_object('mentions', to_jsonb(a.mentions))
           end as data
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
