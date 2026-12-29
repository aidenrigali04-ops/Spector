-- M5 Invoicing, Slice 5c: retainer requests. The firm asks a client to pay money in advance on a matter. It is the
-- client's until it is earned, so all of it goes into trust.
--
-- What the database keeps true:
--
-- 1. A payment belongs to an invoice or to a request, never both. One on a request goes into trust, whole: a card's fee
--    is the firm's, from operating, as for every payment.
-- 2. A request takes no more than it asked for, counting a bank transfer on its way. It is paid when all of it is in.
-- 3. The amount a client pays comes from the request, never from the browser.
-- 4. A request is canceled only while nothing is on its way. What has already come in stays recorded.
-- 5. Nothing here is billed, collected or owed: a request isn't an invoice. Nor is it a balance: what came in is
--    recorded, and what is left in trust is the trust account's to say.
-- 6. Who sees and asks: whoever sees the matter's invoices.
--
-- It replaces three functions, each to know a payment or an email that is on a request: payment_apply_event (last in
-- 20261228001016), email_outbox_claim (20261228001020) and email_outbox_finish (20261228001019).

-- Every table this changes, at once and before anything else, as 20261228001037 does.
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
      lock table public.payments, public.email_outbox in access exclusive mode;
      lock table public.payment_provider_events, public.matters, public.workspaces in share row exclusive mode;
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
create table public.retainer_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Whose request it is follows from the matter, so it moves with the matter when a client is merged.
  matter_id uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  received_cents bigint not null default 0 check (received_cents between 0 and amount_cents),
  status text not null default 'open' check (status in ('open', 'paid', 'canceled')),
  asked_on date not null,
  due_on date not null,
  -- The firm's words to the client.
  note text check (note is null or length(note) between 1 and 1000),
  -- Who it is emailed to: [{"name": "", "email": ""}]. None when the firm sends the link itself.
  recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(recipients) = 'array' and jsonb_array_length(recipients) <= 10),
  idempotency_key uuid not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  canceled_at timestamptz,
  unique (workspace_id, idempotency_key),
  unique (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  check ((status = 'paid') = (received_cents = amount_cents)),
  check ((status = 'paid') = (paid_at is not null)),
  check ((status = 'canceled') = (canceled_at is not null))
);
create index retainer_requests_matter_idx on public.retainer_requests (matter_id, workspace_id);
create index retainer_requests_workspace_idx on public.retainer_requests (workspace_id, created_at desc);
create index retainer_requests_created_by_idx on public.retainer_requests (created_by) where created_by is not null;

-- The link a client pays from: the token's SHA-256, as invoice_pay_links keeps an invoice's. No member reads it.
create table public.retainer_pay_links (
  retainer_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default now(),
  last_viewed_on date,
  foreign key (retainer_id, workspace_id) references public.retainer_requests (id, workspace_id) on delete cascade
);
create index retainer_pay_links_retainer_idx on public.retainer_pay_links (retainer_id, workspace_id);
create index retainer_pay_links_workspace_idx on public.retainer_pay_links (workspace_id);

create table public.retainer_events (
  id bigint generated always as identity primary key,
  retainer_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type text not null check (type in (
    'asked', 'sent', 'viewed', 'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'receipt_sent',
    'email_failed', 'canceled'
  )),
  actor_id uuid references auth.users (id),
  at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  foreign key (retainer_id, workspace_id) references public.retainer_requests (id, workspace_id) on delete cascade
);
create index retainer_events_retainer_idx on public.retainer_events (retainer_id, workspace_id);
create index retainer_events_workspace_idx on public.retainer_events (workspace_id);
create index retainer_events_actor_idx on public.retainer_events (actor_id) where actor_id is not null;

alter table public.payments
  alter column invoice_id drop not null,
  add column retainer_id uuid,
  add constraint payments_retainer_fk foreign key (retainer_id, workspace_id) references public.retainer_requests (id, workspace_id),
  add constraint payments_on_one check (num_nonnulls(invoice_id, retainer_id) = 1),
  add constraint payments_retainer_to_trust check (retainer_id is null or destination = 'trust');
create index payments_retainer_idx on public.payments (retainer_id, workspace_id) where retainer_id is not null;

alter table public.email_outbox
  alter column invoice_id drop not null,
  add column retainer_id uuid,
  add constraint email_outbox_retainer_fk foreign key (retainer_id, workspace_id) references public.retainer_requests (id, workspace_id) on delete cascade,
  drop constraint email_outbox_kind_check,
  add constraint email_outbox_kind_check check (kind in ('invoice', 'reminder', 'receipt', 'credit_note', 'refund', 'retainer', 'retainer_receipt')),
  add constraint email_outbox_on_one check (num_nonnulls(invoice_id, retainer_id) = 1),
  add constraint email_outbox_retainer_check check ((kind in ('retainer', 'retainer_receipt')) = (retainer_id is not null));
create index email_outbox_retainer_idx on public.email_outbox (retainer_id, workspace_id) where retainer_id is not null;

-- ───────────────────────────── who reads and writes ─────────────────────────────
alter table public.retainer_requests enable row level security;
alter table public.retainer_pay_links enable row level security;
alter table public.retainer_events enable row level security;
revoke all on public.retainer_requests, public.retainer_pay_links, public.retainer_events from anon, authenticated;
grant select on public.retainer_requests, public.retainer_events to authenticated;
create policy retainer_requests_read on public.retainer_requests for select to authenticated using (private.can_see_invoice_on(workspace_id, matter_id));
create policy retainer_events_read on public.retainer_events for select to authenticated using (
  exists (select 1 from public.retainer_requests r where r.id = retainer_id and private.can_see_invoice_on(r.workspace_id, r.matter_id))
);

-- A payment and an email are read by whoever sees what they are on: the invoice, or the request.
drop policy payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id))
  or exists (select 1 from public.retainer_requests r where r.id = retainer_id and private.can_see_invoice_on(r.workspace_id, r.matter_id))
);
drop policy email_outbox_read on public.email_outbox;
create policy email_outbox_read on public.email_outbox for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id))
  or exists (select 1 from public.retainer_requests r where r.id = retainer_id and private.can_see_invoice_on(r.workspace_id, r.matter_id))
);

-- Whoever can only view the matter changes none of it (private.refuse_viewer, 20261228001559). What can be on either has
-- a guard for each: the one that names nothing says nothing.
create trigger a_view_only before insert or update or delete on public.retainer_requests for each row execute function private.refuse_viewer();
create trigger a_view_only_after after insert or update on public.retainer_requests for each row execute function private.refuse_viewer();
create trigger a_view_only before insert or update or delete on public.retainer_pay_links
  for each row execute function private.refuse_viewer('parent', 'retainer_requests', 'retainer_id');
create trigger a_view_only before insert or update or delete on public.retainer_events
  for each row execute function private.refuse_viewer('parent', 'retainer_requests', 'retainer_id');
create trigger a_view_only_retainer before insert or update or delete on public.payments
  for each row execute function private.refuse_viewer('parent', 'retainer_requests', 'retainer_id');
create trigger a_view_only_retainer before insert or update or delete on public.email_outbox
  for each row execute function private.refuse_viewer('parent', 'retainer_requests', 'retainer_id');
create trigger a_view_only_retainer before insert or update or delete on public.payment_provider_events
  for each row execute function private.refuse_viewer('parent', 'payments', 'payment_id', 'retainer_requests', 'retainer_id');

-- The timeline writes the audit log, on the matter: what happened, with no amounts.
create or replace function private.audit_retainer_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  select x.id, x.client_id into m from public.retainer_requests r join public.matters x on x.id = r.matter_id where r.id = new.retainer_id;
  perform private.audit(
    new.workspace_id,
    'retainer.' || new.type,
    case new.type
      when 'asked' then 'Asked the client for a retainer'
      when 'sent' then 'Sent a retainer request by email'
      when 'viewed' then 'The client opened a retainer request'
      when 'payment_recorded' then 'Recorded a payment into trust on a retainer request'
      when 'payment_processing' then 'A bank transfer started on a retainer request'
      when 'payment_succeeded' then 'Received a payment into trust on a retainer request'
      when 'payment_failed' then 'A payment failed on a retainer request'
      when 'receipt_sent' then 'Sent a receipt for a payment on a retainer request'
      when 'email_failed' then 'An email about a retainer request could not be sent'
      else 'Canceled a retainer request'
    end,
    'retainer', new.retainer_id::text, '{}'::jsonb, new.actor_id, m.id, m.client_id
  );
  return new;
end;
$$;
revoke all on function private.audit_retainer_event() from public, anon, authenticated;
create trigger retainer_events_audit after insert on public.retainer_events for each row execute function private.audit_retainer_event();

-- ───────────────────────────── helpers ─────────────────────────────
-- What can still be paid on a request: asked, less what came in and what is on its way.
create or replace function private.retainer_left_cents(p_retainer uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select r.amount_cents - r.received_cents - coalesce((
    select sum(p.amount_cents) from public.payments p where p.retainer_id = r.id and p.status = 'processing'), 0)::bigint
  from public.retainer_requests r
  where r.id = p_retainer and (not private.is_member_session() or private.can_see_invoice_on(r.workspace_id, r.matter_id));
$$;
revoke all on function private.retainer_left_cents(uuid) from public, anon;
grant execute on function private.retainer_left_cents(uuid) to authenticated, service_role;

-- The helpers below are the functions' own: a member who calls one is refused.
create or replace function private.retainer_says(r public.retainer_requests, p_type text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database writes a timeline' using errcode = 'insufficient_privilege';
  end if;
  insert into public.retainer_events (retainer_id, workspace_id, type, actor_id, at, details)
  values (r.id, r.workspace_id, p_type, (select auth.uid()), private.billing_now(r.workspace_id), jsonb_strip_nulls(p_details));
end;
$$;
revoke all on function private.retainer_says(public.retainer_requests, text, jsonb) from public, anon;
grant execute on function private.retainer_says(public.retainer_requests, text, jsonb) to authenticated, service_role;

-- A card payment that was started and not finished was for what was left then: it is ended once that changes, so the
-- client can't complete it for the old amount.
create or replace function private.retainer_end_unfinished(p_retainer uuid, p_why text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database ends a payment' using errcode = 'insufficient_privilege';
  end if;
  update public.payments p set status = 'failed', failure_message = p_why
  where p.retainer_id = p_retainer and p.status in ('requires_payment_method', 'requires_action');
end;
$$;
revoke all on function private.retainer_end_unfinished(uuid, text) from public, anon;
grant execute on function private.retainer_end_unfinished(uuid, text) to authenticated, service_role;

-- A succeeded payment counted on its request, once, with the request already locked. One made online gets a receipt; one
-- the firm records by hand doesn't: the firm tells its client.
create or replace function private.count_retainer_payment(p public.payments, p_event text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  r public.retainer_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database counts a payment' using errcode = 'insufficient_privilege';
  end if;
  update public.retainer_requests x set
    received_cents = x.received_cents + p.amount_cents,
    status = case when x.received_cents + p.amount_cents = x.amount_cents then 'paid' else x.status end,
    paid_at = case when x.received_cents + p.amount_cents = x.amount_cents then private.billing_now(x.workspace_id) end
  where x.id = p.retainer_id returning * into r;
  perform private.retainer_says(r, p_event, jsonb_build_object(
    'payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'reference', p.reference, 'card_last4', p.card_last4));
  if p_event = 'payment_succeeded' and jsonb_array_length(r.recipients) > 0 then
    insert into public.email_outbox (workspace_id, retainer_id, kind, amount_cents, payment_id, to_recipients, dedupe_key)
    values (r.workspace_id, r.id, 'retainer_receipt', p.amount_cents, p.id, r.recipients, 'retainer-receipt:' || p.id)
    on conflict (dedupe_key) do nothing;
  end if;
end;
$$;
revoke all on function private.count_retainer_payment(public.payments, text) from public, anon;
grant execute on function private.count_retainer_payment(public.payments, text) to authenticated, service_role;

-- Who a request goes to, as the outbox keeps recipients: each address once, with its name.
create or replace function private.retainer_recipients(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  clean jsonb;
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return '[]'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 10
     or exists (select 1 from jsonb_array_elements(p) x where jsonb_typeof(x) <> 'object'
                or coalesce(btrim(x ->> 'email'), '') !~ '^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$' or length(btrim(x ->> 'email')) > 320
                or length(coalesce(x ->> 'name', '')) > 200) then
    raise exception 'a request goes to up to ten people, each with an email address' using errcode = 'check_violation';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'email', o.email) order by o.n), '[]'::jsonb) into clean
  from (select distinct on (lower(btrim(x ->> 'email'))) btrim(coalesce(x ->> 'name', '')) as name, btrim(x ->> 'email') as email, n
        from jsonb_array_elements(p) with ordinality e (x, n) order by lower(btrim(x ->> 'email')), n) o;
  return clean;
end;
$$;
revoke all on function private.retainer_recipients(jsonb) from public, anon;
grant execute on function private.retainer_recipients(jsonb) to authenticated, service_role;

-- ───────────────────────────── asking ─────────────────────────────
-- Asks for a retainer on a matter. p_fields: amount_cents, due_on, an optional note to the client, recipients, and email:
-- whether to queue its email now. The same key returns the same request, so a second press asks once.
create or replace function public.retainer_ask(p_matter uuid, p_key uuid, p_fields jsonb)
returns public.retainer_requests language plpgsql security definer set search_path = '' as $$
declare
  m record;
  r public.retainer_requests;
  v_amount bigint;
  v_due date;
  v_note text := nullif(btrim(coalesce(p_fields ->> 'note', '')), '');
  v_to jsonb;
  v_email boolean;
  today date;
begin
  if (select auth.uid()) is null or p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'asking for a retainer takes a member, a key and its fields' using errcode = 'check_violation';
  end if;
  select x.id, x.workspace_id, x.status into m from public.matters x where x.id = p_matter and x.deleted_at is null;
  if m.id is null or not private.can_see_invoice_on(m.workspace_id, m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  -- One already made is still returned to whoever made it.
  if m.status = 'closed' and not exists (select 1 from public.retainer_requests x where x.workspace_id = m.workspace_id and x.idempotency_key = p_key) then
    raise exception 'a closed matter takes no request' using errcode = 'check_violation';
  end if;
  today := private.billing_today(m.workspace_id);
  begin
    v_amount := (p_fields ->> 'amount_cents')::bigint;
    v_due := (p_fields ->> 'due_on')::date;
    v_email := coalesce((p_fields ->> 'email')::boolean, false);
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'check the amount and the day' using errcode = 'check_violation';
  end;
  if v_amount is null or v_amount not between 1 and 999999999999 then
    raise exception 'a request is for more than nothing' using errcode = 'check_violation';
  end if;
  if v_due is null or v_due < today or v_due > today + 366 then
    raise exception 'the day to pay by is today or later, within a year' using errcode = 'check_violation';
  end if;
  if length(v_note) > 1000 then
    raise exception 'a note is up to 1,000 characters' using errcode = 'check_violation';
  end if;
  v_to := private.retainer_recipients(p_fields -> 'recipients');
  if v_email and jsonb_array_length(v_to) = 0 then
    raise exception 'a request is emailed to at least one person' using errcode = 'check_violation';
  end if;
  insert into public.retainer_requests (workspace_id, matter_id, amount_cents, asked_on, due_on, note, recipients, idempotency_key, created_by, created_at)
  values (m.workspace_id, m.id, v_amount, today, v_due, v_note, v_to, p_key, (select auth.uid()), private.billing_now(m.workspace_id))
  on conflict (workspace_id, idempotency_key) do nothing
  returning * into r;
  if r.id is null then
    select * into r from public.retainer_requests x where x.workspace_id = m.workspace_id and x.idempotency_key = p_key;
    if r.matter_id <> m.id then
      raise exception 'that key was used for another request' using errcode = 'check_violation';
    end if;
    return r;
  end if;
  perform private.retainer_says(r, 'asked', jsonb_build_object('amount_cents', r.amount_cents, 'due_on', r.due_on));
  if v_email then
    insert into public.email_outbox (workspace_id, retainer_id, kind, to_recipients, requested_by)
    values (r.workspace_id, r.id, 'retainer', r.recipients, (select auth.uid()));
  end if;
  return r;
end;
$$;
revoke all on function public.retainer_ask(uuid, uuid, jsonb) from public, anon;
grant execute on function public.retainer_ask(uuid, uuid, jsonb) to authenticated, service_role;

-- A request the caller sees, locked for a change; one they don't see isn't there.
create or replace function private.retainer_to_change(p_retainer uuid)
returns public.retainer_requests language plpgsql security invoker set search_path = '' as $$
declare
  r public.retainer_requests;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database locks a request' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.retainer_requests x where x.id = p_retainer for update;
  if r.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(r.workspace_id, r.matter_id) then
    raise exception 'request not found' using errcode = 'foreign_key_violation';
  end if;
  return r;
end;
$$;
revoke all on function private.retainer_to_change(uuid) from public, anon;
grant execute on function private.retainer_to_change(uuid) to authenticated, service_role;

-- Emails an open request, again or for the first time, to p_recipients from now on. One at a time, as an invoice is sent.
create or replace function public.retainer_send(p_retainer uuid, p_recipients jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.retainer_requests := private.retainer_to_change(p_retainer);
  v_to jsonb := private.retainer_recipients(p_recipients);
  made uuid;
begin
  if r.status <> 'open' or private.retainer_left_cents(r.id) <= 0 then
    raise exception 'only a request with something left to pay is sent' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(v_to) = 0 then
    raise exception 'a request is emailed to at least one person' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.email_outbox o where o.retainer_id = r.id and o.kind = 'retainer' and o.status in ('queued', 'sending')) then
    raise exception 'this request is already on its way' using errcode = 'check_violation';
  end if;
  update public.retainer_requests x set recipients = v_to where x.id = r.id;
  insert into public.email_outbox (workspace_id, retainer_id, kind, to_recipients, requested_by)
  values (r.workspace_id, r.id, 'retainer', v_to, (select auth.uid()))
  returning id into made;
  return made;
end;
$$;
revoke all on function public.retainer_send(uuid, jsonb) from public, anon;
grant execute on function public.retainer_send(uuid, jsonb) to authenticated, service_role;

-- Takes a request back. Not while a bank transfer is on its way: that money arrives whatever the request says.
create or replace function public.retainer_cancel(p_retainer uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.retainer_requests := private.retainer_to_change(p_retainer);
begin
  if r.status = 'canceled' then
    return;
  end if;
  if r.status <> 'open' then
    raise exception 'a request that was paid stays paid' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.payments p where p.retainer_id = r.id and p.status = 'processing') then
    raise exception 'a payment on this request is still processing' using errcode = 'check_violation';
  end if;
  perform private.retainer_end_unfinished(r.id, 'The request was canceled before this payment was completed.');
  update public.retainer_requests x set status = 'canceled', canceled_at = private.billing_now(x.workspace_id) where x.id = r.id;
  perform private.retainer_says(r, 'canceled');
end;
$$;
revoke all on function public.retainer_cancel(uuid) from public, anon;
grant execute on function public.retainer_cancel(uuid) to authenticated, service_role;

-- Records a check, a wire or cash received on a request, in full or in part. It went into trust. The same key returns the
-- same payment.
create or replace function public.retainer_payment_record(p_retainer uuid, p_key uuid, p_fields jsonb)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  r public.retainer_requests := private.retainer_to_change(p_retainer);
  p public.payments;
  v_method public.payment_method;
  v_amount bigint;
  v_on date;
begin
  if p_key is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'recording a payment takes a key and its fields' using errcode = 'check_violation';
  end if;
  select * into p from public.payments x where x.workspace_id = r.workspace_id and x.idempotency_key = p_key;
  if p.id is not null then
    if p.retainer_id is distinct from r.id then
      raise exception 'that key was used for another payment' using errcode = 'check_violation';
    end if;
    return p;
  end if;
  if r.status <> 'open' then
    raise exception 'only an open request takes a payment' using errcode = 'check_violation';
  end if;
  begin
    v_method := (p_fields ->> 'method')::public.payment_method;
    v_amount := (p_fields ->> 'amount_cents')::bigint;
    v_on := coalesce(nullif(p_fields ->> 'received_on', '')::date, private.billing_today(r.workspace_id));
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'check the method, amount and date' using errcode = 'check_violation';
  end;
  if v_method is null or v_method not in ('check', 'wire', 'cash') then
    raise exception 'a check, a wire or cash is recorded by hand' using errcode = 'check_violation';
  end if;
  if v_amount is null or v_amount <= 0 or v_amount > private.retainer_left_cents(r.id) then
    raise exception 'a payment is more than nothing and no more than is left to pay' using errcode = 'check_violation';
  end if;
  if v_on > private.billing_today(r.workspace_id) then
    raise exception 'a payment is recorded on the day it was received, not ahead' using errcode = 'check_violation';
  end if;
  perform private.retainer_end_unfinished(r.id, 'The amount due changed before this payment was completed.');
  insert into public.payments (workspace_id, retainer_id, method, status, amount_cents, destination, received_on, reference,
                               idempotency_key, created_by, succeeded_at)
  values (r.workspace_id, r.id, v_method, 'succeeded', v_amount, 'trust', v_on,
          nullif(left(btrim(coalesce(p_fields ->> 'reference', '')), 200), ''), p_key, (select auth.uid()), private.billing_now(r.workspace_id))
  returning * into p;
  perform private.count_retainer_payment(p, 'payment_recorded');
  return p;
end;
$$;
revoke all on function public.retainer_payment_record(uuid, uuid, jsonb) from public, anon;
grant execute on function public.retainer_payment_record(uuid, uuid, jsonb) to authenticated, service_role;

-- ───────────────────────────── the pay page ─────────────────────────────
-- Keeps the hash of a request's link: for a member who sees the request, and for the server when it writes the link into
-- an email.
create or replace function public.retainer_pay_link_register(p_retainer uuid, p_token_hash bytea)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.retainer_requests;
begin
  select * into r from public.retainer_requests x where x.id = p_retainer;
  if r.id is null or (private.is_member_session() and not private.can_see_invoice_on(r.workspace_id, r.matter_id)) then
    raise exception 'request not found' using errcode = 'foreign_key_violation';
  end if;
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'a pay link is kept as its SHA-256' using errcode = 'check_violation';
  end if;
  insert into public.retainer_pay_links (retainer_id, workspace_id, token_hash) values (r.id, r.workspace_id, p_token_hash)
  on conflict (retainer_id) do update set token_hash = excluded.token_hash
    where public.retainer_pay_links.token_hash is distinct from excluded.token_hash;
end;
$$;
revoke all on function public.retainer_pay_link_register(uuid, bytea) from public, anon;
grant execute on function public.retainer_pay_link_register(uuid, bytea) to authenticated, service_role;

create or replace function private.retainer_for_token(p_token text)
returns uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database opens a pay link' using errcode = 'insufficient_privilege';
  end if;
  return (select l.retainer_id from public.retainer_pay_links l
          where p_token is not null and length(p_token) between 20 and 200 and l.token_hash = sha256(convert_to(p_token, 'UTF8')));
end;
$$;
revoke all on function private.retainer_for_token(text) from public, anon;
grant execute on function private.retainer_for_token(text) to authenticated, service_role;

-- The pay page's read of a request: what its client may see of it, or null for a link that isn't one. A canceled request
-- says so and nothing more. The firm's payment instructions are for invoices, whose money goes to operating, so they
-- aren't here. With p_viewed, opening it is on the timeline at most once a firm day.
create or replace function public.retainer_page(p_token text, p_viewed boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.retainer_requests;
  firm record;
  m record;
  today date;
begin
  perform private.billing_server_only();
  select * into r from public.retainer_requests x where x.id = private.retainer_for_token(p_token);
  if r.id is null then
    return null;
  end if;
  select w.name, w.timezone into firm from public.workspaces w where w.id = r.workspace_id;
  if r.status = 'canceled' then
    return jsonb_build_object('status', 'canceled', 'firm_name', firm.name);
  end if;
  today := private.billing_today(r.workspace_id);
  if p_viewed then
    update public.retainer_pay_links l set last_viewed_on = today where l.retainer_id = r.id and l.last_viewed_on is distinct from today;
    if found then
      perform private.retainer_says(r, 'viewed');
    end if;
  end if;
  select x.name, x.number, c.name as client_name into m
  from public.matters x join public.clients c on c.id = x.client_id where x.id = r.matter_id;
  return jsonb_build_object(
    'status', r.status,
    'firm_name', firm.name,
    'client_name', m.client_name,
    'matter_name', m.name,
    'matter_number', m.number,
    'asked_on', r.asked_on,
    'due_on', r.due_on,
    'past_due', r.status = 'open' and r.due_on < today,
    'note', r.note,
    'amount_cents', r.amount_cents,
    'received_cents', r.received_cents,
    'left_cents', private.retainer_left_cents(r.id),
    'time_zone', coalesce(firm.timezone, 'UTC'),
    'paid_at', r.paid_at,
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'method', p.method, 'status', p.status, 'amount_cents', p.amount_cents, 'received_on', p.received_on,
        'card_last4', p.card_last4, 'settles_on', p.settles_on) order by p.created_at, p.id)
      from public.payments p where p.retainer_id = r.id and p.status in ('succeeded', 'processing')), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.retainer_page(text, boolean) from public, anon;
grant execute on function public.retainer_page(text, boolean) to authenticated, service_role;

-- As payment_start (20261228001016) for an invoice: a payment of what is left, into trust. The page says what it showed,
-- and a different amount isn't charged. The same key returns the same payment.
create or replace function public.retainer_payment_start(p_token text, p_method public.payment_method, p_key uuid, p_expected_cents bigint default null)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  r public.retainer_requests;
  p public.payments;
  v_amount bigint;
  today date;
begin
  perform private.billing_server_only();
  select * into r from public.retainer_requests x where x.id = private.retainer_for_token(p_token) for update;
  if r.id is null then
    raise exception 'that payment link is not one' using errcode = 'foreign_key_violation';
  end if;
  if p_key is null then
    raise exception 'a payment takes a key' using errcode = 'check_violation';
  end if;
  select * into p from public.payments x where x.workspace_id = r.workspace_id and x.idempotency_key = p_key;
  if p.id is not null then
    if p.retainer_id is distinct from r.id then
      raise exception 'that key was used for another payment' using errcode = 'check_violation';
    end if;
    return p;
  end if;
  if r.status <> 'open' then
    raise exception 'this request can no longer be paid' using errcode = 'check_violation';
  end if;
  if p_method not in ('card', 'bank_transfer') then
    raise exception 'the pay page takes a card or a bank transfer' using errcode = 'check_violation';
  end if;
  perform private.retainer_end_unfinished(r.id, 'The payment was not completed.');
  v_amount := private.retainer_left_cents(r.id);
  if v_amount <= 0 then
    raise exception 'a payment for this request is already processing' using errcode = 'check_violation';
  end if;
  if p_expected_cents is not null and p_expected_cents <> v_amount then
    raise exception 'the amount to pay changed' using errcode = 'check_violation';
  end if;
  today := private.billing_today(r.workspace_id);
  insert into public.payments (workspace_id, retainer_id, method, status, amount_cents, destination, received_on, idempotency_key,
                               provider, provider_id, settles_on)
  values (r.workspace_id, r.id, p_method,
          case when p_method = 'bank_transfer' then 'processing'::public.payment_status else 'requires_payment_method'::public.payment_status end,
          v_amount, 'trust', today, p_key, 'simulated', 'pi_sim_' || replace(gen_random_uuid()::text, '-', ''),
          case when p_method = 'bank_transfer' then private.add_business_days(today, 3) end)
  returning * into p;
  if p_method = 'bank_transfer' then
    perform private.retainer_says(r, 'payment_processing',
      jsonb_build_object('payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'settles_on', p.settles_on));
  end if;
  return p;
end;
$$;
revoke all on function public.retainer_payment_start(text, public.payment_method, uuid, bigint) from public, anon;
grant execute on function public.retainer_payment_start(text, public.payment_method, uuid, bigint) to authenticated, service_role;

-- As 20261228001016's, and a payment on a request is counted there. The request is locked before the payment, as an
-- invoice is.
create or replace function public.payment_apply_event(p_event_id text, p_type text, p_provider_id text, p_payload jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  r public.retainer_requests;
  v_outcome text := 'ignored';
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  perform private.billing_server_only();
  if exists (select 1 from public.payment_provider_events e where e.id = p_event_id) then
    return 'duplicate';
  end if;
  -- The invoice or the request first, as everything that changes what is due locks it, then the payment.
  perform 1 from public.invoices i where i.id = (select x.invoice_id from public.payments x where x.provider_id = p_provider_id) for update;
  select * into r from public.retainer_requests q where q.id = (select x.retainer_id from public.payments x where x.provider_id = p_provider_id) for update;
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
    if p.retainer_id is null then
      perform private.count_payment(p, 'payment_succeeded');
    else
      perform private.count_retainer_payment(p, 'payment_succeeded');
    end if;
    v_outcome := 'applied';
  elsif p_type = 'payment_intent.payment_failed' and p.status in ('requires_payment_method', 'requires_action', 'processing') then
    update public.payments x set
      status = 'failed',
      failure_message = left(coalesce(nullif(v_payload ->> 'message', ''), 'The payment failed.'), 500),
      card_last4 = case when x.method = 'card' and (v_payload ->> 'last4') ~ '^\d{4}$' then v_payload ->> 'last4' else x.card_last4 end
    where x.id = p.id returning * into p;
    if p.retainer_id is null then
      insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
      values (p.invoice_id, p.workspace_id, 'payment_failed', null, private.billing_now(p.workspace_id),
              jsonb_build_object('payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'message', p.failure_message,
                                 'card_last4', p.card_last4));
    else
      perform private.retainer_says(r, 'payment_failed', jsonb_build_object(
        'payment_id', p.id, 'method', p.method, 'amount_cents', p.amount_cents, 'message', p.failure_message, 'card_last4', p.card_last4));
    end if;
    v_outcome := 'applied';
  end if;
  insert into public.payment_provider_events (id, workspace_id, payment_id, type, payload, outcome)
  values (p_event_id, p.workspace_id, p.id, p_type, v_payload, v_outcome);
  return v_outcome;
end;
$$;

-- ───────────────────────────── its emails ─────────────────────────────
-- How an email went, on the timeline of what it is about.
create or replace function private.email_says(o public.email_outbox, p_type text, p_details jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database writes a timeline' using errcode = 'insufficient_privilege';
  end if;
  if o.retainer_id is null then
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (o.invoice_id, o.workspace_id, p_type, o.requested_by, private.billing_now(o.workspace_id), p_details);
  else
    insert into public.retainer_events (retainer_id, workspace_id, type, actor_id, at, details)
    values (o.retainer_id, o.workspace_id, p_type, o.requested_by, private.billing_now(o.workspace_id), p_details);
  end if;
end;
$$;
revoke all on function private.email_says(public.email_outbox, text, jsonb) from public, anon;
grant execute on function private.email_says(public.email_outbox, text, jsonb) to authenticated, service_role;

-- As 20261228001020's, and an email about a request goes while there is something left to pay on it.
create or replace function public.email_outbox_claim(p_limit integer default 20, p_workspace uuid default null)
returns setof public.email_outbox language plpgsql security definer set search_path = '' as $$
declare
  o public.email_outbox;
  inv public.invoices;
  r public.retainer_requests;
  stale boolean;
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
      perform private.email_says(o, 'email_failed', jsonb_build_object(
        'kind', o.kind, 'to', (select coalesce(jsonb_agg(t ->> 'email'), '[]'::jsonb) from jsonb_array_elements(o.to_recipients) t)));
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
    if o.retainer_id is not null then
      select * into r from public.retainer_requests x where x.id = o.retainer_id;
      stale := case o.kind when 'retainer' then r.status <> 'open' or private.retainer_left_cents(r.id) <= 0
                           else o.created_at < now() - interval '7 days' end;
    else
      select * into inv from public.invoices i where i.id = o.invoice_id;
      stale := (inv.status in ('void', 'draft') and o.kind <> 'refund')
        or (o.kind = 'invoice' and inv.status <> 'open'
            and not (inv.status = 'paid' and inv.client_credit_cents > 0 and inv.amount_paid_cents = 0))
        or (o.kind = 'credit_note' and not exists (
              select 1 from public.credit_notes c where c.id = o.credit_note_id and c.status = 'issued'))
        or (o.kind = 'refund' and not exists (
              select 1 from public.refunds f where f.id = o.refund_id and f.status in ('pending', 'succeeded')))
        -- A receipt that waited a week (email was off) is no longer news.
        or (o.kind in ('receipt', 'refund') and o.created_at < now() - interval '7 days')
        or (o.kind = 'reminder' and (inv.status <> 'open' or inv.amount_due_cents <= 0 or private.reminders_paused(inv.id)
            or exists (select 1 from public.payments p where p.invoice_id = inv.id and p.status = 'processing')));
    end if;
    if stale then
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

-- As 20261228001019's, on the timeline of the request where it is about one.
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
  select coalesce(jsonb_agg(t ->> 'email'), '[]'::jsonb) into emails from jsonb_array_elements(o.to_recipients) t;
  select n.number into note_number from public.credit_notes n where n.id = o.credit_note_id;
  if p_ok then
    update public.email_outbox x set status = 'sent', sent_at = now(), last_error = null where x.id = o.id;
    perform private.email_says(o,
      case o.kind when 'invoice' then 'sent' when 'reminder' then 'reminder_sent' when 'credit_note' then 'credit_note_sent'
                  when 'refund' then 'refund_sent' when 'retainer' then 'sent'
                  else 'receipt_sent' end,
      jsonb_strip_nulls(jsonb_build_object('to', emails, 'offset', o.reminder_offset, 'amount_cents', o.amount_cents, 'number', note_number)));
    return 'sent';
  end if;
  if o.attempts >= 3 then
    update public.email_outbox x set status = 'failed', last_error = left(coalesce(p_error, 'not sent'), 500) where x.id = o.id;
    perform private.email_says(o, 'email_failed', jsonb_build_object('kind', o.kind, 'to', emails));
    return 'failed';
  end if;
  update public.email_outbox x
  set status = 'queued', last_error = left(coalesce(p_error, 'not sent'), 500), send_after = now() + make_interval(mins => 5 * o.attempts)
  where x.id = o.id;
  return 'retry';
end;
$$;
