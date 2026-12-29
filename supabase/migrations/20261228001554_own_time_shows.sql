-- Time and the week's sheet show each person the time they recorded. The view behind them joined the firm's billing
-- settings, for how it rounds time, and only people who see billing can read those: a paralegal's or staff member's own
-- entries were saved and never listed. The view now asks for that one number instead.

-- How many minutes the firm rounds time up to. Any member may know it; nothing else of the settings is told.
create or replace function private.time_increment(ws uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select s.time_increment_minutes from public.billing_settings s where s.workspace_id = ws and private.is_workspace_member(ws);
$$;
revoke all on function private.time_increment(uuid) from public, anon;
grant execute on function private.time_increment(uuid) to authenticated, service_role;

-- As 20261224005450 has it, without the join.
create or replace view public.work_items with (security_invoker = true) as
  select 'time'::text as kind, e.id, e.workspace_id, e.matter_id, e.client_id, e.timekeeper_id as person_id,
         coalesce(nullif(p.display_name, ''), p.email, 'Former member') as person_name,
         e.work_date as day, e.minutes, null::integer as quantity, e.rate_cents,
         case when e.billable = 'billable'
              then private.line_amount_cents('time', e.minutes, null, e.rate_cents, private.time_increment(e.workspace_id)) else 0 end as amount_cents,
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
