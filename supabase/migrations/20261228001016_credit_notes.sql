-- M5 Invoicing, Slice 4a: corrections. Credit notes against what is still owed, and revising a sent invoice.
--
-- What the database keeps true:
--
-- 1. Every cent of a finalized invoice is paid, credited or due: amount_due = total - paid - credited, never less than
--    nothing. An invoice is paid exactly when nothing is due. Its total and its lines never change.
-- 2. A credit note is a document. It takes its number from its invoice (HO-2026-0412-CN-01) under the invoice's lock,
--    so there are no gaps, and it is fixed once issued, for every role. It can be voided, which puts its amount back.
-- 3. Giving money up follows the approval rule. With approval on, whoever could approve the invoice issues and voids
--    credit notes; with it off, whoever sees it.
-- 4. Revising is one step: the invoice is voided and a linked draft opens with its lines and the work behind them. Not
--    once anything is paid, credited or on its way.
-- 5. A client pays the amount they were shown. A card payment left unfinished ends when what is left to pay changes, and
--    the pay page sends the amount it displayed, which is refused when it isn't the amount now.

-- ───────────────────────────── tables ─────────────────────────────
alter table public.invoices add column credited_cents bigint not null default 0 check (credited_cents >= 0);
alter table public.invoices drop constraint invoices_amounts;
alter table public.invoices add constraint invoices_amounts check (
  total_cents = subtotal_cents - discount_cents + tax_cents
  and amount_due_cents = total_cents - amount_paid_cents - credited_cents
  and (status = 'draft' or amount_due_cents >= 0));

create table public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  sequence integer not null check (sequence >= 1),
  number text not null check (length(number) between 1 and 60),
  status text not null default 'issued' check (status in ('issued', 'void')),
  -- Why, for the firm. The client reads the note, never this.
  reason text not null check (reason in ('billing_error', 'courtesy', 'duplicate', 'other')),
  note text check (note is null or length(note) between 1 and 1000),
  total_cents bigint not null check (total_cents between 1 and 9999999999),
  issued_on date not null,
  issued_by uuid references auth.users (id),
  issued_at timestamptz not null,
  idempotency_key uuid not null,
  pdf_path text,
  voided_by uuid references auth.users (id),
  voided_at timestamptz,
  void_reason text check (void_reason is null or length(btrim(void_reason)) between 1 and 500),
  unique (invoice_id, sequence),
  unique (workspace_id, idempotency_key),
  unique (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  check ((status = 'void') = (voided_at is not null) and (voided_at is null) = (void_reason is null))
);
create index credit_notes_workspace_idx on public.credit_notes (workspace_id, issued_at desc);
create index credit_notes_invoice_idx on public.credit_notes (invoice_id, workspace_id);
create index credit_notes_issued_by_idx on public.credit_notes (issued_by);
create index credit_notes_voided_by_idx on public.credit_notes (voided_by) where voided_by is not null;

create table public.credit_note_lines (
  id uuid primary key default gen_random_uuid(),
  credit_note_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  position integer not null check (position >= 0),
  -- The invoice line it gives back, or null for another amount.
  invoice_line_id uuid references public.invoice_lines (id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 2000),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  unique (credit_note_id, position),
  foreign key (credit_note_id, workspace_id) references public.credit_notes (id, workspace_id) on delete cascade
);
create index credit_note_lines_note_idx on public.credit_note_lines (credit_note_id, workspace_id);
create index credit_note_lines_workspace_idx on public.credit_note_lines (workspace_id);
create index credit_note_lines_line_idx on public.credit_note_lines (invoice_line_id);

alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created',
  'approval_requested', 'approved', 'approval_returned', 'line_moved', 'line_split', 'repriced',
  'sent', 'reminder_sent', 'receipt_sent', 'email_failed', 'reminders_paused', 'reminders_resumed',
  'revised', 'credit_note_issued', 'credit_note_voided', 'credit_note_sent'
));

alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox
  add column credit_note_id uuid,
  add constraint email_outbox_kind_check check (kind in ('invoice', 'reminder', 'receipt', 'credit_note')),
  add constraint email_outbox_credit_note_check check ((kind = 'credit_note') = (credit_note_id is not null)),
  add constraint email_outbox_credit_note_fk foreign key (credit_note_id, workspace_id)
    references public.credit_notes (id, workspace_id) on delete cascade;
create index email_outbox_credit_note_idx on public.email_outbox (credit_note_id, workspace_id) where credit_note_id is not null;

alter table public.credit_notes enable row level security;
alter table public.credit_note_lines enable row level security;
revoke all on public.credit_notes, public.credit_note_lines from anon, authenticated;
grant select on public.credit_notes, public.credit_note_lines to authenticated;
create policy credit_notes_select on public.credit_notes for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy credit_note_lines_select on public.credit_note_lines for select to authenticated
  using (exists (select 1 from public.credit_notes n where n.id = credit_note_id));

-- ───────────────────────────── locks ─────────────────────────────
-- As 20261224012910's, with what credit notes took off among the columns a state change may move.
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
  -- Two clients made one: the invoice is the kept client's, as issued. Who it was billed to stays on it (bill_to).
  if new.client_id <> old.client_id and private.merging('client', old.client_id, new.client_id)
     and (to_jsonb(new) - 'client_id') = (to_jsonb(old) - 'client_id') then
    return new;
  end if;
  -- Finalized: only status, payment and PDF columns move, and only inside a state-change function.
  if not private.invoice_change_allowed() then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  if (to_jsonb(new) - array['status', 'amount_paid_cents', 'credited_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
     is distinct from
     (to_jsonb(old) - array['status', 'amount_paid_cents', 'credited_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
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
-- A credit note is written once, by its function; after that only being voided and its stored PDF move.
create or replace function private.lock_credit_note()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ws uuid := case when tg_op = 'DELETE' then old.workspace_id else new.workspace_id end;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.workspaces w where w.id = ws) then
      raise exception 'a credit note is never deleted' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if not private.invoice_change_allowed() then
    raise exception 'a credit note does not change' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if tg_table_name <> 'credit_notes'
       or (to_jsonb(new) - array['status', 'voided_by', 'voided_at', 'void_reason', 'pdf_path'])
          is distinct from (to_jsonb(old) - array['status', 'voided_by', 'voided_at', 'void_reason', 'pdf_path']) then
      raise exception 'a credit note does not change' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.lock_credit_note() from public;
create trigger credit_notes_lock before insert or update or delete on public.credit_notes
  for each row execute function private.lock_credit_note();
create trigger credit_note_lines_lock before insert or update or delete on public.credit_note_lines
  for each row execute function private.lock_credit_note();

-- A card payment that was started and not finished was for what was left to pay then. Once that is a different amount it
-- is ended, so the client can't complete it for the old one. A bank transfer arriving changes what is due but not what is
-- left to pay, so it ends nothing. (A payment being counted has already left these statuses.)
create or replace function private.end_unfinished_card_payments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.payments p set status = 'failed', failure_message = 'The amount due changed before this payment was completed.'
  where p.invoice_id = new.id and p.status in ('requires_payment_method', 'requires_action')
    and (new.status = 'void' or p.amount_cents <> new.amount_due_cents - private.invoice_in_flight_cents(new.id));
  return null;
end;
$$;
revoke all on function private.end_unfinished_card_payments() from public;
create trigger invoices_end_unfinished_cards
  after update of amount_due_cents, status on public.invoices
  for each row when (old.status <> 'draft' and (old.amount_due_cents <> new.amount_due_cents or new.status = 'void'))
  execute function private.end_unfinished_card_payments();

-- As 20261224010050's, but the pay page says what it showed, and a different amount isn't charged: what is due can now
-- go up (a voided credit note) as well as down.
drop function public.payment_start(text, public.payment_method, uuid);
create or replace function public.payment_start(p_token text, p_method public.payment_method, p_key uuid, p_expected_cents bigint default null)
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
  if p_expected_cents is not null and p_expected_cents <> v_amount then
    raise exception 'the amount to pay changed' using errcode = 'check_violation';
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
revoke all on function public.payment_start(text, public.payment_method, uuid, bigint) from public, anon;
grant execute on function public.payment_start(text, public.payment_method, uuid, bigint) to authenticated, service_role;

-- As 20261224010050's, but it locks the payment's invoice before the payment: ending an unfinished payment (above) is
-- done with the invoice locked, and the two must not wait on each other.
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
  -- The invoice first, as everything that changes what is due locks it, then the payment.
  perform 1 from public.invoices i where i.id = (select x.invoice_id from public.payments x where x.provider_id = p_provider_id) for update;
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

-- ───────────────────────────── credit notes ─────────────────────────────
-- Who gives money up on an invoice: whoever could approve it, or, where the firm doesn't ask for approval, whoever
-- sees it.
create or replace function private.can_credit(p_invoice uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invoices i join public.billing_settings s on s.workspace_id = i.workspace_id
    where i.id = p_invoice and private.can_see_invoice_on(i.workspace_id, i.matter_id)
      and (not s.approval_required or private.can_approve(i.id)));
$$;
revoke all on function private.can_credit(uuid) from public, anon;
grant execute on function private.can_credit(uuid) to authenticated, service_role;

-- Issues a credit note against what is still owed. p_fields: reason, an optional note for the client, and lines, each
-- giving back some or all of an invoice line (invoice_line_id) or another amount (its own description). The same key
-- returns the same credit note. Money on its way is left whole: a bank transfer already covers its part.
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
  if inv.status not in ('open', 'uncollectible') then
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
  if v_total > inv.amount_due_cents - private.invoice_in_flight_cents(inv.id) then
    raise exception 'a credit note is for no more than is owed' using errcode = 'check_violation';
  end if;

  select coalesce(max(n.sequence), 0) + 1 into v_seq from public.credit_notes n where n.invoice_id = inv.id;
  perform set_config('spector.invoice_change', 'on', true);
  insert into public.credit_notes (workspace_id, invoice_id, sequence, number, reason, note, total_cents, issued_on, issued_by,
                                   issued_at, idempotency_key)
  values (inv.workspace_id, inv.id, v_seq,
          inv.number || '-CN-' || case when v_seq < 100 then lpad(v_seq::text, 2, '0') else v_seq::text end,
          v_reason, v_note, v_total, private.billing_today(inv.workspace_id), (select auth.uid()),
          private.billing_now(inv.workspace_id), p_key)
  returning * into cn;
  insert into public.credit_note_lines (credit_note_id, workspace_id, position, invoice_line_id, description, amount_cents)
  select cn.id, inv.workspace_id, (x.ord - 1)::int, l.id,
         coalesce(nullif(btrim(l.description), ''), nullif(btrim(coalesce(x.line ->> 'description', '')), ''), 'Invoice line'),
         (x.line ->> 'amount_cents')::bigint
  from jsonb_array_elements(v_lines) with ordinality as x(line, ord)
  left join public.invoice_lines l on l.id = nullif(x.line ->> 'invoice_line_id', '')::uuid and l.invoice_id = inv.id;
  update public.invoices i set
    credited_cents = i.credited_cents + v_total,
    amount_due_cents = i.amount_due_cents - v_total,
    status = case when i.amount_due_cents = v_total then 'paid'::public.invoice_status else i.status end,
    paid_at = case when i.amount_due_cents = v_total then private.billing_now(i.workspace_id) else i.paid_at end,
    updated_at = now()
  where i.id = inv.id;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'credit_note_issued', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('credit_note_id', cn.id, 'number', cn.number, 'amount_cents', cn.total_cents, 'reason', cn.reason));
  return cn;
end;
$$;
revoke all on function public.credit_note_issue(uuid, uuid, jsonb) from public, anon;
grant execute on function public.credit_note_issue(uuid, uuid, jsonb) to authenticated, service_role;

-- The credit note a member acts on, its invoice locked first (as issuing locks it). Not found for one they can't see.
create or replace function private.credit_note_for_member(p_credit_note uuid)
returns public.credit_notes language plpgsql security definer set search_path = '' as $$
declare
  cn public.credit_notes;
begin
  perform 1 from public.invoices i where i.id = (select n.invoice_id from public.credit_notes n where n.id = p_credit_note) for update;
  select n.* into cn from public.credit_notes n join public.invoices i on i.id = n.invoice_id
  where n.id = p_credit_note and private.can_see_invoice_on(i.workspace_id, i.matter_id);
  if cn.id is null or (select auth.uid()) is null then
    raise exception 'credit note not found' using errcode = 'foreign_key_violation';
  end if;
  return cn;
end;
$$;
revoke all on function private.credit_note_for_member(uuid) from public, anon;
grant execute on function private.credit_note_for_member(uuid) to authenticated, service_role;

-- What a closed invoice goes back to when something is owed on it again: one the firm had written off stays written off,
-- so it isn't chased. Nothing takes that mark off, so its event settles it.
create or replace function private.invoice_reopens_as(p_invoice uuid)
returns public.invoice_status language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.invoice_events e where e.invoice_id = p_invoice and e.type = 'marked_uncollectible')
              then 'uncollectible'::public.invoice_status else 'open'::public.invoice_status end;
$$;
revoke all on function private.invoice_reopens_as(uuid) from public, anon;
grant execute on function private.invoice_reopens_as(uuid) to authenticated, service_role;

-- Voids a credit note, with why: its amount is owed again, and an invoice it had closed reopens. It keeps its number.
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
revoke all on function public.credit_note_void(uuid, text) from public, anon;
grant execute on function public.credit_note_void(uuid, text) to authenticated, service_role;

-- Records where a credit note's PDF is stored: once, at the one path that is its own.
create or replace function public.credit_note_set_pdf(p_credit_note uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cn public.credit_notes;
begin
  if private.is_member_session() then
    cn := private.credit_note_for_member(p_credit_note);
  else
    select * into cn from public.credit_notes n where n.id = p_credit_note for update;
    if cn.id is null then
      raise exception 'credit note not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  if p_path is distinct from cn.workspace_id::text || '/' || cn.id::text || '.pdf' then
    raise exception 'a credit note''s PDF is stored at its own path' using errcode = 'check_violation';
  end if;
  if cn.pdf_path is null then
    perform set_config('spector.invoice_change', 'on', true);
    update public.credit_notes n set pdf_path = p_path where n.id = cn.id;
    perform set_config('spector.invoice_change', '', true);
  end if;
end;
$$;
revoke all on function public.credit_note_set_pdf(uuid, text) from public, anon;
grant execute on function public.credit_note_set_pdf(uuid, text) to authenticated, service_role;

-- Queues a credit note's email to its invoice's recipients, with an optional note from the sender. Whoever sees the
-- invoice. One at a time, so a double click sends once.
create or replace function public.credit_note_send(p_credit_note uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  cn public.credit_notes;
  v_to jsonb;
  made uuid;
begin
  cn := private.credit_note_for_member(p_credit_note);
  if cn.status <> 'issued' then
    raise exception 'a void credit note is not sent' using errcode = 'check_violation';
  end if;
  v_to := private.invoice_recipients_json(cn.invoice_id, 'to');
  if jsonb_array_length(v_to) = 0 then
    raise exception 'a credit note is sent to at least one recipient' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_note, ''))) > 1000 then
    raise exception 'a note is up to 1,000 characters' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.email_outbox o where o.credit_note_id = cn.id and o.status in ('queued', 'sending')) then
    raise exception 'this credit note is already on its way' using errcode = 'check_violation';
  end if;
  insert into public.email_outbox (workspace_id, invoice_id, kind, credit_note_id, amount_cents, to_recipients, cc_recipients, note, requested_by)
  values (cn.workspace_id, cn.invoice_id, 'credit_note', cn.id, cn.total_cents, v_to, private.invoice_recipients_json(cn.invoice_id, 'cc'),
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into made;
  return made;
end;
$$;
revoke all on function public.credit_note_send(uuid, text) from public, anon;
grant execute on function public.credit_note_send(uuid, text) to authenticated, service_role;

-- ───────────────────────────── revising ─────────────────────────────
-- As 20261224005350's, but for a credit note: voiding both would take its amount off twice.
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
  if inv.credited_cents > 0 then
    raise exception 'an invoice with a credit note on it is voided once the credit note is' using errcode = 'check_violation';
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
-- The one copier, 20261224010150's invoice_duplicate: a new draft with the same lines. A duplicate names what it was
-- copied from; a revision names what it replaces.
create or replace function private.copy_to_draft(p_invoice uuid, p_revision boolean)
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
  perform 1 from public.time_entries t
    where t.id in (select l.time_entry_id from public.invoice_lines l where l.invoice_id = src.id) order by t.id for update;
  perform 1 from public.expenses x
    where x.id in (select l.expense_id from public.invoice_lines l where l.invoice_id = src.id) order by x.id for update;
  insert into public.invoices (workspace_id, client_id, matter_id, approval, terms, memo, footer, discount_kind, discount_value,
                               duplicate_of, revision_of, created_by, created_at, updated_at)
  values (src.workspace_id, src.client_id, src.matter_id,
          case when s.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end,
          src.terms, src.memo, src.footer, src.discount_kind, src.discount_value,
          case when not p_revision then src.id end, case when p_revision then src.id end, (select auth.uid()),
          private.billing_now(src.workspace_id), private.billing_now(src.workspace_id))
  returning * into inv;
  insert into public.invoice_recipients (invoice_id, workspace_id, position, kind, name, email)
  select inv.id, inv.workspace_id, r.position, r.kind, r.name, r.email from public.invoice_recipients r where r.invoice_id = src.id;
  insert into public.invoice_lines (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description,
                                    minutes, quantity, rate_cents, amount_cents, list_cents, write_down_cents, no_charge, adjust_note,
                                    task_code, activity_code, time_entry_id, expense_id)
  select inv.id, inv.workspace_id, l.position, l.kind, l.entry_date, l.timekeeper_id, l.timekeeper_name, l.description,
         l.minutes, l.quantity, l.rate_cents,
         case when not k.kept then f.full_cents when l.no_charge then 0 else f.full_cents - l.write_down_cents end,
         case when k.kept then f.full_cents end,
         case when k.kept and not l.no_charge then l.write_down_cents else 0 end,
         k.kept and l.no_charge,
         case when k.kept then l.adjust_note end,
         l.task_code, l.activity_code,
         case when l.time_entry_id is not null and not exists (select 1 from private.work_invoice(l.time_entry_id, null)) then l.time_entry_id end,
         case when l.expense_id is not null and not exists (select 1 from private.work_invoice(null, l.expense_id)) then l.expense_id end
  from public.invoice_lines l
  cross join lateral (select private.line_amount_cents(l.kind, l.minutes, l.quantity, l.rate_cents, s.time_increment_minutes) as full_cents) f
  cross join lateral (select l.list_cents is not null and (l.no_charge or l.write_down_cents <= f.full_cents) as kept) k
  where l.invoice_id = src.id;
  perform private.total_invoice(inv.id);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'created', (select auth.uid()), private.billing_now(inv.workspace_id),
          case when p_revision then jsonb_build_object('revision_of', src.id, 'revision_of_number', src.number)
               else jsonb_build_object('duplicate_of', src.id, 'duplicate_of_number', src.number) end);
  select * into inv from public.invoices i where i.id = inv.id;
  return inv;
end;
$$;revoke all on function private.copy_to_draft(uuid, boolean) from public, anon;
grant execute on function private.copy_to_draft(uuid, boolean) to authenticated, service_role;

create or replace function public.invoice_duplicate(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
begin
  return private.copy_to_draft(p_invoice, false);
end;
$$;

-- Voids an invoice and opens its replacement: a linked draft with its lines and, since a void invoice bills nothing,
-- the recorded work behind them. invoice_void decides whether it may go. Asked again, it returns the same draft.
create or replace function public.invoice_revise(p_invoice uuid, p_reason text)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  src public.invoices;
  inv public.invoices;
begin
  select * into src from public.invoices i where i.id = p_invoice for update;
  if src.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(src.workspace_id, src.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if src.status = 'void' then
    select * into inv from public.invoices i where i.revision_of = src.id order by i.created_at desc, i.id limit 1;
    if inv.id is not null then
      return inv;
    end if;
  end if;
  perform public.invoice_void(src.id, p_reason);
  inv := private.copy_to_draft(src.id, true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (src.id, src.workspace_id, 'revised', (select auth.uid()), private.billing_now(src.workspace_id),
          jsonb_build_object('revision_id', inv.id));
  return inv;
end;
$$;
revoke all on function public.invoice_revise(uuid, text) from public, anon;
grant execute on function public.invoice_revise(uuid, text) to authenticated, service_role;

-- ───────────────────────────── what reads them ─────────────────────────────
-- The list: an invoice that credit notes closed, with nothing paid on it, reads Credited.
create or replace view public.invoice_index with (security_invoker = true) as
  select i.id, i.workspace_id, i.number, i.status,
         case
           when i.status = 'paid' and i.amount_paid_cents = 0 and i.credited_cents > 0 then 'credited'
           when i.status <> 'open' then i.status::text
           when i.due_on < private.billing_today(i.workspace_id) then 'past_due'
           when i.amount_paid_cents > 0 then 'partially_paid'
           else 'open'
         end as display_status,
         case when i.status = 'open' and i.due_on < private.billing_today(i.workspace_id)
              then private.billing_today(i.workspace_id) - i.due_on else 0 end as days_past_due,
         i.approval, i.client_id, c.name as client_name, i.matter_id, m.number as matter_number, m.name as matter_name,
         m.lead_id, i.total_cents, i.amount_due_cents, i.amount_paid_cents, i.issued_on, i.due_on, i.created_at,
         i.finalized_at, i.number_year, i.number_sequence, i.credited_cents
  from public.invoices i
  join public.clients c on c.id = i.client_id
  join public.matters m on m.id = i.matter_id;

-- The pay page, as 20261224010050's: what credit notes took off, and that a void invoice was replaced. It doesn't name
-- the new invoice, which may have gone to someone else.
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
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'method', p.method, 'status', p.status, 'amount_cents', p.amount_cents, 'received_on', p.received_on,
        'card_last4', p.card_last4, 'settles_on', p.settles_on
      ) order by p.created_at)
      from public.payments p where p.invoice_id = inv.id and p.status in ('succeeded', 'processing')), '[]'::jsonb)
  );
end;
$$;
-- The outbox, as 20261224010250's: a credit note's email isn't sent once the credit note is void.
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
    if inv.status in ('void', 'draft')
       or (o.kind = 'invoice' and inv.status <> 'open')
       or (o.kind = 'credit_note' and not exists (
             select 1 from public.credit_notes n where n.id = o.credit_note_id and n.status = 'issued'))
       -- A receipt that waited a week (email was off) is no longer news.
       or (o.kind = 'receipt' and o.created_at < now() - interval '7 days')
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
-- The audit log names the new events. Still no amounts there.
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
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;