-- M1 Clients and matters (HubSpot), slice 4 (docs/phases/m1-clients-and-matters.md): work on many records
-- at once. Assign, edit, delete and restore up to 10,000 records in one call, each with what Undo needs.
--
-- All four are security invoker: they change only what the person could change one record at a time,
-- under the same policies and triggers, so every change keeps its history and every deletion its audit.

-- ───────────────────────────── what can change in bulk ─────────────────────────────
-- update_property's lists without what names a record (names, numbers, emails, phones), and without a
-- matter's conflicts status: clearing conflicts is a lawyer's judgment on each matter.
create or replace function private.bulk_target(target_object text, property text default null)
returns text language plpgsql immutable set search_path = '' as $$
begin
  if property is null then
    case target_object
      when 'client' then return 'clients';
      when 'person' then return 'people';
      when 'matter' then return 'matters';
      else null;
    end case;
  elsif target_object = 'client' and property in ('status', 'responsible_id', 'originating_id', 'practice_area',
       'domain', 'industry', 'address', 'source', 'ai_consent', 'client_since') then
    return 'clients';
  elsif target_object = 'person' and property in ('title', 'company', 'client_roles') then
    return 'people';
  elsif target_object = 'matter' and property in ('practice_area', 'jurisdiction', 'fee_terms', 'lead_id',
       'originating_id', 'engagement_status') then
    return 'matters';
  end if;
  raise exception 'Only a listed property of clients, people or matters can be changed in bulk' using errcode = '22023';
end;
$$;

create or replace function private.bulk_limit(n integer)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(n, 0) > 10000 then
    raise exception 'At most 10,000 records can be changed at once' using errcode = '22023';
  end if;
end;
$$;

revoke all on function private.bulk_target(text, text), private.bulk_limit(integer) from public, anon;
grant execute on function private.bulk_target(text, text), private.bulk_limit(integer) to authenticated, service_role;

-- ───────────────────────────── bulk_update ─────────────────────────────
-- Sets one property on every live record the person can see. Records that already hold the value are
-- left alone, so they gain no history and Undo leaves them be. Returns what each changed record held,
-- which is what bulk_revert puts back: {changed: [{id, before}], unchanged: n}.
create or replace function public.bulk_update(target_object text, ids uuid[], property text, value jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object, bulk_update.property);
  wanted jsonb;
  changed jsonb;
begin
  perform private.bulk_limit(cardinality(ids));

  -- The value as the column stores it: a value that can't be stored fails here, before anything changes.
  execute format('select to_jsonb(r) -> %L from jsonb_populate_record(null::public.%I, $1) r', bulk_update.property, tbl)
    into wanted using jsonb_build_object(bulk_update.property, coalesce(value, 'null'::jsonb));

  -- One statement. The rows are locked as they're read, so "before" is what each held when it changed.
  execute format(
    'with prior as (
       select t.id, to_jsonb(t) -> %2$L as was
         from public.%1$I t
        where t.id = any($2) and t.deleted_at is null and (to_jsonb(t) -> %2$L) is distinct from $3
          for update
     ), done as (
       update public.%1$I t set %3$I = r.%3$I
         from jsonb_populate_record(null::public.%1$I, $1) r, prior p
        where t.id = p.id
       returning t.id
     )
     select coalesce(jsonb_agg(jsonb_build_object(''id'', p.id, ''before'', p.was)), ''[]''::jsonb)
       from prior p join done d on d.id = p.id',
    tbl, bulk_update.property, bulk_update.property)
  into changed
  using jsonb_build_object(bulk_update.property, wanted), ids, wanted;

  return jsonb_build_object(
    'changed', changed,
    'unchanged', (select count(distinct x) from unnest(ids) x) - jsonb_array_length(changed));
end;
$$;

-- ───────────────────────────── bulk_revert ─────────────────────────────
-- Undo for bulk_update: puts back what each record held, but only where the record still holds the
-- value the bulk change set. Someone's later change stands. Returns {reverted: n, skipped: n}.
create or replace function public.bulk_revert(target_object text, property text, value jsonb, changes jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object, bulk_revert.property);
  wanted jsonb;
  total integer;
  n integer;
begin
  if jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Undo needs the list of changes' using errcode = '22023';
  end if;
  total := jsonb_array_length(changes);
  perform private.bulk_limit(total);

  execute format('select to_jsonb(r) -> %L from jsonb_populate_record(null::public.%I, $1) r', bulk_revert.property, tbl)
    into wanted using jsonb_build_object(bulk_revert.property, coalesce(value, 'null'::jsonb));

  execute format(
    'with undo as (
       select (c ->> ''id'')::uuid as id, coalesce(c -> ''before'', ''null''::jsonb) as was
         from jsonb_array_elements($1) c
     ), done as (
       update public.%1$I t set %2$I = r.%2$I
         from undo u, lateral jsonb_populate_record(null::public.%1$I, jsonb_build_object(%3$L, u.was)) r
        where t.id = u.id and t.deleted_at is null and (to_jsonb(t) -> %3$L) = $2
       returning t.id
     )
     select count(*)::integer from done',
    tbl, bulk_revert.property, bulk_revert.property)
  into n
  using changes, wanted;

  return jsonb_build_object('reverted', n, 'skipped', total - n);
end;
$$;

-- ───────────────────────────── bulk_delete and bulk_restore ─────────────────────────────
-- Deletes every live record the person can see, except what the firm keeps: a client that has had a
-- matter, and a client or person who is a party on one. Those are named with the reason, as the
-- record's own Delete says it. Returns {deleted: [ids], refused: [{id, name, reason}]}.
create or replace function public.bulk_delete(target_object text, ids uuid[])
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object);
  label text := case tbl
    when 'clients' then 't.name'
    when 'people' then 'concat_ws('' '', t.first_name, t.last_name)'
    else 'format(''%s (%s)'', t.name, t.number)'
  end;
  live uuid[];
  refused jsonb := '[]'::jsonb;
  rest uuid[];
  deleted uuid[] := '{}';
  why jsonb;
  one uuid;
  n integer;
begin
  perform private.bulk_limit(cardinality(ids));
  execute format('select coalesce(array_agg(t.id), ''{}'') from public.%I t where t.id = any($1) and t.deleted_at is null', tbl)
    into live using ids;

  if tbl = 'clients' then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
             'reason', case when m.kept then 'has_matters' else 'is_party' end) order by c.name, c.id), '[]'::jsonb)
      into refused
      from public.clients c
      cross join lateral (select exists (select 1 from public.matters x where x.client_id = c.id and x.workspace_id = c.workspace_id) as kept) m
     where c.id = any(live)
       and (m.kept or exists (select 1 from public.matter_parties p where p.client_id = c.id and p.workspace_id = c.workspace_id));
  elsif tbl = 'people' then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', concat_ws(' ', c.first_name, c.last_name),
             'reason', 'is_party') order by c.last_name, c.first_name, c.id), '[]'::jsonb)
      into refused
      from public.people c
     where c.id = any(live)
       and exists (select 1 from public.matter_parties p where p.person_id = c.id and p.workspace_id = c.workspace_id);
  end if;

  rest := array(select x from unnest(live) x where not exists (select 1 from jsonb_array_elements(refused) r where (r ->> 'id')::uuid = x));

  begin
    execute format(
      'with done as (update public.%I t set deleted_at = now() where t.id = any($1) and t.deleted_at is null returning t.id)
       select coalesce(array_agg(d.id), ''{}'') from done d', tbl)
      into deleted using rest;
  exception when sqlstate 'P0001' then
    -- Something the person can't see keeps a record. Go one by one, and say which.
    deleted := '{}';
    foreach one in array rest loop
      begin
        execute format('update public.%I t set deleted_at = now() where t.id = $1 and t.deleted_at is null', tbl) using one;
        get diagnostics n = row_count;
        if n = 1 then deleted := deleted || one; end if;
      exception when sqlstate 'P0001' then
        execute format('select jsonb_build_object(''id'', t.id, ''name'', %s, ''reason'', $2) from public.%I t where t.id = $1', label, tbl)
          into strict why using one, sqlerrm;
        refused := refused || why;
      end;
    end loop;
  end;

  return jsonb_build_object('deleted', to_jsonb(deleted), 'refused', refused);
end;
$$;

-- Undo for bulk_delete, and Restore for many from Recently deleted. A record deleted more than 90 days
-- ago stays deleted. Returns {restored: [ids], refused: [{id, reason}]}.
create or replace function public.bulk_restore(target_object text, ids uuid[])
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object);
  gone uuid[];
  restored uuid[] := '{}';
  refused jsonb := '[]'::jsonb;
  one uuid;
  n integer;
begin
  perform private.bulk_limit(cardinality(ids));
  execute format('select coalesce(array_agg(t.id), ''{}'') from public.%I t where t.id = any($1) and t.deleted_at is not null', tbl)
    into gone using ids;

  begin
    execute format(
      'with done as (update public.%I t set deleted_at = null where t.id = any($1) and t.deleted_at is not null returning t.id)
       select coalesce(array_agg(d.id), ''{}'') from done d', tbl)
      into restored using gone;
  exception when sqlstate 'P0001' then
    restored := '{}';
    foreach one in array gone loop
      begin
        execute format('update public.%I t set deleted_at = null where t.id = $1 and t.deleted_at is not null', tbl) using one;
        get diagnostics n = row_count;
        if n = 1 then restored := restored || one; end if;
      exception when sqlstate 'P0001' then
        refused := refused || jsonb_build_object('id', one, 'reason', sqlerrm);
      end;
    end loop;
  end;

  return jsonb_build_object('restored', to_jsonb(restored), 'refused', refused);
end;
$$;

revoke all on function public.bulk_update(text, uuid[], text, jsonb), public.bulk_revert(text, text, jsonb, jsonb),
  public.bulk_delete(text, uuid[]), public.bulk_restore(text, uuid[]) from public, anon;
grant execute on function public.bulk_update(text, uuid[], text, jsonb), public.bulk_revert(text, text, jsonb, jsonb),
  public.bulk_delete(text, uuid[]), public.bulk_restore(text, uuid[]) to authenticated, service_role;
