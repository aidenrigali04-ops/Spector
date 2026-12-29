# M1: Clients and matters (HubSpot) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clients becomes Spector's CRM, modeled screen for screen on HubSpot's companies, contacts and deals: an index for each kind of record, a three-column record page and a pipeline board, with the law-firm parts HubSpot lacks (matters, conflicts, roles).

**Architecture:** New migrations extend the Phase 0 `clients` and `matters` tables and add people, matter parties, activities, tasks, property history, pipelines, views, segments and imports, each with RLS and a PGlite test. Pure logic (query parsing, filters, search folding, CSV mapping, duplicate keys, relative times) lives in `@spector/core/crm` with Vitest tests. Pages are server components that query security-invoker views through supabase-js; interactive parts (table keys, inline edit, board drag) are client components in `apps/web/src/components/crm/`, shared by Clients, People and Matters.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Supabase (Postgres 17, PostgREST), Vitest, PGlite, Playwright with axe.

**Spec:** the "Clients and matters (HubSpot)" blueprint in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) (Module blueprints tab). Read it before each slice.

## Global constraints

- Look: white and blue, black only for text, corners 2 to 6px, the product logos as one suite. Use the tokens in `apps/web/src/app/globals.css` and the components in `@/components/ui`.
- A module opens on its own working surface. A new firm sees the full index (tabs, filters, columns) with Create client and Import inside the empty table. Never a redirect to chat.
- Database changes are new files in `supabase/migrations/`. Every new table gets RLS and a test in `packages/db/test/`. Regenerate `packages/db/src/database.types.ts` with `pnpm db:types` after each migration.
- Synthetic data only: `.example` domains, phone numbers in the fictional 555-0100 to 555-0199 range.
- Every AI feature runs through the gateway in `@spector/brain`, appears in the AI work log with its cost, reads only what the asker may see, and saves nothing until a person accepts it. Nothing leaves the firm without a lawyer's approval.
- axe reports no violations, and every flow works by keyboard alone.
- Copy: sentence case, plain verbs, the same name for an action from button to toast ("Create client" → "Client created").
- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code. Pages keep instant navigation: a static frame, dynamic data inside `<Suspense>` with skeletons the shape of the content.
- Work starts from `main` and goes back to `main` as a pull request (owner, 2026-12-07).

## Review focus

1. **Search text with PostgREST syntax in it** (`Smith, Jones & Co.`, `O'Brien (NY)`, `100%`, a backslash): it must find the record and never break or widen the query. Pinned by `searchFilter` tests in Task 3.
2. **Hand-edited URLs** (`page=999`, `pageSize=1000`, `sort=secret`, `attorney=not-a-uuid`): fall back to defaults; a page past the end shows the last page. Pinned by `parseIndexQuery` tests in Task 3.
3. **Accents and case** (`jose` finds José Álvarez; `ÁLVAREZ` too): the database folds the stored text, the app folds the query the same way. Pinned in Tasks 1 and 3.
4. **The firm's time zone** (a call at 11:30 pm in New York is "Dec 4", not "Dec 5"; "no activity in 30 days" counts New York days): pinned by `relativeTime` tests in Task 3.
5. **Double submits** (double-clicking Create client): one client is created. Pinned by the e2e test in Task 6.

---

## Slices

M1 is extra-large, so it ships in eight slices. Each ends with working software, green tests and a local commit. This document details the slices built so far; the rest are outlined and get their tasks when they start.

| Slice | What you can do at the end |
|---|---|
| **1. The clients index** | Open Clients in a 150-client firm and work the HubSpot-style index: view tabs, search, quick filters, sorting, pagination, keyboard, preview, and Create client with a conflict search |
| **2. The client record** | Open a client's three-column record: properties edited in place with history, the timeline, notes, tasks, calls and meetings, connected records, delete and restore. People get the same index and record |
| 3. Matters and pipelines | Work matters as a table or a board per pipeline; drag a matter between stages, refused with the reason when it isn't ready to open; see stalled matters; admins edit stages |
| 4. Views and bulk work | Build AND/OR filters, save and share views as tabs, select across pages, run bulk actions with Undo, keep segments, and export |
| 5. Import and clean data | Import CSV or Excel with mapping and a dry run that catches duplicates, undo a run, merge duplicates side by side, add custom properties and arrange record layouts |
| 6. AI in Clients | The Spector brief, Log from notes, Smart fill, Draft a follow-up, Next step, Filters in words and Cleanup, each through the gateway |
| 7. Acceptance | The shortcut sheet, the return path, notifications for mentions, assignments and follows, the phone layout, and the full acceptance list below |
| 8. Status and follow-through | A matter's status pane (last change, waiting on, needs attorney review, next action, last verified client contact), the firm's waiting list with partly satisfied items, promises to clients kept apart from tasks, and notes marked offer, medical or strategy that stay on their matter |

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
- [ ] **Step 2: Run** `pnpm --filter @spector/db test -- crm` and see them fail (relations missing).
- [ ] **Step 3: Write the migration.** Last activity moves forward only (`greatest`), from activity inserts, task completion and filed mail threads. `property_changes` gets its rows from one `after update` trigger on clients, people and matters that diffs tracked columns and each key of `properties`; the source ('app', 'import', 'merge', 'ai', 'system') comes from `current_setting('spector.change_source', true)`, default 'app'.
- [ ] **Step 4: Run** the db tests and see them pass. Apply locally with `pnpm db:reset`, then `pnpm db:types`, and run `pnpm --filter @spector/db test` (the types test catches drift).
- [ ] **Step 5: Commit** `feat(db): CRM core: client properties, people, parties, activities, tasks, property history`.

### Task 2: A 150-client firm to work in

**Files:**
- Create: `packages/db/seed/generate.ts`, `packages/db/test/seed-generate.test.ts`
- Modify: `packages/db/seed/seed.ts`

**Interfaces:**
- Produces `generateFirm(seed: number): SyntheticFirm` with `clients` (145, added to the five hand-made ones), `people`, `matters`, `parties`, `activities`, `tasks`, every date relative to a fixed `now` passed in.
- Consumes Task 1's tables.

- [ ] **Step 1: Write the failing tests:** `generateFirm(20261206)` returns the same firm twice; 145 clients with unique names; every email on an `.example` domain; every phone in 555-0100 to 555-0199; at least one client per status, attorney and practice area; one client whose name is over 100 characters (for truncation); one with accents (José Álvarez).
- [ ] **Step 2: Run** `pnpm --filter @spector/db test -- seed-generate` and see them fail.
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
- [ ] **Step 2: Run** `pnpm --filter @spector/core test -- crm` and see them fail.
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
- [ ] **Step 2: Run** `pnpm --filter @spector/web e2e -- clients-index` and see them fail.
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
- [ ] **Step 4: Run** them and see them pass, then the whole suite: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test && pnpm --filter @spector/web e2e`.
- [ ] **Step 5: Commit** `feat(web): create a client with a conflict search`.

---

## Slice 2: the client record

**At the end:** a client's three-column record works like HubSpot's. Properties are edited in place, in the record and in the index, each with its history. You can log notes (with @mentions and a pin), calls and meetings, create tasks and work through My tasks, page and filter the timeline, and add people and matters from the cards. You can follow a client, delete it with Undo, and restore it for 90 days. People get the same record and index.

### Calls made for this slice

- **Conflicts are per property, not per record.** A save carries the value the person saw, and the database saves it only if the property still holds that value. If Marcus changes Practice area, Rachel can still save Status. If Marcus changes Status first, Rachel sees "Marcus Ortiz changed Status a moment ago" and his value. Nothing is overwritten silently. The outline said to compare `updated_at`, which would refuse saves that conflicted with nothing.
- **A client who had matters can't be deleted.** The firm keeps every client it has represented so conflict checks can find them. Delete is for mistakes and for leads that went nowhere. The refusal explains why and offers Mark as former. The same holds for a person who is a party on a matter.
- **Delete has no confirmation dialog.** Undo for 5 seconds (also Z) and Restore for 90 days cover a mistake. After 90 days a record can't be restored. Purging the rows is a scheduled job that arrives with hosting.
- **Pins are per record.** A note about a matter also shows on its client's timeline, but pinning it on the client doesn't pin it on the matter. Each record has one pin, as in HubSpot. This replaces `activities.pinned` (Slice 1's minor 7).
- **Notifications wait for Slice 7.** Mentions, task assignments, reminders and follows are stored now and delivered when notifications arrive. Until then nothing claims a notification was sent.
- **"Filter by person" means the colleague who logged the item,** like HubSpot's Users filter. The menu lists the firm's members.
- **A matter added from a card starts in intake,** with a name, a number and a lead. Pipelines, stages and parties arrive in Slice 3.
- **People live under Clients.** Every Clients page has the same switcher at its top: Clients · People · My tasks. The addresses are `/clients/people`, `/clients/people/<id>` and `/clients/tasks`. An individual client appears in People but opens its client record, so there is one record per person.
- **Logging opens a sheet, as Create client does.** Each action keeps its verb from button to toast:
  - Create note → "Note created"
  - Log call → "Call logged"
  - Log meeting → "Meeting logged"
  - Create task → "Task created"
- **Call opens Log call.** The sheet starts with the client's number as a phone link, so the lawyer dials and then logs the call in the same place. Email stays a mail link until Messages (M3) can write one.
- **A saved cell keeps its row in place.** A row that no longer matches the filters stays until the list next loads, as in HubSpot, so nothing jumps under the pointer.

### Review focus (Slice 2)

1. **Two people edit the same property.** The second save is refused and shows who changed the property, when, and to what. Use mine then saves over it on purpose. Pinned in Task 10, in the database and end to end.
2. **A save fails** (network or server). The old value comes back with "Couldn't save." and Retry, and the typed value isn't lost. Pinned in Task 10.
3. **The timeline is paged over equal times and private mail.** No item appears twice or is skipped, and another member's mail never appears. Pinned in Task 9.
4. **An @ that isn't a mention:** an email address, a lone `@`, or a mention edited out of the text. The mentions stored are exactly the members still named in the note. Pinned in Task 11.
5. **Due dates use the firm's time zone.** "Tomorrow, 9:00 AM" is New York's tomorrow even in a browser set to Los Angeles. Pinned in Task 12.

---

### Task 8: Records keep their history straight (database)

**Files:**
- Create: `supabase/migrations/20261207000300_record_integrity.sql`
- Create: `packages/db/test/record.test.ts`
- Modify: `packages/db/src/database.types.ts` (regenerated), `packages/db/seed/seed.ts` (Acme's pin becomes a `record_pins` row), `apps/web/src/server/crm/client-record.ts` (reads the pin from `record_pins`)

**Interfaces:**
- Produces `public.record_pins`:
  - Columns: `workspace_id`, `object text` ('client' | 'person' | 'matter'), `record_id uuid`, `activity_id` (references activities, on delete cascade), `pinned_by default auth.uid()`, `pinned_at`; primary key `(object, record_id)`.
  - RLS: member_all plus insert as self.
  - A trigger refuses a pin unless the activity is a live note of the same firm about that record (its `client_id`, `person_id` or `matter_id`).
  - Existing pins move to client pins, then `activities.pinned` and its index are dropped.
- Produces update guards on clients, people, activities, tasks and matter_parties. Members can't rewrite `workspace_id`, `created_by`, `completed_by` (except as completing sets it) or `deleted_by`. The database stamps `deleted_by` itself: `auth.uid()` when `deleted_at` is set, null when it's cleared. A guarded rewrite raises `42501` "Who created, completed or deleted a record, and its firm, can't be changed."
- Produces delete rules on clients and people, each raising `P0001`:
  - `has_matters`: setting `deleted_at` on a client with any matter.
  - `is_party`: setting it on a person who is a party on a matter.
  - `restore_expired`: clearing it more than 90 days after it was set.
  - Each delete and restore writes an audit event: `client.deleted`, `client.restored`, `person.deleted` or `person.restored`.
- Produces `private.recompute_client_activity(uuid)` and `private.recompute_person_activity(uuid)`. They run when an activity is deleted, restored or moved; a task is uncompleted, deleted or moved; or a thread is unfiled or refiled. Last activity becomes the latest live activity, completed task or filed thread, or null when there is none.
- Fixes `private.link_to_client`: it looks the matter or person up in the row's own firm, and another firm's raises `23503`.

- [ ] **Step 1: Write the failing tests** in `packages/db/test/record.test.ts`. Fixture: Hale & Ortiz (Rachel owner, Marcus admin, Priya attorney); Acme Corp with matter 1001.009 and contact Jordan Park; Bluefin Cafe, a lead with nothing; and an outsider's firm with a matter and a person.
  - `each record pins one note of its own: a note on Acme's matter pinned on Acme leaves the matter's pin free`
  - `only a live note about the record can be pinned there, and pinning another replaces the pin`
  - `who created, completed or deleted a record, and its firm, can't be rewritten by a member`
  - `deleting stamps who deleted it, restoring clears it, and the audit log keeps both`
  - `a client with matters, or a person who is a party, can't be deleted`
  - `a record deleted more than 90 days ago can't be restored`
  - `deleting the latest call moves the client's and person's last activity back, and deleting the only one empties it`
  - `uncompleting a task and unfiling a thread move last activity back too`
  - `an activity can't be linked to another firm's matter or person`
- [ ] **Step 2: Run** `pnpm --filter @spector/db test -- record`. Expected: FAIL (no `record_pins`).
- [ ] **Step 3: Implement** the migration, regenerate the types, move the seed's pin, and read the pin in `getClientRecord`.
- [ ] **Step 4: Run** `pnpm --filter @spector/db test` and the record e2e (`client-record.spec.ts`) after reseeding. Expected: PASS, with Acme's note still pinned.
- [ ] **Step 5: Commit** `feat(db): pins per record, kept attribution, delete rules, and last activity that moves back`.

### Task 9: One timeline, paged, filtered by type or colleague

**Files:**
- Create: `supabase/migrations/20261207000400_timeline.sql`, `apps/web/src/server/crm/timeline.ts`, `apps/web/src/server/crm/members.ts`, `apps/web/src/app/api/crm/timeline/route.ts`
- Modify: `apps/web/src/server/crm/client-record.ts` (first page from `timeline()`), `apps/web/src/components/crm/timeline.tsx`, `apps/web/src/components/crm/client-record.tsx` (Activities tab)
- Test: `packages/db/test/record.test.ts`, `apps/web/e2e/client-record.spec.ts`

**Interfaces:**
- Produces `public.timeline(target_object text, target_id uuid, kinds text[] default null, by_member uuid default null, before_at timestamptz default null, before_key text default null, size int default 50)`:
  - Returns `table (key text, kind text, id uuid, at timestamptz, by_id uuid, title text, body text, matter_id uuid, person_id uuid, data jsonb)`, newest first by `(at, key)`. `key` is `kind || ':' || id`.
  - Security invoker. Sources: live activities, completed live tasks, and threads filed to the client (the caller's own mailbox, by RLS).
  - `data` by kind: a call has `direction`, `outcome` and `duration_minutes`; a meeting has `duration_minutes`; a note has `mentions`; an email has `messages`, `last_from`, `last_inbound` and `last_body`.
  - `target_object` is 'client' (matches `client_id`) or 'person' (matches `person_id`).
- Produces in `timeline.ts`:
  - `type RecordRef = { object: "client" | "person"; id: string }`
  - `getTimeline(target: RecordRef, filter: { kind?: TimelineKind; by?: string }, before?: string): Promise<{ items: TimelineItem[]; next: string | null }>`. A page is 50 items. `before` and `next` are opaque cursors (base64url of `{at, key}`, validated); `next` is null at the end.
- Produces in `members.ts`: `firmMembers(): Promise<Member[]>`, cached, with `Member = { id: string; name: string; email: string | null; role: string }`. You come first, then everyone else by name.
- Produces `GET /api/crm/timeline?object=&id=&kind=&by=&before=`, returning `{ items, next }`. A record the caller can't see gets 404. Responses are `private, no-store`.
- `ClientRecord` gains `timelineNext: string | null` and `pinned: TimelineItem | null`; `timeline` stays the first page.

- [ ] **Step 1: Write the failing db tests:**
  - `the timeline lists a client's notes, calls, meetings, completed tasks and the caller's filed threads, newest first`
  - `pages never repeat or skip an item, even when items share a time`
  - `it filters by kind and by the colleague who logged the item`
  - `another member's filed threads never appear, and another firm's record gives nothing`
- [ ] **Step 2: Run** them. Expected: FAIL (no `timeline`).
- [ ] **Step 3: Implement** the migration and regenerate the types.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Write the failing e2e test** `the Activities tab filters by colleague, and Show older activity pages back to the first item`. A test client gets 60 notes (40 by Rachel, 20 by Marcus) through a support helper.
  - The first view shows 50 notes, then "Show older activity". Pressing it shows all 60, then "No older activity".
  - Choosing Colleague → "Marcus Ortiz" shows exactly 20.
- [ ] **Step 6: Implement.**
  - Activities gets the type control plus a Colleague menu ("Anyone", then each member).
  - Changing a filter loads page one through the route. While it loads, the list stays, dimmed, with `aria-busy`.
  - "Show older activity" shows "Loading…" while it works. On failure: "Couldn't load older activity." with Try again.
  - Overview keeps the three latest items.
- [ ] **Step 7: Run** `pnpm --filter @spector/web e2e client-record`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(clients): page the timeline and filter it by colleague`.

### Task 10: Edit in place, with history

**Files:**
- Create: `supabase/migrations/20261207000500_update_property.sql`, `packages/core/src/crm/changed.ts` (+ test), `apps/web/src/app/(app)/clients/property-actions.ts`, `apps/web/src/app/api/crm/history/route.ts`, `apps/web/src/components/crm/properties.tsx`, `apps/web/src/components/crm/inline-edit.tsx`, `apps/web/e2e/client-edit.spec.ts`
- Modify: `client-record.tsx` (About and the name edit in place), `clients-index.tsx` and `cells.tsx` (Status, Attorney, Practice area, Email and Phone cells edit in place), `apps/web/e2e/support.ts` (`asMember`, `createTestClient`, `deleteTestClients`)

**Interfaces:**
- Produces `public.update_property(target_object text, target_id uuid, property text, expected jsonb, value jsonb) returns jsonb`, security invoker.
  - Editable on a client: name, email, phone, status, responsible_id, originating_id, practice_area, domain, industry, address, source, ai_consent, client_since.
  - Editable on a person: first_name, last_name, email, phone, title, company, client_roles.
  - Returns:
    - `{"saved": true, "value": …}`.
    - `{"saved": false, "reason": "changed", "value": <current>, "by": <name or null>, "at": <time or null>}` when the property no longer holds `expected`.
    - `{"saved": false, "reason": "missing"}` when the caller can't see the record, or it's deleted.
  - Any other property raises `22023`.
  - Renaming a client writes `client.renamed` to the audit log with `{from, to, conflict_check: {query, hits}}`: the conflict search on the new name, with the client itself left out. The hits also come back as `"conflicts"`.
- Produces `changedAgo(at: Date, now: Date, timeZone: string): string` in `@spector/core`. It says "a moment ago" (under a minute), "3 minutes ago", "2 hours ago" (under a day), "yesterday", "on Dec 4", or "on Dec 4, 2025" (another year).
- Produces `saveProperty(input: { object: "client" | "person"; id: string; property: string; expected: Json; value: Json }): Promise<SaveResult>`.
  - `SaveResult` is one of:
    - `{ ok: true; value: Json; conflicts?: ConflictHit[] }`
    - `{ ok: false; reason: "changed"; value: Json; by: string | null; at: string | null }`
    - `{ ok: false; reason: "missing" | "invalid" | "failed"; message: string }`
  - Each property is validated with zod: email shape, text lengths, member ids, `yyyy-mm-dd` dates.
- Produces `GET /api/crm/history?object=&id=&property=`, returning `{ changes: { from: Json; to: Json; by: string | null; at: string; source: "app" | "import" | "merge" | "ai" | "system" }[] }`, newest first, at most 50.
- Produces in `properties.tsx`:
  - `PROPERTIES: Record<"client" | "person", PropertyDef[]>`, with `PropertyDef = { key; label; input: "text" | "email" | "phone" | "textarea" | "choice" | "member" | "date" | "consent" | "roles"; options? }`.
  - `<EditableProperty>` and `<EditableCell>`, built on `useInlineSave({ object, id, property, value })`. The hook returns:
    - `shown` and `state` (`"idle" | "editing" | "saving" | "saved" | "failed" | "changed"`)
    - `start`, `cancel`, `save(next)`, `retry`, `useMine`, `keepTheirs`
    - `changed: { by; at; value } | null`
- Behavior and exact copy:
  - **Hover and edit.** Hovering a property shows a pencil. Clicking it, or Enter on it, edits in place.
  - **Saving text.** Enter saves (Cmd/Ctrl+Enter in Address), and so does leaving the field. Esc cancels and puts the keyboard back on the property.
  - **Saving a choice.** A choice saves when picked.
  - **While saving,** the new value shows with a small spinner, then a check for a moment.
  - **Failed:** the old value returns, with "Couldn't save." and Retry, which sends the same change again.
  - **Someone else saved first:** their value shows, with "Marcus Ortiz changed Status a moment ago." and "Your change, Former, wasn't saved." Use mine saves over theirs; Keep theirs dismisses the note.
  - **History:** a clock button beside each property, on hover and focus, opens "Status history". It lists each change newest first as "Client → Former" with who and when (the exact time on hover). Changes from outside the app are labeled Import, Merge, AI or System. With no changes: "No changes since this client was added."
  - **A rename that matches the conflict search:** under the name, "The new name matches 2 records in the conflict check", listing them as Create client does.

- [ ] **Step 1: Write the failing tests.**
  - db:
    - `update_property saves when the property still holds what the person saw`
    - `it refuses when someone else changed the property first, saying who, when and to what`
    - `a change to another property doesn't block the save`
    - `nothing is saved to a deleted client or another firm's`
    - `renaming a client keeps the conflict search on the new name as evidence`
    - `only listed properties can be edited`
  - core: `changedAgo` cases for each phrase above, in New York time.
  - e2e:
    - `a property edited in the record saves, and its history shows who changed it and the earlier value`
    - `Esc cancels an edit and leaves the value as it was`
    - `a cell in the index edits in place and the row stays where it is`
    - `when Marcus Ortiz saved first, Rachel sees his change and nothing is overwritten`. Marcus's save goes through `asMember` with `update_property`.
    - `a save that fails returns the old value with Couldn't save and Retry`. The server action's POST is answered 500.
    - `editing works by keyboard alone, and the record passes axe while editing`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the migration (then regenerate the types), `changedAgo`, the action, the route and the components.
- [ ] **Step 4: Run** the db, core and web e2e tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clients): edit properties in place, with history and conflicts`.

### Task 11: Notes, calls and meetings

**Files:**
- Create: `packages/core/src/crm/mentions.ts` (+ test), `supabase/migrations/20261207000600_activity_rules.sql`, `apps/web/src/app/(app)/clients/activity-actions.ts`, `apps/web/src/components/crm/log-sheets.tsx`, `apps/web/src/components/crm/mention-field.tsx`, `apps/web/e2e/client-activity.spec.ts`
- Modify: `apps/web/src/components/shell/{shell,toasts,shell-context}.tsx` (toasts with Undo), `client-record.tsx` (quick actions), `client-preview.tsx` (Note, Log call and Task in the preview), `timeline.tsx` (a card's menu)

**Interfaces:**
- Produces `mentionsIn(text: string, members: { id: string; name: string }[]): string[]`. It returns the ids of members named as `@Full Name` at the start of a word, matching the longest name first and listing each member once. An `@` inside an email address isn't a mention.
- Produces a database rule: every id in `activities.mentions` must be a member of the activity's firm (`23503`).
- Produces these server actions:
  - `logActivity(input: ActivityInput): Promise<{ ok: true; id: string } | { ok: false; message: string }>`. `ActivityInput = { kind: "note" | "call" | "meeting"; target: RecordRef; matterId?: string | null; personId?: string | null; occurredAt?: string; title?: string | null; body: string; direction?: "inbound" | "outbound"; outcome?: CallOutcome | null; durationMinutes?: number | null }`. Mentions are worked out on the server from the body and `firmMembers()`.
  - `editActivity(id, input)`, `deleteActivity(id)`, `restoreActivity(id)`
  - `pinNote(target: RecordRef, activityId)`, `unpinNote(target)`
- Changes `notify` to `notify(text: string, options?: { tone?: Toast["tone"]; undo?: { run: () => Promise<boolean>; done: string } })`. With `undo`:
  - The toast shows Undo, with Z as its shortcut, for 5 seconds. Hovering or focusing the toast holds it.
  - Z undoes it unless the keyboard is in a text field.
  - Once undone, the toast becomes `done` (for example "Note restored").
- Sheets and copy:
  - **Create note:** a note field ("Write a note. Type @ to mention a colleague.") and an About choice: the client, or one of its matters by number and name. Submit with Create note or Cmd/Ctrl+Enter.
  - **Log call:** starts with "Call (212) 555-0142" as a phone link. Fields: Person (the client's people, or "Not recorded"), Direction (Outbound, Inbound), Outcome (Connected, Left voicemail, No answer, Busy, Wrong number), When (now, in the firm's time zone), Duration in minutes, Notes (with mentions) and About.
  - **Log meeting:** Title, When, Duration, With (a person), Notes and About.
  - **Mentions in the note field:** typing `@` lists the firm's members. Arrow keys move through the list, Enter or Tab picks one, and Esc closes the list but not the sheet. A mention shows in the timeline as `@Marcus Ortiz` in blue.
  - **A timeline card's menu** (⋯, on hover and focus) offers Pin to top or Unpin (notes only), Edit and Delete. Delete shows "Note deleted" with Undo. Edit opens the same sheet as "Edit note", which saves with "Save note" → "Note saved".
  - **Quick actions:** the identity row becomes Note, Email, Call, Task, Meeting, New chat. The preview adds Note, Log call and Task beside Open record.

- [ ] **Step 1: Write the failing tests.**
  - core:
    - `finds @Full Name at the start of a word`
    - `an email address or a lone @ isn't a mention`
    - `the longest name wins`
    - `each member once`
    - `a name edited out isn't kept`
  - db: `mentions must be members of the firm`
  - e2e:
    - `a note with an @mention is created from the record and leads the timeline`
    - `a call is logged from the preview without leaving the list`
    - `pinning a note puts it on top, and pinning another replaces it`
    - `deleting a note shows Undo for 5 seconds, and Undo brings it back`
    - `Esc closes a sheet without saving, and the sheets pass axe`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clients): notes with mentions and a pin, calls and meetings`.

### Task 12: Tasks and My tasks

**Files:**
- Create: `packages/core/src/crm/due.ts` (+ test), `apps/web/src/app/(app)/clients/task-actions.ts`, `apps/web/src/components/crm/task-sheet.tsx`, `apps/web/src/server/crm/tasks.ts`, `apps/web/src/app/(app)/clients/tasks/page.tsx`, `apps/web/src/components/crm/my-tasks.tsx`, `apps/web/src/components/crm/crm-nav.tsx`, `apps/web/e2e/tasks.spec.ts`
- Modify: `client-record.tsx`, `record-parts.tsx` (`UpcomingTask` gets a checkbox), `client-preview.tsx`, `apps/web/src/app/(app)/clients/page.tsx` (`CrmNav`)

**Interfaces:**
- Produces in `@spector/core`:
  - `dueChoices(now: Date, timeZone: string): DueChoice[]`. The choices are Today (5:00 PM), Tomorrow (9:00 AM), In 3 business days (9:00 AM, the default, as in HubSpot), Next week (Monday 9:00 AM), Custom and No due date. Each has `{ key, label, at: string | null }`.
  - `zonedTime(date: string, time: string, timeZone: string): string`. The date and time fields are the firm's, not the browser's.
  - `reminderAt(dueAt: string, reminder: "none" | "at_due" | "hour_before" | "day_before"): string | null`
  - `dueGroup(dueAt: string | null, now: Date, timeZone: string): "overdue" | "today" | "tomorrow" | "this_week" | "later" | "none"`
- Produces these server actions:
  - `createTask(input: TaskInput)` and `editTask(id, input)`, with `TaskInput = { title; dueAt: string | null; reminder; assigneeId; target: RecordRef; matterId?: string | null; notes?: string }`
  - `setTaskDone(id, done: boolean)`
  - `deleteTask(id)` and `restoreTask(id)`
- Produces `listMyTasks(state: "open" | "done"): Promise<MyTask[]>`, with `MyTask = { id; title; notes; dueAt; remindAt; completedAt; client: { id; name } | null; matter: { id; number; name } | null }`.
- Produces `<CrmNav current="clients" | "people" | "tasks" />`.
- Copy and behavior:
  - **Create task sheet:**
    - Fields: Title (required), Due (a menu of choices, with date and time fields under Custom), Reminder (None, At the due time, 1 hour before, 1 day before), Assigned to (members, you first), About (the client or a matter) and Notes.
    - "Create task" → "Task created".
  - **Upcoming rows:** each has a checkbox labeled "Complete <title>". Checking it strikes the task through and logs it on the timeline. Unchecking it reopens the task.
  - **My tasks:**
    - The page shows the switcher, then "My tasks" with a count, and tabs Open and Completed.
    - Open tasks are grouped Overdue, Today, Tomorrow, This week, Later and No due date.
    - Each row has a checkbox, the title, the client (a link) and matter number, and when it's due, with the exact time on hover.
    - Start works through them one at a time: "Task 2 of 7", the task, and the client's preview. The buttons are Complete and next, Skip, and Tomorrow, which moves it to tomorrow at 9:00 AM.
    - The end says "All caught up." with Back to My tasks.
    - With nothing open: "No open tasks. Tasks assigned to you on any client show here."

- [ ] **Step 1: Write the failing tests.**
  - core:
    - `due choices fall at 9:00 AM in the firm's zone`
    - `In 3 business days skips the weekend`
    - `a custom date and time are the firm's, whatever the browser's zone`
    - `reminders count back from the due time`
    - `dueGroup puts a task due last night in Overdue and one due at 11:30 pm tonight in Today`
  - e2e:
    - `a task created from the record shows in Upcoming and in My tasks`
    - `completing a task from Upcoming checks it off and logs it on the timeline`
    - `My tasks works through tasks one at a time`
    - `a task assigned to Marcus Ortiz isn't in Rachel's My tasks`
    - `the sheet's dates are New York's in a browser set to Los Angeles`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clients): tasks with due dates and reminders, and My tasks`.

### Task 13: Add people and matters from the cards

**Files:**
- Create: `packages/core/src/crm/matter-number.ts` (+ test), `apps/web/src/app/(app)/clients/connect-actions.ts`, `apps/web/src/components/crm/add-person.tsx`, `apps/web/src/components/crm/create-matter-sheet.tsx`, `apps/web/e2e/client-connected.spec.ts`
- Modify: `client-record.tsx` (each card gets + Add, and a contact row gets a menu)

**Interfaces:**
- Produces `nextMatterNumber(numbers: string[]): string | null`. `["1001.009", "1001.014"]` gives `"1001.015"`, keeping the zero padding. It gives null when there are no numbers or no pattern to follow.
- Produces these server actions:
  - `addPerson({ clientId, firstName, lastName?, email?, phone?, title?, roles: ContactRole[] })`
  - `linkPerson({ clientId, personId, roles })`. It refuses a person who is already another client's contact: "Jordan Park is already a contact at Acme Corp."
  - `setContactRoles({ personId, roles })`
  - `unlinkPerson(personId)`. This clears `client_id`; the person stays in People.
  - `createMatter({ clientId, name, number, practiceArea, leadId })`. The matter starts in intake, opened today in the firm's time zone.
- Copy:
  - **People card, + Add:** opens "Add person". Search ("Find someone in People") lists people with no client, each with Add. Below it, "Create person" has First name, Last name, Email, Phone, Title and the contact roles. Either way the toast is "Person added".
  - **A contact row's menu:** checkboxes for Primary contact, Billing contact and Decision maker, then "Remove from Acme Corp". Remove shows "Removed from Acme Corp" with Undo.
  - **Matters card, + Add:** opens "Create matter" with Name, Number (the next one suggested), Practice area (the client's) and Lead (the responsible attorney). "Create matter" → "Matter created".

- [ ] **Step 1: Write the failing tests.**
  - core: `nextMatterNumber` cases (padding, mixed patterns, none).
  - e2e:
    - `Add on the People card creates a contact with roles`
    - `someone in People with no client can be added`
    - `a contact's roles change from the card, and Remove takes them off with Undo`
    - `Create matter suggests the next number and adds the matter in intake`
    - `the card dialogs work by keyboard and pass axe`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clients): add people and matters from a client's cards`.

### Task 14: Follow, delete with Undo, and restore

**Files:**
- Create: `supabase/migrations/20261207000700_follows_and_deleted.sql`, `apps/web/src/app/(app)/clients/record-actions.ts`, `apps/web/src/components/crm/record-actions.tsx`, `apps/web/src/app/(app)/clients/deleted/page.tsx`, `apps/web/src/components/crm/recently-deleted.tsx`, `apps/web/e2e/client-delete.spec.ts`
- Modify: `apps/web/src/server/crm/client-record.ts` (a deleted client is readable for 90 days), `client-record.tsx`, `apps/web/src/app/(app)/clients/[id]/page.tsx`, `clients-index.tsx` (a "Recently deleted" link in the header's menu)
- Test: `packages/db/test/record.test.ts`

**Interfaces:**
- Produces `public.follows (workspace_id, user_id default auth.uid(), object text, record_id uuid, created_at, primary key (user_id, object, record_id))`. RLS lets a member read, add and remove only their own follows.
- Produces `public.deleted_records`, a security-invoker view of the clients and people the firm deleted in the last 90 days. Columns: `object, id, workspace_id, name, deleted_at, deleted_by_name, purge_after`.
- `getClientRecord` returns a client deleted in the last 90 days, read-only, with `client.deleted: { at; byName; restoreBy } | null`. `ClientRecord` gains `following: boolean`.
- Produces these server actions:
  - `setFollowing(target: RecordRef, on: boolean)`
  - `deleteRecord(target): Promise<{ ok: true; name: string } | { ok: false; reason: "has_matters" | "is_party" | "failed"; count?: number }>`
  - `restoreRecord(target): Promise<{ ok: true } | { ok: false; reason: "restore_expired" | "failed" }>`
- Copy and behavior:
  - **The Actions menu** sits at the top of the left column. It offers Follow (a check when on; toasts "Following Acme Corp" and "Stopped following Acme Corp"), Copy link and Delete.
  - **Delete** goes back to the list as it was left. It shows "Bluefin Cafe deleted" with Undo; Undo shows "Bluefin Cafe restored" and the row returns.
  - **Refused:** a dialog, "Acme Corp can't be deleted", with the text "It has 2 matters. Spector keeps every client the firm has represented so conflict checks can find them. Mark it as a former client instead." Buttons: Cancel and Mark as former.
  - **A deleted client's address** shows a banner on the record: "Rachel Lee deleted this client on Dec 7. Restore it by Mar 7, 2027. After that it's removed for good." It has a Restore button, and the rest of the record is read-only.
  - **Recently deleted** (`/clients/deleted`) has the columns Name, Type, Deleted by, Deleted and Removed for good on, plus Restore on each row. With nothing in it: "Nothing deleted in the last 90 days."

- [ ] **Step 1: Write the failing tests.**
  - db:
    - `a member follows and unfollows a client, and sees only their own follows`
    - `deleted_records lists the firm's clients and people deleted in the last 90 days`
  - e2e:
    - `Follow in Actions marks the client followed, and pressing it again stops`
    - `deleting a client returns to the list with Undo, and Undo brings it back`
    - `Z undoes while the toast shows`
    - `a deleted client's address shows the banner, and Restore brings the record back`
    - `a client with matters can't be deleted, and Mark as former is offered`
    - `Recently deleted lists the client with Restore`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clients): follow, delete with Undo, and restore for 90 days`.

### Task 15: The person record

**Files:**
- Create: `apps/web/src/server/crm/person-record.ts`, `apps/web/src/app/(app)/clients/people/[id]/page.tsx`, `apps/web/src/components/crm/person-record.tsx`, `apps/web/src/components/crm/record-frame.tsx` (the parts both records share), `apps/web/e2e/person-record.spec.ts`
- Modify: `client-record.tsx` (People card rows open the person; shared parts move to `record-frame.tsx`)

**Interfaces:**
- Produces `getPersonRecord(id: string): Promise<PersonRecord | null>`. `PersonRecord` is `{ person: PersonDetail; client: { id; name; status } | null; matters: { id; number; name; status; role: PartyRole }[]; upcoming: TaskItem[]; timeline; timelineNext; pinned; following; deleted }`.
- An individual client has no person record; `/clients/people/<id>` for one redirects to `/clients/<id>`.
- Layout:
  - **Left:** the name, "General counsel at Acme Corp", the email and phone with copy, and the quick actions Note, Email, Call, Task and Meeting. Below them, About this person, all editable: First name, Last name, Email, Phone, Title, Company and Contact roles.
  - **Middle:** tabs Overview (Upcoming and Recent activity) and Activities (the timeline about this person).
  - **Right:** cards Client (a link) and Matters (where they're a party, with the role).
  - **Actions:** Follow, Copy link and Delete. Delete is refused for a party on a matter.

- [ ] **Step 1: Write the failing e2e tests:**
  - `a contact on Acme's People card opens their record in three columns`
  - `a property edited on a person saves, with history`
  - `a call logged on a person shows on the person's timeline and Acme's`
  - `deleting a contact goes back to their client, with Undo`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(clients): a record for each person`.

### Task 16: The People index

**Files:**
- Create: `supabase/migrations/20261207000800_person_index.sql`, `apps/web/src/server/crm/people.ts`, `apps/web/src/app/(app)/clients/people/page.tsx`, `apps/web/src/components/crm/people-index.tsx`, `apps/web/src/components/crm/person-preview.tsx`, `apps/web/src/app/api/crm/people/[id]/route.ts`, `apps/web/e2e/people-index.spec.ts`
- Modify: `packages/core/src/crm/index-query.ts` (+ tests), `crm-nav.tsx` (the People link), `apps/web/src/components/shell/preview-views.tsx` and the `ContextRef` kinds (a person can be previewed)
- Test: `packages/db/test/record.test.ts`

**Interfaces:**
- Produces `public.person_index`, a security-invoker view with one row per live person and per live individual client.
  - Columns: `id, record ('person' | 'client'), workspace_id, name, sort_name, email, phone, title, company, client_id, client_name, contact_roles text[], party_roles text[], last_activity_at, created_at, search_text`.
- Produces `PersonQuery = { view: "all" | "contacts" | "individuals" | "parties"; q: string; role: string[]; sort: SortSpec<"name" | "client" | "last_activity" | "created">[]; page: number; pageSize: 25 | 50 | 100 }` and `parsePersonQuery(params: URLSearchParams): PersonQuery`, with the same fallbacks as `parseClientQuery`.
- Produces `listPeople(query): Promise<{ rows: PersonRow[]; total: number; page: number }>` and `getPersonSummary(id)`.
- Behavior:
  - **Tabs:** All people, Client contacts, Individual clients, Parties and counsel.
  - **Columns:** Name, Email, Phone, Client, Roles, Last activity, Created.
  - **Search** covers name, email, phone and client; a Role filter narrows the list.
  - **Preview** shows the person's details, client, matters with roles, and recent activity.
  - **Opening a row:** an individual client opens their client record, and a contact opens the person record.

- [ ] **Step 1: Write the failing tests.**
  - db: `person_index lists each person and individual client once, and nothing deleted or of another firm`
  - core: `parsePersonQuery` defaults and fallbacks.
  - e2e:
    - `People lists contacts, individual clients and parties, 25 to a page`
    - `the tabs and Role filter narrow the list, and the URL keeps them`
    - `search finds a person by name, email or client`
    - `a contact opens their record and an individual client opens the client's`
    - `Preview shows a person beside the list`
    - `the People index works by keyboard and passes axe`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test && pnpm --filter @spector/web e2e`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(clients): the People index`.

---

## Slice 3: Matters and pipelines

At the end of this slice, Matters opens on its own index, the HubSpot deals index:
- view tabs, search, filters, sorting, pages and the preview;
- a Table | Board switch, where the board shows the intake pipeline or a practice area's work pipeline, with a count per column;
- dragging a matter between stages, or moving it by keyboard. Moving a matter to Open is refused, with the reason, until its conflicts are cleared and its engagement is signed. A stalled card says how many days it has sat in its stage;
- a three-column record for each matter: its properties edited in place, its stage, its timeline, its parties with their roles, and its client;
- admins edit the stages.

### Calls made for this slice

- **Two positions, one matter.** Every matter has a place in the firm's intake pipeline: New lead, Consultation, Conflicts, Engagement, then Open and Closed. An open matter also has a place in its practice area's work pipeline.
  - The intake board shows every matter by its intake stage, Open and Closed included, as HubSpot keeps won deals in their column.
  - A work board shows only the open matters of its practice area.
  - `status` (intake, open, closed) follows the intake stage, so every existing read keeps working.
- **Opening is the database's rule.** A trigger refuses any write that opens a matter unless its conflicts are Cleared and its engagement is Signed, by whatever path the write comes. Required properties per stage are checked by `move_matter`, which every stage change in the app goes through. Where a required property is only missing, the move offers to fill it in, as HubSpot's required-properties dialog does. Moving to Open is refused with the reason, never offered as a shortcut.
- **Curated work pipelines replace the free-text stage.** `matters.stage` is dropped.
  - Each of the eight practice areas gets a default work pipeline, listed in Task 17. The seeded matters' stage names are remapped onto those pipelines.
  - A matter in any other practice area has no work stage. Adding pipelines comes with custom properties in Slice 5.
- **Opened means opened.** `opened_on` becomes the day a matter enters Open, in the firm's zone. A matter still in intake shows "In intake since" its creation.
- **Conflicts on a matter.**
  - Run conflict search covers the client and the matter's adverse parties, opposing counsel, co-counsel and related parties. The hits are kept on the matter.
  - Mark cleared needs a search on record. The audit log keeps that search as evidence.
  - Adding one of those parties after clearance sends the conflicts back to In review.
  - The engine itself, with fuzzy matching, corporate families, waivers and a partner's sign-off, is Phase 3.
- **Engagement is set by hand** (Not sent, Sent, Signed, Declined) until Agreements signs engagement letters in Phase 6.
- **Stalled defaults.**
  - Intake stages stall after: New lead 1 day, Consultation 7, Conflicts 3, Engagement 7.
  - Every work stage stalls after 30 days.
  - Open and Closed never stall.
  - A card shows its days in stage only once it has stalled. The days are whole days in the firm's zone since the matter last entered the stage.
- **The board** sorts each column longest-waiting first, shows 20 cards with "Show 20 more", and applies the index's search and filters.
- **Stage changes are timeline items** on the matter and on its client.
- **Native drag and drop, no new dependency.** The keyboard moves a card with its Move menu (or `m`), and Shift+← or Shift+→ moves it one stage. A phone uses the Move menu, and the phone layout itself is Slice 7.

### Review focus (Slice 3)

1. **Two people move the same matter at once.** The second move is refused, saying who moved it and to where. The board shows the matter where it really is. Pinned in Tasks 18 and 22.
2. **Every path that opens a matter is guarded.**
   - The paths: `move_matter`, a direct update of `status` or `intake_stage_id`, an insert as open, `update_property`, and a deleted stage whose matters move to Open.
   - Each is refused unless the conflicts are cleared and the engagement is signed.
   - Restoring a deleted matter isn't opening it (decided 2026-12-07). It comes back as it was. An open matter whose conflicts went back to review while it was open, because a party joined, is still open.
   - Pinned in Tasks 18, 24 and 25.
3. **The practice area changes on an open matter.** Its work stage moves to the new practice area's first stage, or to none, and never points into another pipeline. Pinned in Task 17.
4. **A stage is removed or reordered while someone's board is open.** A move to a stage that no longer exists is refused as stale, and the board reads itself again. A stage with matters in it can't be removed until a destination is chosen. Pinned in Tasks 18 and 25.
5. **Days in stage use the firm's calendar.** They count whole New York days since the matter last entered the stage, so a matter moved back and forth counts from its last entry. Pinned by `daysInStage` tests in Task 17.

### Task 17: Pipelines, stages and matter properties (database)

**Files:**
- Create: `supabase/migrations/20261207001000_pipelines.sql`, `packages/db/test/pipelines.test.ts`, `packages/core/src/crm/pipeline.ts` (+ `.test.ts`)
- Modify: `packages/core/src/index.ts`, `packages/db/src/database.types.ts` (regenerated), `packages/db/test/firm.test.ts` (its matter insert drops `stage`)

**Interfaces:**
- Produces, in SQL:
  - Enums:
    - `public.pipeline_kind` ('intake', 'work')
    - `public.stage_kind` ('active', 'open', 'closed')
    - `public.fee_terms` ('hourly', 'flat_fee', 'contingency', 'retainer', 'pro_bono')
    - `public.conflicts_status` ('not_started', 'in_review', 'cleared', 'conflict')
    - `public.engagement_status` ('not_sent', 'sent', 'signed', 'declined')
  - Tables:
    - `public.pipelines (id, workspace_id, kind, practice_area, name, position, created_at, updated_at)`. A firm has exactly one intake pipeline, and at most one work pipeline per folded practice area.
    - `public.pipeline_stages (id, workspace_id, pipeline_id, name, position, kind, stalled_after_days, required text[], created_at, updated_at)`. Names are unique per pipeline once folded. `required` ⊆ {practice_area, jurisdiction, fee_terms, lead_id, originating_id}. The intake pipeline ends with exactly one `open` stage and one `closed` stage; a work pipeline has only `active` stages.
  - New `matters` columns:
    - `jurisdiction text`
    - `fee_terms public.fee_terms`
    - `originating_id uuid` (a member)
    - `conflicts_status not null default 'not_started'`
    - `conflicts_checked_at timestamptz`
    - `conflicts_hits jsonb not null default '[]'` (replaced by `conflicts_hit_count` and `public.conflict_evidence` in `20261222100000_conflict_walls`)
    - `engagement_status not null default 'not_sent'`
    - `intake_stage_id uuid not null`
    - `intake_entered_at timestamptz not null`
    - `work_stage_id uuid`
    - `work_entered_at timestamptz`
  - `matters.stage` is dropped.
  - `private.create_default_pipelines(ws uuid)` runs for every org workspace on insert, and in the backfill.
- Produces, in core:
  - `daysInStage(enteredAt: string, now: Date, timeZone: string): number`
  - `isStalled(enteredAt: string, stalledAfterDays: number | null, now: Date, timeZone: string): boolean`
  - `FEE_TERMS`, `CONFLICTS_STATUSES`, `ENGAGEMENT_STATUSES`, each with its label
  - `REQUIRABLE_PROPERTIES`

Default pipelines:

| Pipeline | Stages, in order (stalled after, in days) |
|---|---|
| Intake | New lead (1), Consultation (7), Conflicts (3), Engagement (7), Open (open, never), Closed (closed, never) |
| Commercial | Drafting, Negotiating, Signing |
| Corporate | Term sheet, Diligence, Drafting, Negotiating, Signing, Closing |
| Employment | Investigation, Agency charge, Drafting, Negotiating, Mediation |
| Family | Drafting, Filing, Discovery, Negotiating, Mediation, Hearing, Finalization |
| Intellectual property | Clearance search, Drafting, Filed, Office action, Negotiating, Registered |
| Litigation | Pleadings, Discovery, Motion practice, Settlement talks, Trial prep |
| Real estate | Contract, Due diligence, Filing, Negotiating, Signing, Closing |
| Trusts & estates | Drafting, Signing, Funding, Petition filed, Administration, Distribution |

Every work stage stalls after 30 days.

- [ ] **Step 1: Write the failing tests** in `pipelines.test.ts`:
  - "a new firm gets the intake pipeline and the eight work pipelines, in order". Assert the stage names and kinds above, and that a personal workspace gets none.
  - "members read pipelines; only an admin changes them; another firm sees none".
  - "a matter's status follows its intake stage". Moving the intake stage to Open, Closed or Engagement sets open, closed or intake; `closed_on` is set on entering Closed and cleared on leaving it; `opened_on` becomes the firm's today on first entering Open; `intake_entered_at` resets.
  - "an older write of status alone puts the matter in the matching stage". Insert as intake → New lead; update status to closed → Closed.
  - "an open matter's work stage follows its practice area". Opening puts it in the first stage of its practice area's pipeline; changing the practice area moves it to the new first stage; a practice area with no pipeline leaves it with none; a work stage from another pipeline is refused.
  - "the backfill places every existing matter". Status maps to a stage; an open matter's old stage text maps by folded name, or to the first stage; open and closed matters are cleared and signed.

  In `pipeline.test.ts`:
  - "days in stage count New York days". Entered Dec 4 at 11:30 pm New York, read Dec 6 at 9:00 am New York → 2. Entered today → 0.
  - "a stage with no limit never stalls; the limit's day is not yet stalled, the day after is".
- [ ] **Step 2: Run** `pnpm --filter @spector/db test pipelines` and `pnpm --filter @spector/core test pipeline`. Expected: FAIL (no such tables or functions).
- [ ] **Step 3: Write the migration.** The status and stage sync is one `before insert or update` trigger on matters. The backfill runs in the same migration. Run `pnpm exec supabase migration up --local && pnpm db:types`. Then write `pipeline.ts`.
- [ ] **Step 4: Run** both test files, then `pnpm --filter @spector/db test && pnpm --filter @spector/core test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): pipelines, stages and the matter's new properties`.

### Task 18: Moving a matter, its conflicts and its history (database)

**Files:**
- Create: `supabase/migrations/20261207001100_move_matter.sql`
- Modify: `packages/db/test/pipelines.test.ts`, `packages/db/test/record.test.ts` (the timeline on a matter and on its client)

**Interfaces:**
- Consumes: Task 17's tables and columns.
- Produces:
  - `public.move_matter(target uuid, to_stage uuid, expected_stage uuid) returns jsonb`. It answers `{moved: true}`, or `{moved: false, reason}`, where `reason` is one of:
    - `'missing'`: not visible, or deleted.
    - `'stale'`: the stage no longer exists, or is in a pipeline this matter isn't in.
    - `'changed'`, with `stage`, `by` and `at`: it isn't where the person saw it.
    - `'required'`, with `missing: text[]`.
    - `'not_ready'`, with `blockers: ('conflicts'|'engagement')[]`.
  - The trigger `matters_guard_opening`. A write that makes `status = 'open'` from anything else raises SQLSTATE 23514 with the message "A matter opens only after its conflicts are cleared and its engagement is signed."
  - `public.check_matter_conflicts(target uuid) returns jsonb` (`{hits, checked_at}`). It sets `conflicts_status = 'in_review'`, `conflicts_checked_at` and `conflicts_hits`, and audits `matter.conflicts_checked`.
    - Since `20261222100000_conflict_walls` (the Slice 3 re-review's N1 and N3, and the #22 review): a search's hits are rows of `public.conflict_evidence` (ids only, one row per hit and per name that found it), written by a trigger and read under row-level security: a reader gets a row only when they may read the searched matter, the record found, the hit's matter and the name that found it. `matters.conflicts_hit_count` keeps the total. `public.matter_conflict_review(target)` (security invoker) names what the reader may read, each hit once under the first name they may see; `hidden` is the count less what they see. Hits from before the migration whose name can't be traced are listed as found by an earlier search. Only someone who can see every party and every hit searches; anyone else gets `{checked: false, reason: 'partial'}` and nothing is written. Clearing refuses with 23514 and detail `conflicts_walled_party` or `conflicts_hidden_hits`. Audit lines carry counts and the names searched, not hits; lines written before the migration with names in them are visible only to the person who wrote them.
  - Clearing needs `conflicts_checked_at`, enforced by a check constraint. A change to Cleared audits `matter.conflicts_cleared` with the hits.
  - `update_property` accepts `'matter'` for these properties: name, number, practice_area, jurisdiction, fee_terms, lead_id, originating_id, engagement_status and conflicts_status. It never accepts status or a stage.
  - The matters history trigger is replaced: it covers the new columns, and stage moves are recorded as `intake_stage_id` and `work_stage_id`.
  - `public.timeline` accepts `target_object = 'matter'` and a new kind, `'stage'`. A stage item is titled "Moved to <stage>", and its data is `{from, to, pipeline, matter_number, matter_name}`. A client's timeline shows its matters' stage items.

- [ ] **Step 1: Write the failing tests:**
  - "move_matter moves within a pipeline and answers each refusal". Cover moved; missing for another firm and for a deleted matter; stale for a stage of another practice area; changed with by/at after another member moved it; required with the missing names; not_ready with both blockers, then with one.
  - "no path opens an unready matter". Cover a direct update of status, an update of intake_stage_id, an insert with status open, and update_property on status (refused as not editable). Each raises 23514, or is refused.
  - "a conflict search covers the client and the opposing parties, not the matter's own". Seed a former client with an adverse party's name → 1 hit with its role. The matter's own client and parties → no hit.
  - "cleared needs a search; clearing is audited with the hits".
  - "the timeline of a matter shows its notes, tasks, email and stage moves; the client's shows the stage moves too".
- [ ] **Step 2: Run** `pnpm --filter @spector/db test`. Expected: the new tests FAIL.
- [ ] **Step 3: Write the migration**, then apply it and regenerate the types.
- [ ] **Step 4: Run** `pnpm --filter @spector/db test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): move a matter, check its conflicts, keep its history`.

### Task 19: The seeded firm's pipelines

**Files:**
- Modify: `packages/db/seed/generate.ts`, `packages/db/seed/seed.ts`, `packages/db/test/seed-generate.test.ts`

**Interfaces:**
- Consumes: the default stage names (Task 17), and `move_matter`/`check_matter_conflicts` (Task 18).
- Produces: `SyntheticMatter` gains:
  - `intakeStage` and `workStage`
  - `enteredDaysAgo`
  - `conflicts` and `engagement`
  - `feeTerms`, `jurisdiction` and `originating`

**Rules:**
- The values come from their own stream, seeded by a hash of the matter number. The generated firm is otherwise unchanged: every client, person and count that the tests pin.
- Each matter kind's stage list is remapped onto its practice area's pipeline. The names are listed in Task 17.

- [ ] **Step 1: Write the failing tests:**
  - "every open matter's work stage is a stage of its practice area's pipeline".
  - "intake matters fill all four intake stages, and their conflicts and engagement fit the stage". Conflicts and Engagement are in review or cleared. Engagement is cleared, and sent or not sent.
  - "at least three intake matters and two open matters have stalled".
  - "the firm is otherwise the one the tests know". Pin the existing totals: 150 clients, 285 People rows, and the matter count.
- [ ] **Step 2: Run** `pnpm --filter @spector/db test seed-generate`. Expected: FAIL.
- [ ] **Step 3: Implement.** seed.ts writes the positions through the columns as the service role, and backdates `*_entered_at`.
  - Maria Lopez's Employment claim (1150.001) sits in Conflicts with exactly one hit to review. Her employer is added as an organization adverse party, named after one of the firm's former clients that no test names. An organization party adds no People row.
  - Acme's Vendor NDA is Open, in Drafting.
  - Then run `pnpm db:reset && pnpm db:seed`.
- [ ] **Step 4: Run** `pnpm --filter @spector/db test` and the full e2e. Expected: PASS, with every Slice 1 and Slice 2 count unchanged.
- [ ] **Step 5: Commit** `feat(seed): the firm's matters in their pipelines`.

### Task 20: The matter record

**Files:**
- Create:
  - `apps/web/src/server/crm/matter-record.ts`
  - `apps/web/src/app/(app)/matters/[id]/page.tsx`, `loading.tsx`, `not-found.tsx`
  - `apps/web/src/app/(app)/matters/actions.ts`
  - `apps/web/src/components/crm/matter-record.tsx`, `stage-track.tsx`, `required-dialog.tsx`, `conflicts-panel.tsx`
  - `apps/web/e2e/matter-record.spec.ts`
- Modify:
  - `client-record.tsx` and `person-record.tsx`: matter rows link to the record.
  - `client-record.ts` and `person-record.ts`: stage names come from the stage ids.
  - `timeline.tsx`: the stage item.

**Interfaces:**
- Consumes: `move_matter`, `check_matter_conflicts`, `update_property('matter', …)` and `timeline('matter', …)`.
- Produces:
  - `getMatterRecord(id): Promise<MatterRecord | null>`. It holds the matter's properties with names, the client, both pipelines with their stages, the parties, upcoming tasks, the timeline's first page, the pinned note and the follow.
  - Server actions: `moveMatter({ id, stageId, expectedStageId }) → MoveResult`, `checkConflicts(id)` and `fillAndMove(...)`.
  - `<StageTrack>` and `<RequiredDialog>`, reused by the board.

**Behavior:**
- Left column:
  - The name, then "number · Client", then the status.
  - The actions: Note, Call, Task, Meeting and New chat.
  - About this matter, each property edited in place with its history: Name, Number, Practice area, Jurisdiction, Fee terms, Lead attorney, Originating attorney and Engagement.
  - Conflicts, with Run conflict search, the hits and Mark cleared or Mark conflict.
  - Opened and Closed, read only.
- Middle column:
  - The stage track: the intake stages; for an open matter, its work stages beneath them.
  - The days in the current stage.
  - Highlights: Opened or In intake since, the lead, and the last activity.
  - Upcoming.
  - The timeline, with filters.
- Right column: the Client card; Parties, read only until Task 23; and Follow.
- Clicking a stage moves the matter:
  - A refusal says why, next to the track.
  - A missing required property opens RequiredDialog, and Save there completes the move.
  - Open, when the matter isn't ready, lists what's missing, with links to Conflicts and Engagement.
- Top bar: "Matters / 1001.014 Vendor NDA".
- A missing or forbidden id shows "This matter isn't available", naming nothing.

- [ ] **Step 1: Write the failing e2e tests:**
  - "a client's matter opens its record, with its properties and its stage".
  - "Open is refused with the reason until conflicts are cleared and the engagement is signed". This is the acceptance item, driven from the record by clicking the track.
  - "a stage that needs a property asks for it, then moves". Set Engagement to require fee terms in the test's setup.
  - "the conflict search lists the hit, and Mark cleared records it".
  - "a property edit keeps its history, and the stage move shows on the timeline and the client's".
  - "the matter record works by keyboard and passes axe".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): the matter record`.

### Task 21: The Matters index and preview

**Files:**
- Create:
  - `supabase/migrations/20261207001200_matter_index.sql`
  - `apps/web/src/server/crm/matters.ts`
  - `apps/web/src/app/api/crm/matters/[id]/route.ts`
  - `apps/web/src/components/crm/matters-index.tsx`, `matter-preview.tsx`
  - `apps/web/e2e/matters-index.spec.ts`
- Modify:
  - `packages/core/src/crm/index-query.ts` (+ test)
  - `apps/web/src/app/(app)/matters/page.tsx`
  - `create-matter-sheet.tsx`: a client picker when no client is given.
  - `preview-views.tsx`: a matter id opens MatterPreview.
  - `list-memory.ts`: adds `"matters"`.
  - `packages/db/test/pipelines.test.ts`: the view.

**Interfaces:**
- Produces, in core:
  - `MatterView = "all"|"mine"|"intake"|"stalled"`
  - `MatterSortKey = "number"|"name"|"client"|"opened"|"last_activity"`
  - `MatterQuery {view, q, lead: string[], practice: string[], status: MatterStatus[], sort, page, pageSize, layout: "table"|"board", pipeline: string|null}`
  - `parseMatterQuery` and `matterQueryToParams`
- Produces, in SQL: the view `matter_index`, security invoker. Its columns:
  - the matter's properties;
  - `client_name` and `lead_name`;
  - `intake_stage`, `work_stage`, `stage_name` and `stage_entered_at`;
  - `stalled`, computed against the stage's limit in the firm's zone;
  - `next_task_title` and `next_task_due`;
  - `last_activity_at` and `search_text`.
- Produces, on the server: `listMatters(query)`, `mattersCount`, `matterFacets` (leads, practice areas and pipelines) and `getMatterSummary(id)`.

**Behavior:**
- Tabs: All matters, My matters, Intake and Stalled.
- Search: "Search matters", with the placeholder "Name, number or client".
- Filters: Lead attorney, Practice area and Status.
- Columns:

  | Column | Width | Notes |
  |---|---|---|
  | Number | 104 | |
  | Matter | 280 | sticky |
  | Client | 232 | |
  | Stage | 200 | "In intake · Conflicts", or the work stage |
  | Lead attorney | 176 | edited in place |
  | Practice area | 168 | |
  | Opened | 128 | |
  | Last activity | 144 | |

- The header has "Matters N", Actions (Recently deleted) and "+ Create matter".
- The preview shows the matter beside the list, as the client and person previews do.

- [ ] **Step 1: Write the failing tests:**
  - core: "the Matters index URL", covering defaults, the round trip, and fallbacks for a bad lead uuid, an unknown status, `layout=grid` and `pipeline=x`.
  - db: "matter_index lists each live matter of the firm once, with its stage and whether it has stalled".
  - e2e:
    - "Matters lists the firm's matters, 25 to a page".
    - "tabs and filters narrow it, and the URL keeps them". Use the seeded counts.
    - "search finds a matter by name, number or client".
    - "Create matter from the index picks a client and lands in New lead".
    - "Preview shows a matter beside the list".
    - "the index works by keyboard and passes axe".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): the Matters index`.

### Task 22: The board

**Files:**
- Create:
  - `apps/web/src/server/crm/board.ts`
  - `apps/web/src/components/crm/matters-board.tsx`
  - `apps/web/e2e/matters-board.spec.ts`
- Modify: `matters-index.tsx` (the Table | Board switch and the pipeline menu)

**Interfaces:**
- Consumes:
  - `MatterQuery` with `layout` and `pipeline`.
  - `matter_index`.
  - `moveMatter`, StageTrack's refusal copy and `RequiredDialog`.
- Produces: `getBoard(query): Promise<{pipeline, pipelines, columns: {stage, count, cards: Card[], more: number}[]}>` and the server action `moreCards(query, stageId, offset)`.

**Behavior:**
- Header: "Pipeline: Intake ▾", which lists Intake and then each practice area.
- Columns: each shows the stage's name and its count.
- Cards:
  - The matter's name, its client, the lead's short name and its next task.
  - "12d" in warn color once the card has stalled.
  - "Review 1 hit" on an unreviewed conflict search.
  - A click previews the matter; Enter opens its record.
- Dragging a card:
  - It moves at once.
  - A refusal puts it back, with the reason on the card. RequiredDialog opens where only a property is missing.
  - "changed" reads the board again and names who moved it.
- Keyboard:
  - The arrow keys move between cards.
  - `m` or the card's Move button opens "Move to…".
  - Shift+← and Shift+→ move the card one stage.
  - Each move is announced in a live region.
- "Show 20 more" appears at the foot of a long column.

- [ ] **Step 1: Write the failing e2e tests:**
  - "the intake board counts each stage, and the pipeline menu switches to Litigation".
  - "dragging a matter to Open is refused with the reason until it's ready, then succeeds". This is the acceptance item, on the board.
  - "a stalled card says how many days".
  - "a card moves by keyboard, and the move is announced".
  - "a move someone else made first is refused, naming them". Two pages.
  - "the board passes axe".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): the pipeline board`.

### Task 23: Parties and their roles

**Files:**
- Create:
  - `supabase/migrations/20261207001300_party_rules.sql`
  - `apps/web/src/components/crm/party-sheet.tsx`
  - `apps/web/e2e/matter-parties.spec.ts`
- Modify:
  - `matter-record.tsx`: the Parties card.
  - `actions.ts`: `addParty`, `changePartyRole` and `removeParty`.
  - `pipelines.test.ts`.

**Interfaces:**
- Consumes: `matter_parties`, `person_index` search and `create_person`, if one exists. Otherwise the sheet creates the person inline.
- Produces:
  - A trigger. Adding an adverse party, opposing counsel, co-counsel or related party to a matter whose conflicts are Cleared sets them back to In review.
  - `matter_parties.removed_at` and `removed_by`, stamped by the database as `deleted_at` is on clients. Members can't hard-delete parties (Slice 2's `record_guards` revoked DELETE), so Remove sets `removed_at` and Undo clears it.
  - `conflict_search` keeps removed parties, marked removed, as it keeps deleted clients and people: someone who was once on the other side is still a possible conflict.
  - The party actions, each returning the saved row or a refusal.

**Behavior:**
- Add party:
  - Search people and individual clients, or type an organization.
  - "Create person", with first and last name, email and company.
  - Choose a role.
- A party's menu holds Change role and Remove (with Undo).
- Opposed roles are marked as the conflict check marks them.
- The same person can hold two roles, but not the same role twice.

- [ ] **Step 1: Write the failing tests:**
  - db: "adding an opposing party after clearance sends conflicts back to review; a witness doesn't"; "a removed party is dated by the database, stays in conflict searches marked removed, and comes back with Undo".
  - e2e: "add a party by search with a role, change the role, remove with Undo"; "a new organization becomes a party"; "adding an adverse party to a cleared matter asks for a new conflict search".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): parties and their roles`.

### Task 24: Delete and restore a matter

**Files:**
- Create: `supabase/migrations/20261207001400_matter_deletion.sql`
- Modify:
  - the matter record and its actions;
  - the Recently deleted page;
  - `client_index` counts;
  - `person_index` party roles;
  - `conflict_search`, so deleted matters drop out, as deleted clients already do;
  - the tests.

**Interfaces:**
- Produces:
  - `matters.deleted_at` and `matters.deleted_by`, with the stamp, check and audit triggers that clients and people have.
  - A deleted matter leaves every list, count, board, search and preview, and its record shows the banner with Restore.
  - Restoring an open matter is guarded like any other way of opening one.

- [ ] **Step 1: Write the failing tests:**
  - db: "a deleted matter leaves the index, the board's counts, its client's counts and People's roles, and comes back on restore within 90 days"; "restore after 90 days is refused".
  - e2e: "Delete matter with Undo; restore from Recently deleted".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): delete and restore a matter`.

### Task 25: Admins edit stages

**Files:**
- Create:
  - `supabase/migrations/20261207001500_stage_editor.sql`
  - `apps/web/src/components/crm/stage-editor.tsx`
  - `apps/web/e2e/stage-editor.spec.ts`
- Modify: `matters-board.tsx` (Edit stages, for admins only) and `pipelines.test.ts`

**Interfaces:**
- Produces: `public.save_pipeline(pipeline uuid, expected_updated_at timestamptz, stages jsonb, moves jsonb) returns jsonb`. In one transaction it adds, renames, reorders and removes stages, moving a removed stage's matters to the stage given for it. It answers:
  - `{saved: true}`;
  - `{saved: false, reason: 'changed'|'forbidden'|'needs_destination'|'not_ready', ...}`. A move that would open unready matters is refused, naming how many.

**Behavior:**
- The dialog is called "Edit stages: Intake". Each stage is one row with:
  - a drag handle, plus Move up and Move down;
  - the name;
  - "Stalls after [n] days", or Never;
  - Required properties;
  - Remove.
- Open and Closed are fixed, and always last.
- Add stage.
- Removing a stage that holds matters asks where they go.
- A non-admin sees no Edit stages. The database refuses them anyway.

- [ ] **Step 1: Write the failing tests:**
  - db:
    - "only an admin saves a pipeline";
    - "removing a stage moves its matters, and refuses Open for unready ones";
    - "a save over someone else's is refused".
  - e2e:
    - "an admin adds, renames, reorders and removes a stage, and the board follows";
    - "a stage's required property is asked for on the next move".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, then the whole suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(matters): admins edit stages`.

## Slice 5: Import and clean data

Three pull requests: custom properties on records and record layouts first (Tasks 26 to 29), then custom properties in the index (Task 29b), then import, merge and data quality (Tasks 30 to 33), which import into the properties the first two make.

### Calls made for this slice

- **A custom property belongs to one kind of record** (clients, people or matters), as in HubSpot. Its value lives in the record's `properties`, under the property's key.
- **Six types:**
  - Text (one line, up to 500 characters).
  - Number.
  - Money (US dollars, to the cent).
  - Date.
  - Choice (one of up to 100 live options).
  - Person (a member of the firm).
- **Owners and admins make and change properties.** Everyone sees them and fills them in on the records they can edit.
- **The key and the type are fixed once the property is made.** A new type would leave stored values and their history meaning something else. The label, group, description and options can change.
  - An option is archived, never removed (from #23's review, 2026-12-08). A record that holds it keeps it and shows its label; nothing is changed to it, and filters still find it, marked. Restoring it is the undo. No record is scanned for it, so the answer is the same whether a walled record, a deleted one or none holds it.
  - A group can't take Spector's own section's name (Client, Contact or Matter information).
  - A property is archived, never deleted. Its values stay on the records, hidden, and come back when it's restored.
- **The database checks every value on every write** (the app, an import, a bulk edit, the seed). A value for a property that doesn't exist, or that's archived, is refused. A write into a firm the person isn't in is refused as row-level security refuses it, before the check reads anything of that firm's.
- **At most 100 live custom properties per kind of record.**
- **A record layout is the firm's, set by owners and admins.** It says which properties the About card shows, and in what order. Every property is still one click away, in All properties (HubSpot's "View all properties").
- **Custom properties are columns, filters and bulk edits on the index,** like the built-in ones. Sorting by them waits for Slice 7.

### Review focus (Slice 5)

1. **A property's key in SQL.** A key is checked against `^[a-z][a-z0-9_]{0,39}$` in the database, so it can never break out of the filter or column expression that names it. Pinned in Tasks 26 and 27.
2. **A value that isn't its type** (a number as text, a date like `2026-02-30`, an option that isn't offered, someone outside the firm) is refused by the database however it arrives. Pinned in Task 26.
3. **An archived property.** Its values aren't shown, filtered on, exported or edited, and they come back unchanged when it's restored. Pinned in Tasks 26 and 28.
4. **Two admins edit the same property at once.** The second save is refused, saying who changed it. Pinned in Task 28.
5. **Walls.** A property's values are only as readable as the record they're on. Pinned in Task 26.

### Task 26: Custom properties in the database

- Create `supabase/migrations/20261223000900_custom_properties.sql` and `packages/db/test/custom-properties.test.ts`.
- **Produces:**
  - `public.property_definitions`: id, workspace_id, object, key, label, type, options, group_name, description, position, archived_at, created_by, updated_at.
  - `matters.properties`.
  - A before-write check on clients, people and matters that holds each changed key to its live definition.
  - `update_property` accepting `properties.<key>`, with the same "someone else changed it" answer.
  - `properties` on the three index views.
  - Audit lines for a property made, changed, archived and restored.
- **Tests:**
  - only an admin makes or changes a property, and another firm sees none;
  - each type's good and bad values are held by the database;
  - an archived property's values stay and can't be changed;
  - an option is archived, never removed, and answers the same whoever holds it;
  - update_property saves a custom value with history, and refuses a stale one;
  - a walled record's custom values are as hidden as the record.

### Task 27: Custom properties in core

- **Produces:**
  - `CustomProperty` and `checkCustomValue(def, value)`.
  - `customFilterProperties(defs)` and `customColumns(defs)`, whose SQL expressions only ever hold a checked key.
  - `PropertyValue` gains numbers.
- **Tests:** each type's value rules, and the filter SQL for each type with a hostile key refused.

### Task 28: Settings, Properties

- `settings/properties`: tabs for Clients, People and Matters, the properties in their groups, and an Archived view. Create property and Edit property open in a sheet; Archive comes with Undo.
- **Tests:** action tests on PGlite for create, edit, archive and restore; a member refused; a stale edit refused, naming who changed it.

### Task 29: Custom properties on records, and record layouts

- `supabase/migrations/20261223001000_record_layouts.sql` and `packages/db/test/record-layouts.test.ts`: `public.record_layouts`, one per firm and kind of record, its properties' keys in order. Members read it; owners and admins save it or put the default back; each key is a property of that kind the firm has, named once; a change is in the audit log.
- The About card shows the layout's properties after Spector's own, and All properties ("View all properties") lists every one, Spector's own first and then the firm's in their groups, found by name.
- Custom values edit in place, checked as their type before they're sent, with history.
- Settings, Record layouts lets owners and admins choose and order the About card's properties for each kind of record.
- **Calls:**
  - A layout orders the firm's own properties. Spector's own keep their place above them, since some depend on the record (Industry only for an organization, Contact roles only for someone at a client).
  - With no layout saved, About shows every live property in its group's order. A firm with many properties saves a shorter one.
  - An archived property stays in a saved layout, in its slot, so it's back where it was once restored.
- **Tests:** a layout saved and read back, refused to a member, refused over someone else's save; a custom value edited with history, refused when it isn't its type or its property is archived, and refused on a walled record.

### Task 29b: Custom properties in the index (its own pull request)

- The index offers them in Edit columns, More filters, Advanced filters and bulk Edit; a saved view or a link keeps a custom filter or column.
- The index projects live keys only (`properties -> 'key'` for each live property it shows). It never sends a record's `properties` JSON whole: an archived property's values aren't shown (#23's review, M2).
- **Calls:**
  - **The address keeps a custom filter by its shape** (`properties.<key>`, an operator, a plain value), without the firm's properties; the live property checks it before it narrows anything. A link or a saved view reads the same anywhere, and a filter on an archived property narrows nothing and isn't shown, and works again once the property is restored.
  - **A custom column shows only while its property is live.** Its values come from the shown keys alone, read as the viewer, so a walled record shows none.
  - **Cells edit in place** with the record's own editor (checked as their type, with history). A person property offers anyone at the firm, in its cell, its filter and bulk Edit. An individual client among People has nothing to edit in a person property's column.
  - **Bulk Edit sets a custom value** through `bulk_update`, which now takes `properties.<key>`: the record's other properties stay, an empty value takes the key away, the database checks the value as it does any write, and Undo puts back what each record held unless someone has changed it since. An option archived since can't be chosen again, so Undo leaves those records as they are and counts them as not put back.
  - **Sorting by a custom property waits for Slice 7**, as the slice's calls say; its header doesn't sort.
  - **Export** writes the custom columns shown, as the table shows them: a choice's label, a person's name, money and numbers as numbers, a date as a day.
- **Migration** `20261223001200_bulk_custom_properties.sql`: `bulk_update` and `bulk_revert` accept `properties.<key>` on clients, people and matters. It sorts after #26's `20261223001100_notifications`.
- **Tests:**
  - core (`custom-properties.test.ts`): a custom condition kept by its shape and dropped when it isn't one; it narrows nothing until its live property checks it; a custom key with digits in `cols`; a saved view with a custom filter opens unchanged.
  - db (`bulk-custom-properties.test.ts`): bulk Edit sets one key with history and leaves the others; an empty value takes it away; a value that isn't its type, an archived property, another kind's property and a bad key are refused; Undo leaves a later change standing; a walled matter and another firm's client aren't changed.
  - server on PGlite (`clients/custom-index.test.ts`): a custom column's values, and only the live shown ones; a walled matter's values only for those on it; filters, grouped too, and none from an archived property; bulk Edit on a selection and on all a filter matches, with Undo; refusals; Undo after an option is archived; export.
  - jsdom (`custom-index.test.tsx`): the filters, Edit columns and bulk Edit get the firm's live properties; a cell shows its value as its type reads.

### Tasks 30 to 32: Import (its own pull request)

HubSpot's import, for a firm's clients and people: a file in, its columns mapped to properties, a dry run that says what will be created, updated, skipped and refused, then the run, kept in Import history with each row's outcome, and undone in one step. Duplicates, merge and the data quality list (Task 33) follow in the next pull request.

#### Calls made for these tasks

- **Clients and people.** Matters wait: a matter needs its client, a pipeline and a conflicts search before it opens, which is a lawyer's step one matter at a time.
- **Who imports:** whoever may create clients (owners, admins and attorneys). Import history shows a person their own runs, and owners and admins every run in the firm. A row names a record only when the reader can see it.
- **The file:** CSV (comma, semicolon or tab, found from the header row; UTF-8, with or without a byte-order mark) or Excel (`.xlsx`, its first sheet). The first row names the columns. At most 10,000 rows (the bulk limit) and 5 MB. It's read in the browser; the server keeps each row's outcome and, for a row that wasn't imported, its cells, so Import history can hand them back as a CSV to fix and import again.
- **Mapping.** Each column goes to one property (Spector's own and the firm's live custom properties) or is left out. The first guess comes from the header (the property's name or key, common names such as "Company", "E-mail" or "Website"), then from the person's own last import, which wins. Name is required for clients, First name for people.
- **Values are read as their type** before anything is sent: text trimmed; numbers and money with or without "$" and thousands commas; dates as 2026-12-05, 12/5/2026, Dec 5, 2026 or an Excel date; a choice by its label or key; a person by a member's name or email; a website as its domain. An empty cell sets nothing, so it never clears a value. A cell that can't be read is a refused row, saying which column and why. The database checks every value again as it saves (Task 26's rule), so the app's reading is a convenience, never the guard.
- **Duplicates.** A row is a duplicate when it matches a record the importer can see: a client by domain, email or name (folded, as the conflict search folds it); a person by email or full name. A phone (its digits, at least 7) is a match only with a name that fits, since people at one office or in one home share a number: for a person, the same first name and last names that fit ("Lena M" is Lena Marsh); for an organization, the same first word ("The" aside); and no other email or domain on either side. Two people of one name who each have their own email are two people, and both are added (`20261228001565`). A row that repeats an earlier row of the file is one too. The importer chooses once per run: **Skip duplicates** (the default) or **Update the matching record** (only the mapped columns with a value). A row that matches two or more records is skipped and says so. A record the importer can't see isn't a match, as with Create client: the row makes a new record, and nothing confirms the other exists.
- **Every new client is conflict-checked** as Create client checks it: the conflict search on its name runs as it's saved, and its audit line keeps the search.
- **The dry run is the run, rolled back.** The same database function runs every insert, update, check and refusal, then rolls them back and returns the outcomes, so the dry run meets exactly what the run would. Import runs it again for real; the real outcomes are what history keeps.
- **Update never renames, and changes only what one-at-a-time edits can.** A row that updates its record leaves the record's name (a client's name, a person's first and last name) as it is: the name is how the row matched, and renaming a client is a lawyer's step with its own conflict search (update_property). It leaves a client's type and a person's client as they are too, since no one-at-a-time edit changes them. An update row's Client isn't looked up, so it can't refuse the row. Every other mapped column with a value is set.
- **A person matched by name alone isn't overwritten by someone else's details.** With another email than theirs, the row is a new person. In update mode, with another phone and no email to tell by, it's skipped ("Matches a person by name, but not their email or phone"): it may be another John Smith. A client who is a person is left as they are the same way, for an email or a phone, since a firm's clients each have their own name and a second John Smith can't be added. An organization matched by name is that client.
- **Former clients import.** Create client makes only leads and clients, but a firm moving its history in needs its former clients in the conflicts search, so an import may make them.
- **Undo** is one step, once, for the run's creator or an owner or admin. What the run created goes to Recently deleted (restorable for 90 days), except a record that has gained a matter or a party since, which stays and says why (bulk delete's rule). What it updated goes back value by value, unless someone has changed that value since (bulk Undo's rule).
- **Audit:** "Imported 198 clients from clients.csv" and "Undid the import of clients.csv", with the counts.

#### Task 30: Import runs in the database

- Create `supabase/migrations/20261223002300_imports.sql` and `packages/db/test/imports.test.ts`. The version sorts after main's newest (`002100`) and the #27 fix round's `002200`.
- **Produces:**
  - `public.import_runs`: id, workspace_id, object (`client` or `person`), file_name, on_match (`skip` or `update`), mapping (column header → property), row_count and the created, updated, skipped and refused counts, created_by, created_at, undone_at, undone_by.
  - `public.import_rows`: run, row number, outcome (`created`, `updated`, `skipped`, `refused`), record_id, reason (a code: `duplicate`, `duplicate_in_file`, `ambiguous`, `unchanged`, `invalid`, `name_taken`, `client_not_found`, `client_ambiguous`, `not_allowed`), the file's column it's about and why, what an update changed (`{key: {before, after}}`), and the cells of a row that wasn't imported.
  - RLS: a run and its rows are read by their creator and the firm's owners and admins; a row's record only while the reader can see it. No one writes them directly: the two functions below keep them through definer steps the API can't reach (`private.keep_import_run`, `private.close_import_run`), each in the caller's own name.
  - `public.import_records(target_object, firm, file_name, on_match, mapping, file_rows, dry)`, security invoker: for each row, matches, then creates (clients through the conflict-search path) or updates or skips, each in its own savepoint, so one refused row refuses only itself. With `dry`, everything is rolled back and only the outcomes come back.
  - `public.undo_import(run)`, security invoker: the rules above; returns `{deleted, kept: [{id, reason}], reverted, unchanged}`.
- **Tests:**
  - a run creates, updates, skips and refuses rows as told, and keeps each row's outcome;
  - a dry run returns the same outcomes and leaves nothing behind (no record, run, audit line or notice);
  - duplicates by each key, and within the file; a match the importer can't see (a walled client) isn't one;
  - a custom value that isn't its type, or of an archived option, refuses that row only;
  - every new client carries its conflict search;
  - a name a deleted client still holds is refused as taken; a dry run that would assign a client notifies no one;
  - undo: deletes what it made, keeps a record that gained a matter, puts back what it updated unless changed since, and runs once; an owner may undo another's run, another attorney may not;
  - a member reads only their own runs; another firm reads none; no one writes a run or a row directly.

#### Task 31: Reading the file (core)

- `packages/core/src/crm/import/`:
  - `read.ts`: `readCsv(text)`, `toImportFile(table)` (headers named and told apart, blank rows skipped, rows numbered as a spreadsheet numbers them), `readImportFile(name, bytes)` → the file or what to do about it, and `IMPORT_LIMITS`.
  - `xlsx.ts`: `readXlsx(bytes)`, a zip read by hand and inflated with the platform's `DecompressionStream` (each part capped at 128 MB inflated). It reads the first sheet, shared and rich strings, and dates by their format, in the 1900 or 1904 system, as days.
  - `fields.ts`: `importFields(object, defs)`, `guessMapping(headers, fields, remembered)`, `mappingProblem(object, mapping)`, `readCell(field, raw, members)` → a value or why not, `readDate(raw)`, and `buildRows(file, mapping, fields, members)` → the rows `import_records` takes.
- **Calls:**
  - **A people file's Full name** ("Lena Marsh", "Marsh, Lena") can be imported as First name and Last name. Exports from mail and calendar apps have only a name, and asking a firm to split a column before importing is the friction import exists to remove. Full name together with First or Last name is refused in Map columns.
  - **Dates** read slashes month first (12/5/2026), as US firms write them. A two-digit year follows Excel's rule (00 to 29 is this century). A five-digit number is an Excel date serial, so a year alone ("2026") is refused rather than read as a day in 1905.
  - **A CSV that isn't UTF-8** is read as Windows-1252, which is what Excel on Windows saves. UTF-16 with a byte-order mark is read too.
  - **No `matchKeys` in core.** The dry run is the import, rolled back, so it already names in-file duplicates and matches with the database's own keys. A second copy in TypeScript could only drift from them.
  - **For Task 32:** a run's rows go to the server with their cells, up to 10,000 rows from a 5 MB file. That's over the server action's 1 MB default body, so the import actions need a larger `bodySizeLimit` (or the rows sent in parts).
- **Tests:** quoted fields, line breaks in a field, a BOM, semicolons, tabs, Windows-1252; an `.xlsx` the export wrote, one Excel compressed (its first sheet not `sheet1.xml`, shared and rich strings, date formats, gaps kept), the 1904 system, prefixed elements; each type's good and bad cells; the mapping guesses, the last import winning; Full name split.

#### Task 32: Import and Import history in the app

- **Import** opens from the index's Import button and from an empty table: four steps in one sheet. Upload (drop or choose a file), Map columns (each column with its first values, its guess and Don't import), Review (the dry run: how many will be created, updated, skipped and refused, with the rows and their reasons; Skip duplicates or Update the matching record), and Done (the counts, with View in Import history).
- **Import history** (`/clients/imports`, from the index's Actions menu): each run with who, when, the file and its counts; a run's rows by outcome, each naming its record or reason; Download rows not imported (CSV); Undo import.
- Server: `POST /api/crm/imports` (Review's dry run and Import's run, both through `import_records`), and the actions `loadImportSetup` and `undoImport`; `importHistory` and `importRun` read as the viewer.
- **Calls:**
  - **The file goes through a route, not a server action.** A server action's body is capped at 1 MB, and 10,000 rows of a 5 MB file are several times that. Raising the cap would raise it for every action. The route takes up to 32 MB, from the app's own pages only, as the document save does.
  - **The server reads the cells.** The browser sends the header and cells; the server reads each against the firm's live properties and people (`buildRows`), so what's checked is what's saved. The browser reads the file only to map it.
  - **A run keeps its file's headers** (`import_runs.headers`, `import_records(…, file_headers)`), so Download rows not imported gives back the file's own columns, in order, to fix and import again.
  - **People get Import too**, beside Actions on People, with the same sheet.
- **Tests:** on PGlite, the blueprint's done-when: a 200-row CSV with 2 duplicates of the seeded firm's clients creates 198, skips the 2, and shows the run in history; then Undo. Update mode fills the mapped values with history. jsdom: the four steps, a refused cell named in Review, and Undo in history.

### Task 33: Duplicates and merge (its own pull request; the data quality list follows in the next)

HubSpot's Manage duplicates and merge, for a firm's clients and people: the firm's suggested pairs, each reviewed side by side and merged, or marked as not duplicates, and a merge from any record's Actions menu. The data quality list (formatting, people at a client with no role, stale records) is Task 33c, the pull request after this one.

#### Calls made for this task

- **Who merges:** whoever may create clients (owners, admins and attorneys), as with import. Anyone in the firm may mark a pair as not duplicates, and undo it.
- **Suggested duplicates pair more widely than import matches** (`private.import_keys`; import asks `private.import_someone_else` too), since a person looks at each pair: a client by domain, email, phone (its digits, at least 7) or folded name; a person by email, phone or full name. A pair says why ("Same email", "Same phone"…). Only live records the reader can see are paired, so a walled record is never suggested to someone outside the wall. A pair marked as not duplicates stays out of the list for everyone in the firm, until someone undoes it.
- **The kept record keeps its values.** The sheet shows the two side by side, the kept one first, with a row for each value they hold differently. Each row is the kept record's value unless the person picks the other's. A value the kept record lacks is picked from the other by default, visibly, and can be unpicked. Picks are saved as edits, through `update_property`, so they keep history ("via merge") and the same rules as one-at-a-time edits.
- **A client's name is the kept record's.** A client's name is the only one in the firm (a deleted client's name too), so picking the other's name would be refused. The sheet says so beside the name and offers Keep this one instead, which swaps the two. A client's type stays the kept record's too, as no edit changes it.
- **A value of an archived option or property can't be picked** (the database refuses it, Task 26's rule). It isn't offered; it stays with the merged record, restorable with it.
- **People at two different clients aren't merged.** Two people with one name at two clients may be two people, and a conflict search must be able to tell them apart. The sheet says so and merges nothing. When only the other person has a client, the kept person takes it, with its roles.
- **What moves to the kept record:**
  - for a client: its matters (numbers unchanged), people, parties on matters, notes, calls, meetings, tasks, documents and filed email, and everything it has gained since (33d);
  - for a person: their parties on matters, notes, calls, meetings and tasks;
  - for both: follows, segment memberships, the pin (unless the kept record has one) and notifications.
  - A party that would repeat one the kept record already has (same matter, same role) is dropped rather than doubled.
- **Nothing moves that the person can't see.** If the other record has anything on a matter the person can't open (a walled matter, a party on one), the merge is refused, and nothing is said about what it is: "Part of this record is on a matter you can't open. Someone on that matter's team can merge it."
- **The other record goes to Recently deleted**, restorable for 90 days, as delete does. It comes back with its own values; what moved stays moved. Both records' timelines record the merge ("Merged Ridgeway Holdings into this record", "Merged into Ridgeway Holdings LLC"), and the merged record's page says where it went.
- **One step, atomic.** The merge is one database function: it checks, moves, applies the picks and deletes in one transaction, so a refusal anywhere leaves both records as they were.
- **Audit:** "Merged the client Ridgeway Holdings into Ridgeway Holdings LLC", with what moved and what was picked.

#### Task 33a: Merge in the database

- Create `supabase/migrations/20261224001100_merge_records.sql (first named 20261223002400)` and `packages/db/test/merge.test.ts`.
- **Produces:**
  - `public.record_merges`: workspace_id, object (`client` or `person`), kept_id, merged_id, merged_name, took (the keys picked from the merged record), moved (counts), merged_by, merged_at, and the transaction it ran in. Read by members who can see the kept record. No one writes it directly.
  - `public.duplicate_dismissals`: object and the pair (lower id first), who and when. Members who can see both records read, add and remove them.
  - `public.duplicate_pairs(target_object, firm, size)`, security invoker: live pairs sharing a key, minus dismissed ones, most shared keys first; each with its reasons (`name`, `domain`, `email`, `phone`).
  - `public.merge_records(target_object, keep, other, take)`, security definer, checking everything in the caller's name: returns `{merged: true, moved}` or `{merged: false, reason}`, with reasons `missing` (either record gone, deleted, not seen, or the same), `not_allowed`, `restricted` and `different_clients`.
  - The two guards a merge passes are told about it by its `record_merges` row, which only `merge_records` writes: a matter's client (`private.check_matter_client`) and an activity's record (`private.check_activity_author`).
  - `public.timeline` gains a `merge` item on both records.
- **Tests:**
  - suggested pairs by each key, with reasons; a dismissed pair is gone for the firm and back when undone; a walled record isn't paired for someone outside the wall; another firm sees none;
  - a client merge moves matters, people, parties, activities, tasks, documents, threads, follows, segment memberships, the pin and notifications; a repeated party is dropped, not doubled;
  - a person merge moves parties, activities and tasks; two people at different clients are refused; the kept person takes the only client;
  - picks are saved with history (source `merge`); a client's name can't be picked; an archived property's value is refused;
  - the merged record is in Recently deleted, restorable; both timelines show the merge; the audit line is written;
  - refused: a paralegal; a record of another firm; a walled matter on the other record (and nothing moves); the same record twice; a deleted record;
  - no one writes `record_merges` directly, and a matter still can't change client outside a merge.

#### Task 33b: Duplicates and merge in the app (built)

- **Manage duplicates** at `/clients/duplicates` and `/clients/people/duplicates`, from each index's Actions menu: the suggested pairs (the first 200, older record first), each with its two records linked, why ("Same name, Same website"), Review and Not duplicates. Not duplicates takes the pair out at once and says "X and Y marked as not duplicates", with Undo ("Back in the list"); if it's refused, the pair comes back and the reason shows. The empty list says what Spector suggests on.
- **The merge sheet**, from Review or from a record's Actions → Merge… (which first asks which record to merge with, by name): the two side by side, the kept one marked Kept and the other with Keep this one, which swaps them and resets the picks. A row per differing value, each a pair of radios with the kept record's value picked unless it has none; a client's name and an archived option are shown but can't be picked, with the reason beside them. "What happens" says what moves ("Moves to Quarry Lane Partners: 1 matter and 2 notes, calls and meetings."), when a person takes the other's client, and that the other goes to Recently deleted for 90 days without what moved. A paralegal sees the sheet with Merge off and who may merge; two people at two clients are stopped before Merge. A refusal shows its reason in the sheet and changes nothing. After a merge: "Merged into Quarry Lane Partners"; from a record, the kept record opens.
- **After a merge:** the merged record's page says "Sam Reyes merged this client into Quarry Lane Partners on Dec 13. Restore it by Mar 13, without what moved.", linking to the kept record. Both timelines show a Merged card: on the kept record, "Quarry Lane was merged into this record" with what moved here; on the merged one, "Merged into Quarry Lane Partners". Each links to the other record.
- **Files:**
  - Server: `apps/web/src/server/crm/merge.ts` (`duplicatePairs`, `mergePreview` with the firm's properties and members, `mergeCandidates`), and the actions in `apps/web/src/app/(paper)/(app)/clients/merge-actions.ts` (`loadMergePreview`, `mergeRecords`, `dismissDuplicate`, `undoDismissDuplicate`, `findMergeCandidates`), which turn the database's refusals into sentences.
  - App: `components/crm/merge-rows.ts` (the rows, what Merge takes, and the moves sentence, as pure functions), `merge-sheet.tsx` (the sheet and the record picker), `duplicates.tsx` and `duplicates-page.tsx`, and the two pages.
  - Changed: the index Actions menus, a record's Actions (Merge…) and its deleted banner (`mergedInto`), and the timeline's `merge` item (`server/crm/timeline.ts`, `components/crm/timeline.tsx`).
- **Tests:**
  - PGlite (`clients/merge.test.ts`): the pair suggested with why; Not duplicates and Undo; candidates by name, leaving out the record itself; the preview with what would move; a paralegal refused with who may; a merge through the action moves the matter and the note, saves the picked email, takes the pair out of the list, and the merged record's page says where it went; both timelines show the merge.
  - jsdom (`components/crm/duplicates.test.tsx`): the sheet's default picks and Merge's picks; Keep this one; a refused merge's reason; Merge off for someone who may not; the list's reasons; Not duplicates with Undo, and put back when refused; a pair leaving after Review and Merge; the timeline's Merged card on both records.
  - `components/crm/merge-rows.test.ts`: which rows are listed and picked; a client's name and an archived option not pickable, with why; a person's name as one row; what Merge takes.

### Task 33c: The data quality list (its own pull request)

HubSpot's data quality tools, for a firm's clients and people: what's badly written, who has no role at their client, and which clients have gone quiet, each proposed in a review list and changed only with a click. Duplicates are Manage duplicates (Task 33). Proposals written by the model ("Cleanup") are Slice 6.

#### Calls made for this task

- **Where:** `/clients/data-quality`, from the Actions menu on Clients and on People. Three tabs, each with its count: Formatting, Missing roles, Stale records.
- **Formatting.** The rules are pure functions in `@spector/core` (`crm/data-quality.ts`), so the list and any later editor share them. Each property gets at most one suggestion. When several rules apply, the suggestion applies all of them and names each ("Spacing and capitals").
  - **Spacing:** a name, job title or company with runs of spaces inside it gets one space.
  - **Capitals:** a person's first or last name written all lower case or all capitals (two letters or more) gets a capital at the start of each part ("o'neil" → "O'Neil", "MARY-KATE" → "Mary-Kate"). A client's name is suggested only when it's all lower case, because all capitals may be an acronym ("IBM"). LLC, LLP, PLLC, LP and PC are written in capitals; Inc, Corp, Co and Ltd get a capital first letter. Nothing guesses at Mc or Mac.
  - **Email case:** an email with capital letters is written in lower case.
  - **Phone format:** a US number (10 digits, or 11 starting with 1), written any other way, becomes "(555) 010-0142". A number with another country code, an extension or fewer digits is left alone.
- **Missing roles:** a person at a client with no role. Add role (Primary contact, Billing contact or Decision maker) saves at once and the row leaves. No role needed dismisses it.
- **Stale records:** a lead with no activity in 90 days, and a client with no open matter and no activity in a year. Activity is the index's Last activity; a record with none counts from when it was added. Each row suggests Mark as Former. Former clients aren't listed.
- **Accept saves as an edit** through `saveProperty`, with the value shown as the one expected. If the record changed since the list was read, the save is refused with a message saying it changed, and the row goes. Formatting has Accept all: it saves each suggestion and says how many it fixed, with Undo, which puts back each value that is still the fixed one.
- **Dismiss** keeps that suggestion out of the list for the whole firm while the value stays as it is. If the value changes, it can be suggested again. Dismiss has Undo.
- **A fixed name renames the record** in every row and tab still listed (a client's name, or a person's first or last name), and Undo puts the old name back, so the rows never name a record by what it was called.
- **On a phone** each table folds to the record, the change (property, then the value now struck through, then the suggestion) and the actions stacked; the job title, status and why wait for a wider screen.
- **Who:** anyone who may edit a record accepts its suggestions (the edit's own rules apply), and anyone who can see it dismisses them. A walled record is listed only for those inside the wall. Each tab lists up to 500 rows and says when it's showing the first 500.

#### Files and tests

- `packages/core/src/crm/data-quality.ts` (`formatFixes`, `capitalized`, `usPhone`) with tests for each rule and their combination.
- `supabase/migrations/20261224001200_data_quality.sql (first named 20261223002500)`: `public.data_quality_dismissals` (workspace, object, record, issue, the value dismissed, who and when; one per record and issue), read, added and removed by members who can see the record, added only in their own name. `packages/db/test/data-quality.test.ts`.
- `apps/web/src/server/crm/data-quality.ts` (`dataQuality()`, read as the viewer, minus dismissals whose value still matches) and `clients/data-quality-actions.ts` (`dismissIssue`, `undoDismissIssue`). Accept, Add role and Mark as Former call `saveProperty`.
- `components/crm/data-quality.tsx`, the page, and the index menus.
- **Tests:** on PGlite, each tab finds its rows, a dismissal hides a row until the value changes, and another firm or a walled record isn't listed. In jsdom: Accept, Accept all with Undo, Add role, Mark as Former, Dismiss with Undo, and a fixed name renaming its record across the list.

#### Task 33d: A merge moves everything (built, 2026-12-25)

Clients gained calendar events, meetings, invoices, time, expenses, promises, inquiries, rates, shares and other names after 33a was built. A merge now moves those too, as its sheet says it does. Migration `20261224012910_merges_move_everything.sql`.

**What was decided:**
- **Everything that points at the merged record moves.** `packages/db/test/merge-moves.test.ts` plants a row in every table with a key to clients or people and fails when one is left behind, so a new table has to say what a merge does with it (`private.move_client_rows`, `private.move_person_rows`). Messages' channels move with their own module.
- **A wall is never merged across.** What's on a client and on no matter (its notes, events and messages) is seen by whoever can open the client. When a wall keeps someone out of one of the two who could open what they'd become, the merge is refused and the sheet says why. That can depend on which is kept: a share of the kept client opens the team matters that come to it. The sheet says when keeping the other one would do. When only a matter's team list keeps them out, the sheet says who will see more and the merge is allowed. Someone who can't see the wall themselves is told only that part of one record is on a matter they can't open.
- **The sheet also says who will see less.** A client with no matters is open to the whole firm; merged into one with matters, it's open to whoever can open one of those. The sheet names who can't open it any more, and how many open tasks, promises, deadlines, events and meetings of theirs go out of their lists with it, so that work can be reassigned first. That counts tasks about the client's people on matters of their own, where the client and its people also stop being named. A name or a number that would tell the person merging about a matter they can't open is left out.
- **It names whoever signs in to the client portal for either,** as each will see what the firm shared with the other. The portal shows someone what whoever made their link can open, so it also names who will see nothing there until they get a new link.
- **What a merge says it moved is what everyone who can open the kept record can open.** The counts stay on its timeline and in the audit log for all of them, so they leave out what's on a matter that isn't open to the firm, private events and email. Merges made before this have no counts.
- **What's saved from a page left open on a merged record goes to the record it went into:** a note, a task, an update, a promise, a contact, a matter, an event, a document or a meeting. Someone who can't open that one can't save to it.
- **A consultation booked with a link sent before the merge is on the calendar of the attorney who takes it,** even if they can't open the client the inquiry went into. Then it's on no client, and it's read by them and by whoever can open the client the inquiry went into.
- **A line in the audit log about a person who's only on walled matters is read by the team of one of them,** and a rate by whoever can open the matter or client it's for.
- **A merged record is seen by whoever sees the one it went into.** Restored, it stays behind that one's matters while any of its own went there; a lead that never had one is the whole firm's again.
- **An issued invoice keeps everything it was issued with.** Its client changes in a merge and at no other time; the name and address on it don't.
- **Each matter is billed as it was where both clients have a rate for someone:** the merged client's rate, and the firm's from before it began, become the rates of the matters that came with it. A rate only one of them has becomes the client's, as any value the kept record lacks does. Time already logged keeps its rate.
- **A share of the merged client becomes a share of the matters that moved,** never of the kept client, and the access log says so. A share of the kept client covers the matters that move; the sheet says how many people that lets in.
- **The merged name stays as another name of the kept record,** which a matter's conflicts recheck reads.
- **Two leads from one person keep both inquiries,** each with its own conflict check, the latest first. An inquiry's own client isn't a match for it; that client on the other side of someone else's matter is.
- **Merges made before this are put right by the migration:** what they left behind goes to where the client is now, and what's on a matter to that matter's client, even if the merged one was restored since. Rates and shares they left have done nothing since, and stay as they are.

## Slices 4 to 7 (outlined; each gets its tasks when it starts)

**4. Views and bulk work.** Tables `saved_views` (private or firm), per-person tab order, `segments` (fixed or filter-based) with members. AND/OR filter groups on any property, including linked records ("has an open litigation matter", "adverse party on any matter"), turned into PostgREST filters by a pure, tested builder. Save view or Reset when a saved view's filters change, All views, drag to reorder tabs, Edit columns (choose, order, resize) saved with the view. Selecting rows swaps the filter row for the bulk bar: Assign attorney, Edit, Add to segment, Export, Delete, each with Undo; Select all 150 after a page. Export to CSV or Excel, recorded in the audit log.

**5. Import and clean data.** `import_runs` with each row's outcome and what it changed, so a run can be undone. CSV and Excel upload, column mapping with saved guesses, a dry run listing what will be created, updated and skipped, duplicates matched on email, domain, phone and folded name. Import history with errors per row. Suggested duplicates and a side-by-side merge that moves every activity, task, matter, party and email to the kept record and records the merge in history. A data quality list. Custom properties (text, number, date, choice, person, money) in groups, and record layouts chosen by admins.

**6. AI in Clients.** New gateway features with structured outputs, versioned prompts, recordings for replay, and an eval set each: the Spector brief (three to five sentences, each linked to its source, rebuilt only when activity changes), Log from notes (a clean note, follow-up tasks and property changes as a preview the lawyer accepts part by part), Smart fill (from a pasted signature, letterhead or engagement letter, each field marked until confirmed), Draft a follow-up (a draft only), Next step (a suggestion that becomes a task in one click), Filters in words (the filters it built stay visible and editable) and Cleanup (proposals in the data quality list, never merged automatically).

**7. Acceptance.** The `?` shortcut sheet, the return path (Back restores filters, scroll and selection), notifications for mentions, assignments and follows, the phone layout (a searchable list with the tabs; the record stacks with the brief first), a side-by-side review against HubSpot's index, record and board, and the acceptance list below as Playwright tests.

## Acceptance list (demo)

- [x] In a firm with 150 synthetic clients, Rachel's commercial clients with no activity in 30 days is built from filters, saved as a view and shared as a tab.
- [x] Importing a 200-row CSV flags the 2 duplicates, creates the rest, and shows the run in import history.
- [x] From the index, Acme Corp is previewed, a call is logged from rough notes and a task is created, without leaving the list. (The notes are logged as typed: turning rough notes into a clean note is Slice 6's Log from notes, which needs the live model.)
- [x] Dragging a matter to Open is refused, with the reason, until its engagement is signed and its conflicts search is marked clear.
- [x] Someone from another firm sees nothing, and a colleague off a walled matter's team sees nothing of it (Phase 1's walls, checked by hand and by a browser test).
- [ ] A side-by-side review against HubSpot's index, record and board finds nothing missing from the Small list.
- [x] axe reports no violations, and every flow above works by keyboard alone. (The browser tests run each flow by Tab, Enter, Space, arrows and typing. The drag stays a drag; its keyboard half, Move to Open, is refused the same way.)

### The acceptance list as browser tests (Slice 7, fourth pull request; Task 48)

`e2e/acceptance-list.spec.ts` runs the list above with `SPECTOR_E2E_PORT=3400 pnpm e2e:acceptance`: about two and a half minutes on a fresh database.

- **On local mode, so it runs.** Main's own browser tests need the shared local Supabase stack, a `db:reset`, and a sign-in helper that no longer matches the sign-in page. The acceptance list runs on main's local mode instead, as Docs' tests do: the dev server on its own PGlite database, emptied for each run.
- **The seeded firm is the one main's tests know.** A Clients test-data route, `/api/crm/e2e`, behind Docs' gate (local mode, a server Playwright started, this computer, JSON, never another site), plants Hale & Ortiz LLP with `seedFirms` (150 clients with their matters, people, activity and tasks) and Northgate Law PLLC on its first day. It signs a seeded person in with the same session cookie "Sign in as" sets, and reads what a test works out its expectations from: a member's id, an index view's rows, a client's id. `@spector/db` exports its seed as `@spector/db/seed`, with `localAccounts` for the local `auth.users`. The route loads the seed only when asked, so an everyday server never pulls the generator in.
- **The tests run in order.** The import comes last but one and is undone, so the counts the others read are the seeded firm's.
- **What the tests found and this pull request fixes:**
  - A loading button had no name: its label was `invisible` (visibility: hidden), which takes it out of the accessibility tree. It's see-through now (`opacity-0`), so a screen reader still hears "Review" while the dry run checks the file.
  - Review said a duplicate row was "Already in Spector" without saying which record. It names it now ("Already in Spector: Acme Corp"), read as the importer may see it, so a walled record stays unnamed. Import history already did.
- **Not automated:** the side-by-side review against HubSpot is a person's job.

## Slice 7, first pull request: notifications (Tasks 40 to 43)

HubSpot's notification center, as a firm's lawyers need it: you hear when someone mentions you, gives you something, or changes a record you follow, and nothing else. It's its own pull request, built from `main` while Slice 5 is in review. The `?` sheet, the return path and the phone layout follow it.

### Calls made for this slice

- **What notifies.**
  - **Mentions:** someone @mentions you in a note, call or meeting.
  - **Assignments:** someone else makes you a client's responsible attorney or a matter's lead, adds you to a matter's team, or assigns you a task.
  - **Followed records:** someone else logs a note, call or meeting on a record you follow, or moves a matter you follow to another stage.
  - Your own changes never notify you. A change with no one behind it (the seed, a system job) notifies no one.
  - A mention wins over the same note's follow notice, so a note never notifies you twice.
- **Walls decide what you see.** A notice is only as readable as its record, checked when you read it, not when it was made. Someone walled off a matter sees nothing of its notices, and the unread count doesn't include them. A deleted note or task takes its notices with it.
- **A bulk change is one notice.** Rows made in one change (same kind, same actor, same moment, same kind of record) read as one: "Dana Okafor made you responsible for 12 clients". Tasks group whatever record they're on, so one change that hands you tasks is "assigned you 3 tasks". Reading it reads them all, by the group's key rather than a list of its rows, so a bulk change of 10,000 records is as small to mark as one. One change of two kinds (a note that mentions you and a task) is two notices.
- **Where a bulk notice goes.** One that gave you the records opens your own list (`?view=mine`). Others (a team, a stage, notes on records you follow) open the plain list, until there's a list of the records you follow.
- **Paging and Mark all as read.** Show older carries on from the last notice shown, by its whole place in the order (moment, kind, kind of record, person), so notices made at the same moment are never skipped. Mark all as read reads the notices shown and, when there were more, every one after them; one that arrives while the panel is open, newer than those shown, stays unread.
- **How far back.** The panel and its count look back 90 days. A job that deletes older notices is in OPEN-ITEMS.
- **Reminders wait.** A task's Reminder (`tasks.remind_at`) notifies no one yet. It needs a scheduled job, and a change with no one behind it notifies no one by the rule above, so reminders come with that job, not in this slice.
- **Where it lives.** Notifications sits in the rail under Search, as Linear's Inbox does, with the unread count. It opens a panel with Unread and All tabs and Mark all as read. Each notice says who did what to which record and when, with the note's first line. Opening one marks it read and goes to the record (a task opens My tasks). The count refreshes on navigation, when the window regains focus, and every minute.
- **Preferences** (Settings, Notifications): mentions, assignments and followed records, each on or off, for you in this firm. Off means none are made.

### Task 40: The notifications table and what makes a notice (database)

- **Migration** `notifications`:
  - `notifications`: workspace, recipient, kind (`mention`, `assigned`, `team`, `task`, `activity`, `stage`), the record (object and id, none for a task with no record), the activity or task it's about, the stage it moved to (name kept as it was then), the actor, when it was made, and when it was read.
  - RLS: the recipient reads their own while they can see the record and the note or task is live; they may set `read_at` and nothing else. Only the triggers write.
  - Triggers (security definer) on activities, clients, matters, matter_team and tasks make the notices above.
  - `notification_preferences`: one row per member and firm, three switches, read and written by that member only; a missing row means all on.
- **Tests:** `packages/db/test/notifications.test.ts`. Each kind is made for the right person and not for the actor. A mention beats a follow. Walls hide a notice from someone off the matter, and the unread count drops with it, including when the matter is walled after the notice was made and when its reader leaves the team. A note on a person names the person. Another firm sees nothing. Only `read_at` can change. A preference turned off makes none; no one writes one into another firm or changes or deletes a colleague's.

### Task 41: Reading and marking notices (server)

- `server/notifications.ts`: `inbox({ unread, after })` pages the viewer's notices grouped as above, newest first, with names and the note's first line read live. Each notice carries its group's key. `unreadCount()` counts groups.
- Route `GET /api/notifications` serves both to the panel, with `next`, an opaque cursor for the page after; it refuses another site (403) and a cursor that isn't one (400). The actions `markRead(key)`, `markUnread(key)`, `markAllRead({ shown, after })` and `savePreference(...)`. A session that has run out goes to sign-in.
- **Tests (PGlite, the seeded firm):** a mention from Sam reaches Dana, grouped, then read. Priya sees Sam's mention on a matter she's on, and not the one on Ridgeway's walled matter. A bulk assignment of 3 clients reads as one notice, and one of 1,001 is marked read by opening it. Two tasks in one change are one notice. Show older finds a notice made at the same moment as the last one shown. Bulk notes on followed records open the plain list. Mark all as read leaves a newer notice unread and reads the pages not yet shown. Another site, a bad cursor and a bad key are refused. An expired session goes to sign-in.

### Task 42: Notifications in the rail

- `components/shell/notifications.tsx`: the rail row with its count (99+ past 99), and the panel: Unread and All, Mark all as read, each notice as a link that marks it read, an empty state ("You're all caught up").
- **Tests (jsdom):** the count, the two tabs, opening a notice marks it read and goes to its record, a count asked for before that can't put the old number back, Show older asks by the cursor, and Mark all as read. Keyboard: arrows move through the list and Enter opens.

### Task 43: Settings, Notifications

- A settings page with the three switches and what each covers, saved as they're flipped.
- **Tests:** a switch saves, and a member sees only their own.

## Slice 7, second pull request: shortcuts and the return path (Tasks 44 and 45)

What a lawyer moving fast through the lists needs: every shortcut in one place, and Back that returns to the list as they left it. The phone layout and sorting by a custom property come in the next pull request.

### Calls made for this pull request

- **`?` opens Keyboard shortcuts anywhere**, except while typing in a field, as in HubSpot, Linear and Gmail. It's also in the account menu. One list in the code (`components/shell/shortcuts.ts`) is what the sheet shows, so the sheet can't drift from the keys. The group for the page you're on comes first (a list, the board), then Anywhere. ⌘ shows as Ctrl off a Mac.
- **What Back already does.** Next 16 (`cacheComponents`) keeps the last 3 pages in React's `<Activity>`. Back shows the list with its filters, view, page and selection as they were, and a record opened from it doesn't reload the list.
- **What it didn't:**
  - **Scroll.** The table scrolls inside its own box, and a hidden box loses its place. The table now keeps its place while hidden and goes back to it when shown.
  - **A fresh visit kept the old selection.** Coming back by the rail or a link (not Back) kept rows selected from before, with Delete one click away. A fresh visit now starts with nothing selected and the table at the top. Back still restores both. Next's `useRouter().bfcacheId` tells the two apart: it changes on a fresh visit and stays on Back.
- **The board keeps its place too**, across its columns, by the same rule.
- **Review leftovers:**
  - The rail's unread count isn't asked for when no one is signed in (#26's re-review, N1).
  - Advanced filters (#52's review): a group whose only conditions are hidden (on archived properties) isn't drawn as an empty card. They filter nothing, and the address keeps them. The 10-condition cap still counts hidden conditions, because the address keeps at most 10 a group, hidden ones too. An 11th shown condition would be dropped without a word. Instead, the group says what takes the room: "1 more condition is on an archived property and filters nothing."

### Task 44: Keyboard shortcuts

- `components/shell/shortcuts.ts`: `SHORTCUTS`, each group with where it applies and its keys; `components/shell/shortcuts-dialog.tsx` shows them. The shell opens it on `?`, and the account menu has Keyboard shortcuts.
- **Tests (jsdom):** `?` opens it, listing every group; `?` typed in a field doesn't; on a list, Lists comes first; Ctrl shows off a Mac; the account menu opens it.

### Task 45: The return path

- `components/crm/kept-scroll.ts`: `useKeptScroll(ref)` keeps a scroller's place across a hide and show of the same visit. The index table and the board use it. `IndexStateProvider` lets go of the selection when `bfcacheId` changes.
- **Tests (jsdom, with React's `<Activity>`):** the table hidden and shown again returns to where it was scrolled; a new visit starts at the top. The selection stays across a hide and show and is gone after a new visit. The board keeps its place across its columns. The unread count isn't asked for without a member. A hidden-only group isn't drawn, and a group says when hidden conditions take room.

## Slice 7, third pull request: the phone layout and sorting by a custom property (Tasks 46 and 47)

A lawyer between hearings opens Clients on a phone: a list they can search, with their tabs, and a record that leads with what's going on. Back at a desk, a firm's own properties sort like any other column.

### Calls made for this pull request

- **A phone is the window, not the pane.** The list turns into a phone list when the window is narrower than 640 pixels. The preview taking half a laptop's window keeps the table and its checkboxes.
- **The phone list is HubSpot's mobile list:** each row is the name and, under it, two facts that say who it is (a client's status and attorney; a person's title and client; a matter's number and client). A row is 56 pixels tall, enough for a thumb, and opens the record when tapped. There are no checkboxes or Preview: bulk work and the side panel wait for a wider screen. The header keeps Name, so the list still sorts.
- **Tabs and quick filters scroll sideways** in one row each, with the search above them. An edge fades while there's more past it, and the open tab is scrolled into view.
- **The record stacks with what's going on first.** Under 760 pixels a record reads: who they are with the quick actions, then the tabs (Overview first), then About, then the connected cards. The Spector brief that will lead Overview is Slice 6's, which needs the live model. The page's order is that same order at every width, so a screen reader hears the main content before the details. From 760 pixels the left column keeps who they are pinned at its top while About scrolls under it, so Note, Email and Call stay in reach.
- **A custom column sorts like the others.** Its header sorts, a second key comes with Shift, and a saved view or a link keeps it (`sort=properties.<key>`, kept by its shape as a custom filter is). The live property decides how it sorts. Text sorts folded, as names do. Numbers, money and dates sort by value and start newest or largest first, like Last activity. A choice sorts in its options' order, as Status does, and a person by their name. Empty values sort last either way. A sort on a property archived since sorts nothing until it's restored.
- **Review leftovers (#55):**
  - When every Advanced filters group is hidden, the empty Group 1 is still drawn, and Clear all is offered while the address holds conditions, so nothing is stuck.
  - The `?` and `/` keys check `isContentEditable`, which covers every editable element.

### Task 46: The phone layout

- Each index's name cell carries the row's two facts in `PhoneFacts` (`clientFacts`, `personFacts`, `matterFacts`), shown only under 640 pixels (`max-sm`), where `IndexTable` shows only the name column. `useOverflowEdges(ref)` marks a sideways scroller's edges for the fade (`edge-fade`). The view tabs and the quick filters (`FilterChips`) use it.
- `RecordFrame` takes `identity` and `details` in place of `side`. Its order is identity, main, details with the connected cards, and the connected cards' wide copy. From 760 pixels a grid places identity and details in the left column, with only the details scrolling.
- **Tests (jsdom):** the facts for each kind of row; a scroller's edges are marked only when there's more past them; `RecordFrame`, which the client, person and matter records all use, puts identity before the tabs and the tabs before the details and connected cards. A guard test fails any Tailwind class built by joining a variant onto a utility, which Tailwind can't see (the first cut of the grid did this and stacked at every width).

### Task 47: Sorting by a custom property

- core: `parseSort` keeps a `properties.<key>` token by its shape; `CustomSortKey`.
- server: `customOrderSql(q, viewer, object, sort)` gives each live custom key in the sort its order expression, by type. Clients, people and matters order by it.
- custom-index: a live custom column's header sorts (`first: desc` for number, money and date).
- **Tests:** core, a custom sort token kept by its shape, a bad one dropped, two keys at most. Server on PGlite, sorted by each type with empty values last, plus a choice in option order, a person by name, and an archived property's sort dropped. jsdom, a custom header sorts and Shift-click adds it second.

## Slice 7, fifth pull request: the checks by hand, keyboard only, and the wall (Task 49)

The two checks the acceptance list left open, done by hand as Dana, Sam and Priya on Marrow & Lisle, then kept as browser tests at Hale & Ortiz. Slice 6's AI lines stay out.

### What the checks found

- **The wall holds everywhere.** As Priya, nothing of the Ridgeway acquisition shows on any Clients or Matters page, search, preview, timeline, history, export (the whole list or picked rows), Docs' matter picker or notification. Its record and its client's record read "not found", like a missing one. Ridgeway Holdings has no other matter, so Priya can't see the client either. Dana and Sam see it, and only Dana sees the team-only Bellhaven lease renewal (she's on its team). Nothing to fix.
- **Every flow works by keyboard alone.** One fix: the import sheet's file input is visually hidden in its drop box, so Tab reached it with nothing to show where focus was. The box now shows the focus ring while the input has keyboard focus.
- Two things that looked like bugs and aren't: ArrowDown on a dropdown's last option stays there (ArrowUp goes back), and Space on a focused radio checks it.

### Task 49: The acceptance list by keyboard, and the wall

- `e2e/acceptance-support.ts`: `tabTo(page, target)` presses Tab until the target has focus; `arrowTo(page, target)` presses arrows in an open menu, list or radio group, turning back at the end of the list.
- `e2e/acceptance-list.spec.ts`: each flow runs by keyboard. Saving and sharing a view, the preview, Log call and Create task, the board's Move (refused, then allowed), the record's Mark cleared and Engagement, and the import with its dry run, file chooser and undo. A new test: Rachel walls Smith v. Jones from its file page by keyboard, and Marcus, off its team, finds nothing of it on the matter, the list, the board or Smith Dental's record. The test opens it to the firm again for the tests after it.
- The tests get 3 minutes each, because tabbing takes longer than clicking.

## Slice 8: Status and follow-through (Tasks 50 to 54)

From the master reference, pages 76 (X3, the case readiness dashboard), 81 (R32, answering a status call), 99 (a sent request and an open promise), 105 (ideas A, "What are we waiting for?", and B, "What did we promise this client?") and 110 (one request, one history, several proofs). A lawyer asked "where are we on this?" answers from one pane, and the firm stops losing what it's waiting for and what it promised. Completing a task, getting the result and telling the client are three separate things, and Spector keeps them apart.

Practice-neutral: nothing here assumes injury, litigation or any other practice. Entry is by hand only. The AI drafts and matching in those pages wait for the live model, like Slice 6.

### Calls made for this slice

- **The status pane** sits at the top of a matter's Overview and answers five questions:
  - **Last meaningful change:** the newest note, call, meeting, finished task, stage move, delivered update, or waiting item part received, with who and when. It links to that item.
  - **Waiting on:** the count of the matter's open waiting items, plus how many are partly satisfied. It links to the waiting list, filtered to the matter.
  - **Needs attorney review:** the count of waiting item parts received but not yet accepted, plus client updates held for an attorney's approval. It links to those rows.
  - **Next action:** the matter's open task due soonest (undated tasks last), with its assignee. It links to the task in My tasks.
  - **Last verified client contact:** the date of the newest connected call or confirmed delivery on the matter or the client. A confirmed delivery is a delivered client update, or advice or a client message from Firm operations' release approval (20261224003710) whose hand-off someone confirmed arrived. A filing goes to a court, so it never counts. It links to that item.
- **Unknown, not zero.** A count is a number only when its data lives in Spector. Last contact with nothing logged reads "Unknown", never "Never". Email isn't connected (Phase 3), so the pane says "From logged calls and confirmed deliveries. Email isn't connected." The same goes for a source a later phase connects: until then, it isn't counted.
- **What counts as contact.** Only a logged call with the outcome Connected, or a client update marked Delivered, moves the date. A draft, a sent update not yet confirmed, a failed send, a voicemail, a meeting note and a task don't. The database works the date out from those rows, and nothing can set it by hand. Meetings are left out because the rule names only calls and deliveries. If the firm wants a client meeting to count, it's one line in the view.
- **Client updates** are a new record: what the firm told the client (or will), on a matter or the whole client. Each has a channel (email, letter, portal, text message, other), the words sent and a status: draft, held for attorney review, sent, delivered or failed. Failed keeps its reason and stays on view, and a failed update can be sent again. Only an attorney, admin or owner approves a held update. Held once, it waits for one of them in draft too, where anyone who can open it may change it (`held_at`, migration `20261228001041_held_updates.sql`). A delivered update can't go back to draft. The record and the timeline both show them.
- **The waiting list** is firm-wide, under Clients (`/clients/waiting`), next to My tasks. Each item has a matter (required), the task it follows if any, what's expected (the expected result), from whom (the counterparty, free text so it fits any practice), the proof required to close it, an owner, a backup (another member), a review date and its parts. An item has one part or more: "Medical records and the bill" is two parts. A part is received with a note on what came back, and then accepted or sent back by an attorney. The item reads Open, Partly satisfied or Satisfied from its parts, or Cancelled. Finishing the task an item follows never closes the item: sending the request isn't getting the result.
  - Tabs: Needs attention (the review date has passed, or a part is waiting for review), Mine (I own it or back it up), All open, Closed. Filters: matter, owner and counterparty.
  - Only exceptions are loud. A review date in the past shows in red, and a part waiting for review shows in amber. Everything else is a quiet row.
- **Promises** are what the firm told a client it would do and by when ("We'll update you Friday"). They're kept apart from tasks, on the client (client-wide) or a matter. Each has the words promised, to whom, a due date, an owner, and where it was promised (a call, a meeting, an email or a letter, free text). A promise is kept or missed by hand. Keeping one can point at the delivered update that kept it. A promise comes due even when nothing new has happened: the pane, the client record and the waiting list's Promises tab show what's due this week.
- **Notes are client-wide or matter-specific.** The note, call and meeting sheets already ask "About": the client, or one of its matters. A note can be marked **Offer**, **Medical** or **Strategy**: settlement offers, health details and case strategy. A marked note must be about a matter, can't be moved to another matter later, and shows only on its own matter's timeline, never on the client's, a person's or another matter's. The database enforces all three. Practice-neutral: "Medical" covers any health detail, in any practice.
- **Walls decide everything.** A waiting item, promise or update on a walled matter is invisible to someone off the team, in the list, the counts and the pane. A client-wide promise or update follows the client's visibility. A count never includes a row its reader can't open.

### Review focus (Slice 8)

1. **Contact can't be faked.** No path (insert, update, a status change back and forth, a deleted call) leaves a last-contact date that doesn't match a connected call or a delivered update the reader can see.
2. **Counts match their rows.** Every number in the pane equals the rows its link opens, for Dana, Sam and Priya. Priya's counts on a matter she's walled off from: none, because she can't open the matter.
3. **Marked notes never cross matters,** including on the client timeline, and including through an edit that tries to change the matter or clear the matter.
4. **Partly satisfied:** a part received doesn't satisfy the item until every part is accepted. A part sent back opens again.

### Task 50: Follow-through in the database

- **Migration** `follow_through`:
  - `client_updates`: workspace, client (required), matter (optional), channel, body, status (`draft`, `held`, `sent`, `delivered`, `failed`), `sent_at`, `delivered_at`, `failed_reason`, `approved_by`/`approved_at`, created by and when, `deleted_at`. Checks: `delivered_at` only with `delivered`; `failed_reason` only with `failed`; the matter belongs to the client. A trigger allows only these moves: draft↔held, held→draft (approved by an attorney, admin or owner)→sent, draft→sent (when the firm doesn't hold updates), sent→delivered, sent→failed, failed→sent. `delivered` is final.
  - `waiting_items`: workspace, matter (required), task (optional, same matter), `expected_result`, `counterparty`, `proof_required`, `owner_id`, `backup_id` (a member, not the owner), `review_on` (date), `cancelled_at`, created by and when, `deleted_at`.
  - `waiting_item_parts`: item, label, `received_at`/`received_by`/`received_note`, `review` (`pending`, `accepted`, `returned`), `reviewed_by`/`reviewed_at`/`review_note`. Only an attorney, admin or owner accepts or returns a part. Returning a part clears its receipt.
  - `promises`: workspace, client (required), matter (optional), `words`, `audience` (a person at the client, optional), `due_on`, `owner_id`, `source` (free text), `status` (`open`, `kept`, `missed`), `kept_update_id` (a delivered update on the same client), resolved by and when, `deleted_at`.
  - `activities.marked` (`offer`, `medical`, `strategy`, or null): a check that a marked activity has a matter; a trigger that refuses changing a marked activity's matter. The newest `public.timeline` is replaced so marked activities show only when the target is their matter.
  - `matter_follow_through` (a security-invoker view; `matter_status` is already the name of the matter's status type): one row per matter, with the five answers and the ids each one links to, read through the same walls as the matter.
  - RLS on all four tables: read follows `private.can_read_matter` for a matter row and the client's visibility for a client-wide one; write is any member who can read it, except the attorney-only moves above, which the triggers check.
- **Tests:** `packages/db/test/follow-through.test.ts`: each table's walls for Dana, Sam and Priya, and another firm; the update status machine (every allowed and refused move; a paralegal can't approve); last contact moves for a connected call and a delivered update, and not for a draft, a held, sent or failed update, a voicemail or a meeting, and falls back when the call is deleted; parts make an item Open, Partly satisfied and Satisfied, and a returned part reopens it; a paralegal can't accept a part; marked notes need a matter, can't move, and stay off the client timeline; the pane's counts equal their rows.

### Task 51: Reading and writing (server)

- `server/crm/follow-through.ts`: `matterStatus(matterId)`, `waitingList({ tab, matter, owner, counterparty, page })`, `promisesFor(record)`, `updatesFor(record)`, and the actions `createWaitingItem`, `receivePart`, `reviewPart`, `cancelWaitingItem`, `createPromise`, `resolvePromise`, `createUpdate`, `moveUpdate`, each checked with zod, and each answering a refusal in plain words ("Only an attorney can accept a part.").
- **Tests (PGlite, the seeded firm):** the pane for a matter with each answer and with none (Unknown last contact); the list's tabs and filters; Priya sees nothing of Ridgeway's items; every refusal comes back as words, not an error.

### Task 52: The status pane

- `components/crm/follow-through.tsx` (`StatusPane`) at the top of the matter's Overview: five rows, each a link to its rows. Unknown reads "Unknown" with the source line. Add buttons for a waiting item, a promise and a client update open their sheets.
- **Tests (jsdom):** each row and its link; Unknown; counts; the sheets open and close by keyboard.

### Task 53: The waiting list

- `/clients/waiting` (`components/crm/waiting-list.tsx`): the tabs, and the matter filter the pane's links set (`?matter=`, `?review=1`). The item sheet adds an item with its parts. Received, Accept and Send back on each part; Cancel item in its menu. The Clients switcher gains Waiting on, after My tasks.
- **Left for later:** owner and counterparty filters, and editing an item's parts after it's made.
- **Tests (jsdom):** a part received and accepted, Partly satisfied, a paralegal sees no Accept, the empty states.

### Task 54: Promises, updates and marked notes on the records

- The matter's Overview gains Promised to the client and Client updates under Waiting on. A promise or an update can be about the matter or the whole client. An update's status moves by its menu (Hold for attorney review, Approve and mark sent, Mark sent, Confirm delivered, Mark failed with a reason, Send again). Keeping a promise can pick a delivered update. The note, call and meeting sheets gain "Mark as" (Not marked, Offer, Medical, Strategy), shown only when About is a matter. A marked note can't change its matter or lose its mark, and its card shows the mark.
- **Left for later:** a Promises and Updates card on the client record, for client-wide ones made from a matter. They count toward each of the client's matters' last contact now.
- **Tests (jsdom):** the cards, the status menu shows only the allowed moves, Mark as hides for a client-wide note.
- **Browser test:** `e2e/local-follow-through.spec.ts` on local mode's seeded firm: a waiting item in two parts, one received and accepted (Partly satisfied, counted in the pane), and a client update confirmed delivered that becomes the last verified client contact. The same story runs in the server test (`server/crm/follow-through.test.ts`).
- **Migration** renamed `20261224005510_follow_through.sql` when it was rebased on main (Dec 22). Its `public.timeline` is now built on M7's (`20261224005070_meeting_events.sql`), so meetings stay on the timeline.

---

## Slice 6: AI in Clients

The owner's plan has eight features. Each follows [ai-slices.md](ai-slices.md), behind its own switch, and the AI owner reviews each pull request. They ship in five parts:

- [x] **6a. The Spector brief** (`clients-brief`, `clients/ai-brief`)
- [x] **6b. Log from notes** (`clients-log`, `clients/ai-log`)
- [x] **6c. Smart fill** (`clients-paste`, `clients/ai-fill`)
- [x] **6d. Draft a follow-up** (`clients-follow-up`) **and Next step** (`clients-next-step`, both `clients/ai-follow-up`)
- [x] **6e. Filters in words** (`clients-filters`), which build filters that are shown and can be changed, **and Cleanup** (`clients-cleanup`, both `clients/ai-filters`): duplicates, companies written two ways and missing roles, proposed in Data quality. Nothing merges by itself.

### Task 55: The Spector brief

- **What it is:** at the top of a client's and a matter's Overview, three to five sentences: what's next, what's waiting and on whom, and what changed since the last contact. Each links to the record it's from.
- **Made when it's asked for,** never as a page opens, and kept in the tab's memory alone. A client who declined AI use has none. One with nothing on file but who they are is told so, and that uses none of the person's questions for the day.
- **What it reads** (`server/ai/records.ts`): the shared reader, which now also reads what the firm is waiting for, its promises to the client and its client updates, for every product. Those that are settled are read for 30 days. An update that hasn't gone out says so in its own words.
- **The last contact** (`server/crm/brief.ts`) is worked out in code, by the matter page's own rule: a call that connected, an update that was delivered, or a message that arrived. It's given as a record, so that its day can be checked.
- **What code decides** (`packages/brain/src/features/clients/brief.ts`): a sentence that names no record is left out and counted, and a figure or a day that isn't in its records is marked. Nothing is said to have changed when no contact is on file, or when all it rests on is from before the contact.
- **Ask in chat** opens a chat with the record in it, as the Chat button does. There's no second question box.
- **Tests:** the call (18), the reader (5 new), the route (13: walls, a declined client, billing, the day's limit), the card in each state (11), the eval's cases (10) and their scoring, and `e2e/local-client-brief.spec.ts`.

### Task 56: Log from notes

- **What it is:** in Log call and Log meeting, once something is typed, "Tidy with Spector" writes the notes out and lists the tasks and the changes to what's on file that they hold. What was typed stays one press away, both can be edited, and the one showing is the one saved.
- **Nothing is saved until the call is logged,** and then all of it at once, or none of it (`logWithParts` in `clients/activity-actions.ts`). A part that can't be saved says why on its own row. A line beside the button names what goes with the call, in case the parts are out of sight.
- **What starts ticked:** tasks, and a change that fills something empty. One that would replace a value doesn't, nor does one the notes give two answers for, nor an amount of money (a firm's own property can be a fee).
- **What may change** is a list in code (`FACTS` in `server/crm/log-notes.ts`): the facts someone says on a call, and the firm's own properties. Never AI use, a status or a stage, who is responsible or who can open a record, nor rates and billing. A new built-in property isn't on it until it's added there. The save checks the same list.
- **What code decides** (`packages/brain/src/features/clients/log.ts`, `features/fields.ts`, `core/src/ai-fields.ts`): a sentence that rests on no line is dropped. A figure that wasn't typed is marked, and so are figures, lines and @mentions of the notes that didn't make it. A new value is read out of the words themselves, by how its type is written, and checked as if it had been typed on the record. A task's day is worked out from the day of the call.
- **A client who declined AI use** has no button, and the route stops too, also when the person on the call is a contact of another client who declined.
- **Shared with other products:** `features/noted-tasks.ts` (Meetings' own rules, moved and not changed) and the filled-in fields, which Smart fill uses next.
- **Tests:** the values (`core/src/ai-fields.test.ts`), the call and the fields (`packages/brain`), the route and the save (`server/crm/log-notes.test.ts`, 10), the sheet (`components/crm/log-tidy.test.tsx`, 20), the eval's cases (11) and their scoring, and `e2e/local-log-notes.spec.ts`.

### Task 57: Smart fill

- **What it is:** Create client, Create person and Import can start from something pasted: an email signature, a letterhead, an engagement letter or a list of contacts. In a form, each value shows the words it's from, and stays marked until someone presses Looks right, chooses another or types over it. Sent with values nobody has looked at, the form stops once and names them, together with the conflict check's own stop.
- **What a person typed is never replaced,** even while the text is being read. What was pasted is offered under it. Undo takes back only what was filled in.
- **What the form has no box for** (an address, a website, the firm's own properties) is listed under it, and saved in the same transaction as the client or the person (`saveExtras` in `server/crm/paste.ts`). When one can't be saved, nobody is made.
- **Import** lists everyone in the text, and nobody is ticked until a person ticks them. Those ticked go on to the same Review as a file's rows, and Import history calls the run "Pasted text". A person's next file isn't matched to those columns.
- **What may be filled in** is a list in code (`FACTS` in `server/crm/paste.ts`), and the save checks it again. Never AI use, a status, who is responsible or who can open a record. Nor any amount of money, the firm's own properties included: in a letter that's most often a fee.
- **What code decides** (`packages/brain/src/features/clients/paste.ts`): each value is read out of the words the model copied, by `features/fields.ts`. An address over several lines becomes one. The firm itself and its people are left out, by name or email, since their letterhead is on most of what's pasted.
- **A client who declined AI use:** nothing can be pasted when adding a person to them. A text that names them, by any name they go by, their website, or an email of theirs or of a contact, isn't read, and the refusal says who. That's looked up as the person asking (`server/ai/consent.ts`), so nobody is told of a client they can't open.
- **Tests:** the reading (`packages/brain`, 10), the route and the saves (`server/crm/paste.test.ts`, 10), the forms and Import (`components/crm/paste-fill.test.tsx`, 9), the eval's cases (12), each run through the feature's own call, with their scoring, and `e2e/local-smart-fill.spec.ts`.

### Task 58: Draft a follow-up and Next step

- **Draft a follow-up:** Email, on a client's or a person's page, opens a sheet to write in. "Draft it" writes what follows the latest call, meeting or note, with its subject. The message goes to the person's own mail app, or is copied, and they send it there: Spector sends nothing and keeps nothing. Where Spector can't draft (its switch is off, the client declined AI use, or the person can only view the client), Email is as it was before.
- **Words someone typed are never replaced,** even while the draft is being written: it waits to be put in.
- **What it's written from** (`server/crm/follow-up.ts`): the latest activity, whose notes are the firm's, and what the client may see of their own file, through the shared reader's `clientReads`. Of that, the matter and the agreements and invoices they've been given. The last two updates that went to them are there for their tone. A pinned note isn't what happened last, and one marked as an offer, medical or strategy is never written from, which is said when it's the newest.
- **What code decides** (`packages/brain/src/features/clients/follow-up.ts`): the model names the lines that read as the firm's own, and a paragraph that rests on one is dropped. So is a paragraph with a date, an amount or a quotation that what it rests on doesn't have, because a mark beside the draft isn't sent with it. The sheet lists the lines kept out and the figures taken out. The greeting and the sign-off are code's.
- **Next step:** a matter past its stage's limit offers one on its page, in its preview and on its card on the board. It's one task and the reason, with the records that rests on. "Add as a task" makes it the person's own task in one press, with Undo, and "Change it first" opens it as a new task. When an open task already is that step, it says which and offers none.
- **Where the matter stands** is worked out in code and given as a record: its stage and since when, the stage after it, and what the matter still needs to move there.
- **Tests:** the two calls (`packages/brain`, 27), the reads and the routes (`server/crm/follow-up.test.ts`, 22), the sheet and the card (`components/crm/email-action.test.tsx`, 15, and `next-step.test.tsx`, 11), the evals' cases (17), each run through the feature's own call, with their scoring, and `e2e/local-follow-up.spec.ts`.

### Task 59: Filters in words

- **What it is:** the search box of Clients, People and Matters also takes what the list should show ("my leads we haven't spoken to in 60 days"). Under three words or more it offers "Make filters from this" (⌘↵). Typing a name searches as it always did, and nothing is asked until someone presses.
- **What comes back is the list's own filters,** as chips or in Advanced filters, where a person would have put them. A line under them says whose words they're from, what of it wasn't used, and what the filters leave out (a client with no activity at all isn't "quiet for 60 days"). Undo puts the list and the words back.
- **What Spector is given** (`server/crm/filter-words.ts`): the words, and what the list can be filtered by, with the firm's own practice areas, people, segments and properties by name. None of the firm's records.
- **What code decides** (`packages/brain/src/features/clients/filters.ts`): a condition is kept only if the list would take it from a person, with values that exist at the firm. One whose words weren't typed is dropped, and one that can't be used is said to be left out. So is any part of what was typed that no filter covers, whether or not the model said so. `packages/core/src/crm/filter-words.ts` places them: they take the place of filters on the same property and leave the others on, and when there's no room it says so.
- **Words that name a client who declined AI use** aren't read, and the box says to search for the name instead.
- **Tests:** placing (`packages/core`, 7), the call (`packages/brain`, 22), the route (`server/crm/filter-words.test.ts`, 6), the box (`components/crm/filter-words.test.tsx`, 11), the evals' 23 cases, each run through the feature's own call, with their scoring, and `e2e/local-filter-words.spec.ts`.

### Task 60: Cleanup

- **What it is:** a tab in Data quality with one button, "Look for more to fix". It proposes the same client or person on file twice, a person's Company written another way than their client's name, and the role a job title points to. Each says why.
- **Nothing changes by looking.** A pair opens in the merge sheet that Manage duplicates uses, or is marked as not duplicates. A company or a role is saved as an edit, with Undo, and is refused if the record has changed since. What the firm dismisses stays dismissed, in the same tables as the page's other lists.
- **Code picks what is read** (`packages/core/src/crm/cleanup.ts`, `server/crm/cleanup.ts`): names a letter or two apart, in another order, cut short or as initials, and two of one last name at one client. Up to 25 pairs, 25 companies and 25 titles go at once, and "Look through more" reads the next ones. Job titles go without whose they are.
- **Left out:** clients who declined AI use, with the people at theirs and on their matters, and any record whose name, company, job, email or website names one. Records whoever asks can't open or can only view. Pairs Manage duplicates already lists, and two people at two clients, who can't be merged.
- **What code decides of the answer** (`packages/brain/src/features/clients/cleanup.ts`): the model answers by number, so it can only name what it was given. A reason with a date, a number or a quotation that isn't on file gives way to code's own words for how the names look alike. So does one that says the two share an email, a phone number, a website, an address or a job when they don't.
- **Tests:** the look-alikes (`packages/core`, 28, with five thousand names among them), the call (`packages/brain`, 8), the reads and the route (`server/crm/cleanup.test.ts`, 13), the tab (`components/crm/cleanup.test.tsx`, 11), the evals' 12 sets of look-alikes, each run through the feature's own call, with their scoring, and `e2e/local-cleanup.spec.ts`.

## Large imports and the conflict search (2026-12-29)

- **What was slow:** Postgres runs a comparison like `like` or `lower()` only after row-level security has said who can open each record. So a new client's conflict search asked that of every name in the firm, and so did the check that its name isn't taken. An import does both for each new client.
- **The search** (`20261228001572_quick_conflict_search.sql`) compares the names first and puts what matches in order. It then asks who may open each record, from the top, until it has the fifty it shows. Those are read under the reader's own rules, as before. The function that compares names past the walls refuses a member who calls it.
- **A taken name** goes by the stored folded name first, which an index answers. A name with an "å" or a Turkish "İ" is compared the old way, since each can be written in two ways that fold differently.
- **Too much at once:** when an import runs out of time, nothing is saved and the import says to split it.
- **Times** on CI's Postgres, for new clients into a firm of 4,000 names: 250 took 129.7 s before and 4.4 s now, 500 took 246.9 s and 8.6 s. Now 1,000 take 19.1 s and 5,000 take 113.6 s.
- **Tests:** `packages/db/test/quick-conflict-search.test.ts` runs the old search and the new one side by side for five kinds of reader, and `server/crm/imports.test.ts` covers the message.
