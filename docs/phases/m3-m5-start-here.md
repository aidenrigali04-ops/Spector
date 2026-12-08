# Spector build briefs: Messages and Invoicing

Dec 7, 2026 · @Aiden

You are building two Spector modules beside the main build: M3 Messages, modeled on Slack, then M5 Invoicing, modeled on Stripe Invoicing. Each has its own tab, written as an implementation plan in the same format as the Clients (HubSpot) plan: Slice 1 task by task, later slices outlined and planned when they start. This tab holds the setup and the rules both modules follow.

## Who builds what

You own Messages, then Invoicing. The main build keeps Clients, Calendar and Docs. Invoicing is pulled forward from Phase 6 and becomes M5, so Phase 6 keeps agreements and deadline rules.

| Module | Modeled on | Built by | Branch | State on 2026-12-07 |
| --- | --- | --- | --- | --- |
| M1 Clients and matters | HubSpot | Main build | `main` | Clients, people, tasks, matters and pipelines are on `main` and in production |
| M2 Calendar | Google Calendar | Main build | not started | After M1 |
| M4 Docs | Google Docs | Main build | `spector-docs` (worktree) | Slice 1 built |
| **M3 Messages** | **Slack** | **You** | `spector-messages` | This brief. Build first |
| **M5 Invoicing** | **Stripe Invoicing** | **You** | `spector-invoicing` | This brief. Build second |

The specs live in two places. The [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) holds each module's blueprint under Module blueprints: what it is, its layout, jobs, features in three tiers, AI and acceptance checks. The tabs here hold the build plans: how, in what order, and with which tests. Where they disagree, the blueprint wins on what to build and this brief wins on how.

## How the work runs

Every module is built the same way: reverse-engineer the reference product from the outside, write what Spector builds as a blueprint, then build it in slices that each end with working software.

1. **Read first:** `CLAUDE.md`, `docs/PLAN.md`, the module's blueprint in the Product Development Plan, and the module's tab here. For a feel of the finished standard, read `docs/phases/m1-clients-and-matters.md` and open Clients in the running app.
2. **The plans are already repo files.** This doc's tabs are in `docs/phases/m3-m5-start-here.md`, `docs/phases/m3-messages.md` and `docs/phases/m5-invoicing.md`, and `docs/PLAN.md` §6 has both modules' rows. From your first commit on, the repo file is the living plan: change it there, in the same commit as the work that changed it. This doc stays the starting point.
3. **Write a slice's tasks before it starts.** Slice 1 is written here. Before each later slice, expand its outline into tasks in the repo file (files, interfaces, named tests, steps), with a short "Calls made for this slice" list, and commit that as `docs(m3): write Slice 2's tasks`.
4. **Build each task test first:** write the failing tests, run them and watch them fail, implement, run them green, commit. One commit per task, in the form `feat(messages): …` or `feat(db): …`. Per task, run only that task's own tests plus `pnpm lint` and `pnpm typecheck`.
5. **Close each slice with the heavy checks once:** the full gates (`pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`), the full Playwright suite, and a screenshot review of every new screen at 1440, 1024, 768 and 390 px wide, compared against the reference product.
6. **One reviewer per slice.** Run `superpowers:requesting-code-review` on the slice's diff with the plan's Review focus, fix what it finds in one `fix(messages): Slice N's review` commit, and amend the plan if the review changed a call.
7. **Report, then keep going.** Send the owner a slice report (format below) and start the next slice without waiting for an answer. Stop only for a push or deploy, a destructive step, or a scope or business choice only the owner can make.

A slice report has four parts, each a few lines:

- **What you can do now:** the slice's end state, as a person would try it.
- **Calls made:** decisions the blueprint didn't settle, one line each.
- **Skipped until a live AI key:** anything that needed a live model call, so it can be picked up later.
- **For the owner:** only questions that change what gets built, each with your recommendation.

Keep usage modest. Background agents run on the owner's Claude plan: work inline or with `superpowers:executing-plans`, use one reviewer per slice, and ask before any run of more than a few agents.

## Setup

Each module gets its own checkout, its own local Supabase stack and its own test port, so it never collides with the main build or with Docs. **Start from `main`**: it is what production runs, and it carries Clients, the shell and the backend. Every branch and every PR in this repo starts from `main` and goes back to `main`; no work is based on `spector-shell` or any other long-lived branch.

- **On the owner's Mac:** `git fetch origin && git worktree add .claude/worktrees/spector-messages -b spector-messages origin/main`, then `pnpm install` inside it. Invoicing later: the same with `spector-invoicing`.
- **On your own machine:** clone the repo and branch from `main`. Never push to `main` yourself: every push to `main` deploys production. Finished work goes in as a pull request to `main`, which must pass CI and a review before the owner merges it.
- **Tooling:** pnpm through corepack, Docker through Colima (or OrbStack or Docker Desktop), Node 24. The Supabase CLI is a dev dependency, so no global install.

Give the checkout its own stack by editing `supabase/config.toml` and hiding that edit from git with `git update-index --skip-worktree supabase/config.toml`, as the Docs worktree does:

| Setting in `config.toml` | Main build | Docs | Messages | Invoicing |
| --- | --- | --- | --- | --- |
| `project_id` | Spector | spector-docs | spector-messages | spector-invoicing |
| API `port` | 54321 | 54331 | 54341 | 54351 |
| DB `port` / `shadow_port` | 54322 / 54320 | 54332 / 54330 | 54342 / 54340 | 54352 / 54350 |
| Pooler `port` | 54329 | 54339 | 54349 | 54359 |
| Studio `port` | 54323 | 54333 | 54343 | 54353 |
| Mail (Mailpit) `port` | 54324 | 54334 | 54344 | 54354 |
| Analytics `port` | 54327 | 54337 | 54347 | 54357 |
| Edge `inspector_port` | 8083 | 8093 | 8103 | 8113 |
| Playwright `SPECTOR_E2E_PORT` | 3100 | 3200 | 3300 | 3400 |

Then in `apps/web/.env.local` (git-ignored): `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54341`, the publishable and secret keys that `pnpm supabase status` prints for this stack, `SPECTOR_DEV_MAILBOX_URL=http://127.0.0.1:54344`, `SPECTOR_E2E_PORT=3300`, and `SPECTOR_DEV_SIGN_IN_AS=rachel.lee@haleortiz.example`. Comment out any key left blank, or `/api/health` returns 500. `main`'s `playwright.config.ts` still hard-codes port 3100: make the same one-line change `spector-docs` made (`Number(process.env.SPECTOR_E2E_PORT ?? 3100)`).

Start with `pnpm db:start`, then `pnpm db:reset && pnpm db:seed`. The app opens signed in as Rachel Lee at Hale & Ortiz LLP, the seeded 150-client firm; no codes and no accounts to make. Its people: Rachel Lee (partner, owner), Marcus Ortiz (partner, admin), Priya Shah (associate, attorney), Daniel Kim (paralegal) and Sofia Alvarez (billing coordinator). A second firm, Northgate Law PLLC, has one owner (Avery Chen) and nothing else, for empty states. If `/auth/dev` says the person is missing, reseed. Stop stacks you aren't using with `pnpm db:stop`; three at once is heavy on the owner's Intel Mac.

## Rules that hold in every module

These come from `CLAUDE.md` and the owner's standing direction. A slice that breaks one isn't done.

**Product**

- **Model the reference product closely.** Same frame, same places, same flows and shortcuts, in Spector's look. Reverse engineering means studying it from the outside and writing our own code: no copied code, assets, branding or private APIs.
- **A module opens on its own working surface,** even for a new firm: Messages on a channel, Invoicing on the invoices list. The chat is a way in, never the empty state, and never a redirect.
- **Everything ties back to a client and matter.** A matter's channel, a matter's invoice. The chat reaches every module through @ mentions, / actions and chips.
- **Chips open in the preview panel.** People, clients, matters, events and documents named in the UI or in Spector's answers are chips; clicking one opens that record in the right-hand preview without leaving the page.
- **Restraint.** Plain text by default. Add a chip, card or panel only when it saves a step, prevents a mistake or protects the client.
- **Think through the small details unprompted:** what happens on click, hover, keyboard and phone; when a record is walled, deleted or changed since; and in the empty, loading and error states.
- **Nothing leaves the firm without a lawyer's approval:** an email, an invoice, a message to a client.

**Look and quality**

- White and blue, black only for text, corners 2 to 6 px, one call-to-action blue that never fills with ink. Use the tokens in `apps/web/src/app/globals.css` and the components in `@/components/ui`; reuse the Clients index, table and pagination components rather than restyling new ones.
- Copy is sentence case with plain verbs, and an action keeps its name from button to toast ("Send invoice" → "Invoice sent").
- Every flow works by keyboard alone, and axe reports no violations.
- Pages keep instant navigation: a static frame, with dynamic data inside `<Suspense>` and skeletons the shape of the content. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code (Next 16 differs from what you may know).

**Data and code**

- **Local first:** the Supabase CLI stack in Docker. No hosted Supabase, no Vercel deploys, no pushes.
- **Synthetic data only:** `.example` email domains and phone numbers from 555-0100 to 555-0199.
- Database changes are new files in `supabase/migrations/`, never edits to applied ones. Every new table gets RLS and a test in `packages/db/test/`. Regenerate `packages/db/src/database.types.ts` with `pnpm db:types` after each migration.
- Pure logic goes in `@spector/core` with Vitest tests. It must stay browser-safe and never name a model provider (a test enforces this). `@spector/brain` is server-only.
- Keep `apps/web/vercel.json` as it is: it deletes `node_modules` and installs clean on every build.

**AI**

- There is no Anthropic API key with credits yet. Build every part that works without a live model call: the UI, data, permissions, and sample fixtures where a test needs them. Skip only what truly needs a live call, and list it in the slice report under "Skipped until a live AI key".
- Every AI feature runs through the gateway in `@spector/brain` and appears in the AI work log with its cost. It reads only what the asker may see and saves nothing until a person accepts it.
- Claude is called only through `packages/brain/src/providers/anthropic.ts`, with adaptive thinking at an explicit effort, structured outputs and refusal fallbacks. Model ids live only in `packages/brain/src/profiles.ts`.
- New AI evaluation cases carry `source` and `reviewed`. Only reviewed cases count toward gates.

## Sharing the repo with the main build

Three builds change one repo at once, so each keeps to its own names and files and touches shared ones only where a task says so, in small additive edits.

| What | Messages | Invoicing |
| --- | --- | --- |
| Migration file names | After the newest file on `origin/main` (see below) | After the newest file on `origin/main` (see below) |
| New SQL function names | `channel_…`, `message_…` | `invoice_…`, `time_…`, `expense_…`, `payment_…`, `billing_…` |
| Pure logic | `packages/core/src/messages/` | `packages/core/src/billing/` |
| Components | `apps/web/src/components/messages/` | `apps/web/src/components/billing/` |
| Server reads and actions | `apps/web/src/server/messages/` | `apps/web/src/server/billing/` |
| Seed | `packages/db/seed/messages.ts` and `seed-messages.ts` | `packages/db/seed/billing.ts` and `seed-billing.ts` |
| End-to-end tests | `apps/web/e2e/messages-*.spec.ts`, helpers in `e2e/messages-support.ts` | `apps/web/e2e/invoices-*.spec.ts`, helpers in `e2e/billing-support.ts` |

A new migration's version sorts after the newest file in `supabase/migrations/` on `origin/main` (fetch first; an equal version is not after it). Only files on main reach the hosted database, so a branch's files are never applied there and can be renamed freely. The rule exists because `supabase db push` refuses a version older than the newest it has applied and skips a version it already has. Forcing an older one in with `--include-all` would apply migrations in a different order than `db reset` does, so a function two migrations both redefine could end up different in production and in CI. The days these plans first gave each module (`20261220…` for Messages, `20261221…` for Invoicing) no longer work, because `20261222000000_documents.sql` is already applied. Keep each file's descriptive name from the plan, and choose its number when you write it. If `origin/main` gains a newer migration before your PR merges, rename your unapplied files after it, contents unchanged, and run `pnpm db:reset`. Before naming a table, check `supabase/migrations/`: `messages` is Spector's chat, which is why the Messages table is `channel_messages`.

Docs (M4) started with `20261222000000_documents.sql`, its squashed first migration. Its later migrations follow the same rule. Its plan is [m4-docs.md](m4-docs.md).

The main build owns these files. Change them only where a task names them, and keep each change to a few added lines:

- The shell: `components/shell/*` (rail, top bar, command palette, preview panel) and `lib/modules.ts`.
- The Clients and Matters records and indexes: `components/crm/*` and `server/crm/*`.
- `packages/db/seed/seed.ts` (add one call to your seed writer, as Docs did), `apps/web/e2e/support.ts` and `auth.setup.ts`.
- `apps/web/src/app/globals.css` and `packages/core/src/index.ts` (one export line).

Conflicts that will happen, and how to settle them:

- **`database.types.ts`:** never merge it by hand. Take either side, run `pnpm db:reset && pnpm db:types`, and commit the result.
- **`pnpm-lock.yaml`:** take either side and run `pnpm install`. When Messages adds Tiptap for its composer, use the versions `spector-docs` uses (`@tiptap/react`, `@tiptap/pm` and `@tiptap/starter-kit` at `^3.35.2`) so the app ships one copy.
- **Shared files:** your additive lines go after the main build's.

At the start of each slice, rebase on the latest `origin/main`, then `pnpm db:reset && pnpm db:seed` and run the full gates before writing anything. Each finished slice goes in as a pull request to `main`; the owner merges it once CI and the review pass. Don't merge it yourself.

## Waiting on the owner

Three choices only the owner can make. None blocks Slice 1 of either module.

- **Where you work.** On the owner's Mac, a worktree from `origin/main` is enough. On another machine, clone the repo and branch from `main`.
- **Who merges, and when.** Decided (2026-12-07): each finished slice is a pull request to `main`, merged by the owner after CI and a review, so the main build sees your migrations early.
- **The payment processor at go-live.** Invoicing builds against a simulated provider shaped like Stripe's objects, behind one interface, so the choice can wait. It must keep advance fees in the trust account and earned fees in the operating account, and never take card fees from trust. Recommendation: decide before go-live, after Invoicing's Slice 3 shows the flow end to end.
