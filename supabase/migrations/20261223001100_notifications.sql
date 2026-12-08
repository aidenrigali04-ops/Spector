-- M1 Clients and matters (HubSpot), slice 7, task 40 (docs/phases/m1-clients-and-matters.md): notifications.
--
-- 1. A notice tells one member that someone else mentioned them, gave them something (a client, a matter's
--    lead, a place on a matter's team, a task) or changed a record they follow (a note, call or meeting
--    logged on it, a matter moved to another stage). Your own changes never notify you, and a change with
--    no one behind it (the seed, a system job) notifies no one. A mention wins over the same note's follow.
-- 2. A notice is only as readable as its record, checked as it's read: someone walled off a matter reads
--    none of its notices, and a deleted note or task takes its notices with it. The recipient marks a notice
--    read and changes nothing else; only these triggers make notices.
-- 3. Each member chooses, per firm, whether mentions, assignments and followed records notify them. A kind
--    turned off is never made. No row means all on.

-- ───────────────────────────── 1. the notices ─────────────────────────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in ('mention', 'assigned', 'team', 'task', 'activity', 'stage')),
  -- The record it opens: a note's matter, else its client, else its person. A task with no record has none.
  object text check (object in ('client', 'person', 'matter')),
  record_id uuid,
  activity_id uuid references public.activities (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  -- The stage a followed matter moved to, named as it was then.
  detail text check (detail is null or length(detail) <= 200),
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade,
  check ((object is null) = (record_id is null)),
  check (kind = 'task' or record_id is not null),
  check ((kind in ('mention', 'activity')) = (activity_id is not null)),
  check ((kind = 'task') = (task_id is not null)),
  check ((kind = 'stage') = (detail is not null)),
  check (kind not in ('team', 'stage') or object = 'matter')
);
create index notifications_inbox_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;
create index notifications_member_idx on public.notifications (workspace_id, user_id);
create index notifications_activity_idx on public.notifications (activity_id) where activity_id is not null;
create index notifications_task_idx on public.notifications (task_id) where task_id is not null;
create index notifications_actor_idx on public.notifications (actor_id) where actor_id is not null;

-- Readable while its record is, and while its note or task is live. Invoker: the activity and task are
-- read through their own row-level security, as the reader.
create or replace function private.notification_visible(ws uuid, obj text, rec uuid, act uuid, tsk uuid)
returns boolean language sql stable set search_path = '' as $$
  select (rec is null or private.can_see_record(ws, obj, rec))
    and (act is null or exists (select 1 from public.activities a where a.id = act and a.deleted_at is null))
    and (tsk is null or exists (select 1 from public.tasks t where t.id = tsk and t.deleted_at is null));
$$;
revoke all on function private.notification_visible(uuid, text, uuid, uuid, uuid) from public, anon;
grant execute on function private.notification_visible(uuid, text, uuid, uuid, uuid) to authenticated, service_role;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;

create policy notifications_own_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id));
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and private.notification_visible(workspace_id, object, record_id, activity_id, task_id))
  with check (user_id = (select auth.uid()));

-- ───────────────────────────── 3. preferences ─────────────────────────────
create table public.notification_preferences (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  mentions boolean not null default true,
  assignments boolean not null default true,
  follows boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon, authenticated;
grant select, delete on public.notification_preferences to authenticated;
grant insert (workspace_id, mentions, assignments, follows) on public.notification_preferences to authenticated;
grant update (mentions, assignments, follows, updated_at) on public.notification_preferences to authenticated;
grant all on public.notification_preferences to service_role;

create policy notification_preferences_own on public.notification_preferences for all to authenticated
  using (user_id = (select auth.uid()) and private.is_workspace_member(workspace_id))
  with check (user_id = (select auth.uid()) and private.is_workspace_member(workspace_id));

create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function private.set_updated_at();

-- ───────────────────────────── 1. making a notice ─────────────────────────────
-- One notice, unless it would tell someone about their own change, no one is behind the change, the
-- recipient isn't in the firm, or they've turned that kind off. Only a trigger makes one: called any other
-- way, it does nothing (`private` isn't served by the API, and members may run every function in it).
create or replace function private.notify(
  ws uuid, recipient uuid, notice_kind text, obj text, rec uuid, act uuid, tsk uuid, notice_detail text, actor uuid
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 0 or recipient is null or actor is null or recipient = actor then
    return;
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = recipient) then
    return;
  end if;
  if exists (
    select 1 from public.notification_preferences p
    where p.workspace_id = ws and p.user_id = recipient
      and not case
        when notice_kind = 'mention' then p.mentions
        when notice_kind in ('assigned', 'team', 'task') then p.assignments
        else p.follows
      end
  ) then
    return;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, activity_id, task_id, detail, actor_id)
  values (ws, recipient, notice_kind, obj, rec, act, tsk, notice_detail, actor);
end;
$$;
revoke all on function private.notify(uuid, uuid, text, text, uuid, uuid, uuid, text, uuid) from public, anon;
grant execute on function private.notify(uuid, uuid, text, text, uuid, uuid, uuid, text, uuid) to authenticated, service_role;

-- Notes, calls and meetings: whoever is newly mentioned, then the record's followers. A follower who is
-- mentioned hears it once, as a mention. A follower of both the matter and its client hears about the matter.
create or replace function private.notify_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  obj text := case when new.matter_id is not null then 'matter' when new.client_id is not null then 'client' else 'person' end;
  rec uuid := coalesce(new.matter_id, new.client_id, new.person_id);
  mentioned uuid[];
  who uuid;
  f record;
begin
  if actor is null or new.deleted_at is not null then
    return null;
  end if;
  if tg_op = 'INSERT' then
    mentioned := new.mentions;
  else
    mentioned := array(select unnest(new.mentions) except select unnest(old.mentions));
  end if;
  for who in select distinct m from unnest(mentioned) m loop
    perform private.notify(new.workspace_id, who, 'mention', obj, rec, new.id, null, null, actor);
  end loop;

  if tg_op = 'INSERT' then
    for f in
      select distinct on (fl.user_id) fl.user_id, fl.object, fl.record_id
      from public.follows fl
      where fl.workspace_id = new.workspace_id
        and ((fl.object = 'matter' and fl.record_id = new.matter_id)
          or (fl.object = 'client' and fl.record_id = new.client_id)
          or (fl.object = 'person' and fl.record_id = new.person_id))
        and not (fl.user_id = any (new.mentions))
      order by fl.user_id, case fl.object when 'matter' then 0 when 'client' then 1 else 2 end
    loop
      perform private.notify(new.workspace_id, f.user_id, 'activity', f.object, f.record_id, new.id, null, null, actor);
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_activity() from public, anon, authenticated;

create trigger activities_notify
  after insert or update of mentions on public.activities
  for each row execute function private.notify_activity();

-- A client's responsible attorney.
create or replace function private.notify_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is null and (tg_op = 'INSERT' or new.responsible_id is distinct from old.responsible_id) then
    perform private.notify(new.workspace_id, new.responsible_id, 'assigned', 'client', new.id, null, null, null, auth.uid());
  end if;
  return null;
end;
$$;
revoke all on function private.notify_client() from public, anon, authenticated;

create trigger clients_notify
  after insert or update of responsible_id on public.clients
  for each row execute function private.notify_client();

-- A matter's lead, and its followers when it moves to another stage (named as the board shows it then).
create or replace function private.notify_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  stage_name text;
  f record;
begin
  if new.deleted_at is not null then
    return null;
  end if;
  if tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id then
    perform private.notify(new.workspace_id, new.lead_id, 'assigned', 'matter', new.id, null, null, null, actor);
  end if;
  if tg_op = 'UPDATE' and actor is not null
    and (new.status, new.intake_stage_id, new.work_stage_id) is distinct from (old.status, old.intake_stage_id, old.work_stage_id) then
    select s.name into stage_name from public.pipeline_stages s where s.id = coalesce(new.work_stage_id, new.intake_stage_id);
    if stage_name is not null then
      for f in select fl.user_id from public.follows fl where fl.object = 'matter' and fl.record_id = new.id loop
        perform private.notify(new.workspace_id, f.user_id, 'stage', 'matter', new.id, null, null, stage_name, actor);
      end loop;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_matter() from public, anon, authenticated;

create trigger matters_notify
  after insert or update of lead_id, status, intake_stage_id, work_stage_id on public.matters
  for each row execute function private.notify_matter();

-- A place on a matter's team. Its creator, added as lead when it's made, added themselves.
create or replace function private.notify_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(new.workspace_id, new.user_id, 'team', 'matter', new.matter_id, null, null, null, auth.uid());
  return null;
end;
$$;
revoke all on function private.notify_team() from public, anon, authenticated;

create trigger matter_team_notify
  after insert on public.matter_team
  for each row execute function private.notify_team();

-- A task given to someone else, opened from its matter, else its client, else its person.
create or replace function private.notify_task()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is null and new.completed_at is null
    and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform private.notify(
      new.workspace_id, new.assignee_id, 'task',
      case when new.matter_id is not null then 'matter' when new.client_id is not null then 'client' when new.person_id is not null then 'person' end,
      coalesce(new.matter_id, new.client_id, new.person_id), null, new.id, null, auth.uid());
  end if;
  return null;
end;
$$;
revoke all on function private.notify_task() from public, anon, authenticated;

create trigger tasks_notify
  after insert or update of assignee_id on public.tasks
  for each row execute function private.notify_task();
