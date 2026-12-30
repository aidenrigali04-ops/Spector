# Phase 5: Review tables, filled in by hand

**Goal:** Review Tables becomes a working product: ask the same questions across a matter's documents, answer each cell with a link to its source passage, review the answers, and export the table. AI filling came after it (Slice 5) and only adds suggestions to the same cells.

**Source:** PLAN.md Phase 5, and the Spector master reference (Dec 2026), edition 3, F09 step 1. Each slice carries what it needs.

**Today:** `/review-tables` is a preview screen with sample data.

## Global constraints

- An answer is always a person's: typed by them, or a suggestion they accepted. A suggestion is never counted, exported or reviewed as an answer.
- Access is checked against every underlying document, on screen, in search and on export. A walled document's row doesn't exist for someone outside the wall.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`.
- One PR per slice, from `origin/main`. Run the full gates once per slice.

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. Tables and cells** | Create a table on a matter, add question columns and document rows, fill cells, reload |
| 2. Sources and review | Link a cell to a page and passage, mark it reviewed or needing review, and record a reason for excluding a row |
| 3. Versions and export | Changing a question makes a new column version; export to CSV and Excel, with access checked |
| 4. Acceptance | Walls, keyboard, axe, and the done-when lists as Playwright tests |
| 5. Fill with Spector | Ask Spector a question of the documents, and accept, change or dismiss what it suggests beside its passage |

## Slice 1: Tables and cells

- `review_tables`: matter, name, creator.
- `review_columns`: question text, answer type (text, yes/no, date, number, choice), version.
- `review_rows`: one per document revision.
- `review_cells`: answer, author, time.
- Replace the preview screen with the real grid.

**Done when:** four cells are filled by hand and survive a reload.

## Slice 2: Sources and review

- A cell links to a page and passage, reusing the Records viewer's page and offset convention. Opening the link shows the passage.
- Reviewer decisions are append-only: reviewed, needs review, excluded (with a reason).
- A cell whose source changes shows as stale.

**Done when:** a linked cell opens its passage, and a changed source marks it stale.

### Slice 2: built (2026-12-22)

| Task | Where | Test |
|---|---|---|
| 1. A cell links to a page and passage of its row's record; the database copies the passage when it is linked | `supabase/migrations/20261224004980_review_sources.sql` | `packages/db/test/review-sources.test.ts` |
| 2. Review decisions are append-only: reviewed, needs review, excluded with a reason, brought back; the latest stands | the same migration (`review_decisions`) | `review-sources.test.ts` |
| 3. The grid: "Link a source…" picks the passage on the page's text, the link opens it in the Records viewer, a row shows why it was excluded and by whom | `components/review-tables/review-table-grid.tsx`, `review-tables/actions.ts`, `server/review-tables/queries.ts` | `server/review-tables/review-tables.test.ts`, `e2e/local-review-sources.spec.ts` |
| 4. A source whose record was removed, or whose page is gone or reads differently, shows "Source changed" | `queries.ts` | `review-sources.test.ts`, `e2e/local-review-sources.spec.ts` |

**Calls made:**
- A reviewed cell whose source has changed reads "Review again", never a green "Reviewed" beside "Source changed": the review was of the earlier passage.
- The link names the page's current reading while the passage still reads as linked, so the viewer marks it on a corrected page too. A changed source's link marks nothing, and the viewer says the text changed.
- An answer changed after its latest decision reads "Changed since review".
- Anyone who can read the matter may link or unlink a source on a cell someone else answered; who answered and when changes only when the answer does.
- A source linked, changed or unlinked after the latest decision reads "Changed since review", as a changed answer does.
- A decision names the answer and source the reviewer's screen showed. If either changed since the screen loaded, the decision is refused and the reviewer is asked to reload.
- A passage is linked only when the words selected are the words at those offsets in the stored page text. Where the browser and the database count characters differently, the link is refused, never copied wrong.
- A document excluded from review takes no answer, source or cell decision until it is brought back; the database refuses them. A removed record's pages take no new link. A cell with no answer takes no decision.

## Slice 3: Versions and export

- Editing a question keeps the old column version and its answers.
- Export to CSV (cells that start with formula characters are guarded) and Excel. The export carries the review state and the source references.

**Done when:** an export by Priya leaves out the walled document's rows.

### Slice 3: built (2026-12-22)

| Task | Where | Test |
|---|---|---|
| 1. Editing a question adds a new version that takes the column; the earlier version keeps its answers, sources and decisions, and is closed | `supabase/migrations/20261224005180_review_question_versions.sql` | `packages/db/test/review-versions.test.ts` |
| 2. The grid: "Edit question…", "Version 2" on the column, each document's earlier answer until it is answered again, and "Earlier versions…" with every kept answer | `components/review-tables/review-table-grid.tsx`, `review-tables/actions.ts`, `server/review-tables/queries.ts` | `server/review-tables/review-tables.test.ts`, `e2e/local-review-versions.spec.ts` |
| 3. Export as CSV and Excel: one row per document, and for each question its answer, review state and source | `lib/review-export.ts`, `app/api/review-tables/[id]/export/route.ts` | `lib/review-export.test.ts`, `review-tables.test.ts`, `local-review-versions.spec.ts` |

**Done when, as built:** a table sits on one matter, and a matter's wall covers all of it, so there is no table Priya reads in part. Her export of a table on the walled matter is "not found", the same answer as a table that was never made, and carries no document, question or answer. On a matter she can read, her export has its rows (the control).

**Calls made:**
- A new version starts with no answers. An answer to the earlier wording is not an answer to the new one, so it is shown under the empty cell as "Version 1 answer", and the editor opens on it when it still fits. It is saved only when the person presses Enter; leaving the cell saves nothing.
- A version that changes nothing is refused, and so is a second change to a version someone else already changed.
- An answer saved at the same moment a question is reworded either lands before the new version (and is kept under the earlier one) or is refused; a lock on the question puts the two in order.
- The answers kept under earlier versions are read when "Earlier versions…" is opened, not with every load of the table. Each says how it was reviewed, in the grid's words.
- Clearing an answer under an earlier version is refused with a message; it never reads as cleared.
- An excluded document stays in the export, saying it was excluded, why and by whom. A removed record says so too.
- The export says the review state in the grid's words (one function writes both), with who decided and when. A changed source is exported as changed, with the passage as it was linked.
- In CSV, text that a spreadsheet could read as a formula gets a leading apostrophe. In Excel, text is stored as text and can't run. Numbers and dates are real numbers and dates in Excel.

## Slice 4: Acceptance

Run the done-when lists as Playwright tests, with axe clean.

### Slice 4: built (2026-12-22)

`apps/web/e2e/local-review-acceptance.spec.ts` walks the three done-when lists as one piece of work on the walled Ridgeway matter, in local mode:

| Who | What the walk proves |
|---|---|
| Dana | Four cells are filled by hand, two with the keyboard alone, and survive a reload. A linked cell opens its passage, marked, in the Records viewer. |
| Sam, inside the wall | He reads Dana's answers, marks one as needing review, excludes a draft with a reason, and rewords a question. The new version takes the column and both earlier answers are kept. |
| Dana | After the record is read again, the reviewed cell reads "Source changed" and "Review again", never "Reviewed". The CSV says the same, keeps the excluded draft with its reason, and the Excel file holds both rows with the same review state and reason. |
| Priya, outside the wall | No table in the list, the same "doesn't exist" page as a made-up address, and an export that is byte for byte the answer for a table that was never made. On a matter with no wall, her own table exports with its rows (the control). |

The grid, the source picker, the question history, the record's page with its marked passage, and Priya's list and not-found page are scanned with axe, menus closed. The other dialogs are scanned in the slices' own tests. Screens from the walk are in [review-acceptance/](review-acceptance/).

**Not walked:** search. Review tables are not in search, so there is nothing there for Priya to find; when they are added, the wall check belongs in this walk.

## Slice 5: Fill with Spector

The M3 owner session's; the AI owner reviews. Switch `tables-fill`. In two parts.

1. **A question** (2026-12-29, migration `20261228001588_review_suggestions.sql`): below.
2. **A document, and every empty cell** (2026-12-29, no migration): below, after part 1.

### Part 1: built (2026-12-29)

- **Asking.** "Fill with Spector" in a question's menu reads the documents it has no answer for, five a press and two at a time, one request each (`POST /api/review-tables/[id]/fill`). The bar above the table says how far it is, with Stop. What's done is kept when it's stopped or a limit is reached, and the bar says how many weren't read, or how many are left, with a button that goes on. Each document counts as one of the person's daily questions; one with no text, or that Records hasn't read to its end, doesn't. An empty cell can be asked for on its own.
- **A suggestion** shows in the empty cell with its passage and page, and what to know of it: the passage says it in other words or says no where the answer doesn't, the page couldn't be read well, a person typed in the page's text, another place in the document may answer it differently, the page changed since. It's kept in `review_suggestions`, apart from the answers, so nothing that counts, reviews or exports answers sees it.
- **Accept** makes it the person's own answer, linked to its passage and not yet reviewed. The cell says "Started as Spector's suggestion", with what that was if they changed it. If somebody answered first, theirs stays. A passage that has left the page can't be accepted.
- **Dismiss** keeps it from being asked again by a press on the question; so does clearing an accepted answer. Undo brings it back, and the cell can be asked for on purpose.
- **Not found** names the pages that were read out of how many there are, and those that couldn't be read well. It never says the document doesn't say. It's asked again only when a page's text has changed.
- **Two people at once** don't pay twice: a press claims its questions first (`claim_review_questions`), and a claim that's never finished lapses after ten minutes. `supabase/tests/review-claim-race.sh` checks it on a real Postgres in CI.
- **A client's no:** nothing is read for a table on the matter of a client who declined AI use, and a question that names one stops, saying so, until it's changed. What a document on file mentions doesn't matter (rule 6 in [ai-slices.md](ai-slices.md)).
- **Only what was read is there.** Code finds each passage on its page and drops an answer whose passage isn't there (`packages/brain/src/features/tables/fill.ts`).

**Tests:** `packages/db/test/review-suggestions.test.ts`; `fill-route.test.ts` in `apps/web/src/server/review-tables`; `review-fill.test.ts` in `apps/web/src/lib`; `table-fill.test.tsx` in `apps/web/src/components/review-tables`; `fill.test.ts` in the brain's `features/tables`; fifteen constructed cases in `packages/evals/datasets/features/tables-fill.jsonl`; and the browser walk, `apps/web/e2e/local-review-fill.spec.ts`. None is a live run.

### Part 2: built (2026-12-29)

- **Asking.** "Fill with Spector" in a document's menu asks its open questions of that document, and "Fill empty cells" above the table asks every open question of every document. Both leave alone what the question's own menu does: a cell that's answered, that has a suggestion waiting, or where one was dismissed or its answer cleared. The button goes when there's nothing left to ask.
- **What a press reads.** A document's questions go together, up to ten in a call, so filling ten columns reads each document once. A press is five documents however it was asked for, and the bar says how many are left, with a button that names what the next press reads. A document with more than ten open questions comes round again after the others, on a later press.
- **Units.** A number's cell has no unit. A number in another unit than its question asks for is left out: 5% for "Interest owed in dollars", two months for "how many days". Where the question names no unit and the passage gives one other than dollars, or gives another than the one it names (business days for "how many days"), the suggestion says so before it's accepted: "The page gives this in months. A number answer doesn't keep the unit."
- **Two lengths side by side** are two numbers, so "ten (10) days and thirty (30) days for other defaults" gives 10 for the first. A smaller unit after it is still the rest of the same length, and "two years" out of "two years and six months" is left out. So is "six months" out of the same words. A length that's something's own is not the rest of the one before it: "two years and 30 days' notice" is a term of two and a notice period of 30.
- **One of two numbers** is left out, because a cell holds one: "30 or 60 days", "two to five years", "$500 to $1,000". "Ten days or thirty days" are two lengths, each with its own unit, and the first is kept.

**Tests:** in the same files as part 1's, with the menus and the button at the end of the browser walk. None is a live run.

### Later

Batch runs with a manifest, budgets and pause and resume (F09 steps 2 and 3), and investigations (W17). 