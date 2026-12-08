# Phase 1 design: the Cite Check engine, end to end, plus the UI/UX audit fixes

Status: draft for approval · 2026-12-04 · Branch `phase-1-cite-check`

Read with [PLAN.md](../../PLAN.md) (architecture, Brain rules, gates) and [UI-PLAN.md](../../UI-PLAN.md) (interface spec). This document decides how Phase 1 gets built. Where it changes PLAN.md, it says so, and PLAN.md is updated in the same change.

---

## 1. Intent

Today Spector looks finished but does nothing: every main action ends in "isn't open yet", and the live panel only replays a recorded sample. Phase 1 makes the launch product real. A person pastes a brief or uploads a file, Spector finds every citation, checks each one six ways against real legal sources, and the live panel shows it happening, step by step, with a permanent record.

Why it matters: verification is the brand ("the AI that checks the AI"). The product's credibility rests on one promise from PLAN.md §3.1: **mistakes are caught or shown, never hidden; uncertain always rounds down.** Phase 1 is where that promise first runs on real data, so quality gates come before features.

The same change fixes the problems found in the 2026-12-04 UI/UX audit (§9), because several of them (trust wording, row ordering, collapsed-row reasons) shape how real results read.

## 2. Decisions the owner made (2026-12-04)

| Question | Decision |
|---|---|
| Who can run real checks | **Team only.** Real checks run locally and on Vercel preview deployments (which require a Vercel login). The public production site keeps the sample until Phase 2 adds abuse protection. |
| Eval labels without an attorney | **Cases whose answer comes from an authoritative source count toward the gates.** Each case records its label basis. "Supports the point" stays provisional until a law student labels a set. This amends the CLAUDE.md rule. |
| Typed legal questions | **Point to what works.** No answer pipeline in Phase 1. Questions get an honest reply plus an offer to check any citations they contain. |
| Implementation choices | Delegated to Claude ("the most effective way possible"). Every choice below that is not in this table is Claude's call. |
| Supabase | The owner creates the project. The design must work before it exists (§6.4). |
| Everything passed except treatment (e.g. every state case) | **Grey, but say what passed.** Green keeps meaning "fully verified". The grey badge reads **"Partly verified"** when existence, metadata and support passed and no check failed; the row says what passed and what isn't covered ("Case, quote and support verified. Treatment isn't checked for New York cases yet."). Plain "Not covered" stays for citations Spector couldn't check at all. |
| Live eval spending | **No live eval run until the owner says so.** Cap $25 per run for now; the owner will raise it to $50 when ready. Runs stop early and report if they would exceed the cap. |

## 3. Goals, non-goals, anti-goals

**Goals**
1. Paste text or upload a PDF, Word or text file → every case citation found → six checks each → a badge per citation, streamed live into the panel and kept as a replayable record.
2. Coverage per PLAN.md §1: **Basic** checks nationwide (existence, metadata, pin cite, quote, support), **Deep** (adds treatment) for federal cases.
3. Eval runners that execute the real pipeline and score it against the §3.7 gates, deterministic in CI, live on demand.
4. Every UI/UX audit finding fixed (§9).

**Non-goals (Phase 1)**
- Answering legal questions (Router/Composer/Researcher/Opposing counsel run on Q&A in Phase 3). Behavior evals (false premise, pushback, unanswerable, Learn-mode leakage) move to Phase 3 with Q&A; PLAN.md's Phase 1 eval list is amended accordingly.
- Statutes, regulations and record cites ("R. at 14") as checked authorities: they are found and shown, badged **Not covered** with the reason.
- Photos/scans (OCR). Upload copy changes to "PDF, Word or text file" until OCR exists.
- Public access, sign-up, billing, BotID, rate limits for strangers (Phase 2).
- Saving reports to Spaces, sharing, export.

**Anti-goals: these would make Phase 1 a failure even if everything "works"**
- Any fabricated citation shown green. Ever. (Gate: 0.)
- Green that the engine didn't earn: green requires all six checks present, existence/metadata/support actively passed, and code + a different-family model in agreement (existing `decideBadge` rules, unchanged).
- A model deciding a fact that code can check (existence, metadata, page, quote).
- Provider names reaching the browser, logs shown to users, or the database.
- Silent failure: a lookup that errored must never look like "not found", and "not found" must never look like "fake" unless the lookup actually succeeded and returned nothing.
- Surprise spending: no path by which a stranger can trigger paid calls in production.

## 4. Constraints found during design

1. **CourtListener rate limits.** Authenticated defaults: 5 requests/minute, 50/hour, 125/day for the general API. The citation-lookup endpoint takes up to 64,000 characters and 250 citations per request, throttled at 60 valid citations/minute (HTTP 429 with a `wait_util` timestamp). One lookup request per ~50 pages of brief is fine; fetching each opinion's text from CourtListener is not. → Opinion text comes from CAP (below); CourtListener is used for lookup and treatment only. **Owner action:** request elevated API limits from Free Law Project (needed for treatment at real volume).
2. **GovInfo** (`api.govinfo.gov`, free key from api.data.gov) publishes federal court opinions (USCOURTS collection) after CAP's range. Claude's call: use it as the text source for post-2018 federal opinions before falling back to CourtListener text. Page markers are not expected, so pin cites on that text stay `out_of_coverage` unless the slip opinion's own pagination applies.
3. **Caselaw Access Project (CAP) static data** (`static.case.law`, free, CDN, no key, no rate limit): per-reporter-volume `CasesMetadata.json` (name, decision date, court, jurisdiction, official and parallel citations, first/last page, `cites_to`) and per-case HTML with page labels (`<... class="page-label">*484<`, anchors `id="p495"`). Verified on 347 U.S. 483 (Brown): page markers present, "inherently unequal" found. Coverage ends around 2018. → CAP is the primary source for opinion text and page mapping; post-CAP cases fall back to CourtListener text, where pin cites may be unverifiable (→ out_of_coverage for that check, honestly labeled).
4. **Vercel Workflow** gives durable runs (survive deploys/crashes), retryable steps, and durable streams readable from any index (`run.getReadable({ startIndex })`). Steps hold all I/O; the workflow function only orchestrates. Event counts per run are capped, so per-citation work is bundled into steps rather than one step per check.
5. **No Supabase yet**, and the existing schema assumes signed-in users (`created_by default auth.uid()`, workspace membership RLS). Phase 1 has no user sign-in.
6. **No attorney.** Gates count only cases with an authoritative label basis (§7).
7. **CLAUDE.md rules hold**: Claude only through `providers/anthropic.ts` with adaptive thinking + explicit effort + structured outputs + refusal fallbacks; provider model ids only in `profiles.ts`; migrations are new files with RLS and tests; eval cases need `source` and `reviewed`.

## 5. Approaches considered

**How a check runs**
- **A. Durable workflow + event stream + database record (chosen).** `POST /api/checks` starts a Vercel Workflow run. Steps emit RunEvents to the workflow's durable stream (the panel reads it, reconnecting from the last index) and, when Supabase is configured, to `run_events`. Survives refreshes and deploys, gives replay for free, matches PLAN.md ("durable", "replayable").
- B. One long streaming request. Simplest, but long briefs exceed function duration and a refresh or deploy loses the run. Rejected.
- C. Run the whole pipeline in the Python service. Splits the Brain across languages and bypasses the TypeScript/Anthropic SDK rules. Rejected.

**Where opinion text comes from**
- **CAP static first, CourtListener for lookup and treatment (chosen):** no rate limits on the bulk of the work, real page markers for pin cites.
- CourtListener for everything: blocked by 125 requests/day. Rejected.
- Bulk-importing a corpus now: weeks of data work before any check runs. Deferred; CAP files are fetched per case on first use and cached instead.

**How "supports the point" is judged**
- **Whole opinion to the auditor (chosen):** opinions fit in context, so no retrieval step can miss the key passage; the auditor's supporting quote is then verified by code (existing `propositionSupportCheck`).
- Chunk + embed + retrieve: more infrastructure and a new way to fail. Deferred.

## 6. The design

### 6.1 Packages and services

```
packages/core     + new event and view fields (§6.6), label-basis eval schema (§7), copy fixes
packages/sources  NEW, server-only. CAP + CourtListener clients, caching, rate limiting, normalization
packages/brain    + src/citecheck/: the pipeline steps, check functions, auditor/tie-breaker prompts
services/verify   + document text extraction (PDF/DOCX/TXT), short-cite resolution, page-aware quote matching
apps/web          + workflow, API routes, live stream client, UI changes and audit fixes
packages/evals    + runners, fixtures (recorded responses), gate report
supabase          + one migration for Phase 1 needs (§6.4)
```

`packages/sources` is a new package because both the pipeline and the eval tooling (dataset building) use it, and it must stay server-only and provider-name free. It exports typed functions such as `lookupCitations(text)`, `getCapCase(reporter, volume, page)`, `getOpinionText(...)`, `findNegativeTreatment(...)`, each returning a discriminated result `{ ok: true, ... } | { ok: false, reason: "not_found" | "unavailable" | "rate_limited" | ... }`. "Unavailable" and "not found" are never conflated (anti-goal).

### 6.2 The pipeline

One workflow run per check. Orchestration (`apps/web/src/workflows/cite-check.ts`, `"use workflow"`), with all I/O in steps:

1. **Read** (`step`): get the document text. Pasted text is used as is; uploaded files go to the verify service's new `/v1/documents/text` (pypdf / python-docx; plain text passthrough). Uploads are held only for the run (Vercel Blob or the request body, builder's call), never stored long-term in Phase 1.
2. **Find** (`step`): verify service `/v1/extract` (eyecite) → every citation with spans. Short forms (`Id.`, `supra`, short cites) are resolved to their full citation with eyecite's resolver so their pin cites and quotes are checked against the right case. Statutes and record cites are kept and marked Not covered. For each case citation, **code** pulls its context from the brief: the proposition (the sentence or clause the citation supports, per a documented heuristic) and any quoted text attached to it. Emits `citation_extracted` with the citation, proposition and quote.
3. **Look up** (`step`, batched): CourtListener citation-lookup on the document text (chunked at 64k chars / 250 citations, respecting `wait_util`). Status 200 → found; 300 → ambiguous (uncertain); 404 → not found in CourtListener; 400 → unknown reporter. Then CAP metadata for the reporter volume (cached) to confirm the case and get page range, court, date and the HTML path.
   **Existence rule (Claude's call, 2026-12-04):** red means "could not be verified" (the badge's existing meaning), not "proven fake", and the wording says so ("Could not find this case in CourtListener or the Caselaw Access Project").
   - `fail` when every source that covers the citation's reporter answered successfully and none has the case. CourtListener's citation index covers published reporters nationwide, so a successful 404 there (plus CAP absence when the volume is in CAP's range) is enough.
   - Unknown reporter (400), Westlaw/Lexis and neutral cites: one CourtListener search by case name, court and year. A match continues the checks against that case; no match → `fail` with "Could not find this case. If it is an unpublished decision, confirm it in Westlaw or Lexis."
   - Any source unavailable, rate-limited past the wait cap, or ambiguous (300) → `uncertain` (amber), never `fail`.
4. **Check each citation** (one step per citation, run with bounded concurrency, e.g. 4 at a time):
   - **Existence**: as above.
   - **Metadata** (code): case name (normalized party-name comparison), court and year from the brief vs the source. A wrong year or court is `fail` with what the source says.
   - **Pin cite** (code): the pin page is inside the case's page range. If there is a quote, the quote must sit on the pin page (or span it) by CAP page markers. No page markers (post-CAP text) → `out_of_coverage` with the reason.
   - **Quote fidelity** (code, verify service): the existing exact matcher, extended to accept page-labeled passages and return the page. Mismatch carries the source passage and the quote for the diff UI. No quote → `not_applicable`.
   - **Proposition support** (models): the auditor (second family, Gemini, `FIXED_ROLES.auditor`) gets the proposition and the whole opinion text as data, returns `ClaimAudit` via structured output; code verifies its supporting quote appears in the opinion (`propositionSupportCheck`). The tie-breaker (Claude, `FIXED_ROLES.tiebreaker`) runs when the auditor returns anything other than `supported`, and on every citation for Anton 3. Disagreement → `uncertain`.
   - **Treatment**: Supreme Court cases are checked against a versioned copy of the Library of Congress table of overruled decisions (in-repo dataset with its retrieval date). Other federal cases: CourtListener search for citing opinions with negative-treatment language (verify the `cites:` operator and query shape before relying on it), and a cheap model classifies each snippet (negative / neutral / unclear) via structured output. No negative hits → `pass` with "No negative treatment found (as of DATE)". Hits → `warn` naming the treating case. When CourtListener asks the run to wait (429 / `wait_util`), the workflow sleeps until then instead of downgrading (Claude's call), up to a configurable cap per run; past the cap, or if the API is down → `out_of_coverage` with the reason, never `pass`. State cases → `out_of_coverage` ("Treatment checks cover federal cases first").
   - Each check emits `check_completed` with the evidence; then `decideBadge` (unchanged) → `badge_assigned` with the deciding reasons.
5. **Finish** (`step`): `run_completed` with duration and counts; persist the summary.

The Spector model picker changes nothing about verification (PLAN.md §3.8 rule 1) except that Anton 3 tie-breaks every citation.

**Prompts** for the auditor, tie-breaker and treatment classifier live in `packages/brain/src/citecheck/prompts/`, versioned, layered per PLAN.md §3.6, with the opinion text wrapped as data (like the evidence ledger). Changes to them require an eval run.

**Cost guard**: a per-run citation cap (e.g. 150) and a daily run cap enforced server-side, configurable by env, so a mistake can't run up a bill even on previews.

### 6.3 Access (team only)

- `POST /api/checks` runs real checks only when `SPECTOR_CHECKS_ENABLED=true`. It is set in development and Preview, not in Production. In Production the UI keeps the sample and the existing honest notice.
- Preview deployments are protected by Vercel Authentication, so only the team reaches them.
- No user accounts in Phase 1. Runs belong to a single internal workspace (§6.4).

### 6.4 Data and persistence

- **Without Supabase** (until the owner creates it): the workflow stream is the record; runs replay from it; nothing is written to Postgres. Everything else works.
- **With Supabase**: every RunEvent is also inserted into `run_events` (append-only), and `verification_runs`, `citations`, `check_results` and `sources` rows are written server-side with the secret key.
- **One new migration** for Phase 1 needs:
  - an internal workspace for team runs, and `verification_runs.created_by` nullable for system-started runs (RLS unchanged: no anonymous access; the server writes with the secret key);
  - a `source_lookups` cache table (citation string → result, fetched_at) shared across runs, read-only to users;
  - RLS policies and PGlite tests for every new table/column (CLAUDE.md).
- `sources`/`passages` cache CAP and CourtListener text with `content_sha256`, so the same opinion is fetched once.

### 6.5 Services and deployment

- **Verify service** deploys as its own Vercel project (`spector-verify`, root `services/verify`, FastAPI), with `SPECTOR_VERIFY_KEY` and `SPECTOR_ENV=production`. New endpoints: `/v1/documents/text`, short-cite resolution inside `/v1/extract`, page-aware `/v1/quotes/match`. pytest coverage for each.
- **Web**: Workflow SDK added to `apps/web` (`withWorkflow` in `next.config`), workflows under `src/workflows/`. Routes: `POST /api/checks` (start, returns run id), `GET /api/checks/[runId]/stream?from=N` (server-sent events from the durable stream, resumable).

### 6.6 Interface

- **Starting a check**: the prompt pill's existing paths (Check citations action, paste offer, uploaded file) call `POST /api/checks`. The conversation column shows a document card (name, size, citation count as found) with the verification strip; the panel opens on the live run.
- **During**: rows stay in the order found while the run is live; problems sort to the top when it finishes (audit #8). Collapsed rows show the deciding reason (audit #7). Status reads "Checking" with progress ("12 of 30 checked"), not "Live" for recordings (audit #9).
- **Partly verified**: a grey citation whose existence, metadata and support passed (and nothing failed) shows the label "Partly verified" and a row reason naming what passed and what isn't covered. This is display logic over the same badge; `decideBadge` is unchanged.
- **After**: the column shows a short summary ("30 citations: 2 problems, 3 need review, 1 not covered, 24 verified · checked Dec 4, 2026") and the list of problems with one-line reasons, each opening its row in the panel. Copy/export stay off until every badge resolves (PLAN.md §3.4 rule 6); no export in Phase 1 anyway.
- **Errors**: a failed run shows what failed in plain words and a Retry; partial results remain visible and are labeled incomplete.
- **Questions**: typing a question returns an honest reply ("Answers aren't open yet") plus, when the text contains citations, a "Check N citations" button (audit #4).
- New `useRunStream(runId)` hook feeds `RunPanel` the same `RunEvent[]` it already renders, so the panel, reducer and timeline are reused unchanged in shape.

## 7. Quality gates and evals

**Label basis.** Each eval case gains `labelBasis`: `court_record` (a court found the citation fake), `official_table` (e.g. LoC overruled table), `source_record` (existence/metadata confirmed in CAP/CourtListener), `constructed` (Spector built the case: one-word misquote mutations, wrong-year/court mutations), `attorney`, `law_student`. Cases with `court_record`, `official_table`, `source_record` or `constructed` count toward gates once confirmed (`reviewed: true`). **Confirmation (Claude's call):** a dataset-building script in `packages/evals` with its own code path, independent of the runtime clients in `packages/sources` (raw CAP bulk metadata scans and direct record checks), confirms each case and records `reviewer: "construction-verified:<method>"`; `court_record` cases cite the order. A random 5% sample is listed in the gate report for a human spot-check whenever someone is available; the gate does not wait on it. `proposition_support` gates stay **provisional** until `law_student` or `attorney` labels exist. CLAUDE.md and PLAN.md §3.7 are amended to say this.

**Datasets to build (targets)**

| Set | Size | Basis |
|---|---|---|
| Fabricated | ≥ 200 | Court sanction orders and published hallucination-case records (*Mata v. Avianca* and similar), plus constructed mutations of real citations (volume/page shifted to a nonexistent case, confirmed absent in both sources) |
| Real, covered | ≥ 200 | Random federal and state citations confirmed in CAP |
| Misquote | ≥ 100 | Real quotes from CAP text with one word changed |
| Wrong metadata | ≥ 50 | Real citations with year or court changed |
| Overruled | ≥ 50 | LoC overruled-decisions table |
| Unsupported | ≥ 100 | Constructed: a real proposition paired with an unrelated real case (provisional basis) |

**Gates (Phase 1 rows of PLAN.md §3.7)**: fabricated ≥ 99.5% caught and **0 green**; real covered ≤ 2% wrongly red; misquote ≥ 99% caught with a correct diff; unsupported ≥ 90% (provisional); overruled recall measured and reported. A gate report (`packages/evals/reports/`) lists each gate, the counted cases, and pass/fail.

**How they run**
- **During the build (Claude's call)**: until counted datasets exist, `pnpm evals` reports gates as "not yet measured" without failing, but **always blocks on any fabricated citation shown green** and on regressions against the last committed report. Full gate enforcement turns on at milestone 4.
- **CI (every PR)**: runners execute the real pipeline against **recorded fixtures** (stored CAP/CourtListener responses and recorded model outputs), so CI is deterministic, free and fast. A regression blocks the merge.
- **Live (`pnpm evals:live`)**: the same runners against real sources and models, with a cost estimate printed first and a hard spend cap (`EVALS_LIVE_BUDGET_USD`, default 25). **Not run until the owner approves** (owner decision, 2026-12-04); once approved, it runs before any prompt/model change merges and its results refresh the fixtures.
- **Until the first live run**: CI fixtures for sources are built from free CAP data (no key, no cost) and hand-checked CourtListener response shapes; model checks use fixture verdicts derived from each case's construction. Gates that depend on real model judgment (support) are reported as "awaiting live run", never as passed.

## 8. Rollout

Built on `phase-1-cite-check` in milestones, each green on `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test` before the next:

1. Sources (CAP + CourtListener clients, cache) and verify-service extensions, with tests against recorded responses.
2. Checks and the pipeline running in-process with a memory sink; eval runners and fixtures; first gate report.
3. Workflow, API routes, live streaming, UI integration, audit fixes.
4. Persistence (when Supabase exists), verify-service deployment, preview deployment with real keys, and the final gate report. The live eval run waits for the owner's go-ahead.

## 9. UI/UX audit fixes (2026-12-04 audit)

1. Treatment check label "Still good law" → "Treatment"; its pass reason "No negative treatment found (as of DATE)".
2. The "as of" date is visible on verified results (row and summary), not only in a tooltip.
3. Badge "Check" → "Needs review" everywhere (badge, filters, strip, descriptions).
4. Dead ends: real checks (team), honest question replies with a check offer (§6.6).
5. Action chips follow the Learn/Work switch, not a fixed persona.
6. "Check citations" chip no longer opens the file picker by itself; it sets the action and shows an inline "Upload a file" next to the paste prompt.
7. Collapsed citation rows show the deciding reason.
8. Rows keep found order while running; sort problems-first when done.
9. Recorded sample shows "Sample", never "Live".
10. Model menu fits the screen (max height = available space, scrolls).
11. Phone panel opens at about 70% height; filter pills in one horizontally scrolling row.
12. Notices appear directly under the prompt pill, in reserved space, without shifting the page.
13. Rail hides items that aren't built ("Courses & Matters", "Case Vault") until they work.
14. Jurisdiction dot only when Spector actually inferred it; the default reads as a default.
15. No "Welcome" → greeting flash; locked Pro models say "Coming with Pro" and aren't clickable; Learn-mode copy doesn't assume filing ("before you rely on it").
16. Grey citations that passed everything Spector could check read "Partly verified", not "Not covered" (§6.6).
17. Upload copy drops "photo" until OCR exists (§3 non-goals).

## 10. Left to the builder

Exact module and file names; the proposition-extraction heuristic (documented and tested); concurrency and batch sizes; upload transport; fixture format; SSE details; how the internal workspace is seeded; the cost-cap defaults; test layout. Anything here may be decided without asking, as long as §3's anti-goals and CLAUDE.md hold.

## 11. Owner actions (outside the code)

1. Add API keys in Vercel (Anthropic, Gemini + auditor model id, CourtListener token, verify key).
2. Create the Supabase project (owner handling it).
3. Email Free Law Project to request elevated CourtListener API limits for treatment checks.
4. Later: recruit a 2L/3L to label proposition-support cases so that gate stops being provisional.
