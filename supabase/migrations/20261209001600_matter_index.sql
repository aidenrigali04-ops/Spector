-- From the shell branch's 20261207001200_matter_index.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 Clients and matters, slice 3: the Matters index.
--
-- One row for each live matter of the firm: its properties; its client's and lead's names; the stage
-- it shows (an open matter's work stage, else its intake stage), when it entered that stage, and
-- whether it has sat there past the stage's limit on the firm's calendar; its next open task; and its
-- last activity. A matter's number and name are folded once, when they're written, as clients' are.

alter table public.matters
  add column name_folded text generated always as (private.fold(name)) stored,
  add column search_text text generated always as (private.fold(number || ' ' || name)) stored;

-- The index's default order: the firm's live matters by number.
create index matters_live_number_idx on public.matters (workspace_id, number, id) where deleted_at is null;

create view public.matter_index with (security_invoker = on) as
select
  m.id,
  m.workspace_id,
  m.number,
  m.name,
  m.name_folded as sort_name,
  m.status,
  m.client_id,
  c.name as client_name,
  c.kind as client_kind,
  c.name_folded as client_sort_name,
  m.practice_area,
  m.jurisdiction,
  m.fee_terms,
  m.lead_id,
  l.display_name as lead_name,
  m.originating_id,
  o.display_name as originating_name,
  m.conflicts_status,
  m.engagement_status,
  m.opened_on,
  m.closed_on,
  m.intake_stage_id,
  i.name as intake_stage,
  m.intake_entered_at,
  m.work_stage_id,
  w.name as work_stage,
  m.work_entered_at,
  shown.id as stage_id,
  shown.name as stage_name,
  shown.entered_at as stage_entered_at,
  shown.limit_days as stalled_after_days,
  -- Whole days on the firm's calendar since the matter entered the stage, past the stage's limit: on
  -- the limit's own day it hasn't stalled yet, and on the day after it has (core's isStalled).
  coalesce(
    (now() at time zone f.timezone)::date - (shown.entered_at at time zone f.timezone)::date > shown.limit_days,
    false
  ) as stalled,
  next_task.title as next_task_title,
  next_task.due_at as next_task_due,
  -- As on the record: the latest live note, call or meeting, completed task, or filed thread; never past now.
  (
    select max(least(a.at, now())) from (
      select x.occurred_at as at from public.activities x
        where x.matter_id = m.id and x.workspace_id = m.workspace_id and x.deleted_at is null
      union all
      select t.completed_at from public.tasks t
        where t.matter_id = m.id and t.workspace_id = m.workspace_id and t.deleted_at is null and t.completed_at is not null
      union all
      select th.last_message_at from public.mail_threads th
        where th.matter_id = m.id and th.workspace_id = m.workspace_id
    ) a
  ) as last_activity_at,
  m.created_at,
  m.updated_at,
  m.search_text || ' ' || c.name_folded as search_text
from public.matters m
join public.workspaces f on f.id = m.workspace_id
join public.clients c on c.id = m.client_id
join public.pipeline_stages i on i.id = m.intake_stage_id
left join public.pipeline_stages w on w.id = m.work_stage_id
left join public.profiles l on l.id = m.lead_id
left join public.profiles o on o.id = m.originating_id
cross join lateral (
  select
    coalesce(w.id, i.id) as id,
    coalesce(w.name, i.name) as name,
    coalesce(m.work_entered_at, m.intake_entered_at) as entered_at,
    case when w.id is null then i.stalled_after_days else w.stalled_after_days end as limit_days
) shown
-- The next task: the soonest one still open, a dated one before one with no date.
left join lateral (
  select t.title, t.due_at
  from public.tasks t
  where t.matter_id = m.id and t.workspace_id = m.workspace_id and t.completed_at is null and t.deleted_at is null
  order by t.due_at asc nulls last, t.created_at, t.id
  limit 1
) next_task on true
where m.deleted_at is null;

revoke all on public.matter_index from anon;
grant select on public.matter_index to authenticated, service_role;

-- What the index's quick filters offer, in one row however large the firm: the practice areas its
-- live matters are in, and who leads them. A plain read of every matter stops at PostgREST's 1,000 rows.
create function public.matter_facets(ws uuid)
returns table (practice_areas text[], lead_ids uuid[])
language sql stable security invoker set search_path = '' as $$
  select
    coalesce(array_agg(distinct m.practice_area order by m.practice_area) filter (where m.practice_area is not null), '{}'),
    coalesce(array_agg(distinct m.lead_id) filter (where m.lead_id is not null), '{}')
  from public.matters m
  where m.workspace_id = ws and m.deleted_at is null
$$;

revoke all on function public.matter_facets(uuid) from public, anon;
grant execute on function public.matter_facets(uuid) to anon, authenticated, service_role;
