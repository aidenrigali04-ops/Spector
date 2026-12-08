# Case status, part 1: treatment (design)

Owner approval: chat, 2026-12-07 ("proceed"). Binding rows of PLAN.md: Coverage (Deep checks carry treatment, federal first), Green wording ("no negative treatment found (as of DATE)", never "good law"), §4 Treatment row, §3.7 "Overruled / negative treatment: recall, reported separately".

## What the user sees
Every citation in a check carries a treatment status, as plain lines (no dashes, no icons; the trust marks stay):
- "Overruled by Lawrence v. Texas, 539 U.S. 558 (2003)", with the passage when one was found and a link.
- "Caution: questioned in 3 later opinions", with the passages.
- "No negative treatment found in CourtListener as of 2026-12-07."
- Honest limits under it: CourtListener's coverage has gaps and unpublished state decisions are thin; the Library of Congress table runs only through June 2022; how many later opinions were read out of how many were found.

Chat answers "Is Bowers v. Hardwick still good law?" (or overruled, reversed) from the same lookup, in the owner's answer order, with the sources.

## How it works
1. **Table.** A Supreme Court case is looked up in the LoC overruled table (`packages/sources/src/overruled.ts`). A hit is the status; the CourtListener read below then only looks for the overruling passage (no model call).
2. **Citing opinions and subsequent history** (`packages/sources`, same cache, HTTP and 429 memory as the other CourtListener calls). Two searches of later opinions that cite the case with negative words, most recent first and most cited first; for a court below the Supreme Court, one more for reversed or vacated, oldest first (the appeal). At most **6 citing opinions** are read per case (history first, then recent and most cited alternately); the number found and read is stated in the result. Each one's text is read once and cached 30 days; a text that can't be fetched falls back to the search excerpt, and the result says so. A rate limit stops the case and the run's existing wait-and-retry takes over (what was read stays cached).
3. **Code flags passages.** In each text, every mention of the case (its citations or its short name) is taken with about 300 characters on each side and scanned for signals: overruled, abrogated, reversed, vacated, disapproved, superseded, no longer good law, repudiated, called into doubt or question, questioned, criticized, limited to its facts, declined to follow, undermined. Only flagged passages go on. At most **8 per case**.
4. **The model reads only the flagged passages**: one call each, never one per citing opinion. A new fixed role (`treatmentPassage`, the existing Sonnet id, effort medium, structured output, server-side refusal fallbacks) labels each passage negative, caution or neutral, names the signal, says whether this opinion itself did it, and quotes the words it relied on. **Code checks the quote** against the fetched text; a quote not found is dropped and the passage counts as unconfirmed. A refusal or failure is unconfirmed too. Labels are cached 30 days by prompt version, case and passage.
5. **Status.** Negative beats caution beats unconfirmed beats none found. Negative and caution are `warn` (amber), unconfirmed is `uncertain` (amber), none found is `pass`. State cases, unknown courts and cases outside the citation index stay out of coverage, as today.

The structured status (`TreatmentStatus` in `@spector/core`) rides on the treatment `CheckResult`, the `check_completed` RunEvent and so the stored run; the UI reads it instead of parsing the reason's wording. Data-source names (CourtListener, Library of Congress) appear; provider and model names never do.

## Chat
Code spots a treatment question (a case name or citation plus "good law", "overruled", "overturned", "reversed", "abrogated", "vacated") before the router, resolves the case (citation through the finder and lookup, else a CourtListener name search) and answers from the status in code: bottom line, the passages as case sources (which the answer's own checks then verify), the limits as what is missing, and a next step. No composer call.

## Evals
`packages/evals/datasets/treatment.jsonl`, built by `build-datasets.ts`: `official_table` positives (LoC entries with CAP existence), `source_record` negatives (real Supreme Court cases the table doesn't list), and `constructed` passages (signals about the case, and the same words about another case) that test the code's flagging. `pnpm evals` runs them on recorded and derived fixtures and writes `reports/treatment/`. Treatment recall is reported on its own. The table path and the flagging are deterministic gates; the classifier's recall and precision read "awaiting live run".

## Add to client context (owner addition, 2026-12-07)
Selecting text in a treatment passage, a check's results or a chat answer shows a small "Add to client context" popover. It saves the exact text to the open matter's fact sheet (`matter_facts`, which chat already reads behind the wall) with its source (case link, check run or chat answer), who added it and when, and leaves an audit line. A new migration adds the source columns. One reusable `SelectionPopover` in the shell's look; keyboard: Alt+Shift+A on a selection, a focusable button, Escape to close. With no matter open there is no popover (decision recorded in OPEN-ITEMS); a client-level record is parked because chat reads only matter facts.

## Not in this part
Bulk CourtListener data, NY and CA depth, live runs, statutes and rules.
