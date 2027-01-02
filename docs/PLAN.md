# Spector — Build Plan

Status: Phase 0 built, awaiting approval · Last updated: 2026-12-13 (§0 added: output a lawyer can defend is the core)

**The product plan is the [Spector Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL).** On 2026-12-06 it widened Spector from a cite-check-first launch into a ChatGPT for lawyers that is also the platform a firm runs its clients on, with each module modeled on a product lawyers already know. Its build phases are in §6. Each module's blueprint (layouts, jobs to be done, features, AI, acceptance list) is in that doc's "Module blueprints" tab: read it before starting the module. This file stays the engineering source of truth: architecture, phases and gates. Where an older section below disagrees with §6, §6 wins.

This plan turns the product doc (thesis, solutions, GTM) into an engineering plan. It covers the decisions already made, the stack, the **Spector Brain** (the reasoning and quality system behind every feature), the trust engine, the data model, and the phased build with quality gates.

---

## 0. The core: output a lawyer can defend

Owner decision, 2026-12-13, made after the lawyer research blueprint and its fact check ([research/lawyer-blueprint-fact-check.md](research/lawyer-blueprint-fact-check.md)). Every module and phase below stays. This section sets the standard each one meets, and it is the first test when work is weighed.

**Why.**
- Courts hold lawyers to read and verify every authority they file, "whether provided by generative AI or any other source" (*Whiting v. City of Athens*, 170 F.4th 439, 6th Cir. Mar. 13, 2026). They apply that to a major research vendor's own AI too (*United States v. Farris*, 6th Cir. Apr. 3, 2026).
- ABA Formal Opinion 512 (July 29, 2024) expects an appropriate degree of independent verification of AI output.
- By Dec. 12, 2026, one public database listed 2,419 court decisions involving AI-fabricated material.
- Lawyers say unsourced output creates checking work, not savings.
- Competitors sell AI drafting backed by human reviewers. None of them markets a trust layer a lawyer can check for themselves.
- The Brain was built for exactly this (§3.1).

**The Defense standard.** Every statement Spector writes, in any module:

1. **Has a source:** a passage in the Evidence Ledger. A passage is a case, a statute, a rule, or a span of a matter record (file, page, character offsets). If there is no source, the statement says "cannot establish" instead.
2. **Has one status, with the same words everywhere:**
   - **Verified** (green): code checks and the auditor agree.
   - **Needs review** (amber): checks disagree or support is weak.
   - **Fails** (red): the source doesn't exist, the quote is wrong, or a record contradicts the statement.
   - **Unverified** (grey): not checked yet, or outside verified coverage.

   Facts also carry a type: verified, client-reported, attorney interpretation, or unresolved.
3. **Opens in one click** at the exact passage, highlighted. Its link still works when pasted into a spreadsheet, a doc or an email, for anyone who can read the matter. Anyone else gets "not found".
4. **Records who approved it and when.** The model and cost behind it are in the AI work log, which already exists.
5. **Keeps its corrections.** An attorney's correction is a record, and it binds every later generation on the matter. New evidence challenges an approved fact and never overwrites it. The case record, not the chat, is the firm's memory.
6. **Exports with its Defense Report:** each statement with its source, checks, status, approvals and the AI used. It is one page a lawyer can hand to a partner, a client or a court.

**What it means in each module.** Features stay as planned. Each module also gains its defense:

| Module | Its defense |
|---|---|
| Chat (Phase 2) | Claims cite case law **and** matter records. "Cannot establish" is a full answer. Any answer exports with its Defense Report |
| Verify (Phase 2) | Citations, as built. Record cites ("R. at 14") are checked against the matter's records (§4) |
| Clients and matters (M1) | The fact sheet is the case record: fact types, version history, corrections, "challenged by" links |
| Calendar (M2) | A deadline from a scheduling order cites the order's passage. A calculated deadline is never shown as confirmed until an attorney verifies it |
| Messages (M3) | @Spector summaries cite the messages they summarize |
| Docs (M4) and templates (Phase 4) | Every factual sentence in a draft links to an approved fact or passage. Escalation language with nothing behind it ("severe and debilitating") is flagged. Exports carry the Defense Report |
| Invoicing (M5) | A time entry Spector drafts cites the work it came from. AI use is billed per ABA 512: no time spent learning a tool |
| Case Review (CR, new) | A source-linked chronology and findings marked missing, inconsistent or unverified ([phases/cr-case-review.md](phases/cr-case-review.md)) |
| Agents and review tables (Phase 5) | Every cell cites its span. A memo finishes only when every citation is resolved |
| Meetings (Phase 7) | Notes and tasks cite transcript timestamps |
| Word and Outlook add-ins (Phase 8) | The Verify and Defense Report run inside Word |

**Order of work.** Track **D, the defensible core**, runs next on the main build, alongside the module phases, which continue as planned. It covers the matter records store, spans, links that keep working when pasted, and the Defense Report: everything the table above relies on. Verify and Case Review use it first. Each module adds its row when it next opens a slice.

**Pricing.** Firms already pay per case for record review today, about $275–$800+ per case. Spector's checks-per-month plan fits that ([plan-usage design](superpowers/specs/2026-12-07-plan-usage-design.md)).

---

## 1. Decisions so far

| Decision | Choice |
|---|---|
| Product | A ChatGPT built for lawyers that is also the platform a firm runs its clients on. Cite Check lives on as **Verify** (Phase 2) |
| Platform | Vercel + Next.js (fixed) |
| Where it runs | **Locally until go-live**: the Supabase CLI stack in Docker, synthetic data only. Hosted Supabase and Vercel come at go-live, by the owner's decision |
| Clients and matters | **In-house**, modeled on HubSpot (M1). Intake, onboarding and the client portal in Phase 3. Clio/MyCase sync later |
| Modules | Each opens on its own working surface, modeled on its reference product: Clients and Matters on HubSpot, Calendar on Google Calendar, Messages on Slack, Docs on Google Docs, Agreements on PandaDoc, Meetings on Granola. All share one core (records, access, walls, audit log) and the chat reaches every one |
| Coverage | **Basic** checks nationwide (every published opinion in CourtListener). **Deep** checks (treatment, statutes, rules, published benchmark) for Federal first, then NY and CA |
| Badge states | Green · Amber · Red · **Grey ("outside verified coverage")** |
| Green wording | "Verified · no negative treatment found (as of DATE)". Never "good law" |
| Model picker | Spector-branded models only (Auto, Lyxe, Fyse, Sylis, Anton 3), see §3.8. The Product Development Plan moves the chat to modes (Quick, Thorough) rather than model names; Phase 2 settles the picker. Everyday screens never name a provider. The one exception is the AI work log, which names the model behind each run so partners can answer clients and courts about AI use |
| Interface | Split view: conversation + Manus-style live panel; per-message controls (model, jurisdiction) live in the prompt pill. Full spec in [UI-PLAN.md](UI-PLAN.md) |
| Kill metric fix | Fabricated citations shown green = **0**. Fake-citation recall ≥ 99.5%. Real covered citations wrongly red ≤ 2% |

---

## 2. Stack

| Layer | Choice |
|---|---|
| App | Next.js (App Router, TypeScript strict) on Vercel, Tailwind + shadcn/ui restyled to the brand, PWA first |
| Data | Supabase: Postgres, pgvector, row-level security, auth, storage |
| Brain (Claude) | **Anthropic TypeScript SDK called directly**, not through a gateway, because the Brain depends on Claude-specific features: native citations, effort control, prompt caching, refusal fallbacks, structured outputs, and direct zero-data-retention terms |
| Brain (auditor) | Claude Sonnet at high effort since 2026-12-08 (owner: the Gemini account had no credit). The second-family binding (Gemini's top Pro model, via Google's SDK) is kept in `profiles.ts` (`GEMINI_AUDITOR`) to switch back |
| UI streaming | Vercel AI SDK for streaming the chat to the browser |
| Citation parsing / NLP | Python service on Vercel (eyecite, quote matching, PDF/DOCX parsing) |
| Long jobs | Vercel Workflow (durable: survives deploys and crashes) |
| Case law | Our own copy of CourtListener's bulk opinions and citation map in a second database (loaded 2026-12-30; §6, "Our own legal sources"), with the CourtListener API as the fallback and for opinions after the snapshot. GovInfo and eCFR next, for statutes and regulations |
| Editor | Tiptap (canvas, tracked-change suggestions) |
| Tests | Vitest, Playwright, pytest, plus the eval suite (§3.7) running in CI |
| Local database | Supabase CLI local stack on Docker (Colima here; OrbStack or Docker Desktop work too). The CLI is a dev dependency, so `pnpm db:start` needs no global install. CI runs every migration against the real Supabase Postgres image; fast RLS tests run in PGlite |
| Hosting | Vercel project `spector` (team tradsy), root `apps/web`, Node 24. `main` deploys to production, so until go-live work stays on branches. Secrets are set in Vercel, never in the repo |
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
| Verifier / auditor | Claude Sonnet, high effort (Gemini top Pro model until 2026-12-08, kept to switch back) | — | A different model from the tie-breaker (Opus) and from every composer but Quick's. A different family made *different* mistakes; the switch gives that up until the second family is back, and needs a live eval run (§3.7) |
| Tie-breaker on auditor disagreement | Claude Opus 5.5 at `high` effort (`max` until 2026-12-27) | — | Runs whenever the auditor does not say supported, which on chat answers was 55 of 58 audits (production work log, 2026-12-27) |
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

Owner, 2026-12-14: the next models to be released are named **Mike**, **Harvery** and **Sparta**. The composer's model menu lists them as coming soon, and none can be picked; until they ship every answer runs on Auto, at Quick or Thorough. How they map to the profiles above isn't decided.

Rules that never change across models:
1. **The picker changes speed and depth, never safety.** Every Spector model runs the same verification: code checks + an independent auditor (second family until 2026-12-08; Claude Sonnet since). No model can show an unverified green badge. The auditor is not user-selectable.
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

**The connector.** The same engine is reachable from inside ChatGPT, Claude and Cursor through a personal link (`/connect` to get one, `/mcp/<link>` to use it): the assistant sends its draft, and gets back each citation's status, the evidence and exact fixes for misquotes. It starts runs by the site's own path (same gates, daily cap and spend ledger) and adds no model call. Its public page is `/connect`. Next (awaiting the owner's approval, 2026-12-28): one workflow of five tools inside the assistant (open a matter, find authority for and against, draft, check every citation and fact, download Word with tracked changes), then a measured demo test. Design and roadmap: [superpowers/specs/2026-12-27-spector-connector-design.md](superpowers/specs/2026-12-27-spector-connector-design.md).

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

Phase 0 added the firm layer (migrations `20261206000100_firm_roles` and `20261206000200_firm_groundwork`): an org workspace is a firm, with members in six roles (owner, admin, attorney, paralegal, staff, billing), `clients`, `matters`, a synthetic `mailboxes` → `mail_threads` → `mail_messages` mailbox whose threads are filed to a client or matter, and two append-only logs: `audit_events` (sensitive changes, sign-ins, AI runs) and `ai_runs` (every AI call with tokens, cost and whether it ran live or replayed). Each module phase extends this core rather than starting its own.

Row-level security from the first migration, with tests for it. Personal and org data never mix.

---

## 6. Phases and gates

Nine phases plus a parallel site track, in order (from the Product Development Plan). Each ends with a demo, a passed acceptance list and the owner's approval before the next starts, and each starts with a task-by-task plan in `docs/phases/`. Sizes are relative to Phase 0.

| Phase | What you can do at the end | Size |
|---|---|---|
| **0. Groundwork** | Sign in at a fictional firm, see the app shell and run one AI call. Find it in the AI work log with its cost | M |
| **M1. Clients and matters (HubSpot)** | Work a 150-client firm in a HubSpot-style index, record and board: save and share a filtered view, import a CSV that catches its duplicates, and log a call from rough notes | XL |
| **M2. Calendar (Google Calendar)** | Open a week grid that looks like Google Calendar, even for a new firm; create, drag and resize events by mouse and keyboard; turn a scheduling order into approved deadlines | L |
| **M3. Messages (Slack)** | Chat in real time in a matter's channel from two browsers, reply in threads, and ask @Spector to summarize a 30-reply thread | L |
| **M4. Docs (Google Docs)** | Start a contract from a template or with Draft with AI, comment and suggest, accept the changes, and restore a named version | XL |
| **M5. Invoicing (Stripe)** | Log a week of work on a matter, turn it into an invoice its attorney approves, send it, and take a test payment on the pay page | XL |
| **1. Firm setup, access and documents** | Set up a firm with its brand kit, invite a team, create clients and matters, and search 20 uploaded documents. A walled colleague sees nothing, not even in search | L |
| **2. Chat, preview and Verify** | Name a client in the composer and get cited answers, with documents opening in the preview. Upload a brief with planted fake citations and see each one flagged | XL |
| **3. CRM, client onboarding and portal** | A web inquiry books a consultation, becomes a lead and clears conflicts; the client signs an engagement letter on a phone in the firm's brand, pays a retainer through the fake provider, and the matter opens. Plan (non-AI part): [phases/phase-3-client-portal.md](phases/phase-3-client-portal.md) | XL |
| **4. Docs and templates** | Two browsers co-edit a contract, and the redlined file opens in Word with the same tracked changes. A firm's Word letter becomes a template with merge fields. Plan (non-AI part): [phases/phase-4-templates.md](phases/phase-4-templates.md) | XL |
| **5. Agents and review tables** | Start a research memo and walk away; it finishes with every citation verified. Build a 50-document review table and export it to Excel. Plan (non-AI part): [phases/phase-5-review-tables.md](phases/phase-5-review-tables.md) | L |
| **6. Agreements, invoicing and calendar** | Bulk-send fee agreements with reminders; turn a week of logged work into an approved invoice and take a test payment (built in M5; this phase deepens it); see every matter deadline on the firm calendar | XL |
| **7. Meetings and messages** | Record a test consultation after consent and get notes, tasks and a time entry on the matter; discuss it in the matter's channel and ask @Spector for a summary. Plan (non-AI part): [phases/m7-meetings.md](phases/m7-meetings.md) | L |
| **8. Word and Outlook add-ins** | In Word, verify a brief's citations and apply an AI edit as a tracked change | M |
| **D. Defensible core** (next on the main build, alongside the modules; §0) | Upload a matter's records and see every page Spector couldn't read. Open any statement Spector writes at its exact page and passage, even from a pasted link. Export any answer or draft with its Defense Report. Plan: [phases/d-defensible-core.md](phases/d-defensible-core.md) | L |
| **F. Workflow foundations** (after D Slice 1) | Readers that return only what a member may see, one review panel where an approved change saves exactly once, and durable events that resume after a crash. No AI. Plan: [phases/f-workflow-foundations.md](phases/f-workflow-foundations.md) | M |
| **O. Firm operations** (alongside the modules) | Approve anything that leaves the firm, cover a colleague, record offers and client instructions, track discovery, close a matter only when clear. Plan: [phases/o-firm-operations.md](phases/o-firm-operations.md) | L |
| **CR. Case Review** (after D; personal injury first) | Get a source-linked chronology and provider list, and findings marked missing, inconsistent or unverified. An attorney's corrections hold on every re-run. Plan: [phases/cr-case-review.md](phases/cr-case-review.md) | XL |
| **S. Site and SEO engine** (alongside 1 to 3) | Browse the site and all 188 page shells locally, with Lighthouse SEO at 100 | L |
| **Go-live** (when the owner decides) | Spector runs on the internet for a pilot firm: hosted Supabase, Vercel, a production AI account with zero data retention, a security review, real connectors and payments | M |

M1 to M5 come straight after groundwork: each builds a module the firm opens every day, with its AI, to the standard of the product it's modeled on. The numbered phases after them deepen those modules rather than start them. Until Verify ships in Phase 2, any citation Spector writes is marked unchecked.

**Done, for every phase:** the acceptance list passes in a demo; unit, database, integration and end-to-end tests are green; AI evaluations meet their targets with results saved; no known security issue is open and walls are tested; every AI output the phase adds meets the Defense standard (§0); the owner approves before the next phase starts.

### Phase 0: Groundwork (built 2026-12-06, awaiting approval)
Plan and acceptance list: [phases/phase-0-groundwork.md](phases/phase-0-groundwork.md). The local stack, design system, app shell, email-code and authenticator sign-in, the Hale & Ortiz LLP seed with a synthetic mailbox, the audit log, the AI gateway with its work log, and the test setup (database, unit and Playwright end-to-end with axe accessibility checks).

Built earlier and carried forward: the monorepo and CI, the foundation schema with RLS, the Brain core and the cite-check engine (the earlier plan's Phase 1, PR #4), the verify service and the eval runner. Phase 2 puts the cite-check engine in front of people as Verify.

### Brain improvement runs ("environment tests")
Spector does not fine-tune a model. The Brain improves by **eval-driven iteration**: change one thing (a prompt, a role's model or effort, a pipeline rule), re-run the evals, keep it only if the scores go up and no gate regresses.
- **When:** once Verify runs end to end on reviewed benchmark cases (Phase 2). Running earlier optimizes against unreviewed labels, which teaches the Brain the wrong lessons.
- **Where:** a separate git worktree / branch per experiment, so experiments never touch `main`. Results are written to `packages/evals/reports/`.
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

### Our own legal sources (case law loaded 2026-12-30; the rest in this order)

The aim: Research and the cite check answer from data we hold, and a live source is only the fallback. Each source below is public and free to copy unless it says otherwise. Each step ends the way a slice does: tests, a review, and a lawyer's use of it on production.

**Built.** Case opinions: CourtListener's bulk files (snapshot 2026-09-30) in our case-law database, a second Supabase project. 10.9 million opinions with their text, a words index for search, and the 78.4 million-row citation map behind "which later opinions cite this case". Loader and runbook: `packages/db/scripts/case-text.ts`, [docs/runbooks/case-index.md](runbooks/case-index.md). The app uses it when `SPECTOR_CASE_TEXT_DATABASE_URL` is set, stops a lookup at 10 seconds, and then uses CourtListener live.

**To finish the case-law copy (no new download):**

1. **Prove it on production.** Research searches and cite checks on the live site, timed, compared with CourtListener's answers. Nothing below starts before this passes.
2. **Common words.** "Summary judgment" runs past the 10 seconds and falls back to live. A second, small words index over the much-cited opinions, asked first. **Done (2026-12-31, PR #470)**: two small words indexes over the much-cited opinions (500 citations or more, 81 MB; 50 or more, 749 MB), which the search asks first; the runbook has the build times.
3. **Case lookups move over.** Done in code (2026-12-31): with `SPECTOR_CASE_TEXT_DATABASE_URL` set, the cite check reads case names and citations from the case-law database, which holds the same snapshot (10,174,551 cases, 18,128,049 citations; six lookups in 130 to 190 ms). Left: watch it on production, then delete the 3.6 GB copy from the firm database (owner's yes before deleting). Until then the firm copy is unused but still there.
4. **Which court can overrule which.** The cite check treats only a case's own court and the Supreme Court as able to overrule it. CourtListener's courts file (already downloaded) names each court's parent and jurisdiction; load it so a circuit counts for its district courts and a state's high court for its lower courts. **Done (2026-12-31)**, from our own list of each state's courts and not the courts file (its parent column is a grouping, not an appeal path): `COURTS_ABOVE` in `packages/sources/src/cl-courts.ts`, passed to the citing query, which lists the courts above before the case's own court. Bankruptcy, specialty and territorial courts, and state trial courts outside that list, are not listed and still answer to the Supreme Court alone.
5. **Database size.** Loading needed the Large size. Measure searches on Medium and Small with real queries and keep the smallest that stays inside the 10 seconds (owner approves each size change; it changes the bill). **Medium measured 2026-12-31 (owner's yes), and the database now runs on it** ($59.18 a month against Large's $109.22). Eleven real searches, one at a time: Large 0.7 to 2.3 s; Medium 1.7 to 4.7 s straight after the restart and 1.4 to 3.0 s once warm. Four sets at once on Medium: median 4.5 s, slowest 7.9 s. Citing lookups (0.15 to 0.3 s) and reads (under 0.5 s) did not change. Small (2 GB, against a 7.4 GB search index) is not measured; Medium's margin with four searches at once is already thin.

**To keep it current (the copy ends at its snapshot date):**

6. **Quarterly reload.** CourtListener publishes new bulk files each quarter. Run the loader from a cloud machine, not a laptop: the first load lost a night to the laptop sleeping.
7. **Daily top-up.** Opinions filed after the snapshot come from one live CourtListener search per cite check today, inside that key's 125 requests a day. To cover it ourselves: run Free Law Project's open-source court scrapers (Juriscraper, the code CourtListener itself runs) for the courts we need, daily, and read each new opinion's citations with eyecite (already in `services/verify`) to extend the citation map. Start with the Supreme Court and the federal circuits; add state high courts by which states customers practice in.

**Sources we do not hold yet (each its own pipeline, same pattern: download, load, index, cite to the official text):**

8. **Federal statutes.** The U.S. Code from the Office of the Law Revision Counsel, which publishes every title as XML with release points. Small (under 1 GB). Sections keyed by title and section, with the release date shown to the reader. **Loaded 2027-01-01**: 61,147 sections of 53 titles, current through Public Law 119-162 (2026-12-17), in the case-law database (`law_sections`; loader `packages/db/scripts/us-code.ts`, about ten minutes). The cite check now reads a U.S.C. citation there: whether the section exists, whether it is repealed or moved, whether the subsection cited is in it, and whether quoted words are its words (section lookups 40 to 300 ms). Left: whether the section supports the sentence (a model's judgment, so it needs eval cases first), Research reading statutes (search is built, 90 to 140 ms, not yet called), a new release point each time Congress passes laws (rerun the loader), and the appendix titles, which hold the court rules and are step 10.
9. **Federal regulations.** The eCFR as bulk XML from GovInfo, updated daily, plus the Federal Register for what changed and when. Same shape as the Code. **Loaded 2027-01-01**: 212,812 sections of 49 titles (title 35 is reserved), current through 2026-12-30, in the same table as the Code (`corpus = 'cfr'`; loader `packages/db/scripts/ecfr.ts`, about ten minutes, about 1 GB downloaded). The cite check reads a C.F.R. citation the way it reads a U.S.C. one (lookups 40 to 400 ms). Left: the Federal Register (what changed and when), a daily rerun of the loader, appendices to parts, and whether the regulation supports the sentence.
10. **Federal court rules.** Civil, criminal, appellate, evidence and bankruptcy rules, from the U.S. Code's appendices and the federal courts' published rule sets. Local rules of each district are per-court documents and come later, by demand. **Loaded 2027-01-01**: 529 rules (civil 98, evidence 69, appellate 55, criminal 77, bankruptcy 230), from the appendices to titles 28, 18 and 11 in the same release as the Code and loaded with it (`packages/db/scripts/us-code.ts`; one set per `corpus`: `frcp`, `fre`, `frap`, `frcrp`, `frbp`). The cite check finds a rule cited as "Fed. R. Civ. P. 12(b)(6)", "FRCP 26(f)" or "Federal Rule of Civil Procedure 56(a)" itself (the extractor reads none of them) and reads it like a section: the rule exists, the subdivision exists, quoted words are there, abrogated rules are flagged. Left: the committee notes, the supplemental rules (admiralty, Social Security, habeas), local rules, rules newer than the Code's release, and whether the rule supports the sentence.
11. **State statutes and rules.** No single source exists, and terms differ by state. Take them one state at a time from each legislature's official site, in the order customers practice: check each state's terms before copying, and never present a state's code as official where the state says only its own site is. **California loaded 2027-01-01**: 163,084 sections of the 29 codes, current through 2026-12-27, from the Legislature's weekly data file (public domain, Gov. Code § 10248.5; loader `packages/db/scripts/state-codes.ts`, `corpus = 'ca'`, about 1 GB with its index). The cite check reads a California section cited the Bluebook's way ("Cal. Civ. Proc. Code § 425.16(b)(1)"), the state's own way ("Code Civ. Proc., § 425.16, subd. (b)(1)") or by full name, and checks the section, the subdivision and quoted words (lookups about 45 ms). **Texas loaded 2027-01-01**: 122,356 sections of 27 codes (the Constitution, uncodified laws and Vernon's Civil Statutes are left out), files as of 2027-01-01, from the Legislature's per-code files (`state-codes load tx`, `corpus = 'tx'`). The state says its online text does not replace the official versions, so every Texas result says "as the Legislature publishes it online (not the official version)". A Texas citation is read only with the state's name ("Tex. Penal Code Ann. § 19.02(b)(1)", "Tex. Code Crim. Proc. art. 38.23"); a section the publisher notes as unconstitutional, repealed or amended with its text pending gets a caution. **New York loaded 2027-01-02**: 39,512 sections of 102 laws (the consolidated laws and the court acts: the C.P.L.R., the Penal Law, the Family Court Act and the rest; unconsolidated session laws are left out), current through 2026-12-26, from the State Senate's Open Legislation service (`state-codes load ny`, `corpus = 'ny'`, key in `NY_OPENLEG_API_KEY`). The service's terms allow any use and say it "isn't an official source itself", so every New York result says "as the State Senate publishes it online (not an official source)". A New York citation is read the Bluebook's way ("N.Y. Penal Law § 125.25(1)(a)", "N.Y. C.P.L.R. 3212(b)"), the way the state's courts write it, without the state ("Labor Law § 240 (1)", "Penal Law § 125.25 [1] [a]"), and by lawyers' initials ("CPLR 3211 (a) (7)", "GBL § 349"); a subdivision the state prints as a line opening "1." is found when cited "(1)". A text with a note from the publisher (not yet in effect, expiring, repealed on a later day, two sections given one number) gets a caution that quotes the note. **Florida loaded 2027-01-02**: 24,993 sections of the 638 chapters of the 2026 Florida Statutes, from the Legislature's own pages (Online Sunshine; no bulk data, copyright claimed and named crawlers barred; the owner reports the Legislature's permission, 2027-01-02; `state-codes load fl`, `corpus = 'fl'`, one request a second, a chapter to a page). Every Florida result says "as the Legislature publishes them online" with the edition and the day the pages were read. A Florida citation is read the Bluebook's way ("Fla. Stat. § 768.28(5)") and the state's own ("§ 768.28(5), Fla. Stat. (2026)", "section 95.11(3)(a), Florida Statutes", "s. 57.105, F.S."); a subparagraph is read and checked ("§ 95.11(4)(a)1."). A section with a numbered note from the publisher gets a caution that quotes the note, and one the note says was repealed on a day now past is reported as repealed. Next states in the order customers practice. Left for California: the Constitution, the Rules of Court, a weekly rerun, and whether the section supports the sentence.
12. **Dockets and filings.** **The federal case list loaded 2027-01-01**: 65,320,349 dockets of the district, bankruptcy, appellate and special courts from CourtListener's bulk file of 2026-12-31 (13 GB with its indexes), found by docket number or by name, court and year in 40–550 ms, each with a link to the free copy of its filings and to PACER. The bulk files hold no docket entries, parties or lawyers, so a case's history is still read at CourtListener or PACER; nothing is bought. Next: a Research tool that calls the search, and history on request. The plan as first written: CourtListener's bulk files include the dockets it holds (the RECAP archive); the documents themselves sit in PACER, which charges per page. Load docket entries for search and history; fetch a document only on a person's request, with the cost shown first.

**What stays outside:** treatises, practice guides and other licensed commentary cannot be copied; Research keeps finding those by web search and labels them as such. Every source above is shown with its date, so a reader always knows how current the text in front of them is.

Smaller findings from the load are in [docs/OPEN-ITEMS.md](OPEN-ITEMS.md) under the opinion text store.

---

## 7. Open items

1. Go-live infrastructure (hosted Supabase, Vercel environment, production AI account with zero data retention): when the owner decides.
2. Claude for development: `ant auth login` on this Mac, or `ANTHROPIC_API_KEY` in `apps/web/.env.local`. Without either, AI calls replay recordings at no charge.
3. Budget for expert labelers (law students + 1–2 attorneys) before Verify's benchmark is reviewed (revisit).
4. Profile and Security settings (Phase 0 task C.2) move to Phase 1, with invitations and roles.
