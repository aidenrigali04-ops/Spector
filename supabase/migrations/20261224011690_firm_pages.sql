-- S11: a firm's public page (docs/phases/s-site-and-directory.md). Its owners and admins write it; everyone at the firm
-- reads it. Visitors get it through the server only, while it's published and at least one lawyer there is in the
-- public directory (a checked bar admission), so an invented firm has no page (packages/db/src/repo/firm-pages.ts).
create table public.firm_pages (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  -- The page's address (/firms/<slug>): made from the firm's name on first save and kept, so links go on working.
  slug text not null unique check (length(slug) between 3 and 60 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  headline text check (headline is null or length(headline) between 1 and 120),
  about text check (about is null or length(about) between 1 and 2000),
  founded smallint check (founded is null or founded between 1700 and 2100),
  phone text check (phone is null or (length(phone) between 7 and 40 and phone ~ '^[0-9+() .x/-]+$')),
  website text check (website is null or (length(website) <= 300 and website ~ '^https?://[^[:space:]/?#@]+\.[^[:space:]/?#@]+([/?#][^[:space:]]*)?$')),
  street text check (street is null or length(street) between 1 and 160),
  city text check (city is null or length(city) between 1 and 80),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.firm_pages enable row level security;
revoke all on public.firm_pages from anon, authenticated;
grant select on public.firm_pages to authenticated;
grant insert (workspace_id, headline, about, founded, phone, website, street, city, state, published) on public.firm_pages to authenticated;
grant update (headline, about, founded, phone, website, street, city, state, published) on public.firm_pages to authenticated;

create policy firm_pages_select on public.firm_pages for select to authenticated
  using (private.is_workspace_member(workspace_id));
create policy firm_pages_insert on public.firm_pages for insert to authenticated
  with check (private.is_workspace_admin(workspace_id));
create policy firm_pages_update on public.firm_pages for update to authenticated
  using (private.is_workspace_admin(workspace_id)) with check (private.is_workspace_admin(workspace_id));

-- The slug, and only a firm has a page. Security definer: the check has to see every firm's address. The lock makes two
-- firms of one name saving at once take different addresses.
create or replace function private.prepare_firm_page()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  base text;
  candidate text;
  n int := 1;
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    return new;
  end if;
  select trim(both '-' from left(trim(both '-' from regexp_replace(lower(w.name), '[^a-z0-9]+', '-', 'g')), 50))
    into base from public.workspaces w where w.id = new.workspace_id and w.kind = 'org';
  if not found then
    raise exception 'only a firm has a page' using errcode = 'check_violation';
  end if;
  if length(base) < 3 then
    base := 'firm';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('spector:firm-page:' || base, 0));
  candidate := base;
  while exists (select 1 from public.firm_pages f where f.slug = candidate) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  new.slug := candidate;
  return new;
end;
$$;
revoke all on function private.prepare_firm_page() from public;
create trigger firm_pages_prepare before insert or update on public.firm_pages
  for each row execute function private.prepare_firm_page();

-- What the public can read is on the firm's record: publishing, taking down, and changing a page while it's up.
create or replace function private.audit_firm_page()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  was boolean := tg_op = 'UPDATE' and old.published;
begin
  if new.published and not was then
    perform private.audit(new.workspace_id, 'firm.page_published', 'Published the firm''s page', 'workspace', new.workspace_id::text);
  elsif was and not new.published then
    perform private.audit(new.workspace_id, 'firm.page_taken_down', 'Took down the firm''s page', 'workspace', new.workspace_id::text);
  elsif was and (new.headline, new.about, new.founded, new.phone, new.website, new.street, new.city, new.state)
        is distinct from (old.headline, old.about, old.founded, old.phone, old.website, old.street, old.city, old.state) then
    perform private.audit(new.workspace_id, 'firm.page_changed', 'Changed the firm''s public page', 'workspace', new.workspace_id::text);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_firm_page() from public;
create trigger firm_pages_audit after insert or update on public.firm_pages
  for each row execute function private.audit_firm_page();

create index member_profile_versions_firm_live_idx on public.member_profile_versions (workspace_id) where status = 'published';
