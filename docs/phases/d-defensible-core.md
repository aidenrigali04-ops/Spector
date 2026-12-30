# D: Defensible core Implementation Plan

**Goal:** Every statement Spector shows can be defended. An answer stays tied to the matter and the exact fact version it was written from, a doubtful page can't be marked Verified, every page of a review is accounted for, and any statement opens at its page and passage, even from a pasted link.

**Architecture:** Status is decided once, by a pure `decideSupport` function in `@spector/core` (`packages/core/src/review/`), and every surface uses it: chat cards, the Defense Report, copied citations and exports. Facts gain an append-only version history in new migrations. Record reviews get a frozen manifest with one outcome per page, kept separate from ranked search. Readers and writes run under the member's own permissions, as today.

**Tech stack:** as main: Next 16, React 19, Supabase (Postgres 17), Vitest, PGlite, Playwright with axe.

**Source:** the Spector master reference (Dec 2026): implementation guide workstream A, the foundation audit, and edition 3's F01 and F06. Each slice below carries what it needs, so you don't have to open the reference.

## Global constraints

- No AI work in this phase. Tests use fixtures and mocked reviewers, and never run live model calls.
- No integrations.
- Database changes are new files in `supabase/migrations/`, sorting after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`. Never edit an applied migration.
- Status order, applied in this order on every surface:
  1. **No access:** respond exactly as for an unknown item, with no counts, filenames or prior approvals.
  2. **Fails:** a specific check failed.
  3. **Needs review:** the source changed, is disputed or is doubtful.
  4. **Unverified:** no support, or the check is unavailable.
  5. **Verified:** only for this assertion and this revision.
- Never invent history. A legacy reference with no proven version can't borrow a newer value or approval.
- Synthetic data only.
- One pull request per slice, from `origin/main`. Run the full gates once, at the end of the slice.

## Review focus

1. **A corrected fact:** an answer saved on March 12, corrected to March 5, never shows Verified beside the new date.
2. **A doubtful scan:** a positive support check on low-confidence text gives Needs review in chat, the report and the export alike.
3. **Page 7 of 8:** full review accounts for it, while focused search labels its own limited scope.
4. **Walls:** a walled colleague gets nothing from a copied link, a search, a count or an export.
5. **Two editors at once:** one correction wins and the other gets a conflict, never a silent overwrite.

---

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. The right matter** | Start Chat from a client or a matter, reload and go back, and the right client and matter stay selected. Revoked access hides the old chat everywhere |
| 2. Stale approvals contained | Reopen an answer whose fact changed and see Needs review with the historical text, never a borrowed Verified |
| 3. Doubtful scans | A low-confidence page can't make a statement Verified, on any surface |
| 4. Fact history | Correct a fact and keep every earlier version, labelled verified, client-reported, attorney interpretation or unresolved |
| 5. Every page accounted for | Run "Review all records" and see each page as analyzed, excluded (with the reason), pending or failed. Resume after a stop |
| 6. Open the exact passage | Any finding opens its exact span on the right page. A repeated quote asks which occurrence |
| 7. Portable citations | Copy a citation into a spreadsheet or draft and it still opens the passage for permitted readers |
| 8. Acceptance | The regression scenarios run as release tests, plus a walkthrough as Dana, Sam and Priya |

---

## Slice 1: The right matter

**Bug (reproduced on main):** launching Chat from a client record carries the client's name into the composer but loses the structured client selection. A launch from a matter keeps the matter.

- Write the failing composer test first, for both launch routes.
- Change `startFrom`, the composer state, `ChatThread`, `startChat` and `CreateChatBody` together. Add a strict selection union: `client`, `matter` (with its `clientId`), or `unfiled`. Keep accepting the old empty and matter-only requests.
- Resolve the matter's client on the server and reject a pair that doesn't match. Add a nullable client scope to conversations, keep the legacy `matter_id`, and enforce same-workspace relationships (migration, RLS, db test).
- Update the create, list, reopen, recall, search, file and share paths. Until client-aware sharing and recall exist, exclude client-only chats from those paths and reject direct requests on the server.
- Show the active client or matter before the first question.

**Done when:**
- A client with two matters, plus a second client with the same name: pick the second matter, reload and go back, and the right IDs survive. No staff member sees an inaccessible matter or its count.
- Revoke access after opening a chat. The list, recall, a shared URL, turn submission and a cached preview all withhold the content.
- Old unfiled and matter-only chats still open for their owners.

## Slice 2: Stale approvals contained

**Bug (reproduced on main):** an answer is saved citing a first visit on March 12, then the fact is corrected to March 5. Reopening the Defense Report pairs the old sentence with the new date and keeps "Verified", because the report reads the fact's current value.

- Reproduce it first in `defense-report.test.ts` and the report screen test.
- References with no proven version show Needs review. Old claims don't show the current quote or approval. The historical sentence stays visible.
- Add `decideSupport` in `packages/core/src/review/`. It returns a status, reason codes and whether review is needed. The chat card and the report both use it, through an adapter that keeps the current badge meanings.
- This slice only contains the problem. Versioning comes in Slice 4.

**Done when:**
- Reopening the March 12 answer after the change to March 5 shows Needs review in the row and in the summary.
- A deleted fact and a failed fact read are both handled.
- It passes on the real test database as well as fixtures.

## Slice 3: Doubtful scans

**Bug (reproduced on main):** text marked low-confidence can still reach "Verified" when the quote matches the transcription.

- Carry page quality and the reading revision through excerpt, grounding, the support check, the saved answer and the report.
- A low or missing quality value caps the result at Needs review. Unreadable and blank pages are skipped.
- A person's comparison of the page image with the text is recorded against that exact page revision and span. A corrected transcription is saved as a new layer, and earlier approvals on changed text are cleared.

**Done when:**
- A mocked reviewer that says "supports" can't make doubtful text Verified.
- A clean control, an unreadable page and a canceled check each give the right status.
- Chat, the report and the export agree.

**Built (Dec 21, 2026), one commit per task:**

| Task | Where | Test |
|---|---|---|
| 1. The rule: a low-confidence or unknown reading caps a record quote at Needs review; a member's comparison of the exact reading and span lifts it; a corrected page reads as changed | `packages/core/src/review/support.ts` (`readingReasons`, `readingNow`) | `support.test.ts` |
| 2. Page text revisions, the earlier readings kept, comparisons with the image, behind the matter's wall | `supabase/migrations/20261224004500_page_readings.sql`, `packages/db/src/repo/evidence.ts` | `packages/db/test/page-readings.test.ts` |
| 3. A quote's span carries its page's quality and reading from the excerpt | `packages/brain/src/conversation/grounding.ts`, `records.ts` | `record-support.test.ts` (a mocked reviewer that says "supports") |
| 4. The chat card, the Defense Report and its text export read the page as it is now | `apps/web/src/lib/defense-report.ts`, `record-readings-server.ts`, `chat-answer-card.tsx` | `defense-report.test.ts`, `chat-answer-card.test.tsx` |
| 5. The page viewer: "It matches", "It differs", "Correct the text", the earlier text, and a link that no longer highlights on a corrected page | `matters/[id]/records/[fileId]/page.tsx`, `components/records/page-reading.tsx` | `e2e/local-page-reading.spec.ts` |

**Calls made:**
- Any member who can read the matter may compare or correct a page; each is kept with their name and audited. The audit line never holds the record's text or the correction's reason.
- A comparison counts only for the reading it was made of: a "matches" when it covers the whole quote, a "differs" when it touches any part of it. The newest one decides.
- An older answer whose span names no reading is proven only while its page has never been corrected (a page's quality never changes). On a corrected page it reads as changed.
- A passage link names its reading (`&r=`). On a page corrected since, nothing is highlighted and the page says why.
- A removed record's page makes the quote Unverified; a failed read does too, and is never taken as "unchanged".

## Slice 4: Fact history

- Add `fact_versions`: fact, sequence (unique per fact), prior version, value, classification, source links, reason, actor and time. Add `current_version_id` and `retired_at` to `matter_facts`. Store the version ID on each answer reference.
- Correct a fact atomically: lock the row, compare the expected version, append the new version and an audit entry, update the pointer.
- Facts are retired, never deleted through the editor.
- Labels: Verified fact, Client-reported, Attorney interpretation, Unresolved. Verifying needs a source and an authorized attorney's decision. A note copied from chat keeps its origin; copying or editing it can't promote it.
- Backfill one baseline version per existing fact, in resumable batches, and reconcile the counts per matter. Old facts start as Unresolved. Never invent an approval.
- Update `SourceRef`, the chat context, the fact actions and the report lookup.

**Done when:**
- The backfill runs twice on a disposable database with no duplicates and no invented approvals.
- Reads across matters are denied.
- Of two concurrent corrections, one wins and the other gets a conflict.
- An old export still names the original speaker.

### Slice 4: built (2026-12-21)

| Task | Where | Test |
|---|---|---|
| 1. Every fact has an append-only history; a change locks the fact, compares the version the member saw, appends a version and moves the pointer. Members can no longer update or delete a fact directly | `supabase/migrations/20261224004600_fact_versions.sql`, `packages/db/src/repo/facts.ts` | `packages/db/test/fact-versions.test.ts` (history, conflict, wall, backfill twice) |
| 2. The four kinds of statement and the rule: only a verified fact is Verified; client-reported and attorney interpretation are Unverified; unresolved, changed and retired are Needs review | `packages/core/src/review/support.ts` (`factStanding`, `FACT_LABELS`) | `support.test.ts` |
| 3. An answer's fact reference names the version it read | `packages/core/src/answer.ts`, `packages/db/src/repo/chat-context.ts`, `packages/brain/src/conversation/grounding.ts` | `grounding.test.ts`, `matter-facts.test.ts` |
| 4. The Defense Report shows the version an answer read and who recorded it, never a newer value beside an old sentence | `apps/web/src/lib/defense-report.ts`, `components/defense/defense-report-screen.tsx` | `defense-report.test.ts`, `defense-report-screen.test.tsx` |
| 5. The fact sheet: basis on each fact, a reason for every change, history, Retire and Restore in place of Delete | `components/firm/fact-sheet.tsx`, `matters/[id]/actions.ts` | `fact-sheet.test.tsx`, `lib/fact-sheet.test.ts`, `e2e/local-fact-history.spec.ts` |

**Calls made:**
- On screen the kind of statement is called "Basis", because "Label" is already the fact's name.
- Only an owner, admin or attorney can mark a fact verified, and only a fact that came with a source that isn't a chat answer. A typed-in note can be given any other basis. Any correction of a verified fact (value, name or type) makes it unresolved again.
- A new fact is never verified. A fact added from a proposal or a selection starts unresolved.
- Facts from before this slice got one baseline version with no person named, and are unresolved. An older answer's reference (no version named) still uses the time rule from Slice 1.
- An answer that read an older version shows that version's value and who recorded it. Any later change (a correction, a new basis, retire or restore) makes it Needs review.
- A retired fact is off the fact sheet and out of chat, and stays readable to answers that used it. Nothing deletes a fact.
- The activity line for a change never holds the reason; the fact's history does.
- An open form keeps the version it was opened on. After a conflict, saving again conflicts again until the member closes the form and sees the other change.

## Slice 5: Every page accounted for

**Bug (reproduced on main):** all eight test pages match "lumbar pain", chat picks pages 1 to 6, and only page 7 shows symptoms before the accident.

- Keep fast search for questions. Add "Review all records", which freezes a manifest of the active file revisions and page IDs.
- Record one outcome per page and run: analyzed, excluded (blank, duplicate or unreadable, with a pointer to the canonical page for a duplicate), pending, or failed. Show the counts.
- Resume by run and page key. Recheck visibility before each write. A newly arrived file makes the snapshot stale and needs an explicit refresh.
- Answers built from search carry a scope line. A claim that something is absent is withheld unless the full review supports it.
- Leave model analysis of the pages out; it arrives with the AI phases.

**Done when:**
- On the eight-page fixture, stop after page 6 and resume twice: there are eight unique outcomes, with page 7 included.
- Search labels its limited scope.
- An unavailable checker leaves the claim unchecked.

### Slice 5: built (2026-12-21)

| Task | Where | Test |
|---|---|---|
| 1. A review freezes a manifest of the matter's ready records and pages, and keeps one outcome per page; only a pending page takes an outcome, so a resumed run never counts a page twice | `supabase/migrations/20261224004700_record_reviews.sql`, `packages/db/src/repo/record-reviews.ts` | `packages/db/test/record-reviews.test.ts` (the eight-page fixture: stop after page 6, resume twice, eight outcomes, page 7 included; walls; access rechecked before each write; stale after a new or removed record) |
| 2. The rules: when a review covers every page, the scope line, and which sentences claim something is absent | `packages/core/src/record-review.ts` | `record-review.test.ts` |
| 3. A matter chat's answer stores which pages it could quote, of how many, and whether a review covered them | `apps/web/src/lib/chat-server.ts`, `chat-turns.ts`, `chat-stream-client.ts` | `chat-turns.test.ts` |
| 4. The answer card and the Defense Report say the search's scope and hold back a claim of absence unless a review covered every page; even then it is unchecked, never Verified | `chat-answer-card.tsx`, `apps/web/src/lib/defense-report.ts` | `chat-answer-card.test.tsx`, `defense-report.test.ts` |
| 5. "Review all records" on the Records tab: counts, Stop and Resume, Refresh when records changed, every page listed with a link to itself | `components/records/records-review.tsx`, `matters/[id]/records/review-actions.ts` | `records-review.test.tsx`, `e2e/local-records-review.spec.ts` |

**Calls made:**
- A page the review read shows as "Read", not "Analyzed": no model reads the pages until the AI phases, and the panel says the review draws no conclusions yet.
- A claim of absence is found by its wording ("no record of", "the notes don't mention", "no prior complaints"). It is conservative: an ordinary negative passes.
- The scope is stored with the answer as it was when written. A review finished later doesn't release a claim an earlier answer held back; ask again.
- A review reads a batch of pages per request, so Stop takes effect after the current batch.
- Only the server writes reviews and outcomes, after checking as the member that they can still read the matter.
- A review stands for every page only when no record was waiting or unreadable when it started. Remove a record that can't be read, then refresh.
- A quote can't show that something is absent, so an absence claim's source line and badge are not shown with it.
- A refresh keeps an outcome only for the same reading of a page; a page whose text was corrected is read again.

## Slice 6: Open the exact passage

- Add `evidence_spans`: file, page, text revision, start (inclusive), end (exclusive), exact quote, and optionally the printed page, line range or image region. Use the existing character-offset convention. Offsets are computed in code, then the slice is compared with the stored quote.
- Every finding, event, issue and excerpt opens its span, with a toggle between the highlighted text and the page image.
- When the same text appears more than once, ask which occurrence. An observation with no location is stored apart and kept out of verified findings.

**Done when:** the same quote twice on one page, line breaks, accented names and page headers all open the intended occurrence, and removing access hides both the passage and its filename.

### Slice 6: built (2026-12-21)

| Task | Where | Test |
|---|---|---|
| 1. One locator finds every place a quote stands on a page: line breaks and runs of spaces match, a composed and a decomposed accent match, a word broken over two lines matches the whole word (2026-12-29), and the offsets are in the page's own text | `packages/core/src/review/passage.ts` (chat's ledger uses it too) | `passage.test.ts` |
| 2. A quote whose words stand more than once on its page is Needs review until a member says which place is meant | `packages/core/src/review/support.ts` (`passage_ambiguous`) | `support.test.ts`, `defense-report.test.ts` |
| 3. `evidence_spans` keeps a member's choice: page, reading, start, end and the exact quote, behind the matter's wall, never changed, with an audit line that leaves the words out | `supabase/migrations/20261224004800_evidence_spans.sql`, `packages/db/src/repo/evidence.ts` (`pickRecordPassage`, `passageRepeats`) | `evidence-spans.test.ts` |
| 4. The page viewer numbers every place, asks which one, shows who chose and when, and opens the chosen place from then on; a Text / Image switch keeps the passage | `matters/[id]/records/[fileId]/page.tsx`, `components/records/passage-choice.tsx`, `records/actions.ts` | `passage-choice.test.tsx`, `e2e/local-exact-passage.spec.ts` |
| 5. Chat and the Defense Report look up repeats with each answer's pages and say why the quote isn't Verified | `apps/web/src/lib/record-readings-server.ts`, `defense-report.ts` | `defense-report.test.ts` |

**Calls made:**
- A link keeps the place the quote was first found; the viewer decides what to highlight from the newest choice. So a copied citation opens the chosen place without being rewritten.
- A choice is for the quote's words on one reading of the page, not for one answer. Two answers quoting the same repeated sentence share it.
- The offsets and the quote are compared in the app before a choice is written, because the database counts characters differently. The table's trigger checks the reading is current and the chooser is a member of the firm.
- A choice is not carried to a corrected page: the corrected text may hold the words a different number of times.
- An answer stores how many places its quote had in the excerpt it came from (`span.places`), so a repeated quote is Needs review from the moment it is written, before any page is looked up.
- The choices are read apart from the pages: if they can't be read, a repeated quote reads as not chosen and the page still reads.
- A page header that repeats on every page is one place per page, so it opens where it is with nothing asked.
- The Text / Image switch shows the page image whole. Since Case Review's Slice 2 (2026-12-29) the passage is marked on it too, for a page with its own text; a scan says why it isn't.
- A record quote that wasn't found on its page already has no place and reads Unverified; it is never a verified finding. A separate store for located and unlocated observations belongs to Case Review's findings.

## Slice 7: Portable citations

- Use one serializer for chat, exports, Docs and the report. It carries the filename, the printed or file page, transcript lines if available, the exact quote, the source revision and an authenticated app link. Never put temporary storage URLs in documents.
- Add a CSV text fallback that guards cells starting with formula characters. After the Docs recovery fix, add a Docs citation mark (bump `DOC_SCHEMA`).
- Check access on every open. When a newer transcription exists, permitted readers see a source-changed notice.

**Done when:** a citation pasted into a spreadsheet and into a draft reopens the same passage, an excluded colleague sees no identifying detail, and quotes, line breaks and formula-like cells survive.

### Slice 7: built (2026-12-21)

| Task | Where | Test |
|---|---|---|
| 1. One serializer for a record citation: the record's name, the file page, the exact quote, the text version and an app link | `packages/core/src/citation.ts` | `citation.test.ts` |
| 2. Chat's "Copy citation" and the Defense Report's text both write that one line | `chat-answer-card.tsx`, `apps/web/src/lib/defense-report.ts` | `chat-answer-card.test.tsx`, `defense-report.test.ts` |
| 3. "Download citations" on the Defense Report: a CSV file where quote marks, commas and line breaks read back cell for cell, and a cell that starts like a formula is shown, never run | `citation.ts` (`citationsCsv`, `guardCell`), `components/defense/download-citations.tsx` | `citation.test.ts`, `download-citations.test.tsx`, `defense-report.test.ts` |
| 4. A citation's link, opened by someone outside the matter's wall, reads as a matter that isn't there: no record name on the page or in its title | the record viewer (unchanged; it checks access on every open) | `e2e/local-records.spec.ts` |

**Calls made:**
- The link is the only address a citation carries, built from the span alone. A storage address is never written: it would work for whoever held it.
- The one-line form turns a quote's line breaks into spaces so it stays one line; the spreadsheet file keeps them inside the cell.
- A corrected page's citation says which text version the quote is from, and the link names it, so the viewer shows the source-changed notice (Slice 3) instead of highlighting the wrong words.
- The page is the file's page, and the file says so ("File page"). The number printed on the page follows it when it's known and another one: "p. 4 (printed p. 12)", "p. 4 (printed SMITH 000123)".
- The Docs citation mark is not built: it needs a `DOC_SCHEMA` bump, which refuses saves from older open tabs, and the plan ties it to the Docs recovery fix. A citation pasted into a draft is its text with the link.

## Slice 8: Acceptance

- Turn the review-focus cases into release tests: the corrected date, the doubtful scan, page 7 of 8, walls, and concurrent edits.
- Walk through one synthetic matter as Dana, Sam and Priya. Record what each person sees in the PR, with screenshots.

### Slice 8: built (2026-12-22)

| Review-focus case | Release test |
|---|---|
| 1. A corrected fact never shows Verified beside the new date (the report's row, bottom line and export, and the rule chat's badge uses) | `apps/web/src/lib/d-acceptance.test.ts` |
| 2. A doubtful scan is Needs review in chat, the report and the export alike | `apps/web/src/lib/d-acceptance.test.ts` |
| 3. Page 7 of 8: a full review accounts for it; a focused search says it is one | `packages/db/test/d-acceptance.test.ts` |
| 4. Walls: nothing from a copied link, a search, a count, a review or a fact, in the functions and in the tables | `packages/db/test/d-acceptance.test.ts`, `apps/web/e2e/local-d-acceptance.spec.ts` |
| 5. Two editors at once: two corrections sent together from the same version; exactly one is saved, the other gets a conflict (a fact) or is told the page changed (a page's text). The test database has one connection, so they are taken one after the other | `packages/db/test/d-acceptance.test.ts` |

**The walk** (`apps/web/e2e/local-d-acceptance.spec.ts`, local mode, synthetic firm, the walled Ridgeway acquisition review):

- **Dana (owner, inside the wall)** adds an eight-page chart, reviews all records and sees every page accounted for, page 7 included. She corrects a date on the fact sheet from March 12 to March 5 with a reason; both values stay in its history and it reads Client-reported, never Verified. ![Dana's review](d-acceptance/d8-1-dana-review.png) ![Dana's fact](d-acceptance/d8-2-dana-fact.png)
- **Sam (attorney, inside the wall)** sees the same review and the corrected fact with its history, opens page 7 from a citation's link with the passage highlighted, and records that the text matches the image; his name is kept with it. ![Sam on page 7](d-acceptance/d8-4-sam-page7.png)
- **Priya (paralegal, outside the wall)** gets "This matter wasn't found" or "This matter isn't available" from the matter, its fact sheet, the record and a copied citation link, with no record name, fact or matter name on the page or in its title. Her list of matters doesn't hold it; Dana's does. ![Priya's link](d-acceptance/d8-5-priya-link.png) ![Priya's matters](d-acceptance/d8-6-priya-matters.png)

Dana then removes the chart, so the tests that share the matter find it as it was seeded. Without the verify service the walk is skipped, and says so.

**Not walked:** what a chat answer says of these records. It needs a live model; its rules are the release tests above.

## After the slices: a source for a typed-in fact (built 2026-12-29)

A fact somebody typed in had no source, so it could never be verified. "Add source" on the fact sheet links it to a passage of the matter's records.

| Task | Where | Test |
|---|---|---|
| 1. A passage becomes a fact's source, another takes its place, or it's taken off, each as a version of the fact. The database checks the page and the words, and a fact can't be added with a record it doesn't come from | `supabase/migrations/20261229000111_fact_record_source.sql`, `setFactSource` in `packages/db/src/repo/facts.ts` | `packages/db/test/fact-record-source.test.ts` |
| 2. The dialog: the record, its page, then the words. Its page and passage fields are the review tables' own | `components/firm/fact-source.tsx`, `components/records/passage-picker.tsx` | `fact-sheet.test.tsx`, `lib/fact-sheet.test.ts` |
| 3. The fact sheet shows the file, the page (with its printed number), the words, and when the record is gone or the page was corrected since | `lib/fact-source.ts`, `components/firm/matter-screens.tsx` | `lib/fact-source.test.ts`, `e2e/local-fact-source.spec.ts` |

**Calls made:**
- It asks for no reason: the passage is the reason, and the history names it.
- What a fact came with stays. One copied from a chat, a check or a case, or approved with a document's words, gets no "Add source".
- Another passage, or none, sends a verified fact back to unresolved: the attorney checked it against the one before.
- Correcting the value drops the passage, as it always dropped a source. It can be linked again.
- Anybody who can work on the matter can link one. Verifying still takes an owner, an admin or an attorney.

### Skipped for now

- **Needs a live AI model:** model-driven page analysis, the matter debrief and claim extraction.
- **Personal injury only, for the Case Review phase:** the provider tracker, encounter chronology and bill lines (`docs/phases/cr-case-review.md`).
