-- M7 Meetings redesign, R2: the notepad. Notes are written in the Docs editor, so a note keeps the editor's
-- document (doc) beside its plain text (body, which search, tasks and the matter's timeline still read). A meeting
-- remembers the template its notes follow, and each person in it has a role: the firm, the client, opposing
-- counsel, or someone else.

-- 1. A note's document. Unset for a note written before the notepad: its body is its text.
alter table public.meeting_notes
  add column doc jsonb check (doc is null or (jsonb_typeof(doc) = 'object' and pg_column_size(doc) <= 1000000));

comment on column public.meeting_notes.doc is
  'The note as the editor holds it (a Tiptap document); body is its plain text. Null for notes written before R2.';

-- Before each write, as before: the author, meeting and firm never change, and each save counts one revision. A
-- change to the document alone (bold, a heading) is a save too, so it's kept and counted.
create or replace function private.check_meeting_note()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.session_id <> old.session_id or new.workspace_id <> old.workspace_id or new.author_id <> old.author_id or new.created_at <> old.created_at then
      raise exception 'A note''s meeting and author can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    if new.body is not distinct from old.body and new.visibility is not distinct from old.visibility and new.doc is not distinct from old.doc then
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

-- 2. The template a meeting's notes follow. Its organizer picks it, under the session's policies.
alter table public.meeting_sessions
  add column template text check (
    template is null or template in ('client_intake', 'settlement_call', 'deposition_prep', 'witness_interview', 'engagement_call')
  );

comment on column public.meeting_sessions.template is
  'The note template its organizer picked: client_intake, settlement_call, deposition_prep, witness_interview or engagement_call.';

-- 3. Each person's role in the meeting. Unset means nobody said (a member then reads as the firm).
alter table public.meeting_participants
  add column role text check (role is null or role in ('firm', 'client', 'opposing_counsel', 'other'));

comment on column public.meeting_participants.role is
  'Who they are in the meeting: firm, client, opposing_counsel or other; null when nobody said.';

-- Only the person running the meeting says who someone is. A member who doesn't run it may still mark their own
-- attendance (slice 2's rule), but not their role.
create or replace function private.check_meeting_participant_role()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if new.role is distinct from old.role and me is not null
     and not exists (select 1 from public.meeting_sessions s where s.id = new.session_id and s.organizer_id = me) then
    raise exception 'Only the person running the meeting says who someone is.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
revoke all on function private.check_meeting_participant_role() from public, anon, authenticated;
create trigger meeting_participants_role before update of role on public.meeting_participants
  for each row execute function private.check_meeting_participant_role();
