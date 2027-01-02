-- The text of the law itself: statutes, regulations and court rules, a section to a row, copied from each
-- publisher's official bulk files (public domain). First in: the United States Code, from the Office of the Law
-- Revision Counsel's release points. Research and the cite check read a section here, so "42 U.S.C. § 1983" is
-- answered from the words the Code prints and not from a model's memory of them.
--
-- Public law only: no firm data, no user text. Read and written by the server alone; row level security is on
-- with no policy, and signed-in and anonymous roles hold no grant.
--
-- A body of law answers only while `law_text_releases` has its row: the loader writes it last, in the same
-- transaction as the sections, so a half-loaded body is never read. The tables sit in the case-law database
-- (`pnpm --filter @spector/db us-code schema`); in the firm database they stay empty.

create table public.law_sections (
  -- Which body of law: 'usc' (United States Code). Later: 'cfr', and the federal court rules.
  corpus text not null check (corpus ~ '^[a-z]{2,12}$'),
  -- The title as its publisher numbers it: '42'; '28a' for an appendix.
  title text not null check (title <> ''),
  -- '1983', '2000e-2', '1396a'.
  section text not null check (section <> ''),
  -- 0 for the only text of a section; 1, 2… when the publisher prints more than one (a version not yet in effect).
  n smallint not null default 0 check (n >= 0),
  heading text not null default '',
  -- The law's words as plain text, one provision to a line. '' for a section repealed, omitted or moved: the row
  -- is kept so a citation to it is answered "repealed", not "no such section".
  body text not null,
  -- The acts the section comes from, as the publisher credits them.
  credit text not null default '',
  -- The publisher's status word: '', 'repealed', 'omitted', 'transferred', 'reserved'…
  status text not null default '',
  -- The chapter the section sits in, and the title's name, for showing where it is.
  chapter text not null default '',
  title_name text not null default '',
  primary key (corpus, title, section, n)
);

-- The words of each section, heading first. Only the first 500,000 characters are indexed: Postgres refuses a
-- word list over 1 MB, and a longer section is still read whole. Searches must use this same expression.
create index law_sections_words_idx on public.law_sections
  using gin (to_tsvector('english', left(heading || ' ' || body, 500000)));

create table public.law_text_releases (
  corpus text primary key check (corpus ~ '^[a-z]{2,12}$'),
  -- The publisher's name for what is loaded: for the Code, a release point ('119-162not155').
  release text not null check (release <> ''),
  -- The date the law is current through: the date of the last public law in the release.
  through date not null,
  sections integer not null check (sections >= 0),
  loaded_at timestamptz not null default now()
);

alter table public.law_sections enable row level security;
alter table public.law_text_releases enable row level security;

revoke all on table public.law_sections, public.law_text_releases from anon, authenticated;
