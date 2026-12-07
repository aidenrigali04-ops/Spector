-- From the shell branch's 20261207001000_pipelines.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- M1 Clients and matters (HubSpot), slice 3 (docs/phases/m1-clients-and-matters.md): the firm's
-- pipelines. Every matter has a place in the firm's intake pipeline (New lead to Open and Closed), and
-- an open matter also has one in its practice area's work pipeline. A matter's status follows its
-- intake stage, so every read of status keeps working. The free-text stage gives way to the work stage.

-- ───────────────────────────── kinds and properties ─────────────────────────────
create type public.pipeline_kind as enum ('intake', 'work');
-- Active stages are where the work happens. Open and Closed end the intake pipeline.
create type public.stage_kind as enum ('active', 'open', 'closed');
create type public.fee_terms as enum ('hourly', 'flat_fee', 'contingency', 'retainer', 'pro_bono');
create type public.conflicts_status as enum ('not_started', 'in_review', 'cleared', 'conflict');
-- Set by hand until Agreements signs engagement letters (Phase 6).
create type public.engagement_status as enum ('not_sent', 'sent', 'signed', 'declined');

-- ───────────────────────────── pipelines and their stages ─────────────────────────────
-- One intake pipeline per firm, and one work pipeline per practice area, matched to a matter's
-- practice area ignoring case and accents. More pipelines come with custom properties (Slice 5).
create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind public.pipeline_kind not null,
  practice_area text check (practice_area is null or (length(practice_area) between 1 and 80 and practice_area = btrim(practice_area))),
  name text not null check (length(name) between 1 and 80 and name = btrim(name)),
  position integer not null check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  constraint pipelines_position_key unique (workspace_id, position) deferrable initially deferred,
  -- The intake pipeline holds every matter; a work pipeline, the open matters of one practice area.
  check ((kind = 'intake') = (practice_area is null))
);
create unique index pipelines_one_intake_idx on public.pipelines (workspace_id) where kind = 'intake';
create unique index pipelines_practice_area_idx on public.pipelines (workspace_id, private.fold(practice_area)) where kind = 'work';

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  pipeline_id uuid not null,
  name text not null check (length(name) between 1 and 80 and name = btrim(name)),
  position integer not null check (position >= 0),
  kind public.stage_kind not null default 'active',
  -- Days a matter may sit here before its card says it has stalled. Open and Closed never stall.
  stalled_after_days integer check (stalled_after_days is null or stalled_after_days between 1 and 365),
  -- What a matter must have before it moves in here. move_matter asks for what's missing.
  required text[] not null default '{}'
    check (required <@ array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id']::text[]),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  constraint pipeline_stages_position_key unique (pipeline_id, position) deferrable initially deferred,
  foreign key (pipeline_id, workspace_id) references public.pipelines (id, workspace_id) on delete cascade,
  check (kind = 'active' or stalled_after_days is null)
);
create index pipeline_stages_pipeline_idx on public.pipeline_stages (pipeline_id, workspace_id);
create index pipeline_stages_workspace_idx on public.pipeline_stages (workspace_id);
create unique index pipeline_stages_name_idx on public.pipeline_stages (pipeline_id, private.fold(name));
create unique index pipeline_stages_one_end_idx on public.pipeline_stages (pipeline_id, kind) where kind <> 'active';

create trigger pipelines_set_updated_at
  before update on public.pipelines
  for each row execute function private.set_updated_at();
create trigger pipeline_stages_set_updated_at
  before update on public.pipeline_stages
  for each row execute function private.set_updated_at();

-- The intake pipeline ends with its Open stage and then its Closed stage, after at least one other; a
-- work pipeline has at least one stage, all of them active. Checked as the transaction commits, so an
-- admin's edit may pass through other orders on the way.
create or replace function private.check_pipeline_shape()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  pipeline uuid;
  holds public.pipeline_kind;
  active integer;
  opens integer;
  closes integer;
  last_active integer;
  open_at integer;
  closed_at integer;
begin
  if tg_table_name = 'pipelines' then
    pipeline := new.id;
  else
    pipeline := coalesce(new.pipeline_id, old.pipeline_id);
  end if;
  select p.kind into holds from public.pipelines p where p.id = pipeline;
  if not found then
    return null;
  end if;

  select count(*) filter (where s.kind = 'active'), count(*) filter (where s.kind = 'open'),
         count(*) filter (where s.kind = 'closed'), max(s.position) filter (where s.kind = 'active'),
         max(s.position) filter (where s.kind = 'open'), max(s.position) filter (where s.kind = 'closed')
    into active, opens, closes, last_active, open_at, closed_at
  from public.pipeline_stages s where s.pipeline_id = pipeline;

  if holds = 'work' and (active = 0 or opens + closes > 0) then
    raise exception 'A practice area''s pipeline has at least one stage, and no Open or Closed stage.' using errcode = '23514';
  end if;
  if holds = 'intake' and not (active > 0 and opens = 1 and closes = 1 and last_active < open_at and open_at < closed_at) then
    raise exception 'The intake pipeline ends with its Open stage and then its Closed stage.' using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.check_pipeline_shape() from public, anon, authenticated;

create constraint trigger pipelines_shape
  after insert or update on public.pipelines
  deferrable initially deferred
  for each row execute function private.check_pipeline_shape();
create constraint trigger pipeline_stages_shape
  after insert or update or delete on public.pipeline_stages
  deferrable initially deferred
  for each row execute function private.check_pipeline_shape();

-- Every member reads the firm's pipelines. Admins rename a pipeline and edit its stages; what a
-- pipeline holds and what a stage means stay as they were made.
alter table public.pipelines enable row level security;
alter table public.pipeline_stages enable row level security;
create policy pipelines_member_select on public.pipelines for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy pipelines_admin_update on public.pipelines for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));
create policy pipeline_stages_member_select on public.pipeline_stages for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy pipeline_stages_admin_insert on public.pipeline_stages for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy pipeline_stages_admin_update on public.pipeline_stages for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));
create policy pipeline_stages_admin_delete on public.pipeline_stages for delete to authenticated
  using ((select private.is_workspace_admin(workspace_id)));

revoke all on public.pipelines, public.pipeline_stages from anon, authenticated;
grant select on public.pipelines, public.pipeline_stages to authenticated;
grant update (name) on public.pipelines to authenticated;
grant insert (workspace_id, pipeline_id, name, position, kind, stalled_after_days, required), delete
  on public.pipeline_stages to authenticated;
grant update (name, position, stalled_after_days, required) on public.pipeline_stages to authenticated;
grant all on public.pipelines, public.pipeline_stages to service_role;

-- A firm's first pipelines: intake, then one for each of the eight practice areas, alphabetically.
-- A firm that already has pipelines keeps its own.
create or replace function private.create_default_pipelines(ws uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  intake uuid;
  work uuid;
  area record;
begin
  -- Members may execute this (a missing grant crashed the Postgres 17 image, 20261207500000); they are refused
  -- here unless the call comes from a trigger on their own write. The server and migrations may call it (the hosted CLI runs migrations as role postgres).
  if pg_catalog.pg_trigger_depth() = 0 and coalesce(current_setting('role', true), 'none') not in ('none', 'postgres', 'service_role') then
    raise exception 'only the database calls this' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.pipelines p where p.workspace_id = ws) then
    return;
  end if;

  insert into public.pipelines (workspace_id, kind, name, position)
  values (ws, 'intake', 'Intake', 0)
  returning id into intake;
  insert into public.pipeline_stages (workspace_id, pipeline_id, name, position, kind, stalled_after_days, required)
  values
    (ws, intake, 'New lead', 0, 'active', 1, '{}'),
    (ws, intake, 'Consultation', 1, 'active', 7, '{}'),
    (ws, intake, 'Conflicts', 2, 'active', 3, '{}'),
    -- An engagement letter states the fee terms; a matter opens with its practice area, fee terms and lead.
    (ws, intake, 'Engagement', 3, 'active', 7, '{fee_terms}'),
    (ws, intake, 'Open', 4, 'open', null, '{practice_area,fee_terms,lead_id}'),
    (ws, intake, 'Closed', 5, 'closed', null, '{}');

  for area in
    select * from (values
      (1, 'Commercial', array['Drafting', 'Negotiating', 'Signing']),
      (2, 'Corporate', array['Term sheet', 'Diligence', 'Drafting', 'Negotiating', 'Signing', 'Closing']),
      (3, 'Employment', array['Investigation', 'Agency charge', 'Drafting', 'Negotiating', 'Mediation']),
      (4, 'Family', array['Drafting', 'Filing', 'Discovery', 'Negotiating', 'Mediation', 'Hearing', 'Finalization']),
      (5, 'Intellectual property', array['Clearance search', 'Drafting', 'Filed', 'Office action', 'Negotiating', 'Registered']),
      (6, 'Litigation', array['Pleadings', 'Discovery', 'Motion practice', 'Settlement talks', 'Trial prep']),
      (7, 'Real estate', array['Contract', 'Due diligence', 'Filing', 'Negotiating', 'Signing', 'Closing']),
      (8, 'Trusts & estates', array['Drafting', 'Signing', 'Funding', 'Petition filed', 'Administration', 'Distribution'])
    ) as a (position, name, stages)
  loop
    insert into public.pipelines (workspace_id, kind, practice_area, name, position)
    values (ws, 'work', area.name, area.name, area.position)
    returning id into work;
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, position, stalled_after_days)
    select ws, work, s.name, s.n - 1, 30
    from unnest(area.stages) with ordinality as s (name, n);
  end loop;
end;
$$;
revoke all on function private.create_default_pipelines(uuid) from public, anon;
grant execute on function private.create_default_pipelines(uuid) to authenticated, service_role;

create or replace function private.add_default_pipelines()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.create_default_pipelines(new.id);
  return null;
end;
$$;
revoke all on function private.add_default_pipelines() from public, anon, authenticated;

create trigger workspaces_default_pipelines
  after insert on public.workspaces
  for each row when (new.kind = 'org') execute function private.add_default_pipelines();

-- ───────────────────────────── the matter's new properties ─────────────────────────────
-- A matter's intake stage is filled in by matters_place (below), as the status was before stages. This
-- default says only that a writer may leave it out; NOT NULL is checked after the trigger has run.
create or replace function private.placed_by_trigger()
returns uuid language sql stable set search_path = '' as $$
  select null::uuid
$$;
revoke all on function private.placed_by_trigger() from public, anon;
grant execute on function private.placed_by_trigger() to authenticated, service_role;

alter table public.matters
  add column jurisdiction text check (jurisdiction is null or length(jurisdiction) between 1 and 120),
  add column fee_terms public.fee_terms,
  -- Origination credit, as on the client: a member of the firm.
  add column originating_id uuid,
  add column conflicts_status public.conflicts_status not null default 'not_started',
  add column conflicts_checked_at timestamptz,
  -- What the last conflict search found, kept with the matter.
  add column conflicts_hits jsonb not null default '[]'::jsonb check (jsonb_typeof(conflicts_hits) = 'array'),
  add column engagement_status public.engagement_status not null default 'not_sent',
  add column intake_stage_id uuid default private.placed_by_trigger(),
  add column intake_entered_at timestamptz default now(),
  add column work_stage_id uuid,
  add column work_entered_at timestamptz,
  add constraint matters_originating_member foreign key (workspace_id, originating_id)
    references public.workspace_members (workspace_id, user_id),
  add constraint matters_intake_stage_fkey foreign key (intake_stage_id, workspace_id)
    references public.pipeline_stages (id, workspace_id),
  add constraint matters_work_stage_fkey foreign key (work_stage_id, workspace_id)
    references public.pipeline_stages (id, workspace_id),
  -- Only an open matter has a work stage, entered when it was.
  add constraint matters_work_stage_check check (work_stage_id is null or status = 'open'),
  add constraint matters_work_entered_check check ((work_stage_id is null) = (work_entered_at is null)),
  -- Opened means opened: a matter that never entered Open has no opened date.
  alter column opened_on drop not null,
  alter column opened_on drop default;

create index matters_intake_stage_idx on public.matters (intake_stage_id, workspace_id);
create index matters_work_stage_idx on public.matters (work_stage_id, workspace_id);
create index matters_originating_idx on public.matters (workspace_id, originating_id) where originating_id is not null;

-- A change of status is audited however it comes: a move between stages changes it without naming it.
drop trigger matters_audit_pipeline on public.matters;
create trigger matters_audit_pipeline
  after insert or update on public.matters
  for each row execute function private.audit_matter();

-- ───────────────────────────── every firm's pipelines, and every matter's place ─────────────────────────────
-- Every firm, and any other workspace that holds a matter (the server could have put one there), so every
-- matter has an intake stage and the NOT NULL below can't stop the run halfway.
select private.create_default_pipelines(w.id) from public.workspaces w
where w.kind = 'org' or exists (select 1 from public.matters m where m.workspace_id = w.id);

-- Placing the matters is the migration's own work: their updated_at and their history stay as they were.
alter table public.matters disable trigger matters_set_updated_at;
alter table public.matters disable trigger matters_property_history;
alter table public.matters disable trigger matters_audit_pipeline;

-- Intake matters are new leads, entered when they were added, and never opened. Open and closed matters
-- were cleared and engaged before they opened. An open matter's old stage is found in its practice
-- area's pipeline by name, or it starts at the first stage; it entered that stage when the stage last
-- changed, and no earlier than the day it opened.
update public.matters m
set
  intake_stage_id = placed.intake_stage,
  intake_entered_at = case m.status
    when 'intake' then m.created_at
    when 'open' then m.opened_on::timestamp at time zone placed.timezone
    else m.closed_on::timestamp at time zone placed.timezone
  end,
  opened_on = case when m.status = 'intake' then null else m.opened_on end,
  conflicts_status = case when m.status = 'intake' then 'not_started' else 'cleared' end::public.conflicts_status,
  engagement_status = case when m.status = 'intake' then 'not_sent' else 'signed' end::public.engagement_status,
  work_stage_id = placed.work_stage,
  work_entered_at = case when placed.work_stage is not null then greatest(
    (select max(pc.changed_at) from public.property_changes pc
     where pc.object = 'matter' and pc.record_id = m.id and pc.property = 'stage'),
    m.opened_on::timestamp at time zone placed.timezone)
  end
from (
  select
    o.id,
    w.timezone,
    (select s.id
     from public.pipeline_stages s
     join public.pipelines p on p.id = s.pipeline_id
     where p.workspace_id = o.workspace_id and p.kind = 'intake'
       and s.kind = case o.status when 'open' then 'open' when 'closed' then 'closed' else 'active' end::public.stage_kind
     order by s.position
     limit 1) as intake_stage,
    case when o.status = 'open' then (
      select coalesce(
        (select s.id from public.pipeline_stages s
         where s.pipeline_id = wp.id and private.fold(s.name) = private.fold(btrim(o.stage))),
        (select s.id from public.pipeline_stages s where s.pipeline_id = wp.id order by s.position limit 1))
      from public.pipelines wp
      where wp.workspace_id = o.workspace_id and wp.kind = 'work'
        and private.fold(wp.practice_area) = private.fold(btrim(o.practice_area))
    ) end as work_stage
  from public.matters o
  join public.workspaces w on w.id = o.workspace_id
) placed
where placed.id = m.id;

-- The free-text stage goes. A matter's stage that no work stage took by name is kept in its history, as
-- the system's last word on that property, so nothing anyone wrote is lost.
insert into public.property_changes (workspace_id, object, record_id, property, old_value, new_value, changed_by_name, source)
select m.workspace_id, 'matter', m.id, 'stage', to_jsonb(m.stage), null, 'Spector', 'system'
from public.matters m
left join public.pipeline_stages s on s.id = m.work_stage_id
where m.stage is not null and btrim(m.stage) <> ''
  and (s.id is null or private.fold(s.name) is distinct from private.fold(btrim(m.stage)));

alter table public.matters enable trigger matters_set_updated_at;
alter table public.matters enable trigger matters_property_history;
alter table public.matters enable trigger matters_audit_pipeline;

alter table public.matters
  alter column intake_stage_id set not null,
  alter column intake_entered_at set not null,
  drop column stage;

-- ───────────────────────────── a matter's place, kept true ─────────────────────────────
-- One trigger keeps the status, the dates and both stages in step, by whatever path a write comes.
create or replace function private.place_matter()
returns trigger language plpgsql set search_path = '' as $$
declare
  -- A member's moves are dated by the database. The server and the seed may say when.
  by_member boolean := auth.uid() is not null;
  firm_today date;
  intake_kind public.stage_kind;
  intake_holds public.pipeline_kind;
  work_pipeline uuid;
  work_of uuid;
  named boolean;
begin
  -- A write that names only the status goes to the matching intake stage: intake to the first stage,
  -- open to Open, closed to Closed. A write that names the stage is followed by the status.
  if (tg_op = 'INSERT' and new.intake_stage_id is null)
     or (tg_op = 'UPDATE' and new.intake_stage_id is not distinct from old.intake_stage_id
         and new.status is distinct from old.status) then
    new.intake_stage_id := (
      select s.id
      from public.pipeline_stages s
      join public.pipelines p on p.id = s.pipeline_id
      where p.workspace_id = new.workspace_id and p.kind = 'intake'
        and s.kind = case new.status when 'open' then 'open' when 'closed' then 'closed' else 'active' end::public.stage_kind
      order by s.position
      limit 1);
  end if;

  select s.kind, p.kind into intake_kind, intake_holds
  from public.pipeline_stages s
  join public.pipelines p on p.id = s.pipeline_id
  where s.id = new.intake_stage_id and s.workspace_id = new.workspace_id;
  if intake_holds is distinct from 'intake' then
    raise exception 'A matter''s intake stage is one of its firm''s intake stages.' using errcode = '23514';
  end if;
  new.status := case intake_kind when 'open' then 'open' when 'closed' then 'closed' else 'intake' end::public.matter_status;

  if tg_op = 'INSERT' then
    if by_member or new.intake_entered_at is null then
      new.intake_entered_at := now();
    end if;
  elsif new.intake_stage_id is distinct from old.intake_stage_id then
    if by_member or new.intake_entered_at is null or new.intake_entered_at is not distinct from old.intake_entered_at then
      new.intake_entered_at := now();
    end if;
  elsif by_member and new.intake_entered_at is distinct from old.intake_entered_at then
    raise exception 'When a matter entered its stage can''t be changed.' using errcode = '42501';
  end if;

  -- Opened means opened: the firm's day the matter first entered Open. Closed is the day it last closed.
  select (now() at time zone w.timezone)::date into firm_today from public.workspaces w where w.id = new.workspace_id;
  if new.status = 'open' then
    if tg_op = 'INSERT' or old.opened_on is null then
      new.opened_on := case when by_member or new.opened_on is null then firm_today else new.opened_on end;
    end if;
  elsif new.status = 'intake' and (tg_op = 'INSERT' or old.opened_on is null) then
    new.opened_on := null;
  end if;
  if new.status <> 'closed' then
    new.closed_on := null;
  elsif tg_op = 'INSERT' or old.status <> 'closed' then
    new.closed_on := case when by_member or new.closed_on is null then firm_today else new.closed_on end;
  end if;

  -- An open matter's place in its practice area's pipeline, when the firm has one. A matter whose
  -- practice area changes starts at the new pipeline's first stage; a stage named outright must be in it.
  if new.status = 'open' then
    select p.id into work_pipeline
    from public.pipelines p
    where p.workspace_id = new.workspace_id and p.kind = 'work'
      and private.fold(p.practice_area) = private.fold(btrim(new.practice_area));
  end if;
  if new.work_stage_id is not null then
    select s.pipeline_id into work_of
    from public.pipeline_stages s
    where s.id = new.work_stage_id and s.workspace_id = new.workspace_id;
  end if;
  named := new.work_stage_id is not null and (tg_op = 'INSERT' or new.work_stage_id is distinct from old.work_stage_id);
  if work_pipeline is not null and work_of = work_pipeline then
    null;
  elsif named then
    raise exception 'Only an open matter has a work stage, and it''s a stage of its practice area''s pipeline.' using errcode = '23514';
  else
    new.work_stage_id := (select s.id from public.pipeline_stages s where s.pipeline_id = work_pipeline order by s.position limit 1);
  end if;

  if new.work_stage_id is null then
    new.work_entered_at := null;
  elsif tg_op = 'INSERT' then
    if by_member or new.work_entered_at is null then
      new.work_entered_at := now();
    end if;
  elsif new.work_stage_id is distinct from old.work_stage_id then
    if by_member or new.work_entered_at is null or new.work_entered_at is not distinct from old.work_entered_at then
      new.work_entered_at := now();
    end if;
  elsif by_member and new.work_entered_at is distinct from old.work_entered_at then
    raise exception 'When a matter entered its stage can''t be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.place_matter() from public, anon, authenticated;

create trigger matters_place
  before insert or update on public.matters
  for each row execute function private.place_matter();
