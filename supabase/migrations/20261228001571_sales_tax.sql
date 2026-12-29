-- M5 Invoicing, Slice 5d: sales tax, for a firm whose state taxes legal services.
--
-- What the database keeps true:
--
-- 1. An invoice has one tax rate or none, and its own copy of the rate's name and percentage. A rate that changes or is
--    removed later changes no draft until someone chooses it again, and no issued invoice ever.
-- 2. The tax is on the lines marked taxed, less their share of the discount, times the rate, rounded once. Saving a draft
--    and finalizing it add up the same way (private.invoice_sums), and so does `invoiceTotals` in packages/core.
-- 3. A new draft starts with the firm's default rate, whoever or whatever makes it. A copy or a revision has its
--    original's.
-- 4. A credit note's amounts include tax, and each line of it says how much. Crediting an invoice in full gives back
--    exactly the tax it charged, and never more.
-- 5. A matter's fees are before tax, and so is what a credit takes off them.
--
-- It replaces: private.total_invoice (from 20261224005350), private.write_invoice_lines (20261228001570),
-- public.invoice_save_draft (20261224005350), public.invoice_finalize (20261228001020), public.invoice_line_split
-- (20261224010150), private.copy_to_draft and public.pay_page (20261228001566), public.billing_settings_set (20261228001566),
-- public.credit_note_issue (20261228001020), private.matter_fees (20261228001561) and private.audit_billing_lists (20261228001567).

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
      lock table public.invoices, public.invoice_lines, public.credit_notes, public.credit_note_lines in access exclusive mode;
      lock table public.workspaces in share row exclusive mode;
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
create table public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- What the client reads on the invoice.
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  -- Where it applies, for the firm.
  place text check (place = btrim(place) and length(place) between 1 and 200),
  -- In millionths: 76,250 is 7.625%.
  rate_ppm integer not null check (rate_ppm between 1 and 300000),
  -- New drafts start with it.
  is_default boolean not null default false,
  -- Removed. The drafts and invoices that have it keep it.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  check (archived_at is null or not is_default)
);
create unique index tax_rates_name_idx on public.tax_rates (workspace_id, lower(name)) where archived_at is null;
create unique index tax_rates_default_idx on public.tax_rates (workspace_id) where is_default;

alter table public.invoices
  add column tax_rate_id uuid,
  add column tax_name text,
  add column tax_ppm integer,
  -- What the tax is on: the taxed lines, less their share of the discount.
  add column taxable_cents bigint not null default 0 check (taxable_cents >= 0),
  add constraint invoices_tax check ((tax_rate_id is null) = (tax_name is null) and (tax_name is null) = (tax_ppm is null)),
  -- Looked at when the change is committed: a firm that is deleted takes its rates and its invoices with it, in either order.
  add constraint invoices_tax_rate_fk foreign key (tax_rate_id, workspace_id) references public.tax_rates (id, workspace_id)
    deferrable initially deferred;
create index invoices_tax_rate_idx on public.invoices (tax_rate_id, workspace_id);
alter table public.invoice_lines add column taxed boolean not null default true;
alter table public.credit_notes add column tax_cents bigint not null default 0,
  add constraint credit_notes_tax check (tax_cents between 0 and total_cents);
alter table public.credit_note_lines add column tax_cents bigint not null default 0,
  add constraint credit_note_lines_tax check (tax_cents between 0 and amount_cents);

-- ───────────────────────────── who reads them ─────────────────────────────
alter table public.tax_rates enable row level security;
revoke all on public.tax_rates from anon, authenticated;
grant select on public.tax_rates to authenticated;
grant all on public.tax_rates to service_role;
create policy tax_rates_read on public.tax_rates for select to authenticated using ((select private.can_see_billing(workspace_id)));

-- ───────────────────────────── changing them ─────────────────────────────
-- As 20261228001567 has it, for a third list.
create or replace function private.audit_billing_lists()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  is_now jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  ws uuid := coalesce(is_now ->> 'workspace_id', was ->> 'workspace_id')::uuid;
  what text := case tg_table_name when 'expense_types' then 'expense type' when 'tax_rates' then 'tax rate' else 'flat fee' end;
  gone boolean := tg_op = 'DELETE' or (tg_op = 'UPDATE' and was ->> 'archived_at' is null and is_now ->> 'archived_at' is not null);
begin
  if (select auth.uid()) is null or pg_catalog.pg_trigger_depth() > 1 then
    return null;
  end if;
  perform private.audit(ws, 'billing.' || replace(what, ' ', '_') || case when gone then '_removed' else '_saved' end,
    case when gone then format('Removed the %s %s', what, was ->> 'name')
         when tg_op = 'INSERT' then format('Added the %s %s', what, is_now ->> 'name')
         when was ->> 'archived_at' is not null then format('Brought back the %s %s', what, is_now ->> 'name')
         when was ->> 'name' <> is_now ->> 'name' then format('Renamed the %s %s to %s', what, was ->> 'name', is_now ->> 'name')
         else format('Changed the %s %s', what, is_now ->> 'name') end,
    'workspace', ws::text,
    jsonb_build_object('from', was - array['workspace_id', 'created_at', 'updated_at'], 'to', is_now - array['workspace_id', 'created_at', 'updated_at']),
    (select auth.uid()));
  return null;
end;
$$;
revoke all on function private.audit_billing_lists() from public, anon, authenticated;
create trigger tax_rates_audit after insert or update or delete on public.tax_rates for each row execute function private.audit_billing_lists();

-- Adds a rate (no id) or changes one, and returns its id. A name that a removed rate had brings that one back, so a draft
-- that has it goes on as before. Only one rate is the default.
create or replace function public.tax_rate_save(p_workspace uuid, p_id uuid, p_name text, p_place text, p_rate_ppm integer, p_default boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  was public.tax_rates;
  v_name text := btrim(coalesce(p_name, ''));
  v_place text := nullif(btrim(coalesce(p_place, '')), '');
  v_default boolean := coalesce(p_default, false);
  v_id uuid := p_id;
begin
  perform private.lists_admin(p_workspace);
  if length(v_name) not between 1 and 60 or length(v_place) > 200 then
    raise exception 'a tax rate has a name of up to 60 characters, and up to 200 on where it applies' using errcode = 'check_violation';
  end if;
  if p_rate_ppm is null or p_rate_ppm not between 1 and 300000 then
    raise exception 'a tax rate is more than nothing and up to 30%%' using errcode = 'check_violation';
  end if;
  -- One change to a firm's list at a time.
  perform 1 from public.billing_settings s where s.workspace_id = p_workspace for no key update;
  if p_id is null then
    select x.* into was from public.tax_rates x
    where x.workspace_id = p_workspace and lower(x.name) = lower(v_name) and x.archived_at is not null
    order by x.archived_at desc, x.id limit 1;
    v_id := was.id;
  else
    select x.* into was from public.tax_rates x where x.id = p_id and x.workspace_id = p_workspace and x.archived_at is null;
    if was.id is null then
      raise exception 'tax rate not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  if exists (select 1 from public.tax_rates x
             where x.workspace_id = p_workspace and lower(x.name) = lower(v_name) and x.archived_at is null and x.id is distinct from v_id) then
    raise exception 'the firm has a tax rate with this name' using errcode = 'unique_violation';
  end if;
  if was.id is not null and was.archived_at is null and was.name = v_name and was.place is not distinct from v_place
     and was.rate_ppm = p_rate_ppm and was.is_default = v_default then
    return v_id;
  end if;
  if v_default then
    update public.tax_rates x set is_default = false, updated_at = now() where x.workspace_id = p_workspace and x.is_default and x.id is distinct from v_id;
  end if;
  if was.id is null then
    if (select count(*) from public.tax_rates x where x.workspace_id = p_workspace and x.archived_at is null) >= 100 then
      raise exception 'a firm has up to 100 tax rates' using errcode = 'check_violation';
    end if;
    insert into public.tax_rates (workspace_id, name, place, rate_ppm, is_default) values (p_workspace, v_name, v_place, p_rate_ppm, v_default) returning id into v_id;
  else
    update public.tax_rates x set name = v_name, place = v_place, rate_ppm = p_rate_ppm, is_default = v_default, archived_at = null, updated_at = now() where x.id = v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.tax_rate_save(uuid, uuid, text, text, integer, boolean) from public, anon;
grant execute on function public.tax_rate_save(uuid, uuid, text, text, integer, boolean) to authenticated, service_role;

-- Takes a rate out of the choices.
create or replace function public.tax_rate_remove(p_workspace uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.lists_admin(p_workspace);
  perform 1 from public.billing_settings s where s.workspace_id = p_workspace for no key update;
  update public.tax_rates x set archived_at = now(), is_default = false, updated_at = now()
  where x.id = p_id and x.workspace_id = p_workspace and x.archived_at is null;
  if not found then
    raise exception 'tax rate not found' using errcode = 'foreign_key_violation';
  end if;
end;
$$;
revoke all on function public.tax_rate_remove(uuid, uuid) from public, anon;
grant execute on function public.tax_rate_remove(uuid, uuid) to authenticated, service_role;

-- A new draft has the firm's default rate, whether a person, a billing run or another product makes it. A copy has its
-- original's, which may be none.
create or replace function private.invoice_takes_default_tax()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.tax_rate_id is null and new.duplicate_of is null and new.revision_of is null then
    select t.id, t.name, t.rate_ppm into new.tax_rate_id, new.tax_name, new.tax_ppm
    from public.tax_rates t where t.workspace_id = new.workspace_id and t.is_default;
  end if;
  return new;
end;
$$;
revoke all on function private.invoice_takes_default_tax() from public, anon, authenticated;
create trigger invoices_default_tax before insert on public.invoices for each row execute function private.invoice_takes_default_tax();

-- ───────────────────────────── adding up ─────────────────────────────
-- What an invoice's lines come to, as they are stored: the database asks, for a draft being saved and one being finalized.
create or replace function private.invoice_sums(p_invoice uuid, out subtotal bigint, out discount bigint, out taxable bigint, out tax bigint)
language plpgsql stable security invoker set search_path = '' as $$
declare
  inv record;
  marked bigint;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database adds up an invoice' using errcode = 'insufficient_privilege';
  end if;
  select i.discount_kind, i.discount_value, i.tax_ppm into inv from public.invoices i where i.id = p_invoice;
  select coalesce(sum(l.amount_cents), 0), coalesce(sum(l.amount_cents) filter (where l.taxed), 0) into subtotal, marked
  from public.invoice_lines l where l.invoice_id = p_invoice;
  discount := private.discount_cents(subtotal, inv.discount_kind, inv.discount_value);
  taxable := case when inv.tax_ppm is null or subtotal <= 0 or marked <= 0 then 0
                  else greatest(marked - private.divide_rounded(discount::numeric * marked, subtotal), 0) end;
  tax := private.divide_rounded(taxable::numeric * coalesce(inv.tax_ppm, 0), 1000000);
end;
$$;
revoke all on function private.invoice_sums(uuid) from public, anon;
grant execute on function private.invoice_sums(uuid) to authenticated, service_role;

-- As 20261224005350 has it, with tax.
create or replace function private.total_invoice(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s record;
  inv public.invoices;
begin
  select * into inv from public.invoices i where i.id = p_invoice;
  if inv.id is null or (private.is_member_session() and not private.can_see_invoice_on(inv.workspace_id, inv.matter_id)) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status <> 'draft' then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  select * into s from private.invoice_sums(p_invoice);
  if greatest(abs(s.subtotal), s.subtotal - s.discount + s.tax) > 9999999999 then
    raise exception 'an invoice holds up to $99,999,999.99' using errcode = 'check_violation';
  end if;
  update public.invoices i
  set subtotal_cents = s.subtotal, discount_cents = s.discount, taxable_cents = s.taxable, tax_cents = s.tax,
      total_cents = s.subtotal - s.discount + s.tax,
      amount_due_cents = s.subtotal - s.discount + s.tax - i.amount_paid_cents
  where i.id = p_invoice;
end;
$$;

-- ───────────────────────────── the firm's increment ─────────────────────────────
-- As 20261228001566 has it: a draft whose time is worth more or less at a new increment has its tax worked out again too.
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
    set subtotal_cents = t.subtotal, discount_cents = t.discount, taxable_cents = t.taxable, tax_cents = t.tax,
        total_cents = t.subtotal - t.discount + t.tax, amount_due_cents = t.subtotal - t.discount + t.tax - i.amount_paid_cents,
        version = i.version + 1, updated_at = now()
    from (select d.id, x.* from public.invoices d cross join lateral private.invoice_sums(d.id) x where v_drafts ? d.id::text) t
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

-- ───────────────────────────── a draft ─────────────────────────────
-- As 20261228001570 has it, and a line says whether it's taxed. One that says nothing is.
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

  -- Who the draft's lines already name, and who recorded the time they bill: someone who has since left the firm stays on
  -- the lines they worked.
  select coalesce(jsonb_object_agg(k.id, k.name), '{}'::jsonb) into kept
  from (select distinct on (n.id) n.id::text as id, n.name
        from (select l.timekeeper_id as id, l.timekeeper_name as name, 0 as rank, l.position
              from public.invoice_lines l where l.invoice_id = p_invoice and l.timekeeper_id is not null
              union all
              select e.timekeeper_id, coalesce(nullif(p.display_name, ''), 'Former member'), 1, 0
              from public.time_entries e left join public.profiles p on p.id = e.timekeeper_id
              where e.id = any(entry_ids)) n
        order by n.id, n.rank, n.position) k;
  delete from public.invoice_lines l where l.invoice_id = p_invoice;
  insert into public.invoice_lines
    (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description, minutes, quantity,
     rate_cents, amount_cents, task_code, activity_code, time_entry_id, expense_id, list_cents, write_down_cents, no_charge, adjust_note, taxed)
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
         -- A line that names its codes has those, none included. One that says nothing has the ones its time was recorded with.
         case when x.line ? 'task_code' then nullif(x.line ->> 'task_code', '') else w.task_code end,
         case when x.line ? 'activity_code' then nullif(x.line ->> 'activity_code', '') else w.activity_code end,
         nullif(x.line ->> 'time_entry_id', '')::uuid, nullif(x.line ->> 'expense_id', '')::uuid,
         case when adj.nc or adj.wd > 0 then a.list end, adj.wd, adj.nc,
         case when adj.nc or adj.wd > 0 then nullif(left(btrim(coalesce(x.line ->> 'adjust_note', '')), 500), '') end,
         coalesce((x.line ->> 'taxed')::boolean, true)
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
    on tk.workspace_id = inv.workspace_id and tk.user_id = nullif(x.line ->> 'timekeeper_id', '')::uuid
  left join public.time_entries w on w.id = nullif(x.line ->> 'time_entry_id', '')::uuid;
  perform private.total_invoice(p_invoice);
end;
$$;

-- As 20261224005350 has it, and `tax` in its fields: {rate_id, ppm}, or null for none. The percentage is the one the
-- person saw. It is the rate's now, or the one the draft was given; anything else is a page read too long ago.
create or replace function public.invoice_save_draft(p_invoice uuid, p_version integer, p_fields jsonb, p_lines jsonb)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  rate public.tax_rates;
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
  if p_fields ? 'tax' and jsonb_typeof(p_fields -> 'tax') <> 'null' then
    if jsonb_typeof(p_fields -> 'tax') <> 'object' or p_fields -> 'tax' ->> 'rate_id' is null or p_fields -> 'tax' ->> 'ppm' is null then
      raise exception 'a draft names one tax rate' using errcode = 'check_violation';
    end if;
    -- Held against its removal until this draft has it.
    select t.* into rate from public.tax_rates t
    where t.id = (p_fields -> 'tax' ->> 'rate_id')::uuid and t.workspace_id = inv.workspace_id and t.archived_at is null for key share;
    if rate.rate_ppm is distinct from (p_fields -> 'tax' ->> 'ppm')::integer then
      if inv.tax_rate_id is distinct from (p_fields -> 'tax' ->> 'rate_id')::uuid or inv.tax_ppm is distinct from (p_fields -> 'tax' ->> 'ppm')::integer then
        raise exception 'this tax rate changed since it was read' using errcode = 'SP409';
      end if;
      rate.id := inv.tax_rate_id;
      rate.name := inv.tax_name;
      rate.rate_ppm := inv.tax_ppm;
    end if;
  end if;

  update public.invoices i set
    terms = case when p_fields ? 'terms' then p_fields ->> 'terms' else i.terms end,
    memo = case when p_fields ? 'memo' then nullif(p_fields ->> 'memo', '') else i.memo end,
    footer = case when p_fields ? 'footer' then nullif(p_fields ->> 'footer', '') else i.footer end,
    discount_kind = case when p_fields ? 'discount' then p_fields -> 'discount' ->> 'kind' else i.discount_kind end,
    discount_value = case when p_fields ? 'discount' then (p_fields -> 'discount' ->> 'value')::bigint else i.discount_value end,
    tax_rate_id = case when p_fields ? 'tax' then rate.id else i.tax_rate_id end,
    tax_name = case when p_fields ? 'tax' then rate.name else i.tax_name end,
    tax_ppm = case when p_fields ? 'tax' then rate.rate_ppm else i.tax_ppm end,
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

-- As 20261224010150 has it, and the second part is taxed if the line was.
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
     rate_cents, amount_cents, task_code, activity_code, time_entry_id, taxed)
  values (inv.id, inv.workspace_id, l.position + 1, 'time', l.entry_date, l.timekeeper_id, l.timekeeper_name, l.description, rest, null,
     l.rate_cents, private.line_amount_cents('time', rest, null, l.rate_cents, step), l.task_code, l.activity_code, made, l.taxed);
  return private.touch_reviewed_draft(inv.id, 'line_split', jsonb_build_object('minutes', l.minutes, 'first', p_minutes, 'rest', rest));
end;
$$;

-- As 20261228001566 has it, with the original's tax.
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
                               tax_rate_id, tax_name, tax_ppm, duplicate_of, revision_of, created_by, created_at, updated_at)
  values (src.workspace_id, src.client_id, src.matter_id,
          case when s.approval_required then 'waiting'::public.invoice_approval else 'not_required'::public.invoice_approval end,
          src.terms, src.memo, src.footer, src.discount_kind, src.discount_value, src.tax_rate_id, src.tax_name, src.tax_ppm,
          case when not p_revision then src.id end, case when p_revision then src.id end, (select auth.uid()),
          private.billing_now(src.workspace_id), private.billing_now(src.workspace_id))
  returning * into inv;
  insert into public.invoice_recipients (invoice_id, workspace_id, position, kind, name, email)
  select inv.id, inv.workspace_id, r.position, r.kind, r.name, r.email from public.invoice_recipients r where r.invoice_id = src.id;
  insert into public.invoice_lines (invoice_id, workspace_id, position, kind, entry_date, timekeeper_id, timekeeper_name, description,
                                    minutes, quantity, rate_cents, amount_cents, list_cents, write_down_cents, no_charge, adjust_note,
                                    task_code, activity_code, taxed, time_entry_id, expense_id)
  select inv.id, inv.workspace_id, l.position, l.kind, l.entry_date, l.timekeeper_id, l.timekeeper_name, l.description,
         l.minutes, l.quantity, l.rate_cents,
         case when not k.kept then f.full_cents when l.no_charge then 0 else f.full_cents - l.write_down_cents end,
         case when k.kept then f.full_cents end,
         case when k.kept and not l.no_charge then l.write_down_cents else 0 end,
         k.kept and l.no_charge,
         case when k.kept then l.adjust_note end,
         l.task_code, l.activity_code, l.taxed,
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

-- ───────────────────────────── finalizing ─────────────────────────────
-- As 20261228001020 has it, with tax.
create or replace function public.invoice_finalize(p_invoice uuid, p_key uuid, p_version integer, p_credit bigint default null)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  s public.billing_settings;
  today date;
  seq integer;
  due date;
  sums record;
  total bigint;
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
  select * into sums from private.invoice_sums(inv.id);
  total := sums.subtotal - sums.discount + sums.tax;
  if total < 0 then
    raise exception 'an invoice is not for less than nothing' using errcode = 'check_violation';
  end if;
  if greatest(sums.subtotal, total) > 9999999999 then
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
  v_credit := private.use_client_credit(inv.id, total);
  if p_credit is not null and v_credit <> p_credit then
    raise exception 'the client''s credit changed since this was reviewed' using errcode = 'SP412';
  end if;
  update public.invoices i set
    status = case when total - v_credit = 0 then 'paid'::public.invoice_status else 'open'::public.invoice_status end,
    paid_at = case when total - v_credit = 0 then private.billing_now(inv.workspace_id) end,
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
    subtotal_cents = sums.subtotal, discount_cents = sums.discount, taxable_cents = sums.taxable, tax_cents = sums.tax, total_cents = total,
    -- The rate's name as it is now, while the percentage is the same.
    tax_name = coalesce((select t.name from public.tax_rates t where t.id = i.tax_rate_id and t.rate_ppm = i.tax_ppm), i.tax_name),
    client_credit_cents = v_credit,
    amount_due_cents = total - i.amount_paid_cents - v_credit,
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

-- ───────────────────────────── a credit note's tax ─────────────────────────────
-- As 20261228001020 has it. Its amounts include tax: a taxed line's is the invoice's own share of tax in what taxed lines
-- came to, and an amount for no line in particular has the whole invoice's share. The note that credits the last of an
-- invoice gives back whatever tax is left.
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
  -- How much of each line is tax, in their order, and how much of the invoice's no credit note has given back.
  v_taxes bigint[] := '{}';
  v_tax_left bigint;
  v_tax bigint;
  -- Each line's part of the invoice: what it charged, and how much of that is tax.
  v_shares jsonb;
  part record;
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
                                 where cl.invoice_line_id = l.id and n.status = 'issued'), 0)
          -- With its tax, and the cent its share may have been rounded up by.
          > l.amount_cents + case when l.taxed and inv.tax_cents > 0 then ceil(l.amount_cents::numeric * inv.tax_ppm / 1000000)::bigint + 1 else 0 end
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

  select inv.tax_cents - coalesce(sum(n.tax_cents), 0) into v_tax_left from public.credit_notes n where n.invoice_id = inv.id and n.status = 'issued';
  -- As `creditableByLine` has it, which is what the page offers: a discount or a negative adjustment takes the same part of
  -- every line that charges something, and the tax is on the taxed ones alone. The shares add up exactly.
  select jsonb_object_agg(r.id, jsonb_build_object('charged', r.net + r.tax, 'tax', r.tax)) into v_shares
  from (
    select x.id,
           case when x.every > 0 and inv.total_cents > inv.tax_cents
                then div(x.so_far * (inv.total_cents - inv.tax_cents), x.every) - div((x.so_far - x.cents) * (inv.total_cents - inv.tax_cents), x.every) else 0 end as net,
           case when x.every_taxed > 0
                then div(x.so_far_taxed * inv.tax_cents, x.every_taxed) - div((x.so_far_taxed - x.taxed_cents) * inv.tax_cents, x.every_taxed) else 0 end as tax
    from (
      select c.id, c.cents, c.taxed_cents, sum(c.cents) over w as so_far, sum(c.cents) over () as every,
             sum(c.taxed_cents) over w as so_far_taxed, sum(c.taxed_cents) over () as every_taxed
      from (select l.id, l.position, greatest(l.amount_cents, 0)::numeric as cents,
                   case when l.taxed then greatest(l.amount_cents, 0) else 0 end::numeric as taxed_cents
            from public.invoice_lines l where l.invoice_id = inv.id) c
      window w as (order by c.position, c.id)
    ) x
  ) r;
  for part in
    select e.ord, (e.line ->> 'amount_cents')::bigint as cents, l.id, l.taxed,
           (v_shares -> l.id::text ->> 'charged')::numeric as charged, (v_shares -> l.id::text ->> 'tax')::numeric as tax
    from jsonb_array_elements(v_lines) with ordinality as e(line, ord)
    left join public.invoice_lines l on l.id = nullif(e.line ->> 'invoice_line_id', '')::uuid and l.invoice_id = inv.id
    order by e.ord
  loop
    if part.id is null then
      v_tax := private.divide_rounded(part.cents::numeric * inv.tax_cents, inv.total_cents);
    elsif not part.taxed or part.tax = 0 then
      v_tax := 0;
    else
      -- What all of its credits so far come to in tax, less what the others said: the last of them settles the line to the cent.
      select private.divide_rounded(least(part.cents + given.cents, part.charged) * part.tax, part.charged) - given.tax into v_tax
      from (select coalesce(sum(g.cents), 0) as cents, coalesce(sum(g.tax), 0) as tax
            from (select cl.amount_cents as cents, cl.tax_cents as tax
                  from public.credit_note_lines cl join public.credit_notes n on n.id = cl.credit_note_id
                  where cl.invoice_line_id = part.id and n.status = 'issued'
                  union all
                  select (o.line ->> 'amount_cents')::bigint, v_taxes[o.ord]
                  from jsonb_array_elements(v_lines) with ordinality as o(line, ord)
                  where o.ord < part.ord and nullif(o.line ->> 'invoice_line_id', '')::uuid = part.id) g) given;
    end if;
    v_tax := greatest(least(v_tax, v_tax_left, part.cents), 0);
    v_tax_left := v_tax_left - v_tax;
    v_taxes := v_taxes || v_tax;
  end loop;
  -- The invoice is credited in full, so all of its tax is. What is left, after amounts for no line in particular, goes
  -- on what may have tax in it first.
  if v_tax_left > 0 and inv.credited_cents + v_total = inv.total_cents then
    for part in
      select e.ord, (e.line ->> 'amount_cents')::bigint as cents
      from jsonb_array_elements(v_lines) with ordinality as e(line, ord)
      left join public.invoice_lines l on l.id = nullif(e.line ->> 'invoice_line_id', '')::uuid and l.invoice_id = inv.id
      order by coalesce(l.taxed, true) desc, e.ord
    loop
      v_tax := least(v_tax_left, part.cents - v_taxes[part.ord]);
      v_taxes[part.ord] := v_taxes[part.ord] + v_tax;
      v_tax_left := v_tax_left - v_tax;
    end loop;
  end if;

  select coalesce(max(n.sequence), 0) + 1 into v_seq from public.credit_notes n where n.invoice_id = inv.id;
  perform set_config('spector.invoice_change', 'on', true);
  insert into public.credit_notes (workspace_id, invoice_id, sequence, number, reason, note, total_cents, tax_cents, refunded_cents, kept_cents, credit_back_cents, issued_on, issued_by,
                                   issued_at, idempotency_key)
  values (inv.workspace_id, inv.id, v_seq,
          inv.number || '-CN-' || case when v_seq < 100 then lpad(v_seq::text, 2, '0') else v_seq::text end,
          v_reason, v_note, v_total, (select sum(t) from unnest(v_taxes) t), v_refunded, v_kept, v_back, private.billing_today(inv.workspace_id), (select auth.uid()),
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
  insert into public.credit_note_lines (credit_note_id, workspace_id, position, invoice_line_id, description, amount_cents, tax_cents)
  select cn.id, inv.workspace_id, (x.ord - 1)::int, l.id,
         coalesce(nullif(btrim(l.description), ''), nullif(btrim(coalesce(x.line ->> 'description', '')), ''), 'Invoice line'),
         (x.line ->> 'amount_cents')::bigint, v_taxes[x.ord]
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

-- ───────────────────────────── fees, before tax ─────────────────────────────
-- As 20261228001561 has it, and a credit takes off a matter's fees what it gave back before tax.
create or replace function private.matter_fees(p_matter uuid)
returns bigint language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database adds up a matter''s fees' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    -- A discount, an adjustment and a credit for no line in particular take the same part of every line. A credit for a
    -- line is that line's: one for an expense gives no fee back.
    select sum(greatest(case when l.lines > 0 then private.divide_rounded(l.fees * greatest(i.total_cents - i.tax_cents - (i.credited_cents - c.tax - g.named), 0), l.lines) else 0 end - g.fees, 0))
    from public.invoices i
    cross join lateral (
      select coalesce(sum(x.amount_cents) filter (where x.kind <> 'adjustment'), 0)::numeric as lines,
             coalesce(sum(x.amount_cents) filter (where x.kind in ('time', 'flat_fee')), 0)::numeric as fees
      from public.invoice_lines x where x.invoice_id = i.id
    ) l
    cross join lateral (
      select coalesce(sum(y.amount_cents - y.tax_cents), 0)::bigint as named,
             coalesce(sum(y.amount_cents - y.tax_cents) filter (where x.kind in ('time', 'flat_fee')), 0)::bigint as fees
      from public.credit_notes n
      join public.credit_note_lines y on y.credit_note_id = n.id
      join public.invoice_lines x on x.id = y.invoice_line_id
      where n.invoice_id = i.id and n.status = 'issued'
    ) g
    cross join lateral (
      select coalesce(sum(n.tax_cents), 0)::bigint as tax from public.credit_notes n where n.invoice_id = i.id and n.status = 'issued'
    ) c
    where i.matter_id = p_matter and i.status <> 'void'
  ), 0)::bigint + coalesce((
    -- As private.run_work has it, without its reader and its day.
    select sum(private.line_amount_cents('time', e.minutes, null, e.rate_cents, s.time_increment_minutes))
    from public.matters m
    join public.billing_settings s on s.workspace_id = m.workspace_id
    join public.time_entries e on e.matter_id = m.id and e.workspace_id = m.workspace_id
    where m.id = p_matter and private.run_bills_time(m.fee_terms) and e.billable = 'billable'
      and not exists (select 1 from public.invoice_lines x join public.invoices i on i.id = x.invoice_id
                      where x.time_entry_id = e.id and i.status <> 'void')
  ), 0)::bigint;
end;
$$;

-- ───────────────────────────── the payment page ─────────────────────────────
-- As 20261228001566 has it, with the tax's name and rate, and which lines it isn't on.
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
    'tax_name', inv.tax_name,
    'tax_ppm', inv.tax_ppm,
    'taxable_cents', inv.taxable_cents,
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
        'minutes', l.minutes, 'quantity', l.quantity, 'rate_cents', l.rate_cents, 'amount_cents', l.amount_cents, 'taxed', l.taxed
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
