-- M7 Meetings (Granola), slice 1 (docs/phases/m7-meetings.md): meeting sessions and the notes taken in them.
-- No recording, no transcripts and no AI: notes are typed by the lawyer.
--
-- 1. A session belongs to its firm and its organizer, and usually to a client or a matter (a matter's session
--    carries the matter's client), linked only by someone who can open them. A matter someone can't use fails
--    like a missing one (20261206400000). Colleagues read sessions they could open the matter of, as Calendar
--    does for events (20261224000500).
-- 2. A session is scheduled, completed or canceled. Being scheduled, or its time passing, never makes it
--    attended: a person marks it completed, and who and when are kept. A session can't be completed before it
--    starts.
-- 3. A note belongs to its session and its author. A private note is its author's alone: no colleague, owner or
--    admin reads it. A matter note is read by everyone who reads the session. Only its author writes it.
-- 4. Every saved version of a note is kept in meeting_note_revisions, written by trigger and never changed. Only
--    the author reads a note's history, since earlier versions may have been private.

-- ───────────────────────────── 1. sessions ─────────────────────────────
create table public.meeting_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 300),
  client_id uuid,
  matter_id uuid,
  -- The member who runs the meeting, a member when set. Removing a member keeps their sessions.
  organizer_id uuid not null default auth.uid() references auth.users (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null,
  state text not null default 'scheduled' check (state in ('scheduled', 'completed', 'canceled')),
  completed_at timestamptz,
  completed_by uuid references auth.users (id),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id),
  constraint meeting_sessions_when check (ends_at > starts_at),
  constraint meeting_sessions_completed check ((state = 'completed') = (completed_at is not null and completed_by is not null))
);
create index meeting_sessions_starts_idx on public.meeting_sessions (workspace_id, starts_at);
create index meeting_sessions_organizer_idx on public.meeting_sessions (organizer_id);
create index meeting_sessions_matter_idx on public.meeting_sessions (matter_id, workspace_id);
create index meeting_sessions_client_idx on public.meeting_sessions (client_id, workspace_id);
create index meeting_sessions_created_by_idx on public.meeting_sessions (created_by);
create index meeting_sessions_completed_by_idx on public.meeting_sessions (completed_by);

-- Before each write: a known time zone, a matter the person can use (failing like a missing one), the matter's
-- client filled in or matched, completion stamped by the person who marks it, and who and when kept.
create or replace function private.check_meeting_session()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  matter_client uuid;
begin
  perform now() at time zone new.time_zone;
  if new.matter_id is not null and (tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id) then
    perform private.refuse_unreadable_matter(new.matter_id);
  end if;
  if new.matter_id is not null then
    select m.client_id into matter_client from public.matters m where m.id = new.matter_id and m.workspace_id = new.workspace_id;
    if found then
      if new.client_id is null then
        new.client_id := matter_client;
      elsif new.client_id <> matter_client then
        raise exception 'A meeting on a matter is for that matter''s client.' using errcode = 'check_violation';
      end if;
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id or new.created_by <> old.created_by or new.organizer_id <> old.organizer_id or new.created_at <> old.created_at then
      raise exception 'Who created or runs a meeting, and its firm, can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    if new.state is distinct from old.state then
      if new.state = 'completed' then
        if new.starts_at > now() then
          raise exception 'A meeting can''t be completed before it starts.' using errcode = 'check_violation';
        end if;
        new.completed_at := now();
        new.completed_by := (select auth.uid());
      else
        new.completed_at := null;
        new.completed_by := null;
      end if;
    elsif new.completed_at is distinct from old.completed_at or new.completed_by is distinct from old.completed_by then
      raise exception 'Who completed a meeting, and when, can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    new.updated_at := now();
  elsif new.state <> 'scheduled' then
    raise exception 'A meeting is created scheduled.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_session() from public, anon, authenticated;
create trigger meeting_sessions_check before insert or update on public.meeting_sessions
  for each row execute function private.check_meeting_session();
create trigger meeting_sessions_organizer_member before insert or update of organizer_id, workspace_id on public.meeting_sessions
  for each row execute function private.require_firm_member('organizer_id', 'meeting_sessions_organizer_id_fkey');

alter table public.meeting_sessions enable row level security;
revoke all on public.meeting_sessions from anon, authenticated;
-- No delete: a meeting that won't happen is canceled, and its notes stay.
grant select, insert, update on public.meeting_sessions to authenticated;
grant all on public.meeting_sessions to service_role;

create policy meeting_sessions_select on public.meeting_sessions for select to authenticated
  using ((select private.can_see_linked(workspace_id, client_id, matter_id)));
create policy meeting_sessions_insert on public.meeting_sessions for insert to authenticated
  with check (
    organizer_id = (select auth.uid()) and created_by = (select auth.uid())
    and (select private.can_see_linked(workspace_id, client_id, matter_id))
  );
create policy meeting_sessions_update on public.meeting_sessions for update to authenticated
  using (organizer_id = (select auth.uid()) and (select private.can_see_linked(workspace_id, client_id, matter_id)))
  with check (organizer_id = (select auth.uid()) and (select private.can_see_linked(workspace_id, client_id, matter_id)));

-- Whether the person asking reads a session (its firm, client and matter), by id: what a note's policies ask.
create or replace function private.can_read_meeting(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meeting_sessions ms
    where ms.id = s and private.can_see_linked(ms.workspace_id, ms.client_id, ms.matter_id)
  );
$$;
revoke all on function private.can_read_meeting(uuid) from public, anon;
grant execute on function private.can_read_meeting(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. notes ─────────────────────────────
create table public.meeting_notes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users (id),
  body text not null default '' check (length(body) <= 100000),
  visibility text not null default 'private' check (visibility in ('private', 'matter')),
  -- How many times it has been saved: 1 when written, one more each save. Its versions are in the history.
  revision integer not null default 1 check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (session_id, workspace_id) references public.meeting_sessions (id, workspace_id) on delete cascade
);
create index meeting_notes_session_idx on public.meeting_notes (session_id, created_at);
create index meeting_notes_session_ws_idx on public.meeting_notes (session_id, workspace_id);
create index meeting_notes_author_idx on public.meeting_notes (author_id);
create index meeting_notes_workspace_idx on public.meeting_notes (workspace_id);

-- Before each write: the author, session and firm never change; each save counts one revision.
create or replace function private.check_meeting_note()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.session_id <> old.session_id or new.workspace_id <> old.workspace_id or new.author_id <> old.author_id or new.created_at <> old.created_at then
      raise exception 'A note''s meeting and author can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    if new.body is not distinct from old.body and new.visibility is not distinct from old.visibility then
      return null;
    end if;
    new.revision := old.revision + 1;
    new.updated_at := now();
  else
    new.revision := 1;
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_note() from public, anon, authenticated;
create trigger meeting_notes_check before insert or update on public.meeting_notes
  for each row execute function private.check_meeting_note();

alter table public.meeting_notes enable row level security;
revoke all on public.meeting_notes from anon, authenticated;
-- No delete: a note is emptied, and its history stays.
grant select, insert, update on public.meeting_notes to authenticated;
grant all on public.meeting_notes to service_role;

create policy meeting_notes_select on public.meeting_notes for select to authenticated
  using (
    (author_id = (select auth.uid()) or visibility = 'matter')
    and (select private.can_read_meeting(session_id))
  );
create policy meeting_notes_insert on public.meeting_notes for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.can_read_meeting(session_id)));
create policy meeting_notes_update on public.meeting_notes for update to authenticated
  using (author_id = (select auth.uid()) and (select private.can_read_meeting(session_id)))
  with check (author_id = (select auth.uid()) and (select private.can_read_meeting(session_id)));

-- ───────────────────────────── 3. note history ─────────────────────────────
create table public.meeting_note_revisions (
  note_id uuid not null references public.meeting_notes (id) on delete cascade,
  revision integer not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  author_id uuid not null references auth.users (id),
  body text not null,
  visibility text not null check (visibility in ('private', 'matter')),
  saved_at timestamptz not null default now(),
  primary key (note_id, revision)
);
create index meeting_note_revisions_author_idx on public.meeting_note_revisions (author_id);
create index meeting_note_revisions_workspace_idx on public.meeting_note_revisions (workspace_id);

create or replace function private.keep_meeting_note_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.meeting_note_revisions (note_id, revision, workspace_id, author_id, body, visibility, saved_at)
  values (new.id, new.revision, new.workspace_id, new.author_id, new.body, new.visibility, new.updated_at);
  return null;
end;
$$;
revoke all on function private.keep_meeting_note_revision() from public, anon, authenticated;
create trigger meeting_notes_keep after insert or update on public.meeting_notes
  for each row execute function private.keep_meeting_note_revision();

alter table public.meeting_note_revisions enable row level security;
revoke all on public.meeting_note_revisions from anon, authenticated;
-- Written only by the trigger; never changed.
grant select on public.meeting_note_revisions to authenticated;
grant all on public.meeting_note_revisions to service_role;

create policy meeting_note_revisions_select on public.meeting_note_revisions for select to authenticated
  using (author_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id)));
