-- M1 Clients and matters (HubSpot), slice 5, task 29b (docs/phases/m1-clients-and-matters.md): bulk Edit on a
-- firm's own property. bulk_update and bulk_revert take `properties.<key>`, as update_property does:
-- 1. Only that key changes; the record's other properties stay as they are. An empty value takes the key away.
-- 2. The value is held to its live property by private.check_custom_values, as any write is: one that isn't its
--    type, an archived property's, or one this kind of record doesn't have is refused, and nothing changes.
-- 3. Still security invoker: only the records the person could change one at a time, each change with its history
--    (private.record_property_changes keeps it per key), and Undo leaves a later change by someone else standing.

-- The key in `properties.<key>`, held as a property's key is held; null for anything else.
create or replace function private.bulk_custom_key(property text)
returns text language sql immutable set search_path = '' as $$
  select case when property ~ '^properties\.[a-z][a-z0-9_]{0,39}$' then substr(property, 12) end
$$;

-- Sets one key on every live record the person can see. Records that already hold the value are left alone.
-- Returns what each changed record held under that key (null for nothing): {changed: [{id, before}], unchanged: n}.
create or replace function private.bulk_update_custom(target_object text, ids uuid[], k text, value jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object);
  wanted jsonb := case when value is null or jsonb_typeof(value) = 'null' then null else value end;
  changed jsonb;
begin
  perform private.bulk_limit(cardinality(ids));
  execute format(
    'with prior as (
       select t.id, t.properties -> $3 as was
         from public.%1$I t
        where t.id = any($1) and t.deleted_at is null and (t.properties -> $3) is distinct from $2
          for update
     ), done as (
       update public.%1$I t
          set properties = case when $2 is null then t.properties - $3 else jsonb_set(t.properties, array[$3], $2) end
         from prior p
        where t.id = p.id
       returning t.id
     )
     select coalesce(jsonb_agg(jsonb_build_object(''id'', p.id, ''before'', p.was)), ''[]''::jsonb)
       from prior p join done d on d.id = p.id',
    tbl)
  into changed
  using ids, wanted, k;

  return jsonb_build_object(
    'changed', changed,
    'unchanged', (select count(distinct x) from unnest(ids) x) - jsonb_array_length(changed));
end;
$$;

-- Undo for it: each record gets back what it held under the key, where it still holds what the bulk change set.
create or replace function private.bulk_revert_custom(target_object text, k text, value jsonb, changes jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object);
  wanted jsonb := case when value is null or jsonb_typeof(value) = 'null' then null else value end;
  total integer;
  n integer;
begin
  if jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Undo needs the list of changes' using errcode = '22023';
  end if;
  total := jsonb_array_length(changes);
  perform private.bulk_limit(total);

  execute format(
    'with undo as (
       select (c ->> ''id'')::uuid as id, nullif(c -> ''before'', ''null''::jsonb) as was
         from jsonb_array_elements($1) c
     ), done as (
       update public.%1$I t
          set properties = case when u.was is null then t.properties - $3 else jsonb_set(t.properties, array[$3], u.was) end
         from undo u
        where t.id = u.id and t.deleted_at is null and (t.properties -> $3) is not distinct from $2
       returning t.id
     )
     select count(*)::integer from done',
    tbl)
  into n
  using changes, wanted, k;

  return jsonb_build_object('reverted', n, 'skipped', total - n);
end;
$$;

revoke all on function private.bulk_custom_key(text), private.bulk_update_custom(text, uuid[], text, jsonb),
  private.bulk_revert_custom(text, text, jsonb, jsonb) from public, anon;
grant execute on function private.bulk_custom_key(text), private.bulk_update_custom(text, uuid[], text, jsonb),
  private.bulk_revert_custom(text, text, jsonb, jsonb) to authenticated, service_role;

-- ───────────────────────────── bulk_update and bulk_revert, as before, and for a custom key ─────────────────────────────
create or replace function public.bulk_update(target_object text, ids uuid[], property text, value jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  k text := private.bulk_custom_key(bulk_update.property);
  tbl text;
  wanted jsonb;
  changed jsonb;
begin
  if k is not null then
    return private.bulk_update_custom(target_object, ids, k, value);
  end if;
  tbl := private.bulk_target(target_object, bulk_update.property);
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

create or replace function public.bulk_revert(target_object text, property text, value jsonb, changes jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  k text := private.bulk_custom_key(bulk_revert.property);
  tbl text;
  wanted jsonb;
  total integer;
  n integer;
begin
  if k is not null then
    return private.bulk_revert_custom(target_object, k, value, changes);
  end if;
  tbl := private.bulk_target(target_object, bulk_revert.property);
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
