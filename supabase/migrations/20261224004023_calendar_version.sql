-- M2 Calendar, slice 6: live updates. An open calendar asks every so often whether anything in the firm's calendar
-- changed, and reads the week again when it has. calendar_version answers with a stamp that changes whenever an event,
-- a guest or an answer does, anywhere in the firm: a colleague's private event moving changes the Busy others see.
-- The stamp is a hash and says nothing of what changed; someone outside the firm gets null.

create function public.calendar_version(ws uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select md5(concat_ws('|',
    (select count(*) || ':' || coalesce(max(e.updated_at)::text, '') from public.events e where e.workspace_id = ws),
    (select count(*) || ':' || coalesce(sum(hashtext(concat_ws(',', g.event_id, g.user_id, g.response, g.note)))::text, '')
     from public.event_guests g where g.workspace_id = ws),
    (select count(*) || ':' || coalesce(sum(hashtext(concat_ws(',', a.event_id, a.user_id, a.occurrence, a.response, a.note)))::text, '')
     from public.event_occurrence_answers a where a.workspace_id = ws)
  ))
  where private.is_workspace_member(ws);
$$;
revoke all on function public.calendar_version(uuid) from public, anon;
grant execute on function public.calendar_version(uuid) to authenticated, service_role;
