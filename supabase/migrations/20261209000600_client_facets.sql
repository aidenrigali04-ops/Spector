-- From the shell branch's 20261207000200_client_facets.sql, applied after the backend's schema (see 20261209000100_firm_groundwork).
-- Review of M1 slice 1: what the clients index's quick filters offer, in one row.
--
-- The index read every client's practice area and responsible attorney to build its Attorney and
-- Practice area menus (and Create client's suggestions). PostgREST returns at most 1,000 rows
-- (max_rows in supabase/config.toml) without saying so, so past 1,000 clients the menus lost any
-- practice area or attorney found only in the rest. This answers with one row however large the
-- firm is, as the person asking (their firm's rules apply).
create function public.client_facets(ws uuid)
returns table (practice_areas text[], responsible_ids uuid[])
language sql stable security invoker set search_path = '' as $$
  select
    coalesce(array_agg(distinct c.practice_area order by c.practice_area) filter (where c.practice_area is not null), '{}'),
    coalesce(array_agg(distinct c.responsible_id) filter (where c.responsible_id is not null), '{}')
  from public.clients c
  where c.workspace_id = ws and c.deleted_at is null
$$;

revoke all on function public.client_facets(uuid) from public, anon;
grant execute on function public.client_facets(uuid) to anon, authenticated, service_role;
