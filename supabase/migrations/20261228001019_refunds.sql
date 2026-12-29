-- M5 Invoicing, Slice 4b: refunds, and credit notes on paid invoices.
--
-- What the database keeps true:
--
-- 1. A refund gives back money from one payment, never more than is left of it. An invoice's amount paid is what it
--    received less what went back, so every cent of it is still paid, credited or due.
-- 2. A refund says what happens to the bill: the invoice is owed again (refund_create), or a credit note takes the same
--    money off it in the same step (credit_note_issue).
-- 3. It leaves the account the payment went into. A transfer from trust goes back to trust. The card's fee stays the firm's.
-- 4. It is written before it is sent, under the invoice's lock, and counts from then: one the processor or the client's
--    bank refuses is still the client's money, and is sent another way.
-- 5. Who may: whoever may issue a credit note (private.can_credit).

-- ───────────────────────────── tables ─────────────────────────────
alter table public.payments
  add column refunded_cents bigint not null default 0,
  add constraint payments_refunded check (refunded_cents between 0 and amount_cents and (refunded_cents = 0 or status = 'succeeded'));
-- What a credit note gave back of money already received. One that did stands: the money has gone.
alter table public.credit_notes
  add column refunded_cents bigint not null default 0,
  add constraint credit_notes_refunded check (refunded_cents between 0 and total_cents);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  payment_id uuid not null,
  credit_note_id uuid,
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  -- pending: with the processor, or about to be. failed: refused, and still to be sent another way.
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  -- How it goes back: as the payment came, until a refused one is sent another way.
  method public.payment_method not null,
  -- The account the payment went into, which it leaves; and whether it returns to the client's money in trust.
  from_account public.payment_destination not null,
  to_trust boolean not null default false,
  -- The firm's own record: never shown to the client.
  reason text check (reason is null or length(btrim(reason)) between 1 and 500),
  reference text check (reference is null or length(reference) <= 200),
  refunded_on date not null,
  idempotency_key uuid not null,
  provider text check (provider is null or provider = 'simulated'),
  provider_id text unique,
  -- Bank transfers: the business day it arrives. Empty until the processor has it.
  settles_on date,
  failure_message text check (failure_message is null or length(failure_message) <= 500),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  succeeded_at timestamptz,
  unique (workspace_id, idempotency_key, payment_id),
  unique (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  foreign key (payment_id, workspace_id) references public.payments (id, workspace_id) on delete cascade,
  foreign key (credit_note_id, workspace_id) references public.credit_notes (id, workspace_id) on delete cascade,
  constraint refunds_provider check ((provider is null) = (provider_id is null) and (status = 'succeeded' or provider is not null))
);
create index refunds_invoice_idx on public.refunds (invoice_id, workspace_id, created_at);
create index refunds_payment_idx on public.refunds (payment_id, workspace_id);
create index refunds_credit_note_idx on public.refunds (credit_note_id, workspace_id) where credit_note_id is not null;
create index refunds_created_by_idx on public.refunds (created_by) where created_by is not null;
create index refunds_working_idx on public.refunds (workspace_id, settles_on) where status = 'pending';

alter table public.refunds enable row level security;
revoke all on public.refunds from anon, authenticated;
grant select on public.refunds to authenticated;
create policy refunds_read on public.refunds for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id)));

alter table public.payment_provider_events drop constraint payment_provider_events_type_check;
alter table public.payment_provider_events add constraint payment_provider_events_type_check check (type in (
  'payment_intent.processing', 'payment_intent.requires_action', 'payment_intent.succeeded', 'payment_intent.payment_failed',
  'refund.updated', 'refund.failed'
));

alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created',
  'approval_requested', 'approved', 'approval_returned', 'line_moved', 'line_split', 'repriced',
  'sent', 'reminder_sent', 'receipt_sent', 'email_failed', 'reminders_paused', 'reminders_resumed',
  'revised', 'credit_note_issued', 'credit_note_voided', 'credit_note_sent',
  'refunded', 'refund_succeeded', 'refund_failed', 'refund_recorded', 'refund_sent'
));

alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox
  add column refund_id uuid,
  add constraint email_outbox_kind_check check (kind in ('invoice', 'reminder', 'receipt', 'credit_note', 'refund')),
  add constraint email_outbox_refund_check check ((kind = 'refund') = (refund_id is not null)),
  add constraint email_outbox_refund_fk foreign key (refund_id, workspace_id) references public.refunds (id, workspace_id) on delete cascade;
create index email_outbox_refund_idx on public.email_outbox (refund_id, workspace_id) where refund_id is not null;

-- ───────────────────────────── refunding ─────────────────────────────
-- Gives money back from an invoice's payments. p_refunds: [{payment_id, amount_cents, reference}], each payment once. Card
-- and bank payments wait for the processor (pending); a check, wire, cash or transfer from trust is sent by the firm, and
-- recorded as sent. Returns what was given back in all. Both callers have locked the invoice, and take it off what was paid
-- in one step with whatever else changes: what is due never passes through an amount nobody owes, which would end a card
-- payment the client is partway through. Only inside a state change: on its own it would leave the invoice behind.
create or replace function private.refund_payments(p_invoice uuid, p_key uuid, p_refunds jsonb, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  p public.payments;
  r public.refunds;
  x record;
  v_total bigint := 0;
  online boolean;
begin
  if not private.invoice_change_allowed() then
    raise exception 'refund_create refunds a payment' using errcode = 'insufficient_privilege';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.can_credit(inv.id) then
    raise exception 'the matter''s lead attorney, an admin or the owner refunds a payment' using errcode = 'SP403';
  end if;
  if p_key is null or p_refunds is null or jsonb_typeof(p_refunds) <> 'array' or jsonb_array_length(p_refunds) not between 1 and 100 then
    raise exception 'a refund names its payments' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.refunds e where e.workspace_id = inv.workspace_id and e.idempotency_key = p_key) then
    raise exception 'that key was used for another refund' using errcode = 'check_violation';
  end if;
  begin
    if (select count(distinct (e ->> 'payment_id')::uuid) from jsonb_array_elements(p_refunds) e) <> jsonb_array_length(p_refunds)
       or exists (select 1 from jsonb_array_elements(p_refunds) e
                  where coalesce((e ->> 'amount_cents')::bigint, 0) < 1 or length(coalesce(e ->> 'reference', '')) > 200) then
      raise exception 'a refund names each payment once, for more than nothing' using errcode = 'check_violation';
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'check the refund''s payments and amounts' using errcode = 'check_violation';
  end;
  -- One order, so two refunds of the same payments can't wait on each other.
  for x in select (e ->> 'payment_id')::uuid as payment_id, (e ->> 'amount_cents')::bigint as cents, nullif(btrim(coalesce(e ->> 'reference', '')), '') as reference
           from jsonb_array_elements(p_refunds) e order by 1 loop
    select * into p from public.payments y where y.id = x.payment_id and y.invoice_id = inv.id for update;
    if p.id is null or p.status <> 'succeeded' then
      raise exception 'only a payment this invoice received is refunded' using errcode = 'check_violation';
    end if;
    if x.cents > p.amount_cents - p.refunded_cents then
      raise exception 'a refund is no more than is left of its payment' using errcode = 'check_violation';
    end if;
    online := p.provider is not null;
    update public.payments y set refunded_cents = y.refunded_cents + x.cents where y.id = p.id;
    insert into public.refunds (workspace_id, invoice_id, payment_id, amount_cents, status, method, from_account, to_trust, reason, reference,
                                refunded_on, idempotency_key, provider, provider_id, created_by, succeeded_at)
    values (inv.workspace_id, inv.id, p.id, x.cents, case when online then 'pending' else 'succeeded' end, p.method, p.destination,
            p.method = 'trust_transfer', nullif(btrim(coalesce(p_reason, '')), ''), case when not online then x.reference end,
            private.billing_today(inv.workspace_id), p_key, p.provider,
            case when online then 're_sim_' || replace(gen_random_uuid()::text, '-', '') end, (select auth.uid()),
            case when not online then private.billing_now(inv.workspace_id) end)
    returning * into r;
    v_total := v_total + x.cents;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (inv.id, inv.workspace_id, 'refunded', (select auth.uid()), private.billing_now(inv.workspace_id),
            jsonb_strip_nulls(jsonb_build_object('refund_id', r.id, 'payment_id', p.id, 'amount_cents', r.amount_cents, 'method', r.method,
                                                'card_last4', p.card_last4, 'from_account', r.from_account, 'to_trust', r.to_trust,
                                                'reference', r.reference, 'reason', r.reason)));
  end loop;
  return v_total;
end;
$$;
revoke all on function private.refund_payments(uuid, uuid, jsonb, text) from public, anon;
grant execute on function private.refund_payments(uuid, uuid, jsonb, text) to authenticated, service_role;

-- Refunds payments the client still owes for: the invoice is owed again by that much. p_fields: a reason, for the firm,
-- and refunds. The same key returns the same refunds.
create or replace function public.refund_create(p_invoice uuid, p_key uuid, p_fields jsonb)
returns setof public.refunds language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  v_refunded bigint;
begin
  if p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'a refund takes a key and its fields' using errcode = 'check_violation';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.can_credit(inv.id) then
    raise exception 'the matter''s lead attorney, an admin or the owner refunds a payment' using errcode = 'SP403';
  end if;
  if exists (select 1 from public.refunds r where r.workspace_id = inv.workspace_id and r.idempotency_key = p_key
             and (r.invoice_id <> inv.id or r.credit_note_id is not null)) then
    raise exception 'that key was used for another refund' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.refunds r where r.workspace_id = inv.workspace_id and r.idempotency_key = p_key) then
    if length(btrim(coalesce(p_fields ->> 'reason', ''))) not between 1 and 500 then
      raise exception 'a refund takes a reason of up to 500 characters' using errcode = 'check_violation';
    end if;
    perform set_config('spector.invoice_change', 'on', true);
    v_refunded := private.refund_payments(inv.id, p_key, p_fields -> 'refunds', p_fields ->> 'reason');
    update public.invoices i set
      amount_paid_cents = i.amount_paid_cents - v_refunded,
      amount_due_cents = i.amount_due_cents + v_refunded,
      status = case when i.status = 'paid' then private.invoice_reopens_as(i.id) else i.status end,
      paid_at = null,
      updated_at = now()
    where i.id = inv.id;
    perform set_config('spector.invoice_change', '', true);
  end if;
  return query select r.* from public.refunds r
    where r.workspace_id = inv.workspace_id and r.invoice_id = inv.id and r.idempotency_key = p_key order by r.created_at, r.id;
end;
$$;
revoke all on function public.refund_create(uuid, uuid, jsonb) from public, anon;
grant execute on function public.refund_create(uuid, uuid, jsonb) to authenticated, service_role;

-- A refund the processor couldn't make, sent another way: how, with its number and day.
create or replace function public.refund_record_sent(p_refund uuid, p_fields jsonb)
returns public.refunds language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  r public.refunds;
  v_method public.payment_method;
  v_on date;
begin
  select i.* into inv from public.invoices i where i.id = (select x.invoice_id from public.refunds x where x.id = p_refund) for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'refund not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.can_credit(inv.id) then
    raise exception 'the matter''s lead attorney, an admin or the owner records a refund' using errcode = 'SP403';
  end if;
  select * into r from public.refunds x where x.id = p_refund for update;
  if r.status <> 'failed' then
    raise exception 'only a refund that did not go through is sent another way' using errcode = 'check_violation';
  end if;
  begin
    v_method := (p_fields ->> 'method')::public.payment_method;
    v_on := coalesce(nullif(p_fields ->> 'sent_on', '')::date, private.billing_today(inv.workspace_id));
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'check the method and date' using errcode = 'check_violation';
  end;
  if v_method is null or v_method not in ('check', 'wire', 'cash') then
    raise exception 'a refund is sent by check, wire or cash' using errcode = 'check_violation';
  end if;
  if v_on > private.billing_today(inv.workspace_id) or v_on < r.refunded_on then
    raise exception 'a refund is recorded on the day it was sent' using errcode = 'check_violation';
  end if;
  if length(coalesce(p_fields ->> 'reference', '')) > 200 then
    raise exception 'a reference is up to 200 characters' using errcode = 'check_violation';
  end if;
  update public.refunds x set status = 'succeeded', method = v_method, reference = nullif(btrim(coalesce(p_fields ->> 'reference', '')), ''),
    refunded_on = v_on, succeeded_at = private.billing_now(inv.workspace_id)
  where x.id = r.id returning * into r;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'refund_recorded', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_strip_nulls(jsonb_build_object('refund_id', r.id, 'payment_id', r.payment_id, 'amount_cents', r.amount_cents, 'method', r.method,
                                              'reference', r.reference)));
  return r;
end;
$$;
revoke all on function public.refund_record_sent(uuid, jsonb) from public, anon;
grant execute on function public.refund_record_sent(uuid, jsonb) to authenticated, service_role;

-- What the processor says about a refund, applied once by the event's id. Pending gives it its day; a failure can come
-- after a success, as the client's bank sends it back.
create or replace function public.refund_apply_event(p_event_id text, p_type text, p_provider_id text, p_payload jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.refunds;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_outcome text := 'ignored';
  v_accepted boolean := false;
  v_to jsonb;
begin
  perform private.billing_server_only();
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  perform 1 from public.invoices i where i.id = (select x.invoice_id from public.refunds x where x.provider_id = p_provider_id) for update;
  select * into r from public.refunds x where x.provider_id = p_provider_id for update;
  if r.id is null then
    raise exception 'no refund has that processor id' using errcode = 'foreign_key_violation';
  end if;
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  if p_type = 'refund.updated' and v_payload ->> 'status' = 'pending' and r.status = 'pending' and r.settles_on is null then
    update public.refunds x set settles_on = private.add_business_days(private.billing_today(r.workspace_id), 3) where x.id = r.id;
    v_accepted := true;
    v_outcome := 'applied';
  elsif p_type = 'refund.updated' and v_payload ->> 'status' = 'succeeded' and r.status = 'pending' then
    v_accepted := r.settles_on is null;
    update public.refunds x set status = 'succeeded', succeeded_at = private.billing_now(r.workspace_id) where x.id = r.id;
    if r.settles_on is not null then
      insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
      values (r.invoice_id, r.workspace_id, 'refund_succeeded', null, private.billing_now(r.workspace_id),
              jsonb_build_object('refund_id', r.id, 'payment_id', r.payment_id, 'amount_cents', r.amount_cents, 'method', r.method));
    end if;
    v_outcome := 'applied';
  -- One the firm has since sent another way (no longer the payment's own method) is settled.
  elsif p_type = 'refund.failed' and (r.status = 'pending' or (r.status = 'succeeded' and r.method in ('card', 'bank_transfer'))) then
    update public.refunds x set status = 'failed', succeeded_at = null,
      failure_message = left(coalesce(nullif(v_payload ->> 'message', ''), 'The refund did not go through.'), 500)
    where x.id = r.id returning * into r;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (r.invoice_id, r.workspace_id, 'refund_failed', null, private.billing_now(r.workspace_id),
            jsonb_build_object('refund_id', r.id, 'payment_id', r.payment_id, 'amount_cents', r.amount_cents, 'method', r.method, 'message', r.failure_message));
    v_outcome := 'applied';
  end if;
  -- As a receipt: once the processor has it, the client is told. What the firm sends itself, it says itself.
  if v_accepted then
    v_to := private.invoice_recipients_json(r.invoice_id, 'to');
    if jsonb_array_length(v_to) > 0 then
      insert into public.email_outbox (workspace_id, invoice_id, kind, refund_id, payment_id, amount_cents, to_recipients, dedupe_key)
      values (r.workspace_id, r.invoice_id, 'refund', r.id, r.payment_id, r.amount_cents, v_to, 'refund:' || r.id)
      on conflict (dedupe_key) do nothing;
    end if;
  end if;
  insert into public.payment_provider_events (id, workspace_id, payment_id, type, payload, outcome)
  values (p_event_id, r.workspace_id, r.payment_id, p_type, v_payload, v_outcome);
  return v_outcome;
end;
$$;
revoke all on function public.refund_apply_event(text, text, text, jsonb) from public, anon;
grant execute on function public.refund_apply_event(text, text, text, jsonb) to authenticated, service_role;

-- The refunds the billing run works on: ones the processor doesn't have yet, and bank refunds whose day has come.
create or replace function public.refunds_to_work(p_workspace uuid default null)
returns table (provider_id text, unsent boolean, method public.payment_method, card_last4 text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.billing_server_only();
  return query
    select r.provider_id, r.settles_on is null, r.method, p.card_last4
    from public.refunds r join public.payments p on p.id = r.payment_id
    where r.status = 'pending' and (p_workspace is null or r.workspace_id = p_workspace)
      and (r.settles_on is null or r.settles_on <= private.billing_today(r.workspace_id))
    order by r.created_at, r.id;
end;
$$;
revoke all on function public.refunds_to_work(uuid) from public, anon;
grant execute on function public.refunds_to_work(uuid) to authenticated, service_role;

-- ───────────────────────────── credit notes ─────────────────────────────
-- As 20261228001016's, and on a paid invoice too: `refunds` gives back what the credit takes past what is owed.
create or replace function public.credit_note_issue(p_invoice uuid, p_key uuid, p_fields jsonb)
returns public.credit_notes language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  cn public.credit_notes;
  v_lines jsonb := p_fields -> 'lines';
  v_reason text := p_fields ->> 'reason';
  v_note text := nullif(btrim(coalesce(p_fields ->> 'note', '')), '');
  v_total bigint;
  v_seq integer;
  v_refunds jsonb := coalesce(p_fields -> 'refunds', '[]'::jsonb);
  v_refunded bigint := 0;
begin
  if p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' or v_lines is null or jsonb_typeof(v_lines) <> 'array'
     or jsonb_array_length(v_lines) not between 1 and 500 then
    raise exception 'a credit note takes a key, a reason and up to 500 lines' using errcode = 'check_violation';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.can_credit(inv.id) then
    raise exception 'the matter''s lead attorney, an admin or the owner issues a credit note' using errcode = 'SP403';
  end if;
  select * into cn from public.credit_notes n where n.workspace_id = inv.workspace_id and n.idempotency_key = p_key;
  if cn.id is not null then
    if cn.invoice_id <> inv.id then
      raise exception 'that key was used for another credit note' using errcode = 'check_violation';
    end if;
    return cn;
  end if;
  if jsonb_typeof(v_refunds) <> 'array' then
    raise exception 'a refund names its payments' using errcode = 'check_violation';
  end if;
  if inv.status not in ('open', 'uncollectible') and (inv.status <> 'paid' or jsonb_array_length(v_refunds) = 0) then
    raise exception 'only an open or uncollectible invoice takes a credit note' using errcode = 'check_violation';
  end if;
  if v_reason is null or v_reason not in ('billing_error', 'courtesy', 'duplicate', 'other') then
    raise exception 'a credit note gives one of its reasons' using errcode = 'check_violation';
  end if;
  if length(v_note) > 1000 then
    raise exception 'a note is up to 1,000 characters' using errcode = 'check_violation';
  end if;
  begin
    if exists (select 1 from jsonb_array_elements(v_lines) x
               where coalesce((x ->> 'amount_cents')::bigint, 0) not between 1 and 9999999999) then
      raise exception 'each credit is for more than nothing' using errcode = 'check_violation';
    end if;
    if exists (select 1 from jsonb_array_elements(v_lines) x where nullif(x ->> 'invoice_line_id', '') is not null
               and not exists (select 1 from public.invoice_lines l where l.invoice_id = inv.id and l.id = (x ->> 'invoice_line_id')::uuid)) then
      raise exception 'a credit is for one of this invoice''s lines, or another amount' using errcode = 'check_violation';
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'check the credit note''s lines' using errcode = 'check_violation';
  end;
  if exists (select 1 from jsonb_array_elements(v_lines) x where nullif(x ->> 'invoice_line_id', '') is null
             and length(btrim(coalesce(x ->> 'description', ''))) not between 1 and 2000) then
    raise exception 'another amount says what it is for' using errcode = 'check_violation';
  end if;
  -- A line gives back no more than it charged, over every credit note that stands.
  if exists (
    select 1 from (select (x ->> 'invoice_line_id')::uuid as line, sum((x ->> 'amount_cents')::bigint) as cents
                   from jsonb_array_elements(v_lines) x where nullif(x ->> 'invoice_line_id', '') is not null group by 1) want
    join public.invoice_lines l on l.id = want.line
    where want.cents + coalesce((select sum(cl.amount_cents) from public.credit_note_lines cl
                                 join public.credit_notes n on n.id = cl.credit_note_id
                                 where cl.invoice_line_id = l.id and n.status = 'issued'), 0) > l.amount_cents
  ) then
    raise exception 'a credit is no more than the line it is for charged' using errcode = 'check_violation';
  end if;
  select sum((x ->> 'amount_cents')::bigint) into v_total from jsonb_array_elements(v_lines) x;
  if jsonb_array_length(v_refunds) = 0 and exists (select 1 from public.refunds r where r.workspace_id = inv.workspace_id and r.idempotency_key = p_key) then
    raise exception 'that key was used for a refund' using errcode = 'check_violation';
  end if;
  -- What goes back would be owed again; the credit takes it, and as much of what is owed as is left of it, off for good.
  if jsonb_array_length(v_refunds) > 0 then
    perform set_config('spector.invoice_change', 'on', true);
    v_refunded := private.refund_payments(inv.id, p_key, v_refunds, null);
    perform set_config('spector.invoice_change', '', true);
    if v_refunded > v_total then
      raise exception 'a credit note refunds no more than it credits' using errcode = 'check_violation';
    end if;
  end if;
  if v_total - v_refunded > inv.amount_due_cents - private.invoice_in_flight_cents(inv.id) then
    raise exception 'a credit note is for no more than is owed' using errcode = 'check_violation';
  end if;

  select coalesce(max(n.sequence), 0) + 1 into v_seq from public.credit_notes n where n.invoice_id = inv.id;
  perform set_config('spector.invoice_change', 'on', true);
  insert into public.credit_notes (workspace_id, invoice_id, sequence, number, reason, note, total_cents, refunded_cents, issued_on, issued_by,
                                   issued_at, idempotency_key)
  values (inv.workspace_id, inv.id, v_seq,
          inv.number || '-CN-' || case when v_seq < 100 then lpad(v_seq::text, 2, '0') else v_seq::text end,
          v_reason, v_note, v_total, v_refunded, private.billing_today(inv.workspace_id), (select auth.uid()),
          private.billing_now(inv.workspace_id), p_key)
  returning * into cn;
  update public.refunds r set credit_note_id = cn.id where r.workspace_id = inv.workspace_id and r.idempotency_key = p_key and r.invoice_id = inv.id;
  insert into public.credit_note_lines (credit_note_id, workspace_id, position, invoice_line_id, description, amount_cents)
  select cn.id, inv.workspace_id, (x.ord - 1)::int, l.id,
         coalesce(nullif(btrim(l.description), ''), nullif(btrim(coalesce(x.line ->> 'description', '')), ''), 'Invoice line'),
         (x.line ->> 'amount_cents')::bigint
  from jsonb_array_elements(v_lines) with ordinality as x(line, ord)
  left join public.invoice_lines l on l.id = nullif(x.line ->> 'invoice_line_id', '')::uuid and l.invoice_id = inv.id;
  update public.invoices i set
    credited_cents = i.credited_cents + v_total,
    amount_paid_cents = i.amount_paid_cents - v_refunded,
    amount_due_cents = i.amount_due_cents + v_refunded - v_total,
    status = case when i.amount_due_cents + v_refunded = v_total then 'paid'::public.invoice_status else i.status end,
    -- One already paid keeps its day.
    paid_at = case when i.amount_due_cents + v_refunded = v_total then coalesce(i.paid_at, private.billing_now(i.workspace_id)) else i.paid_at end,
    updated_at = now()
  where i.id = inv.id;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'credit_note_issued', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('credit_note_id', cn.id, 'number', cn.number, 'amount_cents', cn.total_cents, 'reason', cn.reason,
                             'refunded_cents', nullif(cn.refunded_cents, 0)));
  return cn;
end;
$$;

-- As 20261228001016's, but not one that refunded money.
create or replace function public.credit_note_void(p_credit_note uuid, p_reason text)
returns public.credit_notes language plpgsql security definer set search_path = '' as $$
declare
  cn public.credit_notes;
begin
  cn := private.credit_note_for_member(p_credit_note);
  if not private.can_credit(cn.invoice_id) then
    raise exception 'the matter''s lead attorney, an admin or the owner voids a credit note' using errcode = 'SP403';
  end if;
  if cn.status <> 'issued' then
    raise exception 'this credit note is already void' using errcode = 'check_violation';
  end if;
  if cn.refunded_cents > 0 then
    raise exception 'a credit note that refunded money is not voided' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'voiding takes a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  perform set_config('spector.invoice_change', 'on', true);
  update public.credit_notes n set status = 'void', voided_by = (select auth.uid()), voided_at = private.billing_now(cn.workspace_id),
    void_reason = btrim(p_reason)
  where n.id = cn.id returning * into cn;
  update public.invoices i set
    credited_cents = i.credited_cents - cn.total_cents,
    amount_due_cents = i.amount_due_cents + cn.total_cents,
    status = case when i.status = 'paid' then private.invoice_reopens_as(i.id) else i.status end,
    paid_at = null,
    updated_at = now()
  where i.id = cn.invoice_id;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (cn.invoice_id, cn.workspace_id, 'credit_note_voided', (select auth.uid()), private.billing_now(cn.workspace_id),
          jsonb_build_object('credit_note_id', cn.id, 'number', cn.number, 'amount_cents', cn.total_cents, 'reason', cn.void_reason));
  return cn;
end;
$$;

-- ───────────────────────────── the client's side, and email ─────────────────────────────
-- As 20261228001016's, with what went back.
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
    return jsonb_build_object('status', 'void', 'number', inv.number, 'firm_name', firm.name, 'replaced', exists (
      select 1 from public.invoices r where r.revision_of = inv.id and r.status not in ('draft', 'void')));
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
    'credited_cents', inv.credited_cents,
    'credit_notes', coalesce((
      select jsonb_agg(jsonb_build_object('number', n.number, 'issued_on', n.issued_on, 'total_cents', n.total_cents) order by n.sequence)
      from public.credit_notes n where n.invoice_id = inv.id and n.status = 'issued'), '[]'::jsonb),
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
    -- One the client's bank refused is still theirs, and the firm is sending it another way.
    'refunds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'method', r.method, 'status', case when r.status = 'succeeded' then 'succeeded' else 'pending' end, 'amount_cents', r.amount_cents,
        'refunded_on', r.refunded_on, 'card_last4', case when r.method = 'card' then p.card_last4 end, 'to_trust', r.to_trust
      ) order by r.created_at, r.id)
      from public.refunds r join public.payments p on p.id = r.payment_id where r.invoice_id = inv.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'method', p.method, 'status', p.status, 'amount_cents', p.amount_cents, 'received_on', p.received_on,
        'card_last4', p.card_last4, 'settles_on', p.settles_on
      ) order by p.created_at)
      from public.payments p where p.invoice_id = inv.id and p.status in ('succeeded', 'processing')), '[]'::jsonb)
  );
end;
$$;

-- As 20261228001016's, with refunds.
create or replace function public.email_outbox_claim(p_limit integer default 20, p_workspace uuid default null)
returns setof public.email_outbox language plpgsql security definer set search_path = '' as $$
declare
  o public.email_outbox;
  inv public.invoices;
  n integer := 0;
begin
  perform private.billing_server_only();
  -- Left as sending for ten minutes: the run that took it died. It is tried again, or after three tries it has failed.
  for o in
    select * from public.email_outbox x
    where x.status = 'sending' and x.claimed_at < now() - interval '10 minutes'
    for update skip locked
  loop
    if o.attempts >= 3 then
      update public.email_outbox x set status = 'failed', last_error = coalesce(x.last_error, 'not sent') where x.id = o.id;
      insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
      values (o.invoice_id, o.workspace_id, 'email_failed', o.requested_by, private.billing_now(o.workspace_id),
              jsonb_build_object('kind', o.kind,
                                 'to', (select coalesce(jsonb_agg(r ->> 'email'), '[]'::jsonb) from jsonb_array_elements(o.to_recipients) r)));
    else
      update public.email_outbox x set status = 'queued' where x.id = o.id;
    end if;
  end loop;
  for o in
    select * from public.email_outbox x
    where x.status = 'queued' and x.send_after <= now() and (p_workspace is null or x.workspace_id = p_workspace)
    order by x.created_at, x.id
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update skip locked
  loop
    select * into inv from public.invoices i where i.id = o.invoice_id;
    if (inv.status in ('void', 'draft') and o.kind <> 'refund')
       or (o.kind = 'invoice' and inv.status <> 'open')
       or (o.kind = 'credit_note' and not exists (
             select 1 from public.credit_notes n where n.id = o.credit_note_id and n.status = 'issued'))
       or (o.kind = 'refund' and not exists (
             select 1 from public.refunds r where r.id = o.refund_id and r.status in ('pending', 'succeeded')))
       -- A receipt that waited a week (email was off) is no longer news.
       or (o.kind in ('receipt', 'refund') and o.created_at < now() - interval '7 days')
       or (o.kind = 'reminder' and (inv.status <> 'open' or inv.amount_due_cents <= 0 or private.reminders_paused(inv.id)
           or exists (select 1 from public.payments p where p.invoice_id = inv.id and p.status = 'processing'))) then
      update public.email_outbox x set status = 'skipped' where x.id = o.id;
      continue;
    end if;
    update public.email_outbox x set status = 'sending', attempts = x.attempts + 1, claimed_at = now()
    where x.id = o.id returning * into o;
    n := n + 1;
    return next o;
  end loop;
  return;
end;
$$;

create or replace function public.email_outbox_finish(p_id uuid, p_ok boolean, p_error text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.email_outbox;
  emails jsonb;
  note_number text;
begin
  perform private.billing_server_only();
  select * into o from public.email_outbox x where x.id = p_id for update;
  if o.id is null or o.status <> 'sending' then
    return 'ignored';
  end if;
  select coalesce(jsonb_agg(r ->> 'email'), '[]'::jsonb) into emails from jsonb_array_elements(o.to_recipients) r;
  select n.number into note_number from public.credit_notes n where n.id = o.credit_note_id;
  if p_ok then
    update public.email_outbox x set status = 'sent', sent_at = now(), last_error = null where x.id = o.id;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (o.invoice_id, o.workspace_id,
            case o.kind when 'invoice' then 'sent' when 'reminder' then 'reminder_sent' when 'credit_note' then 'credit_note_sent'
                        when 'refund' then 'refund_sent'
                        else 'receipt_sent' end,
            o.requested_by, private.billing_now(o.workspace_id),
            jsonb_strip_nulls(jsonb_build_object('to', emails, 'offset', o.reminder_offset, 'amount_cents', o.amount_cents,
                                                'number', note_number)));
    return 'sent';
  end if;
  if o.attempts >= 3 then
    update public.email_outbox x set status = 'failed', last_error = left(coalesce(p_error, 'not sent'), 500) where x.id = o.id;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (o.invoice_id, o.workspace_id, 'email_failed', o.requested_by, private.billing_now(o.workspace_id),
            jsonb_build_object('kind', o.kind, 'to', emails));
    return 'failed';
  end if;
  update public.email_outbox x
  set status = 'queued', last_error = left(coalesce(p_error, 'not sent'), 500), send_after = now() + make_interval(mins => 5 * o.attempts)
  where x.id = o.id;
  return 'retry';
end;
$$;

-- As 20261228001016's, with what the new rows mean.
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
      when 'approval_requested' then 'Asked for approval of ' || label
      when 'approved' then 'Approved ' || label
      when 'approval_returned' then 'Sent ' || label || ' back to be changed'
      when 'line_moved' then 'Moved work off ' || label || ' to another matter'
      when 'line_split' then 'Split a line on ' || label
      when 'repriced' then 'Updated the rates on ' || label
      when 'sent' then 'Sent invoice ' || label || ' by email'
      when 'reminder_sent' then 'Sent a reminder for invoice ' || label
      when 'receipt_sent' then 'Sent a receipt for a payment on invoice ' || label
      when 'email_failed' then 'An email about invoice ' || label || ' could not be sent'
      when 'reminders_paused' then 'Paused reminders for invoice ' || label
      when 'reminders_resumed' then 'Resumed reminders for invoice ' || label
      when 'revised' then 'Revised invoice ' || label
      when 'credit_note_issued' then 'Issued a credit note on invoice ' || label
      when 'credit_note_voided' then 'Voided a credit note on invoice ' || label
      when 'credit_note_sent' then 'Sent a credit note on invoice ' || label
      when 'refunded' then 'Refunded a payment on invoice ' || label
      when 'refund_succeeded' then 'A refund on invoice ' || label || ' arrived'
      when 'refund_failed' then 'A refund on invoice ' || label || ' did not go through'
      when 'refund_recorded' then 'Recorded how a refund on invoice ' || label || ' was sent'
      when 'refund_sent' then 'Emailed the client about a refund on invoice ' || label
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;
