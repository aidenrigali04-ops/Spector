# Phase A2: Usable Basics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the local Verify app usable day to day: real addresses for checks, a history that survives a restart and a build, a real Stop, a printable report, settings, and a plain page on what Spector checks.

**Architecture:**
- Each run's events stay where they already live: the Workflow SDK's local world (SQLite). Today `withWorkflow` puts it in `.next/workflow-data`, which `next build` wipes; N2 moves it to `apps/web/.spector-data/workflow`.
- A small `CheckStore` (one `checks` table, `node:sqlite`, `apps/web/.spector-data/checks.db`) indexes each check: name, mode, state, dates, counts and summary. It never holds the brief's text. Phase B swaps it for `verification_runs` behind the same interface.
- Stop uses the SDK's `run.cancel()`. The stream route ends a cancelled run with a `run_stopped` event that it makes up when the stream is read; nothing extra is written to the run.
- Screens: `/` (new check), `/checks` (history), `/checks/[id]` (one check), `/checks/[id]/report` (print view), `/settings`, `/coverage` ("What Spector checks"), plus not-found and error screens. Each page task adds its own sidebar item, so no link points to a screen that isn't built.

**Tech Stack:** Next.js 16.5 (read `apps/web/node_modules/next/dist/docs/` before routing work; see `apps/web/AGENTS.md`), React 19, Tailwind 4, the U1 base components, `workflow` 5.9.0 (`getRun().cancel()`), Node 24 `node:sqlite`, vitest with jsdom.

**Spec:** the owner's request (2026-12-06): "the next best implementations for navigation, screens and anything for basic product usage". Read with `docs/superpowers/plans/2026-12-06-spector-platform-roadmap.md` (which wins), `docs/superpowers/plans/2026-12-06-phase-a-ui-ux-pass.md` and `docs/OPEN-ITEMS.md` ("Web app and stream", "New layout").

**Starts after** U6 of the UI pass has passed review: `components/results/` is being changed until then, and U6 makes `/` the new look and moves tokens to `:root`.

**Store decision.** Chosen: the SDK's local world for events, moved out of `.next`, plus a `node:sqlite` index behind `CheckStore`. Alternative: list runs straight from the world (`getWorld().runs.list` plus run attributes), with no second file. Rejected because `runs.list` is marked deprecated in `@workflow/world` 5.4.2, and history would re-read every run's stream on each load. Cost if wrong: N2's implementation is swapped behind `CheckStore`; no screen changes.

**Cut and order.** Stop (N7) comes after history and addresses, because "Stopped" has to show correctly in history and on a reopened check. The report (N8) reads the store and the run's events, so it waits for N3. No database migration is in this slice: Phase B adds `stopped` to `run_status` and a `mode` column to `verification_runs`, with the RLS test.

## Global Constraints

**From the roadmap, "Design rules for every screen (owner, 2026-12-06)", verbatim:**

The new plan decides what each screen does and how it is laid out. The old app's character decides how it feels. Every future screen follows both, and where they pull apart, the plan's workflow wins and the old look is adapted to it.

Carried over from the old UI:
- **The input bar's form:** one rounded container with a soft shadow and a focus halo, the controls inside it on a bottom row, a round send button.
- **The dropdown form:** generous rows with a check mark, a name, a short use line and, where it helps, small bars. No long explanations inside a menu.
- **The first-screen greeting:** the hexagon mark beside a time-of-day greeting in the display serif. The serif is for greetings and hero headlines only.
- **Quiet chips** for suggestions and for choices that sit inside a bar.
- **Depth used sparingly:** a soft shadow on floating things only (the bar, menus, popovers, sheets); everything else flat with hairlines; hover states as quiet tints.

From the new plan, unchanged:
- The layout (sidebar, chat, preview panel), the composer's workflows, the status words and colours, Plus Jakarta Sans for all interface text, the palette, and "only what works is shown".

Rules that keep it consistent:
- One spacing scale (4, 8, 12, 16, 24, 32, 48, 64) and one fixed set of text sizes (display, title, body, secondary, caption). Both are tokens and are shown on the internal design page.
- One most-prominent element per surface; related things sit close, separate groups get clearly more room.
- New shared styling goes into tokens or base components, never into one screen.
- Each phase's browser pass compares its screens with the design page and with these rules.

**From the roadmap, "Locked (owner, 2026-12-06)", verbatim:**

- **The composer's form:** one rounded container (26px radius) with a soft shadow and a focus halo, chips above the text, the controls inside on a bottom row, a round send button, and a solid muted send button when there is nothing to send.
- **The mode menu's form** (owner, 2026-12-06, after seeing it): opens downward and flips up only when there is no room below; two rows only, Quick and Thorough; a check on the left, the name, a two-or-three-word use ("Fast checks", "Deepest review") and Speed and Depth bars. No longer explanations, no footer note, no model names.
- **The first screen:** the hexagon beside a time-of-day greeting in the display serif.
- **Quiet chips,** a soft shadow on floating things only, flat surfaces and hairlines elsewhere.
- **One spacing scale and one set of text sizes,** as tokens.
- **The status words, colours and icons,** "Not finished" for an unfinished run, and "Verified" with "Overruled-or-questioned check not run" for a partly verified citation.
- **The composer's honest behaviour:** typed text kept beside a document with its hint, "Stop following", and attach and refusal announcements.

How they are protected: each item is pinned by a test or shown on the internal design page. A change that breaks one of those tests is a regression to fix, not a test to update. A cleanup or migration task changes where styles live, not how a screen looks.

**Owner decisions (2026-12-06, "implement recommended").**
- N7 may replace the locked "Stop following" with "Stop check": the owner said yes. The roadmap's Locked list is updated to match.
- Saved briefs: every check has a Delete button, and finished checks are deleted automatically after 30 days (Task N6b).
- The "What Spector checks" page says where a brief's text goes during a live check, by role and never by brand (Task N10).

**From `.superpowers/sdd/2026-12-06-phase-a-ui-ux-pass/constraints.md`, verbatim where quoted:**
- "The product name is "Spector"." Never "Specter", in any string, title or file.
- Status words and colours, the same on every surface: `verified` Verified (green); `caution` Needs review (amber); `unverified`, existence failed, Not found (red); `unverified`, any other check failed, Mismatch (red); `out_of_coverage` Unchecked (grey). "A run that didn't finish says "Not finished". Status is never shown by colour alone: every badge has its word and an icon."
- "Modes, not model names. The user sees "Quick" and "Thorough"." "The names Lyxe, Fyse, Sylis and Anton 3 no longer appear in any UI string. Provider names and model ids never reach the browser."
- "Not a citator. Every finished run's summary and every place a treatment result is shown carries: "Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them."" Use `NOT_A_CITATOR` from core.
- (Amended by the owner, 2026-12-06: the sidebar also shows a placement for each planned module, opening a page that says "Not built yet." Everything else in this rule stands.) "Only what works is shown. The sidebar and menus list nothing that isn't built. No dead links, no "coming soon" items."
- "Honest states carry over from Task 12: nothing looks finished that isn't; a drop shows "Reconnecting…"; a failed run keeps partial results marked "Not finished"."
- "Accessibility: WCAG 2.2 AA contrast, visible focus, full keyboard use, touch targets at least 44px, reduced motion respected, works at 390px and at 1280px and wider."
- "Copy: sentence case, plain words, numbers instead of adjectives, no hype."
- "Dark mode: keep it working with derived dark tokens."
- "No paid calls. Verification uses the server-only fixture mode from Task 11." Never run `pnpm evals:live`.

**From CLAUDE.md and the code:**
- `@spector/core` stays browser-safe and never mentions model providers (a test enforces this). `@spector/brain` is server-only; never import it from a client component. Server modules here start with `import "server-only"`.
- Database changes are new files in `supabase/migrations/`, with RLS and a test in `packages/db/test/`. This slice adds none.
- Checks stay refused in production until a durable run counter exists: `checksEnabled` is unchanged. `checkStoreFromEnv` returns null in a production deployment and on Vercel, and every history surface is then hidden.
- Spector's own store never holds a brief's text; pasted text and files stay in browser memory, as today.
- Before done: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm --filter @spector/web build`.

## Review Focus

1. **A refresh on `/checks/[id]` while the run is going.** The same run reconnects from the address alone, with no sessionStorage; a finished one replays to the same answer card.
2. **Stop pressed while a step is mid-flight.** That step finishes, nothing after it runs, the screen says "Stopped", its unfinished citations say "Not finished", and a late chunk never appears after "Stopped". (N7 test: a chunk written after cancel is not sent after `run_stopped`.)
3. **History after `next build` and a restart.** Earlier checks are still listed, open, and stream their results. (N2 manual step; N3 test that a reopened sqlite file keeps rows.)
4. **A 390px phone.** Every nav item is reachable from the drawer, the drawer closes after choosing one, and the history rows don't scroll sideways. (N4 and N6 tests.)
5. **A check that died with the server** (status still "running" in the store, run gone or failed in the world). History must not say "Checking" forever: it settles to "Not finished". (N3 test.)

---

### Task N1: Core: a stopped run, run states and status counts

**Files:** Modify `packages/core/src/{events.ts,run-view.ts,run-summary.ts}`; Test `packages/core/src/run-summary.test.ts`, create `packages/core/src/run-state.test.ts`

**Interfaces (produces):**
- `RunEvent` gains `{ ...base, type: "run_stopped" }`. `RunStatus` gains `"stopped"`; `reduceRun` sets it on `run_stopped`.
- `isTerminalEvent(e: RunEvent): boolean`: `run_completed`, `run_failed` or `run_stopped`. Replaces the local `isTerminal` in `checks-server.ts` and `run-stream-client.ts`.
- `type CheckState = "running" | "finished" | "stopped" | "not_finished"`; `CHECK_STATE_WORDS = { running: "Checking", finished: "Finished", stopped: "Stopped", not_finished: "Not finished" }`; `checkState(view: RunView): CheckState` (idle or running → running, done → finished, stopped → stopped, failed → not_finished).
- `type StatusCounts = Record<StatusWord | "Not finished", number>`; `statusCounts(view: RunView): StatusCounts` (case citations only, as `runSummary` counts them).

- [ ] Step 1: Failing tests: `reduceRun` of `[run_started, citation_extracted×2, badge_assigned×1, run_stopped]` has status `"stopped"`; `checkState` table for all five statuses; `statusCounts` of that view is `{ Verified: 1, "Not finished": 1, others 0 }`; `runSummary` of a stopped run contains "1 not finished" and no "checked"; `isTerminalEvent` is true for the three terminal types only; `RunEvent.safeParse` of an old `run_completed` log still passes.
- [ ] Steps 2–4: run `pnpm --filter @spector/core test` (FAIL), implement, PASS; then `pnpm evals` with every gate unchanged.
- [ ] Step 5: Commit `feat(core): stopped runs, run states and status counts`.

### Task N2: Local check store, and run data out of `.next`

**Files:** Create `apps/web/src/lib/check-record.ts` (browser-safe), `apps/web/src/lib/check-store/{index.ts,memory.ts,sqlite.ts}` (server-only), `apps/web/src/lib/check-store/check-store.test.ts`; Modify `apps/web/next.config.ts`, `.gitignore` (add `apps/web/.spector-data/`)

**Interfaces (produces):**
- `check-record.ts`: `interface CheckRecord { id: string; documentName: string; pasted: boolean; mode: RunMode; state: CheckState; startedAt: string; finishedAt: string | null; counts: StatusCounts | null; summary: string | null }`; `parseCheckRecord(raw: unknown): CheckRecord | null`; `countsLine(counts: StatusCounts): string` in the order Not found, Mismatch, Needs review, Unchecked, Not finished, Verified, zero parts left out, e.g. "14 citations: 2 not found, 1 mismatch, 11 verified"; "No case citations found" for zero.
- `check-store/index.ts`: `interface NewCheck { id; documentName; pasted; mode; startedAt }`; `interface Settlement { state: Exclude<CheckState, "running">; finishedAt: string; counts: StatusCounts; summary: string }`; `interface CheckStore { add(c: NewCheck): Promise<void>; get(id: string): Promise<CheckRecord | null>; list(opts?: { limit?: number }): Promise<CheckRecord[]>; settle(id: string, s: Settlement): Promise<void> }`. `list` is newest first, default 50, at most 200. `settle` is ignored once a record is settled.
- `memoryCheckStore(): CheckStore`; `sqliteCheckStore(file: string): CheckStore` (table `checks`: `id, document_name, pasted, mode, state, started_at, finished_at, counts_json, summary`; creates the folder and table if missing).
- `checkStoreFromEnv(env: Env, cwd?: string): CheckStore | null`: null when `isProductionDeployment(env)` or `env.VERCEL` is set; else one cached `sqliteCheckStore(<SPECTOR_DATA_DIR or cwd/.spector-data>/checks.db)`.
- `localWorldEnv(env: Env, cwd: string): Record<string, string>`: `{ WORKFLOW_TARGET_WORLD: "local", WORKFLOW_LOCAL_DATA_DIR: <cwd>/.spector-data/workflow }` when neither `VERCEL_DEPLOYMENT_ID` nor `WORKFLOW_TARGET_WORLD` is set, else `{}`. `next.config.ts` assigns it to `process.env` before calling `withWorkflow`.

- [ ] Step 1: Failing tests, run once per implementation (memory, sqlite in a temp folder): add then get; unknown id → null; list newest first and honours `limit`; a second `settle` is ignored; for sqlite only, a new `sqliteCheckStore` on the same file returns the rows (restart), and `pragma table_info(checks)` lists exactly the nine columns above (no text column). `checkStoreFromEnv` is null for `{ NODE_ENV: "production", SPECTOR_ENV: "production" }` and for `{ VERCEL: "1" }`. `localWorldEnv` cases for set and unset variables. `countsLine` cases.
- [ ] Steps 2–4: `pnpm --filter @spector/web test` FAIL, implement, PASS.
- [ ] Step 5 (manual): in fixture mode run a check, then `pnpm --filter @spector/web build`, start again; `GET /api/checks/<id>/stream` still answers with the run's events. Note the result in the report.
- [ ] Step 6: Commit `feat(web): local check store; keep workflow data out of .next`.

### Task N3: Record checks and read them back

**Files:** Modify `apps/web/src/app/api/checks/route.ts`; Create `apps/web/src/app/api/checks/[runId]/route.ts`, `apps/web/src/lib/check-history.ts`; Test `apps/web/src/lib/check-history.test.ts`, extend `apps/web/src/lib/checks-routes.test.ts`

**Interfaces:**
- Consumes: N1 `statusCounts`, `runSummary`, `reduceRun`; N2 `CheckStore`, `checkStoreFromEnv`.
- `readRunEvents(runId: string): Promise<RunEvent[] | null>` (null when the run doesn't exist): every event written so far, through `runChunks` and `eventsInChunk`.
- `settlementFrom(status: string, events: RunEvent[], now: Date): Settlement | null`: null for `pending` or `running`; `completed` with `run_completed` → finished; `completed` without it, or `failed` → not_finished; `cancelled` → stopped (the events get a `run_stopped` appended before counting). `finishedAt` is the last event's `at`, else `now`.
- `reconcile(store: CheckStore, record: CheckRecord, runs: { status(id: string): Promise<string | null>; events(id: string): Promise<RunEvent[] | null> }): Promise<CheckRecord>`: a running record whose run is terminal, or missing (status null), is settled and returned settled (missing → not_finished with counts from no events).
- `POST /api/checks` also calls `store.add({ id, documentName, pasted: documentName === PASTED_TEXT_NAME, mode, startedAt })` when a store exists; a store error never fails the start.
- `GET /api/checks?limit=N` → `{ checks: CheckRecord[] }` (reconciled); `GET /api/checks/[runId]` → `{ check: CheckRecord }`. Both 404 `NOT_FOUND_COPY` when checks are off or there is no store; unknown id 404 "This check wasn't found."

- [ ] Step 1: Failing tests: the `settlementFrom` table; `reconcile` settles a cancelled run to stopped with counts, and a missing run to not_finished; a start stores a record whose keys are exactly the `NewCheck` keys and whose values never include the posted text; list returns newest first; 404 when off and when `VERCEL=1`.
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): record checks and list them`.

### Task N4: One frame for every screen; not-found and error screens

**Files:** Create `apps/web/src/components/shell/{nav.ts,nav-list.tsx}`, `apps/web/src/app/not-found.tsx`, `apps/web/src/app/error.tsx`, `apps/web/src/app/checks/[id]/not-found.tsx` (reused by N5); Modify `apps/web/src/components/shell/{sidebar.tsx,app-frame.tsx}`; Test `apps/web/src/components/shell/nav.test.tsx`

**Interfaces (produces):**
- `interface NavItem { href: string; label: string; icon: LucideIcon; place: "main" | "foot" }`; `navItems(opts: { checksOn: boolean; history: boolean }): NavItem[]`. In this task it returns nothing (New check stays the sidebar's button); N6, N9 and N10 each add one item and its test. Icons can't cross from server to client, so `navItems` runs in the client; each server page passes `navFeatures(env: Env): { checksOn: boolean; history: boolean }` (in `checks-server.ts`: `checksEnabled(env)` and `checkStoreFromEnv(env) !== null`) down to its client frame.
- `Sidebar` takes `items: NavItem[]` and renders them as links with `aria-current="page"` on the item matching `usePathname()`. The current item is shown by a tint, a 2px bar and medium weight, never colour alone. "New check" becomes a link to `/`.
- `AppFrame.previewContent` becomes optional; without it there is no preview region and no panel button. Below 1024px the drawer closes when the pathname changes.
- Copy: `not-found.tsx` heading "Page not found", text "This page doesn't exist.", link "New check". `checks/[id]/not-found.tsx` heading "This check wasn't found", text "Checks are kept on the computer that ran them.", links "History" (only when history is on) and "New check". `error.tsx` heading "Something went wrong", text "This page couldn't be shown.", buttons "Try again" (calls `reset`) and "New check"; shows "Reference: <digest>" when there is one.

- **Placements (owner, 2026-12-06: "just the placements is fine until the plan reaches each aspect").** This overrides "only what works is shown" for the sidebar only. `NavItem` gains `group: "work" | "tools" | "firm" | "foot"` and `built: boolean`. `PLACEMENTS: NavItem[]` in `nav.ts`, in this order, all `built: false` until their phase replaces them:
  - Work: Clients `/clients`, Matters `/matters`, Documents `/documents`
  - Tools: Templates `/templates`, Agents `/agents`, Review tables `/review-tables`, Agreements `/agreements`
  - Firm: Invoicing `/invoicing`, Calendar `/calendar`, Email `/email`, Messages `/messages`, Meetings `/meetings`
  - Foot: Settings `/settings`, What Spector checks `/coverage` (N9 and N10 flip these to built)
  `navItems` returns the built items merged with `PLACEMENTS`, a built item replacing the placement with the same href. The sidebar shows the groups under quiet caption labels "Work", "Tools", "Firm", scrolls when short, and keeps "New check" as the one prominent element. A placement looks like any other link (no badge, no dimming that fails contrast).
- **Shown screens (owner, later on 2026-12-06: "all UI finished, doesn't need to be working if it's too much, just shown").** A placement page renders `MODULE_SCREENS[slug]` from `apps/web/src/components/modules/index.ts` when one exists (built by a separate task: the planned layout with sample data under a banner "Preview: this screen shows the planned layout with sample data. It doesn't work yet."), and falls back to `ModulePlaceholder` otherwise. This replaces "no fake data" for those screens only; the banner is always present and nothing on them saves or sends.
- Each placement href renders one shared `ModulePlaceholder` (`apps/web/src/components/shell/module-placeholder.tsx`, pages under `apps/web/src/app/(modules)/<name>/page.tsx`) inside the frame, with no preview panel: the module's name as the title, one line on what it will do (below), and the line "Not built yet." Nothing on it looks usable: no forms, no fake data, no buttons except "New check". One-liners: Clients "Client records, with their matters and checks." Matters "Matters, with their team and who can see them." Documents "Upload, search and draft documents." Templates "Templates with merge fields and approved clauses." Agents "Hand off a multi-step job and review each step." Review tables "Ask the same questions across many documents." Agreements "Send documents for signature and track them." Invoicing "Time entries, invoices and payments." Calendar "Deadlines, court dates and bookings." Email "Email filed to the right client and matter." Messages "Channels for each client and matter." Meetings "Notes and action items from recorded meetings, after consent." Settings "Theme and default mode." What Spector checks "What is checked, what isn't, and the limits."
- [ ] Step 1: Failing tests: `navItems` with nothing built returns exactly `PLACEMENTS` in order and group; a built item replaces its placement; every placement page shows its title, its line and "Not built yet.", has no form or button other than "New check", and matches no provider or model name; a nav link whose href equals the pathname has `aria-current="page"` and the others don't; at a narrow width the drawer closes after the pathname changes; not-found renders its heading and a link to `/`; error's "Try again" calls `reset` once; a page without `previewContent` renders no `complementary` landmark.
- [ ] Steps 2–4: FAIL, implement, PASS. U3's test "the sidebar lists no item beyond the three" is replaced by the `navItems` tests: the owner asked for these screens.
- [ ] Step 5: Commit `feat(web): shared frame with page navigation, not-found and error screens`.

### Task N5: A check at a stable address

**Files:** Create `apps/web/src/app/checks/[id]/page.tsx`, `apps/web/src/lib/{session-sources.ts,use-recent-checks.ts}`; Modify `apps/web/src/app/page.tsx`, `apps/web/src/lib/{use-check-session.ts,check-session.ts}`, `apps/web/src/components/shell/{check-workspace.tsx,sidebar.tsx}`; Test `apps/web/src/lib/use-check-session.test.tsx`, `apps/web/src/components/shell/shell.test.tsx`

**Interfaces:**
- Consumes: N3 routes, N4 `Sidebar`.
- `checks/[id]/page.tsx` (server): `await connection()`, `checkStoreFromEnv(process.env)?.get(id)`; missing → `notFound()`; else `<CheckWorkspace runId={id} initial={record} />`. `app/page.tsx` renders `<CheckWorkspace runId={null} />`.
- `useCheckSession({ runId, initial }: { runId: string | null; initial?: CheckRecord })`: the run on screen comes from `runId`, else from `usePathname()` after a start. A start calls `window.history.pushState(null, "", "/checks/<id>")` (no remount; Next syncs `usePathname`). `reset` navigates to `/`. `open` and the sessionStorage list (`spector:checks`) are removed; the old key is cleared once on load.
- `session-sources.ts`: `rememberSource(runId: string, source: CheckSource): void`, `recallSource(runId: string): CheckSource | undefined` (module memory only, for Retry and the Document tab).
- `useRecentChecks(limit = 8): { checks: CheckRecord[]; ready: boolean }` from `GET /api/checks?limit=8`, refetched on pathname change and when the run on screen settles. Sidebar "Recent" items are links to `/checks/<id>`; detail line `<mode> · <state word> · <time>`.

- [ ] Step 1: Failing tests: a start pushes `/checks/wrun_1`; rendering with `runId="wrun_1"` and empty storage opens the stream for `wrun_1`; nothing is written to `spector:checks`; pasted text is still in the Document tab after the push; Recent items are links with `href="/checks/<id>"` and the current one has `aria-current="page"`; the page with an unknown id calls `notFound`.
- [ ] Steps 2–4: FAIL, implement, PASS. Every U3–U5 test still passes unedited, apart from those that called `open`.
- [ ] Step 5: Commit `feat(web): checks at their own address; recent checks from the store`.

### Task N6: History screen

**Files:** Create `apps/web/src/app/checks/page.tsx`, `apps/web/src/components/history/history-list.tsx`; Modify `apps/web/src/components/shell/nav.ts`; Test `apps/web/src/components/history/history.test.tsx`

**Interfaces:** Consumes N2 `countsLine`, N1 `CHECK_STATE_WORDS`, N3 `GET /api/checks?limit=50`. Adds `{ href: "/checks", label: "History", icon: History, place: "main" }` when `checksOn && history`.
- Heading "History"; line under it "Kept on this computer. The latest 50 checks." One `<ul>`; each row is a link to `/checks/<id>` showing the name, the state word with its icon, the mode label, the date and time (`Dec 6, 2026, 2:14 PM`), and `countsLine(counts, state)` (running rows: "In progress"; it is empty for a stopped or not-finished check with no citations). Rows stack at 390px with no sideways scroll.
- Empty: "Checks you run appear here." and a "New check" button. Checks off: `CHECKS_OFF_COPY`.

- [ ] Step 1: Failing tests: rows newest first; a stopped row shows "Stopped", an icon and "1 not finished"; a running row shows "Checking" and "In progress"; the empty state; each row's href; `navItems({ checksOn: false, history: true })` has no History.
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): history of checks`.

### Task N6b: Delete a check; 30-day retention

**Files:** Modify `apps/web/src/lib/check-store/{index.ts,memory.ts,sqlite.ts}` and its test, `apps/web/src/app/api/checks/[runId]/route.ts`, `apps/web/src/components/history/history-list.tsx`, the check page from N5; Create `apps/web/src/lib/check-retention.ts`; Test beside each.

**Interfaces:**
- `CheckStore` gains `delete(id: string): Promise<boolean>` and `listFinishedBefore(iso: string): Promise<string[]>`.
- `deleteCheck(id, deps): Promise<"deleted" | "not_found" | "running">` removes, in this order, the run's saved data in the Workflow SDK's local store (its input holds the brief's text) and then the index row. A running check is refused: it must be stopped first. Find the SDK's supported way to delete a run in `node_modules/workflow/docs/`; if there is none, delete that run's files under `.spector-data/workflow` and say so in the report. Never remove only the index row while the text stays on disk.
- `DELETE /api/checks/[runId]`: 204 deleted, 404 not found, 409 running. Same production refusal as the other check routes.
- `retentionDays(env): number` reads `SPECTOR_RETENTION_DAYS`, default 30, minimum 1. `purgeExpired(deps, now)` deletes every finished check older than that; it runs at most once an hour, when a check starts or History is listed, and never throws into the request.
- UI: a "Delete" action on each History row and on a finished or stopped check's page, behind a dialog. Title "Delete this check?" Body "The brief's text and its results are removed from this computer. This can't be undone." Buttons "Delete" and "Cancel". After deleting from the check's page, go to `/checks`. History's line becomes "Kept on this computer for 30 days. The latest 50 checks." (the number from `retentionDays`).

- [ ] Step 1: Failing tests: delete removes the row and calls the run-data removal first; a failure removing run data leaves the row and reports an error; running → 409 and nothing removed; `purgeExpired` deletes a 31-day-old finished check, keeps a 29-day-old one and any running one; it runs once within an hour; the dialog's copy; focus returns to the list after a delete.
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): delete a check, and remove finished checks after 30 days`.

### Task N7: Stop a check (the owner said yes; see Global Constraints)

**Files:** Create `apps/web/src/app/api/checks/[runId]/stop/route.ts`; Modify `apps/web/src/lib/{checks-server.ts,checks-deps.ts,run-ui.ts,run-stream-client.ts,use-check-session.ts,composer-state.ts,env.ts}`, `apps/web/src/components/shell/check-workspace.tsx`; Test `checks-server.test.ts`, `checks-routes.test.ts`, `run-ui.test.ts`, `composer.test.tsx`

**Interfaces:**
- `POST /api/checks/[runId]/stop`: 404 when off or unknown; 409 "This check has already finished." when terminal; else `await getRun(id).cancel({ cancelReason: "Stopped in Spector" })`, then settle the store (N3 `settlementFrom("cancelled", …)`), answer `{ state: "stopped" }`.
- `streamResponse`: when the run's status is `cancelled`, after its last chunk it sends one `run_stopped` frame with `seq` = highest seq sent or skipped + 1 and `at` = the run's `completedAt`, then ends. Frames that arrive after that are not sent. A resume past that seq gets 204.
- `CheckSession.stop(): Promise<void>`; on a failed request the notice is "Spector couldn't stop the check. Please try again." with Retry.
- `runProblem` for a stopped view: `{ title: "Stopped", detail: "You stopped this check. The results so far are kept, marked \"Not finished\".", action: "restart" }`; `runPhase` → "incomplete"; announcement "Check stopped".
- Copy (replaces the locked "Stop following" set, with the owner's yes): `STOP_LABEL = "Stop check"`, `STOP_TITLE = "Stop this check?"`, `STOP_DESCRIPTION = "Citations not checked yet will be marked \"Not finished\". The results so far are kept."`, keep button "Keep checking"; `STOP_RECENT_COPY` removed.
- `SPECTOR_FIXTURE_DELAY_MS` (0–5000, default 0, read only in fixture mode): `citeCheckDeps` waits this long, so Stop can be tried in a browser.

- [ ] Step 1: Failing tests: stop cancels once and answers stopped; 409 for a finished run; a cancelled run's stream ends with exactly one `run_stopped` at the next seq; a chunk read after cancel is not sent after it; resume past it → 204; the client's stream treats `run_stopped` as the end; `runProblem` and `runPhase` for a stopped view; the composer's Stop button reads "Stop check" and confirming calls `onStop` once; the delay is ignored outside fixture mode.
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): stop a check on the server`.

### Task N8: Report and copy summary

**Files:** Create `apps/web/src/app/checks/[id]/report/page.tsx`, `apps/web/src/components/report/{check-report.tsx,print-button.tsx,copy-summary.tsx}`, `apps/web/src/lib/report.ts`; Modify `apps/web/src/components/shell/check-workspace.tsx`; Test `apps/web/src/lib/report.test.ts`, `apps/web/src/components/report/report.test.tsx`

**Interfaces:**
- Consumes: N3 `readRunEvents`, N2 store, core `reduceRun`, `runSummary`, `citationStatusWord`, `decidingReason`, `CHECK_LABELS`, `MODE_LABELS`, `NOT_A_CITATOR`.
- `interface ReportMeta { documentName: string; mode: RunMode; state: CheckState; checkedAt: string | null }`; `reportText(view: RunView, meta: ReportMeta): string`: name; `<Mode> · Checked <date>` (or `Stopped <date>`, or `Not finished`); the bottom line (`runSummary`); one line per citation that isn't Verified, `<raw text>: <status word>. <deciding reason>`; "<N> verified."; `NOT_A_CITATOR`.
- Report page: standalone (no sidebar), title "Report: <name>". Order: name and meta line; the bottom line with `NOT_A_CITATOR` under it; every citation in document order, numbered, with its status word and icon, then each check's label, result word and reason, "Overruled-or-questioned check not run" where it applies, "Not finished" for a citation without a result; `NOT_A_CITATOR` again at the end; when fixture mode is on, "This copy of Spector uses recorded data for testing. These are not real results." Links "Back to the check" and "Print or save as PDF" (`window.print()`), both hidden in print. A running check shows "The report is ready when the check finishes."
- Check screen, once the run is over: a quiet row under the answer card (outside `components/results/`, so U5's one-primary-action test holds) with "Print or save as PDF" (link to the report) and "Copy summary" (clipboard; announces "Summary copied", or "Couldn't copy. Open the report and select the text." on failure).

- [ ] Step 1: Failing tests: `reportText` for a fixed event list equals an exact expected string; it never matches `/Lyxe|Fyse|Sylis|Anton|Claude|Gemini|Anthropic|Google|OpenAI/`; the report lists every citation with its word, includes `NOT_A_CITATOR`, the mode and the date; a stopped run's unfinished citation reads "Not finished"; a running check shows the not-ready copy; Copy summary writes `reportText` once.
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): printable report and copy summary`.

### Task N9: Settings

**Files:** Create `apps/web/src/app/settings/page.tsx`, `apps/web/src/components/settings/settings-form.tsx`, `apps/web/src/lib/theme.ts`; Modify `apps/web/src/app/layout.tsx` (boot script), `apps/web/src/app/(internal)/internal/design/theme-toggle.tsx` (use `applyTheme`), `nav.ts`; Test `apps/web/src/lib/theme.test.ts`, `apps/web/src/components/settings/settings.test.tsx`

**Interfaces:**
- `THEME_KEY = "spector:theme"`; `type ThemeChoice = "light" | "dark" | "system"`; `parseTheme(raw: string | null): ThemeChoice` (anything else → system); `applyTheme(choice: ThemeChoice, root: HTMLElement): void` (the `light`/`dark` class on `<html>`, as the design page does); `THEME_BOOT_SCRIPT: string` applied before first paint, like `SIDEBAR_BOOT_SCRIPT`.
- Page heading "Settings". Group "Theme": radio group Light, Dark, System (default). Group "Mode for new checks": Quick ("Fast checks"), Thorough ("Deepest review"), stored under the composer's existing `MODE_KEY`, so the bar and this page are one setting; line "You can change it for any check in the bar." Each option is at least 44px tall.
- Adds `{ href: "/settings", label: "Settings", icon: Settings, place: "foot" }`.

- [ ] Step 1: Failing tests: choosing Dark stores "dark" and puts `dark` on `<html>`; System removes both classes; running `THEME_BOOT_SCRIPT` with "light" stored adds `light`; a bad stored value reads as system; choosing Thorough writes `MODE_KEY` and a newly mounted composer starts in Thorough; the radio groups have legends and arrow-key movement.
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): settings for theme and default mode`.

### Task N10: "What Spector checks"

**Files:** Create `apps/web/src/app/coverage/page.tsx`; Modify `nav.ts`; Test `apps/web/src/app/coverage/coverage.test.tsx`

**Interfaces:** A server page; reads `ChecksEnv` for `SPECTOR_MAX_CITATIONS_PER_RUN` and `SPECTOR_DAILY_RUN_CAP`, and `fixtureModeEnabled`. Adds `{ href: "/coverage", label: "What Spector checks", icon: Info, place: "foot" }`.

Exact copy (headings in bold):
- Title "What Spector checks". Intro: "Spector finds the case citations in a brief and checks each one against public court records. It shows what it compared and why. A person still needs to read the cases."
- **What it checks**, for each case citation: "The case exists at the volume and page cited." "The case name, year and court match the record." "A pin cite falls inside the case." "Quoted words appear in the opinion." "The case supports what the brief cites it for." "Signs the case was overruled or questioned." Then `NOT_A_CITATOR`.
- **What the results mean**: Verified: "Every check that ran passed." Needs review: "A check couldn't decide, or found something a person should read." Not found: "No case was found at that citation." Mismatch: "The case exists, but a detail doesn't match: the name, year, court, page or a quote." Unchecked: "Spector didn't check it. See below." Not finished: "The check stopped before reaching it." Each with its badge icon.
- **What it doesn't check**: "Statutes, regulations, court rules and record cites. They are listed and marked Unchecked." "Star-page, paragraph and footnote pin cites." "Quotes of fewer than four words." "Whether a case is still good law in every respect."
- **Limits**: "Up to {max} citations per check. The rest are marked Unchecked." "Files up to 4 MB: PDF, Word or plain text." "Up to {cap} checks a day." "A correct citation can be marked Mismatch when its case name is shortened differently from the record, for example \"Univ. of Cal.\" for \"Regents of the University of California\". This is estimated at 1 to 2% of real citations; it has not been measured." "The list of overruled cases ends in June 2022. Later signs come from a search that reads up to 10 results."
- **Where your text goes**: "To look up each citation, Spector sends the citation and case name to a public case-law database." "To compare the brief with the opinions, it sends the sentences that cite each case, with passages from those opinions, to AI model providers." "A copy of each check stays on this computer for History until you delete it, or for {days} days." No brand, provider or model name. In fixture mode this section instead reads: "This copy uses recorded data. Nothing is sent to outside services."
- When fixture mode is on, first under the title: "This copy of Spector uses recorded data for testing. Its results are not real checks."

- [ ] Step 1: Failing tests: the five headings; the fixture wording of "Where your text goes" only in fixture mode; `NOT_A_CITATOR`; the configured limits appear as numbers (set env to 150 and 50); the fixture line only in fixture mode; no match for the provider/model regex from N8 or for "CourtListener".
- [ ] Steps 2–4: FAIL, implement, PASS.
- [ ] Step 5: Commit `feat(web): what Spector checks`.

### Task N11: Browser pass, open items, full gate

**Files:** Modify `docs/OPEN-ITEMS.md`, `docs/runbooks/local-preview.md`; screenshots under `.superpowers/sdd/2026-12-06-phase-a2-usable-basics/shots/`

- [ ] Step 1: Before and after shots of the locked items (first screen, mode menu open, composer with a document chip and typed text) must match U6's set; list any difference with its cause.
- [ ] Step 2: Fixture mode, with `SPECTOR_FIXTURE_DELAY_MS=1500`, at 1440px, 1024px and 390px, light and dark: start a check; refresh on `/checks/[id]` mid-run; Stop it; open it from History and from Recent; open the report and the browser's print preview; Copy summary; change theme and default mode; open `/coverage`, an unknown check and an unknown page; restart the server and run `next build`, then find the checks still in History. Then the whole flow with the keyboard only, and with reduced motion on.
- [ ] Step 3: Fix what the pass finds, each behaviour fix with a test (two rounds at most; the rest goes to `docs/OPEN-ITEMS.md`).
- [ ] Step 4: `docs/OPEN-ITEMS.md`: remove "There is no cancel…", "Runs are not saved…" and "A "Recent" entry isn't marked…" if they passed; add what this slice leaves open (a step in flight finishes after Stop; history is per computer; the world's own data holds the brief's text, see the owner question). Runbook: where `.spector-data` lives and how to clear it.
- [ ] Step 5: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm --filter @spector/web build`. Commit `chore(web): usable basics browser pass and open items`.

**Phase A2 is done when** the owner can run a check locally, refresh, stop one, find every check in History after a restart and a build, print a report, change the theme and default mode, and read what Spector checks, and the final whole-branch review is clean.
