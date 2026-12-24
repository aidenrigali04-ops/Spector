-- S4: the public directory and student profiles (docs/phases/s-site-and-directory.md). A profile (S3) can now be a
-- lawyer's or a law student's. Published copies are what outsiders see:
--  - /lawyers lists a lawyer's public copy once a bar admission of theirs has been checked;
--  - /interns lists a student's public copy, to people signed in to a firm only;
--  - a visitor asks a lawyer for a consultation, and a firm invites a student to interview: both land in the person's
--    own requests.
--
-- Rules the database keeps, whatever the screen does:
--  - nobody marks their own bar admission checked, and one bar number is checked for one person only;
--  - requests are made and answered only through the functions below, and read only by the two people in them.

-- ───────────────────────────── student profiles ─────────────────────────────
alter table public.member_profiles
  add column law_student boolean not null default false,
  add column school text check (school is null or length(btrim(school)) between 1 and 120),
  add column school_year text check (school_year is null or school_year in ('1l', '2l', '3l', 'part_time', 'llm', 'graduate')),
  -- When they want to start: "summer-2027". Null is any time.
  add column intern_term text check (intern_term is null or intern_term ~ '^(spring|summer|fall)-20[0-9]{2}$'),
  add column skills text[] not null default '{}' check (cardinality(skills) <= 10 and array_position(skills, null) is null),
  -- Taking new clients, or open to offers. Read live, so turning it off needs no new copy.
  add column open_to_requests boolean not null default true,
  add constraint member_profiles_one_kind check (not (practicing_lawyer and law_student)),
  add constraint member_profiles_skills_short check (private.languages_ok(skills)),
  drop constraint member_profiles_lawyers_only_leave_the_firm;
alter table public.member_profiles
  add constraint member_profiles_lawyers_only_leave_the_firm
    check (visibility = 'firm' or practicing_lawyer or law_student),
  add constraint member_profiles_students_name_a_school
    check (visibility = 'firm' or not law_student or school is not null);

grant insert (law_student, school, school_year, intern_term, skills, open_to_requests) on public.member_profiles to authenticated;
grant update (law_student, school, school_year, intern_term, skills, open_to_requests) on public.member_profiles to authenticated;

-- The copy now says whose it is. A student's names their school and what they're looking for, never a firm or a title.
create or replace function private.member_profile_copy(p public.member_profiles, ws uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p.user_id is distinct from (select auth.uid()) or not private.is_member_of(ws, p.user_id) then
    raise exception 'Only your own profile, under your own firm.' using errcode = '42501';
  end if;
  return (select jsonb_strip_nulls(jsonb_build_object(
    'kind', case when p.law_student then 'student' else 'lawyer' end,
    'name', coalesce(pr.display_name, ''),
    'title', case when p.law_student then null else pr.title end,
    'firm', case when p.law_student then null else w.name end,
    'school', case when p.law_student then p.school end,
    'schoolYear', case when p.law_student then p.school_year end,
    'term', case when p.law_student then p.intern_term end,
    'skills', case when p.law_student and cardinality(p.skills) > 0 then to_jsonb(p.skills) end,
    'photo', case when 'photo' = any (p.hidden) then null else p.photo end,
    'headline', case when 'headline' = any (p.hidden) then null else p.headline end,
    'bio', case when 'bio' = any (p.hidden) then null else p.bio end,
    'practiceAreas', case when 'practice_areas' = any (p.hidden) or cardinality(p.practice_areas) = 0 then null else to_jsonb(p.practice_areas) end,
    'languages', case when 'languages' = any (p.hidden) or cardinality(p.languages) = 0 then null else to_jsonb(p.languages) end,
    'city', case when 'location' = any (p.hidden) then null else p.city end,
    'state', case when 'location' = any (p.hidden) then null else p.state end,
    'email', case when 'email' = any (p.hidden) then null else pr.email end))
  from public.profiles pr, public.workspaces w
  where pr.id = p.user_id and w.id = ws);
end;
$$;

create index member_profile_versions_listed_idx on public.member_profile_versions ((content ->> 'kind')) where status = 'published' and visibility = 'public';
create index member_profile_versions_slug_idx on public.member_profile_versions (slug) where status = 'published';

-- ───────────────────────────── bar admissions ─────────────────────────────
create table public.bar_admissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null check (state ~ '^[A-Z]{2}$'),
  bar_number text not null check (length(btrim(bar_number)) between 1 and 40 and bar_number ~ '[0-9A-Za-z]'),
  admitted_year integer check (admitted_year is null or admitted_year between 1940 and 2100),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  -- The name it was checked under: a badge holds only while the published name is still this one.
  verified_name text,
  note text check (note is null or length(note) between 1 and 500),
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  -- Spector's staff member who checked it, by email (staff aren't members of the firm).
  decided_by text,
  unique (user_id, state)
);
create unique index bar_admissions_one_person_per_number
  on public.bar_admissions (state, upper(regexp_replace(bar_number, '[^0-9A-Za-z]', '', 'g'))) where status = 'verified';
create index bar_admissions_pending_idx on public.bar_admissions (submitted_at) where status = 'pending';

alter table public.bar_admissions enable row level security;
revoke all on public.bar_admissions from anon, authenticated;
grant select, delete on public.bar_admissions to authenticated;
-- Only what the person states; the outcome is the staff's.
grant insert (user_id, state, bar_number, admitted_year) on public.bar_admissions to authenticated;
create policy bar_admissions_select on public.bar_admissions for select to authenticated using (user_id = (select auth.uid()));
create policy bar_admissions_insert on public.bar_admissions for insert to authenticated with check (user_id = (select auth.uid()));
create policy bar_admissions_delete on public.bar_admissions for delete to authenticated using (user_id = (select auth.uid()));

-- Spector's staff record what the state bar's own lookup says.
create or replace function public.decide_bar_admission(p_id uuid, p_verified boolean, p_note text, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  a public.bar_admissions;
  outcome text := case when p_verified then 'verified' else 'rejected' end;
begin
  if coalesce(current_setting('role', true), 'none') not in ('none', 'service_role') then
    raise exception 'only the server decides bar admissions' using errcode = 'insufficient_privilege';
  end if;
  select * into a from public.bar_admissions b where b.id = p_id for update;
  if not found or a.status <> 'pending' then
    raise exception 'That admission was already decided.' using errcode = '22023';
  end if;
  update public.bar_admissions b
    set status = outcome, note = nullif(btrim(p_note), ''), decided_at = now(), decided_by = p_by,
        verified_name = case when p_verified then (select pr.display_name from public.profiles pr where pr.id = a.user_id) end
    where b.id = p_id;
  return outcome;
end;
$$;
revoke all on function public.decide_bar_admission(uuid, boolean, text, text) from public, anon;
grant execute on function public.decide_bar_admission(uuid, boolean, text, text) to authenticated, service_role;

-- ───────────────────────────── requests ─────────────────────────────
create table public.profile_requests (
  id uuid primary key default gen_random_uuid(),
  to_user uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('consultation', 'interview')),
  -- The person at the firm who invited a student. A visitor asking for a consultation has no account.
  from_user uuid references auth.users (id) on delete set null,
  from_workspace uuid references public.workspaces (id) on delete set null,
  from_name text not null check (length(btrim(from_name)) between 1 and 120),
  from_email text not null check (length(from_email) between 3 and 254 and from_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  from_phone text check (from_phone is null or length(from_phone) between 3 and 40),
  from_firm text check (from_firm is null or length(from_firm) between 1 and 200),
  message text not null check (length(btrim(message)) between 1 and 2000),
  -- An interview's offered times, and the one the student picked.
  times timestamptz[] not null default '{}' check (cardinality(times) <= 3),
  chosen_time timestamptz,
  reply text check (reply is null or length(reply) between 1 and 1000),
  status text not null default 'new' check (status in ('new', 'accepted', 'declined', 'done')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  check (chosen_time is null or chosen_time = any (times))
);
create index profile_requests_to_idx on public.profile_requests (to_user, created_at desc);
create index profile_requests_from_idx on public.profile_requests (from_user, created_at desc);
create index profile_requests_workspace_idx on public.profile_requests (from_workspace);
create index profile_requests_email_idx on public.profile_requests (lower(from_email), created_at desc);

alter table public.profile_requests enable row level security;
revoke all on public.profile_requests from anon, authenticated;
grant select on public.profile_requests to authenticated;
create policy profile_requests_select on public.profile_requests for select to authenticated
  using (to_user = (select auth.uid()) or from_user = (select auth.uid()));

-- A visitor asks a lawyer for a consultation, through the server. Null when nothing was kept: no such page, not taking
-- clients, or too many from one address (3 a day to one lawyer, 10 a day in all). The page says the same either way.
create or replace function public.request_consultation(p_slug text, p_name text, p_email text, p_phone text, p_message text)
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
  insert into public.profile_requests (to_user, kind, from_name, from_email, from_phone, message)
    values (target, 'consultation', btrim(p_name), mail, nullif(btrim(p_phone), ''), btrim(p_message))
    returning id into made;
  return made;
end;
$$;
revoke all on function public.request_consultation(text, text, text, text, text) from public, anon;
grant execute on function public.request_consultation(text, text, text, text, text) to authenticated, service_role;

-- A person at a firm invites a student to interview, offering one to three times. One open invitation per firm.
create or replace function public.invite_to_interview(ws uuid, p_slug text, p_message text, p_times timestamptz[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target uuid;
  made uuid;
begin
  if me is null or not private.is_member_of(ws, me)
     or not exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'org')
     or exists (select 1 from public.member_profiles m where m.user_id = me and m.law_student) then
    raise exception 'Only a firm invites students to interview.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_times), 0) not between 1 and 3 or exists (select 1 from unnest(p_times) t where t is null or t <= now()) then
    raise exception 'Offer one to three times that haven''t passed.' using errcode = '22023';
  end if;
  select v.user_id into target
    from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id
    where v.slug = p_slug and v.status = 'published' and v.content ->> 'kind' = 'student' and m.open_to_requests;
  if target is null then
    raise exception 'That student isn''t taking requests.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spector:invite:' || ws::text, 0));
  if exists (select 1 from public.profile_requests r where r.from_workspace = ws and r.to_user = target and r.status = 'new') then
    raise exception 'Your firm already has an invitation waiting.' using errcode = '23505';
  end if;
  if (select count(*) from public.profile_requests r where r.from_workspace = ws and r.created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many invitations today.' using errcode = '54000';
  end if;
  insert into public.profile_requests (to_user, kind, from_user, from_workspace, from_name, from_email, from_firm, message, times)
    select target, 'interview', me, ws, coalesce(nullif(btrim(p.display_name), ''), p.email), p.email, w.name, btrim(p_message), p_times
    from public.profiles p, public.workspaces w where p.id = me and w.id = ws
    returning id into made;
  return made;
end;
$$;
revoke all on function public.invite_to_interview(uuid, text, text, timestamptz[]) from public, anon;
grant execute on function public.invite_to_interview(uuid, text, text, timestamptz[]) to authenticated;

-- The person asked answers: an interview is accepted at one of its times or declined; a consultation is marked done.
create or replace function public.answer_profile_request(p_id uuid, p_answer text, p_time timestamptz, p_reply text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  r public.profile_requests;
begin
  select * into r from public.profile_requests x where x.id = p_id and x.to_user = (select auth.uid()) for update;
  if not found then
    raise exception 'Only the person asked answers a request.' using errcode = '42501';
  end if;
  if r.status <> 'new' then
    raise exception 'That request was already answered.' using errcode = '22023';
  end if;
  if p_answer is null or not (case r.kind when 'interview' then p_answer in ('accepted', 'declined') else p_answer = 'done' end) then
    raise exception 'That isn''t an answer to this request.' using errcode = '22023';
  end if;
  if p_answer = 'accepted' and (p_time is null or not p_time = any (r.times) or p_time <= now()) then
    raise exception 'Pick one of the times offered.' using errcode = '22023';
  end if;
  update public.profile_requests x
    set status = p_answer, chosen_time = case when p_answer = 'accepted' then p_time end,
        reply = nullif(btrim(p_reply), ''), answered_at = now()
    where x.id = p_id;
  return p_answer;
end;
$$;
revoke all on function public.answer_profile_request(uuid, text, timestamptz, text) from public, anon;
grant execute on function public.answer_profile_request(uuid, text, timestamptz, text) to authenticated;
