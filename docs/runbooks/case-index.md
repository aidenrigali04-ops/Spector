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

## Each quarter

Run the three commands with the new date. The old files can be deleted afterwards.

## Measured (2026-09-30 snapshot, loaded into a local Postgres 15 on 2026-12-27)

- 10,174,551 cases and 18,128,049 citations. Four cases have no court; none lacks a filing date.
- About 3.7 GB in the database (cases 1.1 GB, citations 2.5 GB).
- A look-up of 15 citations takes about 26 ms, and of 150 about 66 ms, in one statement.
- Unpacking is most of the load's time: bzip2 uses one core, and the clusters file alone took 22 minutes to read. Install lbzip2 or pbzip2 and the loader uses it.
- Not measured: the load into the hosted database, which is a smaller machine than the one tested on.

## Known limits

- Some cases have two records at one citation in CourtListener's data (for example 419 F.3d 1058). The index reports both, and the check is uncertain unless the Caselaw Access Project settles it, as with the live API.
- Reporters are matched by their letters and digits only, so "F. 3d" finds "F.3d". A variant spelling ("F.3rd") is not found in the index and goes to the live API.
- A case newer than the snapshot, or one CourtListener has no citation for, is not in the index and goes to the live API.
