# CR. Case Review: a verified, source-linked case file

Status: **Slices 1 and 2 approved 2026-12-20 and being finished (what's left is listed under §3); Slices 3 to 5 wait for the owner** · Written 2026-12-13 · Sources: *Understanding Lawyers: Master Research and Build Blueprint* (Parts 1 + 2, 2026-12-10) and its fact check, [research/lawyer-blueprint-fact-check.md](../research/lawyer-blueprint-fact-check.md)

**Where this sits.** Slices 1 and 2 are **track D, the defensible core** (PLAN.md §0). Every module uses them, Verify and chat first. Slices 3 to 5 are Case Review itself, starting with personal injury.

This phase turns the blueprint's Stage 1 ("sourced case review") into Spector work. A firm uploads a matter's records. Spector reports the pages it could not read, builds a chronology and a provider list with a source for every line, and raises findings marked **missing**, **inconsistent** or **unverified**. The attorney confirms them, dismisses them or leaves them open. New records challenge verified facts. They never overwrite them.

**Evidence warning.** Every blueprint finding comes from one fictional composite persona: a plaintiff-side personal-injury attorney at a 2-to-10-lawyer firm. None of its numbers are measured. Slices 1 and 2 are foundations that Spector needs whatever the research turns out to say. Slice 3 onward starts only after the validation in §6 has begun. The fact check confirmed the blueprint's legal claims and its outline of personal-injury work. It found the persona's numbers unproven, and found its main blind spot is the competition (§1b).

---

## 1. What the blueprint asks for, against what Spector already has

| Blueprint need | Spector today | Gap |
|---|---|---|
| Every statement traces to a passage (R1, R20) | Evidence Ledger, `Passage` (`packages/core/src/legal.ts`): page and paragraph, but no character span and no stored file. Composer is bound to passage ids | Spans (file, page, char start/end) on evidence files, plus links that still open when pasted elsewhere |
| "Cannot establish" is a valid answer (R8) | `insufficientEvidence` in `packages/brain/src/contracts.ts`; "What I couldn't verify" | Reuse as is |
| Code checks before model judgment | Cite-check engine, quote matching in `services/verify` | Reuse the quote matcher to prove each extracted quote sits at its span |
| Attorney approves facts; provenance fixed (R22, R23) | `matter_facts`: approved_by, source quote, provenance frozen on insert (`20261223001300`) | Fact types (verified, client-reported, attorney interpretation, unresolved), version history, corrections, "challenged by" links |
| Matter-level isolation, audit log (§11, R28) | Walls (`private.can_see_linked`), RLS on every table, `audit_events`, `ai_runs` | Reuse. Every new table follows the same wall |
| Store originals, immutable | **Choice 5: document text is not stored.** One chat document at a time, held by the provider's Files API | **A matter evidence store**: private storage, SHA-256, no update path, deletion workflow |
| Medical-record productions run to hundreds of pages, often scanned faxes | Uploads capped at 4 MB (Vercel request limit). Text layer only, **no OCR** | Direct-to-storage upload, page-level extraction, OCR, a quality report (R33) |
| Chronology, providers, events (R2, R3) | Nothing | New |
| Missing / inconsistent / unverified findings, five missing states, ranked alerts (R4 to R8, R21, R25, R26) | Nothing | New |
| Assistant vs. attorney permissions (§7, R36) | Roles: owner, admin, attorney, paralegal, staff, billing | Map: paralegal/staff hold assistant authority. Attorney approves |
| Case theory, drafting, negotiation, discovery (R27, R29 to R35) | Nothing specific (M4 Docs exists for drafting) | Later phases, not planned here |

**Already aligned:** Spector's rule ("the model is a reasoner, never a source"), "fail loud" and "uncertain rounds down" match the persona's stated requirements almost word for word. The Brain's design is the right base. What is missing is the evidence layer underneath it.

## 1b. What the fact check changed

- **The category is crowded.** EvenUp (valued at $2B+), Eve ($1B+), Supio ($91M raised) and Filevine's built-in MedChron already sell source-linked chronologies, missing-record and treatment-gap flags, and demand letters. Filevine already regenerates a chronology using the user's corrections. Incumbents back their accuracy with human reviewers.
- **The gap is trust.** No competitor publicly markets four things, so Case Review is built around them:
  - a report of unreadable pages;
  - a missing, inconsistent or unverified status on every finding, with a reason;
  - corrections that are hard constraints on every re-run, with an audit trail;
  - alerts ranked by importance, under a per-matter budget.

  This is based on marketing pages only, so demos come before Slice 3 (§6).
- **Pricing.** Firms pay about $275–$800+ per case for chronologies today. The persona's "$50–$250 a month" is not the price range. Price per case file or per check (PLAN.md §0).
- **Staffing.** PI firms carry more staff than the persona's "one assistant": vendor guidance is 40–60 litigated cases or 80–120 pre-suit files per paralegal. The assistant is the daily user, so design for several.
- **Demand timing** follows the client reaching maximum medical improvement, not a set month.
- **Verification time** (85 vs. 210 minutes): no independent benchmark exists. Measure it in the pilot.
- **Integrations are gated by vendors that compete with Spector.**
  - Clio and Smokeball are open: OAuth2 and webhooks. Clio caps each app at 3 requests per second across all firms, so syncs are queued and driven by webhooks.
  - Filevine needs a partner setup. MyCase and CASEpeer open their APIs only on the top plan. SmartAdvocate charges $5,000 plus $1,000 per firm.
  - No vendor limits access to particular matters, so read-only access and approval before any write are Spector's to enforce.
  - Clio comes first.

---

## 2. Calls this plan makes (the owner can overturn any of them)

1. **Evidence files are a new store, separate from M4 `documents`.** `documents` holds what the firm writes. `evidence_files` holds what the firm receives. They have different rules: originals are immutable, have a hash, a page model and a quality status.
2. **Choice 5 is reversed for matter evidence only.** Chat attachments keep today's rule. Evidence text is stored per page, behind the matter wall, encrypted at rest (Supabase default), with a retention and deletion policy shown before the first upload (§11 of the blueprint).
3. **Upload goes straight to Supabase Storage through a signed upload URL** (private bucket, path `workspace/matter/file-sha256`), so the 4.5 MB function limit no longer applies. Cap: 200 MB and 3,000 pages per file to start.
4. **OCR runs on image-only and low-density pages only**, using Claude vision through `packages/brain/src/providers/anthropic.ts` (no new vendor, ZDR terms, Messages API only, so it stays eligible under Anthropic's HIPAA setup). Any page whose OCR text the model marks low-confidence is **flagged, never summarized**. A model's own confidence is not trusted alone: on degraded pages, vision models write fluent but wrong text. A page is also flagged when it shows little text, when image-quality signals are poor, or when a second reading disagrees. A dedicated OCR engine is the fallback if evals show it reads better or costs less. Decision for the owner: see §7.
5. **Extraction model:** Haiku 5.5 for page classification (clinical / billing / other, provider header). Sonnet 5.5 for event extraction with structured outputs. Both go through `profiles.ts` with an eval run, per CLAUDE.md. Opus only for findings that need judgment (inconsistency explanations).
6. **Code checks every span.** An extracted event is kept only if its quote matches the stored page text at the claimed offsets (normalized whitespace, the verify service's matcher). A failed match drops the event and logs it. It never shows up as a finding.
7. **First practice area: personal injury medical records**, as the blueprint says. The models are general (a file, a page, a span, an event, a finding). Only the extraction prompts and the reference sets are PI-specific.
8. **Migrations** sort after `20261223002100` (the newest file on `origin/main` on 2026-12-13). Days `20261220` and `20261221` stay reserved for M3 and M5.

---

## 3. Slices

Each slice ends with working software, its own tests, and one review (as in `m3-m5-start-here.md`). Slice 1 is written task by task. Later slices are outlines, expanded into tasks before each one starts.

**Where Slices 1 and 2 stand (2026-12-29).** Most of both shipped as track D's slices (D4 to D6 in [handoff.md](handoff.md)). What was left, in three parts:

1. **What's kept, and a second reading.** The Records tab says what Spector keeps, who can open it and what removing does. A record that couldn't be read, or pages left unread while the client declined AI use, can be read again. Built.
2. **The passage on the page's image, and the page number printed on it**, for PDFs with a text layer. A scan says why its passage is marked only in the text. Built: both are read from the original when the page is opened (`services/verify/src/spector_verify/places.py`), so nothing new was stored. The number has its own place since `20261228001587`.
3. **Deleting a closed matter's records for good** (§5, "Matter closure"). Waits for the owner to say how it starts. Nothing does it today, so the notice on the Records tab doesn't promise it.

Beside them, and built: **typing in a page nobody could read.** Somebody who works on the matter types what the page says; its history keeps who and when, and wherever the text is quoted it says that a person typed it.

And **the number printed on a page, in its citation.** It's kept with the page as the page is read, or when a page read earlier is opened. Chat, the Defense Report, a copied citation, the citations' spreadsheet file and the review tables give it after the file's page. The model isn't told it. A citation made before the number was known gets it wherever it's drawn from the record; text that was already copied or exported stays as it is.

The Defense Report for a draft and the citation mark in Docs are on the AI owner's list.

### Slice 1. Evidence store, ingestion and the quality report (R33, base of R20)

**What you can do at the end:** open a matter, go to **Records**, drop in a 400-page PDF of mixed text and scanned pages. Watch it process. Get a report: pages read, pages OCR'd, pages flagged (with the reason: image-only with low OCR confidence, rotated, blank, duplicate of page N, likely second provider in one file). Open any page side by side, image and text. A walled colleague sees nothing, not even the file count.

| # | Task | Files | Tests |
|---|---|---|---|
| 1.1 | `evidence_files` (matter, name, sha256, bytes, page_count, kind clinical/billing/other/unknown, received_on, document_date, status queued/processing/ready/failed, quality summary) and `evidence_pages` (file, page_no, text, text_source layer/ocr, quality ok/low_confidence/unreadable/blank/duplicate, rotation, duplicate_of, image path). Walls as for `documents`. No update on sha256 or page text. Soft delete plus a hard-delete function for matter closure. Audit triggers | `supabase/migrations/20261224000000_evidence_files.sql` | `packages/db/test/evidence-files.test.ts`: wall hides rows and counts, a walled id fails like a missing one, page text can't be changed, delete is audited |
| 1.2 | Private bucket `evidence`. Storage RLS mirrors the matter wall. Signed upload URL from a server action, after a member-can-write check | migration above, `packages/db/src/repo/evidence.ts`, `apps/web/src/app/(paper)/(app)/matters/[id]/records/actions.ts` | repo tests: a walled member gets no URL. A path outside the matter is refused |
| 1.3 | Verify service: `POST /pages`. Per-page text with character offsets, text-layer density, rotation, page-image render (PNG) for pages under a density threshold, perceptual hash for duplicates | `services/verify/src/spector_verify/pages.py`, `app.py` | pytest on fixture PDFs: text page, scanned page, rotated page, duplicate page, 1,000-page bomb guard |
| 1.4 | Ingestion as a Vercel Workflow (durable, resumable per page batch): fetch from storage → `/pages` → OCR flagged pages → write `evidence_pages` → quality summary. Each OCR call is logged in `ai_runs` | `packages/brain/src/evidence/ingest.ts`, `packages/brain/src/evidence/ocr.ts`, workflow route | unit tests with recorded OCR fixtures. Resume after a forced failure on batch 3 writes no duplicates |
| 1.5 | Records screen: file list with status and quality badges, upload drop zone, quality report, page viewer (image left, text right, flagged pages first) | `apps/web/src/app/(paper)/(app)/matters/[id]/records/` | Playwright: upload, report, viewer, axe. Walled member sees an empty Records page |
| 1.6 | Eval set `case-review.pages.jsonl`: constructed mock files (synthetic records only) with labelled unreadable, rotated, blank and duplicate pages. Metric: **unreadable-page recall**, plus false-flag rate | `packages/evals/datasets/`, `packages/evals/scripts/build-datasets.ts` | `pnpm evals` on recorded fixtures |

**Calls made for this slice:** OCR and quality run during ingestion, not lazily. Duplicates are detected but never removed (R6 spirit). Cost and time per 500-page file are measured and reported at the end of the slice (blueprint §13's open question).

### Slice 2. Provenance spans and links that survive (R1, R20)

- `Passage` gains an optional `span: { fileId, page, start, end }`. The ledger can now hold evidence passages next to case-law passages.
- A stable link for any span: `/matters/:id/records/:file?p=4&s=120-188`. Pasting it into a spreadsheet, a doc or a chat opens the page with the passage highlighted, for anyone who can read the matter. Everyone else gets "not found".
- Copy from Spector carries the citation as text **and** the link ("Provider A, visit note, p. 4: …").
- **The Defense Report** (PLAN.md §0): any chat answer, and later any draft, exports with each statement's source, checks, status, approvals and the AI used.
- The matter chat can search the matter's evidence pages (full-text search first, as the chat already does). Answers cite spans, and the viewer opens from the citation.
- Eval: **span support**. Every cited span contains the quoted text (code check) and supports the statement (auditor). Gate: 100% code-check pass on the test set (blueprint §12).

### Slice 3. Chronology and providers (R1 to R3, R8)

- Tables: `providers` (name, how identified, first/last seen) and `events` (event_date with precision day/month/unknown, document_date, received_on, provider, encounter type, summary, supporting spans ≥ 1).
- Extraction per file, never across files in one call. **No event may cite spans from two providers** (a database check plus an extraction rule: the merged-visit failure the persona described).
- Chronology screen: sorted by event date, unknown dates grouped at the end, each row opens its source. Export to CSV and DOCX with the citations and links in each row.
- Evals: **merged-visit / wrong-provider errors per 100 events**, event recall against labels, span support 100%.

### Slice 4. Review checks and the records tracker (R4 to R7, R21, R25, R26)

- **Tracker first, no AI** (blueprint insight 5): requests per provider (sent, follow-up due, received, status). Test whether this alone catches the missing-records case.
- `findings`: check missing / inconsistent / unverified. Fields: reason, competing spans side by side, what the record establishes vs. what was concluded, uncertainty type (medical / document), a resolving action (request a better copy, ask the client, legal question), priority high/investigate/low/none with a one-line reason, status, reviewer.
- Missing uses the five states exactly. Nothing is "missing" just because it wasn't found. Every gap shows the passage that implied it.
- Duplicate bills: both shown, neither removed.
- References classified as confirmed event / expected documentation / possible future event / historical / unrelated. "Recommended" never counts as "occurred".
- **An alert budget per matter** (start at 15 open findings). Dismissals record a reason. Precision and actioned rate are logged per matter.
- Evals: finding precision and recall on constructed files, dismissal-reason mix on the demo matter.

### Slice 5. The persistent record (R22 to R24, R36)

- `matter_facts` becomes versioned: an append-only `fact_versions` table, with types verified / client-reported / attorney interpretation / unresolved.
- A correction is a row: original, corrected, evidence spans, reason, reviewer, date. Every extraction and chat turn on the matter receives the approved facts and corrections in its context (the layered prompt in PLAN.md §3.6). The output is checked against them.
- New records **challenge**: a `challenged_by` link, an impact list (dependent events, findings, facts), and the attorney's choice: confirm / amend interpretation / mark unresolved. The chronology changes only after approval.
- Permissions: paralegal and staff may correct provider and date metadata, mark records received and create routine tasks (logged). Approving corrections and resolving challenges is attorney-only.
- Regression eval: a re-run on the same records **never reintroduces a corrected error** (blueprint §12, correction persistence).

### After this phase (not planned here)

Case theory and change propagation (R27), grounded demand drafting in M4 Docs (R29, R30), negotiation decision log (R31), status view (R32), discovery records (R35), and **read connectors to Clio, MyCase and Filevine for documents** (R28). The persona's top deal-breaker is "another place to manage the case", so connectors should come straight after Slice 5, not at go-live.

---

## 4. Quality gates for the phase

| Measure | Gate |
|---|---|
| Cited spans that contain their quote (code) | 100% on the test set |
| Cited spans that support their statement (auditor) | ≥ 98%, provisional until attorney or paralegal labels exist. No system reaches 100% here, so a span that fails is blocked or marked Needs review, never shown green |
| Unreadable-page recall | ≥ 98% target, **provisional**: no published study shows it can be reached. It is measured on a seeded set of several hundred bad pages, large enough to tell 98% from 93% |
| Merged-visit / wrong-provider errors | 0 on the test set. Reported per 100 events |
| Cross-matter leakage | None (database tests and a walled-member end-to-end test) |
| Repeat-error rate after correction | 0 |
| Finding precision | Measured and reported. The gate is set after a baseline with a real reviewer |
| Cost and time per 500-page file | Measured, reported, and shown to the firm (R37) |

**Measured so far (2026-12-14).**

- *Span support* (`records.span_support`, `records.span_unsupported_passed`): one live run over 40 constructed cases (`case-review.support.jsonl`). 18 of 18 supported statements passed. 0 of 22 unsupported ones passed: 18 had one fact changed, and 4 had their support elsewhere on the page but not in the quoted passage. Cost $0.61. `pnpm evals` replays the recorded answers for free (`fixtures/records/support.json`; re-record with `pnpm record:support` after a prompt or case change). Still provisional: the labels are constructed. One label was corrected after the run: "took no medications" became "had no current medications", which is what the passage says; both reviewers had flagged the first wording as overstating it. When a statement mixes a supported part with a contradicted one, the first reviewer tends to say "partly supported" and the second "contradicted". The check turns that disagreement into Needs review, never Verified.
- *Cost and time per 500-page file* (`pnpm record:cost`): a synthetic record with 325 text-layer pages, 150 scanned typed pages (150 DPI, slight skew and speckle) and 25 blank pages, run through the real verify service and the production page reader. All 500 pages stored (475 ok, 25 blank). The 150 page reads cost $1.36, or $0.009 a page. That puts an all-scanned 500-page file at about $4.50 for reading. It took 224 s, about 22 s per 50-page batch, run one batch after another in one process. Scanned-page word recall was 100%, but these were clean typed scans: handwriting, faxes and bad photocopies will do worse, and the unreadable-page gate above still needs labelled real pages.

Eval cases follow CLAUDE.md: `source`, `reviewed`, `labelBasis`. Constructed mock files count once confirmed by the build script. Anything judged by a model stays provisional until a law-trained or paralegal reviewer labels it.

---

## 5. Security and privacy before the first real upload

Medical records are health information. The law is narrower than the market expects:

- **HIPAA:** a plaintiff firm holding its own client's records by authorization is neither a covered entity nor a business associate (45 CFR 160.103), so HIPAA doesn't require a business associate agreement for those firms. Firms still expect one. It is legally required for a firm that is itself a business associate, such as defense counsel for hospitals or insurers, or lien and subrogation counsel. Spector would then be a subcontractor business associate.
- **State law applies anyway:** Texas Health & Safety Code ch. 181 (its "covered entity" is anyone who comes into possession of health information), California CMIA § 56.13 (no further disclosure without a new authorization), Washington's My Health My Data Act (private right of action), and state breach laws. ABA Formal Opinions 477R, 498 and 512 apply as well. Under 512, boilerplate consent clauses don't count.
- **Records received in discovery** may come under protective orders with storage and destruction duties.

Vendor facts that shape the build (checked 2026-12-13; confirm each with the vendor before real records):

- **Anthropic.** HIPAA readiness is set for the whole organization and can't be turned off.
  - It covers the Messages API, PDFs, prompt caching, structured outputs, citations and thinking.
  - It **blocks the Files API and Batch**. Chat documents use the Files API today (`conversation_documents`). Recommended: a separate Anthropic organization for health-record work, so chat keeps the Files API.
  - Anthropic does not train on API data. Fable 5.x requires 30-day retention, and its BAA eligibility is unconfirmed. It stays off evidence (PLAN.md §3.3).
- **Supabase.** A BAA needs the Team plan or higher plus a HIPAA add-on (price not published). Each project is flagged as HIPAA, with point-in-time recovery, SSL enforcement, network restrictions and MFA. Evidence never goes in a public bucket.
- **Vercel.** A BAA is a paid add-on on Pro, or comes with Enterprise. It is offered to "covered entities or business associates", which may not include a vendor serving plaintiff firms, so confirm. Coverage of Blob, logs and Observability is not documented.
- **Before any real upload:** the Records screen and the DPA state retention, backup deletion, subprocessors and "no training on client data".
- **Matter closure** hard-deletes files, pages, images and derived rows. Only the audit lines are kept.
- **Legal review** of the above is the owner's step, not engineering's.

## 6. Validation that runs alongside (from blueprint §15 and §16)

The blueprint's own advice is to check it against real lawyers. Before Slice 3 starts:

1. Interview 3 to 5 practicing PI attorneys **and their assistants separately**, using the blueprint's core questions (§16).
2. Fill the "last five demand-stage files" review sheet with each firm.
3. Get one permitted or mock real-format file per firm, to build the test set.
4. **Get hands-on demos of EvenUp, Supio and Filevine MedChron** and confirm which of the four trust features in §1b they lack. If they already have them, the slices change before any are built.
5. Measure verification time on one task, with and without source links. This decides between the blueprint's two conflicting figures (35 vs. 50 of 85 minutes).

If gaps turn out to be rare or the tracker solves them (blueprint §15 "drop or rethink"), Slice 4 shrinks to the tracker.

---

## 7. Decisions for the owner

Decided 2026-12-13: defensible output is the core (PLAN.md §0). Every module and phase stays.

1. **OCR.** Decided 2026-12-13: Claude vision only, measured on a seeded set of bad pages. A dedicated OCR engine is added only if Claude misses too many.
2. **Choice 5.** Decided 2026-12-13: reversed for matter records only. Originals and their per-page text are stored behind the matter wall, never edited, and hard-deleted at matter closure. Chat attachments keep the old rule.
3. **Anthropic setup.** Decided 2026-12-13: a separate Anthropic organization for health-record work, so chat keeps the Files API.
4. **Validation.** Decided 2026-12-13: the admin of each firm account runs validation for that firm (interviews, review sheets, demos). Still open: a budget for paralegal or attorney labelers.
