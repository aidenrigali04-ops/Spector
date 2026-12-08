-- Shared stores for a server that runs as several instances: the spend ledger, the daily run count and the
-- public case-law look-up cache. Until now each lived on one machine (a JSON file under a lock, a count in
-- memory, memory plus local disk), which a hosted app with many instances cannot share.
--
-- Access: only the server's own role touches these tables. Row-level security is on with no policies, and
-- every privilege is taken from the signed-in and anonymous roles, so a member or visitor can neither read nor
-- write a row (no policy would let them, and no grant lets them try). The server's role bypasses row-level
-- security.
--
-- No firm data: the ledger holds the product's own tier names ("top", "mid", "small", "auditor"), never a
-- vendor or model name; the cache holds public case law and search results keyed by a hash.

-- The spend ledger. One row per scope (today one, "global") holds the owner's stored cap, the running totals and
-- the dated history of confirmed changes. A reservation is one conditional update of this row: it wins only if
-- spent + reserved + this call fit under the cap, so concurrent callers can never overshoot together.
create table public.spend_ledgers (
  scope text primary key check (scope ~ '^[a-z0-9_-]{1,64}$'),
  cap_usd numeric not null check (cap_usd > 0),
  spent_usd numeric not null default 0 check (spent_usd >= 0),
  reserved_usd numeric not null default 0 check (reserved_usd >= 0),
  history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array'),
  updated_at timestamptz not null default now()
);

-- Each call: reserved at its worst case (`worst_usd`, never changed) before it is sent, then settled at what it
-- cost (`usd`). A reservation older than the stale interval belongs to a call that died and is charged at its
-- worst case. Every change of state is a conditional update on the state it leaves, so a repeat is a no-op.
create table public.spend_entries (
  id uuid primary key,
  scope text not null references public.spend_ledgers (scope) on delete cascade,
  key text not null check (key in ('top', 'mid', 'small', 'auditor')),
  worst_usd numeric not null check (worst_usd >= 0),
  usd numeric not null check (usd >= 0),
  state text not null check (state in ('reserved', 'settled', 'stale')),
  reserved_at_ms bigint not null check (reserved_at_ms >= 0),
  settled_at timestamptz,
  pid integer not null default 0,
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  cache_read_tokens bigint not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens bigint not null default 0 check (cache_write_tokens >= 0)
);

create index spend_entries_open_idx on public.spend_entries (scope, reserved_at_ms) where state = 'reserved';

-- Runs started per scope per UTC day. One scope ("global") today; a per-firm cap is a new scope value.
create table public.daily_run_counts (
  scope text not null check (scope ~ '^[a-z0-9_:-]{1,100}$'),
  day date not null,
  runs integer not null check (runs >= 0),
  primary key (scope, day)
);

-- Public case-law look-ups: the JSON of one value, keyed by the hash of the cache schema and the key.
create table public.source_cache (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  value text not null check (octet_length(value) <= 8388608),
  expires_at_ms bigint,
  stored_at timestamptz not null default now()
);

create index source_cache_expiry_idx on public.source_cache (expires_at_ms) where expires_at_ms is not null;

alter table public.spend_ledgers enable row level security;
alter table public.spend_entries enable row level security;
alter table public.daily_run_counts enable row level security;
alter table public.source_cache enable row level security;

revoke all on table public.spend_ledgers, public.spend_entries, public.daily_run_counts, public.source_cache
  from anon, authenticated;
