-- Integrations: Keep up to date (docs/phases/integrations.md, Slice 2).
--
-- A client brought in from HubSpot stayed as it was that day. With the switch on, what changes in HubSpot since changes here
-- too, unless somebody has changed or cleared it in Spector: a value is taken only where Spector still has the one HubSpot
-- gave before. The app decides that and saves it through import_records, so it's in Import history and Undo takes it back.
--
-- 1. integration_links.seen: what HubSpot last gave for that client or person.
-- 2. integration_updates: what a member brought in from an account, whether it's kept up to date, and how that's going.
--    Theirs alone: it runs as them, with their own connection, while they're using Spector.
-- 3. integration_updates_look_from: an import's records were read a while before they're saved, so whoever keeps the account up
--    to date looks again from then.
-- 4. start_integration_updates: one person keeps an account up to date in a firm, and a colleague takes over when theirs
--    isn't working.

-- ───────────────────────────── 1. what the tool last gave ─────────────────────────────
-- Only the properties that were brought in, by their names here ({"phone": "…", "properties.tier": "…"}). It's read by
-- whoever can read the client or person (integration_links_select), and goes with them when they're deleted for good (the
-- links' foreign keys). Undo leaves it alone, so the next check doesn't put back what Undo took away.
alter table public.integration_links
  add column seen jsonb not null default '{}'::jsonb
    constraint integration_links_seen_check check (jsonb_typeof(seen) = 'object' and length(seen::text) <= 200000);

-- Nothing else on a link changes. The view-only guard (a_view_only) already covers an update.
grant update (seen) on public.integration_links to authenticated;
create policy integration_links_update on public.integration_links for update to authenticated
  using (
    (select private.can_create_in_firm(workspace_id))
    and case when client_id is not null then private.can_read_client(client_id) else private.can_read_person(person_id) end
  )
  with check (
    (select private.can_create_in_firm(workspace_id))
    and case when client_id is not null then private.can_read_client(client_id) else private.can_read_person(person_id) end
  );

-- ───────────────────────────── 2. the switch ─────────────────────────────
create table public.integration_updates (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  tool text not null check (tool in ('hubspot')),
  account text not null check (account ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- For each kind they brought in: what it became, the tool's properties with where each goes, and the stages. No values.
  chosen jsonb not null check (jsonb_typeof(chosen) = 'object' and length(chosen::text) <= 200000),
  -- For each kind, the time in the tool up to which its changes have been looked at.
  since jsonb not null default '{}'::jsonb check (jsonb_typeof(since) = 'object' and length(since::text) <= 1000),
  is_on boolean not null default false,
  on_at timestamptz,
  -- The last time it started, which is how one tab of several gets to look; and the last time it finished.
  tried_at timestamptz,
  checked_at timestamptz,
  -- How many clients and people that check changed.
  changed integer not null default 0 check (changed >= 0),
  -- Why it isn't running. While it's on: the connection has gone, and it tries again. Turned off by Spector: they may no
  -- longer import, or a colleague took over.
  stopped text check (case when is_on then stopped in ('not_connected', 'expired', 'other_account') else stopped in ('not_allowed', 'colleague') end),
  primary key (workspace_id, user_id, tool, account),
  -- It goes when they leave the firm.
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
-- Two people with different choices would undo each other's changes, so one keeps an account up to date in a firm.
create unique index integration_updates_one on public.integration_updates (workspace_id, tool, account) where is_on;

alter table public.integration_updates enable row level security;
revoke all on public.integration_updates from public, anon, authenticated;
grant select, insert, delete on public.integration_updates to authenticated;
grant update (chosen, since, is_on, tried_at, checked_at, changed, stopped) on public.integration_updates to authenticated;
grant all on public.integration_updates to service_role;

create policy integration_updates_select on public.integration_updates for select to authenticated
  using (user_id = (select auth.uid()));
-- Off, until start_integration_updates turns it on.
create policy integration_updates_insert on public.integration_updates for insert to authenticated
  with check (user_id = (select auth.uid()) and not is_on and (select private.can_create_in_firm(workspace_id)));
-- Somebody who may no longer import can only turn theirs off.
create policy integration_updates_update on public.integration_updates for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (not is_on or (select private.can_create_in_firm(workspace_id))));
create policy integration_updates_delete on public.integration_updates for delete to authenticated
  using (user_id = (select auth.uid()));

-- ───────────────────────────── 3. looking again ─────────────────────────────
-- What changed there between an import's reading and its saving may have been looked at already, before the import wrote an
-- older value over it or brought in the record. Never moves anyone's on, and tells the caller nothing.
create or replace function public.integration_updates_look_from(target_workspace uuid, which_tool text, which_account text, kind text, moment timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_create_in_firm(target_workspace) then
    raise exception 'You can''t import into this firm' using errcode = '42501';
  end if;
  update public.integration_updates u set since = u.since || jsonb_build_object(kind, moment)
  where u.workspace_id = target_workspace and u.tool = which_tool and u.account = which_account and (u.since ->> kind)::timestamptz > moment;
end;
$$;
revoke all on function public.integration_updates_look_from(uuid, text, text, text, timestamptz) from public, anon;
grant execute on function public.integration_updates_look_from(uuid, text, text, text, timestamptz) to authenticated;

-- ───────────────────────────── 4. turning it on, or taking over ─────────────────────────────
-- Turns the caller's own on. If a colleague's is on, it's their id that comes back, and nothing changes; unless theirs isn't
-- working: the connection has gone, they may no longer import, or it hasn't finished a check for a week (it runs while they
-- use Spector). Then theirs is turned off, and says why.
create or replace function public.start_integration_updates(target_workspace uuid, which_tool text, which_account text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  holder public.integration_updates;
begin
  if me is null or not private.can_create_in_firm(target_workspace) then
    raise exception 'You can''t import into this firm' using errcode = '42501';
  end if;
  -- One at a time, so two colleagues turning it on together aren't both told yes.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'integration_updates/' || target_workspace::text || '/' || which_tool || '/' || which_account, 0));
  if not exists (select 1 from public.integration_updates u
                 where u.workspace_id = target_workspace and u.user_id = me and u.tool = which_tool and u.account = which_account) then
    raise exception 'Nothing has been brought in from this account' using errcode = 'P0002';
  end if;

  select u.* into holder from public.integration_updates u
  where u.workspace_id = target_workspace and u.tool = which_tool and u.account = which_account and u.is_on and u.user_id <> me
  for update;
  if found then
    if holder.stopped is null
      and greatest(holder.on_at, holder.checked_at) > now() - interval '7 days'
      and exists (select 1 from public.workspace_members m
                  where m.workspace_id = target_workspace and m.user_id = holder.user_id and m.role in ('owner', 'admin', 'attorney'))
    then
      return holder.user_id;
    end if;
    update public.integration_updates u set is_on = false, stopped = 'colleague'
    where u.workspace_id = target_workspace and u.user_id = holder.user_id and u.tool = which_tool and u.account = which_account;
  end if;

  update public.integration_updates u
  set is_on = true, stopped = null, on_at = case when u.is_on then u.on_at else now() end
  where u.workspace_id = target_workspace and u.user_id = me and u.tool = which_tool and u.account = which_account;
  return null;
end;
$$;
revoke all on function public.start_integration_updates(uuid, text, text) from public, anon;
grant execute on function public.start_integration_updates(uuid, text, text) to authenticated;
