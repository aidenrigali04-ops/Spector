# The case index

The case index is CourtListener's quarterly bulk data in our own database: which case sits at a citation, with its name, filing date and court. The cite check reads it first, so a citation it holds costs no request to CourtListener's live API (125 requests a day on the free allowance).

## What it changes

- A citation the index holds is settled from the index: existence, name, year and court. No citation lookup and no docket request go to CourtListener for it.
- A citation the index does not hold still goes to the live API, with one exception. The index is a snapshot, so a miss alone is never shown as "not found". The exception: the Caselaw Access Project read the volume and no case starts on the cited page. Then a page inside one case is looked up in the index by that case's first page, and a page no case covers is "not found" when the index holds the volume on both sides of it (a case on a lower page, and one on a higher page filed over a year before the snapshot).
- Opinion text (quote checks) and treatment searches still use the Caselaw Access Project and the live API. The opinions file is 55 GB packed and is not loaded.
- With no snapshot loaded, or the database down, every citation goes to the live API as before.

## Loading it

The files are public domain and are rebuilt on the last day of March, June, September and December. The three the index needs are about 8 GB packed.

```sh
# 1. Download (resumes a partial file). Needs curl.
pnpm --filter @spector/db case-index download --dir ~/spector-bulk --date 2026-09-30

# 2. Load. Needs bzip2 and SPECTOR_DATABASE_URL (a direct or session connection, not the transaction pooler).
CASE_INDEX_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-index load --dir ~/spector-bulk --date 2026-09-30

# 3. Check.
pnpm --filter @spector/db case-index status
```

The load empties the index, reads the three files, and writes the snapshot row last. While it runs the checks ask the live API. A load that fails leaves the index empty and unread; run it again.

The migration (`20261227000100_case_index.sql`) must be on the database first. It reaches the hosted database only once it is on `main`.

## Loading the hosted database (no database password)

The hosted database's password cannot be retrieved, so `load` (which needs `SPECTOR_DATABASE_URL` and COPY) does not reach it. The way in is the Supabase CLI, signed in and linked to the project: `supabase db query --linked -f file.sql`, one statement of up to about 3 MB at a time. `prepare` and `push` load the index that way.

```sh
# 1. Download, as above.
pnpm --filter @spector/db case-index download --dir ~/spector-bulk --date 2026-09-30

# 2. Prepare: the bulk files become ~/spector-bulk/prepared-2026-09-30/cases.tsv and citations.tsv. No database.
#    Needs bzip2 (or lbzip2/pbzip2) and sort, and about 3 GB of room in the folder.
pnpm --filter @spector/db case-index prepare --dir ~/spector-bulk --date 2026-09-30

# 3. Push. Needs the Supabase CLI linked to the project. Takes many hours; leave it running.
CASE_INDEX_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-index push --dir ~/spector-bulk --date 2026-09-30

# 4. Check: /api/health answers disk "ok", and a cite check of a well-known case makes no CourtListener request.
```

What `push` does:

- Deletes the snapshot row and empties the two tables, so the checks ask the live API until it ends.
- Sends the cases, then the citations, as insert statements of at most 2.4 MB, one at a time, and waits 25 seconds after each (`--pause-seconds`).
- Before every statement it reads the database's size plus its write-ahead log and whether the database is read-only. It stops, with a non-zero exit, if the database is read-only, if the size cannot be read twice in a row, or if the size is over 6 GB (`--limit-gb`; below the 6.4 GB at which /api/health reports the disk as high).
- Keeps its place in `prepared-<date>/push-state.json`. Run the same command again and it goes on from the next batch. Delete that file only to start again from an empty index.
- Last, it counts the cases, then the citations (two statements), and writes the snapshot row with those counts.

If it stops on the size limit, wait: the write-ahead log shrinks as it is archived. Run the command again once the size has fallen. If the database is read-only, the disk is full or nearly so; free space or raise the disk in the Supabase dashboard before anything else.

### What the first hosted load taught (2026-12-27)

- **One stream, with pauses.** Three streams at once grew the write-ahead log to 3.4 GB on the 8 GB disk, faster than it was archived. One stream with a 25 second pause after each 2.4 MB batch held it steady.
- **A full disk turns production read-only.** An earlier attempt did that. The database alone (about 3.6 GB) fits; the database plus a large log does not.
- **Watch size and read-only together.** `pg_database_size(current_database()) + (select sum(size) from pg_ls_waldir())` and `current_setting('default_transaction_read_only')`. `push` reads both before every statement.
- **One count a statement.** The database restarted after both tables were counted in one statement. `push` counts them one after the other.
- **One session loads at a time.** `push` refuses a second run from the same folder, but it cannot see a load started from another folder or another computer. Do not start one while another is running.

## Each quarter

On a database you hold the password for: run `download`, `load` and `status` with the new date. The old files can be deleted afterwards.

On the hosted database: run `download`, `prepare` and `push` with the new date. `push` empties the index before it sends the new rows, because the old index and the new one do not fit in 8 GB together. Until it ends, every citation goes to the live API (125 requests a day), so pick a quiet day.

## Measured (2026-09-30 snapshot, loaded into a local Postgres 15 on 2026-12-27)

- 10,174,551 cases and 18,128,049 citations. Four cases have no court; none lacks a filing date.
- About 3.7 GB in the database (cases 1.1 GB, citations 2.5 GB).
- A look-up of 15 citations takes about 26 ms, and of 150 about 66 ms, in one statement.
- Unpacking is most of the load's time: bzip2 uses one core, and the clusters file alone took 22 minutes to read. Install lbzip2 or pbzip2 and the loader uses it.
- The hosted database holds the same snapshot in about 3.6 GB of its 8 GB disk. It was loaded with one-off scripts that `prepare` and `push` replace; `push` itself has run only in tests, against a stand-in for the CLI.

## Known limits

- Some cases have two records at one citation in CourtListener's data (for example 419 F.3d 1058). The index reports both, and the check is uncertain unless the Caselaw Access Project settles it, as with the live API. Since 2027-01-02, records with the same name, filing date and court that each list the citation are one decision and are found (600 U.S. 181 is held twice: the slip opinion and the preliminary print); the lower-numbered record is read.
- Reporters are matched by their letters and digits only, so "F. 3d" finds "F.3d". A variant spelling ("F.3rd") is not found in the index and goes to the live API.
- A case newer than the snapshot, or one CourtListener has no citation for, is not in the index and goes to the live API.

## Opinion text (its own database)

The opinions file is 55 GB packed, about 12 million opinions and 118 GB as plain text. It does not fit the firm database, so it lives in a second database, named by `SPECTOR_CASE_TEXT_DATABASE_URL`. Research searches and reads it before CourtListener's live API, and since 2027-01-02 so do the cite check's quote and support checks (after the Caselaw Access Project, which has the page numbers). It holds public case law only.

That database needs the case index too, because a search joins it for names and citations. Since 2026-12-31 the cite check reads the case index there as well whenever `SPECTOR_CASE_TEXT_DATABASE_URL` is set, so the firm database's copy is no longer read (it is deleted only with the owner's yes).

```
# 1. Tables. Refuses the firm database.
pnpm --filter @spector/db case-text schema

# 2. The case index, into the same database (download first if the files are not on disk; see above).
SPECTOR_DATABASE_URL="$SPECTOR_CASE_TEXT_DATABASE_URL" CASE_INDEX_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-index load --dir <folder>

# 3. The text. Reads the file from CourtListener in slices and never keeps it; needs curl, bzip2 and bzip2recover.
CASE_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-text load --dir <work folder> --workers 2

# 4. The citation map (which opinion cites which; 78 million rows), read straight from CourtListener, and how
#    often each case is cited. Run it after the text: the counts are written onto the opinions. It drops the
#    words index and the snapshot row first, so the store answers nothing until step 5 has run again.
CASE_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-text cites

# 4b. Counts the map leaves out. CourtListener links a citation only when one case sits at it, so a Supreme Court
#     case whose United States Reports page a second record shares is barely counted (Saucier v. Katz: 14). This
#     counts those citations in the text of the opinions cited 50 times or more and raises the case's count. It
#     only raises, takes about seven minutes, and can be run again; run it after every `cites`.
CASE_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-text shared-cites

# 5. The words index and the snapshot row. Until this ends the store answers nothing.
CASE_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db case-text finish

pnpm --filter @spector/db case-text status
```

- `load` records each finished slice in the database (`case_index_text_slices`) and goes on from there when run again, from any machine or folder. `--restart` empties the text and starts over; a new `--date` needs it. It stops when the database passes `--limit-gb` (140 by default). Two loads cannot run at once (an advisory lock).
- A slice fails, and is read again on the next run, if unpacking fails or more than two of its rows cannot be read. An opinion with no text in any column is kept with an empty body, so the citation map can still name it.
- `finish` counts the citation map as loaded only when every slice of the snapshot is recorded. After a part load the store can search and read, but the treatment check keeps using CourtListener: a part copy would miss citing opinions.
- Slices overlap by 8 MB so a row cut at a slice's end is whole in the next; an opinion is kept once. A single row over 8 MB packed would be lost (none seen).
- Unpacking is the slow part: about 7 MB of packed file a second on one core. More `--workers` use more cores and about 500 MB of memory each.
- The full load (2026-12-30): 10,903,928 opinions and 78,404,647 citation pairs, 80 GB; the words index is 7.3 GB and took 6.6 hours to build. "finish" also builds two small words indexes over the much-cited opinions (500 citations or more: 81 MB, 4 minutes; 50 or more: 749 MB, 37 minutes), which the search asks first; the loader drops them with the words index. A laptop that sleeps drops the connection: run the load from a machine that stays awake.
- The loader has run end to end on one slice only (2026-12-28, a throwaway local Postgres 15): 16,603 opinions and 151 MB of text became an 85 MB table and a 26 MB words index, and a three-word search read 652 matches through the index in 5 ms. By that ratio the whole file is about 66 GB of table and 20 GB of index. Its first full run is the first load.
- `--max-slices n` reads only the file's first n slices, for a trial.
- `cites` has run once on the whole real file (2026-12-28, a throwaway local Postgres 15, beside one slice of text): 78,404,647 rows read in 6 minutes and written in 10 more; the map is 5.7 GB with its key. Of that slice's 16,603 opinions, 11,700 are cited at least once. After it, `finish` on a part load left the snapshot's citation count at zero, as it should.
- The treatment check reads a case's later opinions from the map and their text from the store, then asks CourtListener once for opinions filed after the snapshot date (a quarterly file cannot show last month's overruling). That one search failing fails the read, as before.
- Each opinion carries `signals`, set by the loader from its text: whether it holds a word of negative treatment or an appeal's word. If the word lists in `case-text-lib.ts` change, the text must be loaded again for the change to reach rows already loaded.

## The United States Code

The Code sits beside the opinions in the case-law database, a section to a row (`law_sections`), from the Office of the Law Revision Counsel's release points. It is small (about 126 MB) and is replaced whole, in one transaction, so readers see the old release until the new one is complete.

```
pnpm --filter @spector/db us-code status
pnpm --filter @spector/db us-code schema      # once per database
LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db us-code load --release 119-162not155 --through 2026-12-17
```

`--release` is the release point's name and `--through` the date of its last public law; both are on the download page at uscode.house.gov. The load downloads about 110 MB and takes about ten minutes. It refuses the firm database, and it changes nothing when fewer than 40,000 sections were read.

A new release point appears whenever Congress passes laws the Counsel has classified. Until the loader is rerun, every result says which date the Code is current through.

## The federal court rules

The civil, evidence and appellate rules are in the appendix to title 28 of the Code, the criminal rules in title 18's, the bankruptcy rules in title 11's. `pnpm --filter @spector/db us-code load` reads them from the same download, after the Code, in the same transaction: there is no separate command, and a set that comes out under 40 rules stops the load. Each set is its own `corpus` (`frcp`, `fre`, `frap`, `frcrp`, `frbp`) with `title = 'rules'` and the rule number as `section`, and has its own row in `law_text_releases`, so `us-code status` lists it.

- Only the rule's text is kept. The advisory committee's notes are left out.
- A set's supplemental rules restart at Rule 1 (the Social Security rules after the civil rules); only the first rule of a number is kept, and lettered rules (admiralty Rule A) are left out.
- The rules are as current as the Code's release. A rule amended on December 1 shows once the Law Revision Counsel's release includes it.
- The citation extractor reads no court-rule citation. `ruleCitationsFound` in `packages/sources/src/law-text.ts` does, and `findCitations` adds what it finds.

## A state's codes

One state at a time, each from its legislature's own bulk file, each its own `corpus` with the code's key as `title` (`ca` / `ccp`). `pnpm --filter @spector/db state-codes status` lists what is loaded.

**California** (`LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db state-codes load ca`, about five minutes): downloads `pubinfo_YYYY.zip` from downloads.leginfo.legislature.ca.gov (about 130 MB, rebuilt each Sunday) and replaces California in one transaction. Under 140,000 sections or other than 29 codes changes nothing.

- The text is in the public domain (Gov. Code § 10248.5). Only the file is read: leginfo's pages bar automated readers and are never crawled.
- "Current through" is the day the file was built. The year in the file's name is the session's, so pass `--year` in a session's second year if the default finds no file.
- A section has no heading of its own; the heading it sits under is kept as `chapter`. A section printed twice (an amendment not yet operative) keeps both texts, the earlier first, and the cite check says so.
- The Constitution and uncodified acts are in the file and are not loaded.

**Texas** (`LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db state-codes load tx`, about ten minutes): reads the Legislature's list of codes (statutes.capitol.texas.gov), downloads each of 27 codes' HTML zip from tcss.legis.texas.gov (one request a code, 27 in all) and replaces Texas in one transaction. A code that is missing or empty, or under 100,000 sections in all, changes nothing.

- The state says the online text is "not intended to replace official versions": the cite check's wording says which text was read. Keep that wording.
- One file is a chapter; only a chapter's own file is read (`pe.19.htm`), not the earlier copies some zips carry (`pe.22_old.htm`, `cr.17 - Copy.htm`).
- The date shown is the newest file's date, not a "current through" the state gives.
- A centred note before a section goes first in `credit`, before " || ", and sets `status`: `unconstitutional`, `repealed`, `amended` (the new text is not yet printed), `not_yet` (its text takes effect on a later day than the load's), or `noted` for any other note. A note inside a section ("Text of subsection effective until…") stays in its words in square brackets and makes the section `noted`. The cite check quotes the note in its caution.
- A section printed more than once keeps each text in the file's order: two texts of an amendment, or separate sections given one number (Penal Code § 32.56 is four). The cite check reads the one that holds the quotation or the level cited.
- The statuses are worked out on the day of the load: a repeal or a text with a later day turns over only at the next load.

**New York** (`LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db state-codes load ny`, about three minutes of requests and then the insert, which took about twelve minutes from a laptop): asks the State Senate's Open Legislation service (legislation.nysenate.gov/api/3/laws) for its list of laws and then for each consolidated law and court act whole, one request a second (about 103 in all), and replaces New York in one transaction. Fewer than 95 laws or 35,000 sections, or a law that comes back without its text, changes nothing.

- The key is `NY_OPENLEG_API_KEY` (a free account at legislation.nysenate.gov, in the owner's name). It goes in the request's address, so the loader never prints an address. `--dir <folder>` reads `laws.json` and `<LAWID>.json` files already saved and asks the service for nothing.
- The service's terms allow any use, commercial included, and say it "isn't an official source itself": the cite check and chat say "as the State Senate publishes it online (not an official source)". Keep that wording.
- "Current through" is the newest law's own date in the service (`lawVersion.activeDate`).
- `title` is the service's three-letter id in lower case (`pen`, `cvp` for the C.P.L.R., `gbs`); a C.P.L.R. rule is a section like any other (`3212`). `chapter` is the article (or title or part) the section sits in.
- The text comes in printed lines of a set width. A line that opens with a space begins a paragraph and the rest run on, so `body` has a paragraph to a line. The section's number and heading are taken off its first line.
- An asterisk marks text with a note ("* NB Effective until July 18, 2027"). On a section's opening the note is on the whole section: it goes first in `credit`, before " || ", and sets `status`: `not_yet` (effective on a later day than the load's), `expired` (its last day has passed), `repealed` (its repeal's day has passed), else `noted`. On a subdivision the note stays in the words in square brackets and the section is `noted`.
- A section printed twice (the text in force and the text to come) becomes two, and two sections given one number ("There are 2 § 260.31's") share it: the text in force is `n = 0`.
- The statuses are worked out on the day of the load and turn over only at the next load.

**Florida** (`LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db state-codes load fl`, about twelve minutes of requests and then the insert): reads the Florida Statutes from the Legislature's own pages (leg.state.fl.us/statutes): the table of contents, each of 49 titles' list of chapters, then each of about 640 chapters whole, one request a second (about 690 in all), and replaces Florida in one transaction. Under 45 titles, 600 chapters or 23,000 sections, a page cut short, pages that do not agree on the edition, or a section printed in two chapters changes nothing. A page is tried three times.

- The state publishes no bulk file, claims copyright in the pages and bars named crawlers in `robots.txt`. The owner reported the Legislature's permission on 2027-01-02: do not reload more often than the statutes change (once a year, after the session's laws are folded in, and after a special session).
- `--dir <folder> --through YYYY-MM-DD` reads pages saved earlier (`toc.html`, `titles/<number>.html`, `chapters/<0768>.html`) and asks the site for nothing; the day is the day they were read.
- The release is the edition the pages show ("2026 Florida Statutes"); the day shown is the day the pages were read, not a "current through" the state gives. The cite check and chat say "as the Legislature publishes them online".
- There is one `title`, `fs`; a section is its whole number (`768.28`), and `chapter` is the chapter and the part it sits in.
- Each level opens a line of its own in the form of its depth ("(1)", "(a)", "1.", "a.", "(I)"), so a cited level is matched only as the line that opens with its depth's form, inside its parent: "3." under (2)(a) is not subsection (3), and a label inside a line is a cross-reference. Levels printed as one label ("(a)1.", "1.a.") take a line each. A break inside a table's cell is a space, so a row stays one line.
- A small raised number marks text with a note at the section's foot. The marks are left out of the words; the numbered notes go first in `credit`, before " || ", and set `status` to `noted`, or to `repealed` or `expired` when the note is on the section's number and says it was repealed or expired on a day now past. The history and a note without a number ("Former s. 54.28.") follow.
- The statuses are worked out on the day of the load and turn over only at the next load.

## The federal courts' dockets

The list of federal cases (`court_dockets`, migration `20270102000100`) comes from CourtListener's quarterly bulk files (Free Law Project, public domain). It holds one row a docket: court, number, name, judge, dates, nature of suit, PACER's case number. It does not hold a case's filings, parties or lawyers: the bulk files leave them out.

```sh
D=<an empty folder>; B=https://com-courtlistener-storage.s3-us-west-2.amazonaws.com/bulk-data
for f in courts-DATE.csv.bz2 dockets-DATE.csv.bz2; do curl -sS -L -C - -o $D/$f $B/$f; done   # 5.2 GB
pnpm --filter @spector/db dockets schema          # once
DOCKETS_LOAD_CONFIRMED=yes pnpm --filter @spector/db dockets load --dir $D --date DATE
pnpm --filter @spector/db dockets status
```

- Only the two files are read; CourtListener's API is not called.
- Federal courts only (the courts file's jurisdictions beginning `F`); state dockets in the file are dropped.
- The list stops answering when a load starts and answers again when the rows and both indexes are in. A load that fails leaves it silent: run it again.
- Bankruptcy cases are most of the list. CourtListener keeps many of them out of web search engines; here they are read only by a signed-in person's search.
- `PostgresCourtDockets.search` finds by docket number ("23-cv-1698", with or without the office and the judge's initials) or by the words of the name, narrowed by court and filing year. Each result links to the free copy of the filings on CourtListener and, for a district or bankruptcy case, to the court's own docket report (PACER login and fees).

## The Code of Federal Regulations

The regulations sit in the same table as the Code (`corpus = 'cfr'`), from the eCFR's bulk XML at GovInfo, one file a title. The tables are the Code's, so `us-code schema` comes first.

```
pnpm --filter @spector/db ecfr status
LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db ecfr load
```

The load downloads about 1 GB and takes about ten minutes. It replaces the regulations in one transaction and changes nothing when fewer than 150,000 sections were read. `--titles 29,40` replaces only those titles and leaves the rest. A title that downloads empty, or is missing (other than the reserved title 35), stops the load with nothing changed. The date shown to readers is the latest date any title says it was amended through; GovInfo updates titles as rules take effect, so rerun the load to stay current.
