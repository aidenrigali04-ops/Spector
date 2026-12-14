-- Track D, slice 2: a matter's record pages can be searched, so the matter chat can find and cite them.
--
-- evidence_pages.search: the page's text as an English tsvector, generated and GIN-indexed, as messages.search is
-- (20261223002000_chat_recall.sql). Pages stay immutable: a generated column is computed by the database, never
-- written, so check_evidence_page still refuses every update. Reads go through the same RLS as the pages, so a
-- walled matter's pages are never found.

alter table public.evidence_pages
  add column search tsvector generated always as (to_tsvector('english'::regconfig, text)) stored;

create index evidence_pages_search_idx on public.evidence_pages using gin (search);
