# CAP fixtures

Recorded from https://static.case.law on 2026-12-04 with `scripts/record-fixture.ts`.

- `us-347-CasesMetadata.json`: the real 347 U.S. volume metadata (200 cases, about 1.2 MB) trimmed to five
  entries around Brown v. Board of Education (ids 11301312, 11301350, 11301409, 11301453, 11301498).
  Each entry also lost its `cites_to` list; every other field is as served.
- `us-347-0483-01.html`: Brown v. Board of Education, 347 U.S. 483, unmodified.

Re-record:

    node scripts/record-fixture.ts https://static.case.law/us/347/CasesMetadata.json cap/us-347-CasesMetadata.json --trim-cap-metadata=11301312,11301350,11301409,11301453,11301498
    node scripts/record-fixture.ts https://static.case.law/us/347/html/0483-01.html cap/us-347-0483-01.html
