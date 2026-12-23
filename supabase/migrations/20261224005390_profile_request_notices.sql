-- S6: a request that came through someone's published page reaches them, and becomes a client
-- (docs/phases/s-site-and-directory.md).
--
-- 1. A request keeps the firm the page was published under, and the other people the visitor named.
-- 2. Notices: a new request, a student's answer to an invitation, and what the staff's check of a bar admission found.
--    A request or an answer obeys its own switch; a bar admission's outcome always arrives.
-- 3. public.add_request_to_clients: the lawyer turns a consultation request into a lead at that firm, with the inquiry
--    and its conflict search beside it, exactly as the firm's own intake form does (20261224003800).

-- ───────────────────────────── 1. what a request keeps ─────────────────────────────
alter table public.profile_requests
  -- Whose page it came through. A request can only become a client of this firm.
  add column to_workspace uuid references public.workspaces (id) on delete set null,
  add column other_parties text[] not null default '{}' check (cardinality(other_parties) <= 10 and array_position(other_parties, null) is null),
  add column client_id uuid references public.clients (id) on delete set null;
create index profile_requests_to_workspace_idx on public.profile_requests (to_workspace);
create index profile_requests_client_idx on public.profile_requests (client_id);

update public.profile_requests r set to_workspace = v.workspace_id
  from public.member_profile_versions v where v.user_id = r.to_user and v.status = 'published';

create or replace function private.set_request_workspace()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.to_workspace := (select v.workspace_id from public.member_profile_versions v where v.user_id = new.to_user and v.status = 'published');
  return new;
end;
$$;
revoke all on function private.set_request_workspace() from public, anon, authenticated;
create trigger profile_requests_set_workspace before insert on public.profile_requests
  for each row execute function private.set_request_workspace();

-- As 20261224005290's, with the other people named.
drop function public.request_consultation(text, text, text, text, text);
create function public.request_consultation(p_slug text, p_name text, p_email text, p_phone text, p_message text, p_others text[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  made uuid;
  mail text := lower(btrim(p_email));
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server saves consultation requests' using errcode = 'insufficient_privilege';
  end if;
  select v.user_id into target
    from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id
    where v.slug = p_slug and v.status = 'published' and v.content ->> 'kind' = 'lawyer' and m.open_to_requests;
  if target is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('spector:consult:' || mail, 0));
  if (select count(*) from public.profile_requests r where lower(r.from_email) = mail and r.created_at > now() - interval '1 day') >= 10
     or (select count(*) from public.profile_requests r where lower(r.from_email) = mail and r.to_user = target and r.created_at > now() - interval '1 day') >= 3 then
    return null;
  end if;
  insert into public.profile_requests (to_user, kind, from_name, from_email, from_phone, message, other_parties)
    values (target, 'consultation', btrim(p_name), mail, nullif(btrim(p_phone), ''), btrim(p_message),
      (select coalesce(array_agg(distinct left(btrim(x), 200)) filter (where length(btrim(x)) >= 2), '{}') from unnest(coalesce(p_others, '{}')) x))
    returning id into made;
  return made;
end;
$$;
revoke all on function public.request_consultation(text, text, text, text, text, text[]) from public, anon;
grant execute on function public.request_consultation(text, text, text, text, text, text[]) to authenticated, service_role;

-- ───────────────────────────── 2. notices ─────────────────────────────
alter table public.notifications
  add column request_id uuid references public.profile_requests (id) on delete cascade,
  add column admission_id uuid references public.bar_admissions (id) on delete cascade;
create index notifications_request_idx on public.notifications (request_id) where request_id is not null;
create index notifications_admission_idx on public.notifications (admission_id) where admission_id is not null;

-- Each check that lists notice kinds gains these, whatever other kinds it holds by now. `detail` names who asked or
-- who answered, or the state of the admission: how it turned out is read from the request or the admission itself.
do $$
declare
  c record;
begin
  for c in
    select conname, pg_catalog.pg_get_constraintdef(oid) as def from pg_catalog.pg_constraint
    where conrelid = 'public.notifications'::regclass
      and conname in ('notifications_kind_check', 'notifications_record_needed', 'notifications_detail_kind')
  loop
    if c.def not like '%ARRAY[%' then
      raise exception 'notifications check % has no list of kinds', c.conname;
    end if;
    execute format('alter table public.notifications drop constraint %I', c.conname);
    execute format('alter table public.notifications add constraint %I %s', c.conname,
      replace(c.def, 'ARRAY[', 'ARRAY[''request''::text, ''request_answer''::text, ''bar_check''::text, '));
  end loop;
end $$;
alter table public.notifications
  add constraint notifications_request_pair check ((kind in ('request', 'request_answer')) = (request_id is not null)),
  add constraint notifications_admission_pair check ((kind = 'bar_check') = (admission_id is not null));

alter table public.notification_preferences add column requests boolean not null default true;
grant insert (requests), update (requests) on public.notification_preferences to authenticated;

create or replace function private.notify_profile_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
  ws uuid;
  who text;
begin
  if tg_op = 'INSERT' then
    recipient := new.to_user;
    ws := new.to_workspace;
    who := new.from_name;
  else
    if new.status = old.status then return null; end if;
    -- Answered: the notice that asked for an answer is dealt with.
    update public.notifications n set read_at = now() where n.request_id = new.id and n.kind = 'request' and n.read_at is null;
    if new.kind <> 'interview' then return null; end if;
    recipient := new.from_user;
    ws := new.from_workspace;
    who := coalesce(
      (select v.content ->> 'name' from public.member_profile_versions v where v.user_id = new.to_user and v.status = 'published'),
      'A student');
  end if;
  insert into public.notifications (workspace_id, user_id, kind, request_id, detail)
  select ws, recipient, case when tg_op = 'INSERT' then 'request' else 'request_answer' end, new.id, left(who, 200)
  where exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = recipient)
    and not exists (select 1 from public.notification_preferences p where p.workspace_id = ws and p.user_id = recipient and not p.requests);
  return null;
end;
$$;
revoke all on function private.notify_profile_request() from public, anon, authenticated;
create trigger profile_requests_notify after insert or update of status on public.profile_requests
  for each row execute function private.notify_profile_request();

-- A bar admission belongs to a person, not a firm: its outcome goes to the firm they publish under, else the first
-- they joined.
create or replace function private.notify_bar_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = old.status or new.status = 'pending' then return null; end if;
  insert into public.notifications (workspace_id, user_id, kind, admission_id, detail)
  select m.workspace_id, m.user_id, 'bar_check', new.id, new.state
  from public.workspace_members m
  where m.user_id = new.user_id
  order by exists (select 1 from public.member_profile_versions v
                   where v.user_id = m.user_id and v.workspace_id = m.workspace_id and v.status = 'published') desc,
           m.created_at, m.workspace_id
  limit 1;
  return null;
end;
$$;
revoke all on function private.notify_bar_check() from public, anon, authenticated;
create trigger bar_admissions_notify after update of status on public.bar_admissions
  for each row execute function private.notify_bar_check();

-- ───────────────────────────── 3. a request becomes a client ─────────────────────────────
alter table public.intake_inquiries
  add column source text not null default 'form' check (source in ('form', 'profile'));

-- On the lead's trail, as submit_intake writes for the form. A trigger: only those write the log for a member.
create or replace function private.audit_profile_inquiry()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.workspace_id, 'client.inquiry_received',
    format('A consultation request added the lead %s', (select c.name from public.clients c where c.id = new.client_id)),
    'client', new.client_id::text,
    jsonb_build_object('inquiry_id', new.id, 'possible_conflict', new.possible_conflict, 'matches_client', new.matches_client));
  return null;
end;
$$;
revoke all on function private.audit_profile_inquiry() from public, anon, authenticated;
create trigger intake_inquiries_audit_profile after insert on public.intake_inquiries
  for each row when (new.source = 'profile') execute function private.audit_profile_inquiry();

-- The lawyer asked adds the person as a lead they're responsible for. Always a new lead, never merged into a client of
-- the same name. The search runs past every wall and keeps only whether anything matched; what matched is read later
-- under the reader's own walls. Added twice, it answers with the first lead.
create or replace function public.add_request_to_clients(p_id uuid, ws uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.profile_requests;
  client uuid := gen_random_uuid();
  any_hit boolean;
  client_hit boolean;
  lead_name text;
begin
  select * into r from public.profile_requests x where x.id = p_id and x.to_user = me for update;
  if not found or r.kind <> 'consultation' then
    raise exception 'Only the lawyer asked adds a request to Clients.' using errcode = '42501';
  end if;
  if r.client_id is not null then
    return r.client_id;
  end if;
  if r.to_workspace is distinct from ws or not private.can_create_in_firm(ws) then
    raise exception 'This request came through another firm''s page.' using errcode = '42501', hint = 'request_firm';
  end if;

  -- Before the lead exists, so it can't find itself.
  select coalesce(sum(h.hits), 0) > 0, coalesce(sum(h.hits) filter (where h.kind = 'client'), 0) > 0
    into any_hit, client_hit
  from private.intake_all_hits(ws, array_prepend(r.from_name, r.other_parties), null) h;

  perform set_config('spector.conflict_check',
    jsonb_build_object('query', r.from_name, 'hits', (
      select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from public.conflict_search(r.from_name, ws) h))::text, true);
  for attempt in 1..20 loop
    lead_name := case attempt
      when 1 then r.from_name
      when 2 then r.from_name || ' (web inquiry)'
      else r.from_name || format(' (web inquiry %s)', attempt - 1) end;
    begin
      insert into public.clients (id, workspace_id, kind, name, status, email, phone, source, responsible_id, created_by)
      values (client, ws, 'person', lead_name, 'lead', r.from_email, r.from_phone, 'Spector profile', me, me);
      exit;
    exception when unique_violation then
      if attempt = 20 then
        raise;
      end if;
    end;
  end loop;
  perform set_config('spector.conflict_check', '', true);

  insert into public.intake_inquiries
    (id, workspace_id, client_id, kind, name, email, phone, summary, other_parties, possible_conflict, matches_client, source, created_at)
  values (r.id, ws, client, 'person', r.from_name, r.from_email, r.from_phone, r.message, r.other_parties, any_hit, client_hit, 'profile', r.created_at);
  update public.profile_requests x
    set client_id = client, status = 'done', answered_at = coalesce(x.answered_at, now()) where x.id = r.id;
  return client;
end;
$$;
revoke all on function public.add_request_to_clients(uuid, uuid) from public, anon;
grant execute on function public.add_request_to_clients(uuid, uuid) to authenticated;
