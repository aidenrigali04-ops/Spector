-- The case index: which case sits at a citation, with its name, filing date and court, from CourtListener's
-- quarterly bulk files (public domain). The existence, name, year and court checks read it before asking
-- CourtListener's live API, whose free allowance (125 requests a day) cannot sit behind users.
--
-- Public case law only: no firm data, no user text. Read and written by the server alone (the loader,
-- `pnpm --filter @spector/db case-index`, and the checks); row level security is on with no policy, and
-- signed-in and anonymous roles hold no grant.
--
-- The index answers only while `case_index_snapshots` has a row: the loader removes it before a reload and
-- writes it last, so a half-loaded index is never read. A citation the index does not hold is NOT "not found"
-- (the snapshot is a quarter old at most, and CourtListener adds citations to older cases): it goes to the live
-- API as before.

create table public.case_index_cases (
  cluster_id bigint primary key,
  case_name text not null,
  -- Null when CourtListener has no filing date.
  date_filed date,
  -- CourtListener's court id ("scotus", "ca9"); empty when the case's docket names none.
  court_id text not null default ''
);

create table public.case_index_citations (
  -- The reporter, lower case, letters and digits only ("F.3d" and "F. 3d" are both "f3d").
  reporter_key text not null check (reporter_key ~ '^[a-z0-9]+$'),
  volume text not null,
  page text not null,
  cluster_id bigint not null,
  -- The reporter as CourtListener writes it ("F.3d"), for showing the citation.
  reporter text not null,
  primary key (reporter_key, volume, page, cluster_id)
);

create index case_index_citations_cluster_idx on public.case_index_citations (cluster_id);

create table public.case_index_snapshots (
  -- One row at most.
  id boolean primary key default true check (id),
  -- The date in the bulk files' names ("2026-09-30"): the index holds what CourtListener held that day.
  snapshot_date date not null,
  cases bigint not null check (cases >= 0),
  citations bigint not null check (citations >= 0),
  loaded_at timestamptz not null default now()
);

alter table public.case_index_cases enable row level security;
alter table public.case_index_citations enable row level security;
alter table public.case_index_snapshots enable row level security;

revoke all on table public.case_index_cases, public.case_index_citations, public.case_index_snapshots
  from anon, authenticated;
