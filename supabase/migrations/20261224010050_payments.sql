-- M5 Invoicing, Slice 3a: getting paid.
--
-- Payments recorded by hand (check, wire, cash, transfer from trust) or taken through the simulated processor from
-- the pay page (card, bank transfer). The processor is shaped like Stripe's PaymentIntents: statuses
-- requires_payment_method, requires_action, processing, then succeeded or failed; every call carries an
-- idempotency key; its events are kept once by id and applied once.
--
-- The money rules, pinned here so no path around the app breaks them:
--   * Every payment has a destination. A transfer from trust pays an earned invoice, so it lands in operating.
--   * Card fees are charged to operating, whatever the destination: money held in trust never pays them. The
--     client pays exactly the amount due, with no surcharge.
--   * The amount a client pays comes from the invoice, never from the browser.
--
-- The pay link is a capability. The server derives each invoice's token (an HMAC under its own secret); this
-- database keeps only the token's SHA-256, in a table no member can read, and answers the pay page through
-- pay_page(token), which returns one invoice's client-facing fields.

-- ───────────────────────────── types and tables ─────────────────────────────
create type public.payment_method as enum ('card', 'bank_transfer', 'check', 'wire', 'cash', 'trust_transfer');
create type public.payment_status as enum ('requires_payment_method', 'requires_action', 'processing', 'succeeded', 'failed');
create type public.payment_destination as enum ('operating', 'trust');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  method public.payment_method not null,
  status public.payment_status not null,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 999999999999),
  destination public.payment_destination not null default 'operating',
  -- The processor's fee. Only cards carry one, and it is always charged to operating.
  fee_cents bigint not null default 0 check (fee_cents >= 0),
  fee_account public.payment_destination not null default 'operating',
  received_on date not null,
  reference text check (reference is null or length(reference) <= 200),
  card_last4 text check (card_last4 is null or card_last4 ~ '^\d{4}$'),
  idempotency_key uuid not null,
  provider text check (provider is null or provider = 'simulated'),
  provider_id text unique,
  failure_message text check (failure_message is null or length(failure_message) <= 500),
  -- Bank transfers: the business day the money arrives.
  settles_on date,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  succeeded_at timestamptz,
  unique (workspace_id, idempotency_key),
  unique (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id),
  constraint payments_trust_transfer check (method <> 'trust_transfer' or destination = 'operating'),
  constraint payments_fee_from_operating check (fee_account = 'operating'),
  constraint payments_fee_card_only check (fee_cents = 0 or method = 'card'),
  constraint payments_provider_methods check ((provider is null) = (method not in ('card', 'bank_transfer')))
);
create index payments_invoice_idx on public.payments (invoice_id, workspace_id, created_at);
create index payments_workspace_idx on public.payments (workspace_id, created_at desc);
create index payments_created_by_idx on public.payments (created_by) where created_by is not null;
create index payments_settling_idx on public.payments (workspace_id, settles_on) where status = 'processing';

create table public.payment_provider_events (
  -- The processor's own event id: an event delivered twice is kept once.
  id text primary key check (length(id) between 1 and 200),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  payment_id uuid not null,
  type text not null check (type in (
    'payment_intent.processing', 'payment_intent.requires_action', 'payment_intent.succeeded', 'payment_intent.payment_failed'
  )),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  received_at timestamptz not null default now(),
  -- 'applied', or 'ignored' when it arrived after the payment had moved on.
  outcome text not null check (outcome in ('applied', 'ignored')),
  foreign key (payment_id, workspace_id) references public.payments (id, workspace_id) on delete cascade
);
create index payment_provider_events_payment_idx on public.payment_provider_events (payment_id, workspace_id);
create index payment_provider_events_workspace_idx on public.payment_provider_events (workspace_id);

create table public.invoice_pay_links (
  invoice_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  last_viewed_on date,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade
);
create index invoice_pay_links_invoice_idx on public.invoice_pay_links (invoice_id, workspace_id);
create index invoice_pay_links_workspace_idx on public.invoice_pay_links (workspace_id);
create index invoice_pay_links_created_by_idx on public.invoice_pay_links (created_by) where created_by is not null;

-- The timeline learns about payments and the pay page.
alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created'
));

alter table public.payments enable row level security;
alter table public.payment_provider_events enable row level security;
alter table public.invoice_pay_links enable row level security;
revoke all on public.payments from anon, authenticated;
revoke all on public.payment_provider_events from anon, authenticated;
revoke all on public.invoice_pay_links from anon, authenticated;
-- Payments are read by whoever sees their invoice; events and pay links only through the functions below.
grant select on public.payments to authenticated;
create policy payments_read on public.payments for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id))
);

-- ───────────────────────────── helpers ─────────────────────────────
create or replace function private.billing_server_only()
returns void language plpgsql set search_path = '' as $$
begin
  if coalesce(nullif(current_setting('role', true), ''), 'none') in ('anon', 'authenticated') then
    raise exception 'only the server runs this' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function private.billing_server_only() from public, anon;
grant execute on function private.billing_server_only() to authenticated, service_role;

-- n business days after d: Mondays to Fridays (holidays aren't known yet).
create or replace function private.add_business_days(d date, n integer)
returns date language plpgsql immutable set search_path = '' as $$
declare
  day date := d;
  left_ integer := n;
begin
  while left_ > 0 loop
    day := day + 1;
    if extract(isodow from day) < 6 then
      left_ := left_ - 1;
    end if;
  end loop;
  return day;
end;
$$;
revoke all on function private.add_business_days(date, integer) from public, anon;
grant execute on function private.add_business_days(date, integer) to authenticated, service_role;

-- What money on its way holds back on an invoice: it can't be paid twice over. A card payment that hasn't been
-- charged holds nothing; starting another ends it (payment_start).
create or replace function private.invoice_in_flight_cents(p_invoice uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount_cents), 0)::bigint from public.payments p
  where p.invoice_id = p_invoice and p.status = 'processing';
$$;
revoke all on function private.invoice_in_flight_cents(uuid) from public, anon;
grant execute on function private.invoice_in_flight_cents(uuid) to authenticated, service_role;

-- A succeeded payment counted on its invoice, once: what's paid and due, Paid at zero, and the timeline.
create or replace function private.count_payment(p public.payments, p_event text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p.invoice_id for update;
  perform set_config('spector.invoice_change', 'on', true);
  update public.invoices i set
    amount_paid_cents = i.amount_paid_cents + p.amount_cents,
    amount_due_cents = i.amount_due_cents - p.amount_cents,
    status = case when i.amount_due_cents - p.amount_cents <= 0 then 'paid'::public.invoice_status else i.status end,
    paid_at = case when i.amount_due_cents - p.amount_cents <= 0 then private.billing_now(i.workspace_id) else i.paid_at end,
    updated_at = now()
  where i.id = inv.id;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, p_event, (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'destination', p.destination,
                             'reference', p.reference, 'card_last4', p.card_last4));
end;
$$;
revoke all on function private.count_payment(public.payments, text) from public, anon;
grant execute on function private.count_payment(public.payments, text) to authenticated, service_role;

-- Stripe's standard card pricing, 2.9% + 30¢, rounded once (half up on whole cents).
create or replace function private.card_fee_cents(amount bigint)
returns bigint language sql immutable set search_path = '' as $$
  select (amount * 29 + 500) / 1000 + 30;
$$;
revoke all on function private.card_fee_cents(bigint) from public, anon;
grant execute on function private.card_fee_cents(bigint) to authenticated, service_role;

-- ───────────────────────────── recording by hand ─────────────────────────────
-- QuickBooks' Receive payment: a check, wire, cash or transfer from trust, in full or in part. The same key returns
-- the same payment. Into operating by default; into trust for an advance the firm hasn't earned yet.
create or replace function public.payment_record(p_invoice uuid, p_key uuid, p_fields jsonb)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  p public.payments;
  v_method public.payment_method;
  v_amount bigint;
  v_destination public.payment_destination;
  v_on date;
begin
  if p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'recording a payment takes a key and its fields' using errcode = 'check_violation';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  select * into p from public.payments x where x.workspace_id = inv.workspace_id and x.idempotency_key = p_key;
  if p.id is not null then
    if p.invoice_id <> inv.id then
      raise exception 'that key was used for another payment' using errcode = 'check_violation';
    end if;
    return p;
  end if;
  if inv.status not in ('open', 'uncollectible') then
    raise exception 'only an open or uncollectible invoice takes a payment' using errcode = 'check_violation';
  end if;
  begin
    v_method := (p_fields ->> 'method')::public.payment_method;
    v_amount := (p_fields ->> 'amount_cents')::bigint;
    v_destination := coalesce(nullif(p_fields ->> 'destination', ''), 'operating')::public.payment_destination;
    v_on := coalesce(nullif(p_fields ->> 'received_on', '')::date, private.billing_today(inv.workspace_id));
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'check the method, amount, destination and date' using errcode = 'check_violation';
  end;
  if v_method is null or v_method in ('card', 'bank_transfer') then
    raise exception 'cards and bank transfers come through the pay page' using errcode = 'check_violation';
  end if;
  if v_method = 'trust_transfer' and v_destination <> 'operating' then
    raise exception 'a transfer from trust pays an earned invoice into operating' using errcode = 'check_violation';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > inv.amount_due_cents - private.invoice_in_flight_cents(inv.id) then
    raise exception 'a payment is more than nothing and no more than is due' using errcode = 'check_violation';
  end if;
  if v_on > private.billing_today(inv.workspace_id) then
    raise exception 'a payment is recorded on the day it was received, not ahead' using errcode = 'check_violation';
  end if;
  insert into public.payments (workspace_id, invoice_id, method, status, amount_cents, destination, received_on, reference,
                               idempotency_key, created_by, succeeded_at)
  values (inv.workspace_id, inv.id, v_method, 'succeeded', v_amount, v_destination, v_on,
          nullif(btrim(coalesce(p_fields ->> 'reference', '')), ''), p_key, (select auth.uid()),
          private.billing_now(inv.workspace_id))
  returning * into p;
  perform private.count_payment(p, 'payment_recorded');
  return p;
end;
$$;
revoke all on function public.payment_record(uuid, uuid, jsonb) from public, anon;
grant execute on function public.payment_record(uuid, uuid, jsonb) to authenticated, service_role;

-- ───────────────────────────── the pay link ─────────────────────────────
-- The server hands in the SHA-256 of the token it derived; whoever sees the invoice may register it. A new hash
-- (the server's secret changed) replaces the old one.
create or replace function public.invoice_pay_link_register(p_invoice uuid, p_token_hash bytea)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  had boolean;
begin
  select * into inv from public.invoices i where i.id = p_invoice;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status = 'draft' then
    raise exception 'a draft has no payment link until it is finalized' using errcode = 'check_violation';
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'a pay link is kept as its SHA-256' using errcode = 'check_violation';
  end if;
  select exists (select 1 from public.invoice_pay_links l where l.invoice_id = inv.id) into had;
  insert into public.invoice_pay_links (invoice_id, workspace_id, token_hash, created_by)
  values (inv.id, inv.workspace_id, p_token_hash, (select auth.uid()))
  on conflict (invoice_id) do update set token_hash = excluded.token_hash
    where public.invoice_pay_links.token_hash is distinct from excluded.token_hash;
  if not had then
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (inv.id, inv.workspace_id, 'pay_link_created', (select auth.uid()), private.billing_now(inv.workspace_id), '{}'::jsonb);
  end if;
end;
$$;
revoke all on function public.invoice_pay_link_register(uuid, bytea) from public, anon;
grant execute on function public.invoice_pay_link_register(uuid, bytea) to authenticated, service_role;

create or replace function private.invoice_for_token(p_token text)
returns public.invoices language sql stable security definer set search_path = '' as $$
  select i.* from public.invoice_pay_links l join public.invoices i on i.id = l.invoice_id
  where p_token is not null and length(p_token) between 20 and 200 and l.token_hash = sha256(convert_to(p_token, 'UTF8'));
$$;
revoke all on function private.invoice_for_token(text) from public, anon;
grant execute on function private.invoice_for_token(text) to authenticated, service_role;

-- The pay page's read: one invoice's client-facing fields, or null for a link that isn't one. A void invoice says
-- so and nothing more. With p_viewed, opening it is on the timeline at most once a firm day.
create or replace function public.pay_page(p_token text, p_viewed boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  firm record;
  s public.billing_settings;
  today date;
begin
  perform private.billing_server_only();
  inv := private.invoice_for_token(p_token);
  if inv.id is null or inv.status = 'draft' then
    return null;
  end if;
  select w.name, w.timezone into firm from public.workspaces w where w.id = inv.workspace_id;
  if inv.status = 'void' then
    return jsonb_build_object('status', 'void', 'number', inv.number, 'firm_name', firm.name);
  end if;
  today := private.billing_today(inv.workspace_id);
  if p_viewed then
    update public.invoice_pay_links l set last_viewed_on = today
    where l.invoice_id = inv.id and l.last_viewed_on is distinct from today;
    if found then
      insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
      values (inv.id, inv.workspace_id, 'viewed', null, private.billing_now(inv.workspace_id), '{}'::jsonb);
    end if;
  end if;
  select * into s from public.billing_settings b where b.workspace_id = inv.workspace_id;
  return jsonb_build_object(
    'status', inv.status,
    'number', inv.number,
    'firm_name', firm.name,
    'client_name', (select c.name from public.clients c where c.id = inv.client_id),
    'matter_name', (select m.name from public.matters m where m.id = inv.matter_id),
    'matter_number', (select m.number from public.matters m where m.id = inv.matter_id),
    'issued_on', inv.issued_on,
    'due_on', inv.due_on,
    'past_due', inv.status = 'open' and inv.due_on < today,
    'bill_to', inv.bill_to,
    'memo', inv.memo,
    'footer', inv.footer,
    'payment_instructions', s.payment_instructions,
    'time_increment_minutes', s.time_increment_minutes,
    'time_zone', coalesce(firm.timezone, 'UTC'),
    'subtotal_cents', inv.subtotal_cents,
    'discount_cents', inv.discount_cents,
    'tax_cents', inv.tax_cents,
    'total_cents', inv.total_cents,
    'amount_paid_cents', inv.amount_paid_cents,
    'amount_due_cents', inv.amount_due_cents,
    'processing_cents', private.invoice_in_flight_cents(inv.id),
    'has_pdf', inv.pdf_path is not null,
    'paid_at', inv.paid_at,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', l.kind, 'entry_date', l.entry_date, 'timekeeper_name', l.timekeeper_name, 'description', l.description,
        'minutes', l.minutes, 'quantity', l.quantity, 'rate_cents', l.rate_cents, 'amount_cents', l.amount_cents
      ) order by l.position)
      from public.invoice_lines l where l.invoice_id = inv.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'method', p.method, 'status', p.status, 'amount_cents', p.amount_cents, 'received_on', p.received_on,
        'card_last4', p.card_last4, 'settles_on', p.settles_on
      ) order by p.created_at)
      from public.payments p where p.invoice_id = inv.id and p.status in ('succeeded', 'processing')), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.pay_page(text, boolean) from public, anon;
grant execute on function public.pay_page(text, boolean) to authenticated, service_role;

-- The stored PDF behind a pay link, for Download invoice.
create or replace function public.pay_page_pdf(p_token text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  perform private.billing_server_only();
  inv := private.invoice_for_token(p_token);
  if inv.id is null or inv.status in ('draft', 'void') then
    return null;
  end if;
  return inv.pdf_path;
end;
$$;
revoke all on function public.pay_page_pdf(text) from public, anon;
grant execute on function public.pay_page_pdf(text) to authenticated, service_role;

-- ───────────────────────────── the processor ─────────────────────────────
-- A payment the pay page starts: for the amount due less anything in flight, as the database has it. Cards wait for
-- their number; a bank transfer is processing at once and settles three business days on. The same key returns the
-- same payment, so a retried request starts nothing new.
create or replace function public.payment_start(p_token text, p_method public.payment_method, p_key uuid)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  p public.payments;
  v_amount bigint;
  today date;
begin
  perform private.billing_server_only();
  inv := private.invoice_for_token(p_token);
  if inv.id is null then
    raise exception 'that payment link is not one' using errcode = 'foreign_key_violation';
  end if;
  if p_key is null then
    raise exception 'a payment takes a key' using errcode = 'check_violation';
  end if;
  perform 1 from public.invoices i where i.id = inv.id for update;
  select * into p from public.payments x where x.workspace_id = inv.workspace_id and x.idempotency_key = p_key;
  if p.id is not null then
    if p.invoice_id <> inv.id then
      raise exception 'that key was used for another payment' using errcode = 'check_violation';
    end if;
    return p;
  end if;
  select * into inv from public.invoices i where i.id = inv.id;
  if inv.status not in ('open', 'uncollectible') then
    raise exception 'this invoice can no longer be paid' using errcode = 'check_violation';
  end if;
  if p_method not in ('card', 'bank_transfer') then
    raise exception 'the pay page takes a card or a bank transfer' using errcode = 'check_violation';
  end if;
  -- A card payment that was started and left (a closed tab at the bank's step) is ended here, so it never holds
  -- the invoice. Only money on its way (processing) does.
  update public.payments x set status = 'failed', failure_message = 'The payment was not completed.'
  where x.invoice_id = inv.id and x.status in ('requires_payment_method', 'requires_action');
  v_amount := inv.amount_due_cents - private.invoice_in_flight_cents(inv.id);
  if v_amount <= 0 then
    raise exception 'a payment for this invoice is already processing' using errcode = 'check_violation';
  end if;
  today := private.billing_today(inv.workspace_id);
  insert into public.payments (workspace_id, invoice_id, method, status, amount_cents, destination, received_on, idempotency_key,
                               provider, provider_id, settles_on)
  values (inv.workspace_id, inv.id, p_method,
          case when p_method = 'bank_transfer' then 'processing'::public.payment_status else 'requires_payment_method'::public.payment_status end,
          v_amount, 'operating', today, p_key, 'simulated', 'pi_sim_' || replace(gen_random_uuid()::text, '-', ''),
          case when p_method = 'bank_transfer' then private.add_business_days(today, 3) end)
  returning * into p;
  if p_method = 'bank_transfer' then
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (inv.id, inv.workspace_id, 'payment_processing', null, private.billing_now(inv.workspace_id),
            jsonb_build_object('payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'settles_on', p.settles_on));
  end if;
  return p;
end;
$$;
revoke all on function public.payment_start(text, public.payment_method, uuid) from public, anon;
grant execute on function public.payment_start(text, public.payment_method, uuid) to authenticated, service_role;

-- One event from the processor, by its id: kept once, and applied once if the payment can still move that way.
-- Returns 'applied', 'duplicate' (seen before) or 'ignored' (the payment had already moved on).
create or replace function public.payment_apply_event(p_event_id text, p_type text, p_provider_id text, p_payload jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  v_outcome text := 'ignored';
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  perform private.billing_server_only();
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  select * into p from public.payments x where x.provider_id = p_provider_id for update;
  if p.id is null then
    raise exception 'no payment has that processor id' using errcode = 'foreign_key_violation';
  end if;
  -- The same event delivered twice at once: the second waited on the payment and finds the first's record.
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  if p_type = 'payment_intent.requires_action' and p.status = 'requires_payment_method' then
    update public.payments x set status = 'requires_action' where x.id = p.id;
    v_outcome := 'applied';
  elsif p_type = 'payment_intent.processing' and p.status in ('requires_payment_method', 'requires_action') then
    update public.payments x set status = 'processing' where x.id = p.id;
    v_outcome := 'applied';
  elsif p_type = 'payment_intent.succeeded' and p.status in ('requires_payment_method', 'requires_action', 'processing') then
    update public.payments x set
      status = 'succeeded',
      succeeded_at = private.billing_now(p.workspace_id),
      received_on = private.billing_today(p.workspace_id),
      card_last4 = case when x.method = 'card' and (v_payload ->> 'last4') ~ '^\d{4}$' then v_payload ->> 'last4' else x.card_last4 end,
      fee_cents = case when x.method = 'card' then private.card_fee_cents(x.amount_cents) else 0 end
    where x.id = p.id returning * into p;
    perform private.count_payment(p, 'payment_succeeded');
    v_outcome := 'applied';
  elsif p_type = 'payment_intent.payment_failed' and p.status in ('requires_payment_method', 'requires_action', 'processing') then
    update public.payments x set
      status = 'failed',
      failure_message = left(coalesce(nullif(v_payload ->> 'message', ''), 'The payment failed.'), 500),
      card_last4 = case when x.method = 'card' and (v_payload ->> 'last4') ~ '^\d{4}$' then v_payload ->> 'last4' else x.card_last4 end
    where x.id = p.id returning * into p;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (p.invoice_id, p.workspace_id, 'payment_failed', null, private.billing_now(p.workspace_id),
            jsonb_build_object('payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'message', p.failure_message,
                               'card_last4', p.card_last4));
    v_outcome := 'applied';
  end if;
  insert into public.payment_provider_events (id, workspace_id, payment_id, type, payload, outcome)
  values (p_event_id, p.workspace_id, p.id, p_type, v_payload, v_outcome);
  return v_outcome;
end;
$$;
revoke all on function public.payment_apply_event(text, text, text, jsonb) from public, anon;
grant execute on function public.payment_apply_event(text, text, text, jsonb) to authenticated, service_role;

-- Bank transfers whose day has come on their firm's clock: the server asks the processor to settle each.
create or replace function public.payments_to_settle(p_workspace uuid default null)
returns table (id uuid, provider_id text, workspace_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.billing_server_only();
  return query
    select p.id, p.provider_id, p.workspace_id from public.payments p
    where p.status = 'processing' and p.method = 'bank_transfer'
      and (p_workspace is null or p.workspace_id = p_workspace)
      and p.settles_on <= private.billing_today(p.workspace_id)
    order by p.settles_on, p.created_at;
end;
$$;
revoke all on function public.payments_to_settle(uuid) from public, anon;
grant execute on function public.payments_to_settle(uuid) to authenticated, service_role;

-- ───────────────────────────── the simulated clock ─────────────────────────────
-- Stripe's test clocks: the firm's billing "now" moves forward, never back. The server's call only: it checks
-- that the member is an admin and that this is a development database before it gets here.
create or replace function public.billing_advance_clock(p_workspace uuid, p_seconds bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v bigint;
begin
  perform private.billing_server_only();
  if p_seconds is null or p_seconds <= 0 or p_seconds > 400 * 86400 then
    raise exception 'the clock moves forward, up to 400 days at a time' using errcode = 'check_violation';
  end if;
  update public.billing_settings s set clock_offset_seconds = s.clock_offset_seconds + p_seconds, updated_at = now()
  where s.workspace_id = p_workspace returning s.clock_offset_seconds into v;
  return v;
end;
$$;
revoke all on function public.billing_advance_clock(uuid, bigint) from public, anon;
grant execute on function public.billing_advance_clock(uuid, bigint) to authenticated, service_role;

-- ───────────────────────────── guards ─────────────────────────────
-- An invoice with money on its way (a bank transfer processing, a card waiting for authentication) isn't voided.
create or replace function private.refuse_void_in_flight()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'void' and old.status <> 'void' and private.invoice_in_flight_cents(new.id) > 0 then
    raise exception 'a payment on this invoice is still processing' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_void_in_flight() from public;
create trigger invoices_refuse_void_in_flight
  before update of status on public.invoices
  for each row execute function private.refuse_void_in_flight();

-- The timeline already writes the firm's audit log (20261224005350_invoices_core.sql); it learns to say what the
-- new rows mean. Still no amounts or line text there: those stay behind the invoice.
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
      when 'payment_recorded' then 'Recorded a payment on invoice ' || label
      when 'payment_processing' then 'A bank transfer started on invoice ' || label
      when 'payment_succeeded' then 'Received a payment on invoice ' || label
      when 'payment_failed' then 'A payment failed on invoice ' || label
      when 'viewed' then 'The client opened invoice ' || label
      when 'pay_link_created' then 'Made a payment link for invoice ' || label
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;
revoke all on function private.audit_invoice_event() from public;

-- ───────────────────────────── attempt limits for a pay link ─────────────────────────────
-- The pay page counts payment attempts per address and per link. A link's bucket is `pay:link:<hash>`: one more
-- kind beside the sign-in ones.
alter table public.auth_attempt_counts drop constraint auth_attempt_counts_bucket_check;
alter table public.auth_attempt_counts
  add constraint auth_attempt_counts_bucket_check check (bucket ~ '^[a-z_]{1,24}:(ip|email|email_ip|firm|member|link):[0-9a-f]{64}$');
