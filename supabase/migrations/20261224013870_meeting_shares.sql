-- M7 Meetings, redesign R4 (docs/phases/m7-meetings.md): the client portal's meeting view. No AI.
--
-- 1. Someone at the firm shows a client one of its meetings (meeting_shares), under a name written for the client. The
--    portal then has that name, the time as it is now, who runs it and, when they said so, how to join or where it is.
--    Nothing else of the meeting: not its own title, its notes, its people or its tasks.
-- 2. A recap is an update to the client through the portal (client_updates, 20261224005510), tied to the meeting it's of
--    (meeting_recaps). So who may send one, an attorney's review of one that's held, who it shows to, when it was read and
--    the timeline are what they are for any update.
-- 3. What shows is decided as for everything in the portal: private.portal_shows, on the meeting's own client and matter.
--    A meeting that's filed somewhere else stops being shown. One whose client is merged stays with the kept client.

-- Every busy table this touches, at once: waiting for one while holding another would block people using the app.
do $$
begin
  for attempt in 1..1500 loop
    begin
      lock table public.meeting_sessions, public.client_updates, public.workspaces in share row exclusive mode nowait;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.02);
    end;
  end loop;
  raise exception 'Meetings is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── the tables ─────────────────────────────
create table public.meeting_shares (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  meeting_id uuid not null,
  -- What the client sees it called. The meeting's own title is the firm's.
  title text not null check (title = btrim(title) and length(title) between 1 and 200),
  -- The video link, or the place, shows with it.
  with_place boolean not null default true,
  shared_by uuid not null default auth.uid() references auth.users (id),
  shared_at timestamptz not null default now(),
  -- Taken out of the portal, by someone or by the meeting being filed somewhere else (nobody).
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  check (ended_by is null or ended_at is not null),
  foreign key (meeting_id, workspace_id) references public.meeting_sessions (id, workspace_id) on delete cascade
);
create unique index meeting_shares_live_idx on public.meeting_shares (meeting_id) where ended_at is null;
create index meeting_shares_meeting_idx on public.meeting_shares (meeting_id, workspace_id);
create index meeting_shares_workspace_idx on public.meeting_shares (workspace_id) where ended_at is null;
create index meeting_shares_shared_by_idx on public.meeting_shares (shared_by);
create index meeting_shares_ended_by_idx on public.meeting_shares (ended_by) where ended_by is not null;

create table public.meeting_recaps (
  update_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  meeting_id uuid not null,
  foreign key (update_id, workspace_id) references public.client_updates (id, workspace_id) on delete cascade,
  foreign key (meeting_id, workspace_id) references public.meeting_sessions (id, workspace_id) on delete cascade
);
create index meeting_recaps_update_idx on public.meeting_recaps (update_id, workspace_id);
create index meeting_recaps_meeting_idx on public.meeting_recaps (meeting_id, workspace_id);
create index meeting_recaps_workspace_idx on public.meeting_recaps (workspace_id);

-- ───────────────────────────── what may be shared ─────────────────────────────
-- A meeting that's filed, for whoever can open it (the policies below). Who shared it and when stay; the name and the
-- place may change; and one that ended stays ended. The meeting stays filed where it is until the share is in, so
-- whoever shared it can check that's the client they meant.
create or replace function private.check_meeting_share()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.meeting_sessions s where s.id = new.meeting_id and s.client_id is not null for share;
    if not found then
      raise exception 'File the meeting under a client or a matter first.' using errcode = '23514', hint = 'meeting_share_unfiled';
    end if;
    new.shared_at := now();
    new.ended_at := null;
    new.ended_by := null;
    return new;
  end if;
  if old.ended_at is not null then
    raise exception 'This isn''t in the portal any more.' using errcode = '23514', hint = 'meeting_share_ended';
  end if;
  if new.id <> old.id or new.workspace_id <> old.workspace_id or new.meeting_id <> old.meeting_id
     or new.shared_by <> old.shared_by or new.shared_at <> old.shared_at then
    raise exception 'Which meeting was shared, by whom and when can''t be changed.' using errcode = 'insufficient_privilege';
  end if;
  if new.ended_at is not null then
    new.ended_at := now();
    -- Nobody, when the meeting was filed somewhere else.
    new.ended_by := case when nullif(current_setting('spector.meeting_moved', true), '') = new.meeting_id::text then null else (select auth.uid()) end;
  else
    new.ended_by := null;
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_share() from public, anon, authenticated;
create trigger meeting_shares_check before insert or update on public.meeting_shares
  for each row execute function private.check_meeting_share();

-- A recap is a portal update of the same client and matter as the meeting, written by whoever ties it, and the meeting
-- is in the portal.
create or replace function private.check_meeting_recap()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.client_updates u
    join public.meeting_sessions s on s.id = new.meeting_id and s.workspace_id = u.workspace_id
    where u.id = new.update_id and u.channel = 'portal' and u.deleted_at is null and u.client_id = s.client_id and u.matter_id is not distinct from s.matter_id
      and ((select auth.uid()) is null or u.created_by = (select auth.uid()))
  ) or not exists (select 1 from public.meeting_shares h where h.meeting_id = new.meeting_id and h.ended_at is null) then
    raise exception 'A recap goes to the client the meeting is shared with, through the portal.' using errcode = '23514', hint = 'meeting_recap_elsewhere';
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_recap() from public, anon, authenticated;
create trigger meeting_recaps_check before insert on public.meeting_recaps
  for each row execute function private.check_meeting_recap();

-- Filed under another client or matter: what the last one saw ends. As a client is merged, it stays.
create or replace function private.end_meeting_share()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.matter_id is not distinct from old.matter_id and old.client_id is not null and new.client_id is not null
     and private.merging('client', old.client_id, new.client_id) then
    return null;
  end if;
  perform set_config('spector.meeting_moved', new.id::text, true);
  update public.meeting_shares set ended_at = now() where meeting_id = new.id and ended_at is null;
  if found then
    -- Behind the wall of the matter it was on, not of the one it's on now.
    perform private.audit(new.workspace_id, 'meeting.unshared', 'Took a meeting out of the client portal, as it was filed somewhere else',
      'meeting', new.id::text, p_matter => old.matter_id, p_client => old.client_id);
  end if;
  perform set_config('spector.meeting_moved', '', true);
  return null;
end;
$$;
revoke all on function private.end_meeting_share() from public, anon, authenticated;
create trigger meeting_sessions_end_share after update of client_id, matter_id on public.meeting_sessions
  for each row when (new.client_id is distinct from old.client_id or new.matter_id is distinct from old.matter_id)
  execute function private.end_meeting_share();

-- ───────────────────────────── who at the firm ─────────────────────────────
alter table public.meeting_shares enable row level security;
alter table public.meeting_recaps enable row level security;
revoke all on public.meeting_shares, public.meeting_recaps from anon, authenticated;
grant select, insert, update on public.meeting_shares to authenticated;
grant select, insert on public.meeting_recaps to authenticated;
grant all on public.meeting_shares, public.meeting_recaps to service_role;

create policy meeting_shares_select on public.meeting_shares for select to authenticated
  using ((select private.can_read_meeting(meeting_id)));
create policy meeting_shares_insert on public.meeting_shares for insert to authenticated
  with check (shared_by = (select auth.uid()) and private.is_workspace_member(workspace_id) and (select private.can_read_meeting(meeting_id)));
create policy meeting_shares_update on public.meeting_shares for update to authenticated
  using ((select private.can_read_meeting(meeting_id))) with check ((select private.can_read_meeting(meeting_id)));
create policy meeting_recaps_select on public.meeting_recaps for select to authenticated
  using ((select private.can_read_meeting(meeting_id)));
create policy meeting_recaps_insert on public.meeting_recaps for insert to authenticated
  with check (private.is_workspace_member(workspace_id) and (select private.can_read_meeting(meeting_id)));

-- ───────────────────────────── what the client sees ─────────────────────────────
-- The meetings in the portal for whoever is signed in, the latest first; null when nobody is. A recap is one of the
-- updates the portal already shows them, and what they were asked for is theirs on the meeting's matter.
create or replace function public.portal_meetings(p_address text, p_session text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  acc public.portal_accounts;
begin
  perform private.agreement_server_only();
  acc := private.portal_session(p_address, p_session);
  if acc.id is null then
    return null;
  end if;
  return (
    with shown as materialized (
      select h.id, h.title, h.with_place, s.id as meeting_id, s.client_id, s.matter_id, s.starts_at, s.ends_at, s.state, s.medium, s.organizer_id, s.event_id
      from public.portal_access a
      join public.meeting_sessions s on s.client_id = a.client_id and s.workspace_id = a.workspace_id
      join public.meeting_shares h on h.meeting_id = s.id and h.ended_at is null
      where a.account_id = acc.id and private.portal_shows(acc.id, s.client_id, s.matter_id)
    ),
    told as materialized (select u.id, u.body, u.sent_at, u.status, u.created_by from private.portal_updates(acc) u),
    asked as materialized (select r.id, r.matter_id from private.portal_requests_of(acc) r where r.state = 'theirs')
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'title', x.title, 'client_id', x.client_id,
      'matter', (select jsonb_build_object('id', m.id, 'name', m.name) from public.matters m where m.id = x.matter_id),
      'starts_at', x.starts_at, 'ends_at', x.ends_at, 'state', x.state, 'medium', x.medium,
      'with', (select coalesce(nullif(p.display_name, ''), 'Your legal team') from public.profiles p where p.id = x.organizer_id),
      'video_url', case when x.with_place then e.video_url end,
      'location', case when x.with_place then e.location end,
      'recaps', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'body', t.body, 'sent_at', t.sent_at, 'seen', t.status = 'delivered',
                   'by', (select nullif(p.display_name, '') from public.profiles p where p.id = t.created_by)) order by t.sent_at desc, t.id), '[]')
                 from public.meeting_recaps c join told t on t.id = c.update_id where c.meeting_id = x.meeting_id),
      'requests', (select coalesce(jsonb_agg(k.id), '[]') from asked k where k.matter_id = x.matter_id)
    ) order by x.starts_at desc, x.id), '[]')
    from shown x left join public.events e on e.id = x.event_id and e.deleted_at is null
  );
end;
$$;
revoke all on function public.portal_meetings(text, text) from public, anon;
grant execute on function public.portal_meetings(text, text) to authenticated, service_role;

-- ───────────────────────────── the firm's audit log ─────────────────────────────
-- That a client was shown a meeting, or isn't any more: behind the matter's wall, and never what it says.
create or replace function private.audit_meeting_share()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.meeting_sessions;
begin
  if nullif(current_setting('spector.meeting_moved', true), '') = new.meeting_id::text then
    return null;
  end if;
  select * into s from public.meeting_sessions x where x.id = new.meeting_id;
  perform private.audit(new.workspace_id, case when new.ended_at is null then 'meeting.shared' else 'meeting.unshared' end,
    case when new.ended_at is null then 'Showed a client a meeting in the portal' else 'Took a meeting out of the client portal' end,
    'meeting', new.meeting_id::text, jsonb_build_object('share', new.id), p_matter => s.matter_id, p_client => s.client_id);
  return null;
end;
$$;
revoke all on function private.audit_meeting_share() from public, anon, authenticated;
create trigger meeting_shares_audit_shared after insert on public.meeting_shares
  for each row execute function private.audit_meeting_share();
create trigger meeting_shares_audit_ended after update of ended_at on public.meeting_shares
  for each row when (old.ended_at is null and new.ended_at is not null) execute function private.audit_meeting_share();
