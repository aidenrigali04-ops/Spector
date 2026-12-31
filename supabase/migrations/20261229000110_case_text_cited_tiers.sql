-- Opinion text search: small words indexes over the much-cited opinions.
--
-- A search wants the most cited opinions holding its words. With one words index every match had to be weighed
-- to find them (29,000 rows for four ordinary words; millions for "summary judgment"). The search now asks the
-- opinions cited 500 times or more first, then 50 or more, then all; a tier that fills the pool ends it.
-- The expression is the main words index's own, and each condition is written exactly as the search writes it.
-- Built on the case-law database by "case-text finish" (the loader drops them with the words index).

create index case_index_opinions_words_500_idx on public.case_index_opinions
  using gin (to_tsvector('english', left(body, 500000))) where cite_count >= 500;

create index case_index_opinions_words_50_idx on public.case_index_opinions
  using gin (to_tsvector('english', left(body, 500000))) where cite_count >= 50;
