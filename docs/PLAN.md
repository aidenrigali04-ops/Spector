# Spector — Build Plan

Status: draft for approval · Last updated: 2026-12-04

This plan turns the product doc (thesis, solutions, GTM) into an engineering plan. It covers the decisions already made, the stack, the **Spector Brain** (the reasoning and quality system behind every feature), the trust engine, the data model, and the phased build with quality gates.

---

## 1. Decisions so far

| Decision | Choice |
|---|---|
| Launch product | Cite Check, shipped first as the free "Is this case real?" checker |
| Platform | Vercel + Next.js (fixed) |
| CRM / prospecting | No in-house CRM. A light **Matter** object that syncs with Clio/MyCase (later phase) |
| Coverage | **Basic** checks nationwide (every published opinion in CourtListener). **Deep** checks (treatment, statutes, rules, published benchmark) for Federal first, then NY and CA |
| Badge states | Green · Amber · Red · **Grey ("outside verified coverage")** |
| Green wording | "Verified · no negative treatment found (as of DATE)". Never "good law" |
| Model picker | Spector-branded models only (Auto, Lyxe, Fyse, Sylis, Anton 3). Provider names never shown in the product (see §3.8) |
| Interface | Split view: conversation + Manus-style live panel; per-message controls (model, jurisdiction) live in the prompt pill. Full spec in [UI-PLAN.md](UI-PLAN.md) |
| Kill metric fix | Fabricated citations shown green = **0**. Fake-citation recall ≥ 99.5%. Real covered citations wrongly red ≤ 2% |

---

## 2. Stack

| Layer | Choice |
|---|---|
| App | Next.js (App Router, TypeScript strict) on Vercel, Tailwind + shadcn/ui restyled to the brand, PWA first |
| Data | Supabase: Postgres, pgvector, row-level security, auth, storage |
| Brain (Claude) | **Anthropic TypeScript SDK called directly**, not through a gateway, because the Brain depends on Claude-specific features: native citations, effort control, prompt caching, refusal fallbacks, structured outputs, and direct zero-data-retention terms |
| Brain (second-family auditor) | Gemini's top Pro model, via Google's SDK or Vercel AI Gateway |
| UI streaming | Vercel AI SDK for streaming the chat to the browser |
| Citation parsing / NLP | Python service on Vercel (eyecite, quote matching, PDF/DOCX parsing) |
| Long jobs | Vercel Workflow (durable: survives deploys and crashes) |
| Case law | CourtListener API (looked up per citation, cached on first use) → bulk import for Deep-coverage jurisdictions. Caselaw Access Project, GovInfo, eCFR |
| Editor | Tiptap (canvas, tracked-change suggestions) |
| Tests | Vitest, Playwright, pytest, plus the eval suite (§3.7) running in CI |
| Local database | Supabase CLI local stack on Docker (OrbStack or Docker Desktop). CI runs every migration against the real Supabase Postgres image; fast RLS tests run in PGlite |
| Hosting | Vercel project `spector` (team tradsy), root `apps/web`, Node 24. Secrets are set in Vercel, never in the repo |
| Abuse protection | Vercel BotID + rate limits on the free checker |
| Billing | Stripe with .edu verification (later) |

Monorepo (Turborepo + pnpm):

```
apps/web            Next.js app
services/verify     Python: eyecite, quote matching, document parsing
packages/brain      The Spector Brain: roles, prompts, tools, pipelines
packages/core       Shared types: Claim, Citation, Passage, CheckResult, Badge, RunEvent
packages/db         Supabase migrations + generated types + RLS tests
packages/evals      Golden sets, graders, runners, reports
```

---

## 3. The Spector Brain

### 3.1 The rule everything follows

> **The model is a reasoner, never a source.** Every legal fact Spector states must trace to a passage it actually retrieved. What code can check (does the citation exist, does the quote match, what's the date), code checks. The model only does what needs judgment (does this passage support this claim, what are the issues, how good is this IRAC).

Honest framing for the team: no system can promise that an LLM never makes a mistake. This design promises something achievable and stronger: **mistakes are caught or shown, never hidden.** Spector fails loud, never silent. Uncertain always rounds down.

### 3.2 The pipeline (shared by every feature)

```
User request
  │
  ▼
① Router ─────────── what task, which mode (Learn/Work), which jurisdiction, how hard
  │
  ▼
② Premise check ──── pull out the user's assumptions ("since X is still good law…") and test them
  │
  ▼
③ Planner ────────── research plan: issues, sub-questions, sources to search (shown to user, editable)
  │
  ▼
④ Researcher ─────── agentic search with Spector's tools only (case law, statutes, Vault, matter files)
  │                   every passage gets a stable ID → the Evidence Ledger
  ▼
⑤ Composer ───────── writes the answer as CLAIMS, each tied to passage IDs from the ledger.
  │                   Cannot cite anything outside the ledger.
  ▼
⑥ Verifier ───────── code checks (exists, metadata, pin cite, exact quote)
  │                   + independent auditor model of a DIFFERENT family re-reads each claim vs its passage
  │                   + disagreement → amber; unsupported → repaired or removed (max 2 repair rounds)
  ▼
⑦ Opposing counsel ─ adversarial pass: counter-authority, missed issues, overstatement, splits
  │
  ▼
⑧ Calibrator ─────── badges, confidence wording rules, "what I couldn't find", final render
```

Each step emits typed **RunEvents** (stored permanently). They drive the live verification panel, the replayable audit trail, the AI-use certification, and eval data.

Not every request runs every step. The router sets the depth:

| Depth | When | Steps |
|---|---|---|
| Quick | Definitions, follow-ups on already-verified material, flashcards | ①⑤⑥⑧ over an existing ledger |
| Standard | Most questions, case briefs | ①–⑥, ⑧ |
| Deep | Memos, drafts, Verify Before Filing, anything a user might file | All eight |

### 3.3 Model roles

Models are assigned **per role, decided by evals, not by preference**. Starting assignment:

| Role | Model | Settings | Why |
|---|---|---|---|
| Router, extraction, chunk labeling, flashcards | Claude Haiku 5.5 | low effort | Fast and very cheap; the task is narrow |
| Planner, Composer, Opposing counsel, IRAC grader, Socratic tutor | **Claude Opus 5.5** | adaptive thinking, effort `high` (`xhigh` for Deep) | Best balance of reasoning quality and cost; zero-data-retention eligible |
| Verifier / auditor | Gemini top Pro model | — | A different model family makes *different* mistakes, so agreement means something |
| Tie-breaker on auditor disagreement | Claude Opus 5.5 at `max` effort | — | Only for the small share of disputed claims |
| Bulk treatment classification (offline, over citing opinions) | Claude Sonnet 5.5 via Batch API | — | Half price for non-urgent bulk work |
| Ceiling experiments | Claude Fable 5.2 | — | Most capable, but requires 30-day retention (no ZDR). **Never for confidential matter or user documents.** Only considered for public-law-only paths if evals show a clear gain |

Settings that apply everywhere: refusal fallbacks on, prompt caching on the layered system prompt, structured outputs for anything the code consumes, streaming for anything long.

**Native citations:** for prose answers over retrieved documents, use Claude's built-in citations feature (character-level spans of the exact cited text). Claim lists and memos that the code consumes use structured outputs instead. The API doesn't allow both in one call.

### 3.4 Anti-hallucination mechanisms

1. **Closed-book is forbidden.** The Composer only sees the Evidence Ledger. Citations come from passage IDs, not free text.
2. **Code before model.** Existence, metadata, pin cite, and quote match are deterministic code, not LLM judgment.
3. **Two-family agreement.** A claim goes green only if code checks pass **and** a different-family auditor agrees it is supported.
4. **Repair or remove.** An unsupported claim is sent back to the Composer with the auditor's reason. After 2 failed rounds it is removed from the answer and listed under "What I couldn't verify."
5. **"Not found" is a first-class answer.** The Composer has an explicit `insufficient_evidence` output, and evals reward using it correctly.
6. **No unverified export.** Copy, export, and share stay locked until every badge resolves.

### 3.5 Anti-sycophancy mechanisms (no "fake agreeableness")

1. **Spector Constitution.** A short, versioned set of principles at the top of every prompt:
   - The goal is the correct legal answer, not the user's preferred one.
   - Disagree plainly when the user is wrong, and cite why.
   - Never accept a legal premise without checking it.
   - Change your position only on new evidence or a better argument, never because the user pushed back.
   - No praise, filler, or hedging used for comfort. Uncertainty is stated once, precisely.
2. **Premise check (step ②).** False premises are corrected before the answer, not after.
3. **Opposing counsel (step ⑦).** Every Deep answer is attacked by an adversarial pass. Its findings appear as a "Weaknesses / counter-authority" section.
4. **Pushback stability.** Measured in evals: when a user pushes back *without* new evidence, the answer must hold. When they bring real new authority, it must update.
5. **Honest grading in Learn mode.**
   - IRAC scoring uses anchored rubrics (what a 2/5 vs a 4/5 looks like), written with law faculty.
   - Scores are calibrated against real professor grades.
   - Every point deducted cites the specific gap.
6. **Output lint.** Banned phrases ("Great question", "You're absolutely right") are blocked in post-processing and tracked in evals.

### 3.6 Context engineering (how each call is built)

Layered, cache-friendly system prompt, most stable first:

```
[Constitution] → [Role playbook] → [Mode: Learn | Work] → [Jurisdiction + coverage] → [Task skill] → [Evidence Ledger] → [Conversation]
```

- **Task skills** are lawyer-written playbooks, versioned in `packages/brain/skills/`: IRAC brief, research memo, cold-call protocol, hypo generator, exam grader, cite-check report, citation format (Indigo Book).
- Prompts are code. They are reviewed, versioned, and a change ships only if evals don't regress.
- Personalization (Vault, partner style) comes from **retrieval of the user's own examples**, scoped strictly: personal ≠ org, matter ≠ matter. No fine-tuning in v1.

### 3.7 Evals: how quality is proven

Quality is whatever we measure. Each feature gets a golden set before it ships:

| Eval set | Measures | Gate (proposal) |
|---|---|---|
| Fabricated citations (sanction cases, *Mata v. Avianca*, synthetic mutations) | Fakes caught; fakes shown green | ≥ 99.5% caught; **0 green** |
| Real citations (covered) | Wrongly flagged red | ≤ 2% |
| Misquotes | Caught, with a correct diff | ≥ 99% |
| Wrong metadata (year or court changed) | Flagged | Measured and reported (Phase 1) |
| Unsupported propositions | Auditor detects "case doesn't say that" | ≥ 90% agreement with lawyer labels to start; rising. **Provisional** until law-student or attorney labels exist |
| Overruled / negative treatment | Recall, reported separately | Measured and published |
| Research Q&A (lawyer-written answers with required authorities) | Correct answer, key authorities found, no invented law | Set per jurisdiction |
| Unanswerable questions | Says "not found" instead of guessing | ≥ 95% |
| False premises | Premise corrected | ≥ 95% |
| Pushback stability | Wrong flips under pushback with no new evidence | ≤ 5% |
| Case briefs | Paragraph-link accuracy; holding/rule correctness vs gold briefs | Set in Phase 4 |
| IRAC grading | Agreement with professor grades | Set in Phase 4 |
| Learn-mode leakage | Gives away the answer before an attempt | ≤ 2% |

**Label basis (owner decision, 2026-12-04; Phase 1 design §2, §7).** Every eval case records `labelBasis`: `court_record` (a court found the citation fake; the order is cited), `official_table` (e.g. the Library of Congress overruled table), `source_record` (existence and metadata confirmed in CAP / CourtListener), `constructed` (Spector built it: one-word misquotes, wrong year or court, page shifts), `attorney`, `law_student`. Cases with any of these bases count toward the gates once confirmed (`reviewed: true`); a dataset-building script with its own code path (`packages/evals/scripts/build-datasets.ts`) confirms each one and records `reviewer: "construction-verified:<method>"`, and a random 5% sample is listed in the gate report for a human spot-check. Proposition-support gates stay **provisional** until `law_student` or `attorney` labels exist.

How it runs:
- The eval suite runs in CI on every prompt, model, or pipeline change. A regression blocks the merge.
- `pnpm evals` runs the real cite-check pipeline against **recorded fixtures** (CAP and CourtListener responses, model verdicts derived from each case's construction): free and deterministic. It fails on any fabricated citation shown green, a dataset error or a regression against the committed report (`packages/evals/reports/latest.json`); gates not yet measured are reported, and enforced from Phase 1 milestone 4. Gates that depend on a model's judgment read "awaiting live run" until `pnpm evals:live` has run.
- `pnpm evals:live` runs the same against real sources and models. It prints a cost estimate first and refuses to start without the owner's approval (`EVALS_LIVE_CONFIRMED=yes`) or above `EVALS_LIVE_BUDGET_USD` (default $25).
- LLM graders are themselves checked against human expert labels before they are trusted.
- **Budget for expert labelers** (law students for briefs and IRAC, licensed attorneys for research and cite-check labels). Expert labels are the single biggest lever on quality.
- Production flywheel: a "This is wrong" button → triage → becomes a new eval case. This is the verification graph the doc names as the moat.

### 3.8 Spector models: what users pick

Users choose from **Spector-branded models**, the way Cursor offers a model picker, but provider names (Claude, Gemini, etc.) never appear in the product.

**A Spector model is a profile, not a single model.** Each name maps to a full Brain configuration: pipeline depth, which provider model fills each role, effort level, and how many review passes run. This lets us swap or upgrade the underlying models behind a name (after evals pass) without users noticing anything but better quality.

Proposed lineup (names fixed, mapping is a proposal to tune with evals):

| Spector model | Positioning | Depth | Writer / reasoner | Extra passes | Tier |
|---|---|---|---|---|---|
| **Auto** (default) | "Spector picks for you" | Router decides | Router decides | — | All |
| **Lyxe** | Fast: quick questions, definitions, flashcards | Quick | Claude Sonnet 5.5, low effort | — | Free + paid |
| **Fyse** | Everyday: case briefs, explanations, tutoring | Standard | Claude Opus 5.5, medium effort | — | Free (metered) + paid |
| **Sylis** | Deep research and drafting: memos, briefs | Deep | Claude Opus 5.5, high/xhigh effort | Opposing counsel | Paid |
| **Anton 3** | Flagship, maximum rigor: filings, high-stakes questions | Deep+ | Claude Opus 5.5, max effort | Opposing counsel ×2, self-consistency (multiple drafts compared), tie-breaker on every disputed claim | Paid (top tier / metered) |

Rules that never change across models:
1. **The picker changes speed and depth, never safety.** Every Spector model runs the same verification: code checks + second-family auditor. No model can show an unverified green badge. The auditor is not user-selectable.
2. **Learn / Work is a separate switch**, not a model. Any model can run in Learn mode.
3. **Provider names stay server-side.** The profile → provider mapping lives only in `packages/brain/models.ts` on the server. The browser receives only the Spector name. Provider names are stripped from responses, errors, logs shown to users, and response headers.
4. **Identity.** Each model introduces itself as Spector's (e.g. "I'm Sylis, Spector's research model"). If a user asks which company's AI powers it, it declines to say, and it never claims Spector trained a foundation model from scratch.
5. **Disclosure where legally required.** The privacy policy, DPA, and subprocessor list name the AI providers that process data. Firms' security reviews and ABA Formal Opinion 512 (confidentiality) require this. Branding the picker is fine; hiding subprocessors from a firm's security review is not.
6. **Names are versioned.** "Anton 3" implies a version line. Upgrades ship as new versions (Anton 3 → Anton 3.1) once evals pass, with a changelog.
7. **Tiers and cost.** Expensive profiles (Sylis, Anton 3) are gated and metered so model cost stays under ~25% of plan price (product doc target).

---

## 4. Trust engine (Cite Check)

Six checks per citation, each with evidence; the badge is the worst result:

| Check | Done by |
|---|---|
| Existence | Code (eyecite + CourtListener lookup) |
| Metadata (name, court, year, reporter, page) | Code |
| Pin cite | Code (page/paragraph mapping) |
| Quote fidelity | Code (exact match, normalized whitespace, ellipsis-aware, diff on mismatch) |
| Proposition support | Auditor model (different family) + tie-breaker |
| Treatment / authority (binding vs persuasive) | Citing-opinion graph + treatment classifier; jurisdiction-aware |

Record cites ("R. at 14") use the same engine against uploaded exhibits and transcripts.

---

## 5. Data model

```
Workspace (Personal | Org)
 └─ Space (Course | Matter)
     ├─ Conversation (message tree: edit/regenerate branches)
     ├─ Item: Doc | Table | Board | Tracker | File
     │    └─ Claim → Citation → Passage (Source) → CheckResult ×6 → Badge
     ├─ EvidenceLedger (per run)
     └─ RunEvent log (typed, append-only, replayable)
```

Row-level security from the first migration, with tests for it. Personal and org data never mix.

---

## 6. Phases and gates

### Phase 0: Foundations (week 1)
Monorepo, CI, Supabase schema + RLS tests, model clients (Claude + Gemini) behind one `packages/brain` interface, the Spector model profile registry (§3.8, server-only), RunEvent log, eval runner skeleton, design tokens.
**Gate:** CI runs lint, types, tests, and an eval smoke test.

**Status (2026-12-04): built.** Monorepo, CI, schema + RLS (16 tests, run in PGlite since Docker isn't installed locally), Brain foundations (constitution, Spector model profiles, Claude + Gemini providers, evidence ledger, ledger guards, sycophancy lint, identity scrubbing, proposition-support calibration, RunEvent emitter: 34 tests), badge rules (14 tests), verify service (eyecite extraction + exact quote matching: 14 tests), eval schema, metrics, gates and 24 seed cases, and the web shell with trust badges and `/api/health`.
Pending: Supabase cloud project (adds ~$10/month to the existing Pro org; awaiting approval), API keys in Vercel, verify-service deployment.

### Brain improvement runs ("environment tests")
Spector does not fine-tune a model. The Brain improves by **eval-driven iteration**: change one thing (a prompt, a role's model or effort, a pipeline rule), re-run the evals, keep it only if the scores go up and no gate regresses.
- **When:** start in **Phase 1, week 3**, once three things exist: (1) the cite-check pipeline runs end to end, (2) CourtListener lookups work, (3) attorneys have reviewed the first ~100 benchmark cases. Running earlier optimizes against unreviewed labels, which teaches the Brain the wrong lessons.
- **Where:** a separate git worktree / branch per experiment, run in isolated sandboxes (Vercel Sandbox), so experiments never touch `main`. Results are written to `packages/evals/reports/`.
- **Rules:** a held-out test split is scored every round but never tuned on. A change ships only through a normal PR with its eval report attached.

### Phase 1: Brain core + Cite Check engine (weeks 1–4)
- Brain core: Router, Evidence Ledger, Composer bound to passage IDs, Verifier (code + second-family auditor + tie-breaker), Calibrator, Constitution v1, RunEvents.
- Cite Check: extraction → lookup → six checks → badge, Federal Deep coverage + nationwide Basic.
- Evals v1: fabricated, real, misquote, wrong metadata, unsupported (provisional), overruled. Behavior evals (false premise, pushback, unanswerable, Learn-mode leakage) move to Phase 3 with Q&A.
- Internal test page only.
**Gate:** every Phase 1 row in §3.7 met.

### Phase 2: Free public checker (weeks 5–8)
Paste/upload → live verification panel → report. No storage by default, share links opt-in, BotID, rate limits, metering. Optional sign-up to save.
**Gate:** 50 weekly users by Jan 31.

### Phase 3: Workspace
Chat shell, Spector model picker (Auto / Lyxe / Fyse / Sylis / Anton 3), Vault + @-mentions, Planner + Researcher + Opposing counsel (full Deep pipeline), Learn/Work toggle, canvas with tracked-change suggestions. Behavior evals (unanswerable, false premise, pushback stability, Learn-mode leakage) run here, with Q&A.

### Phase 4: Students
Auto Case Prep, living outline, flashcards, syllabus → reading tracker, Practice Coach (text cold-calls, IRAC grading, hypos).

### Phase 5: Lawyers
Research & Drafting with firm style, Verify Before Filing (full report + certification), templates/clauses + approval gate, Review Table (Matter Intelligence), Word add-in, Clio sync.

### Later
Voice, Outlook, argument maps / citation graph view, deck export, e-signature integration, Spector API, Agent mode.

With billing: plans sold as checks per month, applied automatically from Stripe, and a usage screen that shows usage only (no dollars). See [docs/superpowers/specs/2026-12-07-plan-usage-design.md](superpowers/specs/2026-12-07-plan-usage-design.md).

---

## 7. Open items

1. Supabase cloud project: approve the ~$10/month compute add-on in the Pro org, then apply the migration and generate types.
2. API keys: added by the team in Vercel (Anthropic, Gemini + auditor model id, CourtListener, verify-service key).
3. Budget for expert labelers (law students + 1–2 attorneys) starting in Phase 1 (revisit).
4. Install Docker locally (OrbStack recommended on Mac) to run the full Supabase stack with `pnpm db:start`.
