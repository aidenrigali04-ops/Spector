-- Public site, slice 13 (docs/phases/s-site-and-directory.md): a page shows the work its person is proud of, and a new
-- workspace knows when its free trial began.

-- ───────────────────────────── experience ─────────────────────────────

-- Up to six entries, each {title, place?, years?, detail?}, in the order the person put them.
create or replace function private.experience_ok(e jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(e) <> 'array' or jsonb_array_length(e) > 6 then false
    else coalesce((
      select bool_and(
        jsonb_typeof(x) = 'object'
        and x ? 'title'
        and (case when jsonb_typeof(x) = 'object' then x - array['title', 'place', 'years', 'detail'] = '{}'::jsonb else false end)
        and jsonb_typeof(x -> 'title') = 'string' and length(x ->> 'title') between 1 and 100
        and (not x ? 'place' or (jsonb_typeof(x -> 'place') = 'string' and length(x ->> 'place') between 1 and 100))
        and (not x ? 'years' or (jsonb_typeof(x -> 'years') = 'string' and length(x ->> 'years') between 1 and 30))
        and (not x ? 'detail' or (jsonb_typeof(x -> 'detail') = 'string' and length(x ->> 'detail') between 1 and 300)))
      from jsonb_array_elements(e) x), true)
    end;
$$;
revoke all on function private.experience_ok(jsonb) from public, anon;
grant execute on function private.experience_ok(jsonb) to authenticated, service_role;

alter table public.member_profiles
  add column experience jsonb not null default '[]' constraint member_profiles_experience_shape check (private.experience_ok(experience));
grant insert (experience) on public.member_profiles to authenticated;
grant update (experience) on public.member_profiles to authenticated;

-- The published copy, as in 20261224011490_directory_details, with the experience.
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
    'experience', case when jsonb_array_length(p.experience) > 0 then p.experience end,
    'consultFee', case when not p.law_student then p.consult_fee end,
    'consultMinutes', case when not p.law_student and p.consult_fee is not null then p.consult_minutes end,
    'feeModels', case when not p.law_student and cardinality(p.fee_models) > 0 then to_jsonb(p.fee_models) end,
    'meets', case when not p.law_student and cardinality(p.meets) > 0 then to_jsonb(p.meets) end,
    'practiceAreas', case when 'practice_areas' = any (p.hidden) or cardinality(p.practice_areas) = 0 then null else to_jsonb(p.practice_areas) end,
    'languages', case when 'languages' = any (p.hidden) or cardinality(p.languages) = 0 then null else to_jsonb(p.languages) end,
    'city', case when 'location' = any (p.hidden) then null else p.city end,
    'state', case when 'location' = any (p.hidden) then null else p.state end,
    'email', case when 'email' = any (p.hidden) then null else pr.email end))
  from public.profiles pr, public.workspaces w
  where pr.id = p.user_id and w.id = ws);
end;
$$;

-- ───────────────────────────── the free trial ─────────────────────────────

-- When the workspace's free trial began. Null for a firm that was here before trials, and for an account made only for
-- a public page (`profile_only`), which starts one when it wants the workspace. Nothing is charged or closed by either
-- column: billing isn't built. No member may write them; onboarding sets them, and start_trial below.
alter table public.workspaces
  add column trial_started_at timestamptz,
  add column profile_only boolean not null default false,
  add constraint workspaces_profile_only_has_no_trial check (not (profile_only and trial_started_at is not null));

-- An owner or admin starts the trial of an account made for a page. Once: a second press changes nothing, and a firm
-- that isn't one of these can't start one.
create or replace function public.start_trial(ws uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  began timestamptz;
begin
  if not private.is_workspace_admin(ws) then
    raise exception 'Only the firm''s owners and admins start its trial.' using errcode = '42501';
  end if;
  update public.workspaces w set trial_started_at = now(), profile_only = false
    where w.id = ws and w.kind = 'org' and w.profile_only
    returning w.trial_started_at into began;
  if not found then
    select w.trial_started_at into began from public.workspaces w where w.id = ws;
  end if;
  return began;
end;
$$;
revoke all on function public.start_trial(uuid) from public, anon;
grant execute on function public.start_trial(uuid) to authenticated;

-- On the firm's record when an owner starts it. (Onboarding's own start is part of making the firm.)
create or replace function private.audit_trial_started()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.audit(new.id, 'firm.trial_started', 'Started the free trial', 'workspace', new.id::text);
  return null;
end;
$$;
revoke all on function private.audit_trial_started() from public;
create trigger workspaces_trial_started after update of trial_started_at on public.workspaces
  for each row when (old.trial_started_at is null and new.trial_started_at is not null)
  execute function private.audit_trial_started();
