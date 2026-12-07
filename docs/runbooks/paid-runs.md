# Paid runs: the spend cap

Every live model call goes through one spend ledger. That covers the evals live runner, the app's live
checks and live chat, in every checkout and worktree on the machine. Before a request is sent, the ledger
reserves the call's worst case. If that would pass the cap, the call is refused. Fixture runs
(`pnpm evals`, `SPECTOR_FIXTURE_MODE=true`) never touch the ledger and cost nothing.

## The ledger file

- It lives at `~/.spector/spend.json`: one file for the machine, outside every checkout. All worktrees
  share one total, and `git clean` cannot reset it. `SPECTOR_SPEND_FILE` overrides it. It must be an
  absolute path; a relative one refuses every live call. Every process that should share the total must
  use the same file.
- **A missing or unreadable ledger refuses every live call.** Nothing creates it except the owner's
  confirmed command (below). Deleting it does not reset the total to $0. It stops all live calls.
- **A damaged ledger refuses every live call too.** That means a file that is not valid JSON, or any amount
  that is not a finite, non-negative number. `pnpm spend:status` prints `DAMAGED:` with the reason.
  Repairing it is the owner's call: fix the file by hand, or delete it and run the confirmed reset (the
  recorded total is then lost).
- The file holds tier names (`top`, `mid`, `small`, `auditor`), never model ids. It also holds the
  stored cap and a dated history of creation, resets and cap changes.

## Set up (owner, once)

```sh
SPEND_RESET_CONFIRMED=yes pnpm spend:reset --cap 30
```

This creates the ledger with a stored cap of $30.

## The cap rule

- **Effective cap** = the lower of the **stored cap** (in the ledger) and `SPECTOR_SPEND_CAP_USD`
  (in the environment of the process making the call).
- `SPECTOR_SPEND_CAP_USD` is still required. If it is unset, empty, `0`, negative or not a plain number
  (`$30`, `30usd`), every live call is refused. It can only lower the cap, never raise it:

  ```sh
  export SPECTOR_SPEND_CAP_USD=30
  ```

- Raising (or lowering) the stored cap is the owner's call. It appends a dated line to the history:

  ```sh
  SPEND_CAP_CONFIRMED=yes pnpm spend:set-cap 50
  ```

- The total never resets on its own.

## Before a run

```sh
pnpm spend:status       # stored cap, effective cap, spent, reserved, remaining, history (reads only)
pnpm spend:estimate     # low and high estimates for the 100-case sample and one 20-citation check
pnpm spend:estimate --sample 20 --balanced   # the same sample the preflight and the live run use
pnpm spend:estimate --sample 50 --citations 40
```

The estimate calls nothing and prints its assumptions.

- **low:** the expected case.
- **high:** opinions about 4 times longer, the tie-breaker on every case, and the auditor at the highest
  listed price.

The high estimate is an estimate, not an upper bound. It leaves out denser text, thinking up to what the
ledger reserves, server-side fallback attempts and briefs with several citations. **The spend ledger's cap is
what limits spend: a run stops partway if the cap is reached.** Size runs so the high estimate leaves at least
$5 of headroom under what remains; the preflight fails its estimate line otherwise and prints the headroom.
Two activities whose high estimates add up to just under the cap are not guaranteed to both finish.

A live eval run also needs:

- the owner's yes in chat (`EVALS_LIVE_CONFIRMED=yes`);
- an existing ledger;
- `SPECTOR_SPEND_CAP_USD`;
- a low estimate within what remains (or within `EVALS_LIVE_BUDGET_USD`, an optional lower budget for one
  run).

The cap stops the run if the real cost runs higher than the estimate.

## A live eval run, in order

The runner reads keys only from its own environment (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`,
`GEMINI_AUDITOR_MODEL`, `COURTLISTENER_API_TOKEN`, `SPECTOR_SPEND_CAP_USD`). Export them in the shell first;
nothing loads an env file for you.

1. **Preflight (free).** Makes no billed request:

   ```sh
   pnpm evals:preflight --sample 20 --balanced
   ```

   It prints one `PASS`/`FAIL` line each for: both model providers' keys (model-listing endpoints only),
   CourtListener (a lookup of 347 U.S. 483 with its token), the Caselaw Access Project (the same case), the
   reader service, the spend ledger (effective cap and what remains), and the sample's high estimate against
   what remains: the line fails unless the high estimate leaves at least $5 of headroom, which it prints. No key, token or model id is printed. A live run runs the same checks first and refuses to
   start if any line fails.

2. **The balanced 20-case run** (only after the owner's yes in chat):

   ```sh
   EVALS_LIVE_CONFIRMED=yes pnpm evals:live --sample 20 --balanced
   ```

   `--balanced` fills the sample with cases whose labels count (reviewed and final), spread as evenly as the
   data allows across categories and, within a category, across expected outcomes. Inside the same total it
   adds at most `--provisional N` (default 2) proposition-support cases whose labels are still provisional:
   `--sample 20 --balanced` is 18 reviewed plus 2 provisional. It is the same sample for the same `--sample`,
   `--seed` (default `spector-balanced-1`) and `--provisional`. Both groups, with their ids and counts per
   category, print before any call. Plain `--sample N` keeps the older hash-ordered sample.

3. **Resume.** A run stopped by the cap, an error or Ctrl-C keeps every finished case. Ctrl-C once stops new
   cases and lets the ones in flight finish and save; a second Ctrl-C quits at once. To finish the same
   sample (scored cases are never run, or paid for, again):

   ```sh
   EVALS_LIVE_CONFIRMED=yes pnpm evals:live --resume <run-id>
   pnpm evals:preflight --resume <run-id>   # the checks and estimate for what is left
   ```

   A case stopped part-way is not scored (never a pass, a fail or "uncertain"). What it spent is kept in
   `unfinished.jsonl` and shown in the report; it runs again on resume.

   A case whose result came from an outage is **not scored**, never right or wrong: a source down or rate
   limited, a model, classifier or reader error, a refusal, or a run error. It is saved to `notscored.jsonl`
   with its reason, and resume runs it again by default (`--no-retry-errors` skips it). Every attempt's cost
   stays in the totals.

   Retries are capped: a case gets at most 3 tries in all (the first run and 2 retries, on resume only; a run
   never retries within itself). The third not-scored try is saved as "gave up after 3 tries" with its last
   reason, and resume skips it. A failure that would recur is not retried at all and is saved as
   "persistent": a refusal, an invalid model answer, or the reader rejecting the input. Retries go only to
   observed transient failures (429, 5xx, no answer) or, where nothing was observed, to an unknown failure,
   still under the cap. The preflight states the cap and the high estimate for all 3 tries of the sample; the
   cap, not the estimate, limits what they spend.
   Each resume is preflighted again for what it will run.

   **A run with any not-scored case cannot pass.** The gate report states how many cases were not scored and
   lists them. The run fails if any gate-counted case is not scored, so the report goes to `failed/` (or
   `stopped/`) and never replaces `reports/live/latest.md`. The stop text counts "not run" and "not scored"
   separately.

   Resume refuses while another process holds the run (the `lock` file with its pid; a dead holder's lock is
   cleared). It also refuses if the sample's cases or the dataset changed since the run began (both hashes are
   in `run.json`).

4. **Where everything is.** `packages/evals/runs/<run-id>/` (git-ignored; the id prints at the start):
   - `run.json`: the sample and how it was chosen;
   - `cases.jsonl`: one complete line per scored case, written as it finishes (each check's result and
     reason, the deciding check and the stage that decided, tokens and cost per stage from the ledger's settled
     amounts, timings). A line that cannot be read is skipped and reported, and its case counts as unfinished;
   - `notscored.jsonl` and `unfinished.jsonl`: not-scored attempts and cases stopped part-way, with their cost.
     Raw error text is kept only here; the report shows a plain reason;
   - `models.jsonl` and `sources/`: every model answer and source response;
   - `report.md` and `report.json`: the live report, headed `PARTIAL: N of M cases scored` until every case is
     scored. Per case it gives expected against got and right or wrong, judged by the same definitions as the
     gates (the right check must flag it). Accuracy per category is shown as "k of n" over scored cases, with
     not-scored counts beside it. Provisional labels are never counted; they are listed under "Provisional
     labels: shown for reading, not counted". It also gives cost (per case low, median and high), the
     tie-breaker rate, and all spend (scored, not scored, earlier attempts and cases stopped part-way) against
     the estimate for the cases started. Stages are named by role, never by provider or model.

   The gate report still goes to `packages/evals/reports/live/partial/` (or `stopped/` after a stop).

5. **Replay a paid run, free.** Re-runs the saved cases from the recorded sources and model answers, with no
   network calls to sources or models and no ledger:

   ```sh
   SPECTOR_VERIFY_URL=http://127.0.0.1:8787 pnpm evals --replay <run-id>
   ```

   It prints how many cases got the same badge as the live run and writes `runs/<run-id>/replay/report.md`.

## What a stop looks like

- **Evals live runner.**
  - After each case it prints `n/N cases · spent $x of $cap ($y left)`.
  - It stops before a case when less than one more case remains, or the moment a call is refused at the
    cap. The refused case is not scored.
  - It prints `The run stopped at the spend cap (...)` and writes a partial report to
    `packages/evals/reports/live/stopped/latest.md` (`live/partial/stopped/` for a `--sample` run). It
    exits with code 2.
  - A stop is never a pass and never a failed case.
- **App live check.** The run ends as failed with: "This run stopped because Spector reached its spending
  limit. Nothing more was checked." Live chat shows the same sentence.

## How the count works

- **Prices.** Per million tokens, in `packages/brain/src/profiles.ts` (`MODEL_PRICES`), beside the models.
  - Cache reads cost 10% of the input price and cache writes 125%.
  - A model with no price is refused.
  - The auditor's model id comes from the environment. Unless that id is listed in `AUDITOR_PRICED_IDS`, the
    auditor is charged at the highest listed price.
- **Before a call.** The ledger reserves:
  - input, estimated at 2 characters a token plus 1,000;
  - the full `max_tokens` output;
  - two more attempts at the highest price, for calls with server-side fallbacks;
  - for the auditor, a thinking allowance equal to `max_tokens`.
- **One call, one request.** SDK retries are off. Anthropic uses `maxRetries: 0`. The auditor's SDK makes
  one attempt unless retry options are given, and none are. The auditor's automatic continuation is off
  (`automaticContinuation: false`), so the SDK cannot re-send a request on its own. A retry is a new call
  with its own reservation.
- **After a call.** The reservation is replaced with the billed usage. A server-side fallback step that
  names no model is priced at the highest listed price.
  - A refusal before generation (HTTP 400, 401, 403, 404, 413, 429) releases it.
  - Anything else (timeout, abort, dropped connection, 408, 409, 5xx) is charged at the worst case.
- **Crashes.** A process that dies mid-call leaves its reservation counted. After an hour, the ledger
  charges it at its worst case; it is never dropped.

## Reset

Only the owner decides this. It empties the total and keeps the stored cap and history (`--cap N` also
sets the cap):

```sh
SPEND_RESET_CONFIRMED=yes pnpm spend:reset
```

## Deployed app

The ledger is a local file. On a host whose filesystem does not hold `~/.spector/spend.json` across
instances (Vercel functions), there is no ledger, so every live call is refused. Paid runs are local
until the ledger has a shared store.
