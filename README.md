# Specter

A ChatGPT built for lawyers that is also the platform a firm runs its clients on.

The build plan, architecture, phases and quality gates are in [docs/PLAN.md](docs/PLAN.md).

## Repository

| Path | What it is |
|---|---|
| `apps/web` | Next.js app (App Router, Tailwind). The product UI and API routes. |
| `packages/core` | Shared types and rules: checks, trust badges, citations, RunEvents, the public Specter model catalog. Browser-safe. |
| `packages/brain` | The Specter Brain (server-only): constitution, model profiles, providers, evidence ledger, guards, calibration, event log. |
| `packages/db` | Database types, the seed (a fictional firm) and tests that run every migration in an in-process Postgres (PGlite) and check row-level security. |
| `packages/evals` | Eval datasets, metrics and release gates. |
| `services/verify` | Python service: citation extraction (eyecite) and exact quote matching. |
| `supabase/migrations` | The database schema. Applied to Supabase as-is. |

## Getting started

Requirements: Node 24+, pnpm 10, [uv](https://docs.astral.sh/uv/) (Python 3.13 is installed by uv), and a Docker runtime ([Colima](https://github.com/abiosoft/colima), [OrbStack](https://orbstack.dev) or Docker Desktop). The Supabase CLI comes with `pnpm install`.

```bash
pnpm install
pnpm db:start       # local Supabase: Postgres, Auth, Storage, Studio (:54323), Mailpit (:54324)
cp .env.example apps/web/.env.local   # then paste in the URL and keys db:start printed
pnpm db:seed        # Hale & Ortiz LLP, a fictional New York firm: people, clients, matters, a mailbox
pnpm dev            # web app on http://localhost:3000
pnpm verify:dev     # verify service on http://localhost:8787
```

Sign in as `rachel.lee@haleortiz.example`. The email code lands in Mailpit (http://127.0.0.1:54324), and the first sign-in sets up an authenticator app. To skip signing in while you work, set `SPECTER_DEV_SIGN_IN_AS=rachel.lee@haleortiz.example` in `apps/web/.env.local`; it only works in development against the local stack.

AI calls go to Claude once this machine is signed in with `ant auth login` (or `ANTHROPIC_API_KEY` is set). Without either, they replay recorded answers at no charge. `SPECTER_AI_MODE` in [.env.example](.env.example) forces one or the other.

`pnpm db:reset` re-applies every migration (run `pnpm db:seed` again after it), and `pnpm db:stop` stops the stack. All data is synthetic: never load a real person's details.

The interface spec is [docs/UI-PLAN.md](docs/UI-PLAN.md).

Health check: `GET /api/health` reports which services are reachable and which pieces are configured (never secret values).

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test   # all TypeScript packages
pnpm evals                                 # validate eval datasets
pnpm verify:test                           # Python service tests
pnpm --filter @specter/web e2e             # end to end in a real browser, against the seeded local stack
```

The end-to-end tests start their own server on port 3100 beside `pnpm dev`. The first time, install their browser: `pnpm --filter @specter/web exec playwright install --only-shell chromium`.

CI runs all of the above on every pull request.

## Deploys

Until go-live, Specter runs locally only. Vercel project `specter` (team tradsy) builds `apps/web` on every push: pull requests get a preview, `main` goes to production, so work stays on branches. Each build installs dependencies from scratch against the lockfile ([apps/web/vercel.json](apps/web/vercel.json)), so a stale cache can't make preview and production differ. API keys live in Vercel's environment variables, never in the repo.

## Rules that protect the product

1. **The model is a reasoner, never a source.** Legal statements cite evidence-ledger passages only.
2. **Uncertain rounds down.** Nothing is green unless every check ran and passed.
3. **Everyday screens never name an AI provider or model.** The one exception is the AI work log, where partners see which model did each piece of work.
4. **Prompts and model changes ship only when evals don't regress.**
5. **Row-level security on every table, tested.** Personal and org data never mix.
