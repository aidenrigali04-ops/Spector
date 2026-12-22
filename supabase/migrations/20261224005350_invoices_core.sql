-- M5, slice 1 (docs/phases/m5-invoicing.md): invoices, their lines and their numbers.
--
-- An invoice bills one matter of one client. It is a draft until it is finalized; finalizing gives it the next
-- number, fixes its totals and its bill-to, and locks it. After that only its status, what has been paid and its
-- stored PDF move, and only through the functions here.
--
-- What the database keeps true, whatever a request says:
--
-- 1. Who sees money. Owners, admins, billing and attorneys read invoices, and only on matters they can read
--    (private.can_read_matter): a walled matter's invoices are zero rows to anyone outside the wall. Paralegals,
--    staff and other firms read nothing here: no invoice, line, recipient, event, counter or setting.
-- 2. Nothing is written directly. Members have no insert, update or delete on these tables; every change goes
--    through a function that checks the caller, and every change writes the invoice's timeline (invoice_events),
--    which writes the firm's audit log.
-- 3. A finalized invoice is fixed. A trigger refuses any change to its lines, recipients, amounts, client, matter,
--    number or dates, for every role, the service role included. Only status, payment and PDF columns move, and
--    only while a state-change function has said so for this transaction (a setting, so a guard against a stray
--    write, not against a role that sets it on purpose; members can't write these tables at all).
-- 4. Numbers have no gaps. One counter row per firm and year is taken under a lock when an invoice is finalized,
--    in the same transaction, so a failed finalize uses no number and two at once take consecutive ones.
-- 5. Money is whole cents, added up here: private.line_amount_cents and invoice_finalize do the arithmetic that
--    @spector/core does for the editor, and both are tested against one table of cases.
-- 6. Billing times come from private.billing_now(), the firm's clock, never now(): due dates and past due count
--    the firm's days in the firm's time zone.
--
-- Postgres 17 rule (20261207500000): every function here may be executed by members and refuses inside.

-- ───────────────────────────── types ─────────────────────────────
create type public.invoice_status as enum ('draft', 'open', 'paid', 'void', 'uncollectible');
create type public.invoice_approval as enum ('not_required', 'waiting', 'approved');
create type public.invoice_line_kind as enum ('time', 'flat_fee', 'expense', 'adjustment');

-- ───────────────────────────── settings and counters ─────────────────────────────
create table public.billing_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  number_prefix text not null default 'INV' check (number_prefix ~ '^[A-Z0-9]{1,6}$'),
  -- The first number of the first year the firm bills through Spector, so a firm can carry on from its old system.
  starting_number integer not null default 1 check (starting_number between 1 and 9999999),
  default_terms text not null default 'net_30'
    check (default_terms in ('on_receipt', 'net_15', 'net_30', 'net_45', 'net_60')),
  memo text check (memo is null or length(memo) <= 2000),
  footer text check (footer is null or length(footer) <= 2000),
  payment_instructions text check (payment_instructions is null or length(payment_instructions) <= 2000),
  time_increment_minutes integer not null default 6 check (time_increment_minutes between 1 and 60),
  approval_required boolean not null default true,
  -- The simulated clock: seconds added to now() for this firm's billing times. Zero outside tests and seeding.
  clock_offset_seconds bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table public.invoice_number_counters (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  year integer not null check (year between 2000 and 9999),
  next_sequence integer not null check (next_sequence >= 1),
  primary key (workspace_id, year)
);

-- Every firm has its billing settings: the ones here now, and each new one as it is made.
insert into public.billing_settings (workspace_id) select w.id from public.workspaces w on conflict do nothing;

create or replace function private.add_billing_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.billing_settings (workspace_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.add_billing_settings() from public;
create trigger workspaces_billing_settings
  after insert on public.workspaces
  for each row execute function private.add_billing_settings();

-- ───────────────────────────── invoices ─────────────────────────────
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null references public.clients (id),
  matter_id uuid not null references public.matters (id),
  status public.invoice_status not null default 'draft',
  approval public.invoice_approval not null default 'waiting',
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  -- Drafts have no number. A finalized invoice keeps its number for good, voided or not.
  number text,
  number_year integer,
  number_sequence integer,
  issued_on date,
  due_on date,
  terms text not null default 'net_30'
    check (terms in ('on_receipt', 'net_15', 'net_30', 'net_45', 'net_60') or terms ~ '^date:\d{4}-\d{2}-\d{2}$'),
  -- Who the invoice is addressed to, copied when it is finalized so later edits to the client don't change it.
  bill_to jsonb,
  memo text check (memo is null or length(memo) <= 2000),
  footer text check (footer is null or length(footer) <= 2000),
  discount_kind text check (discount_kind in ('percent', 'amount')),
  -- Basis points for a percent (3333 is 33.33%), cents for an amount.
  discount_value bigint check (discount_value is null or discount_value >= 0),
  subtotal_cents bigint not null default 0,
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  tax_cents bigint not null default 0 check (tax_cents >= 0),
  total_cents bigint not null default 0,
  amount_paid_cents bigint not null default 0 check (amount_paid_cents >= 0),
  amount_due_cents bigint not null default 0,
  pdf_path text,
  revision_of uuid references public.invoices (id),
  duplicate_of uuid references public.invoices (id) on delete set null,
  -- Bumped by every save of a draft: a save names the version it read, and a stale one is refused.
  version integer not null default 1,
  finalize_key uuid,
  finalized_at timestamptz,
  finalized_by uuid references auth.users (id),
  paid_at timestamptz,
  voided_at timestamptz,
  void_reason text check (void_reason is null or length(btrim(void_reason)) between 1 and 500),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  constraint invoices_discount check ((discount_kind is null) = (discount_value is null)
    and (discount_kind is distinct from 'percent' or discount_value <= 10000)),
  constraint invoices_numbered check ((status = 'draft') = (number is null)
    and (number is null) = (number_year is null) and (number is null) = (number_sequence is null)
    and (number is null) = (issued_on is null) and (number is null) = (finalized_at is null)),
  constraint invoices_amounts check (total_cents = subtotal_cents - discount_cents + tax_cents
    and amount_due_cents = total_cents - amount_paid_cents)
);
create unique index invoices_number_idx on public.invoices (workspace_id, number) where number is not null;
create unique index invoices_sequence_idx on public.invoices (workspace_id, number_year, number_sequence) where number is not null;
create unique index invoices_finalize_key_idx on public.invoices (workspace_id, finalize_key) where finalize_key is not null;
create index invoices_workspace_created_idx on public.invoices (workspace_id, created_at desc);
create index invoices_workspace_status_idx on public.invoices (workspace_id, status, due_on);
create index invoices_client_idx on public.invoices (client_id);
create index invoices_matter_idx on public.invoices (matter_id);
create index invoices_created_by_idx on public.invoices (created_by);
create index invoices_approved_by_idx on public.invoices (approved_by);
create index invoices_finalized_by_idx on public.invoices (finalized_by);
create index invoices_revision_of_idx on public.invoices (revision_of);
create index invoices_duplicate_of_idx on public.invoices (duplicate_of);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position integer not null check (position >= 0),
  kind public.invoice_line_kind not null,
  entry_date date,
  -- Time lines name who did the work. The name is copied so the invoice reads the same after they leave.
  timekeeper_id uuid references auth.users (id),
  timekeeper_name text check (timekeeper_name is null or length(timekeeper_name) <= 200),
  description text not null default '' check (length(description) <= 2000),
  -- Time lines: the minutes worked, before rounding up to the firm's increment.
  minutes integer check (minutes is null or minutes between 0 and 100000),
  quantity integer check (quantity is null or quantity between 0 and 100000),
  -- Time lines: cents an hour. Other lines: cents each; an adjustment may be negative.
  rate_cents bigint not null default 0 check (rate_cents between -9999999999 and 9999999999),
  amount_cents bigint not null default 0 check (amount_cents between -9999999999 and 9999999999),
  task_code text check (task_code is null or task_code ~ '^[A-Z][0-9]{3}$'),
  activity_code text check (activity_code is null or activity_code ~ '^[A-Z][0-9]{3}$'),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  unique (invoice_id, position),
  constraint invoice_lines_shape check (
    (kind = 'time' and minutes is not null and quantity is null and rate_cents >= 0)
    or (kind in ('flat_fee', 'expense') and minutes is null and quantity is not null and rate_cents >= 0)
    or (kind = 'adjustment' and minutes is null and quantity is not null)
  )
);
create index invoice_lines_workspace_idx on public.invoice_lines (workspace_id);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id, workspace_id);
create index invoice_lines_timekeeper_idx on public.invoice_lines (timekeeper_id);

create table public.invoice_recipients (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position integer not null check (position >= 0),
  kind text not null default 'to' check (kind in ('to', 'cc')),
  name text not null default '' check (length(name) <= 200),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 320),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  unique (invoice_id, position)
);
create index invoice_recipients_workspace_idx on public.invoice_recipients (workspace_id);
create index invoice_recipients_invoice_idx on public.invoice_recipients (invoice_id, workspace_id);

-- The invoice's timeline. Rows are added by the functions below and never changed.
create table public.invoice_events (
  -- Numbered as they happen, so two at the same instant still read in order.
  id bigint generated always as identity primary key,
  invoice_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type text not null check (type in (
    'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored'
  )),
  actor_id uuid references auth.users (id),
  at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade
);
create index invoice_events_at_idx on public.invoice_events (invoice_id, at);
create index invoice_events_workspace_idx on public.invoice_events (workspace_id);
create index invoice_events_invoice_idx on public.invoice_events (invoice_id, workspace_id);
create index invoice_events_actor_idx on public.invoice_events (actor_id);

-- ───────────────────────────── who sees money, and the firm's clock ─────────────────────────────
create or replace function private.can_see_billing(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = ws and wm.user_id = (select auth.uid())
      and wm.role in ('owner', 'admin', 'billing', 'attorney')
  );
$$;
revoke all on function private.can_see_billing(uuid) from public, anon;
grant execute on function private.can_see_billing(uuid) to authenticated, service_role;

-- Whether the caller may read this invoice's matter and money: the one check every read and write starts from.
create or replace function private.can_see_invoice_on(ws uuid, m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_see_billing(ws) and private.can_read_matter(m);
$$;
revoke all on function private.can_see_invoice_on(uuid, uuid) from public, anon;
grant execute on function private.can_see_invoice_on(uuid, uuid) to authenticated, service_role;

-- Who approves an invoice: the matter's lead attorney, an admin or the owner, and only if they can read the matter.
create or replace function private.can_approve(p_invoice uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.invoices i
    join public.matters m on m.id = i.matter_id
    join public.workspace_members wm on wm.workspace_id = i.workspace_id and wm.user_id = (select auth.uid())
    where i.id = p_invoice
      and private.can_read_matter(i.matter_id)
      and (wm.role in ('owner', 'admin') or (wm.role = 'attorney' and m.lead_id = wm.user_id))
  );
$$;
revoke all on function private.can_approve(uuid) from public, anon;
grant execute on function private.can_approve(uuid) to authenticated, service_role;

create or replace function private.billing_now(ws uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select now() + make_interval(secs => coalesce(
    (select s.clock_offset_seconds from public.billing_settings s where s.workspace_id = ws), 0)::double precision);
$$;
revoke all on function private.billing_now(uuid) from public, anon;
grant execute on function private.billing_now(uuid) to authenticated, service_role;

-- The firm's calendar day now, on the firm's clock.
create or replace function private.billing_today(ws uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (private.billing_now(ws) at time zone coalesce((select w.timezone from public.workspaces w where w.id = ws), 'UTC'))::date;
$$;
revoke all on function private.billing_today(uuid) from public, anon;
grant execute on function private.billing_today(uuid) to authenticated, service_role;

-- ───────────────────────────── the arithmetic ─────────────────────────────
-- A whole number over a positive whole number, rounded half away from zero. Integers only.
create or replace function private.divide_rounded(numerator numeric, divisor numeric)
returns bigint language sql immutable set search_path = '' as $$
  select (sign(numerator) * floor((abs(numerator) * 2 + divisor) / (divisor * 2)))::bigint;
$$;
revoke all on function private.divide_rounded(numeric, numeric) from public, anon;
grant execute on function private.divide_rounded(numeric, numeric) to authenticated, service_role;

-- A line's amount in cents, as @spector/core's lineAmountCents: a time line is its minutes, rounded up to the
-- increment, at its hourly rate, rounded once; any other line is its quantity times its price.
create or replace function private.line_amount_cents(
  kind public.invoice_line_kind, minutes integer, quantity integer, rate_cents bigint, increment_minutes integer
)
returns bigint language sql immutable set search_path = '' as $$
  select case
    when kind = 'time' then private.divide_rounded(
      (case when coalesce(minutes, 0) <= 0 then 0
            else ceil(minutes::numeric / greatest(increment_minutes, 1)) * greatest(increment_minutes, 1) end) * rate_cents,
      60)
    else coalesce(quantity, 1)::bigint * rate_cents
  end;
$$;
revoke all on function private.line_amount_cents(public.invoice_line_kind, integer, integer, bigint, integer) from public, anon;
grant execute on function private.line_amount_cents(public.invoice_line_kind, integer, integer, bigint, integer) to authenticated, service_role;

-- The discount in cents: rounded once, never more than the subtotal, and nothing off a subtotal that isn't owed.
create or replace function private.discount_cents(subtotal bigint, kind text, value bigint)
returns bigint language sql immutable set search_path = '' as $$
  select case
    when kind is null or value is null or subtotal <= 0 then 0
    when kind = 'percent' then least(private.divide_rounded(subtotal::numeric * least(greatest(value, 0), 10000), 10000), subtotal)
    else least(greatest(value, 0), subtotal)
  end;
$$;
revoke all on function private.discount_cents(bigint, text, bigint) from public, anon;
grant execute on function private.discount_cents(bigint, text, bigint) to authenticated, service_role;

-- ───────────────────────────── the lock ─────────────────────────────
-- State-change functions say so for their own transaction; nothing else may move a finalized invoice.
create or replace function private.invoice_change_allowed()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('spector.invoice_change', true), '') = 'on';
$$;
revoke all on function private.invoice_change_allowed() from public, anon;
grant execute on function private.invoice_change_allowed() to authenticated, service_role;

create or replace function private.lock_invoice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- A draft may be deleted; a numbered invoice never is, except with its whole firm.
    if old.status <> 'draft' and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      raise exception 'a finalized invoice is never deleted' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'an invoice starts as a draft' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.id <> old.id or new.workspace_id <> old.workspace_id or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'an invoice keeps its firm and its maker' using errcode = 'check_violation';
  end if;
  if old.status = 'draft' then
    -- A draft changes freely, and leaves draft only by being finalized.
    if new.status <> 'draft' and not private.invoice_change_allowed() then
      raise exception 'an invoice is finalized by invoice_finalize' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  -- Finalized: only status, payment and PDF columns move, and only inside a state-change function.
  if not private.invoice_change_allowed() then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  if (to_jsonb(new) - array['status', 'amount_paid_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
     is distinct from
     (to_jsonb(old) - array['status', 'amount_paid_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
  then
    raise exception 'a finalized invoice keeps its lines, amounts, client, matter, number and dates' using errcode = 'check_violation';
  end if;
  if new.status = 'draft' then
    raise exception 'a finalized invoice does not go back to draft' using errcode = 'check_violation';
  end if;
  if old.pdf_path is not null and new.pdf_path is distinct from old.pdf_path then
    raise exception 'the stored PDF is the record of what was issued and is never replaced' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.lock_invoice() from public;
create trigger invoices_lock
  before insert or update or delete on public.invoices
  for each row execute function private.lock_invoice();

-- Lines and recipients change only while their invoice is a draft.
create or replace function private.lock_invoice_part()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parent uuid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
  parent_status public.invoice_status;
begin
  select i.status into parent_status from public.invoices i where i.id = parent;
  -- No parent: the invoice (a draft, or its whole firm) is being deleted, and its parts go with it.
  if parent_status is not null and parent_status <> 'draft'
     and exists (select 1 from public.workspaces w where w.id = (case when tg_op = 'DELETE' then old.workspace_id else new.workspace_id end))
  then
    raise exception 'a finalized invoice keeps its lines and recipients' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and (new.invoice_id <> old.invoice_id or new.workspace_id <> old.workspace_id) then
    raise exception 'a line stays on its invoice' using errcode = 'check_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.lock_invoice_part() from public;
create trigger invoice_lines_lock
  before insert or update or delete on public.invoice_lines
  for each row execute function private.lock_invoice_part();
create trigger invoice_recipients_lock
  before insert or update or delete on public.invoice_recipients
  for each row execute function private.lock_invoice_part();

-- The timeline is added to, never rewritten.
create or replace function private.lock_invoice_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'the timeline is not rewritten' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.invoices i where i.id = old.invoice_id and i.status <> 'draft')
     and exists (select 1 from public.workspaces w where w.id = old.workspace_id)
  then
    raise exception 'the timeline is not rewritten' using errcode = 'check_violation';
  end if;
  return old;
end;
$$;
revoke all on function private.lock_invoice_event() from public;
create trigger invoice_events_lock
  before update or delete on public.invoice_events
  for each row execute function private.lock_invoice_event();

-- ───────────────────────────── audit ─────────────────────────────
-- Every timeline row writes the firm's audit log, behind the matter's wall. No amounts or line text go there.
create or replace function private.audit_invoice_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  label text;
begin
  select * into inv from public.invoices i where i.id = new.invoice_id;
  label := coalesce(inv.number, 'a draft invoice');
  perform private.audit(
    new.workspace_id,
    'invoice.' || new.type,
    case new.type
      when 'created' then 'Started ' || label
      when 'edited' then 'Edited ' || label
      when 'finalized' then 'Finalized invoice ' || label
      when 'voided' then 'Voided invoice ' || label
      when 'marked_uncollectible' then 'Marked invoice ' || label || ' uncollectible'
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;
revoke all on function private.audit_invoice_event() from public;
create trigger invoice_events_audit
  after insert on public.invoice_events
  for each row when (new.type <> 'edited')
  execute function private.audit_invoice_event();

create or replace function private.audit_invoice_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    perform private.audit(old.workspace_id, 'invoice.draft_deleted', 'Deleted a draft invoice', 'invoice', old.id::text,
      '{}'::jsonb, old.created_by, old.matter_id, old.client_id);
  end if;
  return old;
end;
$$;
revoke all on function private.audit_invoice_delete() from public;
create trigger invoices_audit_delete
  after delete on public.invoices
  for each row execute function private.audit_invoice_delete();

-- ───────────────────────────── row-level security ─────────────────────────────
alter table public.billing_settings enable row level security;
alter table public.invoice_number_counters enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.invoice_recipients enable row level security;
alter table public.invoice_events enable row level security;

revoke all on public.billing_settings, public.invoice_number_counters, public.invoices, public.invoice_lines,
  public.invoice_recipients, public.invoice_events from anon;
revoke insert, update, delete, truncate on public.billing_settings, public.invoice_number_counters, public.invoices,
  public.invoice_lines, public.invoice_recipients, public.invoice_events from authenticated;
grant select on public.billing_settings, public.invoices, public.invoice_lines, public.invoice_recipients,
  public.invoice_events to authenticated;
-- The counter is the functions' own: no member reads it.
revoke select on public.invoice_number_counters from authenticated;

create policy billing_settings_select on public.billing_settings for select to authenticated
  using ((select private.can_see_billing(workspace_id)));
create policy invoices_select on public.invoices for select to authenticated
  using ((select private.can_see_invoice_on(workspace_id, matter_id)));
create policy invoice_lines_select on public.invoice_lines for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy invoice_recipients_select on public.invoice_recipients for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy invoice_events_select on public.invoice_events for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));

-- ───────────────────────────── the list ─────────────────────────────
-- List rows with the two derived statuses (never stored): an open invoice after its due date on the firm's
-- calendar is past due, which comes first, and one with a payment on it is partially paid. Security invoker:
-- the caller's own access to invoices decides the rows.
create view public.invoice_index with (security_invoker = true) as
  select i.id, i.workspace_id, i.number, i.status,
         case
           when i.status <> 'open' then i.status::text
           when i.due_on < private.billing_today(i.workspace_id) then 'past_due'
           when i.amount_paid_cents > 0 then 'partially_paid'
           else 'open'
         end as display_status,
         case when i.status = 'open' and i.due_on < private.billing_today(i.workspace_id)
              then private.billing_today(i.workspace_id) - i.due_on else 0 end as days_past_due,
         i.approval, i.client_id, c.name as client_name, i.matter_id, m.number as matter_number, m.name as matter_name,
         m.lead_id, i.total_cents, i.amount_due_cents, i.amount_paid_cents, i.issued_on, i.due_on, i.created_at,
         i.finalized_at, i.number_year, i.number_sequence
  from public.invoices i
  join public.clients c on c.id = i.client_id
  join public.matters m on m.id = i.matter_id;
revoke all on public.invoice_index from anon;
grant select on public.invoice_index to authenticated;

-- ───────────────────────────── drafts ─────────────────────────────
-- Recomputes a draft's totals from its lines. Called by every function that writes lines.
create or replace function private.total_invoice(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  sub bigint;
  off bigint;
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice;
  if inv.id is null or (private.is_member_session() and not private.can_see_invoice_on(inv.workspace_id, inv.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  select coalesce(sum(l.amount_cents), 0) into sub from public.invoice_lines l where l.invoice_id = p_invoice;
  if abs(sub) > 9999999999 then
    raise exception 'an invoice holds up to $99,999,999.99' using errcode = 'check_violation';
  end if;
  select private.discount_cents(sub, i.discount_kind, i.discount_value) into off from public.invoices i where i.id = p_invoice;
  update public.invoices i
  set subtotal_cents = sub, discount_cents = off, tax_cents = 0, total_cents = sub - off,
      amount_due_cents = sub - off - i.amount_paid_cents
  where i.id = p_invoice;
end;
$$;
revoke all on function private.total_invoice(uuid) from public, anon;
grant execute on function private.total_invoice(uuid) to authenticated, service_role;

-- Starts a draft for a matter: its client, the matter's billing contacts as recipients (else the client's), and
-- the firm's terms, memo and footer. Not found (23503) for a missing matter, a walled one, or a caller who
-- doesn't see billing: the three are told apart nowhere.
create or replace function public.invoice_create_draft(p_matter uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
  s public.billing_settings;
  inv public.invoices;
begin
  select * into m from public.matters x where x.id = p_matter;
  if m.id is null or not private.can_see_invoice_on(m.workspace_id, m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  select * into s from public.billing_settings b where b.workspace_id = m.workspace_id;
  insert into public.invoices (workspace_id, client_id, matter_id, approval, terms, memo, footer, created_by, created_at, updated_at)
  values (m.workspace_id, m.client_id, m.id,
          case when s.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end,
          s.default_terms, s.memo, s.footer, (select auth.uid()), private.billing_now(m.workspace_id), private.billing_now(m.workspace_id))
  returning * into inv;

  insert into public.invoice_recipients (invoice_id, workspace_id, position, kind, name, email)
  select inv.id, inv.workspace_id, (row_number() over (order by r.rank, r.name, r.email))::int - 1, 'to', r.name, r.email
  from (
    select distinct on (lower(x.email)) x.rank, x.name, x.email
    from (
      select 1 as rank, btrim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.email
      from public.matter_parties mp join public.people p on p.id = mp.person_id
      where mp.matter_id = m.id and mp.role = 'billing_contact' and p.deleted_at is null and p.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
      union all
      select 2, btrim(p.first_name || ' ' || coalesce(p.last_name, '')), p.email
      from public.people p
      where p.client_id = m.client_id and p.workspace_id = m.workspace_id and 'billing_contact' = any (p.client_roles) and p.deleted_at is null
        and p.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
        and not exists (
          select 1 from public.matter_parties mp join public.people q on q.id = mp.person_id
          where mp.matter_id = m.id and mp.role = 'billing_contact' and q.deleted_at is null and q.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    ) x
    order by lower(x.email), x.rank
  ) r
  limit 20;

  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at)
  values (inv.id, inv.workspace_id, 'created', (select auth.uid()), private.billing_now(inv.workspace_id));
  return inv;
end;
$$;
revoke all on function public.invoice_create_draft(uuid) from public, anon;
grant execute on function public.invoice_create_draft(uuid) to authenticated, service_role;

-- Writes a draft's lines from JSON, replacing the ones there, with each amount computed here.
create or replace function private.write_invoice_lines(p_invoice uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  step integer;
  kept jsonb;
begin
  select * into inv from public.invoices i where i.id = p_invoice;
  -- Members reach this through invoice_save_draft; a direct call is held to the same checks.
  if inv.id is null or (private.is_member_session() and not private.can_see_invoice_on(inv.workspace_id, inv.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  select b.time_increment_minutes into step from public.billing_settings b where b.workspace_id = inv.workspace_id;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500 then
    raise exception 'an invoice has up to 500 lines' using errcode = 'check_violation';
  end if;
  -- Who the draft's lines already name: someone who has since left the firm stays on the lines they worked.
  select coalesce(jsonb_object_agg(k.id, k.name), '{}'::jsonb) into kept
  from (select distinct on (l.timekeeper_id) l.timekeeper_id::text as id, l.timekeeper_name as name
        from public.invoice_lines l where l.invoice_id = p_invoice and l.timekeeper_id is not null
        order by l.timekeeper_id, l.position) k;
  delete from public.invoice_lines l where l.invoice_id = p_invoice;
  insert into public.invoice_lines
    (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description, minutes, quantity,
     rate_cents, amount_cents, task_code, activity_code)
  select p_invoice, inv.workspace_id, (x.ord - 1)::int, k.kind,
         nullif(x.line ->> 'entry_date', '')::date,
         case when k.kind <> 'time' then null
              when tk.user_id is not null then tk.user_id
              when kept ? nullif(x.line ->> 'timekeeper_id', '') then (x.line ->> 'timekeeper_id')::uuid end,
         case when k.kind <> 'time' then null
              when tk.user_id is not null
              then coalesce(nullif((select p.display_name from public.profiles p where p.id = tk.user_id), ''), 'Former member')
              else kept ->> nullif(x.line ->> 'timekeeper_id', '') end,
         coalesce(x.line ->> 'description', ''),
         case when k.kind = 'time' then coalesce((x.line ->> 'minutes')::integer, 0) end,
         case when k.kind <> 'time' then coalesce((x.line ->> 'quantity')::integer, 1) end,
         coalesce((x.line ->> 'rate_cents')::bigint, 0),
         private.line_amount_cents(k.kind,
           case when k.kind = 'time' then coalesce((x.line ->> 'minutes')::integer, 0) end,
           case when k.kind <> 'time' then coalesce((x.line ->> 'quantity')::integer, 1) end,
           coalesce((x.line ->> 'rate_cents')::bigint, 0), step),
         nullif(x.line ->> 'task_code', ''), nullif(x.line ->> 'activity_code', '')
  from jsonb_array_elements(p_lines) with ordinality as x(line, ord)
  cross join lateral (select (x.line ->> 'kind')::public.invoice_line_kind as kind) k
  -- A timekeeper is a member of the firm, someone the draft already names, or nobody.
  left join public.workspace_members tk
    on tk.workspace_id = inv.workspace_id and tk.user_id = nullif(x.line ->> 'timekeeper_id', '')::uuid;
  perform private.total_invoice(p_invoice);
end;
$$;
revoke all on function private.write_invoice_lines(uuid, jsonb) from public, anon;
grant execute on function private.write_invoice_lines(uuid, jsonb) to authenticated, service_role;

-- Saves a draft: its fields, recipients and lines, if `p_version` is still the draft's version. A stale save is
-- refused (SP409) and changes nothing. Fields: terms, memo, footer, discount ({kind, value} or null) and
-- recipients ([{kind, name, email}]); a key left out keeps what is there.
create or replace function public.invoice_save_draft(p_invoice uuid, p_version integer, p_fields jsonb, p_lines jsonb)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  if inv.version is distinct from p_version then
    raise exception 'this draft changed since it was read' using errcode = 'SP409';
  end if;
  if jsonb_typeof(coalesce(p_fields, '{}'::jsonb)) <> 'object' then
    raise exception 'fields is an object' using errcode = 'check_violation';
  end if;
  p_fields := coalesce(p_fields, '{}'::jsonb);

  update public.invoices i set
    terms = case when p_fields ? 'terms' then p_fields ->> 'terms' else i.terms end,
    memo = case when p_fields ? 'memo' then nullif(p_fields ->> 'memo', '') else i.memo end,
    footer = case when p_fields ? 'footer' then nullif(p_fields ->> 'footer', '') else i.footer end,
    discount_kind = case when p_fields ? 'discount' then p_fields -> 'discount' ->> 'kind' else i.discount_kind end,
    discount_value = case when p_fields ? 'discount' then (p_fields -> 'discount' ->> 'value')::bigint else i.discount_value end,
    version = i.version + 1,
    updated_at = private.billing_now(i.workspace_id)
  where i.id = p_invoice;

  if p_fields ? 'recipients' then
    if jsonb_typeof(p_fields -> 'recipients') <> 'array' or jsonb_array_length(p_fields -> 'recipients') > 20 then
      raise exception 'an invoice has up to 20 recipients' using errcode = 'check_violation';
    end if;
    delete from public.invoice_recipients r where r.invoice_id = p_invoice;
    insert into public.invoice_recipients (invoice_id, workspace_id, position, kind, name, email)
    select p_invoice, inv.workspace_id, (x.ord - 1)::int, coalesce(x.r ->> 'kind', 'to'), coalesce(btrim(x.r ->> 'name'), ''),
           btrim(x.r ->> 'email')
    from jsonb_array_elements(p_fields -> 'recipients') with ordinality as x(r, ord);
  end if;

  if p_lines is not null then
    perform private.write_invoice_lines(p_invoice, p_lines);
  else
    perform private.total_invoice(p_invoice);
  end if;

  -- One "edited" row a person and half-day, so a session of typing is one line on the timeline.
  if not exists (
    select 1 from public.invoice_events e
    where e.invoice_id = p_invoice and e.type = 'edited' and e.actor_id is not distinct from (select auth.uid())
      and e.at > private.billing_now(inv.workspace_id) - interval '12 hours'
  ) then
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at)
    values (p_invoice, inv.workspace_id, 'edited', (select auth.uid()), private.billing_now(inv.workspace_id));
  end if;
  select * into inv from public.invoices i where i.id = p_invoice;
  return inv;
end;
$$;
revoke all on function public.invoice_save_draft(uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.invoice_save_draft(uuid, integer, jsonb, jsonb) to authenticated, service_role;

create or replace function public.invoice_delete_draft(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice is never deleted' using errcode = 'check_violation';
  end if;
  delete from public.invoices i where i.id = p_invoice;
end;
$$;
revoke all on function public.invoice_delete_draft(uuid) from public, anon;
grant execute on function public.invoice_delete_draft(uuid) to authenticated, service_role;

-- A new draft with the same lines, recipients, terms, memo, footer and discount, and no number.
create or replace function public.invoice_duplicate(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  src public.invoices;
  s public.billing_settings;
  inv public.invoices;
begin
  select * into src from public.invoices i where i.id = p_invoice;
  if src.id is null or not private.can_see_invoice_on(src.workspace_id, src.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  select * into s from public.billing_settings b where b.workspace_id = src.workspace_id;
  insert into public.invoices (workspace_id, client_id, matter_id, approval, terms, memo, footer, discount_kind, discount_value,
                               duplicate_of, created_by, created_at, updated_at)
  values (src.workspace_id, src.client_id, src.matter_id,
          case when s.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end,
          src.terms, src.memo, src.footer, src.discount_kind, src.discount_value, src.id, (select auth.uid()),
          private.billing_now(src.workspace_id), private.billing_now(src.workspace_id))
  returning * into inv;
  insert into public.invoice_recipients (invoice_id, workspace_id, position, kind, name, email)
  select inv.id, inv.workspace_id, r.position, r.kind, r.name, r.email from public.invoice_recipients r where r.invoice_id = src.id;
  insert into public.invoice_lines (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description,
                                    minutes, quantity, rate_cents, amount_cents, task_code, activity_code)
  select inv.id, inv.workspace_id, l.position, l.kind, l.entry_date, l.timekeeper_id, l.timekeeper_name, l.description,
         l.minutes, l.quantity, l.rate_cents,
         private.line_amount_cents(l.kind, l.minutes, l.quantity, l.rate_cents, s.time_increment_minutes),
         l.task_code, l.activity_code
  from public.invoice_lines l where l.invoice_id = src.id;
  perform private.total_invoice(inv.id);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'created', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('duplicate_of', src.id, 'duplicate_of_number', src.number));
  select * into inv from public.invoices i where i.id = inv.id;
  return inv;
end;
$$;
revoke all on function public.invoice_duplicate(uuid) from public, anon;
grant execute on function public.invoice_duplicate(uuid) to authenticated, service_role;

-- ───────────────────────────── finalize ─────────────────────────────
-- Finalizes a draft: checks who asks, adds up the lines here, takes the next number under the counter's lock,
-- sets the issue and due dates on the firm's calendar, copies the bill-to, and locks the invoice. The same key
-- returns the same invoice, so a double-click or a retry uses one number. `p_version` is the version the person
-- reviewed. An invoice for nothing is paid at once.
create or replace function public.invoice_finalize(p_invoice uuid, p_key uuid, p_version integer)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  s public.billing_settings;
  today date;
  seq integer;
  due date;
  sub bigint;
  off bigint;
begin
  if p_key is null then
    raise exception 'finalizing takes a key' using errcode = 'check_violation';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    if inv.finalize_key = p_key then
      return inv;
    end if;
    raise exception 'this invoice is already finalized' using errcode = 'SP410';
  end if;
  -- What is finalized is what was reviewed: a draft saved since then is refused, as a stale save is.
  if inv.version is distinct from p_version then
    raise exception 'this draft changed since it was read' using errcode = 'SP409';
  end if;
  select * into s from public.billing_settings b where b.workspace_id = inv.workspace_id;
  -- Finalizing as the matter's lead attorney, an admin or the owner is the approval.
  if s.approval_required and not private.can_approve(inv.id) then
    raise exception 'this invoice needs its attorney''s approval' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.invoice_lines l where l.invoice_id = inv.id) then
    raise exception 'an invoice has at least one line' using errcode = 'check_violation';
  end if;

  -- The amounts, added up here from the lines as stored.
  update public.invoice_lines l
  set amount_cents = private.line_amount_cents(l.kind, l.minutes, l.quantity, l.rate_cents, s.time_increment_minutes)
  where l.invoice_id = inv.id
    and l.amount_cents is distinct from private.line_amount_cents(l.kind, l.minutes, l.quantity, l.rate_cents, s.time_increment_minutes);
  select coalesce(sum(l.amount_cents), 0) into sub from public.invoice_lines l where l.invoice_id = inv.id;
  off := private.discount_cents(sub, inv.discount_kind, inv.discount_value);
  if sub - off < 0 then
    raise exception 'an invoice is not for less than nothing' using errcode = 'check_violation';
  end if;
  if sub > 9999999999 then
    raise exception 'an invoice holds up to $99,999,999.99' using errcode = 'check_violation';
  end if;

  today := private.billing_today(inv.workspace_id);
  due := case
    when inv.terms = 'on_receipt' then today
    when inv.terms like 'net\_%' then today + substr(inv.terms, 5)::integer
    else substr(inv.terms, 6)::date
  end;
  if due < today then
    raise exception 'the due date is not before the invoice is issued' using errcode = 'check_violation';
  end if;

  -- The next number, under the counter row's lock. The firm's first counter starts at its starting number.
  insert into public.invoice_number_counters (workspace_id, year, next_sequence)
  values (inv.workspace_id, extract(year from today)::integer,
          case when exists (select 1 from public.invoice_number_counters c where c.workspace_id = inv.workspace_id)
               then 1 else s.starting_number end)
  on conflict (workspace_id, year) do nothing;
  update public.invoice_number_counters c set next_sequence = c.next_sequence + 1
  where c.workspace_id = inv.workspace_id and c.year = extract(year from today)::integer
  returning c.next_sequence - 1 into seq;

  perform set_config('spector.invoice_change', 'on', true);
  update public.invoices i set
    status = case when sub - off = 0 then 'paid'::public.invoice_status else 'open'::public.invoice_status end,
    paid_at = case when sub - off = 0 then private.billing_now(inv.workspace_id) end,
    approval = case when s.approval_required then 'approved'::public.invoice_approval else i.approval end,
    approved_by = case when s.approval_required then (select auth.uid()) else i.approved_by end,
    approved_at = case when s.approval_required then private.billing_now(inv.workspace_id) else i.approved_at end,
    -- Four digits at least; lpad would cut a longer number short.
    number = s.number_prefix || '-' || extract(year from today)::integer::text || '-'
      || case when seq < 10000 then lpad(seq::text, 4, '0') else seq::text end,
    number_year = extract(year from today)::integer,
    number_sequence = seq,
    issued_on = today,
    due_on = due,
    bill_to = jsonb_build_object(
      'client_name', (select c.name from public.clients c where c.id = inv.client_id),
      'client_address', (select c.address from public.clients c where c.id = inv.client_id),
      'recipients', coalesce((
        select jsonb_agg(jsonb_build_object('kind', r.kind, 'name', r.name, 'email', r.email) order by r.position)
        from public.invoice_recipients r where r.invoice_id = inv.id), '[]'::jsonb)),
    subtotal_cents = sub, discount_cents = off, tax_cents = 0, total_cents = sub - off,
    amount_due_cents = sub - off - i.amount_paid_cents,
    finalize_key = p_key,
    finalized_at = private.billing_now(inv.workspace_id),
    finalized_by = (select auth.uid()),
    updated_at = now()
  where i.id = inv.id
  returning * into inv;
  perform set_config('spector.invoice_change', '', true);

  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'finalized', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('number', inv.number, 'total_cents', inv.total_cents));
  return inv;
end;
$$;
revoke all on function public.invoice_finalize(uuid, uuid, integer) from public, anon;
grant execute on function public.invoice_finalize(uuid, uuid, integer) to authenticated, service_role;

-- ───────────────────────────── after finalizing ─────────────────────────────
-- Voids an open or uncollectible invoice, with why. It keeps its number.
create or replace function public.invoice_void(p_invoice uuid, p_reason text)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status not in ('open', 'uncollectible') then
    raise exception 'only an open or uncollectible invoice is voided' using errcode = 'check_violation';
  end if;
  if inv.amount_paid_cents > 0 then
    raise exception 'an invoice with a payment on it is corrected, not voided' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'voiding takes a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  perform set_config('spector.invoice_change', 'on', true);
  update public.invoices i set status = 'void', voided_at = private.billing_now(inv.workspace_id), void_reason = btrim(p_reason),
    updated_at = now()
  where i.id = inv.id returning * into inv;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'voided', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('reason', inv.void_reason));
  return inv;
end;
$$;
revoke all on function public.invoice_void(uuid, text) from public, anon;
grant execute on function public.invoice_void(uuid, text) to authenticated, service_role;

create or replace function public.invoice_mark_uncollectible(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'open' then
    raise exception 'only an open invoice is marked uncollectible' using errcode = 'check_violation';
  end if;
  perform set_config('spector.invoice_change', 'on', true);
  update public.invoices i set status = 'uncollectible', updated_at = now() where i.id = inv.id returning * into inv;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at)
  values (inv.id, inv.workspace_id, 'marked_uncollectible', (select auth.uid()), private.billing_now(inv.workspace_id));
  return inv;
end;
$$;
revoke all on function public.invoice_mark_uncollectible(uuid) from public, anon;
grant execute on function public.invoice_mark_uncollectible(uuid) to authenticated, service_role;

-- Records where a finalized invoice's PDF is stored: once, at the one path that is its own.
create or replace function public.invoice_set_pdf(p_invoice uuid, p_path text)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (private.is_member_session() and not private.can_see_invoice_on(inv.workspace_id, inv.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status = 'draft' then
    raise exception 'a draft has no stored PDF' using errcode = 'check_violation';
  end if;
  if p_path is distinct from inv.workspace_id::text || '/' || inv.id::text || '.pdf' then
    raise exception 'an invoice''s PDF is stored at its own path' using errcode = 'check_violation';
  end if;
  if inv.pdf_path is not null then
    return inv;
  end if;
  perform set_config('spector.invoice_change', 'on', true);
  update public.invoices i set pdf_path = p_path, updated_at = now() where i.id = inv.id returning * into inv;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at)
  values (inv.id, inv.workspace_id, 'pdf_stored', (select auth.uid()), private.billing_now(inv.workspace_id));
  return inv;
end;
$$;
revoke all on function public.invoice_set_pdf(uuid, text) from public, anon;
grant execute on function public.invoice_set_pdf(uuid, text) to authenticated, service_role;

-- ───────────────────────────── storage ─────────────────────────────
-- A private bucket for finalized invoices' PDFs. No member policies: the server reads and writes after checking
-- who asks. Skipped where there is no storage schema (the in-memory test database).
do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage')
    and exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets')
  then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('invoices', 'invoices', false, 20971520, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end;
$$;
