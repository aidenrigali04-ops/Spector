-- Members are refused inside private.record_work, not by a missing EXECUTE grant (2026-12-07).
-- On the Supabase Postgres 17 image, a signed-in member calling a function they may not execute crashed the
-- database server (signal 11) instead of returning "permission denied" (supabase/tests/record-work-crash-probe.sh).
-- So members and anonymous callers may now reach the function, and its first statement refuses anyone who is not
-- the server: a session that has switched to the anon or authenticated role, as the Data API and asMember do.
-- The server (no role switch, or service_role) keeps every check it had.

create or replace function private.record_work(
  p_matter uuid,
  p_conversation uuid,
  p_run_ref text,
  p_purpose text,
  p_tier text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cache_read_tokens integer,
  p_cost_usd numeric,
  p_duration_ms integer,
  p_served_by_fallback boolean,
  p_outcome text,
  p_at timestamptz
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m uuid := (select auth.uid());
  ws uuid := nullif(current_setting('spector.firm_id', true), '')::uuid;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server records work' using errcode = 'insufficient_privilege';
  end if;
  if m is null or ws is null or not private.is_workspace_member(ws) then
    raise exception 'not a member of this firm' using errcode = 'insufficient_privilege';
  end if;
  if p_matter is not null and not (
    private.can_read_matter(p_matter)
    and exists (select 1 from public.matters x where x.id = p_matter and x.workspace_id = ws)
  ) then
    raise exception 'matter not readable' using errcode = 'insufficient_privilege';
  end if;
  if p_conversation is not null and not exists (
    select 1 from public.conversations c
    where c.id = p_conversation and c.workspace_id = ws and private.can_read_conversation(c.id)
  ) then
    raise exception 'chat not readable' using errcode = 'insufficient_privilege';
  end if;
  if p_run_ref is not null and exists (
    select 1 from public.verification_runs r
    where r.run_ref = p_run_ref and (r.workspace_id <> ws or r.created_by <> m or not private.can_read_run(r.id))
  ) then
    raise exception 'check not the member''s' using errcode = 'insufficient_privilege';
  end if;
  insert into public.ai_work_log (workspace_id, member_id, matter_id, conversation_id, run_ref, purpose, tier,
    input_tokens, output_tokens, cache_read_tokens, cost_usd, duration_ms, served_by_fallback, outcome, at)
  values (ws, m, p_matter, p_conversation, p_run_ref, p_purpose, p_tier, p_input_tokens, p_output_tokens,
    p_cache_read_tokens, p_cost_usd, p_duration_ms, p_served_by_fallback, p_outcome, p_at);
end;
$$;

revoke all on function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz) from public;
grant execute on function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz) to anon, authenticated, service_role;
