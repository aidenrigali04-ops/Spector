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
  -- Which treatment words the text holds, set by the loader: 1 for words of negative treatment or caution
  -- ("overruled", "questioned"), 2 for an appeal's words ("reversed", "vacated"), 3 for both. The treatment
  -- check picks a case's later opinions by it from these small rows, then reads the few it picked.
  signals smallint not null default 0 check (signals between 0 and 3),
  -- Plain text, markup removed; '' for an opinion CourtListener holds no text of (the row is kept so a case's
  -- opinion ids are complete: the citation map is keyed by them).
  body text not null
);

create index case_index_opinions_cluster_idx on public.case_index_opinions (cluster_id);

-- The words of each opinion. Only the first 500,000 characters are indexed: Postgres refuses a word list over
-- 1 MB, and a longer opinion is still read whole. Searches must use this same expression.
create index case_index_opinions_words_idx on public.case_index_opinions
  using gin (to_tsvector('english', left(body, 500000)));

-- CourtListener's citation map: which opinion cites which. The treatment check reads a case's later opinions
-- from it, and `cite_count` above is counted from it.
create table public.case_index_cites (
  cited_opinion_id bigint not null,
  citing_opinion_id bigint not null,
  primary key (cited_opinion_id, citing_opinion_id)
);

-- Which slices of the bulk opinions file are loaded. The file is read in slices; the store may answer for citing
-- opinions only when every slice of one file is here, because a missing slice is missing opinions, and a
-- missing citing opinion would read as "nothing treats this case negatively".
create table public.case_index_text_slices (
  n integer primary key check (n >= 0),
  -- How many slices the file has, and the date in its name: the same on every row.
  of integer not null check (of > 0),
  snapshot_date date not null
);

create table public.case_index_text_snapshots (
  -- One row at most.
  id boolean primary key default true check (id),
  -- The date in the bulk file's name: the store holds the opinions CourtListener held that day.
  snapshot_date date not null,
  opinions bigint not null check (opinions >= 0),
  -- Rows of the citation map. Zero: the text can be searched and read, but which opinions cite a case is not
  -- known here, and the treatment check must ask the live source.
  cites bigint not null default 0 check (cites >= 0),
  loaded_at timestamptz not null default now()
);

alter table public.case_index_opinions enable row level security;
alter table public.case_index_cites enable row level security;
alter table public.case_index_text_slices enable row level security;
alter table public.case_index_text_snapshots enable row level security;

revoke all on table public.case_index_opinions, public.case_index_cites, public.case_index_text_slices,
  public.case_index_text_snapshots from anon, authenticated;
