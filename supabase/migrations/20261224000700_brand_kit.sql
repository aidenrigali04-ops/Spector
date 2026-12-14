-- Phase 1, Slice 2 (docs/phases/phase-1-brand-kit.md): the brand kit.
--
-- A firm's brand is its logos, one colour, one font, its portal address, its email sender and its footer. Owners
-- and admins edit a draft that nobody outside Settings sees, then publish it; everyone at the firm reads both.
-- Clients will see the published kit once the portal ships. The rules match @spector/core's brand module.
--
-- What the database keeps true about a brand, whatever a request says:
--
-- 1. Only a firm has a brand kit. A personal workspace has none, and neither kit nor logo crosses firms: a kit
--    points only at its own firm's logos.
-- 2. The colour reads on white (4.5:1, WCAG 2.x), because it fills buttons under white text and colours links.
-- 3. A portal address belongs to one firm. No other firm's draft or published kit may hold it, and Spector's own
--    words (www, api, spector...) are reserved.
-- 4. A logo never changes after upload. Its hash is computed from its bytes; members can't update or delete it.
-- 5. Each publish that changes something is one audit line naming the fields. Draft saves are not logged: a draft
--    is nobody's experience until it is published.
--
-- Postgres 17 rule (20261207500000): members may execute every non-trigger function here.

-- ───────────────────────────── rules ─────────────────────────────

-- True when `hex` (#rrggbb, lowercase) reaches 4.5:1 against white, by WCAG 2.x relative luminance. The same
-- arithmetic as contrast() in packages/core/src/brand/brand.ts, in double precision like JavaScript's numbers.
create or replace function private.reads_on_white(hex text)
returns boolean language sql immutable set search_path = '' as $$
  with channel as (
    select w, (('x' || substr(hex, i, 2))::bit(8)::int)::float8 / 255 as v
    from (values (2, 0.2126::float8), (4, 0.7152::float8), (6, 0.0722::float8)) as t (i, w)
  )
  select 1.05::float8 / (sum(w * case when v <= 0.04045 then v / 12.92 else power((v + 0.055) / 1.055, 2.4) end) + 0.05) >= 4.5
  from channel
$$;
revoke all on function private.reads_on_white(text) from public;
grant execute on function private.reads_on_white(text) to authenticated, service_role;

-- ───────────────────────────── logos ─────────────────────────────

create table public.brand_assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content_type text not null check (content_type in ('image/png', 'image/svg+xml')),
  bytes bytea not null check (octet_length(bytes) between 1 and 524288),
  sha256 text generated always as (encode(pg_catalog.sha256(bytes), 'hex')) stored,
  width integer check (width is null or width between 1 and 10000),
  height integer check (height is null or height between 1 and 10000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create index brand_assets_workspace_idx on public.brand_assets (workspace_id);
create index brand_assets_created_by_idx on public.brand_assets (created_by);

-- ───────────────────────────── kits ─────────────────────────────

create table public.brand_kits (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  stage text not null check (stage in ('draft', 'published')),
  color text not null check (color ~ '^#[0-9a-f]{6}$' and private.reads_on_white(color)),
  font text not null check (font in ('instrument_sans', 'inter', 'ibm_plex_sans', 'source_serif', 'libre_baskerville', 'eb_garamond')),
  portal_address text not null check (
    length(portal_address) between 3 and 40
    and portal_address ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and portal_address not in ('www', 'app', 'api', 'admin', 'portal', 'mail', 'email', 'help', 'support', 'status',
                               'docs', 'blog', 'spector', 'specter', 'login', 'auth', 'static', 'assets', 'cdn')
  ),
  sender_name text not null check (length(sender_name) between 1 and 80 and sender_name = btrim(sender_name)),
  reply_to text not null default '' check (
    reply_to = '' or (length(reply_to) <= 254 and reply_to ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')
  ),
  footer_contact text not null default '' check (
    length(footer_contact) <= 300 and coalesce(array_length(string_to_array(footer_contact, E'\n'), 1), 0) <= 4
  ),
  privacy_url text not null default '' check (
    privacy_url = '' or (length(privacy_url) <= 500 and privacy_url ~ '^https://[^\s/?#]+\.[^\s/?#]+([/?#]\S*)?$')
  ),
  logo_light uuid,
  logo_dark uuid,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, stage),
  foreign key (logo_light, workspace_id) references public.brand_assets (id, workspace_id),
  foreign key (logo_dark, workspace_id) references public.brand_assets (id, workspace_id)
);
create index brand_kits_logo_light_idx on public.brand_kits (logo_light, workspace_id);
create index brand_kits_logo_dark_idx on public.brand_kits (logo_dark, workspace_id);
create index brand_kits_updated_by_idx on public.brand_kits (updated_by);
create index brand_kits_portal_address_idx on public.brand_kits (portal_address);

-- ───────────────────────────── integrity ─────────────────────────────

-- Only a firm has a brand: a personal workspace gets neither a kit nor a logo. A member's write is stamped with
-- who made it.
create or replace function private.check_brand_row()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.kind = 'org') then
    raise exception 'only a firm has a brand kit' using errcode = 'check_violation';
  end if;
  if tg_table_name = 'brand_kits' then
    new.updated_by := coalesce((select auth.uid()), new.updated_by);
    new.updated_at := now();
  else
    new.created_by := coalesce((select auth.uid()), new.created_by);
  end if;
  return new;
end;
$$;
revoke all on function private.check_brand_row() from public;

create trigger brand_assets_check before insert on public.brand_assets
  for each row execute function private.check_brand_row();
create trigger brand_kits_check before insert or update on public.brand_kits
  for each row execute function private.check_brand_row();

-- A portal address belongs to one firm. Members can't see other firms' kits, so this runs as the definer; the
-- advisory lock makes two firms claiming one address at the same moment wait for each other.
create or replace function private.claim_portal_address()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('spector.portal_address:' || new.portal_address));
  if exists (
    select 1 from public.brand_kits k
    where k.portal_address = new.portal_address and k.workspace_id <> new.workspace_id
  ) then
    raise exception 'portal address taken' using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.claim_portal_address() from public;

create trigger brand_kits_claim_address before insert or update of portal_address on public.brand_kits
  for each row execute function private.claim_portal_address();

-- The address a firm is offered before it picks one: its suggestion, or the suggestion with the lowest number
-- (-2, -3, …) that no other firm holds, kept to 40 characters. Only for a firm the asker belongs to. The claim
-- above still decides, so two firms offered the same free address at once can't both keep it.
create or replace function private.free_portal_address(ws uuid, base text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  candidate text := base;
  n int := 1;
begin
  if not private.is_workspace_member(ws) then
    raise exception 'not a member of this workspace' using errcode = 'insufficient_privilege';
  end if;
  while exists (select 1 from public.brand_kits k where k.portal_address = candidate and k.workspace_id <> ws) loop
    n := n + 1;
    if n > 99 then
      return base;
    end if;
    candidate := pg_catalog.rtrim(pg_catalog.left(base, 40 - pg_catalog.length('-' || n)), '-') || '-' || n;
  end loop;
  return candidate;
end;
$$;
revoke all on function private.free_portal_address(uuid, text) from public;
grant execute on function private.free_portal_address(uuid, text) to authenticated;

-- ───────────────────────────── access ─────────────────────────────

alter table public.brand_assets enable row level security;
alter table public.brand_kits enable row level security;
revoke all on public.brand_assets from anon;
revoke all on public.brand_kits from anon;
-- A logo is never changed or removed by a member; a kit is never deleted (it is overwritten).
revoke update, delete, truncate on public.brand_assets from authenticated;
revoke delete, truncate on public.brand_kits from authenticated;

create policy brand_assets_select on public.brand_assets for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy brand_assets_insert on public.brand_assets for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));

create policy brand_kits_select on public.brand_kits for select to authenticated
  using ((select private.is_workspace_member(workspace_id)));
create policy brand_kits_insert on public.brand_kits for insert to authenticated
  with check ((select private.is_workspace_admin(workspace_id)));
create policy brand_kits_update on public.brand_kits for update to authenticated
  using ((select private.is_workspace_admin(workspace_id)))
  with check ((select private.is_workspace_admin(workspace_id)));

-- ───────────────────────────── audit ─────────────────────────────

-- One line per publish that changes something, naming the fields in the kit's own order. The first publish names
-- every field the firm set.
create or replace function private.audit_brand_kit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changed text[] := '{}';
begin
  if new.stage <> 'published' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if new.color <> '' then changed := array_append(changed, 'color'); end if;
    if new.font <> '' then changed := array_append(changed, 'font'); end if;
    if new.portal_address <> '' then changed := array_append(changed, 'portal_address'); end if;
    if new.sender_name <> '' then changed := array_append(changed, 'sender_name'); end if;
    if new.reply_to <> '' then changed := array_append(changed, 'reply_to'); end if;
    if new.footer_contact <> '' then changed := array_append(changed, 'footer_contact'); end if;
    if new.privacy_url <> '' then changed := array_append(changed, 'privacy_url'); end if;
    if new.logo_light is not null then changed := array_append(changed, 'logo_light'); end if;
    if new.logo_dark is not null then changed := array_append(changed, 'logo_dark'); end if;
  else
    if new.color is distinct from old.color then changed := array_append(changed, 'color'); end if;
    if new.font is distinct from old.font then changed := array_append(changed, 'font'); end if;
    if new.portal_address is distinct from old.portal_address then changed := array_append(changed, 'portal_address'); end if;
    if new.sender_name is distinct from old.sender_name then changed := array_append(changed, 'sender_name'); end if;
    if new.reply_to is distinct from old.reply_to then changed := array_append(changed, 'reply_to'); end if;
    if new.footer_contact is distinct from old.footer_contact then changed := array_append(changed, 'footer_contact'); end if;
    if new.privacy_url is distinct from old.privacy_url then changed := array_append(changed, 'privacy_url'); end if;
    if new.logo_light is distinct from old.logo_light then changed := array_append(changed, 'logo_light'); end if;
    if new.logo_dark is distinct from old.logo_dark then changed := array_append(changed, 'logo_dark'); end if;
  end if;
  if cardinality(changed) > 0 then
    perform private.audit(new.workspace_id, 'brand.published', 'Published the brand kit',
      'workspace', new.workspace_id::text, jsonb_build_object('changed', to_jsonb(changed)), new.updated_by);
  end if;
  return null;
end;
$$;
revoke all on function private.audit_brand_kit() from public;

create trigger brand_kits_audit after insert or update on public.brand_kits
  for each row execute function private.audit_brand_kit();
