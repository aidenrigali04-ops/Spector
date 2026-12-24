-- Public site, slice 7 (docs/phases/s-site-and-directory.md): what the states' rules on lawyer advertising ask of a
-- lawyer's page (packages/core/src/firm/ad-rules.ts). A lawyer names who certified them, says who pays the costs of a
-- case lost on a contingent fee, and gives a way to be reached. Each published copy says what its lawyer was asked to
-- look at and kept, and the days it was up: several states want copies kept with a record of when they were used.

-- ───────────────────────────── the profile ─────────────────────────────

-- Up to four certificates, each {field, by, year?, approved}: what it's in, who gave it, and who stands behind them.
create or replace function private.certifications_ok(c jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(c) <> 'array' or jsonb_array_length(c) > 4 then false
    else coalesce((
      select bool_and(case when jsonb_typeof(x) <> 'object' then false else
        x ?& array['field', 'by', 'approved'] and x - array['field', 'by', 'year', 'approved'] = '{}'::jsonb
        and jsonb_typeof(x -> 'field') = 'string' and length(x ->> 'field') between 1 and 80
        and jsonb_typeof(x -> 'by') = 'string' and length(x ->> 'by') between 1 and 120
        and x ->> 'approved' in ('aba', 'state', 'none')
        and (not x ? 'year' or (jsonb_typeof(x -> 'year') = 'number' and (x ->> 'year') ~ '^[0-9]{4}$')) end)
      from jsonb_array_elements(c) x), true)
    end;
$$;
revoke all on function private.certifications_ok(jsonb) from public, anon;
grant execute on function private.certifications_ok(jsonb) to authenticated, service_role;

alter table public.member_profiles
  add column certifications jsonb not null default '[]' constraint member_profiles_certifications_shape check (private.certifications_ok(certifications)),
  -- Who pays the costs of a case taken on a contingent fee and lost, and whether the share comes off before or after them.
  add column contingency_costs text check (contingency_costs in ('client', 'firm', 'depends')),
  add column contingency_base text check (contingency_base in ('before', 'after')),
  -- Where clients reach them. The same rules as the firm's own page (20261224011690_firm_pages).
  add column phone text check (phone is null or (length(phone) between 7 and 40 and phone ~ '^[0-9+() .x/-]+$')),
  add column street text check (street is null or length(street) between 1 and 160);
grant insert (certifications, contingency_costs, contingency_base, phone, street) on public.member_profiles to authenticated;
grant update (certifications, contingency_costs, contingency_base, phone, street) on public.member_profiles to authenticated;

-- ───────────────────────────── the published copies ─────────────────────────────

-- What the page's lawyer was asked to look at and kept, as {id, field, words?, entry?}. Only they and their firm's
-- owners and admins read it, like the copy itself; it's never on the page.
create or replace function private.kept_notes_ok(k jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(k) <> 'array' or jsonb_array_length(k) > 60 then false
    else coalesce((
      select bool_and(case when jsonb_typeof(x) <> 'object' then false else
        x ?& array['id', 'field'] and x - array['id', 'field', 'words', 'entry'] = '{}'::jsonb
        and coalesce(x ->> 'id' ~ '^[a-z_]{1,20}$', false) and coalesce(x ->> 'field' ~ '^[a-z_]{1,20}$', false)
        and (not x ? 'words' or (jsonb_typeof(x -> 'words') = 'string' and length(x ->> 'words') between 1 and 200))
        and (not x ? 'entry' or (x ->> 'entry') ~ '^[0-9]$') end)
      from jsonb_array_elements(k) x), true)
    end;
$$;
revoke all on function private.kept_notes_ok(jsonb) from public, anon;
grant execute on function private.kept_notes_ok(jsonb) to authenticated, service_role;

alter table public.member_profile_versions
  add column kept jsonb not null default '[]' constraint member_profile_versions_kept_shape check (private.kept_notes_ok(kept)),
  -- The days it was up. A copy that was never approved has neither.
  add column live_from timestamptz,
  add column live_until timestamptz;

-- Copies from before this: `decided_by` is only set on one that went live or was turned down. When a firm approved it,
-- the hour of that was written over when the next copy replaced it, so the day it was sent stands in.
update public.member_profile_versions v set
    live_from = case when v.status = 'published' then coalesce(v.decided_at, v.submitted_at) else v.submitted_at end,
    live_until = case when v.status = 'published' then null else v.decided_at end
  where v.status = 'published' or (v.status in ('replaced', 'withdrawn') and v.decided_by is not null);

create or replace function private.time_profile_copy()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    new.live_from := now();
    new.live_until := null;
  elsif tg_op = 'UPDATE' and old.status = 'published' and new.status <> 'published' then
    new.live_until := now();
  end if;
  return new;
end;
$$;
revoke all on function private.time_profile_copy() from public;
create trigger member_profile_versions_times before insert or update of status on public.member_profile_versions
  for each row execute function private.time_profile_copy();

-- The published copy, as in 20261224011790_experience_and_trial, with the new fields.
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
    'certifications', case when not p.law_student and jsonb_array_length(p.certifications) > 0 then p.certifications end,
    'consultFee', case when not p.law_student then p.consult_fee end,
    'consultMinutes', case when not p.law_student and p.consult_fee is not null then p.consult_minutes end,
    'feeModels', case when not p.law_student and cardinality(p.fee_models) > 0 then to_jsonb(p.fee_models) end,
    'contingencyCosts', case when not p.law_student and 'contingency' = any (p.fee_models) then p.contingency_costs end,
    'contingencyBase', case when not p.law_student and 'contingency' = any (p.fee_models) then p.contingency_base end,
    'meets', case when not p.law_student and cardinality(p.meets) > 0 then to_jsonb(p.meets) end,
    'practiceAreas', case when 'practice_areas' = any (p.hidden) or cardinality(p.practice_areas) = 0 then null else to_jsonb(p.practice_areas) end,
    'languages', case when 'languages' = any (p.hidden) or cardinality(p.languages) = 0 then null else to_jsonb(p.languages) end,
    'phone', case when not p.law_student then p.phone end,
    'street', case when p.law_student or 'location' = any (p.hidden) then null else p.street end,
    'city', case when 'location' = any (p.hidden) then null else p.city end,
    'state', case when 'location' = any (p.hidden) then null else p.state end,
    'email', case when 'email' = any (p.hidden) then null else pr.email end))
  from public.profiles pr, public.workspaces w
  where pr.id = p.user_id and w.id = ws);
end;
$$;

-- Publishing, as in 20261224011190_member_profiles, with what the lawyer kept saved on the copy. The old one-argument
-- form goes, so a call without the notes still finds exactly one function.
drop function public.publish_member_profile(uuid);
create function public.publish_member_profile(ws uuid, kept jsonb default '[]')
returns table (id uuid, status text)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  p public.member_profiles;
  needs boolean;
  made uuid;
  state text;
begin
  if me is null or not private.is_member_of(ws, me) then
    raise exception 'Publish under a firm you belong to.' using errcode = '42501';
  end if;
  select * into p from public.member_profiles m where m.user_id = me;
  if not found then
    raise exception 'Save your profile before publishing it.' using errcode = 'P0002';
  end if;
  if p.visibility = 'firm' then
    raise exception 'A firm-only profile isn''t published. Choose Link only or Public first.' using errcode = '22023';
  end if;
  select w.profiles_need_approval into needs from public.workspaces w where w.id = ws and w.kind = 'org';
  -- An owner or admin's own profile needs no one else's approval.
  state := case when coalesce(needs, false) and not private.is_workspace_admin(ws) then 'pending' else 'published' end;

  update public.member_profile_versions v set status = 'replaced', decided_at = now()
    where v.user_id = me and v.status = 'pending';
  if state = 'published' then
    update public.member_profile_versions v set status = 'replaced', decided_at = now()
      where v.user_id = me and v.status = 'published';
  end if;
  insert into public.member_profile_versions (user_id, workspace_id, slug, visibility, content, status, decided_at, decided_by, kept)
  values (me, ws, p.slug, p.visibility, private.member_profile_copy(p, ws), state,
          case when state = 'published' then now() end, case when state = 'published' then me end, coalesce(publish_member_profile.kept, '[]'::jsonb))
  returning member_profile_versions.id into made;
  return query select made, state;
end;
$$;
revoke all on function public.publish_member_profile(uuid, jsonb) from public, anon;
grant execute on function public.publish_member_profile(uuid, jsonb) to authenticated;

-- Whether what's saved is already the newest copy, live or waiting for approval: then there's nothing to publish.
create function public.member_profile_up_to_date(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select v.slug = m.slug and v.visibility = m.visibility and v.content = private.member_profile_copy(m, ws)
    from public.member_profiles m
    join public.member_profile_versions v on v.user_id = m.user_id
    where m.user_id = (select auth.uid()) and v.status in ('published', 'pending')
    order by v.submitted_at desc limit 1), false);
$$;
revoke all on function public.member_profile_up_to_date(uuid) from public, anon;
grant execute on function public.member_profile_up_to_date(uuid) to authenticated;
