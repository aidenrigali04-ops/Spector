-- M5 Invoicing, Slice 4d: disputes. A client's bank takes a payment back, asks the firm to answer, and decides. The
-- processor stays simulated; its dispute events are shaped like Stripe's and applied once.
--
-- What the database keeps true:
--
-- 1. A payment is disputed once, for all of it that hasn't been refunded. While the bank decides, nothing more of it is
--    refunded or kept as credit, and credit kept from it can't be used: the money may be gone.
-- 2. Until the bank decides, the invoice stays as it was. Losing takes the payment back: what it paid is owed again and
--    the invoice reopens, credit kept from it that is left is gone, and an invoice that used some owes that much again.
--    Winning lets go of all of it.
-- 3. The processor's fee is the firm's, from operating, won or lost: never the client's money.
-- 4. The firm answers once, in time: the bank reads one answer. Not answering loses, as accepting does.
-- 5. No reminder goes out while a dispute is open, or after one is lost until somebody at the firm resumes them.
-- 6. Who answers: whoever may issue a credit note (private.can_credit).
-- 7. The matter's lead and the firm's billing people are told when a dispute opens and what the bank decided. An answer
--    marks the first notice read for everyone.

-- Every table this changes, at once and before anything else, as 20261228001010 does: one after another, they'd deadlock
-- with a payment being taken.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.payments, public.client_credits, public.client_credit_uses, public.payment_provider_events,
        public.invoice_events, public.notifications in access exclusive mode;
      lock table public.invoices in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── tables ─────────────────────────────
-- What the client's bank holds of a payment while it decides, and keeps when the firm loses.
alter table public.payments
  add column disputed_cents bigint not null default 0,
  drop constraint payments_refunded,
  add constraint payments_refunded check (
    refunded_cents >= 0 and kept_cents >= 0 and disputed_cents >= 0 and refunded_cents + kept_cents + disputed_cents <= amount_cents
    and (refunded_cents + kept_cents + disputed_cents = 0 or status = 'succeeded')
    and (kept_cents = 0 or (destination = 'operating' and method <> 'trust_transfer'))
    and (disputed_cents = 0 or provider is not null));

-- Credit kept from a payment in dispute waits for the bank.
alter table public.client_credits add column held boolean not null default false;

-- 'disputed': gone with the payment it was kept from.
alter table public.client_credit_uses
  drop constraint client_credit_uses_kind_check,
  drop constraint client_credit_uses_check,
  add constraint client_credit_uses_kind_check check (kind in ('applied', 'returned', 'refunded', 'disputed')),
  add constraint client_credit_uses_check check (
    (kind = 'refunded') = (refund_id is not null) and (kind in ('applied', 'returned')) = (invoice_id is not null));

create table public.payment_disputes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  payment_id uuid not null unique,
  provider_id text not null unique check (length(provider_id) between 1 and 200),
  -- What the client's bank says, in the processor's words.
  reason text not null check (reason in ('fraudulent', 'unrecognized', 'duplicate', 'product_not_received', 'credit_not_processed', 'general')),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  -- How much of it had been kept as the client's credit. The rest is what the payment still paid on its invoice.
  credit_cents bigint not null default 0,
  fee_cents bigint not null default 1500 check (fee_cents >= 0),
  fee_account public.payment_destination not null default 'operating',
  status text not null default 'needs_response' check (status in ('needs_response', 'under_review', 'won', 'lost')),
  opened_on date not null,
  -- The last day the bank takes an answer.
  respond_by date not null,
  answer text check (answer is null or length(btrim(answer)) between 1 and 5000),
  responded_at timestamptz,
  responded_by uuid references auth.users (id),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id),
  -- Set when the bank has the answer.
  decides_on date,
  closed_on date,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  foreign key (payment_id, workspace_id) references public.payments (id, workspace_id) on delete cascade,
  constraint payment_disputes_credit check (credit_cents between 0 and amount_cents),
  constraint payment_disputes_fee_from_operating check (fee_account = 'operating'),
  constraint payment_disputes_steps check (
    (status in ('won', 'lost')) = (closed_on is not null)
    and (answer is null) = (responded_at is null)
    and (responded_at is null or accepted_at is null)
    and (decides_on is null or answer is not null)
    and (status <> 'under_review' or decides_on is not null))
);
create index payment_disputes_invoice_idx on public.payment_disputes (invoice_id, workspace_id);
create index payment_disputes_payment_idx on public.payment_disputes (payment_id, workspace_id);
create index payment_disputes_workspace_idx on public.payment_disputes (workspace_id, opened_on desc);
create index payment_disputes_open_idx on public.payment_disputes (workspace_id, respond_by) where status in ('needs_response', 'under_review');
create index payment_disputes_responded_by_idx on public.payment_disputes (responded_by) where responded_by is not null;
create index payment_disputes_accepted_by_idx on public.payment_disputes (accepted_by) where accepted_by is not null;

-- What went to the bank with the answer.
create table public.payment_dispute_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  dispute_id uuid not null,
  position integer not null check (position between 1 and 5),
  -- In the dispute-evidence bucket, at <firm>/<dispute>/<file>.
  path text not null unique check (length(path) <= 300),
  name text not null check (length(btrim(name)) between 1 and 200),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 4000000),
  created_at timestamptz not null default now(),
  unique (dispute_id, position),
  foreign key (dispute_id, workspace_id) references public.payment_disputes (id, workspace_id) on delete cascade
);
create index payment_dispute_files_dispute_idx on public.payment_dispute_files (dispute_id, workspace_id);
create index payment_dispute_files_workspace_idx on public.payment_dispute_files (workspace_id);

alter table public.payment_disputes enable row level security;
alter table public.payment_dispute_files enable row level security;
revoke all on public.payment_disputes, public.payment_dispute_files from anon, authenticated;
grant select on public.payment_disputes, public.payment_dispute_files to authenticated;
create policy payment_disputes_read on public.payment_disputes for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id)));
create policy payment_dispute_files_read on public.payment_dispute_files for select to authenticated using (
  exists (select 1 from public.payment_disputes d where d.id = dispute_id));

alter table public.payment_provider_events drop constraint payment_provider_events_type_check;
alter table public.payment_provider_events add constraint payment_provider_events_type_check check (type in (
  'payment_intent.processing', 'payment_intent.requires_action', 'payment_intent.succeeded', 'payment_intent.payment_failed',
  'refund.updated', 'refund.failed',
  'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed'
));

alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created',
  'approval_requested', 'approved', 'approval_returned', 'line_moved', 'line_split', 'repriced',
  'sent', 'reminder_sent', 'receipt_sent', 'email_failed', 'reminders_paused', 'reminders_resumed',
  'revised', 'credit_note_issued', 'credit_note_voided', 'credit_note_sent',
  'refunded', 'refund_succeeded', 'refund_failed', 'refund_recorded', 'refund_sent',
  'client_credit_applied', 'client_credit_returned', 'client_credit_taken_back',
  'dispute_opened', 'dispute_responded', 'dispute_accepted', 'dispute_won', 'dispute_lost'
));

-- A private bucket for what goes to the bank. No member policies: the server reads and writes after checking who asks.
do $$
begin
  if exists (select 1 from pg_catalog.pg_namespace where nspname = 'storage')
    and exists (select 1 from pg_catalog.pg_tables where schemaname = 'storage' and tablename = 'buckets')
  then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('dispute-evidence', 'dispute-evidence', false, 4000000, array['application/pdf', 'image/png', 'image/jpeg'])
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ───────────────────────────── the bank's side ─────────────────────────────
-- The firm loses: the payment is the client's bank's. Runs inside dispute_apply_event, which holds the locks on every
-- invoice this touches.
create or replace function private.dispute_take_back(d public.payment_disputes)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  c public.client_credits;
  used record;
  v_gone bigint;
  v_now timestamptz := private.billing_now(d.workspace_id);
  v_today date := private.billing_today(d.workspace_id);
begin
  if not private.invoice_change_allowed() then
    raise exception 'dispute_apply_event takes a payment back' using errcode = 'insufficient_privilege';
  end if;
  select * into p from public.payments x where x.id = d.payment_id;
  -- Its own invoice: what the payment still paid there.
  update public.invoices i set
    amount_paid_cents = i.amount_paid_cents - p.disputed_cents,
    amount_due_cents = i.amount_due_cents + p.disputed_cents,
    status = case when i.status = 'paid' and p.disputed_cents > 0 then private.invoice_reopens_as(i.id) else i.status end,
    paid_at = case when i.status = 'paid' and p.disputed_cents > 0 then null else i.paid_at end,
    updated_at = now()
  where i.id = d.invoice_id;
  -- Credit kept from it: taken off the invoices that used it, and gone.
  for c in select x.* from public.client_credits x where x.payment_id = p.id order by x.created_at, x.id for update of x loop
    v_gone := c.left_cents;
    for used in select u.invoice_id, sum(case u.kind when 'applied' then u.amount_cents else -u.amount_cents end)::bigint as cents
                from public.client_credit_uses u where u.credit_id = c.id and u.invoice_id is not null
                group by u.invoice_id order by u.invoice_id loop
      continue when used.cents <= 0;
      update public.invoices i set
        client_credit_cents = i.client_credit_cents - used.cents,
        amount_due_cents = i.amount_due_cents + used.cents,
        status = case when i.status = 'paid' then private.invoice_reopens_as(i.id) else i.status end,
        paid_at = null,
        updated_at = now()
      where i.id = used.invoice_id;
      insert into public.client_credit_uses (workspace_id, credit_id, kind, amount_cents, invoice_id, used_on)
      values (d.workspace_id, c.id, 'returned', used.cents, used.invoice_id, v_today);
      insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
      values (used.invoice_id, d.workspace_id, 'client_credit_taken_back', null, v_now, jsonb_build_object('amount_cents', used.cents));
      v_gone := v_gone + used.cents;
    end loop;
    if v_gone > 0 then
      insert into public.client_credit_uses (workspace_id, credit_id, kind, amount_cents, used_on)
      values (d.workspace_id, c.id, 'disputed', v_gone, v_today);
    end if;
    update public.client_credits x set left_cents = 0, held = false where x.id = c.id;
  end loop;
  update public.payments x set disputed_cents = x.amount_cents - x.refunded_cents, kept_cents = 0 where x.id = p.id;
end;
$$;
revoke all on function private.dispute_take_back(public.payment_disputes) from public, anon;
grant execute on function private.dispute_take_back(public.payment_disputes) to authenticated, service_role;

-- What the processor says about a dispute, applied once by the event's id. p_provider_id is the dispute's; the payment
-- it is about comes with charge.dispute.created. One that arrives before its payment has succeeded is refused, so the
-- processor sends it again.
create or replace function public.dispute_apply_event(p_event_id text, p_type text, p_provider_id text, p_payload jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  d public.payment_disputes;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_payment uuid;
  v_outcome text := 'ignored';
  v_today date;
  v_event text;
begin
  perform private.billing_server_only();
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  if p_type = 'charge.dispute.created' then
    v_payment := (select x.id from public.payments x where x.provider_id = v_payload ->> 'payment_intent');
  else
    v_payment := (select x.payment_id from public.payment_disputes x where x.provider_id = p_provider_id);
  end if;
  -- Every invoice the payment reaches, in one order: its own, and those that used credit kept from it. Then the payment.
  perform 1 from public.invoices i
    where i.id = (select x.invoice_id from public.payments x where x.id = v_payment)
       or i.id in (select u.invoice_id from public.client_credit_uses u join public.client_credits c on c.id = u.credit_id where c.payment_id = v_payment)
    order by i.id for update;
  select * into p from public.payments x where x.id = v_payment for update;
  if p.id is null or p.status <> 'succeeded' then
    raise exception 'no payment has that processor id' using errcode = 'foreign_key_violation';
  end if;
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  v_today := private.billing_today(p.workspace_id);
  select * into d from public.payment_disputes x where x.payment_id = p.id for update;

  if p_type = 'charge.dispute.created' then
    if d.id is null and p.amount_cents > p.refunded_cents then
      update public.payments x set disputed_cents = x.amount_cents - x.refunded_cents - x.kept_cents where x.id = p.id;
      perform 1 from public.client_credits c where c.payment_id = p.id order by c.created_at, c.id for update;
      update public.client_credits c set held = true where c.payment_id = p.id;
      insert into public.payment_disputes (workspace_id, invoice_id, payment_id, provider_id, reason, amount_cents, credit_cents, opened_on, respond_by)
      values (p.workspace_id, p.invoice_id, p.id, p_provider_id,
              case when v_payload ->> 'reason' in ('fraudulent', 'unrecognized', 'duplicate', 'product_not_received', 'credit_not_processed')
                   then v_payload ->> 'reason' else 'general' end,
              p.amount_cents - p.refunded_cents, p.kept_cents, v_today, v_today + 14)
      returning * into d;
      v_event := 'dispute_opened';
    end if;
  elsif p_type = 'charge.dispute.updated' then
    if d.status = 'needs_response' and d.responded_at is not null and v_payload ->> 'status' = 'under_review' then
      update public.payment_disputes x set status = 'under_review', decides_on = v_today + 7 where x.id = d.id;
      v_outcome := 'applied';
    end if;
  elsif p_type = 'charge.dispute.closed' and d.status in ('needs_response', 'under_review') and v_payload ->> 'status' in ('won', 'lost') then
    perform set_config('spector.invoice_change', 'on', true);
    if v_payload ->> 'status' = 'lost' then
      perform private.dispute_take_back(d);
    else
      update public.payments x set disputed_cents = 0 where x.id = p.id;
      update public.client_credits c set held = false where c.payment_id = p.id;
    end if;
    perform set_config('spector.invoice_change', '', true);
    update public.payment_disputes x set status = v_payload ->> 'status', closed_on = v_today where x.id = d.id returning * into d;
    v_event := 'dispute_' || d.status;
  end if;

  if v_event is not null then
    v_outcome := 'applied';
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (d.invoice_id, d.workspace_id, v_event, null, private.billing_now(d.workspace_id),
            jsonb_strip_nulls(jsonb_build_object('dispute_id', d.id, 'payment_id', p.id, 'amount_cents', d.amount_cents, 'reason', d.reason,
                                                 'method', p.method, 'card_last4', p.card_last4,
                                                 'fee_cents', case when v_event = 'dispute_opened' then d.fee_cents end,
                                                 'respond_by', case when v_event = 'dispute_opened' then d.respond_by end)));
  end if;
  insert into public.payment_provider_events (id, workspace_id, payment_id, type, payload, outcome)
  values (p_event_id, p.workspace_id, p.id, p_type, v_payload, v_outcome);
  return v_outcome;
end;
$$;
revoke all on function public.dispute_apply_event(text, text, text, jsonb) from public, anon;
grant execute on function public.dispute_apply_event(text, text, text, jsonb) to authenticated, service_role;

-- What the billing run does about disputes: hand over an answer or an acceptance the processor doesn't have yet, let the
-- time to answer run out, and ask for the bank's decision when its day comes.
create or replace function public.disputes_to_work(p_workspace uuid default null)
returns table (provider_id text, step text, answer text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.billing_server_only();
  return query
    select d.provider_id,
           case when d.status = 'under_review' then 'decide' when d.responded_at is not null then 'submit' else 'lose' end,
           d.answer
    from public.payment_disputes d
    where d.status in ('needs_response', 'under_review') and (p_workspace is null or d.workspace_id = p_workspace)
      and case when d.status = 'under_review' then d.decides_on <= private.billing_today(d.workspace_id)
               else d.responded_at is not null or d.accepted_at is not null or d.respond_by < private.billing_today(d.workspace_id) end
    order by d.created_at, d.id;
end;
$$;
revoke all on function public.disputes_to_work(uuid) from public, anon;
grant execute on function public.disputes_to_work(uuid) to authenticated, service_role;

-- ───────────────────────────── the firm's side ─────────────────────────────
-- The dispute a member may answer, locked with its invoice, while it still waits for the firm.
create or replace function private.dispute_to_answer(p_dispute uuid)
returns public.payment_disputes language plpgsql security definer set search_path = '' as $$
declare
  d public.payment_disputes;
  inv public.invoices;
begin
  select i.* into inv from public.invoices i where i.id = (select x.invoice_id from public.payment_disputes x where x.id = p_dispute) for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'dispute not found' using errcode = 'foreign_key_violation';
  end if;
  if not private.can_credit(inv.id) then
    raise exception 'the matter''s lead attorney, an admin or the owner answers a dispute' using errcode = 'SP403';
  end if;
  select * into d from public.payment_disputes x where x.id = p_dispute for update;
  if d.status <> 'needs_response' or d.responded_at is not null or d.accepted_at is not null then
    raise exception 'this dispute has been answered' using errcode = 'SP409';
  end if;
  return d;
end;
$$;
revoke all on function private.dispute_to_answer(uuid) from public, anon;
grant execute on function private.dispute_to_answer(uuid) to authenticated, service_role;

-- The firm's one answer. p_files: [{path, name, content_type, size_bytes}], already stored by the server.
create or replace function public.dispute_respond(p_dispute uuid, p_answer text, p_files jsonb default '[]'::jsonb)
returns public.payment_disputes language plpgsql security definer set search_path = '' as $$
declare
  d public.payment_disputes := private.dispute_to_answer(p_dispute);
  v_files jsonb := coalesce(p_files, '[]'::jsonb);
begin
  if d.respond_by < private.billing_today(d.workspace_id) then
    raise exception 'the time to answer this dispute has passed' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_answer, ''))) not between 1 and 5000 then
    raise exception 'an answer is up to 5,000 characters' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 5 then
    raise exception 'the bank takes up to 5 files' using errcode = 'check_violation';
  end if;
  begin
    insert into public.payment_dispute_files (workspace_id, dispute_id, position, path, name, content_type, size_bytes)
    select d.workspace_id, d.id, f.n, f.file ->> 'path', left(btrim(f.file ->> 'name'), 200), f.file ->> 'content_type', (f.file ->> 'size_bytes')::integer
    from jsonb_array_elements(v_files) with ordinality f (file, n);
  exception when invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'check the files' using errcode = 'check_violation';
  end;
  if exists (select 1 from public.payment_dispute_files f where f.dispute_id = d.id and not starts_with(f.path, d.workspace_id || '/' || d.id || '/')) then
    raise exception 'a file sent with an answer is that dispute''s' using errcode = 'check_violation';
  end if;
  if (select coalesce(sum(f.size_bytes), 0) from public.payment_dispute_files f where f.dispute_id = d.id) > 4000000 then
    raise exception 'the bank takes up to 4 MB in all' using errcode = 'check_violation';
  end if;
  update public.payment_disputes x set answer = btrim(p_answer), responded_at = private.billing_now(d.workspace_id), responded_by = (select auth.uid())
  where x.id = d.id returning * into d;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (d.invoice_id, d.workspace_id, 'dispute_responded', (select auth.uid()), private.billing_now(d.workspace_id),
          jsonb_build_object('dispute_id', d.id, 'payment_id', d.payment_id, 'amount_cents', d.amount_cents, 'files', jsonb_array_length(v_files)));
  return d;
end;
$$;
revoke all on function public.dispute_respond(uuid, text, jsonb) from public, anon;
grant execute on function public.dispute_respond(uuid, text, jsonb) to authenticated, service_role;

-- The firm lets the client's bank keep the money. The processor closes it as lost.
create or replace function public.dispute_accept(p_dispute uuid)
returns public.payment_disputes language plpgsql security definer set search_path = '' as $$
declare
  d public.payment_disputes := private.dispute_to_answer(p_dispute);
begin
  update public.payment_disputes x set accepted_at = private.billing_now(d.workspace_id), accepted_by = (select auth.uid())
  where x.id = d.id returning * into d;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (d.invoice_id, d.workspace_id, 'dispute_accepted', (select auth.uid()), private.billing_now(d.workspace_id),
          jsonb_build_object('dispute_id', d.id, 'payment_id', d.payment_id, 'amount_cents', d.amount_cents));
  return d;
end;
$$;
revoke all on function public.dispute_accept(uuid) from public, anon;
grant execute on function public.dispute_accept(uuid) to authenticated, service_role;

-- As 20261224010250's, and held while a client's bank is deciding, and after it took a payment back: whoever resumes them
-- has talked to the client.
create or replace function private.reminders_paused(p_invoice uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payment_disputes d where d.invoice_id = p_invoice and d.status in ('needs_response', 'under_review'))
    or coalesce((select e.type <> 'reminders_resumed' from public.invoice_events e
                 where e.invoice_id = p_invoice and e.type in ('reminders_paused', 'reminders_resumed', 'dispute_lost', 'client_credit_taken_back')
                 order by e.at desc, e.id desc limit 1), false);
$$;

-- ───────────────────────────── telling the firm ─────────────────────────────
alter table public.notifications add column dispute_id uuid references public.payment_disputes (id) on delete cascade;
create index notifications_dispute_idx on public.notifications (dispute_id) where dispute_id is not null;

-- The kind joins the checks that list them, whatever other kinds those hold by now. `detail` says what became of it.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_detail_kind')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname, replace(c.def, 'ARRAY[', 'ARRAY[''dispute''::text, '));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_dispute_pair check ((kind = 'dispute') = (dispute_id is not null)),
  add constraint notifications_dispute_says check (
    case kind when 'dispute' then object = 'matter' and detail in ('opened', 'won', 'lost') else true end is true);

-- Who hears of a matter's disputes: whoever leads it, and the firm's billing people; its owners and admins when nobody
-- who leads it hears. Only those who can open the matter and see billing (private.can_see_billing's roles). Asked of
-- other members, so only the database asks it: granted, and refusing inside, as private.access_answerers does.
create or replace function private.dispute_hearers(p_matter uuid)
returns setof uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks who hears of a dispute' using errcode = 'insufficient_privilege';
  end if;
  return query
    with can as (
      select wm.user_id, wm.role::text as role, wm.user_id is not distinct from m.lead_id or exists (
               select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = wm.user_id and t.role = 'lead') as leads
      from public.matters m
      join public.workspace_members wm on wm.workspace_id = m.workspace_id
      where m.id = p_matter and wm.role in ('owner', 'admin', 'billing', 'attorney')
        and private.agreement_member_reads_matter(wm.user_id, m.id) and private.hears(m.workspace_id, wm.user_id, 'assignments')
    )
    select c.user_id from can c
    where c.leads or c.role = 'billing' or (c.role in ('owner', 'admin') and not exists (select 1 from can l where l.leads));
end;
$$;
revoke all on function private.dispute_hearers(uuid) from public, anon;
grant execute on function private.dispute_hearers(uuid) to authenticated, service_role;

create or replace function private.notify_dispute()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications n set read_at = now() where n.dispute_id = new.id and n.read_at is null;
  -- Accepting is the firm's own decision, so what follows from it is no news.
  if (tg_op = 'INSERT' and new.status = 'needs_response') or (new.status in ('won', 'lost') and new.accepted_at is null) then
    insert into public.notifications (workspace_id, user_id, kind, object, record_id, dispute_id, detail)
    select new.workspace_id, who, 'dispute', 'matter', i.matter_id, new.id, case when tg_op = 'INSERT' then 'opened' else new.status end
    from public.invoices i cross join lateral private.dispute_hearers(i.matter_id) who
    where i.id = new.invoice_id;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_dispute() from public, anon, authenticated;
create trigger payment_disputes_notify after insert on public.payment_disputes
  for each row execute function private.notify_dispute();
-- Answered or accepted, or decided.
create trigger payment_disputes_notify_changed after update of status, responded_at, accepted_at on public.payment_disputes
  for each row when ((new.status is distinct from old.status and new.status in ('won', 'lost'))
                     or (old.responded_at is null and new.responded_at is not null)
                     or (old.accepted_at is null and new.accepted_at is not null))
  execute function private.notify_dispute();

-- ───────────────────────────── money the bank holds ─────────────────────────────
-- As 20261228001020's, without credit kept from a payment in dispute.
create or replace function private.usable_client_credit(p_invoice uuid)
returns table (credit_id uuid) language sql stable security definer set search_path = '' as $$
  select c.id
  from public.invoices inv
  join public.invoices src on src.workspace_id = inv.workspace_id and src.client_id = inv.client_id
  join public.matters m on m.id = src.matter_id
  join public.client_credits c on c.invoice_id = src.id
  where inv.id = p_invoice and private.can_see_invoice_on(inv.workspace_id, inv.matter_id)
    and c.left_cents > 0 and not c.held and (src.matter_id = inv.matter_id or m.access = 'open');
$$;

-- As 20261228001020's. A dispute that opened while this waited for the credit has put it on hold.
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
           where x.id in (select u.credit_id from private.usable_client_credit(p_invoice) u) and x.left_cents > 0 and not x.held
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

-- As 20261228001020's: nothing is kept of what the client's bank holds.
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
    if x.cents > p.amount_cents - p.refunded_cents - p.kept_cents - p.disputed_cents then
      raise exception 'no more is kept than is left of the payment' using errcode = 'check_violation';
    end if;
    update public.payments y set kept_cents = y.kept_cents + x.cents where y.id = p.id;
    v_total := v_total + x.cents;
  end loop;
  return v_total;
end;
$$;

-- As 20261228001020's: nor refunded.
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
    if x.cents > p.amount_cents - p.refunded_cents - p.kept_cents - p.disputed_cents then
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

-- As 20261228001020's, once the bank has decided.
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
  if c.held then
    raise exception 'the client''s bank is deciding on the payment this credit came from' using errcode = 'check_violation';
  end if;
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

-- ───────────────────────────── what the client, the audit log and closing say ─────────────────────────────
-- As 20261228001020's, and what the client's bank took back.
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
        'card_last4', p.card_last4, 'settles_on', p.settles_on,
        'taken_back_cents', (select d.amount_cents from public.payment_disputes d where d.payment_id = p.id and d.status = 'lost')
      ) order by p.created_at)
      from public.payments p where p.invoice_id = inv.id and p.status in ('succeeded', 'processing')), '[]'::jsonb)
  );
end;
$$;

-- As 20261228001020's, with disputes.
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
      when 'client_credit_taken_back' then 'Took back the client''s credit used on invoice ' || label || ', after a lost dispute'
      when 'dispute_opened' then 'A client''s bank disputed a payment on invoice ' || label
      when 'dispute_responded' then 'Answered a dispute on invoice ' || label
      when 'dispute_accepted' then 'Accepted a dispute on invoice ' || label
      when 'dispute_won' then 'Won a dispute on invoice ' || label
      when 'dispute_lost' then 'Lost a dispute on invoice ' || label
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;

-- As 20261228001020's, with open disputes under billing.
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
    -- A bank still deciding can take the money back after the matter is closed, and there is a day to answer by.
    select 'billing', jsonb_build_array('dispute', d.id, d.status), d.id, 'Payment on ' || i.number, 'dispute', null,
           case when d.status = 'needs_response' and d.responded_at is null then d.respond_by end, d.amount_cents, x.money, false
    from x join public.invoices i on i.matter_id = x.id
    join public.payment_disputes d on d.invoice_id = i.id and d.workspace_id = i.workspace_id
    where d.status in ('needs_response', 'under_review')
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
