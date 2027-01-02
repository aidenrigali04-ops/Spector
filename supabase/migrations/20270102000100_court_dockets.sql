-- The federal courts' case list: one row a docket, copied from CourtListener's quarterly bulk file (Free Law
-- Project; public domain). A lawyer finds a case by its name, its docket number or its court, and is sent to
-- the free copy of its filings or to PACER. Only what the bulk file holds: the case, its court, its judge and
-- its dates. A case's filings (docket entries), parties and lawyers are not in the file.
--
-- Public court records only: no firm data, no user text. Read and written by the server alone; row level
-- security is on with no policy, and signed-in and anonymous roles hold no grant.
--
-- The list answers only while `court_docket_releases` has its row: the loader deletes it first and writes it
-- last, so a half-loaded list is never read. The tables sit in the case-law database
-- (`pnpm --filter @spector/db dockets schema`); in the firm database they stay empty.

create table public.docket_courts (
  -- CourtListener's id for the court: 'flnd', 'ca9', 'scotus'.
  id text primary key check (id <> ''),
  name text not null,
  -- How the court is cited: 'N.D. Fla.'.
  citation text not null default '',
  -- 'FD' district, 'FB' bankruptcy, 'F' appellate, 'FS' special, 'FBP' bankruptcy panel.
  jurisdiction text not null default ''
);

create table public.court_dockets (
  -- CourtListener's id for the docket.
  id bigint primary key,
  court text not null,
  -- As the court writes it: '9:23-cv-01698'.
  docket_number text not null default '',
  -- The number as a search reads it: the filing year and the case's sequence, '23-1698'; the number in lower
  -- case without spaces when it is not written that way.
  number_key text not null default '',
  case_name text not null default '',
  date_filed date,
  date_terminated date,
  date_last_filing date,
  assigned_to text not null default '',
  referred_to text not null default '',
  nature_of_suit text not null default '',
  cause text not null default '',
  jury_demand text not null default '',
  -- The court's own number for the case in PACER, when known.
  pacer_case_id text,
  -- Where the Internet Archive holds the docket as JSON, when it does.
  ia_json text not null default ''
);

create index court_dockets_number_idx on public.court_dockets (number_key, court);
-- The words of the case's name, unstemmed, split at everything that is not a letter or a digit ("U.S." is "u"
-- and "s", "Amazon.com" is "amazon" and "com"). Searches must use this same expression.
create index court_dockets_name_idx on public.court_dockets using gin (to_tsvector('simple', regexp_replace(lower(case_name), '[^a-z0-9]+', ' ', 'g')));

create table public.court_docket_releases (
  -- One row: the list that is loaded.
  one boolean primary key default true check (one),
  -- The day of the bulk file.
  snapshot date not null,
  dockets bigint not null check (dockets >= 0),
  loaded_at timestamptz not null default now()
);

alter table public.docket_courts enable row level security;
alter table public.court_dockets enable row level security;
alter table public.court_docket_releases enable row level security;

revoke all on table public.docket_courts, public.court_dockets, public.court_docket_releases from anon, authenticated;
