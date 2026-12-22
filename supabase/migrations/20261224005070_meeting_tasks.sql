-- M7 Meetings, slice 4 (docs/phases/m7-meetings.md): action items. A line of a meeting's notes becomes a real task,
-- with an owner and a due date, on the owner's calendar like any task.
--
-- 1. A task made from a meeting keeps the meeting, the note it came from and the words chosen, and whose it is to do:
--    the firm's (a staff duty) or the client's (a promise the firm follows up). It's on the meeting's client and matter.
-- 2. The same words of the same meeting are one task: making it twice gives the one already there (until it's
--    deleted). An existing task can be linked to a line instead, once.
-- 3. Only someone who can open the meeting, and read the note, links a task to it; the link never changes after.

alter table public.tasks
  add column meeting_id uuid,
  add column meeting_note_id uuid references public.meeting_notes (id) on delete set null,
  add column from_text text check (from_text is null or length(from_text) between 1 and 1000),
  -- The words, folded (case and spacing), as a fingerprint: what makes two tries the same task.
  add column source_key text,
  add column commitment text not null default 'firm' check (commitment in ('firm', 'client')),
  add constraint tasks_meeting_fkey foreign key (meeting_id, workspace_id) references public.meeting_sessions (id, workspace_id),
  add constraint tasks_meeting_source check ((meeting_id is null) = (source_key is null) and (meeting_id is null) = (from_text is null));
create unique index tasks_meeting_line_key on public.tasks (meeting_id, source_key) where meeting_id is not null and deleted_at is null;
create index tasks_meeting_idx on public.tasks (meeting_id, workspace_id) where meeting_id is not null;
create index tasks_meeting_note_idx on public.tasks (meeting_note_id) where meeting_note_id is not null;

-- The fingerprint of a line: lower case, spaces folded, trimmed.
create or replace function private.meeting_line_key(t text)
returns text language sql immutable set search_path = '' as $$
  select md5(lower(btrim(regexp_replace(t, '\s+', ' ', 'g'))));
$$;
grant execute on function private.meeting_line_key(text) to authenticated, service_role;

-- Before a task is made or changed: a meeting link is made only by someone who can open the meeting, to a note of it
-- they can read, on the meeting's own client and matter; its fingerprint is the database's; and it never changes.
create or replace function private.check_task_meeting()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.meeting_sessions;
begin
  if tg_op = 'UPDATE' and old.meeting_id is not null then
    if new.meeting_id is distinct from old.meeting_id or new.meeting_note_id is distinct from old.meeting_note_id and new.meeting_note_id is not null
       or new.from_text is distinct from old.from_text or new.source_key is distinct from old.source_key then
      raise exception 'A task''s meeting can''t be changed.' using errcode = 'insufficient_privilege';
    end if;
    -- It keeps the meeting's words, so it goes only where the meeting is (after the meeting moves, it may follow).
    if new.matter_id is distinct from old.matter_id or new.client_id is distinct from old.client_id then
      select * into s from public.meeting_sessions where id = new.meeting_id;
      if new.matter_id is distinct from s.matter_id or (s.matter_id is null and new.client_id is distinct from s.client_id) then
        raise exception 'A task from a meeting is on the meeting''s client and matter.' using errcode = 'check_violation';
      end if;
    end if;
    return new;
  end if;
  if new.meeting_id is null then
    if new.meeting_note_id is not null then
      raise exception 'A note is linked with its meeting.' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  select * into s from public.meeting_sessions where id = new.meeting_id and workspace_id = new.workspace_id;
  if not found or ((select auth.uid()) is not null and not private.can_read_meeting(new.meeting_id)) then
    raise exception 'That meeting can''t be found.' using errcode = 'foreign_key_violation';
  end if;
  if new.meeting_note_id is not null and not exists (
    select 1 from public.meeting_notes n
    where n.id = new.meeting_note_id and n.session_id = new.meeting_id
      and ((select auth.uid()) is null or n.author_id = (select auth.uid()) or n.visibility = 'matter')
  ) then
    raise exception 'That note can''t be found.' using errcode = 'foreign_key_violation';
  end if;
  if new.matter_id is distinct from s.matter_id or (s.matter_id is null and new.client_id is distinct from s.client_id) then
    raise exception 'A task from a meeting is on the meeting''s client and matter.' using errcode = 'check_violation';
  end if;
  new.source_key := private.meeting_line_key(new.from_text);
  return new;
end;
$$;
revoke all on function private.check_task_meeting() from public, anon, authenticated;
create trigger tasks_meeting_check before insert or update of meeting_id, meeting_note_id, from_text, source_key, client_id, matter_id
  on public.tasks for each row execute function private.check_task_meeting();
