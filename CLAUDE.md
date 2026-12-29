# Working in the Spector repo

Read [docs/PLAN.md](docs/PLAN.md) first. It is the source of truth for architecture, phases and quality gates.

## Conventions

- pnpm workspaces + Turborepo. Internal packages export TypeScript source (`exports: ./src/index.ts`); Turbopack compiles them.
- `@spector/brain` is server-only (`import "server-only"`). Never import it from a client component.
- `@spector/core` must stay browser-safe and must never mention model providers (a test enforces this).
- Call Claude through the Anthropic SDK in `packages/brain/src/providers/anthropic.ts` only. Use adaptive thinking with an explicit effort, structured outputs, and refusal fallbacks where the model supports them.
- Provider model ids live only in `packages/brain/src/profiles.ts`. Change them only with an eval run.
- Database changes are new files in `supabase/migrations/`, never edits to applied migrations. Every new table needs RLS and a test in `packages/db/test/`.
- A new migration's version sorts after the newest file in `supabase/migrations/` on `origin/main` (fetch first; an equal version is not after it). If main gains a newer one before your PR merges, rename your branch's files after it, contents unchanged, and run `pnpm db:reset`. Only files on main reach the hosted database, so a branch's files are never applied there. Hosted refuses an older version, skips one it already has, and must apply them in the order `db reset` does.
- Eval cases need `source`, `reviewed` and `labelBasis` (`court_record`, `official_table`, `source_record`, `constructed`, `attorney`, `law_student`). Only reviewed cases count toward gates or published numbers. Cases labelled by an authoritative source or by construction count once confirmed (`reviewer: "construction-verified:<method>"`, from `packages/evals/scripts/build-datasets.ts`); proposition-support labels stay provisional until a law student or attorney labels them (PLAN.md §3.7).
- `pnpm evals` runs on recorded fixtures and is free. Never run `pnpm evals:live` without the owner's yes in chat: it spends real money and refuses to start without `EVALS_LIVE_CONFIRMED=yes`.
- Python: `services/verify`, managed with uv; ruff for lint and format.
- Deploys: the root `vercel.json` (Vercel Services: `web` and a private `verify`, reached through a binding) holds the `web` service's `installCommand`, which deletes `node_modules` and runs `pnpm install --frozen-lockfile` on every Vercel build. Keep it (a test checks it): a restored `node_modules` cache once hid a dependency and broke production (2026-12-04).

## Branches and pull requests (owner, 2026-12-07)
- Every branch starts from `main`, and every piece of work goes back as a pull request to `main`. No work is based on `spector-shell` or any other long-lived branch; rebase on `origin/main` before each slice.
- Never push to `main`: every push to `main` deploys production. The owner merges a PR once CI and a review pass.
- The product name is Spector. Any "Specter" in a doc, brief or branch is changed to Spector (`SPECTOR_` for env names).

## Before you say something is done

`pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`

On a pull request, a green CI run counts as this (owner, 2026-12-28): run lint, typecheck and the tests you touched, and leave the full suites to CI. CI doesn't run the browser tests, so run your module's own once per pull request.

`pnpm evals` starts the verify service with uv (on PATH, or `UV_BIN`) unless `SPECTOR_VERIFY_URL` is set.
