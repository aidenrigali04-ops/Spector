-- M1 Clients and matters: a merge moves everything, as its sheet says it does.
--
-- merge_records (20261224001100) moved a client's matters, people, parties, activities, tasks, documents and email. What
-- a client has gained since (calendar events, meetings, invoices, time, expenses, promises, inquiries, rates, shares,
-- other names) now moves with them.
--
-- 1. merged_to and decided_by: the record a merged one ended up in, and the one whose matters decide who sees it.
-- 2. A merged record is seen by whoever sees the one it went into.
-- 3. What a merge has to be let do: an invoice's client changes only in one, and a promise isn't checked again by one.
-- 4. move_client_rows, move_person_rows and keep_merged_name: the rest of what points at a client or a person.
-- 5. merge_readers and merge_opens: who could open the one record, against who can open each today. A wall stops it, and
--    whoever is merging isn't told of one they can't see.
-- 6. merge_records does all of this, and merge_effects tells the sheet before anything changes.
-- 7. A client can have more than one inquiry, since two leads can become one. A consultation booked with someone who
--    can't open the client any more is theirs all the same.
-- 8. What a wall hides stays hidden: a matter's rates, and the audit lines about a person only walled matters know.
-- 9. What's saved from a page left open on a merged client goes on the client it went into.
-- 10. Records left on clients and people merged before today go where they'd go now.
--
-- A new table with a key to clients or people belongs in 4: packages/db/test/merge-moves.test.ts fails until it's there.

-- ───────────────────────────── 1. merged_to ─────────────────────────────
-- Where a merged record's things are now: the record it was merged into, or the one that was merged into since, and so
-- on, each merge no earlier than the last. A record that was never merged is its own answer.
create or replace function private.merged_to(kind text, rec uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  at_id uuid := rec;
  step public.record_merges;
  taken uuid[] := '{}';
begin
  select * into step from public.record_merges r
  where r.object = kind and r.merged_id = rec order by r.merged_at desc, r.id desc limit 1;
  while step.id is not null loop
    at_id := step.kept_id;
    taken := taken || step.id;
    select * into step from public.record_merges r
    where r.object = kind and r.merged_id = at_id and r.merged_at >= step.merged_at and r.id <> all (taken)
    order by r.merged_at, r.id limit 1;
  end loop;
  return at_id;
end;
$$;
revoke all on function private.merged_to(text, uuid) from public, anon;
grant execute on function private.merged_to(text, uuid) to authenticated, service_role;

-- Matters decide who sees a client, and a person with no client. Did any leave the merged record as it was merged?
alter table public.record_merges add column matters_left boolean not null default false;
update public.record_merges set matters_left = coalesce((moved ->> case object when 'client' then 'matters' else 'parties' end)::integer, 0) > 0;

-- The record whose matters decide who sees this one. Itself, while it has any (a person: a client, or a matter they're a
-- party to), and where it was never merged. A merged record's are the ones where its things went, and so on from there.
-- One that was restored is behind them still if any of its own left it; a lead that never had any is the firm's again.
create or replace function private.decided_by(kind text, rec uuid)
returns uuid language plpgsql stable security invoker set search_path = '' as $$
declare
  at_id uuid := rec;
  next_id uuid;
  been uuid[] := '{}';
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what decides who sees a record' using errcode = 'insufficient_privilege';
  end if;
  loop
    if kind = 'client' then
      exit when exists (select 1 from public.matters m where m.client_id = at_id);
    else
      exit when exists (select 1 from public.people p where p.id = at_id and p.client_id is not null)
        or exists (select 1 from public.matter_parties mp where mp.person_id = at_id);
    end if;
    exit when not exists (
      select 1 from public.record_merges r
      where r.object = kind and r.merged_id = at_id
        and (r.matters_left
             or exists (select 1 from public.clients c where decided_by.kind = 'client' and c.id = at_id and c.deleted_at is not null)
             or exists (select 1 from public.people p where decided_by.kind = 'person' and p.id = at_id and p.deleted_at is not null)));
    been := been || at_id;
    next_id := private.merged_to(kind, at_id);
    -- Merged, restored, and merged back the other way.
    exit when next_id = any (been);
    at_id := next_id;
  end loop;
  return at_id;
end;
$$;
revoke all on function private.decided_by(text, uuid) from public, anon;
grant execute on function private.decided_by(text, uuid) to authenticated, service_role;

-- ───────────────────────────── 2. who sees a merged record ─────────────────────────────
-- A client is seen by whoever can read one of its matters, and by the whole firm while it has none. A merged client has
-- none because they moved, so it's seen by whoever sees the client it went into.
create or replace function private.can_read_client(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.clients x
    join public.workspace_members wm on wm.workspace_id = x.workspace_id and wm.user_id = (select auth.uid())
    where x.id = c
      and (
        exists (select 1 from public.matters mm where mm.client_id = x.id and private.can_read_matter(mm.id))
        or (
          not exists (select 1 from public.matters mm where mm.client_id = x.id)
          and (
            not exists (select 1 from public.record_merges r where r.object = 'client' and r.merged_id = x.id)
            or coalesce((select bool_or(private.can_read_matter(mm.id)) from public.matters mm
                         where mm.client_id = private.decided_by('client', x.id)), true)
          )
        )
      )
  );
$$;

-- The same for a person with no client, who is behind the matters they're a party to: a merge moves those too.
create or replace function private.person_unwalled(person uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  sees boolean;
  kept public.people;
begin
  select bool_or(private.can_read_matter(mp.matter_id)) into sees from public.matter_parties mp where mp.person_id = person;
  if sees is not null then
    return sees;
  end if;
  if not exists (select 1 from public.record_merges r where r.object = 'person' and r.merged_id = person) then
    return true;
  end if;
  select * into kept from public.people p where p.id = private.decided_by('person', person);
  if kept.client_id is not null then
    return private.can_read_client(kept.client_id);
  end if;
  return coalesce((select bool_or(private.can_read_matter(mp.matter_id)) from public.matter_parties mp where mp.person_id = kept.id), true);
end;
$$;

-- ───────────────────────────── 3. what a merge has to be let do ─────────────────────────────
-- An invoice keeps everything it was issued with. Its client changes only as that client is merged into another.
create or replace function private.lock_invoice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- A draft may be deleted; a numbered invoice never is, except with its whole firm.
    if old.status <> 'draft' and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      raise exception 'a finalized invoice is never deleted' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'an invoice starts as a draft' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.id <> old.id or new.workspace_id <> old.workspace_id or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'an invoice keeps its firm and its maker' using errcode = 'check_violation';
  end if;
  if old.status = 'draft' then
    -- A draft changes freely, and leaves draft only by being finalized.
    if new.status <> 'draft' and not private.invoice_change_allowed() then
      raise exception 'an invoice is finalized by invoice_finalize' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  -- Two clients made one: the invoice is the kept client's, as issued. Who it was billed to stays on it (bill_to).
  if new.client_id <> old.client_id and private.merging('client', old.client_id, new.client_id)
     and (to_jsonb(new) - 'client_id') = (to_jsonb(old) - 'client_id') then
    return new;
  end if;
  -- Finalized: only status, payment and PDF columns move, and only inside a state-change function.
  if not private.invoice_change_allowed() then
    raise exception 'a finalized invoice does not change' using errcode = 'check_violation';
  end if;
  if (to_jsonb(new) - array['status', 'amount_paid_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
     is distinct from
     (to_jsonb(old) - array['status', 'amount_paid_cents', 'amount_due_cents', 'paid_at', 'voided_at', 'void_reason', 'pdf_path', 'updated_at'])
  then
    raise exception 'a finalized invoice keeps its lines, amounts, client, matter, number and dates' using errcode = 'check_violation';
  end if;
  if new.status = 'draft' then
    raise exception 'a finalized invoice does not go back to draft' using errcode = 'check_violation';
  end if;
  if old.pdf_path is not null and new.pdf_path is distinct from old.pdf_path then
    raise exception 'the stored PDF is the record of what was issued and is never replaced' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- As before (20261224005510), except that who a promise is to, and what kept it, are checked as they're chosen and not
-- again on every change: someone it was made to may have left the client since, and the merge that moves the promise
-- would be refused for it. (So would marking it kept.)
create or replace function private.check_promise()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  moved boolean := tg_op = 'INSERT' or (new.client_id is distinct from old.client_id and not private.merging('client', old.client_id, new.client_id));
begin
  if new.kept_update_id is not null and (moved or new.kept_update_id is distinct from old.kept_update_id) and not exists (
    select 1 from public.client_updates u
    where u.id = new.kept_update_id and u.client_id = new.client_id and u.status = 'delivered' and u.deleted_at is null
  ) then
    raise exception 'A promise is kept by a delivered update to the same client.' using errcode = '23514';
  end if;
  if new.audience_id is not null
     and (moved or (new.audience_id is distinct from old.audience_id and not private.merging('person', old.audience_id, new.audience_id)))
     and not exists (select 1 from public.people p where p.id = new.audience_id and p.client_id = new.client_id) then
    raise exception 'The person isn''t at this client.' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'open' then
      raise exception 'A promise starts open.' using errcode = '23514';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'open' then
      new.resolved_by := null;
      new.resolved_at := null;
    else
      new.resolved_by := (select auth.uid());
      new.resolved_at := now();
    end if;
  else
    new.resolved_by := old.resolved_by;
    new.resolved_at := old.resolved_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ───────────────────────────── 4. what moves ─────────────────────────────
-- Everything else that points at a client, once its matters and people have moved: what's on a matter must be for that
-- matter's client. `moved` is the matters that came from `gone`. Channels move with the clients row (Messages), and
-- agreements, onboarding, updates, chats and portal access with their own tables' triggers.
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
  foreach t in array array[
    'events', 'meeting_sessions', 'invoices', 'time_entries', 'expenses', 'client_updates', 'client_promises',
    'intake_inquiries', 'intake_assumptions', 'intake_reviews', 'case_theory_versions', 'release_requests',
    'workflow_runs', 'workflow_proposals', 'workflow_jobs', 'workflow_events', 'profile_requests'
  ] loop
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

create or replace function private.move_person_rows(gone uuid, keep uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.merging('person', gone, keep) then
    raise exception 'A person''s records move only as they''re merged.' using errcode = '42501';
  end if;
  update public.agreement_recipients set person_id = keep where person_id = gone;
  update public.client_promises set audience_id = keep where audience_id = gone;
  delete from public.name_aliases a
  where a.person_id = gone and exists (select 1 from public.name_aliases k where k.person_id = keep and k.alias_folded = a.alias_folded);
  update public.name_aliases set person_id = keep where person_id = gone;
end;
$$;
revoke all on function private.move_person_rows(uuid, uuid) from public, anon;
grant execute on function private.move_person_rows(uuid, uuid) to authenticated, service_role;

-- A name a merge leaves behind becomes another name of the kept record, which a conflicts recheck reads. Not the name it
-- already goes by, and without the mark a web inquiry's lead gets when its name was taken.
create or replace function private.keep_merged_name(kind text, gone uuid, keep uuid, name text, by_whom uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  bare text := btrim(regexp_replace(coalesce(name, ''), ' \(web inquiry( \d+)?\)$', ''));
  now_called text;
  ws uuid;
begin
  if not private.merging(kind, gone, keep) then
    raise exception 'A name is kept only as its record is merged.' using errcode = '42501';
  end if;
  if kind = 'client' then
    select c.name, c.workspace_id into now_called, ws from public.clients c where c.id = keep;
  else
    select concat_ws(' ', p.first_name, p.last_name), p.workspace_id into now_called, ws from public.people p where p.id = keep;
  end if;
  if length(bare) not between 1 and 200 or private.fold(bare) = private.fold(btrim(now_called)) then
    return;
  end if;
  insert into public.name_aliases (workspace_id, client_id, person_id, alias, created_by)
  values (ws, case when kind = 'client' then keep end, case when kind = 'person' then keep end, bare, by_whom)
  on conflict do nothing;
end;
$$;
revoke all on function private.keep_merged_name(text, uuid, uuid, text, uuid) from public, anon;
grant execute on function private.keep_merged_name(text, uuid, uuid, text, uuid) to authenticated, service_role;

-- ───────────────────────────── 5. never across a wall ─────────────────────────────
-- The matters that decide who sees a client or a person (can_read_client, can_read_person). None: the whole firm does.
create or replace function private.deciding_matters(kind text, rec uuid)
returns uuid[] language plpgsql stable security invoker set search_path = '' as $$
declare
  at_id uuid := private.decided_by(kind, rec);
  at_client uuid := at_id;
begin
  if kind = 'person' then
    select p.client_id into at_client from public.people p where p.id = at_id;
    if at_client is null then
      return coalesce((select array_agg(distinct mp.matter_id) from public.matter_parties mp where mp.person_id = at_id), '{}');
    end if;
    at_client := private.decided_by('client', at_client);
  end if;
  return coalesce((select array_agg(m.id) from public.matters m where m.client_id = at_client), '{}');
end;
$$;
revoke all on function private.deciding_matters(text, uuid) from public, anon;
grant execute on function private.deciding_matters(text, uuid) to authenticated, service_role;

-- Whether the whole firm can open a record these matters decide: with none, or one that's open to the firm.
create or replace function private.firm_opens(of_matters uuid[])
returns boolean language sql stable security invoker set search_path = '' as $$
  select cardinality(of_matters) = 0 or exists (select 1 from public.matters m where m.id = any (of_matters) and m.access = 'open')
$$;
revoke all on function private.firm_opens(uuid[]) from public, anon;
grant execute on function private.firm_opens(uuid[]) to authenticated, service_role;

-- Who can open a record these matters decide: whoever can open one of them, and with none the whole firm. Only someone
-- with some way in is asked about (on the matter's team, an owner or admin, a cover, a share): asking about everyone and
-- every matter took the sheet 17 seconds for two clients with 150 matters each at a firm of 60.
create or replace function private.members_opening(ws uuid, of_matters uuid[])
returns uuid[] language plpgsql stable security invoker set search_path = '' as $$
begin
  if private.firm_opens(of_matters) then
    return array(select wm.user_id from public.workspace_members wm where wm.workspace_id = ws);
  end if;
  return array(
    with way (member, matter) as materialized (
      select t.user_id, t.matter_id from public.matter_team t where t.matter_id = any (of_matters)
      union
      select a.user_id, m.id from public.matters m
      join public.workspace_members a on a.workspace_id = m.workspace_id and a.role in ('owner', 'admin')
      where m.id = any (of_matters) and m.access = 'team'
      union
      select c.substitute_id, cm.matter_id from public.cover_matters cm join public.covers c on c.id = cm.cover_id
      where cm.matter_id = any (of_matters) and c.ended_at is null
      union
      select g.grantee_id, m.id from public.matters m
      join public.access_grants g on g.revoked_at is null and (g.matter_id = m.id or g.client_id = m.client_id)
      where m.id = any (of_matters) and m.access = 'team'
    )
    select wm.user_id from public.workspace_members wm
    where wm.workspace_id = ws and exists (
      select 1 from way w where w.member = wm.user_id and private.agreement_member_reads_matter(w.member, w.matter)));
end;
$$;
revoke all on function private.members_opening(uuid, uuid[]) from public, anon;
grant execute on function private.members_opening(uuid, uuid[]) to authenticated, service_role;

-- Everyone at the firm: whether they can open `keep` today, and `gone`, and whether they could open the one made of both.
-- `as_seen`: as far as whoever is asking can tell, from the matters they can open. A name that was missing from a list, or
-- was on it, would tell them who is on a matter they can't.
create or replace function private.merge_readers(target_object text, keep uuid, gone uuid, as_seen boolean default false)
returns table (member uuid, opens_keep boolean, opens_gone boolean, opens_after boolean)
language plpgsql stable security invoker set search_path = '' as $$
declare
  of_keep uuid[] := private.deciding_matters(target_object, keep);
  of_gone uuid[] := private.deciding_matters(target_object, gone);
  after uuid[];
  ws uuid;
  at_client uuid;
  keep_opens uuid[];
  gone_opens uuid[];
  after_opens uuid[];
  a_team boolean;
begin
  if target_object = 'client' then
    select c.workspace_id into ws from public.clients c where c.id = keep;
    select array_agg(m.id) into after from public.matters m where m.client_id in (keep, gone);
  else
    -- A person with no client takes the other's, and is seen as that client is.
    select k.workspace_id, coalesce(k.client_id, g.client_id) into ws, at_client from public.people k join public.people g on g.id = gone where k.id = keep;
    if at_client is not null then
      after := private.deciding_matters('client', at_client);
    else
      select array_agg(distinct mp.matter_id) into after from public.matter_parties mp where mp.person_id in (keep, gone);
    end if;
  end if;
  -- With none on either, the kept record is behind what it is behind now.
  after := coalesce(after, of_keep);
  if as_seen then
    of_keep := array(select x.m from unnest(of_keep) as x (m) where private.can_read_matter(x.m));
    of_gone := array(select x.m from unnest(of_gone) as x (m) where private.can_read_matter(x.m));
    after := array(select x.m from unnest(after) as x (m) where private.can_read_matter(x.m));
  end if;
  keep_opens := private.members_opening(ws, of_keep);
  gone_opens := private.members_opening(ws, of_gone);
  after_opens := private.members_opening(ws, after);
  -- Someone the kept client is shared with opens the team matters that come to it as well.
  a_team := target_object = 'client' and exists (select 1 from public.matters m where m.id = any (after) and m.access = 'team');
  return query
    select wm.user_id, wm.user_id = any (keep_opens), wm.user_id = any (gone_opens),
           wm.user_id = any (after_opens) or (a_team and private.live_grant(null, keep, wm.user_id))
    from public.workspace_members wm where wm.workspace_id = ws;
end;
$$;
revoke all on function private.merge_readers(text, uuid, uuid, boolean) from public, anon;
grant execute on function private.merge_readers(text, uuid, uuid, boolean) to authenticated, service_role;

-- Whether part of what would move is on a matter whoever is merging can't open. A client's activities, tasks, documents and
-- threads on a matter are on its own matters, so its matters and parties cover them.
create or replace function private.merge_hides(target_object text, gone uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  if target_object = 'client' then
    return exists (select 1 from public.matters m where m.client_id = gone and not private.can_read_matter(m.id))
      or exists (select 1 from public.matter_parties mp where mp.client_id = gone and not private.can_read_matter(mp.matter_id));
  end if;
  return exists (select 1 from public.matter_parties mp where mp.person_id = gone and not private.can_read_matter(mp.matter_id))
    or exists (select 1 from public.activities a where a.person_id = gone and a.matter_id is not null and not private.can_read_matter(a.matter_id))
    or exists (select 1 from public.tasks t where t.person_id = gone and t.matter_id is not null and not private.can_read_matter(t.matter_id));
end;
$$;
revoke all on function private.merge_hides(text, uuid) from public, anon;
grant execute on function private.merge_hides(text, uuid) to authenticated, service_role;

-- What's on a client or a person and on no matter (notes, meetings, messages, a phone number) is seen by whoever can
-- open the record. So one record made of two would show each one's to people who could open only the other. 'walled': a
-- wall is what keeps one of them from someone today. 'apart': one does that whoever is merging can't see themselves, and
-- all they're told is that they can't open some matter. 'team': only a matter's team list does. Null: nobody would see more.
create or replace function private.merge_opens(target_object text, keep uuid, gone uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  of_keep uuid[] := private.deciding_matters(target_object, keep);
  of_gone uuid[] := private.deciding_matters(target_object, gone);
  at_keep boolean;
  at_gone boolean;
  seen_keep boolean;
  seen_gone boolean;
begin
  select coalesce(bool_or(m.id = any (of_keep)), false), coalesce(bool_or(m.id = any (of_gone)), false),
         coalesce(bool_or(m.id = any (of_keep) and private.can_read_matter(m.id)), false),
         coalesce(bool_or(m.id = any (of_gone) and private.can_read_matter(m.id)), false)
  into at_keep, at_gone, seen_keep, seen_gone
  from public.matters m where m.id = any (of_keep || of_gone) and m.access = 'walled';
  return (
    select case when bool_or((not r.opens_keep and seen_keep) or (not r.opens_gone and seen_gone)) then 'walled'
                when bool_or((not r.opens_keep and at_keep) or (not r.opens_gone and at_gone)) then 'apart'
                when bool_or(not r.opens_keep or not r.opens_gone) then 'team' end
    from private.merge_readers(target_object, keep, gone) r where r.opens_after);
end;
$$;
revoke all on function private.merge_opens(text, uuid, uuid) from public, anon;
grant execute on function private.merge_opens(text, uuid, uuid) to authenticated, service_role;

-- What someone has to do that goes out of their sight with these records: open tasks, promises, deadlines not met, and
-- events and meetings to come on the records themselves; and open tasks about them, or someone who works there, on a matter
-- this person can open. Only what whoever is asking can open too.
create or replace function private.merge_work(target_object text, recs uuid[], who uuid)
returns integer language plpgsql stable security invoker set search_path = '' as $$
declare
  about uuid[] := case when target_object = 'person' then recs
    else array(select p.id from public.people p where p.client_id = any (recs)) end;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'only the database asks what someone else has to do' using errcode = 'insufficient_privilege';
  end if;
  return (
    select count(*) from public.tasks t
    where t.assignee_id = who and t.deleted_at is null and t.completed_at is null
      and ((target_object = 'client' and t.client_id = any (recs) and t.matter_id is null)
           or (t.person_id = any (about) and (t.matter_id is null or private.agreement_member_reads_matter(who, t.matter_id))))
      and private.can_see_linked(t.workspace_id, t.client_id, t.matter_id) and (t.person_id is null or private.can_read_person(t.person_id))
  ) + case when target_object = 'person' then 0 else (
    select count(*) from public.client_promises c
    where c.client_id = any (recs) and c.matter_id is null and c.owner_id = who and c.status = 'open' and c.deleted_at is null
      and (c.audience_id is null or private.can_read_person(c.audience_id))
  ) + (
    select count(*) from public.meeting_sessions s
    where s.client_id = any (recs) and s.matter_id is null and s.event_id is null and s.organizer_id = who
      and s.state = 'scheduled' and s.ends_at > now()
  ) + (
    select count(*) from public.events e
    where e.client_id = any (recs) and e.matter_id is null and e.deleted_at is null and e.series_id is null
      and case when e.kind = 'deadline' then e.done_at is null
               when e.recurrence is not null then e.repeats_until is null or e.repeats_until >= current_date
               else coalesce(e.ends_at, (e.end_date + 1)::timestamptz) > now() end
      and (who in (e.organizer_id, e.responsible_id, e.backup_id)
           or exists (select 1 from public.event_guests g where g.event_id = e.id and g.user_id = who and g.response <> 'no'))
      and private.can_read_event(e.workspace_id, e.client_id, e.matter_id, e.visibility, e.organizer_id, e.id)
  ) end;
end;
$$;
revoke all on function private.merge_work(text, uuid[], uuid) from public, anon;
grant execute on function private.merge_work(text, uuid[], uuid) to authenticated, service_role;

-- ───────────────────────────── 6. the merge ─────────────────────────────
-- How much a merge moves, by kind. The kept record's history says it from then on to everyone who can open that record, so
-- it counts only what all of them can open: nothing on a matter that isn't open to the firm, nothing about a person or a
-- client only some can open, no private event. Email and money aren't counted: a thread is its mailbox's owner's, and not
-- everyone who opens a client sees its bills.
create or replace function private.merge_counts(target_object text, keep uuid, gone uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  -- Whoever can open the merged record can open these: the two clients, or the client the person works for.
  own uuid[] := case when target_object = 'client' then array[keep, gone]
    else array(select p.client_id from public.people p where p.id in (keep, gone) and p.client_id is not null) end;
begin
  return (
    with moving as materialized (
      select 'activities' as kind, a.matter_id, a.client_id, a.person_id from public.activities a
      where a.deleted_at is null and ((target_object = 'client' and a.client_id = gone) or (target_object = 'person' and a.person_id = gone))
      union all
      select 'tasks', t.matter_id, t.client_id, t.person_id from public.tasks t
      where t.deleted_at is null and ((target_object = 'client' and t.client_id = gone) or (target_object = 'person' and t.person_id = gone))
      union all
      select 'parties', mp.matter_id, null, null from public.matter_parties mp
      where mp.removed_at is null and ((target_object = 'client' and mp.client_id = gone) or (target_object = 'person' and mp.person_id = gone))
      union all
      select 'matters', m.id, null, null from public.matters m where target_object = 'client' and m.client_id = gone and m.deleted_at is null
      union all
      select 'people', null, null, null from public.people p where target_object = 'client' and p.client_id = gone and p.deleted_at is null
      union all
      select 'documents', d.matter_id, null, null from public.documents d where target_object = 'client' and d.client_id = gone and d.deleted_at is null
      union all
      select 'events', e.matter_id, null, null from public.events e
      where target_object = 'client' and e.client_id = gone and e.deleted_at is null and e.series_id is null and e.visibility = 'default'
      -- One made from a calendar event is counted as that event.
      union all
      select 'meetings', s.matter_id, null, null from public.meeting_sessions s
      where target_object = 'client' and s.client_id = gone and s.event_id is null
    ), known as (
      select x.kind from moving x
      where (x.matter_id is null or x.matter_id in (select m.id from public.matters m where m.access = 'open' and m.id in (select y.matter_id from moving y)))
        and (x.client_id is null or x.client_id = any (own) or x.client_id in (
          select y.client_id from (select distinct z.client_id from moving z where z.client_id <> all (own)) y
          where private.firm_opens(private.deciding_matters('client', y.client_id))))
        and (x.person_id is null or x.person_id = gone or x.person_id in (
          select p.id from public.people p join (select distinct z.person_id from moving z) y on y.person_id = p.id
          where p.client_id = any (own) or private.firm_opens(private.deciding_matters('person', p.id))))
    )
    select jsonb_object_agg(k.kind, (select count(*) from known where known.kind = k.kind))
    from unnest(case when target_object = 'client'
      then array['matters', 'people', 'parties', 'activities', 'tasks', 'documents', 'events', 'meetings']
      else array['parties', 'activities', 'tasks'] end) as k (kind));
end;
$$;
revoke all on function private.merge_counts(text, uuid, uuid) from public, anon;
grant execute on function private.merge_counts(text, uuid, uuid) to authenticated, service_role;

-- One way round, for the sheet. `opens` as above, or 'restricted' where part of what would move is on a matter whoever is
-- merging can't open; of two that aren't merged nothing else is said. `shared`: how many people would open matters they
-- can't today, because the kept client is shared with them. `closes`: who can open one of the two today and couldn't open
-- the one, with how much of what they have to do goes out of their sight with it. `portal`: of those the firm has let into
-- the client portal for either, `sees` will see what the firm told the other's, and `loses` would see one of the two today
-- and won't see the one, since the portal shows what whoever made their link can open. All as far as whoever is merging
-- can tell.
create or replace function private.merge_effect(target_object text, keep uuid, gone uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  opens text := case when private.merge_hides(target_object, gone) then 'restricted' else private.merge_opens(target_object, keep, gone) end;
begin
  if opens in ('restricted', 'apart', 'walled') then
    return jsonb_build_object('opens', opens, 'shared', 0, 'closes', '[]'::jsonb, 'portal', '{"sees": [], "loses": []}'::jsonb);
  end if;
  return (
    with readers as materialized (select * from private.merge_readers(target_object, keep, gone, true)),
    signs_in as (
      select min(p.name) as name, coalesce(bool_or(r.opens_after), false) as will_see,
             coalesce(bool_or(case when p.client_id = keep then r.opens_keep else r.opens_gone end), false) as sees_now,
             -- Every link they have was made by someone who has left the firm: they see nothing, before or after.
             count(l.id) > 0 and count(r.member) = 0 as sees_nothing
      from public.portal_access p
      left join public.portal_links l on l.access_id = p.id and l.account_id is not distinct from p.account_id
        and (l.account_id is not null or l.expires_at > now())
      left join readers r on r.member = l.made_by
      where target_object = 'client' and p.client_id in (keep, gone) and p.revoked_at is null
      group by p.email
    )
    select jsonb_build_object(
      'opens', opens,
      'shared', (
        select count(*) from readers r
        where case when target_object = 'client' and private.live_grant(null, keep, r.member) then exists (
          select 1 from public.matters m
          where m.client_id = gone and m.access = 'team' and not private.agreement_member_reads_matter(r.member, m.id)) end),
      'closes', coalesce((
        select jsonb_agg(jsonb_build_object('name', c.name, 'work', c.work) order by c.work desc, c.name)
        from (
          select private.access_member_name(r.member) as name,
                 private.merge_work(target_object, case when not r.opens_gone then array[keep] when not r.opens_keep then array[gone] else array[keep, gone] end, r.member) as work
          from readers r where (r.opens_keep or r.opens_gone) and not r.opens_after
        ) c), '[]'),
      'portal', (
        select jsonb_build_object(
          'sees', coalesce(jsonb_agg(x.name order by x.name) filter (where x.will_see or not (x.sees_now or x.sees_nothing)), '[]'),
          'loses', coalesce(jsonb_agg(x.name order by x.name) filter (where x.sees_now and not x.will_see), '[]'))
        from signs_in x)));
end;
$$;
revoke all on function private.merge_effect(text, uuid, uuid) from public, anon;
grant execute on function private.merge_effect(text, uuid, uuid) to authenticated, service_role;

-- For the sheet, before anything changes. `kept`: what it comes to if `a` is kept, then if `b` is. Null for whoever can't
-- merge the two.
create or replace function public.merge_effects(target_object text, a uuid, b uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ws uuid;
begin
  if target_object is null or target_object not in ('client', 'person') or a is null or b is null or a = b then
    return null;
  end if;
  if target_object = 'client' then
    select x.workspace_id into ws from public.clients x join public.clients y on y.id = b and y.workspace_id = x.workspace_id where x.id = a;
  else
    select x.workspace_id into ws from public.people x join public.people y on y.id = b and y.workspace_id = x.workspace_id where x.id = a;
  end if;
  if ws is null or not private.can_see_record(ws, target_object, a) or not private.can_see_record(ws, target_object, b)
     or not private.can_create_in_firm(ws) then
    return null;
  end if;
  return jsonb_build_object('kept', jsonb_build_array(private.merge_effect(target_object, a, b), private.merge_effect(target_object, b, a)));
end;
$$;
revoke all on function public.merge_effects(text, uuid, uuid) from public, anon;
grant execute on function public.merge_effects(text, uuid, uuid) to authenticated, service_role;

-- As before (20261224001100), and: refused where a wall stands between the two, everything in 4 moves with the rest, and
-- what it says moved is what everyone who opens the kept record can open.
create or replace function public.merge_records(target_object text, keep uuid, other uuid, take text[] default '{}')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  tbl text;
  ws uuid;
  k_row jsonb;
  o_row jsonb;
  label text;
  kept_label text;
  prop text;
  allowed text[];
  seen jsonb;
  wanted jsonb;
  answer jsonb;
  merge_id uuid;
  opens text;
  moved_counts jsonb;
  moving uuid[];
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if target_object not in ('client', 'person') then
    raise exception 'Only clients and people are merged' using errcode = '22023';
  end if;
  take := coalesce(take, '{}');
  -- What one-at-a-time edits may change (update_property's list), less a client's name: a client's name is the
  -- only one in the firm, so the kept record's name stays.
  allowed := case target_object
    when 'client' then array['email', 'phone', 'status', 'responsible_id', 'originating_id', 'practice_area', 'domain',
                             'industry', 'address', 'source', 'ai_consent', 'client_since']
    else array['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'client_roles']
  end;
  foreach prop in array take loop
    if not (prop = any (allowed) or prop ~ '^properties\.[a-z][a-z0-9_]{0,39}$') then
      raise exception 'Only a listed property can be taken from the merged record' using errcode = '22023';
    end if;
  end loop;

  if keep is null or other is null or keep = other then
    return jsonb_build_object('merged', false, 'reason', 'missing');
  end if;

  -- Both rows, locked in a fixed order so two merges of one pair can't deadlock.
  tbl := case target_object when 'client' then 'clients' else 'people' end;
  execute format('select count(*) from (select 1 from public.%I t where t.id in ($1, $2) order by t.id for update) x', tbl)
    using keep, other;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl) into k_row using keep;
  execute format('select to_jsonb(t) from public.%I t where t.id = $1', tbl) into o_row using other;
  if k_row is null or o_row is null
     or (k_row ->> 'workspace_id') is distinct from (o_row ->> 'workspace_id')
     or k_row ->> 'deleted_at' is not null or o_row ->> 'deleted_at' is not null
     or not private.can_see_record((k_row ->> 'workspace_id')::uuid, target_object, keep)
     or not private.can_see_record((o_row ->> 'workspace_id')::uuid, target_object, other) then
    return jsonb_build_object('merged', false, 'reason', 'missing');
  end if;
  ws := (k_row ->> 'workspace_id')::uuid;

  if not private.can_create_in_firm(ws) then
    return jsonb_build_object('merged', false, 'reason', 'not_allowed');
  end if;

  if target_object = 'person' and (k_row ->> 'client_id') is not null and (o_row ->> 'client_id') is not null
     and (k_row ->> 'client_id') <> (o_row ->> 'client_id') then
    return jsonb_build_object('merged', false, 'reason', 'different_clients');
  end if;

  -- Nothing moves that the caller can't see. And a wall keeps people out of all of a client or a person, not only its
  -- matters: it isn't merged away, whether or not the caller can see it.
  opens := case when private.merge_hides(target_object, other) then 'restricted' else private.merge_opens(target_object, keep, other) end;
  if opens in ('restricted', 'apart', 'walled') then
    return jsonb_build_object('merged', false, 'reason', opens);
  end if;

  label := case target_object when 'client' then o_row ->> 'name'
    else coalesce(nullif(concat_ws(' ', o_row ->> 'first_name', o_row ->> 'last_name'), ''), o_row ->> 'email') end;
  kept_label := case target_object when 'client' then k_row ->> 'name'
    else coalesce(nullif(concat_ws(' ', k_row ->> 'first_name', k_row ->> 'last_name'), ''), k_row ->> 'email') end;

  -- The row the guards ask about. From here on, this transaction is a merge of exactly these two.
  insert into public.record_merges (workspace_id, object, kept_id, merged_id, merged_name, took, merged_by, matters_left)
  values (ws, target_object, keep, other, left(label, 300), take, me, case target_object
    when 'client' then exists (select 1 from public.matters m where m.client_id = other)
    else exists (select 1 from public.matter_parties mp where mp.person_id = other) end)
  returning id into merge_id;

  perform set_config('spector.change_source', 'merge', true);

  -- The picks, as edits. A value the other doesn't hold is never taken: a merge clears nothing.
  foreach prop in array take loop
    if prop like 'properties.%' then
      wanted := o_row -> 'properties' -> substr(prop, 12);
      seen := coalesce(k_row -> 'properties' -> substr(prop, 12), 'null'::jsonb);
    else
      wanted := o_row -> prop;
      seen := coalesce(k_row -> prop, 'null'::jsonb);
    end if;
    continue when wanted is null or wanted = 'null'::jsonb or wanted = seen;
    answer := public.update_property(target_object, keep, prop, seen, wanted);
    if not coalesce((answer ->> 'saved')::boolean, false) then
      raise exception 'The kept record changed while it was being merged.' using errcode = '40001';
    end if;
  end loop;

  -- A person with no client takes the other's, with its roles.
  if target_object = 'person' and (k_row ->> 'client_id') is null and (o_row ->> 'client_id') is not null then
    update public.people p
    set client_id = (o_row ->> 'client_id')::uuid,
        client_roles = case when cardinality(p.client_roles) = 0
                            then array(select jsonb_array_elements_text(o_row -> 'client_roles')) else p.client_roles end
    where p.id = keep;
  end if;

  -- A party the kept record already is (same matter, same role) is dropped rather than doubled; of the two, the one still
  -- on the matter stays.
  if target_object = 'client' then
    delete from public.matter_parties d using public.matter_parties k
    where d.client_id = other and k.client_id = keep and k.matter_id = d.matter_id and k.role = d.role
      and not (d.removed_at is null and k.removed_at is not null);
    delete from public.matter_parties k using public.matter_parties d
    where k.client_id = keep and d.client_id = other and k.matter_id = d.matter_id and k.role = d.role;
  else
    delete from public.matter_parties d using public.matter_parties k
    where d.person_id = other and k.person_id = keep and k.matter_id = d.matter_id and k.role = d.role
      and not (d.removed_at is null and k.removed_at is not null);
    delete from public.matter_parties k using public.matter_parties d
    where k.person_id = keep and d.person_id = other and k.matter_id = d.matter_id and k.role = d.role;
  end if;
  moved_counts := private.merge_counts(target_object, keep, other);

  if target_object = 'client' then
    select coalesce(array_agg(m.id), '{}') into moving from public.matters m where m.client_id = other and m.workspace_id = ws;
    update public.matters set client_id = keep where client_id = other and workspace_id = ws;
    update public.people set client_id = keep where client_id = other and workspace_id = ws;
    update public.matter_parties set client_id = keep where client_id = other and workspace_id = ws;
    -- Matters first: an activity, task, document or thread on a matter is on its matter's client.
    update public.activities set client_id = keep where client_id = other and workspace_id = ws;
    update public.documents set client_id = keep where client_id = other and workspace_id = ws;
    update public.mail_threads set client_id = keep where client_id = other and workspace_id = ws;
    -- Meetings before tasks, since a task from a meeting is on the meeting's client.
    perform private.move_client_rows(other, keep, moving, me);
    update public.tasks set client_id = keep where client_id = other and workspace_id = ws;
    perform private.keep_merged_name('client', other, keep, o_row ->> 'name', me);
  else
    update public.matter_parties set person_id = keep where person_id = other and workspace_id = ws;
    update public.activities set person_id = keep where person_id = other and workspace_id = ws;
    update public.tasks set person_id = keep where person_id = other and workspace_id = ws;
    perform private.move_person_rows(other, keep);
    -- Whichever of the two names the kept person doesn't go by now.
    perform private.keep_merged_name('person', other, keep, btrim(concat_ws(' ', o_row ->> 'first_name', o_row ->> 'last_name')), me);
    perform private.keep_merged_name('person', other, keep, btrim(concat_ws(' ', k_row ->> 'first_name', k_row ->> 'last_name')), me);
  end if;

  -- Everyone's follows, segment memberships and notices, never doubled; the pin, if the kept record has none,
  -- still in the name of whoever pinned it.
  delete from public.follows f
  where f.object = target_object and f.record_id = other
    and exists (select 1 from public.follows g where g.user_id = f.user_id and g.object = target_object and g.record_id = keep);
  update public.follows set record_id = keep where object = target_object and record_id = other;
  delete from public.segment_members s
  where s.record_id = other and s.workspace_id = ws
    and exists (select 1 from public.segment_members t where t.segment_id = s.segment_id and t.record_id = keep);
  update public.segment_members set record_id = keep where record_id = other and workspace_id = ws;
  update public.notifications set record_id = keep where object = target_object and record_id = other and workspace_id = ws;
  if not exists (select 1 from public.record_pins rp where rp.object = target_object and rp.record_id = keep) then
    insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by, pinned_at)
    select rp.workspace_id, rp.object, keep, rp.activity_id, rp.pinned_by, rp.pinned_at
    from public.record_pins rp where rp.object = target_object and rp.record_id = other;
  end if;
  delete from public.record_pins where object = target_object and record_id = other;

  -- To Recently deleted, as delete does: in the caller's name, now.
  execute format('update public.%I set deleted_at = now() where id = $1', tbl) using other;

  -- An inquiry that might have been from a client the firm has already: it was, unless it matches another one too.
  if target_object = 'client' then
    update public.intake_inquiries i set matches_client = false
    where i.client_id = keep and i.matches_client and not exists (
      select 1 from private.intake_all_hits(i.workspace_id, array_prepend(i.name, i.other_parties), keep) h where h.kind = 'client');
  end if;

  -- Its audit line is written as the counts are (private.audit_record_merge).
  update public.record_merges set moved = moved_counts where id = merge_id;
  perform set_config('spector.change_source', '', true);

  return jsonb_build_object('merged', true, 'moved', moved_counts);
end;
$$;

-- ───────────────────────────── 7. inquiries ─────────────────────────────
-- Someone who writes in twice makes two leads. Merged, the client has both inquiries.
alter table public.intake_inquiries drop constraint intake_inquiries_client_id_key;

-- A hit that is the inquiry's own client: its record, that of a lead merged into it, or its part in its own matters. What
-- it is to another client's matter is a match like any other.
create or replace function private.intake_own_hit(client uuid, hit_kind text, hit_record uuid, hit_matter uuid, hit_deleted boolean)
returns boolean language sql stable security invoker set search_path = '' as $$
  select client is not null and hit_kind = 'client'
    and (hit_record = client or (hit_deleted and private.merged_to('client', hit_record) = client))
    and (hit_matter is null or exists (select 1 from public.matters m where m.id = hit_matter and m.client_id = client))
$$;
revoke all on function private.intake_own_hit(uuid, text, uuid, uuid, boolean) from public, anon;
grant execute on function private.intake_own_hit(uuid, text, uuid, uuid, boolean) to authenticated, service_role;

-- As before (20261224003800), with that for what isn't a match.
create or replace function public.intake_conflicts(p_inquiry uuid)
returns table (
  query text, kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text,
  status text
)
language sql stable security invoker set search_path = '' as $$
  select n.name, h.kind, h.record_id, h.name, h.matter_id, h.matter_name, h.matter_number, h.role, h.status
  from public.intake_inquiries i
  cross join lateral unnest(array_prepend(i.name, i.other_parties)) with ordinality as n(name, ord)
  cross join lateral public.conflict_search(n.name, i.workspace_id) h
  where i.id = p_inquiry and not private.intake_own_hit(i.client_id, h.kind, h.record_id, h.matter_id, h.deleted)
  order by n.ord
$$;

-- And the count of every match, the same way.
create or replace function private.intake_all_hits(ws uuid, names text[], skip uuid)
returns table (kind text, hits bigint) language sql stable security invoker set search_path = '' as $$
  select h.kind, count(*)
  from unnest(names) as n(name)
  cross join lateral public.conflict_search(n.name, ws) h
  where not private.intake_own_hit(skip, h.kind, h.record_id, h.matter_id, h.deleted)
  group by h.kind
$$;

-- As before (20261224004026), but the attorney who takes consultations may not be able to open the client any more, merged
-- into one behind a matter since the link was sent. The booking is theirs to know of all the same: on their own calendar,
-- on no client, and for nobody else to see.
create or replace function public.book_consultation(p_address text, p_token text, p_starts_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inq public.intake_inquiries;
  who record;
  cal jsonb;
  zone text;
  days smallint[];
  ends timestamptz;
  local_start timestamp;
  local_end timestamp;
  ev uuid;
  clash boolean;
  opens boolean;
begin
  perform private.agreement_server_only();
  inq := private.intake_by_token(p_address, p_token, true);
  if inq.id is null then
    raise exception 'this booking link opens nothing' using errcode = 'P0002', hint = 'intake_link';
  end if;
  if inq.event_id is not null and exists (select 1 from public.events e where e.id = inq.event_id and e.deleted_at is null) then
    raise exception 'a consultation is already booked' using errcode = '23505', hint = 'intake_booked';
  end if;
  select * into who from private.intake_attorney(inq.workspace_id);
  if who.attorney is null then
    raise exception 'nobody takes consultations' using errcode = 'P0002', hint = 'intake_link';
  end if;
  -- One booking at a time on an attorney's calendar.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spector.consult:' || who.attorney::text));
  ends := p_starts_at + make_interval(mins => who.minutes);

  cal := private.intake_attorney_calendar(inq.workspace_id, who.attorney, p_starts_at, ends);
  zone := coalesce(cal #>> '{hours,time_zone}', 'UTC');
  days := array(select jsonb_array_elements_text(cal #> '{hours,work_days}'))::smallint[];
  local_start := p_starts_at at time zone zone;
  local_end := ends at time zone zone;
  if not private.intake_window(p_starts_at)
     or extract(epoch from p_starts_at)::bigint % 900 <> 0
     or local_start::date <> local_end::date
     or extract(dow from local_start)::smallint <> all (days)
     or local_start::time < (cal #>> '{hours,work_start}')::time
     or local_end::time > (cal #>> '{hours,work_end}')::time then
    raise exception 'not a time the attorney takes consultations' using errcode = '22023', hint = 'intake_slot';
  end if;
  -- Busy with anything that doesn't repeat (a booking made a moment ago included). Repeating events the app checks.
  select exists (
    select 1 from jsonb_array_elements(cal -> 'busy') b
    where b ->> 'recurrence' is null and case
      when (b ->> 'all_day')::boolean then (b ->> 'start_date')::date <= local_start::date and (b ->> 'end_date')::date > local_start::date
      else (b ->> 'starts_at')::timestamptz < ends and (b ->> 'ends_at')::timestamptz > p_starts_at end
  ) into clash;
  if clash then
    raise exception 'not a time the attorney takes consultations' using errcode = '22023', hint = 'intake_slot';
  end if;

  -- An event on a client is seen by whoever can open the client, its organizer included.
  opens := who.attorney = any (private.members_opening(inq.workspace_id, private.deciding_matters('client', inq.client_id)));
  insert into public.events (workspace_id, kind, title, description, client_id, visibility, organizer_id, created_by, starts_at, ends_at, time_zone)
  values (inq.workspace_id, 'consultation', left('Consultation: ' || inq.name, 300), 'Booked from the intake form.',
          case when opens then inq.client_id end, case when opens then 'default' else 'private' end, who.attorney, who.attorney, p_starts_at, ends, zone)
  returning id into ev;
  update public.intake_inquiries set event_id = ev where id = inq.id;
  perform private.audit(inq.workspace_id, 'client.consultation_booked',
    format('%s booked a consultation from the intake form', inq.name), 'client', inq.client_id::text,
    jsonb_build_object('inquiry_id', inq.id, 'event_id', ev, 'starts_at', p_starts_at));
  return jsonb_build_object('starts_at', p_starts_at, 'ends_at', ends, 'time_zone', zone);
end;
$$;
revoke all on function public.book_consultation(text, text, timestamptz) from public, anon;
grant execute on function public.book_consultation(text, text, timestamptz) to authenticated, service_role;

-- ───────────────────────────── 8. what a wall hides ─────────────────────────────
-- Where a line in the audit log about a person belongs: with their client, or, for someone with none who's only on walled
-- matters, with one of those (one that `who`, who did it, can open). Neither for anyone else, whom the firm's owners can open.
create or replace function private.person_behind(person uuid, who uuid)
returns table (matter uuid, client uuid) language plpgsql stable security definer set search_path = '' as $$
declare
  at_id uuid := private.decided_by('person', person);
begin
  select p.client_id into client from public.people p where p.id = at_id;
  if client is null and not exists (
      select 1 from public.matter_parties mp join public.matters m on m.id = mp.matter_id where mp.person_id = at_id and m.access <> 'walled') then
    select m.id into matter from public.matter_parties mp join public.matters m on m.id = mp.matter_id
    where mp.person_id = at_id order by private.agreement_member_reads_matter(who, m.id) desc, m.created_at, m.id limit 1;
  end if;
  return next;
end;
$$;
revoke all on function private.person_behind(uuid, uuid) from public, anon;
grant execute on function private.person_behind(uuid, uuid) to authenticated, service_role;

-- As before (20261224001100 and 20261209000700), with that for a person.
create or replace function private.audit_record_merge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kept_label text;
  behind_matter uuid;
  behind_client uuid;
begin
  if new.object = 'client' then
    select c.name into kept_label from public.clients c where c.id = new.kept_id;
  else
    select b.matter, b.client into behind_matter, behind_client from private.person_behind(new.kept_id, new.merged_by) b;
    select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email) into kept_label from public.people p where p.id = new.kept_id;
  end if;
  perform private.audit(new.workspace_id, new.object || '.merged',
    format('Merged the %s %s into %s', new.object, new.merged_name, kept_label),
    new.object, new.kept_id::text,
    jsonb_build_object('merged_id', new.merged_id, 'merged_name', new.merged_name, 'moved', new.moved, 'took', to_jsonb(new.took)),
    new.merged_by, behind_matter, behind_client);
  return null;
end;
$$;

create or replace function private.audit_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_ jsonb := to_jsonb(new);
  kind text := case tg_table_name when 'clients' then 'client' when 'matters' then 'matter' else 'person' end;
  label text := coalesce(row_ ->> 'name', concat_ws(' ', row_ ->> 'first_name', row_ ->> 'last_name'))
    || coalesce(' (' || (row_ ->> 'number') || ')', '');
  behind_matter uuid;
  behind_client uuid;
begin
  -- A matter's line and a client's sit behind their own wall.
  if kind = 'person' and (old.deleted_at is null) <> (new.deleted_at is null) then
    select b.matter, b.client into behind_matter, behind_client from private.person_behind(new.id, (select auth.uid())) b;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    perform private.audit(new.workspace_id, kind || '.deleted', format('Deleted the %s %s', kind, label),
      kind, new.id::text, '{}'::jsonb, new.deleted_by, behind_matter, behind_client);
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform private.audit(new.workspace_id, kind || '.restored', format('Restored the %s %s', kind, label),
      kind, new.id::text, jsonb_build_object('deleted_at', old.deleted_at), null, behind_matter, behind_client);
  end if;
  return null;
end;
$$;

-- A rate for a matter or a client is read by whoever could read it before and can open what it's for: a merge gives each
-- matter that moves its own.
drop policy billing_rates_select on public.billing_rates;
create policy billing_rates_select on public.billing_rates for select to authenticated
  using (((select private.can_see_billing(workspace_id)) or (timekeeper_id = (select auth.uid()) and (select private.is_workspace_member(workspace_id))))
         and (matter_id is null or (select private.can_read_matter(matter_id)))
         and (client_id is null or (select private.can_read_client(client_id))));

-- ───────────────────────────── 9. a page left open ─────────────────────────────
-- What's saved from the page of a client or a person merged since it was opened goes where the rest of theirs went. It's
-- refused as anything on that record is to someone who can't open it.
create or replace function private.on_kept_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.clients c join public.record_merges r on r.object = 'client' and r.merged_id = c.id and r.merged_at = c.deleted_at
             where c.id = new.client_id) then
    new.client_id := private.merged_to('client', new.client_id);
  end if;
  return new;
end;
$$;
revoke all on function private.on_kept_client() from public, anon, authenticated;
create or replace function private.on_kept_person()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.people p join public.record_merges r on r.object = 'person' and r.merged_id = p.id and r.merged_at = p.deleted_at
             where p.id = new.person_id) then
    new.person_id := private.merged_to('person', new.person_id);
  end if;
  return new;
end;
$$;
revoke all on function private.on_kept_person() from public, anon, authenticated;
do $$
declare
  t text;
begin
  -- "aa_" so they run before the triggers that check a client against its matter.
  foreach t in array array[
    'activities', 'tasks', 'client_updates', 'client_promises', 'people', 'matters', 'matter_parties', 'events', 'documents', 'meeting_sessions'
  ] loop
    execute format('create trigger aa_on_kept_client before insert on public.%I for each row execute function private.on_kept_client()', t);
  end loop;
  foreach t in array array['activities', 'tasks', 'matter_parties'] loop
    execute format('create trigger aa_on_kept_person before insert on public.%I for each row execute function private.on_kept_person()', t);
  end loop;
end;
$$;

-- ───────────────────────────── 10. merges before today ─────────────────────────────
-- What an earlier merge left on the merged record goes where it would go now: with its matter's client (which only a merge
-- changes), or to the client the merged one went into. Only records: what a rate or a share left behind did stopped with
-- the merge. What's on no matter stays on a merged client that was restored since, as some of that is its own.
do $$
declare
  t text;
begin
  create temporary table merged_clients on commit drop as
    select distinct on (c.id) c.id as gone, private.merged_to('client', c.id) as keep, r.merged_by, c.name, c.workspace_id
    from public.record_merges r join public.clients c on c.id = r.merged_id and c.deleted_at = r.merged_at
    join public.clients k on k.id = private.merged_to('client', c.id)
    where r.object = 'client' order by c.id, r.merged_at desc;
  create temporary table merged_people on commit drop as
    select distinct on (p.id) p.id as gone, private.merged_to('person', p.id) as keep, r.merged_by, p.workspace_id,
           btrim(concat_ws(' ', p.first_name, p.last_name)) as name
    from public.record_merges r join public.people p on p.id = r.merged_id and p.deleted_at = r.merged_at
    join public.people k on k.id = private.merged_to('person', p.id)
    where r.object = 'person' order by p.id, r.merged_at desc;

  -- No merge is running, which is what an invoice's lock and a promise's check ask, and a sent update may have to go
  -- further than one merge took it.
  alter table public.invoices disable trigger invoices_lock;
  alter table public.client_promises disable trigger client_promises_check;
  alter table public.client_updates disable trigger client_updates_check_move;
  foreach t in array array[
    'events', 'meeting_sessions', 'invoices', 'time_entries', 'expenses', 'client_updates', 'client_promises',
    'intake_assumptions', 'intake_reviews', 'case_theory_versions', 'release_requests',
    'workflow_runs', 'workflow_proposals', 'workflow_jobs', 'workflow_events'
  ] loop
    execute format('update public.%I x set client_id = m.client_id from public.matters m where m.id = x.matter_id and x.client_id <> m.client_id', t);
    execute format('update public.%I x set client_id = g.keep from merged_clients g where x.client_id = g.gone and x.matter_id is null', t);
  end loop;
  update public.client_promises x set audience_id = g.keep from merged_people g where x.audience_id = g.gone;
  alter table public.client_updates enable trigger client_updates_check_move;
  alter table public.client_promises enable trigger client_promises_check;
  alter table public.invoices enable trigger invoices_lock;
  update public.profile_requests x set client_id = g.keep from merged_clients g where x.client_id = g.gone;
  update public.intake_inquiries x set client_id = g.keep from merged_clients g where x.client_id = g.gone;
  update public.intake_inquiries i set matches_client = false
    where i.matches_client and exists (select 1 from merged_clients g where g.keep = i.client_id) and not exists (
      select 1 from private.intake_all_hits(i.workspace_id, array_prepend(i.name, i.other_parties), i.client_id) h where h.kind = 'client');
  update public.agreement_recipients x set person_id = g.keep from merged_people g where x.person_id = g.gone;

  -- Other names, and the merged record's own.
  insert into public.name_aliases (workspace_id, client_id, alias, created_by, created_at)
    select a.workspace_id, g.keep, a.alias, a.created_by, a.created_at
    from public.name_aliases a join merged_clients g on a.client_id = g.gone on conflict do nothing;
  insert into public.name_aliases (workspace_id, person_id, alias, created_by, created_at)
    select a.workspace_id, g.keep, a.alias, a.created_by, a.created_at
    from public.name_aliases a join merged_people g on a.person_id = g.gone on conflict do nothing;
  delete from public.name_aliases a using merged_clients g where a.client_id = g.gone;
  delete from public.name_aliases a using merged_people g where a.person_id = g.gone;
  insert into public.name_aliases (workspace_id, client_id, alias, created_by)
    select g.workspace_id, g.keep, n.bare, g.merged_by
    from merged_clients g
    join public.clients k on k.id = g.keep
    cross join lateral (select btrim(regexp_replace(g.name, ' \(web inquiry( \d+)?\)$', '')) as bare) n
    where g.merged_by is not null and length(n.bare) between 1 and 200 and private.fold(n.bare) <> private.fold(k.name)
  on conflict do nothing;
  insert into public.name_aliases (workspace_id, person_id, alias, created_by)
    select g.workspace_id, g.keep, g.name, g.merged_by
    from merged_people g join public.people k on k.id = g.keep
    where g.merged_by is not null and length(g.name) between 1 and 200
      and private.fold(g.name) <> private.fold(btrim(concat_ws(' ', k.first_name, k.last_name)))
  on conflict do nothing;

  -- What moved was counted with things in it that not everyone who reads it can open, and can't be counted again.
  alter table public.record_merges disable trigger record_merges_audit;
  update public.record_merges set moved = '{}' where moved <> '{}';
  alter table public.record_merges enable trigger record_merges_audit;
  -- Lines about people only walled matters know go behind one of those. Nothing they say changes.
  alter table public.audit_events disable trigger audit_events_no_update;
  update public.audit_events e set matter_id = l.matter, client_id = l.client
  from (select x.id, b.matter, b.client
        from public.audit_events x join public.people p on p.id::text = x.target_id
        cross join lateral private.person_behind(p.id, x.actor_id) b
        where x.target_type = 'person' and x.matter_id is null and x.client_id is null) l
  where e.id = l.id and (l.matter is not null or l.client is not null);
  alter table public.audit_events enable trigger audit_events_no_update;
end;
$$;
