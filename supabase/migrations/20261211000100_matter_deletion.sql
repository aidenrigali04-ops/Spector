-- M1 Clients and matters, slice 3: deleting and restoring a matter.
--
-- A matter is deleted as a client or person is: marked, signed by the database, audited, and
-- restorable for 90 days from Recently deleted or its record. A deleted matter leaves the firm's lists
-- and counts: the Matters index and board (matter_index already leaves it out), its client's counts and
-- matter numbers, and the roles People shows. Its parties stay in conflict searches, marked as no
-- longer on a live matter: whoever was on the other side of it is still a possible conflict. Bringing
-- back an open matter is held to what opening one needs.

-- ───────────────────────────── 1. delete, restore, and who did it ─────────────────────────────
create index matters_deleted_at_idx on public.matters (workspace_id, deleted_at) where deleted_at is not null;

-- Stamping, checking and auditing a matter's deletion come with main's 20261209001500_move_matter (its
-- audit_deletion keeps a matter's line behind the matter's wall), so they aren't made again here.

-- As in move_matter: a restored open matter is back on the firm's lists as open, so it's held to
-- what opening one needs.
create or replace function private.guard_matter_opening()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'open'
     and (tg_op = 'INSERT' or old.status is distinct from 'open'
          or (old.deleted_at is not null and new.deleted_at is null))
     and (new.conflicts_status <> 'cleared' or new.engagement_status <> 'signed') then
    raise exception 'A matter opens only after its conflicts are cleared and its engagement is signed.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

-- A deleted matter can't be followed, as a deleted client or person can't.
create or replace function private.check_follow()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.clients c
      where new.object = 'client' and c.id = new.record_id and c.workspace_id = new.workspace_id and c.deleted_at is null
    union all
    select 1 from public.people p
      where new.object = 'person' and p.id = new.record_id and p.workspace_id = new.workspace_id and p.deleted_at is null
    union all
    select 1 from public.matters m
      where new.object = 'matter' and m.id = new.record_id and m.workspace_id = new.workspace_id and m.deleted_at is null
  ) then
    raise exception 'There''s no such record to follow.' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- ───────────────────────────── 2. Recently deleted ─────────────────────────────
create or replace view public.deleted_records with (security_invoker = on) as
select 'client'::text as object, c.id, c.workspace_id, c.name, c.deleted_at, d.display_name as deleted_by_name,
  c.deleted_at + interval '90 days' as purge_after
from public.clients c
left join public.profiles d on d.id = c.deleted_by
where c.deleted_at >= now() - interval '90 days'
union all
select 'person'::text, p.id, p.workspace_id, concat_ws(' ', p.first_name, p.last_name), p.deleted_at, d.display_name,
  p.deleted_at + interval '90 days'
from public.people p
left join public.profiles d on d.id = p.deleted_by
where p.deleted_at >= now() - interval '90 days'
union all
select 'matter'::text, m.id, m.workspace_id, format('%s (%s)', m.name, m.number), m.deleted_at, d.display_name,
  m.deleted_at + interval '90 days'
from public.matters m
left join public.profiles d on d.id = m.deleted_by
where m.deleted_at >= now() - interval '90 days';

-- ───────────────────────────── 3. a client's counts, without deleted matters ─────────────────────────────
-- As in stalled_matters_need_attention, with deleted matters left out of the counts and the numbers.
create or replace view public.client_records with (security_invoker = on) as
select
  c.id,
  c.workspace_id,
  c.kind,
  c.name,
  c.name_folded as sort_name,
  c.email,
  c.phone,
  c.domain,
  c.status,
  c.practice_area,
  c.industry,
  c.source,
  c.address,
  c.ai_consent,
  c.client_since,
  c.responsible_id,
  r.display_name as responsible_name,
  c.originating_id,
  o.display_name as originating_name,
  c.last_activity_at,
  c.created_at,
  c.updated_at,
  c.properties,
  c.search_text,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'open' and m.deleted_at is null) as open_matters,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'intake' and m.deleted_at is null) as intake_matters,
  (select count(*) from public.tasks t
    where t.client_id = c.id and t.completed_at is null and t.deleted_at is null and t.due_at < now()) as overdue_tasks,
  (select count(*) from public.mail_threads th
    where th.client_id = c.id and th.last_message_at < now() - interval '2 days'
      and (select mm.direction = 'inbound' and not private.is_firm_address(th.workspace_id, mm.from_address)
           from public.mail_messages mm
           where mm.thread_id = th.id order by mm.sent_at desc limit 1)) as unanswered_emails,
  coalesce((select string_agg(m.number, ' ' order by m.number) from public.matters m where m.client_id = c.id and m.deleted_at is null), '')
    as matter_numbers,
  c.deleted_at,
  c.deleted_by,
  d.display_name as deleted_by_name,
  -- Its live matters that have sat in their stage past the stage's limit, as the Matters index says.
  (select count(*) from public.matter_index mi where mi.client_id = c.id and mi.stalled) as stalled_matters
from public.clients c
left join public.profiles r on r.id = c.responsible_id
left join public.profiles o on o.id = c.originating_id
left join public.profiles d on d.id = c.deleted_by
where c.deleted_at is null or c.deleted_at >= now() - interval '90 days';

-- ───────────────────────────── 4. People's roles, on live matters ─────────────────────────────
-- As in party_rules, with only the roles held on live matters.
create or replace view public.person_index with (security_invoker = on) as
select
  p.id,
  'person'::text as record,
  p.workspace_id,
  concat_ws(' ', p.first_name, p.last_name) as name,
  p.name_folded as sort_name,
  p.email,
  p.phone,
  p.title,
  p.company,
  c.id as client_id,
  c.name as client_name,
  null::public.client_status as status,
  case when c.id is null then '{}'::text[] else p.client_roles end as contact_roles,
  coalesce(
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.person_id = p.id and mp.removed_at is null),
    '{}'::text[]
  ) as party_roles,
  p.last_activity_at,
  p.created_at,
  p.search_text || coalesce(' ' || c.name_folded, '') as search_text
from public.people p
left join public.clients c on c.id = p.client_id and c.deleted_at is null
where p.deleted_at is null
union all
select
  c.id,
  'client'::text,
  c.workspace_id,
  c.name,
  c.name_folded,
  c.email,
  c.phone,
  null::text,
  null::text,
  null::uuid,
  null::text,
  c.status,
  '{}'::text[],
  coalesce(
    (select array_agg(distinct mp.role order by mp.role)::text[] from public.matter_parties mp
     join public.matters m on m.id = mp.matter_id and m.deleted_at is null
     where mp.client_id = c.id and mp.removed_at is null),
    '{}'::text[]
  ),
  c.last_activity_at,
  c.created_at,
  c.search_text
from public.clients c
where c.kind = 'person' and c.deleted_at is null;

-- ───────────────────────────── 5. conflict searches ─────────────────────────────
-- As in party_rules. A party on a deleted matter is still found, marked as removed: no longer on a
-- live matter, but once on the other side of one.
create or replace function public.conflict_search(q text, ws uuid)
returns table (
  kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text,
  deleted boolean, removed boolean
)
language sql stable security invoker set search_path = '' as $$
  with folded as (
    select private.fold(btrim(q)) as text
    where length(btrim(q)) >= 2
  ),
  significant as (
    select distinct w
    from folded, regexp_split_to_table(folded.text, '[[:space:][:punct:]“”‘’«»–—]+') as w
    where length(w) >= 2
      and w <> all (array[
        'the', 'and', 'of', 'for', 'llc', 'inc', 'co', 'corp', 'corporation', 'company', 'ltd', 'limited',
        'pllc', 'llp', 'lp', 'pc', 'pa', 'plc', 'group', 'holdings'
      ])
  ),
  needles as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
    from significant
    union all
    -- Only filler words ("The Group"): look for the whole phrase instead.
    select '%' || replace(replace(replace(folded.text, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    from folded
    where not exists (select 1 from significant)
  )
  select kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed
  from (
    select 'client'::text, c.id, c.name, null::uuid, null::text, null::text, null::text, c.status::text,
      c.deleted_at is not null, false,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.clients c
    where c.workspace_id = ws
    union all
    select 'client', c.id, c.name, m.id, m.name, m.number, mp.role::text, c.status::text,
      c.deleted_at is not null, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where c.name_folded like n.pattern)
    from public.matter_parties mp
    join public.clients c on c.id = mp.client_id
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws
    union all
    select 'person', p.id, p.first_name || coalesce(' ' || p.last_name, ''), m.id, m.name, m.number, mp.role::text, null,
      p.deleted_at is not null, coalesce(mp.removed_at is not null or m.deleted_at is not null, false),
      (select count(*) from needles n where p.name_folded like n.pattern)
    from public.people p
    left join public.matter_parties mp on mp.person_id = p.id
    left join public.matters m on m.id = mp.matter_id
    where p.workspace_id = ws
    union all
    select 'organization', mp.id, mp.organization, m.id, m.name, m.number, mp.role::text, null,
      false, mp.removed_at is not null or m.deleted_at is not null,
      (select count(*) from needles n where mp.organization_folded like n.pattern)
    from public.matter_parties mp
    join public.matters m on m.id = mp.matter_id
    where mp.workspace_id = ws and mp.organization is not null
  ) hits (kind, record_id, name, matter_id, matter_name, matter_number, role, status, deleted, removed, matched)
  where matched > 0
  order by matched desc, deleted, removed, kind, name, matter_number nulls first
  limit 50
$$;
