# Cost Savings, Tiers and Anton 3 Credits Implementation Plan

> **Superseded in part (2026-12-06):** `2026-12-06-spector-platform-roadmap.md` now sets the order of work and the fixed decisions. Read it first.

> Paused: tiers, credits, free tier, student plans, per-filing pass (C5–C11, C16–C19). Still available as engineering tasks: C1–C4 and C12–C15.


> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut the cost of each cite check (A0–A6) without changing its accuracy, and add plans, the daily free tier, usage limits and Anton 3 credits.

**Architecture:**
- Cost work lives in `packages/brain`: the provider usage → a run cost record, prompt caching, de-duplication, and a passage-first support check behind a flag.
- Plan definitions and the entitlement math are pure, browser-safe code in `packages/core`.
- Balances live in a Supabase usage ledger with RLS, changed only through server-side SQL functions.
- The web app checks and reserves usage before a run starts, settles it after, and shows the meter.

**Tech Stack:** TypeScript, zod 4, vitest, Supabase Postgres (PGlite in tests), Next.js 16 route handlers, the Anthropic SDK and the Gemini provider through `packages/brain/src/providers`.

**Spec:** `docs/superpowers/specs/2026-12-05-cost-savings-and-anton-credits-proposal.md`, including its "Owner decisions (2026-12-05)" section. Read it with the Phase 1 spec, `docs/superpowers/specs/2026-12-04-phase-1-cite-check-design.md`.

**Order (superseded 2026-12-06):** the order across all three plans is now in `docs/superpowers/plans/2026-12-06-verify-product.md`, under "Owner decisions". In short: C1–C4 and C12–C15 come before the tiers (C6–C9, C16–C18), and a per-filing pass (V5) is added to the tiers. The first customer is the small-firm litigator; the student plan stays as a funnel.

**Earlier order with Phase 1 (kept for reference):**
1. Tasks C1–C3 depend only on the finished pipeline (Phase 1 Tasks 1–10). They run right after Phase 1 Task 10.
2. Then Phase 1 Tasks 11–16.
3. Then C4, C16, C5, C6, C17, C7, C8, C18 and C9. These need the workflow and API routes (Phase 1 Task 11), the live UI (Task 12) and the Supabase sink (Task 15).
4. C10 and C11 build their tooling and flags; their switch-on waits for paid live test runs the owner approves.
5. Then C12–C15.

## Global Constraints

- **Quality gates must not move.**
  - Fabricated citations shown green: 0.
  - Fabricated recall ≥ 0.995.
  - Real citations shown red ≤ 0.02.
  - Misquote recall ≥ 0.99.
  - Unsupported recall ≥ 0.90.
  - No gate moves the wrong way by more than one case against `packages/evals/reports/latest.json`.
- **Paid live test runs** (`pnpm evals:live`) never start without the owner's yes in chat for that run. Cap: $25 per run (`EVALS_LIVE_BUDGET_USD`).
- **Provider names stay server-side.** Provider names and model ids never reach the browser, RunEvents or user-visible database columns. Cost records store a role (`auditor`, `tiebreaker`, `treatmentClassifier`) and token counts, never a provider or model id.
- **Model ids and prices.** Model ids live only in `packages/brain/src/profiles.ts`; per-model prices live next to them in the same file. Changing a binding there needs a test run (CLAUDE.md).
- **Database.** Every new table has RLS and a test in `packages/db/test/`. Migrations are new files. Balances change only through `security definer` SQL functions that the service role calls; the browser reads its own rows only.
- **Free tier** (owner decision):
  - 5 checks a day.
  - Up to 15 case citations per check.
  - 75 credits a month.
  - The day resets at midnight in the user's time zone (default `America/Los_Angeles` when unknown).
  - Lyxe only, with the same verification as paid plans.
- **One credit pool per plan** (owner decision, 2026-12-05, modeled on Google's AI credits and its Free / Plus / Pro / Ultra ladder). Every action costs credits from a single monthly balance:

  | Action | Credits | Our cost after the savings |
  |---|---|---|
  | Full check of one case citation (standard models) | 1 | ~$0.09 |
  | Full check of one case citation with Anton 3 | 2 | ~$0.15 |
  | Accuracy-only check of one case citation (C17) | 0.1 | ~$0.005 |
  | Re-check of an unchanged citation within 14 days (C16) | 0 | ~$0 |
  | Statutes, record cites, not-found and over-cap citations | 0 | — |

- **Plans** (credit amounts are the owner's starting values and will be refined):

  | Plan | Price | Credits/month | Shown as | Models and extras |
  |---|---|---|---|---|
  | `free` | $0 | 75 | "Free" | Lyxe; 5 checks/day, 15 citations each |
  | `student` | $9/mo, $96/yr (.edu) | 150 | "2× Free" | Lyxe, Fyse; Anton 3 on flagged citations; 1-month rollover |
  | `pro` | $99/mo, $990/yr | 1,000 | "13× Free" | All models; Anton 3 on flagged or all citations |
  | `max` | $249/mo, $2,490/yr | 2,500 | "33× Free" | All models; Anton 3 on every citation by default; first in queue; 1-month rollover |
  | `firm` | $199/seat/mo, min 3 seats | 2,000/seat, pooled | "Team" | As `pro`, plus admin caps per member and usage by matter |
  | `school` | custom per school | 150/student | "School" | As `student`, free for students |

  `student_journal` is dropped. Journal cite-checking uses accuracy-only mode: 150 credits cover about 1,500 accuracy-only citations.
- **Running out never strands a paid user.** When credits reach zero:
  - accuracy-only checks continue at no charge, up to 2,000 citations a month;
  - the user can buy a top-up or turn on pay-as-you-go.

  This is Google's "drop to a smaller model" pattern, except that our verification never gets weaker. The check gets narrower, and its label says so.
- **Top-ups**, valid for 12 months and on sale only after C10 and C11 ship (packs lose money at today's costs):
  - 100 credits for $15
  - 500 credits for $65
  - 1,500 credits for $180
  - Pay-as-you-go: $0.18 a credit, up to a monthly limit the user sets.
- **Spend limits that grow with history** (modeled on AI Studio's spend-based tiers). A new paid account's pay-as-you-go limit is at most $50 a month. It rises to $150 after one paid month, and to $500 after three, so card fraud stays small.
- **Accuracy-only citations** (C17) get the badge `accurate`, labelled "Citation accurate · support not reviewed". This badge must never look like `verified`.
- **Free accounts:** a verified email, one account per person, and bot protection at sign-up (C18).
- **Runs.** A started run always finishes. Credits are reserved when the run starts and settled when it ends; citations that cost 0 are refunded.
- **Copy rules.** Copy is plain and in sentence case. It never blames the user and always offers a way forward. Running out never blocks work when a cheaper path exists.

## Review Focus

1. **A user starts two runs at once with only enough balance for one.** Exactly one reservation succeeds. The other gets "You don't have enough Anton 3 credits for this brief" with options.
2. **A run fails partway.** Every reserved citation that never reached the model checks is refunded. The ledger nets to the citations actually checked.
3. **A free user's 5th check of the day is allowed; the 6th is refused** with "You've used today's 5 free checks. They come back at midnight." The count resets at local midnight, not UTC.
4. **The passage-first support check (C10) is switched on.** A citation whose support sits outside the selected passages is never `fail` because of the excerpt. It escalates to the full opinion.
5. **A cached treatment result from yesterday is never shown as today's.** The copy keeps the date it was checked.

---

### Task C1 (A0): Run cost record

**Files:**
- Modify: `packages/brain/src/providers/types.ts` (usage gains `cacheWriteTokens: number`), `providers/anthropic.ts`, `providers/gemini.ts` (fill it, 0 when unknown)
- Modify: `packages/brain/src/profiles.ts` (add `MODEL_PRICES: Record<keyof typeof PROVIDER_MODELS, { inPerM: number; outPerM: number; cacheReadPerM: number; cacheWritePerM: number }>`. Values: opus 4/20/0.20/5; sonnet 2/10/0.10/2.50; haiku 0.10/0.50/0.01/0.125. For `geminiAuditor`, use 3/15/0.15/0 (owner-supplied price, 2026-12-05: $3 input, $15 output including thinking, $0.15 cached input; implicit caching only, no cache-write charge). Env overrides `GEMINI_AUDITOR_PRICE_IN_PER_M` and `GEMINI_AUDITOR_PRICE_OUT_PER_M` exist for when the price changes.)
- Create: `packages/brain/src/cost.ts`, `packages/brain/test/cost.test.ts`
- Modify: `packages/brain/src/citecheck/stages.ts` and `pipeline.ts` (thread a `CostMeter` through the run memo)

**Interfaces:**
- Produces:
  - `type CostRole = "auditor" | "tiebreaker" | "treatmentClassifier"`
  - `class CostMeter { add(role: CostRole, usage: Usage): void; summary(): RunCostSummary }`
  - `interface RunCostSummary { byRole: Record<CostRole, { calls: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; usd: number }>; totalUsd: number; caseCitationsChecked: number }`
  - `interface RunCostSink { write(runId: string, s: RunCostSummary): Promise<void> }`
  - `runCiteCheck` takes an optional `costSink`.
- Rule: the summary never contains a provider name or model id. Test this with `findIdentityLeaks`.

- [ ] Step 1: Write failing tests:
  - known usage produces the exact usd (opus: 1M in + 0.1M out = $6.00);
  - cache reads are priced at the cache rate;
  - Gemini at 1M input + 0.1M output costs $4.50, and cached tokens are priced at $0.15/M;
  - the summary has no identity leaks;
  - a 3-citation fixture run writes one summary with `caseCitationsChecked: 3`.
- [ ] Step 2: Run `pnpm --filter @spector/brain test`. Expected: FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run tests and typecheck. Expected: PASS.
- [ ] Step 5: Commit `feat(brain): run cost record`.

### Task C2 (A1): Cache the opinion text

**Files:**
- Modify: `packages/brain/src/citecheck/prompts/support.ts`, `checks/support.ts`, `providers/anthropic.ts` (cache the opinion layer), `providers/gemini.ts` (this Gemini model supports implicit caching only, with no explicit cache API, so the gain comes from keeping the opinion prefix byte-identical; record the cached-token count Gemini reports in the C1 usage)
- Test: `packages/brain/test/citecheck-model-checks.test.ts`

**Interfaces:**
- The support request becomes: [system layers] → [opinion block, cached] → [proposition + quote + task]. The opinion block's bytes depend only on `sourceId` and the opinion text, never on the citation.
- Bump `SUPPORT_PROMPT_VERSION` and add a note in `prompts/VERSIONS.md`.

- [ ] Step 1: Write failing tests:
  - two citations to the same opinion produce byte-identical prefixes up to the end of the opinion block;
  - the Anthropic request marks that block `cache_control: ephemeral`;
  - the proposition appears only after it;
  - fixture evals are unchanged.
- [ ] Step 2: Run the tests and see them fail.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `pnpm --filter @spector/brain test && pnpm evals`. Expected: PASS, gates unchanged.
- [ ] Step 5: Commit `feat(brain): cache opinion text across support checks`.

### Task C3 (A3): Check each claim once per brief

**Files:**
- Modify: `packages/brain/src/citecheck/stages.ts` (run memo gains `support: Map<string, Promise<CheckResult>>`)
- Test: `packages/brain/test/citecheck-pipeline.test.ts`

**Interfaces:**
- The key is `${sourceId}|${normalize(proposition)}|${normalize(quotedText ?? "")}`, where `normalize` lowercases, collapses whitespace and strips citation-signal words (see, see also, cf.).
- Different propositions are never shared.

- [ ] Step 1: Write failing tests:
  - a full citation and an `Id.` with the same proposition make one auditor call;
  - the same case with two different propositions makes two calls;
  - both citations get the same support result.
- [ ] Steps 2–4: Fail, implement, pass. Then run `pnpm evals`; gates unchanged.
- [ ] Step 5: Commit `feat(brain): one support check per claim per brief`.

### Task C4 (A2): Shared treatment cache

Runs after Phase 1 Task 15.

**Files:**
- Create: `supabase/migrations/<ts>_treatment_cache.sql`. Table `treatment_cache(cluster_id bigint, checked_on date, result jsonb, primary key (cluster_id, checked_on))`, with RLS on and no client policies (service role only).
- Create: `packages/brain/src/citecheck/treatment-store.ts`
- Test: `packages/db/test/treatment-cache.test.ts`, `packages/brain/test/treatment-store.test.ts`

**Interfaces:**
- `supabaseTreatmentStore(client, today): TreatmentStore`. It implements Task 9's interface.
  - `get` returns only rows with `checked_on = today`.
  - Rate-limited outcomes are never stored.
  - Store errors are swallowed and logged. The guard from the Task 9 deferred minor wraps get and set, so a store failure falls back to a live search and never fails a check.

- [ ] Step 1: Write failing tests:
  - RLS: anon and authenticated users can't read or write;
  - a store hit skips `findNegativeTreatment`;
  - yesterday's row is ignored;
  - a throwing store still yields a treatment result.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: shared daily treatment cache`.

### Task C5 (A4): Nightly treatment refresh at batch price

**Files:**
- Create: `packages/brain/src/providers/batch.ts` (Anthropic Message Batches for the treatment classifier only; read the SDK docs in the claude-api skill before writing)
- Create: `apps/web/app/api/cron/treatment-refresh/route.ts`
- Modify: `apps/web/vercel.json` to add a schedule (read the vercel-schedules skill first). Keep the existing `installCommand` exactly as it is.

**Interfaces:**
- `refreshTreatmentCache(deps): Promise<{ refreshed: number }>`. It re-checks yesterday's most-cited 200 clusters into today's cache through the batch API, so morning checks hit the cache.
- The route checks the `CRON_SECRET` header.

- [ ] Step 1: Write failing tests (batch client mocked):
  - 3 clusters become 1 batch with 3 requests;
  - results land in the store;
  - a batch error leaves the cache untouched;
  - the route refuses a request without the secret.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: nightly treatment refresh at batch price`.

### Task C6: Plans and entitlements (core)

**Files:**
- Create: `packages/core/src/plans.ts`, `packages/core/test/plans.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- `PlanId = z.enum(["free","student","pro","max","firm","school"])`.
- `PLANS: Record<PlanId, PlanEntitlements>`, using the Global Constraints table. `PlanEntitlements` has these fields:
  - `checksPerDay: number | null`
  - `citationsPerCheck: number | null`
  - `creditsPerMonth: number`
  - `freeAccuracyAfterZero: number` (0 for free and student; 2,000 for paid plans)
  - `CREDIT_COST: { full: 1, anton: 2, accuracy: 0.1, reuse: 0 }`. Credits are stored as integer tenths, so 0.1 credit = 1 unit and there is no floating-point drift.
  - `models: SpectorModelId[]`
  - `antonScope: "none" | "flagged" | "all"`
  - `rolloverMonths: 0 | 1`
  - `queuePriority: boolean`
- `quoteRun(input: { plan: PlanId; model: SpectorModelId; caseCitations: number; flaggedOnly: boolean; usage: UsageSnapshot }): RunQuote`.
  - `RunQuote = { allowed: true; citations: number; credits: number } | { allowed: false; reason: QuoteBlock; options: QuoteOption[] }`.
  - Blocks: `daily_checks`, `citations_per_check`, `credits`, `model_not_in_plan`.
  - Options: `use_model`, `flagged_only`, `accuracy_only`, `top_up`, `pay_as_you_go`, `wait_until`.
- `USAGE_COPY`: one exact string per block. Examples:
  - `daily_checks` = "You've used today's 5 free checks. They come back at midnight."
  - `credits` = "You don't have enough Anton 3 credits for this brief."
- `warnLevel(used, total): null | 75 | 90 | 100`
- Rule: no provider names. Core stays browser-safe.

- [ ] Step 1: Write failing tests:
  - a quote truth table for each plan and each block;
  - the free 6th check is blocked with the `wait_until` option;
  - a free check of 16 citations is blocked and offers to check the first 15;
  - Anton on `student` without flaggedOnly is blocked with the `flagged_only` option;
  - warn levels at 74, 75, 90 and 100%.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(core): plans, entitlements and run quotes`.

### Task C7: Usage ledger (database)

**Files:**
- Create: `supabase/migrations/<ts>_usage_ledger.sql`.
  - Tables:
    - `account_plans(user_id, plan_id, firm_id null, timezone, period_start)`
    - `usage_ledger(id, user_id, firm_id null, run_id null, kind check in ('grant','reserve','charge','refund','topup','admin_grant'), unit check in ('citation','credit','check'), amount int, created_at)`
  - Functions (`security definer`, execute granted to `service_role` only):
    - `reserve_usage(user, run, citations, credits)` returns `ok boolean`. It uses an advisory lock per user (or firm) and checks the balance and the daily count in the user's time zone.
    - `settle_usage(run, citations_used, credits_used)` charges what was used and refunds the rest.
    - `usage_snapshot(user)` returns balances, today's checks and period end.
  - RLS: users select their own rows; no client writes.
- Test: `packages/db/test/usage-ledger.test.ts`

- [ ] Step 1: Write failing tests:
  - two concurrent reservations against a balance for one: exactly one ok;
  - settle refunds the unused part, and the ledger nets correctly;
  - the daily count resets at local midnight (a user in `America/New_York` at 23:59 and at 00:01);
  - users can't read others' rows;
  - anon and authenticated users can't call the functions.
- [ ] Steps 2–4: Fail, implement, pass. Run `pnpm --filter @spector/db test`.
- [ ] Step 5: Commit `feat(db): usage ledger with atomic reserve and settle`.

### Task C8: Enforce limits when a run starts

**Files:**
- Modify: the run-start route from Phase 1 Task 11, and the workflow's finish step.
- Create: `apps/web/lib/usage.ts`
- Test: route tests next to Phase 1 Task 11's.

**Interfaces:**
- `POST` run start:
  1. Extract the text (already in the route).
  2. Count case citations with the same finder the run uses.
  3. `quoteRun`.
  4. `reserve_usage`.
  5. Start the workflow.
- The response gains `quote`. A blocked quote returns 402 with `{ reason, copy, options }`.
- The finish step calls `settle_usage` with citations that reached the model checks, and writes the C1 cost summary through a server-only `RunCostSink` (table `run_costs`, RLS with no client access, created in this task's migration with its test).
- A new `POST /api/runs/quote` returns the quote without starting a run, for the confirmation dialog.

- [ ] Step 1: Write failing tests:
  - the over-limit 402 has the exact copy;
  - a failed run refunds everything after the last checked citation;
  - two parallel starts: one 402;
  - the free tier allows the 5th check and refuses the 6th;
  - `run_costs` is written and has no identity leaks.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(web): reserve and settle usage around runs`.

### Task C9: Usage meter and Anton 3 flows in the UI

**Files:**
- Create: `apps/web/components/usage/{UsageMeter.tsx,RunQuoteDialog.tsx,OutOfUsage.tsx}`
- Modify: the composer (shows the quote before a run), the run view (adds "Re-check flagged citations with Anton 3"), the settings page (shows the plan and usage).
- Test: component tests in the web app's existing test setup.

**Rules:**
- Follow the Ink & Glass system with Spector Blue `#3366EE`, no gradients.
- The meter shows the reset time ("Resets Jan 1", or for free "5 of 5 left today · resets at midnight").
- Warnings at 75% and 90%.
- At zero, offer the cheaper model first, then top-up and pay-as-you-go. Until payments exist, those two show "Ask your admin" (firm) or "Coming soon".
- The flagged re-check quotes only amber and red case citations.

- [ ] Step 1: Write failing tests:
  - the dialog shows exact credits and balance;
  - the 90% warning appears;
  - the out-of-usage options are in order;
  - the flagged re-check counts only amber and red citations.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(web): usage meter, run quotes and flagged Anton 3 re-check`.

### Task C10 (A5): Passage-first support check (behind a flag)

**Files:**
- Create: `packages/brain/src/citecheck/passages.ts`
- Modify: `checks/support.ts`
- Modify: `packages/evals/src/cli.ts` (adds `--support-mode=full|passages`)

**Interfaces:**
- `selectPassages(opinion, c, budgetChars = 32000): { text: string; pages: number[] }`. It takes the pin-cite pages ±1 plus the top passages by term overlap with the proposition and quote, in document order.
- `supportCheck` uses passages when `SPECTOR_SUPPORT_MODE=passages`.
  - Any verdict other than `supported` re-runs on the full opinion, and the full result wins.
  - The supporting quote is still checked against the full opinion.
- Shadow mode: when `SPECTOR_SUPPORT_SHADOW_RATE` > 0, a random share of runs also computes the other mode and records agreement in `run_costs`. Results are never shown to users.
- Default: `full`. Switching to `passages` in production needs a paid live run approved by the owner and a shadow week with ≥ 99% agreement in which every disagreement leans to amber.

- [ ] Step 1: Write failing tests:
  - pin pages are always included;
  - the budget is respected;
  - a non-supported verdict in passages mode escalates to the full opinion (2 auditor calls);
  - a supported verdict in passages mode makes 1 call;
  - fixture evals are unchanged in both modes.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(brain): passage-first support check behind a flag`.
- [ ] Step 6 (owner gate): ask the owner to approve one paid live run comparing `full` and `passages`. Record the result in `packages/evals/reports/`.

### Task C11 (A6): Second-opinion effort test

**Files:**
- Modify: `packages/evals/src/cli.ts` (adds `--tiebreak-effort=max|xhigh|high`, which overrides `FIXED_ROLES.tiebreaker.effort` for the run only)
- Modify: `packages/evals/src/cost.ts` (the estimate shows each effort level)

**Rules:**
- No change to `profiles.ts` in this task.
- After the owner approves a paid live run per effort level, pick the lowest effort that keeps every gate. Change `profiles.ts` in a separate commit that cites the report.

- [ ] Step 1: Write failing tests:
  - the flag overrides effort for that run only;
  - the default stays `max`;
  - the cost estimate differs by effort.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(evals): second-opinion effort comparison`.
- [ ] Step 6 (owner gate): ask the owner before each paid run.

---

## Milestone: Fewer CourtListener requests (owner decision, 2026-12-05)

**Why:** the CourtListener API allows 5 requests a minute, 50 an hour and 125 a day. That covers only about 5 briefs a day across all users, and the treatment search uses most of it.

**What changes:** a local copy built from Free Law Project's bulk data takes over existence lookups and treatment. Free sources (the case.law archive and GovInfo) provide opinion text. The live API stays only for cases newer than the last bulk refresh. The accuracy gates must not move.

These tasks run after C4.

### Task C12: Load CourtListener bulk data

**Files:**
- Create: `packages/sources/scripts/load-cl-bulk.ts`, `supabase/migrations/<ts>_cl_bulk.sql`, `packages/db/test/cl-bulk.test.ts`, and `docs/runbooks/cl-bulk.md` (how to refresh it, and the data date).

**Interfaces:**
- Tables, all service-role only with RLS on (no client policies):
  - `cl_clusters(id, case_name, court_id, date_filed, citations text[])`
  - `cl_citation_index(normalized_cite text primary key, cluster_id)`
  - `cl_cites(citing_opinion_id, citing_cluster_id, cited_cluster_id)` from the citation graph
  - `cl_bulk_meta(dataset, snapshot_date)`
- Before writing the loader, read Free Law Project's current bulk-data documentation. Record the exact file names, columns and snapshot schedule in the runbook.
- Load only the columns above. Do not load full opinion text.
- Normalize cites the same way the lookup stage does. Reuse its normalizer; don't write a second one.

**Steps:**
- [ ] Step 1: Write failing tests:
  - RLS: anon and authenticated users can't read the tables;
  - the loader is idempotent (loading twice gives the same row counts);
  - the cite normalizer matches the lookup stage's on 20 sample cites.
- [ ] Steps 2–4: Run them and see them fail, implement, run them and see them pass. Test with a small fixture slice of the bulk files, not the full download.
- [ ] Step 5: Commit `feat(sources): CourtListener bulk-data tables and loader`.
- [ ] Step 6: Load a partial set now; the full load comes later (owner decision, 2026-12-05).
  - Load only what fits in the project's current Supabase storage, leaving at least 30% free. Check the current database size and the plan's included disk first.
  - Load in this order, stopping at the limit:
    1. Supreme Court
    2. Federal courts of appeals
    3. Federal district courts
    4. State supreme courts
    5. Everything else
  - Record which courts were loaded in `cl_bulk_meta` and in the runbook.
  - Cites outside the loaded set return `unknown` and go to the live API, so the partial load never changes an answer, only how many requests we make.
  - The full load waits until the owner adds storage. Before then, state the expected size and the cost of the add-on.

### Task C13: Look up existence locally first

**Files:**
- Modify: `packages/brain/src/citecheck/lookup.ts` to add a local source.
- Create: `packages/sources/src/cl-local.ts`.

**Interfaces:**
- `lookupLocal(cites): Promise<Map<string, LocalHit | "absent" | "unknown">>`.
  - Cites dated after `cl_bulk_meta.snapshot_date`, or whose reporter isn't recognized, return `unknown`. Only `unknown` cites go to the live API.
- The existence rule doesn't change. A local `absent` counts the same as a CourtListener 404, and only for reporters the bulk data covers. `asked` still names "CourtListener", and the reason gains "(data as of <snapshot_date>)".

**Steps:**
- [ ] Step 1: Write failing tests:
  - a brief whose cites are all local makes 0 live API requests;
  - a cite newer than the snapshot goes to the live API;
  - local `absent` gives the same existence outcome as an API 404;
  - fixture test results are unchanged.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(brain): local-first citation lookup`.

### Task C14: Treatment from the citation graph

**Files:**
- Modify: `packages/brain/src/citecheck/checks/treatment.ts`.
- Create: `packages/sources/src/citing-snippets.ts`.

**Interfaces:**
- `citingSnippets(clusterId, limit = 10): Promise<SourceResult<TreatmentSnippet[]>>`.
  - It finds the citing opinions in `cl_cites`, newest first.
  - For each, it fetches the text from the case.law archive, or from GovInfo for federal opinions after the archive's range, and extracts the sentences around the cited case's citation.
  - Only when neither has the text does it fall back to a live CourtListener text request.
- The treatment check uses `citingSnippets` first and the live search only for cases newer than the snapshot. Rules R12, R12a, R13a, R17, R27 and R28 still apply.
- Pass copy names the data date: "No negative treatment found (as of <snapshot_date> data, checked <today>)".

**Steps:**
- [ ] Step 1: Write failing tests:
  - Brown, with a fixture citation graph, yields snippets that name Brown;
  - the live search is not called for a pre-snapshot case;
  - a negative snippet gives warn;
  - with no snippets and no table hit, the result is a pass only when the graph lookup succeeded;
  - a failed text fetch is never counted as neutral.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(brain): treatment from the citation graph`.

### Task C15: Scheduled refresh and the quality check

**Files:**
- Create: `apps/web/app/api/cron/cl-bulk-refresh/route.ts`, or a runbook-driven manual job if the bulk files are too large for a function. Decide which after C12 measures the file sizes, and record the choice.
- Modify: `packages/evals/src/cli.ts` to add `--lookup=api|local`.

**Rules:**
- The refresh updates `cl_bulk_meta.snapshot_date` only after a complete, successful load. A failed refresh leaves the previous snapshot in place.
- Before switching production to local-first, run the free fixture tests in both modes; every gate must be unchanged.
- Then run one paid live comparison, after the owner says yes.
  - Run only the overruled and treatment cases, in both modes. Only the treatment classifier (the cheapest model) reads the new snippets, so print the estimate first. It should be a few dollars, well under the $25 cap.
  - The overruled and treatment numbers must be equal or better in local mode.

**Steps:**
- [ ] Step 1: Write failing tests:
  - a failed refresh keeps the old snapshot date;
  - `--lookup=local` makes 0 live CourtListener requests on the fixture set.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: bulk-data refresh and lookup-mode comparison`.
- [ ] Step 6 (owner gate): ask the owner to approve the paid live comparison run.

---

## Milestone: Student fit and account protection (owner decision, 2026-12-05)

### Task C16: Free re-checks of unchanged citations

Runs after C4.

**Files:**
- Create: `supabase/migrations/<ts>_check_reuse.sql`. Table `check_reuse(user_id, key text, results jsonb, created_at, primary key (user_id, key))`, with RLS so users can select only their own rows and no client writes.
- Create: `packages/brain/src/citecheck/reuse.ts` and `packages/db/test/check-reuse.test.ts`.
- Modify: `stages.ts` (look up reuse before the checks run), and the C8 settle step (reused citations are not charged).

**Interfaces:**
- `reuseKey(c, rc, versions, profile): string`. It is a hash of:
  - the normalized citation;
  - the normalized proposition;
  - the normalized quote;
  - `rc.sourceId`;
  - `SUPPORT_PROMPT_VERSION` and `TREATMENT_PROMPT_VERSION`;
  - the Spector model profile id.
- A hit younger than 14 days reuses the existence, metadata, pin cite, quote and support results.
- Treatment always runs, through the daily cache.
- The emitted `check_completed` events are identical to a fresh check, and the badge is recomputed with today's treatment.
- A prompt-version change invalidates every key.

**Steps:**
- [ ] Step 1: Write failing tests:
  - an unchanged re-check makes 0 auditor calls and is not charged;
  - changing the proposition by one word makes a fresh check;
  - a bumped prompt version makes a fresh check;
  - a 15-day-old row is ignored;
  - treatment still runs;
  - users can't read each other's rows.
- [ ] Steps 2–4: Run the tests and see them fail, implement, then run them and see them pass. Then run `pnpm evals`; every gate must be unchanged.
- [ ] Step 5: Commit `feat: free re-checks of unchanged citations`.

### Task C17: Accuracy-only mode and the `accurate` badge

Runs with C6–C9.

**Files:**
- Modify in `packages/core`: badge, checks and run-summary. Add the badge `accurate` to the badge enum with the label "Citation accurate · support not reviewed".
- Modify: `packages/brain/src/citecheck/stages.ts`, which reads `mode: "full" | "accuracy"` from deps.
- Modify: `packages/core/src/plans.ts`. `quoteRun` takes the mode, and accuracy citations cost `CREDIT_COST.accuracy`.
- Modify: the UI badge and its legend. Follow the Ink & Glass system; the `accurate` badge must be visually distinct from `verified` and must not use the verified green.

**Interfaces:**
- In accuracy mode:
  - support is `not_applicable` with "Support isn't reviewed in accuracy mode";
  - no auditor or tie-breaker call is made;
  - existence, metadata, pin cite, quote and treatment run as usual.
- `decideBadge`:
  - gives `accurate` when every run check passed and support is `not_applicable` because of accuracy mode;
  - `accurate` never appears in full mode;
  - fail and caution rules are unchanged.
- `runSummary` counts `accurate` separately from verified, for example "12 accurate (support not reviewed)".
- Accuracy-mode citations cost 0.1 credit each. After a paid plan hits zero credits, they are free up to `freeAccuracyAfterZero`.

**Steps:**
- [ ] Step 1: Write failing tests:
  - accuracy mode makes 0 model calls apart from treatment;
  - a correct citation gets `accurate`, never `verified`;
  - a misquote is still `unverified`;
  - the summary copy matches;
  - the quote draws from the accuracy allowance;
  - the badge contrast passes the UI test setup's accessibility check;
  - no provider names appear.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: accuracy-only mode with its own badge`.

### Task C18: Protect free accounts

Runs with C8.

**Files:**
- Modify: the sign-up route and form from the auth setup.
- Read the vercel:botid skill first, then add BotID checks to sign-up and to run start for free accounts.

**Rules:**
- Runs need a verified email. An unverified account sees "Confirm your email to start checking" with a resend button.
- One free account per verified email; plus-addressing and dots in Gmail count as the same address.
- A BotID "bot" verdict blocks sign-up with a plain message and logs the event. Never bypass or auto-solve a challenge.
- Paid accounts are not BotID-gated at run start.

**Steps:**
- [ ] Step 1: Write failing tests:
  - an unverified account can't start a run, with the exact copy;
  - `a.b+x@gmail.com` and `ab@gmail.com` count as one free account;
  - a bot verdict blocks sign-up (BotID mocked).
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat: free account protection`.

### Task C19 (A7): Lower the Gemini auditor's thinking effort (added 2026-12-05)

**Why:** with the owner-supplied price ($3 input, $15 output including thinking, per 1M tokens), the Gemini auditor is the largest cost per citation.

**Files:**
- Modify: `packages/evals/src/cli.ts`, adding `--auditor-effort=high|medium|low`. It overrides `FIXED_ROLES.auditor.effort` for that run only.
- Modify: `packages/evals/src/cost.ts`, so the estimate is shown per effort level.

**Rules:**
- This task does not change `profiles.ts`.
- After one paid live run per effort level, each approved by the owner, keep the lowest effort that holds every gate, including the right-reason support gate. Change `profiles.ts` in a separate commit that cites the report.

**Steps:**
- [ ] Step 1: Write failing tests:
  - the flag overrides the auditor's effort for that run only;
  - the default stays `high`;
  - the estimate differs by effort.
- [ ] Steps 2–4: Run the tests and see them fail, implement, then run them and see them pass.
- [ ] Step 5: Commit `feat(evals): auditor effort comparison`.
- [ ] Step 6 (owner gate): ask the owner before each paid run.

## Owner items (not code)

- **Human spot-check:** a person with legal training checks the 5% random sample listed in `packages/evals/reports/latest.md`.
- **First paid live run:** use `--sample` to stay inside CourtListener's daily 125 requests (a full 720-case run is estimated at about $149, over the cap). It gives the real baseline for C10, C11 and C19.
- **Free Law Project:** send the higher-limits email.

**Final gate:** `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, all green.
