-- O: firm operations, slice 3. Offers and client instructions: a versioned negotiation timeline on a matter, with
-- counsel's strategy kept apart.
--
--   negotiations          one negotiation on a matter (a settlement with one other side, say)
--   offer_events          the timeline: offers, counteroffers, amended expiries and withdrawals, each a numbered
--                         revision with its terms in separate fields, the amount in cents, and the correspondence it
--                         came from. Never edited: a correction is a new revision that names the one it corrects.
--   offer_counsel_notes   counsel's assessment and the advice given to the client. Only the firm's lawyers who can
--                         open the matter read or write it, so a staff export never carries it.
--   client_instructions   what the client instructed, confirmed by a lawyer, with when, how, who said it and the
--                         revision it answers. Counsel's own preference lives in offer_counsel_notes and can never be
--                         shown as the client's instruction.
--
-- No AI and no sending: people enter everything, and nothing here communicates an acceptance to anyone. New terms
-- reopen the decision (public.negotiation_status). Everything follows the matter's wall (can_read_matter).

-- A lawyer of the firm: who reads counsel's notes and confirms a client's instruction.
create or replace function private.offer_is_counsel(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = (select auth.uid()) and wm.role::text in ('owner', 'admin', 'attorney')
  );
$$;
revoke all on function private.offer_is_counsel(uuid) from public, anon;
grant execute on function private.offer_is_counsel(uuid) to authenticated, service_role;

-- ───────────────────────────── negotiations ─────────────────────────────
create table public.negotiations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null references public.matters (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  counterparty text check (length(btrim(counterparty)) between 1 and 200),
  opened_by uuid references auth.users (id) on delete set null,
  opened_at timestamptz not null default now(),
  unique (id, matter_id)
);
create index negotiations_matter_idx on public.negotiations (matter_id, opened_at);
create index negotiations_workspace_idx on public.negotiations (workspace_id);
create index negotiations_opened_by_idx on public.negotiations (opened_by);

-- ───────────────────────────── the timeline ─────────────────────────────
create table public.offer_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  negotiation_id uuid not null,
  revision integer not null check (revision >= 1),
  kind text not null check (kind in ('offer', 'counteroffer', 'expiry_amended', 'withdrawn')),
  -- ours: the client's side made it. theirs: the other side did.
  made_by text not null check (made_by in ('ours', 'theirs')),
  amount_cents bigint check (amount_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  payment_terms text check (length(btrim(payment_terms)) between 1 and 2000),
  conditions text check (length(btrim(conditions)) between 1 and 4000),
  other_terms text check (length(btrim(other_terms)) between 1 and 4000),
  expires_at timestamptz,
  -- The correspondence it came from: "Letter from Acme's counsel, 3 Dec", "Call with J. Ortiz".
  source text not null check (length(btrim(source)) between 1 and 500),
  note text check (length(btrim(note)) between 1 and 2000),
  -- A correction names the revision it corrects; that revision stays as it was.
  corrects_id uuid,
  logged_by uuid references auth.users (id) on delete set null,
  logged_at timestamptz not null default now(),
  unique (negotiation_id, revision),
  unique (id, negotiation_id),
  foreign key (negotiation_id, matter_id) references public.negotiations (id, matter_id) on delete cascade,
  foreign key (corrects_id, negotiation_id) references public.offer_events (id, negotiation_id) on delete cascade,
  -- An offer carries terms; an amended expiry carries the new expiry.
  check (kind not in ('offer', 'counteroffer')
         or amount_cents is not null or payment_terms is not null or conditions is not null or other_terms is not null),
  check (kind <> 'expiry_amended' or expires_at is not null)
);
create index offer_events_negotiation_idx on public.offer_events (negotiation_id, matter_id);
create index offer_events_corrects_idx on public.offer_events (corrects_id, negotiation_id);
create unique index offer_events_corrected_once on public.offer_events (corrects_id) where corrects_id is not null;
create index offer_events_matter_idx on public.offer_events (matter_id);
create index offer_events_workspace_idx on public.offer_events (workspace_id);
create index offer_events_logged_by_idx on public.offer_events (logged_by);

-- ───────────────────────────── counsel's notes (restricted) ─────────────────────────────
create table public.offer_counsel_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  negotiation_id uuid not null,
  -- assessment: counsel's own view. advice: what counsel told the client.
  kind text not null check (kind in ('assessment', 'advice')),
  against_revision integer not null check (against_revision >= 1),
  body text not null check (length(btrim(body)) between 1 and 20000),
  low_cents bigint check (low_cents >= 0),
  high_cents bigint check (high_cents >= 0),
  given_at timestamptz,
  channel text check (channel in ('meeting', 'phone', 'video', 'email', 'letter', 'message', 'other')),
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  check (low_cents is null or high_cents is null or low_cents <= high_cents),
  check (kind <> 'advice' or (given_at is not null and channel is not null)),
  foreign key (negotiation_id, matter_id) references public.negotiations (id, matter_id) on delete cascade,
  foreign key (negotiation_id, against_revision) references public.offer_events (negotiation_id, revision) on delete cascade
);
create index offer_counsel_notes_negotiation_idx on public.offer_counsel_notes (negotiation_id, matter_id);
create index offer_counsel_notes_revision_idx on public.offer_counsel_notes (negotiation_id, against_revision);
create index offer_counsel_notes_matter_idx on public.offer_counsel_notes (matter_id);
create index offer_counsel_notes_workspace_idx on public.offer_counsel_notes (workspace_id);
create index offer_counsel_notes_recorded_by_idx on public.offer_counsel_notes (recorded_by);

-- ───────────────────────────── the client's instructions ─────────────────────────────
create table public.client_instructions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  matter_id uuid not null,
  negotiation_id uuid not null,
  answers_revision integer not null check (answers_revision >= 1),
  instruction text not null check (instruction in ('accept', 'reject', 'counter', 'hold', 'other')),
  detail text check (length(btrim(detail)) between 1 and 4000),
  counter_cents bigint check (counter_cents >= 0),
  -- When, how and from whom the instruction came: all three, or it is not the client's instruction.
  given_at timestamptz not null,
  channel text not null check (channel in ('meeting', 'phone', 'video', 'email', 'letter', 'message', 'other')),
  speaker text not null check (length(btrim(speaker)) between 1 and 200),
  corrects_id uuid,
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  unique (id, negotiation_id),
  foreign key (negotiation_id, matter_id) references public.negotiations (id, matter_id) on delete cascade,
  foreign key (negotiation_id, answers_revision) references public.offer_events (negotiation_id, revision) on delete cascade,
  foreign key (corrects_id, negotiation_id) references public.client_instructions (id, negotiation_id) on delete cascade
);
create index client_instructions_negotiation_idx on public.client_instructions (negotiation_id, matter_id);
create index client_instructions_revision_idx on public.client_instructions (negotiation_id, answers_revision);
create index client_instructions_corrects_idx on public.client_instructions (corrects_id, negotiation_id);
create unique index client_instructions_corrected_once on public.client_instructions (corrects_id) where corrects_id is not null;
create index client_instructions_matter_idx on public.client_instructions (matter_id);
create index client_instructions_workspace_idx on public.client_instructions (workspace_id);
create index client_instructions_recorded_by_idx on public.client_instructions (recorded_by);

-- ───────────────────────────── checks on the way in ─────────────────────────────
create or replace function private.check_negotiation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_ws uuid;
  matter_deleted timestamptz;
begin
  perform private.refuse_unreadable_matter(new.matter_id);
  select m.workspace_id, m.deleted_at into matter_ws, matter_deleted from public.matters m where m.id = new.matter_id;
  if matter_ws is null then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  if matter_deleted is not null then
    raise exception 'nothing new is filed on a deleted matter' using errcode = 'check_violation';
  end if;
  new.workspace_id := matter_ws;
  new.opened_at := now();
  if private.is_member_session() then
    new.opened_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger negotiations_check before insert on public.negotiations
  for each row execute function private.check_negotiation();

-- The negotiation a row belongs to, locked, after the wall check. Raises as a missing record otherwise.
create or replace function private.offer_negotiation(p_id uuid)
returns public.negotiations language plpgsql security definer set search_path = '' as $$
declare
  n public.negotiations;
begin
  select * into n from public.negotiations x where x.id = p_id for update;
  if not found then
    raise exception 'record not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.refuse_unreadable_matter(n.matter_id);
  return n;
end;
$$;
revoke all on function private.offer_negotiation(uuid) from public, anon;
grant execute on function private.offer_negotiation(uuid) to authenticated, service_role;

create or replace function private.check_offer_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n public.negotiations;
begin
  n := private.offer_negotiation(new.negotiation_id);
  new.workspace_id := n.workspace_id;
  new.matter_id := n.matter_id;
  if new.corrects_id is not null then
    if not exists (select 1 from public.offer_events e where e.id = new.corrects_id and e.negotiation_id = n.id) then
      raise exception 'record not found' using errcode = 'foreign_key_violation';
    end if;
    if exists (select 1 from public.offer_events e where e.corrects_id = new.corrects_id) then
      raise exception 'already corrected: correct the latest entry' using errcode = 'check_violation';
    end if;
  end if;
  select coalesce(max(e.revision), 0) + 1 into new.revision from public.offer_events e where e.negotiation_id = n.id;
  new.logged_at := clock_timestamp();
  if private.is_member_session() then
    new.logged_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger offer_events_check before insert on public.offer_events
  for each row execute function private.check_offer_event();

create or replace function private.check_offer_counsel_note()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n public.negotiations;
begin
  n := private.offer_negotiation(new.negotiation_id);
  if private.is_member_session() and not private.offer_is_counsel(n.workspace_id) then
    raise exception 'only counsel records an assessment or advice' using errcode = 'insufficient_privilege';
  end if;
  new.workspace_id := n.workspace_id;
  new.matter_id := n.matter_id;
  new.recorded_at := clock_timestamp();
  if private.is_member_session() then
    new.recorded_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger offer_counsel_notes_check before insert on public.offer_counsel_notes
  for each row execute function private.check_offer_counsel_note();

create or replace function private.check_client_instruction()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  n public.negotiations;
begin
  n := private.offer_negotiation(new.negotiation_id);
  if private.is_member_session() and not private.offer_is_counsel(n.workspace_id) then
    raise exception 'only counsel confirms a client instruction' using errcode = 'insufficient_privilege';
  end if;
  if new.given_at > now() + interval '5 minutes' then
    raise exception 'an instruction is not given in the future' using errcode = 'check_violation';
  end if;
  if new.corrects_id is not null then
    if not exists (select 1 from public.client_instructions c where c.id = new.corrects_id and c.negotiation_id = n.id) then
      raise exception 'record not found' using errcode = 'foreign_key_violation';
    end if;
    if exists (select 1 from public.client_instructions c where c.corrects_id = new.corrects_id) then
      raise exception 'already corrected: correct the latest entry' using errcode = 'check_violation';
    end if;
  end if;
  new.workspace_id := n.workspace_id;
  new.matter_id := n.matter_id;
  new.recorded_at := clock_timestamp();
  if private.is_member_session() then
    new.recorded_by := (select auth.uid());
  end if;
  return new;
end;
$$;
create trigger client_instructions_check before insert on public.client_instructions
  for each row execute function private.check_client_instruction();

-- ───────────────────────────── row-level security ─────────────────────────────
-- Nothing is changed or deleted by a member: corrections append. Counsel's notes need a lawyer as well as the matter.
alter table public.negotiations enable row level security;
alter table public.offer_events enable row level security;
alter table public.offer_counsel_notes enable row level security;
alter table public.client_instructions enable row level security;

revoke all on public.negotiations, public.offer_events, public.offer_counsel_notes, public.client_instructions
  from anon, authenticated;
grant select, insert on public.negotiations, public.offer_events, public.offer_counsel_notes, public.client_instructions
  to authenticated;
grant update (title, counterparty) on public.negotiations to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['negotiations', 'offer_events', 'client_instructions'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using ((select private.can_read_matter(matter_id)))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check ((select private.can_read_matter(matter_id)))', t);
  end loop;
end;
$$;
create policy negotiations_update on public.negotiations for update to authenticated
  using ((select private.can_read_matter(matter_id))) with check ((select private.can_read_matter(matter_id)));
create policy offer_counsel_notes_select on public.offer_counsel_notes for select to authenticated
  using ((select private.can_read_matter(matter_id)) and (select private.offer_is_counsel(workspace_id)));
create policy offer_counsel_notes_insert on public.offer_counsel_notes for insert to authenticated
  with check ((select private.can_read_matter(matter_id)) and (select private.offer_is_counsel(workspace_id)));

-- ───────────────────────────── where each negotiation stands ─────────────────────────────
-- Read as the member, so the wall holds. Corrected revisions give way to their corrections. The decision is open
-- until the client's latest instruction answers the latest revision with terms: new terms reopen it.
create view public.negotiation_status with (security_invoker = true) as
with live as (
  select e.* from public.offer_events e
  where not exists (select 1 from public.offer_events c where c.corrects_id = e.id)
),
latest as (
  select distinct on (l.negotiation_id) l.negotiation_id, l.revision, l.kind, l.made_by, l.amount_cents, l.currency,
         l.expires_at
  from live l order by l.negotiation_id, l.revision desc
),
terms as (
  select l.negotiation_id, max(l.revision) as revision from live l where l.kind <> 'withdrawn' group by l.negotiation_id
),
said as (
  select distinct on (c.negotiation_id) c.negotiation_id, c.answers_revision, c.instruction
  from public.client_instructions c
  where not exists (select 1 from public.client_instructions d where d.corrects_id = c.id)
  order by c.negotiation_id, c.recorded_at desc, c.id
)
select n.id as negotiation_id, n.matter_id, n.workspace_id,
       la.revision as latest_revision, la.kind as latest_kind, la.made_by as latest_made_by,
       la.amount_cents as latest_amount_cents, la.currency as latest_currency, la.expires_at as latest_expires_at,
       t.revision as terms_revision, s.answers_revision as instructed_revision, s.instruction as latest_instruction,
       case when la.revision is null then 'empty'
            when la.kind = 'withdrawn' then 'withdrawn'
            when s.answers_revision is not null and s.answers_revision >= t.revision then 'instructed'
            else 'awaiting_instruction' end as decision
from public.negotiations n
left join latest la on la.negotiation_id = n.id
left join terms t on t.negotiation_id = n.id
left join said s on s.negotiation_id = n.id;
revoke all on public.negotiation_status from anon, authenticated;
grant select on public.negotiation_status to authenticated;
