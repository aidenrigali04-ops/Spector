-- Firm, team: somebody who joins a firm again starts with no team places.
--
-- 1. In the step that adds somebody to a firm, what they were given there before goes: their places on matter teams, the
--    matters, clients, documents and chats shared with them, their invitations to private events still to come, and the
--    links they made for an assistant. A cover they were given ends, and its tasks go back as they do when any cover ends.
--    What they had asked to open is taken back, so asking again tells whoever decides. Whoever wants them on a matter adds
--    them.
-- 2. What they did keeps their name. They stay the lead a matter names, whoever a task was given to, the owner of their
--    own documents, chats and events, and a guest of events that are over. A private event that's over opens only for
--    guests asked since they joined.
-- 3. A matter may be left with nobody leading its team. Owners and admins answer for it, as they do while its lead is
--    out of the firm, and its page offers to add the lead it names (public.matter_lead_shut_out).
-- Channels and notices need nothing: they end with the membership, or count only since it began.

do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.workspace_members in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'This table is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. joining ─────────────────────────────
-- Whether the row being taken off is one private.clear_old_places takes off: only ever true inside a trigger.
create or replace function private.clearing_places()
returns boolean language sql stable set search_path = '' as $$
  select pg_catalog.pg_trigger_depth() > 1 and coalesce(current_setting('spector.clearing_places', true), '') = 'on';
$$;
revoke all on function private.clearing_places() from public, anon;
grant execute on function private.clearing_places() to authenticated, service_role;

create or replace function private.clear_old_places()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c public.covers;
  share public.access_grants;
  m uuid;
begin
  perform set_config('spector.clearing_places', 'on', true);
  delete from public.matter_team t where t.workspace_id = new.workspace_id and t.user_id = new.user_id;
  perform set_config('spector.clearing_places', '', true);

  delete from public.document_shares s where s.workspace_id = new.workspace_id and s.user_id = new.user_id;
  delete from public.conversation_shares s where s.workspace_id = new.workspace_id and s.member_id = new.user_id;
  delete from public.event_guests g using public.events e
  where g.workspace_id = new.workspace_id and g.user_id = new.user_id and e.id = g.event_id and e.visibility <> 'default'
    and case when e.recurrence is not null then e.repeats_until is null or e.repeats_until >= current_date
             else coalesce(e.ends_at, (e.end_date + 1)::timestamptz) > now() end;

  -- A share from before opens nothing (private.live_grant), but it was still listed, and kept them off the list of people
  -- to share with. One whose last day had passed had ended by itself, so nothing is said of it.
  for share in
    update public.access_grants x set revoked_at = now(), revoked_by = new.user_id
    where x.workspace_id = new.workspace_id and x.grantee_id = new.user_id and x.revoked_at is null
    returning x.*
  loop
    if share.ends_at is null or share.ends_at > now() then
      insert into public.audit_events (workspace_id, actor_id, actor_label, action, matter_id, client_id, subject_user_id, summary, target_type, target_id, detail)
      values (share.workspace_id, new.user_id, 'Spector', 'access.revoked', share.matter_id, share.client_id, share.grantee_id,
              left('Ended ' || private.access_member_name(share.grantee_id) || '''s share: they joined the firm again', 500),
              'access_grant', share.id::text, jsonb_build_object('ends_at', share.ends_at, 'joined_again', true));
    end if;
  end loop;
  update public.access_requests r set status = 'withdrawn', decided_at = now(), decided_by = new.user_id
  where r.workspace_id = new.workspace_id and r.requester_id = new.user_id and r.status = 'pending';

  -- Its tasks go back when it's settled, as any ended cover's do (public.settle_covers).
  for c in
    update public.covers x set ended_at = now(), ended_by = new.user_id
    where x.workspace_id = new.workspace_id and x.substitute_id = new.user_id and x.ended_at is null and x.expires_at > now()
    returning x.*
  loop
    for m in select cm.matter_id from public.cover_matters cm where cm.cover_id = c.id loop
      perform private.cover_audit(c, 'cover.ended', m, 'The cover ended: whoever was covering joined the firm again',
                                  '{"joined_again": true}'::jsonb, new.user_id);
    end loop;
  end loop;

  update public.connector_links l set revoked_at = now()
  where l.kind = 'member' and l.owner_id = new.user_id and l.firm_id = new.workspace_id and l.revoked_at is null;
  return null;
end;
$$;
revoke all on function private.clear_old_places() from public, anon, authenticated;

-- After, not before: adding somebody who's in the firm already adds no row, and takes nothing from them. Triggers fire
-- in name order: the firm's log says they joined, then what went, then they join the firm's channel.
create trigger workspace_members_clear_old_places after insert on public.workspace_members
  for each row execute function private.clear_old_places();

-- As before (20261206100200), but for the places that go as somebody joins again.
create or replace function private.keep_a_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'lead' and not private.clearing_places()
    and (tg_op = 'DELETE' or new.role <> 'lead' or new.matter_id <> old.matter_id)
    and exists (select 1 from public.matters m where m.id = old.matter_id)
    and not exists (
      select 1 from public.matter_team t
      where t.matter_id = old.matter_id and t.user_id <> old.user_id and t.role = 'lead'
    )
  then
    raise exception 'A matter needs at least one lead.' using errcode = 'check_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- As before (20261206300000), and says why a place went as somebody joined again: nobody took them off.
create or replace function private.audit_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  case tg_table_name
    when 'clients' then
      insert into public.audit_events (workspace_id, actor_id, action, client_id, detail)
      values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'client_created', new.id,
              jsonb_build_object('name', new.name));
    when 'matters' then
      if tg_op = 'INSERT' then
        insert into public.audit_events (workspace_id, actor_id, action, client_id, matter_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'matter_created', new.client_id, new.id,
                jsonb_build_object('access', new.access));
      elsif new.access is distinct from old.access then
        insert into public.audit_events (workspace_id, actor_id, action, client_id, matter_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'matter_access_changed', new.client_id, new.id,
                jsonb_build_object('from', old.access, 'to', new.access));
      end if;
    when 'matter_team' then
      if tg_op = 'INSERT' then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.added_by), 'matter_team_added', new.matter_id, new.user_id,
                jsonb_build_object('role', new.role));
      elsif tg_op = 'UPDATE' then
        if new.role is distinct from old.role then
          insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
          values (new.workspace_id, coalesce((select auth.uid()), new.added_by), 'matter_team_role_changed', new.matter_id,
                  new.user_id, jsonb_build_object('from', old.role, 'to', new.role));
        end if;
      else
        -- A team removed with its matter is not a person being taken off a team.
        if not exists (select 1 from public.matters m where m.id = old.matter_id) then
          null;
        elsif private.clearing_places() then
          insert into public.audit_events (workspace_id, actor_id, actor_label, action, matter_id, subject_user_id, detail)
          values (old.workspace_id, old.user_id, 'Spector', 'matter_team_removed', old.matter_id, old.user_id,
                  jsonb_build_object('role', old.role, 'joined_again', true));
        else
          insert into public.audit_events (workspace_id, actor_id, action, matter_id, subject_user_id, detail)
          values (old.workspace_id, coalesce((select auth.uid()), old.added_by), 'matter_team_removed', old.matter_id, old.user_id,
                  jsonb_build_object('role', old.role));
        end if;
      end if;
    when 'verification_runs' then
      -- Taken out of a matter: on that matter's own trail. Filed: on the new matter's trail, naming no other matter.
      if tg_op = 'UPDATE' and old.matter_id is not null and new.matter_id is distinct from old.matter_id
        and exists (select 1 from public.matters m where m.id = old.matter_id)
      then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, run_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.created_by), 'check_unfiled', old.matter_id, new.id,
                jsonb_build_object('document_name', new.document_name));
      end if;
      if new.matter_id is not null and (tg_op = 'INSERT' or new.matter_id is distinct from old.matter_id) then
        insert into public.audit_events (workspace_id, actor_id, action, matter_id, run_id, detail)
        values (new.workspace_id, coalesce((select auth.uid()), new.filed_by, new.created_by), 'check_filed', new.matter_id, new.id,
                jsonb_build_object('document_name', new.document_name));
      end if;
  end case;
  return null;
end;
$$;

-- ───────────────────────────── 2. private events that are over ─────────────────────────────
-- As before (20261228001015), but a guest is whoever was asked since they joined the firm.
create or replace function private.can_read_event(ws uuid, c uuid, m uuid, visibility text, organizer uuid, event uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_see_linked(ws, c, m) and (
    visibility = 'default'
    or organizer = (select auth.uid())
    or exists (
      select 1 from public.event_guests g
      join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.user_id
      where g.event_id = event and g.user_id = (select auth.uid()) and g.added_at >= wm.created_at)
    or (c is null and exists (select 1 from public.intake_inquiries i where i.event_id = event and private.can_read_client(i.client_id)))
  );
$$;
