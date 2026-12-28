-- The Spector connector: a personal link a lawyer adds to their AI assistant, and the checks started through it
-- (docs/superpowers/specs/2026-12-27-spector-connector-design.md).
--
-- A link's secret is never stored: only its SHA-256, as 64 hex characters. A demo link has no owner and an
-- expiry; a member's link names its owner and has none. The draft's text is never here: `connector_runs` holds
-- only which run a link started and when, so the link can read that run's findings and the run's saved data
-- can be removed after the retention window.
--
-- Read and written by the server alone: row level security is on with no policy, and signed-in and anonymous
-- roles hold no grant.

create table public.connector_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('demo', 'member')),
  owner_id uuid references auth.users (id) on delete cascade,
  issued_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  -- A demo link always ends; a member's link always has its member.
  check ((kind = 'demo' and owner_id is null) or (kind = 'member' and owner_id is not null))
);

create index connector_links_owner_idx on public.connector_links (owner_id) where owner_id is not null;

alter table public.connector_links enable row level security;
revoke all on table public.connector_links from anon, authenticated;

create table public.connector_runs (
  run_id text primary key check (run_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  link_id uuid not null references public.connector_links (id) on delete cascade,
  started_at timestamptz not null default now()
);

create index connector_runs_started_idx on public.connector_runs (started_at);
create index connector_runs_link_idx on public.connector_runs (link_id);

alter table public.connector_runs enable row level security;
revoke all on table public.connector_runs from anon, authenticated;
