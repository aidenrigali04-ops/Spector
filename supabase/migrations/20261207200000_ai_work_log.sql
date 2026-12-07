-- The AI work log (platform roadmap, Phase B): one row per model call, written from the first call. Who asked
-- the AI to do what, on which matter, when, how it ended and what it cost. Never the prompt, the answer,
-- document text, a vendor name or a model id: `tier` is the spend ledger's own tier name.
--
-- Append-only like audit_events: no update or delete for any role, server included. Firm-scoped. Read rule:
-- a member reads their own rows, an owner or admin the firm's, and a row tied to a matter only someone who can
-- read that matter (can_read_matter), so a walled colleague, owner or admin included, reads none of it.
-- Inserted as the signed-in member, the same path checks are written.
--
-- The ids it names carry no foreign keys except the firm and the member, so a row outlives its matter, chat or
-- check. A row naming a chat or a check takes its matter from that chat or check (a trigger), so the wall
-- always follows the work, whatever the caller passed.

create table public.ai_work_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  member_id uuid not null references auth.users (id),
  matter_id uuid,
  conversation_id uuid,
  run_ref text check (run_ref is null or length(run_ref) <= 200),
  purpose text not null check (purpose in (
    'route', 'compose', 'summarize', 'propose_facts', 'support_audit', 'support_tiebreak', 'treatment_classify',
    'unspecified'
  )),
  tier text check (tier is null or tier in ('top', 'mid', 'small', 'auditor')),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cost_usd numeric(14, 8) not null default 0 check (cost_usd >= 0),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  served_by_fallback boolean not null default false,
  outcome text not null check (outcome in (
    'ok', 'refusal', 'truncated', 'unparseable', 'config', 'provider', 'spend_cap', 'stopped', 'error'
  )),
  at timestamptz not null,
  recorded_at timestamptz not null default now()
);

-- "This matter, newest first" and "this firm, by day".
create index ai_work_log_matter_idx on public.ai_work_log (matter_id, at desc) where matter_id is not null;
create index ai_work_log_workspace_idx on public.ai_work_log (workspace_id, at desc);
create index ai_work_log_member_idx on public.ai_work_log (member_id, at desc);

-- Append-only.
create trigger ai_work_log_no_update
  before update on public.ai_work_log
  for each row execute function private.forbid_update();
create trigger ai_work_log_no_delete
  before delete on public.ai_work_log
  for each row execute function private.forbid_update();
create trigger ai_work_log_no_truncate
  before truncate on public.ai_work_log
  for each statement execute function private.forbid_update();

-- The database stamps when a row was written, and a chat's or check's matter wins over the one passed.
create or replace function private.stamp_work_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  m uuid;
begin
  new.recorded_at := now();
  if new.conversation_id is not null then
    select c.matter_id into m from public.conversations c
      where c.id = new.conversation_id and c.workspace_id = new.workspace_id;
    if found then
      new.matter_id := m;
    end if;
  end if;
  if new.run_ref is not null then
    select r.matter_id into m from public.verification_runs r
      where r.run_ref = new.run_ref and r.workspace_id = new.workspace_id;
    if found and m is not null then
      new.matter_id := m;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_work_log() from public;

create trigger ai_work_log_stamp
  before insert on public.ai_work_log
  for each row execute function private.stamp_work_log();

alter table public.ai_work_log enable row level security;
revoke all on public.ai_work_log from anon;
revoke update, delete, truncate, references, trigger on public.ai_work_log from authenticated;

-- Written as yourself, in a firm you belong to, on a matter of that firm you can read, naming only a chat you
-- can read.
create policy ai_work_log_insert on public.ai_work_log for insert to authenticated
  with check (
    member_id = (select auth.uid())
    and (select private.is_workspace_member(workspace_id))
    and (matter_id is null or (
      (select private.can_read_matter(matter_id))
      and exists (select 1 from public.matters x where x.id = matter_id and x.workspace_id = ai_work_log.workspace_id)
    ))
    and (conversation_id is null or (select private.can_read_conversation(conversation_id)))
  );

create policy ai_work_log_select on public.ai_work_log for select to authenticated
  using (
    (select private.is_workspace_member(workspace_id))
    and (member_id = (select auth.uid()) or (select private.is_workspace_admin(workspace_id)))
    and (matter_id is null or (select private.can_read_matter(matter_id)))
  );
