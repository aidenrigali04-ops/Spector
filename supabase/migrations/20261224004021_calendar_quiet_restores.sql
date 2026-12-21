-- M2 Calendar, slice 5c: Undo of an answer to all events tells the organizer once. Undo puts back the guest's answer
-- to the series (which tells the organizer, as any answer does), then their answers to single occurrences; those are
-- put back with `spector.quiet_answers` set for the transaction, so they don't each tell the organizer again. Only
-- the server sets it: PostgREST can't set a custom setting, and the app sets it only while putting answers back.
-- The two functions are as 20261224002600 left them, with that one check added.

create or replace function private.notify_occurrence_answer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.response is not distinct from old.response then
    return null;
  end if;
  if coalesce(current_setting('spector.quiet_answers', true), '') = 'on' then
    return null;
  end if;
  perform private.notify_event(
    new.workspace_id, (select e.organizer_id from public.events e where e.id = new.event_id), 'rsvp', new.event_id, new.response,
    (select auth.uid()), new.occurrence
  );
  return null;
end;
$$;
revoke all on function private.notify_occurrence_answer() from public, anon, authenticated;

create or replace function private.notify_event_guest()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if exists (
      select 1 from public.events x join public.event_guests sg on sg.event_id = x.series_id and sg.user_id = new.user_id
      where x.id = new.event_id
    ) then
      return null;
    end if;
    perform private.notify_event(new.workspace_id, new.user_id, 'invite', new.event_id, null, (select auth.uid()));
  elsif new.response is distinct from old.response and new.response <> 'needs_action' and pg_trigger_depth() = 1
        and coalesce(current_setting('spector.quiet_answers', true), '') <> 'on' then
    perform private.notify_event(
      new.workspace_id, (select e.organizer_id from public.events e where e.id = new.event_id), 'rsvp', new.event_id, new.response, (select auth.uid())
    );
  end if;
  return null;
end;
$$;
revoke all on function private.notify_event_guest() from public, anon, authenticated;
