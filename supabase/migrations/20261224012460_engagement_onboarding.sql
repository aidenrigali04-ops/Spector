-- Agreements, slice 27: open the file after an engagement is signed. No AI: every match is by rule.
--
-- When an engagement first completes, the firm's onboarding for it opens: one checklist for that sending of the
-- engagement and its matter. The checklist is the firm's, set by practice area and engagement type (the template it
-- was made from), and versioned. Its tasks land on their owners' Calendars (a dated task already shows there); a task
-- the matter already has under the same checklist key is linked, never copied. An engagement with no matter waits in
-- the intake queue until an attorney, an admin or an owner files it on one, and can come back off it. One whose matter
-- was deleted stays with it, behind its wall, until the matter is restored.
--
-- Conflict clearance and the staff are required. The staff are whoever leads the matter and is on its team when it's
-- asked, so someone taken off it has no step, and someone put on it does. The intake owner, asked the same way,
-- confirms each, then the move to Open, separately. Confirming never lets anyone into a matter that whoever confirms
-- couldn't let them into on its team. The move is the matter's own (public.move_matter), so the stage's rules hold
-- here as on the board, and it's refused while conflicts aren't cleared or are on hold.
--
-- An engagement that's declined, expires or is voided takes a follow-up path instead: one task for whoever owns it,
-- done once the engagement is sent again. Muting a notification changes none of this: the notices are
-- 20261224003500's, and this reads no preference.
--
-- Replaying the signed event creates nothing new: one onboarding per sending and path, one step per key.

-- ───────────────────────────── the firm's setting ─────────────────────────────
-- Which template categories are engagements (an engagement letter, by default), and who owns intake
-- (private.onboarding_owner says who does when nobody is named, or whoever is can't read the matter).
create table public.onboarding_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  engagement_categories text[] not null default '{engagement}'
    check (engagement_categories <@ array['engagement', 'fees', 'confidentiality', 'conflicts', 'other']),
  -- A member of the firm when named; leaving the firm is never refused for it (20261210000000).
  intake_owner_id uuid references auth.users (id) on delete set null,
  updated_by uuid default auth.uid() references auth.users (id),
  updated_at timestamptz not null default now()
);
create index onboarding_settings_intake_owner_idx on public.onboarding_settings (intake_owner_id);
create index onboarding_settings_updated_by_idx on public.onboarding_settings (updated_by);
create trigger zz_onboarding_settings_intake_owner_id_fkey before insert or update of intake_owner_id, workspace_id
  on public.onboarding_settings
  for each row execute function private.require_firm_member('intake_owner_id', 'onboarding_settings_intake_owner_id_fkey');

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
        or i ->> 'key' in ('conflicts', 'stage', 'engagement-follow-up') or i ->> 'key' like 'staff-%'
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
  -- One of the firm's templates, or a starter, when it's set. No foreign key: anyone may delete a template, and the
  -- firm's steps for the letters already made from it stay (matched by agreements.made_from).
  template_id uuid,
  -- Its name, once it's deleted.
  template_name text check (template_name is null or length(template_name) <= 200),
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
  if tg_op = 'UPDATE' and new.template_id is not distinct from old.template_id then
    return new;
  end if;
  new.template_name := null;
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

create or replace function private.onboarding_keeps_template_name()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.onboarding_checklists set template_name = left(old.name, 200) where template_id = old.id;
  return old;
end;
$$;
revoke all on function private.onboarding_keeps_template_name() from public, anon, authenticated;
create trigger agreement_templates_onboarding before delete on public.agreement_templates
  for each row execute function private.onboarding_keeps_template_name();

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
-- sent_at: which sending of the engagement. One taken back and sent again, changed or not, starts over.
create table public.matter_onboardings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  agreement_id uuid not null references public.agreements (id) on delete cascade,
  sent_at timestamptz not null,
  path text not null check (path in ('onboarding', 'follow_up')),
  outcome text not null check (outcome in ('completed', 'declined', 'expired', 'voided')),
  client_id uuid not null,
  matter_id uuid,
  -- When a person filed it on that matter, from the queue, and what the matter said of its engagement before, if that
  -- changed it: null for an engagement written for its matter.
  filed_at timestamptz,
  engagement_before public.engagement_status check (engagement_before <> 'signed'),
  status text not null check (status in ('waiting', 'open', 'active', 'follow_up')),
  checklist_id uuid references public.onboarding_checklists (id) on delete set null,
  checklist_version integer not null default 0 check (checklist_version >= 0),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  template_id uuid references public.agreement_templates (id) on delete set null,
  template_updated_at timestamptz,
  ended_at timestamptz not null,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  activated_by uuid references auth.users (id),
  unique (agreement_id, path, sent_at),
  unique (id, workspace_id),
  check ((path = 'follow_up') = (status = 'follow_up')),
  check ((path = 'onboarding') = (outcome = 'completed')),
  check (status <> 'waiting' or matter_id is null),
  check (filed_at is null or matter_id is not null),
  check (engagement_before is null or filed_at is not null),
  check (status not in ('open', 'active') or matter_id is not null),
  check ((status = 'active') = (activated_at is not null)),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);
create index matter_onboardings_workspace_status_idx on public.matter_onboardings (workspace_id, status);
create index matter_onboardings_client_idx on public.matter_onboardings (client_id, workspace_id);
create index matter_onboardings_matter_idx on public.matter_onboardings (matter_id, workspace_id) where matter_id is not null;
create index matter_onboardings_checklist_idx on public.matter_onboardings (checklist_id);
create index matter_onboardings_template_idx on public.matter_onboardings (template_id);
create index matter_onboardings_activated_by_idx on public.matter_onboardings (activated_by);

-- Each step: conflicts (done when the matter's conflicts are cleared), each task (done when the task is), and the move
-- to Open. A staff row is a confirmation, made as it's given: whose place on the matter, as its lead
-- (staff-lead-<them>) or on its team (staff-<them>). Who has still to be confirmed is private.onboarding_staff's.
create table public.matter_onboarding_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  onboarding_id uuid not null,
  key text not null check (key ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
  kind text not null check (kind in ('conflicts', 'staff', 'task', 'stage')),
  title text not null check (length(title) between 1 and 200),
  position integer not null,
  user_id uuid references auth.users (id) on delete cascade,
  task_id uuid,
  -- A task that was already on the matter, linked rather than made.
  linked boolean not null default false,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id),
  unique (onboarding_id, key),
  check ((kind = 'staff') = (user_id is not null)),
  check (kind = 'task' or task_id is null),
  check (case kind when 'staff' then confirmed_at is not null when 'stage' then true else confirmed_at is null end),
  check ((confirmed_at is null) = (confirmed_by is null)),
  foreign key (onboarding_id, workspace_id) references public.matter_onboardings (id, workspace_id) on delete cascade,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete set null (task_id)
);
create index matter_onboarding_steps_workspace_idx on public.matter_onboarding_steps (workspace_id);
create index matter_onboarding_steps_onboarding_idx on public.matter_onboarding_steps (onboarding_id, workspace_id);
create index matter_onboarding_steps_task_idx on public.matter_onboarding_steps (task_id, workspace_id) where task_id is not null;
create index matter_onboarding_steps_user_idx on public.matter_onboarding_steps (user_id) where user_id is not null;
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
-- What kind of agreement it is, and which template it was made from. Kept on the agreement, so both are still known
-- when the firm has deleted that template by the time it's signed (template_id goes with it).
alter table public.agreements
  add column category text check (category in ('engagement', 'fees', 'confidentiality', 'conflicts', 'other')),
  add column made_from uuid;
-- Without the guard, which would date every agreement as changed today.
alter table public.agreements disable trigger agreements_guard;
update public.agreements a set category = t.category, made_from = t.id from public.agreement_templates t where t.id = a.template_id;
alter table public.agreements enable trigger agreements_guard;

create or replace function private.agreement_category()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.template_id is not null then
    new.made_from := new.template_id;
    -- One of the firm's own templates, or Spector's.
    new.category := (select t.category from public.agreement_templates t
                     where t.id = new.template_id and (t.workspace_id is null or t.workspace_id = new.workspace_id));
  else
    new.made_from := case when tg_op = 'UPDATE' then old.made_from end;
    new.category := case when tg_op = 'UPDATE' then old.category end;
  end if;
  return new;
end;
$$;
revoke all on function private.agreement_category() from public, anon, authenticated;
create trigger agreements_category before insert or update of template_id, category, made_from on public.agreements
  for each row execute function private.agreement_category();

-- In one of the firm's engagement categories (an engagement letter, by default). Only the database's own functions
-- call it, or anyone could ask it about any firm: granted, and refusing inside, as private.agreement_member_reads_matter does.
create or replace function private.agreement_is_engagement(ag public.agreements)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the database asks whether an agreement is an engagement.' using errcode = 'insufficient_privilege';
  end if;
  return coalesce(ag.category = any (coalesce(
    (select s.engagement_categories from public.onboarding_settings s where s.workspace_id = ag.workspace_id),
    '{engagement}')), false);
end;
$$;
revoke all on function private.agreement_is_engagement(public.agreements) from public, anon;
grant execute on function private.agreement_is_engagement(public.agreements) to authenticated, service_role;

-- ───────────────────────────── whose it is ─────────────────────────────
-- 20261224002400's, brought up to private.can_read_matter as 20261224012310 has it: someone covering for a colleague,
-- or given a share, reads a team matter too.
create or replace function private.agreement_member_reads_matter(p_member uuid, p_matter uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else can read' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = p_member
    where x.id = p_matter
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
        or (x.access = 'team' and private.live_cover(x.id, wm.user_id) is not null)
        or (x.access = 'team' and private.live_grant(x.id, x.client_id, wm.user_id))
      )
  );
end;
$$;

-- Whether a member can read an onboarding: its matter, or with none its client, as private.can_see_linked draws them,
-- asked of them rather than of whoever is signed in. Only the database's own functions call it: granted, and refusing
-- inside, as private.agreement_member_reads_matter does.
create or replace function private.onboarding_member_reads(p_member uuid, o public.matter_onboardings)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the database asks what someone else can read.' using errcode = 'insufficient_privilege';
  end if;
  if o.matter_id is not null then
    return private.agreement_member_reads_matter(p_member, o.matter_id);
  end if;
  return exists (select 1 from public.workspace_members wm where wm.workspace_id = o.workspace_id and wm.user_id = p_member)
    and (not exists (select 1 from public.matters x where x.client_id = o.client_id)
      or exists (select 1 from public.matters x
                 where x.client_id = o.client_id and private.agreement_member_reads_matter(p_member, x.id)));
end;
$$;
revoke all on function private.onboarding_member_reads(uuid, public.matter_onboardings) from public, anon;
grant execute on function private.onboarding_member_reads(uuid, public.matter_onboardings) to authenticated, service_role;

-- Who confirms it: the firm's intake owner, else the matter's lead, else whoever owns the agreement, else who sent it,
-- else who leads the matter's team, else an owner of the firm: the first who can read it, and while it waits for its
-- matter, who may file it (private.onboarding_for_filing). Asked each time, so it follows a new lead or intake owner,
-- and someone leaving the firm or coming off the matter. When nobody can read it (everyone on a walled matter has
-- left), the firm's longest-standing owner, to have a name for its tasks. Null to a member who can't see the
-- onboarding.
create or replace function private.onboarding_owner(onb uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  who uuid;
begin
  select * into o from public.matter_onboardings where id = onb;
  if o.id is null
     or ((select auth.uid()) is not null and not private.can_see_linked(o.workspace_id, o.client_id, o.matter_id)) then
    return null;
  end if;
  for who in
    select c.member
    from (
      select s.intake_owner_id, 1, s.updated_at from public.onboarding_settings s where s.workspace_id = o.workspace_id
      union all select m.lead_id, 2, m.created_at from public.matters m where m.id = o.matter_id
      union all select ag.owner_id, 3, ag.created_at from public.agreements ag where ag.id = o.agreement_id
      union all select ag.sent_by, 4, ag.created_at from public.agreements ag where ag.id = o.agreement_id
      union all select t.user_id, 5, t.added_at from public.matter_team t where t.matter_id = o.matter_id and t.role = 'lead'
      union all select wm.user_id, 6, wm.created_at from public.workspace_members wm
        where wm.workspace_id = o.workspace_id and wm.role = 'owner'
    ) c (member, place, since)
    where c.member is not null
    order by c.place, c.since, c.member
  loop
    if private.onboarding_member_reads(who, o)
       and (o.status <> 'waiting' or exists (
         select 1 from public.workspace_members wm
         where wm.workspace_id = o.workspace_id and wm.user_id = who and wm.role in ('owner', 'admin', 'attorney'))) then
      return who;
    end if;
  end loop;
  return (select wm.user_id from public.workspace_members wm
          where wm.workspace_id = o.workspace_id and wm.role = 'owner' order by wm.created_at, wm.user_id limit 1);
end;
$$;
revoke all on function private.onboarding_owner(uuid) from public, anon;
grant execute on function private.onboarding_owner(uuid) to authenticated, service_role;

-- The staff to confirm: who leads the matter now and who's on its team now, while they're at the firm. A lead is
-- confirmed for leading it; anyone else, for being on the team since they were last put there. Invoker, so a member
-- reads only the staff of a matter they can read.
create or replace function private.onboarding_staff(onb uuid)
returns table (user_id uuid, lead boolean, on_team boolean, confirmed boolean)
language sql stable security invoker set search_path = '' as $$
  select w.user_id, w.lead, w.added_at is not null,
    exists (select 1 from public.matter_onboarding_steps s
            where s.onboarding_id = o.id
              and s.key = case when w.lead then 'staff-lead-' else 'staff-' end || w.user_id::text
              and (w.lead or s.confirmed_at >= w.added_at))
  from public.matter_onboardings o
  join public.matters m on m.id = o.matter_id
  cross join lateral (
    select m.lead_id, true, (select t.added_at from public.matter_team t where t.matter_id = m.id and t.user_id = m.lead_id)
    where m.lead_id is not null
    union all
    select t.user_id, false, t.added_at from public.matter_team t where t.matter_id = m.id and t.user_id is distinct from m.lead_id
  ) w (user_id, lead, added_at)
  where o.id = onb
    and exists (select 1 from public.workspace_members wm where wm.workspace_id = o.workspace_id and wm.user_id = w.user_id);
$$;
revoke all on function private.onboarding_staff(uuid) from public, anon;
grant execute on function private.onboarding_staff(uuid) to authenticated, service_role;

-- The firm's checklist that fits best: practice area and engagement type, then practice area, then type, then the
-- firm's open one. None: the default items, version 0. Refuses a member, as above.
create or replace function private.onboarding_checklist_for(ws uuid, practice text, template uuid)
returns public.onboarding_checklists language plpgsql stable security invoker set search_path = '' as $$
declare
  list public.onboarding_checklists;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the database picks a checklist.' using errcode = 'insufficient_privilege';
  end if;
  select c.* into list from public.onboarding_checklists c
  where c.workspace_id = ws
    and (c.practice_area is null or lower(btrim(c.practice_area)) = lower(btrim(coalesce(practice, ''))))
    and (c.template_id is null or c.template_id is not distinct from template)
  order by (c.practice_area is not null) desc, (c.template_id is not null) desc
  limit 1;
  return list;
end;
$$;
revoke all on function private.onboarding_checklist_for(uuid, text, uuid) from public, anon;
grant execute on function private.onboarding_checklist_for(uuid, text, uuid) to authenticated, service_role;

-- ───────────────────────────── the steps, once the matter is known ─────────────────────────────
-- Invoker, so it runs as the owner of whatever calls it (the trigger, onboarding_set_matter) and refuses a member
-- calling it directly. Run as the database (no member's claims): the engagement is signed on the matter, the
-- checklist chosen and copied, each task linked or made, and the move to Open put up for the intake owner. Safe to
-- run twice.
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
  -- One at a time on a matter: two engagements completing at once link the same tasks.
  select * into m from public.matters where id = o.matter_id for update;

  -- The engagement is signed: the matter can open once its conflicts are cleared.
  if m.engagement_status is distinct from 'signed' then
    update public.matters set engagement_status = 'signed' where id = m.id;
  end if;

  list := private.onboarding_checklist_for(o.workspace_id, m.practice_area, ag.made_from);
  update public.matter_onboardings set
    checklist_id = list.id,
    checklist_version = coalesce(list.version, 0),
    items = coalesce(list.items, private.onboarding_default_items())
  where id = o.id
  returning * into o;

  pos := pos + 1;
  insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position)
  values (o.workspace_id, o.id, 'conflicts', 'conflicts', 'Conflicts cleared', pos);

  for item in select * from jsonb_array_elements(o.items) loop
    -- The lead's wait for the lead, who's confirmed onto the matter first; whoever owns the agreement may have come
    -- off the matter since.
    owner := coalesce(
      case item ->> 'owner'
        when 'lead' then (select wm.user_id from public.workspace_members wm where wm.workspace_id = o.workspace_id and wm.user_id = m.lead_id)
        when 'sender' then case when private.onboarding_member_reads(ag.owner_id, o) then ag.owner_id end
      end,
      private.onboarding_owner(o.id));
    select t.id into existing from public.tasks t
    where t.workspace_id = o.workspace_id and t.matter_id = m.id and t.checklist_key = item ->> 'key' and t.deleted_at is null
    order by t.created_at
    limit 1;
    if existing is null then
      insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, matter_id, checklist_key, created_by)
      values (o.workspace_id, btrim(item ->> 'title'),
              case when jsonb_typeof(item -> 'due_days') = 'number'
                then o.ended_at + make_interval(days => (item ->> 'due_days')::numeric::integer) end,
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
-- Either is the agreement's matter's, deleted or not: what's behind its wall stays there, and comes back with it.
create or replace function private.agreement_onboard(agreement uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ag public.agreements;
  p text;
  o public.matter_onboardings;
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
  p := case when ag.status = 'completed' then 'onboarding' else 'follow_up' end;
  select x.id into onb from public.matter_onboardings x where x.agreement_id = ag.id and x.path = p and x.sent_at = ag.sent_at;
  if onb is not null then
    return onb;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims',
    case when coalesce(claims, '') = '' then '' else (claims::jsonb - 'sub')::text end, true);

  insert into public.matter_onboardings
    (workspace_id, agreement_id, sent_at, path, outcome, client_id, matter_id, status, template_id, template_updated_at, ended_at)
  values (ag.workspace_id, ag.id, ag.sent_at, p, ag.status, ag.client_id, ag.matter_id,
          case when p = 'follow_up' then 'follow_up' when ag.matter_id is null then 'waiting' else 'open' end,
          ag.template_id, (select t.updated_at from public.agreement_templates t where t.id = ag.template_id),
          coalesce(case when ag.status = 'completed' then ag.completed_at end, ag.voided_at, now()))
  on conflict (agreement_id, path, sent_at) do nothing
  returning * into o;
  onb := o.id;

  if o.status = 'open' then
    perform private.onboarding_build(o.id);
  elsif o.status = 'follow_up' then
    insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, matter_id, checklist_key, created_by)
    values (o.workspace_id, 'Follow up: ' || ag.title || case o.outcome when 'expired' then ' expired' else ' was ' || o.outcome end,
            now() + interval '1 day',
            case when private.onboarding_member_reads(ag.owner_id, o) then ag.owner_id else private.onboarding_owner(o.id) end,
            o.client_id, o.matter_id, 'engagement-follow-up', ag.owner_id)
    returning id into task;
    insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position, task_id)
    values (o.workspace_id, o.id, 'engagement-follow-up', 'task', 'Follow up with the client', 1, task);
  end if;

  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  if onb is null then
    select x.id into onb from public.matter_onboardings x where x.agreement_id = ag.id and x.path = p and x.sent_at = ag.sent_at;
  end if;
  return onb;
end;
$$;
revoke all on function private.agreement_onboard(uuid) from public, anon;
grant execute on function private.agreement_onboard(uuid) to authenticated, service_role;

-- Opening the file never undoes a signature: if it fails, the agreement still ends, a warning is logged, and replaying
-- private.agreement_onboard opens it later. An engagement sent again has been followed up: that task is done, by
-- whoever sent it.
create or replace function private.agreement_onboard_on_end()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  sub text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  begin
    if new.status = 'sent' then
      update public.tasks set completed_at = now()
      where completed_at is null and deleted_at is null and id in (
        select s.task_id from public.matter_onboarding_steps s join public.matter_onboardings o on o.id = s.onboarding_id
        where o.agreement_id = new.id and o.path = 'follow_up');
    else
      perform private.agreement_onboard(new.id);
    end if;
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(claims, ''), true);
    raise warning 'Could not open or close the onboarding for agreement %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;
revoke all on function private.agreement_onboard_on_end() from public, anon, authenticated;
create trigger agreements_onboard after update of status on public.agreements
  for each row
  when (new.status in ('sent', 'completed', 'declined', 'expired', 'voided') and old.status is distinct from new.status)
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
    raise exception 'That isn''t there any more. Refresh the page.' using errcode = 'P0002', hint = 'onboarding_not_found';
  end if;
  if (select auth.uid()) is distinct from private.onboarding_owner(o.id) and not private.is_workspace_admin(o.workspace_id) then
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

-- And one that came back off it, behind the wall of the matter it was on.
create or replace function private.audit_onboarding_unfiled()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'agreement.unfiled',
    format('Took the agreement %s off its matter', (select a.title from public.agreements a where a.id = new.agreement_id)),
    'agreement', new.agreement_id::text, '{}'::jsonb, p_matter => old.matter_id, p_client => new.client_id);
  return null;
end;
$$;
revoke all on function private.audit_onboarding_unfiled() from public, anon, authenticated;
create trigger matter_onboardings_audit_unfiled after update of status on public.matter_onboardings
  for each row when (old.status in ('open', 'active') and new.status = 'waiting')
  execute function private.audit_onboarding_unfiled();

-- Who may file a signed engagement on a matter, or take it off one: any of the firm's attorneys, admins and owners who
-- can see it, as marking a matter's engagement signed by hand is theirs (private.guard_matter_conflicts). Not the
-- intake owner alone: whoever wrote the letter knows what it's for, and may be the only one who can see that matter.
create or replace function private.onboarding_for_filing(onb uuid)
returns public.matter_onboardings language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
begin
  select * into o from public.matter_onboardings where id = onb for update;
  if o.id is null or not private.can_see_linked(o.workspace_id, o.client_id, o.matter_id) then
    raise exception 'That isn''t there any more. Refresh the page.' using errcode = 'P0002', hint = 'onboarding_not_found';
  end if;
  if not private.can_create_in_firm(o.workspace_id) then
    raise exception 'Only an attorney, an admin or an owner files a signed engagement.' using errcode = '42501', hint = 'onboarding_not_attorney';
  end if;
  if exists (select 1 from public.agreements a where a.id = o.agreement_id and a.deleted_at is not null) then
    raise exception 'This engagement is in the trash. Restore it first.' using errcode = '23514', hint = 'onboarding_agreement_removed';
  end if;
  return o;
end;
$$;
revoke all on function private.onboarding_for_filing(uuid) from public, anon;
grant execute on function private.onboarding_for_filing(uuid) to authenticated, service_role;

-- The intake queue: pick the matter for an engagement that had none. One of the client's matters, still there. Someone
-- who can't see the right one is told nothing of it: it isn't on their list, and picking it answers as another client's does.
create or replace function public.onboarding_set_matter(p_onboarding uuid, p_matter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  m public.matters;
  sub text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  o := private.onboarding_for_filing(p_onboarding);
  if o.status <> 'waiting' then
    raise exception 'This engagement already has its matter.' using errcode = '23514', hint = 'onboarding_has_matter';
  end if;
  select * into m from public.matters x
  where x.id = p_matter and x.workspace_id = o.workspace_id and x.client_id = o.client_id and x.deleted_at is null
    and private.can_see_linked(x.workspace_id, x.client_id, x.id)
  for update;
  if m.id is null then
    raise exception 'Pick one of the client''s matters.' using errcode = '23514', hint = 'onboarding_matter_not_client';
  end if;
  update public.matter_onboardings
  set matter_id = m.id, status = 'open', filed_at = now(), engagement_before = nullif(m.engagement_status, 'signed')
  where id = o.id;
  -- The engagement goes with it: it was signed before its matter was there, and from here it's behind that matter's
  -- wall. What was signed doesn't change (the seal covers its text and values, not where it's filed).
  update public.agreements set matter_id = m.id where id = o.agreement_id and matter_id is null;
  -- Signed on this matter, on their word and in their name.
  if m.engagement_status <> 'signed' then
    update public.matters set engagement_status = 'signed' where id = m.id;
  end if;
  -- The rest is built as the database, as at completion.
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

-- Filed on the wrong matter: it comes off, back to the queue, for whoever can see the right one. p_matter is the one
-- they saw it on: moved since, it stays where it is now. What it did there is undone as far as it can be: its tasks
-- that nobody finished go, and the matter says of its engagement what it said before. A matter that has opened since
-- stays open, but no longer says it has a signed engagement. While another letter is on that matter, both are that
-- one's, to undo if it comes off too. An engagement written for its matter stays there.
create or replace function public.onboarding_unfile(p_onboarding uuid, p_matter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  sub text := current_setting('request.jwt.claim.sub', true);
  claims text := current_setting('request.jwt.claims', true);
begin
  -- One at a time on a matter, as filing is. Before the letter's own row, so two coming off it don't wait on each other.
  perform 1 from public.matters m where m.id = p_matter for update;
  o := private.onboarding_for_filing(p_onboarding);
  if p_matter is null or o.matter_id is distinct from p_matter then
    raise exception 'This engagement isn''t on that matter any more. Refresh the page.' using errcode = '23514', hint = 'onboarding_matter_changed';
  end if;
  if o.filed_at is null then
    raise exception 'This engagement was written for its matter, so it stays there.' using errcode = '23514', hint = 'onboarding_not_filed';
  end if;

  update public.matter_onboarding_steps x set linked = false
  where x.id in (
    select distinct on (s.task_id) other.id
    from public.matter_onboarding_steps s
    join public.matter_onboarding_steps other on other.task_id = s.task_id and other.onboarding_id <> s.onboarding_id
    where s.onboarding_id = o.id and not s.linked
    order by s.task_id, other.id
  );
  -- They go as they were made, by the database: someone covering a matter without its tasks can undo what they filed.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims',
    case when coalesce(claims, '') = '' then '' else (claims::jsonb - 'sub')::text end, true);
  update public.tasks t set deleted_at = now()
  where t.matter_id = o.matter_id and t.completed_at is null and t.deleted_at is null
    and t.id in (select s.task_id from public.matter_onboarding_steps s where s.onboarding_id = o.id and not s.linked)
    and not exists (select 1 from public.matter_onboarding_steps x where x.task_id = t.id and x.onboarding_id <> o.id);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);

  if o.engagement_before is not null then
    if exists (select 1 from public.matter_onboardings x where x.matter_id = o.matter_id and x.id <> o.id and x.path = 'onboarding') then
      update public.matter_onboardings x set engagement_before = coalesce(x.engagement_before, o.engagement_before)
      where x.id = (select y.id from public.matter_onboardings y
                    where y.matter_id = o.matter_id and y.id <> o.id and y.filed_at is not null
                    order by y.filed_at, y.id limit 1);
    else
      update public.matters set engagement_status = o.engagement_before
      where id = o.matter_id and engagement_status = 'signed';
    end if;
  end if;
  delete from public.matter_onboarding_steps where onboarding_id = o.id;
  update public.matter_onboardings
  set matter_id = null, status = 'waiting', filed_at = null, engagement_before = null,
      checklist_id = null, checklist_version = 0, items = '[]', activated_at = null, activated_by = null
  where id = o.id;
  update public.agreements set matter_id = null where id = o.agreement_id;
end;
$$;
revoke all on function public.onboarding_unfile(uuid, uuid) from public, anon;
grant execute on function public.onboarding_unfile(uuid, uuid) to authenticated, service_role;

-- Confirm one person's place on the matter, as it is now. A lead who isn't on its team joins it when whoever confirms
-- could add them there (private.can_manage_matter); when they couldn't, and the lead can't open the matter without it,
-- it's refused, so a confirmation is never a way past the wall.
create or replace function public.onboarding_confirm_staff(p_onboarding uuid, p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  person record;
begin
  o := private.onboarding_for_actor(p_onboarding);
  if o.status <> 'open' then
    raise exception 'There''s nobody left to confirm here.' using errcode = '23514', hint = 'onboarding_not_open';
  end if;
  select s.* into person from private.onboarding_staff(o.id) s where s.user_id = p_member;
  if person.user_id is null then
    raise exception 'They aren''t on this matter any more.' using errcode = '23514', hint = 'onboarding_staff_left';
  end if;
  if person.confirmed then
    return;
  end if;
  if not person.on_team then
    if private.can_manage_matter(o.matter_id) then
      insert into public.matter_team (matter_id, workspace_id, user_id, role)
      values (o.matter_id, o.workspace_id, p_member, 'lead')
      on conflict (matter_id, user_id) do nothing;
    elsif not private.agreement_member_reads_matter(p_member, o.matter_id) then
      raise exception 'They can''t open this matter yet. Whoever manages it adds them to its team first.'
        using errcode = '42501', hint = 'onboarding_team';
    end if;
  end if;
  insert into public.matter_onboarding_steps (workspace_id, onboarding_id, key, kind, title, position, user_id, confirmed_at, confirmed_by)
  values (o.workspace_id, o.id, case when person.lead then 'staff-lead-' else 'staff-' end || p_member::text, 'staff',
          case when person.lead then 'Lead on the matter' else 'On the matter''s team' end, 1, p_member, now(), auth.uid())
  on conflict (onboarding_id, key) do update set confirmed_at = excluded.confirmed_at, confirmed_by = excluded.confirmed_by;
end;
$$;
revoke all on function public.onboarding_confirm_staff(uuid, uuid) from public, anon;
grant execute on function public.onboarding_confirm_staff(uuid, uuid) to authenticated, service_role;

-- Confirm the move to Open: only with conflicts cleared and everyone on the matter confirmed. The matter moves as it
-- does on the board, by public.move_matter, so its history says who opened it and the stage's own rules hold. When
-- the stage still needs something, nothing changes and the answer says what, and whether they may fill it in:
--   {"opened": false, "missing": ["fee_terms"], "stage": {"id": …, "name": "Open"}, "expected": <the stage it's in>,
--    "fillable": true}
create or replace function public.onboarding_activate(p_onboarding uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.matter_onboardings;
  m public.matters;
  stage record;
  answer jsonb;
begin
  o := private.onboarding_for_actor(p_onboarding);
  if o.status = 'active' then
    return jsonb_build_object('opened', true);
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
  if not exists (select 1 from private.onboarding_staff(o.id)) then
    raise exception 'Choose who leads the matter before it opens.' using errcode = '23514', hint = 'onboarding_no_staff';
  end if;
  if exists (select 1 from private.onboarding_staff(o.id) s where not s.confirmed) then
    raise exception 'Confirm each person on the matter before it opens.' using errcode = '23514', hint = 'onboarding_staff';
  end if;
  if m.status = 'intake' then
    select s.id, s.name into stage
    from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
    where p.workspace_id = o.workspace_id and p.kind = 'intake' and s.kind = 'open'
    order by s.position limit 1;
    answer := public.move_matter(m.id, stage.id, m.intake_stage_id);
    if answer ->> 'reason' = 'required' then
      return jsonb_build_object('opened', false, 'missing', answer -> 'missing',
        'stage', jsonb_build_object('id', stage.id, 'name', stage.name), 'expected', m.intake_stage_id,
        'fillable', private.can_manage_matter(m.id));
    elsif answer ->> 'reason' = 'not_ready' then
      raise exception 'The matter opens once its conflicts are cleared and its engagement is marked signed.'
        using errcode = '23514', hint = 'onboarding_not_ready';
    elsif not (answer ->> 'moved')::boolean then
      raise exception 'The matter changed as you opened it. Refresh the page and try again.' using errcode = '23514', hint = 'onboarding_changed';
    end if;
  end if;
  -- Who it opened with: a confirmation of someone who has come off the matter since goes.
  delete from public.matter_onboarding_steps s
  where s.onboarding_id = o.id and s.kind = 'staff' and not exists (
    select 1 from private.onboarding_staff(o.id) x where x.user_id = s.user_id and x.lead = (s.key like 'staff-lead-%'));
  update public.matter_onboarding_steps set confirmed_at = now(), confirmed_by = auth.uid()
  where onboarding_id = o.id and kind = 'stage';
  update public.matter_onboardings set status = 'active', activated_at = now(), activated_by = auth.uid() where id = o.id;
  return jsonb_build_object('opened', true);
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
  -- The kept client may have been merged since: each pass follows one merge, and only the one that deleted the client
  -- (both are stamped as the merge begins). One restored after a merge, then deleted on purpose, keeps what's its own.
  for pass in 1..10 loop
    update public.agreements a set client_id = r.kept_id
    from public.clients c
    join public.record_merges r on r.object = 'client' and r.merged_id = c.id and r.merged_at = c.deleted_at
    where c.id = a.client_id and a.matter_id is null;
    exit when not found;
  end loop;
end;
$$;
