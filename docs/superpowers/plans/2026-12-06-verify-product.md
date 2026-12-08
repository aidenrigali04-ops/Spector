# Spector Verify Product Implementation Plan

> **Superseded in part (2026-12-06):** `2026-12-06-spector-platform-roadmap.md` now sets the order of work and the fixed decisions. Read it first.

> V1–V4 and V7 move into the roadmap's Phase D. V5 is paused. V6 is Phase J (the add-ins; re-lettered 2026-12-06 when Meetings and messages became Phase I). The "deferred" list and the cross-plan order in this file no longer apply.


> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Phase 1 cite-check engine into the product the co-founder's blueprint calls for: a filing-ready verification record with reviewer sign-off, opposing-filing mode, an AI work log, a larger real-world test set, a per-filing price, and a Word add-in.

**Architecture:**
- The record, sign-off and work log are read models built from data Phase 1 already saves (`verification_runs`, `run_events`). The work log also reads `run_costs` from the cost plan (C1, C8).
- The verification record is rendered server-side to HTML and PDF from one pure function in `packages/core`, so the web view, the PDF and the Word add-in show the same thing.
- Opposing-filing mode is a run option. It changes copy and the summary, not the checks.
- The Word add-in is a thin Office.js task pane that calls the same run API as the web app.

**Tech Stack:** TypeScript, zod 4, vitest, Next.js 16 route handlers, Supabase Postgres with RLS, Office.js (Word task pane add-in).

**Spec:** the co-founder's blueprint, "Spencer AI Master Blueprint & Opportunity Strategy" (2026-12-05), Part II sections B1, B2, B4, B6 and H, and Part III. Read it with `docs/superpowers/specs/2026-12-04-phase-1-cite-check-design.md`. The blueprint PDF is not in the repo; the owner decisions below record what was taken from it.

## Owner decisions (2026-12-06)

- **First customer:** litigators at solo, small and mid-sized firms. Students are a funnel, not the design centre.
- **Deferred until Verify has paying users:** Learn mode, Case Vault, Student Mode, automations, legislative monitoring, the deadline engine, time capture, the billing bridge, email triage, contract review and playbooks.
- **Ethical walls and matter-level screens** are built with the firm tier, not before.
- **Order across all three plans:**
  1. Phase 1 Tasks 10, 10b, 11–16.
  2. This plan's V1–V4.
  3. Cost plan C1–C4 and C12–C15 (the CourtListener bulk data moves ahead of tiers).
  4. This plan's V5 (per-filing price) with cost plan C6–C9 and C16–C18.
  5. This plan's V6 (Word add-in).
  6. Cost plan C5, C10, C11 and C19.
- **Not code, owed by the founders:**
  - 20–30 lawyer interviews;
  - a legally trained reviewer for the test set and marketing claims;
  - a written data-handling position;
  - one product name (the blueprint says "Spencer AI", the repo says "Spector").

## Global Constraints

- **Never overstate a check.** The record lists, for each citation, exactly which checks ran, their result, and which did not run and why. A partial check is never shown as complete.
- **No "good law" and no "hallucination-free" claim** anywhere in copy, the record or the add-in. Treatment copy stays "No negative treatment found (as of <date>)" with its data date.
- **The reviewer is a named person.** Sign-off records who, when, and the exact record version (a content hash). Any later re-run makes a new version and clears the sign-off.
- **Unverified citations and filing-ready exports.** Exporting a record that has red or amber citations needs an explicit override, and the override is logged.
- **Provider names** (model vendors and model ids) never appear in the record, the work log shown to users, or the add-in. The work log shows roles ("first review", "second opinion") and Spector model names only.
- **Database.** Every new table has RLS and a test in `packages/db/test/`. Migrations are new files.
- **Accuracy gates** from the Phase 1 spec must not move. Run `pnpm evals` in every task that touches the engine.
- **Paid live test runs** need the owner's yes in chat, each time.

## Review Focus

1. **A record is exported, then the brief is re-run with one citation changed.** The old sign-off must not carry over to the new version.
2. **A run where treatment was rate-limited and ended `out_of_coverage`.** The record says treatment was not checked and why. It never implies it passed.
3. **Opposing-filing mode on a brief with zero problems.** The summary says so plainly and does not invent findings.
4. **A reviewer signs off on a record with red citations.** Sign-off is allowed, but the record shows the unresolved items above the signature.
5. **The Word add-in loses its connection mid-run.** The pane shows the run's last known state and reconnects by run id. It never shows a stale "all verified".

---

### Task V1: Verification record (model and view)

**Files:**
- Create: `packages/core/src/verification-record.ts`, `packages/core/test/verification-record.test.ts`
- Modify: `packages/core/src/index.ts`
- Create: `apps/web/src/app/runs/[runId]/record/page.tsx` (follow the route layout Phase 1 Task 12 established; read it first)

**Interfaces:**
- `buildVerificationRecord(view: RunView, meta: { documentName: string; checkedAt: string; mode: "own" | "opposing" }): VerificationRecord`
- `VerificationRecord` has:
  - `version: string`: a SHA-256 over the canonical JSON of the items and meta;
  - `summary`: counts by badge, case citations only (ruling R7);
  - `unresolved: RecordItem[]`: every red and amber citation, in document order;
  - `items: RecordItem[]`: every citation, in document order;
  - `notChecked: RecordItem[]`: statutes, record cites and over-cap citations, each with the reason;
  - `limits: string[]`: fixed statements of what Spector does not check. They include "Treatment is a search for negative signals, not a citator." and the data dates in use.
- `RecordItem` has, per check: label (`CHECK_LABELS`), outcome, reason, evidence text, page, and `ran: boolean`.
- Pure and browser-safe. No provider names (test with `findIdentityLeaks`).

**Steps:**
- [ ] Step 1: Write failing tests:
  - the 3-citation fixture run gives 1 verified and 2 unresolved, in document order;
  - a check that didn't run has `ran: false` and its reason;
  - the same input gives the same `version`; changing one reason changes it;
  - `limits` always includes the treatment statement;
  - no identity leaks.
- [ ] Step 2: Run the tests. Expected: FAIL.
- [ ] Step 3: Implement the model, then the page (unresolved items first, then the full list, then limits).
- [ ] Step 4: Run tests and typecheck. Expected: PASS.
- [ ] Step 5: Commit `feat: verification record`.

### Task V2: Reviewer sign-off and export

**Files:**
- Create: `supabase/migrations/<ts>_record_signoffs.sql`. Table `record_signoffs(id, run_id, record_version text, reviewer_id, reviewer_name text, signed_at, override_unresolved boolean, note text)`. RLS: a user reads and inserts rows for runs they can access; no updates or deletes.
- Create: `packages/db/test/record-signoffs.test.ts`
- Create: `apps/web/src/app/api/runs/[runId]/signoff/route.ts`, `apps/web/src/app/api/runs/[runId]/record.pdf/route.ts`
- Modify: the record page (sign-off panel, export buttons).

**Interfaces:**
- `POST signoff` body `{ recordVersion, overrideUnresolved, note? }`.
  - 409 when `recordVersion` is not the run's current version.
  - 422 when the record has unresolved items and `overrideUnresolved` is false, with copy "This record has unresolved citations. Confirm you've reviewed them to sign."
- A sign-off is valid only for its `record_version`. The page shows "Signed by <name> on <date>" only when the versions match; otherwise "This brief changed after it was signed."
- `GET record.pdf` renders the same record. Read the Vercel and Next.js docs in the repo for the supported way to render a PDF in a route handler before choosing a library, and record the choice in the report.
- The PDF has: document name, checked date, record version, summary, unresolved items, the full list, the limits, and the signature block (or "Not signed").

**Steps:**
- [ ] Step 1: Write failing tests:
  - RLS: another user can't read or insert; nobody can update or delete;
  - sign-off against an old version is 409;
  - unresolved without override is 422 with the exact copy; with override it succeeds and is flagged;
  - after a re-run, the old sign-off no longer shows as current;
  - the PDF route returns `application/pdf` and contains the record version.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: reviewer sign-off and record export`.

### Task V3: Opposing-filing mode

**Files:**
- Modify: the run-start route and the run input type (`mode: "own" | "opposing"`, default `own`), `packages/core/src/run-summary.ts`, the composer UI (a two-option toggle: "My draft" / "Opposing filing").
- Test: core and route tests.

**Interfaces:**
- The checks are identical in both modes. Do not branch the engine.
- In `opposing` mode:
  - the summary leads with problems: "3 citations could not be verified · 1 quote doesn't match";
  - the record title is "Review of opposing filing";
  - with zero problems it says "No citation problems found in this filing." and nothing else.
- `run_started` carries `mode`.

**Steps:**
- [ ] Step 1: Write failing tests:
  - the same fixture brief gives identical check results in both modes;
  - opposing summary copy for a brief with problems and for a clean brief, exact strings;
  - the default is `own`.
- [ ] Steps 2–4: Fail, implement, pass. Run `pnpm evals`; gates unchanged.
- [ ] Step 5: Commit `feat: opposing-filing mode`.

### Task V4: AI work log

Runs after cost plan C1 and Phase 1 Task 15.

**Files:**
- Create: `packages/core/src/work-log.ts`, `packages/core/test/work-log.test.ts`
- Create: `apps/web/src/app/work-log/page.tsx`, `apps/web/src/app/api/work-log/export/route.ts`

**Interfaces:**
- `buildWorkLog(runs, signoffs): WorkLogEntry[]`. Each entry has:
  - the document name and mode;
  - when it ran and who ran it;
  - the Spector model name;
  - which checks ran, as roles ("first review", "second opinion", "treatment review"), with counts;
  - the result summary;
  - the sign-off (who, when, override) or "Not reviewed".
- Export as CSV and as a one-page summary a lawyer can attach to a file or send to a client.
- The log is append-only from the user's side: there is no edit or delete in the UI.
- No provider names or model ids.

**Steps:**
- [ ] Step 1: Write failing tests:
  - two runs and one sign-off give two entries, one "Not reviewed";
  - roles and counts match the run's cost summary;
  - CSV columns are fixed and in order;
  - no identity leaks.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: AI work log`.

### Task V5: Per-filing price

Runs with cost plan C6–C8.

**Files:**
- Modify: `packages/core/src/plans.ts`, the C7 ledger migration (a new `kind` value `filing_pass`), the C8 run-start route, the C9 quote dialog.

**Interfaces:**
- A filing pass costs $25 and covers one document for 14 days:
  - full checks on up to 150 case citations;
  - the Anton 3 second opinion on flagged citations;
  - unlimited re-checks of that document while the pass is valid (the C16 reuse rule applies).
- `quoteRun` gains the option `filing_pass` when the user has no plan or not enough credits.
- Until a payment provider exists, a pass is granted by an admin, like top-ups.

**Steps:**
- [ ] Step 1: Write failing tests:
  - a pass covers its document and no other;
  - the 151st citation is over the pass's limit and offers credits or a plan;
  - a pass older than 14 days is not valid;
  - a user with a pass is not charged credits for that document.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: per-filing pass`.

### Task V6: Word add-in

**Files:**
- Create: `apps/word-addin/` (Office.js task pane: manifest, pane UI, auth hand-off), and its tests.
- Modify: the run API as needed to accept document text posted from the pane, with the same auth as the web app.

**Rules:**
- Before writing code, read Microsoft's current Office Add-ins documentation for the manifest format, authentication and deployment. Record the versions and choices in the report.
- The pane does four things:
  1. sends the open document's text for a check;
  2. shows results with the same badges and copy as the web app;
  3. jumps to a citation in the document when its row is clicked;
  4. opens the verification record.
- It never edits the document's text. The only document change allowed is adding a comment on a citation, and only when the user clicks to add it.
- It reconnects to a run by id after a dropped connection (Review Focus 5).
- Publishing the add-in to any store or tenant is an owner step. Ask first.

**Steps:**
- [ ] Step 1: Write failing tests:
  - the pane renders the same badge labels as the web app for a fixture run;
  - a dropped stream shows the last known state and "Reconnecting…", never a completed state;
  - clicking a row calls the document-selection function with that citation's span.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: Word add-in for Spector Verify`.
- [ ] Step 6 (owner gate): sideload instructions go in `docs/runbooks/word-addin.md`. Do not publish.

### Task V7: Real-world fabricated-citation test set

**Files:**
- Modify: `packages/evals/scripts/build-datasets.ts`, `packages/evals/datasets/cite-check.fabricated.jsonl`

**Rules:**
- Add fabricated citations named in public court orders and sanctions opinions beyond Mata v. Avianca. Each case records the order it came from in `source` and uses `labelBasis: "court_record"`.
- Take a citation only when the order itself states the citation does not exist. Do not infer.
- Stay inside CourtListener's request budget, or use the local bulk copy once C12–C13 exist.
- Target: at least 100 `court_record` fabricated cases. Report the count reached and why it stopped if lower.
- These cases are reported as their own line in `latest.md` ("Fabricated, from court orders"), next to the constructed ones.

**Steps:**
- [ ] Step 1: Write a failing test: the report has a separate court-record line with its own count and recall.
- [ ] Steps 2–4: Fail, implement, build the cases, pass. Run `pnpm evals`: 0 fabricated green.
- [ ] Step 5: Commit `feat(evals): fabricated citations from court orders`.

**Final gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, all green.
