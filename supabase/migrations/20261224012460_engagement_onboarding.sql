-- Agreements, slice 27: open the file after an engagement is signed. No AI: every match is by rule.
--
-- When an engagement first completes, the firm's onboarding for it opens: one checklist for that revision of the
-- engagement (the hash of what was sent) and its matter. The checklist is the firm's, set by practice area and
-- engagement type (the template it was made from), and versioned. Its tasks land on their owners' Calendars (a dated
-- task already shows there); a task the matter already has under the same checklist key is linked, never copied.
-- An engagement with no matter waits in the intake queue until a person picks the matter, and is filed there then.
--
-- Conflict clearance and the staff are required. The intake owner confirms each staff assignment, and then the move
-- to Open, separately; the move is refused while conflicts aren't cleared or are on hold (as every path to Open
-- already is, private.guard_matter_opening). An engagement that's declined, expires or is voided (superseded) takes a follow-up
-- path instead: one task for whoever owns it. Muting a notification changes none of this: the notices are
-- 20261224003500's, and this reads no preference.
--
-- Replaying the signed event creates nothing new: one onboarding per agreement, revision and path, one step per key.

-- ───────────────────────────── the firm's setting ─────────────────────────────
-- Which template categories are engagements (an engagement letter, by default), and who owns intake. Without an
-- intake owner, the matter's lead owns it, else whoever owns the agreement.
create table public.onboarding_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  engagement_categories text[] not null default '{engagement}'
    check (engagement_categories <@ array['engagement', 'fees', 'confidentiality', 'conflicts', 'other']),
  intake_owner_id uuid,
  updated_by uuid default auth.uid() references auth.users (id),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, intake_owner_id) references public.workspace_members (workspace_id, user_id)
);
create index onboarding_settings_intake_owner_idx on public.onboarding_settings (workspace_id, intake_owner_id);
create index onboarding_settings_updated_by_idx on public.onboarding_settings (updated_by);

alter table public.onboarding_settings enable row level security;
revoke all on public.onboarding_settings from anon, authenticated;
grant select, insert, update on public.onboarding_settings to authenticated;
create policy onboarding_settings_select on public.onboarding_settings for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy onboarding_settings_insert on public.onboarding_settings for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy onboarding_settings_update on public.onboarding_settings for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));

-- ───────────────────────────── the firm's checklists ─────────────────────────────
-- One per practice area and engagement type (either may be left open: any). Items:
--   [{"key": "kickoff-call", "title": "Kickoff call with the client", "owner": "lead", "due_days": 3}, …]
-- owner: intake (the intake owner), lead (the matter's lead) or sender (who owns the agreement). due_days: days after
-- the engagement completed, or null for no date. Changing the items makes a new version; an onboarding keeps the
-- version it opened with, and its own copy of each step.
create or replace function private.onboarding_items_valid(items jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(items) = 'array'
    and jsonb_array_length(items) between 1 and 40
    and not exists (
      select 1 from jsonb_array_elements(items) i
      where jsonb_typeof(i) <> 'object'
        or coalesce(i ->> 'key', '') !~ '^[a-z0-9][a-z0-9-]{0,59}$'
        or i ->> 'key' in ('conflicts', 'stage') or i ->> 'key' like 'staff-%'
        or length(btrim(coalesce(i ->> 'title', ''))) not between 1 and 200
        or coalesce(i ->> 'owner', '') not in ('intake', 'lead', 'sender')
        or (i ? 'due_days' and jsonb_typeof(i -> 'due_days') <> 'null'
            and (jsonb_typeof(i -> 'due_days') <> 'number' or (i ->> 'due_days')::numeric not between 0 and 365
                 or (i ->> 'due_days')::numeric <> trunc((i ->> 'due_days')::numeric))))
    and (select count(distinct i ->> 'key') from jsonb_array_elements(items) i) = jsonb_array_length(items);
$$;

create table public.onboarding_checklists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  practice_area text check (practice_area is null or length(btrim(practice_area)) between 1 and 80),
  template_id uuid references public.agreement_templates (id) on delete cascade,
  items jsonb not null check (private.onboarding_items_valid(items)),
  version integer not null default 1 check (version >= 1),
  created_by uuid default auth.uid() references auth.users (id),
  updated_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index onboarding_checklists_scope_idx on public.onboarding_checklists
  (workspace_id, lower(btrim(coalesce(practice_area, ''))), coalesce(template_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index onboarding_checklists_template_idx on public.onboarding_checklists (template_id);
create index onboarding_checklists_created_by_idx on public.onboarding_checklists (created_by);
create index onboarding_checklists_updated_by_idx on public.onboarding_checklists (updated_by);

-- A new version when the items change; who and when are the database's word.
create or replace function private.version_onboarding_checklist()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  else
    new.version := old.version + case when new.items is distinct from old.items then 1 else 0 end;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
revoke all on function private.version_onboarding_checklist() from public, anon, authenticated;
create trigger onboarding_checklists_version before insert or update on public.onboarding_checklists
  for each row execute function private.version_onboarding_checklist();

-- A checklist's engagement type is one of the firm's templates, or a starter.
create or replace function private.check_onboarding_template()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.template_id is not null and not exists (
    select 1 from public.agreement_templates t
    where t.id = new.template_id and (t.workspace_id is null or t.workspace_id = new.workspace_id)
  ) then
    raise exception 'A checklist''s engagement type is one of the firm''s templates.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function private.check_onboarding_template() from public, anon, authenticated;
create trigger onboarding_checklists_template before insert or update of template_id on public.onboarding_checklists
  for each row execute function private.check_onboarding_template();

alter table public.onboarding_checklists enable row level security;
revoke all on public.onboarding_checklists from anon, authenticated;
grant select, insert, update, delete on public.onboarding_checklists to authenticated;
create policy onboarding_checklists_select on public.onboarding_checklists for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy onboarding_checklists_insert on public.onboarding_checklists for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy onboarding_checklists_update on public.onboarding_checklists for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));
create policy onboarding_checklists_delete on public.onboarding_checklists for delete to authenticated
  using ((select private.is_workspace_admin(workspace_id)));

-- With no checklist of the firm's that fits: open the file, and a kickoff call.
create or replace function private.onboarding_default_items()
returns jsonb language sql immutable set search_path = '' as $$
  select '[{"key": "open-file", "title": "Open the client file", "owner": "intake", "due_days": 1},
           {"key": "kickoff-call", "title": "Kickoff call with the client", "owner": "lead", "due_days": 3}]'::jsonb;
$$;

-- ───────────────────────────── a task's checklist key ─────────────────────────────
-- What an onboarding matches a matter's existing tasks by.
alter table public.tasks
  add column checklist_key text check (checklist_key is null or checklist_key ~ '^[a-z0-9][a-z0-9-]{0,59}$');
create index tasks_checklist_key_idx on public.tasks (matter_id, checklist_key) where checklist_key is not null and deleted_at is null;

-- ───────────────────────────── an engagement's onboarding ─────────────────────────────
-- path onboarding: waiting (no matter yet: the intake queue), open (steps to confirm), active (the matter is open).
-- path follow_up: the engagement was declined, expired or voided; one task follows it up.
create table public.matter_onboardings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null references public.agreements (id) on delete cascade,
  revision text not null check (revision ~ '^[0-9a-f]{64}$'),
  path text not null check (path in ('onboarding', 'follow_up')),
  outcome text not null check (outcome in ('completed', 'declined', 'expired', 'voided')),
  client_id uuid not null,
  matter_id uuid,
  status text not null check (status in ('waiting', 'open', 'active', 'follow_up')),
  checklist_id uuid references public.onboarding_checklists (id) on delete set null,
  checklist_version integer not null default 0 check (checklist_version >= 0),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  template_id uuid references public.agreement_templates (id) on delete set null,
  template_updated_at timestamptz,
  intake_owner_id uuid not null,
  ended_at timestamptz not null,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  activated_by uuid references auth.users (id),
  unique (agreement_id, revision, path),
  unique (id, workspace_id),
  check ((path = 'follow_up') = (status = 'follow_up')),
  check ((path = 'onboarding') = (outcome = 'completed')),
  check (status <> 'waiting' or matter_id is null),
  check (status not in ('open', 'active') or matter_id is not null),
  check ((status = 'active') = (activated_at is not null)),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  foreign key (workspace_id, intake_owner_id) references public.workspace_members (workspace_id, user_id)
);
create index matter_onboardings_workspace_status_idx on public.matter_onboardings (workspace_id, status);
create index matter_onboardings_client_idx on public.matter_onboardings (client_id, workspace_id);
create index matter_onboardings_matter_idx on public.matter_onboardings (matter_id, workspace_id) where matter_id is not null;
create index matter_onboardings_checklist_idx on public.matter_onboardings (checklist_id);
create index matter_onboardings_template_idx on public.matter_onboardings (template_id);
create index matter_onboardings_intake_owner_idx on public.matter_onboardings (workspace_id, intake_owner_id);
create index matter_onboardings_activated_by_idx on public.matter_onboardings (activated_by);

-- Each step: conflicts (done when the matter's conflicts are cleared), one per staff assignment, each task, and the
-- move to Open. Staff and the move are confirmed by the intake owner; tasks are done when the task is.
create table public.matter_onboarding_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  onboarding_id uuid not null,
  key text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
  kind text not null check (kind in ('conflicts', 'staff', 'task', 'stage')),
  title text not null check (length(title) between 1 and 200),
  position integer not null,
  user_id uuid,
  task_id uuid,
  -- A task that was already on the matter, linked rather than made.
  linked boolean not null default false,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id),
  unique (onboarding_id, key),
  check ((kind = 'staff') = (user_id is not null)),
  check (kind = 'task' or task_id is null),
  check (kind in ('staff', 'stage') or confirmed_at is null),
  check ((confirmed_at is null) = (confirmed_by is null)),
  foreign key (onboarding_id, workspace_id) references public.matter_onboardings (id, workspace_id) on delete cascade,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete set null (task_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id)
);
create index matter_onboarding_steps_onboarding_idx on public.matter_onboarding_steps (onboarding_id, workspace_id);
create index matter_onboarding_steps_task_idx on public.matter_onboarding_steps (task_id, workspace_id) where task_id is not null;
create index matter_onboarding_steps_user_idx on public.matter_onboarding_steps (workspace_id, user_id) where user_id is not null;
create index matter_onboarding_steps_confirmed_by_idx on public.matter_onboarding_steps (confirmed_by);

-- Read where the agreement could be: its client, or its matter behind any wall. Written only by the functions here.
alter table public.matter_onboardings enable row level security;
revoke all on public.matter_onboardings from anon, authenticated;
grant select on public.matter_onboardings to authenticated;
create policy matter_onboardings_select on public.matter_onboardings for select to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)));

alter table public.matter_onboarding_steps enable row level security;
revoke all on public.matter_onboarding_steps from anon, authenticated;
grant select on public.matter_onboarding_steps to authenticated;
create policy matter_onboarding_steps_select on public.matter_onboarding_steps for select to authenticated
  using (exists (select 1 from public.matter_onboardings o where o.id = onboarding_id));

-- ───────────────────────────── is it an engagement ─────────────────────────────
-- Made from a template in one of the firm's engagement categories (an engagement letter, by default).
create or replace function private.agreement_is_engagement(ag public.agreements)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.agreement_templates t
    where t.id = ag.template_id
      and t.category = any (coalesce(
        (select s.engagement_categories from public.onboarding_settings s where s.workspace_id = ag.workspace_id),
        '{engagement}'))
  );
$$;
revoke all on function private.agreement_is_engagement(public.agreements) from public, anon;
grant execute on function private.agreement_is_engagement(public.agreements) to authenticated, service_role;

-- The firm's intake owner while they're still at the firm, else the matter's lead, else the agreement's owner, else
-- (they've left too) the firm's longest-standing owner.
create or replace function private.onboarding_intake_owner(ag public.agreements, matter uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.intake_owner_id from public.onboarding_settings s
     join public.workspace_members wm on wm.workspace_id = s.workspace_id and wm.user_id = s.intake_owner_id
     where s.workspace_id = ag.workspace_id),
    (select m.lead_id from public.matters m
     join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = m.lead_id
     where m.id = matter and m.deleted_at is null),
    (select wm.user_id from public.workspace_members wm where wm.workspace_id = ag.workspace_id and wm.user_id = ag.owner_id),
    (select wm.user_id from public.workspace_members wm where wm.workspace_id = ag.workspace_id and wm.role = 'owner'
     order by wm.created_at, wm.user_id limit 1));
$$;
revoke all on function private.onboarding_intake_owner(public.agreements, uuid) from public, anon;
grant execute on function private.onboarding_intake_owner(public.agreements, uuid) to authenticated, service_role;

-- The firm's checklist that fits best: practice area and engagement type, then practice area, then type, then the
-- firm's open one. None: the default items, version 0.
create or replace function private.onboarding_checklist_for(ws uuid, practice text, template uuid)
returns public.onboarding_checklists language sql stable security definer set search_path = '' as $$
  select c.* from public.onboarding_checklists c
  where c.workspace_id = ws
    and (c.practice_area is null or lower(btrim(c.practice_area)) = lower(btrim(coalesce(practice, ''))))
    and (c.template_id is null or c.template_id is not distinct from template)
  order by (c.practice_area is not null) desc, (c.template_id is not null) desc
  limit 1;
$$;
revoke all on function private.onboarding_checklist_for(uuid, text, uuid) from public, anon;
grant execute on function private.onboarding_checklist_for(uuid, text, uuid) to authenticated, service_role;

-- ───────────────────────────── the steps, once the matter is known ─────────────────────────────
-- Invoker, so it runs as the owner of whatever calls it (the trigger, onboarding_set_matter) and refuses a member
-- calling it directly. Run as the database (no member's claims): the engagement is signed on the matter, the checklist chosen and copied,
-- each task linked or made, and the staff and the move to Open put up for the intake owner. Safe to run twice.
create or replace function private.onboarding_build(onb uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  o public.matter_onboardings;
  ag public.agreements;
  m public.matters;
  list public.onboarding_checklists;
  item jsonb;
  owner uuid;
  task uuid;
  existing uuid;
  pos integer := 0;
  staff uuid;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the database builds an onboarding.' using errcode = 'insufficient_privilege';
  end if;
  select * into o from public.matter_onboardings where id = onb for update;
  if o.id is null or o.path <> 'onboarding' or o.matter_id is null or o.status <> 'open'
     or exists (select 1 from public.matter_onboarding_steps s where s.onboarding_id = o.id) then
    return;
  end if;
  select * into ag from public.agreements where id = o.agreement_id;
  select * into m from public.matters where id = o.matter_id;

  -- The engagement is signed: the matter can open once its conflicts are cleared.
  if m.engagement_status is distinct from 'signed' then
    update public.matters set engagement_status = 'signed' where id = m.id;
  end if;

  list := private.onboarding_checklist_for(o.workspace_id, m.practice_area, ag.template_id);
  update public.matter_onboardings set
    checklist_id = list.id,
    checklist_version = coalesce(list.version, 0),
    items = coalesce(list.items, private.onboarding_default_items()),
    intake_owner_id = private.onboarding_intake_owner(ag, m.id)
  where id = o.id
  returning * into o;

  pos := pos + 1;
  insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position)
  values (o.workspace_id, o.id, 'conflicts', 'conflicts', 'Conflicts cleared', pos);

  -- The staff: the matter's lead and whoever owns the engagement, each confirmed on its own.
  for staff in
    select distinct u from unnest(array[m.lead_id, ag.owner_id]) u
    join public.workspace_members wm on wm.workspace_id = o.workspace_id and wm.user_id = u
    where u is not null
  loop
    pos := pos + 1;
    insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position, user_id)
    values (o.workspace_id, o.id, 'staff-' || staff::text, 'staff',
            case when staff = m.lead_id then 'Lead on the matter' else 'On the matter''s team' end, pos, staff);
  end loop;

  for item in select * from jsonb_array_elements(o.items) loop
    owner := case item ->> 'owner'
      when 'lead' then coalesce((select m.lead_id where exists (
        select 1 from public.workspace_members wm where wm.workspace_id = o.workspace_id and wm.user_id = m.lead_id)), o.intake_owner_id)
      when 'sender' then coalesce((select ag.owner_id where exists (
        select 1 from public.workspace_members wm where wm.workspace_id = o.workspace_id and wm.user_id = ag.owner_id)), o.intake_owner_id)
      else o.intake_owner_id end;
    select t.id into existing from public.tasks t
    where t.workspace_id = o.workspace_id and t.matter_id = m.id and t.checklist_key = item ->> 'key' and t.deleted_at is null
    order by t.created_at
    limit 1;
    if existing is null then
      insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, matter_id, checklist_key, created_by)
      values (o.workspace_id, btrim(item ->> 'title'),
              case when jsonb_typeof(item -> 'due_days') = 'number'
                then o.ended_at + make_interval(days => (item ->> 'due_days')::integer) end,
              owner, m.client_id, m.id, item ->> 'key', ag.owner_id)
      returning id into task;
    else
      task := existing;
    end if;
    pos := pos + 1;
    insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position, task_id, linked)
    values (o.workspace_id, o.id, item ->> 'key', 'task', btrim(item ->> 'title'), pos, task, existing is not null);
  end loop;

  pos := pos + 1;
  insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position)
  values (o.workspace_id, o.id, 'stage', 'stage', 'Open the matter', pos);
end;
$$;
revoke all on function private.onboarding_build(uuid) from public, anon;
grant execute on function private.onboarding_build(uuid) to authenticated, service_role;

-- ───────────────────────────── when an engagement ends ─────────────────────────────
-- The first move to completed opens the onboarding; declined, expired or voided takes the follow-up path. Run as the
-- database, whoever's signature or refusal ended it. An agreement that isn't an engagement, or was never sent,
-- changes nothing. Safe to replay. Invoker, as onboarding_build is: the trigger below runs it as the database.
create or replace function private.agreement_onboard(agreement uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ag public.agreements;
  rev text;
  p text;
  matter uuid;
  onb uuid;
  task uuid;
  sub text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the database opens an onboarding.' using errcode = 'insufficient_privilege';
  end if;
  select * into ag from public.agreements where id = agreement;
  if ag.id is null or ag.deleted_at is not null or ag.sent_content is null
     or ag.status not in ('completed', 'declined', 'expired', 'voided')
     or not private.agreement_is_engagement(ag) then
    return null;
  end if;
  rev := encode(sha256(convert_to(ag.sent_content::text, 'UTF8')), 'hex');
  p := case when ag.status = 'completed' then 'onboarding' else 'follow_up' end;
  select o.id into onb from public.matter_onboardings o where o.agreement_id = ag.id and o.revision = rev and o.path = p;
  if onb is not null then
    return onb;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims',
    case when coalesce(claims, '') = '' then '' else (claims::jsonb - 'sub')::text end, true);

  select m.id into matter from public.matters m
  where m.id = ag.matter_id and m.deleted_at is null and m.client_id = ag.client_id;

  insert into public.matter_onboardings
    (workspace_id, agreement_id, revision, path, outcome, client_id, matter_id, status, template_id, template_updated_at,
     intake_owner_id, ended_at)
  values (ag.workspace_id, ag.id, rev, p, ag.status, ag.client_id, matter, -- a follow-up's too: it's behind that matter's wall
          case when p = 'follow_up' then 'follow_up' when matter is null then 'waiting' else 'open' end,
          ag.template_id, (select t.updated_at from public.agreement_templates t where t.id = ag.template_id),
          private.onboarding_intake_owner(ag, matter),
          coalesce(case when ag.status = 'completed' then ag.completed_at end, ag.voided_at, now()))
  on conflict (agreement_id, revision, path) do nothing
  returning id into onb;

  if onb is not null and p = 'onboarding' and matter is not null then
    perform private.onboarding_build(onb);
  elsif onb is not null and p = 'follow_up' then
    insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, matter_id, checklist_key, created_by)
    values (ag.workspace_id,
            left('Follow up: ' || ag.title || ' was ' || case ag.status when 'voided' then 'voided' else ag.status end, 300),
            now() + interval '1 day',
            case when exists (select 1 from public.workspace_members wm where wm.workspace_id = ag.workspace_id and wm.user_id = ag.owner_id)
              then ag.owner_id else private.onboarding_intake_owner(ag, matter) end,
            ag.client_id, matter, 'engagement-follow-up', ag.owner_id)
    returning id into task;
    insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position, task_id)
    values (ag.workspace_id, onb, 'engagement-follow-up', 'task', 'Follow up with the client', 1, task);
  end if;

  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  if onb is null then
    select o.id into onb from public.matter_onboardings o where o.agreement_id = ag.id and o.revision = rev and o.path = p;
  end if;
  return onb;
end;
$$;
revoke all on function private.agreement_onboard(uuid) from public, anon;
grant execute on function private.agreement_onboard(uuid) to authenticated, service_role;

-- Opening the file never undoes a signature: if it fails, the agreement still ends, a warning is logged, and replaying
-- private.agreement_onboard opens it later.
create or replace function private.agreement_onboard_on_end()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  sub text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  begin
    perform private.agreement_onboard(new.id);
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(claims, ''), true);
    raise warning 'Could not open the onboarding for agreement %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;
revoke all on function private.agreement_onboard_on_end() from public, anon, authenticated;
create trigger agreements_onboard after update of status on public.agreements
  for each row
  when (new.status in ('completed', 'declined', 'expired', 'voided') and old.status is distinct from new.status)
  execute function private.agreement_onboard_on_end();

-- ───────────────────────────── what the intake owner does ─────────────────────────────
-- Who may act on an onboarding: its intake owner, or the firm's owners and admins, where they can see it.
create or replace function private.onboarding_for_actor(onb uuid)
returns public.matter_onboardings language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
begin
  select * into o from public.matter_onboardings where id = onb for update;
  if o.id is null or not private.can_see_linked(o.workspace_id, o.client_id, o.matter_id) then
    raise exception 'Onboarding not found.' using errcode = 'P0002', hint = 'onboarding_not_found';
  end if;
  if (select auth.uid()) is distinct from o.intake_owner_id and not private.is_workspace_admin(o.workspace_id) then
    raise exception 'Only the intake owner confirms an onboarding.' using errcode = '42501', hint = 'onboarding_not_intake_owner';
  end if;
  return o;
end;
$$;
revoke all on function private.onboarding_for_actor(uuid) from public, anon;
grant execute on function private.onboarding_for_actor(uuid) to authenticated, service_role;

-- An agreement filed under the matter it was missing: in the firm's audit log, behind that matter's wall.
create or replace function private.audit_agreement_filing()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'agreement.filed', format('Filed the agreement %s under its matter', new.title),
    'agreement', new.id::text, '{}'::jsonb, p_matter => new.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_agreement_filing() from public, anon, authenticated;
create trigger agreements_audit_filing after update of matter_id on public.agreements
  for each row when (old.matter_id is null and new.matter_id is not null)
  execute function private.audit_agreement_filing();

-- The intake queue: pick the matter for an engagement that had none. One of the client's matters, still there.
create or replace function public.onboarding_set_matter(p_onboarding uuid, p_matter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  sub text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  o := private.onboarding_for_actor(p_onboarding);
  if o.status <> 'waiting' then
    raise exception 'This engagement already has its matter.' using errcode = '23514', hint = 'onboarding_has_matter';
  end if;
  if not exists (
    select 1 from public.matters m
    where m.id = p_matter and m.workspace_id = o.workspace_id and m.client_id = o.client_id and m.deleted_at is null
      and private.can_see_linked(m.workspace_id, m.client_id, m.id)
  ) then
    raise exception 'Pick one of the client''s matters.' using errcode = '23514', hint = 'onboarding_matter_not_client';
  end if;
  update public.matter_onboardings set matter_id = p_matter, status = 'open' where id = o.id;
  -- The engagement goes with it: it was signed before its matter was there, and from here it's behind that matter's
  -- wall. What was signed doesn't change (the seal covers its text and values, not where it's filed).
  update public.agreements set matter_id = p_matter where id = o.agreement_id and matter_id is null;
  -- Built as the database, as at completion: signing the engagement on the matter is no member's call here.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims',
    case when coalesce(claims, '') = '' then '' else (claims::jsonb - 'sub')::text end, true);
  perform private.onboarding_build(o.id);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
end;
$$;
revoke all on function public.onboarding_set_matter(uuid, uuid) from public, anon;
grant execute on function public.onboarding_set_matter(uuid, uuid) to authenticated, service_role;

-- Confirm a staff assignment: they join the matter's team (as its lead for the lead's step).
create or replace function public.onboarding_confirm_staff(p_step uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.matter_onboarding_steps;
  o public.matter_onboardings;
  is_lead boolean;
begin
  select * into s from public.matter_onboarding_steps where id = p_step;
  if s.id is null or s.kind <> 'staff' then
    raise exception 'Step not found.' using errcode = 'P0002', hint = 'onboarding_step_not_found';
  end if;
  o := private.onboarding_for_actor(s.onboarding_id);
  if s.confirmed_at is not null then
    return;
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = o.workspace_id and wm.user_id = s.user_id) then
    raise exception 'They''ve left the firm.' using errcode = '23514', hint = 'onboarding_staff_left';
  end if;
  is_lead := exists (select 1 from public.matters m where m.id = o.matter_id and m.lead_id = s.user_id);
  insert into public.matter_team (matter_id, workspace_id, user_id, role)
  values (o.matter_id, o.workspace_id, s.user_id, case when is_lead then 'lead' else 'member' end::public.matter_team_role)
  on conflict (matter_id, user_id) do nothing;
  update public.matter_onboarding_steps set confirmed_at = now(), confirmed_by = auth.uid() where id = s.id;
end;
$$;
revoke all on function public.onboarding_confirm_staff(uuid) from public, anon;
grant execute on function public.onboarding_confirm_staff(uuid) to authenticated, service_role;

-- Confirm the move to Open: only with conflicts cleared and every staff assignment confirmed. The matter moves as the
-- intake owner, so its history says who opened it; the database's own rule on opening still holds.
create or replace function public.onboarding_activate(p_onboarding uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  m public.matters;
begin
  o := private.onboarding_for_actor(p_onboarding);
  if o.status = 'active' then
    return;
  end if;
  if o.status <> 'open' then
    raise exception 'This engagement has no matter yet.' using errcode = '23514', hint = 'onboarding_no_matter';
  end if;
  select * into m from public.matters where id = o.matter_id;
  if m.deleted_at is not null then
    raise exception 'The matter was deleted.' using errcode = '23514', hint = 'onboarding_matter_deleted';
  end if;
  if m.conflicts_status <> 'cleared' then
    raise exception 'Clear the matter''s conflicts before it opens.' using errcode = '23514', hint = 'onboarding_conflicts';
  end if;
  -- Cleared, then a party joined: on hold until the conflicts reviewer decides (20261224003910).
  if m.conflicts_on_hold then
    raise exception 'This matter is on hold for a conflicts review. It opens once the reviewer has decided.'
      using errcode = '23514', hint = 'onboarding_on_hold';
  end if;
  if exists (select 1 from public.matter_onboarding_steps s where s.onboarding_id = o.id and s.kind = 'staff' and s.confirmed_at is null)
     or not exists (select 1 from public.matter_onboarding_steps s where s.onboarding_id = o.id and s.kind = 'staff') then
    raise exception 'Confirm each staff assignment before the matter opens.' using errcode = '23514', hint = 'onboarding_staff';
  end if;
  if m.status = 'intake' then
    update public.matters set status = 'open' where id = m.id;
  end if;
  update public.matter_onboarding_steps set confirmed_at = now(), confirmed_by = auth.uid()
  where onboarding_id = o.id and kind = 'stage';
  update public.matter_onboardings set status = 'active', activated_at = now(), activated_by = auth.uid() where id = o.id;
end;
$$;
revoke all on function public.onboarding_activate(uuid) from public, anon;
grant execute on function public.onboarding_activate(uuid) to authenticated, service_role;

-- ───────────────────────────── a client merge ─────────────────────────────
-- merge_records (20261224001100) is older than agreements, so they stayed on the merged client. From here an agreement
-- on a matter follows its matter's client, one on the client alone goes to the kept client, and an engagement's
-- onboarding follows its agreement, so it still waits in the queue.
create or replace function private.agreements_follow_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'matters' then
    update public.agreements set client_id = new.client_id where matter_id = new.id and client_id is distinct from new.client_id;
  else
    update public.agreements set client_id = new.kept_id
    where client_id = new.merged_id and matter_id is null and workspace_id = new.workspace_id;
  end if;
  return null;
end;
$$;
revoke all on function private.agreements_follow_client() from public, anon, authenticated;
create trigger matters_move_agreements after update of client_id on public.matters
  for each row when (old.client_id is distinct from new.client_id)
  execute function private.agreements_follow_client();
create trigger record_merges_move_client_agreements after insert on public.record_merges
  for each row when (new.object = 'client')
  execute function private.agreements_follow_client();

create or replace function private.onboarding_follows_agreement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.matter_onboardings set client_id = new.client_id where agreement_id = new.id;
  return null;
end;
$$;
revoke all on function private.onboarding_follows_agreement() from public, anon, authenticated;
create trigger agreements_move_onboarding after update of client_id on public.agreements
  for each row when (old.client_id is distinct from new.client_id)
  execute function private.onboarding_follows_agreement();

-- The ones already left behind.
update public.agreements a set client_id = m.client_id
from public.matters m where m.id = a.matter_id and a.client_id is distinct from m.client_id;
do $$
begin
  -- The kept client may have been merged since: each pass follows one merge, from a client that's still deleted.
  for pass in 1..10 loop
    update public.agreements a
    set client_id = (select r.kept_id from public.record_merges r
                     where r.object = 'client' and r.merged_id = a.client_id order by r.merged_at desc limit 1)
    where a.matter_id is null
      and exists (select 1 from public.clients c where c.id = a.client_id and c.deleted_at is not null)
      and exists (select 1 from public.record_merges r where r.object = 'client' and r.merged_id = a.client_id);
    exit when not found;
  end loop;
end;
$$;
