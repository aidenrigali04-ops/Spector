-- M5 Invoicing, Slice 4c: a client's credit. Money already received that a credit note gives back can stay with the firm
-- for the client's next invoice, instead of being refunded.
--
-- What the database keeps true:
--
-- 1. Every cent of a finalized invoice is paid, credited, covered by the client's credit, or due.
-- 2. Credit is real money: each piece of it is part of one payment the firm received, and is used, given back or refunded
--    once. A cent of a payment is refunded, or held as credit, or still pays its invoice; never two of them.
-- 3. Only money in operating is held as credit. A payment into trust, or one that came from trust, goes back there.
-- 4. Credit applies by itself when the client's next invoice is finalized, oldest first, under a lock, so two invoices
--    finalized at once can't both use it, and what the review said it would pay is what it pays, or the invoice isn't
--    finalized. Voiding that invoice makes it the client's to use again, even when credit had paid all of it.
-- 5. It is the client's: whose invoice the money was paid on, whoever that client becomes when two are merged. Credit from
--    a matter with limited access is used on that matter only, so another matter's invoice never shows it.

-- ───────────────────────────── tables ─────────────────────────────
alter table public.invoices add column client_credit_cents bigint not null default 0 check (client_credit_cents >= 0);
alter table public.invoices drop constraint invoices_amounts;
alter table public.invoices add constraint invoices_amounts check (
  total_cents = subtotal_cents - discount_cents + tax_cents
  and amount_due_cents = total_cents - amount_paid_cents - credited_cents - client_credit_cents
  and (status = 'draft' or amount_due_cents >= 0));

-- What the firm keeps of a payment as the client's credit, used since or not. Refunding it moves it to refunded_cents.
alter table public.payments
  add column kept_cents bigint not null default 0,
  drop constraint payments_refunded,
  add constraint payments_refunded check (
    refunded_cents >= 0 and kept_cents >= 0 and refunded_cents + kept_cents <= amount_cents
    and (refunded_cents + kept_cents = 0 or status = 'succeeded')
    and (kept_cents = 0 or (destination = 'operating' and method <> 'trust_transfer')));

-- What a credit note kept as the client's credit, and what it gave back of credit this invoice had used.
alter table public.credit_notes
  add column kept_cents bigint not null default 0,
  add column credit_back_cents bigint not null default 0,
  drop constraint credit_notes_refunded,
  add constraint credit_notes_refunded check (
    refunded_cents >= 0 and kept_cents >= 0 and credit_back_cents >= 0
    and refunded_cents + kept_cents + credit_back_cents <= total_cents);

-- One piece of a client's credit: what a credit note kept of one payment. The client is the invoice's.
create table public.client_credits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  payment_id uuid not null,
  credit_note_id uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  -- What is left to use.
  left_cents bigint not null check (left_cents >= 0),
  kept_on date not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (credit_note_id, payment_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  foreign key (payment_id, workspace_id) references public.payments (id, workspace_id) on delete cascade,
  foreign key (credit_note_id, workspace_id) references public.credit_notes (id, workspace_id) on delete cascade,
  check (left_cents <= amount_cents)
);
create index client_credits_invoice_idx on public.client_credits (invoice_id, workspace_id);
create index client_credits_payment_idx on public.client_credits (payment_id, workspace_id);
create index client_credits_note_idx on public.client_credits (credit_note_id, workspace_id);
create index client_credits_created_by_idx on public.client_credits (created_by) where created_by is not null;
create index client_credits_left_idx on public.client_credits (workspace_id, created_at) where left_cents > 0;

-- What became of it: used on an invoice, given back by that invoice, or refunded to the client.
create table public.client_credit_uses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  credit_id uuid not null,
  kind text not null check (kind in ('applied', 'returned', 'refunded')),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  invoice_id uuid,
  refund_id uuid,
  used_on date not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (credit_id, workspace_id) references public.client_credits (id, workspace_id) on delete cascade,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  foreign key (refund_id, workspace_id) references public.refunds (id, workspace_id) on delete cascade,
  check ((kind = 'refunded') = (refund_id is not null) and (kind = 'refunded') = (invoice_id is null))
);
create index client_credit_uses_workspace_idx on public.client_credit_uses (workspace_id);
create index client_credit_uses_credit_idx on public.client_credit_uses (credit_id, workspace_id);
create index client_credit_uses_invoice_idx on public.client_credit_uses (invoice_id, workspace_id) where invoice_id is not null;
create index client_credit_uses_refund_idx on public.client_credit_uses (refund_id, workspace_id) where refund_id is not null;
create index client_credit_uses_created_by_idx on public.client_credit_uses (created_by) where created_by is not null;

alter table public.client_credits enable row level security;
alter table public.client_credit_uses enable row level security;
revoke all on public.client_credits, public.client_credit_uses from anon, authenticated;
grant select on public.client_credits, public.client_credit_uses to authenticated;
create policy client_credits_read on public.client_credits for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id)));
-- A use on an invoice is read by whoever sees that invoice, which may be on a matter the credit's reader doesn't see.
create policy client_credit_uses_read on public.client_credit_uses for select to authenticated using (
  case when invoice_id is not null
    then exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id))
    else exists (select 1 from public.client_credits c join public.invoices i on i.id = c.invoice_id
                 where c.id = credit_id and private.can_see_invoice_on(i.workspace_id, i.matter_id)) end);

alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created',
  'approval_requested', 'approved', 'approval_returned', 'line_moved', 'line_split', 'repriced',
  'sent', 'reminder_sent', 'receipt_sent', 'email_failed', 'reminders_paused', 'reminders_resumed',
  'revised', 'credit_note_issued', 'credit_note_voided', 'credit_note_sent',
  'refunded', 'refund_succeeded', 'refund_failed', 'refund_recorded', 'refund_sent',
  'client_credit_applied', 'client_credit_returned'
));

-- ───────────────────────────── the client's credit ─────────────────────────────
-- Every one of these runs inside a function that has locked the invoice and opened a state change. Locks are taken in one
-- order: the invoice, its payments, then pieces of credit, oldest first.

-- The credit an invoice may use: its client's, from the same matter or one the whole firm sees. Nothing, to someone who
-- doesn't see the invoice.
create or replace function private.usable_client_credit(p_invoice uuid)
returns table (credit_id uuid) language sql stable security definer set search_path = '' as $$
  select c.id
  from public.invoices inv
  join public.invoices src on src.workspace_id = inv.workspace_id and src.client_id = inv.client_id
  join public.matters m on m.id = src.matter_id
  join public.client_credits c on c.invoice_id = src.id
  where inv.id = p_invoice and private.can_see_invoice_on(inv.workspace_id, inv.matter_id)
    and c.left_cents > 0 and (src.matter_id = inv.matter_id or m.access = 'open');
$$;
revoke all on function private.usable_client_credit(uuid) from public, anon;
grant execute on function private.usable_client_credit(uuid) to authenticated, service_role;

-- How much of it there is, for whoever sees the invoice: a draft says what it will use.
create or replace function public.client_credit_available(p_invoice uuid)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not exists (
       select 1 from public.invoices i where i.id = p_invoice and private.can_see_invoice_on(i.workspace_id, i.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  return (select coalesce(sum(c.left_cents), 0) from public.client_credits c
          where c.id in (select u.credit_id from private.usable_client_credit(p_invoice) u));
end;
$$;
revoke all on function public.client_credit_available(uuid) from public, anon;
grant execute on function public.client_credit_available(uuid) to authenticated, service_role;

-- Uses up to p_cents of it on the invoice, oldest first, and returns how much was used.
create or replace function private.use_client_credit(p_invoice uuid, p_cents bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  c public.client_credits;
  take bigint;
  used bigint := 0;
begin
  if not private.invoice_change_allowed() then
    raise exception 'invoice_finalize uses a client''s credit' using errcode = 'insufficient_privilege';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice;
  for c in select x.* from public.client_credits x
           where x.id in (select u.credit_id from private.usable_client_credit(p_invoice) u) and x.left_cents > 0
           order by x.created_at, x.id for update of x loop
    exit when used >= p_cents;
    take := least(c.left_cents, p_cents - used);
    update public.client_credits x set left_cents = x.left_cents - take where x.id = c.id;
    insert into public.client_credit_uses (workspace_id, credit_id, kind, amount_cents, invoice_id, used_on, created_by)
    values (inv.workspace_id, c.id, 'applied', take, inv.id, private.billing_today(inv.workspace_id), (select auth.uid()));
    used := used + take;
  end loop;
  return used;
end;
$$;
revoke all on function private.use_client_credit(uuid, bigint) from public, anon;
grant execute on function private.use_client_credit(uuid, bigint) to authenticated, service_role;

-- Gives back p_cents of the credit the invoice used, last used first.
create or replace function private.return_client_credit(p_invoice uuid, p_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  x record;
  still bigint := p_cents;
  take bigint;
begin
  if not private.invoice_change_allowed() then
    raise exception 'invoice_void gives a client''s credit back' using errcode = 'insufficient_privilege';
  end if;
  select * into inv from public.invoices i where i.id = p_invoice;
  perform 1 from public.client_credits c
    where c.id in (select u.credit_id from public.client_credit_uses u where u.invoice_id = inv.id)
    order by c.created_at, c.id for update of c;
  for x in select c.id, sum(case u.kind when 'applied' then u.amount_cents else -u.amount_cents end) as cents
           from public.client_credit_uses u join public.client_credits c on c.id = u.credit_id
           where u.invoice_id = inv.id group by c.id, c.created_at order by c.created_at desc, c.id desc loop
    exit when still <= 0;
    take := least(x.cents, still);
    continue when take <= 0;
    update public.client_credits c set left_cents = c.left_cents + take where c.id = x.id;
    insert into public.client_credit_uses (workspace_id, credit_id, kind, amount_cents, invoice_id, used_on, created_by)
    values (inv.workspace_id, x.id, 'returned', take, inv.id, private.billing_today(inv.workspace_id), (select auth.uid()));
    still := still - take;
  end loop;
  if still > 0 then
    raise exception 'no more of the client''s credit is given back than this invoice used' using errcode = 'check_violation';
  end if;
end;
$$;
revoke all on function private.return_client_credit(uuid, bigint) from public, anon;
grant execute on function private.return_client_credit(uuid, bigint) to authenticated, service_role;

-- Holds back parts of an invoice's payments. p_keeps: [{payment_id, amount_cents}], each payment once. The credit note
-- that asked for it writes the client's credit. Returns what was held in all.
create or replace function private.keep_payments(p_invoice uuid, p_keeps jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  x record;
  v_total bigint := 0;
begin
  if not private.invoice_change_allowed() then
    raise exception 'credit_note_issue keeps a payment as the client''s credit' using errcode = 'insufficient_privilege';
  end if;
  begin
    if jsonb_array_length(p_keeps) > 100
       or (select count(distinct (e ->> 'payment_id')::uuid) from jsonb_array_elements(p_keeps) e) <> jsonb_array_length(p_keeps)
       or exists (select 1 from jsonb_array_elements(p_keeps) e where coalesce((e ->> 'amount_cents')::bigint, 0) < 1) then
      raise exception 'a client''s credit names each payment once, for more than nothing' using errcode = 'check_violation';
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'check the payments and amounts kept' using errcode = 'check_violation';
  end;
  for x in select (e ->> 'payment_id')::uuid as payment_id, (e ->> 'amount_cents')::bigint as cents
           from jsonb_array_elements(p_keeps) e order by 1 loop
    select * into p from public.payments y where y.id = x.payment_id and y.invoice_id = p_invoice for update;
    if p.id is null or p.status <> 'succeeded' then
      raise exception 'only a payment this invoice received is kept' using errcode = 'check_violation';
    end if;
    if p.destination <> 'operating' or p.method = 'trust_transfer' then
      raise exception 'money from trust goes back to trust' using errcode = 'check_violation';
    end if;
    if x.cents > p.amount_cents - p.refunded_cents - p.kept_cents then
      raise exception 'no more is kept than is left of the payment' using errcode = 'check_violation';
    end if;
    update public.payments y set kept_cents = y.kept_cents + x.cents where y.id = p.id;
    v_total := v_total + x.cents;
  end loop;
  return v_total;
end;
$$;
revoke all on function private.keep_payments(uuid, jsonb) from public, anon;
grant execute on function private.keep_payments(uuid, jsonb) to authenticated, service_role;

-- Refunds credit the client hasn't used, to the payment it came from. p_fields: amount_cents, a reason for the firm, and a
-- reference for one the firm sends itself. No invoice changes: the money had already left the one it paid. The same key
-- returns the same refund.
create or replace function public.client_credit_refund(p_credit uuid, p_key uuid, p_fields jsonb)
returns public.refunds language plpgsql security definer set search_path = '' as $$
declare
  c public.client_credits;
  inv public.invoices;
  r public.refunds;
  v_cents bigint;
begin
  if p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'a refund takes a key and its fields' using errcode = 'check_violation';
  end if;
  select i.* into inv from public.invoices i where i.id = (select x.invoice_id from public.client_credits x where x.id = p_credit) for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'credit not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.can_credit(inv.id) then
    raise exception 'the matter''s lead attorney, an admin or the owner refunds a client''s credit' using errcode = 'SP403';
  end if;
  select x.* into r from public.refunds x join public.client_credit_uses u on u.refund_id = x.id
    where x.workspace_id = inv.workspace_id and x.idempotency_key = p_key and u.credit_id = p_credit;
  if r.id is not null then
    return r;
  end if;
  if length(btrim(coalesce(p_fields ->> 'reason', ''))) not between 1 and 500 then
    raise exception 'a refund takes a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  begin
    v_cents := (p_fields ->> 'amount_cents')::bigint;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'check the amount' using errcode = 'check_violation';
  end;
  perform 1 from public.payments p where p.id = (select x.payment_id from public.client_credits x where x.id = p_credit) for update;
  select * into c from public.client_credits x where x.id = p_credit for update;
  if v_cents is null or v_cents < 1 or v_cents > c.left_cents then
    raise exception 'a refund is no more than is left of the client''s credit' using errcode = 'check_violation';
  end if;
  update public.client_credits x set left_cents = x.left_cents - v_cents where x.id = c.id;
  update public.payments p set kept_cents = p.kept_cents - v_cents where p.id = c.payment_id;
  perform set_config('spector.invoice_change', 'on', true);
  perform private.refund_payments(inv.id, p_key, jsonb_build_array(jsonb_build_object(
    'payment_id', c.payment_id, 'amount_cents', v_cents, 'reference', p_fields ->> 'reference')), p_fields ->> 'reason');
  perform set_config('spector.invoice_change', '', true);
  -- The credit note that kept it is why it goes back, so the client isn't told they owe it again.
  update public.refunds x set credit_note_id = c.credit_note_id where x.workspace_id = inv.workspace_id and x.idempotency_key = p_key
    returning * into r;
  insert into public.client_credit_uses (workspace_id, credit_id, kind, amount_cents, refund_id, used_on, created_by)
  values (inv.workspace_id, c.id, 'refunded', v_cents, r.id, private.billing_today(inv.workspace_id), (select auth.uid()));
  return r;
end;
$$;
revoke all on function public.client_credit_refund(uuid, uuid, jsonb) from public, anon;
grant execute on function public.client_credit_refund(uuid, uuid, jsonb) to authenticated, service_role;

-- ───────────────────────────── the list ─────────────────────────────
-- As 20261228001050's: an invoice the client's credit paid is paid, not credited.
create or replace view public.invoice_index with (security_invoker = true) as
  select i.id, i.workspace_id, i.number, i.status,
         case
           when i.status = 'paid' and i.amount_paid_cents = 0 and i.client_credit_cents = 0 and i.credited_cents > 0 then 'credited'
           when i.status <> 'open' then i.status::text
           when i.due_on < private.billing_today(i.workspace_id) then 'past_due'
           when i.amount_paid_cents > 0 then 'partially_paid'
           else 'open'
         end as display_status,
         case when i.status = 'open' and i.due_on < private.billing_today(i.workspace_id)
              then private.billing_today(i.workspace_id) - i.due_on else 0 end as days_past_due,
         i.approval, i.client_id, c.name as client_name, i.matter_id, m.number as matter_number, m.name as matter_name,
         m.lead_id, i.total_cents, i.amount_due_cents, i.amount_paid_cents, i.issued_on, i.due_on, i.created_at,
         i.finalized_at, i.number_year, i.number_sequence, i.credited_cents, i.client_credit_cents
  from public.invoices i
  join public.clients c on c.id = i.client_id
  join public.matters m on m.id = i.matter_id;

-- ───────────────────────────── what they change ─────────────────────────────

-- As 20261228001050's: the client's credit moves on a finalized invoice too.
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
  if (to_jsonb(new) - array['status', 'amount_paid_cents', 'credited_cents', 'client_credit_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
     is distinct from
     (to_jsonb(old) - array['status', 'amount_paid_cents', 'credited_cents', 'client_credit_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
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

-- As 20261228001150's: nothing goes back of what is kept as the client's credit.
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
    if x.cents > p.amount_cents - p.refunded_cents - p.kept_cents then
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

-- As 20261224010150's, and the client's credit pays what it can. p_credit is what the review said it would pay: another
-- invoice may have used it since, and then this one is reviewed again. Null, from a page opened before this, asks nothing.
drop function public.invoice_finalize(uuid, uuid, integer);
create function public.invoice_finalize(p_invoice uuid, p_key uuid, p_version integer, p_credit bigint default null)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  s public.billing_settings;
  today date;
  seq integer;
  due date;
  sub bigint;
  off bigint;
  v_credit bigint;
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
  -- Finalizing as the matter's lead attorney, an admin or the owner is the approval. Anyone else in billing
  -- finalizes a draft one of them approved, as it stood when they approved it.
  if s.approval_required and not private.can_approve(inv.id) and inv.approval <> 'approved' then
    raise exception 'this invoice needs its attorney''s approval' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.invoice_lines l where l.invoice_id = inv.id) then
    raise exception 'an invoice has at least one line' using errcode = 'check_violation';
  end if;

  -- The amounts, added up here from the lines as stored: each in full, less its write-down, or nothing at no charge.
  update public.invoice_lines l
  set list_cents = case when l.list_cents is null then null else f.full_cents end,
      amount_cents = case when l.no_charge then 0 else f.full_cents - l.write_down_cents end
  from (select x.id, private.line_amount_cents(x.kind, x.minutes, x.quantity, x.rate_cents, s.time_increment_minutes) as full_cents
        from public.invoice_lines x where x.invoice_id = inv.id) f
  where l.id = f.id
    and (l.amount_cents is distinct from (case when l.no_charge then 0 else f.full_cents - l.write_down_cents end)
         or (l.list_cents is not null and l.list_cents <> f.full_cents));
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

  -- The client's credit pays what it can, oldest first.
  perform set_config('spector.invoice_change', 'on', true);
  v_credit := private.use_client_credit(inv.id, sub - off);
  if p_credit is not null and v_credit <> p_credit then
    raise exception 'the client''s credit changed since this was reviewed' using errcode = 'SP412';
  end if;
  update public.invoices i set
    status = case when sub - off - v_credit = 0 then 'paid'::public.invoice_status else 'open'::public.invoice_status end,
    paid_at = case when sub - off - v_credit = 0 then private.billing_now(inv.workspace_id) end,
    approval = case when s.approval_required then 'approved'::public.invoice_approval else i.approval end,
    approved_by = case when s.approval_required then coalesce(i.approved_by, (select auth.uid())) else i.approved_by end,
    approved_at = case when s.approval_required then coalesce(i.approved_at, private.billing_now(inv.workspace_id)) else i.approved_at end,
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
    client_credit_cents = v_credit,
    amount_due_cents = sub - off - i.amount_paid_cents - v_credit,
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
  if v_credit > 0 then
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (inv.id, inv.workspace_id, 'client_credit_applied', null, private.billing_now(inv.workspace_id), jsonb_build_object('amount_cents', v_credit));
  end if;
  return inv;
end;
$$;

revoke all on function public.invoice_finalize(uuid, uuid, integer, bigint) from public, anon;
grant execute on function public.invoice_finalize(uuid, uuid, integer, bigint) to authenticated, service_role;

-- As 20261228001050's, and the client's credit used on it is theirs again. One that credit paid in full, with no money
-- received on it, is voided too: nothing else would let its work be billed again.
create or replace function public.invoice_void(p_invoice uuid, p_reason text)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status not in ('open', 'uncollectible')
     and not (inv.status = 'paid' and inv.client_credit_cents > 0 and inv.amount_paid_cents = 0 and inv.credited_cents = 0) then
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
  -- The client's credit used on it is theirs to use again.
  if inv.client_credit_cents > 0 then
    perform private.return_client_credit(inv.id, inv.client_credit_cents);
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (inv.id, inv.workspace_id, 'client_credit_returned', (select auth.uid()), private.billing_now(inv.workspace_id),
            jsonb_build_object('amount_cents', inv.client_credit_cents));
  end if;
  update public.invoices i set status = 'void', client_credit_cents = 0, amount_due_cents = i.amount_due_cents + i.client_credit_cents, paid_at = null, voided_at = private.billing_now(inv.workspace_id), void_reason = btrim(p_reason),
    updated_at = now()
  where i.id = inv.id returning * into inv;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'voided', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('reason', inv.void_reason));
  return inv;
end;
$$;

-- As 20261228001150's: what is past the amount owed is refunded, kept as the client's credit (`keeps`), or credit of
-- theirs given back (`credit_back_cents`).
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
  v_keeps jsonb := coalesce(p_fields -> 'keeps', '[]'::jsonb);
  v_kept bigint := 0;
  v_back bigint := 0;
  -- What goes back of money already paid: refunded, kept as the client's credit, or credit of theirs given back.
  v_returned bigint;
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
  if jsonb_typeof(v_keeps) <> 'array' then
    raise exception 'a client''s credit names its payments' using errcode = 'check_violation';
  end if;
  begin
    v_back := coalesce((p_fields ->> 'credit_back_cents')::bigint, 0);
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'check the client''s credit' using errcode = 'check_violation';
  end;
  if v_back < 0 or v_back > inv.client_credit_cents then
    raise exception 'no more of the client''s credit is given back than this invoice used' using errcode = 'check_violation';
  end if;
  if inv.status not in ('open', 'uncollectible')
     and (inv.status <> 'paid' or (jsonb_array_length(v_refunds) = 0 and jsonb_array_length(v_keeps) = 0 and v_back = 0)) then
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
  end if;
  if jsonb_array_length(v_keeps) > 0 then
    perform set_config('spector.invoice_change', 'on', true);
    v_kept := private.keep_payments(inv.id, v_keeps);
    perform set_config('spector.invoice_change', '', true);
  end if;
  v_returned := v_refunded + v_kept + v_back;
  if v_returned > v_total then
    raise exception 'a credit note gives back no more than it credits' using errcode = 'check_violation';
  end if;
  if v_total - v_returned > inv.amount_due_cents - private.invoice_in_flight_cents(inv.id) then
    raise exception 'a credit note is for no more than is owed' using errcode = 'check_violation';
  end if;

  select coalesce(max(n.sequence), 0) + 1 into v_seq from public.credit_notes n where n.invoice_id = inv.id;
  perform set_config('spector.invoice_change', 'on', true);
  insert into public.credit_notes (workspace_id, invoice_id, sequence, number, reason, note, total_cents, refunded_cents, kept_cents, credit_back_cents, issued_on, issued_by,
                                   issued_at, idempotency_key)
  values (inv.workspace_id, inv.id, v_seq,
          inv.number || '-CN-' || case when v_seq < 100 then lpad(v_seq::text, 2, '0') else v_seq::text end,
          v_reason, v_note, v_total, v_refunded, v_kept, v_back, private.billing_today(inv.workspace_id), (select auth.uid()),
          private.billing_now(inv.workspace_id), p_key)
  returning * into cn;
  update public.refunds r set credit_note_id = cn.id where r.workspace_id = inv.workspace_id and r.idempotency_key = p_key and r.invoice_id = inv.id;
  if v_kept > 0 then
    insert into public.client_credits (workspace_id, invoice_id, payment_id, credit_note_id, amount_cents, left_cents, kept_on, created_by)
    select inv.workspace_id, inv.id, (e ->> 'payment_id')::uuid, cn.id, (e ->> 'amount_cents')::bigint, (e ->> 'amount_cents')::bigint,
           private.billing_today(inv.workspace_id), (select auth.uid())
    from jsonb_array_elements(v_keeps) e;
  end if;
  if v_back > 0 then
    perform private.return_client_credit(inv.id, v_back);
  end if;
  insert into public.credit_note_lines (credit_note_id, workspace_id, position, invoice_line_id, description, amount_cents)
  select cn.id, inv.workspace_id, (x.ord - 1)::int, l.id,
         coalesce(nullif(btrim(l.description), ''), nullif(btrim(coalesce(x.line ->> 'description', '')), ''), 'Invoice line'),
         (x.line ->> 'amount_cents')::bigint
  from jsonb_array_elements(v_lines) with ordinality as x(line, ord)
  left join public.invoice_lines l on l.id = nullif(x.line ->> 'invoice_line_id', '')::uuid and l.invoice_id = inv.id;
  update public.invoices i set
    credited_cents = i.credited_cents + v_total,
    amount_paid_cents = i.amount_paid_cents - v_refunded - v_kept,
    client_credit_cents = i.client_credit_cents - v_back,
    amount_due_cents = i.amount_due_cents + v_returned - v_total,
    status = case when i.amount_due_cents + v_returned = v_total then 'paid'::public.invoice_status else i.status end,
    -- One already paid keeps its day.
    paid_at = case when i.amount_due_cents + v_returned = v_total then coalesce(i.paid_at, private.billing_now(i.workspace_id)) else i.paid_at end,
    updated_at = now()
  where i.id = inv.id;
  perform set_config('spector.invoice_change', '', true);
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'credit_note_issued', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('credit_note_id', cn.id, 'number', cn.number, 'amount_cents', cn.total_cents, 'reason', cn.reason,
                             'refunded_cents', nullif(cn.refunded_cents, 0),
                             'kept_cents', nullif(cn.kept_cents, 0), 'credit_back_cents', nullif(cn.credit_back_cents, 0)));
  return cn;
end;
$$;

-- As 20261228001150's, but not one that kept money or gave credit back.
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
  if cn.refunded_cents + cn.kept_cents + cn.credit_back_cents > 0 then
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

-- As 20261228001150's, with the client's credit.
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
    'client_credit_cents', inv.client_credit_cents,
    'kept_cents', (select coalesce(sum(p.kept_cents), 0) from public.payments p where p.invoice_id = inv.id),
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

-- As 20261224010250's and 20261228001150's: an invoice the client's credit paid in full is still sent, to say so.
create or replace function public.invoice_send(p_invoice uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  v_to jsonb;
  made uuid;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'open' and not (inv.status = 'paid' and inv.client_credit_cents > 0 and inv.amount_paid_cents = 0) then
    raise exception 'only an open invoice is sent' using errcode = 'check_violation';
  end if;
  v_to := private.invoice_recipients_json(inv.id, 'to');
  if jsonb_array_length(v_to) = 0 then
    raise exception 'an invoice is sent to at least one recipient' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_note, ''))) > 1000 then
    raise exception 'a note is up to 1,000 characters' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.email_outbox o where o.invoice_id = inv.id and o.kind = 'invoice' and o.status in ('queued', 'sending')) then
    raise exception 'this invoice is already on its way' using errcode = 'check_violation';
  end if;
  insert into public.email_outbox (workspace_id, invoice_id, kind, to_recipients, cc_recipients, note, requested_by)
  values (inv.workspace_id, inv.id, 'invoice', v_to, private.invoice_recipients_json(inv.id, 'cc'),
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into made;
  return made;
end;
$$;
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
       or (o.kind = 'invoice' and inv.status <> 'open'
           and not (inv.status = 'paid' and inv.client_credit_cents > 0 and inv.amount_paid_cents = 0))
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

-- As 20261228001150's, with what the new rows mean.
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
      when 'client_credit_applied' then 'Applied the client''s credit to invoice ' || label
      when 'client_credit_returned' then 'Gave back the client''s credit used on invoice ' || label
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;

-- ───────────────────────────── closing a matter ─────────────────────────────
-- As 20261228000510's, with what is left of the client's credit under billing.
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
    -- The client's money the firm still holds as credit from this matter: closing it leaves nothing to remind anyone.
    select 'billing', jsonb_build_array('client_credit', k.id, k.left_cents), k.id, 'Credit from ' || i.number, 'client_credit', null, null, k.left_cents, x.money, false
    from x join public.invoices i on i.matter_id = x.id
    join public.client_credits k on k.invoice_id = i.id and k.workspace_id = i.workspace_id
    where k.left_cents > 0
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
