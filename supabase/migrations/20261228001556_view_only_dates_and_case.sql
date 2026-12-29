-- M1 Firm setup, slice 4b (V3): a share to look at and not work on, for dates and the case.
--
-- The guard of 20261228001551 on the calendar, deadlines and their reviews, changes to a schedule, meetings with their
-- notes and people, discovery, negotiations, the case theory and what was assumed at intake. Nothing gives the level yet.
--
-- 1. What somebody says for themself stays theirs: their answer to an invitation, that they were at a meeting, their
--    own consent, and notes only they can read. private.says_for_themself is the one place that lists it.
-- 2. The guard.
-- 3. A deadline, a request in discovery and an assumption to look into aren't given to somebody who can only look.

-- Every table this changes, at once and before anything else, as in 20261228001551.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.events, public.event_guests, public.event_occurrence_answers, public.deadline_reminders, public.deadline_reviews,
        public.schedule_changes, public.schedule_change_rows,
        public.meeting_sessions, public.meeting_notes, public.meeting_note_revisions, public.meeting_participants, public.meeting_consents, public.meeting_shares, public.meeting_recaps,
        public.discovery_sets, public.discovery_items, public.discovery_objections, public.discovery_response_versions,
        public.discovery_reviews, public.discovery_extensions, public.discovery_production_links,
        public.negotiations, public.offer_events, public.offer_counsel_notes,
        public.case_theory_versions, public.theory_review_items,
        public.intake_assumptions, public.intake_assumption_revisions, public.intake_reviews, public.intake_inquiries
        in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. their own word ─────────────────────────────
-- A write on a matter that's about the person who makes it, and nothing else. The columns are the ones they say it in,
-- and the ones the table's own triggers fill in from it.
create or replace function private.says_for_themself(p_table text, p_op text, me uuid, p_new jsonb, p_old jsonb)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case p_table
    when 'event_guests' then
      p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
      and p_new - array['response', 'note', 'responded_at'] = p_old - array['response', 'note', 'responded_at']
    when 'event_occurrence_answers' then
      (p_new is null or (p_new ->> 'user_id')::uuid is not distinct from me) and (p_old is null or (p_old ->> 'user_id')::uuid is not distinct from me)
    when 'meeting_participants' then
      p_op = 'UPDATE' and (p_old ->> 'user_id')::uuid = me
      and p_new - array['attendance', 'attendance_source', 'attendance_marked_by', 'attendance_marked_at']
        = p_old - array['attendance', 'attendance_source', 'attendance_marked_by', 'attendance_marked_at']
    when 'meeting_consents' then
      p_op = 'INSERT' and exists (select 1 from public.meeting_participants p where p.id = (p_new ->> 'participant_id')::uuid and p.user_id = me)
    when 'meeting_notes' then
      (p_new is null or ((p_new ->> 'author_id')::uuid = me and p_new ->> 'visibility' = 'private'))
      and (p_old is null or ((p_old ->> 'author_id')::uuid = me and p_old ->> 'visibility' = 'private'))
    else false
  end;
$$;
-- The guard asks it as the database's owner. Asked by a member it reads only what they can.
revoke all on function private.says_for_themself(text, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function private.says_for_themself(text, text, uuid, jsonb, jsonb) to authenticated, service_role;

-- As 20261228001551's, and it asks that first.
create or replace function private.refuse_viewer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r jsonb;
  m uuid;
  c uuid;
  up uuid;
begin
  if me is null or pg_trigger_depth() > 1
     or not exists (select 1 from public.access_grants g where g.grantee_id = me and g.level = 'viewer' and g.revoked_at is null)
     or current_setting('spector.settling_covers', true) = 'on'
     or exists (select 1 from public.record_merges rm where rm.merged_by = me and rm.txid = pg_catalog.txid_current()) then
    return coalesce(new, old);
  end if;
  if private.says_for_themself(tg_table_name, tg_op, me, case when tg_op <> 'DELETE' then to_jsonb(new) end, case when tg_op <> 'INSERT' then to_jsonb(old) end) then
    return coalesce(new, old);
  end if;
  foreach r in array array_remove(array[
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    case when tg_op <> 'INSERT' then to_jsonb(old) end
  ], null) loop
    m := null;
    c := null;
    case coalesce(tg_argv[0], 'row')
      when 'matter' then
        -- A matter that's being made has nobody on its team yet: its client says.
        m := case when tg_op <> 'INSERT' then (r ->> 'id')::uuid end;
        c := case when tg_op = 'INSERT' then (r ->> 'client_id')::uuid end;
      when 'client' then c := (r ->> 'id')::uuid;
      when 'record' then
        m := case r ->> 'object' when 'matter' then (r ->> 'record_id')::uuid end;
        c := case r ->> 'object' when 'client' then (r ->> 'record_id')::uuid end;
      when 'parent' then
        up := (r ->> tg_argv[2])::uuid;
        for i in 1 .. tg_nargs / 2 - 1 loop
          execute format('select p.%I from public.%I p where p.id = $1', tg_argv[2 * i + 2], tg_argv[2 * i - 1]) into up using up;
        end loop;
        execute format('select p.matter_id, %s from public.%I p where p.id = $1',
          case when exists (select 1 from pg_catalog.pg_attribute a
                            where a.attrelid = format('public.%I', tg_argv[tg_nargs - 2])::regclass and a.attname = 'client_id' and not a.attisdropped)
            then 'p.client_id' else 'null::uuid' end, tg_argv[tg_nargs - 2]) into m, c using up;
      else
        m := (r ->> 'matter_id')::uuid;
        c := (r ->> 'client_id')::uuid;
    end case;
    if m is not null and private.views_matter_only(m) then
      raise exception 'You can view this matter, not change it.' using errcode = '42501', hint = 'view_only';
    elsif c is not null and (m is null or tg_argv[0] = 'matter') and private.views_client_only(c) then
      raise exception 'You can view this client, not change it.' using errcode = '42501', hint = 'view_only';
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;
revoke all on function private.refuse_viewer() from public, anon, authenticated;

-- ───────────────────────────── 2. the guard ─────────────────────────────
do $$
declare
  t text;
  p text[];
begin
  foreach t in array array[
    'events', 'schedule_changes', 'meeting_sessions', 'discovery_sets', 'negotiations',
    'case_theory_versions', 'intake_assumptions', 'intake_reviews', 'intake_inquiries'
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer()', t);
    execute format('create trigger a_view_only_after after insert or update on public.%I for each row execute function private.refuse_viewer()', t);
  end loop;
  foreach p slice 1 in array array[
    ['event_guests', 'events', 'event_id'],
    ['event_occurrence_answers', 'events', 'event_id'],
    ['deadline_reminders', 'events', 'event_id'],
    ['deadline_reviews', 'events', 'event_id'],
    ['schedule_change_rows', 'schedule_changes', 'change_id'],
    ['meeting_notes', 'meeting_sessions', 'session_id'],
    ['meeting_participants', 'meeting_sessions', 'session_id'],
    ['meeting_shares', 'meeting_sessions', 'meeting_id'],
    ['meeting_recaps', 'meeting_sessions', 'meeting_id'],
    ['discovery_items', 'discovery_sets', 'set_id'],
    ['discovery_extensions', 'discovery_sets', 'set_id'],
    ['discovery_objections', 'discovery_items', 'item_id'],
    ['discovery_production_links', 'discovery_items', 'item_id'],
    ['discovery_response_versions', 'discovery_items', 'item_id'],
    ['discovery_reviews', 'discovery_response_versions', 'response_id'],
    ['offer_events', 'negotiations', 'negotiation_id'],
    ['offer_counsel_notes', 'negotiations', 'negotiation_id'],
    ['theory_review_items', 'case_theory_versions', 'version_id'],
    ['intake_assumption_revisions', 'intake_assumptions', 'assumption_id']
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer(''parent'', %L, %L)', p[1], p[2], p[3]);
  end loop;
end;
$$;
create trigger a_view_only before insert or update or delete on public.meeting_note_revisions
  for each row execute function private.refuse_viewer('parent', 'meeting_notes', 'note_id', 'meeting_sessions', 'session_id');
create trigger a_view_only before insert or update or delete on public.meeting_consents
  for each row execute function private.refuse_viewer('parent', 'meeting_participants', 'participant_id', 'meeting_sessions', 'session_id');

-- ───────────────────────────── 3. whose work it is ─────────────────────────────
create trigger a_view_only_owner before insert or update of responsible_id, backup_id, matter_id on public.events
  for each row execute function private.refuse_viewer_owner('responsible_id', 'backup_id');
-- A request's matter is filled in from its set as it's written, so whose work it is, is asked after.
create trigger a_view_only_owner after insert or update of assigned_to on public.discovery_items
  for each row execute function private.refuse_viewer_owner('assigned_to');
create trigger a_view_only_owner before insert or update of owner_id, matter_id on public.intake_assumptions
  for each row execute function private.refuse_viewer_owner('owner_id');
