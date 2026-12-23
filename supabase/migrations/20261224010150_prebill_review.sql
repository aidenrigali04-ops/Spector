-- M5 Invoicing, slice 2b: pre-bill review and the approval request.
--
-- On a draft, a line can be written down (by an amount; the editor turns a percent into one), marked no charge,
-- moved to another matter with a note, split in two, or repriced at today's rates. The line keeps what it came
-- to before the adjustment, so the invoice can show both.
--
-- Approval: someone in billing asks; the matter's lead attorney (or an admin or the owner) approves the draft as
-- it stands or sends it back with a note. An approved draft can be finalized by anyone in billing. Any change to
-- the draft after that needs approval again: what is finalized is what was approved.

-- ───────────────────────────── a line's adjustment ─────────────────────────────
alter table public.invoice_lines
  add column list_cents bigint check (list_cents is null or list_cents between 0 and 9999999999),
  add column write_down_cents bigint not null default 0 check (write_down_cents >= 0),
  add column no_charge boolean not null default false,
  add column adjust_note text check (adjust_note is null or length(adjust_note) between 1 and 500);
-- No adjustment: nothing kept. Adjusted: the line comes to its amount before, less the write-down, or to nothing.
alter table public.invoice_lines add constraint invoice_lines_adjustment check (
  (list_cents is null and write_down_cents = 0 and not no_charge and adjust_note is null)
  or (list_cents is not null and kind <> 'adjustment'
      and ((no_charge and write_down_cents = 0 and amount_cents = 0)
           or (not no_charge and write_down_cents between 1 and list_cents and amount_cents = list_cents - write_down_cents)))
);

-- ───────────────────────────── the approval request ─────────────────────────────
alter table public.invoices
  add column approval_requested_by uuid references auth.users (id),
  add column approval_requested_at timestamptz,
  add column approval_request_note text check (approval_request_note is null or length(approval_request_note) between 1 and 1000),
  add column approval_returned_by uuid references auth.users (id),
  add column approval_returned_at timestamptz,
  add column approval_return_note text check (approval_return_note is null or length(approval_return_note) between 1 and 1000);
create index invoices_approval_requested_by_idx on public.invoices (approval_requested_by);
create index invoices_approval_returned_by_idx on public.invoices (approval_returned_by);
create index invoices_approval_waiting_idx on public.invoices (workspace_id, approval_requested_at) where approval_requested_at is not null;

alter table public.invoice_events drop constraint invoice_events_type_check;
alter table public.invoice_events add constraint invoice_events_type_check check (type in (
  'created', 'edited', 'finalized', 'voided', 'marked_uncollectible', 'pdf_stored',
  'payment_recorded', 'payment_processing', 'payment_succeeded', 'payment_failed', 'viewed', 'pay_link_created',
  'approval_requested', 'approved', 'approval_returned', 'line_moved', 'line_split', 'repriced'
));

-- A draft that changes after it was approved, or after approval was asked for, needs asking again.
create or replace function private.reset_invoice_approval()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'draft' and new.status = 'draft' and new.version is distinct from old.version then
    if old.approval = 'approved' then
      new.approval := 'waiting';
      new.approved_by := null;
      new.approved_at := null;
    end if;
    new.approval_requested_by := null;
    new.approval_requested_at := null;
    new.approval_request_note := null;
  end if;
  return new;
end;
$$;
revoke all on function private.reset_invoice_approval() from public;
create trigger invoices_reset_approval
  before update of version on public.invoices
  for each row execute function private.reset_invoice_approval();

-- The draft a pre-bill action works on: locked, the caller's to see, still a draft, and the version they read.
create or replace function private.draft_for_review(p_invoice uuid, p_version integer)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice for update;
  if inv.id is null or (select auth.uid()) is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  if inv.version is distinct from p_version then
    raise exception 'this draft changed since it was read' using errcode = 'SP409';
  end if;
  return inv;
end;
$$;
revoke all on function private.draft_for_review(uuid, integer) from public, anon;
grant execute on function private.draft_for_review(uuid, integer) to authenticated, service_role;

-- Asks the matter's lead attorney to approve the draft as it stands. Returns the invoice.
create or replace function public.invoice_request_approval(p_invoice uuid, p_version integer, p_note text default null)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  inv := private.draft_for_review(p_invoice, p_version);
  if inv.approval <> 'waiting' then
    raise exception 'this draft does not need approval' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.invoice_lines l where l.invoice_id = inv.id) then
    raise exception 'an invoice has at least one line' using errcode = 'check_violation';
  end if;
  update public.invoices i
  set approval_requested_by = (select auth.uid()), approval_requested_at = private.billing_now(i.workspace_id),
      approval_request_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
      approval_returned_by = null, approval_returned_at = null, approval_return_note = null
  where i.id = inv.id returning * into inv;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at)
  values (inv.id, inv.workspace_id, 'approval_requested', (select auth.uid()), private.billing_now(inv.workspace_id));
  return inv;
end;
$$;
revoke all on function public.invoice_request_approval(uuid, integer, text) from public, anon;
grant execute on function public.invoice_request_approval(uuid, integer, text) to authenticated, service_role;

-- Approves the draft as it stands (the version read). Only the lead attorney, an admin or the owner.
create or replace function public.invoice_approve(p_invoice uuid, p_version integer)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  inv := private.draft_for_review(p_invoice, p_version);
  if not private.can_approve(inv.id) then
    raise exception 'the matter''s lead attorney approves this' using errcode = 'SP403';
  end if;
  if inv.approval = 'not_required' then
    raise exception 'this draft does not need approval' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.invoice_lines l where l.invoice_id = inv.id) then
    raise exception 'an invoice has at least one line' using errcode = 'check_violation';
  end if;
  update public.invoices i
  set approval = 'approved', approved_by = (select auth.uid()), approved_at = private.billing_now(i.workspace_id),
      approval_returned_by = null, approval_returned_at = null, approval_return_note = null
  where i.id = inv.id returning * into inv;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'approved', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('total_cents', inv.total_cents));
  return inv;
end;
$$;
revoke all on function public.invoice_approve(uuid, integer) from public, anon;
grant execute on function public.invoice_approve(uuid, integer) to authenticated, service_role;

-- Sends the draft back with a note: the request is closed and whoever asked sees why.
create or replace function public.invoice_return(p_invoice uuid, p_version integer, p_note text)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  inv := private.draft_for_review(p_invoice, p_version);
  if not private.can_approve(inv.id) then
    raise exception 'the matter''s lead attorney approves this' using errcode = 'SP403';
  end if;
  if length(btrim(coalesce(p_note, ''))) not between 1 and 1000 then
    raise exception 'sending a draft back takes a note' using errcode = 'check_violation';
  end if;
  update public.invoices i
  set approval = case when i.approval = 'approved' then 'waiting'::public.invoice_approval else i.approval end,
      approved_by = null, approved_at = null,
      approval_requested_by = null, approval_requested_at = null, approval_request_note = null,
      approval_returned_by = (select auth.uid()), approval_returned_at = private.billing_now(i.workspace_id),
      approval_return_note = btrim(p_note)
  where i.id = inv.id returning * into inv;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (inv.id, inv.workspace_id, 'approval_returned', (select auth.uid()), private.billing_now(inv.workspace_id),
          jsonb_build_object('note', btrim(p_note)));
  return inv;
end;
$$;
revoke all on function public.invoice_return(uuid, integer, text) from public, anon;
grant execute on function public.invoice_return(uuid, integer, text) to authenticated, service_role;

-- Finalize, as before (20261224005350), but for one thing: a draft its attorney approved can be finalized by
-- anyone in billing, and the invoice keeps who approved it.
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

  perform set_config('spector.invoice_change', 'on', true);
  update public.invoices i set
    status = case when sub - off = 0 then 'paid'::public.invoice_status else 'open'::public.invoice_status end,
    paid_at = case when sub - off = 0 then private.billing_now(inv.workspace_id) end,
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

-- ───────────────────────────── lines ─────────────────────────────
-- The line writer, as before (20261224005450), now keeping each line's adjustment: `no_charge`, or
-- `write_down_cents` with an optional `adjust_note`.
create or replace function private.write_invoice_lines(p_invoice uuid, p_lines jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  step integer;
  kept jsonb;
  entry_ids uuid[];
  expense_ids uuid[];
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

  -- The work the lines name: each at most once, on this matter, and on no other invoice that isn't void.
  select coalesce(array_agg(nullif(x ->> 'time_entry_id', '')::uuid) filter (where nullif(x ->> 'time_entry_id', '') is not null), '{}'),
         coalesce(array_agg(nullif(x ->> 'expense_id', '')::uuid) filter (where nullif(x ->> 'expense_id', '') is not null), '{}')
    into entry_ids, expense_ids
  from jsonb_array_elements(p_lines) x;
  if cardinality(entry_ids) <> (select count(distinct u) from unnest(entry_ids) u)
     or cardinality(expense_ids) <> (select count(distinct u) from unnest(expense_ids) u) then
    raise exception 'the same work is on two lines' using errcode = 'check_violation';
  end if;
  -- Locked in a fixed order, so two drafts taking the same work can't both see it free.
  perform 1 from public.time_entries e where e.id = any(entry_ids) order by e.id for update;
  perform 1 from public.expenses x where x.id = any(expense_ids) order by x.id for update;
  if (select count(*) from public.time_entries e
      where e.id = any(entry_ids) and e.workspace_id = inv.workspace_id and e.matter_id = inv.matter_id
        and e.billable <> 'non_billable') <> cardinality(entry_ids)
     or (select count(*) from public.expenses x
         where x.id = any(expense_ids) and x.workspace_id = inv.workspace_id and x.matter_id = inv.matter_id) <> cardinality(expense_ids)
  then
    raise exception 'a line bills work on this invoice''s matter that can be billed' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
    where i.id <> p_invoice and i.status <> 'void'
      and (l.time_entry_id = any(entry_ids) or l.expense_id = any(expense_ids))
  ) then
    raise exception 'that work is already on another invoice' using errcode = 'check_violation';
  end if;

  -- Who the draft's lines already name: someone who has since left the firm stays on the lines they worked.
  select coalesce(jsonb_object_agg(k.id, k.name), '{}'::jsonb) into kept
  from (select distinct on (l.timekeeper_id) l.timekeeper_id::text as id, l.timekeeper_name as name
        from public.invoice_lines l where l.invoice_id = p_invoice and l.timekeeper_id is not null
        order by l.timekeeper_id, l.position) k;
  delete from public.invoice_lines l where l.invoice_id = p_invoice;
  insert into public.invoice_lines
    (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description, minutes, quantity,
     rate_cents, amount_cents, task_code, activity_code, time_entry_id, expense_id, list_cents, write_down_cents, no_charge, adjust_note)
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
         case when adj.nc then 0 else a.list - adj.wd end,
         nullif(x.line ->> 'task_code', ''), nullif(x.line ->> 'activity_code', ''),
         nullif(x.line ->> 'time_entry_id', '')::uuid, nullif(x.line ->> 'expense_id', '')::uuid,
         case when adj.nc or adj.wd > 0 then a.list end, adj.wd, adj.nc,
         case when adj.nc or adj.wd > 0 then nullif(left(btrim(coalesce(x.line ->> 'adjust_note', '')), 500), '') end
  from jsonb_array_elements(p_lines) with ordinality as x(line, ord)
  cross join lateral (select (x.line ->> 'kind')::public.invoice_line_kind as kind) k
  -- What the line comes to before any write-down, and the write-down itself: none on a no-charge line.
  cross join lateral (select private.line_amount_cents(k.kind,
           case when k.kind = 'time' then coalesce((x.line ->> 'minutes')::integer, 0) end,
           case when k.kind <> 'time' then coalesce((x.line ->> 'quantity')::integer, 1) end,
           coalesce((x.line ->> 'rate_cents')::bigint, 0), step) as list) a
  cross join lateral (select coalesce((x.line ->> 'no_charge')::boolean, false) as nc,
           case when coalesce((x.line ->> 'no_charge')::boolean, false) then 0
                else coalesce((x.line ->> 'write_down_cents')::bigint, 0) end as wd) adj
  -- A timekeeper is a member of the firm, someone the draft already names, or nobody.
  left join public.workspace_members tk
    on tk.workspace_id = inv.workspace_id and tk.user_id = nullif(x.line ->> 'timekeeper_id', '')::uuid;
  perform private.total_invoice(p_invoice);
end;
$$;
revoke all on function private.write_invoice_lines(uuid, jsonb) from public, anon;
grant execute on function private.write_invoice_lines(uuid, jsonb) to authenticated, service_role;

-- After the line is gone, the draft's totals, version and timeline.
create or replace function private.touch_reviewed_draft(p_invoice uuid, p_type text, p_details jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v integer;
  ws uuid;
begin
  if pg_catalog.pg_trigger_depth() = 0 and private.is_member_session()
     and not exists (select 1 from public.invoices i where i.id = p_invoice and private.can_see_invoice_on(i.workspace_id, i.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  perform private.total_invoice(p_invoice);
  update public.invoices i set version = i.version + 1, updated_at = private.billing_now(i.workspace_id)
  where i.id = p_invoice and i.status = 'draft' returning i.version, i.workspace_id into v, ws;
  if v is null then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
  values (p_invoice, ws, p_type, (select auth.uid()), private.billing_now(ws), coalesce(p_details, '{}'::jsonb));
  return v;
end;
$$;
revoke all on function private.touch_reviewed_draft(uuid, text, jsonb) from public, anon;
grant execute on function private.touch_reviewed_draft(uuid, text, jsonb) to authenticated, service_role;

-- Moves the work a line bills to another matter, with a note, and takes the line off this draft. The work is then
-- unbilled on the other matter. Returns the draft's new version.
create or replace function public.invoice_line_move(p_invoice uuid, p_version integer, p_line uuid, p_matter uuid, p_note text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  l public.invoice_lines;
  target public.matters;
begin
  inv := private.draft_for_review(p_invoice, p_version);
  select * into l from public.invoice_lines x where x.id = p_line and x.invoice_id = inv.id;
  if l.id is null then
    raise exception 'line not found' using errcode = 'foreign_key_violation';
  end if;
  if l.time_entry_id is null and l.expense_id is null then
    raise exception 'only recorded time or an expense moves to another matter' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_note, ''))) not between 1 and 500 then
    raise exception 'moving work takes a note' using errcode = 'check_violation';
  end if;
  select * into target from public.matters m
  where m.id = p_matter and m.workspace_id = inv.workspace_id and m.deleted_at is null
    and private.can_see_invoice_on(m.workspace_id, m.id);
  if target.id is null then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  if target.id = inv.matter_id then
    raise exception 'the work is already on this matter' using errcode = 'check_violation';
  end if;
  delete from public.invoice_lines x where x.id = l.id;
  -- The lines after it close the gap (in two steps, past the unique position), so a line's place is its number.
  update public.invoice_lines x set position = x.position + 100000 where x.invoice_id = inv.id and x.position > l.position;
  update public.invoice_lines x set position = x.position - 100001 where x.invoice_id = inv.id and x.position >= 100000;
  if l.time_entry_id is not null then
    -- The time takes the timekeeper's rate on its new matter, as changing an entry's matter does; with none, it keeps its own.
    update public.time_entries e set matter_id = target.id, client_id = target.client_id, version = e.version + 1,
      rate_cents = coalesce(private.rate_for(e.workspace_id, e.timekeeper_id, target.id, e.work_date), e.rate_cents),
      updated_at = private.billing_now(e.workspace_id) where e.id = l.time_entry_id;
  else
    update public.expenses e set matter_id = target.id, client_id = target.client_id, version = e.version + 1,
      updated_at = private.billing_now(e.workspace_id) where e.id = l.expense_id;
  end if;
  return private.touch_reviewed_draft(inv.id, 'line_moved', jsonb_build_object(
    'note', btrim(p_note), 'to_matter', target.id, 'kind', l.kind, 'amount_cents', coalesce(l.list_cents, l.amount_cents),
    'time_entry_id', l.time_entry_id, 'expense_id', l.expense_id));
end;
$$;
revoke all on function public.invoice_line_move(uuid, integer, uuid, uuid, text) from public, anon;
grant execute on function public.invoice_line_move(uuid, integer, uuid, uuid, text) to authenticated, service_role;

-- Splits a time line in two: the first keeps p_minutes, the second takes the rest, right after it. Recorded time
-- is split with it, so each line still bills one entry. Returns the draft's new version.
create or replace function public.invoice_line_split(p_invoice uuid, p_version integer, p_line uuid, p_minutes integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  l public.invoice_lines;
  step integer;
  rest integer;
  made uuid;
begin
  inv := private.draft_for_review(p_invoice, p_version);
  select * into l from public.invoice_lines x where x.id = p_line and x.invoice_id = inv.id;
  if l.id is null then
    raise exception 'line not found' using errcode = 'foreign_key_violation';
  end if;
  if l.kind <> 'time' or l.list_cents is not null then
    raise exception 'a time line with no write-down splits' using errcode = 'check_violation';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes >= l.minutes then
    raise exception 'the first part is shorter than the line' using errcode = 'check_violation';
  end if;
  rest := l.minutes - p_minutes;
  select b.time_increment_minutes into step from public.billing_settings b where b.workspace_id = inv.workspace_id;
  if (select count(*) from public.invoice_lines x where x.invoice_id = inv.id) >= 500 then
    raise exception 'an invoice has up to 500 lines' using errcode = 'check_violation';
  end if;
  -- The recorded time is split with the line, so the two must agree first: hours edited on the line are not the entry's.
  if l.time_entry_id is not null
     and (select e.minutes from public.time_entries e where e.id = l.time_entry_id) is distinct from l.minutes then
    raise exception 'the line''s hours differ from its recorded time' using errcode = 'check_violation';
  end if;
  -- Each part is rounded up to the billing increment by itself: a split never bills more than the line did.
  if private.line_amount_cents('time', p_minutes, null, l.rate_cents, step) + private.line_amount_cents('time', rest, null, l.rate_cents, step)
     > private.line_amount_cents('time', l.minutes, null, l.rate_cents, step) then
    raise exception 'the parts would bill more than the line' using errcode = 'check_violation';
  end if;
  if l.time_entry_id is not null then
    update public.time_entries e set minutes = p_minutes, version = e.version + 1, updated_at = private.billing_now(e.workspace_id)
    where e.id = l.time_entry_id;
    insert into public.time_entries (workspace_id, matter_id, client_id, timekeeper_id, work_date, minutes, narrative, billable,
                                     rate_cents, task_code, activity_code, created_by)
    select e.workspace_id, e.matter_id, e.client_id, e.timekeeper_id, e.work_date, rest, e.narrative, e.billable,
           e.rate_cents, e.task_code, e.activity_code, (select auth.uid())
    from public.time_entries e where e.id = l.time_entry_id returning id into made;
  end if;
  -- Room for the new line right after this one.
  update public.invoice_lines x set position = x.position + 100000 where x.invoice_id = inv.id and x.position > l.position;
  update public.invoice_lines x set position = x.position - 99999 where x.invoice_id = inv.id and x.position > 100000 - 1;
  update public.invoice_lines x set minutes = p_minutes, amount_cents = private.line_amount_cents('time', p_minutes, null, l.rate_cents, step)
  where x.id = l.id;
  insert into public.invoice_lines
    (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description, minutes, quantity,
     rate_cents, amount_cents, task_code, activity_code, time_entry_id)
  values (inv.id, inv.workspace_id, l.position + 1, 'time', l.entry_date, l.timekeeper_id, l.timekeeper_name, l.description, rest, null,
     l.rate_cents, private.line_amount_cents('time', rest, null, l.rate_cents, step), l.task_code, l.activity_code, made);
  return private.touch_reviewed_draft(inv.id, 'line_split', jsonb_build_object('minutes', l.minutes, 'first', p_minutes, 'rest', rest));
end;
$$;
revoke all on function public.invoice_line_split(uuid, integer, uuid, integer) from public, anon;
grant execute on function public.invoice_line_split(uuid, integer, uuid, integer) to authenticated, service_role;

-- Reprices every time line at the rate in force today for its timekeeper on this matter. A line with no
-- timekeeper, or whose timekeeper has no rate, keeps its own. A write-down larger than the new amount is refused:
-- take it off first. Returns the draft's new version; the timeline says how many lines changed.
create or replace function public.invoice_reprice(p_invoice uuid, p_version integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  step integer;
  today date;
  changed integer;
begin
  inv := private.draft_for_review(p_invoice, p_version);
  select b.time_increment_minutes into step from public.billing_settings b where b.workspace_id = inv.workspace_id;
  today := private.billing_today(inv.workspace_id);
  with priced as (
    select x.id, private.rate_for(inv.workspace_id, x.timekeeper_id, inv.matter_id, today) as rate
    from public.invoice_lines x
    where x.invoice_id = inv.id and x.kind = 'time' and x.timekeeper_id is not null
  ), done as (
    update public.invoice_lines x
    set rate_cents = p.rate,
        list_cents = case when x.list_cents is null then null else private.line_amount_cents('time', x.minutes, null, p.rate, step) end,
        amount_cents = case when x.no_charge then 0
                            else private.line_amount_cents('time', x.minutes, null, p.rate, step) - x.write_down_cents end
    from priced p
    where x.id = p.id and p.rate is not null and p.rate > 0 and p.rate <> x.rate_cents
    returning 1
  )
  select count(*)::int into changed from done;
  if changed = 0 then
    return inv.version;
  end if;
  return private.touch_reviewed_draft(inv.id, 'repriced', jsonb_build_object('lines', changed, 'as_of', today));
end;
$$;
revoke all on function public.invoice_reprice(uuid, integer) from public, anon;
grant execute on function public.invoice_reprice(uuid, integer) to authenticated, service_role;

-- ───────────────────────────── a duplicate keeps its adjustments ─────────────────────────────
-- As 20261224005450_time_entries.sql, and a written-down or no-charge line is copied as one, so a void invoice
-- reissued from its duplicate bills what the first did. A write-down larger than the line now comes to is dropped.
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
  perform 1 from public.time_entries t
    where t.id in (select l.time_entry_id from public.invoice_lines l where l.invoice_id = src.id) order by t.id for update;
  perform 1 from public.expenses x
    where x.id in (select l.expense_id from public.invoice_lines l where l.invoice_id = src.id) order by x.id for update;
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
          jsonb_build_object('duplicate_of', src.id, 'duplicate_of_number', src.number));
  select * into inv from public.invoices i where i.id = inv.id;
  return inv;
end;
$$;
revoke all on function public.invoice_duplicate(uuid) from public, anon;
grant execute on function public.invoice_duplicate(uuid) to authenticated, service_role;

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
      else 'Stored the PDF of invoice ' || label
    end,
    'invoice', new.invoice_id::text, '{}'::jsonb, new.actor_id, inv.matter_id, inv.client_id
  );
  return new;
end;
$$;
revoke all on function private.audit_invoice_event() from public;
