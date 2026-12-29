-- Integrations: Keep up to date says when it stops, and what's new there (docs/phases/integrations.md, Slice 2).
--
-- Whoever turned it on stopped getting changes the day their connection went, and found out only by opening the tool's page.
-- They're told once now. And a company made in HubSpot since they last brought some in waits for them, as nothing comes in by
-- itself, so each check counts those too.
--
-- 1. integration_updates.waiting: how many of each kind are new there.
-- 2. The notice 'tool_stopped'.

-- Every table this changes, at once and before anything else, as 20261228001561 does: one after another, they'd deadlock
-- with people working.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.notifications, public.integration_updates in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. what's new there ─────────────────────────────
-- For each kind: {"companies": {"n": 4, "more": false}}. Numbers alone, as the last check found them.
alter table public.integration_updates
  add column waiting jsonb not null default '{}'::jsonb
    constraint integration_updates_waiting_check check (jsonb_typeof(waiting) = 'object' and length(waiting::text) <= 1000);
grant update (waiting) on public.integration_updates to authenticated;

-- ───────────────────────────── 2. a notice when it stops ─────────────────────────────
-- The kind joins the checks that list them, whatever other kinds those hold by now: they're read from the database, and were
-- last written by 20261228001568_agreement_retainers.sql. `detail` is the tool, and no record is named: it's about the
-- connection.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass and conname in ('notifications_kind_check', 'notifications_detail_kind', 'notifications_record_needed')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname, replace(c.def, 'ARRAY[', 'ARRAY[''tool_stopped''::text, '));
  end loop;
end $$;
alter table public.notifications add constraint notifications_tool_says check (
  case kind when 'tool_stopped' then object is null and actor_id is null and detail in ('hubspot') else true end is true);

-- Told once, as it stops, for as long as it's on: the hourly check finds the same thing again and says nothing. Once it's
-- going again, or they've turned it off, a notice they haven't read has nothing left to ask of them.
create or replace function private.tell_updates_stopped()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was boolean := old.is_on and old.stopped is not null;
  now_is boolean := tg_op = 'UPDATE' and new.is_on and new.stopped is not null;
begin
  if now_is and not was then
    insert into public.notifications (workspace_id, user_id, kind, detail) values (new.workspace_id, new.user_id, 'tool_stopped', new.tool);
  elsif was and not now_is then
    update public.notifications n set read_at = now()
    where n.workspace_id = old.workspace_id and n.user_id = old.user_id and n.kind = 'tool_stopped' and n.detail = old.tool and n.read_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.tell_updates_stopped() from public, anon, authenticated;
create trigger tell_updates_stopped after update of is_on, stopped or delete on public.integration_updates
  for each row execute function private.tell_updates_stopped();
