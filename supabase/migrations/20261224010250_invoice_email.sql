-- M5, Slice 3b: sending invoices by email, reminders and receipts.
--
-- An email is a row in email_outbox: what kind it is, which invoice, and who it goes to. The words, the PDF and the
-- pay link are made by the server when it sends, so no link that opens a pay page is ever kept here. A member who
-- sees an invoice queues its email; the server claims queued rows, sends them, and says how each went. Reminders
-- are queued by the scheduled job from each firm's schedule, once each, and are skipped once an invoice is paid or
-- void. A receipt is queued when an online payment succeeds.

alter table public.billing_settings
  add column reminders_on boolean not null default false,
  -- Days from the due date: negative is before it. The firm's schedule, at most eight steps.
  add column reminder_offsets integer[] not null default '{-3,0,7,14}'
    check (cardinality(reminder_offsets) <= 8 and -60 <= all (reminder_offsets) and 180 >= all (reminder_offsets));

alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created',
  'approval_requested', 'approved', 'approval_returned', 'line_moved', 'line_split', 'repriced',
  'sent', 'reminder_sent', 'receipt_sent', 'email_failed', 'reminders_paused', 'reminders_resumed'
));

-- One invoice's reminders can be held back (a bill in dispute, a payment plan) while the firm's stay on. A
-- finalized invoice's row doesn't change, so the hold is read from its timeline: the later of paused and resumed.
create or replace function private.reminders_paused(p_invoice uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select e.type = 'reminders_paused' from public.invoice_events e
                   where e.invoice_id = p_invoice and e.type in ('reminders_paused', 'reminders_resumed')
                   order by e.at desc, e.id desc limit 1), false);
$$;
revoke all on function private.reminders_paused(uuid) from public;
grant execute on function private.reminders_paused(uuid) to authenticated, service_role;

create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  invoice_id uuid not null,
  kind text not null check (kind in ('invoice', 'reminder', 'receipt')),
  -- Reminders: days from the due date. Receipts: what was paid.
  reminder_offset integer,
  amount_cents bigint check (amount_cents is null or amount_cents > 0),
  -- Receipts: the payment it is for, so the receipt gives that payment's day and method. Not a key: it is only read.
  payment_id uuid,
  -- Who it goes to, as the invoice named them when it was queued: [{"name": "", "email": ""}].
  to_recipients jsonb not null check (jsonb_typeof(to_recipients) = 'array' and jsonb_array_length(to_recipients) between 1 and 20),
  cc_recipients jsonb not null default '[]'::jsonb check (jsonb_typeof(cc_recipients) = 'array' and jsonb_array_length(cc_recipients) <= 20),
  note text check (note is null or length(note) between 1 and 1000),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or length(last_error) <= 500),
  dedupe_key text unique check (dedupe_key is null or length(dedupe_key) between 1 and 200),
  requested_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  send_after timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  check ((kind = 'reminder') = (reminder_offset is not null))
);
create index email_outbox_invoice_idx on public.email_outbox (invoice_id, workspace_id);
create index email_outbox_workspace_idx on public.email_outbox (workspace_id);
create index email_outbox_requested_by_idx on public.email_outbox (requested_by) where requested_by is not null;
create index email_outbox_due_idx on public.email_outbox (send_after) where status in ('queued', 'sending');

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
-- Read by whoever sees the invoice; written only through the functions below.
grant select on public.email_outbox to authenticated;
create policy email_outbox_read on public.email_outbox for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id and private.can_see_invoice_on(i.workspace_id, i.matter_id))
);

-- An invoice's To or Cc recipients as the outbox keeps them.
create or replace function private.invoice_recipients_json(p_invoice uuid, p_kind text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'email', r.email) order by r.position), '[]'::jsonb)
  from public.invoice_recipients r where r.invoice_id = p_invoice and r.kind = p_kind
    and (not private.is_member_session() or exists (
      select 1 from public.invoices i where i.id = p_invoice and private.can_see_invoice_on(i.workspace_id, i.matter_id)));
$$;
revoke all on function private.invoice_recipients_json(uuid, text) from public, anon;
grant execute on function private.invoice_recipients_json(uuid, text) to authenticated, service_role;

-- Queues an open invoice's email to its recipients, with an optional note from the sender. Returns the outbox row.
-- One at a time: while one is on its way a second is refused, so a double click sends once.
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
  if inv.status <> 'open' then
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
revoke all on function public.invoice_send(uuid, text) from public, anon;
grant execute on function public.invoice_send(uuid, text) to authenticated, service_role;

-- The server takes up to p_limit emails whose time has come and marks them as sending. One that no longer has a
-- reason to go is skipped here: any email about a void invoice, and a reminder for one that is paid, has nothing
-- left to pay, or has a bank transfer on its way. An email left as sending for ten minutes is taken again.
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
revoke all on function public.email_outbox_claim(integer, uuid) from public, anon;
grant execute on function public.email_outbox_claim(integer, uuid) to authenticated, service_role;

-- How a claimed email went. Sent: the invoice's timeline says so, to whom. Not sent: it waits and is tried again,
-- three times in all, and then the timeline says it could not be sent.
create or replace function public.email_outbox_finish(p_id uuid, p_ok boolean, p_error text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  o public.email_outbox;
  emails jsonb;
begin
  perform private.billing_server_only();
  select * into o from public.email_outbox x where x.id = p_id for update;
  if o.id is null or o.status <> 'sending' then
    return 'ignored';
  end if;
  select coalesce(jsonb_agg(r ->> 'email'), '[]'::jsonb) into emails from jsonb_array_elements(o.to_recipients) r;
  if p_ok then
    update public.email_outbox x set status = 'sent', sent_at = now(), last_error = null where x.id = o.id;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    values (o.invoice_id, o.workspace_id,
            case o.kind when 'invoice' then 'sent' when 'reminder' then 'reminder_sent' else 'receipt_sent' end,
            o.requested_by, private.billing_now(o.workspace_id),
            jsonb_strip_nulls(jsonb_build_object('to', emails, 'offset', o.reminder_offset, 'amount_cents', o.amount_cents)));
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
revoke all on function public.email_outbox_finish(uuid, boolean, text) from public, anon;
grant execute on function public.email_outbox_finish(uuid, boolean, text) to authenticated, service_role;

-- Queues the reminder each open invoice is due, on its firm's clock and schedule: the latest step whose day has
-- come, once. Steps passed before reminders were on, or while an earlier one waited, are not sent late. Returns how
-- many were queued.
create or replace function public.invoice_reminders_queue(p_workspace uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  perform private.billing_server_only();
  with due as (
    select i.id, i.workspace_id,
           (select max(x) from unnest(s.reminder_offsets) x where private.billing_today(i.workspace_id) >= i.due_on + x) as step
    from public.invoices i
    join public.billing_settings s on s.workspace_id = i.workspace_id
    where s.reminders_on and not private.reminders_paused(i.id) and i.status = 'open' and i.amount_due_cents > 0 and i.due_on is not null
      and (p_workspace is null or i.workspace_id = p_workspace)
      and exists (select 1 from public.invoice_recipients r where r.invoice_id = i.id and r.kind = 'to')
      and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status = 'processing')
  ), made as (
    insert into public.email_outbox (workspace_id, invoice_id, kind, reminder_offset, to_recipients, cc_recipients, dedupe_key)
    select d.workspace_id, d.id, 'reminder', d.step, private.invoice_recipients_json(d.id, 'to'), private.invoice_recipients_json(d.id, 'cc'),
           'reminder:' || d.id || ':' || d.step
    from due d
    where d.step is not null
      -- A step is sent on its day or within the week after, not months late.
      and private.billing_today(d.workspace_id) <= (select i.due_on from public.invoices i where i.id = d.id) + d.step + 7
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*)::int into n from made;
  return n;
end;
$$;
revoke all on function public.invoice_reminders_queue(uuid) from public, anon;
grant execute on function public.invoice_reminders_queue(uuid) to authenticated, service_role;

-- Holds back, or lets go again, the reminders for one invoice. Anyone who sees the invoice; it is on the timeline.
create or replace function public.invoice_pause_reminders(p_invoice uuid, p_paused boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'open' or p_paused is null then
    raise exception 'only an open invoice has reminders' using errcode = 'check_violation';
  end if;
  if private.reminders_paused(inv.id) = p_paused then
    return;
  end if;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, case when p_paused then 'reminders_paused' else 'reminders_resumed' end,
          (select auth.uid()), private.billing_now(inv.workspace_id), '{}'::jsonb);
end;
$$;
revoke all on function public.invoice_pause_reminders(uuid, boolean) from public, anon;
grant execute on function public.invoice_pause_reminders(uuid, boolean) to authenticated, service_role;

-- A receipt for an online payment, queued when the timeline learns it succeeded. A payment the firm records by hand
-- (a check, a wire) sends none: the firm tells its client.
create or replace function private.queue_payment_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_to jsonb;
  cents bigint := nullif(new.details ->> 'amount_cents', '')::bigint;
begin
  select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'email', r.email) order by r.position), '[]'::jsonb) into v_to
  from public.invoice_recipients r where r.invoice_id = new.invoice_id and r.kind = 'to';
  if jsonb_array_length(v_to) > 0 and cents > 0 then
    insert into public.email_outbox (workspace_id, invoice_id, kind, amount_cents, payment_id, to_recipients, dedupe_key)
    values (new.workspace_id, new.invoice_id, 'receipt', cents, nullif(new.details ->> 'payment_id', '')::uuid, v_to, 'receipt:' || new.id)
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.queue_payment_receipt() from public;
create trigger invoice_events_receipt
  after insert on public.invoice_events
  for each row when (new.type = 'payment_succeeded')
  execute function private.queue_payment_receipt();

-- The firm's reminder schedule, set by an owner or an admin.
create or replace function public.billing_set_reminders(p_workspace uuid, p_on boolean, p_offsets integer[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not private.is_workspace_admin(p_workspace) then
    raise exception 'only an owner or an admin sets reminders' using errcode = 'SP403';
  end if;
  if p_on is null or p_offsets is null or cardinality(p_offsets) > 8
     or exists (select 1 from unnest(p_offsets) x where x is null or x < -60 or x > 180) then
    raise exception 'a schedule has up to eight steps, from 60 days before to 180 days after' using errcode = 'check_violation';
  end if;
  update public.billing_settings b
  set reminders_on = p_on, reminder_offsets = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(p_offsets) x),
      updated_at = now()
  where b.workspace_id = p_workspace;
end;
$$;
revoke all on function public.billing_set_reminders(uuid, boolean, integer[]) from public, anon;
grant execute on function public.billing_set_reminders(uuid, boolean, integer[]) to authenticated, service_role;

-- The server keeps the hash of an invoice's pay link when it writes one into an email, as a member's Copy link does.
create or replace function public.invoice_pay_link_ensure(p_invoice uuid, p_token_hash bytea)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.billing_server_only();
  if p_token_hash is null or octet_length(p_token_hash) <> 32 then
    raise exception 'a pay link is kept as its SHA-256' using errcode = 'check_violation';
  end if;
  insert into public.invoice_pay_links (invoice_id, workspace_id, token_hash)
  select i.id, i.workspace_id, p_token_hash from public.invoices i where i.id = p_invoice and i.status <> 'draft'
  on conflict (invoice_id) do update set token_hash = excluded.token_hash
    where public.invoice_pay_links.token_hash is distinct from excluded.token_hash;
end;
$$;
revoke all on function public.invoice_pay_link_ensure(uuid, bytea) from public, anon;
grant execute on function public.invoice_pay_link_ensure(uuid, bytea) to authenticated, service_role;

-- ───────────────────────────── the audit log names the new events ─────────────────────────────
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
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;
revoke all on function private.audit_invoice_event() from public;
