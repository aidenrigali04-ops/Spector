-- What a client owes, on the Clients list's view (M5, Slice 5b): how many of their invoices are overdue, which Needs
-- attention will count, and what is due on all of them, which the list's Due column will show. Both read invoices as the
-- member, so they are 0 for someone who can't see billing, and leave out a matter the member can't open.

-- A client's open invoices, by when they are due.
create index invoices_client_open_idx on public.invoices (client_id, due_on) where status = 'open';

-- As 20261223000400's, with the two last.
create or replace view public.client_index with (security_invoker = on) as
select
  r.id, r.workspace_id, r.kind, r.name, r.sort_name, r.email, r.phone, r.domain, r.status, r.practice_area, r.industry,
  r.source, r.address, r.ai_consent, r.client_since, r.responsible_id, r.responsible_name, r.originating_id,
  r.originating_name, r.last_activity_at, r.created_at, r.updated_at, r.properties, r.search_text, r.open_matters,
  r.intake_matters, r.overdue_tasks, r.unanswered_emails, r.matter_numbers, r.stalled_matters,
  (select coalesce(array_agg(k.kind order by k.kind), '{}'::text[]) from (
     select distinct m.status::text || '|' || private.fold(btrim(m.practice_area)) as kind
     from public.matters m
     where m.client_id = r.id and m.deleted_at is null and nullif(btrim(m.practice_area), '') is not null) k
  ) as matter_kinds,
  (select coalesce(array_agg(s.status order by s.status), '{}'::text[]) from (
     select distinct m.status::text as status from public.matters m where m.client_id = r.id and m.deleted_at is null) s
  ) as matter_statuses,
  (select coalesce(array_agg(a.area order by a.area), '{}'::text[]) from (
     select distinct private.fold(btrim(m.practice_area)) as area
     from public.matters m
     where m.client_id = r.id and m.deleted_at is null and nullif(btrim(m.practice_area), '') is not null) a
  ) as matter_practices,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'client'
     where sm.record_id = r.id),
    '{}'::uuid[]
  ) as segment_ids,
  (select count(*) from public.invoices i
    where i.client_id = r.id and i.status = 'open' and i.due_on < private.billing_today(r.workspace_id)) as overdue_invoices,
  (select coalesce(sum(i.amount_due_cents), 0)::bigint from public.invoices i where i.client_id = r.id and i.status = 'open') as due_cents
from public.client_records r
where r.deleted_at is null;
