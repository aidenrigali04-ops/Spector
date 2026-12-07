# Phase 0: Groundwork

The Product Development Plan's first phase. It ends with a demo, a passed acceptance list and the owner's approval before Phase 1 starts.

**What you can do at the end:** sign in at a fictional firm, see the app shell, run one AI call, and find that call in the AI work log with its cost.

**What gets built:** the repository and local stack (Docker, Supabase), design tokens and base components, the app shell, sign-in, the firm workspace, the audit log, the AI gateway and work log, seed data with a synthetic mailbox, and the test setup.

## Status (2026-12-06): built, awaiting approval

Everything below is built, except two settings pages: **Profile and Security** (task C.2) move to Phase 1, where invitations and roles land. The acceptance list at the end passes, the last item in the Playwright suite.

Run it yourself:

```bash
pnpm db:start && pnpm db:reset && pnpm db:seed   # local stack, then Hale & Ortiz LLP
pnpm dev                                         # http://localhost:3000
pnpm --filter @specter/web e2e                   # the acceptance flow in a real browser
```

Sign in as `rachel.lee@haleortiz.example` (or anyone at `haleortiz.example` the seed prints). The email code lands in Mailpit at http://127.0.0.1:54324. `SPECTER_DEV_SIGN_IN_AS` in `apps/web/.env.local` skips signing in while you work; the end-to-end tests always sign in the real way.

## What already exists (from the Specter repo)

| Part | State before Phase 0 |
|---|---|
| Monorepo | pnpm + Turborepo, CI for TypeScript, Python and migrations |
| Database | Foundation schema with RLS on every table, 17 tests in PGlite |
| Brain | Anthropic provider, citation-check pipeline, run events, guards (202 tests) |
| Verify service | Python: citation extraction, quote matching, document text |
| Web | The Specter UI shell on sample data (chat, composer, preview, palette) |

## Tasks

### A. Local stack
1. Install a Docker runtime without admin rights: Colima on Apple's Virtualization framework, plus the Docker CLI, in `~/.local`.
2. Add the Supabase CLI to the workspace as a dev dependency (same version as CI).
3. `pnpm db:start` brings up Postgres, Auth, Storage, Realtime, Studio and Mailpit. Every email lands in Mailpit.
4. Install uv so `pnpm verify:test` runs locally.

### B. Design system
1. Tokens: one documented set of color, type, space, radius, elevation, motion and layer values (`apps/web/src/app/globals.css`).
2. Type: a UI sans-serif and a document serif, chosen by side-by-side comparison.
3. Brand mark and the product-logo suite: one logo per product, drawn on one grid.
4. Base components: button, icon button, input, textarea, select, checkbox, switch, radio, segmented control, badge, status, avatar, tooltip, menu, popover, dialog, sheet, tabs, table, skeleton, empty state, callout, toast, kbd, OTP field.
5. A design-system page that shows every token and component in every state.

### C. App shell
1. The rail, top bar, preview panel, command palette, composer, home and chat restyled to the new system.
2. Settings: Profile, Firm, Members, Security (two-step verification), AI work log, Audit log.

### D. Sign-in and the firm workspace
1. Email sign-in with a one-time code (Supabase Auth). Locally the code arrives in Mailpit.
2. Two-step verification with an authenticator app (TOTP): enroll, verify, and require it on later sign-ins.
3. Every app route requires a session; signed-out visitors land on sign-in.
4. The firm workspace: Hale & Ortiz LLP with its members and roles (owner, admin, attorney, paralegal, staff, billing).

### E. Audit log and AI work log
1. `audit_events`: append-only, written by the database on sensitive changes and by the app on sign-ins and AI runs. Nobody can edit or delete a row.
2. `ai_runs`: every AI call with feature, model, effort, tokens, cost, latency, status, and whether it ran live or replayed a recording.
3. The AI gateway in `@specter/brain`: one entry point that checks the caller, calls Claude through the Anthropic provider (or replays a recording when no API key is set), prices the run, and records it.
4. One AI call from the app ("Run a test call") that lands in the work log with its cost.

### F. Seed data and the synthetic mailbox
1. A seed script creates the fictional firm, its people, clients, matters and a synthetic mailbox (threads filed to clients and matters).
2. No real person's data, ever.

### G. Tests
1. Database: RLS tests for every new table (PGlite), plus the append-only rules.
2. Unit: pricing, the gateway's replay path, OTP and token helpers.
3. End to end (Playwright): sign in with a code from Mailpit, see the shell, run the test call, find it in the work log. Accessibility checks (axe) on each screen.

## Acceptance list (demo)

- [x] `pnpm db:start` brings up the local stack; Studio and Mailpit open in the browser.
- [x] Visiting the app signed out shows sign-in; a code from Mailpit signs you in.
- [x] Setting up two-step verification works, and the next sign-in asks for the code.
- [x] The shell shows the firm, the rail with the product logos, and Rachel Lee's account.
- [x] Running the test call shows an answer; the AI work log lists it with tokens and cost.
- [x] The audit log shows the sign-in and the AI run; neither can be edited or deleted.
- [x] `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test` passes, and the Playwright suite passes.

The Playwright suite ([apps/web/e2e/phase0.spec.ts](../../apps/web/e2e/phase0.spec.ts)) walks the second to fifth items as Marcus Ortiz, with axe accessibility checks (WCAG 2.2 A and AA) on every screen. The database tests cover "neither can be edited or deleted", for the server too.
