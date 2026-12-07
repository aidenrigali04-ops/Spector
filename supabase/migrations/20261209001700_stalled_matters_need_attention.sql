-- From the shell branch's 20261207001300_stalled_matters_need_attention.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 Clients and matters, slice 3: a stalled matter needs attention.
--
-- Clients' Needs attention lists the clients with an overdue task or an email waiting two days for a
-- reply; a client with a matter that has sat in its stage too long joins them. The count reads
-- matter_index, so what "stalled" means is said in one place: past the stage's limit, in whole days on
-- the firm's calendar. Each view gains its column at the end; their grants carry over.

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
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'open') as open_matters,
  (select count(*) from public.matters m where m.client_id = c.id and m.status = 'intake') as intake_matters,
  (select count(*) from public.tasks t
    where t.client_id = c.id and t.completed_at is null and t.deleted_at is null and t.due_at < now()) as overdue_tasks,
  (select count(*) from public.mail_threads th
    where th.client_id = c.id and th.last_message_at < now() - interval '2 days'
      and (select mm.direction = 'inbound' and not private.is_firm_address(th.workspace_id, mm.from_address)
           from public.mail_messages mm
           where mm.thread_id = th.id order by mm.sent_at desc limit 1)) as unanswered_emails,
  coalesce((select string_agg(m.number, ' ' order by m.number) from public.matters m where m.client_id = c.id), '')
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

create or replace view public.client_index with (security_invoker = on) as
select
  id, workspace_id, kind, name, sort_name, email, phone, domain, status, practice_area, industry, source, address,
  ai_consent, client_since, responsible_id, responsible_name, originating_id, originating_name, last_activity_at,
  created_at, updated_at, properties, search_text, open_matters, intake_matters, overdue_tasks, unanswered_emails,
  matter_numbers, stalled_matters
from public.client_records
where deleted_at is null;
