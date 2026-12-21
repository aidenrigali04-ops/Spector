-- M2 Calendar, slice 7a: a calculated deadline is never shown as confirmed until an attorney verifies it (PLAN.md §0;
-- master reference R18). Synthetic data only.
--
-- 1. A deadline is critical when it's counted from a trigger (always) or when someone ticks Critical. It names its
--    jurisdiction and where its trigger came from. Whoever last changed what it rests on (or created it) is its
--    preparer, stamped by the database.
-- 2. What a deadline rests on, its inputs, is the trigger's name, date and source, the jurisdiction, the rule, the
--    count and the day it's due. Their jsonb form and its md5 are what a confirmation is bound to.
-- 3. A confirmation is an attorney entering the date independently, with its basis. It's kept in deadline_reviews,
--    which only confirm_deadline writes and nothing changes. Matching dates confirm; different ones record a
--    disagreement and tell the responsible and backup attorneys and the matter's lead.
-- 4. Changed inputs undo a confirmation by themselves: a review counts only for the inputs it saw.

-- ───────────────────────────── 1. the deadline's new fields ─────────────────────────────
alter table public.events
  add column critical boolean not null default false,
  add column jurisdiction text check (jurisdiction is null or length(btrim(jurisdiction)) between 1 and 200),
  add column trigger_source text check (trigger_source is null or length(btrim(trigger_source)) between 1 and 300),
  add column prepared_by uuid references auth.users (id) on delete set null,
  add constraint events_review_fields check (
    kind = 'deadline' or (not critical and jurisdiction is null and trigger_source is null and prepared_by is null)
  ),
  add constraint events_trigger_source check (trigger_source is null or trigger_event is not null);
create index events_prepared_by_idx on public.events (prepared_by) where prepared_by is not null;

-- What a deadline rests on. Invoker: the day it's due is read through deadline_due, which reads the firm's clock.
create or replace function private.deadline_inputs(e public.events)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'triggerEvent', e.trigger_event,
    'triggerDate', e.trigger_date,
    'triggerSource', e.trigger_source,
    'jurisdiction', e.jurisdiction,
    'rule', e.rule,
    'countDays', e.count_days,
    'due', private.deadline_due(e)
  );
$$;
revoke all on function private.deadline_inputs(public.events) from public, anon;
grant execute on function private.deadline_inputs(public.events) to authenticated, service_role;

-- Deadlines written before this: a counted one is critical, and its organizer prepared it.
update public.events set prepared_by = organizer_id, critical = (count_days is not null) where kind = 'deadline';

-- Before each write, after check_deadline: another kind loses these fields; a counted deadline is critical; the
-- preparer is stamped when what it rests on changes (or it turns critical), and never taken from the request.
create or replace function private.stamp_deadline_preparer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if new.kind <> 'deadline' then
    new.critical := false;
    new.jurisdiction := null;
    new.trigger_source := null;
    new.prepared_by := null;
    return new;
  end if;
  new.jurisdiction := nullif(btrim(new.jurisdiction), '');
  new.trigger_source := nullif(btrim(new.trigger_source), '');
  if new.count_days is not null then
    new.critical := true;
  end if;
  if tg_op = 'INSERT' then
    -- A write with no one behind it, the seed, may name the preparer.
    new.prepared_by := coalesce(me, new.prepared_by, new.organizer_id);
  elsif old.kind <> 'deadline' or (new.critical and not old.critical)
     or private.deadline_inputs(new) is distinct from private.deadline_inputs(old) then
    new.prepared_by := coalesce(me, old.prepared_by, new.organizer_id);
  else
    new.prepared_by := old.prepared_by;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_deadline_preparer() from public, anon, authenticated;
-- Named to run after events_deadline_check, which drops a count a move no longer keeps. Only a deadline, or a row
-- that carries a deadline's fields, needs it: a firm's thousands of meetings don't run it.
create trigger events_deadline_preparer_insert before insert on public.events
  for each row when (new.kind = 'deadline' or new.critical or new.jurisdiction is not null or new.trigger_source is not null or new.prepared_by is not null)
  execute function private.stamp_deadline_preparer();
create trigger events_deadline_preparer_update before update on public.events
  for each row when (old.kind = 'deadline' or new.kind = 'deadline' or new.critical or new.jurisdiction is not null or new.trigger_source is not null or new.prepared_by is not null)
  execute function private.stamp_deadline_preparer();

-- ───────────────────────────── 2. reviews ─────────────────────────────
create table public.deadline_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  event_id uuid not null,
  inputs jsonb not null,
  inputs_hash text not null check (inputs_hash ~ '^[0-9a-f]{32}$'),
  proposed_date date not null,
  independent_date date not null,
  basis text not null check (length(btrim(basis)) between 1 and 1000),
  prepared_by uuid references auth.users (id) on delete set null,
  reviewer_id uuid references auth.users (id) on delete set null,
  -- The clock, not the transaction's start, so two reviews in one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  foreign key (event_id, workspace_id) references public.events (id, workspace_id) on delete cascade
);
create index deadline_reviews_event_idx on public.deadline_reviews (event_id, workspace_id, created_at desc);
create index deadline_reviews_workspace_idx on public.deadline_reviews (workspace_id);
create index deadline_reviews_prepared_by_idx on public.deadline_reviews (prepared_by) where prepared_by is not null;
create index deadline_reviews_reviewer_idx on public.deadline_reviews (reviewer_id) where reviewer_id is not null;

alter table public.deadline_reviews enable row level security;
revoke all on public.deadline_reviews from anon, authenticated;
grant select on public.deadline_reviews to authenticated;
grant all on public.deadline_reviews to service_role;

-- Read while its deadline is: the subquery reads events through their own row-level security, as the reader.
create policy deadline_reviews_select on public.deadline_reviews for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id));

-- Kept as written: a review is never changed, and goes only with its deadline.
create or replace function private.keep_deadline_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'A deadline''s review is kept as it was written.' using errcode = 'insufficient_privilege';
end;
$$;
revoke all on function private.keep_deadline_review() from public, anon, authenticated;
create trigger deadline_reviews_kept before update on public.deadline_reviews
  for each row execute function private.keep_deadline_review();

-- How many members may confirm a deadline this preparer prepared: owners, admins and attorneys, other than them.
create or replace function private.deadline_confirmers(ws uuid, preparer uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.workspace_members m
  where m.workspace_id = ws and m.role in ('owner', 'admin', 'attorney') and m.user_id is distinct from preparer;
$$;
revoke all on function private.deadline_confirmers(uuid, uuid) from public, anon;
grant execute on function private.deadline_confirmers(uuid, uuid) to authenticated, service_role;

-- A critical deadline's review, for the screen; null for anything else. Invoker: reviews are read as the reader.
--   state       pending (nothing for what it rests on now), confirmed, or disagree (the newest review differs)
--   hash        what confirm_deadline must be given back
--   inputs      what it rests on now
--   confirmed   the newest matching review, on any inputs: a changed deadline shows what was confirmed before
--   disagreed   the newest review, when it differs
--   confirmers  how many members may confirm it
create or replace function public.deadline_review(e public.events)
returns jsonb language sql stable set search_path = '' as $$
  with cur as (
    select i as inputs, md5(i::text) as hash from (select private.deadline_inputs(e) as i) x
  ),
  latest as (
    select r.* from public.deadline_reviews r, cur
    where r.event_id = e.id and r.inputs_hash = cur.hash
    order by r.created_at desc, r.id desc limit 1
  ),
  confirmed as (
    select r.* from public.deadline_reviews r
    where r.event_id = e.id and r.independent_date = r.proposed_date
    order by r.created_at desc, r.id desc limit 1
  )
  select case when e.kind = 'deadline' and e.critical then jsonb_build_object(
    'state', case when l.id is null then 'pending' when l.independent_date = l.proposed_date then 'confirmed' else 'disagree' end,
    'hash', c.hash,
    'inputs', c.inputs,
    'preparedBy', e.prepared_by,
    'confirmed', (select jsonb_build_object('date', x.independent_date, 'by', x.reviewer_id, 'at', x.created_at, 'basis', x.basis, 'inputs', x.inputs) from confirmed x),
    'disagreed', case when l.independent_date <> l.proposed_date then
      jsonb_build_object('date', l.independent_date, 'by', l.reviewer_id, 'at', l.created_at, 'basis', l.basis) end,
    'confirmers', private.deadline_confirmers(e.workspace_id, e.prepared_by)
  ) end
  from cur c left join latest l on true;
$$;
revoke all on function public.deadline_review(public.events) from public, anon;
grant execute on function public.deadline_review(public.events) to authenticated, service_role;

-- ───────────────────────────── 3. confirming ─────────────────────────────
-- The disagreement notice. Each check that lists notice kinds gains it, whatever other kinds it holds by now.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass
      and conname in ('notifications_kind_check', 'notifications_event_pair', 'notifications_record_needed')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname,
      replace(c.def, 'ARRAY[', 'ARRAY[''deadline_review''::text, '));
  end loop;
end $$;

-- An attorney who isn't its preparer enters the date of a critical deadline they can read, with its basis, against
-- the inputs their screen showed (`seen_hash`). Returns confirmed or disagree. A disagreement tells the responsible
-- and backup attorneys and the matter's lead, other than the reviewer. Both are audited.
create or replace function public.confirm_deadline(target uuid, seen_hash text, independent date, basis text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  e public.events;
  my_role text;
  inputs jsonb;
  due date;
  said text := nullif(btrim(basis), '');
  verdict text;
begin
  select * into e from public.events where id = target and deleted_at is null for update;
  if me is null or not found
     or not private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id) then
    raise exception 'That deadline isn''t there.' using errcode = 'no_data_found';
  end if;
  if e.kind <> 'deadline' or not e.critical then
    raise exception 'Only a critical deadline is confirmed.' using errcode = 'check_violation';
  end if;
  select m.role::text into my_role from public.workspace_members m where m.workspace_id = e.workspace_id and m.user_id = me;
  if my_role is null or my_role not in ('owner', 'admin', 'attorney') then
    raise exception 'Only an attorney confirms a deadline.' using errcode = 'insufficient_privilege';
  end if;
  if e.prepared_by = me then
    raise exception 'Whoever prepared a deadline doesn''t confirm it: another attorney checks it.' using errcode = 'insufficient_privilege';
  end if;
  inputs := private.deadline_inputs(e);
  if seen_hash is distinct from md5(inputs::text) then
    raise exception 'The deadline changed since it was opened. Look at it again.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  if independent is null then
    raise exception 'Enter the date you counted.' using errcode = 'check_violation';
  end if;
  if said is null or length(said) > 1000 then
    raise exception 'Say what the date rests on, in up to 1,000 characters.' using errcode = 'check_violation';
  end if;

  due := (inputs ->> 'due')::date;
  insert into public.deadline_reviews (workspace_id, event_id, inputs, inputs_hash, proposed_date, independent_date, basis, prepared_by, reviewer_id)
  values (e.workspace_id, e.id, inputs, md5(inputs::text), due, independent, said, e.prepared_by, me);
  verdict := case when independent = due then 'confirmed' else 'disagree' end;

  insert into public.audit_events (workspace_id, actor_id, action, client_id, matter_id, summary, target_type, target_id, detail)
  values (
    e.workspace_id, me, case when verdict = 'confirmed' then 'event.deadline_confirmed' else 'event.deadline_disputed' end,
    e.client_id, e.matter_id,
    left(case when verdict = 'confirmed' then format('Confirmed %s for %s', due, e.title)
              else format('Counted %s for %s, not %s', independent, e.title, due) end, 500),
    'event', e.id::text, jsonb_build_object('title', e.title, 'due', due, 'independent', independent)
  );

  if verdict = 'disagree' then
    insert into public.notifications (workspace_id, user_id, kind, object, record_id, event_id, actor_id)
    select e.workspace_id, u.user_id, 'deadline_review',
      case when e.matter_id is not null then 'matter' when e.client_id is not null then 'client' end,
      coalesce(e.matter_id, e.client_id), e.id, me
    from (
      select e.responsible_id as user_id
      union select e.backup_id
      union select m.lead_id from public.matters m where m.id = e.matter_id
    ) u
    where u.user_id is not null and u.user_id <> me
      and exists (select 1 from public.workspace_members w where w.workspace_id = e.workspace_id and w.user_id = u.user_id);
  end if;
  return verdict;
end;
$$;
revoke all on function public.confirm_deadline(uuid, text, date, text) from public, anon;
grant execute on function public.confirm_deadline(uuid, text, date, text) to authenticated, service_role;
