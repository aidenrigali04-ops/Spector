# Spector

A ChatGPT built for lawyers that is also the platform a firm runs its clients on.

The build plan, architecture, phases and quality gates are in [docs/PLAN.md](docs/PLAN.md).

## Repository

| Path                  | What it is                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`            | Next.js app (App Router, Tailwind). The product UI and API routes.                                                         |
| `packages/core`       | Shared types and rules: checks, trust badges, citations, RunEvents, the public Spector model catalog. Browser-safe.        |
| `packages/brain`      | The Spector Brain (server-only): constitution, model profiles, providers, evidence ledger, guards, calibration, event log. |
| `packages/db`         | The firm database: stores, the seed (a fictional firm) and tests that run every migration in PGlite and check row-level security. |
| `packages/evals`      | Eval datasets, metrics and release gates.                                                                                  |
| `services/verify`     | Python service: citation extraction (eyecite) and exact quote matching.                                                    |
| `supabase/migrations` | The database schema. Applied to Supabase as-is.                                                                            |

## Getting started

Requirements: Node 24+, pnpm 10, [uv](https://docs.astral.sh/uv/) (Python 3.13 is installed by uv), and a Docker runtime ([Colima](https://github.com/abiosoft/colima), [OrbStack](https://orbstack.dev) or Docker Desktop). The Supabase CLI comes with `pnpm install`.

```bash
pnpm install
pnpm db:start       # local Supabase: Postgres, Auth, Storage, Studio (:54323), Mailpit (:54324)
cp .env.example apps/web/.env.local   # then paste in the API URL, keys and DB URL (SPECTOR_DATABASE_URL) db:start printed
pnpm db:seed        # Hale & Ortiz LLP, a fictional New York firm: people, clients, matters, a mailbox
pnpm dev            # web app on http://localhost:3000
pnpm verify:dev     # verify service on http://localhost:8787
```

Sign in as `rachel.lee@haleortiz.example` (the seed prints everyone you can sign in as). Seeded accounts have no password: set one at `/sign-in/password` first, then sign in with the email, the password and the emailed code. Codes land in Mailpit (http://127.0.0.1:54324). The seed runs only against a stack on this computer, and running it again adds only what is missing. Without `SPECTOR_DATABASE_URL` the app uses a small built-in local database instead (Marrow & Lisle LLP, with a "Sign in as" list).

AI calls go to Claude once this machine is signed in with `ant auth login` (or `ANTHROPIC_API_KEY` is set). Without either, they replay recorded answers at no charge. `SPECTOR_AI_MODE` in [.env.example](.env.example) forces one or the other.

`pnpm db:reset` re-applies every migration (run `pnpm db:seed` again after it), and `pnpm db:stop` stops the stack. All data is synthetic: never load a real person's details.

The interface spec is [docs/UI-PLAN.md](docs/UI-PLAN.md).

Health check: `GET /api/health` reports which services are reachable and which pieces are configured (never secret values).

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test   # all TypeScript packages
pnpm evals                                 # validate eval datasets
pnpm verify:test                           # Python service tests
pnpm --filter @spector/web e2e             # end to end in a real browser, against the seeded local stack
```

The end-to-end tests start their own server on port 3100 beside `pnpm dev`. The first time, install their browser: `pnpm --filter @spector/web exec playwright install --only-shell chromium`.

CI runs all of the above on every pull request.

## Deploys

Vercel project `spector` (team tradsy) deploys two services from [vercel.json](vercel.json) on every push: `web` (`apps/web`, public) and `verify` (`services/verify`, private; the web app reaches it through a service binding that sets `SPECTOR_VERIFY_URL`). Pull requests get a preview, `main` goes to production. Each web build installs dependencies from scratch against the lockfile (the `web` service's `installCommand`), so a stale cache can't make preview and production differ. API keys live in Vercel's environment variables, never in the repo.

The web build stops with "the clean install did not run" if that install was skipped (the `web` service's `installCommand` leaves `apps/web/.clean-install-ok` and `apps/web/scripts/require-clean-install.mjs` checks it, on Vercel only). `SPECTOR_VERIFY_URL` must never be set on the Vercel project: the binding sets it for `web`, and a project value would win over it. Keep it set in `.env.local` for local development (`http://127.0.0.1:8787`).

Rollout order, once: switch the project's Root Directory from `apps/web` to the repository root, push the branch, read the branch preview's build log (the `web` install runs `rm -rf` and `pnpm install --frozen-lockfile`; `/api/health` is ok; `/v1/extract` on the preview URL is 404), then merge with no other pushes to `main` in between.

## Sign-in (hosted)

With the hosted database, people sign in with their email and password, then an 8-digit code that Supabase Auth emails them (set Authentication, Email, **Email OTP length** to 8). Setting or resetting a password (`/sign-in/password`) is an email, then the emailed code with the new password (at least 12 characters). Accounts are made only by the owner's command (`pnpm --filter @spector/db owner add-member ...`); a new member has no password and sets one at `/sign-in/password`. There is no open sign-up.

The sign-in email carries a code only, never a link: firms' link scanners open every link on delivery and would use up the code. In Supabase, Authentication, Emails, Templates, set **Magic Link** to a body like:

```
Your Spector sign-in code is {{ .Token }}
It expires soon. If you didn't ask for it, ignore this email.
```

Spector also limits the password step per visitor address and per email with address (a stranger's wrong guesses lock out only the stranger), the code step by wrong codes only (on the reset page, 5 per sent code and 20 a day per email), and sends per address and per email, with the sign-in code and reset codes counted apart (`auth_attempt_counts`). Raise Supabase's **Send OTPs** rate limit (Authentication, Rate Limits) to fit, since every sign-in sends a code. Set `SUPABASE_SECRET_KEY` (an `sb_secret_...` key) on the web service and turn on IP address forwarding in Supabase's rate-limit settings so Supabase's own limits count the visitor, not the server.

## Rules that protect the product

1. **The model is a reasoner, never a source.** Legal statements cite evidence-ledger passages only.
2. **Uncertain rounds down.** Nothing is green unless every check ran and passed.
3. **Everyday screens never name an AI provider or model.** The one exception is the AI work log, where partners see which model did each piece of work.
4. **Prompts and model changes ship only when evals don't regress.**
5. **Row-level security on every table, tested.** Personal and org data never mix.
