-- S4, second pass: what someone choosing a lawyer asks first (docs/phases/s-site-and-directory.md). What a first
-- consultation costs, how the lawyer charges, and how they meet. Each is optional, and the page shows only what the
-- lawyer has said. The directory filters on them from the published copy.
alter table public.member_profiles
  -- Whole dollars. 0 is free; null isn't said.
  add column consult_fee integer check (consult_fee between 0 and 5000),
  add column consult_minutes smallint check (consult_minutes in (15, 30, 45, 60)),
  add column fee_models text[] not null default '{}'
    check (fee_models <@ array['hourly', 'flat', 'contingency', 'retainer', 'subscription'] and cardinality(fee_models) <= 5),
  add column meets text[] not null default '{}'
    check (meets <@ array['office', 'video', 'phone'] and cardinality(meets) <= 3);
grant insert (consult_fee, consult_minutes, fee_models, meets) on public.member_profiles to authenticated;
grant update (consult_fee, consult_minutes, fee_models, meets) on public.member_profiles to authenticated;

-- As 20261224011290's, with these four on a lawyer's copy.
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
