-- O: Firm operations, slice 2. Temporary coverage: a colleague covers someone's named matters until a date.
--
-- 1. A cover names the matters, who covers (the substitute), whose matters they are (the principal), who granted it,
--    what the substitute may do beyond reading (work tasks, log activity), when it starts and expires, and what
--    happens to moved tasks when it ends. The principal grants a cover of their own matters; a firm owner or admin
--    may grant one for anyone. A walled matter can't be covered: a wall is kept by its team (add them to it instead).
-- 2. private.can_read_matter is still the one read rule. It now also lets a substitute read a covered team matter
--    while the cover is live, so its window holds on every read built on it: records, tasks, activity, search,
--    stored chat summaries, the calendar. A colleague's private event still shows only as busy (busy_blocks): a
--    cover reads the matter, never someone's private calendar. The moment a cover expires or is ended, reads stop:
--    the rule compares the time, so nothing has to run first.
-- 3. A substitute writes tasks and activity on a matter they read only through a cover only when the cover allows it.
-- 4. Moving one of the principal's tasks to the substitute is asked for, and a supervisor (the firm's owner or an
--    admin, or the matter's lead; never the substitute or whoever asked) approves it against the task's revision as
--    they saw it. The original assignee and the task's revision before and after the move are kept.
-- 5. When a cover ends (it expires, or someone ends it early), each moved task is settled once: completed work stays
--    as it is, with its completion and who completed it; an untouched task goes back to its original assignee (or
--    stays, if the cover said so); a task anyone changed by hand while it was covered is flagged for the supervisor
--    and never overwritten. Settling runs every five minutes where pg_cron is, and when a member opens the covers.
-- 6. Every step is on the audit log, with who, when and which revision.

-- ───────────────────────────── 1. a task's revision ─────────────────────────────
-- Counts every change to a task, so a decision can name the version it was made on.
alter table public.tasks add column revision integer not null default 1 check (revision > 0);

create or replace function private.bump_task_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - array['revision', 'updated_at']) is distinct from (to_jsonb(old) - array['revision', 'updated_at']) then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end;
$$;
revoke all on function private.bump_task_revision() from public, anon, authenticated;
-- "zz": after the other before-update triggers, so it sees what they set.
create trigger tasks_zz_revision before update on public.tasks
  for each row execute function private.bump_task_revision();

-- ───────────────────────────── 2. covers ─────────────────────────────
create table public.covers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  principal_id uuid not null,
  substitute_id uuid not null,
  granted_by uuid not null references auth.users (id),
  -- Beyond reading the matters: 'tasks' (work and complete tasks), 'activity' (log calls, notes and emails).
  actions text[] not null default '{tasks}' check (actions <@ array['tasks', 'activity']::text[]),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- What happens to moved tasks nobody touched: they go back to whoever had them, or stay with the substitute.
  on_end text not null default 'return' check (on_end in ('return', 'keep')),
  note text check (note is null or length(note) between 1 and 500),
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  -- When its end was settled (private.finish_cover).
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (principal_id <> substitute_id),
  check (expires_at > starts_at),
  check (expires_at <= starts_at + interval '180 days'),
  check ((ended_at is null) = (ended_by is null)),
  -- People, not memberships: a removal leaves the record of a cover. Access ends with the membership anyway, as
  -- the read rule joins it; grant_cover checks both are at the firm.
  foreign key (principal_id) references auth.users (id),
  foreign key (substitute_id) references auth.users (id)
);
create index covers_workspace_idx on public.covers (workspace_id, expires_at desc);
create index covers_substitute_idx on public.covers (substitute_id);
create index covers_principal_idx on public.covers (principal_id);
create index covers_granted_by_idx on public.covers (granted_by);
create index covers_ended_by_idx on public.covers (ended_by);
create index covers_unsettled_idx on public.covers (expires_at) where settled_at is null;

create table public.cover_matters (
  cover_id uuid not null,
  matter_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  primary key (cover_id, matter_id),
  foreign key (cover_id, workspace_id) references public.covers (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index cover_matters_matter_idx on public.cover_matters (matter_id, workspace_id);
create index cover_matters_cover_idx on public.cover_matters (cover_id, workspace_id);
create index cover_matters_workspace_idx on public.cover_matters (workspace_id);

create table public.cover_task_moves (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  cover_id uuid not null,
  task_id uuid not null,
  matter_id uuid not null,
  original_assignee uuid not null references auth.users (id),
  requested_by uuid not null references auth.users (id),
  requested_at timestamptz not null default now(),
  -- The task's revision when the move was asked for: what the supervisor decides on.
  request_revision integer not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'lapsed')),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) between 1 and 500),
  -- The task's revision right after it moved: unchanged at the end means nobody touched it.
  moved_revision integer,
  outcome text check (outcome in ('returned', 'kept_completed', 'kept', 'flagged')),
  outcome_at timestamptz,
  outcome_revision integer,
  flag_reason text check (flag_reason is null or length(flag_reason) between 1 and 200),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  check ((status in ('pending', 'lapsed')) = (decided_at is null)),
  check ((status = 'approved') = (moved_revision is not null)),
  check (outcome is null or status = 'approved'),
  check ((outcome is null) = (outcome_at is null)),
  check ((outcome = 'flagged') = (flag_reason is not null)),
  check (reviewed_at is null or outcome = 'flagged'),
  foreign key (cover_id, workspace_id) references public.covers (id, workspace_id) on delete cascade,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete cascade,
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
-- One open move for a task at a time.
create unique index cover_task_moves_open_idx on public.cover_task_moves (task_id)
  where status = 'pending' or (status = 'approved' and outcome is null);
create index cover_task_moves_cover_idx on public.cover_task_moves (cover_id, workspace_id);
create index cover_task_moves_workspace_idx on public.cover_task_moves (workspace_id);
create index cover_task_moves_task_idx on public.cover_task_moves (task_id, workspace_id);
create index cover_task_moves_matter_idx on public.cover_task_moves (matter_id, workspace_id);
create index cover_task_moves_original_idx on public.cover_task_moves (original_assignee);
create index cover_task_moves_requested_by_idx on public.cover_task_moves (requested_by);
create index cover_task_moves_decided_by_idx on public.cover_task_moves (decided_by);
create index cover_task_moves_reviewed_by_idx on public.cover_task_moves (reviewed_by);

-- ───────────────────────────── 3. the read rule ─────────────────────────────
-- What can_read_matter said before covers: the matter is open, or the caller is on its team, or it isn't walled
-- and they own or administer the firm. Granting, supervising and the write limits go by this.
create or replace function private.reads_matter_without_cover(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
      )
  );
$$;
revoke all on function private.reads_matter_without_cover(uuid) from public, anon;
grant execute on function private.reads_matter_without_cover(uuid) to authenticated, service_role;

-- The cover `who` holds on matter `m` now, if any: started, not expired, not ended.
create or replace function private.live_cover(m uuid, who uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select c.id
  from public.cover_matters cm
  join public.covers c on c.id = cm.cover_id
  where cm.matter_id = m and c.substitute_id = who and c.ended_at is null
    and c.starts_at <= now() and now() < c.expires_at
  order by c.expires_at desc
  limit 1;
$$;
revoke all on function private.live_cover(uuid, uuid) from public, anon;
grant execute on function private.live_cover(uuid, uuid) to authenticated, service_role;

-- The one read rule, plus a live cover of a team matter. Walled matters stay with their team.
create or replace function private.can_read_matter(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
        or (x.access = 'team' and private.live_cover(x.id, wm.user_id) is not null)
      )
  );
$$;

-- A supervisor of a matter: reads it without a cover, and owns or administers the firm or leads the matter.
create or replace function private.supervises_matter(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.reads_matter_without_cover(m) and exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        wm.role in ('owner', 'admin')
        or x.lead_id = wm.user_id
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id and t.role = 'lead')
      )
  );
$$;
revoke all on function private.supervises_matter(uuid) from public, anon;
grant execute on function private.supervises_matter(uuid) to authenticated, service_role;

-- ───────────────────────────── 4. what a substitute may write ─────────────────────────────
-- A task or activity on a matter the caller reads only through a cover needs the cover to allow it. Only the
-- statement the caller ran is checked (a trigger's own writes follow from it). Only a live cover that leaves the
-- action out refuses: the cover functions' own moves are made by a supervisor, or after the cover ended.
create or replace function private.check_cover_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  action text := case tg_table_name when 'tasks' then 'tasks' else 'activity' end;
  m uuid;
begin
  if me is null or pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  foreach m in array array_remove(array[
    case when tg_op <> 'DELETE' then new.matter_id end,
    case when tg_op <> 'INSERT' then old.matter_id end
  ], null) loop
    if not private.reads_matter_without_cover(m) and exists (
      select 1 from public.covers c where c.id = private.live_cover(m, me) and not (action = any (c.actions))
    ) then
      raise exception '%', case action
        when 'tasks' then 'Your cover of this matter doesn''t include working its tasks.'
        else 'Your cover of this matter doesn''t include logging activity.' end
        using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;
revoke all on function private.check_cover_write() from public, anon, authenticated;
create trigger tasks_check_cover_write before insert or update or delete on public.tasks
  for each row execute function private.check_cover_write();
create trigger activities_check_cover_write before insert or update or delete on public.activities
  for each row execute function private.check_cover_write();

-- ───────────────────────────── 5. who sees a cover ─────────────────────────────
-- Its principal, substitute and grantor, the firm's owners and admins, and a supervisor of one of its matters.
-- Its matters and moves are read only where the reader reads the matter, so a cover never names a matter, or
-- counts one, past a wall.
create or replace function private.can_see_cover(cid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.covers c
    join public.workspace_members wm on wm.workspace_id = c.workspace_id and wm.user_id = (select auth.uid())
    where c.id = cid
      and (
        wm.user_id in (c.principal_id, c.substitute_id, c.granted_by)
        or wm.role in ('owner', 'admin')
        or exists (select 1 from public.cover_matters cm where cm.cover_id = c.id and private.supervises_matter(cm.matter_id))
      )
  );
$$;
revoke all on function private.can_see_cover(uuid) from public, anon;
grant execute on function private.can_see_cover(uuid) to authenticated, service_role;

alter table public.covers enable row level security;
alter table public.cover_matters enable row level security;
alter table public.cover_task_moves enable row level security;
revoke all on public.covers, public.cover_matters, public.cover_task_moves from anon, authenticated;
grant select on public.covers, public.cover_matters, public.cover_task_moves to authenticated;
-- Read here; written only by the functions below.
create policy covers_select on public.covers for select to authenticated
  using ((select private.can_see_cover(id)));
create policy cover_matters_select on public.cover_matters for select to authenticated
  using ((select private.can_see_cover(cover_id)) and (select private.can_read_matter(matter_id)));
create policy cover_task_moves_select on public.cover_task_moves for select to authenticated
  using ((select private.can_see_cover(cover_id)) and (select private.can_read_matter(matter_id)));

-- ───────────────────────────── 6. the trail ─────────────────────────────
-- Security invoker, and refused to members: only the cover functions below (security definer) write it. Members
-- may execute every function (20261207500000), so the refusal is inside.
create or replace function private.cover_audit(c public.covers, act text, m uuid, said text, extra jsonb, actor uuid default null)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the cover functions write a cover''s trail.' using errcode = '42501';
  end if;
  insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, summary, target_type, target_id, detail)
  values (c.workspace_id, coalesce(actor, (select auth.uid()), c.granted_by), act, m, c.substitute_id, left(said, 500), 'cover', c.id::text,
          jsonb_build_object('principal_id', c.principal_id, 'substitute_id', c.substitute_id) || coalesce(extra, '{}'::jsonb));
end;
$$;
revoke all on function private.cover_audit(public.covers, text, uuid, text, jsonb, uuid) from public, anon;
grant execute on function private.cover_audit(public.covers, text, uuid, text, jsonb, uuid) to authenticated, service_role;

-- ───────────────────────────── 7. granting ─────────────────────────────
create or replace function public.grant_cover(
  p_principal uuid,
  p_substitute uuid,
  p_matters uuid[],
  p_expires_at timestamptz,
  p_actions text[] default '{tasks}',
  p_starts_at timestamptz default null,
  p_on_end text default 'return',
  p_note text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ws uuid;
  my_role public.member_role;
  wanted uuid[] := array(select distinct x from unnest(coalesce(p_matters, '{}')) x where x is not null);
  starts timestamptz := coalesce(p_starts_at, now());
  c public.covers;
  mt record;
begin
  if me is null then
    raise exception 'Sign in to grant a cover.' using errcode = '42501';
  end if;
  if cardinality(wanted) = 0 or cardinality(wanted) > 50 then
    raise exception 'Choose between 1 and 50 matters to cover.' using errcode = '22023';
  end if;
  select x.workspace_id into ws from public.matters x where x.id = wanted[1];
  select wm.role into my_role from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = me;
  if ws is null or my_role is null then
    raise exception 'That matter wasn''t found.' using errcode = 'P0002';
  end if;
  if me <> p_principal and my_role not in ('owner', 'admin') then
    raise exception 'Only the person whose matters they are, or the firm''s owner or an admin, can grant a cover.' using errcode = '42501';
  end if;
  if p_principal = p_substitute then
    raise exception 'Someone can''t cover their own matters.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = p_principal)
     or not exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = p_substitute) then
    raise exception 'Both people must be at the firm.' using errcode = '22023';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at <= starts then
    raise exception 'A cover must end after it starts, and in the future.' using errcode = '22023';
  end if;
  if p_expires_at > starts + interval '180 days' then
    raise exception 'A cover can last at most 180 days.' using errcode = '22023';
  end if;
  if coalesce(p_on_end, '') not in ('return', 'keep') or not (coalesce(p_actions, '{}') <@ array['tasks', 'activity']::text[]) then
    raise exception 'That isn''t a choice a cover offers.' using errcode = '22023';
  end if;

  for mt in select x.id, x.workspace_id, x.access, x.lead_id, x.deleted_at, x.name from public.matters x where x.id = any (wanted) loop
    -- Only a matter the caller reads without a cover is named; anything else reads as not found.
    if mt.workspace_id <> ws or mt.deleted_at is not null or not private.reads_matter_without_cover(mt.id) then
      raise exception 'That matter wasn''t found.' using errcode = 'P0002';
    end if;
    if mt.access = 'walled' then
      raise exception '"%" is walled. Add them to its team instead of covering it.', mt.name using errcode = '42501';
    end if;
    if mt.lead_id is distinct from p_principal
       and not exists (select 1 from public.matter_team t where t.matter_id = mt.id and t.user_id = p_principal) then
      raise exception '"%" isn''t one of their matters.', mt.name using errcode = '22023';
    end if;
  end loop;
  if (select count(*) from public.matters x where x.id = any (wanted)) <> cardinality(wanted) then
    raise exception 'That matter wasn''t found.' using errcode = 'P0002';
  end if;

  insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, actions, starts_at, expires_at, on_end, note)
  values (ws, p_principal, p_substitute, me, array(select distinct a from unnest(coalesce(p_actions, '{}')) a order by a),
          starts, p_expires_at, p_on_end, nullif(btrim(coalesce(p_note, '')), ''))
  returning * into c;
  insert into public.cover_matters (cover_id, matter_id, workspace_id) select c.id, x, ws from unnest(wanted) x;
  perform private.cover_audit(c, 'cover.granted', x, 'Granted a cover until ' || to_char(c.expires_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'),
                              jsonb_build_object('expires_at', c.expires_at, 'starts_at', c.starts_at, 'actions', to_jsonb(c.actions), 'on_end', c.on_end))
  from unnest(wanted) x;
  return c.id;
end;
$$;
revoke all on function public.grant_cover(uuid, uuid, uuid[], timestamptz, text[], timestamptz, text, text) from public, anon;
grant execute on function public.grant_cover(uuid, uuid, uuid[], timestamptz, text[], timestamptz, text, text) to authenticated, service_role;

-- ───────────────────────────── 8. moving a task ─────────────────────────────
create or replace function public.request_cover_move(p_cover uuid, p_task uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.covers;
  t public.tasks;
  id_ uuid;
begin
  select * into c from public.covers where id = p_cover;
  if c.id is null or not private.can_see_cover(c.id) then
    raise exception 'That cover wasn''t found.' using errcode = 'P0002';
  end if;
  if c.ended_at is not null or now() >= c.expires_at or now() < c.starts_at then
    raise exception 'Tasks move only while the cover is running.' using errcode = '22023';
  end if;
  if not ('tasks' = any (c.actions)) then
    raise exception 'This cover doesn''t include working tasks.' using errcode = '22023';
  end if;
  select * into t from public.tasks where id = p_task and workspace_id = c.workspace_id for update;
  if t.id is null or t.matter_id is null or not private.can_read_matter(t.matter_id)
     or not exists (select 1 from public.cover_matters cm where cm.cover_id = c.id and cm.matter_id = t.matter_id) then
    raise exception 'That task isn''t on a covered matter.' using errcode = 'P0002';
  end if;
  if me not in (c.principal_id, c.substitute_id, c.granted_by) and not private.supervises_matter(t.matter_id) then
    raise exception 'Only someone on the cover or a supervisor can ask to move a task.' using errcode = '42501';
  end if;
  if t.assignee_id <> c.principal_id or t.completed_at is not null or t.deleted_at is not null then
    raise exception 'Only an open task of theirs can move.' using errcode = '22023';
  end if;
  if exists (select 1 from public.cover_task_moves mv where mv.task_id = t.id
             and (mv.status = 'pending' or (mv.status = 'approved' and mv.outcome is null))) then
    raise exception 'That task has already been asked for.' using errcode = '23505';
  end if;
  insert into public.cover_task_moves (workspace_id, cover_id, task_id, matter_id, original_assignee, requested_by, request_revision)
  values (c.workspace_id, c.id, t.id, t.matter_id, t.assignee_id, me, t.revision)
  returning id into id_;
  perform private.cover_audit(c, 'cover.move_requested', t.matter_id, 'Asked to move a task to the cover',
                              jsonb_build_object('task_id', t.id, 'revision', t.revision));
  return id_;
end;
$$;
revoke all on function public.request_cover_move(uuid, uuid) from public, anon;
grant execute on function public.request_cover_move(uuid, uuid) to authenticated, service_role;

-- A supervisor's decision, on the revision they saw. Approved, the task moves to the substitute now.
create or replace function public.decide_cover_move(p_move uuid, p_approve boolean, p_revision integer, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mv public.cover_task_moves;
  c public.covers;
  t public.tasks;
  note_ text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into mv from public.cover_task_moves where id = p_move for update;
  if mv.id is null or not private.can_see_cover(mv.cover_id) or not private.can_read_matter(mv.matter_id) then
    raise exception 'That request wasn''t found.' using errcode = 'P0002';
  end if;
  select * into c from public.covers where id = mv.cover_id;
  if not private.supervises_matter(mv.matter_id) then
    raise exception 'Only a supervisor of the matter (its lead, the firm''s owner or an admin) can decide.' using errcode = '42501';
  end if;
  if me in (c.substitute_id, mv.requested_by) then
    raise exception 'A move is decided by a supervisor other than whoever asked for it or covers.' using errcode = '42501';
  end if;
  if mv.status <> 'pending' then
    raise exception 'That request has already been decided.' using errcode = '22023';
  end if;
  if p_revision is distinct from mv.request_revision then
    raise exception 'That request isn''t the one you saw. Open it again.' using errcode = '40001';
  end if;
  if not p_approve then
    update public.cover_task_moves set status = 'declined', decided_by = me, decided_at = now(), decision_note = note_ where id = mv.id;
    perform private.cover_audit(c, 'cover.move_declined', mv.matter_id, 'Declined moving a task to the cover',
                                jsonb_build_object('task_id', mv.task_id, 'revision', mv.request_revision));
    return jsonb_build_object('status', 'declined');
  end if;
  if c.ended_at is not null or now() >= c.expires_at then
    raise exception 'The cover has ended.' using errcode = '22023';
  end if;
  select * into t from public.tasks where id = mv.task_id for update;
  if t.revision <> mv.request_revision or t.assignee_id <> mv.original_assignee or t.completed_at is not null or t.deleted_at is not null then
    raise exception 'The task changed after the move was asked for. Ask again.' using errcode = '40001';
  end if;
  update public.tasks set assignee_id = c.substitute_id where id = t.id returning * into t;
  update public.cover_task_moves
  set status = 'approved', decided_by = me, decided_at = now(), decision_note = note_, moved_revision = t.revision
  where id = mv.id;
  perform private.cover_audit(c, 'cover.task_moved', mv.matter_id, 'Moved a task to the cover',
                              jsonb_build_object('task_id', t.id, 'from', mv.original_assignee, 'revision_before', mv.request_revision,
                                                 'revision_after', t.revision));
  return jsonb_build_object('status', 'approved', 'revision', t.revision);
end;
$$;
revoke all on function public.decide_cover_move(uuid, boolean, integer, text) from public, anon;
grant execute on function public.decide_cover_move(uuid, boolean, integer, text) to authenticated, service_role;

-- ───────────────────────────── 9. ending and settling ─────────────────────────────
-- Settles a cover that has ended, once: each moved task is kept, returned or flagged; requests still waiting lapse.
-- Security invoker, and refused to members: reached through end_cover and the settle functions.
create or replace function private.finish_cover(cid uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  c public.covers;
  mv public.cover_task_moves;
  t public.tasks;
  outcome_ text;
  reason text;
  n integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Covers are settled through end_cover or settle_covers.' using errcode = '42501';
  end if;
  select * into c from public.covers where id = cid for update skip locked;
  if c.id is null or c.settled_at is not null or (c.ended_at is null and now() < c.expires_at) then
    return 0;
  end if;
  for mv in select * from public.cover_task_moves where cover_id = c.id and status = 'approved' and outcome is null order by requested_at, id loop
    select * into t from public.tasks where id = mv.task_id for update;
    reason := null;
    if t.completed_at is not null and t.deleted_at is null then
      outcome_ := 'kept_completed';
    elsif t.deleted_at is not null then
      outcome_ := 'flagged'; reason := 'Deleted while covered';
    elsif t.assignee_id <> c.substitute_id then
      outcome_ := 'flagged'; reason := 'Reassigned by hand while covered';
    elsif t.revision <> mv.moved_revision then
      outcome_ := 'flagged'; reason := 'Changed while covered';
    elsif c.on_end = 'keep' then
      outcome_ := 'kept';
    elsif not exists (select 1 from public.workspace_members wm where wm.workspace_id = c.workspace_id and wm.user_id = mv.original_assignee) then
      outcome_ := 'flagged'; reason := 'Its original assignee has left the firm';
    else
      update public.tasks set assignee_id = mv.original_assignee where id = t.id returning * into t;
      outcome_ := 'returned';
    end if;
    update public.cover_task_moves
    set outcome = outcome_, outcome_at = now(), outcome_revision = t.revision, flag_reason = reason
    where id = mv.id;
    perform private.cover_audit(c, 'cover.task_' || outcome_, mv.matter_id,
                                case outcome_
                                  when 'returned' then 'Returned a task as the cover ended'
                                  when 'kept_completed' then 'Kept a task completed during the cover'
                                  when 'kept' then 'Kept a task with the cover as it ended'
                                  else 'Flagged a task for the supervisor: ' || reason end,
                                jsonb_build_object('task_id', t.id, 'revision', t.revision, 'automatic', true));
    n := n + 1;
  end loop;
  update public.cover_task_moves set status = 'lapsed' where cover_id = c.id and status = 'pending';
  update public.covers set settled_at = now() where id = c.id;
  return n;
end;
$$;
revoke all on function private.finish_cover(uuid) from public, anon;
grant execute on function private.finish_cover(uuid) to authenticated, service_role;

-- Ends a cover now. Its grantor, principal, or the firm's owner or an admin.
create or replace function public.end_cover(p_cover uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  c public.covers;
  m uuid;
begin
  select * into c from public.covers where id = p_cover for update;
  if c.id is null or not private.can_see_cover(c.id) then
    raise exception 'That cover wasn''t found.' using errcode = 'P0002';
  end if;
  if me not in (c.granted_by, c.principal_id)
     and not exists (select 1 from public.workspace_members wm where wm.workspace_id = c.workspace_id and wm.user_id = me and wm.role in ('owner', 'admin')) then
    raise exception 'Only whoever granted the cover, the person it covers for, or the firm''s owner or an admin can end it.' using errcode = '42501';
  end if;
  if c.ended_at is not null or now() >= c.expires_at then
    raise exception 'That cover has already ended.' using errcode = '22023';
  end if;
  update public.covers set ended_at = now(), ended_by = me where id = c.id returning * into c;
  for m in select cm.matter_id from public.cover_matters cm where cm.cover_id = c.id loop
    perform private.cover_audit(c, 'cover.ended', m, 'Ended the cover early', '{}'::jsonb);
  end loop;
  return private.finish_cover(c.id);
end;
$$;
revoke all on function public.end_cover(uuid) from public, anon;
grant execute on function public.end_cover(uuid) to authenticated, service_role;

-- Settles a firm's ended covers. Any member may run it: it does only what the covers already decided.
create or replace function public.settle_covers(ws uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  cid uuid;
  n integer := 0;
begin
  if not private.is_workspace_member(ws) then
    raise exception 'That firm wasn''t found.' using errcode = 'P0002';
  end if;
  for cid in select c.id from public.covers c
             where c.workspace_id = ws and c.settled_at is null and (c.ended_at is not null or c.expires_at <= now())
             order by c.expires_at limit 200 loop
    n := n + private.finish_cover(cid);
  end loop;
  return n;
end;
$$;
revoke all on function public.settle_covers(uuid) from public, anon;
grant execute on function public.settle_covers(uuid) to authenticated, service_role;

create or replace function public.settle_all_covers()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  cid uuid;
  n integer := 0;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'Only the server settles every firm''s covers.' using errcode = 'insufficient_privilege';
  end if;
  for cid in select c.id from public.covers c
             where c.settled_at is null and (c.ended_at is not null or c.expires_at <= now())
             order by c.expires_at limit 500 loop
    n := n + private.finish_cover(cid);
  end loop;
  return n;
end;
$$;
revoke all on function public.settle_all_covers() from public, anon;
grant execute on function public.settle_all_covers() to authenticated, service_role;

-- A supervisor has looked at a flagged task. The task itself is left as it is.
create or replace function public.review_cover_flag(p_move uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  mv public.cover_task_moves;
  c public.covers;
begin
  select * into mv from public.cover_task_moves where id = p_move for update;
  if mv.id is null or not private.can_see_cover(mv.cover_id) or not private.can_read_matter(mv.matter_id) then
    raise exception 'That task wasn''t found.' using errcode = 'P0002';
  end if;
  if not private.supervises_matter(mv.matter_id) then
    raise exception 'Only a supervisor of the matter can clear a flag.' using errcode = '42501';
  end if;
  if mv.outcome is distinct from 'flagged' or mv.reviewed_at is not null then
    raise exception 'That task isn''t waiting for review.' using errcode = '22023';
  end if;
  update public.cover_task_moves set reviewed_by = (select auth.uid()), reviewed_at = now() where id = mv.id;
  select * into c from public.covers where id = mv.cover_id;
  perform private.cover_audit(c, 'cover.flag_reviewed', mv.matter_id, 'Reviewed a flagged task',
                              jsonb_build_object('task_id', mv.task_id, 'revision', mv.outcome_revision));
end;
$$;
revoke all on function public.review_cover_flag(uuid) from public, anon;
grant execute on function public.review_cover_flag(uuid) to authenticated, service_role;

-- Every five minutes, where pg_cron is there, so tasks go back soon after a cover ends even if nobody looks.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $cron$select cron.schedule('spector-covers-settle', '*/5 * * * *', 'select public.settle_all_covers()')$cron$;
  end if;
end $$;
