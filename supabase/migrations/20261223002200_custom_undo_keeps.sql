-- M1 Clients and matters (HubSpot), slice 5, task 29b's review (PR #27): Undo of bulk Edit on a firm's own property.
--
-- 1. Undo puts a record back only when the live property can still hold what it held. Someone who has left the firm,
--    or an option archived since, can't be set again (private.check_custom_values refuses both), so that record keeps
--    its value and is counted as kept. Before, one such record failed the whole Undo, every time it was tried.
-- 2. Returns {reverted, skipped: changed since or gone, kept: what it held can't be set again}. bulk_revert hands this
--    back as it is (20261223001200).
-- 3. Unlike a built-in property, a custom value isn't checked up front by bulk_update: the trigger checks it on each
--    row it changes, so a call that changes no row (every id hidden, or clearing a key no record holds) refuses
--    nothing. The server checks the value first, and nothing is written.

-- Undo for it: each record gets back what it held under the key, where it still holds what the bulk change set and
-- the live property can still hold what it held. Returns {reverted, skipped: changed since or gone, kept: what it
-- held can't be set again}.
create or replace function private.bulk_revert_custom(target_object text, k text, value jsonb, changes jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tbl text := private.bulk_target(target_object);
  wanted jsonb := case when value is null or jsonb_typeof(value) = 'null' then null else value end;
  total integer;
  answer jsonb;
begin
  if jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Undo needs the list of changes' using errcode = '22023';
  end if;
  total := jsonb_array_length(changes);
  perform private.bulk_limit(total);

  -- custom_value_ok is invoker: it reads the property and the firm's members as the person undoing.
  execute format(
    'with undo as (
       select (c ->> ''id'')::uuid as id, nullif(c -> ''before'', ''null''::jsonb) as was
         from jsonb_array_elements($1) c
     ), still as (
       select t.id, u.was,
              d.id is not null and (u.was is null or private.custom_value_ok(d, u.was)) as ok
         from public.%1$I t
         join undo u on u.id = t.id
         left join public.property_definitions d
           on d.workspace_id = t.workspace_id and d.object = $4 and d.key = $3 and d.archived_at is null
        where t.deleted_at is null and (t.properties -> $3) is not distinct from $2
          for update of t
     ), done as (
       update public.%1$I t
          set properties = case when s.was is null then t.properties - $3 else jsonb_set(t.properties, array[$3], s.was) end
         from still s
        where t.id = s.id and s.ok
       returning t.id
     )
     select jsonb_build_object(''reverted'', (select count(*) from done), ''kept'', (select count(*) from still where not ok))',
    tbl)
  into answer
  using changes, wanted, k, target_object;

  return answer || jsonb_build_object('skipped', total - (answer ->> 'reverted')::integer - (answer ->> 'kept')::integer);
end;
$$;

revoke all on function private.bulk_revert_custom(text, text, jsonb, jsonb) from public, anon;
grant execute on function private.bulk_revert_custom(text, text, jsonb, jsonb) to authenticated, service_role;
