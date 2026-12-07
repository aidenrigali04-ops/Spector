# Spector

The AI that checks the AI — and teaches you to think like a lawyer.

The build plan, architecture and quality gates are in [docs/PLAN.md](docs/PLAN.md).

## Repository

| Path                  | What it is                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`            | Next.js app (App Router, Tailwind). The product UI and API routes.                                                         |
| `packages/core`       | Shared types and rules: checks, trust badges, citations, RunEvents, the public Spector model catalog. Browser-safe.        |
| `packages/brain`      | The Spector Brain (server-only): constitution, model profiles, providers, evidence ledger, guards, calibration, event log. |
| `packages/db`         | Database tests: runs every migration in an in-process Postgres (PGlite) and checks row-level security.                     |
| `packages/evals`      | Eval datasets, metrics and release gates.                                                                                  |
| `services/verify`     | Python service: citation extraction (eyecite) and exact quote matching.                                                    |
| `supabase/migrations` | The database schema. Applied to Supabase as-is.                                                                            |

## Getting started

Requirements: Node 24+, pnpm 10, [uv](https://docs.astral.sh/uv/) (Python 3.13 is installed by uv).

```bash
pnpm install
cp .env.example apps/web/.env.local   # fill in what you have; everything is optional locally

pnpm dev            # web app on http://localhost:3000
pnpm verify:dev     # verify service on http://localhost:8787
```

Optional, for the full local database (Postgres, Auth, Storage, Studio): install [OrbStack](https://orbstack.dev) or Docker Desktop and the [Supabase CLI](https://supabase.com/docs/guides/local-development), then:

```bash
pnpm db:start       # local Supabase; prints the local URL and keys for apps/web/.env.local
pnpm db:reset       # re-apply every migration + supabase/seed.sql
pnpm db:stop
```

The RLS tests (`pnpm test`) don't need Docker: they run every migration in an in-process Postgres.

The interface spec is [docs/UI-PLAN.md](docs/UI-PLAN.md).

Health check: `GET /api/health` reports which services are reachable and which pieces are configured (never secret values).

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test   # all TypeScript packages
pnpm evals                                 # validate eval datasets
pnpm verify:test                           # Python service tests
```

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
3. **Provider names never reach the browser or the database.** Users see Spector models only (Auto, Lyxe, Fyse, Sylis, Anton 3).
4. **Prompts and model changes ship only when evals don't regress.**
5. **Row-level security on every table, tested.** Personal and org data never mix.
