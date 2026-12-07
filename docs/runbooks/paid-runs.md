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
pnpm spend:estimate     # low and high cost of the 100-case sample and of one 20-citation check
pnpm spend:estimate --sample 50 --citations 40
```

The estimate calls nothing and prints its assumptions.

- **low:** the expected case.
- **high:** opinions about 4 times longer, the tie-breaker on every case, and the auditor at the highest
  listed price.

A live eval run also needs:

- the owner's yes in chat (`EVALS_LIVE_CONFIRMED=yes`);
- an existing ledger;
- `SPECTOR_SPEND_CAP_USD`;
- a low estimate within what remains (or within `EVALS_LIVE_BUDGET_USD`, an optional lower budget for one
  run).

The cap stops the run if the real cost runs higher than the estimate.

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
