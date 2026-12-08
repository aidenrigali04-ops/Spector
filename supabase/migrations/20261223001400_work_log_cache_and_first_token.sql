-- Brain phase 2 (cost and latency): the AI work log measures the prompt cache and what a reader waits.
--
-- 1. cache_write_tokens: input written to the prompt cache on the call (billed at 1.25x). With
--    cache_read_tokens it shows whether a chat's documents, facts and checks are read from the cache.
-- 2. first_token_ms: milliseconds from the call's start to its first streamed text (a chat's general answer).
--    Null for a call that streamed no text (a structured call, or one that failed first).
-- Still never a prompt, an answer, document text, a vendor name or a model id. The table stays append-only.
--
-- private.record_work takes the two values as trailing parameters with defaults, so a call written for the
-- old thirteen parameters still resolves (the old function is dropped first: one function, one grant).
-- private.firm_work_log returns them too, so it is dropped and made again with its new columns.

alter table public.ai_work_log
  add column cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  add column first_token_ms integer check (first_token_ms is null or first_token_ms >= 0);

drop function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz);

create function private.record_work(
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
  p_at timestamptz,
  p_cache_write_tokens integer default 0,
  p_first_token_ms integer default null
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
    input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, duration_ms, first_token_ms,
    served_by_fallback, outcome, at)
  values (ws, m, p_matter, p_conversation, p_run_ref, p_purpose, p_tier, p_input_tokens, p_output_tokens,
    p_cache_read_tokens, coalesce(p_cache_write_tokens, 0), p_cost_usd, p_duration_ms, p_first_token_ms,
    p_served_by_fallback, p_outcome, p_at);
end;
$$;

revoke all on function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz, integer, integer) from public;
grant execute on function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz, integer, integer) to anon, authenticated, service_role;

drop function private.firm_work_log(uuid, uuid, timestamptz, integer);

create function private.firm_work_log(ws uuid, p_matter uuid, p_since timestamptz, p_limit integer)
returns table (
  id bigint, at timestamptz, purpose text, workspace_id uuid, member_id uuid, matter_id uuid, run_ref text,
  conversation_id uuid, tier text, input_tokens integer, output_tokens integer, cache_read_tokens integer,
  cache_write_tokens integer, cost_usd numeric, duration_ms integer, first_token_ms integer,
  served_by_fallback boolean, outcome text
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.is_workspace_admin(ws) then
    raise exception 'only an owner or admin reads the firm''s work log' using errcode = 'insufficient_privilege';
  end if;
  return query
    select w.id, w.at, w.purpose, w.workspace_id, w.member_id, w.matter_id,
      case when exists (
        select 1 from public.verification_runs r
        where r.run_ref = w.run_ref and r.workspace_id = w.workspace_id and private.can_read_run(r.id)
      ) then w.run_ref end,
      case when w.conversation_id is not null and private.can_read_conversation(w.conversation_id) then w.conversation_id end,
      w.tier, w.input_tokens, w.output_tokens, w.cache_read_tokens, w.cache_write_tokens, w.cost_usd, w.duration_ms,
      w.first_token_ms, w.served_by_fallback, w.outcome
    from public.ai_work_log w
    where w.workspace_id = ws
      and (p_matter is null or w.matter_id = p_matter)
      and (p_since is null or w.at >= p_since)
      and (w.matter_id is null or private.can_read_matter(w.matter_id))
      and private.work_run_wall_ok(w.workspace_id, w.run_ref)
      and private.work_chat_wall_ok(w.conversation_id)
    order by w.at desc, w.id desc
    limit greatest(1, least(500, p_limit));
end;
$$;
revoke all on function private.firm_work_log(uuid, uuid, timestamptz, integer) from public, anon;
grant execute on function private.firm_work_log(uuid, uuid, timestamptz, integer) to authenticated, service_role;
