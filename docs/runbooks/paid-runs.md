# Paid runs: the spend cap

Every live model call (the evals live runner, the app's live checks, live chat) goes through one spend
ledger. It reserves each call's worst case before the request is sent and refuses the call if that would
pass the cap. Fixture runs (`pnpm evals`, `SPECTOR_FIXTURE_MODE=true`) never touch it and cost nothing.

## Set the cap

Set it in the shell (or the app's environment) of every process that may call a model:

```sh
export SPECTOR_SPEND_CAP_USD=30
```

- Unset, empty, `0`, negative or not a plain number (`$30`, `30usd`): **every live call is refused.**
- The cap is a running total across runs and processes. It never resets by itself.
- The ledger file is `<repo>/.spector-data/spend.json` (git-ignored). Override with `SPECTOR_SPEND_FILE`
  (an absolute path). The evals runner and the app share one total only when they use the same file,
  so on one machine leave it at the default.

## Before a run

```sh
pnpm spend:estimate                      # 100-case accuracy sample and one 20-citation check
pnpm spend:estimate --sample 50 --citations 40
pnpm spend:status                        # cap, spent, reserved, remaining
```

The estimate calls nothing. Its assumptions are printed with it.

A live eval run still needs the owner's yes in chat (`EVALS_LIVE_CONFIRMED=yes`). It also refuses to start
when the cap is unset or the estimate is over what remains (or over `EVALS_LIVE_BUDGET_USD`, an optional
lower budget for one run).

## What a stop looks like

- **Evals live runner.** After each case it prints `n/N cases · spent $x of $cap ($y left)`. It stops
  before a case when less than one more case remains, or the moment a call is refused at the cap. The
  case that was refused is not scored. It prints `The run stopped at the spend cap (...)`, writes a partial
  report to `packages/evals/reports/live/stopped/latest.md` (or `live/partial/stopped/` for a `--sample`
  run) and exits with code 2. A stop is never a pass and never a failed case.
- **App live check.** The run ends as failed with: "This run stopped because Spector reached its spending
  limit. Nothing more was checked." Live chat shows the same sentence.

## How the count works

- Prices per million tokens are in `packages/brain/src/profiles.ts` (`MODEL_PRICES`), beside the models.
  Cache reads cost 10% of the input price, cache writes 125%. A model with no price is refused.
- Before a call: reserve input (estimated at 3 characters a token, plus 1,000) and the full `max_tokens`
  output. Server-side fallbacks add one more attempt at the highest price. The auditor adds a thinking
  allowance equal to `max_tokens`.
- After a call: the reservation is replaced with the billed usage. A provider error answer (HTTP status)
  releases it; any other failure (dropped connection, abort mid-call) is charged at the worst case.
- A process that dies mid-call leaves its reservation counted. After an hour, the next ledger use charges
  it at its worst case (it is never dropped).
- The file holds tier names (`top`, `mid`, `small`, `auditor`), never model ids.

## Reset

Only the owner decides this. It empties the total:

```sh
SPEND_RESET_CONFIRMED=yes pnpm spend:reset
```

## Deployed app

The ledger is a local file. On a host whose filesystem is read-only or not shared between instances
(Vercel functions), the ledger cannot be written and every live call is refused. Paid runs are local
until the ledger has a shared store.
