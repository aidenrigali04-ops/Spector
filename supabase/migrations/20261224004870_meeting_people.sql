-- M7 Meetings (Granola), slice 2 (docs/phases/m7-meetings.md): who was invited, who actually attended, and each
-- person's consent.
--
-- 1. A participant is a firm member (who must be able to open the meeting's client and matter) or a guest known by
--    name and email. Being invited and attending are kept apart: attendance starts unknown, and an invited person
--    counts as attended only once someone marks them so. How attendance is known (marked by the organizer, or said
--    by the person themself) and who marked it, when, are kept. A late joiner is a participant who wasn't invited.
-- 2. Only the organizer changes the list. A member participant may mark their own attendance.
-- 3. Consent is append-only: one row per decision, per participant, per purpose (transcription, AI use, sharing),
--    with the time the person decided, the notice version they were shown, and who recorded it. Withdrawing is a
--    new row, allowed only while consent stands. A participant's consent for a purpose is their latest row; with
--    none they have no consent, whatever they were invited to. An invitation is never consent.
-- 4. The organizer records consent; a member participant may record their own. Nothing here talks to a meeting
--    app: a record says what the person decided, never that recording stopped.

-- ───────────────────────────── 1. participants ─────────────────────────────
create table public.meeting_participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id),
  guest_name text check (guest_name is null or length(btrim(guest_name)) between 1 and 200),
  guest_email text check (guest_email is null or (length(guest_email) <= 320 and guest_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  invited boolean not null default true,
  attendance text not null default 'unknown' check (attendance in ('unknown', 'attended', 'absent')),
  attendance_source text check (attendance_source in ('organizer', 'self')),
  attendance_marked_by uuid references auth.users (id),
  attendance_marked_at timestamptz,
  added_by uuid not null default auth.uid() references auth.users (id),
  added_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (session_id, workspace_id) references public.meeting_sessions (id, workspace_id) on delete cascade,
  constraint meeting_participants_who check ((user_id is null) <> (guest_name is null)),
  constraint meeting_participants_guest_email check (guest_email is null or guest_name is not null),
  constraint meeting_participants_marked check (
    (attendance = 'unknown') = (attendance_source is null and attendance_marked_by is null and attendance_marked_at is null)
  )
);
create unique index meeting_participants_member_key on public.meeting_participants (session_id, user_id) where user_id is not null;
create unique index meeting_participants_guest_key on public.meeting_participants (session_id, lower(guest_email)) where guest_email is not null;
create index meeting_participants_session_idx on public.meeting_participants (session_id, workspace_id);
create index meeting_participants_workspace_idx on public.meeting_participants (workspace_id);
create index meeting_participants_user_idx on public.meeting_participants (user_id);
create index meeting_participants_added_by_idx on public.meeting_participants (added_by);
create index meeting_participants_marked_by_idx on public.meeting_participants (attendance_marked_by);

-- Whether the person asking runs a meeting they can read.
create or replace function private.runs_meeting(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meeting_sessions ms
    where ms.id = s and ms.organizer_id = (select auth.uid())
      and private.can_see_linked(ms.workspace_id, ms.client_id, ms.matter_id)
  );
$$;
revoke all on function private.runs_meeting(uuid) from public, anon;
grant execute on function private.runs_meeting(uuid) to authenticated, service_role;

-- Before each write: a member participant can open the meeting's client and matter; who a participant is never
-- changes; attendance is stamped with who marked it, when and how; and a member other than the organizer changes
-- only their own attendance.
create or replace function private.check_meeting_participant()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.meeting_sessions;
  me uuid := (select auth.uid());
begin
  select * into s from public.meeting_sessions where id = new.session_id and workspace_id = new.workspace_id;
  if tg_op = 'INSERT' then
    if new.user_id is not null and not private.linked_visible_to(new.user_id, s.workspace_id, s.client_id, s.matter_id) then
      raise exception 'Only a member who can open this meeting''s client and matter can be added.' using errcode = 'check_violation';
    end if;
    if new.attendance <> 'unknown' then
      raise exception 'Attendance is marked after someone is added.' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.session_id <> old.session_id or new.workspace_id <> old.workspace_id or new.user_id is distinct from old.user_id
     or new.added_by <> old.added_by or new.added_at <> old.added_at then
    raise exception 'Who a participant is can''t be changed.' using errcode = 'insufficient_privilege';
  end if;
  if me is not null and s.organizer_id <> me then
    -- A member who doesn't run the meeting marks only their own attendance.
    if old.user_id is distinct from me or new.invited <> old.invited or new.guest_name is distinct from old.guest_name
       or new.guest_email is distinct from old.guest_email then
      raise exception 'Only the person running the meeting changes who is in it.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.attendance is distinct from old.attendance then
    if new.attendance = 'unknown' then
      new.attendance_source := null;
      new.attendance_marked_by := null;
      new.attendance_marked_at := null;
    else
      new.attendance_source := case when me is not null and me = old.user_id and me <> s.organizer_id then 'self' else 'organizer' end;
      new.attendance_marked_by := me;
      new.attendance_marked_at := now();
    end if;
  elsif new.attendance_source is distinct from old.attendance_source or new.attendance_marked_by is distinct from old.attendance_marked_by
     or new.attendance_marked_at is distinct from old.attendance_marked_at then
    raise exception 'Who marked attendance, and when, can''t be changed.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_participant() from public, anon, authenticated;
create trigger meeting_participants_check before insert or update on public.meeting_participants
  for each row execute function private.check_meeting_participant();
create trigger meeting_participants_member before insert or update of user_id, workspace_id on public.meeting_participants
  for each row execute function private.require_firm_member('user_id', 'meeting_participants_user_id_fkey');

alter table public.meeting_participants enable row level security;
revoke all on public.meeting_participants from anon, authenticated;
grant select, insert, update, delete on public.meeting_participants to authenticated;
grant all on public.meeting_participants to service_role;

create policy meeting_participants_select on public.meeting_participants for select to authenticated
  using ((select private.can_read_meeting(session_id)));
create policy meeting_participants_insert on public.meeting_participants for insert to authenticated
  with check (added_by = (select auth.uid()) and (select private.runs_meeting(session_id)));
create policy meeting_participants_update on public.meeting_participants for update to authenticated
  using ((select private.runs_meeting(session_id)) or (user_id = (select auth.uid()) and (select private.can_read_meeting(session_id))))
  with check ((select private.runs_meeting(session_id)) or (user_id = (select auth.uid()) and (select private.can_read_meeting(session_id))));
-- Removing someone is for a person added by mistake: once any consent is recorded for them, they stay (below).
create policy meeting_participants_delete on public.meeting_participants for delete to authenticated
  using ((select private.runs_meeting(session_id)));

-- ───────────────────────────── 2. consent ─────────────────────────────
create table public.meeting_consents (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  purpose text not null check (purpose in ('transcription', 'ai_use', 'sharing')),
  decision text not null check (decision in ('granted', 'refused', 'withdrawn')),
  -- When the person decided, as they said it; it is never in the future.
  decided_at timestamptz not null default now(),
  notice_version text not null check (length(btrim(notice_version)) between 1 and 40),
  recorded_by uuid not null default auth.uid() references auth.users (id),
  recorded_at timestamptz not null default now(),
  -- No action, not cascade: a participant with a consent record can't be removed, so the record stays.
  foreign key (participant_id, workspace_id) references public.meeting_participants (id, workspace_id)
);
create index meeting_consents_participant_idx on public.meeting_consents (participant_id, workspace_id, purpose, decided_at);
create index meeting_consents_workspace_idx on public.meeting_consents (workspace_id);
create index meeting_consents_recorded_by_idx on public.meeting_consents (recorded_by);

-- Before a consent is recorded: who recorded it and when are the database's own; it isn't decided in the future;
-- and a withdrawal withdraws consent that stands.
create or replace function private.check_meeting_consent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  standing text;
begin
  new.recorded_by := coalesce((select auth.uid()), new.recorded_by);
  new.recorded_at := now();
  if new.decided_at > now() + interval '1 minute' then
    raise exception 'A decision can''t be recorded for the future.' using errcode = 'check_violation';
  end if;
  -- One at a time per participant, so two people recording at once read each other's decision.
  perform 1 from public.meeting_participants where id = new.participant_id for update;
  select c.decision into standing from public.meeting_consents c
  where c.participant_id = new.participant_id and c.purpose = new.purpose
  order by c.decided_at desc, c.recorded_at desc limit 1;
  if new.decision = 'withdrawn' and standing is distinct from 'granted' then
    raise exception 'Only consent that was given can be withdrawn.' using errcode = 'check_violation';
  end if;
  if standing is not null and new.decided_at < (
    select max(c.decided_at) from public.meeting_consents c where c.participant_id = new.participant_id and c.purpose = new.purpose
  ) then
    raise exception 'A decision is recorded after the last one for that purpose.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_consent() from public, anon, authenticated;
create trigger meeting_consents_check before insert on public.meeting_consents
  for each row execute function private.check_meeting_consent();

-- Never changed, even by the server; no one is granted delete (a firm's deletion still takes them, as run_events).
create trigger meeting_consents_append_only before update on public.meeting_consents
  for each row execute function private.forbid_update();

-- Whether the person asking may record consent for a participant: they run its meeting, or it's them.
create or replace function private.can_record_consent(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meeting_participants mp
    where mp.id = p
      and (private.runs_meeting(mp.session_id) or (mp.user_id = (select auth.uid()) and private.can_read_meeting(mp.session_id)))
  );
$$;
revoke all on function private.can_record_consent(uuid) from public, anon;
grant execute on function private.can_record_consent(uuid) to authenticated, service_role;

create or replace function private.can_read_participant(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.meeting_participants mp where mp.id = p and private.can_read_meeting(mp.session_id));
$$;
revoke all on function private.can_read_participant(uuid) from public, anon;
grant execute on function private.can_read_participant(uuid) to authenticated, service_role;

alter table public.meeting_consents enable row level security;
revoke all on public.meeting_consents from anon, authenticated;
grant select, insert on public.meeting_consents to authenticated;
grant all on public.meeting_consents to service_role;

create policy meeting_consents_select on public.meeting_consents for select to authenticated
  using ((select private.can_read_participant(participant_id)));
create policy meeting_consents_insert on public.meeting_consents for insert to authenticated
  with check (recorded_by = (select auth.uid()) and (select private.can_record_consent(participant_id)));
