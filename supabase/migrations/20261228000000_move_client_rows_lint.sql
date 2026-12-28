-- `supabase db lint` failed CI on `private.move_client_rows` (20261224012910): the checker read the `foreach ... in array
-- array[...]` list of tables as one value and looked for a table named by the whole list. The function ran correctly.
-- It is recreated here unchanged but for that loop, which now reads the same names, in the same order, from a query.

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
    'workflow_runs', 'workflow_proposals', 'workflow_jobs', 'workflow_events', 'profile_requests'
  ]) with ordinality as u (name, at) order by u.at loop
    execute format('update public.%I set client_id = $1 where client_id = $2', t) using keep, gone;
  end loop;

  delete from public.name_aliases a
  where a.client_id = gone and exists (select 1 from public.name_aliases k where k.client_id = keep and k.alias_folded = a.alias_folded);
  update public.name_aliases set client_id = keep where client_id = gone;

  -- Someone the client was shared with keeps the matters that share showed them, and gets none of the kept client's. A
  -- share of the matter itself that ends sooner, or from before they last joined the firm, gives way to it.
  update public.access_grants o set revoked_at = now(), revoked_by = by_whom
  from public.access_grants g join public.workspace_members wm on wm.workspace_id = g.workspace_id and wm.user_id = g.grantee_id
  where g.client_id = gone and g.revoked_at is null and (g.ends_at is null or g.ends_at > now()) and g.created_at >= wm.created_at
    and o.matter_id = any (moved) and o.grantee_id = g.grantee_id and o.revoked_at is null
    and (o.created_at < wm.created_at or (o.ends_at is not null and (g.ends_at is null or o.ends_at < g.ends_at)));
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
revoke all on function private.move_client_rows(uuid, uuid, uuid[], uuid) from public, anon;
grant execute on function private.move_client_rows(uuid, uuid, uuid[], uuid) to authenticated, service_role;
