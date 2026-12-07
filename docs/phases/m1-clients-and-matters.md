# M1: Clients and matters (HubSpot) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clients becomes Specter's CRM, modeled screen for screen on HubSpot's companies, contacts and deals: an index for each kind of record, a three-column record page and a pipeline board, with the law-firm parts HubSpot lacks (matters, conflicts, roles).

**Architecture:** New migrations extend the Phase 0 `clients` and `matters` tables and add people, matter parties, activities, tasks, property history, pipelines, views, segments and imports, each with RLS and a PGlite test. Pure logic (query parsing, filters, search folding, CSV mapping, duplicate keys, relative times) lives in `@specter/core/crm` with Vitest tests. Pages are server components that query security-invoker views through supabase-js; interactive parts (table keys, inline edit, board drag) are client components in `apps/web/src/components/crm/`, shared by Clients, People and Matters.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Supabase (Postgres 17, PostgREST), Vitest, PGlite, Playwright with axe.

**Spec:** the "Clients and matters (HubSpot)" blueprint in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) (Module blueprints tab). Read it before each slice.

## Global constraints

- Look: white and blue, black only for text, corners 2 to 6px, the product logos as one suite. Use the tokens in `apps/web/src/app/globals.css` and the components in `@/components/ui`.
- A module opens on its own working surface. A new firm sees the full index (tabs, filters, columns) with Create client and Import inside the empty table. Never a redirect to chat.
- Database changes are new files in `supabase/migrations/`. Every new table gets RLS and a test in `packages/db/test/`. Regenerate `packages/db/src/database.types.ts` with `pnpm db:types` after each migration.
- Synthetic data only: `.example` domains, phone numbers in the fictional 555-0100 to 555-0199 range.
- Every AI feature runs through the gateway in `@specter/brain`, appears in the AI work log with its cost, reads only what the asker may see, and saves nothing until a person accepts it. Nothing leaves the firm without a lawyer's approval.
- axe reports no violations, and every flow works by keyboard alone.
- Copy: sentence case, plain verbs, the same name for an action from button to toast ("Create client" → "Client created").
- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code. Pages keep instant navigation: a static frame, dynamic data inside `<Suspense>` with skeletons the shape of the content.
- Work stays on branch `specter-shell`, committed locally. Nothing is pushed.

## Review focus

1. **Search text with PostgREST syntax in it** (`Smith, Jones & Co.`, `O'Brien (NY)`, `100%`, a backslash): it must find the record and never break or widen the query. Pinned by `searchFilter` tests in Task 3.
2. **Hand-edited URLs** (`page=999`, `pageSize=1000`, `sort=secret`, `attorney=not-a-uuid`): fall back to defaults; a page past the end shows the last page. Pinned by `parseIndexQuery` tests in Task 3.
3. **Accents and case** (`jose` finds José Álvarez; `ÁLVAREZ` too): the database folds the stored text, the app folds the query the same way. Pinned in Tasks 1 and 3.
4. **The firm's time zone** (a call at 11:30 pm in New York is "Dec 4", not "Dec 5"; "no activity in 30 days" counts New York days): pinned by `relativeTime` tests in Task 3.
5. **Double submits** (double-clicking Create client): one client is created. Pinned by the e2e test in Task 6.

---

## Slices

M1 is extra-large, so it ships in seven slices. Each ends with working software, green tests and a local commit. This document details the slice being built; the rest are outlined and get their tasks when they start.

| Slice | What you can do at the end |
|---|---|
| **1. The clients index** | Open Clients in a 150-client firm and work the HubSpot-style index: view tabs, search, quick filters, sorting, pagination, keyboard, preview, and Create client with a conflict search |
| 2. The client record | Open a client's three-column record: properties edited in place with history, the timeline, notes, tasks, calls and meetings, connected records, delete and restore. People get the same index and record |
| 3. Matters and pipelines | Work matters as a table or a board per pipeline; drag a matter between stages, refused with the reason when it isn't ready to open; see stalled matters; admins edit stages |
| 4. Views and bulk work | Build AND/OR filters, save and share views as tabs, select across pages, run bulk actions with Undo, keep segments, and export |
| 5. Import and clean data | Import CSV or Excel with mapping and a dry run that catches duplicates, undo a run, merge duplicates side by side, add custom properties and arrange record layouts |
| 6. AI in Clients | The Specter brief, Log from notes, Smart fill, Draft a follow-up, Next step, Filters in words and Cleanup, each through the gateway |
| 7. Acceptance | The shortcut sheet, the return path, notifications for mentions, assignments and follows, the phone layout, and the full acceptance list below |

### Calls made where the blueprint is silent

- **No Due column or Billing card until Phase 6.** They need invoices, which Phase 6 builds. Until then the index and record leave them out rather than show placeholders.
- **People includes individual clients through a view.** An individual client has one record (the client), and the People index lists it beside contacts, adverse parties and counsel, so nobody keeps two copies of one person.
- **Email on the timeline is the mailbox owner's** until Phase 3 decides how filed email is shared with the matter team (the Phase 0 mailbox rule).
- **Teams arrive with Phase 1.** A view is private or shared with the firm until then.
- **Notes are plain text with @mentions.** Rich text and attachments come with the Docs editor (M4) and document storage (Phase 1).

---

## Slice 1: the clients index

### Task 1: The CRM core in the database

**Files:**
- Create: `supabase/migrations/20261206000300_crm_core.sql`
- Create: `packages/db/test/crm.test.ts`
- Modify: `packages/db/src/database.types.ts` (regenerated)

**Interfaces:**
- Produces, on `public.clients`: `status client_status` ('lead' | 'client' | 'former', default 'lead'), `responsible_id`, `originating_id` (firm members), `practice_area`, `domain`, `industry`, `address`, `source`, `ai_consent boolean`, `client_since date`, `last_activity_at timestamptz`, `properties jsonb`, `search_text` (generated: folded name, email, domain and phone digits), `deleted_at`, `deleted_by`.
- Produces tables `people`, `matter_parties` (role `party_role`: billing_contact, decision_maker, adverse_party, opposing_counsel, co_counsel, related_party, witness, expert, referral_source; a party is exactly one of a person, a client or an organization name), `activities` (kind `activity_kind`: note, call, meeting; one pinned note per client), `tasks`, `property_changes` (append-only).
- Produces `private.fold(text) returns text` (immutable: lower case, accents removed), `public.client_index` (security invoker: one row per live client with `responsible_name`, `open_matters`, `intake_matters`, `overdue_tasks`, `unanswered_emails` (the viewer's filed threads whose last message is inbound and over two days old), `matter_numbers`), and `public.conflict_search(q text)` returning `(kind text, record_id uuid, name text, matter_id uuid, matter_name text, matter_number text, role text, status text)`.

- [ ] **Step 1: Write the failing tests** in `packages/db/test/crm.test.ts`, on the Hale & Ortiz fixture from `firm.test.ts`:
  - `a member reads the firm's clients with their new properties, and another firm sees none`
  - `client_index counts open and intake matters and overdue tasks, and leaves out deleted clients`
  - `search_text folds case and accents: 'jose' matches José Álvarez`
  - `logging a call, filing an email thread and completing a task each move the client's last activity`
  - `changing a client's status records who changed it and both values; history can't be edited or deleted, the server included`
  - `people, activities and tasks belong to members only, and are created as the caller`
  - `a task's assignee must be a member of the firm`
  - `only one note per client is pinned`
  - `conflict_search finds clients, former clients, people with the matter and role they matched, and party organizations, and nothing from another firm`
- [ ] **Step 2: Run** `pnpm --filter @specter/db test -- crm` and see them fail (relations missing).
- [ ] **Step 3: Write the migration.** Last activity moves forward only (`greatest`), from activity inserts, task completion and filed mail threads. `property_changes` gets its rows from one `after update` trigger on clients, people and matters that diffs tracked columns and each key of `properties`; the source ('app', 'import', 'merge', 'ai', 'system') comes from `current_setting('specter.change_source', true)`, default 'app'.
- [ ] **Step 4: Run** the db tests and see them pass. Apply locally with `pnpm db:reset`, then `pnpm db:types`, and run `pnpm --filter @specter/db test` (the types test catches drift).
- [ ] **Step 5: Commit** `feat(db): CRM core: client properties, people, parties, activities, tasks, property history`.

### Task 2: A 150-client firm to work in

**Files:**
- Create: `packages/db/seed/generate.ts`, `packages/db/test/seed-generate.test.ts`
- Modify: `packages/db/seed/seed.ts`

**Interfaces:**
- Produces `generateFirm(seed: number): SyntheticFirm` with `clients` (145, added to the five hand-made ones), `people`, `matters`, `parties`, `activities`, `tasks`, every date relative to a fixed `now` passed in.
- Consumes Task 1's tables.

- [ ] **Step 1: Write the failing tests:** `generateFirm(20261206)` returns the same firm twice; 145 clients with unique names; every email on an `.example` domain; every phone in 555-0100 to 555-0199; at least one client per status, attorney and practice area; one client whose name is over 100 characters (for truncation); one with accents (José Álvarez).
- [ ] **Step 2: Run** `pnpm --filter @specter/db test -- seed-generate` and see them fail.
- [ ] **Step 3: Implement** with a seeded PRNG (mulberry32) over word lists. Extend `seed.ts`: set the new properties on the five hand-made clients (Acme: Rachel responsible, Marcus originating, Commercial, acme.example, client since 2021-03-15, AI consent yes), add Acme's people (Jordan Park, General counsel, billing contact; Sam Ito, Facilities), the parties in the mailbox story (Kara Whitman, opposing counsel on Smith v. Jones; Evan Brooks, opposing counsel on the lease; Robert Jones, adverse party), then the generated firm, then a second firm, Northgate Law PLLC, with one owner (Avery Chen) and no clients. A second run adds nothing.
- [ ] **Step 4: Run** the tests, then `pnpm db:reset && pnpm db:seed` twice; the second run prints that nothing was added.
- [ ] **Step 5: Commit** `feat(db): seed a 150-client firm and an empty second firm`.

### Task 3: The index query, search and times (pure)

**Files:**
- Create: `packages/core/src/crm/index-query.ts`, `packages/core/src/crm/search.ts`, `packages/core/src/crm/time.ts`, `packages/core/src/crm/index.ts`
- Create: `packages/core/src/crm/index-query.test.ts`, `search.test.ts`, `time.test.ts`
- Modify: `packages/core/src/index.ts` (export `./crm`)

**Interfaces:**
- `type ClientStatus = "lead" | "client" | "former"`; `type ClientView = "all" | "mine" | "leads" | "attention"` (Needs attention: overdue tasks or a client email unanswered for two days; Slice 3 adds stuck matters, Phase 6 overdue invoices); `type ClientSort = { key: "name" | "attorney" | "status" | "matters" | "last_activity" | "created"; dir: "asc" | "desc" }`.
- `interface ClientQuery { view: ClientView; q: string; attorney: string[]; status: ClientStatus[]; practice: string[]; activity: ActivityWindow | null; sort: ClientSort[]; page: number; pageSize: 25 | 50 | 100 }`, `type ActivityWindow = "7d" | "30d" | "over30d" | "over90d" | "never"`.
- `parseClientQuery(params: URLSearchParams): ClientQuery` and `clientQueryToParams(q: ClientQuery): URLSearchParams` (defaults omitted, so `/clients` is the plain URL).
- `fold(text: string): string` (same result as `private.fold`), `searchFilter(q: string): string | null` (a PostgREST `or=` body over `search_text` and `matter_numbers`, or null for an empty query).
- `relativeTime(at: Date, now: Date, timeZone: string): string` ("Just now", "5 minutes ago", "2 hours ago", "Yesterday", "Dec 4", "Mar 2024"), `exactTime(at: Date, timeZone: string): string` ("Dec 4, 2026, 11:30 PM").

- [ ] **Step 1: Write the failing tests:** round trips for every field; `page=abc` → 1, `pageSize=30` → 25, unknown sort keys and statuses dropped, at most two sort keys; `searchFilter("Smith, Jones & Co.")` and `searchFilter("O'Brien (NY)")` produce a single well-formed `or=(...)` whose values are quoted and escaped; `fold("José ÁLVAREZ")` is `"jose alvarez"`; a call at 2026-12-05T04:30Z is "Dec 4" in America/New_York.
- [ ] **Step 2: Run** `pnpm --filter @specter/core test -- crm` and see them fail.
- [ ] **Step 3: Implement.** `fold` uses NFD and strips combining marks, then lower-cases; the SQL `private.fold` maps the same Latin letters with `translate`, and Task 1's test checks the two agree on a fixed list.
- [ ] **Step 4: Run** the tests and see them pass.
- [ ] **Step 5: Commit** `feat(core): client index query, search folding and relative times`.

### Task 4: The clients index page

**Files:**
- Create: `apps/web/src/server/crm/clients.ts` (`listClients(query: ClientQuery): Promise<{ rows: ClientRow[]; total: number; page: number }>`, `clientFacets(): Promise<{ attorneys: Option[]; practices: string[] }>`)
- Create: `apps/web/src/components/crm/` — `record-index.tsx` (the frame), `view-tabs.tsx`, `quick-filters.tsx`, `index-table.tsx` (client: rows, sort headers, selection, keys), `pagination.tsx`, `cells.tsx` (relative time, copy on hover, status)
- Modify: `apps/web/src/app/(app)/clients/page.tsx`, add `loading` fallbacks in the page's `<Suspense>`
- Test: `apps/web/e2e/clients-index.spec.ts`, with a signed-in storage state from `apps/web/e2e/auth.setup.ts`

**Interfaces:**
- Consumes Task 3's `parseClientQuery`, `searchFilter`, `relativeTime`; Task 1's `client_index`.
- Produces `ClientRow { id; kind; name; email; phone; status; responsibleId; responsibleName; practiceArea; openMatters; intakeMatters; overdueTasks; lastActivityAt; createdAt }` and the shared frame `RecordIndex` that People and Matters reuse.

- [ ] **Step 1: Write the failing e2e tests** (as Rachel):
  - `the index lists the firm's 150 clients, 25 to a page`: header "Clients 150", tabs All clients, My clients, Leads, Needs attention; "1–25 of 150"; the page-size menu offers 25, 50, 100.
  - `search finds a client by name, email, phone or matter number, with accents folded`: "acme" → Acme Corp; "555-0142" → Acme Corp; "1030.003" → Smith Dental Group PLLC; "jose" → José Álvarez; "Smith, Jones & Co." → no error.
  - `quick filters and tabs narrow the list, and the URL keeps them`: Attorney: Rachel Lee + Last activity: more than 30 days ago; reload keeps both; My clients equals Attorney: me.
  - `sorting by a header, and shift-click adds a second sort`.
  - `the keyboard works the table`: j and k move, x selects, Space previews, Enter opens.
  - `Preview opens the client beside the list`.
  - `a firm with no clients still shows the whole index`: as Avery Chen, Create client and Import inside the empty table.
  - `no matches offers Clear filters`.
  - axe on each state.
- [ ] **Step 2: Run** `pnpm --filter @specter/web e2e -- clients-index` and see them fail.
- [ ] **Step 3: Implement.** The page reads `searchParams` inside a `<Suspense>` whose fallback is skeleton rows in the table's shape; the frame (title, tabs, filter bar) renders outside it. Filter and sort changes `router.replace` the URL. The name and header stay sticky; the name truncates with the full name on hover; times show relative with the exact time on hover; email and phone copy in one click with "Copied". The rail marks Clients for `/clients` and `/people`.
- [ ] **Step 4: Run** the e2e tests and `pnpm lint && pnpm typecheck`.
- [ ] **Step 5: Commit** `feat(web): the clients index, modeled on HubSpot`.

### Task 5: Open a client's record (pulled forward from Slice 2)

The user asked on 2026-12-06 that a click on a client open its profile, as in HubSpot, not a side panel. The read-only record moves here from Slice 2; editing, notes, tasks, calls and meetings stay in Slice 2.

**Files:**
- Create: `apps/web/src/server/crm/client-record.ts` (`getClientRecord(id: string): Promise<ClientRecord | null>`: null for a malformed, missing, deleted or another firm's id)
- Create: `apps/web/src/app/(app)/clients/[id]/page.tsx`, `apps/web/src/app/(app)/clients/[id]/not-found.tsx`
- Create: `apps/web/src/components/crm/client-record.tsx` (the three columns), `apps/web/src/components/crm/timeline.tsx`
- Modify: `apps/web/src/components/crm/index-table.tsx` (the name is a link to the record; Enter follows it), `apps/web/src/components/crm/clients-index.tsx` (remember the list's address for "Clients" at the top of the record)
- Modify: `packages/core/src/crm/time.ts` (`monthHeading`, `dueLabel`)
- Test: `apps/web/e2e/client-record.spec.ts`, `packages/core/src/crm/time.test.ts`

**Interfaces:**
- Produces `ClientRecord { client: ClientDetail; matters: MatterSummary[]; people: PersonSummary[]; upcoming: TaskItem[]; timeline: TimelineItem[] }`, where `ClientDetail` is `ClientRow` plus `domain`, `industry`, `source`, `address`, `clientSince`, `aiConsent` and `originatingName`, and `TimelineItem` is a note, call, meeting, email thread or completed task, each with when, who and what. The preview (Task 6) and the rest of Slice 2 reuse it.

The layout follows HubSpot's record: on the left, "Clients" back to the list as it was, the client's identity with email and phone to copy, quick actions that work today (Email, Call, New chat with the client attached; Note, Task, Log call and Meeting arrive with Slice 2), and About this client; in the middle, Overview (highlights, Upcoming, Recent activity), Activities (the timeline by month, filtered by type) and Matters tabs; on the right, Matters and People, each with a count. Below 1280px the right column moves under the left one.

- [ ] **Step 1: Write the failing tests.** Core: `monthHeading` ("December 2026" in the firm's zone, so 11:30 pm on Nov 30 in New York is November) and `dueLabel` ("Due today", "Due tomorrow", "Due Dec 9", "Overdue, due Dec 4"). E2e: from the index, clicking Acme Corp opens `/clients/<id>` with the heading Acme Corp and "Organization · Client"; About shows Rachel Lee as responsible attorney, Marcus Ortiz as originating attorney, Commercial, and client since Mar 15, 2021; Matters lists 1001.009 Office lease renewal and 1001.014 Vendor NDA; People lists Jordan Park, General counsel; Upcoming shows "Send Jordan the Northwind NDA draft" as overdue; Activities lists the three email threads and the pinned note under December 2026 and November 2026, newest first, and filters to notes only; "Clients" returns to `/clients?q=acme`; Enter on a focused row opens the record; a malformed id, an unknown id and another firm's client (Avery opening Acme) each show "This client doesn't exist, or you don't have access to it." with a way back; axe passes and the tabs work by keyboard.
- [ ] **Step 2: Run** them and see them fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them and see them pass, with the index suite.
- [ ] **Step 5: Commit** `feat(web): open a client's record, modeled on HubSpot`.

### Task 6: Preview a client without leaving the list

**Files:**
- Create: `apps/web/src/app/api/crm/clients/[id]/route.ts` (GET, the record's summary as JSON; 404 for missing, deleted or another firm's)
- Create: `apps/web/src/components/crm/client-preview.tsx`
- Modify: `apps/web/src/components/shell/preview-views.tsx` (`RecordView`: a UUID id loads `ClientPreview`; sample ids keep the sample record until Phase 2), `apps/web/src/components/crm/index-table.tsx` (HubSpot's Preview button beside the name, on hover and on the current row)

**Interfaces:**
- Consumes `getClientRecord` from Task 5.

- [ ] **Step 1: Extend the e2e test** `Preview opens the client beside the list`: Preview beside Acme Corp opens the panel with Acme Corp, Organization · Client, its two open matters and Jordan Park, and "Open record"; Space on a focused row previews it; Esc closes the panel and focus returns to the row.
- [ ] **Step 2: Run** it and see it fail.
- [ ] **Step 3: Implement.** The panel shows a skeleton while loading and "This record was removed, or you no longer have access to it." on 404.
- [ ] **Step 4: Run** it and see it pass.
- [ ] **Step 5: Commit** `feat(web): preview a client from the index`.

### Task 7: Create client, with a conflict search before saving

**Files:**
- Create: `apps/web/src/components/crm/create-client-dialog.tsx`, `apps/web/src/app/(app)/clients/actions.ts` (`createClient(input: CreateClientInput): Promise<{ id: string } | { error: string }>`, `searchConflicts(q: string): Promise<ConflictHit[]>`)
- Test: `apps/web/e2e/clients-create.spec.ts`

**Interfaces:**
- Consumes `public.conflict_search`. `CreateClientInput { kind; name; email?; phone?; status; responsibleId?; practiceArea? }`, validated with zod on the server.
- The audit event for the new client carries the conflict hits shown when it was saved.

- [ ] **Step 1: Write the failing e2e tests:** typing "Jones" lists Robert Jones, adverse party on Smith v. Jones (1030.003); typing "Greer" lists Helen Greer, client; saving "Bluefin Cafe" as a lead creates it once even when Create client is double-clicked, shows "Client created", and opens its preview; the dialog passes axe and works by keyboard alone.
- [ ] **Step 2: Run** them and see them fail.
- [ ] **Step 3: Implement.** The search runs 250 ms after typing stops, needs two characters, and shows "No matches in clients, former clients or parties" when clean. Create client stays enabled with hits: the lawyer decides, and the hits are kept as evidence.
- [ ] **Step 4: Run** them and see them pass, then the whole suite: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test && pnpm --filter @specter/web e2e`.
- [ ] **Step 5: Commit** `feat(web): create a client with a conflict search`.

---

## Slices 2 to 7 (outlined; each gets its tasks when it starts)

**2. The client record.** The read-only record (Task 5) gains the rest: the Note, Task, Log call and Meeting quick actions, Add on each connected-records card, and inline edit on the record and in index cells (Esc cancels), with optimistic save, "Couldn't save" with Retry, and "Marcus Ortiz changed Status a moment ago" when someone else saved first (compare `updated_at`). Property history per property. Notes with @mentions and one pin, tasks with due dates and My tasks, logged calls and meetings, a timeline filtered by type or person. Delete with Undo for 5 seconds and a Restore banner for 90 days. Follow. The People index and record on the same frame, through a `person_index` view that includes individual clients.

**3. Matters and pipelines.** Tables `pipelines` and `pipeline_stages` (intake: New lead, Consultation, Conflicts, Engagement, Open, Closed; a work pipeline per practice area), matter properties (jurisdiction, fee terms, originating attorney, conflicts status, engagement status, stage and the time it was entered). The database refuses to open a matter until conflicts are cleared and the engagement is signed; the board keeps the card in place and says why. Days in stage on stalled cards, a count per column, a keyboard way to move a card, the matters table, the matter record, roles on matter parties, and an admin stage editor with required properties per stage.

**4. Views and bulk work.** Tables `saved_views` (private or firm), per-person tab order, `segments` (fixed or filter-based) with members. AND/OR filter groups on any property, including linked records ("has an open litigation matter", "adverse party on any matter"), turned into PostgREST filters by a pure, tested builder. Save view or Reset when a saved view's filters change, All views, drag to reorder tabs, Edit columns (choose, order, resize) saved with the view. Selecting rows swaps the filter row for the bulk bar: Assign attorney, Edit, Add to segment, Export, Delete, each with Undo; Select all 150 after a page. Export to CSV or Excel, recorded in the audit log.

**5. Import and clean data.** `import_runs` with each row's outcome and what it changed, so a run can be undone. CSV and Excel upload, column mapping with saved guesses, a dry run listing what will be created, updated and skipped, duplicates matched on email, domain, phone and folded name. Import history with errors per row. Suggested duplicates and a side-by-side merge that moves every activity, task, matter, party and email to the kept record and records the merge in history. A data quality list. Custom properties (text, number, date, choice, person, money) in groups, and record layouts chosen by admins.

**6. AI in Clients.** New gateway features with structured outputs, versioned prompts, recordings for replay, and an eval set each: the Specter brief (three to five sentences, each linked to its source, rebuilt only when activity changes), Log from notes (a clean note, follow-up tasks and property changes as a preview the lawyer accepts part by part), Smart fill (from a pasted signature, letterhead or engagement letter, each field marked until confirmed), Draft a follow-up (a draft only), Next step (a suggestion that becomes a task in one click), Filters in words (the filters it built stay visible and editable) and Cleanup (proposals in the data quality list, never merged automatically).

**7. Acceptance.** The `?` shortcut sheet, the return path (Back restores filters, scroll and selection), notifications for mentions, assignments and follows, the phone layout (a searchable list with the tabs; the record stacks with the brief first), a side-by-side review against HubSpot's index, record and board, and the acceptance list below as Playwright tests.

## Acceptance list (demo)

- [ ] In a firm with 150 synthetic clients, Rachel's commercial clients with no activity in 30 days is built from filters, saved as a view and shared as a tab.
- [ ] Importing a 200-row CSV flags the 2 duplicates, creates the rest, and shows the run in import history.
- [ ] From the index, Acme Corp is previewed, a call is logged from rough notes and a task is created, without leaving the list.
- [ ] Dragging a matter to Open is refused, with the reason, until its engagement is signed and its conflicts search is marked clear.
- [ ] Someone from another firm sees nothing. (After Phase 1, a walled colleague sees nothing of the walled matter.)
- [ ] A side-by-side review against HubSpot's index, record and board finds nothing missing from the Small list.
- [ ] axe reports no violations, and every flow above works by keyboard alone.
