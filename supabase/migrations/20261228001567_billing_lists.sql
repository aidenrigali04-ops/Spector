-- M5 Invoicing, Slice 5d: the firm's own expense types, and the flat fees it charges often.
--
-- What the database keeps true:
--
-- 1. An expense's type is one of its firm's. The seven every firm has had keep their keys, so nothing recorded changes.
-- 2. A type in use is never deleted: removing it keeps it on its expenses and out of the choices. "Other" stays, since
--    an expense that names no type is one.
-- 3. A flat fee is a way to fill in a line, and the line is then its own. Changing or removing one changes no invoice.
-- 4. An issued invoice keeps the code each expense went out by: its LEDES file is the same after a type changes.
--
-- It replaces one function, private.add_billing_settings (from 20261224005350), which gives a new firm its settings.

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
      lock table public.invoices in share row exclusive mode;
      lock table public.invoice_lines, public.expenses in access exclusive mode;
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
create table public.expense_types (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- What an expense holds. It never changes, whatever the type is called.
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name text not null check (name = btrim(name) and length(name) between 1 and 60),
  -- The UTBMS expense code it has in a LEDES file.
  ledes_code text not null default 'E124' check (ledes_code ~ '^E1[0-9]{2}$' and ledes_code between 'E101' and 'E124'),
  -- Removed while expenses had it.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id, key)
);
create unique index expense_types_name_idx on public.expense_types (workspace_id, lower(name)) where archived_at is null;

create table public.billing_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  -- What the invoice says.
  description text not null check (description = btrim(description) and length(description) between 1 and 2000),
  price_cents bigint not null check (price_cents between 0 and 9999999999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index billing_items_name_idx on public.billing_items (workspace_id, lower(name));

-- Every firm has the seven: the ones here now, and each new one as it is made.
create or replace function private.add_expense_types(p_workspace uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database gives a firm its first expense types' using errcode = 'insufficient_privilege';
  end if;
  insert into public.expense_types (workspace_id, key, name, ledes_code)
  select p_workspace, t.key, t.name, t.code
  from (values ('filing_fee', 'Filing fee', 'E112'), ('court_reporter', 'Court reporter', 'E115'), ('courier', 'Courier', 'E107'),
               ('copies', 'Copies', 'E101'), ('travel', 'Travel', 'E110'), ('expert', 'Expert', 'E119'), ('other', 'Other', 'E124')) t (key, name, code)
  on conflict do nothing;
end;
$$;
revoke all on function private.add_expense_types(uuid) from public, anon;
grant execute on function private.add_expense_types(uuid) to authenticated, service_role;
select private.add_expense_types(w.id) from public.workspaces w;

-- As 20261224005350 has it, and the expense types with them.
create or replace function private.add_billing_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.billing_settings (workspace_id) values (new.id) on conflict do nothing;
  perform private.add_expense_types(new.id);
  return new;
end;
$$;
revoke all on function private.add_billing_settings() from public, anon, authenticated;

-- ───────────────────────────── an expense's type ─────────────────────────────
alter table public.expenses drop constraint expenses_expense_type_check;
create index expenses_type_idx on public.expenses (workspace_id, expense_type);
-- Looked at when the change is committed: a firm that is deleted takes its types and its expenses with it, in either order.
alter table public.expenses
  add constraint expenses_type_fk foreign key (workspace_id, expense_type) references public.expense_types (workspace_id, key)
  deferrable initially deferred;

-- One the firm has now. An expense keeps the type it was recorded with after that is removed.
create or replace function private.expense_type_offered()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.expense_type = old.expense_type then
    return new;
  end if;
  -- Held against its removal until this expense is there to be counted.
  perform 1 from public.expense_types t
  where t.workspace_id = new.workspace_id and t.key = new.expense_type and t.archived_at is null for key share;
  if not found then
    raise exception 'the firm has no such expense type' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.expense_type_offered() from public, anon, authenticated;
create trigger expenses_type_offered before insert or update of expense_type on public.expenses
  for each row execute function private.expense_type_offered();

-- ───────────────────────────── who reads them ─────────────────────────────
alter table public.expense_types enable row level security;
alter table public.billing_items enable row level security;
revoke all on public.expense_types, public.billing_items from anon, authenticated;
grant select on public.expense_types, public.billing_items to authenticated;
grant all on public.expense_types, public.billing_items to service_role;
-- Anyone at the firm can have an expense to record.
create policy expense_types_read on public.expense_types for select to authenticated using ((select private.is_workspace_member(workspace_id)));
-- Prices are read by whoever sees billing.
create policy billing_items_read on public.billing_items for select to authenticated using ((select private.can_see_billing(workspace_id)));

-- ───────────────────────────── an issued invoice's codes ─────────────────────────────
-- The code an expense line went out by, from its expense's type when the invoice is finalized. Empty on a line typed into
-- the invoice, on a draft, and on an invoice finalized before this.
alter table public.invoice_lines add column expense_code text check (expense_code ~ '^E1[0-9]{2}$');

create or replace function private.keep_expense_codes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The invoice is still a draft here, so its lines still take it.
  if old.status = 'draft' and new.status <> 'draft' then
    update public.invoice_lines l set expense_code = t.ledes_code
    from public.expenses e join public.expense_types t on t.workspace_id = e.workspace_id and t.key = e.expense_type
    where l.invoice_id = new.id and l.kind = 'expense' and e.id = l.expense_id;
  end if;
  return new;
end;
$$;
revoke all on function private.keep_expense_codes() from public, anon, authenticated;
create trigger invoices_expense_codes before update of status on public.invoices
  for each row execute function private.keep_expense_codes();

-- ───────────────────────────── the audit log ─────────────────────────────
-- Each change a person made. The seven a new firm is given, and a firm's lists going with it, are nobody's change.
create or replace function private.audit_billing_lists()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  is_now jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  ws uuid := coalesce(is_now ->> 'workspace_id', was ->> 'workspace_id')::uuid;
  what text := case tg_table_name when 'expense_types' then 'expense type' else 'flat fee' end;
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
create trigger expense_types_audit after insert or update or delete on public.expense_types for each row execute function private.audit_billing_lists();
create trigger billing_items_audit after insert or update or delete on public.billing_items for each row execute function private.audit_billing_lists();

-- ───────────────────────────── changing them ─────────────────────────────
-- An owner's or an admin's, as the rest of the firm's invoicing settings.
create or replace function private.lists_admin(p_workspace uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not private.is_workspace_admin(p_workspace) then
    raise exception 'only an owner or an admin changes invoicing settings' using errcode = 'SP403';
  end if;
end;
$$;
revoke all on function private.lists_admin(uuid) from public, anon;
grant execute on function private.lists_admin(uuid) to authenticated, service_role;

-- Adds a type (no key) or changes one, and returns its key. A name that a removed type had brings that one back.
create or replace function public.expense_type_save(p_workspace uuid, p_key text, p_name text, p_ledes_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  t public.expense_types;
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := coalesce(p_ledes_code, 'E124');
  v_key text := p_key;
begin
  perform private.lists_admin(p_workspace);
  if length(v_name) not between 1 and 60 then
    raise exception 'a type has a name of up to 60 characters' using errcode = 'check_violation';
  end if;
  -- One change to a firm's list at a time.
  perform 1 from public.billing_settings s where s.workspace_id = p_workspace for no key update;
  if v_key is null then
    select x.* into t from public.expense_types x
    where x.workspace_id = p_workspace and lower(x.name) = lower(v_name) and x.archived_at is not null
    order by x.archived_at desc, x.key limit 1;
    v_key := t.key;
  else
    select x.* into t from public.expense_types x where x.workspace_id = p_workspace and x.key = v_key and x.archived_at is null;
    if t.key is null then
      raise exception 'expense type not found' using errcode = 'foreign_key_violation';
    end if;
  end if;
  if exists (select 1 from public.expense_types x
             where x.workspace_id = p_workspace and lower(x.name) = lower(v_name) and x.archived_at is null and x.key is distinct from v_key) then
    raise exception 'the firm has a type with this name' using errcode = 'unique_violation';
  end if;
  if t.key is null then
    if (select count(*) from public.expense_types x where x.workspace_id = p_workspace and x.archived_at is null) >= 100 then
      raise exception 'a firm has up to 100 expense types' using errcode = 'check_violation';
    end if;
    v_key := 'x' || replace(gen_random_uuid()::text, '-', '');
    insert into public.expense_types (workspace_id, key, name, ledes_code) values (p_workspace, v_key, v_name, v_code);
  elsif t.archived_at is null and t.name = v_name and t.ledes_code = v_code then
    return v_key;
  else
    update public.expense_types x set name = v_name, ledes_code = v_code, archived_at = null where x.workspace_id = p_workspace and x.key = v_key;
  end if;
  return v_key;
end;
$$;
revoke all on function public.expense_type_save(uuid, text, text, text) from public, anon;
grant execute on function public.expense_type_save(uuid, text, text, text) to authenticated, service_role;

-- Takes a type out of the choices. True when expenses still have it, so it was kept for them.
create or replace function public.expense_type_remove(p_workspace uuid, p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  t public.expense_types;
  v_kept boolean;
begin
  perform private.lists_admin(p_workspace);
  if p_key = 'other' then
    raise exception 'an expense that names no type is this one, so it stays' using errcode = 'check_violation';
  end if;
  -- One change to a firm's list at a time, as a save.
  perform 1 from public.billing_settings s where s.workspace_id = p_workspace for no key update;
  -- Waits for an expense being recorded with it, and is then counted against.
  select x.* into t from public.expense_types x where x.workspace_id = p_workspace and x.key = p_key and x.archived_at is null for update;
  if t.key is null then
    raise exception 'expense type not found' using errcode = 'foreign_key_violation';
  end if;
  v_kept := exists (select 1 from public.expenses e where e.workspace_id = p_workspace and e.expense_type = p_key);
  if v_kept then
    update public.expense_types x set archived_at = now() where x.workspace_id = p_workspace and x.key = p_key;
  else
    delete from public.expense_types x where x.workspace_id = p_workspace and x.key = p_key;
  end if;
  return v_kept;
end;
$$;
revoke all on function public.expense_type_remove(uuid, text) from public, anon;
grant execute on function public.expense_type_remove(uuid, text) to authenticated, service_role;

-- Adds a flat fee (no id) or changes one, and returns its id.
create or replace function public.billing_item_save(p_workspace uuid, p_id uuid, p_name text, p_description text, p_price_cents bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  was public.billing_items;
  v_name text := btrim(coalesce(p_name, ''));
  -- With nothing of its own, the invoice says the name.
  v_words text := coalesce(nullif(btrim(coalesce(p_description, '')), ''), btrim(coalesce(p_name, '')));
  v_id uuid := p_id;
begin
  perform private.lists_admin(p_workspace);
  if length(v_name) not between 1 and 80 or length(v_words) > 2000 then
    raise exception 'a flat fee has a name of up to 80 characters and words of up to 2,000' using errcode = 'check_violation';
  end if;
  if p_price_cents is null or p_price_cents not between 0 and 9999999999 then
    raise exception 'a price is from nothing to $99,999,999.99' using errcode = 'check_violation';
  end if;
  perform 1 from public.billing_settings s where s.workspace_id = p_workspace for no key update;
  if p_id is not null then
    select x.* into was from public.billing_items x where x.id = p_id and x.workspace_id = p_workspace;
    if was.id is null then
      raise exception 'flat fee not found' using errcode = 'foreign_key_violation';
    end if;
    if was.name = v_name and was.description = v_words and was.price_cents = p_price_cents then
      return p_id;
    end if;
  end if;
  if exists (select 1 from public.billing_items x where x.workspace_id = p_workspace and lower(x.name) = lower(v_name) and x.id is distinct from p_id) then
    raise exception 'the firm has a flat fee with this name' using errcode = 'unique_violation';
  end if;
  if p_id is null then
    if (select count(*) from public.billing_items x where x.workspace_id = p_workspace) >= 200 then
      raise exception 'a firm has up to 200 flat fees' using errcode = 'check_violation';
    end if;
    insert into public.billing_items (workspace_id, name, description, price_cents) values (p_workspace, v_name, v_words, p_price_cents) returning id into v_id;
  else
    update public.billing_items x set name = v_name, description = v_words, price_cents = p_price_cents, updated_at = now() where x.id = p_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.billing_item_save(uuid, uuid, text, text, bigint) from public, anon;
grant execute on function public.billing_item_save(uuid, uuid, text, text, bigint) to authenticated, service_role;

create or replace function public.billing_item_remove(p_workspace uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.lists_admin(p_workspace);
  perform 1 from public.billing_settings s where s.workspace_id = p_workspace for no key update;
  delete from public.billing_items x where x.id = p_id and x.workspace_id = p_workspace;
  if not found then
    raise exception 'flat fee not found' using errcode = 'foreign_key_violation';
  end if;
end;
$$;
revoke all on function public.billing_item_remove(uuid, uuid) from public, anon;
grant execute on function public.billing_item_remove(uuid, uuid) to authenticated, service_role;
