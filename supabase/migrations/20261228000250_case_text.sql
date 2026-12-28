-- Opinion text beside the case index: the words of each opinion, from CourtListener's quarterly bulk opinions
-- file (public domain), as plain text. Research searches it and reads it, so a question costs no request to
-- CourtListener's live API, whose allowance cannot sit behind users.
--
-- Public case law only: no firm data, no user text. Read and written by the server alone; row level security
-- is on with no policy, and signed-in and anonymous roles hold no grant.
--
-- The text answers only while `case_index_text_snapshots` has a row: the loader writes it last, so a
-- half-loaded store is never searched. The file is about 12 million opinions and 118 GB of plain text, more
-- than the firm database's disk: until a database with room for it is loaded, these tables stay empty and
-- every caller uses the live source as before.

create table public.case_index_opinions (
  -- CourtListener's opinion id. A case (cluster) has one or more opinions: lead, concurrence, dissent.
  opinion_id bigint primary key,
  cluster_id bigint not null,
  -- CourtListener's opinion type ("010combined", "020lead", "030concurrence", "040dissent"); sorts lead first.
  kind text not null default '',
  -- How many later opinions cite the case. Copied here, with the court and date, so a search can pick the
  -- most cited matches from this table's small rows without reading any opinion's text.
  cite_count integer not null default 0 check (cite_count >= 0),
  court_id text not null default '',
  date_filed date,
  -- Plain text, markup removed.
  body text not null
);

create index case_index_opinions_cluster_idx on public.case_index_opinions (cluster_id);

-- The words of each opinion. Only the first 500,000 characters are indexed: Postgres refuses a word list over
-- 1 MB, and a longer opinion is still read whole. Searches must use this same expression.
create index case_index_opinions_words_idx on public.case_index_opinions
  using gin (to_tsvector('english', left(body, 500000)));

create table public.case_index_text_snapshots (
  -- One row at most.
  id boolean primary key default true check (id),
  -- The date in the bulk file's name: the store holds the opinions CourtListener held that day.
  snapshot_date date not null,
  opinions bigint not null check (opinions >= 0),
  loaded_at timestamptz not null default now()
);

alter table public.case_index_opinions enable row level security;
alter table public.case_index_text_snapshots enable row level security;

revoke all on table public.case_index_opinions, public.case_index_text_snapshots from anon, authenticated;
