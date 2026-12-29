-- M1 Firm setup, slice 4b (V6): the Viewer level, turned on.
--
-- 20261228001551 and the four parts after it guard every table a matter's work is on. Now a share can be given to look
-- at and not work on.
--
-- 1. share_matter, share_client and decide_access_request take the level. Left out, a share is to work on, as before,
--    and every share there is stays that. public.set_share_level changes a standing one.
-- 2. Narrowed, the documents they had open for editing are let go. Their open tasks stay theirs until somebody gives
--    them on: public.work_left_with_viewer lists them, public.give_work_left does it.
-- 3. Somebody who can only view a matter can ask to work on it (access_requests.to_work), and hears what came of it.
-- 4. Merging two clients keeps the wider of somebody's two shares.

-- In use by somebody asking or answering, it's tried again, as in 20261228001551.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.access_requests in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'This table is in use. Run this migration again.' using errcode = '55P03';
end;
$$;

alter table public.access_requests add column to_work boolean not null default false;
comment on column public.access_requests.to_work is 'They could view the matter, and asked to work on it.';
-- Members read the request column by column (20261228000910).
grant select (to_work) on public.access_requests to authenticated;

-- ───────────────────────────── 1. sharing, with a level ─────────────────────────────
-- 20261224012310's, each with the level. The old ones go first: beside these, a call that leaves it out could mean either.
drop function public.share_matter(uuid, uuid, timestamptz, text);
drop function public.share_client(uuid, uuid, timestamptz, text);
drop function public.decide_access_request(uuid, boolean, timestamptz, text);
drop function private.write_grant(uuid, uuid, uuid, uuid, timestamptz, text);

-- Writes a share, replacing the member's standing one on the same matter or client. `p_answers` is the request it's the
-- answer to, which its caller settles.
create function private.write_grant(
  ws uuid, p_grantee uuid, p_matter uuid, p_client uuid, p_ends_at timestamptz, p_note text,
  p_level text, p_answers uuid default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  new_id uuid;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the access functions write a share.' using errcode = '42501';
  end if;
  if p_level is null or p_level not in ('member', 'viewer') then
    raise exception 'Choose whether they can view it or work on it.' using errcode = '22023', hint = 'access_level';
  end if;
  if p_ends_at is not null and p_ends_at <= now() then
    raise exception 'Choose an end date in the future.' using errcode = '22023', hint = 'access_end_past';
  end if;
  -- The widest way in counts, so a share to view would say what isn't so of somebody who works on it anyway.
  if p_level = 'viewer' then
    if exists (select 1 from public.workspace_members wm where wm.workspace_id = ws and wm.user_id = p_grantee and wm.role in ('owner', 'admin')) then
      raise exception 'The firm''s owner and admins can always work on it.' using errcode = '22023', hint = 'access_works_already';
    end if;
    if p_matter is not null and private.live_working_grant(null, (select m.client_id from public.matters m where m.id = p_matter), p_grantee) then
      raise exception 'All of this client''s matters are shared with them to work on. Change that share first.' using errcode = '22023', hint = 'access_works_already';
    end if;
  end if;
  update public.access_grants g set revoked_at = now(), revoked_by = me
  where g.grantee_id = p_grantee and g.revoked_at is null
    and ((p_matter is not null and g.matter_id = p_matter) or (p_client is not null and g.client_id = p_client));
  insert into public.access_grants (workspace_id, grantee_id, matter_id, client_id, level, ends_at, note, granted_by)
  values (ws, p_grantee, p_matter, p_client, p_level, p_ends_at, nullif(btrim(coalesce(p_note, '')), ''), me)
  returning id into new_id;
  if p_level = 'viewer' then
    -- A document they were editing there is free for somebody else at once, and nobody is asked to hand them one.
    with theirs as (
      select d.id
      from (select l.document_id from public.document_locks l where l.holder_id = p_grantee
            union select r.document_id from public.document_edit_requests r where r.requester_id = p_grantee and r.answered_at is null) o
      join public.documents d on d.id = o.document_id
      where (d.matter_id = p_matter or d.client_id = coalesce(p_client, (select m.client_id from public.matters m where m.id = p_matter)))
        and case when d.matter_id is null then private.member_views_client_only(p_grantee, d.client_id)
                 else private.member_views_only(p_grantee, d.matter_id) end
    ), let_go as (
      delete from public.document_locks l using theirs t where l.document_id = t.id and l.holder_id = p_grantee
    )
    update public.document_edit_requests r set answered_at = now()
    from theirs t where r.document_id = t.id and r.requester_id = p_grantee and r.answered_at is null;
  else
    -- They had asked to work on it, and now they can: that's answered, and the share's own notice tells them.
    update public.access_requests r
    set status = 'approved', outcome = 'already', decided_at = now(), decided_by = me
    where r.requester_id = p_grantee and r.status = 'pending' and r.to_work and r.id is distinct from p_answers
      and (r.matter_id = p_matter or exists (select 1 from public.matters m where m.id = r.matter_id and m.client_id = p_client))
      and not private.member_views_only(p_grantee, r.matter_id);
  end if;
  return new_id;
end;
$$;
revoke all on function private.write_grant(uuid, uuid, uuid, uuid, timestamptz, text, text, uuid) from public, anon;
grant execute on function private.write_grant(uuid, uuid, uuid, uuid, timestamptz, text, text, uuid) to authenticated, service_role;

-- Share a team-only matter with a firm member, to work on or to view, until a date or until revoked.
create function public.share_matter(p_matter uuid, p_grantee uuid, p_ends_at timestamptz default null, p_note text default null, p_level text default 'member')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  mt public.matters;
  new_id uuid;
begin
  select * into mt from public.matters where id = p_matter;
  if mt.id is null or not private.can_decide_access(mt.id) then
    raise exception 'Only the matter''s lead, or the firm''s owner or an admin, can share it.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if mt.access = 'walled' then
    raise exception 'A walled matter is kept by its team. Add them to the team instead.' using errcode = '22023', hint = 'access_walled';
  end if;
  if mt.access = 'open' then
    raise exception 'Everyone at the firm already sees an open matter.' using errcode = '22023', hint = 'access_open';
  end if;
  if not private.is_member_of(mt.workspace_id, p_grantee) then
    raise exception 'Choose someone at the firm.' using errcode = '22023', hint = 'access_not_member';
  end if;
  if exists (select 1 from public.matter_team t where t.matter_id = mt.id and t.user_id = p_grantee) then
    raise exception 'They''re already on the team.' using errcode = '22023', hint = 'access_on_team';
  end if;
  new_id := private.write_grant(mt.workspace_id, p_grantee, mt.id, null, p_ends_at, p_note, p_level);
  perform private.access_audit(mt.workspace_id, 'access.shared', mt.id, mt.client_id, p_grantee,
    'Shared ' || mt.name || ' with ' || private.access_member_name(p_grantee) || case when p_level = 'viewer' then ' to view' else '' end
      || coalesce(' until ' || to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD'), ''),
    'access_grant', new_id,
    jsonb_build_object('ends_at', p_ends_at, 'level', p_level, 'self', p_grantee = (select auth.uid())));
  return new_id;
end;
$$;
revoke all on function public.share_matter(uuid, uuid, timestamptz, text, text) from public, anon;
grant execute on function public.share_matter(uuid, uuid, timestamptz, text, text) to authenticated, service_role;

-- Share every team-only matter of a client (those opened later too), to work on or to view. The firm's owner or an admin.
create function public.share_client(p_client uuid, p_grantee uuid, p_ends_at timestamptz default null, p_note text default null, p_level text default 'member')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  cl public.clients;
  new_id uuid;
begin
  select * into cl from public.clients where id = p_client;
  if cl.id is null or not private.is_workspace_admin(cl.workspace_id) or not private.can_read_client(cl.id) then
    raise exception 'Only the firm''s owner or an admin can share a client.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if not private.is_member_of(cl.workspace_id, p_grantee) then
    raise exception 'Choose someone at the firm.' using errcode = '22023', hint = 'access_not_member';
  end if;
  new_id := private.write_grant(cl.workspace_id, p_grantee, null, cl.id, p_ends_at, p_note, p_level);
  perform private.access_audit(cl.workspace_id, 'access.client_shared', null, cl.id, p_grantee,
    'Shared ' || cl.name || '''s team-only matters with ' || private.access_member_name(p_grantee) || case when p_level = 'viewer' then ' to view' else '' end
      || coalesce(' until ' || to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD'), ''),
    'access_grant', new_id,
    jsonb_build_object('ends_at', p_ends_at, 'level', p_level, 'self', p_grantee = (select auth.uid())));
  return new_id;
end;
$$;
revoke all on function public.share_client(uuid, uuid, timestamptz, text, text) from public, anon;
grant execute on function public.share_client(uuid, uuid, timestamptz, text, text) to authenticated, service_role;

-- Whether whoever is signed in may change this share: whoever may give it.
create function private.can_change_share(g public.access_grants)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_workspace_member(g.workspace_id)
    and case when g.matter_id is not null then private.can_decide_access(g.matter_id)
             else private.is_workspace_admin(g.workspace_id) and private.can_read_client(g.client_id) end;
$$;
revoke all on function private.can_change_share(public.access_grants) from public, anon;
grant execute on function private.can_change_share(public.access_grants) to authenticated, service_role;

-- Let somebody work on what they could view, or only view what they could work on. The share is replaced, so what they
-- could do and when stays on record; its last day and its note stay. Gives back the standing share's id.
create function public.set_share_level(p_grant uuid, p_level text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  g public.access_grants;
  what text;
  new_id uuid;
begin
  -- Locked, so of two changes at once the second sees what the first did.
  select * into g from public.access_grants x where x.id = p_grant for update;
  if g.id is null or not private.can_change_share(g) then
    raise exception 'Only the matter''s lead, or the firm''s owner or an admin, can change a share.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  -- One from before they left the firm and joined again opens nothing, and isn't brought back by changing it.
  if g.revoked_at is not null or (g.ends_at is not null and g.ends_at <= now()) or not exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id and wm.created_at <= g.created_at) then
    raise exception 'This share has changed or ended. Look at the list again.' using errcode = '22023', hint = 'access_decided';
  end if;
  if g.level = p_level then
    return g.id;
  end if;
  new_id := private.write_grant(g.workspace_id, g.grantee_id, g.matter_id, g.client_id, g.ends_at, g.note, p_level);
  what := coalesce((select m.name from public.matters m where m.id = g.matter_id),
                   (select c.name || '''s team-only matters' from public.clients c where c.id = g.client_id));
  perform private.access_audit(g.workspace_id, 'access.level_changed', g.matter_id,
    coalesce(g.client_id, (select m.client_id from public.matters m where m.id = g.matter_id)), g.grantee_id,
    case when p_level = 'viewer' then 'Changed ' || private.access_member_name(g.grantee_id) || '''s share of ' || what || ' to view only'
         else 'Let ' || private.access_member_name(g.grantee_id) || ' work on ' || what end,
    'access_grant', new_id, jsonb_build_object('from', g.level, 'level', p_level, 'ends_at', g.ends_at, 'replaces', g.id));
  return new_id;
end;
$$;
revoke all on function public.set_share_level(uuid, text) from public, anon;
grant execute on function public.set_share_level(uuid, text) to authenticated, service_role;

-- ───────────────────────────── 2. what's still theirs to do ─────────────────────────────
-- Open tasks, and deadlines they're responsible for, of somebody this share lets only view. Nobody else gets them by
-- itself. For whoever may change the share; anyone else gets no rows.
create function public.work_left_with_viewer(p_grant uuid)
returns table (kind text, id uuid, title text, due_on date, matter_id uuid, matter_name text)
language plpgsql stable security definer set search_path = '' as $$
declare
  g public.access_grants;
  c uuid;
  zone text;
begin
  select * into g from public.access_grants x where x.id = p_grant;
  if g.id is null or g.level <> 'viewer' or g.revoked_at is not null or not private.can_change_share(g) then
    return;
  end if;
  c := coalesce(g.client_id, (select m.client_id from public.matters m where m.id = g.matter_id));
  zone := (select w.timezone from public.workspaces w where w.id = g.workspace_id);
  return query
    select 'task', t.id, t.title, (t.due_at at time zone zone)::date, m.id, m.name
    from public.tasks t left join public.matters m on m.id = t.matter_id
    where t.workspace_id = g.workspace_id and t.assignee_id = g.grantee_id and t.completed_at is null and t.deleted_at is null
      and case when t.matter_id is null then t.client_id = c and private.member_views_client_only(g.grantee_id, c)
               else (m.id = g.matter_id or m.client_id = g.client_id) and private.member_views_only(g.grantee_id, m.id) end
    union all
    select 'deadline', e.id, e.title, private.deadline_due(e), m.id, m.name
    from public.events e join public.matters m on m.id = e.matter_id
    where e.workspace_id = g.workspace_id and e.kind = 'deadline' and coalesce(e.responsible_id, e.organizer_id) = g.grantee_id
      and e.done_at is null and e.deleted_at is null
      and (m.id = g.matter_id or m.client_id = g.client_id) and private.member_views_only(g.grantee_id, m.id)
    order by 1 desc, 4 nulls last, 3, 2;
end;
$$;
revoke all on function public.work_left_with_viewer(uuid) from public, anon;
grant execute on function public.work_left_with_viewer(uuid) to authenticated, service_role;

-- Gives tasks on that list to somebody who can open what they're on; the guard on tasks refuses somebody who'd only view
-- it. All of them or none. Returns how many changed hands.
create function public.give_work_left(p_grant uuid, p_to uuid, p_tasks uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  shut text;
  given integer;
begin
  if not exists (
    select 1 from public.access_grants g join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = p_to
    where g.id = p_grant and g.grantee_id <> p_to and private.can_change_share(g)) then
    raise exception 'Choose somebody else at the firm.' using errcode = '22023', hint = 'access_not_a_member';
  end if;
  -- A task on the client alone asks whether they can open the client: with every matter of its closed to them, they can't.
  select coalesce(w.matter_name, c.name) into shut
  from public.work_left_with_viewer(p_grant) w join public.tasks t on t.id = w.id left join public.clients c on c.id = t.client_id
  where w.kind = 'task' and w.id = any(p_tasks)
    and not case when w.matter_id is null then private.member_reads_client(p_to, t.client_id) else private.agreement_member_reads_matter(p_to, w.matter_id) end
  order by 1 limit 1;
  if shut is not null then
    raise exception '% can''t open %. Choose somebody who works on it.', private.access_member_name(p_to), shut using errcode = '22023', hint = 'access_cant_open';
  end if;
  update public.tasks t set assignee_id = p_to
  where t.id = any(p_tasks) and t.id in (select w.id from public.work_left_with_viewer(p_grant) w where w.kind = 'task');
  get diagnostics given = row_count;
  return given;
end;
$$;
revoke all on function public.give_work_left(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.give_work_left(uuid, uuid, uuid[]) to authenticated, service_role;

-- ───────────────────────────── 3. asking to work on it ─────────────────────────────
-- 20261224012310's. Writes one request, unless the member can already work on the matter or already asked.
create or replace function private.write_request(p_matter uuid, p_source text, p_from uuid, p_note text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  mt public.matters;
  new_id uuid;
  -- They can view it, and ask to work on it. A conflict check asks only for what they can't open.
  work boolean := p_source = 'link' and private.views_matter_only(p_matter);
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the access functions write a request.' using errcode = '42501';
  end if;
  select * into mt from public.matters where id = p_matter;
  if mt.id is null or not private.is_workspace_member(mt.workspace_id) or (private.can_read_matter(mt.id) and not work) then
    return;
  end if;
  if work then
    -- They had asked to open it, and somebody has shared it to view since. This asks for more, and is told anew.
    update public.access_requests set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid())
    where matter_id = mt.id and requester_id = (select auth.uid()) and status = 'pending' and not to_work;
  end if;
  insert into public.access_requests (workspace_id, requester_id, matter_id, source, from_matter_id, note, to_work)
  values (mt.workspace_id, (select auth.uid()), mt.id, p_source, p_from, nullif(btrim(coalesce(p_note, '')), ''), work)
  on conflict (matter_id, requester_id) where status = 'pending' do nothing
  returning id into new_id;
  if new_id is not null then
    perform private.access_audit(mt.workspace_id, 'access.requested', mt.id, mt.client_id, (select auth.uid()),
      private.access_member_name((select auth.uid())) || case when work then ' asked to work on ' else ' asked for access to ' end || mt.name, 'access_request', new_id,
      jsonb_build_object('source', p_source, 'to_work', work));
  end if;
end;
$$;

-- 20261224012310's, with the level. Approve or decline, in one call. Returns what approving did: 'shared', 'team',
-- 'already', or 'declined'.
create function public.decide_access_request(
  p_request uuid, p_approve boolean, p_ends_at timestamptz default null, p_note text default null,
  p_level text default 'member'
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.access_requests;
  mt public.matters;
  result text;
  new_grant uuid;
  who text;
begin
  -- Locked, so two clicks make one decision.
  select * into r from public.access_requests where id = p_request for update;
  if r.id is null or not private.can_decide_access(r.matter_id) then
    raise exception 'Only the matter''s lead, or the firm''s owner or an admin, can answer this request.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if r.status <> 'pending' then
    raise exception 'This request has already been answered.' using errcode = '22023', hint = 'access_decided';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023', hint = 'access_note_long';
  end if;
  select * into mt from public.matters where id = r.matter_id;
  who := private.access_member_name(r.requester_id);
  if p_approve and not exists (select 1 from public.workspace_members wm where wm.workspace_id = mt.workspace_id and wm.user_id = r.requester_id) then
    raise exception 'They''re no longer at the firm.' using errcode = '22023', hint = 'access_not_member';
  end if;
  if p_approve and p_level = 'viewer' and r.to_work then
    raise exception 'They can already view it. Let them work on it, or decline.' using errcode = '22023', hint = 'access_views_already';
  end if;
  if p_approve and p_level = 'viewer' and mt.access = 'walled' then
    raise exception 'A walled matter isn''t shared to view. Add them to its team, or decline.' using errcode = '22023', hint = 'access_walled';
  end if;
  if not p_approve then
    update public.access_requests
    set status = 'declined', decided_at = now(), decided_by = (select auth.uid()), decision_note = nullif(btrim(coalesce(p_note, '')), '')
    where id = r.id;
    perform private.access_audit(mt.workspace_id, 'access.declined', mt.id, mt.client_id, r.requester_id,
      'Declined ' || who || case when r.to_work then '''s request to work on ' else '''s request for ' end || mt.name, 'access_request', r.id, '{}'::jsonb);
    return 'declined';
  end if;

  if mt.access = 'open' or exists (select 1 from public.matter_team t where t.matter_id = mt.id and t.user_id = r.requester_id) then
    result := 'already';
  elsif mt.access = 'walled' then
    if p_ends_at is not null then
      raise exception 'A walled matter''s team has no end date. Add them without one, or decline.' using errcode = '22023', hint = 'access_walled_end';
    end if;
    insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by)
    values (mt.id, mt.workspace_id, r.requester_id, 'member', (select auth.uid()));
    result := 'team';
  else
    new_grant := private.write_grant(mt.workspace_id, r.requester_id, mt.id, null, p_ends_at, p_note, p_level, r.id);
    result := 'shared';
  end if;
  update public.access_requests
  set status = 'approved', outcome = result, grant_id = new_grant, decided_at = now(), decided_by = (select auth.uid()),
      decision_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = r.id;
  perform private.access_audit(mt.workspace_id, 'access.approved', mt.id, mt.client_id, r.requester_id,
    'Approved ' || who || case when r.to_work then '''s request to work on ' else '''s request for ' end || mt.name
      || case result when 'team' then ' (added to the team)' when 'already' then ' (they could already open it)'
           else case when p_level = 'viewer' then ' to view' else '' end || coalesce(' until ' || to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD'), '') end,
    'access_request', r.id, jsonb_build_object('outcome', result, 'grant_id', new_grant, 'ends_at', p_ends_at,
      'level', case when result = 'shared' then p_level end, 'to_work', r.to_work));
  return result;
end;
$$;
revoke all on function public.decide_access_request(uuid, boolean, timestamptz, text, text) from public, anon;
grant execute on function public.decide_access_request(uuid, boolean, timestamptz, text, text) to authenticated, service_role;

-- 20261228001018's, for somebody who could view the matter all along too.
create or replace function private.notify_access_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  opened_by uuid := new.decided_by;
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id)
    select new.workspace_id, who, 'access_request', 'matter', new.matter_id, new.id, new.requester_id
    from private.access_answerers(new.matter_id) who
    where who <> new.requester_id;
    return null;
  end if;

  update public.notifications n set read_at = now()
  where n.access_request_id = new.id and n.kind = 'access_request' and n.read_at is null;
  if new.status not in ('approved', 'declined') or new.decided_by = new.requester_id
     or exists (select 1 from public.matter_team t where t.matter_id = new.matter_id and t.user_id = new.requester_id) then
    return null;
  end if;
  -- A colleague shared it, or the client's matters, while they waited: that notice says so, and until when. Somebody who
  -- asked to work on it heard of the share they view it by before they asked, so only one to work on it counts.
  if new.grant_id is null and private.agreement_member_reads_matter(new.requester_id, new.matter_id) and exists (
    select 1 from public.notifications n join public.access_grants g on g.id = n.access_grant_id
    join public.matters m on m.id = new.matter_id
    where n.user_id = new.requester_id and g.revoked_at is null and (g.ends_at is null or now() < g.ends_at)
      and (g.level = 'member' or not new.to_work) and (g.matter_id = m.id or g.client_id = m.client_id)) then
    return null;
  end if;
  -- Declined, and by now they work on it some other way: there's nothing to say.
  if new.to_work and new.status = 'declined' and private.agreement_member_reads_matter(new.requester_id, new.matter_id)
     and not private.member_views_only(new.requester_id, new.matter_id) then
    return null;
  end if;
  if new.status = 'declined' and not new.to_work then
    -- Shared with them while they waited: by whoever did. Null when they can open it some other way.
    opened_by := (
      select g.granted_by from public.access_grants g join public.matters m on m.id = new.matter_id
      where g.grantee_id = new.requester_id and g.revoked_at is null and (g.ends_at is null or now() < g.ends_at)
        and (g.matter_id = m.id or g.client_id = m.client_id)
      order by g.created_at desc, g.id desc limit 1);
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, access_request_id, actor_id)
  select new.workspace_id, wm.user_id, 'access_answer', told.object, told.matter, new.id, told.by
  from public.workspace_members wm
  -- Nothing of it on a declined one, unless they can open it.
  left join (select 'matter' as object, new.matter_id as matter, opened_by as by) told
    on new.status = 'approved' or private.agreement_member_reads_matter(new.requester_id, new.matter_id)
  where wm.workspace_id = new.workspace_id and wm.user_id = new.requester_id and not exists (
    select 1 from public.notification_preferences p where p.workspace_id = wm.workspace_id and p.user_id = wm.user_id and not p.assignments);
  return null;
end;
$$;

-- ───────────────────────────── 4. merging two clients ─────────────────────────────
-- 20261228000220's, and somebody's share to work on something doesn't give way to one to view it.
create or replace function private.move_client_rows(gone uuid, keep uuid, moved uuid[], by_whom uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t text;
  shared record;
begin
  if not private.merging('client', gone, keep) then
    raise exception 'A client''s records move only as it''s merged.' using errcode = '42501';
  end if;
  -- Updates before promises (a promise is kept by an update to the same client).
  for t in select u.name from unnest(array[
    'events', 'meeting_sessions', 'invoices', 'time_entries', 'expenses', 'client_updates', 'client_promises',
    'intake_inquiries', 'intake_assumptions', 'intake_reviews', 'case_theory_versions', 'release_requests',
    'workflow_runs', 'workflow_proposals', 'workflow_jobs', 'workflow_events', 'profile_requests', 'intake_links'
  ]) with ordinality as u (name, at) order by u.at loop
    execute format('update public.%I set client_id = $1 where client_id = $2', t) using keep, gone;
  end loop;

  delete from public.name_aliases a
  where a.client_id = gone and exists (select 1 from public.name_aliases k where k.client_id = keep and k.alias_folded = a.alias_folded);
  update public.name_aliases set client_id = keep where client_id = gone;

  -- Someone the client was shared with keeps the matters that share showed them, and gets none of the kept client's. A
  -- share of the matter itself gives way to it when it's from before they last joined the firm, when it only lets them
  -- view and this one lets them work, or when it lets them do the same and ends sooner.
  update public.access_grants o set revoked_at = now(), revoked_by = by_whom
  from public.access_grants g join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
  where g.client_id = gone and g.revoked_at is null and (g.ends_at is null or g.ends_at > now()) and g.created_at >= wm.created_at
    and o.matter_id = any (moved) and o.grantee_id = g.grantee_id and o.revoked_at is null
    and (o.created_at < wm.created_at or (o.level = 'viewer' and g.level = 'member')
      or (o.level = g.level and o.ends_at is not null and (g.ends_at is null or o.ends_at < g.ends_at)));
  for shared in
    insert into public.access_grants (workspace_id, grantee_id, matter_id, level, ends_at, note, granted_by, created_at)
    select g.workspace_id, g.grantee_id, m.id, g.level, g.ends_at, g.note, g.granted_by, g.created_at
    from public.access_grants g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
    -- An open one too: it may be made its team's later. A wall was never opened by a share.
    join public.matters m on m.id = any (moved) and m.access <> 'walled'
    where g.client_id = gone and g.revoked_at is null and (g.ends_at is null or g.ends_at > now()) and g.created_at >= wm.created_at
      and not exists (select 1 from public.access_grants o where o.matter_id = m.id and o.grantee_id = g.grantee_id and o.revoked_at is null)
    returning id, workspace_id, matter_id, grantee_id, ends_at
  loop
    perform private.access_audit(shared.workspace_id, 'access.shared', shared.matter_id, keep, shared.grantee_id,
      'Kept a matter shared with ' || private.access_member_name(shared.grantee_id) || ' as its client was merged',
      'access_grant', shared.id, jsonb_build_object('ends_at', shared.ends_at, 'merged', gone));
  end loop;
  update public.access_grants set revoked_at = now(), revoked_by = by_whom where client_id = gone and revoked_at is null;
  update public.access_grants set client_id = keep where client_id = gone;

  -- Each matter that moves is billed as it was. Where both clients have a rate for someone, the merged client's becomes
  -- the rate of each matter that came with it (from before the matter's own first rate, since a matter's own always
  -- won), and so does the firm's from before the merged client's first. Where only the merged one has, it's the client's.
  insert into public.billing_rates (workspace_id, timekeeper_id, matter_id, rate_cents, effective_from, created_by, created_at)
  select r.workspace_id, r.timekeeper_id, m.id, r.rate_cents, r.effective_from, r.created_by, r.created_at
  from public.billing_rates r cross join unnest(moved) as m (id)
  where r.client_id = gone
    and exists (select 1 from public.billing_rates k where k.client_id = keep and k.timekeeper_id = r.timekeeper_id)
    and not exists (select 1 from public.billing_rates o where o.matter_id = m.id and o.timekeeper_id = r.timekeeper_id and o.effective_from <= r.effective_from)
  on conflict on constraint billing_rates_one do nothing;
  insert into public.billing_rates (workspace_id, timekeeper_id, matter_id, rate_cents, effective_from, created_by, created_at)
  select d.workspace_id, d.timekeeper_id, m.id, d.rate_cents, d.effective_from, d.created_by, d.created_at
  from public.billing_rates d
  join (select r.workspace_id, r.timekeeper_id, min(r.effective_from) as starts from public.billing_rates r
        where r.client_id = gone group by r.workspace_id, r.timekeeper_id) g
    on g.workspace_id = d.workspace_id and g.timekeeper_id = d.timekeeper_id and d.effective_from < g.starts
  cross join unnest(moved) as m (id)
  where d.client_id is null and d.matter_id is null
    and exists (select 1 from public.billing_rates k where k.client_id = keep and k.timekeeper_id = d.timekeeper_id)
    and not exists (select 1 from public.billing_rates o where o.matter_id = m.id and o.timekeeper_id = d.timekeeper_id and o.effective_from <= d.effective_from)
  on conflict on constraint billing_rates_one do nothing;
  delete from public.billing_rates r
  where r.client_id = gone and exists (select 1 from public.billing_rates k where k.client_id = keep and k.timekeeper_id = r.timekeeper_id);
  update public.billing_rates set client_id = keep where client_id = gone;
end;
$$;
