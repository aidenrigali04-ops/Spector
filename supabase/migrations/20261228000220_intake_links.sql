-- Phase 3: a firm sends its intake form to a client it has just added (docs/phases/phase-3-client-portal.md).
--
-- 1. public.intake_links: a link to the firm's form for one client, good for fourteen days. Spector sends nothing: whoever
--    makes it passes it on. Only its hash is kept, so a link is shown once; making another leaves the ones already passed
--    on working, until one of them is answered. Then they all close.
-- 2. What they answer is an inquiry beside that client, never a new lead, with the same conflict search on every name and
--    the same time to book. It asks for no name or contact details: the firm has them.
-- 3. Whoever made a link still open, and the client's responsible attorney, hear when it's answered.
-- 4. Two clients merged: a link still opens for the one that's kept.

-- ───────────────────────────── 1. links ─────────────────────────────
create table public.intake_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  token_hash text not null unique,
  sent_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  answered_at timestamptz,
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);
create index intake_links_client_idx on public.intake_links (client_id, workspace_id);
create index intake_links_workspace_idx on public.intake_links (workspace_id);
create index intake_links_sent_by_idx on public.intake_links (sent_by);

-- Read by whoever reads the client, but for the hash. Written only by the functions below.
alter table public.intake_links enable row level security;
revoke all on public.intake_links from anon, authenticated;
grant select (id, workspace_id, client_id, sent_by, created_at, expires_at, answered_at) on public.intake_links to authenticated;
grant all on public.intake_links to service_role;
create policy intake_links_select on public.intake_links for select to authenticated
  using (private.can_read_client(client_id));

-- Made by whoever could have added the client. The firm's form has an address once its brand is published.
create function public.send_intake_form(p_client uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.clients;
  addr text;
  token text := private.agreement_new_token();
  until timestamptz := now() + interval '14 days';
begin
  -- Held, so a merge or a delete waits.
  select * into c from public.clients x where x.id = p_client and x.deleted_at is null for key share;
  if c.id is null or not private.can_see_linked(c.workspace_id, c.id, null) then
    raise exception 'That client isn''t there any more.' using errcode = 'P0002', hint = 'intake_client_gone';
  end if;
  if not private.can_create_in_firm(c.workspace_id) then
    raise exception 'An attorney, an admin or an owner sends the intake form.' using errcode = '42501', hint = 'intake_not_yours';
  end if;
  select k.portal_address into addr from public.brand_kits k where k.workspace_id = c.workspace_id and k.stage = 'published';
  if addr is null then
    raise exception 'Publish your firm''s brand first: it gives the intake form its address.' using errcode = '23514', hint = 'intake_no_address';
  end if;
  -- The ten newest are kept, and none that has run out.
  delete from public.intake_links l where l.client_id = c.id and l.answered_at is null
    and (l.expires_at <= now() or l.id not in (
      select n.id from public.intake_links n where n.client_id = c.id and n.answered_at is null order by n.created_at desc, n.id limit 9));
  insert into public.intake_links (workspace_id, client_id, token_hash, sent_by, expires_at)
  values (c.workspace_id, c.id, private.agreement_token_hash(token), auth.uid(), until);
  return jsonb_build_object('address', addr, 'token', token, 'expires_at', until);
end;
$$;
revoke all on function public.send_intake_form(uuid) from public, anon;
grant execute on function public.send_intake_form(uuid) to authenticated, service_role;

-- On the client's trail. A trigger: only those write the log for a member.
create function private.audit_intake_link()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'client.intake_link_made',
    format('Made a link to the intake form for %s', (select c.name from public.clients c where c.id = new.client_id)),
    'client', new.client_id::text, jsonb_build_object('expires_at', new.expires_at));
  return null;
end;
$$;
revoke all on function private.audit_intake_link() from public, anon, authenticated;
create trigger intake_links_audit after insert on public.intake_links
  for each row execute function private.audit_intake_link();

-- ───────────────────────────── 2. what the client does with one ─────────────────────────────
alter table public.intake_inquiries
  add column sent_by uuid references public.profiles (id) on delete set null,
  drop constraint intake_inquiries_source_check,
  add constraint intake_inquiries_source_check check (source in ('form', 'profile', 'sent'));
create index intake_inquiries_sent_by_idx on public.intake_inquiries (sent_by);

-- The link a token names at a firm's address, whether or not it's been answered; no row for one that opens nothing.
create function private.intake_link_at(p_address text, p_token text)
returns public.intake_links language sql stable security invoker set search_path = '' as $$
  select l from public.intake_links l
  join public.clients c on c.id = l.client_id and c.deleted_at is null
  where l.token_hash = private.agreement_token_hash(p_token) and l.workspace_id = private.intake_firm(p_address)
    and (l.answered_at is not null or l.expires_at > now())
$$;
revoke all on function private.intake_link_at(text, text) from public, anon;
grant execute on function private.intake_link_at(text, text) to authenticated, service_role;

-- Who it's for, to greet them by, or that it's been answered. Null for a link that opens nothing.
create function public.intake_link(p_address text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  l public.intake_links;
begin
  perform private.agreement_server_only();
  l := private.intake_link_at(p_address, p_token);
  if l.id is null then return null; end if;
  if l.answered_at is not null then return jsonb_build_object('answered', true); end if;
  return (select jsonb_build_object('answered', false, 'name', c.name, 'kind', c.kind, 'lead', c.status = 'lead') from public.clients c where c.id = l.client_id);
end;
$$;
revoke all on function public.intake_link(text, text) from public, anon;
grant execute on function public.intake_link(text, text) to authenticated, service_role;

-- What they answered. Returns the token a consultation is booked with, as submit_intake does; null for the same answer
-- sent twice.
create function public.answer_intake_link(p_address text, p_token text, p_id uuid, p_summary text, p_other_parties text[] default '{}')
returns text language plpgsql security definer set search_path = '' as $$
declare
  l public.intake_links;
  c public.clients;
  given text := btrim(coalesce(p_summary, ''));
  known text;
  parties text[];
  any_hit boolean;
  booking text := private.agreement_new_token();
begin
  perform private.agreement_server_only();
  l := private.intake_link_at(p_address, p_token);
  -- The client, then the link: the order a merge takes them in. Read again once held, as either may have moved.
  perform 1 from public.clients x where x.id = l.client_id for key share;
  perform 1 from public.intake_links x where x.id = l.id for update;
  l := private.intake_link_at(p_address, p_token);
  if l.id is null then
    raise exception 'this link opens nothing' using errcode = 'P0002', hint = 'intake_link';
  end if;
  if exists (select 1 from public.intake_inquiries i where i.id = p_id and i.client_id = l.client_id) then
    return null;
  end if;
  if l.answered_at is not null then
    raise exception 'this link has been answered' using errcode = 'P0002', hint = 'intake_answered';
  end if;
  select * into c from public.clients x where x.id = l.client_id;
  select coalesce(array_agg(distinct left(btrim(x), 200)) filter (where length(btrim(x)) >= 2), '{}') into parties
  from unnest(coalesce(p_other_parties, '{}')) as x;
  if length(given) not between 1 and 4000 or cardinality(parties) > 10 then
    raise exception 'what it is about, and at most ten other people or businesses' using errcode = '22023', hint = 'intake_invalid';
  end if;
  known := btrim(left(c.name, 200));
  -- Against everyone but themselves.
  select coalesce(sum(h.hits), 0) > 0 into any_hit from private.intake_all_hits(l.workspace_id, array_prepend(known, parties), c.id) h;

  -- They're the client the firm has: matches_client asks whether a stranger might be one.
  insert into public.intake_inquiries
    (id, workspace_id, client_id, kind, name, email, phone, summary, other_parties, possible_conflict, matches_client, source, sent_by,
     booking_token_hash, booking_expires_at)
  values (p_id, l.workspace_id, c.id, c.kind, known,
          case when length(c.email) <= 254 and c.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then c.email end,
          nullif(left(c.phone, 40), ''), given, parties, any_hit, false, 'sent', l.sent_by,
          private.agreement_token_hash(booking), now() + interval '7 days');
  update public.intake_links x set answered_at = now() where x.client_id = c.id and x.answered_at is null;
  perform private.audit(l.workspace_id, 'client.inquiry_received', format('%s answered the intake form', c.name), 'client', c.id::text,
    jsonb_build_object('inquiry_id', p_id, 'possible_conflict', any_hit, 'matches_client', false));
  return booking;
end;
$$;
revoke all on function public.answer_intake_link(text, text, uuid, text, text[]) from public, anon;
grant execute on function public.answer_intake_link(text, text, uuid, text, text[]) to authenticated, service_role;

-- ───────────────────────────── 3. who hears ─────────────────────────────
-- As 20261228000120's, and for a form the firm sent: whoever sent it and the client's responsible attorney, rather than
-- the firm's owners and admins.
create or replace function private.notify_inquiry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  hear uuid[];
begin
  -- A request through a lawyer's page is added to Clients by the lawyer it was for: they know.
  if new.source = 'profile' then return null; end if;
  if tg_op = 'UPDATE' then
    if new.review is distinct from old.review then
      update public.notifications n set read_at = now() where n.inquiry_id = new.id and n.read_at is null;
    end if;
    if new.event_id is null or new.event_id is not distinct from old.event_id then return null; end if;
    select array[e.organizer_id] into hear from public.events e where e.id = new.event_id;
    delete from public.notifications n where n.inquiry_id = new.id and n.user_id = any (hear);
  elsif new.source = 'sent' then
    select array[new.sent_by, c.responsible_id] into hear from public.clients c where c.id = new.client_id;
  else
    select array_agg(x.member) into hear from (
      select a.attorney as member from private.intake_attorney(new.workspace_id) a
      union all
      select m.user_id from public.workspace_members m where m.workspace_id = new.workspace_id and m.role in ('owner', 'admin')) x;
  end if;
  insert into public.notifications (workspace_id, user_id, kind, object, record_id, inquiry_id)
  select new.workspace_id, m.user_id, 'inquiry', 'client', new.client_id, new.id
  from public.workspace_members m
  where m.workspace_id = new.workspace_id and m.user_id = any (hear)
    and not exists (
      select 1 from public.notification_preferences p
      where p.workspace_id = new.workspace_id and p.user_id = m.user_id and not p.requests);
  return null;
end;
$$;

-- ───────────────────────────── 4. merges ─────────────────────────────
-- As 20261228000000's, with the links in its list.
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
