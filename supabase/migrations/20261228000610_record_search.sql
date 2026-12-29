-- M1, Firm setup slice 5: documents and search. Finding a matter's records by what their pages say, or by name.
--
-- public.search_records: the records found, best first, each with the pages that fit best and the words around the
-- match. public.find_in_record: inside one record, every page with the words, and where they are on one of them.
--
-- 1. Walls. The matters the caller can open are settled first, and nothing else is looked at: the index keeps each
--    matter's words by themselves (private.own_words). So what is behind a wall changes nothing: not the list, not a
--    count, not what fell off its end, not how the words were read, not how long the answer takes.
-- 2. Every word a page says can be found. Whatever stands between two words counts as the space between them (neck/back,
--    L4-L5, Dr.Okafor), accents don't count (Pena finds Peña), and no word is too common to be looked for by itself.
--    A word is found as somebody would type it, too: without a footnote's number on it (damages3) or the end of a date's
--    (June 4th), apart from the number it's stuck to (500mg, Exhibit12), whole when a line breaks it in two, and without
--    its periods (U.S.C.).
-- 3. Only pages somebody could rely on: read (or read and flagged for a look), on a ready record that wasn't removed,
--    on a matter that wasn't deleted. A page that repeats another is found once, on the record that had it first,
--    and on its own record when that one has been removed.
-- 4. What the file holds beside a page (deleted and hidden words, comments) is found too, and always told apart: it's
--    in a column of its own, so nothing that reads a page's text can take it for what the page says.
-- 5. An empty answer isn't proof that something isn't there. The answer counts what couldn't be searched: pages
--    nobody could read, records that aren't read yet, and records that couldn't be.
-- 6. A page is found exactly when private.found_places finds what was asked in its text, so whoever opens it sees why.
--
-- They run with the database's own rights and ask private.can_read_matter themselves: under the policies alone the
-- index can't be used, because a policy has to run before the search does.

-- Every table this changes, at once and before anything else. One after another, they'd deadlock with somebody at
-- work: a change to a matter, say, writes a notice. It waits a tenth of a second for each, then lets go of them all and
-- tries again, for half a minute or so: Postgres looks for a deadlock only after a second.
do $$
declare
  usual text := current_setting('lock_timeout');
begin
  perform set_config('lock_timeout', '100ms', true);
  for attempt in 1..200 loop
    begin
      lock table public.evidence_pages, public.evidence_files in access exclusive mode;
      perform set_config('lock_timeout', usual, true);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.05);
    end;
  end loop;
  raise exception 'These tables are in use. Run this migration again.' using errcode = '55P03';
end;
$$;

-- ───────────────────────────── a page's words ─────────────────────────────
-- English, with no words left out: "will" and "not" are words a lawyer looks for.
create text search dictionary private.english_every (template = pg_catalog.snowball, language = english);
create text search configuration private.every_word (copy = pg_catalog.english);
alter text search configuration private.every_word alter mapping replace pg_catalog.english_stem with private.english_every;

-- A text with only its words left, and a space for every other mark. It has as many characters as the text, so a place
-- in the one is the same place in the other. Where a line breaks a word in two ("medica-" and "tion", which a PDF's
-- reader joins by a chr(65534)), chr(31) stands between the parts. In initials (U.S.C., U. S. C.), chr(30) stands for the
-- periods, and for the spaces between.
create or replace function private.only_words(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(
    case when w ~ '[[:alpha:]]\.( ?[[:alpha:]]\.|[[:alpha:]]\M)' then regexp_replace(regexp_replace(
      regexp_replace(w, '(?<![[:alpha:].])([[:alpha:]])\. (?=[[:alpha:]]\.([^[:alpha:]]|$))', '\1' || repeat(chr(30), 2), 'g'),
      '(?<![[:alpha:]])([[:alpha:]])\.(?=[[:alpha:]]\M)', '\1' || chr(30), 'g'),
      '(\u001e[[:alpha:]])\.(?![[:alnum:]])', '\1' || chr(30), 'g') else w end,
    '[^ [:alnum:]\u001e\u001f\u0300-\u036f]', ' ', 'g')
  -- The marks in Hawaiʻi and OʼBrien count as letters in Unicode, and nobody types them as one.
  from replace(translate(t, chr(29) || chr(30) || chr(31) || chr(699) || chr(700) || chr(173) || chr(65534), '     ' || chr(31) || chr(31)), '-' || chr(10), chr(31) || chr(31)) w
$$;
revoke all on function private.only_words(text) from public, anon;
grant execute on function private.only_words(text) to authenticated, service_role;

-- Words in small letters, without accents. Letters a PDF draws as one (ﬁ) are the two they are. private.fold compares
-- every letter it's given with 575 others, so it gets one of each accented letter there is, and not the text.
create or replace function private.plain_words(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case when octet_length(t) = length(t) then lower(t) else (
    select regexp_replace(lower(translate(n, accented, private.fold(accented))), '[\u0300-\u036f]', '', 'g')
    from normalize(t, NFKC) n
    cross join lateral (
      select coalesce(string_agg(distinct letter, ''), '') as accented
      from string_to_table(regexp_replace(n, '[^\u00c0-\u024f\u1e00-\u1eff]+', '', 'g'), null) letter) a) end
$$;
revoke all on function private.plain_words(text) from public, anon;
grant execute on function private.plain_words(text) to authenticated, service_role;

-- Letters and a number that stand together are words of their own, on a page and in what's typed: a number before a unit
-- (500mg, 5:30pm; not 2nd or 3d), and one of up to three digits after a word (Exhibit12, W2; not ACME000123, or acme would
-- find every page with its stamp). chr(29) stands between the two, where the text has nothing.
create or replace function private.apart(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case when t ~ '[[:alpha:]\u001e\u001f\u0300-\u036f][0-9]|[0-9][[:alpha:]]' then regexp_replace(regexp_replace(t,
      '\m([0-9]+)(?!(?:st|nd|rd|th|d)\M)([[:alpha:]]+)\M', '\1' || chr(29) || '\2', 'gi'),
      '\m([[:alpha:]\u001e\u001f\u0300-\u036f]+)([0-9]{1,3})\M', '\1' || chr(29) || '\2', 'g')
    else t end
$$;
revoke all on function private.apart(text) from public, anon;
grant execute on function private.apart(text) to authenticated, service_role;

-- A text without what hangs on its words: a footnote's number (damages3), and the end of a date's (June 4th). chr(31)
-- stands for each character of it.
create or replace function private.bare(t text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case when t ~ '[[:alpha:]\u001e\u001f\u0300-\u036f][0-9]|[0-9][[:alpha:]]' then regexp_replace(regexp_replace(regexp_replace(regexp_replace(t,
      '\m([0-9]+)(?:st|nd|rd|th)\M', '\1' || repeat(chr(31), 2), 'gi'),
      '\m([[:alpha:]\u001e\u001f\u0300-\u036f]{2,})[0-9]\M', '\1' || chr(31), 'g'),
      '\m([[:alpha:]\u001e\u001f\u0300-\u036f]{2,})[0-9]{2}\M', '\1' || repeat(chr(31), 2), 'g'),
      '\m([[:alpha:]\u001e\u001f\u0300-\u036f]{2,})[0-9]{3}\M', '\1' || repeat(chr(31), 3), 'g')
    else t end
$$;
revoke all on function private.bare(text) from public, anon;
grant execute on function private.bare(text) to authenticated, service_role;

-- The ways to read a text: as it's printed (nth 0), and as somebody would type it, where that's another way: without what
-- hangs on its words (1), with the words a line breaks in two whole (2), and with both, and initials as one word (3: USC).
-- Whoever reads one leaves out chr(30) and chr(31), which stand inside a word, and takes chr(29) for a space.
create or replace function private.readings(t text)
returns table (nth integer, words text) language sql immutable set search_path = '' as $$
  select min(r.nth), private.apart(r.form)
  from private.only_words(t) w
  cross join lateral (select translate(w, chr(30) || chr(31), '  ') as printed) p
  cross join lateral (values (0, printed), (1, private.bare(printed)), (2, translate(w, chr(30), ' ')), (3, private.bare(w))) as r (nth, form)
  group by r.form
$$;
revoke all on function private.readings(text) from public, anon;
grant execute on function private.readings(text) to authenticated, service_role;

-- The words of a text twice over: by their stems, so "medication" finds medications; and (weight A) as they're
-- written, so "medicat" finds the start of both. The other ways to read it come after it (weights C and B). Nobody can
-- type the -1 between two of them, so a phrase can't run from one into another.
--
-- Postgres keeps 255 places for a word, and none past the 16,383rd. A word that has lost some is there a second time,
-- with a space before it; and where words stand past the last place, a space by itself. On such a page only the text says
-- which words stand together. So that an ordinary page loses none, the other ways give only what stands around a word they
-- read another way: the words within 250 characters of it, spaces not counted. No quote reaches further (a search reads 200
-- characters), and the rest is in the first way.
create or replace function private.all_words(t text)
returns tsvector language sql immutable parallel safe set search_path = '' as $$
  select v || coalesce((
    select array_to_tsvector(array_agg(distinct ' ' || case when cardinality(positions) >= 255 then left(lexeme, 200) else '' end))
    from unnest(v) where cardinality(positions) >= 255 or positions[cardinality(positions)] = 16383), '')
  from (
    select (to_tsvector('private.every_word', printed)::text || ' ' || setweight(to_tsvector('pg_catalog.simple', printed), 'A')::text)::tsvector
      || coalesce((setweight(to_tsvector('private.every_word', typed), 'C')::text || ' ' || setweight(to_tsvector('pg_catalog.simple', typed), 'B')::text)::tsvector, '') as v
    from (
      select max(plain) filter (where nth = 0) as printed, string_agg(' -1 ' || plain, '' order by nth) filter (where nth > 0) as typed
      from (
        select q.nth, case when q.nth = 0 then q.words else (
          select string_agg(case when follows then '' else '-1 ' end || piece, ' ' order by n)
          from (
            select piece, n, near, coalesce(lag(near) over (order by n), true) as follows
            from (
              select piece, n, bool_or(piece ~ '[\u001e\u001f]') over (order by until range between 250 preceding and 250 following) as near
              from (select piece, n, sum(length(piece)) over (order by n) as until from string_to_table(q.words, ' ') with ordinality as p (piece, n)) a) b) c
          where near) end as words
        from private.readings(t) q) r
      -- A word is there with its number, too: a question to Spector asks for it so (repo/evidence.ts, PAGE_QUERY).
      cross join lateral (
        select case when nth = 0 then string_agg(distinct ' -1 ' || replace(m[1], chr(29), ''), '') end as stuck from regexp_matches(r.words, '[^ ]+\u001d[^ ]+', 'g') m) s
      cross join lateral private.plain_words(translate(r.words, chr(29) || chr(30) || chr(31), ' ') || coalesce(stuck, '')) plain) x
    -- Kept from being worked out once for each place that uses it.
    offset 0) y
$$;
revoke all on function private.all_words(text) from public, anon;
grant execute on function private.all_words(text) to authenticated, service_role;

-- What the file holds at a page besides what the page shows: a Word file's deleted, moved and hidden words, its comments
-- and who changed what. Written with the page, and never changed (private.check_evidence_page).
alter table public.evidence_pages
  drop column search,
  add column unshown text check (unshown is null or length(unshown) between 1 and 200000);
alter table public.evidence_pages
  add column search tsvector generated always as (private.all_words(text)) stored,
  add column unshown_search tsvector generated always as (private.all_words(unshown)) stored;
-- What a page is looked up by: its words, each after its matter's number. The index holds nothing that two matters share,
-- so looking a word up takes no longer when it also stands behind a wall, or at another firm. Without fastupdate, because
-- each look-up, one for a matter, would go through every page that isn't sorted in yet. A page with so many different
-- words that they don't fit (1 MB; a list of 25,000 account numbers) has only the number, and is looked at each time.
create or replace function private.own_words(matter uuid, words tsvector)
returns tsvector language sql immutable strict parallel safe cost 10000 set search_path = '' as $$
  select array_to_tsvector(case when sum(octet_length(lexeme) + 37) > 1000000 then array[matter::text || ' ']
    else array_agg(matter::text || ' ' || left(lexeme, 200)) end)
  from unnest(words)
$$;
revoke all on function private.own_words(uuid, tsvector) from public, anon;
grant execute on function private.own_words(uuid, tsvector) to authenticated, service_role;
create index evidence_pages_search_idx on public.evidence_pages using gin (private.own_words(matter_id, search)) with (fastupdate = off);
create index evidence_pages_unshown_search_idx on public.evidence_pages using gin (private.own_words(matter_id, unshown_search)) with (fastupdate = off)
  where unshown_search is not null;
-- Postgres gathers nothing about them when it looks the table over: it would hold the words of 30,000 pages in memory.
alter index public.evidence_pages_search_idx alter column 1 set statistics 0;
alter index public.evidence_pages_unshown_search_idx alter column 1 set statistics 0;

-- The pages nobody could read, counted with every search.
create index evidence_pages_unread_idx on public.evidence_pages (matter_id) where quality = 'unreadable';

-- A record's name is found as a page is, without ".pdf".
alter table public.evidence_files
  add column name_search tsvector generated always as (private.all_words(regexp_replace(name, '\.(pdf|docx?|jpe?g|jpe|jfif|png|tiff?)$', '', 'i'))) stored;

-- As before (20261224004500), and what the file holds beside the page doesn't change either.
create or replace function private.check_evidence_page()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('spector.page_correction', true), '') = old.id::text
      and new.text_revision = old.text_revision + 1
      and new.id = old.id and new.file_id = old.file_id and new.workspace_id = old.workspace_id
      and new.matter_id = old.matter_id and new.page_no = old.page_no and new.text_source = old.text_source
      and new.quality = old.quality and new.quality_reason is not distinct from old.quality_reason
      and new.rotation = old.rotation and new.image_hash is not distinct from old.image_hash
      and new.duplicate_of is not distinct from old.duplicate_of and new.image_path is not distinct from old.image_path
      and new.unshown is not distinct from old.unshown
      and new.created_at = old.created_at
    then
      return new;
    end if;
    raise exception 'a page never changes once written' using errcode = 'check_violation';
  end if;
  select f.workspace_id, f.matter_id into new.workspace_id, new.matter_id
  from public.evidence_files f where f.id = new.file_id;
  if new.workspace_id is null then
    raise exception 'record not found' using errcode = 'foreign_key_violation';
  end if;
  if new.duplicate_of is not null and not exists (
    select 1 from public.evidence_pages p where p.id = new.duplicate_of and p.matter_id = new.matter_id
  ) then
    raise exception 'a duplicate points at a page on the same matter' using errcode = 'check_violation';
  end if;
  new.created_at := now();
  new.text_revision := 1;
  return new;
end;
$$;
revoke all on function private.check_evidence_page() from public;

-- ───────────────────────────── what somebody typed ─────────────────────────────
-- What was typed, taken apart: the words, or words together, that a page has to have, or mustn't (leave_out).
-- `needle`: rows with the same number are ways to write one thing. `either`: things with the same number are joined by OR,
-- and one of them is enough. `said`: its words, in order. `starts`: they're taken as written, and the last is only
-- the start of a word.
--
-- "In quotes": together and in order, whatever the words. A word with a mark inside (rear-end, L4/L5) is its words
-- together too, so it also finds "rear end". One that ends in * or ! is the start of a word, as lawyers write it:
-- negligen!. OR joins the two things beside it, and a minus counts for the whole search. $1200.50 and 1,200.50 find each
-- other, and $500.00 finds $500. U.S.C. finds USC; where initials make a common word or "us" (I.T., U.S.), only next to
-- something else, or they'd find every "it". Common words are asked for in quotes, or when nothing else was typed: next to
-- other words they'd only take pages away. So would w/5 and /p: everything typed is looked for on one page as it is. With
-- nothing to look for, only words to leave out, there is nothing to find.
--
-- `how`: 'typed', as above. 'starts': with the last word as the start of a longer one, for somebody still typing it
-- (not one under three letters, one that's ruled out, or one whose quotes are closed). 'named', for a record's name:
-- every word is the start of one of its own.
create or replace function private.asked(words text, how text default 'typed')
returns table (needle integer, either integer, leave_out boolean, said text[], starts boolean)
language plpgsql immutable set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with box as (
    -- No more than 200 characters, and no half of a word at the end of them: no page says it.
    select w, (length(w) - length(replace(w, '"', ''))) % 2 = 1 as open
    from (select case when length(x) > 200 then coalesce(nullif(regexp_replace(left(x, 201), '\S+$', ''), ''), left(x, 200)) else x end as w
          from translate(coalesce(words, ''), '“”„«»' || chr(173) || chr(65534), '"""""') x) y
  ), typed as (
    select n::int as n, m[2] as quoted, m[3] as word, coalesce(m[1], left(m[3], 1)) = '-' as leave_out,
           n = max(n) over () and (m[3] is not null or open) as unfinished
    from box, regexp_matches(w || case when open then '"' else '' end, '(-?)"([^"]*)"|([^\s"]+)', 'g') with ordinality as r (m, n)
  ), wanted as (
    select n, word, leave_out, unfinished, coalesce(lower(word) = 'or', false) as is_or,
           coalesce(quoted, regexp_replace(ltrim(word, '-'), '[''’ʼ]s(?![[:alnum:]])', '', 'gi')) as raw
    from typed
    where word is null or word !~* '^((w|pre)?/([0-9]+|s|p)|\+[0-9]{1,3})$'
  ), things as (
    select *, (count(*) filter (where not is_or and not after_or) over (partition by leave_out order by n))::int as either
    from (select *, coalesce(lag(is_or) over (partition by leave_out order by n), false) as after_or
          from wanted where is_or or raw ~ '[[:alnum:]]') x
  ), ways as (
    select distinct t.n, t.either, t.word, t.leave_out, t.unfinished, t.raw, f.joined,
           array_remove(string_to_array(private.plain_words(private.apart(f.form)), ' '), '') as said
    from things t
    cross join lateral (select regexp_replace(raw, '\.00$', '') as sum, raw ~ '^\$?([0-9]{1,3}(,[0-9]{3})+|[0-9]+)(\.[0-9]+)?$' as is_sum) s
    cross join lateral unnest(case when is_sum
      then array[replace(sum, ',', ''), regexp_replace(replace(sum, ',', ''), '([0-9])(?=([0-9]{3})+(\.|$))', '\1,', 'g')]
      else array[raw] end) way
    cross join lateral private.only_words(way) w
    cross join lateral (values (false, translate(w, chr(30) || chr(31), '  ')), (true, translate(w, chr(31) || chr(30), ' '))) as f (joined, form)
    where not is_or and not (joined and strpos(w, chr(30)) = 0)
  ), judged as (
    select *, coalesce(raw ~ '[*!]\s*$', false) or (how = 'starts' and unfinished and not leave_out and length(translate(array_to_string(said, ''), chr(29), '')) >= 3) as cut
    from ways where cardinality(said) > 0
  ), weighed as (
    select *, word is not null and not cut and slight as common
    from judged, lateral (select cardinality(said) = 1 and length(to_tsvector('pg_catalog.english', said[1])) = 0 as slight) x
  ), counted as (
    select *, bool_and(common) over (partition by leave_out, either) as only_common, bool_or(not leave_out) over () as wants,
           count(*) filter (where not common and not leave_out) over () as asked_for,
           count(*) filter (where not common and not leave_out) over (partition by leave_out, either) as here
    from weighed
  )
  select distinct n, either, leave_out, string_to_array(translate(way, chr(29), ' '), ' '), starts
  from counted
  cross join lateral (select cut or (how = 'named' and not leave_out) as starts, array_to_string(said, ' ') as phrase) x
  -- A page may keep the word whole (ACME004 is the start of ACME0042, 1s of 1st) or take it apart (3d, of 3days).
  cross join lateral unnest(case when starts then array[phrase, regexp_replace(phrase, '\u001d(?=[^ ]*$)', ''), regexp_replace(phrase, '\m([0-9]+)([[:alpha:]]+)$', '\1 \2')]
    else array[phrase] end) way
  where wants and not (only_common and (asked_for > 0 or leave_out))
    and not (joined and (slight or said = array['us']) and (leave_out or asked_for = here));
end;
$$;
revoke all on function private.asked(text, text) from public, anon;
grant execute on function private.asked(text, text) to authenticated, service_role;

-- The same as searches for private.all_words. `placed`: what was asked, for a page where the words asked for have kept
-- all their places. `doubt` finds the other pages: there `near` finds those that can have it, by the places they've kept,
-- and private.text_says reads their text. `barred`: what was ruled out. `has`: only that the words are there, for
-- private.own_words (% stands for the matter's number).
create or replace function private.record_queries(words text, how text default 'typed',
  out placed tsquery, out near tsquery, out doubt tsquery, out barred tsquery, out has text)
language sql immutable set search_path = '' as $$
  with spoken as (
    select a.leave_out, a.either, a.way, a.starts, l.lexeme, row_number() over (partition by a.way order by l.place) as i, count(*) over (partition by a.way) as of
    from (select *, row_number() over () as way, array_to_string(said, ' ') as phrase from private.asked(words, how)) a
    cross join lateral (
      select v.lexeme, place
      from unnest(case when a.starts then to_tsvector('pg_catalog.simple', a.phrase) else to_tsvector('private.every_word', a.phrase) end) v, unnest(v.positions) place) l
  ), written as (
    select *, quote_literal(lexeme) || case when not starts then '' when i = of then ':*AB' else ':AB' end as word,
           quote_literal(' ' || left(lexeme, 200)) || longer as lost, quote_literal('% ' || left(lexeme, 200)) || longer as own
    from spoken, lateral (select case when starts and i = of then ':*' else '' end as longer) x
  ), ways as (
    select leave_out, either, string_agg(word, ' <-> ' order by i) as placed, string_agg(own, ' & ') as has,
           string_agg(case when starts then '(' || word || ' | ' || lost || ')' else word end, ' & ')
             || coalesce(' & ' || string_agg('(' || before || ' <-> ' || word || ' | ' || lost_before || ' | ' || lost || ' | '' '')', ' & '), '') as near,
           case when of > 1 then string_agg(lost, ' | ') || ' | '' ''' when starts then string_agg(lost, ' | ') end as doubt
    from (select *, lag(word) over w as before, lag(lost) over w as lost_before from written window w as (partition by way order by i)) x
    group by leave_out, either, way, starts, of
  ), things as (
    select leave_out, '(' || string_agg('(' || placed || ')', ' | ') || ')' as placed, '(' || string_agg('(' || near || ')', ' | ') || ')' as near,
           string_agg(doubt, ' | ') as doubt, '(' || string_agg('(' || has || ')', ' | ') || ')' as has
    from ways group by leave_out, either
  )
  select string_agg(case when leave_out then '!' else '' end || placed, ' & ')::tsquery, (string_agg(near, ' & ') filter (where not leave_out))::tsquery,
         string_agg(doubt, ' | ')::tsquery, (string_agg(placed, ' | ') filter (where leave_out))::tsquery, '(' || string_agg(has, ' & ') filter (where not leave_out) || ') | ''% '''
  from things
$$;
revoke all on function private.record_queries(text, text) from public, anon;
grant execute on function private.record_queries(text, text) to authenticated, service_role;

-- The search for a page that has kept all its places, and for a record's name.
create or replace function private.record_query(words text, how text default 'typed')
returns tsquery language sql immutable set search_path = '' as $$
  select placed from private.record_queries(words, how)
$$;
revoke all on function private.record_query(text, text) from public, anon;
grant execute on function private.record_query(text, text) to authenticated, service_role;

-- Where in a text it is: `at` is the place of the first character, counted from 0, and `until` the one after the last.
-- Words that were asked for together are one place, and stand for nothing where they're apart. What was ruled out has
-- places only when they're asked for (ruled_out).
create or replace function private.found_places(t text, words text, how text default 'typed', ruled_out boolean default false)
returns table (needle integer, at integer, until integer) language plpgsql immutable set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with ways as (
    select row_number() over () as way, a.needle, a.said, a.starts from private.asked(words, how) a where ruled_out or not a.leave_out
  ), wanted as materialized (
    select way, needle, starts, i, cardinality(said) as of, s.word, case when s.word ~ '[0-9]' then s.word else (ts_lexize('private.english_every', s.word))[1] end as stem
    from ways, unnest(said) with ordinality as s (word, i)
  ), pieces as (
    -- Each piece of each reading, and where it starts. chr(29) is in no text, so what's before it is one character shorter there.
    select r.nth as reading, n, rtrim(piece, chr(29) || chr(31)) as piece,
           sum(long) over (partition by r.nth order by n rows unbounded preceding) - long as start
    from private.readings(t) r
    cross join lateral string_to_table(replace(r.words, chr(29), chr(29) || ' '), ' ') with ordinality as p (piece, n)
    cross join lateral (select length(piece) + case when right(piece, 1) = chr(29) then -1 else 1 end as long) l
  ), said as materialized (
    select reading, nth, start + length(piece) - length(ltrim(piece, chr(31))) as at, start + length(piece) as until, word,
           case when word ~ '[0-9]' then word else (ts_lexize('private.english_every', word))[1] end as stem
    from (
      -- The accents come off a reading's words all at once: word by word takes many times as long. chr(28) is in no text.
      select reading, u.piece, u.start, u.word, row_number() over (partition by reading order by u.n) as nth
      from (
        select reading, array_agg(piece order by n) as pieces, array_agg(start order by n) as starts,
               string_to_array(private.plain_words(string_agg(translate(piece, chr(30) || chr(31), ''), chr(28) order by n)), chr(28)) as words
        from pieces group by reading) g
      cross join lateral unnest(g.pieces, g.starts, g.words) with ordinality as u (piece, start, word, n)
      where u.word <> '') x
    where left(word, 1) = any (array(select left(word, 1) from wanted))
  )
  select needle, at::int, max(until)::int
  from (
    select w.needle, min(s.at) as at, max(s.until) as until
    from wanted w
    join said s on case when not w.starts then s.stem = w.stem or s.word = w.stem when w.i = w.of then starts_with(s.word, w.word) else s.word = w.word end
    group by w.way, w.needle, w.of, s.reading, s.nth - w.i
    having count(*) = w.of) x
  group by needle, at;
end;
$$;
revoke all on function private.found_places(text, text, text, boolean) from public, anon;
grant execute on function private.found_places(text, text, text, boolean) to authenticated, service_role;

-- Whether a text says what was asked, told by reading it. `page`: what it stands beside, which mustn't say what was
-- ruled out either.
create or replace function private.text_says(t text, words text, how text, page text default null)
returns boolean language sql immutable set search_path = '' as $$
  with said as materialized (
    select needle, true as here from private.found_places(t, words, how, true)
    union
    select needle, false from private.found_places(page, words, how, true)
  )
  select bool_and(ok) from (
    select bool_or(s.needle is not null and (s.here or a.leave_out)) <> a.leave_out as ok
    from private.asked(words, how) a left join said s on s.needle = a.needle
    group by a.leave_out, a.either) x
$$;
revoke all on function private.text_says(text, text, text, text) from public, anon;
grant execute on function private.text_says(text, text, text, text) to authenticated, service_role;

-- A text and the places in it, for whoever shows it.
create or replace function private.with_places(t text, words text, how text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('text', t, 'places', coalesce(jsonb_agg(jsonb_build_array(at, until) order by at, until), '[]')) from private.found_places(t, words, how)
$$;
revoke all on function private.with_places(text, text, text) from public, anon;
grant execute on function private.with_places(text, text, text) to authenticated, service_role;

-- The text around what was found: where most of the words stand close together, and a second place further off, with
-- the words the first hasn't got if there are any.
create or replace function private.around_words(t text, words text, how text)
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  return (
  with places as materialized (
    select needle, at, until, row_number() over (partition by needle order by at, until) as nth from private.found_places(t, words, how)
  ), spots as materialized (
    select at, until, array_agg(needle) over (order by at range between current row and 80 following) as near from places where nth <= 50
  ), best as (
    select at, until, near from spots order by (select count(distinct n) from unnest(near) n) desc, at limit 1
  ), chosen as (
    select at, until from best
    union all
    (select s.at, s.until from spots s, best b where s.at > b.until + 120 or s.until < b.at - 120
     order by (select count(distinct n) from unnest(s.near) n where n <> all (b.near)) desc, (select count(distinct n) from unnest(s.near) n) desc, s.at limit 1)
  ), cuts as materialized (
    -- From the start of a word before it to the end of one after it.
    select case when at <= 40 then 0 else at - 40 + length(coalesce(substring(substr(t, at - 39, 40) from '^\S*\s+'), '')) end as here,
           case when until + 80 >= length(t) then length(t) else until + length(regexp_replace(substr(t, until + 1, 80), '\s\S*$', '')) end as there
    from chosen
  )
  select coalesce(jsonb_agg(jsonb_build_object('text', substr(t, here + 1, there - here), 'places', (
    select coalesce(jsonb_agg(jsonb_build_array(p.at - here, p.until - here) order by p.at, p.until), '[]') from places p where p.at >= here and p.until <= there)) order by here), '[]')
  from cuts);
end;
$$;
revoke all on function private.around_words(text, text, text) from public, anon;
grant execute on function private.around_words(text, text, text) to authenticated, service_role;

-- ───────────────────────────── finding records ─────────────────────────────
-- The words are tried as they were typed. When no page has them so, the last word is tried as the start of a longer one
-- ("lumb" finds lumbar): results come while somebody is typing, and "hip" never brings every page that says HIPAA.
-- Without jit: a look-up for each matter makes the plan look long, and compiling it would take longer than the search.
create or replace function public.search_records(ws uuid, words text, in_matter uuid default null, skip integer default 0, how_many integer default 10)
returns jsonb language plpgsql stable security definer set search_path = '' set jit = off as $$
declare
  opens uuid[];
  how text := 'typed';
  query record;
  -- Compared as text: two searches are "equal" to Postgres when only one of them is for the start of a word.
  starts text := private.record_query(words, 'starts')::text;
  named tsquery := private.record_query(words, 'named');
  -- What a word counts for, by its weight (D, C, B, A): less where the page prints it another way.
  worth constant real[] := '{1,0.1,0.1,1}';
  answer jsonb;
begin
  opens := array(
    select t.id from public.matters t
    where t.workspace_id = ws and t.deleted_at is null and (in_matter is null or t.id = in_matter)
      and exists (select 1 from public.evidence_files f where f.matter_id = t.id and f.removed_at is null)
      and private.can_read_matter(t.id));

  loop
    select * into query from private.record_queries(words, how);
    with files as materialized (
      select f.id, f.status, coalesce(f.name_search @@ named, false) as by_name
      from public.evidence_files f
      where f.matter_id = any (opens) and f.removed_at is null
    ),
    hits as materialized (
      select p.id, p.file_id, p.page_no, s.shown,
             case when s.shown then ts_rank_cd(worth, p.search, query.placed, 1) else ts_rank_cd(worth, p.unshown_search, query.placed, 1) / 10 end as fit
      from (select replace(query.has, '%', m.id::text)::tsquery as has from unnest(opens) as m (id)) m
      cross join lateral (
        select * from public.evidence_pages p
        where (private.own_words(p.matter_id, p.search) @@ m.has or private.own_words(p.matter_id, p.unshown_search) @@ m.has)
          -- Each page's record, and below the page it repeats, are looked up by themselves (offset 0), or
          -- Postgres may go through every record there is, or every page.
          and exists (select 1 from public.evidence_files f where f.id = p.file_id and f.status = 'ready' and f.removed_at is null offset 0)
        offset 0) p
      cross join lateral (
        select p.quality not in ('blank', 'unreadable')
          and case when query.barred is null and p.search @@ query.placed then true
            when p.search @@ query.doubt then p.search @@ query.near and private.text_says(p.text, words, how) else p.search @@ query.placed end as shown offset 0) s
      where (s.shown
          -- What was ruled out is ruled out by the page as well, not only by what the file holds beside it.
          or p.unshown_search is not null
            and case when p.search @@ query.doubt or p.unshown_search @@ query.doubt then p.unshown_search @@ query.near and private.text_says(p.unshown, words, how, p.text)
            else p.unshown_search @@ query.placed and (p.search @@ query.barred) is not true end)
        and (p.quality <> 'duplicate' or not exists (
          select 1 from public.evidence_pages o join public.evidence_files g on g.id = o.file_id and g.status = 'ready' and g.removed_at is null
          where o.id = p.duplicate_of offset 0))
    ),
    found as materialized (
      select f.id, f.name, f.matter_id, f.status, f.created_at, x.by_name, x.pages, x.fit
      from (
        select id, bool_or(by_name) as by_name, sum(pages)::int as pages, max(fit) as fit
        from (select file_id, false, 1, fit from hits union all select id, true, 0, null from files where by_name) as u (id, by_name, pages, fit)
        group by id) x
      join public.evidence_files f on f.id = x.id
    ),
    shown as materialized (
      select x.*, row_number() over (order by x.by_name desc, x.fit desc nulls last, x.created_at desc, x.id) as place
      from found x
      order by place
      offset greatest(coalesce(skip, 0), 0) limit least(greatest(coalesce(how_many, 10), 1), 50)
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'pages', (select count(*) from hits),
      'unread', jsonb_build_object(
        'pages', (
          select count(*) from public.evidence_pages p
          where p.matter_id = any (opens) and p.quality = 'unreadable' and exists (select 1 from public.evidence_files f where f.id = p.file_id and f.removed_at is null offset 0)),
        'waiting', (select count(*) from files f where f.status in ('queued', 'processing')),
        'failed', (select count(*) from files f where f.status = 'failed')),
      'records', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', x.id, 'name', x.name, 'status', x.status, 'byName', x.by_name, 'pages', x.pages,
          'matter', jsonb_build_object('id', t.id, 'number', t.number, 'name', t.name),
          'client', jsonb_build_object('id', c.id, 'name', c.name),
          'best', (
            select coalesce(jsonb_agg(jsonb_build_object('page', p.page_no, 'quality', p.quality, 'unshown', not b.shown,
              'around', private.around_words(case when b.shown then p.text else p.unshown end, words, how)) order by b.fit desc, p.page_no), '[]')
            from (select h.id, h.fit, h.shown from hits h where h.file_id = x.id order by h.fit desc, h.page_no limit 3) b
            join public.evidence_pages p on p.id = b.id)
        ) order by x.place)
        from shown x join public.matters t on t.id = x.matter_id join public.clients c on c.id = t.client_id), '[]'))
    into answer;
    exit when how = 'starts' or starts is not distinct from query.placed::text or (answer->>'pages')::int > 0;
    how := 'starts';
  end loop;
  return answer;
end;
$$;
revoke all on function public.search_records(uuid, text, uuid, integer, integer) from public, anon;
grant execute on function public.search_records(uuid, text, uuid, integer, integer) to authenticated, service_role;

-- Null for a record the caller can't open, one that was removed, and one there isn't. `pages`: every page with the
-- words, a repeated one too (somebody looking inside a record wants all of it). `text` and `unshown`: the page asked
-- for, and what the file holds beside it, with the places the words are; null where they aren't. `revision`: the reading
-- of that page they're the places in.
create or replace function public.find_in_record(record uuid, words text, on_page integer default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  matter uuid;
  how text := 'typed';
  query record;
  starts text := private.record_query(words, 'starts')::text;
  pages integer[];
  on_the_page integer[];
begin
  select f.matter_id into matter from public.evidence_files f
  join public.matters t on t.id = f.matter_id and t.deleted_at is null
  where f.id = record and f.removed_at is null;
  if matter is null or not private.can_read_matter(matter) then
    return null;
  end if;
  loop
    select * into query from private.record_queries(words, how);
    select coalesce(array_agg(p.page_no order by p.page_no), '{}'), coalesce(array_agg(p.page_no) filter (where s.shown), '{}') into pages, on_the_page
    from public.evidence_pages p
    cross join lateral (
      select case when query.barred is null and p.search @@ query.placed then true
        when p.search @@ query.doubt then p.search @@ query.near and private.text_says(p.text, words, how) else p.search @@ query.placed end as shown offset 0) s
    where p.file_id = record and (s.shown
      or p.unshown_search is not null
        and case when p.search @@ query.doubt or p.unshown_search @@ query.doubt then p.unshown_search @@ query.near and private.text_says(p.unshown, words, how, p.text)
        else p.unshown_search @@ query.placed and (p.search @@ query.barred) is not true end);
    exit when how = 'starts' or starts is not distinct from query.placed::text or cardinality(pages) > 0;
    how := 'starts';
  end loop;
  return jsonb_build_object('pages', to_jsonb(pages)) || coalesce((
    select jsonb_build_object('revision', p.text_revision,
      'text', case when p.page_no = any (on_the_page) then private.with_places(p.text, words, how) end,
      'unshown', case when p.page_no = any (pages) and p.unshown is not null then private.with_places(p.unshown, words, how) end)
    from public.evidence_pages p where p.file_id = record and p.page_no = on_page), '{}');
end;
$$;
revoke all on function public.find_in_record(uuid, text, integer) from public, anon;
grant execute on function public.find_in_record(uuid, text, integer) to authenticated, service_role;
