-- M1 Clients and matters (HubSpot), slice 4 (docs/phases/m1-clients-and-matters.md): saved views, each
-- person's tabs, segments, the facts the index views gain so any property can be filtered on, and the
-- record every export leaves in the audit log.

create type public.record_object as enum ('client', 'person', 'matter');
create type public.view_visibility as enum ('private', 'firm');
-- A fixed segment holds the records people add to it; one from filters holds whatever its filters find.
create type public.segment_kind as enum ('fixed', 'filter');

-- ───────────────────────────── saved views ─────────────────────────────
-- A view is its address: the index's parameters, without the search, the page and the view itself, as
-- text the app parses as forgivingly as any link.
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object public.record_object not null,
  name text not null check (length(name) between 1 and 80 and name = btrim(name)),
  owner_id uuid not null default auth.uid() references auth.users (id),
  visibility public.view_visibility not null default 'private',
  params text not null default '' check (length(params) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id)
);
-- Names are unique among each person's views of a kind, and among the firm's shared views of a kind,
-- ignoring case and accents.
create unique index saved_views_owner_name_idx on public.saved_views (workspace_id, owner_id, object, private.fold(name));
create unique index saved_views_firm_name_idx on public.saved_views (workspace_id, object, private.fold(name))
  where visibility = 'firm';
create index saved_views_owner_idx on public.saved_views (owner_id);
create index saved_views_updated_by_idx on public.saved_views (updated_by);

create or replace function private.stamp_saved_view()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end;
$$;
revoke all on function private.stamp_saved_view() from public;
create trigger saved_views_stamp before update on public.saved_views
  for each row execute function private.stamp_saved_view();

alter table public.saved_views enable row level security;
-- A member reads the firm's views and their own; a private view is its owner's alone, admins included.
create policy saved_views_member_select on public.saved_views for select to authenticated
  using ((select private.is_workspace_member(workspace_id)) and (visibility = 'firm' or owner_id = (select auth.uid())));
create policy saved_views_owner_insert on public.saved_views for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)) and owner_id = (select auth.uid()));
-- The owner changes their view; an admin changes a shared one, but only its owner makes it private.
create policy saved_views_owner_update on public.saved_views for update to authenticated
  using ((select private.is_workspace_member(workspace_id))
         and (owner_id = (select auth.uid()) or (visibility = 'firm' and (select private.is_workspace_admin(workspace_id)))))
  with check ((select private.is_workspace_member(workspace_id))
              and (owner_id = (select auth.uid()) or (visibility = 'firm' and (select private.is_workspace_admin(workspace_id)))));
create policy saved_views_owner_delete on public.saved_views for delete to authenticated
  using ((select private.is_workspace_member(workspace_id))
         and (owner_id = (select auth.uid()) or (visibility = 'firm' and (select private.is_workspace_admin(workspace_id)))));
revoke all on public.saved_views from anon, authenticated;
grant select, delete on public.saved_views to authenticated;
grant insert (workspace_id, object, name, visibility, params) on public.saved_views to authenticated;
grant update (name, visibility, params) on public.saved_views to authenticated;
grant all on public.saved_views to service_role;

-- ───────────────────────────── tabs ─────────────────────────────
-- Each person's tabs on each index, in order: built-in views by key ('all', 'mine', …) and saved views by id.
create table public.view_tabs (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  object public.record_object not null,
  tabs text[] not null default '{}' check (cardinality(tabs) <= 20 and octet_length(array_to_string(tabs, ',')) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id, object)
);
create index view_tabs_user_idx on public.view_tabs (user_id);
create trigger view_tabs_set_updated_at before update on public.view_tabs
  for each row execute function private.set_updated_at();

alter table public.view_tabs enable row level security;
create policy view_tabs_own on public.view_tabs for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)))
  with check (user_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
revoke all on public.view_tabs from anon, authenticated;
grant select, delete on public.view_tabs to authenticated;
grant insert (workspace_id, object, tabs) on public.view_tabs to authenticated;
grant update (tabs) on public.view_tabs to authenticated;
grant all on public.view_tabs to service_role;

-- ───────────────────────────── segments ─────────────────────────────
-- The firm's lists of clients, people or matters. Every member reads them, makes them and adds or
-- removes records; their creator or an admin renames or deletes them. A deleted one keeps its members,
-- so Undo brings it back whole.
create table public.segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object public.record_object not null,
  name text not null check (length(name) between 1 and 80 and name = btrim(name)),
  kind public.segment_kind not null default 'fixed',
  -- A segment from filters keeps them as a view keeps its address.
  params text check (params is null or length(params) <= 4000),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  check ((kind = 'filter') = (params is not null))
);
create unique index segments_name_idx on public.segments (workspace_id, object, private.fold(name)) where deleted_at is null;
create index segments_created_by_idx on public.segments (created_by);
create trigger segments_set_updated_at before update on public.segments
  for each row execute function private.set_updated_at();

create table public.segment_members (
  segment_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  record_id uuid not null,
  added_by uuid not null default auth.uid() references auth.users (id),
  added_at timestamptz not null default now(),
  primary key (segment_id, record_id),
  foreign key (segment_id, workspace_id) references public.segments (id, workspace_id) on delete cascade
);
create index segment_members_record_idx on public.segment_members (record_id);
create index segment_members_segment_idx on public.segment_members (segment_id, workspace_id);
create index segment_members_added_by_idx on public.segment_members (added_by);
create index segment_members_workspace_idx on public.segment_members (workspace_id);

-- A member is a live record of its segment's kind in its segment's firm, and only a fixed, live segment
-- takes members. A person segment holds what the People index lists: people, and clients who are people.
create or replace function private.check_segment_member()
returns trigger language plpgsql set search_path = '' as $$
declare
  seg public.segments;
  live boolean;
begin
  -- Someone outside the firm: its row-level security refuses the row.
  if (select auth.uid()) is not null and not private.is_workspace_member(new.workspace_id) then
    return new;
  end if;
  select * into seg from public.segments s where s.id = new.segment_id and s.workspace_id = new.workspace_id;
  if seg.id is null or seg.deleted_at is not null then
    raise exception 'That segment has been deleted' using errcode = '23514';
  end if;
  if seg.kind <> 'fixed' then
    raise exception 'A segment from filters holds whatever its filters find' using errcode = '23514';
  end if;
  live := case seg.object
    when 'client' then exists (
      select 1 from public.clients c where c.id = new.record_id and c.workspace_id = seg.workspace_id and c.deleted_at is null)
    when 'person' then exists (
      select 1 from public.people p where p.id = new.record_id and p.workspace_id = seg.workspace_id and p.deleted_at is null)
      or exists (
      select 1 from public.clients c
      where c.id = new.record_id and c.workspace_id = seg.workspace_id and c.kind = 'person' and c.deleted_at is null)
    else exists (
      select 1 from public.matters m where m.id = new.record_id and m.workspace_id = seg.workspace_id and m.deleted_at is null)
  end;
  if not live then
    raise exception 'Only a live % of the firm can join this segment', seg.object using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_segment_member() from public;
grant execute on function private.check_segment_member() to authenticated, service_role;
create trigger segment_members_check before insert on public.segment_members
  for each row execute function private.check_segment_member();

-- Who may see a segment's member: a member of the firm who can read the record, as its index lists it. A
-- person segment holds people and clients who are people. Security invoker: it answers only what the
-- caller could find out by reading the record. A record behind a wall is no one's business but its team's,
-- so its membership is hidden like the record, and a segment's Updated date doesn't move when one is added
-- or taken out: each reader's Segments page dates a segment by its own edits and the additions they can see.
create or replace function private.can_see_segment_member(seg uuid, rec uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.segments s
    where s.id = seg
      and case s.object
        when 'client' then private.can_read_client(rec)
        when 'matter' then private.can_read_matter(rec)
        else private.can_read_person(rec) or private.can_read_client(rec)
      end);
$$;
revoke all on function private.can_see_segment_member(uuid, uuid) from public, anon;
grant execute on function private.can_see_segment_member(uuid, uuid) to authenticated, service_role;

alter table public.segments enable row level security;
alter table public.segment_members enable row level security;
create policy segments_member_select on public.segments for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy segments_member_insert on public.segments for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)) and created_by = (select auth.uid()));
create policy segments_creator_update on public.segments for update to authenticated
  using ((select private.is_workspace_member(workspace_id))
         and (created_by = (select auth.uid()) or (select private.is_workspace_admin(workspace_id))))
  with check ((select private.is_workspace_member(workspace_id))
              and (created_by = (select auth.uid()) or (select private.is_workspace_admin(workspace_id))));
create policy segment_members_member_select on public.segment_members for select to authenticated
  using ((select private.is_workspace_member(workspace_id)) and private.can_see_segment_member(segment_id, record_id));
create policy segment_members_member_insert on public.segment_members for insert to authenticated
  with check ((select private.is_workspace_member(workspace_id)) and added_by = (select auth.uid()));
create policy segment_members_member_delete on public.segment_members for delete to authenticated
  using ((select private.is_workspace_member(workspace_id)) and private.can_see_segment_member(segment_id, record_id));
revoke all on public.segments, public.segment_members from anon, authenticated;
grant select on public.segments, public.segment_members to authenticated;
grant insert (workspace_id, object, name, kind, params) on public.segments to authenticated;
grant update (name, params, deleted_at) on public.segments to authenticated;
grant insert (segment_id, workspace_id, record_id), delete on public.segment_members to authenticated;
grant all on public.segments, public.segment_members to service_role;

-- ───────────────────────────── the index views' facts ─────────────────────────────
-- Linked records as arrays each index already holds, so a filter on them is one PostgREST condition:
-- a client's live matters as "status|practice area" (the area folded, as pipelines match it), their
-- statuses and their areas; a matter's party roles and client status; every record's live segments.
create or replace view public.matter_index with (security_invoker = on) as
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
  m.search_text || ' ' || c.name_folded as search_text,
  -- How many names the last conflict search found: a board card asks for their review.
  coalesce(jsonb_array_length(m.conflicts_hits), 0) as conflicts_hit_count,
  -- A name joined the search after the last one ran: the card asks for a new search.
  m.conflicts_stale,
  -- Facts for filters (Slice 4): the roles of its parties on it now, its client's status, and its segments.
  coalesce(
    (select array_agg(distinct mp.role::text order by mp.role::text) from public.matter_parties mp
     where mp.matter_id = m.id and mp.removed_at is null),
    '{}'::text[]
  ) as party_roles,
  c.status as client_status,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'matter'
     where sm.record_id = m.id),
    '{}'::uuid[]
  ) as segment_ids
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
  p.search_text || coalesce(' ' || c.name_folded, '') as search_text,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'person'
     where sm.record_id = p.id),
    '{}'::uuid[]
  ) as segment_ids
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
  c.search_text,
  coalesce(
    (select array_agg(sm.segment_id order by sm.segment_id) from public.segment_members sm
     join public.segments s on s.id = sm.segment_id and s.deleted_at is null and s.object = 'person'
     where sm.record_id = c.id),
    '{}'::uuid[]
  )
from public.clients c
where c.kind = 'person' and c.deleted_at is null;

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
  ) as segment_ids
from public.client_records r
where r.deleted_at is null;

-- ───────────────────────────── exports ─────────────────────────────
-- Every export is recorded by the member who made it, and the audit log says so: "Exported 150 clients
-- to Excel". The export route records it through public.record_export, in the member's own name and firm,
-- and no one can change it afterwards; members can't write the table directly. The line is written by a
-- trigger on that write, as main's audit lines are. A member of the firm sees their own exports, and its
-- owners and admins see everyone's, as HubSpot's export history does. The view's name is kept only when
-- the firm may see it: a firm view or a built-in one. A private view is its owner's alone, admins included.
create table public.record_exports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  exported_by uuid default auth.uid() references auth.users (id) on delete set null,
  object text not null constraint record_exports_object check (object in ('client', 'person', 'matter')),
  format text not null constraint record_exports_format check (format in ('csv', 'xlsx')),
  row_count integer not null constraint record_exports_rows check (row_count between 0 and 10000),
  view_name text constraint record_exports_view check (char_length(view_name) <= 200),
  exported_at timestamptz not null default now()
);
create index record_exports_workspace_idx on public.record_exports (workspace_id, exported_at desc);
create index record_exports_exported_by_idx on public.record_exports (exported_by);

alter table public.record_exports enable row level security;
create policy record_exports_select on public.record_exports for select to authenticated
  using ((select private.is_workspace_member(workspace_id))
         and (exported_by = (select auth.uid()) or (select private.is_workspace_admin(workspace_id))));

revoke all on public.record_exports from anon, authenticated;
grant select on public.record_exports to authenticated;
grant all on public.record_exports to service_role;

-- Records the caller's export. `view_id`: the saved view it came from; its name is kept if it's a firm view
-- of the firm's. Otherwise `builtin`, the built-in view's name (core's *_VIEW_NAMES), kept only if it is
-- one. A row count is the member's own claim, as it always was: the route passes what it sent.
create or replace function public.record_export(ws uuid, target_object text, format text, row_count integer,
                                                view_id uuid default null, builtin text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  shown text;
begin
  if (select auth.uid()) is null or not private.is_workspace_member(ws) then
    raise exception 'Only a member of the firm records its exports' using errcode = '42501';
  end if;
  if view_id is not null then
    select v.name into shown from public.saved_views v
     where v.id = record_export.view_id and v.workspace_id = ws and v.object::text = target_object and v.visibility = 'firm';
  elsif builtin = any (case target_object
      when 'client' then array['All clients', 'My clients', 'Leads', 'Needs attention']
      when 'person' then array['All people', 'Client contacts', 'Individual clients', 'Parties and counsel']
      when 'matter' then array['All matters', 'My matters', 'Intake', 'Stalled']
    end) then
    shown := builtin;
  end if;
  insert into public.record_exports (workspace_id, exported_by, object, format, row_count, view_name)
  values (ws, (select auth.uid()), target_object, record_export.format, record_export.row_count, shown);
end;
$$;
revoke all on function public.record_export(uuid, text, text, integer, uuid, text) from public, anon;
grant execute on function public.record_export(uuid, text, text, integer, uuid, text) to authenticated, service_role;

create or replace function private.audit_record_export()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  noun text := case new.object
    when 'client' then case when new.row_count = 1 then 'client' else 'clients' end
    when 'person' then case when new.row_count = 1 then 'person' else 'people' end
    else case when new.row_count = 1 then 'matter' else 'matters' end
  end;
begin
  perform private.audit(
    new.workspace_id,
    case new.object when 'person' then 'people' else new.object || 's' end || '.exported',
    format('Exported %s %s to %s', new.row_count, noun, case new.format when 'xlsx' then 'Excel' else 'CSV' end),
    null,
    null,
    jsonb_build_object('format', new.format, 'count', new.row_count, 'view', new.view_name)
  );
  return null;
end;
$$;
revoke all on function private.audit_record_export() from public;

create trigger record_exports_audit
  after insert on public.record_exports
  for each row execute function private.audit_record_export();
