-- Billing exports (M5, Slice 5b): invoices, time, expenses and payments to CSV or Excel, and one invoice as a LEDES
-- 1998B file. Each export has its line in the audit log: how many rows, never what was in them. LEDES needs the firm's
-- tax ID, the firm's code for the client, and the client's own number for the matter, which are kept here.

-- ───────────────────────────── what LEDES needs ─────────────────────────────
alter table public.billing_settings
  add column tax_id text constraint billing_settings_tax_id check (tax_id is null or tax_id ~ '^[0-9]{2}-[0-9]{7}$');

-- Billing's own facts about a matter. LEDES is plain ASCII with | between fields and [] after a record, so its codes
-- can't hold those.
create table public.matter_billing (
  matter_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ledes_client_code text constraint matter_billing_client_code check (ledes_client_code is null or (length(ledes_client_code) between 1 and 20 and ledes_client_code ~ '^[ -~]+$' and ledes_client_code !~ '[][|]')),
  ledes_matter_code text constraint matter_billing_matter_code check (ledes_matter_code is null or (length(ledes_matter_code) between 1 and 20 and ledes_matter_code ~ '^[ -~]+$' and ledes_matter_code !~ '[][|]')),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create index matter_billing_matter_idx on public.matter_billing (matter_id, workspace_id);
create index matter_billing_workspace_idx on public.matter_billing (workspace_id);
create index matter_billing_updated_by_idx on public.matter_billing (updated_by);

alter table public.matter_billing enable row level security;
revoke all on public.matter_billing from anon, authenticated;
grant select on public.matter_billing to authenticated;
grant all on public.matter_billing to service_role;
create policy matter_billing_select on public.matter_billing for select to authenticated
  using ((select private.can_see_invoice_on(workspace_id, matter_id)));
-- Someone who can only view the matter doesn't change its codes, as 20261228001551 has it for the rest of a matter.
create trigger a_view_only before insert or update or delete on public.matter_billing
  for each row execute function private.refuse_viewer();
create trigger a_view_only_after after insert or update on public.matter_billing
  for each row execute function private.refuse_viewer();

-- The firm's federal tax ID, set by an owner or an admin.
create or replace function public.billing_set_tax_id(p_workspace uuid, p_tax_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not private.is_workspace_admin(p_workspace) then
    raise exception 'only an owner or an admin sets the firm''s tax ID' using errcode = 'SP403';
  end if;
  if p_tax_id is null or p_tax_id !~ '^[0-9]{2}-[0-9]{7}$' then
    raise exception 'a tax ID is nine digits, like 12-3456789' using errcode = 'check_violation';
  end if;
  update public.billing_settings b set tax_id = p_tax_id, updated_at = now() where b.workspace_id = p_workspace;
end;
$$;
revoke all on function public.billing_set_tax_id(uuid, text) from public, anon;
grant execute on function public.billing_set_tax_id(uuid, text) to authenticated, service_role;

-- ───────────────────────────── the audit line ─────────────────────────────
alter table public.record_exports
  add column invoice_id uuid references public.invoices (id) on delete set null,
  drop constraint record_exports_object,
  drop constraint record_exports_format,
  add constraint record_exports_object check (object in ('client', 'person', 'matter', 'invoice', 'time', 'expense', 'payment')),
  add constraint record_exports_format check (format in ('csv', 'xlsx') or (format = 'ledes' and object = 'invoice'));
create index record_exports_invoice_idx on public.record_exports (invoice_id) where invoice_id is not null;

-- As 20261223000400 has it, and billing's lists: invoices and payments only by someone who sees billing. Everyone has
-- time and expenses of their own to export.
create or replace function public.record_export(ws uuid, target_object text, format text, row_count integer,
                                                view_id uuid default null, builtin text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  shown text;
begin
  if (select auth.uid()) is null or not private.is_workspace_member(ws) then
    raise exception 'Only a member of the firm records its exports' using errcode = '42501';
  end if;
  if target_object in ('invoice', 'payment') and not private.can_see_billing(ws) then
    raise exception 'Only someone who sees billing exports it' using errcode = '42501';
  end if;
  if record_export.format = 'ledes' then
    raise exception 'A LEDES file is recorded with its invoice' using errcode = 'check_violation';
  end if;
  if view_id is not null then
    select v.name into shown from public.saved_views v
     where v.id = record_export.view_id and v.workspace_id = ws and v.object::text = target_object and v.visibility = 'firm';
  elsif builtin = any (case target_object
      when 'client' then array['All clients', 'My clients', 'Leads', 'Needs attention']
      when 'person' then array['All people', 'Client contacts', 'Individual clients', 'Parties and counsel']
      when 'matter' then array['All matters', 'My matters', 'Intake', 'Stalled']
    end) then
    shown := builtin;
  end if;
  insert into public.record_exports (workspace_id, exported_by, object, format, row_count, view_name)
  values (ws, (select auth.uid()), target_object, record_export.format, record_export.row_count, shown);
end;
$$;
revoke all on function public.record_export(uuid, text, text, integer, uuid, text) from public, anon;
grant execute on function public.record_export(uuid, text, text, integer, uuid, text) to authenticated, service_role;

-- As 20261223000400 has it, and billing's names. A LEDES file's line is on its invoice's matter, so only people who can
-- open that matter read which invoice it was.
create or replace function private.audit_record_export()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  one boolean := new.row_count = 1;
  noun text := case new.object
    when 'client' then case when one then 'client' else 'clients' end
    when 'person' then case when one then 'person' else 'people' end
    when 'invoice' then case when one then 'invoice' else 'invoices' end
    when 'time' then case when one then 'time entry' else 'time entries' end
    when 'expense' then case when one then 'expense' else 'expenses' end
    when 'payment' then case when one then 'payment' else 'payments' end
    else case when one then 'matter' else 'matters' end
  end;
  inv public.invoices;
begin
  if new.format = 'ledes' then
    select i.* into inv from public.invoices i where i.id = new.invoice_id;
    perform private.audit(new.workspace_id, 'invoice.exported', format('Exported %s as a LEDES file', inv.number),
      'invoice', inv.id::text, jsonb_build_object('format', new.format), null, inv.matter_id);
    return null;
  end if;
  perform private.audit(
    new.workspace_id,
    case new.object when 'person' then 'people' when 'time' then 'time' else new.object || 's' end || '.exported',
    format('Exported %s %s to %s', new.row_count, noun, case new.format when 'xlsx' then 'Excel' else 'CSV' end),
    null,
    null,
    jsonb_build_object('format', new.format, 'count', new.row_count, 'view', new.view_name)
  );
  return null;
end;
$$;
revoke all on function private.audit_record_export() from public;

-- A LEDES file of one issued invoice: keeps the matter's codes and records the export. The page writes the file. Codes
-- that are already kept aren't written again, so someone who can only view the matter exports with them.
create or replace function public.invoice_ledes_export(p_invoice uuid, p_client_code text, p_matter_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  client_code text := nullif(btrim(p_client_code), '');
  matter_code text := nullif(btrim(p_matter_code), '');
begin
  select i.* into inv from public.invoices i where i.id = p_invoice;
  if inv.id is null or not private.can_see_invoice_on(inv.workspace_id, inv.matter_id) then
    raise exception 'invoice not found' using errcode = 'foreign_key_violation';
  end if;
  if inv.status not in ('open', 'paid', 'uncollectible') then
    raise exception 'only an issued invoice has a LEDES file' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.matter_billing k where k.matter_id = inv.matter_id
                 and k.ledes_client_code is not distinct from client_code and k.ledes_matter_code is not distinct from matter_code) then
    insert into public.matter_billing (matter_id, workspace_id, ledes_client_code, ledes_matter_code, updated_by)
    values (inv.matter_id, inv.workspace_id, client_code, matter_code, (select auth.uid()))
    on conflict (matter_id) do update
      set ledes_client_code = excluded.ledes_client_code, ledes_matter_code = excluded.ledes_matter_code,
          updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into public.record_exports (workspace_id, exported_by, object, format, row_count, invoice_id)
  values (inv.workspace_id, (select auth.uid()), 'invoice', 'ledes', 1, inv.id);
end;
$$;
revoke all on function public.invoice_ledes_export(uuid, text, text) from public, anon;
grant execute on function public.invoice_ledes_export(uuid, text, text) to authenticated, service_role;
