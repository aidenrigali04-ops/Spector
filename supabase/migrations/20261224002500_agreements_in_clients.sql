-- Agreements, part 6: a signed agreement lands in Clients.
--
-- Once everyone has signed, an agreement is part of the client's history, as an e-signature tool's documents
-- are on a CRM record: it shows on the timeline of its client, of its matter and of the people at the client
-- who signed it ("Agreement signed"), dated when it completed. The timeline is main's latest
-- (20261223002400_merge_records.sql, with its merges), unchanged but for the one branch that adds it.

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
    select a.kind::text as kind, a.id::text as ref, a.id, a.occurred_at as at, a.created_by as by_id, a.title, a.body,
           a.matter_id, a.person_id,
           case a.kind
             when 'call' then jsonb_build_object('direction', a.direction, 'outcome', a.outcome, 'duration_minutes', a.duration_minutes)
             when 'meeting' then jsonb_build_object('duration_minutes', a.duration_minutes)
             else '{}'::jsonb
           end || jsonb_build_object('mentions', to_jsonb(coalesce(a.mentions, '{}'))) as data
    from public.activities a
    where a.deleted_at is null
      and ((target_object = 'client' and a.client_id = target_id)
        or (target_object = 'person' and a.person_id = target_id)
        or (target_object = 'matter' and a.matter_id = target_id))
    union all
    select 'task', t.id::text, t.id, t.completed_at, t.completed_by, t.title, coalesce(t.notes, ''), t.matter_id, t.person_id, '{}'::jsonb
    from public.tasks t
    where t.deleted_at is null and t.completed_at is not null
      and ((target_object = 'client' and t.client_id = target_id)
        or (target_object = 'person' and t.person_id = target_id)
        or (target_object = 'matter' and t.matter_id = target_id))
    union all
    -- An email thread, by the latest message in it. Its colleague is the mailbox's owner.
    select 'email', m.id::text, m.id, m.last_message_at, b.owner_id, m.subject, coalesce(last.body_text, ''), m.matter_id, null::uuid,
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
    where (target_object = 'client' and m.client_id = target_id)
       or (target_object = 'matter' and m.matter_id = target_id)
    union all
    -- A move between stages. A matter placed in its first work stage as it opens hasn't moved there:
    -- its move to Open says so. Its id is the matter's, for opening it.
    select 'stage', lpad(pc.id::text, 19, '0'), sm.id, pc.changed_at, pc.changed_by,
           'Moved to ' || coalesce(ts.name, 'a stage since removed'), '', sm.id, null::uuid,
           jsonb_build_object('from', fs.name, 'to', ts.name, 'pipeline', tp.name,
             'matter_number', sm.number, 'matter_name', sm.name)
    from public.property_changes pc
    join public.matters sm on sm.id = pc.record_id
    left join public.pipeline_stages ts on ts.id::text = pc.new_value #>> '{}'
    left join public.pipelines tp on tp.id = ts.pipeline_id
    left join public.pipeline_stages fs on fs.id::text = pc.old_value #>> '{}'
    where pc.object = 'matter'
      and jsonb_typeof(pc.new_value) = 'string'
      and (pc.property = 'intake_stage_id' or (pc.property = 'work_stage_id' and jsonb_typeof(pc.old_value) = 'string'))
      and sm.deleted_at is null
      and ((target_object = 'matter' and sm.id = target_id) or (target_object = 'client' and sm.client_id = target_id))
    union all
    -- A merge, on both records.
    select 'merge', r.id::text,
           case when r.kept_id = target_id then r.merged_id else r.kept_id end,
           r.merged_at, r.merged_by,
           case when r.kept_id = target_id then 'Merged ' || r.merged_name || ' into this record'
                else 'Merged into ' || coalesce(kept.name, 'another record') end,
           '', null::uuid, null::uuid,
           jsonb_build_object(
             'role', case when r.kept_id = target_id then 'kept' else 'merged' end,
             'other_id', case when r.kept_id = target_id then r.merged_id else r.kept_id end,
             'other_name', case when r.kept_id = target_id then r.merged_name else kept.name end,
             'moved', r.moved,
             'took', to_jsonb(r.took))
    from public.record_merges r
    left join lateral (
      select c.name from public.clients c where r.object = 'client' and c.id = r.kept_id
      union all
      select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email)
      from public.people p where r.object = 'person' and p.id = r.kept_id
    ) kept on true
    where r.object = target_object and (r.kept_id = target_id or r.merged_id = target_id)
    union all
    -- An agreement, once everyone has signed it: on its client, its matter, and the people at the client who
    -- signed it, at the moment it completed. Its colleague is whoever sent it; who signed, its value and the
    -- signed copy's fingerprint come with it. Read as the member, so a walled matter's agreement stays walled.
    select 'agreement', ag.id::text, ag.id, ag.completed_at, ag.sent_by, ag.title, '', ag.matter_id,
           (select r.person_id from public.agreement_recipients r
            where r.agreement_id = ag.id and r.person_id is not null and r.role in ('signer', 'approver')
            order by r.signing_order, r.created_at limit 1),
           jsonb_build_object(
             'signers', coalesce((select jsonb_agg(r.name order by r.completed_at, r.signing_order)
                                  from public.agreement_recipients r
                                  where r.agreement_id = ag.id and r.status in ('signed', 'approved')), '[]'::jsonb),
             'value_cents', ag.value_cents,
             'currency', ag.currency,
             'hash', ag.content_hash)
    from public.agreements ag
    -- Found through the record's own index (client, matter, or the person's place on it), not by scanning
    -- every completed agreement. A person shows it only if they were asked to sign or approve it: a copy
    -- sent to them isn't something they did.
    where ag.id in (
            select x.id from public.agreements x where target_object = 'client' and x.client_id = target_id
            union all
            select x.id from public.agreements x where target_object = 'matter' and x.matter_id = target_id
            union all
            select r.agreement_id from public.agreement_recipients r
            where target_object = 'person' and r.person_id = target_id and r.role in ('signer', 'approver'))
      and ag.status = 'completed' and ag.completed_at is not null and ag.deleted_at is null
  ),
  keyed as (
    select i.kind || ':' || i.ref as key, i.* from items i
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

