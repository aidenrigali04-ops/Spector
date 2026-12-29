# Phase 1: Firm setup, access and documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A firm sets itself up inside Spector: its profile, its brand kit, its data and its team, with a guided first session and a checklist. Access follows the matter everywhere: shares, requests and walls.

**Architecture:** The firm profile is a set of columns on `public.workspaces`, edited by owners and admins under row-level security and audited by the existing `private.audit_workspace` trigger. The fixed lists (sizes, states, practice areas, fee models) and the profile's validation live in `@spector/core/firm`, browser-safe, with Vitest tests. Settings → Firm becomes a form; everyone else at the firm reads it.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Postgres 17 (PGlite locally), Vitest, Playwright with axe.

**Spec:** "Setting up a firm", "The brand kit" and "Access control: who sees which client" in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) (Tab 1), and Phase 1 in its build-phase table.

## Global constraints

- Look: white and blue, black only for text, corners 2 to 6px. Use the tokens in `apps/web/src/app/globals.css` and the components in `@/components/ui`.
- Database changes are new files in `supabase/migrations/`, sorted after the newest on `origin/main`. A new table gets RLS and a test in `packages/db/test/`.
- Synthetic data only: `.example` domains, phone numbers 555-0100 to 555-0199.
- No live AI. The "first win" step that asks Spector for suggestions waits for Phase 2.
- axe reports no violations; every flow works by keyboard alone.
- Copy: sentence case, plain verbs, one name per action from button to toast ("Save profile" → "Firm profile saved").
- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code.
- Work starts from `main` and goes back to `main` as a pull request.

## Review focus

1. **A member who isn't an owner or admin posts the save action by hand:** the database refuses it and the page says who can change the firm. Pinned in Task 3.
2. **Values outside the lists** (`states: ["ZZ"]`, a practice area id that doesn't exist, 60 states, duplicates): the app explains the field and the database refuses what gets past it. Pinned in Tasks 1 and 2.
3. **A time zone typed by hand** (`Mars/Olympus`, `America/New York` with a space): refused with "Choose a time zone from the list". Pinned in Task 1.
4. **Two admins save at once:** the last save wins on each field it changed, and each change is its own audit line. Pinned in Task 2.
5. **A personal workspace:** it has no profile and is never audited. Pinned in Task 2.

---

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. The firm profile** | An owner or admin edits the firm's name, time zone, size, states, practice areas, fee models and whether new matters are open to the firm. Everyone else reads it. Each change is in the audit log, and the practice areas lead the new-matter form |
| 2. The brand kit | Upload light and dark logos, pick a brand colour (shades derived, failing contrast refused) and a font from a short list, set the portal address, email sender and footer, compare the portal, an email and an invoice side by side, then publish |
| 3. Guided setup | An owner's first session walks through profile, brand, data and team, each step skippable. A checklist on Home keeps the rest and never blocks the chat |
| 4. Shares and access requests | Share a client or matter with a person at a level, with an end date. Ask for access from a link or a conflict result; the lead approves or declines in one click. An access review lists every grant |
| 5. Documents and search | Upload PDFs, Word files and scans to a matter and find them by keyword. A walled colleague finds nothing, not even in search. Meaning search waits for Phase 2's embeddings |

### Calls made where the plan is silent

- **New matters stay team only unless the firm opens them.** The plan makes "open to the firm" the default for a new firm. Firms that already exist keep their current behaviour (team only), and the setting lets any firm switch. Widening access should be a firm's choice, never a migration's.
- **The profile lives on the firm's row.** Only firms have one. A personal workspace keeps empty profile columns and the audit trigger already skips it.
- **States are US states, DC and the five inhabited territories.** Other countries come with the first firm outside the US.

---

## Slice 1: the firm profile

### Task 1: the profile's lists and rules (core)

**Files:**
- Create: `packages/core/src/firm/profile.ts`, `packages/core/src/firm/index.ts`
- Modify: `packages/core/src/index.ts` (export `./firm`)
- Test: `packages/core/src/firm/profile.test.ts`

**Interfaces:**
- Produces:
  - `FIRM_SIZES: readonly { id: FirmSize; label: string }[]`, ids `solo` "Just me", `2_10` "2 to 10 people", `11_50` "11 to 50", `51_200` "51 to 200", `201_plus` "More than 200".
  - `US_STATES: readonly { code: string; name: string }[]`: the 50 states, DC, AS, GU, MP, PR, VI, sorted by name.
  - `PRACTICE_AREAS: readonly { id: PracticeAreaId; label: string }[]`, ids `business` "Business law", `criminal_defense` "Criminal defense", `employment` "Employment", `estate_planning` "Estate planning", `family` "Family law", `immigration` "Immigration", `intellectual_property` "Intellectual property", `litigation` "Litigation", `personal_injury` "Personal injury", `real_estate` "Real estate", `tax` "Tax", `bankruptcy` "Bankruptcy".
  - `FEE_MODELS`, ids `hourly` "Hourly", `flat` "Flat fee", `contingency` "Contingency", `retainer` "Retainer", `subscription` "Subscription".
  - `NEW_MATTER_ACCESS = ["open", "team"] as const`.
  - `FirmProfile = { name; timezone; size: FirmSize | null; states: string[]; practiceAreas: PracticeAreaId[]; feeModels: FeeModelId[]; newMatterAccess: "open" | "team" }`.
  - `parseFirmProfile(raw: unknown): { ok: true; profile: FirmProfile } | { ok: false; errors: Partial<Record<FirmProfileField, string>> }`.
  - `isTimeZone(tz: string): boolean` (the `Intl.supportedValuesOf("timeZone")` list, plus `UTC`).

- [x] **Step 1: Write the failing tests.** Names and messages:
  - a full profile parses, trimming the name and sorting and de-duplicating `states`, `practiceAreas` and `feeModels` in list order;
  - "Add the firm's name" for an empty name; "Keep the name to 200 characters" at 201;
  - "Choose a time zone from the list" for `Mars/Olympus` and `America/New York`;
  - "Choose a size from the list" for `huge`; `null` size is allowed;
  - "Choose states from the list" for `["ZZ"]`; "Choose practice areas from the list"; "Choose fee models from the list";
  - "Choose who sees new matters" for `walled`;
  - every error is reported at once, keyed by field.
- [x] **Step 2: Run** `pnpm --filter @spector/core exec vitest run src/firm`. Expected: FAIL (module missing).
- [x] **Step 3: Implement** `profile.ts` with zod (core already depends on it).
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(core): the firm profile's lists and rules`.

### Task 2: the profile in the database

**Files:**
- Create: `supabase/migrations/20261224000600_firm_profile.sql`
- Modify: `packages/db/src/seed.ts` (Marrow & Lisle's profile)
- Test: `packages/db/test/firm-profile.test.ts`

**Interfaces:**
- Produces: on `public.workspaces`, `size text`, `states text[] not null default '{}'`, `practice_areas text[] not null default '{}'`, `fee_models text[] not null default '{}'`, `new_matter_access public.matter_access not null default 'team'` (check: `open` or `team`). Members may update `name, timezone, size, states, practice_areas, fee_models, new_matter_access`; the existing `workspaces_update_admin` policy limits that to owners and admins.
- Audit: `private.audit_workspace` also writes `firm.profile_changed` ("Changed the firm's practice areas, fee models") listing the fields that changed, and `firm.new_matter_access_changed` ("New matters are now open to the firm" / "…team only"). The trigger fires on update of every profile column.

- [x] **Step 1: Write the failing tests:**
  - an admin saves a profile and reads it back; an attorney's update changes nothing (RLS) and leaves no audit line;
  - checks refuse `size = 'huge'`, `states = '{ZZ}'`, a duplicate state, 57 states, `practice_areas = '{astrology}'`, `fee_models = '{barter}'`, `new_matter_access = 'walled'`;
  - each list value in `@spector/core`'s lists is accepted (the test imports the lists, so the SQL and the app can't drift);
  - one update of practice areas and fee models writes one `firm.profile_changed` line naming both; changing new-matter access writes its own line; a save that changes nothing writes none;
  - a personal workspace's update writes no line.
- [x] **Step 2: Run** `pnpm --filter @spector/db exec vitest run test/firm-profile.test.ts`. Expected: FAIL (columns missing).
- [x] **Step 3: Write the migration** (columns, checks with the lists, grant, trigger), and seed the firm: size `11_50`, states NY and NJ, practice areas business, litigation, employment, estate planning; fee models hourly, flat, contingency; new matters team only.
- [x] **Step 4: Run** the same command and the whole db suite. Expected: PASS.
- [x] **Step 5: Commit** `feat(db): the firm profile`.

### Task 3: reading and saving the profile (server)

**Files:**
- Create: `apps/web/src/server/firm-profile.ts`, `apps/web/src/app/(paper)/(app)/settings/firm/actions.ts`
- Test: `apps/web/src/app/(paper)/(app)/settings/firm/firm-profile.test.ts` (PGlite, the calendar tests' pattern)

**Interfaces:**
- Consumes: `parseFirmProfile`, `FirmProfile` (Task 1); the columns (Task 2).
- Produces: `firmProfile(): Promise<{ profile: FirmProfile; canEdit: boolean }>`; `saveFirmProfile(input: unknown): Promise<{ ok: true } | { ok: false; message: string; errors?: Partial<Record<FirmProfileField, string>> }>`, which calls `refresh()` on success.

- [x] **Step 1: Write the failing tests:** the owner saves and reads back; an attorney gets "Only owners and admins can change the firm's profile." and nothing changes; bad input returns the field errors and writes nothing.
- [x] **Step 2: Run** `pnpm --filter web exec vitest run "src/app/(paper)/(app)/settings/firm"`. Expected: FAIL.
- [x] **Step 3: Implement.** The update runs through `tryAsViewer`; an update that touched no row means the person may not edit.
- [x] **Step 4: Run** it again. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): read and save the firm profile`.

### Task 4: Settings → Firm as a form

**Files:**
- Create: `apps/web/src/components/settings/firm-profile-form.tsx`
- Modify: `apps/web/src/app/(paper)/(app)/settings/firm/page.tsx`
- Test: `apps/web/src/components/settings/firm-profile-form.test.tsx`

**Interfaces:**
- Consumes: `firmProfile`, `saveFirmProfile` (Task 3); the lists (Task 1).
- Produces: `FirmProfileForm({ initial: FirmProfile; canEdit: boolean; save })`.

The form: Name; Time zone (a searchable select of the IANA list, cities first); Size (radio group); States (a searchable list with the chosen ones as removable chips); Practice areas and Fee models (toggle chips, `aria-pressed`); New matters (radio: Open to firm / Team only, with the access use lines). One "Save profile" button, enabled only when something changed; toast "Firm profile saved"; errors under their fields, focus on the first. Leaving with unsaved changes is not guarded (Settings' other pages aren't either). People who can't edit see the same values as a `DetailList` and a line saying who can change them.

- [x] **Step 1: Write the failing tests:** renders the saved values; Save is disabled until a change; toggling a practice area and saving sends the new list and shows the toast; a returned field error shows under the field and takes focus; a reader sees the list and no form.
- [x] **Step 2: Run** `pnpm --filter web exec vitest run src/components/settings/firm-profile-form.test.tsx`. Expected: FAIL.
- [x] **Step 3: Implement** the form and wire the page (a static header, the form inside `<Suspense>` with a skeleton of its shape).
- [x] **Step 4: Run** it again. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): edit the firm profile in Settings`.

### Task 5: the profile at work

**Files:**
- Modify: `apps/web/src/app/(paper)/(app)/clients/connect-actions.ts` (`createMatter`), `apps/web/src/server/crm/clients.ts` (`clientFacets`)
- Test: the existing `connect-actions` and `clients` tests

- [x] **Step 1: Write the failing tests:** with the firm set to open, a matter created from Clients is `open`; with team, `team`. The create-matter practice list starts with the profile's practice areas (their labels), then the others in use, without duplicates.
- [x] **Step 2: Run** the two test files. Expected: FAIL.
- [x] **Step 3: Implement.** The insert reads `new_matter_access` from the firm's row in the same statement.
- [x] **Step 4: Run** them again. Expected: PASS.
- [x] **Step 5: Commit** `feat(web): new matters follow the firm's access choice`.

### Task 6: acceptance

- [x] The done gate passes (`pnpm install --frozen-lockfile && pnpm lint && pnpm typecheck && pnpm turbo run test --concurrency=1 && pnpm evals && pnpm verify:test`).
- [x] In a browser, as Dana (owner): change the practice areas and new-matter access, save, see the toast and the audit log lines; as Sam (attorney): see the profile read-only.
- [x] axe shows no violations on Settings → Firm.
- [x] Mark the tasks done here with "As built" notes and open the pull request.

### As built (Slice 1)

- **The save writes only what changed.** `saveFirmProfile({ profile, seen })` takes the profile as the page showed it and updates only the fields that differ from it, so two admins editing different fields keep both changes (Review focus 4). Without a readable `seen`, it writes every field.
- **Practice areas join the choice lists alphabetically**, not at the top: the create sheets sort their options, and an alphabetical list is easier to scan. They appear wherever a practice area is chosen (Create client, Create matter, both record pages) and not in the index filters, which list only values records use. Every spelling records already use stays in the list, so no record's own value drops out of it; a profile area is added only when no record spells it some way (`practiceChoices`).
- **Size uses short words in its control** (Just me, 2–10, 11–50, 51–200, 200+); the read-only list uses the profile's labels. Once set, a size can be changed but not cleared.
- **The time zone list draws its options only while open.** Each zone's GMT offset depends on the moment and the runtime, so a list drawn on the server failed hydration in the browser (found in the demo, pinned by a test).
- **The server hands the form its time zone list** (`firmTimeZones`: UTC, then each runtime zone the database's check accepts), so a browser with a different zone list never offers a zone the save refuses. The firm's name is counted in characters, as Postgres counts it.
- **A reader sees their own role** on Settings → Firm, as the page showed before the profile.
- **Deferred from review (minor):** the name field's `maxLength` (240) is looser than the 200-character rule, which the save explains; the time zone box keeps its city text if another admin's save changes the zone underneath it, until it is next focused.
- **Checked in a browser:** as Dana, practice areas and new-matter access saved with the toast and two audit lines; as Sam, the same values read-only. axe found no violations in either view.

### As built (Slice 4)

- **One read rule.** `private.can_read_matter` stays the only rule that says who reads a matter. It now also lets a live share in, and it compares the end date at read time, so a share ends the moment its date passes with no job to run. A client share covers every team-only matter of that client, including ones opened later.
- **A walled matter is never shared.** Its team is the wall: approving a request for one adds the member to the team (with no end date). A matter walled after a share stops reading through it. An open matter needs no share, and approving a request for one does nothing.
- **Asking never tells.** A request from a link or a conflict result is made only when there is a matter behind it, and the answer reads the same either way. A walled matter is named only to its lead, never to the person asking, even after a decline.
- **Who decides:** a lead of the matter's team, or an owner or admin who can open it (`private.can_decide_access`). Its lead attorney decided too, by being named, until `20261228001017`: anyone who can open a matter may choose its lead, so that's now up to the team.
- **Settings → Access** has the member's requests and shares, the requests waiting on them, and, for owners and admins, "Who can see what" with a recorded access review. Every share, revoke, request, decision and review is on the audit log.
- **Deferred to a Slice 4b:** the read-only Viewer level, which needs write rules on every other module's tables (in OPEN-ITEMS), and telling people about requests, which is built (below).
- **Checked:** db `access-shares` (with the walls, access and covering-index tests), the conflicts panel's unit test, and `local-access.spec.ts` (Sam asks for the lease renewal, Dana approves until a day, reviews it and ends it; Priya asks for the walled acquisition and Dana declines it).

### As built (Slice 4b, its first half: asking tells somebody)

- **Who hears of a request:** the matter's team's leads, while they can open it (its lead attorney is one of them, unless somebody took them off). With none of those to hear it (they left, or turned these notices off), the owners and admins who can. Nobody outside a wall hears of what's behind it.
- **Whoever asked hears the answer.** Approved, the notice says who approved it and opens the matter. Declined, it names neither the matter nor who declined it, since a request never says which matter it was for. If the matter was shared with them while they waited, a decline says they can open it now, and who shared it. Someone who's on the matter's team by then heard that they were added, and hears nothing more.
- **A notice is one request's.** When that's answered or taken back, it's read for everyone who could have answered it. When the last person told of one leaves the firm, whoever answers for the matter now is told.
- **Who answers for a matter, asked of somebody who isn't signed in,** is `private.answers_for`; for whoever is, it stays `private.can_decide_access`. A test holds the two together.
- **A member reads a request without who answered it, or the note kept with the answer.** The audit log has both, for whoever can open the matter.
- **They come with "Assignments"** in Settings → Notifications, and are off when those are.
- **Migration** `20261228000910_access_notices.sql`: the kinds `access_request` and `access_answer`, and `notifications.access_request_id`. Requests already waiting get their notices when it runs.
- **Checked:** db `access-notices`; the panel's and the server's own tests; and `local-access.spec.ts`, where whoever is asked, approved or declined opens the notice.

### As built (Slice 4b: whoever is given something is told)

- **A share** is told to whoever it's given to, by whoever shared it, with its last day. It opens the matter or the client. A new share in its place brings its own notice, and one that somebody ends takes its notice along. Somebody who asked for the matter hears once: the answer, with its last day, or the share when a colleague had already given one.
- **A cover** is told to whoever covers, and to the colleague they cover for when somebody else set it up: from when, until when, and what was written with it. It opens Settings → Cover and names no matter, since whoever covers can't open them until the cover starts. Once the cover has ended, the notice is read.
- **They come with "Assignments"** in Settings → Notifications. Nobody hears of what they did themselves.
- **Migration** `20261228001018_told_of_shares_and_covers.sql`: the kinds `share` and `cover`, and `notifications.access_grant_id` and `cover_id`. What stood before tells nobody.
- **Checked:** db `share-cover-notices`; the panel's and the server's own tests; and `local-access.spec.ts`, where Dana shares one matter with Sam and has Priya cover another.

## Slice 4b: the Viewer level (plan, 2026-12-28)

A matter, or all of a client's, can be shared with somebody to look at and not work on: a partner who wants to follow a case, a new associate reading in, an outside reviewer with a seat at the firm. Today a share always lets them work on it as its team does.

**What the firm gets**
- Sharing, and answering a request, ask "Can view" or "Can work on it". A share can be changed from one to the other. Shares there are already stay "Can work on it".
- A viewer opens everything the team opens: records, documents, dates, messages, facts. Nothing there can be changed, and the page says why once, at the top: "You can view this matter. Ask Dana Okafor if you need to work on it." The button there asks for the wider level, as a request for access does.
- Controls a viewer can't use aren't shown. One that's reached another way (an old tab, a link, the API) is refused with the same words.
- What's a person's own stays theirs: private chats about the matter, what they've read, pins, drafts of messages never sent, their notification settings, their request for access.

**Rules**
- **The widest way in counts.** Viewer applies only when a view-only share is the sole way in. The team, the firm's owner and admins, an open matter, a live cover or a working share all give more.
- A walled matter is still never shared, to view or to work.
- A client's page follows its matters: whoever can work on none of those they open can't change the client.
- Nothing is given to a viewer to do: they can't be made a task's owner, a reviewer, an approver or the lead. They can be invited to an event, and answer.

**How**
- `private.views_matter_only(m)` says it of whoever is signed in, `private.member_views_only(who, m)` of somebody else. They sit beside `can_read_matter` and `agreement_member_reads_matter`, which don't change: a viewer reads what a member reads.
- **One guard, on the tables.** `private.refuse_viewer()` is a trigger before insert, update and delete, as `private.check_cover_write` is for a cover without tasks. It finds the matter from the row, or from the row's parent named in the trigger's arguments. It runs inside the database's own functions too, so the 218 that write don't change one by one. Writes by the server itself, with nobody signed in, pass.
- **It's asked before the write and again after it.** Before (`a_view_only`, first of the table's triggers), so its words come first. After (`a_view_only_after`), because another trigger may settle whose row it is in between: one puts a merged client's new rows on the client that was kept. A row written without its matter, which a trigger fills in from its parent, is guarded through that parent, or the first check finds no matter to ask about. The test tries each such table that way.
- **No table is forgotten.** A test reads the catalog for every table that has a `matter_id` or hangs, however many steps down, on one that does (146 today), and each has to be guarded, or be on a short list of a person's own things, with the reason. A new module's table fails the test until its author chooses.
- **Off until the end.** Until the last pull request, `access_grants.level` takes "viewer" only from the tests, and no function gives it. So each pull request can go live by itself and changes nothing for anyone.

**Pull requests, in order.** Each guards its tables, hides its controls, and tests both through the page's own actions.

- [x] **V1. The rule, and the matter itself.** The level, both functions, the guard and the catalog test, with every table not guarded yet on a "still to do" list. Guarded: `matters`, `matter_team`, `matter_parties`, `matter_holds`, `matter_facts`, `fact_versions`, `matter_closings` and its two, `matter_onboardings` and its steps, `tasks`, `activities`, `name_aliases`, conflicts (`conflict_*`), `clients`, `client_updates`, `client_promises`, `client_instructions`, `waiting_items` and its parts, `record_pins`, `cover_task_moves`, merges, and who a client's contacts are (`people`). The matter's page, its file and the client's page in view-only form. A change to many records leaves the ones they view. `access_grants` and covers need no guard: their functions ask who may decide on the matter.
- [x] **V2. Documents and records.** `documents` and what hangs on them (versions, comments and their reactions, images, edit requests, shares, the lease), `evidence_*`, `record_reviews` and pages, review tables. A viewer opens a document as Docs' own viewer role does, whatever role its sharing gives them and also when it's their own (`private.document_role_of`). The Docs home's row menu, the record viewer and a review table show no control they can't use. **What the server writes for somebody asks `refuseIfViewOnly` (`packages/db/src/repo/view-only.ts`) first:** the guard asks who is signed in, and the server is nobody. A passage's chosen place, a review of all records and the start of reading one are such writes.
- [x] **V3. Dates and the case.** `events` and their guests, deadlines and reminders, `schedule_changes`, meetings with notes and participants, `discovery_*`, `negotiations`, `offer_*`, `case_theory_versions`, intake assumptions and reviews. **What somebody says for themself stays theirs** (`private.says_for_themself`): their answer to an invitation, that they were at a meeting, their consent, and private notes nobody else reads. Nothing they'd be responsible for is given to them: a deadline, a request in discovery, an assumption to look into. The Theory page, a matter's discovery and its negotiations show no control they can't use. On a meeting they view, they have only their private notes, also when they organized it before their share was narrowed.
- [x] **V4. What leaves the firm, and money.** `agreements` and what hangs on them, `portal_*`, `intake_links`, `release_*`, `mail_*`, `invoices` with lines and payments, `time_entries`, `expenses`, `billing_rates`, `workflow_*`. The agreement, invoice and outbox pages show no control they can't use. A draft agreement reads as its signers would see it. **Whoever has a signer's link can sign with it, so a viewer is shown none but their own.** A signer who only views still signs. Whoever only views isn't asked to approve an agreement or a package, and what they approved before their share was narrowed is approved again by somebody else. A billing run passes over matters its maker only views. A timer left running on the matter is theirs to pause or throw away, and its time isn't logged.
- [x] **V5. Messages and chat.** `channels` and what hangs on them: they read a matter's or a client's channel, and don't post, react, pin, join or manage in it. What they've read, leaving, and calling off a message they scheduled stay theirs. A message scheduled before their share was narrowed isn't sent, and says why to them alone. **A chat of their own about the matter is theirs:** they ask in it and delete it, don't share it, and keep nothing from it on the matter. One they'd shared before can be taken back, not widened. Checks aren't filed on the matter. The "still to do" list is gone, so a new table has to be guarded or say whose it is.
- [x] **V6. Turning it on.** Sharing a matter or a client, answering a request, and every share there is say "Can work on it" or "Can view", and `public.set_share_level` changes one to the other with its last day kept. Each is told in a notice and kept in the matter's trail. It's refused where it would say what isn't so: for the firm's owner and admins, and for somebody the whole client is shared with to work on. **Ask to work on it**, at the top of a matter they view, asks its lead as a request for access does; approving widens the share they have. Narrowing one lets go of the documents they had open for editing, closes their requests to edit there, and lists their open tasks, to give to somebody who works on the matter, and the deadlines they're responsible for. Merging two clients keeps the wider of somebody's two shares. What the parts before left is done too: somebody's own old time and expenses, New agreement's matters, and a run of proposed steps. Somebody who only views still opens their agreement and signs it.

**Settled here, so nobody has to guess later**
- A viewer may ask Spector about the matter in a private chat. It reads as they do. It can't share the chat with the matter's team, save a fact or a document, or act on a card.
- Time: a viewer can't log time on the matter. Reading time is billed by somebody who works on it.
- Changing a share from working to viewing hands their open tasks to nobody. The page lists them to be given to someone else, as ending a cover does.

**Tests**
- Database: for every guarded table, a viewer's insert, update and delete are refused with 42501 and hint `view_only`, and the same writes pass for a member's share. A random firm with every mix of ways in checks "the widest counts" against what each person can do.
- Real Postgres in CI, and a race: a share narrowed while its holder saves.
- Browser: Dana shares the lease renewal with Sam to view. Sam opens every tab, finds nothing to press, asks to work on it, and Dana widens it.

### As built (Slice 5)

- **Three places to look.** "Search these records" on a matter's Records tab, "This record" in the page viewer (every page with the words, and Next match), and ⌘K, whose Records group ends in "See every match" (`/matters/records`, every matter you can open).
- **The walls come first.** `public.search_records` settles which matters the person can open and looks at nothing else, so what's behind a wall changes no result, count, order or wording. `public.find_in_record` answers about a record somebody can't open as it does about one that isn't there.
- **Typed as people type a search:** every word, "words together", one OR another, -without, and `negligen*` or `negligen!` for the start of a word. When nothing has them all, the last word is tried as the start of a longer one. Records are found by name too.
- **Every word a page says can be found:** the ones next to a mark (`neck/back`, `L4-L5`), with or without their accents, the common ones ("will not"), and the ones a line breaks in two.
- **An empty answer isn't proof.** A search says how many pages couldn't be read and how many records haven't been read yet.
- **What somebody looks for stays out of addresses and logs.** The words go to the server in a POST, and from page to page after the "#", which a browser never sends.
- **A word is found as somebody types it.** A number and the letters it's stuck to are words of their own, on a page and in what's typed (`500mg`, `5:30pm`, `Exhibit12`; a stamp like `ACME000123` stays whole). A page's words are kept a second time where a person would type them another way: without a footnote's number (`damages3`) or the end of a date's (`June 4th`), whole when a line breaks them in two, and without the periods of initials (`U.S.C.`). `private.readings` gives the index and the marks the same readings, so whatever is found is marked too.
- **On a crowded page the text decides.** Postgres keeps 255 places for a word, and none past the 16,383rd. `private.all_words` marks the words that have lost some. When a quote, a date, an amount or the start of a word needs one of those places, the page itself is read (`private.text_says`). Other pages are settled by the index, and so is a crowded one whose kept places already say it. An ordinary page isn't crowded, though its words are kept in up to four ways: the other three keep only what stands around a word they read differently.
- **The index keeps each matter's words apart:** every word in it stands after its matter's number (`private.own_words`), so a word behind a wall takes as long to look for as one nobody wrote. It takes 7 to 16 KB a page. An index on the matter and the words takes less than 1, but each look-up in it goes through the word's other pages, and with 1,000 matters that shows.
- **OR joins the two things beside it, and a minus counts for the whole search.** Common words count only by themselves or in quotes, and the help says so. A record's name is searched by the same rules.
- **A search is stopped after five seconds,** so that it can't keep one of a server's three connections. The person reads that it took too long and what to try, not that the connection failed.
- **⌘K says what the records' answer lacks:** that it's still coming, didn't come, or doesn't cover some pages. The find bar counts the pages nobody could read, whatever else it found.
- **Marks are drawn only on the reading they belong to.** `public.find_in_record` returns the page's `revision`. When a colleague has corrected the page since, it's refreshed first.
- **Records are PDFs, Word files (.docx), photos (JPEG, PNG) and scans (TIFF).** What a file is comes from how it begins, not from its name. Anything else is refused with what to do instead: an old .doc, a Word file with a password, a HEIC photo, a zip.
- **The original never changes,** and whoever can open the record can download it, under its name, by a link that lasts a minute.
- **A Word file is read into pages of text** (`server/records/word-pages.ts`), with no picture of the page. A page's text is what Word shows on it now: tracked insertions in and deletions out, the numbers before paragraphs ("Section 1.01"), tables as rows with a place for each empty cell and their heading rows on each page they go on to, ticked and empty boxes, then its footnotes, and each header and footer on the page that first shows it. Endnotes come after the text. Crossed-out words stand in a mark, "[Crossed out: $4,000]", and blacked-out ones leave "[Blacked out]". A chart, a picture or a shape without words (a ring round an answer) leaves a mark too, and the page says to open the original; a chart or a large picture also flags it.
- **What the file holds besides that is kept beside the page,** never in its text: deletions, comments, hidden words, words nobody can see for their color, a header no page shows, what was moved, and who added what and when (`evidence_pages.unshown`, "Changes, comments and hidden text" in the viewer). A search finds it and says where it is. Nothing answers or quotes from it.
- **A small file can't hold the server up.** A Word file of a few KB can unzip to 60 MB, so the reader goes over each part once, keeps what many places share (a style, a list's level, a section's settings), counts the rest with all that's put out, and refuses a file that goes past what 3,000 full pages need. A record whose reading breaks off says it couldn't be read, instead of "Reading pages" for good.
- **Word's own page breaks are used** when the file has them. A page's number can still differ from the one Word shows, and the viewer says so.
- **A photo or a scan is read as a scanned PDF page is,** by the verify service; a turned photo is stood upright, and a TIFF gives a page for each of its images. A picture too tall for one page, as a phone's of a whole conversation, is cut into several between two lines. A scan whose file is damaged is refused, not read without its last pages. Without a model its words stay unread, and the page is flagged.
- **A sheet with little on it isn't called blank or unread too soon:** a slip sheet ("Exhibit A") counts as read, and one with only a line in pencil is flagged for somebody to look at.
- **A record waits its turn.** When the reader is busy with others, it asks again for about half an hour before it says the record couldn't be read.
- **Migrations** `20261228000610_record_search.sql` (the two functions, how a page's words are kept, `evidence_pages.unshown`, `evidence_files.name_search`) and `20261228000710_record_kinds.sql` (the kinds a record can be, in the table and in storage).
- **Tests:** db `record-search` and `record-kinds`; `word-pages`, `record-files`, `find-words`, `evidence-storage`, `ingest-record`, `ingest-record-steps`, `record-search`, `find-in-record`, `matter-records` and the routes' own; `services/verify/tests/test_pages.py`; and the browser walks `local-record-search.spec.ts` and `local-record-kinds.spec.ts`.
- **Not in this slice:** meaning search, which waits for Phase 2's embeddings.
