-- M1 Firm setup, slice 4b (V1): a share to look at and not work on. The rule, and the guard on the matter itself.
--
-- A share (20261224012310) always let whoever has it work on the matter as its team does. `access_grants.level` can now
-- be 'viewer' too: they open what the team opens and change none of it. Nothing gives that level yet. Each module's
-- tables get the guard first (docs/phases/phase-1-firm-setup.md, slice 4b), and packages/db/test/view-only.test.ts
-- lists the ones still to do.
--
-- 1. private.views_matter_only and private.views_client_only say it of whoever is signed in, private.member_views_only
--    of somebody else. What they can read doesn't change (private.can_read_matter). The widest way in counts: the team, the firm's
--    owner and admins, an open matter, a live cover or a share to work on it all give more.
-- 2. private.refuse_viewer is a trigger on the tables, as private.check_cover_write is for a cover without tasks. It
--    runs inside the database's own functions too, so none of them has to ask.
-- 3. private.refuse_viewer_owner keeps work from being given to somebody who can only look.

-- Every table this changes, at once and before anything else. One after another, they'd deadlock with somebody at
-- work: a change to a matter, say, writes to its team. It waits a tenth of a second for each, then lets go of them all
-- and tries again, for half a minute or so: Postgres looks for a deadlock only after a second.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.access_grants in access exclusive mode;
      lock table public.matters, public.matter_team, public.matter_parties, public.matter_holds, public.matter_facts,
        public.fact_versions, public.matter_closings, public.matter_closing_answers, public.matter_closing_owners,
        public.matter_onboardings, public.matter_onboarding_steps, public.tasks, public.activities, public.name_aliases,
        public.conflict_clearances, public.conflict_evidence, public.conflict_rechecks, public.clients, public.record_merges,
        public.client_updates, public.client_promises, public.client_instructions, public.waiting_items,
        public.waiting_item_parts, public.cover_task_moves, public.record_pins, public.people in share row exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── 1. the level, and who it leaves looking ─────────────────────────────
alter table public.access_grants drop constraint access_grants_level_check;
alter table public.access_grants add constraint access_grants_level_check check (level in ('member', 'viewer'));
-- What the guard asks first, on every write: whether this person has a share to view at all. Almost nobody does.
create index access_grants_viewer_idx on public.access_grants (grantee_id) where level = 'viewer' and revoked_at is null;

-- Whether `who` has a live share of the matter, or of its client, that lets them work on it: private.live_grant, of that level.
create or replace function private.live_working_grant(m uuid, c uuid, who uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.access_grants g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
    where g.grantee_id = who and g.revoked_at is null and g.created_at >= wm.created_at and g.level = 'member'
      and (g.ends_at is null or now() < g.ends_at)
      and (g.matter_id = m or g.client_id = c)
  );
$$;
revoke all on function private.live_working_grant(uuid, uuid, uuid) from public, anon;
grant execute on function private.live_working_grant(uuid, uuid, uuid) to authenticated, service_role;

-- Whether a member opens a matter only to look: a share to view is their one way in. Only the database's own functions
-- ask it of somebody else: granted, and refusing inside, as private.agreement_member_reads_matter does.
create or replace function private.member_views_only(p_member uuid, p_matter uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else can do' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = p_member
    where x.id = p_matter and x.access = 'team' and wm.role not in ('owner', 'admin')
      and private.live_grant(x.id, x.client_id, p_member)
      and not private.live_working_grant(x.id, x.client_id, p_member)
      and not exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = p_member)
      and private.live_cover(x.id, p_member) is null
  );
end;
$$;
revoke all on function private.member_views_only(uuid, uuid) from public, anon;
grant execute on function private.member_views_only(uuid, uuid) to authenticated, service_role;

-- The same of whoever is signed in. Pages ask it too.
create or replace function private.views_matter_only(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.member_views_only((select auth.uid()), m);
$$;
revoke all on function private.views_matter_only(uuid) from public, anon;
grant execute on function private.views_matter_only(uuid) to authenticated, service_role;

-- A client follows its matters: whoever opens it only through matters they view can't change it. A client with no
-- matter that they can open is one they view only if they can't open it at all, which the read rule settles.
create or replace function private.member_views_client_only(p_member uuid, p_client uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else can do' using errcode = 'insufficient_privilege';
  end if;
  -- Almost nobody has a share to view: the matters aren't looked through for anyone else.
  return exists (select 1 from public.access_grants g where g.grantee_id = p_member and g.level = 'viewer' and g.revoked_at is null)
    and exists (select 1 from public.matters mm where mm.client_id = p_client and private.member_views_only(p_member, mm.id))
    and not exists (
      select 1 from public.matters mm
      where mm.client_id = p_client and private.agreement_member_reads_matter(p_member, mm.id) and not private.member_views_only(p_member, mm.id));
end;
$$;
revoke all on function private.member_views_client_only(uuid, uuid) from public, anon;
grant execute on function private.member_views_client_only(uuid, uuid) to authenticated, service_role;

create or replace function private.views_client_only(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.member_views_client_only((select auth.uid()), c);
$$;
revoke all on function private.views_client_only(uuid) from public, anon;
grant execute on function private.views_client_only(uuid) to authenticated, service_role;

-- Which of these clients or matters whoever is signed in can only look at: for a change to many at once, which leaves
-- those as they are. Almost nobody has a share to view, so it's settled without asking about each.
create or replace function private.view_only_among(p_object text, p_ids uuid[])
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if p_object not in ('client', 'matter')
     or not exists (select 1 from public.access_grants g where g.grantee_id = (select auth.uid()) and g.level = 'viewer' and g.revoked_at is null) then
    return;
  end if;
  return query
    select i.id from unnest(p_ids) as i(id)
    where case p_object when 'matter' then private.views_matter_only(i.id) else private.views_client_only(i.id) end;
end;
$$;
revoke all on function private.view_only_among(text, uuid[]) from public, anon;
grant execute on function private.view_only_among(text, uuid[]) to authenticated, service_role;

-- ───────────────────────────── 2. the guard ─────────────────────────────
-- Refuses a write to a matter, or a client, by somebody who can only look at it. The row says which one by its
-- `matter_id`, or its `client_id` when it has no matter. The trigger's arguments say so when it doesn't:
--   ('matter')                             the row is the matter
--   ('client')                             the row is the client
--   ('record')                             it's about the record its `object` and `record_id` name
--   ('parent', 'matter_closings', 'closing_id')   it's its parent's, by this column; the parent has the matter_id, and may
--                                          have the client_id. More steps up are more pairs: ('parent',
--                                          'document_comments', 'comment_id', 'documents', 'document_id')
-- Not asked of a write by the server with nobody signed in, nor of what another trigger writes: the write that set
-- that off was asked. Nor of a merge, which moves whatever the two records have wherever that is, or of covers being
-- settled, which any member's page may set off (public.settle_covers).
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

-- First of a table's triggers, by name: whatever else would be wrong with the write, this is why it can't be made.
-- Asked once more when the row is written, where the row itself says whose it is: another trigger may have settled that
-- since, as one does that puts a merged client's new rows on the client that was kept.
do $$
declare
  t text;
begin
  foreach t in array array[
    'matter_team', 'matter_parties', 'matter_holds', 'matter_facts', 'fact_versions', 'matter_closings', 'matter_onboardings',
    'tasks', 'activities', 'conflict_clearances', 'conflict_evidence', 'conflict_rechecks',
    'client_updates', 'client_promises', 'waiting_items', 'cover_task_moves'
  ] loop
    execute format('create trigger a_view_only before insert or update or delete on public.%I for each row execute function private.refuse_viewer()', t);
    execute format('create trigger a_view_only_after after insert or update on public.%I for each row execute function private.refuse_viewer()', t);
  end loop;
end;
$$;
create trigger a_view_only before insert or update or delete on public.matters
  for each row execute function private.refuse_viewer('matter');
create trigger a_view_only_after after insert or update on public.matters
  for each row execute function private.refuse_viewer('matter');
create trigger a_view_only before insert or update or delete on public.clients
  for each row execute function private.refuse_viewer('client');
-- The note on top of a record is everybody's there, not each person's own.
create trigger a_view_only before insert or update or delete on public.record_pins
  for each row execute function private.refuse_viewer('record');
create trigger a_view_only before insert or update or delete on public.matter_closing_answers
  for each row execute function private.refuse_viewer('parent', 'matter_closings', 'closing_id');
create trigger a_view_only before insert or update or delete on public.matter_closing_owners
  for each row execute function private.refuse_viewer('parent', 'matter_closings', 'closing_id');
create trigger a_view_only before insert or update or delete on public.matter_onboarding_steps
  for each row execute function private.refuse_viewer('parent', 'matter_onboardings', 'onboarding_id');
create trigger a_view_only before insert or update or delete on public.waiting_item_parts
  for each row execute function private.refuse_viewer('parent', 'waiting_items', 'item_id');
create trigger a_view_only before insert or update or delete on public.client_instructions
  for each row execute function private.refuse_viewer('parent', 'negotiations', 'negotiation_id');

-- A person is the firm's, not a matter's. Whether they're a client's contact, and in which roles, is the client's.
create trigger a_view_only before insert or update of client_id, client_roles on public.people
  for each row execute function private.refuse_viewer();
create trigger a_view_only_after after insert or update of client_id, client_roles on public.people
  for each row execute function private.refuse_viewer();
-- An other name is a client's, a party's, or a person's.
create trigger a_view_only before insert or update or delete on public.name_aliases
  for each row execute function private.refuse_viewer();
create trigger a_view_only_after after insert or update on public.name_aliases
  for each row execute function private.refuse_viewer();
create trigger a_view_only_party_new before insert or update on public.name_aliases
  for each row when (new.party_id is not null) execute function private.refuse_viewer('parent', 'matter_parties', 'party_id');
create trigger a_view_only_party_old before delete on public.name_aliases
  for each row when (old.party_id is not null) execute function private.refuse_viewer('parent', 'matter_parties', 'party_id');

-- A merge isn't asked table by table, so it's asked here: of the two clients.
create or replace function private.refuse_viewer_merge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.object = 'client' and (select auth.uid()) is not null
     and (private.views_client_only(new.kept_id) or private.views_client_only(new.merged_id)) then
    raise exception 'You can view this client, not change it.' using errcode = '42501', hint = 'view_only';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_viewer_merge() from public, anon, authenticated;
create trigger a_view_only before insert on public.record_merges
  for each row execute function private.refuse_viewer_merge();

-- As 20261224003601's, saying whose work it is: what an ended cover settles isn't the doing of whoever's page set it off.
create or replace function public.settle_covers(ws uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  cid uuid;
  n integer := 0;
begin
  if not private.is_workspace_member(ws) then
    raise exception 'That firm wasn''t found.' using errcode = 'P0002';
  end if;
  perform set_config('spector.settling_covers', 'on', true);
  for cid in select c.id from public.covers c
             where c.workspace_id = ws and c.settled_at is null and (c.ended_at is not null or c.expires_at <= now())
             order by c.expires_at limit 200 loop
    n := n + private.finish_cover(cid);
  end loop;
  perform set_config('spector.settling_covers', '', true);
  return n;
end;
$$;

-- As 20261228001015's: a share lets a cover's holder work the tasks only when it's a share to work.
create or replace function private.check_cover_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  action text := case tg_table_name when 'tasks' then 'tasks' else 'activity' end;
  m uuid;
begin
  if me is null or pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  foreach m in array array_remove(array[
    case when tg_op <> 'DELETE' then new.matter_id end,
    case when tg_op <> 'INSERT' then old.matter_id end
  ], null) loop
    if private.live_cover(m, me) is not null
       and not private.reads_matter_without_cover(m)
       and not exists (
         select 1 from public.cover_matters cm join public.covers c on c.id = cm.cover_id
         where cm.matter_id = m and c.substitute_id = me and c.ended_at is null
           and c.starts_at <= now() and now() < c.expires_at and action = any (c.actions))
       and not exists (select 1 from public.matters x where x.id = m and private.live_working_grant(x.id, x.client_id, me)) then
      raise exception '%', case action
        when 'tasks' then 'Your cover of this matter doesn''t include working its tasks.'
        else 'Your cover of this matter doesn''t include logging activity.' end
        using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;

-- ───────────────────────────── 3. nothing is given to somebody who can only look ─────────────────────────────
-- The columns that name whoever has the work are the trigger's arguments. A matter's lead isn't among them: whoever is
-- chosen joins the team first (20261228001017), and works on it from then on.
create or replace function private.refuse_viewer_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  col text;
  who uuid;
  m uuid;
begin
  if (select auth.uid()) is null or current_setting('spector.settling_covers', true) = 'on' then
    return new;
  end if;
  if tg_table_name = 'matter_closing_owners' then
    select p.matter_id into m from public.matter_closings p where p.id = (to_jsonb(new) ->> 'closing_id')::uuid;
  else
    m := (to_jsonb(new) ->> 'matter_id')::uuid;
  end if;
  foreach col in array tg_argv loop
    who := (to_jsonb(new) ->> col)::uuid;
    if m is not null and who is not null and (tg_op = 'INSERT' or who is distinct from (to_jsonb(old) ->> col)::uuid)
       and private.member_views_only(who, m) then
      raise exception 'They can view this matter, not work on it. Share it with them to work on first.' using errcode = '42501', hint = 'view_only_owner';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.refuse_viewer_owner() from public, anon, authenticated;
create trigger a_view_only_owner before insert or update of assignee_id, matter_id on public.tasks
  for each row execute function private.refuse_viewer_owner('assignee_id');
create trigger a_view_only_owner before insert or update of owner_id on public.matter_closing_owners
  for each row execute function private.refuse_viewer_owner('owner_id');
create trigger a_view_only_owner before insert or update of owner_id, matter_id on public.client_promises
  for each row execute function private.refuse_viewer_owner('owner_id');
create trigger a_view_only_owner before insert or update of owner_id, backup_id on public.waiting_items
  for each row execute function private.refuse_viewer_owner('owner_id', 'backup_id');
