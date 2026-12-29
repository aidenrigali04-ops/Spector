-- M1 Clients and matters: a cover and a share count wherever the database asks about somebody else.
--
-- private.can_read_matter and private.can_read_client answer for whoever is signed in. An invitation, an assignment and
-- work that runs in someone's name have to ask about somebody else, and four of those had a copy of the rule from before
-- covers (20261224003601) or shares (20261224012310). Someone covering for a colleague, or given a share, could open a
-- matter and still not be invited to its events and meetings or be given its discovery items, and a job that waited in
-- their name was called off as if they had lost access.
--
-- 1. private.agreement_member_reads_matter is the rule for somebody else's matters. private.member_reads_client is the
--    same for clients, a merged one included.
-- 2. The copies ask those two instead of spelling the rule out.
-- 3. Someone covering a matter may work its tasks, or log activity, when any of their covers of it says so, or they were
--    given a share of it. It went by one of their covers, and with two that end together by either.
-- 4. What outlasts a cover or a share: a conflicts question that somebody was asked while covering is the owners' and
--    admins' too, and somebody who can't open a document any more can be taken off it.
-- 5. A consultation booked on a client that its attorney can't open is on their calendar alone (20261224012910). Whoever
--    can open the client sees it too, as they see any other.

-- ───────────────────────────── 1. somebody else's access ─────────────────────────────
-- Whether a member can open a client: private.can_read_client (20261224012910), asked of them. Only the database's own
-- functions call it: granted, and refusing inside, as private.agreement_member_reads_matter does.
create or replace function private.member_reads_client(p_member uuid, p_client uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
declare
  its_matters uuid[];
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else can read' using errcode = 'insufficient_privilege';
  end if;
  if not exists (
    select 1 from public.clients x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = p_member
    where x.id = p_client) then
    return false;
  end if;
  its_matters := array(select mm.id from public.matters mm where mm.client_id = p_client);
  if its_matters = '{}' and exists (select 1 from public.record_merges r where r.object = 'client' and r.merged_id = p_client) then
    its_matters := array(select mm.id from public.matters mm where mm.client_id = private.decided_by('client', p_client));
  end if;
  return its_matters = '{}' or exists (
    -- A client can have hundreds of matters: only those there's some way into for them are put to the rule itself.
    with way as materialized (
      select m.id
      from public.matters m
      join public.workspace_members wm on wm.workspace_id = m.workspace_id and wm.user_id = p_member
      where m.id = any (its_matters)
        and (m.access = 'open' or wm.role in ('owner', 'admin')
             or exists (select 1 from public.matter_team t where t.matter_id = m.id and t.user_id = p_member)
             or exists (select 1 from public.covers c join public.cover_matters cm on cm.cover_id = c.id
                        where cm.matter_id = m.id and c.substitute_id = p_member and c.ended_at is null)
             or exists (select 1 from public.access_grants g
                        where g.grantee_id = p_member and g.revoked_at is null and (g.matter_id = m.id or g.client_id = m.client_id)))
    )
    select 1 from way where private.agreement_member_reads_matter(p_member, way.id));
end;
$$;
revoke all on function private.member_reads_client(uuid, uuid) from public, anon;
grant execute on function private.member_reads_client(uuid, uuid) to authenticated, service_role;

-- ───────────────────────────── 2. whoever asked for themselves ─────────────────────────────
-- Events and their guests, meetings, and the jobs that wait in someone's name: private.can_see_linked, asked of `who`.
-- Whoever opens a matter opens its client.
create or replace function private.linked_visible_to(who uuid, ws uuid, c uuid, m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = who)
    and (m is null or private.agreement_member_reads_matter(who, m))
    and (c is null or exists (select 1 from public.matters x where x.id = m and x.client_id = c)
         or private.member_reads_client(who, c));
$$;

-- Documents: whether `who` can open one.
create or replace function private.document_visible_to(who uuid, doc uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.documents d
    where d.id = doc and private.linked_visible_to(who, d.workspace_id, d.client_id, d.matter_id));
$$;

-- Discovery items: whether they can be given to `p_user`.
create or replace function private.discovery_member_reads(p_matter uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.agreement_member_reads_matter(p_user, p_matter);
$$;

-- Who is asked about a party that joins a cleared matter (private.asked_reviewers) is one of those who can open it.
create or replace function private.matter_readers(m uuid)
returns table (user_id uuid, role text)
language sql stable security definer set search_path = '' as $$
  select wm.user_id, wm.role::text
  from public.matters x
  join public.workspace_members wm on wm.workspace_id = x.workspace_id
  where x.id = m
    and ((select auth.uid()) is null or private.can_read_matter(m))
    and private.agreement_member_reads_matter(wm.user_id, m)
$$;

-- What waits on an engagement that has no matter yet belongs to whoever can open its client.
create or replace function private.onboarding_member_reads(p_member uuid, o public.matter_onboardings)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the database asks what someone else can read.' using errcode = 'insufficient_privilege';
  end if;
  if o.matter_id is not null then
    return private.agreement_member_reads_matter(p_member, o.matter_id);
  end if;
  return private.member_reads_client(p_member, o.client_id);
end;
$$;

-- ───────────────────────────── 3. what someone covering may write ─────────────────────────────
-- As before (20261224003601), but for which cover it goes by.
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
       and not exists (select 1 from public.matters x where x.id = m and private.live_grant(x.id, x.client_id, me)) then
      raise exception '%', case action
        when 'tasks' then 'Your cover of this matter doesn''t include working its tasks.'
        else 'Your cover of this matter doesn''t include logging activity.' end
        using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;

-- ───────────────────────────── 4. what outlasts a cover or a share ─────────────────────────────
-- As before (20261224003910), but a designated reviewer who can open the matter only while a cover or a share lasts is
-- asked along with those who'd be asked without them. The question stays when they go, and would be nobody's.
create or replace function private.asked_reviewers(m uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  with readers as (
    select r.user_id, r.role from private.matter_readers(m) r
  ),
  designated as (
    select r.user_id,
           x.access = 'open' or (x.access = 'team' and r.role in ('owner', 'admin'))
             or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = r.user_id) as stays
    from readers r
    join public.matters x on x.id = m
    join public.workspaces w on w.id = x.workspace_id and w.conflicts_reviewer_id = r.user_id
    where r.role in ('owner', 'admin', 'attorney')
  )
  select user_id from designated
  union
  select r.user_id from readers r where r.role in ('owner', 'admin') and not exists (select 1 from designated d where d.stays)
  union
  select r.user_id from readers r
  where r.role = 'attorney' and not exists (select 1 from designated d where d.stays)
    and not exists (select 1 from readers o where o.role in ('owner', 'admin'))
$$;

-- As before (20261224005740), but only being given a role asks that they can open the document. Somebody whose cover or
-- share has ended can be taken off it.
create or replace function public.document_share(doc uuid, person uuid, role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  d public.documents;
begin
  if not private.doc_lockable(doc) then
    raise exception 'removed' using errcode = 'P0001';
  end if;
  if private.document_role_of(me, doc) is distinct from 'editor' then
    raise exception 'read_only' using errcode = 'P0001';
  end if;
  if role is not null and role not in ('viewer', 'commenter', 'editor') then
    raise exception 'invalid' using errcode = '22023';
  end if;
  select * into d from public.documents x where x.id = doc;
  if person is not distinct from d.owner_id then
    raise exception 'owner' using errcode = 'P0001';
  end if;
  if person is null or (role is not null and not private.document_visible_to(person, doc)) then
    raise exception 'cant_open' using errcode = 'P0001';
  end if;
  if role is null then
    delete from public.document_shares s where s.document_id = doc and s.user_id = person;
  else
    insert into public.document_shares as s (document_id, workspace_id, user_id, role, added_by)
    values (doc, d.workspace_id, person, role, me)
    on conflict (document_id, user_id) do update
      set role = excluded.role, added_by = excluded.added_by, added_at = now()
      where s.role is distinct from excluded.role;
  end if;
  perform private.document_drop_non_editors(doc);
end;
$$;

-- ───────────────────────────── 5. a consultation its attorney can't place ─────────────────────────────
-- As before (20261224001400), and an event on no client that was booked from an inquiry is read by whoever can open the
-- inquiry's client: their page of it said nothing of the booking.
create or replace function private.can_read_event(ws uuid, c uuid, m uuid, visibility text, organizer uuid, event uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_see_linked(ws, c, m) and (
    visibility = 'default'
    or organizer = (select auth.uid())
    or exists (select 1 from public.event_guests g where g.event_id = event and g.user_id = (select auth.uid()))
    or (c is null and exists (select 1 from public.intake_inquiries i where i.event_id = event and private.can_read_client(i.client_id)))
  );
$$;
