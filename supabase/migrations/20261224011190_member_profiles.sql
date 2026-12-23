-- S3: profiles inside the firm (docs/phases/s-site-and-directory.md). Each person has one profile, which they own and
-- edit; their colleagues read it. Publishing saves a copy (every copy is kept); a firm can require an owner or admin
-- to approve a copy first. Public pages (S4) read only published copies, never this table.
--
-- Rules the database keeps, whatever the screen does:
--  - only the person writes their profile; a colleague (anyone sharing a firm with them) reads it; nobody else does;
--  - someone who isn't a practicing lawyer stays "firm only" (no link, no public listing);
--  - copies are made and decided only through the functions below, and only an owner or admin of the copy's firm
--    decides one; a person reads their own copies, and the firm's owners and admins read the firm's.

-- ───────────────────────────── the profile ─────────────────────────────
create table public.member_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- The profile's address (/lawyers/<slug>, S4): made from the name on first save, unique, never reused while held.
  slug text not null unique
    check (length(slug) between 3 and 60 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Says they are a practicing lawyer. Only a lawyer's profile may leave the firm (link or public); being listed
  -- publicly also needs a verified bar admission (S4).
  practicing_lawyer boolean not null default false,
  headline text check (headline is null or length(headline) between 1 and 120),
  bio text check (bio is null or length(bio) between 1 and 2000),
  practice_areas text[] not null default '{}'
    check (private.is_set_of(practice_areas, array[
      'bankruptcy', 'business', 'criminal_defense', 'employment', 'estate_planning', 'family', 'immigration',
      'intellectual_property', 'litigation', 'personal_injury', 'real_estate', 'tax'])),
  languages text[] not null default '{}'
    check (cardinality(languages) <= 10 and array_position(languages, null) is null),
  city text check (city is null or length(city) between 1 and 80),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  visibility text not null default 'firm' check (visibility in ('firm', 'link', 'public')),
  -- Fields left out of every published copy. The email is left out until the person shows it.
  hidden text[] not null default '{email}'
    check (private.is_set_of(hidden, array['photo', 'headline', 'bio', 'practice_areas', 'languages', 'location', 'email'])),
  -- Their photo (member_photos, below): only ever one of their own.
  photo uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_profiles_lawyers_only_leave_the_firm check (visibility = 'firm' or practicing_lawyer)
);

-- Each language at most 40 characters (a check can't hold a subquery).
create or replace function private.languages_ok(langs text[])
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(bool_and(length(l) between 1 and 40), true) from unnest(langs) l;
$$;
alter table public.member_profiles add constraint member_profiles_languages_short check (private.languages_ok(languages));

-- A slug from the person's name: lower-case words joined by dashes, then -2, -3 … until it is free. Security definer:
-- the check has to see every profile, not only the ones the person may read.
create or replace function private.member_profile_slug()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  base text;
  candidate text;
  n int := 1;
begin
  if new.slug is not null and new.slug <> '' then
    return new;
  end if;
  select trim(both '-' from regexp_replace(lower(coalesce(p.display_name, split_part(p.email, '@', 1), '')), '[^a-z0-9]+', '-', 'g'))
    into base from public.profiles p where p.id = new.user_id;
  base := left(coalesce(base, ''), 50);
  base := trim(both '-' from base);
  if length(base) < 3 then
    base := 'lawyer';
  end if;
  candidate := base;
  while exists (select 1 from public.member_profiles m where m.slug = candidate and m.user_id <> new.user_id) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  new.slug := candidate;
  return new;
end;
$$;
revoke all on function private.member_profile_slug() from public;

create trigger member_profiles_slug
  before insert on public.member_profiles
  for each row execute function private.member_profile_slug();

create or replace function private.touch_member_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.touch_member_profile() from public;

create trigger member_profiles_touch
  before update on public.member_profiles
  for each row execute function private.touch_member_profile();

-- Two people share a firm (the reader is the signed-in person).
create or replace function private.shares_a_firm(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members mine
    join public.workspace_members theirs on theirs.workspace_id = mine.workspace_id
    join public.workspaces w on w.id = mine.workspace_id and w.kind = 'org'
    where mine.user_id = (select auth.uid()) and theirs.user_id = other);
$$;
revoke all on function private.shares_a_firm(uuid) from public;
grant execute on function private.shares_a_firm(uuid) to authenticated, service_role;

-- ───────────────────────────── photos ─────────────────────────────
-- A person's photo: a square PNG or JPEG, made small in the browser and checked again by the app before it lands
-- here (apps/web/src/lib/member-photo.ts). Colleagues see it; a published copy names it (S4 serves those).
create table public.member_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content_type text not null check (content_type in ('image/png', 'image/jpeg')),
  bytes bytea not null check (octet_length(bytes) between 1 and 1048576),
  width integer not null check (width between 64 and 4096),
  height integer not null check (height between 64 and 4096),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index member_photos_user_idx on public.member_photos (user_id);
alter table public.member_profiles
  add constraint member_profiles_own_photo foreign key (photo, user_id)
  references public.member_photos (id, user_id) on delete set null (photo);
create index member_profiles_photo_idx on public.member_profiles (photo, user_id);

alter table public.member_photos enable row level security;
revoke all on public.member_photos from anon, authenticated;
grant select, delete on public.member_photos to authenticated;
grant insert (user_id, content_type, bytes, width, height) on public.member_photos to authenticated;
create policy member_photos_select on public.member_photos for select to authenticated
  using (user_id = (select auth.uid()) or private.shares_a_firm(user_id));
create policy member_photos_insert on public.member_photos for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy member_photos_delete on public.member_photos for delete to authenticated
  using (user_id = (select auth.uid()));

alter table public.member_profiles enable row level security;
revoke all on public.member_profiles from anon;
-- A person sets their own profile; the slug is made once and the times are the database's.
revoke all on public.member_profiles from authenticated;
grant select, delete on public.member_profiles to authenticated;
grant insert (user_id, practicing_lawyer, headline, bio, practice_areas, languages, city, state, visibility, hidden, photo)
  on public.member_profiles to authenticated;
grant update (practicing_lawyer, headline, bio, practice_areas, languages, city, state, visibility, hidden, photo)
  on public.member_profiles to authenticated;

create policy member_profiles_select on public.member_profiles for select to authenticated
  using (user_id = (select auth.uid()) or private.shares_a_firm(user_id));
create policy member_profiles_insert on public.member_profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy member_profiles_update on public.member_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy member_profiles_delete on public.member_profiles for delete to authenticated
  using (user_id = (select auth.uid()));

-- ───────────────────────────── the firm's rule ─────────────────────────────
alter table public.workspaces add column profiles_need_approval boolean not null default false;
grant update (profiles_need_approval) on public.workspaces to authenticated;

-- ───────────────────────────── published copies ─────────────────────────────
create table public.member_profile_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The firm shown on the copy, whose owners and admins decide it when it asks for approval. The lawyer owns the
  -- profile; the firm owns the affiliation, so a copy names the firm it was published under.
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  slug text not null,
  visibility text not null check (visibility in ('link', 'public')),
  content jsonb not null,
  status text not null check (status in ('pending', 'published', 'rejected', 'replaced', 'withdrawn')),
  note text check (note is null or length(note) between 1 and 500),
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null
);
create index member_profile_versions_user_idx on public.member_profile_versions (user_id, submitted_at desc);
create index member_profile_versions_firm_pending_idx on public.member_profile_versions (workspace_id) where status = 'pending';
create index member_profile_versions_decided_by_idx on public.member_profile_versions (decided_by);
-- At most one live copy and one waiting copy per person.
create unique index member_profile_versions_one_published on public.member_profile_versions (user_id) where status = 'published';
create unique index member_profile_versions_one_pending on public.member_profile_versions (user_id) where status = 'pending';

alter table public.member_profile_versions enable row level security;
revoke all on public.member_profile_versions from anon, authenticated;
grant select on public.member_profile_versions to authenticated;

create policy member_profile_versions_select on public.member_profile_versions for select to authenticated
  using (user_id = (select auth.uid()) or private.is_workspace_admin(workspace_id));

-- The copy a profile publishes: the person's name and title, the firm's name, and the fields they didn't hide. Only of
-- the caller's own profile, under a firm they belong to (members may execute every function; each refuses inside).
create or replace function private.member_profile_copy(p public.member_profiles, ws uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p.user_id is distinct from (select auth.uid()) or not private.is_member_of(ws, p.user_id) then
    raise exception 'Only your own profile, under your own firm.' using errcode = '42501';
  end if;
  return (select jsonb_strip_nulls(jsonb_build_object(
    'name', coalesce(pr.display_name, ''),
    'title', pr.title,
    'firm', w.name,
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
revoke all on function private.member_profile_copy(public.member_profiles, uuid) from public;
grant execute on function private.member_profile_copy(public.member_profiles, uuid) to authenticated, service_role;

-- Publishes the signed-in person's profile under one of their firms: a copy, live at once, or waiting for the firm's
-- approval when the firm asks for it. A newer copy replaces the live one (kept, marked replaced) and any waiting one.
create or replace function public.publish_member_profile(ws uuid)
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
  insert into public.member_profile_versions (user_id, workspace_id, slug, visibility, content, status, decided_at, decided_by)
  values (me, ws, p.slug, p.visibility, private.member_profile_copy(p, ws), state,
          case when state = 'published' then now() end, case when state = 'published' then me end)
  returning member_profile_versions.id into made;
  return query select made, state;
end;
$$;
revoke all on function public.publish_member_profile(uuid) from public;
grant execute on function public.publish_member_profile(uuid) to authenticated;

-- An owner or admin approves or turns down a waiting copy of their firm's. Approving makes it the live copy.
create or replace function public.decide_member_profile(version uuid, approve boolean, reason text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.member_profile_versions;
  me uuid := (select auth.uid());
begin
  select * into v from public.member_profile_versions x where x.id = version for update;
  if not found or not private.is_workspace_admin(v.workspace_id) then
    raise exception 'Only the firm''s owners and admins decide its profiles.' using errcode = '42501';
  end if;
  if v.status <> 'pending' then
    raise exception 'That copy was already decided.' using errcode = '22023';
  end if;
  if approve then
    update public.member_profile_versions x set status = 'replaced', decided_at = now()
      where x.user_id = v.user_id and x.status = 'published';
  end if;
  update public.member_profile_versions x
    set status = case when approve then 'published' else 'rejected' end,
        note = nullif(trim(reason), ''), decided_at = now(), decided_by = me
    where x.id = version;
  return case when approve then 'published' else 'rejected' end;
end;
$$;
revoke all on function public.decide_member_profile(uuid, boolean, text) from public;
grant execute on function public.decide_member_profile(uuid, boolean, text) to authenticated;

-- Takes the signed-in person's profile off the web: the live copy and any waiting one are withdrawn (and kept).
create or replace function public.withdraw_member_profile()
returns void
language sql security definer set search_path = '' as $$
  update public.member_profile_versions v set status = 'withdrawn', decided_at = now()
    where v.user_id = (select auth.uid()) and v.status in ('published', 'pending');
$$;
revoke all on function public.withdraw_member_profile() from public;
grant execute on function public.withdraw_member_profile() to authenticated;

-- A person who leaves a firm: copies under that firm stop being live (the profile itself stays theirs).
create or replace function private.withdraw_profiles_on_leave()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.member_profile_versions v set status = 'withdrawn', decided_at = now()
    where v.user_id = old.user_id and v.workspace_id = old.workspace_id and v.status in ('published', 'pending');
  return old;
end;
$$;
revoke all on function private.withdraw_profiles_on_leave() from public;

create trigger member_profiles_withdraw_on_leave
  after delete on public.workspace_members
  for each row execute function private.withdraw_profiles_on_leave();
