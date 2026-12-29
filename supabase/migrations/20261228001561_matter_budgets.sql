-- M5 Invoicing, Slice 5c: a matter's fee budget.
--
-- Used is what the matter's fees come to so far: on issued invoices after discounts, adjustments and credit notes, on
-- drafts, and not billed yet. Expenses don't count. A budget stops nobody: the matter and its drafts say how much is
-- used, and whoever leads the matter is told once at 80% and once when it is all used.

-- Every table this changes, at once and before anything else, as 20261228001037 does: one after another, they'd deadlock
-- with people working.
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
      lock table public.matter_billing, public.notifications, public.audit_events in access exclusive mode;
      lock table public.time_entries, public.invoices, public.matters in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

alter table public.matter_billing
  add column fee_budget_cents bigint constraint matter_billing_fee_budget check (fee_budget_cents between 1 and 9999999999),
  -- The mark the lead was last told of. A new budget starts over.
  add column fee_budget_told smallint not null default 0 constraint matter_billing_fee_budget_told check (fee_budget_told in (0, 80, 100));

-- ───────────────────────────── what is used ─────────────────────────────
-- Of the whole matter, whoever's work set it off: a paralegal's hour counts though they don't see billing. So only the
-- database asks, and matter_budget gives it to those who see billing on the matter.
create or replace function private.matter_fees(p_matter uuid)
returns bigint language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database adds up a matter''s fees' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    -- A discount, an adjustment and a credit for no line in particular take the same part of every line. A credit for a
    -- line is that line's: one for an expense gives no fee back.
    select sum(greatest(case when l.lines > 0 then private.divide_rounded(l.fees * greatest(i.total_cents - i.tax_cents - (i.credited_cents - g.named), 0), l.lines) else 0 end - g.fees, 0))
    from public.invoices i
    cross join lateral (
      select coalesce(sum(x.amount_cents) filter (where x.kind <> 'adjustment'), 0)::numeric as lines,
             coalesce(sum(x.amount_cents) filter (where x.kind in ('time', 'flat_fee')), 0)::numeric as fees
      from public.invoice_lines x where x.invoice_id = i.id
    ) l
    cross join lateral (
      select coalesce(sum(y.amount_cents), 0)::bigint as named,
             coalesce(sum(y.amount_cents) filter (where x.kind in ('time', 'flat_fee')), 0)::bigint as fees
      from public.credit_notes n
      join public.credit_note_lines y on y.credit_note_id = n.id
      join public.invoice_lines x on x.id = y.invoice_line_id
      where n.invoice_id = i.id and n.status = 'issued'
    ) g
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
revoke all on function private.matter_fees(uuid) from public, anon;
grant execute on function private.matter_fees(uuid) to authenticated, service_role;

-- ───────────────────────────── telling the lead ─────────────────────────────
-- The kind joins the checks that list them, whatever other kinds those hold by now. `detail` is the mark.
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
    execute format('alter table public.notifications add constraint %I %s', c.conname, replace(c.def, 'ARRAY[', 'ARRAY[''budget''::text, '));
  end loop;
end $$;
alter table public.notifications add constraint notifications_budget_says check (
  case kind when 'budget' then object = 'matter' and detail in ('80', '100') else true end is true);
-- It says how much of the budget is used, so it goes with seeing billing: someone whose role changed doesn't keep it.
create policy notifications_budget_select on public.notifications as restrictive for select to authenticated
  using (kind <> 'budget' or private.can_see_invoice_on(workspace_id, record_id));

-- Those who hear of a matter's disputes, less the billing people who don't lead it: who leads it, or the firm's owners and
-- admins when nobody who leads it hears. Each of them can open the matter and see its billing.
create or replace function private.tell_budget(p_matter uuid, p_except uuid default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  k public.matter_billing;
  used bigint;
  mark smallint;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database tells of a budget' using errcode = 'insufficient_privilege';
  end if;
  -- Held before the fees are added up: of two people saving at once, the second waits here and counts the first's work.
  select b.* into k from public.matter_billing b
  where b.matter_id = p_matter and b.fee_budget_cents is not null and b.fee_budget_told < 100
    and exists (select 1 from public.matters m where m.id = b.matter_id and m.deleted_at is null)
  for no key update;
  if k.matter_id is null then
    return;
  end if;
  used := private.matter_fees(p_matter);
  mark := case when used >= k.fee_budget_cents then 100 when used * 100 >= k.fee_budget_cents * 80 then 80 else 0 end;
  if mark <= k.fee_budget_told then
    return;
  end if;
  update public.matter_billing b set fee_budget_told = mark where b.matter_id = p_matter;
  update public.notifications n set read_at = now() where n.kind = 'budget' and n.record_id = p_matter and n.read_at is null;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, detail)
  select k.workspace_id, who, 'budget', 'matter', p_matter, mark::text
  from private.dispute_hearers(p_matter) who
  join public.workspace_members wm on wm.workspace_id = k.workspace_id and wm.user_id = who
  where who is distinct from p_except
    and (wm.role <> 'billing' or exists (select 1 from public.matters m where m.id = p_matter and m.lead_id = who)
         or exists (select 1 from public.matter_team t where t.matter_id = p_matter and t.user_id = who and t.role = 'lead'));
end;
$$;
revoke all on function private.tell_budget(uuid, uuid) from public, anon;
grant execute on function private.tell_budget(uuid, uuid) to authenticated, service_role;

create or replace function private.tell_budget_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(coalesce(new, old));
begin
  perform private.tell_budget((r ->> case when tg_table_name = 'matters' then 'id' else 'matter_id' end)::uuid);
  return null;
end;
$$;
revoke all on function private.tell_budget_changed() from public, anon, authenticated;

-- When the change is committed: an invoice's lines and totals are written in steps, and between them the same work can
-- look billed twice.
create constraint trigger time_entries_tell_budget after insert or update of matter_id, minutes, rate_cents, billable on public.time_entries
  deferrable initially deferred for each row execute function private.tell_budget_changed();
-- Any change to an invoice: its lines never change without it, and fees can become expenses at the same total. A deleted
-- draft gives its time back at the full rate, whatever was written down on it.
create constraint trigger invoices_tell_budget after update or delete on public.invoices
  deferrable initially deferred for each row execute function private.tell_budget_changed();
create constraint trigger matters_tell_budget after update of fee_terms on public.matters
  deferrable initially deferred for each row when (new.fee_terms is distinct from old.fee_terms)
  execute function private.tell_budget_changed();

-- ───────────────────────────── reading and setting ─────────────────────────────
-- Nothing for whoever can't open the matter or doesn't see billing. `used_cents` is there without a budget too: it is
-- what someone goes by to set one.
create or replace function public.matter_budget(p_matter uuid)
returns table (budget_cents bigint, used_cents bigint, can_set boolean)
language sql stable security definer set search_path = '' as $$
  select k.fee_budget_cents, private.matter_fees(m.id), m.deleted_at is null and not private.views_matter_only(m.id)
  from public.matters m left join public.matter_billing k on k.matter_id = m.id
  where m.id = p_matter and private.can_see_invoice_on(m.workspace_id, m.id);
$$;
revoke all on function public.matter_budget(uuid) from public, anon;
grant execute on function public.matter_budget(uuid) to authenticated, service_role;

-- `p_was` is the budget the page showed: one someone changed since isn't undone (SP409). No amount removes it.
create or replace function public.matter_budget_set(p_matter uuid, p_cents bigint, p_was bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.matters;
  k public.matter_billing;
begin
  select * into m from public.matters x where x.id = p_matter and x.deleted_at is null;
  if m.id is null or not private.can_see_invoice_on(m.workspace_id, m.id) then
    raise exception 'matter not found' using errcode = 'foreign_key_violation';
  end if;
  if p_cents is not null and p_cents not between 1 and 9999999999 then
    raise exception 'a budget is more than nothing, and up to $99,999,999.99' using errcode = 'check_violation';
  end if;
  insert into public.matter_billing (matter_id, workspace_id, updated_by) values (m.id, m.workspace_id, (select auth.uid()))
  on conflict (matter_id) do nothing;
  select * into k from public.matter_billing b where b.matter_id = m.id for update;
  if k.fee_budget_cents is distinct from p_was then
    raise exception 'the budget changed' using errcode = 'SP409';
  end if;
  if k.fee_budget_cents is not distinct from p_cents then
    return;
  end if;
  update public.matter_billing b set fee_budget_cents = p_cents, fee_budget_told = 0, updated_by = (select auth.uid()), updated_at = now()
  where b.matter_id = m.id;
  update public.notifications n set read_at = now() where n.kind = 'budget' and n.record_id = m.id and n.read_at is null;
  perform private.tell_budget(m.id, (select auth.uid()));
end;
$$;
revoke all on function public.matter_budget_set(uuid, bigint, bigint) from public, anon;
grant execute on function public.matter_budget_set(uuid, bigint, bigint) to authenticated, service_role;

-- Billing lines in the audit log are read by whoever sees billing, as the invoices and rates they are about.
create policy audit_billing_select on public.audit_events as restrictive for select to authenticated
  using (
    case
      when action !~ '^(billing|invoice|retainer)\.' then true
      when matter_id is not null then private.can_see_invoice_on(workspace_id, matter_id)
      else private.can_see_billing(workspace_id)
    end
  );

-- Each change is on the audit log, on its matter.
create or replace function private.audit_matter_budget()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was bigint := case when tg_op = 'UPDATE' then old.fee_budget_cents end;
begin
  if new.fee_budget_cents is distinct from was then
    perform private.audit(new.workspace_id,
      case when new.fee_budget_cents is null then 'billing.budget_removed' else 'billing.budget_set' end,
      case when new.fee_budget_cents is null then 'Removed the fee budget' else 'Set the fee budget to $' || btrim(to_char(new.fee_budget_cents / 100.0, 'FM999,999,999,990.00')) end,
      'matter', new.matter_id::text, jsonb_build_object('from_cents', was, 'to_cents', new.fee_budget_cents), (select auth.uid()), new.matter_id, null);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_matter_budget() from public, anon, authenticated;
create trigger matter_billing_audit_budget after insert or update of fee_budget_cents on public.matter_billing
  for each row execute function private.audit_matter_budget();
