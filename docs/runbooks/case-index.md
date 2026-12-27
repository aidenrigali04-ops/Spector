# The case index

The case index is CourtListener's quarterly bulk data in our own database: which case sits at a citation, with its name, filing date and court. The cite check reads it first, so a citation it holds costs no request to CourtListener's live API (125 requests a day on the free allowance).

## What it changes

- A citation the index holds is settled from the index: existence, name, year and court. No citation lookup and no docket request go to CourtListener for it.
- A citation the index does not hold still goes to the live API. The index is a snapshot, so a miss is never shown as "not found".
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

## Size

See the pull request for the measured row counts, database size and load time of the 2026-09-30 snapshot.
