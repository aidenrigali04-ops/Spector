-- The AI work log, review round 1.
--
-- 1. The wall follows filing. A row is read only when its own matter, its check's current matter and its
--    chat's current matter are each unset or readable: a check or chat logged unfiled and later filed to (or
--    moved into) a walled matter disappears for everyone walled off from it.
-- 2. Members can't write the log. A record meant for a court is written only by the server, through
--    private.record_work, executable by the server role alone. The member and firm come from the server's
--    session (request.jwt.claim.sub and spector.firm_id, set by the server in its own transaction), never
--    from the caller's row; the function checks the member may use the firm, matter, chat and check named.
-- 3. On the table a person reads only their own rows. An owner or admin reads the firm's through
--    private.firm_work_log: every row of the firm that passes the wall, with the chat and check ids blanked
--    wherever the reader could not open that chat or check themselves. Anyone else calling it is refused.

-- ───────────────────────────── 1. the wall, by current filing ─────────────────────────────
create or replace function private.work_run_wall_ok(ws uuid, ref text)
returns boolean language sql stable security definer set search_path = '' as $$
  select ref is null or not exists (
    select 1 from public.verification_runs r
    where r.run_ref = ref and r.workspace_id = ws and r.matter_id is not null and not private.can_read_matter(r.matter_id)
  );
$$;

create or replace function private.work_chat_wall_ok(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select c is null or not exists (
    select 1 from public.conversations x
    where x.id = c and x.matter_id is not null and not private.can_read_matter(x.matter_id)
  );
$$;

revoke all on function private.work_run_wall_ok(uuid, text) from public;
revoke all on function private.work_chat_wall_ok(uuid) from public;
grant execute on function private.work_run_wall_ok(uuid, text) to authenticated, service_role;
grant execute on function private.work_chat_wall_ok(uuid) to authenticated, service_role;

-- ───────────────────────────── 3. your own rows on the table ─────────────────────────────
drop policy ai_work_log_select on public.ai_work_log;
create policy ai_work_log_select on public.ai_work_log for select to authenticated
  using (
    member_id = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
    and (matter_id is null or (select private.can_read_matter(matter_id)))
    and private.work_run_wall_ok(workspace_id, run_ref)
    and private.work_chat_wall_ok(conversation_id)
  );

-- ───────────────────────────── 2. written by the server only ─────────────────────────────
drop policy ai_work_log_insert on public.ai_work_log;
revoke insert on public.ai_work_log from authenticated, anon;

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

revoke all on function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz) from public, anon, authenticated;
grant execute on function private.record_work(uuid, uuid, text, text, text, integer, integer, integer, numeric, integer, boolean, text, timestamptz) to service_role;

-- ───────────────────────────── 3. the firm's log, for an owner or admin ─────────────────────────────
create or replace function private.firm_work_log(ws uuid, p_matter uuid, p_since timestamptz, p_limit integer)
returns table (
  id bigint, at timestamptz, purpose text, workspace_id uuid, member_id uuid, matter_id uuid, run_ref text,
  conversation_id uuid, tier text, input_tokens integer, output_tokens integer, cache_read_tokens integer,
  cost_usd numeric, duration_ms integer, served_by_fallback boolean, outcome text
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
      w.tier, w.input_tokens, w.output_tokens, w.cache_read_tokens, w.cost_usd, w.duration_ms,
      w.served_by_fallback, w.outcome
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
