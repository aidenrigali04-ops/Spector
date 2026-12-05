-- Hardening after the first push to the hosted project (2026-12-05), from Supabase's advisors.

-- 1. Supabase creates public.rls_auto_enable() on new projects for its `ensure_rls` event trigger.
--    It is SECURITY DEFINER and sits in the API schema, so anon and signed-in users could call it
--    over /rest/v1/rpc. The event trigger does not need those grants; take them away.
--    Guarded: the function exists only on hosted projects, not in local test databases.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  ) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end
$$;

-- 2. Cover the created_by foreign keys, so deleting a user and "my items" lookups do not scan.
create index if not exists spaces_created_by_idx on public.spaces (created_by);
create index if not exists conversations_created_by_idx on public.conversations (created_by);
create index if not exists messages_created_by_idx on public.messages (created_by);
create index if not exists verification_runs_created_by_idx on public.verification_runs (created_by);
