# Phase 1, Slice 3: guided setup

> Part of [Phase 1: firm setup](phase-1-firm-setup.md). Its global constraints and review focus apply here.

**Goal:** A firm owner's first session walks through four steps: profile, brand, data and team. Each step can be skipped. A checklist on Home keeps whatever is left and never blocks the chat.

**Spec:** "Setting up a firm" → "The guided first session" in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL), Tab 1.

**Changed 2026-12-23 (owner):** Home no longer shows a setup section. The checklist (Task 5), its Hide and the guide's "Show it on Home" are gone. The guide stays at `/setup`, opened from Settings → Firm ("Setup guide: 3 of 4 done"), and a new firm's owner is still sent to it once. What this plan says about the checklist below is history.

**Architecture:** The steps and their order live in `@spector/core/firm` (`setup.ts`). Whether a step is done is never stored; one database function, `public.firm_setup(ws)`, works it out from the firm's own data. The only stored state is two timestamps on the firm's row: when the owner first opened setup, and when the checklist was hidden. `/setup/[step]` hosts the existing forms (firm profile, brand kit, CSV import, invites), and Home shows the checklist under the composer.

## Calls made where the spec is silent

- **"Done" comes from the data, never a tick.**
  - Profile: a size, at least one state and at least one practice area.
  - Brand: a published brand kit.
  - Data: at least one client.
  - Team: someone besides the owner, invited or joined.
  A skipped step simply stays undone, so the checklist can't drift from what the firm really has.
- **The walkthrough opens once, for the owner.** The first time a firm's owner lands on Home before setup has ever been opened, Home sends them to `/setup`. After that, Home never redirects. Admins and the owner see the checklist instead. Other roles see neither.
- **Firms that already exist are never redirected.** The migration marks their setup as opened. They still see the checklist if steps are undone, and can hide it.
- **Hiding is for the whole firm.** Setup is one job shared by owners and admins. Settings → Setup always opens the guide and can bring the checklist back.
- **Left for later:**
  - The "first win" step needs live AI, so it waits for Phase 2.
  - Template recommendations come with Docs' template gallery.
  - Imports of matters and adverse parties come with conflicts (Phase 1, Slice 4 onward). The data step covers clients and people, which the CSV import handles today.

## Task 1: the steps (core)

**Files:** create `packages/core/src/firm/setup.ts` and `setup.test.ts`; export from `packages/core/src/firm/index.ts`.

**Produces:**
- `SETUP_STEPS`, in order. Each step has `{ id, title, blurb }`:
  - `profile`: "Firm profile", "Who the firm is, where it practices and how it bills."
  - `brand`: "Brand kit", "The logo, colour and font clients see."
  - `data`: "Bring in your clients", "Import clients and people from a spreadsheet."
  - `team`: "Invite your team", "Add colleagues and choose who sees new matters."
- `type SetupStepId = "profile" | "brand" | "data" | "team"`.
- `isSetupStep(id: string): id is SetupStepId`.
- `setupProgress(done: Record<SetupStepId, boolean>)`, returning `{ steps: { id; title; blurb; done }[]; doneCount; total; complete; next: SetupStepId | null }`. `next` is the first undone step.
- `stepAfter(id)` and `stepBefore(id)`, each a `SetupStepId` or null.

**Tests:**
- The four steps are in this order.
- `next` skips done steps, and is null when all four are done.
- `stepAfter("team")` and `stepBefore("profile")` are null.
- `isSetupStep("billing")` is false.

**Commit:** `feat(core): the guided setup's steps`.

## Task 2: setup in the database

**Files:** create `supabase/migrations/20261224000800_firm_setup.sql` and `packages/db/test/firm-setup.test.ts`.

**Produces:**
- **New columns:** `public.workspaces.setup_started_at timestamptz` and `setup_hidden_at timestamptz`.
  - Both are granted for update to authenticated, so the existing `workspaces_update_admin` policy limits them to owners and admins.
  - The audit trigger ignores them.
- **Backfill:** existing firms (`kind = 'org'`) get `setup_started_at = now()`.
- **`public.firm_setup(ws uuid)`** returns `(profile boolean, brand boolean, data boolean, team boolean, started_at timestamptz, hidden_at timestamptz)`.
  - It is `stable security definer` with `search_path = ''`.
  - It returns no rows for anyone who isn't a member, and for a personal workspace.
  - `data` and `team` look at the whole firm, so a walled matter can't hide them. They reveal only a yes or no.

**Tests:**
- A new firm starts with all four false.
- Each becomes true from its data: a profile saved; a kit published, where a draft alone isn't enough; one client; one invite.
- A non-member and a personal workspace get no row.
- An attorney's update of `setup_hidden_at` changes nothing.
- An admin's update sets it and writes no audit line.
- Existing firms come out of the migration with `setup_started_at` set.

**Commit:** `feat(db): what the firm's setup has done`.

## Task 3: reading setup and its two actions (server)

**Files:**
- Create `apps/web/src/server/firm-setup.ts`.
- Create `apps/web/src/app/(paper)/(app)/setup/actions.ts`.
- Test: `apps/web/src/app/(paper)/(app)/setup/firm-setup.test.ts`, using PGlite as the brand-kit tests do.

**Produces:**
- `firmSetup(): Promise<FirmSetupView>`, where `FirmSetupView` is:
  - `{ isFirm; canSetUp; isOwner; firmName; progress; started; hidden }`.
  - `canSetUp` means an owner or admin of a firm.
- Server actions, both refusing others with "Only owners and admins set up the firm.":
  - `startSetup()` sets `setup_started_at` if it is null.
  - `setChecklistHidden(hidden: boolean)`.

**Tests:**
- Dana (owner) gets the seeded firm's progress.
- Sam (attorney) gets `canSetUp: false`, and both actions refuse him.
- `startSetup` is idempotent and keeps the first time.
- Hiding, then showing again, round-trips.

**Commit:** `feat(web): reading the firm's setup`.

## Task 4: the guided steps at /setup

**Files:**
- Create `app/(paper)/(app)/setup/page.tsx`, which redirects to the next undone step, or to `profile` when all are done.
- Create `app/(paper)/(app)/setup/[step]/page.tsx`.
- Create `components/setup/setup-frame.tsx`: the step rail, the step header, and the Back, Skip and Next footer.
- Create `components/setup/data-step.tsx` and `components/setup/team-step.tsx`.

**Behaviour:**
- **The rail** lists the four steps with a tick when done. Each step is a link, and the current one has `aria-current="step"`. Its header reads "2 of 4 done".
- **The footer:**
  - The first step has no Back.
  - "Skip for now" (secondary) shows when the step isn't done; "Next: Brand kit" (primary) when it is.
  - The last step ends with "Go to Home", which takes you to `/dashboard`.
- **What each step shows:**
  - **Profile** hosts `FirmProfileForm`.
  - **Brand** hosts `BrandKitForm`.
  - **Data** shows "Import clients" and "Import people" (the existing `ImportButton`), how many clients and people the firm has, and a link to Import history.
  - **Team** lists the team (name, role, "Invited"), the existing `InviteButton`, and who sees new matters, with a link to Firm profile.
- **Who can open it:** an unknown step is a 404. An attorney sees "Only owners and admins set up the firm." with a link to Home. A personal workspace sees "Only a firm is set up here."
- **Opening /setup** calls `startSetup` (an owner's first visit).

**Tests:**
- Run with React Testing Library on the frame: the rail marks done steps and the current one.
- Skip and Next go to the next step; Back goes to the previous one.
- The last step's action goes Home.

**Commit:** `feat(web): the guided setup`.

## Task 5: the checklist on Home

**Files:**
- Create `components/setup/setup-checklist.tsx`, a client component.
- Modify `app/(paper)/(app)/page.tsx` to load setup, redirect the owner on first visit and pass the checklist.
- Modify `components/shell/check-workspace.tsx` and `chat-column.tsx` to take a `below` slot under the composer, on the empty first screen only.
- Add Settings → Setup to `settings-nav.tsx`, for owners and admins.

**Behaviour:**
- **When it shows:** owners and admins see it while any step is undone and the checklist isn't hidden.
- **What it says:**
  - The header is "Set up Marrow & Lisle", with "2 of 4 done".
  - Each row links to `/setup/<step>`, and done rows are ticked.
  - "Hide" sets it hidden and toasts "Checklist hidden. Settings → Setup brings it back."
- **What it never does:** it takes no focus, and it never shows once a chat has started.

**Tests:**
- It renders the progress, and the rows link to their steps.
- Hide calls the action and the checklist disappears.
- There is no checklist when everything is done, when it is hidden, or for an attorney.

**Commit:** `feat(web): the setup checklist on Home`.

## Task 6: acceptance

Run on 2026-12-14 against a fresh PGlite data directory (127.0.0.1:3400 and localhost:3400), with the seeded firm's `setup_started_at` cleared.

- [x] Dana lands on Home and is taken into setup. The seeded profile is already complete, so `/setup` opens at the first step not done, Brand kit, not at `/setup/profile`. Opening it records `setup_started_at` once.
- [x] Brand is skipped with "Skip for now". Data shows the firm's 2 clients and 0 people, and Import clients opens Clients' import sheet (Escape returns focus to the button). The seed already has clients, so nothing was imported. Team lists the 3 members. The invite dialog stops with "Local development can't send invites.", as Settings → Team does without real sign-in.
- [x] Back on Home, the checklist shows 3 of 4 done, and Brand kit and Continue setup link to `/setup/brand`.
- [x] Hide removes it, with the toast "Checklist hidden. Settings → Firm opens the setup guide.". Settings → Firm shows "Setup guide: 3 of 4 done", which opens the guide. The rail's "Show it on Home" brings the checklist back.
- [x] Sam (attorney) sees no checklist and no Setup guide link, and `/setup/*` shows "Only owners and admins set up the firm".
- [x] axe reports no violations from this slice on `/setup/*`, Home and Settings → Firm, as Dana and Sam, in light and dark. Home's two existing findings (the composer's `aria-allowed-role` and the "See what Spector checks" `link-in-text-block`) also appear for Sam, who has no checklist, so they are not this slice's. Tab reaches every control on the data step in order, each with a visible ring.

Found and fixed during acceptance, each with a test written first:

- Hide dropped keyboard focus on the page. It now goes to the composer. "Show it on Home" focuses the current step and confirms with "The checklist is back on Home.".
- The team step's inline link was marked by colour alone (axe `link-in-text-block`). It is underlined now.
- The shell's New chat (⌘⇧O) and "/" shortcut looked for `#composer-input`, an id the composer no longer has, so they focused nothing, and Esc in the composer closed the preview. `focusComposer()` finds the input through ChatColumn's dock.

Not a bug: during the run, Dana was signed out after the Team step. Browsers share cookies for 127.0.0.1 across ports, and a sign-in on another local Spector server (:3500) replaced the session cookie. With a minted cookie, the Team step renders and sets no cookie, and notifications stay signed in.

## Code review

A fresh reviewer read the whole branch. It found nothing Critical. Authorization held: the column grant sits under the owner-and-admin update policy, `firm_setup` checks membership first, and the actions check the role. Fixed, each with a test written first:

- **Important.** A deleted client counted as "data done", and the Data step counted deleted clients and people. An undone import would leave the step ticked for the 90 days before deletion is final. `firm_setup` and both counts now skip deleted rows.
- The backfill had no test of its own: the seeded firm sets `setup_started_at` itself. A test now builds the database before `20261224000800`, adds a firm, applies the migration, and checks that the firm counts as set up and a firm made afterwards doesn't. It fails when the backfill line is removed.
- Settings → Firm read the setup without a guard, so between a deploy and its hosted migration the page would fail for everyone. `firmSetupOrNull()` gives null instead, and the link doesn't show.
- The preview's Escape check had been widened to the whole composer dock. It is back to the composer's input (`COMPOSER_INPUT`).

Deferred (minor): Home records that setup was opened only once a step page mounts. If an owner who never opened setup meets a step page that keeps failing, Home keeps sending them back to it until it loads. Recording the opening in `setup/layout.tsx`, with a `setup/error.tsx` under it, would close that.
