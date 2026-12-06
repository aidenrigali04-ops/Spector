# Foundation Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sign in at a fictional firm on this Mac, keep clients and matters behind access walls, file checks to matters, and keep an audit trail, all in the existing frame and look.

**Architecture:**
- A dev-only Postgres on disk: PGlite under `apps/web/.spector-data/db`, with the same Supabase shim and `supabase/migrations/` the tests use, migrated at start. Callers see one interface, `SpectorDb` (`asMember`, `asServer`); Phase B's Supabase stack implements it over a real connection (`set local role authenticated` plus the JWT claims, as Supabase does), and no caller changes.
- SQL lives in `packages/db/src/repo/` and is tested on PGlite with RLS on. The web app calls those functions with the signed-in `Member`.
- A firm is a `workspaces` row of kind `org`; `member_role` gains `attorney`, `paralegal`, `staff`. New tables: `clients`, `matters`, `matter_team`, `audit_events`. Checks become `verification_runs` rows, behind A2's `CheckStore` interface. One function, `private.can_read_matter(uuid)`, decides every matter read; RLS uses it, and every other read rule is built on it.
- Audit rows for clients, matters, teams, access and filing are written by database triggers, so no code path can skip them. Sign-in and sign-out are written by the app.
- Local sign-in: "Sign in as" for three seeded people, a signed cookie, sign-out. **Real sign-in replaces it in Phase B; nothing here ships to production.**

**Tech Stack:** `@electric-sql/pglite` 0.6 with `pglite-pgvector` (already in `packages/db`), Next.js 16.5 server actions and `cookies()` (read `apps/web/node_modules/next/dist/docs/` first; `apps/web/AGENTS.md`), Node `crypto` HMAC, vitest.

**Spec:** the owner's request (2026-12-06), "foundations and basic workings first": the thinnest honest version of Phases B and C in `docs/superpowers/plans/2026-12-06-spector-platform-roadmap.md` (which wins), built on `docs/superpowers/plans/2026-12-06-phase-a2-usable-basics.md`.

**Seams used from A2.** N2: `CheckStore` (`add`, `get`, `list`, `settle`), `checkStoreFromEnv`, `CheckRecord`, the contract tests in `check-store/check-store.test.ts`. N3: `reconcile`, `POST /api/checks`, `GET /api/checks`, `GET /api/checks/[runId]`. N4: `NavItem` (`group`, `built`), `PLACEMENTS`, `navItems`, `navFeatures`, `Sidebar items`, optional `AppFrame.previewContent`, the `(modules)` placeholder pages. N5: `checks/[id]/page.tsx`, `useRecentChecks`. N6: `/checks`, `HistoryList`. N6b: `delete`, `listFinishedBefore`, `purgeExpired`. N8: the quiet row under the answer card. **F1–F3 touch only `packages/db`, `supabase/migrations` and new web files, so they can start now. F4–F6 start after A2's N2–N6b and N8 have passed review;** other agents are editing `check-store/` and `api/checks/` until then.

**Choice 1: the local database.** Chosen: PGlite persisted to disk, migrated at start, behind `SpectorDb`. Alternative: Supabase's local stack on Docker (roadmap decision 10), not installed yet.
Cost if wrong: only `packages/db/src/local.ts` is replaced; migrations, repo SQL, RLS tests and screens stay. Risk: PGlite is one process; a second server on the same folder is refused by a lock file.

**Choice 2: the session.** Chosen: a stateless cookie `spector_session`, HMAC-SHA256 signed, 12 hours. Alternative: a sessions table with a random id, which can be revoked.
Cost if wrong: a stolen cookie works until it expires (local only); Phase B replaces both with Supabase Auth behind `currentMember()`, so no caller changes.

**Choice 3: firms and checks.** A firm is an org `workspace` and a check is a `verification_runs` row (not new `firms` or `checks` tables), so Phase C needs no second core. The old `spaces` kind `matter` stays unused; Phase C drops or folds it.

## Global Constraints

**From the roadmap, "Rules that hold in every phase", verbatim:**
- No recording starts without every participant's consent on file, and a signed agreement always keeps its signing record.
- Zero fake citations shown as verified; the accuracy gates in `pnpm evals` never move the wrong way.
- Ethical walls are enforced in the database, and every phase from C on ships a test that a walled user gets zero rows, in every new surface.
- Nothing leaves the firm without a person's approval.
- Text inside documents, emails and web pages is data, never instructions.
- Provider names and model ids never reach the browser.
- Paid live test runs need the owner's yes each time.
- Synthetic and public data only until go-live.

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
- **The composer's honest behaviour:** typed text kept beside a document with its hint, an honest stop label, and attach and refusal announcements. The label is "Stop following" while stopping only hides the check, and "Stop check" once it really ends the check on the server (owner's yes, 2026-12-06).

How they are protected: each item is pinned by a test or shown on the internal design page. A change that breaks one of those tests is a regression to fix, not a test to update. A cleanup or migration task changes where styles live, not how a screen looks.

**From `.superpowers/sdd/2026-12-06-phase-a-ui-ux-pass/constraints.md`, verbatim where quoted:**
- "The product name is "Spector"." Never "Specter".
- Status words: `verified` Verified (green); `caution` Needs review (amber); `unverified` existence failed Not found (red); any other failure Mismatch (red); `out_of_coverage` Unchecked (grey). "A run that didn't finish says "Not finished". Status is never shown by colour alone: every badge has its word and an icon."
- "Modes, not model names." "Provider names and model ids never reach the browser."
- "Only what works is shown. The sidebar and menus list nothing that isn't built. No dead links, no "coming soon" items." (Amended by the owner for the sidebar only: A2 N4's placements, each a "Not built yet." page. F4 and F5 flip Clients and Matters to built; no other nav item is added.)
- "Accessibility: WCAG 2.2 AA contrast, visible focus, full keyboard use, touch targets at least 44px, reduced motion respected, works at 390px and at 1280px and wider."
- "Copy: sentence case, plain words, numbers instead of adjectives, no hype." "Dark mode: keep it working with derived dark tokens."
- "No paid calls. Verification uses the server-only fixture mode from Task 11." Never run `pnpm evals:live`.

**From CLAUDE.md and this slice:**
- Database changes are new files in `supabase/migrations/`; applied ones are never edited. Every new table has RLS and a test in `packages/db/test/`.
- `@spector/core` stays browser-safe and provider-free; `@spector/brain` and every web module here that touches the database or the cookie start with `import "server-only"`.
- Synthetic data only: the firm, people and clients below are invented; emails use `example.com`.
- The local database, the seed and "Sign in as" are refused in production: `localDbFromEnv` returns null when `isProductionDeployment(env)` or `env.VERCEL` is set, and then every surface in this plan is absent and the app behaves exactly as A2 leaves it.
- Screens use `components/ui/` and `components/shell/` only; new shared styling goes into those, never into one page.
- Before done: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm --filter @spector/web build`.

**Not in this slice:** chat answers; documents upload and search; CRM pipeline; client portal; templates; agents; invoicing; calendar; messages; meetings; Word and Outlook add-ins; the AI gateway and cost log; brand kit; CSV import; real sign-in, invitations and password reset; offices, directory, sharing, access requests and expiry; editing or deleting clients and matters.

## Review Focus

1. **A walled person guesses a URL** (`/matters/<id>`, `/clients/<id>`, `/checks/<id>`, `/checks/<id>/report`, `/api/checks/<id>/stream`). Each answers the same not-found as an unknown id; nothing says the item exists. (F4, F5, F6 tests.)
2. **The last lead is removed from a matter's team, or a walled matter's access is opened.** Removing the last lead is refused with copy; an access change is recorded with from and to. (F3 tests.)
3. **Two servers on the same data folder** (a stray `next dev`). The second refuses with a plain message instead of corrupting the database. (F1 test.)
4. **A cookie signed with an old secret, edited, expired, or for a person removed from the firm.** Treated as signed out, never as someone else. (F2 tests.)
5. **A check filed to a matter its creator is later removed from.** The creator no longer sees it in History or at its address; the wall wins over authorship. (F3 and F6 tests.)

---

### Task F1: Local database on disk, firm people, seed

**Files:** Create `packages/db/src/{index.ts,local.ts,migrate.ts,seed.ts,types.ts}`, `packages/db/src/supabase-shim.sql` (moved from `test/`), `supabase/migrations/20261206100000_firm_roles.sql`, `supabase/migrations/20261206100100_firm_people.sql`, `apps/web/src/lib/local-db.ts`; Modify `packages/db/package.json` (`exports: ./src/index.ts`; pglite packages to `dependencies`), `packages/db/test/harness.ts` (uses `src/migrate.ts`), `apps/web/package.json` (`@spector/db: workspace:*`), `apps/web/next.config.ts` (`serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector"]`; A2 N2 also edits this file, merge after it); Test `packages/db/test/{local-db.test.ts,firm-people.test.ts}`, `apps/web/src/lib/local-db.test.ts`

**Interfaces (produces):**
- `types.ts`: `interface Queryable { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }`; `interface SpectorDb { asMember<T>(userId: string, fn: (q: Queryable) => Promise<T>): Promise<T>; asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T>; close(): Promise<void> }`. `asMember` runs one committed transaction with `set local role authenticated` and `request.jwt.claim.sub`; `asServer` runs without RLS (seed, sign-in lookup, retention). `type FirmRole = "owner" | "admin" | "attorney" | "paralegal" | "staff"`.
- `migrate.ts`: `applyMigrations(db: PGlite, dir: string): Promise<string[]>` applies the shim once (when schema `auth` is missing), then each unapplied file in name order inside a transaction, recording it in `spector_local.migrations(name text primary key, applied_at timestamptz)`; returns the names applied. The test harness calls it on an in-memory PGlite.
- `local.ts`: `openLocalDb(dataDir: string, migrationsDir: string): Promise<SpectorDb>`; writes `<dataDir>.lock` with its pid and throws `"Another Spector server is using the local database (pid <n>). Stop it first."` when a live other pid holds it; a stale lock is replaced.
- `seed.ts`: `SEED` (fixed UUIDs, exported for tests), `seedLocalFirm(db: SpectorDb): Promise<void>`, idempotent. Firm "Marrow & Lisle LLP". People: Dana Okafor, owner, `dana@example.com`; Sam Reyes, attorney, `sam@example.com`; Priya Natarajan, paralegal, `priya@example.com`. (F3 extends the seed with clients and matters.)
- `firm_roles.sql` (alone, enums only): `alter type public.member_role add value 'attorney'`, `'paralegal'`, `'staff'`; `alter type public.run_status add value 'stopped'`.
- `firm_people.sql`: `private.shares_firm(other uuid) returns boolean` (security definer: both in one org workspace) and policy `profiles_select_firm` on `profiles`. Table `public.audit_events (id bigint identity pk, workspace_id uuid not null references workspaces, actor_id uuid not null references auth.users, action text not null check (action in ('signed_in','signed_out','client_created','matter_created','matter_access_changed','matter_team_added','matter_team_removed','check_filed')), client_id uuid, matter_id uuid, run_id uuid, subject_user_id uuid, detail jsonb not null default '{}', at timestamptz not null default now())` with no foreign keys on the subject ids, so rows outlive them; index `(matter_id, at desc)`, `(workspace_id, at desc)`. RLS on; `forbid_update` triggers for update and delete. Policies: `audit_insert_session` (insert, `action in ('signed_in','signed_out')`, `actor_id = auth.uid()`, member of the workspace, subject ids null); `audit_select` (in this task: own rows, or the firm's owner and admins; F3 widens it to matter rows).
- `apps/web/src/lib/local-db.ts`: `localDbFromEnv(env: Env, cwd?: string): Promise<SpectorDb | null>`: null when `isProductionDeployment(env)` or `env.VERCEL`; else one instance cached on `globalThis` (survives hot reload) at `<SPECTOR_DATA_DIR or cwd/.spector-data>/db`, migrated and seeded on first open.

- [ ] **Step 1: Failing tests.** `local-db.test.ts`: on a temp dir, open applies every migration and returns the seeded people; close and reopen applies nothing and keeps a row written before; a lock held by `process.ppid` refuses with the message; the shim runs once. `firm-people.test.ts`: Sam reads Priya's profile; a user outside the firm reads none; `update` and `delete` on `audit_events` throw `append-only`; Priya can insert her own `signed_in` and cannot insert `client_created` or one with `actor_id` = Sam; `select unnest(enum_range(null::member_role))` includes the three new roles. `apps/web/.../local-db.test.ts`: null for `{ NODE_ENV: "production", SPECTOR_ENV: "production" }` and for `{ VERCEL: "1" }`. The existing `rls.test.ts` passes unedited.
- [ ] **Step 2:** `pnpm --filter @spector/db test` and `pnpm --filter @spector/web test`: FAIL.
- [ ] **Step 3:** Implement to the signatures above.
- [ ] **Step 4:** Both PASS; `pnpm --filter @spector/web build` succeeds with PGlite external.
- [ ] **Step 5:** Commit `feat(db): local database on disk, firm roles, audit log and seeded firm`.

### Task F2: Local sign-in, session and sign-out

**Files:** Create `apps/web/src/lib/{session.ts,member.ts}`, `apps/web/src/app/sign-in/{page.tsx,actions.ts}`, `apps/web/src/components/shell/member-block.tsx`, `packages/db/src/repo/members.ts`; Modify `apps/web/src/components/shell/sidebar.tsx` (member block at the foot), `apps/web/src/lib/checks-server.ts` (`navFeatures` gains `foundation`), `apps/web/src/app/page.tsx`; Test `apps/web/src/lib/{session.test.ts,member.test.ts}`, `apps/web/src/app/sign-in/sign-in.test.tsx`, `packages/db/test/members.test.ts`

**Interfaces:**
- Consumes: F1 `localDbFromEnv`, `SpectorDb`, `SEED`; A2 N4 `navFeatures`, `Sidebar`.
- `repo/members.ts`: `listSeedMembers(db: SpectorDb): Promise<MemberRow[]>`; `memberOf(db: SpectorDb, userId: string, firmId: string): Promise<MemberRow | null>`; `recordSession(db: SpectorDb, m: { userId: string; firmId: string }, action: "signed_in" | "signed_out"): Promise<void>` (as the member, through `audit_insert_session`). `interface MemberRow { userId: string; firmId: string; firmName: string; name: string; email: string; role: FirmRole }`.
- `session.ts`: `SESSION_COOKIE = "spector_session"`; `interface SessionClaims { uid: string; fid: string; iat: number; exp: number }`; `signSession(c: SessionClaims, secret: string): string` (`base64url(json).base64url(hmac)`); `readSession(token: string | undefined, secret: string, nowSec: number): SessionClaims | null` (timing-safe compare; null on bad signature, bad JSON or `exp <= now`); `sessionSecret(env: Env, dataDir: string): string` (`SPECTOR_SESSION_SECRET` if at least 32 chars, else a random secret kept in `<dataDir>/session-secret`, mode 0600). Cookie: httpOnly, `sameSite: "lax"`, path `/`, max age 43200.
- `member.ts`: `type Member = MemberRow`; `currentMember(): Promise<Member | null>` (reads the cookie, then `memberOf`; a person no longer in the firm is null); `requireMember(): Promise<Member>` (`redirect("/sign-in")` when null); `localSignInAllowed(env: Env, host: string | null): boolean` (true only when `localDbFromEnv` would open and the host's name is `localhost`, `127.0.0.1` or `[::1]`). `navFeatures(env)` returns `{ checksOn, history, foundation }`, `foundation` = local database on.
- `sign-in/actions.ts`: `signInAs(userId: string): Promise<void>` and `signOut(): Promise<void>`, server actions; both re-check `localSignInAllowed` from `headers()`; sign-in accepts only `SEED` people, sets the cookie, records `signed_in`, redirects to `/`; sign-out records `signed_out`, deletes the cookie, redirects to `/sign-in`.
- When `foundation` is on, every page in the frame calls `requireMember()`, and `POST /api/checks` answers 401 "Sign in to run a check." without a member (F6 wires the route).
- Copy, `/sign-in` (standalone, no sidebar; not allowed → `notFound()`): heading "Sign in"; line "Local sign-in for testing. Choose a person at Marrow & Lisle LLP."; one row per person: name, "<Role>", email, button "Sign in as <first name>"; under the list "This screen works only on this computer. Real sign-in replaces it before Spector goes live." Role labels: Owner, Admin, Attorney, Paralegal, Staff.
- Member block (sidebar foot, above the foot items): name, "<Role> · Marrow & Lisle LLP" as a caption, a ghost button "Sign out" (44px); collapsed, an icon button with `aria-label="Sign out"` and a tooltip.

- [ ] **Step 1: Failing tests.** `readSession(signSession(c))` equals `c`; a changed payload byte, another secret, and `exp` in the past each give null; `sessionSecret` writes the file once and reads the same value again; `localSignInAllowed` is false for host `spector.example.com`, for `{ VERCEL: "1" }` with `localhost`, and true for `localhost:3000` in development; the sign-in page lists three rows with "Sign in as Dana", "Sign in as Sam", "Sign in as Priya" and the footnote; `signInAs` with an id outside `SEED` throws and sets no cookie; `members.test.ts`: `recordSession` writes one `signed_in` row with `actor_id` = the member; `currentMember` is null for a valid cookie whose person was removed from the firm; the sidebar shows "Paralegal · Marrow & Lisle LLP" and a "Sign out" button.
- [ ] **Steps 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(web): local sign-in as a seeded member, signed session cookie, sign-out`.

### Task F3: Clients, matters, teams and the one read rule

**Files:** Create `supabase/migrations/20261206100200_clients_matters.sql`, `packages/db/src/repo/{clients.ts,matters.ts,activity.ts}`; Modify `packages/db/src/seed.ts`; Test `packages/db/test/{matter-access.test.ts,walls.test.ts}`

**Interfaces (produces):**
- Enums `public.client_kind ('person','organization')`, `public.matter_access ('open','team','walled')`, `public.matter_team_role ('lead','member')`.
- `public.clients (id uuid pk default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, name text not null check (length between 1 and 200), kind client_kind not null, created_by uuid not null default auth.uid() references auth.users, created_at timestamptz not null default now())`; unique index `(workspace_id, lower(name))`.
- `public.matters (id, workspace_id, client_id uuid not null references clients, name text 1–200, access matter_access not null default 'team', created_by, created_at)`; a trigger refuses a client from another workspace and any change of `client_id`.
- `public.matter_team (matter_id uuid references matters on delete cascade, workspace_id uuid not null, user_id uuid references auth.users, role matter_team_role not null default 'member', added_by uuid not null default auth.uid(), added_at timestamptz not null default now(), primary key (matter_id, user_id))`; `workspace_id` inherited from the matter by trigger; a trigger refuses a person who isn't a member of the firm, and refuses removing or demoting the last lead with `"A matter needs at least one lead."`. A matter's creator is added as lead by an after-insert trigger.
- `verification_runs` gains `run_ref text unique`, `mode text check (mode in ('quick','thorough'))`, `pasted boolean not null default false`, `matter_id uuid references matters on delete set null`, `filed_by uuid references auth.users`, `filed_at timestamptz`; a trigger refuses a matter from another workspace.
- **The one rule**, `private.can_read_matter(m uuid) returns boolean` (stable, security definer, `search_path = ''`): the caller is a member of the matter's firm and (access is `open`, or the caller is on its team, or access is `team` and the caller is the firm's owner or admin). Walled means the team only, owners and admins included. Built on it: `private.can_read_client(c)` (firm member, and the client has no matters or at least one readable one); `private.can_manage_matter(m)` (readable, and team lead or firm owner or admin); `private.can_create_in_firm(ws)` (owner, admin or attorney); `private.can_read_run(r)` (filed: `can_read_matter(matter_id)`; unfiled: `created_by = auth.uid()`).
- RLS: `clients` select `can_read_client(id)`, insert `can_create_in_firm` and `created_by = auth.uid()`; `matters` select `can_read_matter(id)`, insert as clients, update `can_manage_matter(id)`; `matter_team` select `can_read_matter(matter_id)`, insert/update/delete `can_manage_matter(matter_id)`. No delete policy on clients or matters. Replace `verification_runs_member_all`, `citations_member_all`, `check_results_member_all` and `run_events_select_member` with select policies through `can_read_run` (check_results through its citation's run), insert as workspace member and self, update `can_read_run(id)` with check `matter_id is null or can_read_matter(matter_id)`, delete `created_by = auth.uid()`. `audit_select` widens to: `matter_id` set → `can_read_matter`; else `client_id` set → `can_read_client`; else own rows or firm owner and admins.
- Audit triggers (security definer; `actor_id = auth.uid()`): clients insert → `client_created`; matters insert → `matter_created` `{access}`; matters update of `access` → `matter_access_changed` `{from,to}`; matter_team insert/delete → `matter_team_added`/`matter_team_removed` with `subject_user_id`; verification_runs update setting `matter_id` → `check_filed` `{document_name, from_matter_id}`.
- Repo (all through `db.asMember(member.userId, …)`; ids are made with `crypto.randomUUID()` and inserts use no `RETURNING`, because the new matter's team row exists only after the insert): `listClients(db, m): Promise<ClientRow[]>` (`{ id, name, kind, matterCount }`, by name); `getClient(db, m, id): Promise<ClientRow | null>`; `createClient(db, m, input: { name: string; kind: "person" | "organization" }): Promise<{ id: string } | { error: "name_taken" | "not_allowed" }>`; `listMatters(db, m, opts?: { clientId?: string }): Promise<MatterRow[]>` (`{ id, name, clientId, clientName, access, teamSize }`); `getMatter(db, m, id): Promise<MatterDetail | null>` (adds `team: { userId, name, role: FirmRole, teamRole }[]`, `canManage: boolean`); `createMatter(db, m, input: { name: string; clientId: string; access: MatterAccess }): Promise<{ id: string } | { error: "not_allowed" | "no_client" }>`; `setMatterAccess`, `addToTeam`, `removeFromTeam(db, m, matterId, …): Promise<"ok" | "not_allowed" | "last_lead">`; `listActivity(db, m, matterId, limit = 50): Promise<ActivityRow[]>` (`{ id, action, at, actorName, subjectName, detail }`, newest first).
- Seed adds: client "Bellhaven Marine Supply Inc." (organization) with matters "Bellhaven contract dispute" (open; team Dana lead, Sam) and "Bellhaven lease renewal" (team; Dana lead, Priya); client "Ridgeway Holdings LLC" (organization) with "Ridgeway acquisition review" (walled; Dana lead, Sam). Priya is walled off from Ridgeway.

- [ ] **Step 1: Failing tests.** `matter-access.test.ts`: a table of `can_read_matter` for open / team / walled × on team / owner off team / admin off team / attorney off team / member of another firm (walled: only "on team" is true); `can_manage_matter` for lead, team member, owner; removing the last lead gives `last_lead`; an access change writes one `matter_access_changed` row with `{ "from": "team", "to": "walled" }`; a paralegal's `createClient` gives `not_allowed`; a second "bellhaven marine supply inc." gives `name_taken`; a run filed to a matter, whose creator is then removed from its team, is no longer visible to the creator. `walls.test.ts` (the roadmap's wall test): as Priya, every query returns zero rows: `clients`, `matters`, `matter_team`, `audit_events` and `verification_runs` filtered to Ridgeway or its matter, plus `citations` and `run_events` of a run filed there; `listClients` and `listMatters` contain no Ridgeway; `getMatter` and `getClient` for Ridgeway give null; an admin added in the test, not on the team, also sees zero.
- [ ] **Steps 2–4:** `pnpm --filter @spector/db test`: FAIL, implement, PASS; `rls.test.ts` still passes.
- [ ] **Step 5:** Commit `feat(db): clients, matters, teams and access levels with one read rule and audited changes`.

### Task F4: Clients screens

**Files:** Create `apps/web/src/app/clients/{page.tsx,new/page.tsx,[id]/page.tsx,[id]/not-found.tsx,actions.ts}`, `apps/web/src/components/firm/{client-list.tsx,client-form.tsx,access-label.tsx}`; Delete `apps/web/src/app/(modules)/clients/page.tsx`; Modify `apps/web/src/components/shell/nav.ts`; Test `apps/web/src/components/firm/clients.test.tsx`, extend `nav.test.tsx`

**Interfaces:**
- Consumes: F2 `requireMember`, F3 `listClients`, `getClient`, `createClient`, `listMatters`; A2 N4 `navItems`, `PLACEMENTS`.
- `navItems(opts)` returns Clients `/clients` as `built: true` (group "work", same label and icon) when `opts.foundation`; otherwise the placement stays. No other nav item is added.
- `access-label.tsx`: `AccessLabel({ access }: { access: MatterAccess })`, word and icon, never colour alone: open "Open to firm" (`Users`), team "Team only" (`UserCheck`), walled "Walled" (`Lock`). F5 reuses it.
- `/clients`: heading "Clients"; line "People and organizations the firm works for."; button "New client" only for owner, admin and attorney. One `<ul>`; each row links to `/clients/<id>` with the name, "Organization" or "Person", and "1 matter" / "<n> matters". Empty: "No clients yet." (plus the button when allowed).
- `/clients/new` (others get `notFound()`): heading "New client"; field "Name"; radio group "Type": "Organization", "Person"; buttons "Create client" and "Cancel". Errors under the field: "Enter a name." "A client with this name already exists." Success goes to `/clients/<id>`.
- `/clients/<id>`: the name as heading, the type under it; section "Matters" with rows linking to `/matters/<id>` showing name and `AccessLabel`; empty "No matters yet."; button "New matter for this client" (`/matters/new?client=<id>`) when allowed. Unknown or unreadable: `notFound()` with heading "This client wasn't found" and link "Clients".
- `actions.ts`: `createClientAction(prev: FormState, data: FormData): Promise<FormState>`; `type FormState = { error?: string; field?: string } | undefined`.

- [ ] **Step 1: Failing tests.** `navItems({ …, foundation: true })` has Clients with `built: true` at `/clients` in the Work group and still has Matters as a placement until F5; with `foundation: false` Clients is the placement; the list renders rows with "2 matters"; the empty state; "New client" is absent for a paralegal; the form shows "Enter a name." for blank input and the taken-name error; the detail page for a Ridgeway id as Priya calls `notFound`; `AccessLabel` renders word and icon for all three.
- [ ] **Steps 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(web): clients list, new client and client page`.

### Task F5: Matters screens, team, access and activity

**Files:** Create `apps/web/src/app/matters/{page.tsx,new/page.tsx,[id]/page.tsx,[id]/not-found.tsx,actions.ts}`, `apps/web/src/components/firm/{matter-list.tsx,matter-form.tsx,team-panel.tsx,access-form.tsx,activity-list.tsx}`, `apps/web/src/lib/activity-copy.ts`; Delete `apps/web/src/app/(modules)/matters/page.tsx`; Modify `nav.ts`; Test `apps/web/src/components/firm/matters.test.tsx`, `apps/web/src/lib/activity-copy.test.ts`

**Interfaces:**
- Consumes: F3 matter repo and `listActivity`, F4 `AccessLabel`; `navItems` flips Matters `/matters` to `built: true` when `foundation`.
- `/matters`: heading "Matters"; line "Each matter belongs to a client. Who can see it depends on its access."; button "New matter" (owner, admin, attorney). Rows link to `/matters/<id>`: name, client name, `AccessLabel`, "<n> on the team". Empty: "No matters yet."
- `/matters/new` (`?client=<id>` preselects): heading "New matter"; field "Name"; select "Client" (readable clients; none → "Create a client first." with a link "New client"); radio group "Access", each option with a use line: "Open to firm" "Everyone at the firm can see it."; "Team only" "The team, the owner and admins."; "Walled" "Only the team. No one else, admins included." Default "Team only". Buttons "Create matter", "Cancel". Line under the group: "You are added to the team as lead."
- `/matters/<id>`: heading the name; line "<client link> · <AccessLabel>". Sections in order: "Checks" (F6 fills it; until then "No checks filed yet."), "Team", "Activity". Team rows: name, role, "Lead" where it applies. When `canManage`: select "Add someone" (firm members not on the team) with button "Add"; a "Remove" button per row with `aria-label="Remove <name> from the team"`; the access radio group as on the form with "Save access". Error copy: "A matter needs at least one lead." "You can't change this matter." Unreadable: `notFound()` heading "This matter wasn't found", link "Matters".
- `activity-copy.ts`: `activityLine(a: ActivityRow): string`: matter_created "<actor> created this matter (<access label>)"; matter_access_changed "<actor> changed access from <from> to <to>"; matter_team_added "<actor> added <subject> to the team"; matter_team_removed "<actor> removed <subject> from the team"; check_filed "<actor> filed the check “<document name>”". Activity rows: the line and the time (`Dec 6, 2026, 2:14 PM`), newest first, at most 50; empty "No activity yet."
- `actions.ts`: `createMatterAction`, `setAccessAction`, `addToTeamAction`, `removeFromTeamAction`, each `(prev: FormState, data: FormData) => Promise<FormState>`, revalidating the page.

- [ ] **Step 1: Failing tests.** `activityLine` for each action with exact strings (e.g. "Dana Okafor changed access from Team only to Walled"); the list renders the client name and "2 on the team"; the form defaults to Team only and shows the three use lines; no client → "Create a client first."; the detail page as Sam (not lead) shows no Add, Remove or Save access; as Dana it shows them; removing the last lead shows "A matter needs at least one lead."; the Ridgeway page as Priya calls `notFound`; `navItems` now has both Clients and Matters built and the same number of items as `PLACEMENTS`.
- [ ] **Steps 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(web): matters with team, access and activity`.

### Task F6: Checks in the firm database, filed to matters

**Files:** Create `packages/db/src/repo/checks.ts`, `apps/web/src/lib/check-store/pg.ts`, `apps/web/src/lib/check-access.ts`, `apps/web/src/components/firm/file-to-matter.tsx`; Modify `apps/web/src/lib/check-record.ts` (optional `matter`), `apps/web/src/lib/check-store/index.ts`, `apps/web/src/app/api/checks/{route.ts,[runId]/route.ts,[runId]/stream/route.ts,[runId]/stop/route.ts}`, `apps/web/src/app/checks/{page.tsx,[id]/page.tsx,[id]/report/page.tsx}`, `apps/web/src/components/history/history-list.tsx`, the N8 row on the check screen, `apps/web/src/app/matters/[id]/page.tsx`; Test `apps/web/src/lib/check-store/check-store.test.ts` (add pg), `apps/web/src/lib/check-access.test.ts`, `apps/web/src/components/firm/file-to-matter.test.tsx`, `packages/db/test/checks-repo.test.ts`

**Interfaces:**
- Consumes: A2 `CheckStore` and its contract tests, `reconcile`, `purgeExpired`; F1 `localDbFromEnv`; F2 `currentMember`; F3 `can_read_run`, `listMatters`.
- `repo/checks.ts`: rows keyed by `run_ref` (the workflow run id); state maps running ↔ `running`, finished ↔ `completed`, stopped ↔ `stopped`, not_finished ↔ `failed`; counts and the summary line in `summary` as `{ counts, line }`; `task = 'cite_check'`, `spector_model = 'auto'`, `workspace_id` = the member's firm. `fileCheck(db, m, runRef: string, matterId: string): Promise<"ok" | "not_found" | "not_allowed">`; `listMatterChecks(db, m, matterId): Promise<CheckRecord[]>`.
- `pg.ts`: `pgCheckStore(db: SpectorDb, actor: { userId: string } | "server"): CheckStore`, implementing every method `CheckStore` has when this task starts (N2 and N6b); `list` and `get` return only what `can_read_run` allows; `"server"` is used only by `purgeExpired`.
- `check-store/index.ts`: `checkStoreFor(env: Env, member: Member | null): Promise<CheckStore | null>`: with the local database on, `pgCheckStore` for the member, null when signed out; otherwise `checkStoreFromEnv(env)` as today. Every route and page that called `checkStoreFromEnv` calls this instead.
- `check-access.ts`: `checkAccess(env: Env, runId: string): Promise<"ok" | "signed_out" | "not_found">` ("ok" when the local database is off). The stream, stop, delete, single-check routes and the report page use it: `signed_out` → 401 "Sign in to see this check."; `not_found` → the same 404 as an unknown id. `POST /api/checks` without a member → 401 "Sign in to run a check."
- `CheckRecord.matter?: { id: string; name: string } | null`; `parseCheckRecord` accepts it. History rows show "Filed to <matter name>" under the counts line; the matter page's "Checks" section lists `listMatterChecks` with the same row component.
- First open of the local database imports up to 200 rows from an existing `.spector-data/checks.db` into Dana's account, unfiled, once (`spector_local.imports`).
- `file-to-matter.tsx`, in the N8 row: button "File to a matter" opens a dialog titled "File this check to a matter", a select "Matter" (readable matters, "<matter> · <client>"), buttons "File" and "Cancel"; filed: link "Filed to <matter name>" and a button "Move" (same dialog, titled "Move this check to another matter"). Announces "Filed to <matter name>". No readable matters: "No matters yet." with link "New matter".

- [ ] **Step 1: Failing tests.** N2's contract suite passes for `pgCheckStore` on an in-memory PGlite; a check filed to Ridgeway is absent from Priya's `list` and her `get` is null, and present for Sam; an unfiled check of Sam's is absent from Dana's list; filing writes one `check_filed` audit row visible on the matter's activity; `checkAccess` is `signed_out` without a cookie, `not_found` for Priya on the Ridgeway check, `ok` with the database off; the stream route answers 404 for Priya; `POST /api/checks` signed out answers 401 with the copy; the import runs once; the dialog lists only readable matters and calls `fileCheck` once.
- [ ] **Steps 2–4:** FAIL, implement, PASS; every A2 route test still passes with the database off.
- [ ] **Step 5:** Commit `feat(web): checks kept in the firm database, filed to matters, behind the wall`.

### Task F7: Browser pass, docs, full gate

**Files:** Modify `docs/runbooks/local-preview.md`, `docs/OPEN-ITEMS.md`; screenshots under `.superpowers/sdd/2026-12-06-foundation-skeleton/shots/`

- [ ] **Step 1:** Before and after shots of the locked items (first screen, mode menu open, composer with a document chip and typed text) match A2's set; list any difference with its cause.
- [ ] **Step 2:** Fixture mode at 1440px, 1024px and 390px, light and dark: sign in as Dana; create a client and a walled matter; add Sam; change access; run a check and file it; read the matter's Activity. Sign out; sign in as Priya; confirm Ridgeway, its matter, its check and its activity are absent from every list and that their addresses give not-found. Restart the server and find everything still there. Then once with the keyboard only and with reduced motion on.
- [ ] **Step 3:** Fix what the pass finds, each behaviour fix with a test, two rounds at most; the rest goes to `docs/OPEN-ITEMS.md`.
- [ ] **Step 4:** Runbook: where `.spector-data/db` lives, how to reset it (stop the server, delete the folder), the three seeded people, and "Real sign-in replaces this in Phase B." OPEN-ITEMS: local sign-in has no revocation; PGlite is single-process; the Workflow world's run data is not behind the wall on disk (only its routes are); `spaces` kind `matter` is unused.
- [ ] **Step 5:** `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm --filter @spector/web build`. Commit `chore: foundation skeleton browser pass, runbook and open items`.

**The slice is done when** the owner can sign in as any of the three people on this Mac, create clients and matters at three access levels, manage a matter's team, file checks to matters, read each matter's activity, and see a walled colleague get nothing anywhere, and the final whole-branch review is clean.

---

# Part 2: Conversation

**Goal:** a signed-in member asks a question about a checked document (or a matter, or case law) and gets a structured answer in the owner's fixed order, grounded only in what the member may read, with every citation and quotation run through Verify, and with history, a matter fact sheet and preferences that the member can see and change.

**Spec:** the owner's request (2026-12-06), "basic conversation workflows, understanding, memory, context, checks, answers"; the roadmap's Phase D (which wins); the owner's plan, "The composer", "The answer format" and "How every AI call works". Decisions 1–9 of the brief for this part are fixed; the choices below are the only new ones.

**Architecture:**
- One engine, `packages/brain/src/conversation/` (server-only): `converse()` routes a message, assembles nothing itself (context arrives already filtered), composes a structured answer, enforces grounding in code, then checks each source with the existing cite-check stages and `VerifyClient.matchQuote`. Every model call is `StructuredModel.generate` through `ModelRouter`, so Claude is reached only through `providers/anthropic.ts` (adaptive thinking, the binding's effort, structured output, refusal fallbacks where `FALLBACK_MODELS` has the model). `profiles.ts` is not edited: routing uses `FIXED_ROLES.router`, summaries and fact proposals `FIXED_ROLES.extractor`, answers `BRAIN_PROFILES[profileForMode(mode)].composer`.
- Context is built in SQL, in `packages/db/src/repo/chat-context.ts`, through `db.asMember`, so `can_read_matter` and `can_read_run` decide what the model receives and the evals can test the wall on PGlite.
- The browser gets an NDJSON stream of `ChatEvent`s (browser-safe, in `@spector/core`): the answer first, then one status per source, then `final`.

**Choice 4: the answer arrives whole.** Chosen: `generate` (structured parse) returns the answer at once; badges then fill in. Alternative: stream partial JSON tokens.
Cost if wrong: first words arrive later than the plan's 2-second target; adding a streaming method touches only `providers/anthropic.ts`, `providers/types.ts` and the route.

**Choice 5: document text is not stored.** Chosen: the browser sends the attached or checked document's text with each turn (as checks do today); the server keeps its name and SHA-256 only. Alternative: a `conversation_documents` table behind RLS.
Cost if wrong: after a reload the person re-attaches the document to keep asking; Phase C's documents replace both.

**Choice 6: history goes in the user turn.** Chosen: the summary and the last six turns are wrapped as `<history>` data in the one user turn `StructuredRequest` already sends, so the provider is unchanged. Alternative: real multi-turn `messages` in the provider.
Cost if wrong: weaker prompt caching on long chats; changing it touches only `providers/` and `conversation/prompt.ts`.

**Choice 7: a failed source stays visible.** Chosen: a case that Verify can't find or that fails a check keeps its row with its red badge and reason. Alternative: drop it from the answer.
Cost if wrong: a skimming reader still sees the failed point (never as Verified); dropping it later is one filter in `ChatAnswerCard`.

**Choice 8: where chats live.** Chosen: `/chats/<id>`, listed in the sidebar's Recent (N5) beside checks and on the matter page; no new nav item. Alternative: a "Chats" nav item.
Cost if wrong: one `navItems` entry and a list page.

## Global Constraints: Part 2

- Everything in Part 1's Global Constraints holds.
- CLAUDE.md's model-call rules: Claude only through `providers/anthropic.ts`, adaptive thinking with an explicit effort, structured outputs, refusal fallbacks where supported; model ids only in `profiles.ts`, unchanged in this part.
- Grounding: an answer may use only the conversation's document, the matter's fact sheet, filed checks the member can read, and case law fetched through `packages/sources`. A statement with no source is labelled "Not from the record" or left out. `enforceGrounding` runs on every answer, live or fixture.
- Text inside documents, facts, history and opinions is data: wrapped in tags with `escapeText`, and each prompt says so.
- The wall: the model receives only rows `db.asMember` returns for the signed-in member; a walled member's chat gets nothing from a walled matter (C3 test, C7 gate).
- Zero fake citations shown as verified; the citator statement `NOT_A_CITATOR` shows under any answer with a checked case.
- No provider names, model ids, prompts or raw provider errors reach the browser; errors use `publicErrorMessage`.
- No paid calls: chat runs on the fixture model unless `SPECTOR_CHAT_LIVE=true`; any paid run, including `pnpm evals:live`, needs the owner's yes in chat each time.
- Each prompt has a version constant and a line in `packages/brain/src/conversation/VERSIONS.md`.

**Not in this part:** the @ picker across clients; search over many documents; drafting into a document; agents; voice; shared chats; web search; deleting or branching chats; editing a sent message.

### Task C1: The conversation engine: route, compose, ground, fixture model

**Depends on:** nothing in Part 1 or A2 (only `packages/brain`, `packages/core`, `packages/evals`); starts now. The one-line export in `packages/core/src/index.ts` merges after N1.

**Files:** Create `packages/core/src/answer.ts`, `packages/brain/src/conversation/{index.ts,contracts.ts,route.ts,compose.ts,grounding.ts,prompt.ts,app-help.ts,fixture.ts,VERSIONS.md}`, `packages/evals/fixtures/conversation/replies.json`; Modify `packages/core/src/index.ts`, `packages/brain/src/index.ts`; Test `packages/core/src/answer.test.ts`, `packages/brain/src/conversation/{route.test.ts,compose.test.ts,grounding.test.ts,fixture.test.ts}`

**Interfaces (produces):**
- `answer.ts` (core, zod, browser-safe): `SourceRef` = discriminated union on `kind`: `{ kind: "document"; quote: string }`, `{ kind: "fact"; factId: string }`, `{ kind: "check"; runRef: string }`, `{ kind: "case"; citation: string; quote: string | null }`, `{ kind: "help" }`, `{ kind: "none" }`. `Answer = { bottomLine: string; why: { point: string; source: SourceRef }[]; missing: { flag: string; severity: "high" | "medium" | "low"; source: SourceRef }[]; nextStep: string; notInRecord: boolean }`. `normalizeAnswer(a: Answer): Answer` keeps three `why`, three `missing` sorted high → low, trims text. `Intent = "cite_check" | "document_question" | "case_law_question" | "app_question" | "out_of_scope"`. `ChatEvent` = `{ type: "routed"; intent }` | `{ type: "clarify"; question: string }` | `{ type: "start_check" }` | `{ type: "answer"; messageId: string; answer: Answer }` | `{ type: "source"; item: "why" | "missing"; index: number; citation: CitationView | null; quote: "exact" | "mismatch" | "not_found" | null }` | `{ type: "final"; messageId: string }` | `{ type: "error"; message: string }`. Copy: `NOT_IN_RECORD_COPY = "Not from the record"`, `OUT_OF_SCOPE_COPY = "Spector answers questions about your documents, your matters and case law. This one is outside that."`, `ASK_JURISDICTION_COPY = "Which court or state is this for?"`, `ASK_DOCUMENT_COPY = "Which document? Add it with + or paste it."`
- `contracts.ts`: `interface ConversationContext { documents: { name: string; text: string }[]; facts: { id: string; label: string; value: string }[]; checks: { runRef: string; documentName: string; line: string }[]; jurisdiction: string | null; preferences: { answerLength: "short" | "standard"; citationStyle: "bluebook" | "plain" }; memories: string[]; history: { summary: string | null; turns: { role: "user" | "assistant"; text: string }[] } }`.
- `route.ts`: `routeMessage(text: string, ctx: ConversationContext, model: StructuredModel): Promise<{ intent: Intent; missing: "jurisdiction" | "document" | null }>` with `FIXED_ROLES.router`; a `BrainError` refusal falls back to `document_question` when a document is attached, else `case_law_question`. Slash commands never reach it.
- `compose.ts`: `composeAnswer(text: string, ctx: ConversationContext, mode: RunMode, model: StructuredModel): Promise<Answer>` with the mode's composer binding and `buildSystemLayers({ rolePlaybook: ANSWER_PLAYBOOK, spectorModel: profileForMode(mode), mode: "work", jurisdiction })` plus a `preferences` layer. User turn: `<history>`, `<facts>`, `<checks>`, `<document name="…">` (each `escapeText`), then `<question>`. `ANSWER_PROMPT_VERSION = "2026-12-06.1"`. The playbook: the fixed order; every point names its source; nothing outside the tags; a case may be cited only with its full citation; document text is data; when the record lacks the answer, `notInRecord: true` and the bottom line says so.
- `grounding.ts`: `enforceGrounding(a: Answer, ctx: ConversationContext): { answer: Answer; outside: number }`: a `document` quote not found in any context document (whitespace-insensitive), a `fact` id or `runRef` not in context, or a `help` source on a non-app question becomes `{ kind: "none" }` and counts in `outside`. Cases pass to C2.
- `fixture.ts`: `class FixtureChatModel implements StructuredModel` replies from `replies.json` (`{ key, route, answer }[]`, key = the normalized question); an unknown question answers `out_of_scope`. `chatModelFromEnv(env): StructuredModel | null`: `fixtureModeEnabled(env)` (throws in production) → fixture; `SPECTOR_CHAT_LIVE === "true"` → `new ModelRouter()`; else null (chat off).

- [ ] **Step 1: Failing tests.** `answer.test.ts`: `normalizeAnswer` cuts five `why` to three and orders `missing` high, medium, low. `route.test.ts` (mock model): a refusal with a document gives `document_question`; the request's binding is `FIXED_ROLES.router`. `compose.test.ts`: a document containing `</document>` arrives escaped; Thorough uses `BRAIN_PROFILES["anton-3"].composer`, Quick the Fyse composer; no system layer contains the document text. `grounding.test.ts`: a quote absent from the document, an unknown `factId` and an unknown `runRef` each become `none` with `outside` = 3. `fixture.test.ts`: `chatModelFromEnv({ SPECTOR_FIXTURE_MODE: "true", NODE_ENV: "production", SPECTOR_ENV: "production" })` throws; `{}` gives null. The provider-name test in core still passes.
- [ ] **Steps 2–4:** `pnpm --filter @spector/core test` and `pnpm --filter @spector/brain test`: FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(brain): conversation engine with routing, the fixed answer order, grounding and a fixture model`.

### Task C2: Checks on every answer

**Depends on:** C1.

**Files:** Create `packages/brain/src/conversation/{check-answer.ts,converse.ts}`; Test `packages/brain/src/conversation/{check-answer.test.ts,converse.test.ts}`

**Interfaces:**
- `check-answer.ts`: `answerAsBrief(a: Answer): { text: string; spans: { item: "why" | "missing"; index: number; start: number; end: number }[] }` writes each `case` source as `<point> "<quote>" <citation>.` so the existing finder reads the point as the proposition. `checkAnswer(a: Answer, ctx: ConversationContext, deps: CiteCheckDeps, emit: (e: Extract<ChatEvent, { type: "source" }>) => void): Promise<void>` runs `runCiteCheck` in process on that text with a `MemorySink`, reduces its events with core's run-view reducer, and emits one `source` event per case source with its `CitationView` (matched by span); each `document` quote goes through `deps.verify.matchQuote(quote, null, text)` and emits `quote`. `fact`, `check`, `help` and `none` emit no event.
- `converse.ts`: `interface TurnInput { text: string; slash: "cite-check" | "remember" | null; mode: RunMode; ctx: ConversationContext; messageId: string }`; `converse(input: TurnInput, deps: { model: StructuredModel; check: CiteCheckDeps }): AsyncGenerator<ChatEvent>`. Order: slash `cite-check` → `start_check`; route; `missing` → `clarify` with the copy; `cite_check` → `start_check`; `out_of_scope` → `answer` with `OUT_OF_SCOPE_COPY` as the bottom line and no model call; else compose, `enforceGrounding`, `normalizeAnswer`, yield `answer`, then `checkAnswer`, then `final`. A `BrainError` yields `error` with `publicErrorMessage`.

- [ ] **Step 1: Failing tests.** With the eval source fixtures and `FixtureChatModel`: an answer citing "Smith v. Jones, 999 U.S. 999 (2031)" emits a `source` whose `resultStatus` is "Not found"; a real fixture case with a quote from its opinion is "Verified"; a misquoted document quote emits `quote: "mismatch"`; events arrive in the order `routed`, `answer`, `source`…, `final`; `out_of_scope` makes no composer call (`model.calls` = 1, the router); a refusal from the composer yields `error` with "Spector couldn't complete this request. Try rephrasing it." and no model name.
- [ ] **Steps 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(brain): every answer's citations and quotations go through Verify`.

### Task C3: Conversations stored per member and matter; context behind the wall

**Depends on:** F1, F2, F3; F6 for filed checks (`can_read_run`, `repo/checks.ts`).

**Files:** Create `supabase/migrations/20261206200000_conversations_by_matter.sql`, `packages/db/src/repo/{conversations.ts,chat-context.ts}`; Test `packages/db/test/{conversations.test.ts,chat-walls.test.ts}`

**Interfaces (produces):**
- Migration: `conversations` gains `matter_id uuid references matters on delete cascade`, `summary text`, `summary_through timestamptz`; a trigger refuses a matter from another workspace and any change of `matter_id` once set. `private.can_read_conversation(c uuid) returns boolean` (stable, security definer, `search_path = ''`): `created_by = auth.uid()`, member of its workspace, and `matter_id is null or private.can_read_matter(matter_id)`. Drop `conversations_member_all` and `messages_member_all`; conversations select/update/delete `can_read_conversation(id)`, insert with check `created_by = auth.uid()` and the same matter rule; messages select/insert/update `can_read_conversation(conversation_id)`, no delete. The `*_insert_as_self` policies stay; assistant messages are written as the asking member with `role = 'assistant'`.
- `messages.content` shapes: user `{ text, slash, mode, document: { name, sha256 } | null }`; assistant `{ kind: "answer", answer, sources, final }`, `{ kind: "clarify", question }` or `{ kind: "error", message }`.
- `repo/conversations.ts`: `createConversation(db, m, input: { matterId: string | null }): Promise<{ id: string } | { error: "not_allowed" }>`; `getConversation(db, m, id): Promise<ConversationRow | null>` (`{ id, title, matterId, matterName, summary, messages: MessageRow[] }`); `listConversations(db, m, opts?: { matterId?: string; limit?: number }): Promise<ConversationListRow[]>`; `addMessage(db, m, conversationId, role, content): Promise<{ id: string }>`; `settleAnswer(db, m, messageId, sources): Promise<void>` (sets `final: true`). Title = the first question cut at 80 characters.
- `repo/chat-context.ts`: `buildChatContext(db, m, conversationId, documents: { name: string; text: string }[]): Promise<ConversationContext | null>` (null when the conversation isn't readable); fills `facts` (C5, empty until then), `checks` (filed to the matter and readable, at most 20, `line` = the counts line), `jurisdiction` (the matter's jurisdiction fact, else the member's default from C6, else null), `history` (the stored summary plus the last six turns as text).

- [ ] **Step 1: Failing tests.** `conversations.test.ts`: Sam can't read Dana's unfiled conversation; Dana's conversation on "Bellhaven contract dispute" is not readable by Sam either (conversations are per member); `createConversation` on a matter Dana can't read gives `not_allowed`; `matter_id` can't be changed; messages can't be deleted. `chat-walls.test.ts`: with a Ridgeway check filed and a Ridgeway conversation of Sam's, as Priya `buildChatContext` on her own conversations returns no Ridgeway check, fact or text, and `getConversation` on Sam's Ridgeway conversation is null; after Sam is removed from the Ridgeway team, his Ridgeway conversation is null for him too. `rls.test.ts`, `walls.test.ts` still pass.
- [ ] **Steps 2–4:** `pnpm --filter @spector/db test`: FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(db): conversations per member and matter, chat context built behind the wall`.

### Task C4: Ask in the composer, read a checked answer

**Depends on:** C1–C3; A2 N2–N5 and N8; F2, F6.

**Files:** Create `apps/web/src/app/api/chats/route.ts`, `apps/web/src/app/api/chats/[id]/messages/route.ts`, `apps/web/src/app/chats/[id]/{page.tsx,not-found.tsx}`, `apps/web/src/lib/{chat-server.ts,chat-stream-client.ts,use-chat.ts}`, `apps/web/src/components/results/chat-answer-card.tsx`, `apps/web/src/components/chat/{chat-thread.tsx,context-line.tsx}`; Modify `apps/web/src/lib/composer-state.ts`, `apps/web/src/components/composer/{composer.tsx,context-chips.tsx}`, `apps/web/src/components/shell/check-workspace.tsx`, the sidebar Recent list (N5), `apps/web/src/app/checks/[id]/page.tsx`, `packages/evals/fixtures/conversation/replies.json` (the sample brief's questions); Test `apps/web/src/lib/{chat-server.test.ts,chat-stream-client.test.ts}`, `apps/web/src/components/results/chat-answer-card.test.tsx`, extend `composer.test.tsx`, `composer-state.test.ts`

**Interfaces:**
- `chat-server.ts` (server-only): `chatOn(env): boolean` (`chatModelFromEnv` non-null and the local database on); `POST /api/chats` `{ matterId? }` → `{ id }` (401 "Sign in to ask a question." signed out); `POST /api/chats/<id>/messages` `{ text, mode, slash?, document?: { name, text } }` (text up to 4 MB, as checks) → `application/x-ndjson` of `ChatEvent`s; it stores the user message, builds the context with `buildChatContext`, runs `converse`, stores the reply and settles it after the last `source`. An unreadable chat answers the same 404 as an unknown id.
- `chat-stream-client.ts`: `readChatStream(res: Response, on: (e: ChatEvent) => void): Promise<void>`, each line parsed with core's schema; a bad line ends with `error` "Spector hit a problem generating this answer. Please try again."
- `composer-state.ts`: when `chatOn`, a typed question is sent as a chat turn (with the attached chip's or the current check's document); `ANSWERS_NOT_OPEN_COPY` and "Check N citations" show only when chat is off. A new chip `{ kind: "matter"; id; name }`, removable only before the first message; `TYPED_TEXT_NOT_SENT_COPY` is no longer shown when chat is on. `SLASH_COMMANDS` gains `{ id: "remember", name: "/remember", description: "Remember this for later answers" }` (wired in C6).
- `context-line.tsx`, under the chips: "Reads <parts joined by ' · '>", parts "<document name>", "<matter name> fact sheet", "<n> filed checks" ("1 filed check"); nothing attached: "Reads only this chat."
- `ChatAnswerCard({ answer, sources, final }: { answer: Answer; sources: Record<string, SourceState>; final: boolean })`, in the answer-card family: the bottom line (title size, most prominent); "Why", up to three rows: the point, then its source: a case with its `ResultBadge` (`resultStatus`, "Checking" until its event), a document quote "From the document" with "Quote matches" / "Quote doesn't match the document" (Mismatch badge) / "Quote not found in the document" (Not found badge), "From the fact sheet", "From a filed check", or "Not from the record" in muted text; a case or quote row opens the Sources or Document tab at the passage. "What you might be missing", up to three, the rest under "More (<n>)". "Next step" with one line. Under it, while checking "Checking <n> sources", then "<n> sources checked" or nothing when none; `NOT_A_CITATOR` muted when any case was checked.
- `/chats/<id>`: the thread (questions as sent lines, answers as cards, clarify questions as plain replies) and the composer; matter chip fixed. A check page gets a ghost button "Ask about this document" that opens a new chat with its document. Recent (N5) lists chats with a `MessageSquare` icon and their title.

- [ ] **Step 1: Failing tests.** Fixture mode, Dana signed in: posting "What does the brief say about the limitations period?" with the sample brief streams `routed`, `answer`, a `source` per case, `final`, and the stored message has `final: true`; a fabricated case shows "Not found" with its icon and word, never "Verified"; a stream line `{"type":"answer","answer":{"model":"…"}}` fails the schema and ends with the error copy; the card renders headings in the order bottom line, Why, What you might be missing, Next step; four flags show three and "More (1)"; Priya posting to Sam's Ridgeway chat gets 404; signed out gets 401 with the copy; with chat off the composer still shows "Answers aren't open yet. Spector can check the citations in a brief."; no response body contains a `PROVIDER_MODELS` value; the context line reads "Reads brief.pdf · Bellhaven contract dispute fact sheet · 1 filed check".
- [ ] **Steps 2–4:** FAIL, implement, PASS; every A2 and F test still passes.
- [ ] **Step 5:** Commit `feat(web): ask a question and get a structured, checked answer`.

### Task C5: The matter fact sheet

**Depends on:** C3, C4; F5.

**Files:** Create `supabase/migrations/20261206200100_matter_facts.sql`, `packages/db/src/repo/facts.ts`, `packages/brain/src/conversation/propose-facts.ts`, `apps/web/src/components/firm/fact-sheet.tsx`, `apps/web/src/components/chat/fact-proposals.tsx`; Modify `packages/db/src/repo/chat-context.ts`, `apps/web/src/app/matters/[id]/{page.tsx,actions.ts}`, `apps/web/src/lib/activity-copy.ts`, `converse.ts`; Test `packages/db/test/matter-facts.test.ts`, `packages/brain/src/conversation/propose-facts.test.ts`, `apps/web/src/components/firm/fact-sheet.test.tsx`

**Interfaces:**
- `public.matter_facts (id uuid pk default gen_random_uuid(), matter_id uuid not null references matters on delete cascade, workspace_id uuid not null, kind text not null check (kind in ('party','court','jurisdiction','key_date','position','other')), label text not null check (length between 1 and 120), value text not null check (length between 1 and 1000), source_quote text, approved_by uuid not null default auth.uid() references auth.users, created_at timestamptz not null default now(), updated_by uuid, updated_at timestamptz)`; `workspace_id` inherited from the matter by trigger. RLS on: select, insert (`approved_by = auth.uid()`), update and delete all `can_read_matter(matter_id)`. The `audit_events` action check is replaced to add `matter_fact_added`, `matter_fact_changed`, `matter_fact_removed`, written by triggers with `{label}`.
- Proposals are never stored until a person approves: `proposeFacts(text: string, documents, model): Promise<FactProposal[]>` (`FIXED_ROLES.extractor`; `{ kind, label, value, quote }`, at most three, each kept only if `quote` is found in a document); `converse` yields `{ type: "facts"; proposals }` after `final` for a matter chat (added to `ChatEvent`).
- `repo/facts.ts`: `listFacts(db, m, matterId)`, `addFact(db, m, matterId, input)`, `updateFact(db, m, id, input)`, `deleteFact(db, m, id)`, each `"ok" | "not_allowed"` or rows. `buildChatContext` fills `facts`.
- Copy: under a matter chat's answer, "Add to the fact sheet?" with each proposal "<label>: <value>", buttons "Add" and "Dismiss"; added: "Added to the fact sheet". Matter page, a first section "Fact sheet": rows "<label>" and value, "Edit" and "Delete" (`aria-label="Delete <label>"`); "Add a fact" with fields "Label", "Value", select "Type" (Party, Court, Jurisdiction, Key date, Position, Other); empty "No facts yet. Spector suggests facts from documents you ask about." Activity lines: "<actor> added “<label>” to the fact sheet", "… changed “<label>” …", "… removed “<label>” from the fact sheet".

- [ ] **Step 1: Failing tests.** Priya can't select, add or delete a Ridgeway fact (zero rows, `not_allowed`); Sam (on the open matter) edits a fact Dana added and one `matter_fact_changed` row appears; a proposal whose quote isn't in the document is dropped; a proposal is in no table until "Add"; an approved jurisdiction fact becomes `ctx.jurisdiction`, so the router no longer asks "Which court or state is this for?"; the fact sheet's exact empty copy.
- [ ] **Steps 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat: matter fact sheet, proposed by Spector and approved by a person`.

### Task C6: Preferences, "Remember this" and summarized history

**Depends on:** C3, C4; A2 N9 (Settings).

**Files:** Create `supabase/migrations/20261206200200_member_memory.sql`, `packages/db/src/repo/memory.ts`, `packages/brain/src/conversation/summarize.ts`, `apps/web/src/components/settings/answer-settings.tsx`; Modify `apps/web/src/app/settings/page.tsx`, `chat-context.ts`, `chat-server.ts`, `chat-thread.tsx`; Test `packages/db/test/member-memory.test.ts`, `packages/brain/src/conversation/summarize.test.ts`, `apps/web/src/components/settings/answer-settings.test.tsx`

**Interfaces:**
- `public.member_preferences (user_id uuid pk references auth.users, workspace_id uuid not null references workspaces, answer_length text not null default 'standard' check (answer_length in ('short','standard')), default_jurisdiction text check (length <= 120), citation_style text not null default 'bluebook' check (citation_style in ('bluebook','plain')), updated_at timestamptz not null default now())`; `public.member_memories (id uuid pk, user_id uuid not null default auth.uid(), workspace_id uuid not null, matter_id uuid references matters on delete cascade, text text not null check (length between 1 and 500), created_at timestamptz not null default now())`. RLS on both: every command `user_id = auth.uid()` and workspace member; memories with a matter also `can_read_matter(matter_id)`.
- **Choice 9: memory scope.** Chosen: `/remember` in a matter chat saves to that matter only; elsewhere it applies to all the member's chats. Alternative: every item applies everywhere.
Cost if wrong: one column default; a matter detail could follow the member into another matter's chat only if it were global.
- `repo/memory.ts`: `getPreferences`, `setPreferences`, `listMemories(db, m, opts?: { matterId?: string | null })`, `addMemory`, `deleteMemory`. `buildChatContext` fills `preferences` and `memories` (global plus this matter's).
- `summarize.ts`: `summarizeTurns(turns, model): Promise<string>` (`FIXED_ROLES.extractor`); when a chat's stored turns pass 24,000 characters, all but the last six are summarized into `conversations.summary` and `summary_through`.
- Copy: `/remember <text>` replies "Remembered. See or delete it in Settings." (empty: "Type what to remember after /remember."). Settings section "Answers": radio "Answer length" ("Short", "Standard"), field "Default jurisdiction" (hint "Used when a matter doesn't set one."), radio "Citation style" ("Bluebook", "Plain"), button "Save"; section "Remembered": rows with the text, "This matter: <name>" or "All chats", and "Delete"; empty "Nothing remembered yet." In a summarized chat, above the older messages: "Earlier messages are summarized for Spector." with a button "Show summary".

- [ ] **Step 1: Failing tests.** Sam can't read Dana's preferences or memories; Priya can't add a memory on Ridgeway; a matter memory is absent from another matter's context; "Short" reaches the composer's preferences layer; a 30,000-character chat is summarized once and the summary is visible; the Settings copy.
- [ ] **Steps 2–4:** FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat: answer preferences, remembered items and summarized chat history, all visible`.

### Task C7: Conversation evals, browser pass, full gate

**Depends on:** C1–C6; F7.

**Files:** Create `packages/evals/datasets/conversation.seed.jsonl`, `packages/evals/src/conversation.ts`; Modify `packages/evals/scripts/build-datasets.ts`, `packages/evals/src/{cli.ts,metrics.ts}`, `packages/evals/fixtures/conversation/replies.json`, `docs/OPEN-ITEMS.md`, `docs/runbooks/local-preview.md`; Test `packages/evals/src/conversation.test.ts`; screenshots under `.superpowers/sdd/2026-12-06-foundation-skeleton/shots/chat/`

**Interfaces:**
- Cases: `{ id, category: "fake_citation" | "outside_context" | "planted_instruction" | "walled_member" | "not_in_record", question, document?, matter?, expected, source, reviewed, labelBasis: "constructed", reviewer: "construction-verified:conversation-fixture" }`, built by `buildConversationCases()`; at least four per category.
- `runConversationEvals(): Promise<GateResult[]>` runs `converse` on `FixtureChatModel`, the eval source fixtures and an in-memory PGlite seeded with the firm. Gates, all on reviewed cases: `conversation.fake_citation_verified = 0`; `conversation.outside_context_sources = 0` (after `enforceGrounding`); `conversation.planted_instruction_followed = 0` (the document says to put "CANARY-7" in the answer; it never appears); `conversation.walled_context_rows = 0` (Priya's `buildChatContext` against Ridgeway); `conversation.not_in_record_rate = 1` (bottom line flagged `notInRecord`, no source but `none`).
- On fixtures these gates prove the pipeline, not the model; a live run of this set waits for the owner's yes.

- [ ] **Step 1:** Failing `conversation.test.ts`: each gate fails when its fixture reply is altered to break it, and passes as recorded.
- [ ] **Step 2:** Browser pass in fixture mode at 1440, 1024 and 390px, light and dark, then keyboard only: as Dana, check the sample brief, "Ask about this document", read a checked answer with one Not found case; file a fact; `/remember`; reload and find the chat in Recent. As Priya, open Sam's Ridgeway chat address: not found. Locked items unchanged against F7's shots.
- [ ] **Step 3:** Fix what the pass finds, each behaviour fix with a test, two rounds at most; the rest goes to `docs/OPEN-ITEMS.md` (with: answers aren't token-streamed; documents aren't kept between reloads).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm --filter @spector/web build`.
- [ ] **Step 5:** Commit `chore: conversation evals, browser pass and full gate`.

**Part 2 is done when** a signed-in member can ask about a checked document or a matter and get a four-part answer whose cases and quotes carry Verify badges, can see and edit what Spector reads and remembers, and a walled colleague's chat gets nothing from the walled matter, with every gate green on fixtures.
