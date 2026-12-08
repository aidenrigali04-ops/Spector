# Phase 1 Cite Check Implementation Plan

> **Superseded in part (2026-12-06):** `2026-12-06-spector-platform-roadmap.md` now sets the order of work and the fixed decisions. Read it first.

> Tasks 10b and 12 finish as the roadmap's Phase A. Task 13 folds into the Phase B restyle. Tasks 14–16 are paused until go-live.


> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A team member pastes a brief or uploads a file, Spector finds every case citation, checks each one six ways against CAP and CourtListener, streams it live into the panel, and keeps a replayable record; plus the 17 UI/UX audit fixes.

**Architecture:** A new server-only `packages/sources` (CAP, CourtListener, LoC overruled table) feeds a `citecheck` module in `packages/brain` whose stage functions run both in-process (evals) and as Vercel Workflow steps (`apps/web/src/workflows/cite-check.ts`). Steps write RunEvents to the workflow's durable stream (read by `GET /api/checks/[runId]/stream`) and, when configured, to Supabase. Code decides facts (existence, metadata, page, quote); models only judge support and classify treatment snippets.

**Tech Stack:** pnpm + Turborepo, TypeScript, zod 4, vitest, Next.js 16.5, Workflow SDK 5 (`workflow`, `@workflow/next`), Anthropic SDK + Gemini (existing providers), FastAPI + eyecite + pypdf + python-docx (verify service), Supabase Postgres (PGlite in tests).

**Spec:** [docs/superpowers/specs/2026-12-04-phase-1-cite-check-design.md](../specs/2026-12-04-phase-1-cite-check-design.md)

## Global Constraints

- Mistakes are caught or shown, never hidden; **uncertain always rounds down**. `decideBadge` is not changed.
- **0 fabricated citations shown green.** Ever.
- Never conflate "unavailable" with "not found"; "not found" only when the lookup succeeded and returned nothing.
- A model never decides what code can check (existence, metadata, page, quote).
- Provider names and provider model ids never reach the browser, user-visible logs, RunEvents or the database. Provider ids live only in `packages/brain/src/profiles.ts`.
- Claude only through `packages/brain/src/providers/anthropic.ts` (adaptive thinking, explicit effort, structured outputs, refusal fallback).
- `@spector/brain` and `@spector/sources` start with `import "server-only"`; `@spector/core` stays browser-safe and provider-free.
- Real checks only when `SPECTOR_CHECKS_ENABLED=true` (development, Preview). Production keeps the sample.
- Cost guards: `SPECTOR_MAX_CITATIONS_PER_RUN` default **150**; `SPECTOR_DAILY_RUN_CAP` default **50** (enforced when Supabase is configured); `SPECTOR_TREATMENT_WAIT_CAP_SECONDS` default **600**.
- Live evals: never run without the owner's explicit yes in chat; `EVALS_LIVE_BUDGET_USD` default **25**; stop early and report if the estimate exceeds it.
- Migrations are new files; every new table has RLS and a PGlite test in `packages/db/test/`.
- Eval cases need `source`, `reviewed`, and (new) `labelBasis`. Only `reviewed` cases with basis `court_record | official_table | source_record | constructed | attorney | law_student` count; `proposition_support` stays provisional until `law_student`/`attorney` labels exist.
- Copy (verbatim from spec): treatment label **"Treatment"**; treatment pass reason **"No negative treatment found (as of DATE)"**; amber badge label **"Needs review"**; grey-but-passed label **"Partly verified"**; existence fail **"Could not find this case in CourtListener or the Caselaw Access Project"**; unpublished fail **"Could not find this case. If it is an unpublished decision, confirm it in Westlaw or Lexis."**; state treatment **"Treatment checks cover federal cases first"**; questions **"Answers aren't open yet"**; upload copy **"PDF, Word or text file"**.
- Every milestone ends green on `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`.

**Builder calls recorded here (spec §10 left them open):**
- Uploads go in the request body, limit **4 MB** (Vercel's 4.5 MB body cap). Copy says "up to 4 MB". Blob uploads come later.
- GovInfo is deferred (needs an api.data.gov key the owner hasn't made). Post-CAP text comes from CourtListener's `html_with_citations`; pin cites on it are `out_of_coverage`.
- The route extracts uploaded text before starting the workflow; the workflow receives text. The Read step still emits its events.
- Citations are checked in batch steps of 4 (one workflow step per batch). The emitter's `seq` carries across steps; a retried step re-emits the same seqs, and readers dedupe by seq.
- Support judges the whole opinion as one ledger passage, capped at **400,000 chars**; when truncated, an `unsupported` verdict becomes `uncertain`.
- `pnpm evals` starts the real verify service (uv) on a free port when `SPECTOR_VERIFY_URL` is unset. CI installs uv in the TypeScript job.

## Review Focus

1. **A source errors mid-lookup (CourtListener 5xx, timeout, 429 past the cap)** → that citation is amber "uncertain", never red. Test: Task 7 `existence: unavailable source → uncertain`.
2. **Short forms (`Id. at 495`, `Brown, 347 U.S. at 494`, `supra`)** → resolved to the full cite; pin and quote are checked against that case; the case is looked up once. Tests: Task 4 `test_resolves_id_and_short_cites`, Task 9 `short cites reuse the full cite's lookup`.
3. **A document with no case citations (only statutes, or none)** → the run completes with "No case citations found", statutes listed as Not covered; it never hangs or fails. Test: Task 9 `no case citations completes cleanly`.
4. **More citations than the cap** → first 150 checked, the rest shown as Not covered with "Not checked: this run's limit is 150 citations". Never silently dropped. Test: Task 9 `citation cap marks the rest not checked`.
5. **Stream reconnect mid-run** → no duplicate rows or ticks; resumes from the last stream index. Test: Task 12 `mergeEvents dedupes by seq`.

---

## Milestone 1: Sources and verify extensions

### Task 1: Core types, copy and display logic

**Files:**
- Modify: `packages/core/src/events.ts`, `packages/core/src/run-view.ts`, `packages/core/src/legal.ts`
- Create: `packages/core/src/run-summary.ts`
- Test: `packages/core/src/run-summary.test.ts`, `packages/core/src/ui-logic.test.ts`

**Interfaces:**
- Produces:
  - `PipelineStep` gains `"read_document" | "find_citations" | "look_up"` (labels: "Reading the document", "Finding citations", "Looking up cases").
  - `citation_extracted` gains optional `proposition?: string`, `quotedText?: string`, `pinCite?: string`, `authorityKind?: "case" | "statute" | "record" | "other"`.
  - `run_started` gains optional `documentName?: string`, `citationLimit?: number`.
  - `CHECK_LABELS.treatment = "Treatment"`.
  - `CitationView` gains `proposition?`, `quotedText?`, `authorityKind?`.
  - `isPartlyVerified(c: CitationView): boolean`: grey badge, existence/metadata/proposition_support all `pass`, and no check `fail`/`warn`/`uncertain`.
  - `displayCitations(view: RunView): CitationView[]`: found order while `running`, `sortCitationsForReview` when `done`/`failed`.
  - `decidingReason(c: CitationView): string | null`: the reason collapsed rows show (worst check's reason; for partly verified: "Case, quote and support verified. Treatment isn't checked for <court> cases yet." style text built from what passed).
  - `runSummary(view: RunView, checkedAt: string): string`, e.g. `"30 citations: 2 problems, 3 need review, 1 not covered, 24 verified · checked Dec 4, 2026"`; zero-count parts omitted; `"No case citations found"` when there are none.

- [ ] **Step 1: Write failing tests** in `run-summary.test.ts`: `runSummary` for the 30-citation example above (exact string); omits zero parts; `"No case citations found"` for an empty done run. In `ui-logic.test.ts`: `displayCitations` keeps found order while running and sorts problems-first when done; `isPartlyVerified` true for grey with the three passes, false when any check failed; `CHECK_LABELS.treatment === "Treatment"`; `RunEvent.parse` accepts the new optional fields and step names.
- [ ] **Step 2: Run** `pnpm --filter @spector/core test`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above. `reduceRun` copies the new `citation_extracted` fields onto `CitationView`.
- [ ] **Step 4: Run** `pnpm --filter @spector/core test && pnpm --filter @spector/core typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): pipeline steps, citation context, summaries and partly-verified display`.

### Task 2: `packages/sources` scaffold, result type, cache, CAP client

**Files:**
- Create: `packages/sources/{package.json,tsconfig.json,vitest.config.ts}`, `src/index.ts`, `src/result.ts`, `src/http.ts`, `src/cache.ts`, `src/reporters.ts`, `src/cap.ts`
- Create: `packages/sources/test/cap.test.ts`, `test/fixtures/cap/us-347-CasesMetadata.json`, `test/fixtures/cap/us-347-0483-01.html`, `test/server-only-stub.ts`
- Create: `packages/sources/scripts/record-fixture.ts` (fetches a URL into `test/fixtures/`, for re-recording)

**Interfaces:**
- Produces (all exported from `@spector/sources`):
  - `type SourceFailureReason = "not_found" | "unavailable" | "rate_limited" | "unknown_reporter" | "ambiguous" | "not_configured"`
  - `type SourceResult<T> = { ok: true; value: T } | { ok: false; reason: SourceFailureReason; detail?: string; retryAt?: string }`
  - `interface SourceCache { get<T>(key: string): Promise<T | undefined>; set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> }`, `class MemoryCache implements SourceCache`
  - `interface SourceDeps { fetch: typeof fetch; cache: SourceCache; courtListenerToken?: string; now?: () => Date; timeoutMs?: number }`
  - `fetchJson(url, deps, init?) / fetchText(...)`: `SourceResult`; network error/timeout/5xx → `unavailable`; 404 → `not_found`; 429 → `rate_limited` with `retryAt`.
  - `capReporterSlug(reporter: string): string | null` ("U.S." → "us", "F.3d" → "f3d", "N.Y." → "ny", "S. Ct." → "s-ct"; unknown → null), plus `reporterIsInCap(reporter, volume): boolean`.
  - `interface CapCaseMeta { id: number; name: string; nameAbbreviation: string; decisionDate: string; court: { name: string; abbreviation: string }; jurisdiction: string; citations: { cite: string; type: string }[]; firstPage: number; lastPage: number; reporterSlug: string; volume: string; htmlPath: string }`
  - `getCapVolume(reporter, volume, deps): Promise<SourceResult<CapCaseMeta[]>>` (cached by `cap:vol:<slug>:<volume>`, 30 days)
  - `findCapCase(reporter, volume, page, deps): Promise<SourceResult<CapCaseMeta>>`: case whose `firstPage === page`; none → `not_found`.
  - `interface OpinionPage { page: number; text: string }`, `interface OpinionText { sourceId: string; sourceLabel: string; url: string; text: string; pages: OpinionPage[] | null; truncated: boolean }`
  - `parseCapHtml(html: string, firstPage: number): OpinionPage[]`: splits on `class="page-label">*N<` markers; text before the first marker belongs to `firstPage`; strips tags and footnote markup to plain text.
  - `getCapOpinion(meta: CapCaseMeta, deps): Promise<SourceResult<OpinionText>>`; `sourceId = "cap:<id>"`.

- [ ] **Step 1: Record fixtures** with `scripts/record-fixture.ts` for `https://static.case.law/us/347/CasesMetadata.json` and Brown's HTML. Check them in.
- [ ] **Step 2: Write failing tests**: `findCapCase("U.S.", "347", 483)` returns name containing "Brown" and `firstPage 483`; `findCapCase(..., 484)` → `not_found`; `parseCapHtml` puts "inherently unequal" on page 495; a fetch that throws → `{ ok: false, reason: "unavailable" }`; a 404 volume → `not_found`; the second `getCapVolume` call hits the cache (fetch called once); `capReporterSlug("F.3d") === "f3d"`, `capReporterSlug("Westlaw") === null`.
- [ ] **Step 3: Run** `pnpm --filter @spector/sources test`. Expected: FAIL.
- [ ] **Step 4: Implement.** Tests inject `fetch` that serves fixture files by URL.
- [ ] **Step 5: Run** tests and typecheck. Expected: PASS.
- [ ] **Step 6: Commit** `feat(sources): CAP client with page-aware opinion text and caching`.

### Task 3: CourtListener client and LoC overruled table

**Files:**
- Create: `packages/sources/src/courtlistener.ts`, `src/courts.ts`, `src/overruled.ts`, `data/loc-overruled.json`, `scripts/build-overruled.ts`
- Test: `packages/sources/test/courtlistener.test.ts`, `test/overruled.test.ts`, fixtures under `test/fixtures/courtlistener/`

**Interfaces:**
- Consumes: `SourceDeps`, `SourceResult`, `fetchJson` (Task 2).
- Produces:
  - `interface ClCluster { id: number; caseName: string; dateFiled: string; courtId: string; citations: string[]; absoluteUrl: string }`
  - `interface ClLookupHit { citation: string; normalized: string[]; start: number; end: number; status: 200 | 300 | 400 | 404 | 429; clusters: ClCluster[] }`
  - `lookupCitations(text: string, deps): Promise<SourceResult<ClLookupHit[]>>`: POST `https://www.courtlistener.com/api/rest/v4/citation-lookup/`, `Authorization: Token <token>`; chunks at 64,000 chars on whitespace and rebases offsets; missing token → `not_configured`; a 429 response returns `rate_limited` with `retryAt = wait_until`.
  - `searchCaseByName(q: { caseName: string; courtId?: string; year?: string }, deps): Promise<SourceResult<ClCluster[]>>` (`/search/?type=o`)
  - `getClOpinionText(clusterId: number, deps): Promise<SourceResult<OpinionText>>`: prefers `html_with_citations`; `pages: null`; `sourceId = "cl:<clusterId>"`.
  - `interface TreatmentSnippet { citingCaseName: string; citingCite: string; dateFiled: string; snippet: string; url: string }`
  - `findNegativeTreatment(clusterId: number, deps): Promise<SourceResult<TreatmentSnippet[]>>`: search for opinions citing the cluster with negative language (`overruled OR abrogated OR "no longer good law" OR disapproved OR superseded`). **Before coding, verify the query shape against the live docs** (`cites:` operator or `opinions-cited` + text search). Record the response as a fixture and note the verified shape in a comment.
  - `courtInfo(courtId: string): { name: string; federal: boolean; jurisdiction: string }` in `courts.ts` (federal = `scotus`, circuits `ca1…ca11, cadc, cafc`, district/bankruptcy ids by suffix `d`/`b` per CourtListener's federal list; unknown → `{ federal: false }`).
  - `overruledBy(usCite: string): { overruledBy: string; year: number } | null`, plus `OVERRULED_RETRIEVED_ON: string` (from `data/loc-overruled.json`, built by `scripts/build-overruled.ts` from the Congress.gov "Table of Supreme Court Decisions Overruled by Subsequent Decisions").

- [ ] **Step 1: Record fixtures** with `COURTLISTENER_API_TOKEN` from `vercel env pull` into a git-ignored `.env.local`. Record a lookup over a short brief containing Brown, a fake `925 F.3d 1339` and an unknown reporter, one search response and one treatment search. Strip the token from recorded headers.
- [ ] **Step 2: Build** `data/loc-overruled.json` with `scripts/build-overruled.ts`. Commit it with its retrieval date.
- [ ] **Step 3: Write failing tests**: lookup maps 200/404/400 statuses and offsets; text over 64k is split into 2 requests with rebased offsets; 429 → `rate_limited` with `retryAt`; no token → `not_configured`; `courtInfo("ca9").federal === true`, `courtInfo("ny").federal === false`; `overruledBy("163 U.S. 537")` names Brown (Plessy); `overruledBy("347 U.S. 483") === null`.
- [ ] **Step 4: Run** tests. Expected: FAIL.
- [ ] **Step 5: Implement.**
- [ ] **Step 6: Run** tests and typecheck. Expected: PASS.
- [ ] **Step 7: Commit** `feat(sources): CourtListener lookup, search, treatment and LoC overruled table`.

### Task 4: Verify service extensions

**Files:**
- Modify: `services/verify/pyproject.toml` (add `pypdf`, `python-docx`), `src/spector_verify/app.py`, `extract.py`, `quotes.py`
- Create: `src/spector_verify/documents.py`
- Test: `tests/test_documents.py`, `tests/test_extract_api.py`, `tests/test_quotes.py`; fixtures `tests/fixtures/brief.pdf`, `brief.docx`, `scanned.pdf` (generated in the test with pypdf/python-docx where possible)

**Interfaces:**
- Produces:
  - `POST /v1/documents/text` (multipart `file`, max 4 MB) → `{ text: str, pages: int | None, kind: "pdf" | "docx" | "txt" }`. A PDF with no extractable text → 422 `{"detail": "This PDF has no text layer. Scanned documents aren't supported yet."}`. Other types → 415.
  - `ExtractedCitation` gains `id: str` (`c<index>`), `resolves_to: str | None` (id of the full citation an `Id.`/short/supra cite refers to; via eyecite `resolve_citations`).
  - `POST /v1/quotes/match` accepts optional `pages: list[{page: int, text: str}]` instead of `source_text`; `QuoteMatch` gains `page: int | None` (start page) and `end_page: int | None`.

- [ ] **Step 1: Write failing tests**: `test_pdf_text_extracted`, `test_docx_text_extracted`, `test_scanned_pdf_is_422_with_message`, `test_unsupported_type_is_415`, `test_resolves_id_and_short_cites` (doc with Brown full cite, then `Id. at 495`, then `Brown, 347 U.S. at 494`: both resolve to the full cite's id), `test_quote_match_returns_page` (quote on page 495 of a 2-page input), `test_quote_spanning_pages_reports_both`.
- [ ] **Step 2: Run** `pnpm verify:test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Match against pages by concatenating them with recorded offsets, then mapping the match start/end back to pages.
- [ ] **Step 4: Run** `pnpm verify:test && cd services/verify && uv run ruff check src tests && uv run ruff format --check src tests`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(verify): document text, short-cite resolution, page-aware quote match`.

**Milestone 1 gate:** run the full check suite. Expected: all green.

---

## Milestone 2: Checks, pipeline, evals

### Task 5: Citation context and verify client

**Files:**
- Create: `packages/brain/src/citecheck/context.ts`, `citecheck/verify-client.ts`, `citecheck/types.ts`, `citecheck/index.ts`
- Modify: `packages/brain/src/index.ts` (export `./citecheck`), `packages/brain/package.json` (add `@spector/sources`)
- Test: `packages/brain/test/citecheck-context.test.ts`

**Interfaces:**
- Produces:
  - `interface FoundCitation { id: string; rawText: string; fullText: string; span: {start: number; end: number}; fullSpan: {start: number; end: number}; authorityKind: "case" | "statute" | "record" | "other"; resolvesTo: string | null; volume?: string; reporter?: string; page?: string; pinCite?: string; caseName?: string; year?: string; court?: string; proposition: string | null; quotedText: string | null }`
  - `citationContext(doc: string, fullSpan: {start, end}): { proposition: string | null; quotedText: string | null }`. Heuristic (document it in a comment): the proposition is the text of the sentence containing the citation, before the citation, with leading signals (`See`, `See also`, `Cf.`, `Accord`, `E.g.,`) removed. If that is empty (a citation sentence), use the previous sentence. Sentence ends are `.`/`?`/`!` not inside reporter abbreviations (use a protected-abbreviation list: `U.S.`, `F.`, `So.`, `v.`, `Co.`, `Inc.`, `Cir.`, `Ct.`, `App.`, `Supp.`, `No.`, `Id.`). The quote is the last `"…"` / `“…”` span in the proposition (quotes in the proposition text only).
  - `interface VerifyClient { extract(text): Promise<FoundCitationRaw[]>; documentText(file: Blob, name: string): Promise<{ text: string; kind: string }>; matchQuote(quote: string, pages: OpinionPage[] | null, text: string): Promise<{ status: "exact" | "exact_with_alterations" | "mismatch" | "not_found"; page: number | null; endPage: number | null; matchedText: string | null; diff: string | null }> }`, `createVerifyClient({ url, key, fetch })`: sends `x-spector-internal-key`; network failure throws `VerifyUnavailableError`.

- [ ] **Step 1: Write failing tests** with exact strings: (a) `Segregation in public schools is inherently unequal. Brown v. Bd. of Educ., 347 U.S. 483, 495 (1954).` → proposition `Segregation in public schools is inherently unequal.`; (b) `The Court held that "separate educational facilities are inherently unequal." Brown, 347 U.S. at 495.` → quote `separate educational facilities are inherently unequal.`; (c) `See Brown v. …` mid-sentence → signal stripped; (d) an abbreviation-heavy sentence isn't split at `U.S.`.
- [ ] **Step 2: Run** `pnpm --filter @spector/brain test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): citation context extraction and verify client`.

### Task 6: Find and look up stages

**Files:**
- Create: `packages/brain/src/citecheck/find.ts`, `citecheck/lookup.ts`
- Test: `packages/brain/test/citecheck-lookup.test.ts`

**Interfaces:**
- Consumes: `VerifyClient.extract`, `citationContext` (Task 5); `lookupCitations`, `findCapCase`, `searchCaseByName`, `courtInfo`, `reporterIsInCap` (Tasks 2–3).
- Produces:
  - `findCitations(text: string, verify: VerifyClient): Promise<FoundCitation[]>`: maps `case`→`case`, `law`→`statute`, record cites (`R. at`, `ECF No.`) → `record`, short/id/supra → `case` with `resolvesTo`; short forms inherit the full cite's volume/reporter/page/caseName.
  - `interface ResolvedCase { sourceId: string; label: string; name: string; courtId: string; courtName: string; federal: boolean; decisionDate: string; year: string; firstPage: number | null; lastPage: number | null; cap: CapCaseMeta | null; clusterId: number | null }`
  - `type LookupOutcome = { kind: "found"; case: ResolvedCase; via: "courtlistener" | "cap" | "name_search" } | { kind: "absent"; asked: Array<"CourtListener" | "the Caselaw Access Project">; unpublishedHint: boolean } | { kind: "uncertain"; reason: string }`
  - `lookUpAll(text: string, citations: FoundCitation[], deps: SourceDeps): Promise<Record<string, LookupOutcome>>`: one CourtListener lookup for the text; CAP per distinct reporter volume; name search for 400/unknown-reporter/neutral cites; short forms reuse their full cite's outcome. Rules (spec §6.2 step 3): `absent` only when every source that covers the reporter answered successfully without the case; any `unavailable`/`rate_limited`/`not_configured`/300 → `uncertain`.

- [ ] **Step 1: Write failing tests** (stub `SourceDeps.fetch` with fixtures): Brown → `found` via CAP and CourtListener; `925 F.3d 1339` (CL 404, CAP volume in range, absent) → `absent` naming both sources; CourtListener 503 → `uncertain`; CL 300 → `uncertain`; unknown reporter with no name-search match → `absent` with `unpublishedHint: true`; `Id. at 495` reuses Brown's outcome with no extra fetch.
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): find and look-up stages with the existence rule`.

### Task 7: Code checks (existence, metadata, pin cite, quote)

**Files:**
- Create: `packages/brain/src/citecheck/checks/existence.ts`, `metadata.ts`, `pin-cite.ts`, `quote.ts`, `names.ts`
- Test: `packages/brain/test/citecheck-code-checks.test.ts`

**Interfaces:**
- Consumes: `LookupOutcome`, `ResolvedCase`, `FoundCitation`, `VerifyClient.matchQuote`, `OpinionText`.
- Produces (all `performedBy: "code"`, returning core `CheckResult`):
  - `existenceCheck(o: LookupOutcome): CheckResult`: found → pass (`"Found in <source label>"`); absent → fail with the spec's exact copy (unpublished copy when `unpublishedHint`); uncertain → uncertain with `o.reason`.
  - `metadataCheck(c: FoundCitation, rc: ResolvedCase): CheckResult`: party names compared with `normalizeCaseName` (lowercase, strip punctuation, expand/contract `Bd.`/`Board`, `Educ.`/`Education`, `Co.`, `Inc.`, `R.R.`, drop `et al.`; pass when the brief's first party token set ⊆ source's); wrong year or court → fail stating what the source says; name or year missing in the brief → pass on what's present, but if nothing comparable, `uncertain`.
  - `pinCiteCheck(c, rc, quotePage: number | null, hasPages: boolean): CheckResult`: no pin → `not_applicable`; pin outside `[firstPage, lastPage]` → fail; quote present and `quotePage` ≠ pin (and not spanning) → fail "The quote is on page N, not M"; `!hasPages` → `out_of_coverage` "Page numbers aren't available for this opinion's text"; else pass.
  - `quoteCheck(c, opinion, verify): Promise<{ result: CheckResult; page: number | null }>`: no quote → `not_applicable`; exact/with alterations → pass with `evidenceText`; mismatch → fail with `evidenceText` = matched text and `diff`; not_found → fail "This quote doesn't appear in the opinion"; `VerifyUnavailableError` → uncertain.

- [ ] **Step 1: Write failing tests**, including: `existence: unavailable source → uncertain` (Review Focus 1); absent copy is exactly the spec string; metadata fails on `(1955)` for Brown with "The source says 1954"; pin 600 for Brown → fail; quote on 495 with pin 494 → fail; one-word misquote → fail with diff; verify down → uncertain.
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): existence, metadata, pin cite and quote checks`.

### Task 8: Model checks (support, treatment) and prompts

**Files:**
- Create: `packages/brain/src/citecheck/prompts/{support.ts,treatment.ts,VERSIONS.md}`, `citecheck/checks/support.ts`, `citecheck/checks/treatment.ts`
- Modify: `packages/brain/src/profiles.ts` (add `FIXED_ROLES.treatmentClassifier = { provider: "anthropic", model: PROVIDER_MODELS.haiku, effort: "low" }`)
- Test: `packages/brain/test/citecheck-model-checks.test.ts` (mock `StructuredModel`)

**Interfaces:**
- Consumes: `propositionSupportCheck`, `EvidenceLedger`, `ClaimAudit`, `FIXED_ROLES`, `StructuredModel`, `buildSystemLayers` pattern; `overruledBy`, `findNegativeTreatment`, `OVERRULED_RETRIEVED_ON`.
- Produces:
  - `SUPPORT_PROMPT_VERSION`, `TREATMENT_PROMPT_VERSION` constants (bump + note in `VERSIONS.md` on any change).
  - `supportCheck(c: FoundCitation, opinion: OpinionText, model: StructuredModel, opts: { tiebreakAlways: boolean }): Promise<CheckResult>`: no proposition → `uncertain` "Couldn't tell what point this citation supports"; ledger with one passage (`<sourceId>:full`, opinion text capped at 400,000 chars); auditor (`FIXED_ROLES.auditor`) returns `ClaimAudit` (`claimId: c.id`); tie-breaker (`FIXED_ROLES.tiebreaker`) when the verdict ≠ `supported` or `tiebreakAlways`; result via `propositionSupportCheck`; truncated + fail → uncertain; `BrainError` → uncertain "The support review couldn't finish".
  - `const TreatmentLabel = z.object({ treatment: z.enum(["negative", "neutral", "unclear"]), reason: z.string() })`
  - `treatmentCheck(rc: ResolvedCase, deps: { sources: SourceDeps; model: StructuredModel; today: string }): Promise<{ result: CheckResult; retryAt?: string }>`: `courtId === "scotus"` → LoC table (hit → warn "Overruled by X (YEAR)"; miss → also run the CourtListener search); non-federal → `out_of_coverage` with the spec copy; federal → `findNegativeTreatment`, classify each snippet (max 10) with `treatmentClassifier`; any negative → warn naming the case; unclear only → uncertain; none → pass `No negative treatment found (as of <today>)`; `rate_limited` → return `retryAt` (caller decides to wait); `unavailable`/`not_configured` → `out_of_coverage` with reason. Never `pass` on a failed lookup.
  - Prompts wrap opinion text and snippets as data (`<opinion>`, `<snippet>`, with the ledger's escaping) and use the existing layering (Constitution → role → identity → mode=work).

- [ ] **Step 1: Write failing tests**: auditor supported with a quote present in the opinion → pass; auditor `partially_supported` triggers the tie-breaker; disagreement → uncertain; auditor quote absent from the opinion → uncertain; `tiebreakAlways` calls the tie-breaker even on supported; Plessy → warn "Overruled by Brown v. Board of Education"; NY court → out_of_coverage with the exact copy; treatment lookup unavailable → out_of_coverage, never pass; rate-limited → `retryAt` set; pass reason contains `(as of 2026-12-05)` for `today = "2026-12-05"`; no provider name appears in any `reason` (`findIdentityLeaks` empty).
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): support and treatment checks with versioned prompts`.

### Task 9: Emitter continuation and run stages

**Files:**
- Modify: `packages/brain/src/events.ts` (`RunEmitter` constructor option `startSeq?: number`; getter `nextSeq: number`)
- Create: `packages/brain/src/citecheck/stages.ts`, `citecheck/pipeline.ts`
- Test: `packages/brain/test/citecheck-pipeline.test.ts`

**Interfaces:**
- Consumes: everything in Tasks 5–8.
- Produces:
  - `interface CiteCheckDeps { sources: SourceDeps; verify: VerifyClient; model: StructuredModel; spectorModel: SpectorModelId; maxCitations: number; today: string }`
  - `interface CitationWork { citation: FoundCitation; lookup: LookupOutcome | null }` (null for non-case or over-cap)
  - Stage functions (each takes an emitter and is safe to re-run):
    - `stageStart(emitter, input: { documentName: string; spectorModel: SpectorModelId; citationLimit: number })`
    - `stageFind(emitter, text, deps): Promise<FoundCitation[]>`: emits `read_document` + `find_citations` steps and one `citation_extracted` per citation (with context fields). Citations past `maxCitations` and non-case citations get `check_completed` for all six kinds as `out_of_coverage` and `badge_assigned` `out_of_coverage` right away, reasons "Not checked: this run's limit is 150 citations" / "Statutes and record cites aren't checked yet".
    - `stageLookUp(emitter, text, citations, deps): Promise<Record<string, LookupOutcome>>`: emits `look_up` step and `source_opened` for found cases.
    - `stageCheckBatch(emitter, work: CitationWork[], deps): Promise<{ pendingTreatment: Array<{ id: string; retryAt: string }> }>`: up to 4 concurrently; per citation: existence → if not found, the other five are `out_of_coverage` "Skipped because the case wasn't found" (badge stays red via existence) → else get opinion (CAP, else CourtListener) → metadata, quote (emit `passage_matched` with page), pin cite, support, treatment; emit each `check_completed`; when treatment isn't pending, `decideBadge` → `badge_assigned`.
    - `stageTreatment(emitter, ids, deps, finalAttempt: boolean)`: re-runs treatment for pending ids; on `finalAttempt`, rate limit → `out_of_coverage` "Treatment couldn't be checked: the case database asked us to slow down"; then assigns badges.
    - `stageFinish(emitter, startedAt: number)`: emits `run_completed`.
  - `runCiteCheck(input: { runId: string; documentName: string; text: string }, deps, sinks: RunEventSink[]): Promise<RunEvent[]>`: the in-process orchestration used by evals and tests (waits for `retryAt` up to `SPECTOR_TREATMENT_WAIT_CAP_SECONDS` with `setTimeout`, in tests with fake timers). Any thrown error → `run_failed` with `publicErrorMessage`.

- [ ] **Step 1: Write failing tests** (fixture sources, stub verify, mock model): end-to-end on a 3-citation brief (Brown real, a fake, a misquote) yields badges verified/unverified/unverified-or-caution and `reduceRun` status `done`; `no case citations completes cleanly` (statute-only text → `run_completed`, statute badge out_of_coverage); `citation cap marks the rest not checked` (`maxCitations: 2` with 3 cites); `short cites reuse the full cite's lookup` (fetch call count); seqs are strictly increasing with no duplicates; `new RunEmitter(id, sinks, now, { startSeq: 10 })` starts at 10; no event payload contains a provider name.
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @spector/brain test && pnpm --filter @spector/brain typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(brain): cite-check stages and in-process pipeline`.

### Task 10: Eval schema, runners, fixtures and gate report

**Files:**
- Modify: `packages/evals/src/schema.ts` (`labelBasis`), `src/metrics.ts`, `src/cli.ts`, `package.json` (deps `@spector/brain`, `@spector/sources`; scripts `evals`, `evals:live`, `datasets:build`), root `package.json` (`evals:live`), `.github/workflows/ci.yml` (setup-uv + `uv sync` in the TypeScript job), `CLAUDE.md`, `docs/PLAN.md` §3.7 and the Phase 1 eval list
- Create: `packages/evals/src/runner.ts`, `src/fixture-model.ts`, `src/fixture-fetch.ts`, `src/verify-server.ts`, `src/report.ts`, `src/cost.ts`, `scripts/build-datasets.ts`, `datasets/cite-check.*.jsonl`, `fixtures/sources/**`, `reports/latest.json`, `reports/latest.md`
- Test: `packages/evals/src/runner.test.ts`, `src/metrics.test.ts`

**Interfaces:**
- Consumes: `runCiteCheck` (Task 9), source clients.
- Produces:
  - `LabelBasis = z.enum(["court_record", "official_table", "source_record", "constructed", "attorney", "law_student"])`; `CiteCheckCase` gains `labelBasis` (required) and category `"wrong_metadata"`.
  - `countsTowardGates(c: CiteCheckCase): boolean` (reviewed and basis in the list above; for `unsupported_proposition` only `attorney`/`law_student` make it non-provisional).
  - `briefFor(c: CiteCheckCase): string`: `<proposition> "<quote>" <citation>.` (pieces omitted when absent).
  - `runCases(cases, mode: "fixtures" | "live", opts): Promise<CiteCheckOutcome[]>`
  - Gate statuses: `"passed" | "failed" | "not_yet_measured" | "provisional" | "awaiting_live_run"`. Gates are exactly the spec's: fabricated recall ≥ 0.995, fabricated green = 0, real false-red ≤ 0.02, misquote ≥ 0.99, unsupported ≥ 0.90 (provisional / awaiting live run); overruled and wrong-metadata recall are reported, not gated.
  - `pnpm evals` exit rules (spec §7): exit 1 on any fabricated case shown green, on any dataset error, or on a regression vs `reports/latest.json` (a gate value moves the wrong way by more than one case); "not yet measured" never fails until milestone 4 flips `ENFORCE_GATES = true` in `report.ts`.
  - `scripts/build-datasets.ts` (independent code path: raw `fetch` against CAP bulk metadata and CourtListener, no `@spector/sources` imports): builds real (random CAP federal + state volumes), misquote (one word changed in a real quoted sentence), wrong_metadata (year ±1..3 or court swapped), fabricated (Mata v. Avianca list from the sanctions order with `court_record`; constructed volume/page shifts confirmed absent in CAP metadata and CourtListener lookup), negative_treatment (LoC table, `official_table`), unsupported (real proposition + unrelated real case, `constructed`). Sets `reviewed: true`, `reviewer: "construction-verified:<method>"`. Writes source fixtures the runner needs. Prints a 5% random spot-check list into the report.
  - `fixture-model.ts`: `FixtureModel implements StructuredModel`, answering each case per its construction (real/misquote/wrong_metadata/fabricated → `supported` with a real sentence from the opinion; unsupported → `unsupported`; treatment snippets per LoC truth).
  - `cost.ts`: `estimateLiveCost(cases): { usd: number; breakdown }` from token estimates × the published prices; `evals:live` prints the estimate and refuses to start above `EVALS_LIVE_BUDGET_USD` (default 25). It also refuses unless `EVALS_LIVE_CONFIRMED=yes` is set, which is only set after the owner approves in chat.

- [ ] **Step 1: Write failing tests**: `countsTowardGates` truth table; `briefFor` exact output; a gate with zero counted cases reports `not_yet_measured` and doesn't fail while `ENFORCE_GATES` is false; one fabricated case shown green fails the run; a regression vs a stored report fails; support gates report `awaiting_live_run` in fixture mode.
- [ ] **Step 2: Run** `pnpm --filter @spector/evals test`. Expected: FAIL.
- [ ] **Step 3: Implement** the runner, fixture model and fetch, verify-server launcher (`uv run uvicorn spector_verify.app:app --port <free>`, waits for `/health`), report writer.
- [ ] **Step 4: Run** `pnpm --filter @spector/evals datasets:build` (network: CAP is free; CourtListener uses the token within its limits). Spot-check 5 cases of each set by hand against the source and note them in `reports/latest.md`.
- [ ] **Step 5: Run** `pnpm evals`. Expected: report written; 0 fabricated green; exit 0.
- [ ] **Step 6: Amend** CLAUDE.md (label basis rule), PLAN.md §3.7 and the Phase 1 eval list (behavior evals move to Phase 3), per spec §2 and §7.
- [ ] **Step 7: Commit** `feat(evals): label basis, pipeline runners, fixtures and gate report`.

### Task 10b: Engine fixes found by the evals (added 2026-12-05, ruling R38)

**Why:** Task 10's first measurement found real engine bugs. Real citations shown red were 2.5% (limit 2%), and misquotes caught with a correct diff were 89% (target 99%). A wrong first page could also pass.

**Files:**
- Modify: `packages/brain/src/citecheck/find.ts` and `context.ts` (case names and quotes), `lookup.ts` (first page), `checks/metadata.ts` and `checks/names.ts` (court, name forms), `services/verify` (quotes that cross a page break).
- Test: the existing brain and verify test files, plus a regression case per bug in `packages/evals/datasets`.

**Fixes, one failing test each:**

1. **Wrong first page.** CourtListener resolves a page inside a case to that case: `309 U.S. 333` → Helvering v. Clifford, which starts at 331. If the cited first page is not the matched case's first page, metadata fails with "This case starts on page 331, not 333". Pin cites are unaffected.
2. **Apostrophes cut party names.** "Ass'n" must not become "Ass'".
3. **A capitalised phrase before the citation is absorbed into the plaintiff's name.** In "… Act. United States v. X", the name must start at "United States".
4. **"&" and "ex rel." cut case names short.** These now give amber; with the fix, the name and the proposition are kept whole.
5. **Case names containing quotation marks are read as quotes.**
6. **Quotes across a page break** in CAP page text fail, because footnotes sit at the end of each page and words split across pages aren't rejoined. Matching must:
   - skip the page-end footnote block and page markers inside a quote;
   - rejoin hyphenated or split words;
   - report the page the quote starts on and its end page.
7. **A swapped court is missed when CAP supplies the case** (9 of 10). Compare the brief's court with CAP's court and jurisdiction under ruling R23: compare only when both sides are known, and never fail an unknown court.
8. **Common case names fail on abbreviations** (Task 7 deferred list):
   - "INS v. Chadha": an all-caps acronym beats the abbreviation map;
   - "Natural Res. Def. Council": add `res` and `def`;
   - generic words are skipped when building initials, so "NRDC" matches "Natural Resources Defense Council, Inc.";
   - "AT&T";
   - a leading "Mr."

**Steps:**
- [ ] Step 1: Write a failing test for each fix above, using the evals' real failing cases where they exist.
- [ ] Step 2: Run the tests. Expected: FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `pnpm evals`. Expected:
  - real citations shown red ≤ 2%;
  - misquotes caught with a correct diff ≥ 99%;
  - 0 fabricated green, with the positive control still green;
  - no other gate worse.
- [ ] Step 5: Run the full check suite, then commit `fix(brain): first-page check, case-name parsing, cross-page quotes, court comparison`.

**Milestone 2 gate:** run the full check suite. Expected: all green.

---

## Milestone 3: Workflow, API, streaming, UI, audit fixes

### Task 11: Workflow and API routes

**Files:**
- Modify: `apps/web/package.json` (`workflow`, `@workflow/next`, `@spector/brain`, `@spector/sources`), `apps/web/next.config.ts` (`withWorkflow`), `apps/web/src/lib/env.ts` (new vars), `.env.example`
- Create: `apps/web/src/workflows/cite-check.ts`, `src/workflows/steps.ts`, `src/lib/checks-server.ts`, `src/app/api/checks/route.ts`, `src/app/api/checks/[runId]/stream/route.ts`
- Test: `apps/web/src/lib/checks-server.test.ts` (add vitest to `apps/web` if absent)

**Interfaces:**
- Consumes: stage functions (Task 9), `createVerifyClient`, `ModelRouter`.
- Produces:
  - Env: `SPECTOR_CHECKS_ENABLED` (`"true"|"false"`, default false), `SPECTOR_MAX_CITATIONS_PER_RUN` (150), `SPECTOR_DAILY_RUN_CAP` (50), `SPECTOR_TREATMENT_WAIT_CAP_SECONDS` (600).
  - `citeCheckWorkflow(input: { runId: string; documentName: string; text: string; spectorModel: SpectorModelId })` (`"use workflow"`): calls steps start → find → lookUp → batches of 4 → while pending treatment and waited < cap: `sleep(until)` then treatment step → finish. Each step builds a `RunEmitter` with `startSeq` and returns `nextSeq`; its sink writes JSON lines to `getWritable()` (and Supabase in Task 15).
  - `POST /api/checks`: JSON `{ text: string, spectorModel }` or multipart `{ file, spectorModel }` (≤ 4 MB → else 413 "Files up to 4 MB for now"). 404 when checks are disabled (the UI keeps the sample). Text extraction for files via the verify client (422 message passed through). Empty text → 400. Returns `{ runId }` (the workflow run id).
  - `GET /api/checks/[runId]/stream?from=N`: SSE; each message `id: <stream index>` and `data: <RunEvent JSON>`; honors `Last-Event-ID`; ends when the run ends.
  - `checksEnabled(env)`, `parseCheckRequest(req): Promise<{ ok: true; text; documentName } | { ok: false; status; message }>` in `checks-server.ts` (pure, testable).

- [ ] **Step 1: Read** `node_modules/workflow/docs/` (getting-started/next, foundations/streaming, api-reference/workflow-api/start, get-run) after installing, and note any API differences from this plan in the task's commit message.
- [ ] **Step 2: Write failing tests** for `parseCheckRequest`: 413 over 4 MB; 400 on empty text; disabled → 404; JSON text accepted with `documentName: "Pasted text"`.
- [ ] **Step 3: Run** tests. Expected: FAIL.
- [ ] **Step 4: Implement** the workflow, steps and routes.
- [ ] **Step 5: Smoke-test locally**: `pnpm verify:dev` + `pnpm dev` with `SPECTOR_CHECKS_ENABLED=true`, POST a 3-citation brief, read the stream with `curl -N`, confirm events through `run_completed`. Reconnect with `?from=5` and confirm it resumes.
- [ ] **Step 6: Run** web lint, typecheck and tests. Expected: PASS.
- [ ] **Step 7: Commit** `feat(web): cite-check workflow, start and stream routes`.

### Task 12: Live run client and document flow

**Files:**
- Create: `apps/web/src/lib/use-run-stream.ts`, `src/lib/merge-events.ts`, `src/components/document-card.tsx`, `src/components/run-summary.tsx`
- Modify: `apps/web/src/components/app-shell.tsx`, `run-panel.tsx`, `prompt-pill.tsx`, `check-list.tsx`, `verification-strip.tsx`
- Test: `apps/web/src/lib/merge-events.test.ts`

**Interfaces:**
- Consumes: `runSummary`, `displayCitations`, `decidingReason`, `isPartlyVerified` (Task 1); the routes (Task 11).
- Produces:
  - `mergeEvents(existing: RunEvent[], incoming: RunEvent[]): RunEvent[]`: dedupe by `seq`, keep order.
  - `useRunStream(runId: string | null): { events: RunEvent[]; connection: "connecting" | "open" | "closed" | "error"; retry: () => void }` (EventSource; resumes with `Last-Event-ID`).
  - `RunPanel` accepts `source: "sample" | "live"`. Status reads "Checking · 12 of 30 checked" while live and "Sample" for the recording (audit 9). Rows come from `displayCitations`; collapsed rows show `decidingReason` (audit 7–8); the as-of date shows on verified rows (audit 2).
  - App shell flow: Check action / paste offer / uploaded file → `POST /api/checks` → document card (name, size, found count) + strip → panel opens on the live run → `RunSummary` with problems listed, each opening its row. Failed run → plain message + Retry; partial results stay, labeled incomplete. Checks disabled (404) → current sample notice. Typed questions → "Answers aren't open yet" + "Check N citations" when `countCitations(text) > 0` (audit 4).

- [ ] **Step 1: Write failing tests**: `mergeEvents dedupes by seq` (Review Focus 5), keeps seq order across out-of-order batches.
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify in the browser** (dev server): paste a brief, watch rows stream in found order, problems sort to the top when done, refresh mid-run and confirm no duplicate rows; phone width at 390px.
- [ ] **Step 5: Run** web lint, typecheck and tests. Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): live cite-check runs in the panel with summary and retry`.

### Task 13: Remaining audit fixes

**Files:**
- Modify: `apps/web/src/components/trust-badge.tsx`, `prompt-pill.tsx`, `pill-menus.tsx`, `live-panel.tsx`, `app-shell.tsx`, `left-rail.tsx`, `greeting.tsx`, `apps/web/src/lib/sample-run.ts`, `packages/core/src/spector-models.ts` (copy only), `packages/core/src/ui-logic.test.ts`

**Interfaces:** UI only; no new exports.

Fixes (spec §9 numbers): 3 badge label "Needs review" everywhere (badge, filters, strip, descriptions); 5 action chips follow the Learn/Work switch; 6 "Check citations" chip sets the action and shows an inline "Upload a file" link, no auto file picker; 10 model menu `max-h` = available height and scrolls; 11 phone panel opens at about 70% height and filter pills scroll in one row; 12 notices sit directly under the pill in reserved space (no layout shift); 13 rail hides unbuilt items ("Courses & Matters", "Case Vault"); 14 jurisdiction dot only when inferred, default reads as a default; 15 no "Welcome" flash (render greeting on the server or reserve space with no placeholder text), locked Pro models say "Coming with Pro" and aren't clickable, Learn copy says "before you rely on it"; 16 "Partly verified" label for grey citations that pass `isPartlyVerified`; 17 upload copy "PDF, Word or text file, up to 4 MB"; sample copy "Fix the quote before you rely on it".

- [ ] **Step 1: Write failing tests** in `ui-logic.test.ts` for the pure pieces: badge label map has "Needs review" and no "Check"; `VERIFICATION_NOTICE`/model copy has "Coming with Pro"; no "photo" in upload copy constants (move the copy into an exported constant `UPLOAD_HINT`).
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement** all fixes.
- [ ] **Step 4: Verify in the browser** at 1280px and 390px: each fix, light and dark mode; no layout shift when a notice appears.
- [ ] **Step 5: Run** web lint, typecheck and tests. Expected: PASS.
- [ ] **Step 6: Commit** `fix(web): UI/UX audit fixes`.

**Milestone 3 gate:** run the full check suite. Expected: all green.

---

## Milestone 4: Persistence, deployment, final gate report

### Task 14: Phase 1 migration

**Files:**
- Create: `supabase/migrations/20261206000000_phase1_checks.sql`
- Modify: `packages/db/test/rls.test.ts`

**Interfaces:**
- Produces:
  - `workspaces.kind` accepts `'internal'`; `workspaces.created_by` nullable only when `kind = 'internal'` (check constraint); at most one internal workspace (unique partial index); seed the internal workspace named "Spector team".
  - `verification_runs.created_by` nullable only for runs in the internal workspace (trigger or check via function).
  - `public.source_lookups (key text primary key, result jsonb not null, fetched_at timestamptz not null default now())`, RLS on, `select` for `authenticated`, no user writes (service role only).
- Read `supabase/migrations/20261204000000_foundation.sql` workspace and run definitions first; keep existing policies intact.

- [ ] **Step 1: Write failing tests**: signed-in users can't read internal-workspace runs; `created_by` null is rejected for runs in a personal workspace; a second internal workspace is rejected; `source_lookups`: anon can't read, authenticated can read but not insert; the covering-index test still passes.
- [ ] **Step 2: Run** `pnpm --filter @spector/db test`. Expected: FAIL.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** tests, then `supabase db push --dry-run`. Expected: PASS; dry run lists only this file.
- [ ] **Step 5: Commit** `feat(db): internal workspace, system runs and source lookup cache`.

### Task 15: Supabase sink, source cache and daily cap

**Files:**
- Modify: `apps/web/package.json` (`@supabase/supabase-js`), `src/workflows/steps.ts`, `src/app/api/checks/route.ts`
- Create: `apps/web/src/lib/db.ts`, `src/lib/supabase-sink.ts`, `src/lib/supabase-cache.ts`
- Test: `apps/web/src/lib/supabase-sink.test.ts` (fake client)

**Interfaces:**
- Produces:
  - `serverDb(): SupabaseClient | null` (secret key; null when unset).
  - `SupabaseSink implements RunEventSink`: inserts `run_events` (`on conflict (run_id, seq) do nothing`); on `run_started` upserts `verification_runs` in the internal workspace with `spector_model`; on `badge_assigned` writes `citations` + `check_results` from the citation's accumulated checks.
  - `SupabaseCache implements SourceCache` over `source_lookups`.
  - Daily cap: `POST /api/checks` counts today's internal-workspace runs and returns 429 "Today's check limit is reached" past `SPECTOR_DAILY_RUN_CAP`.

- [ ] **Step 1: Write failing tests**: duplicate seq is ignored; a provider name never appears in any written row (scan the fake client's inserts); the cap returns 429 at the limit.
- [ ] **Step 2: Run** tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Apply** the migration with `supabase db push`, then run the Supabase security advisors. Expected: no findings.
- [ ] **Step 5: Run** web tests. Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): persist runs and cache lookups in Supabase`.

### Task 16: Deploy and final gate report

**Files:**
- Create: `services/verify/vercel.json` (or the entrypoint Vercel's FastAPI detection needs; check Vercel's Python docs first)
- Modify: `packages/evals/src/report.ts` (`ENFORCE_GATES = true`), `packages/evals/reports/latest.*`, `docs/superpowers/specs/...design.md` status line

- [ ] **Step 1: Create** the Vercel project `spector-verify` (root `services/verify`, region pdx1) and deploy a preview. Set `SPECTOR_ENV=production`. The owner adds `SPECTOR_VERIFY_KEY` there (secret value; Claude doesn't read or copy it). Check `GET /health` → `{"status":"ok"}` and that `/v1/extract` without the key → 401.
- [ ] **Step 2: Set** `SPECTOR_VERIFY_URL` on the web project (all environments) and `SPECTOR_CHECKS_ENABLED=true` for Preview and Development only.
- [ ] **Step 3: Push** the branch and open the PR (the owner already asked to proceed; still confirm before pushing). On the preview: run one real check of a 3-citation brief end to end and confirm rows, the summary and the Supabase rows.
- [ ] **Step 4: Flip** `ENFORCE_GATES = true`; run `pnpm evals`. Expected: fabricated ≥ 99.5% caught, 0 green; real false-red ≤ 2%; misquote ≥ 99%; support "awaiting live run". A failed gate is reported as failed, not tuned away.
- [ ] **Step 5: Run** the full check suite. Expected: all green.
- [ ] **Step 6: Commit** `chore: deploy verify service, enforce Phase 1 gates`. Live evals wait for the owner's yes ($25 cap).
