-- M5 Invoicing, Slice 5d: the firm's billing settings, on one page for its owners and admins.
--
-- What the database keeps true:
--
-- 1. An invoice keeps the increment it was billed by. Its lines hold the minutes worked, and every reader works the
--    hours out from them, so changing the firm's increment would have changed the hours on bills already sent. A
--    draft follows the firm's setting until it is finalized.
-- 2. When the increment changes, every draft is worked out again. One whose amounts change needs approval again, as
--    any draft that changes does.
-- 3. The first number is the firm's to choose until an invoice has taken one.
-- 4. Every change is in the audit log with what it was and what it became.
-- 5. The payment instructions for invoices never show where a retainer is paid: that money goes into trust, and has
--    instructions of its own.
--
-- It replaces three functions and a view: copy_to_draft (last in 20261228001016), pay_page (20261228001037),
-- retainer_page (20261228001563) and work_items (20261228001554).

-- Both tables this changes, at once and before anything else, as 20261228001037 does.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.billing_settings, public.invoices in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

alter table public.billing_settings
  -- How to pay into the firm's trust account, for a client who pays a retainer by check or wire.
  add column trust_payment_instructions text check (trust_payment_instructions is null or length(trust_payment_instructions) <= 2000);

-- Nothing has ever set a firm's increment to anything but 6, so the invoices there are were billed by it.
alter table public.invoices
  add column time_increment_minutes integer not null default 6 check (time_increment_minutes between 1 and 60);

-- A draft has the firm's increment, and an invoice keeps the one it was finalized with.
create or replace function private.invoice_increment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_set public.billing_settings;
begin
  if tg_op = 'INSERT' then
    -- Held until the new draft is committed: a change to the settings waits for it, and then finds it with the others.
    select * into v_set from public.billing_settings b where b.workspace_id = new.workspace_id for share;
    new.time_increment_minutes := coalesce(v_set.time_increment_minutes, 6);
    -- Whoever starts it read the settings a moment before this.
    if new.status = 'draft' and new.approval <> 'approved' and v_set.workspace_id is not null then
      new.approval := case when v_set.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end;
    end if;
  elsif old.status = 'draft' then
    new.time_increment_minutes := coalesce((select s.time_increment_minutes from public.billing_settings s where s.workspace_id = new.workspace_id), 6);
  end if;
  return new;
end;
$$;
revoke all on function private.invoice_increment() from public, anon, authenticated;
create trigger invoices_increment before insert or update on public.invoices
  for each row execute function private.invoice_increment();

-- ───────────────────────────── the audit log ─────────────────────────────
-- Each setting a person changed, with what it was and what it became.
create or replace function private.audit_billing_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was jsonb := to_jsonb(old);
  is_now jsonb := to_jsonb(new);
  v_from jsonb;
  v_to jsonb;
  v_words text;
begin
  if (select auth.uid()) is null then
    return null;
  end if;
  select jsonb_object_agg(f.col, was -> f.col), jsonb_object_agg(f.col, is_now -> f.col), string_agg(f.words, ', ' order by f.place)
  into v_from, v_to, v_words
  from (values (1, 'number_prefix', 'number prefix'), (2, 'starting_number', 'first number'), (3, 'default_terms', 'payment terms'),
               (4, 'memo', 'memo'), (5, 'footer', 'footer'), (6, 'payment_instructions', 'payment instructions for invoices'),
               (7, 'trust_payment_instructions', 'payment instructions for retainers'), (8, 'time_increment_minutes', 'how time is rounded'),
               (9, 'approval_required', 'approval'), (10, 'reminders_on', 'reminders'), (11, 'reminder_offsets', 'reminder days'),
               (12, 'tax_id', 'tax ID')) f (place, col, words)
  where was -> f.col is distinct from is_now -> f.col;
  if v_words is not null then
    perform private.audit(new.workspace_id, 'billing.settings_changed', 'Changed invoicing settings: ' || v_words,
                          'workspace', new.workspace_id::text, jsonb_build_object('from', v_from, 'to', v_to), (select auth.uid()));
  end if;
  return null;
end;
$$;
revoke all on function private.audit_billing_settings() from public, anon, authenticated;
create trigger billing_settings_audit after update on public.billing_settings
  for each row execute function private.audit_billing_settings();

-- ───────────────────────────── changing them ─────────────────────────────
-- Changes the settings named in p_fields and leaves the rest. An owner's or an admin's to do.
create or replace function public.billing_settings_set(p_workspace uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.billing_settings;
  n public.billing_settings;
  v_drafts jsonb;
  v_draft public.invoices;
begin
  if (select auth.uid()) is null or not private.is_workspace_admin(p_workspace) then
    raise exception 'only an owner or an admin changes invoicing settings' using errcode = 'SP403';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' or exists (
    select 1 from jsonb_object_keys(p_fields) k (name)
    where k.name not in ('number_prefix', 'starting_number', 'default_terms', 'memo', 'footer', 'payment_instructions', 'trust_payment_instructions',
                         'time_increment_minutes', 'approval_required', 'reminders_on', 'reminder_offsets', 'tax_id')) then
    raise exception 'name the settings to change' using errcode = 'check_violation';
  end if;
  -- The settings first: from here no draft can be started (invoices_increment). Then every draft there is. Saving or
  -- finalizing one holds it and then reads the settings, so each is wholly before this change or wholly after it.
  select * into s from public.billing_settings b where b.workspace_id = p_workspace for update;
  if s.workspace_id is null then
    raise exception 'this firm has no billing settings' using errcode = 'foreign_key_violation';
  end if;
  perform 1 from public.invoices i where i.workspace_id = p_workspace and i.status = 'draft' order by i.id for update;
  n := s;
  begin
    if p_fields ? 'number_prefix' then n.number_prefix := upper(btrim(coalesce(p_fields ->> 'number_prefix', ''))); end if;
    if p_fields ? 'starting_number' then n.starting_number := (p_fields ->> 'starting_number')::integer; end if;
    if p_fields ? 'default_terms' then n.default_terms := p_fields ->> 'default_terms'; end if;
    if p_fields ? 'memo' then n.memo := nullif(btrim(p_fields ->> 'memo'), ''); end if;
    if p_fields ? 'footer' then n.footer := nullif(btrim(p_fields ->> 'footer'), ''); end if;
    if p_fields ? 'payment_instructions' then n.payment_instructions := nullif(btrim(p_fields ->> 'payment_instructions'), ''); end if;
    if p_fields ? 'trust_payment_instructions' then n.trust_payment_instructions := nullif(btrim(p_fields ->> 'trust_payment_instructions'), ''); end if;
    if p_fields ? 'time_increment_minutes' then n.time_increment_minutes := (p_fields ->> 'time_increment_minutes')::integer; end if;
    if p_fields ? 'approval_required' then n.approval_required := (p_fields ->> 'approval_required')::boolean; end if;
    if p_fields ? 'reminders_on' then n.reminders_on := (p_fields ->> 'reminders_on')::boolean; end if;
    if p_fields ? 'reminder_offsets' then
      select coalesce(array_agg(distinct x::integer order by x::integer), '{}') into n.reminder_offsets
      from jsonb_array_elements_text(p_fields -> 'reminder_offsets') x;
    end if;
    if p_fields ? 'tax_id' then n.tax_id := nullif(btrim(p_fields ->> 'tax_id'), ''); end if;
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'a setting is not a number, a yes or no, or a list where it should be' using errcode = 'check_violation';
  end;

  if n.number_prefix !~ '^[A-Z0-9]{1,6}$' then
    raise exception 'a prefix is one to six letters or digits' using errcode = 'check_violation';
  end if;
  if n.starting_number is null or n.starting_number not between 1 and 9999999 then
    raise exception 'the first number is from 1 to 9,999,999' using errcode = 'check_violation';
  end if;
  if n.starting_number <> s.starting_number and exists (select 1 from public.invoice_number_counters c where c.workspace_id = p_workspace) then
    raise exception 'an invoice has already taken the first number' using errcode = 'check_violation';
  end if;
  if n.default_terms is null or n.default_terms not in ('on_receipt', 'net_15', 'net_30', 'net_45', 'net_60') then
    raise exception 'terms are on receipt, or 15, 30, 45 or 60 days' using errcode = 'check_violation';
  end if;
  if greatest(length(n.memo), length(n.footer), length(n.payment_instructions), length(n.trust_payment_instructions)) > 2000 then
    raise exception 'words on an invoice are up to 2,000 characters' using errcode = 'check_violation';
  end if;
  -- Each is exact in hundredths of an hour, which is what a bill and a LEDES file say.
  if p_fields ? 'time_increment_minutes' and (n.time_increment_minutes is null or n.time_increment_minutes not in (6, 15, 30)) then
    raise exception 'time is rounded up to 6, 15 or 30 minutes' using errcode = 'check_violation';
  end if;
  if n.approval_required is null or n.reminders_on is null then
    raise exception 'approval and reminders are on or off' using errcode = 'check_violation';
  end if;
  if cardinality(n.reminder_offsets) > 8 or exists (select 1 from unnest(n.reminder_offsets) x where x is null or x < -60 or x > 180) then
    raise exception 'a schedule has up to eight steps, from 60 days before to 180 days after' using errcode = 'check_violation';
  end if;
  if n.tax_id !~ '^[0-9]{2}-[0-9]{7}$' then
    raise exception 'a tax ID is nine digits, like 12-3456789' using errcode = 'check_violation';
  end if;

  update public.billing_settings b
  set number_prefix = n.number_prefix, starting_number = n.starting_number, default_terms = n.default_terms, memo = n.memo, footer = n.footer,
      payment_instructions = n.payment_instructions, trust_payment_instructions = n.trust_payment_instructions,
      time_increment_minutes = n.time_increment_minutes, approval_required = n.approval_required,
      reminders_on = n.reminders_on, reminder_offsets = n.reminder_offsets, tax_id = n.tax_id, updated_at = now()
  where b.workspace_id = p_workspace;

  if n.time_increment_minutes <> s.time_increment_minutes then
    -- Each line in full at the new increment, less its write-down, which is never more than the line.
    with again as (
      update public.invoice_lines l
      set list_cents = case when l.list_cents is null then null else f.full_cents end,
          write_down_cents = least(l.write_down_cents, f.full_cents),
          amount_cents = case when l.no_charge then 0 else f.full_cents - least(l.write_down_cents, f.full_cents) end
      from (select x.id, x.write_down_cents as was, private.line_amount_cents(x.kind, x.minutes, x.quantity, x.rate_cents, n.time_increment_minutes) as full_cents
            from public.invoice_lines x join public.invoices i on i.id = x.invoice_id
            where i.workspace_id = p_workspace and i.status = 'draft' and x.kind = 'time') f
      where l.id = f.id and coalesce(l.list_cents, l.amount_cents) <> f.full_cents
      returning l.invoice_id, f.was > l.write_down_cents as lowered)
    -- Each draft that changed, with how many of its write-downs had to come down.
    select coalesce(jsonb_object_agg(a.invoice_id, a.lowered), '{}'::jsonb) into v_drafts
    from (select g.invoice_id, count(*) filter (where g.lowered) as lowered from again g group by g.invoice_id) a;
    update public.invoices i
    set subtotal_cents = t.sub, discount_cents = t.off, total_cents = t.sub - t.off, amount_due_cents = t.sub - t.off - i.amount_paid_cents,
        version = i.version + 1, updated_at = now()
    from (select d.id, x.sub, private.discount_cents(x.sub, d.discount_kind, d.discount_value) as off
          from public.invoices d
          cross join lateral (select coalesce(sum(l.amount_cents), 0)::bigint as sub from public.invoice_lines l where l.invoice_id = d.id) x
          where v_drafts ? d.id::text) t
    where i.id = t.id;
    insert into public.invoice_events (invoice_id, workspace_id, type, actor_id, at, details)
    select e.key::uuid, p_workspace, 'edited', (select auth.uid()), private.billing_now(p_workspace),
           jsonb_build_object('increment_minutes', n.time_increment_minutes)
             || case when e.value::integer > 0 then jsonb_build_object('write_downs_lowered', e.value::integer) else '{}'::jsonb end
    from jsonb_each_text(v_drafts) e;
    -- The rest take the new increment too (invoices_increment writes it), and a new version: an editor open on one adds
    -- time up by the old. Nothing on them changed, so an approval stays, and so does the asking for one.
    for v_draft in select i.* from public.invoices i
             where i.workspace_id = p_workspace and i.status = 'draft' and i.time_increment_minutes <> n.time_increment_minutes order by i.id loop
      update public.invoices i set version = i.version + 1 where i.id = v_draft.id;
      update public.invoices i
      set approval = v_draft.approval, approved_by = v_draft.approved_by, approved_at = v_draft.approved_at,
          approval_requested_by = v_draft.approval_requested_by, approval_requested_at = v_draft.approval_requested_at,
          approval_request_note = v_draft.approval_request_note
      where i.id = v_draft.id;
    end loop;
    -- Work nobody has billed yet is worth more or less too, and it counts toward its matter's budget.
    perform private.tell_budget(k.matter_id)
    from (select b.matter_id from public.matter_billing b
          where b.workspace_id = p_workspace and b.fee_budget_cents is not null and b.fee_budget_told < 100 order by b.matter_id) k;
  end if;

  if n.approval_required <> s.approval_required then
    -- Without approval, nothing waits for it, and an approval given has nothing left to say. With it, every draft waits.
    update public.invoices i
    set approval = case when n.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end,
        approved_by = null, approved_at = null, approval_requested_by = null, approval_requested_at = null, approval_request_note = null
    where i.workspace_id = p_workspace and i.status = 'draft' and (i.approval = 'not_required') = n.approval_required;
  end if;
end;
$$;
revoke all on function public.billing_settings_set(uuid, jsonb) from public, anon;
grant execute on function public.billing_settings_set(uuid, jsonb) to authenticated, service_role;

-- The number the next invoice takes, for whoever sees billing: the year and its sequence, and whether any has been taken.
create or replace function public.billing_next_number(p_workspace uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('year', y.year, 'taken', c.any_taken,
    'sequence', coalesce((select x.next_sequence from public.invoice_number_counters x where x.workspace_id = p_workspace and x.year = y.year),
                         case when c.any_taken then 1 else s.starting_number end))
  from public.billing_settings s
  cross join lateral (select extract(year from private.billing_today(p_workspace))::integer as year) y
  cross join lateral (select exists (select 1 from public.invoice_number_counters x where x.workspace_id = p_workspace) as any_taken) c
  where s.workspace_id = p_workspace and private.can_see_billing(p_workspace);
$$;
revoke all on function public.billing_next_number(uuid) from public, anon;
grant execute on function public.billing_next_number(uuid) to authenticated, service_role;

-- ───────────────────────────── who reads the increment ─────────────────────────────
-- The increment a piece of work was billed by, or the firm's while it isn't billed. Any member may know it, as
-- private.time_increment has it.
create or replace function private.billed_increment(ws uuid, p_invoice uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select i.time_increment_minutes from public.invoices i
                   where i.id = p_invoice and i.workspace_id = ws and i.status <> 'draft' and private.is_workspace_member(ws)),
                  private.time_increment(ws));
$$;
revoke all on function private.billed_increment(uuid, uuid) from public, anon;
grant execute on function private.billed_increment(uuid, uuid) to authenticated, service_role;

-- As 20261228001016 has it, and its lines are worked out by the increment the new draft was given: the settings read at
-- the top may have changed since.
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
  cross join lateral (select private.line_amount_cents(l.kind, l.minutes, l.quantity, l.rate_cents, inv.time_increment_minutes) as full_cents) f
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
$$;
revoke all on function private.copy_to_draft(uuid, boolean) from public, anon;
grant execute on function private.copy_to_draft(uuid, boolean) to authenticated, service_role;

-- As 20261228001554 has it, and work on an issued invoice keeps the increment it was billed by.
create or replace view public.work_items with (security_invoker = true) as
  select 'time'::text as kind, e.id, e.workspace_id, e.matter_id, e.client_id, e.timekeeper_id as person_id,
         coalesce(nullif(p.display_name, ''), p.email, 'Former member') as person_name,
         e.work_date as day, e.minutes, null::integer as quantity, e.rate_cents,
         case when e.billable = 'billable'
              then private.line_amount_cents('time', e.minutes, null, e.rate_cents, private.billed_increment(e.workspace_id, w.invoice_id)) else 0 end as amount_cents,
         e.narrative as description, e.billable::text as billable, null::text as expense_type, null::text as receipt_path,
         case when w.invoice_id is null then 'unbilled' when w.invoice_status = 'draft' then 'on_draft' else 'billed' end as state,
         w.invoice_id, w.invoice_number, e.version, e.created_at
  from public.time_entries e
  left join public.profiles p on p.id = e.timekeeper_id
  left join lateral private.work_invoice(e.id, null) w on true
  union all
  select 'expense', x.id, x.workspace_id, x.matter_id, x.client_id, x.spent_by,
         coalesce(nullif(p.display_name, ''), p.email, 'Former member'),
         x.incurred_on, null, x.quantity, x.unit_cents,
         case when x.billable then x.quantity * x.unit_cents else 0 end,
         x.description, case when x.billable then 'billable' else 'non_billable' end, x.expense_type, x.receipt_path,
         case when w.invoice_id is null then 'unbilled' when w.invoice_status = 'draft' then 'on_draft' else 'billed' end,
         w.invoice_id, w.invoice_number, x.version, x.created_at
  from public.expenses x
  left join public.profiles p on p.id = x.spent_by
  left join lateral private.work_invoice(null, x.id) w on true;

-- As 20261228001037's, with the hours by the invoice's own increment.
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
    'time_increment_minutes', inv.time_increment_minutes,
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

-- As 20261228001563's, with the firm's instructions for paying into trust.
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
    'payment_instructions', (select b.trust_payment_instructions from public.billing_settings b where b.workspace_id = r.workspace_id),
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
