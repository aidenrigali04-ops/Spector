-- M1 Clients and matters (HubSpot), slice 5, task 29 (docs/phases/m1-clients-and-matters.md): record layouts,
-- as HubSpot's record customization. A firm's owners and admins choose which of its own properties a record's
-- About card shows, and in what order, for each kind of record. Every property stays one click away in All
-- properties, and the built-in ones keep their place above.
--
-- 1. One layout per firm and kind of record: its properties' keys, in order. With none saved, About shows
--    every live property of that kind in its group's order.
-- 2. A key is a property of that kind the firm has, named once. An archived one may stay: About leaves it
--    out while it's archived, and it's back where it was once restored. The live ones are at most 100, as a
--    firm keeps no more; archived ones keep their slots past that, up to 1000 keys in all.
-- 3. Members read it; owners and admins save it or put the default back. Who changed it last, and when,
--    so a save over someone else's is refused (the app checks updated_at, as it does for a property).
-- 4. A changed layout is a line in the audit log.

create table public.record_layouts (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null constraint record_layouts_object check (object in ('client', 'person', 'matter')),
  properties text[] not null default '{}'
    constraint record_layouts_properties check (cardinality(properties) <= 1000 and array_position(properties, null) is null),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, object)
);
create index record_layouts_updated_by_idx on public.record_layouts (updated_by);

alter table public.record_layouts enable row level security;
create policy record_layouts_select on public.record_layouts for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy record_layouts_insert on public.record_layouts for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy record_layouts_update on public.record_layouts for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));
create policy record_layouts_delete on public.record_layouts for delete to authenticated
  using ((select private.is_workspace_admin(workspace_id)));

revoke all on public.record_layouts from anon, authenticated;
grant select, delete on public.record_layouts to authenticated;
grant insert (workspace_id, object, properties) on public.record_layouts to authenticated;
grant update (properties) on public.record_layouts to authenticated;
grant all on public.record_layouts to service_role;

-- Dated and signed on every save; each key a property of the firm's of that kind, named once. Invoker: an
-- admin reads the firm's properties, and so does the server.
create or replace function private.guard_record_layout()
returns trigger language plpgsql set search_path = '' as $$
declare
  stray text;
begin
  -- Refused as row-level security refuses it, before the check below reads anything of that firm's.
  if auth.uid() is not null and not private.is_workspace_admin(new.workspace_id) then
    raise exception 'new row violates row-level security policy for table "%"', tg_table_name using errcode = '42501';
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if cardinality(new.properties) <> (select count(distinct k) from unnest(new.properties) k) then
    raise exception 'A layout lists each property once.' using errcode = '23514';
  end if;
  select k into stray from unnest(new.properties) k
  where not exists (
    select 1 from public.property_definitions d
    where d.workspace_id = new.workspace_id and d.object = new.object and d.key = k)
  limit 1;
  if stray is not null then
    raise exception 'The layout names a property the firm doesn''t have.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_record_layout() from public;

create trigger record_layouts_guard
  before insert or update on public.record_layouts
  for each row execute function private.guard_record_layout();

create or replace function private.audit_record_layout()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec public.record_layouts := case when tg_op = 'DELETE' then old else new end;
  noun text := case rec.object when 'client' then 'client' when 'person' then 'person' else 'matter' end;
begin
  if auth.uid() is not null and not private.is_workspace_admin(rec.workspace_id) then
    raise exception 'new row violates row-level security policy for table "%"', tg_table_name using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.properties is not distinct from new.properties then
    return null;
  end if;
  perform private.audit(rec.workspace_id, 'layout.changed',
    case when tg_op = 'DELETE' then format('Put back the default %s record layout', noun)
         else format('Changed the %s record layout', noun) end,
    'layout', rec.object,
    jsonb_build_object('object', rec.object,
      'from', case when tg_op = 'INSERT' then null else to_jsonb(old.properties) end,
      'to', case when tg_op = 'DELETE' then null else to_jsonb(new.properties) end));
  return null;
end;
$$;
revoke all on function private.audit_record_layout() from public;

create trigger record_layouts_audit
  after insert or update or delete on public.record_layouts
  for each row execute function private.audit_record_layout();
