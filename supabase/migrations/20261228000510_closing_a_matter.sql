-- M1 / O: firm operations, slice 5. Closing a matter.
--
--   matter_closings          one closing of a matter: its version, who closed it and when, what each check read at
--                            that moment, and who reopened it and why. Reopened, the next closing is a new version.
--   matter_closing_owners    who sees to a check, when it isn't the matter's lead.
--   matter_closing_answers   what a person said about a check, never edited: done or not needed (a check only a
--                            person can answer), an exception with its reason, or the last answers taken back.
--
-- 1. An open matter closes through its checklist. Most checks are read from the product that holds them each time
--    they're asked for (private.closing_items): open tasks, dates and meetings to come, deadlines not done and court
--    orders nobody has approved yet, agreements nobody has signed, open discovery requests and offers, what the matter
--    still waits for, updates the client hasn't had, packages on their way out, live cover, a legal hold, and work or
--    invoices not settled.
-- 2. What Spector can't read is never taken as clear. Whether the firm holds money for the client is asked of a
--    person, since no product keeps it yet; and something the asker may not open (a colleague's private event)
--    counts, and is said to be there, without saying what it is.
-- 3. An exception covers what was open when it was made, as it read then: a new task, a new title, a moved date, new
--    terms or a changed amount isn't covered, and the check is open again.
-- 4. public.close_matter reads every check again while it holds the matter and what the checks are read from, so
--    nothing can be added in between. Two presses close it once.
-- 5. Closing moves the matter to Closed. It deletes no file, cancels no date and moves no money, and the client
--    and its other matters stay as they are. public.reopen_matter takes a reason.
-- 6. A member's own write can't take an open matter to Closed, or a closed one back to Open, any other way, nor
--    change the day it opened, which is how Spector knows it ever did. A matter still in intake is declined by its
--    stage, as before. An admin who removes a stage can't send a matter that was open before to Closed with it: they're
--    told how many there are. One they can't open isn't counted, and goes to the first stage.

-- Every table this changes, at once and before anything else. One after another, they'd deadlock with somebody at
-- work: a change to a matter, say, writes a notice. It waits a tenth of a second for each, then lets go of them all and
-- tries again, for half a minute or so: Postgres looks for a deadlock only after a second.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      -- On Supabase, `create policy` takes the strongest lock there is on auth.users and other tables of its own.
      create table private.first_policy ();
      create policy first on private.first_policy using (true);
      drop table private.first_policy;
      lock table public.pipeline_stages, public.matters, public.workspaces in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── who may ─────────────────────────────
-- Who closes a matter, answers its checks and reopens it: a lawyer of the firm (its owner, an admin or an attorney)
-- who can open the matter in their own right. Standing in for someone, or having it shared, isn't enough.
create or replace function private.can_close_matter(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_read_matter(m) and exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and wm.role::text in ('owner', 'admin', 'attorney')
      and (x.access = 'open'
           or (x.access = 'team' and wm.role::text in ('owner', 'admin'))
           or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id))
  );
$$;
revoke all on function private.can_close_matter(uuid) from public, anon;
grant execute on function private.can_close_matter(uuid) to authenticated, service_role;

-- Whether a matter closes through its checklist: it's open, or it was and went back to intake.
create or replace function private.closes_by_checklist(m public.matters)
returns boolean language sql immutable set search_path = '' as $$
  select m.status = 'open' or (m.status = 'intake' and m.opened_on is not null);
$$;
revoke all on function private.closes_by_checklist(public.matters) from public, anon;
grant execute on function private.closes_by_checklist(public.matters) to authenticated, service_role;

-- ───────────────────────────── what's kept ─────────────────────────────
create table public.matter_closings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  version integer not null check (version >= 1),
  state text not null default 'open' check (state in ('open', 'closed', 'reopened')),
  started_by uuid references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  closed_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  -- Each check as it stood when the matter closed: its state, how many items, what was left open and who had said
  -- so. Whoever opens the matter may read it, so it holds nothing only some of them may see (private.closing_kept).
  outcome jsonb check (outcome is null or jsonb_typeof(outcome) = 'array'),
  -- Where the work stood, so a reopened matter goes back there.
  work_stage_id uuid references public.pipeline_stages (id) on delete set null,
  reopened_by uuid references auth.users (id) on delete set null,
  reopened_at timestamptz,
  reopen_reason text check (reopen_reason is null or length(btrim(reopen_reason)) between 1 and 1000),
  unique (matter_id, version),
  unique (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  check ((state = 'open') = (closed_at is null)),
  check ((state = 'reopened') = (reopened_at is not null)),
  check ((reopened_at is null) = (reopen_reason is null))
);
-- One closing at a time.
create unique index matter_closings_open on public.matter_closings (matter_id) where state = 'open';
create index matter_closings_workspace_idx on public.matter_closings (workspace_id);
create index matter_closings_matter_idx on public.matter_closings (matter_id, workspace_id);
create index matter_closings_started_by_idx on public.matter_closings (started_by);
create index matter_closings_closed_by_idx on public.matter_closings (closed_by);
create index matter_closings_reopened_by_idx on public.matter_closings (reopened_by);
create index matter_closings_work_stage_idx on public.matter_closings (work_stage_id);

create or replace function private.closing_kinds()
returns text[] language sql immutable set search_path = '' as $$
  select array['tasks', 'dates', 'agreements', 'discovery', 'offers', 'waiting', 'releases', 'cover', 'hold', 'billing',
               'held_money', 'closing_letter', 'originals'];
$$;
revoke all on function private.closing_kinds() from public, anon;
grant execute on function private.closing_kinds() to authenticated, service_role;

create table public.matter_closing_owners (
  closing_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind = any (private.closing_kinds())),
  owner_id uuid not null references auth.users (id) on delete cascade,
  given_by uuid references auth.users (id) on delete set null,
  given_at timestamptz not null default now(),
  primary key (closing_id, kind),
  foreign key (closing_id, workspace_id) references public.matter_closings (id, workspace_id) on delete cascade
);
create index matter_closing_owners_closing_idx on public.matter_closing_owners (closing_id, workspace_id);
create index matter_closing_owners_workspace_idx on public.matter_closing_owners (workspace_id);
create index matter_closing_owners_owner_idx on public.matter_closing_owners (owner_id);
create index matter_closing_owners_given_by_idx on public.matter_closing_owners (given_by);

create table public.matter_closing_answers (
  id uuid primary key default gen_random_uuid(),
  closing_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind = any (private.closing_kinds())),
  answer text not null check (answer in ('done', 'not_needed', 'exception', 'taken_back')),
  note text check (note is null or length(btrim(note)) between 1 and 1000),
  -- An exception's items, by key: what was open, and what the person had in front of them.
  covers text[] not null default '{}',
  answered_by uuid references auth.users (id) on delete set null,
  answered_at timestamptz not null default clock_timestamp(),
  foreign key (closing_id, workspace_id) references public.matter_closings (id, workspace_id) on delete cascade,
  check (answer not in ('not_needed', 'exception') or note is not null),
  check ((answer = 'exception') = (cardinality(covers) > 0))
);
create index matter_closing_answers_closing_idx on public.matter_closing_answers (closing_id, workspace_id);
create index matter_closing_answers_workspace_idx on public.matter_closing_answers (workspace_id);
create index matter_closing_answers_answered_by_idx on public.matter_closing_answers (answered_by);

-- Read by whoever can open the matter; written by the functions below alone.
alter table public.matter_closings enable row level security;
alter table public.matter_closing_owners enable row level security;
alter table public.matter_closing_answers enable row level security;
revoke all on public.matter_closings, public.matter_closing_owners, public.matter_closing_answers from anon, authenticated;
grant select on public.matter_closings, public.matter_closing_owners, public.matter_closing_answers to authenticated;
create policy matter_closings_select on public.matter_closings for select to authenticated
  using ((select private.can_read_matter(matter_id)));
create policy matter_closing_owners_select on public.matter_closing_owners for select to authenticated
  using (exists (select 1 from public.matter_closings c where c.id = closing_id));
-- What a lawyer wrote about money is for whoever sees billing, as the money itself is.
create policy matter_closing_answers_select on public.matter_closing_answers for select to authenticated
  using (exists (select 1 from public.matter_closings c where c.id = closing_id)
         and (kind not in ('billing', 'held_money') or (select private.can_see_billing(workspace_id))));

-- ───────────────────────────── what's still open ─────────────────────────────
-- Whether nobody at the firm can open both a matter and a contact, as whoever settles a task about them, or a promise to
-- them, has to: private.can_read_person and can_read_matter, asked of every member. A member who calls it is refused
-- inside (private.decided_by).
create or replace function private.nobody_opens(ws uuid, m uuid, person uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select not exists (
    select 1 from unnest(private.members_opening(ws, private.deciding_matters('person', person))) who
    where private.agreement_member_reads_matter(who, m));
$$;
revoke all on function private.nobody_opens(uuid, uuid, uuid) from public, anon;
grant execute on function private.nobody_opens(uuid, uuid, uuid) to authenticated, service_role;

-- Everything open on a matter, a row each, from the product that holds it.
--   key       the item as it stands, in one mark: which it is and what the page says of it. Once that changes (another
--             title, a moved date, other terms or another amount) so has the mark, and a reason given for what it was
--             doesn't cover it. Made of ids, it says nothing to whoever reads one.
--   readable  the caller may open it. Without that a row has no words: it's only counted.
--   common    everyone who can open the matter may, so a closed matter keeps its words for them.
-- What nobody is left to settle is readable by a label that says only that, so a lawyer may let it stand: a private event
-- or a timer of someone who can't open the matter now, whether they left the firm or its team, and a task or a promise
-- about a contact nobody can open. Who else can open what is asked only about what the caller can't, which a member who
-- calls this directly is never shown.
--
-- This and the functions that read it run with the rights of whoever calls them. The three a member calls
-- (public.matter_closing, answer_closing_check, close_matter) are the database's own, so there it's every item; called
-- by a member directly, it's what that member can read anyway, and nothing can be written.
create or replace function private.closing_items(m uuid)
returns table (kind text, key text, id uuid, label text, state text, at timestamptz, day date, cents bigint, readable boolean, common boolean)
language sql stable security invoker set search_path = '' as $$
  with x as (
    select t.id, t.workspace_id, (now() at time zone w.timezone)::date as today, private.can_see_billing(t.workspace_id) as money
    from public.matters t join public.workspaces w on w.id = t.workspace_id
    where t.id = m
  ),
  -- The contacts its open tasks and promises are about, each asked about once: whether the caller can open them, and if
  -- not, whether nobody can.
  about (person, reads, nobody) as materialized (
    select a.person, r.reads, case when r.reads then false else private.nobody_opens(x.workspace_id, x.id, a.person) end
    from x
    cross join lateral (
      select t.person_id from public.tasks t where t.matter_id = x.id and t.deleted_at is null and t.completed_at is null
      union
      select p.audience_id from public.client_promises p where p.matter_id = x.id and p.deleted_at is null and p.status = 'open') a (person)
    cross join lateral (select a.person is null or private.can_read_person(a.person) as reads) r
  ),
  f (kind, mark, id, label, state, at, day, cents, readable, common) as (
    -- A task about a contact is for whoever can open that contact.
    select 'tasks', jsonb_build_array(t.id, t.title, extract(epoch from t.due_at)),
           case when who.reads then t.id end,
           case when who.reads then t.title else 'A task nobody left at the firm can open' end, null::text,
           case when who.reads then t.due_at end, null::date, null::bigint,
           who.reads or who.nobody, t.person_id is null or who.nobody
    from x join public.tasks t on t.matter_id = x.id
    join about who on who.person is not distinct from t.person_id
    where t.deleted_at is null and t.completed_at is null

    union all
    -- A deadline until it's marked done, however old; anything else on the calendar until it's over. A repeating event
    -- has no one day: until when it repeats is all there is to say.
    select 'dates', jsonb_build_array(e.id, e.kind, e.title, e.start_date, extract(epoch from e.starts_at), e.recurrence, e.repeats_until),
           case when who.reads then e.id end,
           case when who.reads then e.title else 'A private event of someone who can''t open this matter any more' end,
           case when who.reads then case when e.recurrence is null then e.kind::text else 'repeats' end end,
           case when who.reads and e.recurrence is null then e.starts_at end,
           case when who.reads then case when e.recurrence is null then e.start_date else e.repeats_until end end, null,
           who.reads or who.nobody, e.visibility = 'default' or who.nobody
    from x join public.events e on e.matter_id = x.id
    cross join lateral (
      with r as materialized (select private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id) as reads)
      select r.reads, case when r.reads then false else not private.agreement_member_reads_matter(e.organizer_id, x.id) end as nobody from r) who
    where e.deleted_at is null and e.kind <> 'out_of_office'
      -- One occurrence changed on its own goes with its series.
      and (e.series_id is null or not exists (select 1 from public.events s where s.id = e.series_id and s.deleted_at is not null))
      and case
        when e.kind = 'deadline' then e.done_at is null
        when e.recurrence is not null then e.repeats_until is null or e.repeats_until >= x.today
        when e.all_day then e.end_date > x.today
        else e.ends_at > now()
      end
    union all
    -- A court's order that somebody has prepared and nobody has approved: its dates aren't on the calendar yet.
    select 'dates', jsonb_build_array(c.id, c.order_title), c.id, c.order_title, 'order', null, null, null, true, true
    from x join public.schedule_changes c on c.matter_id = x.id
    where c.state = 'pending'
    union all
    -- A meeting filed on it in Meetings, until it's over. One whose event is on this matter too is counted there; an event
    -- on another matter, or on none, doesn't take its meeting along. Whoever opens the matter may open the meeting, and its
    -- event if it has one (meeting_sessions_select).
    select 'dates', jsonb_build_array(s.id, s.title, extract(epoch from s.starts_at)),
           case when who.reads then s.id end,
           case when who.reads then s.title else 'A private event of someone who can''t open this matter any more' end,
           case when who.reads then 'session' end, case when who.reads then s.starts_at end, null, null,
           who.reads or who.nobody, coalesce(e.visibility, 'default') = 'default' or who.nobody
    from x join public.meeting_sessions s on s.matter_id = x.id
    left join public.events e on e.id = s.event_id
    cross join lateral (
      with r as materialized (select private.can_open_meeting_event(s.event_id) as reads)
      select r.reads, case when r.reads then false else not private.agreement_member_reads_matter(e.organizer_id, x.id) end as nobody from r) who
    where s.state = 'scheduled' and s.ends_at > now() and (e.id is null or (e.deleted_at is null and e.matter_id is distinct from x.id))

    union all
    select 'agreements', jsonb_build_array(a.id, a.title, a.status = 'draft', extract(epoch from a.sent_at)),
           a.id, a.title, a.status, a.sent_at, null, null, true, true
    from x join public.agreements a on a.matter_id = x.id
    where a.deleted_at is null and a.status in ('draft', 'sent', 'viewed')

    union all
    -- A request with subparts is open while any of them is; its subparts aren't counted again.
    select 'discovery', jsonb_build_array(s.item_id, d.title, i.number, s.due_on, s.state = 'disputed'),
           d.id, d.title || ', no. ' || i.number, s.state, null, s.due_on, null, true, true
    from x join public.discovery_item_status s on s.matter_id = x.id
    join public.discovery_items i on i.id = s.item_id
    join public.discovery_sets d on d.id = s.set_id
    where s.parent_id is null and s.state in ('requested', 'partly_answered', 'disputed')
    union all
    -- A set nobody has added the requests of: whether they're answered isn't known.
    select 'discovery', jsonb_build_array(d.id, d.title, due.day), d.id, d.title, 'empty', null, due.day, null, true, true
    from x join public.discovery_sets d on d.matter_id = x.id
    cross join lateral (select private.discovery_due(d.id, null) as day) due
    where not exists (select 1 from public.discovery_items i where i.set_id = d.id)

    union all
    -- Terms on the table that nobody has withdrawn, that haven't run out, and that the client hasn't accepted or
    -- rejected. Our own stay open: only the other side can answer them.
    select 'offers', jsonb_build_array(s.negotiation_id, n.title, s.latest_revision), s.negotiation_id, n.title, s.latest_made_by,
           s.latest_expires_at, null, s.latest_amount_cents, true, true
    from x join public.negotiation_status s on s.matter_id = x.id
    join public.negotiations n on n.id = s.negotiation_id
    where s.latest_kind is not null and s.latest_kind <> 'withdrawn'
      and (s.latest_expires_at is null or s.latest_expires_at > now())
      and (s.latest_made_by = 'ours' or s.decision <> 'instructed' or s.latest_instruction not in ('accept', 'reject'))

    union all
    select 'waiting', jsonb_build_array(w.id, w.expected_result, w.counterparty, w.proof_required, w.review_on),
           w.id, w.expected_result, w.state, null, w.review_on, null, true, true
    from x join public.waiting_item_status w on w.matter_id = x.id
    where w.state in ('open', 'partly')
    union all
    -- As a task: a promise to a contact is for whoever can open that contact.
    select 'waiting', jsonb_build_array(p.id, p.words, p.audience_id, p.due_on),
           case when who.reads then p.id end,
           case when who.reads then p.words else 'A promise nobody left at the firm can open' end,
           case when who.reads then 'promise' end, null, case when who.reads then p.due_on end, null,
           who.reads or who.nobody, p.audience_id is null or who.nobody
    from x join public.client_promises p on p.matter_id = x.id
    join about who on who.person is not distinct from p.audience_id
    where p.deleted_at is null and p.status = 'open'
    union all
    -- An update the client hasn't had: a lawyer hasn't looked at it yet, or it didn't go through.
    select 'waiting', jsonb_build_array(u.id, u.body, u.status), u.id,
           case when length(u.body) > 120 then left(u.body, 119) || '…' else u.body end, u.status, null, null, null, true, true
    from x join public.client_updates u on u.matter_id = x.id
    where u.deleted_at is null and u.status in ('held', 'failed')

    union all
    -- One sent back for changes is a draft again that somebody means to send. An internal draft never leaves the firm.
    select 'releases', jsonb_build_array(r.id, r.title, r.round, r.status), r.id, r.title,
           case when r.status = 'draft' then 'changes' else r.status end, r.requested_at, null, null, true, true
    from x join public.release_requests r on r.matter_id = x.id
    where r.status in ('awaiting_approval', 'approved', 'handed_off', 'failed', 'delivery_unknown')
       or (r.status = 'draft' and r.decision = 'changes' and r.kind <> 'internal')

    union all
    select 'cover', jsonb_build_array(c.id, extract(epoch from c.expires_at)), c.id,
           coalesce(nullif(s.display_name, ''), s.email, 'Former member') || ' for ' || coalesce(nullif(p.display_name, ''), p.email, 'Former member'),
           null, c.expires_at, null, null, private.can_see_cover(c.id), false
    from x join public.cover_matters cm on cm.matter_id = x.id
    join public.covers c on c.id = cm.cover_id
    left join public.profiles s on s.id = c.substitute_id
    left join public.profiles p on p.id = c.principal_id
    where c.ended_at is null and c.expires_at > now()

    union all
    -- A legal hold outlasts the matter's work. It's released first, or a lawyer says that it stays.
    select 'hold', jsonb_build_array(h.id, h.reason), h.id, h.reason, null, h.placed_at, null, null, true, true
    from x join public.matter_holds h on h.matter_id = x.id
    where h.released_at is null

    union all
    -- Work nobody has billed, invoices not sent, and invoices not paid. Work marked as no charge is settled.
    select 'billing', jsonb_build_array(w.kind, w.id, w.amount_cents), w.id, w.person_name, 'unbilled_' || w.kind, null, w.day, w.amount_cents, x.money, false
    from x join public.work_items w on w.matter_id = x.id
    where w.state = 'unbilled' and w.billable = 'billable'
    union all
    select 'billing', jsonb_build_array('invoice', i.id, i.status, owed.cents, i.due_on), i.id, coalesce(i.number, 'Draft invoice'),
           case when i.status = 'draft' then 'draft' else 'unpaid' end, null, i.due_on, owed.cents, x.money, false
    from x join public.invoices i on i.matter_id = x.id
    cross join lateral (select case when i.status = 'draft' then i.total_cents else i.amount_due_cents end as cents) owed
    where i.status = 'draft' or (i.status = 'open' and i.amount_due_cents > 0)
    union all
    -- A timer is its person's alone to see; that one is on the matter still counts. One of somebody who can't open the
    -- matter now is anyone's who sees billing.
    select 'billing', jsonb_build_array('timer', t.user_id, extract(epoch from t.started_at)), case when mine.it then t.user_id end,
           case when mine.it then 'Your timer' else 'The timer of someone who can''t open this matter any more' end,
           case when mine.it then 'timer' else 'former_timer' end,
           case when mine.it then t.started_at end, null, null,
           case when mine.it then true when x.money then not private.agreement_member_reads_matter(t.user_id, x.id) else false end, false
    from x join public.timers t on t.matter_id = x.id
    cross join lateral (select coalesce(t.user_id = (select auth.uid()), false) as it) mine
  )
  select f.kind, md5(f.mark::text), case when f.readable then f.id end, case when f.readable then f.label end, case when f.readable then f.state end,
         case when f.readable then f.at end, case when f.readable then f.day end, case when f.readable then f.cents end,
         coalesce(f.readable, false), f.readable and f.common
  from f;
$$;
revoke all on function private.closing_items(uuid) from public, anon;
grant execute on function private.closing_items(uuid) to authenticated, service_role;

-- A person's word on each check since it was last taken back, in the closing under way.
create or replace function private.closing_answers(m uuid)
returns setof public.matter_closing_answers
language sql stable security invoker set search_path = '' as $$
  select a.*
  from public.matter_closings c
  join public.matter_closing_answers a on a.closing_id = c.id
  where c.matter_id = m and c.state = 'open' and a.answer <> 'taken_back'
    and not exists (
      select 1 from public.matter_closing_answers b
      where b.closing_id = a.closing_id and b.kind = a.kind and b.answer = 'taken_back'
        and (b.answered_at, b.id) > (a.answered_at, a.id));
$$;
revoke all on function private.closing_answers(uuid) from public, anon;
grant execute on function private.closing_answers(uuid) to authenticated, service_role;

-- The whole list, in order. clear: nothing's open. excepted: something is, and a lawyer said why it may stay so.
-- done, not_needed: a person's answer. open: in the way. A check only a person can answer is open until they do.
create or replace function private.closing_checks(m uuid)
returns table (place integer, kind text, by_hand boolean, state text, open_n integer, new_n integer, hidden_n integer)
language sql stable security invoker set search_path = '' as $$
  with items as materialized (select i.kind, i.key, i.readable from private.closing_items(m) i),
       said as materialized (select a.kind, a.answer, a.covers, a.answered_at, a.id from private.closing_answers(m) a)
  select k.place::int, k.kind, h.by_hand,
         case
           when h.by_hand then coalesce(
             (select s.answer from said s where s.kind = k.kind order by s.answered_at desc, s.id desc limit 1), 'open')
           when n.open_n = 0 then 'clear'
           when n.new_n = 0 then 'excepted'
           else 'open'
         end,
         n.open_n, n.new_n, n.hidden_n
  from unnest(private.closing_kinds()) with ordinality k (kind, place)
  cross join lateral (select k.kind in ('held_money', 'closing_letter', 'originals') as by_hand) h
  cross join lateral (
    select count(*)::int as open_n,
           count(*) filter (where not exists (select 1 from said s where s.kind = i.kind and i.key = any (s.covers)))::int as new_n,
           count(*) filter (where not i.readable)::int as hidden_n
    from items i where i.kind = k.kind
  ) n;
$$;
revoke all on function private.closing_checks(uuid) from public, anon;
grant execute on function private.closing_checks(uuid) to authenticated, service_role;

create or replace function private.closing_name(who uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = who;
$$;
revoke all on function private.closing_name(uuid) from public, anon;
grant execute on function private.closing_name(uuid) to authenticated, service_role;

-- One mark for a check's items as the caller sees them. An exception names it, so it can only cover what they saw.
create or replace function private.closing_mark(keys text[])
returns text language sql immutable set search_path = '' as $$
  select md5(coalesce((select string_agg(k, ',' order by k collate "C") from unnest(keys) k), ''));
$$;
revoke all on function private.closing_mark(text[]) from public, anon;
grant execute on function private.closing_mark(text[]) to authenticated, service_role;

-- The checks as the caller may see them. What they can't open is counted and never described; for someone who
-- doesn't see billing, not even counted. Every item they can open is here, what nobody has left open yet first: a
-- reason covers them all, so the page can show them all. Work not billed is in the totals, by what it is.
create or replace function private.closing_view(m uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with said as materialized (select * from private.closing_answers(m)),
       items as materialized (
         select i.*, exists (select 1 from said a where a.kind = i.kind and i.key = any (a.covers)) as covered
         from private.closing_items(m) i),
       x as materialized (select t.id, t.lead_id, private.can_see_billing(t.workspace_id) as money from public.matters t where t.id = m)
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', c.kind, 'byHand', c.by_hand, 'state', c.state,
    'open', case when shown.it then c.open_n end,
    'new', case when shown.it then c.new_n end,
    'hidden', case when shown.it then c.hidden_n end,
    'seen', (select private.closing_mark(array_agg(i.key)) from items i where i.kind = c.kind and i.readable),
    'groups', (
      select coalesce(jsonb_agg(jsonb_build_object('state', g.state, 'n', g.n, 'cents', g.cents, 'covered', g.covered) order by g.state), '[]')
      from (
        select i.state, count(*)::int as n, sum(i.cents) as cents, bool_and(i.covered) as covered
        from items i where i.kind = c.kind and i.readable group by i.state) g),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', i.id, 'label', i.label, 'state', i.state, 'at', i.at, 'day', i.day, 'cents', i.cents, 'covered', i.covered)
        order by i.covered, coalesce(i.day::timestamptz, i.at) nulls last, i.label, i.key), '[]')
      from items i where i.kind = c.kind and i.readable and coalesce(i.state, '') not in ('unbilled_time', 'unbilled_expense')),
    'answers', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'answer', a.answer, 'note', case when shown.it then a.note end, 'at', a.answered_at,
          'by', private.closing_name(a.answered_by)) order by a.answered_at, a.id), '[]')
      from said a where a.kind = c.kind),
    'owner', case when own.id is not null then jsonb_build_object('id', own.id, 'name', private.closing_name(own.id)) end
  ) order by c.place), '[]')
  from x cross join private.closing_checks(m) c
  cross join lateral (select x.money or c.kind not in ('billing', 'held_money') as it) shown
  cross join lateral (
    select coalesce(
      (select o.owner_id from public.matter_closings g join public.matter_closing_owners o on o.closing_id = g.id
       where g.matter_id = m and g.state = 'open' and o.kind = c.kind),
      x.lead_id) as id) own;
$$;
revoke all on function private.closing_view(uuid) from public, anon;
grant execute on function private.closing_view(uuid) to authenticated, service_role;

-- The same checks as a closed matter keeps them, for whoever can open it: what was left open by name only where
-- they could all see it, and nothing a lawyer wrote about money.
create or replace function private.closing_kept(m uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with items as materialized (select * from private.closing_items(m)),
       said as materialized (select * from private.closing_answers(m))
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', c.kind, 'state', c.state, 'open', case when c.kind <> 'billing' then c.open_n end,
    'left', (select coalesce(jsonb_agg(f.label order by f.label), '[]')
             from (select i.label from items i where i.kind = c.kind and i.common order by i.label limit 20) f),
    'answers', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'answer', a.answer, 'note', case when a.kind not in ('billing', 'held_money') then a.note end, 'at', a.answered_at,
          'by', private.closing_name(a.answered_by)) order by a.answered_at, a.id), '[]')
      from said a where a.kind = c.kind)
  ) order by c.place), '[]')
  from private.closing_checks(m) c;
$$;
revoke all on function private.closing_kept(uuid) from public, anon;
grant execute on function private.closing_kept(uuid) to authenticated, service_role;

-- What the closing page shows; null for a matter the caller can't open.
create or replace function public.matter_closing(target uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  matter_row public.matters;
begin
  if not private.can_read_matter(target) then
    return null;
  end if;
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'status', matter_row.status,
    'closedOn', matter_row.closed_on,
    'wasOpen', matter_row.opened_on is not null,
    'mayClose', private.can_close_matter(target),
    -- Who a check can be given to: everyone who can open the matter.
    'people', case when private.can_close_matter(target) then (
      select coalesce(jsonb_agg(jsonb_build_object('id', w.user_id, 'name', private.closing_name(w.user_id)) order by private.closing_name(w.user_id)), '[]')
      from public.workspace_members w
      where w.workspace_id = matter_row.workspace_id and private.agreement_member_reads_matter(w.user_id, target)) else '[]'::jsonb end,
    'checks', case when private.closes_by_checklist(matter_row) then private.closing_view(target) else '[]'::jsonb end,
    'history', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'version', c.version, 'state', c.state, 'closedAt', c.closed_at, 'closedBy', private.closing_name(c.closed_by),
          'outcome', c.outcome, 'reopenedAt', c.reopened_at, 'reopenedBy', private.closing_name(c.reopened_by),
          'reopenReason', c.reopen_reason) order by c.version desc), '[]')
      from public.matter_closings c where c.matter_id = target and c.state <> 'open'));
end;
$$;

revoke all on function public.matter_closing(uuid) from public, anon;
grant execute on function public.matter_closing(uuid) to authenticated, service_role;

-- ───────────────────────────── answering ─────────────────────────────
-- The closing under way, begun on the first answer. The matter is locked by the caller.
create or replace function private.closing_under_way(m uuid, ws uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  found_id uuid;
begin
  select c.id into found_id from public.matter_closings c where c.matter_id = m and c.state = 'open';
  if found_id is null then
    insert into public.matter_closings (workspace_id, matter_id, version, started_by)
    values (ws, m, coalesce((select max(c.version) from public.matter_closings c where c.matter_id = m), 0) + 1, (select auth.uid()))
    returning id into found_id;
  end if;
  return found_id;
end;
$$;
revoke all on function private.closing_under_way(uuid, uuid) from public, anon;
grant execute on function private.closing_under_way(uuid, uuid) to authenticated, service_role;

-- One person's word on one check. An exception covers what was on their page, and is refused when that has changed
-- (`seen`, the mark the page was given). What they can't open stays open. Only a lawyer says a check isn't needed or makes an
-- exception; whoever has a check that a person answers (the matter's lead, until a lawyer gives it to someone) may say it's done.
create or replace function public.answer_closing_check(target uuid, check_kind text, what text, why text default null, seen text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  matter_row public.matters;
  by_hand boolean := check_kind in ('held_money', 'closing_letter', 'originals');
  lawyer boolean;
  mine boolean;
  closing uuid;
  covered text[] := '{}';
begin
  if not private.can_read_matter(target) then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;
  if not private.closes_by_checklist(matter_row) then
    return jsonb_build_object('saved', false, 'reason', 'not_open');
  end if;
  if not check_kind = any (private.closing_kinds())
     or what not in ('done', 'not_needed', 'exception', 'taken_back')
     or (by_hand and what = 'exception') or (not by_hand and what in ('done', 'not_needed')) then
    raise exception 'not an answer to this check' using errcode = 'check_violation';
  end if;
  lawyer := private.can_close_matter(target);
  -- A matter may have no lead: then it's nobody's, never everyone's.
  mine := by_hand and coalesce((select auth.uid()) = coalesce(
    (select o.owner_id from public.matter_closings c join public.matter_closing_owners o on o.closing_id = c.id
     where c.matter_id = target and c.state = 'open' and o.kind = check_kind),
    matter_row.lead_id), false);
  if not lawyer and not (mine and what = 'done') then
    return jsonb_build_object('saved', false, 'reason', 'not_yours');
  end if;
  if what in ('not_needed', 'exception') and nullif(btrim(why), '') is null then
    return jsonb_build_object('saved', false, 'reason', 'say_why');
  end if;

  if what = 'exception' then
    select coalesce(array_agg(i.key order by i.key), '{}') into covered
    from private.closing_items(target) i
    where i.kind = check_kind and i.readable;
    if cardinality(covered) = 0 or private.closing_mark(covered) is distinct from seen then
      return jsonb_build_object('saved', false, 'reason', 'changed');
    end if;
  end if;

  closing := private.closing_under_way(target, matter_row.workspace_id);
  insert into public.matter_closing_answers (closing_id, workspace_id, kind, answer, note, covers, answered_by)
  values (closing, matter_row.workspace_id, check_kind, what, nullif(btrim(why), ''), covered, (select auth.uid()));
  return jsonb_build_object('saved', true);
end;
$$;
revoke all on function public.answer_closing_check(uuid, text, text, text, text) from public, anon;
grant execute on function public.answer_closing_check(uuid, text, text, text, text) to authenticated, service_role;

-- Who sees to a check. They have to be able to open the matter.
create or replace function public.give_closing_check(target uuid, check_kind text, to_member uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  matter_row public.matters;
  closing uuid;
begin
  if not private.can_read_matter(target) then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('saved', false, 'reason', 'missing');
  end if;
  if not private.closes_by_checklist(matter_row) then
    return jsonb_build_object('saved', false, 'reason', 'not_open');
  end if;
  if not private.can_close_matter(target) then
    return jsonb_build_object('saved', false, 'reason', 'not_yours');
  end if;
  if not private.agreement_member_reads_matter(to_member, target) then
    return jsonb_build_object('saved', false, 'reason', 'cannot_open');
  end if;
  closing := private.closing_under_way(target, matter_row.workspace_id);
  insert into public.matter_closing_owners (closing_id, workspace_id, kind, owner_id, given_by)
  values (closing, matter_row.workspace_id, check_kind, to_member, (select auth.uid()))
  on conflict (closing_id, kind) do update set owner_id = excluded.owner_id, given_by = excluded.given_by, given_at = now();
  return jsonb_build_object('saved', true);
end;
$$;
revoke all on function public.give_closing_check(uuid, text, uuid) from public, anon;
grant execute on function public.give_closing_check(uuid, text, uuid) to authenticated, service_role;

-- ───────────────────────────── the only way in ─────────────────────────────
-- Where a firm's intake starts being open, or ends: its Open or its Closed stage. A pipeline has one of each.
create or replace function private.intake_end(ws uuid, end_kind text)
returns uuid language sql stable security invoker set search_path = '' as $$
  select s.id
  from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
  where p.workspace_id = ws and p.kind = 'intake' and s.kind::text = end_kind
  order by s.position
  limit 1;
$$;
revoke all on function private.intake_end(uuid, text) from public, anon;
grant execute on function private.intake_end(uuid, text) to authenticated, service_role;

-- Whoever writes a matter's stage or status some other way (a bulk change, an import, the Data API) is refused too, and
-- so is a change to the day it opened: without one it would pass for a matter that never was. The server and the seed
-- may write any of them. After matters_place, which works out the status, and the day the first time a matter opens.
create or replace function private.guard_matter_closing()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not private.is_member_session() or coalesce(current_setting('spector.closing_matter', true), '') = new.id::text then
    return new;
  end if;
  if new.opened_on is distinct from old.opened_on and not (old.opened_on is null and new.status = 'open') then
    raise exception 'The day a matter opened can''t be changed.' using errcode = '42501';
  end if;
  if new.status = 'closed' and private.closes_by_checklist(old) then
    raise exception 'An open matter closes through its closing checklist.' using errcode = 'check_violation', hint = 'matter_closing';
  end if;
  if old.status = 'closed' and new.status <> 'closed' and old.opened_on is not null then
    raise exception 'A closed matter is reopened with a reason.' using errcode = 'check_violation', hint = 'matter_reopening';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_matter_closing() from public, anon, authenticated;
create trigger matters_through_checklist before update on public.matters
  for each row when (old.status is distinct from new.status or old.opened_on is distinct from new.opened_on)
  execute function private.guard_matter_closing();

-- As 20261224003910_conflict_rechecks.sql had it, with `closing` and `reopening`.
create or replace function public.move_matter(target uuid, to_stage uuid, expected_stage uuid)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  matter_row public.matters;
  dest record;
  is_work boolean;
  where_now uuid;
  tracked text;
  blockers text[];
  first_work text[];
  needed text[];
  last_by text;
  last_at timestamptz;
begin
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('moved', false, 'reason', 'missing');
  end if;

  select s.id, s.name, s.kind, s.required, p.kind as pipeline_kind, p.practice_area into dest
  from public.pipeline_stages s
  join public.pipelines p on p.id = s.pipeline_id
  where s.id = to_stage and s.workspace_id = matter_row.workspace_id;
  if not found then
    return jsonb_build_object('moved', false, 'reason', 'stale');
  end if;
  if dest.pipeline_kind = 'work'
     and (matter_row.status <> 'open'
          or private.fold(dest.practice_area) is distinct from private.fold(btrim(matter_row.practice_area))) then
    return jsonb_build_object('moved', false, 'reason', 'stale');
  end if;

  -- Closing and reopening have their own ways in (public.close_matter, public.reopen_matter), which call this.
  if dest.pipeline_kind = 'intake' and coalesce(current_setting('spector.closing_matter', true), '') <> target::text then
    if dest.kind = 'closed' and private.closes_by_checklist(matter_row) then
      return jsonb_build_object('moved', false, 'reason', 'closing');
    end if;
    if dest.kind <> 'closed' and matter_row.status = 'closed' and matter_row.opened_on is not null then
      return jsonb_build_object('moved', false, 'reason', 'reopening');
    end if;
  end if;

  is_work := dest.pipeline_kind = 'work';
  where_now := case when is_work then matter_row.work_stage_id else matter_row.intake_stage_id end;
  tracked := case when is_work then 'work_stage_id' else 'intake_stage_id' end;
  if where_now is not distinct from to_stage then
    return jsonb_build_object('moved', true);
  end if;
  if where_now is distinct from expected_stage then
    select coalesce(nullif(pc.changed_by_name, ''), p.email), pc.changed_at into last_by, last_at
    from public.property_changes pc
    left join public.profiles p on p.id = pc.changed_by
    where pc.object = 'matter' and pc.record_id = target and pc.property = tracked
    order by pc.changed_at desc, pc.id desc
    limit 1;
    return jsonb_build_object('moved', false, 'reason', 'changed',
      'stage', (select jsonb_build_object('id', s.id, 'name', s.name) from public.pipeline_stages s where s.id = where_now),
      'by', last_by, 'at', last_at);
  end if;

  if dest.kind = 'open' then
    blockers := array_remove(array[
      case when matter_row.conflicts_status <> 'cleared' or matter_row.conflicts_on_hold then 'conflicts' end,
      case when matter_row.engagement_status <> 'signed' then 'engagement' end
    ], null);
    if cardinality(blockers) > 0 then
      return jsonb_build_object('moved', false, 'reason', 'not_ready', 'blockers', to_jsonb(blockers));
    end if;
    -- Where opening puts it, as place_matter does.
    select s.required into first_work
    from public.pipelines p
    join public.pipeline_stages s on s.pipeline_id = p.id
    where p.workspace_id = matter_row.workspace_id and p.kind = 'work'
      and private.fold(p.practice_area) = private.fold(btrim(matter_row.practice_area))
    order by s.position
    limit 1;
  end if;

  -- In the order the app lists the properties, whatever order the stages keep them in.
  select coalesce(array_agg(r order by array_position(
           array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id'], r)), '{}')
  into needed
  from (select unnest(dest.required) union select unnest(coalesce(first_work, '{}'))) asked (r)
  where case r
    when 'practice_area' then nullif(btrim(matter_row.practice_area), '') is null
    when 'jurisdiction' then nullif(btrim(matter_row.jurisdiction), '') is null
    when 'fee_terms' then matter_row.fee_terms is null
    when 'lead_id' then matter_row.lead_id is null
    when 'originating_id' then matter_row.originating_id is null
    else false
  end;
  if cardinality(needed) > 0 then
    return jsonb_build_object('moved', false, 'reason', 'required', 'missing', to_jsonb(needed));
  end if;

  if is_work then
    update public.matters t set work_stage_id = to_stage where t.id = target;
  else
    update public.matters t set intake_stage_id = to_stage where t.id = target;
  end if;
  return jsonb_build_object('moved', true);
end;
$$;

-- As 20261211000200_stage_editor.sql had it, with `was_open`: a removed stage sends Closed only what may close there. A
-- matter on hold for a conflicts review can't open either, so it's counted with those that aren't ready.
create or replace function public.save_pipeline(pipeline uuid, expected_updated_at timestamptz, stages jsonb, moves jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  canonical constant text[] := array['practice_area', 'jurisdiction', 'fee_terms', 'lead_id', 'originating_id'];
  ws uuid;
  p public.pipelines;
  given text[];
  before jsonb;
  s record;
  e record;
  dest public.pipeline_stages;
  live integer;
  unready integer;
  needs jsonb := '[]'::jsonb;
  draft uuid;
  draft_name text;
  req text[];
  pos integer := 0;
  kept uuid[] := '{}';
  added text[] := '{}';
  renamed jsonb := '[]'::jsonb;
  removed jsonb := '[]'::jsonb;
  last_by text;
  last_at timestamptz;
begin
  -- Only the firm's owners and admins edit its pipelines; another firm's isn't there at all.
  select t.workspace_id into ws from public.pipelines t where t.id = pipeline;
  if not found or not private.is_workspace_admin(ws) then
    return jsonb_build_object('saved', false, 'reason', 'forbidden');
  end if;
  moves := coalesce(moves, '{}'::jsonb);
  if jsonb_typeof(stages) is distinct from 'array' or jsonb_typeof(moves) <> 'object' then
    raise exception 'The stages are a list, and the moves say where each removed stage''s matters go.' using errcode = '22023';
  end if;
  -- One save at a time.
  select * into p from public.pipelines t where t.id = pipeline for update;

  select coalesce(array_agg(x.value ->> 'id'), '{}') into given
  from jsonb_array_elements(stages) x where x.value ->> 'id' is not null;
  if cardinality(given) <> (select count(distinct g) from unnest(given) g) then
    raise exception 'Each stage is listed once.' using errcode = '22023';
  end if;

  -- Someone saved since this editor opened, or removed a stage it still shows: say who, and when.
  if p.updated_at is distinct from expected_updated_at
     or exists (select 1 from unnest(given) g
                where not exists (select 1 from public.pipeline_stages t where t.pipeline_id = pipeline and t.id::text = g)) then
    select a.actor_label, a.at into last_by, last_at
    from public.audit_events a
    where a.workspace_id = ws and a.action = 'pipeline.stages_edited' and a.target_id = pipeline::text
    order by a.id desc
    limit 1;
    return jsonb_build_object('saved', false, 'reason', 'changed', 'by', last_by, 'at', last_at);
  end if;

  if not exists (
    select 1 from jsonb_array_elements(stages) x
    where x.value ->> 'id' is null
       or exists (select 1 from public.pipeline_stages t where t.id::text = x.value ->> 'id' and t.kind = 'active')) then
    raise exception 'A pipeline keeps at least one stage before Open.' using errcode = '23514';
  end if;

  -- Where each removed stage's matters go: a stage this save keeps. Only the live matters the admin can
  -- read are counted; the rest move without a word. A matter that can't open stays out of Open, however
  -- it would get there, and one that was open before out of Closed: it closes from its own page.
  for s in
    select t.id, t.name from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.kind = 'active' and not (t.id::text = any (given))
    order by t.position
  loop
    select count(*) into live from public.matters m
    where m.workspace_id = ws and m.deleted_at is null
      and s.id = case p.kind when 'work' then m.work_stage_id else m.intake_stage_id end
      and private.can_read_matter(m.id);
    select t.* into dest from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.id::text = moves ->> s.id::text and (t.kind <> 'active' or t.id::text = any (given));
    if live > 0 and dest.id is null then
      needs := needs || jsonb_build_object('id', s.id, 'name', s.name, 'matters', live);
    elsif live > 0 and dest.kind = 'open' then
      select count(*) into unready from public.matters m
      where m.workspace_id = ws and m.deleted_at is null and m.intake_stage_id = s.id
        and (m.conflicts_status <> 'cleared' or m.conflicts_on_hold or m.engagement_status <> 'signed')
        and private.can_read_matter(m.id);
      if unready > 0 then
        return jsonb_build_object('saved', false, 'reason', 'not_ready', 'id', s.id, 'stage', s.name, 'matters', unready);
      end if;
    elsif live > 0 and dest.kind = 'closed' then
      select count(*) into unready from public.matters m
      where m.workspace_id = ws and m.deleted_at is null and m.intake_stage_id = s.id
        and private.closes_by_checklist(m)
        and private.can_read_matter(m.id);
      if unready > 0 then
        return jsonb_build_object('saved', false, 'reason', 'was_open', 'id', s.id, 'stage', s.name, 'matters', unready);
      end if;
    end if;
  end loop;
  if jsonb_array_length(needs) > 0 then
    return jsonb_build_object('saved', false, 'reason', 'needs_destination', 'stages', needs);
  end if;

  -- Every stage steps aside from its name first, so names can trade places in one save.
  select jsonb_object_agg(t.id, t.name) into before from public.pipeline_stages t where t.pipeline_id = pipeline;
  update public.pipeline_stages t set name = t.id::text where t.pipeline_id = pipeline and t.kind = 'active';

  for e in select x.value as v from jsonb_array_elements(stages) with ordinality x order by x.ordinality loop
    req := array(select jsonb_array_elements_text(coalesce(e.v -> 'required', '[]'::jsonb)));
    if not (req <@ canonical) then
      raise exception 'A stage requires only properties a matter has.' using errcode = '22023';
    end if;
    -- Kept in the order the app lists them.
    req := array(select c.r from unnest(canonical) with ordinality c(r, o) where c.r = any (req) order by c.o);
    draft := (e.v ->> 'id')::uuid;
    draft_name := btrim(e.v ->> 'name');
    if draft is not null and (select t.kind from public.pipeline_stages t where t.id = draft) <> 'active' then
      -- Open and Closed: only what they require changes.
      update public.pipeline_stages t set required = req where t.id = draft;
      continue;
    end if;
    if draft is null then
      insert into public.pipeline_stages (workspace_id, pipeline_id, name, position, kind, stalled_after_days, required)
      values (ws, pipeline, draft_name, pos, 'active', (e.v ->> 'stalled_after_days')::integer, req)
      returning id into draft;
      added := added || draft_name;
    else
      update public.pipeline_stages t
      set name = draft_name, position = pos, stalled_after_days = (e.v ->> 'stalled_after_days')::integer, required = req
      where t.id = draft;
      if before ->> draft::text is distinct from draft_name then
        renamed := renamed || jsonb_build_object('from', before ->> draft::text, 'to', draft_name);
      end if;
    end if;
    kept := kept || draft;
    pos := pos + 1;
  end loop;

  -- The removed stages' matters move, and then the stages go. A deleted matter goes with the others,
  -- or to the first stage when it was alone there, can't open, or was open before and so can't close this way.
  for s in
    select t.id from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.kind = 'active' and not (t.id = any (kept))
  loop
    select t.* into dest from public.pipeline_stages t
    where t.pipeline_id = pipeline and t.id::text = moves ->> s.id::text and (t.kind <> 'active' or t.id = any (kept));
    if p.kind = 'work' then
      update public.matters m set work_stage_id = coalesce(dest.id, kept[1])
      where m.workspace_id = ws and m.work_stage_id = s.id;
    else
      update public.matters m
      set intake_stage_id = case
        when dest.id is not null and (dest.kind <> 'open' or (m.conflicts_status = 'cleared' and not m.conflicts_on_hold and m.engagement_status = 'signed'))
             and (dest.kind <> 'closed' or not private.closes_by_checklist(m)) then dest.id
        else kept[1]
      end
      where m.workspace_id = ws and m.intake_stage_id = s.id;
    end if;
    removed := removed || jsonb_build_object('name', before ->> s.id::text, 'moved_to', dest.name);
    delete from public.pipeline_stages t where t.id = s.id;
  end loop;

  -- Open, then Closed, end the intake pipeline.
  update public.pipeline_stages t set position = pos + case t.kind when 'open' then 0 else 1 end
  where t.pipeline_id = pipeline and t.kind <> 'active';
  -- The save's own write, and what the audit line keeps of it (private.audit_stages_edited).
  perform set_config('spector.stages_edited',
    jsonb_build_object('added', to_jsonb(added), 'renamed', renamed, 'removed', removed)::text, true);
  update public.pipelines t set updated_at = now() where t.id = pipeline;
  perform set_config('spector.stages_edited', '', true);

  -- The pipeline's shape is checked now, so a bad save is refused here and not at commit.
  set constraints public.pipeline_stages_position_key, public.pipeline_stages_shape, public.pipelines_shape immediate;
  set constraints public.pipeline_stages_position_key, public.pipeline_stages_shape, public.pipelines_shape deferred;
  return jsonb_build_object('saved', true);
end;
$$;

-- ───────────────────────────── closing, and opening again ─────────────────────────────
-- Closes a matter whose every check is settled, in one step: it takes the matter, so anything new on it waits, then
-- what's already on it, so nothing there is taken up again, and reads every check once more. It never waits for a
-- second lock while it holds the first: if someone is changing something on the matter it says so (`busy`), and the
-- app asks again.
create or replace function public.close_matter(target uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  matter_row public.matters;
  unsettled jsonb;
  kept jsonb;
  moved jsonb;
  closing uuid;
begin
  if not private.can_read_matter(target) then
    return jsonb_build_object('closed', false, 'reason', 'missing');
  end if;
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('closed', false, 'reason', 'missing');
  end if;
  if matter_row.status = 'closed' then
    return jsonb_build_object('closed', true, 'already', true);
  end if;
  if not private.closes_by_checklist(matter_row) then
    return jsonb_build_object('closed', false, 'reason', 'not_open');
  end if;
  if not private.can_close_matter(target) then
    return jsonb_build_object('closed', false, 'reason', 'not_yours');
  end if;

  begin
    perform 1 from public.tasks t where t.matter_id = target for no key update nowait;
    perform 1 from public.events t where t.matter_id = target for no key update nowait;
    perform 1 from public.schedule_changes t where t.matter_id = target for no key update nowait;
    perform 1 from public.meeting_sessions t where t.matter_id = target for no key update nowait;
    perform 1 from public.agreements t where t.matter_id = target for no key update nowait;
    -- What hangs from these opens them again, so its key waits too.
    perform 1 from public.discovery_sets t where t.matter_id = target for update nowait;
    perform 1 from public.discovery_items t where t.matter_id = target for update nowait;
    perform 1 from public.negotiations t where t.matter_id = target for update nowait;
    perform 1 from public.waiting_items t where t.matter_id = target for update nowait;
    perform 1 from public.waiting_item_parts p join public.waiting_items t on t.id = p.item_id
      where t.matter_id = target for no key update of p nowait;
    perform 1 from public.client_promises t where t.matter_id = target for no key update nowait;
    perform 1 from public.client_updates t where t.matter_id = target for no key update nowait;
    perform 1 from public.release_requests t where t.matter_id = target for no key update nowait;
    perform 1 from public.covers c join public.cover_matters t on t.cover_id = c.id
      where t.matter_id = target for no key update of c nowait;
    perform 1 from public.matter_holds t where t.matter_id = target for no key update nowait;
    perform 1 from public.time_entries t where t.matter_id = target for no key update nowait;
    perform 1 from public.expenses t where t.matter_id = target for no key update nowait;
    perform 1 from public.invoices t where t.matter_id = target for no key update nowait;
  exception when lock_not_available then
    return jsonb_build_object('closed', false, 'reason', 'busy');
  end;

  select jsonb_agg(c.kind order by c.place) into unsettled from private.closing_checks(target) c where c.state = 'open';
  if unsettled is not null then
    return jsonb_build_object('closed', false, 'reason', 'unsettled', 'left', unsettled);
  end if;

  kept := private.closing_kept(target);
  perform set_config('spector.closing_matter', target::text, true);
  moved := public.move_matter(target, private.intake_end(matter_row.workspace_id, 'closed'), matter_row.intake_stage_id);
  perform set_config('spector.closing_matter', '', true);
  if not (moved ->> 'moved')::boolean then
    -- The firm asks for something at Closed, say.
    return (moved - 'moved') || jsonb_build_object('closed', false);
  end if;

  closing := private.closing_under_way(target, matter_row.workspace_id);
  update public.matter_closings c
  set state = 'closed', closed_by = (select auth.uid()), closed_at = now(), outcome = kept, work_stage_id = matter_row.work_stage_id
  where c.id = closing;
  return jsonb_build_object('closed', true);
end;
$$;
revoke all on function public.close_matter(uuid) from public, anon;
grant execute on function public.close_matter(uuid) to authenticated, service_role;

-- Opens a closed matter again, with a reason, where its work stood. What Open asks for (cleared conflicts, a signed
-- engagement) is asked again. The closing it undoes stays as it was; the next is a new version.
create or replace function public.reopen_matter(target uuid, why text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  matter_row public.matters;
  last_closing public.matter_closings;
  moved jsonb;
begin
  if not private.can_read_matter(target) then
    return jsonb_build_object('reopened', false, 'reason', 'missing');
  end if;
  select * into matter_row from public.matters t where t.id = target and t.deleted_at is null for update;
  if not found then
    return jsonb_build_object('reopened', false, 'reason', 'missing');
  end if;
  if matter_row.status = 'open' then
    return jsonb_build_object('reopened', true, 'already', true);
  end if;
  if matter_row.status <> 'closed' or matter_row.opened_on is null then
    return jsonb_build_object('reopened', false, 'reason', 'never_open');
  end if;
  if not private.can_close_matter(target) then
    return jsonb_build_object('reopened', false, 'reason', 'not_yours');
  end if;
  if nullif(btrim(why), '') is null then
    return jsonb_build_object('reopened', false, 'reason', 'say_why');
  end if;

  perform set_config('spector.closing_matter', target::text, true);
  moved := public.move_matter(target, private.intake_end(matter_row.workspace_id, 'open'), matter_row.intake_stage_id);
  if not (moved ->> 'moved')::boolean then
    perform set_config('spector.closing_matter', '', true);
    return (moved - 'moved') || jsonb_build_object('reopened', false);
  end if;

  select * into last_closing from public.matter_closings c
  where c.matter_id = target and c.state = 'closed' order by c.version desc limit 1;
  if last_closing.id is null then
    -- Closed before matters had a checklist: the day is all there is.
    insert into public.matter_closings (workspace_id, matter_id, version, state, closed_at, reopened_by, reopened_at, reopen_reason)
    values (matter_row.workspace_id, target,
            coalesce((select max(c.version) from public.matter_closings c where c.matter_id = target), 0) + 1, 'reopened',
            coalesce(matter_row.closed_on::timestamptz, now()), (select auth.uid()), now(), btrim(why));
  else
    update public.matter_closings c
    set state = 'reopened', reopened_by = (select auth.uid()), reopened_at = now(), reopen_reason = btrim(why)
    where c.id = last_closing.id;
    -- Back to its work stage, if its practice area's pipeline still has it.
    update public.matters t set work_stage_id = last_closing.work_stage_id
    where t.id = target and t.work_stage_id is distinct from last_closing.work_stage_id
      and exists (
        select 1 from public.pipeline_stages s join public.pipeline_stages here on here.pipeline_id = s.pipeline_id
        where s.id = last_closing.work_stage_id and here.id = t.work_stage_id);
  end if;
  perform set_config('spector.closing_matter', '', true);
  return jsonb_build_object('reopened', true);
end;
$$;
revoke all on function public.reopen_matter(uuid, text) from public, anon;
grant execute on function public.reopen_matter(uuid, text) to authenticated, service_role;

-- ───────────────────────────── on the audit log ─────────────────────────────
-- The change of status is there already (matter.status_changed). These say how it closed, what was left open and
-- why, and why it was opened again. What was written about money stays off it, and how much of it was left: a matter's
-- readers read its log.
create or replace function private.audit_matter_closing()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  named text;
  left_open integer;
begin
  select format('%s (%s)', m.name, m.number) into named from public.matters m where m.id = new.matter_id;
  if new.state = 'closed' and (tg_op = 'INSERT' or old.state <> 'closed') then
    select count(*)::int into left_open from jsonb_array_elements(coalesce(new.outcome, '[]')) o where o ->> 'state' = 'excepted';
    perform private.audit(new.workspace_id, 'matter.closed',
      format('Closed %s%s', named, case left_open when 0 then '' when 1 then ', with 1 exception' else format(', with %s exceptions', left_open) end),
      'matter', new.matter_id::text, jsonb_build_object('version', new.version, 'exceptions', left_open));
  elsif new.state = 'reopened' and (tg_op = 'INSERT' or old.state <> 'reopened') then
    perform private.audit(new.workspace_id, 'matter.reopened', format('Reopened %s: %s', named, new.reopen_reason),
      'matter', new.matter_id::text, jsonb_build_object('version', new.version));
  end if;
  return null;
end;
$$;
revoke all on function private.audit_matter_closing() from public, anon, authenticated;
create trigger matter_closings_audit after insert or update of state on public.matter_closings
  for each row execute function private.audit_matter_closing();

create or replace function private.audit_closing_answer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  on_matter uuid;
  named text;
  about text := replace(new.kind, '_', ' ');
begin
  select c.matter_id, format('%s (%s)', m.name, m.number) into on_matter, named
  from public.matter_closings c join public.matters m on m.id = c.matter_id where c.id = new.closing_id;
  perform private.audit(new.workspace_id, 'matter.closing_answered',
    format('Closing %s: ', named) || case
      when new.answer = 'taken_back' then format('took back what was said about %s', about)
      when new.kind = 'held_money' then case new.answer when 'done' then 'no money is held' else 'money is held' end
      when new.kind = 'billing' then 'left billing open'
      when new.answer = 'exception' then format('left %s open under %s', cardinality(new.covers), about)
      else format('%s %s', about, case new.answer when 'done' then 'done' else 'not needed' end)
    end || case when new.note is null or new.kind in ('billing', 'held_money') then '' else ': ' || new.note end,
    'matter', on_matter::text, jsonb_build_object('kind', new.kind, 'answer', new.answer));
  return null;
end;
$$;
revoke all on function private.audit_closing_answer() from public, anon, authenticated;
create trigger matter_closing_answers_audit after insert on public.matter_closing_answers
  for each row execute function private.audit_closing_answer();
