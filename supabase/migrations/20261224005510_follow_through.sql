-- M1 Slice 8: status and follow-through (docs/phases/m1-clients-and-matters.md, Task 50).
--
-- Completing a task, getting the result and telling the client are three separate things:
--   * client_updates: what the firm told a client, with a delivery status. Only a delivered update (or a
--     connected call) is client contact; a draft, a held or sent update and a failed one never are.
--   * waiting_items and waiting_item_parts: what the firm is waiting for, from whom, with what proof, owned
--     and backed up, reviewed by a date. Parts are received, then accepted or sent back by an attorney.
--   * client_promises: what the firm promised a client and by when, apart from tasks.
--   * activities.marked: a note about an offer, a medical detail or strategy stays on its matter.
--   * matter_follow_through: the matter's status pane, read through the matter's walls.
-- Entry is by hand only. Every table has RLS, tested in packages/db/test/follow-through.test.ts.

-- ───────────────────────────── who reviews ─────────────────────────────
-- Accepting what came back and approving a held update: the firm's owner, admins and attorneys.
create or replace function private.can_review_in_firm(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = (select auth.uid()) and wm.role in ('owner', 'admin', 'attorney')
  );
$$;
revoke all on function private.can_review_in_firm(uuid) from public, anon;
grant execute on function private.can_review_in_firm(uuid) to authenticated, service_role;

-- A row on a matter names the matter's client, whatever the client id it was given.
create or replace function private.client_from_matter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matter_id is not null then
    select m.client_id into new.client_id from public.matters m
    where m.id = new.matter_id and m.workspace_id = new.workspace_id;
  end if;
  return new;
end;
$$;

-- ───────────────────────────── marked notes ─────────────────────────────
alter table public.activities
  add column marked text check (marked is null or marked in ('offer', 'medical', 'strategy')),
  add constraint activities_marked_on_matter check (marked is null or matter_id is not null);

-- A marked note never moves to another matter or the whole client, and its mark stays: unmarking and then
-- moving it would carry it across. One marked by mistake is deleted and written again.
create or replace function private.keep_marked_on_matter()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.marked is not null and new.marked is null then
    raise exception 'A marked note keeps its mark.' using errcode = '23514';
  end if;
  if (old.marked is not null or new.marked is not null) and new.matter_id is distinct from old.matter_id then
    raise exception 'A marked note stays on its matter.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger activities_keep_marked_on_matter
  before update of marked, matter_id on public.activities
  for each row execute function private.keep_marked_on_matter();


-- ───────────────────────────── client updates ─────────────────────────────
create table public.client_updates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid,
  channel text not null check (channel in ('email', 'letter', 'portal', 'text', 'other')),
  body text not null check (length(body) between 1 and 5000),
  status text not null default 'draft' check (status in ('draft', 'held', 'sent', 'delivered', 'failed')),
  sent_at timestamptz,
  delivered_at timestamptz,
  failed_reason text check (failed_reason is null or length(failed_reason) between 1 and 500),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((status = 'delivered') = (delivered_at is not null)),
  check ((status = 'failed') = (failed_reason is not null)),
  check ((status in ('sent', 'delivered', 'failed')) = (sent_at is not null)),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id)
);

create trigger client_updates_client_from_matter
  before insert or update of client_id, matter_id on public.client_updates
  for each row execute function private.client_from_matter();

-- The moves an update may make. A new one is a draft, held for review, or already sent. Then:
-- draft <-> held; draft -> sent; held -> sent only with an attorney's approval; sent -> delivered or failed;
-- failed -> sent (sent again). Delivered is final. Once sent, its words, channel and record are fixed.
create or replace function private.check_update_move()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'held', 'sent') then
      raise exception 'An update starts as a draft, held for review, or sent.' using errcode = '23514';
    end if;
    new.approved_by := null;
    new.approved_at := null;
    new.delivered_at := null;
    new.failed_reason := null;
    new.sent_at := case when new.status = 'sent' then least(coalesce(new.sent_at, now()), now()) end;
    return new;
  end if;

  if old.status not in ('draft', 'held')
     and (new.body is distinct from old.body or new.channel is distinct from old.channel
          or new.matter_id is distinct from old.matter_id or new.client_id is distinct from old.client_id) then
    raise exception 'A sent update can''t be changed.' using errcode = '23514';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status in ('held', 'sent'))
      or (old.status = 'held' and new.status in ('draft', 'sent'))
      or (old.status = 'sent' and new.status in ('delivered', 'failed'))
      or (old.status = 'failed' and new.status = 'sent')
    ) then
      raise exception 'An update can''t go from % to %.', old.status, new.status using errcode = '23514';
    end if;
    if old.status = 'held' and new.status = 'sent' then
      if not private.can_review_in_firm(old.workspace_id) then
        raise exception 'Only an attorney can approve a held update.' using errcode = '42501';
      end if;
      new.approved_by := me;
      new.approved_at := now();
    elsif new.status <> 'sent' then
      new.approved_by := old.approved_by;
      new.approved_at := old.approved_at;
    end if;
    if new.status = 'sent' then
      new.sent_at := now();
      new.failed_reason := null;
      new.delivered_at := null;
    elsif new.status = 'delivered' then
      -- A delivery confirmed later may be dated when it happened, never before it was sent or in the future.
      new.delivered_at := least(greatest(coalesce(new.delivered_at, now()), old.sent_at), now());
      new.sent_at := old.sent_at;
    elsif new.status = 'failed' then
      new.sent_at := old.sent_at;
      new.delivered_at := null;
    else
      new.sent_at := null;
    end if;
  else
    -- No status change: the dates and approval stay as the moves set them.
    new.sent_at := old.sent_at;
    new.delivered_at := old.delivered_at;
    new.failed_reason := old.failed_reason;
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger client_updates_check_move
  before insert or update on public.client_updates
  for each row execute function private.check_update_move();

-- ───────────────────────────── waiting items ─────────────────────────────
create table public.waiting_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  task_id uuid,
  expected_result text not null check (length(expected_result) between 1 and 300),
  counterparty text not null check (length(counterparty) between 1 and 200),
  proof_required text check (proof_required is null or length(proof_required) between 1 and 500),
  owner_id uuid not null default auth.uid(),
  backup_id uuid,
  review_on date not null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (backup_id is null or backup_id <> owner_id),
  check ((cancelled_at is null) = (cancelled_by is null)),
  unique (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id),
  -- People, as tasks name theirs (20261210000000): the account, and a trigger that they are at the firm. A removal
  -- never cascades into the firm's records.
  constraint waiting_items_owner_account foreign key (owner_id) references auth.users (id),
  constraint waiting_items_backup_account foreign key (backup_id) references auth.users (id) on delete set null
);

-- The task an item follows is on the same matter. Finishing that task never closes the item.
create or replace function private.check_waiting_item()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.task_id is not null and not exists (
    select 1 from public.tasks t where t.id = new.task_id and t.matter_id = new.matter_id
  ) then
    raise exception 'The task isn''t on this matter.' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.matter_id is distinct from old.matter_id then
    raise exception 'A waiting item stays on its matter.' using errcode = '23514';
  end if;
  if new.cancelled_at is not null and (tg_op = 'INSERT' or old.cancelled_at is null) then
    new.cancelled_at := now();
    new.cancelled_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger waiting_items_check
  before insert or update on public.waiting_items
  for each row execute function private.check_waiting_item();

create table public.waiting_item_parts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  item_id uuid not null,
  label text not null check (length(label) between 1 and 200),
  position integer not null default 0,
  received_at timestamptz,
  received_by uuid references auth.users (id),
  received_note text check (received_note is null or length(received_note) <= 1000),
  review text not null default 'pending' check (review in ('pending', 'accepted', 'returned')),
  reviewed_by uuid references auth.users (id),
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 1000),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((received_at is null) = (received_by is null)),
  check (review <> 'accepted' or received_at is not null),
  check ((review = 'pending') = (reviewed_at is null)),
  foreign key (item_id, workspace_id) references public.waiting_items (id, workspace_id) on delete cascade
);

-- A part is received (by whoever logs it), then accepted or sent back by an attorney. Sending it back clears
-- the receipt, so it's outstanding again with the reason. Receiving it again puts it back to review.
create or replace function private.check_part_move()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    new.review := 'pending';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_note := null;
    if new.received_at is not null then
      new.received_at := least(new.received_at, now());
      new.received_by := me;
    else
      new.received_by := null;
      new.received_note := null;
    end if;
    return new;
  end if;
  if new.item_id is distinct from old.item_id then
    raise exception 'A part stays on its item.' using errcode = '23514';
  end if;
  if new.review is distinct from old.review and new.review in ('accepted', 'returned') then
    if not private.can_review_in_firm(old.workspace_id) then
      raise exception 'Only an attorney can accept or send back a part.' using errcode = '42501';
    end if;
    if new.review = 'accepted' and old.received_at is null then
      raise exception 'A part is received before it''s accepted.' using errcode = '23514';
    end if;
    new.reviewed_by := me;
    new.reviewed_at := now();
    if new.review = 'returned' then
      new.received_at := null;
      new.received_by := null;
    else
      new.received_at := old.received_at;
      new.received_by := old.received_by;
      new.received_note := old.received_note;
    end if;
  elsif new.received_at is not null and old.received_at is null then
    -- Received (again): back to review.
    new.received_at := least(new.received_at, now());
    new.received_by := me;
    new.review := 'pending';
    new.reviewed_by := null;
    new.reviewed_at := null;
  elsif new.review is distinct from old.review then
    raise exception 'A part goes back to review only by being received again.' using errcode = '23514';
  else
    new.received_at := old.received_at;
    new.received_by := old.received_by;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    if old.received_at is not null and new.received_note is distinct from old.received_note and old.review = 'accepted' then
      raise exception 'An accepted part can''t be changed.' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger waiting_item_parts_check_move
  before insert or update on public.waiting_item_parts
  for each row execute function private.check_part_move();

-- An item's state from its parts: satisfied when every part is accepted, partly when some are.
create view public.waiting_item_status with (security_invoker = true) as
select
  w.*,
  m.client_id,
  coalesce(p.total, 0) as parts_total,
  coalesce(p.accepted, 0) as parts_accepted,
  coalesce(p.to_review, 0) as parts_to_review,
  case
    when w.cancelled_at is not null then 'cancelled'
    when coalesce(p.total, 0) > 0 and p.accepted = p.total then 'satisfied'
    when coalesce(p.accepted, 0) > 0 then 'partly'
    else 'open'
  end as state
from public.waiting_items w
join public.matters m on m.id = w.matter_id
left join lateral (
  select count(*)::int as total,
         count(*) filter (where x.review = 'accepted')::int as accepted,
         count(*) filter (where x.received_at is not null and x.review = 'pending')::int as to_review
  from public.waiting_item_parts x where x.item_id = w.id
) p on true
where w.deleted_at is null;
grant select on public.waiting_item_status to authenticated, service_role;

-- ───────────────────────────── promises ─────────────────────────────
create table public.client_promises (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  matter_id uuid,
  words text not null check (length(words) between 1 and 500),
  audience_id uuid,
  due_on date not null,
  owner_id uuid not null default auth.uid(),
  source text check (source is null or length(source) between 1 and 200),
  status text not null default 'open' check (status in ('open', 'kept', 'missed')),
  kept_update_id uuid,
  resolved_by uuid references auth.users (id),
  resolved_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((status = 'open') = (resolved_at is null)),
  check (kept_update_id is null or status = 'kept'),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  foreign key (audience_id, workspace_id) references public.people (id, workspace_id),
  foreign key (kept_update_id, workspace_id) references public.client_updates (id, workspace_id),
  constraint client_promises_owner_account foreign key (owner_id) references auth.users (id)
);

create trigger client_promises_client_from_matter
  before insert or update of client_id, matter_id on public.client_promises
  for each row execute function private.client_from_matter();

-- Kept or missed by hand. The update that kept it was delivered, to the same client.
create or replace function private.check_promise()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kept_update_id is not null and not exists (
    select 1 from public.client_updates u
    where u.id = new.kept_update_id and u.client_id = new.client_id and u.status = 'delivered' and u.deleted_at is null
  ) then
    raise exception 'A promise is kept by a delivered update to the same client.' using errcode = '23514';
  end if;
  if new.audience_id is not null and not exists (
    select 1 from public.people p where p.id = new.audience_id and p.client_id = new.client_id
  ) then
    raise exception 'The person isn''t at this client.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'A promise starts open.' using errcode = '23514';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'open' then
      new.resolved_by := null;
      new.resolved_at := null;
    else
      new.resolved_by := (select auth.uid());
      new.resolved_at := now();
    end if;
  else
    new.resolved_by := old.resolved_by;
    new.resolved_at := old.resolved_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger client_promises_check
  before insert or update on public.client_promises
  for each row execute function private.check_promise();

-- ───────────────────────────── indexes ─────────────────────────────
-- One for every foreign key (rls.test.ts checks it), which also serves the pane and the lists.
create index client_updates_workspace on public.client_updates (workspace_id);
create index client_updates_client on public.client_updates (client_id, workspace_id);
create index client_updates_matter on public.client_updates (matter_id, workspace_id);
create index client_updates_approved_by on public.client_updates (approved_by);
create index client_updates_created_by on public.client_updates (created_by);
-- The firm-wide list reads in review-date order, and promises by when they're due.
create index waiting_items_firm_review on public.waiting_items (workspace_id, review_on);
create index waiting_items_owner on public.waiting_items (owner_id);
create index waiting_items_backup on public.waiting_items (backup_id);
-- "zz_" so they run after every other BEFORE trigger, as 20261210000000's do.
create trigger zz_waiting_items_owner before insert or update of owner_id, workspace_id on public.waiting_items
  for each row execute function private.require_firm_member('owner_id', 'waiting_items_owner_account');
create trigger zz_waiting_items_backup before insert or update of backup_id, workspace_id on public.waiting_items
  for each row execute function private.require_firm_member('backup_id', 'waiting_items_backup_account');
create index waiting_items_matter on public.waiting_items (matter_id, workspace_id);
create index waiting_items_task on public.waiting_items (task_id, workspace_id);
create index waiting_items_cancelled_by on public.waiting_items (cancelled_by);
create index waiting_items_created_by on public.waiting_items (created_by);
create index waiting_item_parts_workspace on public.waiting_item_parts (workspace_id);
create index waiting_item_parts_item on public.waiting_item_parts (item_id, workspace_id);
create index waiting_item_parts_received_by on public.waiting_item_parts (received_by);
create index waiting_item_parts_reviewed_by on public.waiting_item_parts (reviewed_by);
create index waiting_item_parts_created_by on public.waiting_item_parts (created_by);
create index client_promises_firm_due on public.client_promises (workspace_id, due_on);
create index client_promises_owner on public.client_promises (owner_id);
create trigger zz_client_promises_owner before insert or update of owner_id, workspace_id on public.client_promises
  for each row execute function private.require_firm_member('owner_id', 'client_promises_owner_account');
create index client_promises_client on public.client_promises (client_id, workspace_id);
create index client_promises_matter on public.client_promises (matter_id, workspace_id);
create index client_promises_audience on public.client_promises (audience_id, workspace_id);
create index client_promises_kept_update on public.client_promises (kept_update_id, workspace_id);
create index client_promises_resolved_by on public.client_promises (resolved_by);
create index client_promises_created_by on public.client_promises (created_by);

-- ───────────────────────────── row-level security ─────────────────────────────
create or replace function private.can_read_waiting_item(item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.waiting_items w
    where w.id = item and private.is_workspace_member(w.workspace_id) and private.can_read_matter(w.matter_id)
  );
$$;
revoke all on function private.can_read_waiting_item(uuid) from public, anon;
grant execute on function private.can_read_waiting_item(uuid) to authenticated, service_role;

alter table public.client_updates enable row level security;
alter table public.waiting_items enable row level security;
alter table public.waiting_item_parts enable row level security;
alter table public.client_promises enable row level security;
revoke all on public.client_updates, public.waiting_items, public.waiting_item_parts, public.client_promises from anon;

create policy client_updates_linked_all on public.client_updates for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)));
create policy waiting_items_linked_all on public.waiting_items for all to authenticated
  using ((select private.can_see_linked(workspace_id, null, matter_id)))
  with check ((select private.can_see_linked(workspace_id, null, matter_id)));
create policy waiting_item_parts_item_all on public.waiting_item_parts for all to authenticated
  using ((select private.can_read_waiting_item(item_id)))
  with check ((select private.can_read_waiting_item(item_id)) and private.is_workspace_member(workspace_id));
create policy client_promises_linked_all on public.client_promises for all to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)) and (audience_id is null or private.can_read_person(audience_id)))
  with check ((select private.can_see_linked(workspace_id, client_id, matter_id)) and (audience_id is null or private.can_read_person(audience_id)));

-- Nobody writes a row in someone else's name.
create policy client_updates_insert_as_self on public.client_updates as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy waiting_items_insert_as_self on public.waiting_items as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy waiting_item_parts_insert_as_self on public.waiting_item_parts as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy client_promises_insert_as_self on public.client_promises as restrictive for insert to authenticated
  with check (created_by = (select auth.uid()));

-- ───────────────────────────── the status pane ─────────────────────────────
-- One row per matter the reader can see. Every answer is worked out from rows the reader can open, so each
-- count equals the rows its link shows. Last contact is a connected call or a delivered update, on the matter
-- or the whole client: never a draft, a held, sent or failed update, a voicemail or a meeting.
create view public.matter_follow_through with (security_invoker = true) as
select
  m.id as matter_id,
  m.workspace_id,
  m.client_id,
  change.at as last_change_at,
  change.kind as last_change_kind,
  change.ref as last_change_ref,
  change.label as last_change_label,
  change.by_id as last_change_by,
  coalesce(waiting.open_items, 0) as waiting_open,
  coalesce(waiting.partly_items, 0) as waiting_partly,
  coalesce(waiting.parts_to_review, 0) as review_parts,
  coalesce(held.n, 0) as review_updates,
  next_task.id as next_task_id,
  next_task.title as next_task_title,
  next_task.due_at as next_task_due_at,
  next_task.assignee_id as next_task_assignee,
  contact.at as last_contact_at,
  contact.kind as last_contact_kind,
  contact.ref as last_contact_ref
from public.matters m
left join lateral (
  select x.at, x.kind, x.ref, x.label, x.by_id from (
    select a.occurred_at as at, a.kind::text as kind, a.id as ref, coalesce(a.title, left(a.body, 120)) as label, a.created_by as by_id
    from public.activities a where a.matter_id = m.id and a.deleted_at is null
    union all
    select t.completed_at, 'task', t.id, t.title, t.completed_by
    from public.tasks t where t.matter_id = m.id and t.deleted_at is null and t.completed_at is not null
    union all
    select pc.changed_at, 'stage', m.id, 'Moved to ' || coalesce(s.name, 'a stage since removed'), pc.changed_by
    from public.property_changes pc
    left join public.pipeline_stages s on s.id::text = pc.new_value #>> '{}'
    where pc.object = 'matter' and pc.record_id = m.id and pc.property in ('intake_stage_id', 'work_stage_id')
      and jsonb_typeof(pc.new_value) = 'string'
    union all
    select u.delivered_at, 'update', u.id, left(u.body, 120), u.created_by
    from public.client_updates u where u.matter_id = m.id and u.deleted_at is null and u.status = 'delivered'
    union all
    select p.received_at, 'part', w.id, p.label, p.received_by
    from public.waiting_item_parts p join public.waiting_items w on w.id = p.item_id
    where w.matter_id = m.id and w.deleted_at is null and p.received_at is not null
  ) x order by x.at desc limit 1
) change on true
left join lateral (
  select count(*) filter (where s.state in ('open', 'partly'))::int as open_items,
         count(*) filter (where s.state = 'partly')::int as partly_items,
         coalesce(sum(s.parts_to_review) filter (where s.state in ('open', 'partly')), 0)::int as parts_to_review
  from public.waiting_item_status s where s.matter_id = m.id
) waiting on true
left join lateral (
  select count(*)::int as n from public.client_updates u
  where u.matter_id = m.id and u.deleted_at is null and u.status = 'held'
) held on true
left join lateral (
  select t.id, t.title, t.due_at, t.assignee_id from public.tasks t
  where t.matter_id = m.id and t.deleted_at is null and t.completed_at is null
  order by t.due_at asc nulls last, t.created_at asc limit 1
) next_task on true
left join lateral (
  select y.at, y.kind, y.ref from (
    select a.occurred_at as at, 'call' as kind, a.id as ref from public.activities a
    where a.kind = 'call' and a.outcome = 'connected' and a.deleted_at is null
      and (a.matter_id = m.id or (a.client_id = m.client_id and a.matter_id is null))
    union all
    select u.delivered_at, 'update', u.id from public.client_updates u
    where u.status = 'delivered' and u.deleted_at is null
      and (u.matter_id = m.id or (u.client_id = m.client_id and u.matter_id is null))
    union all
    -- Advice or a message to the client, approved and handed off, that whoever handed it off says arrived
    -- (20261224003710). A filing goes to a court, not the client.
    select h.outcome_at, 'release', r.id from public.release_requests r
    join public.release_handoffs h on h.release_id = r.id and h.workspace_id = r.workspace_id
    where r.matter_id = m.id and r.kind in ('advice', 'client_message') and h.outcome = 'confirmed'
  ) y order by y.at desc limit 1
) contact on true
where m.deleted_at is null;
grant select on public.matter_follow_through to authenticated, service_role;

-- ───────────────────────────── the timeline ─────────────────────────────
-- Main's newest public.timeline (20261224002500_agreements_in_clients), with marked notes kept to their matter.
create or replace function public.timeline(
  target_object text,
  target_id uuid,
  kinds text[] default null,
  by_member uuid default null,
  before_at timestamptz default null,
  before_key text default null,
  size integer default 50,
  pinned_only boolean default false
)
returns table (
  key text,
  kind text,
  id uuid,
  at timestamptz,
  by_id uuid,
  by_name text,
  title text,
  body text,
  matter_id uuid,
  matter_number text,
  person_id uuid,
  data jsonb,
  pinned boolean
)
language sql stable security invoker set search_path = '' as $$
  with items as (
    select a.kind::text as kind, a.id::text as ref, a.id, a.occurred_at as at, a.created_by as by_id, a.title, a.body,
           a.matter_id, a.person_id,
           case a.kind
             when 'call' then jsonb_build_object('direction', a.direction, 'outcome', a.outcome, 'duration_minutes', a.duration_minutes)
             when 'meeting' then jsonb_build_object('duration_minutes', a.duration_minutes)
             else '{}'::jsonb
           end || jsonb_build_object('mentions', to_jsonb(coalesce(a.mentions, '{}')))
             || case when a.marked is null then '{}'::jsonb else jsonb_build_object('marked', a.marked) end as data
    from public.activities a
    where a.deleted_at is null
      -- A note marked offer, medical or strategy shows on its own matter only (Slice 8).
      and (a.marked is null or target_object = 'matter')
      and ((target_object = 'client' and a.client_id = target_id)
        or (target_object = 'person' and a.person_id = target_id)
        or (target_object = 'matter' and a.matter_id = target_id))
    union all
    select 'task', t.id::text, t.id, t.completed_at, t.completed_by, t.title, coalesce(t.notes, ''), t.matter_id, t.person_id, '{}'::jsonb
    from public.tasks t
    where t.deleted_at is null and t.completed_at is not null
      and ((target_object = 'client' and t.client_id = target_id)
        or (target_object = 'person' and t.person_id = target_id)
        or (target_object = 'matter' and t.matter_id = target_id))
    union all
    -- An email thread, by the latest message in it. Its colleague is the mailbox's owner.
    select 'email', m.id::text, m.id, m.last_message_at, b.owner_id, m.subject, coalesce(last.body_text, ''), m.matter_id, null::uuid,
           jsonb_build_object(
             'messages', counted.n,
             'last_from', coalesce(nullif(last.from_name, ''), last.from_address, ''),
             'last_inbound', coalesce(last.direction::text = 'inbound', false)
           )
    from public.mail_threads m
    join public.mailboxes b on b.id = m.mailbox_id
    cross join lateral (select count(*)::int as n from public.mail_messages x where x.thread_id = m.id) counted
    left join lateral (
      select x.direction, x.from_name, x.from_address, x.body_text
      from public.mail_messages x where x.thread_id = m.id
      order by x.sent_at desc limit 1
    ) last on true
    where (target_object = 'client' and m.client_id = target_id)
       or (target_object = 'matter' and m.matter_id = target_id)
    union all
    -- A move between stages. A matter placed in its first work stage as it opens hasn't moved there:
    -- its move to Open says so. Its id is the matter's, for opening it.
    select 'stage', lpad(pc.id::text, 19, '0'), sm.id, pc.changed_at, pc.changed_by,
           'Moved to ' || coalesce(ts.name, 'a stage since removed'), '', sm.id, null::uuid,
           jsonb_build_object('from', fs.name, 'to', ts.name, 'pipeline', tp.name,
             'matter_number', sm.number, 'matter_name', sm.name)
    from public.property_changes pc
    join public.matters sm on sm.id = pc.record_id
    left join public.pipeline_stages ts on ts.id::text = pc.new_value #>> '{}'
    left join public.pipelines tp on tp.id = ts.pipeline_id
    left join public.pipeline_stages fs on fs.id::text = pc.old_value #>> '{}'
    where pc.object = 'matter'
      and jsonb_typeof(pc.new_value) = 'string'
      and (pc.property = 'intake_stage_id' or (pc.property = 'work_stage_id' and jsonb_typeof(pc.old_value) = 'string'))
      and sm.deleted_at is null
      and ((target_object = 'matter' and sm.id = target_id) or (target_object = 'client' and sm.client_id = target_id))
    union all
    -- A merge, on both records.
    select 'merge', r.id::text,
           case when r.kept_id = target_id then r.merged_id else r.kept_id end,
           r.merged_at, r.merged_by,
           case when r.kept_id = target_id then 'Merged ' || r.merged_name || ' into this record'
                else 'Merged into ' || coalesce(kept.name, 'another record') end,
           '', null::uuid, null::uuid,
           jsonb_build_object(
             'role', case when r.kept_id = target_id then 'kept' else 'merged' end,
             'other_id', case when r.kept_id = target_id then r.merged_id else r.kept_id end,
             'other_name', case when r.kept_id = target_id then r.merged_name else kept.name end,
             'moved', r.moved,
             'took', to_jsonb(r.took))
    from public.record_merges r
    left join lateral (
      select c.name from public.clients c where r.object = 'client' and c.id = r.kept_id
      union all
      select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email)
      from public.people p where r.object = 'person' and p.id = r.kept_id
    ) kept on true
    where r.object = target_object and (r.kept_id = target_id or r.merged_id = target_id)
    union all
    -- An agreement, once everyone has signed it: on its client, its matter, and the people at the client who
    -- signed it, at the moment it completed. Its colleague is whoever sent it; who signed, its value and the
    -- signed copy's fingerprint come with it. Read as the member, so a walled matter's agreement stays walled.
    select 'agreement', ag.id::text, ag.id, ag.completed_at, ag.sent_by, ag.title, '', ag.matter_id,
           (select r.person_id from public.agreement_recipients r
            where r.agreement_id = ag.id and r.person_id is not null and r.role in ('signer', 'approver')
            order by r.signing_order, r.created_at limit 1),
           jsonb_build_object(
             'signers', coalesce((select jsonb_agg(r.name order by r.completed_at, r.signing_order)
                                  from public.agreement_recipients r
                                  where r.agreement_id = ag.id and r.status in ('signed', 'approved')), '[]'::jsonb),
             'value_cents', ag.value_cents,
             'currency', ag.currency,
             'hash', ag.content_hash)
    from public.agreements ag
    -- Found through the record's own index (client, matter, or the person's place on it), not by scanning
    -- every completed agreement. A person shows it only if they were asked to sign or approve it: a copy
    -- sent to them isn't something they did.
    where ag.id in (
            select x.id from public.agreements x where target_object = 'client' and x.client_id = target_id
            union all
            select x.id from public.agreements x where target_object = 'matter' and x.matter_id = target_id
            union all
            select r.agreement_id from public.agreement_recipients r
            where target_object = 'person' and r.person_id = target_id and r.role in ('signer', 'approver'))
      and ag.status = 'completed' and ag.completed_at is not null and ag.deleted_at is null
    union all
    -- A meeting from Meetings (M7), once it has started and unless it was canceled: on its client and its matter,
    -- at its start. Its colleague is whoever runs it. Read as the member, so a walled matter's meeting, or one
    -- whose calendar event they can't open, stays out (meeting_sessions' own policy).
    select 'session', ms.id::text, ms.id, ms.starts_at, ms.organizer_id, ms.title, '', ms.matter_id, null::uuid,
           jsonb_build_object('ends_at', ms.ends_at, 'state', ms.state)
    from public.meeting_sessions ms
    where ms.state <> 'canceled' and ms.starts_at <= now()
      and ((target_object = 'client' and ms.client_id = target_id) or (target_object = 'matter' and ms.matter_id = target_id))
  ),
  keyed as (
    select i.kind || ':' || i.ref as key, i.* from items i
  ),
  pin as (
    select rp.activity_id from public.record_pins rp where rp.object = target_object and rp.record_id = target_id
  )
  select k.key, k.kind, k.id, k.at, k.by_id,
         case when k.by_id is null then null else coalesce(nullif(p.display_name, ''), p.email, 'Former member') end,
         k.title, k.body, k.matter_id, mt.number, k.person_id, k.data,
         k.kind = 'note' and k.id in (select pin.activity_id from pin)
  from keyed k
  left join public.profiles p on p.id = k.by_id
  left join public.matters mt on mt.id = k.matter_id
  where (kinds is null or k.kind = any (kinds))
    and (by_member is null or k.by_id = by_member)
    and (before_at is null or (k.at, k.key) < (before_at, before_key))
    and (not pinned_only or (k.kind = 'note' and k.id in (select pin.activity_id from pin)))
  order by k.at desc, k.key desc
  limit least(greatest(coalesce(size, 50), 1), 200)
$$;

