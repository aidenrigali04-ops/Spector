-- Firm setup, slice 4: shares and access requests. No AI: people grant, ask and decide.
--
-- 1. A share gives one firm member a team-only matter, or every team-only matter of a client (those opened later
--    too), until an end date or until someone revokes it. private.can_read_matter is still the one read rule: it now
--    also lets a live share read the matter, and compares the time, so a share ends the moment its date passes with
--    nothing having to run. A walled matter is never shared: its team keeps it (add them to the team instead), and a
--    matter walled after a share stops reading through it. An open matter needs no share. The only level is member,
--    which reads and works on the matter as its team does; a view-only level waits for a later slice, because it
--    needs every module's write rules.
-- 2. A member asks for a matter from a link they were sent, or from a conflict result whose matches sit on matters
--    they can't open. Asking never says whether a matter exists or which matters a search found: the request is
--    made only when there is one, and the answer is the same either way. The matter's lead (its team lead, its lead
--    attorney, or the firm's owner or an admin who can open it) approves or declines in one click. Approving shares a
--    team-only matter, adds the member to a walled matter's team (no end date: the team is the wall), and does nothing
--    for an open one.
-- 3. An owner or admin records an access review: who reviewed which grants, and when.
-- 4. Every share, revoke, request, decision and review is on the audit log. Nothing here notifies anyone yet.

-- ───────────────────────────── 1. shares ─────────────────────────────
create table public.access_grants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  grantee_id uuid not null references auth.users (id) on delete cascade,
  matter_id uuid,
  client_id uuid,
  level text not null default 'member' check (level in ('member')),
  ends_at timestamptz,
  note text check (note is null or length(note) between 1 and 500),
  granted_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id),
  check ((matter_id is null) <> (client_id is null)),
  check (ends_at is null or ends_at > created_at),
  check ((revoked_at is null) = (revoked_by is null)),
  unique (id, workspace_id),
  -- Not tied to the roster (removing a member never cascades into the firm's records): the read rule joins the
  -- roster, so leaving ends every share at once, and live_grant counts only shares made since they last joined.
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);
-- One standing share per person and matter or client; a new one replaces it (share_matter, share_client).
create unique index access_grants_matter_live_idx on public.access_grants (matter_id, grantee_id)
  where revoked_at is null and matter_id is not null;
create unique index access_grants_client_live_idx on public.access_grants (client_id, grantee_id)
  where revoked_at is null and client_id is not null;
create index access_grants_grantee_idx on public.access_grants (grantee_id) where revoked_at is null;
create index access_grants_workspace_idx on public.access_grants (workspace_id, created_at desc);
create index access_grants_matter_idx on public.access_grants (matter_id, workspace_id) where matter_id is not null;
create index access_grants_client_idx on public.access_grants (client_id, workspace_id) where client_id is not null;
create index access_grants_granted_by_idx on public.access_grants (granted_by);
create index access_grants_revoked_by_idx on public.access_grants (revoked_by) where revoked_by is not null;

-- A live share of the matter, or of its client, for this member, made since they last joined the firm: someone
-- removed and invited back starts with none.
create or replace function private.live_grant(m uuid, c uuid, who uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.access_grants g
    join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
    where g.grantee_id = who and g.revoked_at is null and g.created_at >= wm.created_at
      and (g.ends_at is null or now() < g.ends_at)
      and (g.matter_id = m or g.client_id = c)
  );
$$;
revoke all on function private.live_grant(uuid, uuid, uuid) from public, anon;
grant execute on function private.live_grant(uuid, uuid, uuid) to authenticated, service_role;

-- The one read rule (20261224003601's), plus a live share of a team matter. Walled matters stay with their team.
create or replace function private.can_read_matter(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.matters x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = m
      and (
        x.access = 'open'
        or exists (select 1 from public.matter_team t where t.matter_id = x.id and t.user_id = wm.user_id)
        or (x.access = 'team' and wm.role in ('owner', 'admin'))
        or (x.access = 'team' and private.live_cover(x.id, wm.user_id) is not null)
        or (x.access = 'team' and private.live_grant(x.id, x.client_id, wm.user_id))
      )
  );
$$;

-- Who answers for a matter's access: whoever manages it (its team lead, or the firm's owner or an admin who can
-- read it), or its lead attorney.
create or replace function private.can_decide_access(m uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_manage_matter(m) or (
    private.can_read_matter(m)
    and exists (select 1 from public.matters x where x.id = m and x.lead_id = (select auth.uid()))
  );
$$;
revoke all on function private.can_decide_access(uuid) from public, anon;
grant execute on function private.can_decide_access(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. requests ─────────────────────────────
create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  requester_id uuid not null references auth.users (id) on delete cascade,
  matter_id uuid not null,
  source text not null check (source in ('link', 'conflict')),
  -- The matter whose conflict search found it (a conflict request only).
  from_matter_id uuid references public.matters (id) on delete set null,
  note text check (note is null or length(note) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  -- What approving did: shared it, added them to a walled matter's team, or nothing (it was open, or they were in).
  outcome text check (outcome in ('shared', 'team', 'already')),
  grant_id uuid references public.access_grants (id) on delete set null,
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) between 1 and 500),
  created_at timestamptz not null default now(),
  check ((status = 'pending') = (decided_at is null)),
  check ((decided_at is null) = (decided_by is null)),
  check ((status = 'approved') = (outcome is not null)),
  check (source = 'conflict' or from_matter_id is null),
  unique (id, workspace_id),
  foreign key (matter_id, workspace_id) references public.matters (id, workspace_id) on delete cascade
);
create unique index access_requests_pending_idx on public.access_requests (matter_id, requester_id) where status = 'pending';
create index access_requests_matter_idx on public.access_requests (matter_id, workspace_id, created_at desc);
-- Requester first: it covers the requester's foreign key as well as "my requests".
create index access_requests_requester_idx on public.access_requests (requester_id, workspace_id, created_at desc);
create index access_requests_workspace_idx on public.access_requests (workspace_id, created_at);
create index access_requests_from_matter_idx on public.access_requests (from_matter_id) where from_matter_id is not null;
create index access_requests_grant_idx on public.access_requests (grant_id) where grant_id is not null;
create index access_requests_decided_by_idx on public.access_requests (decided_by) where decided_by is not null;

-- ───────────────────────────── 3. reviews ─────────────────────────────
create table public.access_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  reviewed_by uuid not null references auth.users (id),
  reviewed_at timestamptz not null default now(),
  -- How many grants (team places, shares and covers) the reviewer could see.
  grant_count integer not null check (grant_count >= 0),
  note text check (note is null or length(note) between 1 and 500)
);
create index access_reviews_workspace_idx on public.access_reviews (workspace_id, reviewed_at desc);
create index access_reviews_reviewed_by_idx on public.access_reviews (reviewed_by);

-- ───────────────────────────── 4. who reads what ─────────────────────────────
alter table public.access_grants enable row level security;
alter table public.access_requests enable row level security;
alter table public.access_reviews enable row level security;
revoke all on public.access_grants, public.access_requests, public.access_reviews from anon, authenticated;
grant select on public.access_grants, public.access_requests, public.access_reviews to authenticated;
grant all on public.access_grants, public.access_requests, public.access_reviews to service_role;

-- A share: its member, whoever granted it, the matter's deciders, and the firm's owner and admins (a matter share
-- only while they can read the matter).
create policy access_grants_select on public.access_grants for select to authenticated using (
  (select private.is_workspace_member(workspace_id)) and (
    grantee_id = (select auth.uid())
    or granted_by = (select auth.uid())
    or (matter_id is not null and (select private.can_decide_access(matter_id)))
    or ((select private.is_workspace_admin(workspace_id)) and (matter_id is null or (select private.can_read_matter(matter_id))))
  )
);
-- A request: who asked, and whoever answers for the matter.
create policy access_requests_select on public.access_requests for select to authenticated using (
  (select private.is_workspace_member(workspace_id)) and (
    requester_id = (select auth.uid()) or (select private.can_decide_access(matter_id))
  )
);
create policy access_reviews_select on public.access_reviews for select to authenticated
  using ((select private.is_workspace_admin(workspace_id)));

-- ───────────────────────────── 5. the trail ─────────────────────────────
-- Security invoker, and refused to members: only the functions below (security definer) write it.
create or replace function private.access_audit(
  ws uuid, act text, m uuid, c uuid, subject uuid, said text, target text, target_id uuid, extra jsonb
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the access functions write the access trail.' using errcode = '42501';
  end if;
  insert into public.audit_events (workspace_id, actor_id, action, matter_id, client_id, subject_user_id, summary, target_type, target_id, detail)
  values (ws, (select auth.uid()), act, m, c, subject, left(said, 500), target, target_id::text, coalesce(extra, '{}'::jsonb));
end;
$$;
revoke all on function private.access_audit(uuid, text, uuid, uuid, uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function private.access_audit(uuid, text, uuid, uuid, uuid, text, text, uuid, jsonb) to authenticated, service_role;

create or replace function private.access_member_name(u uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = u), 'a former member');
$$;
revoke all on function private.access_member_name(uuid) from public, anon;
grant execute on function private.access_member_name(uuid) to authenticated, service_role;

-- ───────────────────────────── 6. sharing ─────────────────────────────
-- Writes a share, replacing the member's standing one on the same matter or client.
create or replace function private.write_grant(
  ws uuid, p_grantee uuid, p_matter uuid, p_client uuid, p_ends_at timestamptz, p_note text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  new_id uuid;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the access functions write a share.' using errcode = '42501';
  end if;
  if p_ends_at is not null and p_ends_at <= now() then
    raise exception 'Choose an end date in the future.' using errcode = '22023', hint = 'access_end_past';
  end if;
  update public.access_grants g set revoked_at = now(), revoked_by = me
  where g.grantee_id = p_grantee and g.revoked_at is null
    and ((p_matter is not null and g.matter_id = p_matter) or (p_client is not null and g.client_id = p_client));
  insert into public.access_grants (workspace_id, grantee_id, matter_id, client_id, ends_at, note, granted_by)
  values (ws, p_grantee, p_matter, p_client, p_ends_at, nullif(btrim(coalesce(p_note, '')), ''), me)
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function private.write_grant(uuid, uuid, uuid, uuid, timestamptz, text) from public, anon;
grant execute on function private.write_grant(uuid, uuid, uuid, uuid, timestamptz, text) to authenticated, service_role;

-- Share a team-only matter with a firm member, until a date or until revoked.
create or replace function public.share_matter(p_matter uuid, p_grantee uuid, p_ends_at timestamptz default null, p_note text default null)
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
  new_id := private.write_grant(mt.workspace_id, p_grantee, mt.id, null, p_ends_at, p_note);
  perform private.access_audit(mt.workspace_id, 'access.shared', mt.id, mt.client_id, p_grantee,
    'Shared ' || mt.name || ' with ' || private.access_member_name(p_grantee)
      || coalesce(' until ' || to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD'), ''),
    'access_grant', new_id,
    jsonb_build_object('ends_at', p_ends_at, 'self', p_grantee = (select auth.uid())));
  return new_id;
end;
$$;
revoke all on function public.share_matter(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.share_matter(uuid, uuid, timestamptz, text) to authenticated, service_role;

-- Share every team-only matter of a client (those opened later too). The firm's owner or an admin.
create or replace function public.share_client(p_client uuid, p_grantee uuid, p_ends_at timestamptz default null, p_note text default null)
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
  new_id := private.write_grant(cl.workspace_id, p_grantee, null, cl.id, p_ends_at, p_note);
  perform private.access_audit(cl.workspace_id, 'access.client_shared', null, cl.id, p_grantee,
    'Shared ' || cl.name || '''s team-only matters with ' || private.access_member_name(p_grantee)
      || coalesce(' until ' || to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD'), ''),
    'access_grant', new_id,
    jsonb_build_object('ends_at', p_ends_at, 'self', p_grantee = (select auth.uid())));
  return new_id;
end;
$$;
revoke all on function public.share_client(uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.share_client(uuid, uuid, timestamptz, text) to authenticated, service_role;

-- End a share now: whoever granted it, the matter's deciders, or for a client share the firm's owner or an admin.
create or replace function public.revoke_access_grant(p_grant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  g public.access_grants;
begin
  select * into g from public.access_grants where id = p_grant;
  if g.id is null or not private.is_workspace_member(g.workspace_id) or not (
    g.granted_by = (select auth.uid())
    or (g.matter_id is not null and private.can_decide_access(g.matter_id))
    or (g.client_id is not null and private.is_workspace_admin(g.workspace_id))
  ) then
    raise exception 'Only whoever shared it, the matter''s lead, or the firm''s owner or an admin can end a share.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if g.revoked_at is not null then
    return;
  end if;
  update public.access_grants set revoked_at = now(), revoked_by = (select auth.uid()) where id = g.id;
  perform private.access_audit(g.workspace_id, 'access.revoked', g.matter_id, g.client_id, g.grantee_id,
    'Ended ' || private.access_member_name(g.grantee_id) || '''s share', 'access_grant', g.id,
    jsonb_build_object('ends_at', g.ends_at));
end;
$$;
revoke all on function public.revoke_access_grant(uuid) from public, anon;
grant execute on function public.revoke_access_grant(uuid) to authenticated, service_role;

-- ───────────────────────────── 7. asking ─────────────────────────────
-- Writes one request, unless the member can already read the matter or already asked.
create or replace function private.write_request(p_matter uuid, p_source text, p_from uuid, p_note text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  mt public.matters;
  new_id uuid;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Only the access functions write a request.' using errcode = '42501';
  end if;
  select * into mt from public.matters where id = p_matter;
  if mt.id is null or not private.is_workspace_member(mt.workspace_id) or private.can_read_matter(mt.id) then
    return;
  end if;
  insert into public.access_requests (workspace_id, requester_id, matter_id, source, from_matter_id, note)
  values (mt.workspace_id, (select auth.uid()), mt.id, p_source, p_from, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (matter_id, requester_id) where status = 'pending' do nothing
  returning id into new_id;
  if new_id is not null then
    perform private.access_audit(mt.workspace_id, 'access.requested', mt.id, mt.client_id, (select auth.uid()),
      private.access_member_name((select auth.uid())) || ' asked for access to ' || mt.name, 'access_request', new_id,
      jsonb_build_object('source', p_source));
  end if;
end;
$$;
revoke all on function private.write_request(uuid, text, uuid, text) from public, anon;
grant execute on function private.write_request(uuid, text, uuid, text) to authenticated, service_role;

-- Ask for a matter from a link. Says nothing back: whether the matter exists, is another firm's, or is already
-- open to the caller, the answer is the same.
create or replace function public.request_matter_access(p_matter uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_note is not null and length(p_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023', hint = 'access_note_long';
  end if;
  perform private.write_request(p_matter, 'link', null, p_note);
end;
$$;
revoke all on function public.request_matter_access(uuid, text) from public, anon;
grant execute on function public.request_matter_access(uuid, text) to authenticated, service_role;

-- Ask for every matter a conflict search found that the caller can't open, each from its own lead. The caller
-- must read the searched matter; they never learn which matters, or how many, were asked about.
create or replace function public.request_access_from_conflicts(p_matter uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  hit uuid;
begin
  if not private.can_read_matter(p_matter) then
    raise exception 'This matter isn''t available.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023', hint = 'access_note_long';
  end if;
  for hit in
    select distinct e.hit_matter_id from public.conflict_evidence e
    where e.matter_id = p_matter and e.hit_matter_id is not null and e.hit_matter_id <> p_matter
  loop
    perform private.write_request(hit, 'conflict', p_matter, p_note);
  end loop;
end;
$$;
revoke all on function public.request_access_from_conflicts(uuid, text) from public, anon;
grant execute on function public.request_access_from_conflicts(uuid, text) to authenticated, service_role;

-- The member who asked takes it back while it waits.
create or replace function public.withdraw_access_request(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.access_requests;
begin
  select * into r from public.access_requests where id = p_request;
  if r.id is null or r.requester_id <> (select auth.uid()) then
    raise exception 'Only who asked can take a request back.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if r.status <> 'pending' then
    raise exception 'This request has been answered.' using errcode = '22023', hint = 'access_decided';
  end if;
  update public.access_requests set status = 'withdrawn', decided_at = now(), decided_by = (select auth.uid()) where id = r.id;
end;
$$;
revoke all on function public.withdraw_access_request(uuid) from public, anon;
grant execute on function public.withdraw_access_request(uuid) to authenticated, service_role;

-- Approve or decline, in one call. Returns what approving did: 'shared', 'team', 'already', or 'declined'.
create or replace function public.decide_access_request(
  p_request uuid, p_approve boolean, p_ends_at timestamptz default null, p_note text default null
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
  if not p_approve then
    update public.access_requests
    set status = 'declined', decided_at = now(), decided_by = (select auth.uid()), decision_note = nullif(btrim(coalesce(p_note, '')), '')
    where id = r.id;
    perform private.access_audit(mt.workspace_id, 'access.declined', mt.id, mt.client_id, r.requester_id,
      'Declined ' || who || '''s request for ' || mt.name, 'access_request', r.id, '{}'::jsonb);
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
    new_grant := private.write_grant(mt.workspace_id, r.requester_id, mt.id, null, p_ends_at, p_note);
    result := 'shared';
  end if;
  update public.access_requests
  set status = 'approved', outcome = result, grant_id = new_grant, decided_at = now(), decided_by = (select auth.uid()),
      decision_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = r.id;
  perform private.access_audit(mt.workspace_id, 'access.approved', mt.id, mt.client_id, r.requester_id,
    'Approved ' || who || '''s request for ' || mt.name
      || case result when 'team' then ' (added to the team)' when 'already' then ' (they could already open it)'
           else coalesce(' until ' || to_char(p_ends_at at time zone 'UTC', 'YYYY-MM-DD'), '') end,
    'access_request', r.id, jsonb_build_object('outcome', result, 'grant_id', new_grant, 'ends_at', p_ends_at));
  return result;
end;
$$;
revoke all on function public.decide_access_request(uuid, boolean, timestamptz, text) from public, anon;
grant execute on function public.decide_access_request(uuid, boolean, timestamptz, text) to authenticated, service_role;

-- ───────────────────────────── 8. reviewing ─────────────────────────────
-- An owner or admin confirms the grants they've looked at. The count is what they can see now.
create or replace function public.record_access_review(p_workspace uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  n integer;
  new_id uuid;
begin
  if not private.is_workspace_admin(p_workspace) then
    raise exception 'Only the firm''s owner or an admin can record an access review.' using errcode = '42501', hint = 'access_not_allowed';
  end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = '22023', hint = 'access_note_long';
  end if;
  select
    (select count(*) from public.matter_team t join public.matters m on m.id = t.matter_id
     where m.workspace_id = p_workspace and private.can_read_matter(m.id))
    + (select count(*) from public.access_grants g
       where g.workspace_id = p_workspace and g.revoked_at is null and (g.ends_at is null or now() < g.ends_at)
         and (g.matter_id is null or private.can_read_matter(g.matter_id)))
    + (select count(*) from public.covers c
       where c.workspace_id = p_workspace and c.ended_at is null and now() < c.expires_at)
  into n;
  insert into public.access_reviews (workspace_id, reviewed_by, grant_count, note)
  values (p_workspace, (select auth.uid()), n, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into new_id;
  perform private.access_audit(p_workspace, 'access.reviewed', null, null, null,
    'Reviewed ' || n || ' grants', 'access_review', new_id, jsonb_build_object('grant_count', n));
  return new_id;
end;
$$;
revoke all on function public.record_access_review(uuid, text) from public, anon;
grant execute on function public.record_access_review(uuid, text) to authenticated, service_role;
