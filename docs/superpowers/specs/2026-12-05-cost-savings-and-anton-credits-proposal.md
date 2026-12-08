# Cost savings and Anton 3 credits: proposal

Status: proposal for the owner's review. Nothing here is built yet.
Date: 2026-12-05

## Why

A cite check costs about $0.075 per case citation on the standard plans and about $0.25 on Anton 3. That is about $28–34 per user per month on standard plans and about $96–102 on Anton 3, if a user checks 3 briefs of 30 citations each week. Almost all of it is the support check, where a model reads the whole opinion for each citation.

The goal is to cut that cost without lowering accuracy, and to sell Anton 3 in a way that covers its cost without frustrating users.

## Part A: Cost savings

### What can't change

These are the accuracy gates from the spec. Every change below must keep them:

- No fake citation ever shows as verified (green).
- Real citations flagged red: at most 2%.
- Misquotes caught: at least 99%.
- Unsupported claims caught: at least 90%.
- No gate gets worse by more than one case compared with the last report (the spec's regression rule).

### How each change is tested

1. **Free fixture test run** (`pnpm evals`). It must pass. This catches broken wiring.
2. **Paid live test run, before and after**, on the same set of cases. This catches changes in the models' answers. Each run needs the owner's yes and stays under $25. Changes are grouped so that one before/after pair covers several of them.
3. **Shadow mode** for changes that alter what a model sees (A5). For a week, run old and new on 5% of real checks and compare the answers. Ship only if they agree on at least 99% of support results and every disagreement leans toward amber, never toward green.

### The changes, in build order

| # | Change | Saving | Risk to accuracy | Test needed |
|---|---|---|---|---|
| A0 | **Measure cost per run.** Record the tokens each check uses (server-side only, no provider names). Show cost per check and per citation on an internal dashboard. | 0, but every other row depends on it | None | Unit tests |
| A1 | **Cache the opinion text.** Each model request starts with the same fixed part: the instructions, then the opinion. The claim being checked comes last. Repeated opinions (Brown, Twombly, a case cited 5 times in one brief) cost about 5% on Claude ($0.20 instead of $4 per million tokens). Use Gemini's caching the same way; check its current docs when building. | 20–40% | None. The model gets exactly the same input. | A test that the fixed part is byte-for-byte identical across citations. Watch the cache-hit numbers in A0. |
| A2 | **Share treatment results across users**, per case per day. This extends ruling R33, which reuses them within one run. | Small in money; large for the CourtListener limit | None. The result still shows its date. | Unit tests |
| A3 | **Check each claim once per brief.** Same case, same claim and same quote means one support check, reused for the short forms. | 5–15% | None | Unit tests |
| A4 | **Run background work at half price** with the batch option: nightly re-checks of saved briefs and treatment refreshes. Live checks stay full speed. | 50% on background work | None. Same models, same input. | Unit tests |
| A5 | **Send the relevant pages first.** Give the support check the pin-cite pages plus the best-matching passages. If the answer is anything other than "supported", re-check against the full opinion. A short excerpt can therefore only confirm a citation; it can never be the reason one fails. | 50–70% of support cost | Low, by design. The risk is a model calling an excerpt "supported" when the full opinion would not. | Paid before/after run, plus shadow mode |
| A6 | **Lower the second opinion's effort** (it runs at the highest level today). Test one level lower and two levels lower, and keep the lowest that holds every gate. Changing `profiles.ts` requires a test run (CLAUDE.md). | 30–50% of the second-opinion cost; the biggest win for Anton 3 | Medium until measured | Paid before/after run |

### Projected cost per user per month

These use the same assumptions as above.

| Plan | Today | After A1–A4 | After A5–A6 |
|---|---|---|---|
| Standard | ~$30 | ~$20 | ~$10–14 |
| Anton 3 | ~$100 | ~$70 | ~$35–45 |

### When

- **Right after Phase 1 merges:** A0–A3. No paid run is needed; free fixture runs cover them.
- **With the first live test run** (needs the owner's yes, up to $25): measure today's baseline.
- **Next:** one paid run covering A5 and A6, then shadow mode for A5.
- **Whenever saved briefs exist:** A4.

## Part B: Anton 3 credits

### What Claude Code's limits teach

Claude's plans share one usage pool across chat and Claude Code. The pool has a rolling 5-hour session window, a separate weekly cap, and a usage bar in settings. When the included usage runs out, a monthly extra-usage budget billed at API rates can take over ([DataCamp](https://www.datacamp.com/tutorial/claude-code-usage-limits), [allthings.how](https://allthings.how/claude-code-usage-limits-explained-pro-max-and-weekly-caps/), [Hashnode](https://hashnode.com/blog/claude-code-usage-limits)).

What works, and we should copy:
- A visible meter showing when it resets.
- Warnings before the limit.
- A paid way to keep going.

What frustrates users, and we should avoid:
- **Limits are opaque.** Anthropic publishes no exact numbers, and the weights change.
- **Work stops halfway.** This session's own Task 10 agent was cut off by a weekly limit partway through its work.
- **Locked out during the 5-hour window, or by a weekly cap**, when the user had other plans for the week.

Lawyers work to filing deadlines. A cap that resets in 5 hours or next week hits them at exactly the wrong moment.

### Proposed design

1. **One credit = one case citation checked with Anton 3.** Users already know roughly how many citations their brief has, so the unit is predictable. Citations that never reach the model checks (not found, over the run's cap, statutes) are free.
2. **A price shown before the run, every time.** For example: "This brief has 42 case citations. Anton 3 uses 42 credits (you have 310 left). Or run it on Sylis at no credit cost."
3. **A started run always finishes.** Credits are reserved when the run starts. Citations that end up costing nothing are refunded when it ends. Nothing is ever cut off partway.
4. **A monthly allowance, not 5-hour or weekly windows.** Each plan includes a monthly amount, and up to one month's worth of unused credits rolls over, which suits deadline-heavy months. A fair-use ceiling stops abuse only (for example, more than 3 times a plan's monthly allowance in one day). It is never a normal limit.
5. **"Re-check flagged citations with Anton 3."** The default run uses the user's standard plan. Afterward, one button sends only the amber and red citations through Anton 3. Anton 3's extra value is a second opinion on every citation, and that matters most on the uncertain ones. A typical brief would use 5–10 credits this way instead of 30–60. Users still get Anton 3's rigor where it counts, at a fraction of the cost.
6. **Running out never blocks work.** Warnings appear at 75% and 90% used. At zero the user can:
   - run on Sylis, which is always included;
   - buy a top-up pack;
   - turn on pay-as-you-go with a monthly spending limit they set themselves.
7. **Firm pools.** A firm shares one pool, with optional per-member caps set by an admin. Every check shows who used how many credits, to fit how firms bill clients by matter.
8. **Students** get a small monthly allowance: enough for the final draft of a memo or brief, which is the moment they care about.

### Example numbers

These are placeholders to show the shape. Set real prices after A0 and the first live run.

- Anton 3 costs us about $0.25 per citation today, and about $0.10–0.12 after A5–A6.
- A top-up of 250 credits for $49 is $0.20 per credit. That loses money at today's cost and has about a 40–50% margin after the savings. **So launch Anton 3 credits only after A5 and A6 ship**, or price them about 2× higher until then.
- Included allowances, for example: standard plan 150 credits a month, about 5 full Anton 3 briefs or about 20 flagged-only re-checks. Student plan 50.

### How it would be built

- A `credit_ledger` table in Supabase: grants, reservations, charges and refunds. Every row is tied to a run, with row-level security (RLS) and a test, per CLAUDE.md.
- The balance is checked and reserved on the server when a run starts. The browser only shows the meter.
- The price shown before the run comes from the same citation finder the run uses, so the quote and the charge match.

## Part C: Feedback

1. **The CourtListener limit matters more than model cost.** 125 requests a day fits only about 5 briefs a day across all users. Resolve higher-volume access with Free Law Project before launch. A2 helps, but it can't fix this alone.
2. **Measure before pricing.** We don't record actual cost per run yet. A0 is the cheapest, highest-value item here, and every number in this document is an estimate until it exists.
3. **Most of the cost is the support check**, not the lookup or the code checks. A1, A5 and A6 target it directly; the others are small.
4. **Make "flagged-only Anton 3" the main way to use Anton 3**, with "run everything on Anton 3" as an option. It is cheaper for us and gives users the same benefit in practice.
5. **Charge per citation, not per token.** Users can predict citations; they can't predict tokens. We take on the variation in opinion length. If very long opinions skew costs, handle that with a small surcharge per long opinion later, not by making the unit complicated.
6. **Don't copy Claude's 5-hour windows.** They suit coding, which happens in steady bursts. They don't suit deadline-driven legal work.
7. **The Gemini price is still unknown.** The auditor model (`gemini-4-neon`) runs on every citation, so its price changes every number here. Confirm it before setting prices.
8. **Budget for paid test runs.** This plan needs about 2–3 paid live runs (up to $25 each) over its life, plus shadow mode on 5% of real traffic for a week (small).

## Owner decisions (2026-12-05)

- Build A0–A6 and the tiers and credits now. The numbers will be refined later.
- **Free tier: 5 checks a day, like ChatGPT's free tier.** Claude's calls to make it affordable:
  - each free check covers up to 15 case citations, plus a ceiling of 150 citations a month;
  - the day resets at midnight in the user's time zone;
  - the free tier uses the same verification as paid plans (the quality rule), on Lyxe only.
  Without the ceiling, one free account used to the maximum would cost about $60 a month after the savings.
- Tiers, limits, credits and top-ups are as proposed in Part B and in the chat (Free, Student $9/$60 a year, Solo $99, Pro Max $249, Firm $199 per seat, school license). Card payment, through a payment provider the owner sets up, is a later step. Until then, top-ups and pay-as-you-go are granted by an admin.
- Student fit (owner, "add all fixes and changes"):
  - Student plan: $80 a year (was $60), with 1-month rollover.
  - New `student_journal` plan: $19 a month, with 300 full and 2,000 accuracy-only citations and 30 credits.
  - School licenses get the journal allowance.
  - Unchanged citations re-checked within 14 days are free.
  - New accuracy-only mode, with its own `accurate` badge: "Citation accurate · support not reviewed".
  - Credit packs go on sale only after A5 and A6.
  - Free accounts need a verified email, one account per person and bot protection.
- Pricing restructured, modeled on Google AI Studio and the Gemini plans (owner: "good usage for users, clarity on tiers and profit for us"). It replaces the tier table above.
  - **One credit pool:** a full citation costs 1 credit, an Anton 3 citation 2, an accuracy-only citation 0.1, and an unchanged re-check 0.
  - **Tiers:**

    | Plan | Price | Credits a month |
    |---|---|---|
    | Free | $0 | 75 (5 checks a day) |
    | Student | $9 a month or $96 a year | 150 |
    | Pro | $99 a month | 1,000 |
    | Max | $249 a month | 2,500 |
    | Firm | $199 per seat | 2,000 per seat |
    | School | custom | 150 per student |

    Each tier's allowance is shown as a multiple of Free.
  - **When credits run out:** paid users keep free accuracy-only checks, up to 2,000 a month.
  - **Top-ups:** 100 credits for $15, 500 for $65, or 1,500 for $180. Pay-as-you-go is $0.18 a credit.
  - **Spending limits grow with account history:** $50 at first, then $150, then $500.
  - The Student Journal plan is dropped; accuracy-only mode covers journal work.
