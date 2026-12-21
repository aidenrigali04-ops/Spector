-- Phase 3, Slice 1: the intake form.
--
-- A firm that has published its brand kit has a public intake form at its portal address. Someone asking for help
-- fills it in: who they are, how to reach them, what it's about, and anyone else involved. Sending it creates a
-- lead in Clients and runs the conflict search on every name given, for staff to review. Nothing about the firm's
-- clients goes back to the inquirer: the form says thank you and nothing else.
--
-- 1. public.intake_inquiries: one row per inquiry, beside the lead it created. Members read it when they can read
--    that lead (its walls are the lead's). Members never write it directly; review_intake records the review.
-- 2. public.intake_form and public.submit_intake are the public page's side. The inquirer has no account, so they
--    run as the app's server connection and refuse members and visitors. submit_intake always creates a new lead:
--    an inquiry that matches an existing client is flagged for staff, never merged into it.
-- 3. The search at submission runs past every wall (it's the database's own), so the inquiry keeps only whether
--    anything matched, and whether one of the matches is a client. What matched is never stored.
-- 4. public.intake_conflicts runs the search again as the reader, under their walls, for each name the inquiry gave.
--    public.intake_hidden_hits says how many matches the reader can't see, as matter_conflict_review does.
-- 5. Staff answer with the review column: no conflict ('clear') or a conflict. As for matters (20261222100000), only
--    someone who sees every match may say there's no conflict; anyone who reads the lead may call it a conflict.

-- ───────────────────────────── 1. inquiries ─────────────────────────────

create table public.intake_inquiries (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null unique,
  kind public.client_kind not null,
  name text not null check (length(name) between 1 and 200 and name = btrim(name)),
  email text check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text check (phone is null or length(phone) between 1 and 40),
  summary text not null check (length(summary) between 1 and 4000),
  -- Everyone else the inquirer named (the other side, a business, a spouse): searched like the inquirer.
  other_parties text[] not null default '{}' check (
    cardinality(other_parties) <= 10
    and array_position(other_parties, null) is null
  ),
  -- What the search at submission found, without saying what: anything, and whether one was a client.
  possible_conflict boolean not null,
  matches_client boolean not null,
  review text not null default 'pending' check (review in ('pending', 'clear', 'conflict')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((review = 'pending') = (reviewed_at is null)),
  check (not matches_client or possible_conflict),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);
create index intake_inquiries_workspace_idx on public.intake_inquiries (workspace_id, created_at desc);
create index intake_inquiries_reviewed_by_idx on public.intake_inquiries (reviewed_by);
create index intake_inquiries_client_idx on public.intake_inquiries (client_id, workspace_id);

alter table public.intake_inquiries enable row level security;
revoke all on public.intake_inquiries from anon;
revoke insert, update, delete, truncate on public.intake_inquiries from authenticated;

-- The lead's own reading rule: its walls, its firm.
create policy intake_inquiries_select on public.intake_inquiries for select to authenticated
  using (private.can_read_client(client_id));

-- ───────────────────────────── 2. the public form ─────────────────────────────

-- The firm a published portal address belongs to, or null. Invoker: from the definer steps below it finds any firm;
-- a member calling it finds only their own.
create or replace function private.intake_firm(p_address text)
returns uuid language sql stable security invoker set search_path = '' as $$
  select k.workspace_id
  from public.brand_kits k
  join public.workspaces w on w.id = k.workspace_id and w.kind = 'org'
  where k.stage = 'published' and k.portal_address = lower(btrim(p_address))
$$;
revoke all on function private.intake_firm(text) from public, anon;
grant execute on function private.intake_firm(text) to authenticated, service_role;

-- What the form shows: the firm's name and its published brand, its logo as a data URL. Null for an address no
-- firm has published.
create or replace function public.intake_form(p_address text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ws uuid;
begin
  perform private.agreement_server_only();
  ws := private.intake_firm(p_address);
  if ws is null then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'firm', w.name,
      'color', k.color,
      'font', k.font,
      'footer', k.footer_contact,
      'privacy_url', nullif(k.privacy_url, ''),
      'logo', (select 'data:' || a.content_type || ';base64,' || translate(encode(a.bytes, 'base64'), E'\n', '')
               from public.brand_assets a where a.id = k.logo_light and a.workspace_id = ws))
    from public.brand_kits k
    join public.workspaces w on w.id = k.workspace_id
    where k.workspace_id = ws and k.stage = 'published'
  );
end;
$$;
revoke all on function public.intake_form(text) from public, anon;
grant execute on function public.intake_form(text) to authenticated, service_role;

-- How many matches the conflict search finds for the names, by kind, outside `skip` (the inquiry's own lead).
-- Invoker: from the definer steps below it counts past every wall; a member calling it counts what they may see.
create or replace function private.intake_all_hits(ws uuid, names text[], skip uuid)
returns table (kind text, hits bigint) language sql stable security invoker set search_path = '' as $$
  select h.kind, count(*)
  from unnest(names) as n(name)
  cross join lateral public.conflict_search(n.name, ws) h
  where skip is null or h.record_id is distinct from skip
  group by h.kind
$$;
revoke all on function private.intake_all_hits(uuid, text[], uuid) from public, anon;
grant execute on function private.intake_all_hits(uuid, text[], uuid) to authenticated, service_role;

-- An inquiry sent from a firm's form. Creates a lead (always a new one) and the inquiry beside it, with the conflict
-- search's verdict. Sent twice with the same id, it does nothing the second time. Returns nothing the inquirer
-- could learn the firm's clients from.
create or replace function public.submit_intake(
  p_address text,
  p_id uuid,
  p_kind public.client_kind,
  p_name text,
  p_email text,
  p_phone text,
  p_summary text,
  p_other_parties text[] default '{}'
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  client uuid := gen_random_uuid();
  given_name text := btrim(coalesce(p_name, ''));
  given_email text := nullif(btrim(coalesce(p_email, '')), '');
  given_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  given_summary text := btrim(coalesce(p_summary, ''));
  parties text[];
  any_hit boolean;
  client_hit boolean;
  owner uuid;
  lead_name text;
begin
  perform private.agreement_server_only();
  ws := private.intake_firm(p_address);
  if ws is null then
    raise exception 'no intake form at this address' using errcode = 'P0002', hint = 'intake_not_found';
  end if;
  -- One firm's form, one request at a time: a resend waits for the first and finds its inquiry.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spector.intake:' || ws::text));
  if exists (select 1 from public.intake_inquiries i where i.id = p_id) then
    return;
  end if;
  if (select count(*) from public.intake_inquiries i where i.workspace_id = ws and i.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many inquiries' using errcode = 'P0001', hint = 'intake_busy';
  end if;

  select coalesce(array_agg(distinct left(btrim(x), 200)) filter (where length(btrim(x)) >= 2), '{}')
    into parties
  from unnest(coalesce(p_other_parties, '{}')) as x;
  if cardinality(parties) > 10 then
    raise exception 'at most ten other people or businesses' using errcode = '22023', hint = 'intake_invalid';
  end if;
  if length(given_name) = 0 or length(given_summary) = 0 or (given_email is null and given_phone is null) then
    raise exception 'a name, what it is about, and an email or phone are needed' using errcode = '22023', hint = 'intake_invalid';
  end if;

  -- Before the lead exists, so it can't find itself.
  select coalesce(sum(h.hits), 0) > 0, coalesce(sum(h.hits) filter (where h.kind = 'client'), 0) > 0
    into any_hit, client_hit
  from private.intake_all_hits(ws, array_prepend(given_name, parties), null) h;

  -- The audit line on the new lead keeps the name searched and how many it found (audit_client).
  perform set_config('spector.conflict_check',
    jsonb_build_object('query', given_name, 'hits', (
      select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from public.conflict_search(given_name, ws) h))::text, true);
  -- A firm's client names are its own (client_name_free): a name already taken gets a mark that says where the
  -- lead came from, and the inquiry keeps the name as given. The existing client is never touched.
  owner := coalesce(
    (select m.user_id from public.workspace_members m where m.workspace_id = ws and m.role = 'owner' order by m.created_at limit 1),
    (select w.created_by from public.workspaces w where w.id = ws));
  for attempt in 1..20 loop
    lead_name := case attempt
      when 1 then given_name
      when 2 then left(given_name, 180) || ' (web inquiry)'
      else left(given_name, 180) || format(' (web inquiry %s)', attempt - 1) end;
    begin
      insert into public.clients (id, workspace_id, kind, name, status, email, phone, source, created_by)
      values (client, ws, p_kind, lead_name, 'lead', given_email, given_phone, 'Intake form', owner);
      exit;
    exception when unique_violation then
      if attempt = 20 then
        raise;
      end if;
    end;
  end loop;
  perform set_config('spector.conflict_check', '', true);

  insert into public.intake_inquiries
    (id, workspace_id, client_id, kind, name, email, phone, summary, other_parties, possible_conflict, matches_client)
  values (p_id, ws, client, p_kind, given_name, given_email, given_phone, given_summary, parties, any_hit, client_hit);

  perform private.audit(ws, 'client.inquiry_received',
    format('An inquiry from the intake form added the lead %s', lead_name),
    'client', client::text,
    jsonb_build_object('inquiry_id', p_id, 'possible_conflict', any_hit, 'matches_client', client_hit));
end;
$$;
revoke all on function public.submit_intake(text, uuid, public.client_kind, text, text, text, text, text[]) from public, anon;
grant execute on function public.submit_intake(text, uuid, public.client_kind, text, text, text, text, text[])
  to authenticated, service_role;

-- ───────────────────────────── 4. what the reader may see ─────────────────────────────

-- The conflict search on each name an inquiry gave, as the reader runs it: their walls apply. The inquiry's own lead
-- isn't a match. Empty for an inquiry the reader can't read.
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
  where i.id = p_inquiry and h.record_id is distinct from i.client_id
  order by n.ord
$$;
revoke all on function public.intake_conflicts(uuid) from public, anon;
grant execute on function public.intake_conflicts(uuid) to authenticated, service_role;


-- How many matches the inquiry's names have in all, past every wall, outside its own lead. Null for an inquiry the
-- caller can't read. A count, as matter_conflict_review gives one: it says how many are hidden, never what.
create or replace function private.intake_hit_total(p_inquiry uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select (select coalesce(sum(h.hits), 0)
          from private.intake_all_hits(i.workspace_id, array_prepend(i.name, i.other_parties), i.client_id) h)::integer
  from public.intake_inquiries i
  where i.id = p_inquiry and private.can_read_client(i.client_id)
$$;
revoke all on function private.intake_hit_total(uuid) from public, anon;
grant execute on function private.intake_hit_total(uuid) to authenticated, service_role;

-- How many of the inquiry's matches the reader can't see: all of them, less those intake_conflicts gives them.
-- Null for an inquiry they can't read.
create or replace function public.intake_hidden_hits(p_inquiry uuid)
returns integer language sql stable security invoker set search_path = '' as $$
  -- greatest() skips a null, so the unreadable case is kept apart.
  select case when t.total is null then null
              else greatest(t.total - (select count(*) from public.intake_conflicts(p_inquiry)), 0)::integer end
  from (select private.intake_hit_total(p_inquiry) as total) t
$$;
revoke all on function public.intake_hidden_hits(uuid) from public, anon;
grant execute on function public.intake_hidden_hits(uuid) to authenticated, service_role;

-- ───────────────────────────── 5. the review ─────────────────────────────

-- Staff answer with the review column alone; who and when are stamped here.
grant update (review) on public.intake_inquiries to authenticated;
create policy intake_inquiries_update on public.intake_inquiries for update to authenticated
  using (private.can_read_client(client_id))
  with check (private.can_read_client(client_id));

-- Runs as the person reviewing (not a definer), so their walls decide what they see. 'clear' needs every match
-- in sight; 'conflict' anyone who reads the lead may say. Nobody sets an inquiry back to pending.
create or replace function private.guard_intake_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.review is not distinct from old.review then
    return new;
  end if;
  if (select auth.uid()) is null then
    return new;
  end if;
  if new.review = 'pending' then
    raise exception 'A reviewed inquiry is answered clear or conflict.' using errcode = '23514';
  end if;
  if new.review = 'clear' and coalesce(public.intake_hidden_hits(new.id), 1) > 0 then
    raise exception 'No conflict is said by someone who can see everything the conflict search found.'
      using errcode = '23514', detail = 'intake_hidden_hits';
  end if;
  new.reviewed_by := (select auth.uid());
  new.reviewed_at := now();
  return new;
end;
$$;
revoke all on function private.guard_intake_review() from public, anon, authenticated;
create trigger intake_inquiries_guard_review before update of review on public.intake_inquiries
  for each row execute function private.guard_intake_review();

-- Each answer on the lead's trail.
create or replace function private.audit_intake_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.review is not distinct from old.review then
    return null;
  end if;
  perform private.audit(new.workspace_id,
    case new.review when 'clear' then 'client.inquiry_cleared' else 'client.inquiry_conflict' end,
    case new.review
      when 'clear' then format('Found no conflict in the inquiry from %s', new.name)
      else format('Found a conflict in the inquiry from %s', new.name) end,
    'client', new.client_id::text,
    jsonb_build_object('inquiry_id', new.id, 'review', new.review));
  return null;
end;
$$;
revoke all on function private.audit_intake_review() from public, anon, authenticated;
create trigger intake_inquiries_audit_review after update of review on public.intake_inquiries
  for each row execute function private.audit_intake_review();
