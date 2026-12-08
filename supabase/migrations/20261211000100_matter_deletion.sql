-- M1 Clients and matters, slice 3: deleting and restoring a matter.
--
-- A matter is deleted as a client or person is: marked, signed by the database, audited, and
-- restorable for 90 days from Recently deleted or its record. A deleted matter leaves the firm's lists
-- and counts: the Matters index and board (matter_index already leaves it out), its client's counts and
-- matter numbers, and the roles People shows. Its parties stay in conflict searches, marked as no
-- longer on a live matter: whoever was on the other side of it is still a possible conflict (party_rules
-- searches them, and People shows only the roles held on live matters). A restored matter comes back as it
-- was: restoring isn't opening, so an open matter whose conflicts went back to review while it was open
-- (a party joined it) is still open.

-- ───────────────────────────── 1. delete, restore, and who did it ─────────────────────────────
create index matters_deleted_at_idx on public.matters (workspace_id, deleted_at) where deleted_at is not null;

-- Stamping, checking and auditing a matter's deletion come with main's 20261209001500_move_matter (its
-- audit_deletion keeps a matter's line behind the matter's wall), so they aren't made again here.

-- As in move_matter: a matter opens only when its conflicts are cleared and its engagement is signed.
-- Restoring isn't opening, so a restored matter isn't asked again.
create or replace function private.guard_matter_opening()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open')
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

