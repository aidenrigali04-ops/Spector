-- Phase 3, Slice 2: booking a consultation.
--
-- After sending the intake form, the inquirer picks an open time from the attorney's working hours, and it lands
-- on that attorney's calendar as a consultation for the new lead.
--
-- 1. public.intake_settings: who takes consultations from the form, and for how long. Without a row, the firm's
--    owner, for 30 minutes. Everyone at the firm reads it; owners and admins change it.
-- 2. submit_intake now returns a booking token: the inquirer's only key to their inquiry, kept as its hash, good for
--    seven days and for one booking.
-- 3. public.intake_availability: for a token, the attorney's hours and busy times (times only, never what) in a
--    range. It reads them through Calendar's own member_hours and member_busy, as the attorney, for that call only.
--    The app turns them into open slots; the inquirer is only ever shown slots.
-- 4. public.book_consultation: books one slot for a token, checking again under a lock that it's inside the
--    attorney's hours, far enough ahead, the right length, and free. The event is the attorney's, on the lead.

-- ───────────────────────────── 1. settings ─────────────────────────────

create table public.intake_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  -- A member; when they leave the firm, the owner takes consultations again (intake_attorney).
  consult_with uuid references auth.users (id) on delete set null,
  consult_minutes smallint not null default 30 check (consult_minutes in (15, 30, 45, 60)),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index intake_settings_consult_with_idx on public.intake_settings (consult_with);
create index intake_settings_updated_by_idx on public.intake_settings (updated_by);

create or replace function private.check_intake_settings()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.consult_with is not null and not exists (
    select 1 from public.workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.consult_with
  ) then
    raise exception 'Consultations are taken by someone at the firm.' using errcode = '23503';
  end if;
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.check_intake_settings() from public, anon, authenticated;
create trigger intake_settings_check before insert or update on public.intake_settings
  for each row execute function private.check_intake_settings();

alter table public.intake_settings enable row level security;
revoke all on public.intake_settings from anon;
revoke delete, truncate on public.intake_settings from authenticated;
create policy intake_settings_select on public.intake_settings for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy intake_settings_insert on public.intake_settings for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy intake_settings_update on public.intake_settings for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));

-- Who takes a firm's consultations, and for how long: the setting while that person is still at the firm, else the
-- owner who joined first.
create or replace function private.intake_attorney(ws uuid)
returns table (attorney uuid, minutes smallint) language sql stable security definer set search_path = '' as $$
  select coalesce(
      (select s.consult_with from public.workspace_members m
       where m.workspace_id = ws and m.user_id = s.consult_with),
      (select m.user_id from public.workspace_members m where m.workspace_id = ws and m.role = 'owner'
       order by m.created_at limit 1)),
    coalesce(s.consult_minutes, 30::smallint)
  from (select 1) one
  left join public.intake_settings s on s.workspace_id = ws
  -- The server, or someone at the firm.
  where coalesce(nullif(current_setting('role', true), ''), 'none') not in ('anon', 'authenticated') or private.is_workspace_member(ws)
$$;
revoke all on function private.intake_attorney(uuid) from public, anon;
grant execute on function private.intake_attorney(uuid) to authenticated, service_role;

-- ───────────────────────────── 2. the booking token ─────────────────────────────

alter table public.intake_inquiries
  add column booking_token_hash text unique,
  add column booking_expires_at timestamptz,
  add column event_id uuid,
  add constraint intake_inquiries_event_fkey foreign key (event_id, workspace_id)
    references public.events (id, workspace_id) on delete set null (event_id);
create index intake_inquiries_event_idx on public.intake_inquiries (event_id, workspace_id);

-- As 20261224003800's, returning the booking token (null when the same inquiry is sent again: the first send's
-- token is the only one).
drop function public.submit_intake(text, uuid, public.client_kind, text, text, text, text, text[]);
create function public.submit_intake(
  p_address text,
  p_id uuid,
  p_kind public.client_kind,
  p_name text,
  p_email text,
  p_phone text,
  p_summary text,
  p_other_parties text[] default '{}'
)
returns text language plpgsql security definer set search_path = '' as $$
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
  token text := private.agreement_new_token();
begin
  perform private.agreement_server_only();
  ws := private.intake_firm(p_address);
  if ws is null then
    raise exception 'no intake form at this address' using errcode = 'P0002', hint = 'intake_not_found';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spector.intake:' || ws::text));
  if exists (select 1 from public.intake_inquiries i where i.id = p_id) then
    return null;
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

  select coalesce(sum(h.hits), 0) > 0, coalesce(sum(h.hits) filter (where h.kind = 'client'), 0) > 0
    into any_hit, client_hit
  from private.intake_all_hits(ws, array_prepend(given_name, parties), null) h;

  perform set_config('spector.conflict_check',
    jsonb_build_object('query', given_name, 'hits', (
      select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from public.conflict_search(given_name, ws) h))::text, true);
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
    (id, workspace_id, client_id, kind, name, email, phone, summary, other_parties, possible_conflict, matches_client,
     booking_token_hash, booking_expires_at)
  values (p_id, ws, client, p_kind, given_name, given_email, given_phone, given_summary, parties, any_hit, client_hit,
          private.agreement_token_hash(token), now() + interval '7 days');

  perform private.audit(ws, 'client.inquiry_received',
    format('An inquiry from the intake form added the lead %s', lead_name),
    'client', client::text,
    jsonb_build_object('inquiry_id', p_id, 'possible_conflict', any_hit, 'matches_client', client_hit));
  return token;
end;
$$;
revoke all on function public.submit_intake(text, uuid, public.client_kind, text, text, text, text, text[]) from public, anon;
grant execute on function public.submit_intake(text, uuid, public.client_kind, text, text, text, text, text[])
  to authenticated, service_role;

-- The inquiry a token opens, while it's good: unexpired, and its firm's form still at that address. Locked for a
-- booking when `lock` is set.
create or replace function private.intake_by_token(p_address text, p_token text, lock boolean default false)
returns public.intake_inquiries language plpgsql security definer set search_path = '' as $$
declare
  inq public.intake_inquiries;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  if lock then
    select * into inq from public.intake_inquiries i where i.booking_token_hash = private.agreement_token_hash(p_token) for update;
  else
    select * into inq from public.intake_inquiries i where i.booking_token_hash = private.agreement_token_hash(p_token);
  end if;
  if inq.id is null or inq.booking_expires_at < now() or private.intake_firm(p_address) is distinct from inq.workspace_id then
    return null;
  end if;
  return inq;
end;
$$;
revoke all on function private.intake_by_token(text, text, boolean) from public, anon;
grant execute on function private.intake_by_token(text, text, boolean) to authenticated, service_role;

-- ───────────────────────────── 3. availability ─────────────────────────────

-- Runs `member_hours` and `member_busy` as the attorney, then puts the caller's identity back. Only the definer
-- steps below call it.
create or replace function private.intake_attorney_calendar(ws uuid, attorney uuid, range_from timestamptz, range_to timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  claims text := current_setting('request.jwt.claims', true);
  sub text := current_setting('request.jwt.claim.sub', true);
  hours jsonb;
  busy jsonb;
begin
  perform private.agreement_server_only();
  perform set_config('request.jwt.claim.sub', attorney::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', attorney)::text, true);
  select to_jsonb(h) into hours from public.member_hours(ws, array[attorney]) h;
  select coalesce(jsonb_agg(to_jsonb(b) - 'member_id' - 'away'), '[]'::jsonb) into busy
  from public.member_busy(ws, array[attorney], range_from, range_to) b;
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  return jsonb_build_object('hours', hours, 'busy', busy);
end;
$$;
revoke all on function private.intake_attorney_calendar(uuid, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function private.intake_attorney_calendar(uuid, uuid, timestamptz, timestamptz) to authenticated, service_role;

-- What booking needs for a token: the attorney's hours and busy times in the range (at most 31 days), the length,
-- the firm's clock, and the booking if there is one. Null for a token that opens nothing. Server only.
create or replace function public.intake_availability(p_address text, p_token text, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inq public.intake_inquiries;
  who record;
  cal jsonb;
begin
  perform private.agreement_server_only();
  inq := private.intake_by_token(p_address, p_token);
  if inq.id is null then
    return null;
  end if;
  select * into who from private.intake_attorney(inq.workspace_id);
  if who.attorney is null or p_to <= p_from or p_to - p_from > interval '31 days' then
    return null;
  end if;
  cal := private.intake_attorney_calendar(inq.workspace_id, who.attorney, p_from, p_to);
  return jsonb_build_object(
    'minutes', who.minutes,
    'hours', cal -> 'hours',
    'busy', cal -> 'busy',
    'firm_zone', (select coalesce(w.timezone, 'UTC') from public.workspaces w where w.id = inq.workspace_id),
    'booked', (select jsonb_build_object('starts_at', e.starts_at, 'ends_at', e.ends_at, 'time_zone', e.time_zone)
               from public.events e where e.id = inq.event_id and e.deleted_at is null));
end;
$$;
revoke all on function public.intake_availability(text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.intake_availability(text, text, timestamptz, timestamptz) to authenticated, service_role;

-- ───────────────────────────── 4. booking ─────────────────────────────

-- How far ahead a consultation may be booked, and how soon: at least four hours from now, at most thirty days.
create or replace function private.intake_window(at timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select at >= now() + interval '4 hours' and at <= now() + interval '30 days'
$$;
revoke all on function private.intake_window(timestamptz) from public, anon;
grant execute on function private.intake_window(timestamptz) to authenticated, service_role;

-- Books the consultation for a token at `p_starts_at`. The app offers only open slots and checks repeating events
-- itself; this checks again, under the attorney's lock, everything a second booking or a stale page could get wrong.
-- Returns the event's start and end. Refusals carry a hint: intake_link (the token opens nothing), intake_booked,
-- intake_slot (not a time the attorney is free).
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

  insert into public.events (workspace_id, kind, title, description, client_id, organizer_id, created_by, starts_at, ends_at, time_zone)
  values (inq.workspace_id, 'consultation', left('Consultation: ' || inq.name, 300),
          'Booked from the intake form.', inq.client_id, who.attorney, who.attorney, p_starts_at, ends, zone)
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
