# M4: Docs (Google Docs) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status (2026-12-07).** Docs was first built on a long-lived branch and is being rebuilt on `main`'s own foundation, in small pull requests that each pass `main`'s CI.
>
> - **PR 1 (`docs/foundation`, which brings this file):** the database (Task 1, with Task 9's page setup in the same squashed migration), Docs' pure code in `@spector/core/docs` (Task 2, and the pure parts of Tasks 7 and 9) and the pure seed (Task 3's `generateDocs` and `STARTER_TEMPLATES`).
> - **PR 2 (`docs/home-and-editor`):** the data layer in `apps/web/src/server/docs/`, the screens (Tasks 4 to 7, and Task 9's page setup dialog and ruler) and their end-to-end tests. Until it merges, `/docs` on `main` is still the module placeholder (`ModuleView`).
>
> Each rebuilt task below names its pull request and describes what was built, with paths, names and the database as they are on `main`. Slice 2 is on `main` (PRs 3 to 7). Slice 3's tasks are below, one pull request each; Slices 4 to 9 are still to build. Where this plan and `main`'s code or `CLAUDE.md` disagree, `main` wins.

**Goal:** Docs becomes Spector's own Google Docs, filed by client and matter: a home that starts and finds documents, and an editor with Google Docs' chrome, legal formatting, comments, Suggesting mode, version history, templates with merge fields, Word and PDF, and Spector working in the document as a careful colleague whose every change is a suggestion.

**Architecture:** One squashed migration (`20261222000000_documents.sql`) adds documents, per-person document state and templates; later migrations, each numbered after the newest on `origin/main`, add locks, then comments, suggestions, versions, shares and clauses, each with RLS and a PGlite test. A document's body is Tiptap 3 (ProseMirror) JSON in `documents.content`, with its plain text in `documents.body_text` for search; Yjs arrives with co-editing in Phase 4, so nothing here may assume a second live editor. Pure logic (home query, recents groups, text extraction, outline, numbering, merge fields, diffs) lives in `packages/core/src/docs/` with Vitest tests, and is imported from `@spector/core/docs`, never from the package root, so Docs' generic names (`doc`, `para`, `Platform`, `shortcut`…) can't collide with another module's. Pages are server components that read security-invoker views through `main`'s data layer (`apps/web/src/server/sql.ts`, with the loaders and actions in `apps/web/src/server/docs/`); the editor and its chrome are client components in `apps/web/src/components/docs/`.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Tiptap 3 (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit` and MIT extensions only), Postgres 17 (PGlite locally, Supabase in CI) behind `@spector/db`'s `Queryable`, Vitest, Playwright with axe.

**Spec:** the "Docs, Spector's own Google Docs" blueprint in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) (Module blueprints tab), and M4's row in `docs/PLAN.md` §6. The blueprint's lists are restated in each task brief, so a task can be built from this file alone.

## Global constraints

- Look: white and blue, black only for text, corners 2 to 6px, the product logos as one suite. Use the tokens in `apps/web/src/app/(paper)/globals.css` and the components in `@/components/ui`. The editor keeps Google Docs' chrome in Google Docs' places; the page is white on the app's neutral canvas.
- A module opens on its own working surface. A new firm sees the Docs home with its template strip and "No documents yet" with Blank and Draft with AI. Never a redirect to chat.
- Every document belongs to a client, and to one of that client's matters when it has one. It appears on that record.
- Database changes are new files in `supabase/migrations/`, never edits to applied ones. `20261222000000_documents.sql` is the one squashed migration for Slice 1 and Slice 2's page setup. Each later Docs migration is numbered after the newest file on `origin/main`, and renamed if main gains a newer one before it merges. New SQL functions are named `document_…`, `doc_…` or `template_…`. Every new table gets RLS (a wall-aware policy, see Task 1) and a test in `packages/db/test/`. `main` has no generated database types file.
- Tiptap's MIT packages only. No Tiptap Pro, Cloud or licensed extensions: comments, suggestions and versions are built here.
- Synthetic data only: `.example` domains, phone numbers in the fictional 555-0100 to 555-0199 range.
- Every AI feature runs through the gateway in `@spector/brain`, appears in the AI work log with its cost, reads only what the asker may see, and arrives as a suggestion credited to Spector and the person who asked. Nothing is saved until a person accepts it.
- axe reports no violations, and every menu, toolbar and flow works by keyboard alone.
- Copy: sentence case, plain verbs, the same name for an action from button to toast ("Make a copy" → "Copy made").
- Read the relevant guide in `node_modules/next/dist/docs/` (under `apps/web`) before writing Next code. Pages keep instant navigation: a static frame, dynamic data inside `<Suspense>` with skeletons the shape of the content.
- Every branch starts from `main` and comes back as a pull request to `main`; nothing is pushed to `main`. Data goes through `main`'s layer only: `asViewer`, `tryAsViewer`, `rows`, `row` and `call` from `apps/web/src/server/sql.ts`, with `Queryable` from `@spector/db`, zod at action boundaries, and `main`'s loader pattern (`unstable_rethrow`, `console.error("[spector] …")`, `notFound()`). No supabase-js for data.
- Names follow `main`: `@spector/*` imports, `spector:docs:*` storage keys, `spector:docs-command` and `spector:docs-zoom` events, `[spector]` log prefixes, template `source 'spector'`. The product is Spector in code and copy alike (the owner's call, 2026-12-07): where the first build's screens named the product, Docs' copy says Spector, as in the gallery's "From Spector".
- Files `main`'s build owns are changed only where a task names them, in small additive edits, each listed in the pull request description: `packages/core/package.json` (the `./docs` export), `packages/db/src/seed.ts`, `components/crm/client-record.tsx`, `components/crm/matter-record.tsx`, `components/shell/command-palette.tsx`, `apps/web/package.json` with `pnpm-lock.yaml`, and `apps/web/playwright.config.ts`.
- End-to-end tests (Playwright, `apps/web/e2e/docs-*.spec.ts`, helpers in `e2e/docs-support.ts`) run in `main`'s local mode: the specs click "Sign in as <person>" on a per-run data directory (`SPECTOR_DATA_DIR`) and create their data through the UI or a dev-only, local-only route. The seeded people on `main` are Dana (owner), Sam (attorney) and Priya (paralegal, walled off the Ridgeway acquisition) at Marrow & Lisle LLP. Hale & Ortiz LLP is the pure seed's firm (Task 3) and arrives with its writer. `main`'s CI doesn't run e2e, so the Docs specs are run by hand before each pull request.
- Before a pull request: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm build`, `pnpm --filter @spector/db test:postgres` and `supabase db lint --local --level error --fail-on error`.

## Review focus

1. **A stale save** (the same document open in two tabs, or a save that lands after a newer one): it never overwrites newer text. The older tab says the document changed and offers Reload. Pinned by `document_save` tests in Task 1 and the two-tab e2e in Task 5.
2. **Leaving right after typing** (closing the tab, Back, or a sidebar link within the save delay): the last keystrokes are saved, or the browser asks before leaving. Pinned by the e2e in Task 5.
3. **Titles people actually type** (empty, only spaces, 300 characters, `<b>`, emoji, `Smith v. Jones — draft (2)`): empty becomes "Untitled document", long titles are cut at 200 characters, and markup stays text. Pinned in Tasks 1 and 5.
4. **The firm's time zone in recents** (a document opened at 11:30 pm New York time yesterday is under Yesterday, not Today): pinned by `recentGroup` tests in Task 2.
5. **Filing across clients, firms and walls** (moving a document to another client's matter, to another firm's matter by a hand-made request, or onto a matter the person is walled off from): moving to a matter also moves the document to that matter's client; a matter or client the person can't read fails exactly as a missing one does (SQLSTATE 23503). Pinned in Task 1.
6. **Walls** (a document on a matter the person is walled off from, or a team matter they aren't on): it isn't in the Docs home, search, records or the audit trail for that person, every `document_*` call on it fails as "not found" (P0002), never as "forbidden", and no audit line they can read names a client or matter behind the wall. Pinned in `documents-walls.test.ts` (the index, reads, every call, template counts and audit lines, for the walled matter and a team matter); the screens' side by the Docs e2e in PR 2.

---

## Slices

M4 is extra-large, so it ships in nine slices. Each ends with working software, green tests and a local commit. This document details the slices built so far; the rest are outlined and get their tasks when they start.

| Slice                                                | What you can do at the end                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Documents and the Docs home** (rebuilt on main) | Open Docs in the seeded firm: start a blank document or one from a starter template, find documents in recents (grouped, filtered, sorted, list or grid), rename, move, copy, remove and restore them, write in a first editor that saves itself, and see each document on its client and matter |
| 2. The editor's chrome                               | Google Docs' menus, toolbar and shortcuts; the ruler and page setup; the outline; word count; find and replace; paste without formatting; the shortcut list; @ chips; one editor at a time with Ask to edit; offline saving                                                                      |
| 3. Legal formatting                                  | Styles and headings, legal numbering (1.1, (a), (i)) that renumbers itself, tables, footnotes, headers and footers, page numbers, a table of contents, spelling with a legal dictionary and the firm's words, and a 300-page agreement that types without lag                                    |
| 4. Comments and Suggesting                           | Comment cards beside the text with replies, Resolve and reactions; @mentions that notify and assignment; the comment list; Suggesting mode with authors, accepted or rejected one at a time or all at once; Viewing mode; the phone layout for reading, commenting and accepting                 |
| 5. Versions and sharing                              | Every change kept; name a version, compare two, restore one; Share with the matter team by default and colleagues as viewers, commenters or editors                                                                                                                                              |
| 6. Templates and clauses                             | The template gallery; merge fields that fill from the client and matter; any document saved as a template with its fields marked; firm templates approved before use; the clause library, inserted with its numbering intact                                                                     |
| 7. Word, PDF and print                               | Open a .docx with its formatting, download as .docx, print, and download as PDF                                                                                                                                                                                                                  |
| 8. AI in Docs                                        | The assistant panel (ask, summarize, defined terms, list dates, compare versions, translate), the selection menu, Help me write, Smart fill and Draft with AI, each through the gateway                                                                                                          |
| 9. Acceptance                                        | The side-by-side review against Google Docs, keyboard and screen reader passes, the phone layout, and the acceptance list below as Playwright tests                                                                                                                                              |

### Calls made where the blueprint is silent

- **A document belongs to a client, and optionally to one of its matters.** `client_id` is required; a `matter_id` must belong to that client, and setting one sets the client. Documents about a prospect with no matter yet still have a home.
- **Starting a document asks where to file it.** Blank and a template open a small "File it under" dialog (client or matter, the last choice remembered, prefilled when started from a record). Google Docs opens at once; Docs can't, because every document is filed.
- **Starter templates arrive in Slice 1 without merge fields.** A few starters (Mutual NDA, Engagement letter, Demand letter, Motion to dismiss, Lease amendment) make the strip real now; merge fields, approval and firm templates are Slice 6.
- **Draft with AI's tile is on the strip from Slice 1.** Where the feature is off, it opens a dialog that says drafting with AI arrives soon and offers Blank, as Clients' Import did before its slice. A missing tile would read as a missing feature.
- **One editor at a time until Phase 4.** Slice 2 adds the edit lock; in Slice 1 a revision check stops a stale save from overwriting newer text.
- **The trash keeps documents for 30 days.** Nothing purges until hosting, as with Clients' 90 days; the trash says when each document will be deleted.
- **Verify citations (Phase 2), Missing clauses (Phase 5), E-signature (Phase 3) and Agreements status (Phase 6) are left out** of menus until their phases, rather than shown disabled.
- **Access follows the matter's walls, then the firm.** A document is visible to whoever can see the matter it is filed on (or the client, for a document with no matter): `private.can_see_linked`, the same rule as `main`'s other matter-linked tables. Documents on an open matter are the firm's; on a team matter, the team plus owners and admins; on a walled matter, nobody walled off. `main`'s matters default to access `team`, so fixtures need `open` for firm-wide documents. Share (Slice 5) records roles and enforces viewer and commenter limits in the editor and in RLS for writes.
- **A document stays where it was filed.** `main` never moves a matter to another client, so a document never follows its matter. Moving a document is a person's action (`document_move`), and onto a matter or client they can't read it fails as not found.

---

## Slice 1: Documents and the Docs home

### Calls made for this slice

- **Recents sort by "Last opened by me" by default**, as Google Docs does; documents I've never opened fall back to their last modified time for grouping and order.
- **Groups follow the sort.** Last opened and last modified group by Today, Yesterday, Previous 7 days, Previous 30 days and Earlier in the firm's time zone; Title sorts A to Z with no groups.
- **Removing goes to the trash with Undo** in the toast; `/docs/trash` lists what's there with Restore and the date it goes for good.
- **The first editor is plain Tiptap StarterKit on a page.** Slice 2 replaces its toolbar-less frame with Google Docs' chrome; the save path, title, star and matter chip built here stay.

### Task 1: Documents in the database

_PR 1. This is the database as it is on `main` once PR 1 merges._

**Files:**

- Create: `supabase/migrations/20261222000000_documents.sql` (one squashed migration: Slice 1's tables and functions, and Slice 2's page setup)
- Create: `packages/db/test/documents.test.ts`, `packages/db/test/page-setup.test.ts`, `packages/db/test/documents-walls.test.ts`

**Interfaces:**

- Produces (tables):
  - `documents`: `id uuid pk`, `workspace_id uuid not null`, `client_id uuid not null`, `matter_id uuid null`, `title text not null default 'Untitled document'` (trimmed; empty becomes the default; at most 200 characters), `title_key` (the title folded, with digit runs padded, so "Exhibit 2" sorts before "Exhibit 10"; byte order), `content jsonb not null` (default an empty doc `{"type":"doc","content":[{"type":"paragraph"}]}`), `body_text text not null default ''`, `search_text text` generated from `private.fold(title) || ' ' || private.fold(body_text)`, `page_setup jsonb` (Letter, portrait, 1-inch margins by default, with a check on sizes and margins), `template_id uuid null`, `owner_id uuid not null default auth.uid()` (always one of the firm's people, by a `zz_` `private.require_firm_member` trigger as `main`'s owner-like columns have; no signed-in member changes it until handing a document over is a feature), `created_by`, `created_at`, `updated_at`, `updated_by`, `revision int not null default 0`, `save_id`, `deleted_at timestamptz null`, `deleted_by uuid null`. Same-firm foreign keys to clients and matters in the `(key, workspace_id)` form `crm_core` uses.
  - `document_user_state`: `(document_id, user_id)` pk, `starred boolean not null default false`, `last_opened_at timestamptz null`. A person reads and writes only their own rows, and only for documents they can see: the policy checks for the `documents` row under `documents`' own RLS.
  - `document_templates`: `id`, `workspace_id uuid null` (null for starters, readable by every signed-in member), `name`, `source text check (source in ('firm','spector'))` with `(source = 'spector') = (workspace_id is null)`, `content jsonb`, `body_text`, `created_at`. Members read their firm's and the starters; only Slice 6 adds writes. There is no `use_count`: "most used" is counted from `document_template_uses`.
  - The five starters (Mutual NDA, Engagement letter, Demand letter, Motion to dismiss, Lease amendment) are inserted by the migration with fixed ids (`d0c57a27-0000-4000-8000-000000000001` to `…005`, in that order) and their real `content` and `body_text`; a unique index keeps starter names one of a kind (a firm's own template may share one). `STARTER_TEMPLATES` in `packages/db/seed/docs.ts` is the source of the ids and text, and `packages/db/test/seed-docs.test.ts` fails if the two differ in ids, names, content or text. A change to a starter is a new migration, numbered by the rule above, that names it by id. On a real Postgres the test harness truncates every table before each file, migration rows included, so tests that need starters insert stand-ins there.
- Produces (RLS): `documents_linked_all` allows `all` to `authenticated` when `private.can_see_linked(workspace_id, client_id, matter_id)`, the same wall rule as `main`'s other matter-linked tables, plus the restrictive `documents_insert_as_self`. Every Docs table and view is revoked from `anon`.
- Produces (views, security invoker): `document_index`: `id, workspace_id, title, title_key, client_id, client_name, matter_id, matter_number, matter_title, owner_id, owner_name, updated_at, updated_by_name, my_last_opened_at, starred, deleted_at, deleted_by_name, search_text`; and `document_template_uses`, which counts only the documents the reader can see, so "most used" can differ between members of one firm.
- Produces (functions, security invoker, granted to `anon`, `authenticated` and `service_role` as `main`'s public functions are, with anon refused inside by 42501):
  - `document_create(ws uuid, client uuid, matter uuid, title text, template uuid) returns uuid`: copies the template's content when given; sets `client` from `matter` when `client` is null.
  - `document_save(doc uuid, expected_revision int, content jsonb, body_text text, attempt uuid default null) returns int`: saves only when `revision = expected_revision`, returns the new revision; otherwise raises `P0001` with message `stale` and detail `{"revision": n, "updated_by_name": "...", "updated_at": "...", "save_id": "..."}`.
  - `document_rename(doc uuid, title text) returns text` (the stored title), `document_move(doc uuid, client uuid, matter uuid)`, `document_copy(doc uuid) returns uuid` (title "Copy of <title>", owner the copier, same filing, same page setup), `document_remove(doc uuid)`, `document_restore(doc uuid)` (refused with `P0001` `expired` past 30 days), `document_opened(doc uuid)` (upserts `last_opened_at = now()`), `document_star(doc uuid, "on" boolean)`, `document_page_setup(doc uuid, setup jsonb)`.
- Removal, restore and moves write `audit_events` through `private.audit_document()`. Each line carries `matter_id` and `client_id`, so `audit_select` walls it: removed and restored lines sit behind the document's own matter and client. A move writes two `document.moved` lines, as a check's filing does, and neither names the other's place: one behind where the document was ("Moved the document X from <matter or client>", `detail` `{from:{client_id,matter_id}}`) and one behind where it went ("Moved the document X to <matter or client>", `detail` `{to:{client_id,matter_id}}`). A reader walled off one side reads only the side they can see: that the document left, or that it came, never where from or to.

**Errors the data layer maps** (SQLSTATEs, not messages):

- `P0002` not found: a missing document, another firm's, or one behind a wall. A wall is never reported as forbidden.
- `P0001` with `stale`, `removed` or `expired` as the message.
- `23503`: filing or moving onto a matter or client the person can't read (walled, a team matter they aren't on, another firm's, or missing), raised by the `doc_check_filing` trigger as `matter not found` or `client not found`; and, from a server write, an owner who isn't one of the firm's people.
- `23514`: a page setup that fails its check, a client and matter that don't match, or a deleted client or matter.
- `42501`: forged who, when or `created_at`, a member changing the owner, and anon.
- The app maps 23503, 23514 and 42501 to "invalid".

Who may create: any firm member who can read the client and matter, paralegals included. That is looser than `main`'s `can_create_in_firm` for clients and matters; add `can_create_in_firm(workspace_id)` to the insert check if the product wants it tighter.

**Tests** (PR 1; `createTestDb`, `createUser`, `asUser` and `asAnon` from `harness.ts`):

- `documents.test.ts`:
  - another firm's member sees no documents, no state and no firm templates, and can't create one under the firm's client
  - a member creates a blank document filed on a matter, and its client is the matter's client
  - filing on a matter of another client is refused
  - `document_save` with a stale revision raises `stale` and leaves the newer content
  - titles: empty and spaces become "Untitled document", 300 characters are cut to 200, markup is kept as text
  - star and last opened are per person
  - a removed document leaves `document_index` for others' default reads, shows with `deleted_at`, restores within 30 days and not after
  - the starters ship with the migration; creating from one copies its content and its text; a starter's name is one of a kind
  - audit lines carry `matter_id` and `client_id`, and a move writes its two lines
  - a member can't forge who or when, or change a document's owner; an owner is always one of the firm's people
  - `search_text` folds accents and case
  - anon is closed on every Docs table and view; the functions are granted to anon and refuse inside (42501)
- `documents-walls.test.ts`, on `seedTestFirm` (the firm may hold other documents; each check is about the file's own):
  - Priya (walled off `ridgewayAcquisition`) can't list, read, save, rename, move, star, open, set up, copy, remove or restore a document there, each call failing as a missing id does (P0002); she can't create or move onto the matter or its client (23503), and she can't see its audit lines or her own state row on it; Dana does all of those
  - no audit line Priya reads names Ridgeway or carries its ids: moves onto, off and between matters and clients, removals and restores
  - Sam (not on the team matter "Bellhaven lease renewal") can't list, read or touch a document there; Priya and Dana can
  - template counts leave out walled documents; an anonymous caller is refused inside every `document_*` function
- `page-setup.test.ts`: the check, the function, and anon refused inside.

Commit: `feat(docs): documents in the database, behind matter walls`, then the review's fixes.

### Task 2: Content helpers, recents, the home's address and a document's text (pure)

_PR 1 (with Task 3's pure seed). Everything under `packages/core/src/docs/` is in PR 1: the four files below, plus `format`, `indent`, `page`, `shortcuts`, `time` and `toolbar` from Tasks 7 and 9. Import all of it from `@spector/core/docs`._

**Files:**

- Create: `packages/core/src/docs/build.ts`, `packages/core/src/docs/home-query.ts`, `packages/core/src/docs/recents.ts`, `packages/core/src/docs/text.ts`, each with a `.test.ts`, and `packages/core/src/docs/index.ts`, exported as `@spector/core/docs` (one `exports` entry in `packages/core/package.json`, a flagged shared edit) and not from the package root (`namespace.test.ts` checks)

**Interfaces:**

- Produces: `type DocJSON` (Tiptap `JSONContent`), `doc(...blocks): DocJSON`, `heading(level: 1|2|3, text: string)`, `para(...runs: (string | Run)[])`, `numbered(items: string[])`, `bullets(items: string[])`, `bold(text)`, `italic(text)`. Plain functions returning JSON, no Tiptap import, so the seed and the server can use them.
- Produces: `type RecentGroup = "today" | "yesterday" | "week" | "month" | "earlier"`; `recentGroup(at: Date, now: Date, timeZone: string): RecentGroup` (calendar days in the firm's zone; "week" is 2 to 7 days back, "month" 8 to 30); `RECENT_GROUP_LABEL: Record<RecentGroup, string>` ("Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Earlier").
- Produces: `type DocsHomeQuery = { q: string; client: string | null; matter: string | null; owner: "anyone" | "me" | "not-me"; sort: "opened" | "modified" | "title"; layout: "list" | "grid" }`; `parseDocsHomeQuery(params: URLSearchParams): DocsHomeQuery` (bad values fall back to defaults: `owner=anyone`, `sort=opened`, `layout=list`; ids must be UUIDs); `docsHomeHref(q: DocsHomeQuery): string` (only non-defaults in the address).
- Produces: `bodyText(content: DocJSON): string`: block text joined by `\n`, chip labels included, at most 200,000 characters; `snippet(bodyText: string, query: string, length = 140): string | null` (around the first folded match, using `fold` from `crm/search`).

**Tests** (PR 1, `pnpm --filter @spector/core test docs`): `doc(heading(1,"A"), para("b", bold("c")))` equals the expected JSON; `recentGroup` at New York 11:30 pm yesterday is "yesterday" with `now` at 12:10 am; 7 days back is "week", 8 is "month", 31 is "earlier"; a DST change week (Nov 1, 2026) counts calendar days. `parseDocsHomeQuery("sort=secret&owner=x&client=not-a-uuid")` gives defaults; round trip through `docsHomeHref`. `bodyText` of a heading, a numbered list and a paragraph with a chip; `snippet("…José Álvarez signed…", "jose")` centers on the match. Dates use `Intl.DateTimeFormat` for the zone's calendar date, as `crm/relative-time` does.

Commit: `feat(docs): Docs' pure code and seed data, and the Docs plan`.

### Task 3: The firm's documents in the seed

_PR 1 holds the pure part. The writer lands with the Hale & Ortiz seed writer (see below)._

**Files:**

- Create: `packages/db/seed/docs.ts`: pure `generateDocs(firm, now)` over `generateFirm`'s output, and `STARTER_TEMPLATES`. Built with Task 2's content helpers.
- Create: `packages/db/seed/seed-docs.ts`: `seedDocs(q: Queryable, firmId, people, matters, docs)`, called with one line from the Hale & Ortiz writer's `asServer` block. It is skipped for titles that already exist. Under `asServer`, `auth.uid()` is null, so `doc_touch` keeps the seed's own `created_at`, `updated_at` and `updated_by`; pass `owner_id` and `created_by` explicitly because their defaults are `auth.uid()`. It doesn't write the starter templates: they ship in the migration.
- PR 2 modifies `packages/db/src/seed.ts` (flagged): a small `seedLocalDocs` step in `seedLocalFirm`, about six documents on Bellhaven and Ridgeway using `SEED.matters`, one of them on the walled `ridgewayAcquisition`, skipped when present, so local dev opens Docs with rows and a walled document is visible to Dana and hidden from Priya.
- Test: `packages/db/test/seed-docs.test.ts` (not the shared `seed-generate.test.ts`).

**Interfaces:**

- Consumes: Task 2's `doc`, `heading`, `para`, `numbered`, `bullets`, `bold`, `italic` and `bodyText`.
- Produces: `generateDocs(firm: SyntheticFirm, now: Date): SeedDoc[]`, deterministic for a given `SEED_NOW`; `STARTER_TEMPLATES: { id, name, content }[]`; `HAND_MATTERS`.
- The seeded firm (Hale & Ortiz LLP) gets 36 documents spread over its matters and owners, with real-looking text (headings and numbered clauses, 200 to 2,000 words each, with the real New York citations kept as verified), and `updated_at`/`last_opened_at` spread so every recents group has documents for Rachel. Among them, by name: "Vendor NDA v3, Northwind markup" on Acme's matter 1001.014 (Rachel, today 10:42), "Opposition to MSJ, draft" on the Smith v. Jones matter (Priya, today 9:05), "Lease counter, rev 2" (Marcus, Dec 2) and "Estate plan, signing set" (Priya, Dec 1), each on the seeded matter that fits. Rachel stars three; two documents are in the trash (one removed 3 days ago, one 29 days ago). Northgate Law PLLC gets none.
- The five starters have fixed ids and full text: Mutual NDA, Engagement letter, Demand letter, Motion to dismiss, Lease amendment. The same ids and text ship in the migration, and `seed-docs.test.ts` applies the migrations on PGlite and checks that each starter's `id`, `name`, `content` and `body_text` equal `STARTER_TEMPLATES`.

**Depends on the Hale & Ortiz writer.** `generateDocs` files documents by matter number, and six of those matters (`HAND_MATTERS`: 1001.009, 1001.014, 1030.003, 1059.001, 1080.002, 1150.001) belong to hand-made clients the generated firm doesn't carry. `main` has no writer for the generated firm yet (the Clients branch `clients/seed-on-postgres` adds it). `seedDocs` is wired in when that writer lands; until then the pure part and its tests stand alone.

**Tests** (PR 1, `pnpm --filter @spector/db test seed-docs`): 36 live-or-trashed documents for Hale & Ortiz, none for Northgate, every group non-empty for Rachel at `SEED_NOW`, every document filed on a matter of its own client, and the starters the same as the migration's. `seedDocs` and its test come with the writer (R6), writing `body_text` with `bodyText`.

Commit: `feat(docs): Docs' pure code and seed data, and the Docs plan`.

### Task 4: The Docs home

_PR 2. Reads are loaders in `apps/web/src/server/docs/` and actions are zod-checked server actions beside the page, in `main`'s pattern._

**Files:**

- Modify: `apps/web/src/app/(paper)/(app)/docs/page.tsx` (replace `ModuleView`)
- Create: `apps/web/src/app/(paper)/(app)/docs/actions.ts` (server actions), `apps/web/src/app/(paper)/(app)/docs/trash/page.tsx`
- Create: `apps/web/src/components/docs/docs-home.tsx`, `template-strip.tsx`, `recents.tsx`, `doc-row-menu.tsx`, `file-under-dialog.tsx`, `template-gallery.tsx`, `docs-trash.tsx`
- Create: `apps/web/src/server/docs/documents.ts` (server-only reads of `document_index` and `document_templates` through `asViewer`)
- Test: `apps/web/e2e/docs-home.spec.ts`, with helpers in `apps/web/e2e/docs-support.ts` (not `support.ts`, which `main`'s build owns)

**Interfaces:**

- Consumes: Task 1's functions and view, Task 2's `parseDocsHomeQuery`, `docsHomeHref`, `recentGroup`, `RECENT_GROUP_LABEL`, `snippet`.
- Produces: server actions `createDocument({ clientId, matterId, templateId }): Promise<{ id } | { error }>`, `renameDocument(id, title)`, `moveDocument(id, { clientId, matterId })`, `copyDocument(id)`, `removeDocument(id)`, `restoreDocument(id)`, `starDocument(id, on)`; `<FileUnderDialog defaultFiling?: { clientId, matterId } onPick />`, reused by Task 6 and later slices.

The page, top to bottom, as the blueprint's home: a search field ("Search documents, clients and matters"); "Start a new document" with Blank, Draft with AI and the five most used templates, each labeled Firm or Spector, a Template gallery button and a collapse control (remembered per person in `localStorage`); then Recent documents with Client (a combobox), Owned by (anyone, me, not me), the sort (Last opened by me, Last modified, Title) and List and Grid. Rows show the document icon, title, the matter ("<number> · <name>") or client, the owner and the time (time today, "Dec 2" before); the row menu holds Rename, Move, Open in new tab, Make a copy and Remove. With `q`, recents become one ungrouped list with a snippet under each title. The arrow keys move between rows (one tab stop), Enter opens, and the menu opens with Shift+F10 or the context-menu key. A firm with no documents sees the strip and "No documents yet" with Blank and Draft with AI. `/docs/trash` lists removed documents with who removed them, when they go for good, and Restore.

Built with `@/components/ui` and the CRM index's patterns (`index-table.tsx` for row keys and the roving tab stop, `filter-builder.tsx`'s combobox for the client picker).

**Tests** (PR 2, `docs-home.spec.ts`, ported from the first build with each test's meaning kept, on the seeded people): the strip, the recents groups and the firm's documents, and "No documents yet" for a firm without any; filters, sort and layout in the address, surviving a reload; search by a word in the body, accents folded; Blank asks where to file it, then opens the new document (prefilled the second time); a starter opens a copy with its text; rename, make a copy and move from the row menu, by keyboard; remove with Undo, and remove and restore from the trash; Draft with AI says it's coming and offers Blank; axe on the home, the gallery and the trash.

### Task 5: A first editor that saves itself

_PR 2._

**Files:**

- Create: `apps/web/src/app/(paper)/(app)/docs/[id]/page.tsx`, `apps/web/src/app/(paper)/(app)/docs/[id]/not-found.tsx`
- Create: `apps/web/src/components/docs/doc-editor.tsx` (client), `doc-title-bar.tsx`, `use-autosave.ts`, `doc-page.tsx` (the page canvas)
- Modify: `apps/web/package.json` and `pnpm-lock.yaml` (add `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit` at `^3.35.2`; Task 7 adds the extension packages at the same version). Both are flagged shared edits; commit the lockfile with the dependencies, because the build installs with `--frozen-lockfile`.
- Test: `apps/web/e2e/docs-editor.spec.ts`

**Interfaces:**

- Consumes: `document_save`, `document_rename`, `document_star`, `document_opened`, `bodyText`.
- Produces: `<DocEditor doc={{ id, title, content, revision, matter, client, starred, removed }} />`; `useAutosave(save: (content) => Promise<number>, { delayMs: 800 }): { status: "saved" | "saving" | "unsaved" | "error" | "stale"; flush(): Promise<void> }`. Slice 2 wraps this editor in its chrome and keeps both.

The title bar holds the Docs icon (back to the home), the title (click or Enter to rename in place; Escape cancels), the star, the matter chip (opens the matter or client in the preview panel), and the save status ("Saving…", "Saved", "Couldn't save. Retry"). The page is US Letter with 1-inch margins on the neutral canvas, StarterKit's headings, lists, bold, italic and undo. Opening records `document_opened`. A save sends the content and `bodyText`; `stale` shows "This document changed in another tab or by someone else" with Reload, and stops saving. Leaving with unsaved text flushes on `pagehide` and `visibilitychange`, and on in-app navigation; if a save is still pending, the browser asks before leaving. A removed document opens read-only with "This document is in the trash" and Restore. Another firm's or a missing document shows "You don't have access to this document, or it doesn't exist."

Tiptap loads only on this route (`next/dynamic` with a skeleton page the shape of the document).

**Tests** (PR 2, `docs-editor.spec.ts`, ported with each test's meaning kept): typing saves (Saving… then Saved, and the text is there after a reload); text typed just before a sidebar link is saved; two tabs: the older tab's save is refused with Reload, and the newer text stays; rename from the title (empty becomes Untitled document, 300 characters are cut to 200); the star and the matter chip by keyboard; a removed document opens read-only with Restore, and one the person can't see says no access; axe in the editor.

### Task 6: Documents on records, and in ⌘K

_PR 2. The edits to the two record components and the palette are flagged shared edits, each a few additive lines._

**Files:**

- Create: `apps/web/src/components/docs/record-documents.tsx`
- Modify: `apps/web/src/components/crm/client-record.tsx`, `apps/web/src/components/crm/matter-record.tsx` (one `<RecordDocuments>` section each in the right column, after Matters or Parties; nothing else)
- Modify: `apps/web/src/components/shell/command-palette.tsx` (a Documents group, additive)
- Test: `apps/web/e2e/docs-records.spec.ts`

**Interfaces:**

- Consumes: `document_index`, `<FileUnderDialog>`, `docsHomeHref`.
- Produces: `<RecordDocuments kind="client" | "matter" id={...} />`: a Section titled Documents with its count, the five most recently modified, New document (files it under this record without asking) and See all (`/docs?client=…` or `/docs?matter=…`).

**Tests** (PR 2, `docs-records.spec.ts`, ported with each test's meaning kept): a client's record lists its documents, and New document from a matter's record opens a document filed there; See all opens the home filtered to the matter; ⌘K finds a document by its title and by a word in its text, and Enter opens it; axe on both records. `docs-walls.spec.ts`: Priya can't find the walled document in Docs, in ⌘K or by its address (the not-found page); Dana can.

---

## Slice 2: The editor's chrome

### Calls made for this slice

- **Only what works is shown.** The title bar's History (Slice 5), Comments (Slice 4), Share (Slice 5) and assistant button (Slice 8), the assistant menu, the mode menu (Slice 4), Spelling (Slice 3), Comment (Slice 4), Image (Slice 3) and Download (Slice 7) arrive with their slices; menus and the toolbar leave them out until then, as the plan's rule says.
- **Shortcuts are Google Docs' on a Mac** (⌘B, ⌘I, ⌘U, ⌘K link, ⌘⌥1–6 and ⌘⌥0 styles, ⌘⇧7 numbered, ⌘⇧8 bullets, ⌘⇧9 checklist, ⌘⇧L/E/R/J align, ⌘] and ⌘[ indent, ⌘\ clear formatting, ⌘⇧C word count, ⌘F find, ⌘⇧H replace, ⌘⇧V paste without formatting, ⌘/ shortcut list, ⌘P print, ⌘Z and ⌘⇧Z undo and redo), with Ctrl on other systems. One table in `@spector/core/docs` (`shortcuts.ts`) feeds the menus, the toolbar tooltips, the shortcut list and the key handler, so they never disagree.
- **Page setup is per document**, stored in `documents.page_setup` (`{ size: "letter" | "legal" | "a4", orientation: "portrait" | "landscape", margins: { top, right, bottom, left } in inches, pageless: boolean }`), defaulting to Letter, portrait, 1-inch margins. The firm-wide default arrives with the brand kit (Phase 1).
- **One editor at a time** is a lease: `document_locks (document_id pk, holder_id, acquired_at, heartbeat_at)`, renewed every 20 seconds and free 60 seconds after the last heartbeat. Ask to edit is a row in `document_edit_requests`; the holder sees "<name> asks to edit" with Hand over and Keep editing. Polling every 10 seconds until Messages (M3) brings realtime.
- **Offline** keeps unsaved content in IndexedDB per document and revision, says Offline in the title bar, and saves when the connection returns, through the same stale check, so an offline edit never overwrites newer text.

### Review focus (Slice 2)

1. **Two people open the same document at once**: exactly one gets the lease; the other reads, sees who's editing, and can Ask to edit; a closed tab frees the lease within a minute. Pinned in Task 13's db and e2e tests.
2. **Offline, then someone else saved**: the offline edits don't overwrite; the person sees the stale notice and their text is kept to copy. Pinned in Task 13.
3. **Find with a regular expression that's invalid or matches empty text** (`(`, `.*`, `^`): no crash, no infinite loop, "Invalid expression" or no matches. Pinned in Task 11's core tests.
4. **Shortcuts that the browser owns** (⌘F, ⌘P, ⌘K inside the editor vs the app's ⌘K): inside the document the editor's meaning wins; outside it, the app's. Pinned in Task 8.
5. **Keyboard only, screen reader names**: the menubar and toolbar each take one tab stop, arrows move, Escape returns to the text, every control has a name. Pinned by axe and keyboard e2e in Tasks 7 and 8.

### Task 7: The toolbar and text formatting

_PR 2; its pure parts (`format`, `shortcuts` and `toolbar` in `@spector/core/docs`, with their tests) are in PR 1._

Tiptap MIT extensions for underline, text style, font family, font size, color, highlight, link, text align, line height, task list and indent (Tiptap has no indent extension: a small `Indent` extension in `components/docs/extensions/indent.ts` on paragraphs and headings, 0.5-inch steps); paint format (copy marks and block attributes from the selection, apply on the next selection, Escape cancels; double-click keeps it on); zoom (50–200%, the page scaled, the setting remembered per person); Styles (Normal text, Title, Subtitle, Heading 1–3); the toolbar in Google Docs' order as a WAI-ARIA toolbar with one tab stop, every button with its name and shortcut in a tooltip. `packages/core/src/docs/shortcuts.ts` exports `SHORTCUTS: { id, label, keys: { mac: string; other: string }, group }[]` and `matchShortcut(event, platform)`. Tests: core tests for the shortcut table (no duplicates, every toolbar and menu id has one); e2e `docs-toolbar.spec.ts`: each control by mouse and by keyboard changes the text as Google Docs would, saved after a reload; paint format; zoom remembered; axe.

### Task 8: The menus and the shortcut list

A WAI-ARIA menubar (File, Edit, View, Insert, Format, Tools, Help) with submenus, mnemonics shown as in Google Docs, each item's shortcut on the right, and Alt+/ (Google Docs' "search the menus") opening a menu search. File: New document (File it under), Open (⌘O, document search), Make a copy, Rename, Move, Move to trash, Page setup, Print. Edit: Undo, Redo, Cut, Copy, Paste, Paste without formatting, Select all, Delete, Find and replace. View: Show ruler, Show outline, Show word count, Full screen. Insert: Link, Horizontal line, Page break, Date, Smart chips (Task 12), Special characters (§, ¶, ©, ®, ™, —, –, “ ”). Format: Text (bold … strikethrough, superscript, subscript, size), Paragraph styles, Align and indent, Line and paragraph spacing, Bullets and numbering, Clear formatting. Tools: Word count. Help: Keyboard shortcuts. The shortcut list (⌘/) is a searchable dialog grouped as Google Docs'. Paste without formatting (⌘⇧V) inserts plain text. Tests: e2e `docs-menus.spec.ts`: every item reached by keyboard from the menubar; File > Make a copy and Move to trash work from the editor; ⌘K inside the document makes a link while ⌘K outside opens the palette; the shortcut list finds "indent"; ⌘⇧V drops formatting; axe with each menu open.

### Task 9: Page setup and the ruler

_PR 1 holds its migration (part of the squash in Task 1, with its db test) and its pure `page` and `indent` code; PR 2 holds the page setup dialog and the ruler._

Part of the squashed migration `20261222000000_documents.sql`: `documents.page_setup jsonb not null default` Letter/portrait/1-inch, a check that sizes and margins are sane (0.25 to 4 inches, the text width at least 1 inch), saved through `document_page_setup(doc, setup jsonb)`. `packages/core/src/docs/page.ts`: `PAPER_SIZES` (Letter 8.5×11, Legal 8.5×14, A4 8.27×11.69 in), `pageBox(setup): { widthPx, heightPx, margins px }` at 96 dpi, `parsePageSetup(unknown): PageSetup` with defaults. The page and its visible page breaks follow the setup; Pageless drops page boundaries and widens text to the window. The ruler above the page shows the margins (shaded) and the current paragraph's left indent, first-line indent and right indent as draggable markers (keyboard: arrow keys move a focused marker by 1/8 inch), as Google Docs' does. Tests: db test for the check and the function; core tests for `pageBox` and `parsePageSetup`; e2e `docs-page.spec.ts`: Page setup to Legal landscape with 1.5-inch margins changes the page and survives a reload; Pageless; a dragged and a keyboard-moved indent marker change the paragraph's indent.

### Task 10: The outline and word count

The outline on the left lists the document's headings (Title, Heading 1–3 indented by level), updates as headings change, jumps on click or Enter (the heading scrolled to the top and the cursor placed in it), marks the heading the reader is in, and collapses to an icon (remembered per person). Word count (⌘⇧C, Tools > Word count): a dialog with pages, words, characters and characters excluding spaces for the document and for the selection when there is one, with "Display word count while typing", which keeps a small count at the bottom-left that opens the dialog. `packages/core/src/docs/outline.ts`: `outlineOf(content: DocJSON): { level: 0 | 1 | 2 | 3; text: string; index: number }[]`; `countWords(text: string): { words: number; characters: number; charactersNoSpaces: number }` (words split as Google Docs does: hyphenated words and contractions count once, numbers count). Tests: core tests for both; e2e `docs-outline.spec.ts`: outline jumps by mouse and keyboard, updates when a heading is added, collapses; word count for the document and for a selection; the count on screen while typing.

### Task 11: Find and replace

⌘F opens Google Docs' small find box (matches highlighted, "3 of 12", up and down, Escape closes and leaves the cursor at the current match); ⌘⇧H (Edit > Find and replace) opens the dialog with Replace, Replace all, Match case and Use regular expressions. `packages/core/src/docs/find.ts`: `findMatches(text: string, query: string, options: { matchCase: boolean; regex: boolean }): { from: number; to: number }[] | { error: "invalid" }` (empty matches skipped, at most 10,000 matches, a regex that takes over 50 ms on the text returns what it found so far); the editor maps text offsets to positions through a `textIndex(doc)` helper in `components/docs/`. Replace all is one undo step. Tests: core tests including `(`, `.*`, `^`, `\b`, accents with Match case off (case-insensitive only; é does not match e, as in Google Docs), 10,001 matches; e2e `docs-find.spec.ts`: find, next and previous, replace one, replace all then one undo restores, regex with a group reference (`$1`), keyboard only.

### Task 12: Smart chips

Typing @ opens a menu of people (firm members), clients, matters, documents and dates ("Today", "Tomorrow", "Date…" with a date picker), filtered as one types, arrows and Enter to insert. A chip is an inline atom node `mention` with `attrs { kind: "person" | "client" | "matter" | "document" | "date", id: string | null, label: string, date?: string }`, rendered as a rounded chip; clicking it (or Enter on it) opens the record in the preview panel, a document chip opens the document's preview, a date chip offers to change the date. The preview panel gains a `document` kind (additive in `preview-views.tsx`: title, filed under, owner, modified, the first lines, Open document). `bodyText` already includes chip labels. Search: one route `GET /api/docs/mentions?q=` returning at most 5 of each kind the person may see. Tests: e2e `docs-chips.spec.ts`: insert each kind by keyboard; a matter chip opens the matter in the preview; a document chip's preview opens the document; a chip survives save and reload; a deleted client's chip still shows its label and says it was deleted when opened.

### Task 13: One editor at a time, offline, and the parked save notes

A new migration, `<version>_document_locks.sql`: `document_locks`, `document_edit_requests`, RLS (people who can see the document read; only the holder renews or releases; anyone who can see it may take an expired lock; both tables use the same `can_see_linked` wall as `documents`), functions `document_lock_acquire(doc) returns { held: boolean, holder_name, since }`, `document_lock_renew(doc)`, `document_lock_release(doc)`, `document_edit_request(doc)`, `document_edit_answer(request, hand_over boolean)`; `document_save` refuses a save from someone who doesn't hold a live lock (P0001 `locked`, with the holder's name). The editor acquires on open and renews while open; read-only otherwise, with "<name> is editing" and Ask to edit; the holder's "Hand over" releases and the asker's editor takes the lock. Offline as the slice's calls say. Also the three save notes parked by Slice 1's re-review: a 401, 403 or 404 save answer stops retrying and says why (the document was deleted, access was removed, or the person was signed out, with Sign in again); the record documents list refreshes after its own actions instead of waiting out its 5-second cache; a save in flight when Reload is pressed is dropped, never re-queued. Tests: db tests for the lease (two members, expiry, takeover, hand over, saves refused without the lock); e2e `docs-lock.spec.ts` with one person in the browser ("Sign in as") and the second acting through the database as themselves (`SPECTOR_DATABASE_URL`): Sam reads with "Dana Okafor is editing", asks, Dana hands over, Sam types and saves; a closed tab frees the lease (heartbeat aged in the database); offline (Playwright's `context.setOffline`): type, Offline shown, back online, Saving then Saved; offline while someone else saved: the stale notice and the person's text kept; the three parked notes.

---

## Slice 3: Legal formatting

### Calls made for this slice

- **Numbers are computed, never typed.** A list item's or a heading's number is never stored in its text. `numbering.ts` in `@spector/core/docs` computes every label from the document's structure, and the editor shows the labels through decorations. So adding, removing, moving or re-levelling an item renumbers everything after it in the same frame, and undo puts every number back. Copying as plain text includes the labels, as Google Docs does. Find, search and the word count don't.
- **Four numbering schemes:**
  - `decimal`: 1. a. i., Google Docs' default, and the scheme of a list that has none set. Its nested levels read a. and i., as in Google Docs, where before Task 14 every level read 1., 2. A list saved before Task 14 carries `start: 1`, which reads as a restart at 1 and looks as it did;
  - `legal`: 1. 1.1 (a) (i) (A) (1);
  - `multilevel`: 1. 1.1. 1.1.1. …;
  - `outline`: I. A. 1. a. (1) (a).

  An ordered list stores `scheme`, `start` (a number to restart at, or null) and `continues` (number on from the previous list in the same scheme, across the paragraphs between them). Format > Bullets & numbering gains the schemes, Restart numbering and Continue previous numbering. The numbered-list button gets Google Docs' arrow with the schemes.

- **Headings can be numbered.** Format > Paragraph styles > Heading numbering is None (the default) or one of the schemes, stored on the document (`doc.attrs.headingNumbering`).
  - Heading 1 to 3 are levels 1 to 3. Title and Subtitle are never numbered. A skipped level counts from 1 (a Heading 2 before any Heading 1 is 1.1).
  - Under a numbered heading, lists in the headings' scheme share one sequence one level deeper ("1.1", "1.2" under "1."; "(a)" under "1.1") until the next heading, unless restarted. A list in another scheme numbers on its own.
  - The outline and the table of contents show each heading's number.
- **Paragraph styles have the firm's defaults.**
  - Each document carries its styles: `doc.attrs.styles` holds the font, size, bold, italic and colour of Normal text, Title, Subtitle and Heading 1 to 3. The page draws every paragraph of a style from CSS variables set from these, so changing a style restyles all its paragraphs at once without rewriting them.
  - Format > Paragraph styles > each style offers Apply and Update "<style>" to match.
  - Options offers Save as the firm's default styles (owners and admins only), Use the firm's default styles, and Reset styles.
  - A new document starts with a copy of the firm's defaults, or Spector's when the firm has none. A template's own styles win. Changing the firm's defaults never changes an existing document.
- **Tables are Tiptap's MIT table extension** (`@tiptap/extension-table`).
  - Insert > Table opens a grid picker up to 20 × 20.
  - Format > Table offers Insert row above or below, Insert column left or right, Delete row, column or table, Merge cells, Unmerge cells and Header row.
  - Tab and Shift+Tab move between cells, and Tab in the last cell adds a row. Columns are resized by dragging a border.
  - Text in a table is in search, find and the word count like any other text.
- **The paged view lays text out on real pages.** Each page is its own white sheet with a gap between pages, as in Google Docs' print layout.
  - A paragraph or list item that doesn't fit splits at a line, with at least two lines on each side (widow and orphan control).
  - A table splits between rows, repeating its header row. A heading keeps with the paragraph after it.
  - Any other block that doesn't fit starts the next page. A block taller than a whole page runs across the boundary. A page break ends its page.
  - This replaces the dashed lines and `page-break-fill.ts`. The page gaps are decorations, never document nodes, so they never save, undo or go stale.
  - Layout runs after the frame, never inside a keystroke's transaction. It measures from the first changed block and stops where the pages match the last layout. The first pages are laid out before the rest, and the rest while scrolling or in idle time.
  - Pageless, and a desk narrower than a whole page, show no pages, headers, footers or page numbers on screen. Pageless lists footnotes at the end of the text.
- **Headers and footers are part of the document.** They're stored in its content, so they save, undo and go through the stale check with it.
  - There is one header and one footer, with Different first page. Both are drawn on every page and edited in place on any page, by double-clicking them or with Insert > Headers & footers. Escape or a click in the text returns to the body.
  - The header sits 0.5 inch from the top edge and the footer 0.5 inch from the bottom (Google Docs' defaults). One taller than its margin pushes the text in on every page.
  - Insert > Page numbers offers Google Docs' four placements (top or bottom right, on every page or from page 2) and Page count. They are `pageNumber` and `pageCount` fields, drawn per page, and allowed only in a header or footer.
  - Header and footer text isn't in search, find or the word count.
- **Footnotes** are numbered in document order (superscript 1, 2, 3). Insert > Footnote (⌘⌥F) puts the cursor in the new note.
  - A note's text (with bold, italic, underline and links, for citations) is stored with its reference and edited in place at the bottom of the page that refers to it, above the footer and under a short rule. The page's text height shrinks by its notes.
  - A reference and the start of its note are always on the same page.
  - Deleting a reference deletes its note, and one undo restores both. Copying a passage with a reference into another document keeps the note.
  - Footnote text is in search but not in find or the word count.
- **The table of contents** is a block made by Insert > Table of contents, with page numbers or with blue links.
  - It is drawn from the outline (headings with their numbers) and updates itself as headings change. Google Docs makes you press refresh; Spector doesn't.
  - "With page numbers" shows a dotted leader and the page from the layout. In Pageless it shows no numbers.
  - An entry jumps to its heading on click or Enter. The table of contents is one node, so one Backspace removes it when it's selected.
- **Spelling** is checked as you type, in a web worker, with `nspell` and `dictionary-en` (US English Hunspell), plus Spector's legal dictionary and the firm's own words.
  - The legal dictionary is a word list in `@spector/core/docs`: Latin and law French, terms of art, and court and reporter abbreviations.
  - The firm's words live in table `firm_words`. Any member adds one from a misspelling's menu. Owners and admins remove them in Tools > Spelling > Firm dictionary.
  - Misspellings get a red wavy underline from a decoration, never a mark. Clicking one offers suggestions, Ignore (this document, remembered in this browser) and Add to the firm's dictionary.
  - Tools > Spelling and grammar > Spell check (⌘⌥X) steps through them in a dialog.
  - Paragraphs on screen are checked first and the rest in idle time. Grammar needs a model and waits for Slice 8.
- **Images** are kept the way main keeps a matter's records: a private bucket hosted, files under `SPECTOR_DATA_DIR` locally, and short-lived signed links, so walls hold.
  - The image node stores the image's id and alt text, never a URL.
  - They come in by Insert > Image > Upload from computer, drag and drop, or paste.
  - An image can be resized from its corners (aspect ratio kept) and aligned with the paragraph, and has alt text.
  - An image pasted into another document is copied to that document, so its access follows the document it's in.
- **300 pages type without lag.** `longAgreement(pages)` in `@spector/core/docs` makes a deterministic agreement with numbered sections and, from Task 15, tables and, from Task 17, footnotes (the editor has neither before then).
  - It opens with its first pages drawn at once.
  - No keystroke runs a pass over the whole document: numbering, the outline, word count, layout and spelling update incrementally or after the frame.
  - `docs-performance.spec.ts` measures this in Chromium with the Event Timing API: typing 100 characters on page 150, the 95th-percentile keydown-to-next-paint time stays under 16 ms, and page 1 paints within 1 s of the editor loading.
  - It runs alone (`pnpm --filter @spector/web e2e:docs:perf`). From Task 14 on, every Slice 3 pull request runs it.

### Review focus (Slice 3)

1. **Renumbering under edits.** Delete item 2 of 5, indent or outdent an item, cut a section with its sub-items and paste it elsewhere, then undo: every label after the change is right in the same frame, and undo restores them. Pinned by `numbering.test.ts` and `docs-numbering.spec.ts`.
2. **Pasting lists from Word or Google Docs.** A pasted `<ol>` becomes a numbered list whose numbers are computed, never "1." typed into the text twice. Typing "1. " at a paragraph's start still starts a list, as Google Docs' autodetect does. Text like "1.5 per cent", typed or pasted, is never a list. Pinned in Task 14's e2e and `docs-editor.spec.ts`.
3. **A page boundary in a paragraph, a table, a heading or by a footnote reference.** The split follows the calls above. Typing near a boundary never makes the text jump back and forth: the same text always gives the same pages. Pinned by `paginate.test.ts` and the Task 16 and 17 e2e.
4. **300 pages.** Typing, Enter, and Backspace across a page boundary stay under budget, and so does scrolling. Pinned by `docs-performance.spec.ts`, run in every Slice 3 pull request.
5. **Firm words, firm styles and images across firms and walls.** Another firm never reads or writes them. A member who isn't an owner or admin can add a word but can't remove one or save the firm's styles. An image in a document behind a wall answers like a missing one. Pinned by the db tests in Tasks 15, 18 and 19 and the image route's tests.

### Task 14: Legal numbering, and the 300-page performance test

`packages/core/src/docs/numbering.ts` (with `numbering.test.ts`):

- `NumberingScheme` (`"decimal" | "legal" | "multilevel" | "outline"`);
- `NUMBERING_SCHEMES` (id, label, a three-level sample for the menus);
- the label of a level from its counters, to 9 levels, with levels past a scheme's list repeating its last cycle;
- the numbering of a document's numbered blocks in order, built from `DocJSON` for the tests and from the editor's ProseMirror document through the same rules (a small adapter, no second copy of the rules).

The editor (`components/docs/extensions/numbering.ts`):

- the ordered list's `scheme`, `start` and `continues` attributes;
- `doc.attrs.headingNumbering`, set by a doc-attribute step, so it's undoable and saved with the content;
- a plugin that draws each label as a `data-label` decoration, with the ordered list's own markers hidden in `doc-body.tsx`. It recomputes only when a transaction touches list or heading structure, and replaces only the decorations whose label changed;
- the commands: the schemes, Restart numbering (which splits the list at a middle item), Continue previous numbering and Heading numbering. Each command has an entry in `shortcuts.ts` (labels; no new keys) and a place in `menus.ts` and the toolbar's numbered-list arrow;
- `outlineOf` gains each heading's label;
- plain-text copy includes labels; a pasted `<ol>` keeps being a list.

`longAgreement(pages, seed)` in `packages/core/src/docs/long-agreement.ts`, with a size test.

Tests:

- Core: every scheme's labels to 9 levels; restart; continue across a paragraph and across a list in another scheme; bullets inside numbers and numbers inside bullets; heading numbering with a skipped level; a list under a numbered heading, in the headings' scheme and in another one; 10,000 items numbered correctly.
- Web unit: typing inside a paragraph rebuilds no label decorations.
- e2e `docs-numbering.spec.ts`:
  - a legal list made by keyboard from the Format menu;
  - Tab and Shift+Tab re-level (1.1 → (a));
  - deleting an item renumbers the rest, and undo restores them;
  - Restart and Continue;
  - heading numbering with a list under a heading ("1." then "1.1");
  - labels survive reload;
  - the outline shows heading numbers;
  - a pasted `<ol>`;
  - axe with the scheme menu open.
- e2e `docs-performance.spec.ts`, as the slice's call says.

### Task 15: Paragraph styles with the firm's defaults, and tables

A new migration, `<version>_document_styles.sql`, follows main's Postgres 17 rule (grant execute to anon, authenticated and service_role, and refuse inside on the first statement):

- `document_style_defaults (workspace_id uuid primary key references workspaces on delete cascade, styles jsonb not null, updated_by, updated_at)`, with a shape and size check;
- RLS: the firm's members read; no direct writes;
- `document_style_defaults_save(ws, styles)` and `document_style_defaults_clear(ws)`, for owners and admins (others refused with `insufficient_privilege`, as main's role checks do);
- `document_create`, replaced so that a new document's `content.attrs.styles` is a copy of the firm's defaults, unless its template has its own styles.

`packages/core/src/docs/styles.ts` (with tests):

- `STYLE_IDS`;
- `SPECTOR_STYLES`, today's look as data;
- `parseStyles(unknown)`: each bad field falls back alone; sizes 6 to 96 pt; fonts from `fonts.ts`'s list;
- the style taken from the selection for Update to match.

The editor:

- draws styles from CSS variables;
- has the Paragraph styles submenus and Options, as the call says;
- confirms with the toasts "Styles saved as the firm's defaults", "Firm's default styles applied" and "Styles reset".

Tables:

- `@tiptap/extension-table` at the other Tiptap packages' version. `apps/web/package.json` and `pnpm-lock.yaml` are shared files.
- Insert > Table's grid picker works by keyboard (arrows grow the grid, the size is announced, Enter inserts).
- Format > Table, as the call says.
- Tables fit the text width.
- `textIndex`, `bodyText` and the word count read text in cells.
- A table pasted from Google Docs or Word stays a table. Lists inside a cell number on their own.

Tests:

- db `document-styles.test.ts`: another firm reads nothing and can't write; roles; a new document copies the defaults; a later change doesn't touch existing documents; shape checks.
- Core styles tests.
- Web unit: `textIndex` and `bodyText` with a table.
- e2e `docs-styles.spec.ts`:
  - Update Heading 1 to match restyles every Heading 1 and survives reload;
  - Dana saves the firm's defaults, and a new document has them while an older one doesn't change;
  - Sam doesn't see Save as the firm's default styles.
- e2e `docs-tables.spec.ts`:
  - insert a 3 × 4 table by keyboard;
  - Tab through the cells and add a row;
  - insert and delete rows and columns;
  - merge, header row, column drag;
  - find finds a cell's text;
  - reload keeps it;
  - axe with the grid picker open.

### Task 16: Pages, headers and footers, and page numbers

`packages/core/src/docs/paginate.ts` (with `paginate.test.ts`) is the pure layout. It takes measured blocks (height, line boxes when splittable, keep-with-next, a forced break, a table's row heights and header row) and each page's text height, and returns where each page starts. It covers widows and orphans, keep-with-next, tall blocks, page breaks, repeated header rows, and a header or footer taller than its margin.

The editor:

- measures and lays out as the call says, drawing page gaps (the page's foot, the gap, the next page's head) as decorations;
- moves caret, selection and find across a gap as if it weren't there;
- takes `pageCount` and the word count's pages from the layout;
- scales pages with zoom;
- removes `page-break-fill.ts` and the dashed lines.

Headers, footers and the `pageNumber` and `pageCount` fields follow the call. The header and footer can be stored as document attributes edited in nested editors, or as nodes. Either way they're in the content, save and undo with it, and never take the caret from the body by arrow keys.

The performance spec stays under budget.

Tests:

- Core `paginate.test.ts`.
- e2e `docs-pages.spec.ts`:
  - a long document shows separate pages with gaps;
  - a paragraph crossing a boundary splits with at least two lines on each side;
  - a heading at a page's foot moves with its paragraph;
  - a page break starts a page;
  - a header and footer typed once show on every page;
  - Different first page;
  - page numbers 1, 2, 3 on their pages, and "Page 2 of 3";
  - Pageless shows none;
  - undo of a header edit;
  - reload keeps them;
  - arrow keys move the caret across a page gap;
  - axe.

### Task 17: Footnotes and the table of contents

The footnote:

- an inline node `footnote` whose note is its content (ProseMirror's footnote example), numbered by document order (notes in tables too);
- its note drawn at the foot of the reference's page by Task 16's layout, edited in a nested view;
- included in `bodyText`, skipped by `textIndex` and the word count.

Insert > Footnote (⌘⌥F, in `shortcuts.ts`) works as the call says. The note's number and its reference jump to each other.

The table of contents:

- a block atom `tableOfContents` with `style: "page_numbers" | "links"`;
- entries from `outlineOf` with labels, indented by level, updated at most once a frame;
- page numbers from the layout.

Built (2026-12-21): `extensions/contents.ts`. The entries are read from the editor's own document, not `outlineOf`, which needs the document as JSON: on a 300-page agreement that's too slow to do every frame. Each heading's number comes from the numbering plugin's labels. A long table of contents splits between entries as a paragraph splits between lines: the layout draws a page's gap as a decoration on the block, and the block draws it before the entry the page starts at. When its entries change height, it asks the layout to lay out its own pages again (`layOutAgain`).

Tests:

- Core: footnote order, including notes in a table.
- e2e `docs-footnotes.spec.ts`:
  - insert by keyboard, and the note shows at the foot of its page;
  - a note inserted before it renumbers both;
  - deleting the reference removes its note, and undo restores both;
  - reload;
  - Pageless lists notes at the end.
- e2e `docs-toc.spec.ts`:
  - both styles;
  - a new heading appears, and a renamed one updates;
  - the page numbers match the headings' pages;
  - click and Enter jump;
  - axe.

### Task 18: Spelling with a legal dictionary and the firm's words

A new migration, `<version>_firm_words.sql`, follows the Postgres 17 rule:

- `firm_words (workspace_id, word, added_by, added_at)`, unique per firm case-blind, with a check on the word (one word, 1 to 64 characters);
- RLS: the firm's members read; no direct writes;
- `firm_word_add(ws, word)` for any member, and `firm_word_remove(ws, word)` for owners and admins.

`packages/core/src/docs/spelling.ts`:

- the tokenizer: words, skipping numbers, words with digits, URLs, emails, acronyms in capitals, and citations like "F.3d" or "S. Ct.";
- `LEGAL_WORDS`, at least 1,000 reviewed entries, with no duplicates.

The worker (`components/docs/spell-worker.ts`):

- loads `nspell` and `dictionary-en` lazily;
- adds the legal and firm words;
- checks the paragraphs on screen first.

The firm's words are read through `GET /api/docs/firm-words` (`asViewer`; 404 signed out, 403 cross-site) and added through a server action. The underline, the word's menu, the Spell check dialog and Tools > Spelling > Firm dictionary follow the call. Show spelling suggestions is a per-person setting. `apps/web/package.json` and `pnpm-lock.yaml` are shared files.

Tests:

- db `firm-words.test.ts`: firms, roles, case-blind duplicates, shape.
- Core: tokenizer and legal words.
- Web unit: the worker with a tiny dictionary, and the route.
- e2e `docs-spelling.spec.ts`:
  - a misspelling is underlined;
  - a suggestion replaces it, in one undo;
  - Ignore;
  - Add to the firm's dictionary, after which the word isn't flagged in Sam's document;
  - a legal term isn't flagged;
  - the Spell check dialog by keyboard;
  - axe.
- The performance spec, with spelling on.

Built (2026-12-21):

- Migration `20261224004140_firm_words.sql`. `firm_word_add` keeps the first spelling a firm gave a word (case-blind); `firm_word_remove` returns whether it removed one. A leaver's words stay, with `added_by` cleared.
- `spelling.ts`'s tokenizer also skips dotted abbreviations ("e.g."), roman numerals in "(iv)" or "IV." and reporter citations ("410 U.S. 113", "F.3d 1"). `LEGAL_WORDS` (`legal-words.ts`) holds 1,133 entries, each one the en_US dictionary doesn't know; a test checks that.
- The dictionary files are copied into `public/spelling/` and fetched by the worker on first use, so the editor's bundle doesn't carry them. Words the dictionary knows in one case count in their capitalized and all-caps forms, and in their possessive ("Twombly's").
- The worker answers in batches. The editor checks the blocks on screen first, then the rest while idle, a few milliseconds at a time. The word at the caret isn't underlined until the caret leaves it.
- Spell check is a card at the top right of the desk, as Google Docs' spelling card, not a dialog over the page: the text and the tinted word stay in view, and the card moves to the bottom right when the word would sit under it. It has the keyboard as it opens (Change); Escape or × closes it with the word selected.
- Ignore is per document, in this browser (OPEN-ITEMS). Show spelling suggestions (Tools > Spelling and grammar) is kept per person, like the ruler.

### Task 19: Images

A new migration, `<version>_document_images.sql`:

- `document_images (id, workspace_id, document_id, storage_path, content_type in png/jpeg/gif/webp, bytes up to 10 MB, sha256, width, height, uploaded_by, created_at)`;
- RLS through the document's wall;
- the private bucket `document-images`, made as `20261224000000_evidence_files.sql` makes `evidence`.

The server:

- `server/docs/image-store.ts` follows `lib/evidence-storage.ts`: hosted storage, local files and HMAC links. A small additive generalization of main's file is fine if cleaner; list it in the PR.
- Upload checks the document through `asViewer` and signs a PUT.
- `GET /api/docs/images/[id]` checks the wall and redirects to a short-lived signed read (404 for missing or walled, 403 cross-site).
- Pasting an image into another document copies it server-side.

The image node is `image` with `{ imageId, alt, width }`: inline, resized from its corners with the aspect ratio kept and by keyboard, and aligned by its paragraph. Format > Image > Alt text (⌘⌥Y) edits the alt text.

Tests:

- db `document-images.test.ts`: walls, firms, shape.
- Web route tests.
- e2e `docs-images.spec.ts`:
  - upload through the file chooser, paste and drop;
  - resize by mouse and keyboard;
  - alt text;
  - reload;
  - a person walled off the matter gets no image;
  - axe.

Built (2026-12-21): migration `20261224004240_document_images.sql`; nobody writes the table directly. Four functions do it: add, ready, discard and copy. `ready` is called only after the server has read the bytes back and checked their size, SHA-256 and kind (by their first bytes, never the name). Each image's file is written once. The node keeps `{ imageId, alt, width, height }`: the height lets the page lay out the image's box before the image loads. `server/docs/image-store.ts` is a standalone module beside `evidence-storage.ts`, and main's file is unchanged. Local links are same-origin and the HMAC is domain-separated.

Pasted images are handled in one call, `resolveImages`. It makes each image this document's own: an image already in this document keeps its id, and one from another document is copied, file and all. The editor runs it on paste and drop, and once a document can be edited, for images that came with File > Make a copy. An image the person can't read is taken out, with a toast.

A new image fits the text's width and 90% of a page's height. A corner drag is one undo step, and Escape cancels it. Size takes a width in inches, and the height follows.

---

## Slices 4 to 9 (outlined; each gets its tasks when it starts)

**4. Comments and Suggesting.** Started 2026-12-21; it ships in four PRs, as Slice 3 did.

- **Task 20: Comments (4a). Built (2026-12-21).**
  - Tables `document_comments` (threads and their replies) and `document_comment_reactions`. Readers are whoever can read the document. Nobody writes the tables directly: each change is a function that checks the walls first.
  - **A call where the blueprint is silent: a thread remembers its text by an anchor, not a mark in the document.** The anchor is the quote, 32 characters either side of it, and where it was (`@spector/core/docs` `comments.ts`). Anyone who can read the document comments, while one person at a time edits it.
  - The editor that's editing maps each thread's text through every change and writes the anchors back after each save (`document_comments_reanchor`). A reader finds the quote again where its surroundings match best.
  - In the editor:
    - Insert > Comment (⌘⌥M) comments on the selection, or on the word at the cursor. The text is highlighted, and the card sits beside it in the margin.
    - The active card is exactly level with its text, the others pushed up and down around it. The cursor going into a thread's text makes it active.
    - Each comment has replies, reactions (six emoji), and Edit and Delete for its author.
    - Resolve hides a thread. Open comment history (⌘⌥⇧A, the title bar's button) lists the open and resolved threads, with Reopen.
    - In a window with no room for the margin, the comments are that panel.
    - Others' comments arrive by a 15-second poll.
  - A document in the trash shows its comments for reading only.
- **Task 21: @mentions and assignment (4b). Built (2026-12-22).**
  - An @ in a comment, a reply or an edit lists the firm's members (M1's `MentionField`), and "@Priya Natarajan" in the text is a mention, read on the server against the members as M1's notes are (`mentionsIn`). The comment keeps whom it mentions (`document_comments.mentions`), and each name shows in the link color.
  - Whoever is newly mentioned, other than the author, gets a notice of a new kind, `comment`, added to M1's `notifications` the way Calendar and Agreements added theirs (its own migration, `notifications.document_comment_id`). It reads "Dana Okafor mentioned you in a comment on Bellhaven demand" with the comment's first line, and opens the document with the thread active (`/docs/<id>?comment=<thread>`). It's only as readable as the comment, and honors the Mentions setting.
  - A new comment that mentions someone offers "Assign to <first one mentioned>", as Google Docs does. It makes an M1 task for them on the document's matter (else its client), which M1's task trigger tells them about; they don't get the mention notice too. The card says "Assigned to …" ("Assigned to you", with Mark as done, for them). Resolving the thread completes the task, and reopening it opens the task again.
- **Task 22: Suggesting and Viewing (4c). Built (2026-12-21).**
  - The mode menu ends the menu bar's row (on the toolbar it took the room of the toolbar's own controls), and is in View > Mode: Editing (⌘⌥⇧Z), Suggesting (⌘⌥⇧X) and Viewing (⌘⌥⇧C), as in Google Docs.
  - In Suggesting, typing, deleting, pasting and formatting become suggestion marks (`insertion`, `deletion`, `modification`) signed by their author. The engine is `@handlewithcare/prosemirror-suggest-changes` (MIT): our own plugin runs it under its key, without its decorations, which walk the whole document on every change.
  - A change Spector makes itself (a whole-document swap, an image's id) is never a suggestion.
  - Accept and Reject are our own, after the library's: they settle one suggestion by its id and author, so someone's edit beside another person's suggestion is a suggestion of its own, and a paragraph setting is settled on its own.
  - Each suggestion has a card in the comment margin, in its author's color, saying what it does ("Replace: “roof” with “roof and gutters”"), with Accept and Reject for whoever is editing. The comment list shows suggestions with the threads, in order through the document.
  - Tools > Review suggested edits counts them, steps through them and accepts or rejects them all.
  - Viewing reads the document as it would be with every suggestion accepted, with no comments and nothing editable.
  - `DOC_SCHEMA` is 5: an older build that opens a document with suggestions is told to reload, not shown it without them.
- **Task 23: The phone layout (4d). Built (2026-12-22).** Read, comment, and accept or reject. Editing is limited to text.
  - Below 640px wide (Tailwind's `sm`), the text runs the screen's width on white, with no desk, sheet, ruler, menus or toolbar. The title bar keeps the title, the save state as an icon, Mode, the comments, and a ⋮ More menu: Undo, Redo, Add comment, Review suggested edits, Find in document and Word count.
  - A round Add comment button sits at the bottom right while the person can comment and isn't in Viewing. The comments are the panel, as in any window too narrow for the margin.
  - Editing is the text alone: a paste keeps only its text, and formatting comes only from keys a phone's keyboard doesn't have.
  - **A fix to Slice 4 found here:** a press on a comment or suggestion card's button no longer moves the keyboard focus, as in Safari. Focused, it made its card active at the press, and the cards moved under the finger (an open comment closing above), so Accept's click landed on the card instead.
- **Task 25: Sharing (5b). Built.** Share in the title bar opens Google Docs' Share dialog: add people, a role for each (Viewer, Commenter, Editor, or Remove), and general access for everyone else.
  - Sharing narrows what someone may do, never who can open the document: the matter's walls still decide that, and Add people offers only those who can open it. The owner always edits; someone with a share has its role; everyone else has the general access, Editor unless changed, so every document works as before.
  - The database enforces it (`20261224005740_document_shares.sql`, P0001 `read_only`): triggers on documents (text, title, page setup, trash, general access), the lease and requests to edit (editors), and comments and reactions (commenters and editors). `document_move` checks too; merging clients still moves every document.
  - A viewer or commenter opens it in Viewing, with "View only" or "Can comment" beside the title, and never takes the lease. Made a viewer while editing, an editor loses the lease at once; their next save is refused and the editor says so.

**5. Versions and sharing.** Table `document_versions`: a snapshot kept for every editing session (grouped as Google Docs does), named versions, compare any two (a diff in `@spector/core/docs`, `diff.ts`), restore one as a new version. Share: the matter team by default; colleagues added as viewers, commenters or editors (table `document_shares`), enforced in the editor and in RLS for writes. It ships in two PRs.

- **Task 24: Version history (5a). Built (2026-12-22).**
  - Table `document_versions`, kept by a trigger on the document's text: one person's saves within 30 minutes of the version's last save are one version. Someone else's save, a longer pause, a name or a seal starts the next. A new document's first text is its first version, and existing documents got theirs from their text now. Readers are whoever can read the document, the trash included. Nobody writes the table directly.
  - Naming (`document_version_name`, `document_version_name_current`) and sealing (`document_version_seal`) are functions that check the walls and the trash first.
  - **A call where the blueprint is silent: a restore seals the newest version first.** That way a restore within someone's 30-minute stretch never joins it, and the text before the restore stays in the history.
  - File > Version history has Name current version and See version history (⌘⌥⇧H, and the title bar's clock). The history covers the window: the version on its sheet, read only, and the versions down the right, grouped by day, newest first, with ↑ and ↓ to move through them.
  - Each version has a ⋮ menu with Name this version (or Rename) and Remove name. Only show named versions keeps the named ones and the current version.
  - Show changes compares the version with the one before it, or any other, word by word, in plain text (`diff.ts`).
  - Restore this version asks first, then puts the text in place through the editor, so it saves as the restorer's edit, becomes the newest version, and Undo takes it back. Only the person editing, in Editing mode, may restore.
- **Task 25: Sharing (5b).**

**6. Templates and clauses.** The template gallery (Firm and Spector, by category). Merge fields (`{{client.name}}`, `{{matter.number}}`, `{{responsible_attorney.name}}`, today's date…) as inline nodes that fill from the client and matter when a document is made, and flag any they can't fill. Save as template with fields marked; a firm template is approved by an admin before others can use it. Table `clauses`: the clause library, searched and inserted with numbering intact.

- **One library with Agreements (decided 2026-12-22, with no M6 owner running).** Docs keeps `document_templates` and Agreements keeps `agreement_templates`; the two never get a third table ([phase-4-templates.md](phase-4-templates.md)). What they share:
  - Merge fields use the Agreements' variable keys (`Client.Name`, `Matter.Number`, `Lawyer.Name`, `Agreement.Date`…, `VARIABLES` in `@spector/core/agreements`).
  - The record's values come from the same `recordVariables`, so the same key means the same value in a letter and in an agreement.
  - Clauses (6b) are one library: Agreements' `agreement_clauses`, whose clauses are already editor JSON (Task 27).
- **Task 26: Merge fields, Save as template, approval and the gallery (6a). Built (2026-12-22).** Migration `20261224010340_document_template_library.sql`.
  - `mergeField`: an inline atom `{ key }`, drawn as a chip `[Client name]`. `DOC_SCHEMA` is 6. Insert > Merge field picks one; Word and PDF write an unfilled field as its name in brackets.
  - A document made from a template has the fields the client, the matter, the firm and the lawyer fill replaced by their values, as its first save (`fillNewDocument`, `server/docs/templates.ts`). The rest stay chips, and the home says which ("Fill in Other party: the record doesn't have it.").
  - Spector's five starters now hold merge fields where they had bracketed blanks. Each has a category and a description.
  - File > Save as template saves the document as last saved, with a name, a category and a description (`document_template_save`).
    - An owner's or admin's template is approved at once. Anyone else's waits: only its maker and the admins see it or start from it, which the select policy enforces, so `document_create` refuses it for anyone else.
    - A document with images or open suggestions is refused, with the reason.
    - Names are unique within the firm, case aside.
  - The gallery filters by category. A waiting template says so. Admins approve it there (`document_template_approve`), and its maker or an admin removes a firm template (`document_template_remove`), with a second click to confirm. The home's strip shows approved templates only.
  - Tests: `document-templates.test.ts` (db), `writes.test.ts` and `file-calls.test.ts` (web), and `e2e/docs-templates.spec.ts`.
- **Task 27: The clause library in Docs (6b). Built (2026-12-25).** Migration `20261228000540_docs_clauses.sql`.
  - One table: `agreement_clauses` keeps each clause's agreement text in `content`, as before. A clause saved from a document also keeps its blocks as Docs wrote them, in `doc_content`, with the `DOC_SCHEMA` they were written in. Only the firm's own clauses can have one. When someone changes the text in Agreements, a trigger drops the Docs form, so the two never say different things; the edit dialog says so first.
  - `packages/core/src/docs/clauses.ts` turns one into the other. In an agreement a table becomes a line a row, a checklist becomes bullets, a merge field stays the same variable, and colors, sizes and indents go. A clause written in Agreements reads as headings, paragraphs and lists in a document.
  - Insert > Clause lists the firm's clauses and Spector's, by title or by any word in them, with a category filter. Beside the list is what the clause will say here: its numbers, and the record's names in its merge fields (or the fields, when "Fill in … from the record" is off). A click reads one; Enter, a double click or Insert clause puts it in. A field the record can't fill stays a chip, and a note says which.
  - It goes in after the paragraph the caret is in, as whole blocks: one undo step, and one suggestion while suggesting (two when it ends in a table at the end of the document). **Numbering:** a clause that is only a list of the kind the caret is in becomes items of that list. One that starts with such a list right after it goes on counting. Otherwise it starts at 1, as it was saved.
  - Insert > Save as clause keeps what's selected: in a list or a table, the items or rows chosen. It names the clause (its heading or first line is offered), sorts it into a category and replaces the client's and the matter's name and number with merge fields, unless the person keeps them.
  - **Approval waits for Phase 4.** The blueprint calls these the firm's approved clauses. Agreements' library has no approval, so anyone in the firm can save a clause and use it, from either module. Versions and approval come for templates and clauses alike in [phase-4-templates.md](phase-4-templates.md), Slice 2.
  - **Calls where the blueprint is silent:** someone who can only read a document can still keep a passage from it. Images and footnotes belong to their document, and a suggestion is only proposed, so a selection with one is refused with the reason. Page breaks and tables of contents are left out, and dates and names of people or records become plain text.
  - `POST /api/docs/[id]/clauses` reads the library as the signed-in member, with the values of a record they can open. What's searched for is in the body, never in the address.
  - `doc-schema.test.ts` lists what a clause may hold: a new kind of text has to be put on one side.
  - Tests: `clauses.test.ts` (core, the editor, the server), `clause-dialogs.test.tsx`, `agreement-templates.test.ts` (db) and `e2e/docs-clauses.spec.ts`.

**7. Word, PDF and print.** .docx import with headings, numbering, tables, footnotes and headers (through the Python service's document parser, or `mammoth` if it keeps numbering), .docx export (`docx`), print with a print stylesheet that matches the page, and Download as PDF. Tracked changes in Word stay for Phase 4. Started 2026-12-21; one PR.

- **A call where the blueprint is silent: suggestions go out as if every one were rejected.** Word, PDF and print leave out text and nodes marked as insertions, write text marked as a deletion as plain text, and ignore suggested format changes (`asRejected` in `@spector/core/docs` `export.ts`). Only agreed text leaves Docs. A Word file's own tracked changes are read the same way. Suggestions as Word's tracked changes are Phase 4.
- **A call where the blueprint is silent: Word files are read in TypeScript, not by the verify service or `mammoth`.** The verify service's parser (python-docx) keeps only the text. `mammoth` loses headers and footers and each list's scheme. The server reads the file's XML itself (`server/docs/word/read-docx.ts`, with `fflate` and a small XML reader that refuses document types).
- **Task 30: Download as Word. Built (2026-12-21).**
  - File > Download > Microsoft Word (.docx). `GET /api/docs/[id]/download?format=docx` reads the saved document as the signed-in member, so the walls apply. A document behind a wall reads as missing, and so does one gone from the trash. The answer is `private, no-store`. The file is named after the title, with the characters no computer allows taken out (`downloadName`), and an RFC 6266 header keeps a dash or an accent in the name.
  - The editor saves first. If the latest changes can't save, the download waits and says why, so it never leaves them out.
  - `server/docs/word/model.ts` turns the saved JSON into a model that both writers use. `write-docx.ts` writes it with `docx` 9.16.2 (pinned). The file has:
    - Title, Subtitle and Heading 1 to 3 as Word's styles. Bold, italic, underline, strikethrough, super- and subscript, colors, highlights, sizes, fonts and links.
    - Alignment, indents and line spacing. Page breaks. The paper, margins and orientation.
    - Bulleted and numbered lists as Word's own lists, legal numbering included. Restarts and continued lists keep their numbers; a test checks Word's labels against the editor's.
    - Checklists as Word's checkboxes. Tables with header rows, merged cells and column widths.
    - Footnotes as Word's footnotes. Headers and footers with page numbers and page counts, and Different first page.
    - The table of contents as Word's TOC field, its page numbers filled in.
    - Images from the document's own images, read with the person's rights. One that can't be read becomes its alt text in brackets.
    - Chips as their text. Marks the converter doesn't know are skipped.
  - **A call where the blueprint is silent: the page's font (Source Serif 4) is Times New Roman in Word, and Instrument Sans is Arial.** Word doesn't have Docs' web fonts.
- **Task 31: Download as PDF. Built (2026-12-21).**
  - File > Download > PDF document (.pdf), through the same route (`format=pdf`). No browser runs on the server.
  - `server/docs/pdf/write-pdf.ts` lays the Word model out with `docx/layout` (Word's own line breaking and pagination rules, so the PDF and the .docx break pages alike). It draws the pages with `pdf-lib` in the standard PDF fonts: Times, Helvetica and Courier.
  - Each page has its header, footer and page numbers, and its footnotes at its foot under a rule. Numbered lists keep their labels. Tables have their borders, shaded header rows and merged cells. The table of contents has dot leaders, page numbers and links to its headings. Links stay links.
  - A 30-page agreement makes a 34-page PDF in about 14 seconds on a loaded machine (the test's limit is 60). The route allows 60 seconds.
- **Task 32: Open a Word file. Built (2026-12-21).**
  - Upload on the Docs home, and Upload a Word file in File > Open. The person picks a .docx, then where to file it, and it opens as a new document named after the file.
  - A .doc, another kind of file, an empty file or one over 20 MB is refused before anything is sent, with the reason (`wordUploadProblem`).
  - **A call where the blueprint is silent: the browser takes the pictures out before sending.** A hosted function takes at most 4.5 MB per request, and Docs doesn't bring pictures in. The browser sends only the file's XML (`word-file.ts`), at most 4 MB.
  - `POST /api/docs/import` makes the document, saves the text read from the file as its first revision, and sets its page setup, all in one transaction. The database decides where the person may file it, as it does for File > New.
  - The reader keeps:
    - Headings (by style, the styles they're based on, or outline level; Word's levels 4 to 9 become Heading 3), Title and Subtitle.
    - Alignment, indents and line spacing.
    - Bold (also through character styles such as Strong), italic, underline, strikethrough, colors, highlights, sizes, the fonts Docs has, links (web, mail and phone only) and super- and subscript.
    - Lists, with each list's scheme read from Word's levels, restarts and continued lists. Numbered headings set the document's heading numbering.
    - Checklists. Tables with header rows, merged cells down and across, and column widths.
    - Footnotes, and endnotes as footnotes. Page breaks.
    - Headers and footers with their page numbers, and Different first page. The paper, orientation and margins.
    - A table of contents becomes Docs' own.
  - Pictures, equations and comments are left out, and so are a file's tracked changes (read as if rejected). A notice after the upload says which.
- **Task 33: Print. Built (2026-12-21).**
  - File > Print, the toolbar's printer and ⌘P (Ctrl+P) anywhere on the page print the document. The page's ⌘P replaces the browser's.
  - The print stylesheet (`doc-print.tsx`) prints the pages as drawn, on the document's paper with no browser margin: one sheet of paper per page. Each page keeps its header, footer, page number and footnotes, and the text stays where the layout put it. The menus, toolbar, ruler, outline, comment margin, comment and spelling highlights, and suggestions are left off, and the colors are always light.
  - The page's gaps lose the 12px of desk between pages, so every page lines up with its sheet of paper. A test prints the document to PDF in the browser and checks it has one sheet per page.
  - Pageless, or in a window too narrow for whole pages, the browser makes its own pages on the document's paper and margins, with the footnotes after the text.

**8. AI in Docs.** New gateway features with structured outputs, versioned prompts, recordings for replay and an eval set each: Ask about the document (links to paragraphs; reads only this document unless asked to use the matter's files), Summarize (each point linked), Defined terms (findings only), List dates (each with Add to calendar once Calendar exists), Compare versions (each change linked), Translate (a new document). The selection menu (rewrite more protective, plainer, shorter or more formal; explain; tighten; expand; insert a clause; ask). Help me write on an empty line. Smart fill. Draft with AI: the dialog, an editable outline, sections arriving one at a time, each AI paragraph marked until edited or accepted, citations marked unchecked until Phase 2, any section redrafted, the draft discarded.

Built on the pattern in [ai-slices.md](ai-slices.md), one pull request a task. On 2026-12-28 the owner widened it: what a lawyer would expect of Gemini in Google Docs, and then what only connected products can do. That added Tasks 42 to 45. **In order: 36, 37, 42, 39, 40, 43, 38, Smart fill, 41, 44, 45.**

- **Task 36: Ask and Summarize. Built (2026-12-28), on for the live site since 2026-12-29, with no live eval run yet** (`docs-read`). Migration `20261228001028_product_ai_purposes.sql` (work-log names only). The Spector panel beside a document (the title bar's AI button, Tools > Ask Spector, ⌘J), as Agreements has it.
  - Ask answers from this document (and, since Task 42, the firm's records). Each point links to its paragraphs: a click goes there and marks it. A number (in figures or in words) or a quotation that isn't in those paragraphs says "Check against the text", with the number or the words. When the document doesn't say, the panel says so.
  - Summarize gives the document's main points, each linked.
  - The text is saved first, then read on the server as the person asking. Anyone who can open the document can ask, a viewer too. Nothing in the document changes. When someone else has saved since the page was opened, the page shows the newer text, so the links land.
  - A paragraph is found again by its words after an edit, or the panel says the words aren't there any more.
  - The questions stay in the panel until the document is closed. They aren't kept: the chat is for that.
  - The page gives the panel room, as it does the record preview: in a window with too little left for whole pages, the text takes the width there is. Below 1024px the panel covers the page.
  - 21 eval cases (`packages/evals/datasets/features/docs-read.jsonl`) on three invented documents: what an answer must say and link to, a suggested change, a whole paragraph that's only suggested, a table with empty cells, two clauses that disagree, a footnote, a blank, questions the document can't answer, and a planted instruction. `evals:features docs-read` runs them live.
  - Tests: core (passages in order, the way back from a passage to its paragraph), brain (what's kept, dropped and marked, and text that tries to give orders), the switch and the run, the route (walls, another site, a document too long), the panel, the cases and their scoring, `docs-ai.spec.ts` with axe, by keyboard and on a phone.
- **Task 37: the selection menu. Built (2026-12-28), on for the live site since 2026-12-29, with no live eval run yet** (`docs-rewrite`; Explain and Ask are `docs-read`'s). No migration. A Spector button by the end of what's selected, with More protective, Plainer, Shorter, More formal, Tighten, Expand, Explain and Ask about this. The rewrites are in the Tools menu too.
  - A rewrite comes back in a card that shows what would change, the old words beside the new. **Suggest it** puts it in the text as the person's own suggestion, only the words that change, and one undo takes it out. Nothing changes before that.
  - The browser says which stretches are selected, and the server reads them from the last save. If the text there differs, it says to select it again. If it changed while the card was open, the rewrite can't go in.
  - Code, and words with a suggestion on them already (new text, taken out or in another format), can't be rewritten: a second suggestion would take the first one's place. It says so.
  - Chips, merge fields, footnotes and line breaks are kept: a rewrite that loses one isn't shown. Numbers and quoted words it added or dropped are named on the card.
  - Up to 20 paragraphs or 8,000 characters. Only someone who can edit the document gets the rewrites; a viewer has Explain and Ask.
  - Explain and Ask about this are answered in the panel, about the words selected, each point linked. The server reads those words from the document too, with what's only suggested marked.
  - 17 eval cases (`docs-rewrite.jsonl`): each number, party and "not" must be in the clause it belongs to. Three more for `docs-read`, about a selection.
- **Task 42: the firm's records. Built (2026-12-28), on for the live site since 2026-12-29, with no live eval run yet**, with `docs-read`. No migration.
  - A question in the panel is answered from the document first, then from what the firm has on its client and matter, and on any client or matter the question names: people, parties, facts, agreements, offers, invoices, unbilled time, the calendar, tasks, activity, meetings, pages and other documents.
  - Each point links to its paragraph, or to the record, which opens in a new tab. When the document and a record disagree, the answer says so and links both.
  - It's read as the person asking. What they can't open is absent, and nothing says so. A client who declined AI use is left out and named. Settlement instructions, counsel's notes, private meeting notes, mail and messages are never read.
  - A follow-up ("And when is it due?") keeps the client the last question named.
  - The summary is still the document's own.
  - One reader for every product (`server/ai/records.ts`), described in ai-slices.md.
  - 35 eval cases in `docs-read` now, 11 with an invented matter's file: an answer from one record, one from both, an amount owed told from the total, two clients kept apart, a date already past, a planted instruction, and a question neither answers.
- **Task 39: Help me write.** Two pull requests.
  - **At the cursor. Built (2026-12-29), on for the live site since 2026-12-29, with no live eval run yet** (`docs-write`). No migration. Insert > Help me write, or the round Spector button in the margin by a blank line, opens a card. The lawyer says what to write in their own words, reads what comes back, then takes it, asks for a change ("add a grace period"), or presses Shorter, More formal or Try again. The drafts before stay a click away.
    - **Suggest it** puts the text in as the person's own suggestion, whatever mode they're in, and one undo takes it out. Nothing in the document changes before that.
    - It's written for its place: right after the clause or paragraph the caret is in, in the middle of a numbered list too. A clause after clause 8 is shown as 9 and goes in as 9, and a clause added above it meanwhile makes it 10 in both. A section asked for in the middle of a list is a clause of it, with what's under its heading inside it. A paragraph takes the font, size and spacing set by hand on the one before it.
    - If newer text comes in while the card is open, it finds its place again, or says that place is gone.
    - It's written from the document, the request and the firm's records on the document's client and matter. @ brings in up to five more clients, matters or documents, and a document that's brought in is read as it stands. The card links what the text came from.
    - What was asked for in one change still stands in the next: "make it 5%", then Shorter, keeps the 5%.
    - What nothing gives is a blank that says what's missing ("[NEEDED: the late charge's rate]"), highlighted and listed. Where two sources disagree, the blank asks which is right. A day, figure, quotation or citation that isn't in what was asked for or in what the text names is listed under "Check these".
    - It never writes a signature, initials or the date someone signs, and cites no case that nothing it was given names.
    - Only someone who can edit the document has it. A client who declined AI use is left out, as in the panel.
    - 18 eval cases (`docs-write.jsonl`): a clause with and without its figures, a letter, a heading and its section, text from a record, two records that disagree, a draft made shorter, one added to and one changed twice, a question it should turn down, and a planted instruction.
  - **In one's own words, on what's selected and in the panel. Built (2026-12-29), on for the live site since 2026-12-29, with no live eval run yet** (`docs-rewrite` and `docs-read`). No migration.
    - **In your own words** is first in the selection's menu, and in Tools > Rewrite what's selected. The card asks what to change ("make it 30 days, and only for our client"), with @ to bring in a client, matter or document. What comes back is changed again the same way as in Help me write, and a rewrite from the menu can be too. The drafts before stay a click away.
    - The change is made from the whole document and the firm's records, not only from what's selected. The card links what it came from, and lists what's in none of it.
    - Asked for a new clause there, it says so and offers to write it after what's selected. Asked a question, it sends the person to the panel.
    - **In the panel,** "Add a late fee clause after the rent" or "Give the client sixty days to pay, throughout" isn't answered: it opens in the document, in Help me write or in a card that shows every clause it would change, with its number. The page goes to the place. Nothing goes in until **Suggest it**. The panel says where, and opens it again.
    - Someone who has gone back to typing in the text, or has begun on the next question, isn't taken from it: the panel offers to open it instead. So it does when a draft is open in the document already, which it never replaces by itself.
    - "Should we add a late fee?" is a question, and is answered. "Add one", after it, is written with what "one" was, and with no figure nobody said. A figure an earlier answer couldn't back isn't passed on as the person's own: they have to say it.
    - Someone's newer save doesn't strand the card: it finds its clause again, or says the clause changed.
    - @ in the panel brings in up to five clients, matters or documents. They stay for every question until taken out, and go along with what's opened in the document.
    - On a phone the panel answers questions only, and says new text and changes are for a computer.
    - Eval cases: 12 for changes in one's own words (`docs-change.jsonl`, run with `docs-rewrite`, 29 in all), and nine more in `docs-read` (44 in all): new text and changes handed on for the right place, one that leans on an earlier answer, and two questions that only sound like a request.
- **Task 40: Draft with AI.** A whole document from the matter's file, the firm's templates and clauses first. An outline to edit, then sections one at a time, each AI paragraph marked until edited or accepted. What isn't on file stays a blank that says what's needed. No invented cases or citations. In two pull requests.
  - **The outline, the writing and the marks. Built (2026-12-29).** Off on the live site until `docs-draft` is added to `SPECTOR_AI_FEATURES`; no live eval has run. No migration.
    - It starts from the tile on the Docs home (which files the document first), or from Insert > Draft with AI in an open one. The request is in the person's own words, with @ to bring in up to five more clients, matters or documents. It works on a phone too.
    - **The outline comes first:** a title, up to 20 sections with a line on what each says, whether they're numbered, and what the document needs that isn't on file. All of it can be changed by hand or by asking ("add a section on insurance"). What's missing can be typed there, or left as a blank.
    - **Then it writes one section at a time into the document,** each from what's been written and changed so far. **Stop** works at any point. After a reload or a closed panel it goes on from there, and a section that can't be written can be tried again or left out. While the panel is closed, the band over the page says how far the draft is, or that it isn't finished. What it wrote can be taken out for another outline; what a person has kept, changed or suggested a change to stays, and so does an earlier draft.
    - **Each paragraph has a line beside it until somebody has read it:** they change its words, or choose **Keep it** or **Keep all** in the band. A new style, a split, Replace all or a change that's only suggested doesn't count as reading. The line is amber where a day, figure, quotation or citation is in nothing Spector was given, a title or a heading included, and the band says which. The marks are saved in the document, so everyone who opens it sees them. They don't print and don't go into a Word file or a clause, and a document that has them can't be saved as a template.
    - Sections are numbered only where that doesn't number headings a person wrote. A document somebody has named keeps its name.
    - The rules for new text are Help me write's: blanks that say what's missing, a question where two sources disagree, no signature, initials or signing date, and no case nothing names. A figure only the outline has isn't taken as given, and neither is one an earlier section had from nowhere.
    - 16 eval cases at first (`docs-draft.jsonl`): eight outlines (a contract, letters, a change to an outline, a request that's a question, one with nothing on file, a planted instruction) and eight sections.
  - **A word before it goes out. Built (2026-12-29).** No migration, no AI call and no switch: it reads the document and nothing else.
    - **Download and Print (⌘P too) ask first** when the document has paragraphs Spector wrote that nobody has read, or blanks still to fill (`[NEEDED: …]`), wherever those blanks came from. The question says how many of each, how many have something to check, and names the first three blanks. **Read them first** goes to the first one; **Download anyway** and **Print anyway** go on. A finished document goes without a word.
    - **Share says the same** over the people, and doesn't stop anyone: they're the firm's own, and they see the marks too.
    - A blank that's only suggested isn't in what goes out, so it isn't counted. The browser's own File > Print can't be held.
  - **The firm's own clauses and templates. Built (2026-12-29),** with the same switch. No migration.
    - **The outline uses the clause library** (Slice 6b's, which Agreements shares): where a clause says what a section should, the section is that clause, and the outline says so. It goes in word for word with the client's and the matter's details filled in, and no AI call is made for it. In a numbered document its paragraphs are numbered with the rest, unless the clause has numbers typed in it already or stands under no heading (a signature block). **Have Spector write it** gives it up for Spector's own words, and back. A clause somebody has since taken out of the library can be written instead, there and then.
    - Its own heading is the section's. In a numbered document its paragraphs count as 1.1, 1.2, as the rest do. Its paragraphs are marked unread too: somebody has yet to say it fits.
    - **A template for the very document asked for is offered over the outline.** Use the template puts it in an empty document as it is, details filled in, like a document made from it: nothing in it is marked, and one undo takes it out.
    - Merge fields that nothing fills are listed with the blanks, and count as blanks in the word before a document goes out.
    - The model chooses from the title and the first 180 characters of each, so an outline's call stays small. 6 more eval cases, 22 in all.
  - Writing one section again is Task 39's: select it, then In your own words.
- **Task 43: Proofread.** Spelling, grammar and slips, each a suggestion to take one at a time or all at once. It leaves names, citations, defined terms and quoted words alone. The free dictionary check of Slice 3 stays.
  - **Built (2026-12-29).** No migration. Its switch is `docs-proofread`, and it's in Ask Spector's panel, so `docs-read` has to be on too.
    - **Asked for** from Tools > Spelling and grammar > Proofread with AI, from the panel's suggestions, or in the person's own words ("fix the typos"). Words like those are recognised by code, so they cost one call and not two. A request about part of the document, or for anything besides, is a question as before.
    - **The list** shows each slip in its line, the old words beside the new, with Fix, Leave, and Show, which goes to the place. **Fix all** makes the plain ones as one step to undo. It keeps up with the text: undo a fix and it's there to make again, put one right by hand and it says Fixed. A fix goes only where its words still stand with the words that were around them.
    - **Fix all takes only what code can tell is a slip:** a word the dictionary doesn't have put right, a verb that agrees, "a" for "an", a pair like "form" and "from", a word typed twice, a small word or the last period put in. The dictionary is the one the page underlines by, with the firm's own words (`server/docs/misspelled.ts`). If it can't be read, more fixes wait.
    - **Look at these first** holds everything else, made one by one: one real word for another ("lessor's" for "lessee's", "pays" for "paid"), "shall", "not" and words like them, a comma or a bracket, and any word with a capital, which may be a name or a defined term.
    - **A fix goes in the way the person is editing:** as their edit, or in Suggesting as their suggestion. They've already seen the old words and the new, so it isn't a suggestion to accept a second time. The spelling card does the same.
    - **Code decides what a fix may touch,** whatever the model says: never a number, a sign, a time, a date, a section or exhibit, a citation, quoted words, an address, a blank, the client's or the matter's name, a word of a defined term, or a British spelling. More than six changes is a rewrite, and is dropped.
    - Up to 30,000 characters are read at a time. A longer document says so, with Proofread the rest.
    - What Spector drafted and nobody has read stays marked: a fixed slip isn't a reading.
    - 16 eval cases (`docs-proofread.jsonl`): slips planted in letters, contracts and briefs, two documents with nothing wrong, and things that only look wrong (names, Latin, British spelling, quoted messages, odd figures, an instruction inside the text).
- **Task 38: findings.** Defined terms, dates (Add to calendar, confirmed) and Compare versions, each linked. Then the document against the records: an amount, a date or a name that differs from the agreement, the invoice, the calendar or the client's own page, linked to both.
  - **First part, built (2026-12-29): terms, dates and what changed.** No migration. Its switch is `docs-findings`, and it's in Ask Spector's panel, so `docs-read` has to be on too. The checks against the records are the second part, below.
    - **Three buttons over the question box:** Defined terms, Dates, and What changed, which asks since which version. The answer is one more in the panel, every line a link to its place in the text. Nothing in the document changes.
    - **All three read the document as it stands.** Words only suggested aren't in it yet, and words suggested out still are.
    - **Defined terms** puts what to check first: a word used as if it were defined (with the term it may stand for), a term defined twice, and a term that's never used. Then each term, what it covers and how often it's used. The model names them; code finds the definitions and counts. One and many are the same term ("Party", "Parties"), "Base Rent" isn't a use of "Rent", and a heading isn't a use. An index that says a term "has the meaning in Section 4.1" isn't a second definition.
    - **Dates** lists each date, deadline and period by the document's own words, with what happens then. Code reads the day, and only from words that are the date itself. One still to come has Add to calendar: the calendar's new-event page in a new tab, filled in as an all-day deadline on the document's matter, for the person to look over and save. "Thirty days after closing" and "180 days before April 30, 2031" are listed and have no day, since nobody has worked it out. For a document on no matter, the event gets the day and a link back, and the person names it.
    - **What changed** compares the text and its footnotes with an earlier version. Code finds the changed paragraphs and only those are sent, so a long document costs little. A suggestion made, accepted or turned down is a change, and so is a paragraph moved. Numbers and quoted words in what Spector says are looked for in the words before and after. A change it says nothing about is listed under Also changed, so nothing that changed goes unlisted. More than 150 changed paragraphs is too many for one comparison, and it says so.
    - What had to be left out of a list is counted under it.
    - A number or a quotation that isn't in the text a line points to is marked "Check against the text", as in the panel's answers.
    - 18 eval cases (`docs-findings.jsonl`).
  - **Second part, built (2026-12-29): the document against the records.** The same switch, `docs-findings`. No migration.
    - **Check the records,** beside the other three buttons, reads the document's client and matter: the client's own page and people, the fact sheet, agreements, offers, invoices, the calendar and tasks. It's read as the person asking, so somebody who can't see billing is told nothing of an invoice.
    - **What differs comes first:** the document's words with a link to their place, and the record's words with a link to the record. Where another record does say what the document says, that's named too. What's the same is behind one line, so a lawyer can see what was compared.
    - **The model never says whether two things match.** It copies a value from the document and the same thing from a record. Code finds both copies where they're said to be and compares them (`same-value.ts`): "Fourteen Thousand Two Hundred Dollars ($14,200.00)" is $14,200, ten days isn't ten business days, and Harbor Point LLC isn't Harbor Point Inc. A copy that stops short is read to its end, so "June 5" out of "June 5, 2026" is never the same as June 5, 2027.
    - **It gives a verdict only when it's sure.** Code reads the unit, the currency, what a rate is by, a range, a fraction and a time zone on both sides. Where the two can't be told apart or together (one month and thirty days, a time with no zone, a company's short name), they're listed under "Compare these yourself", in the words of each. Nothing found is left out without a word: what wasn't where Spector said is counted.
    - **It compares with what's so now.** Drafts, and agreements and invoices that are void, declined or expired, aren't read. An offer, an agreement not everyone has signed, and a fact that isn't verified say so beside the record's words. The calendar is read two months back and a year ahead. An agreement read only in part is named.
    - It reads the document as it stands. A value that's only suggested is compared too, and marked "Only suggested".
    - It says that only what was found in both is compared: an amount no record has isn't called right or wrong.
    - A name in the document looks up nobody else. The other side may be another client of the firm's.
    - 14 eval cases (`docs-records.jsonl`, about $0.30): changed terms, the same terms written another way, an invoice's total against what's owed, one invoice against another, one figure for two things, a month against thirty days, an offer against what was agreed, another lease, and instructions planted in the document and in a record.
- **Smart fill** for merge fields: the value copied from the record by code, with where it's from.
  - **Built (2026-12-29).** No migration. Its switch is `docs-fill`, and it's in Ask Spector's panel, so `docs-read` has to be on too.
    - **Asked for** from Tools > Fill in the blanks with AI, from the panel's suggestions when the document has a blank, or in the person's own words ("fill in the blanks"), which code recognises.
    - **What a blank is** (`packages/core/src/docs/blanks.ts`): a merge field nothing filled, `[NEEDED: ...]`, a placeholder in brackets ("[Hourly rate]", "[INSERT ADDRESS]"), or a line to write on. Not a blank: "[sic]", "[T]he", "[Exhibit A]", a sentence in brackets, a choice to tick, a contents line's dots, quoted words, code.
    - **The same blank twice is filled everywhere,** when its words say which thing it is ("[Hourly rate]"). "[Name]", "[Amount]" or "[Date]" under two parties is two blanks. In a table, the row and the column say what a blank is ("Partner, Hourly rate").
    - **What's for whoever signs is never filled, or sent:** a signature, initials, the day it's signed, a signer's name under a line, a witness or a notary, in a merge field and in brackets too. The panel says how many it left.
    - **The client's and the matter's own pages come first,** with no model: the client's name and address, the contact, the matter's name and number, the lawyer, the firm. For the rest, the blanks and the words around them go with the firm's records on that client and matter, and not the document. The records are the ones Check the records reads, as the person asking.
    - **The model only says which record answers which blank.** Code copies the value out of that record, whole (`features/blanks.ts`, which Agreements can use too), and writes the calendar's "Fri, Jan 8, 2027" as January 8, 2027. Words that aren't in the record are dropped.
    - **The list** shows each blank with its value and a link to where it's kept. **Fill all** puts in the ones with a single answer, as one step to undo. Where the records don't agree the person picks, and one from an unsigned agreement, an offer or a fact nobody has verified says so and is only filled by itself. What nothing on file answers is listed to fill by hand. A document with more than 60 blanks for the records goes on when asked.
    - **Blanks are followed from when they're asked for,** through whatever is typed meanwhile, so a value never lands in another blank that reads the same.
    - **A value goes in to suit the words beside it:** "$5,000.00" after a "$" is 5,000.00, and "$14,200 a month" before "per month" is $14,200. One that doesn't fit them (another unit, another year) is left for the person to write in. It goes in the way the person is editing, as their edit or in Suggesting as their suggestion.
    - When a client declined AI use, what their own page says is still filled, since no model reads anything, and the panel says why the rest wasn't looked for.
    - 15 eval cases (`docs-fill.jsonl`, about $0.30): terms of a signed agreement, a table's rows, one figure a record gives twice, lines known only by their words, records that differ and that agree, blanks nothing answers, a payment that only looks alike, one side's address and the other's, an offer against what was agreed, and instructions planted in the document and in a record.
- **Task 41: Translate,** into a new document.
  - **Built (2026-12-29).** No migration. Its switch is `docs-translate`.
    - **Asked for** from Tools > Translate document, from the More menu on a phone, or in the person's own words in the panel ("translate this into Spanish for the client"), which code recognises. A question about one clause in another language is still a question.
    - **The new document is beside this one:** the same client, matter and folder, named "Dock lease (Spanish)" unless the person says otherwise. This one never changes. Whoever may make a copy of it may translate it.
    - **18 languages,** all read from left to right (`packages/core/src/docs/translate.ts`), English among them, for a document that came in another one.
    - **A part at a time.** The dialog says which part it's on. Stop keeps what's done while the page is open, and Continue goes on from there. A part that can't be translated can be left as it is, and then each of its paragraphs is marked as it was. If the document changes meanwhile, it starts again. Nothing is saved until every part is done.
    - **Only words go to the model.** Headings, lists, tables, numbering, pictures, bold and links are put back by code, and so are tabs and underlined gaps, which is where people sign. A chip, an unfilled merge field, a footnote's number and a gap go in as tags the model has to return, once each.
    - **Defined terms stay the same throughout:** each part gets how the parts before it put them.
    - **Code compares the two.** A figure, a currency, a date's month, a blank or a citation that isn't the original's is listed on its paragraph, and so are words that lost their link or their bold. A paragraph that lost something it holds stays in its own language.
    - **Every paragraph is marked as unread,** as in a draft, with "Check $500 against the original" where the two don't match. One that reads as it did in the original says to see whether it needs translating, unless it's only names. A header or a footer can't carry a mark, so one with something to check stays as it was, and the message at the end says so. The dialog says to have somebody who knows both languages read it, and that a court may ask for a certified translation.
    - **The document knows its language** (a setting on the document, schema 9): the page and a Word download say so, and Docs' own English spell check is off in it.
    - Suggestions nobody has accepted aren't translated. A client who declined AI use stops it.
    - 14 eval cases (`docs-translate.jsonl`, about $0.20): terms, amounts and dates kept, a term put as an earlier part put it, "shall", "may" and "must not" kept apart, citations, a court's name, bold and a filled-in name, a footer, blanks, a mistake left as it is, instructions inside the document, Chinese, into English, and a document that's in the language already. They check what code can: nobody has judged how well a translation reads.
- **Task 44: hand work on.** A date, task, agreement, time entry or message from the document, on the chat's own cards, each confirmed by the person.
  - **Built (2026-12-29).** No migration. Its switch is `docs-hand-on`, and it's in Ask Spector's panel, so `docs-read` has to be on too.
    - **Asked for in the person's own words** in the panel: "Make tasks from what this leaves us to do" (also a suggestion there), "Assign Priya the list of movers", "Put these dates on the calendar", "Log 1.2 hours for drafting this", "Tell the team this is ready to review", "Start an engagement letter for this client". With words selected, it's about those. Code decides that it's a request for work (`asksToHandOn`). One that turns out to be a question is asked as a question.
    - **One card for each thing, eight at most,** on the chat's own cards (`components/chat/change-proposals.tsx`). Nothing is made until its Confirm, one card at a time. Each can be changed first: the title, who it's for, the day, the time, a reminder, the hours, the message. It links to its place in the document.
    - **What's made is the product's own:** a task or an event on the document's matter (or its client), a time entry, an unsent draft in the matter's own channel (the client's only for a document on no matter), a draft agreement from the firm's template or blank. Each goes through that product's own action, so what the person may not do there they can't do here. Undo takes it back the same way, unless somebody has changed it since, and the document's link is on the task, the event and the message.
    - **Days, people and lengths are worked out by code** from the words as they were said. "By Friday" counts from today. A document's "within ten days after the payment" stays open, and the card says so. A name that's nobody at the firm, or two people, is asked about. Time is never estimated: the card waits for the hours, and does for a length that can be read two ways ("2-3 hours"). "At 2:30" is in office hours, as everywhere times are typed. "5 p.m. Eastern" is put on the firm's clock, and the card says so. Work done "on Monday" was the last one. A filing due at 11:59 p.m. is on all day, with the time in its notes.
    - **What to look at first is on the card:** an open task like it, what's on the calendar that day already, a day that has gone by, a figure that isn't in the document. A task on no matter says the whole firm can see it, and doesn't name the document.
    - Whatever the document leaves to another party isn't offered. A client who declined AI use stops it.
    - 21 eval cases (`docs-hand-on.jsonl`, about $0.35): one side's duties and not the other's, days written and days that hang on something else, a colleague named, a selection, court dates with times, a time without AM or PM, one on another clock, hours said and unsaid, work done on a past day, a message, the right template of three and none, two things in one request, a question that begins like a request, and an instruction inside the document.
- **Task 45: side by side with Gemini in Google Docs.** What's missing is built or listed before Slice 8 is called done.
  - **Compared on 2026-12-29** with Google's own help pages for Gemini in Docs and its 2026 updates.

    | Gemini in Google Docs | Docs with Spector |
    | --- | --- |
    | A side panel that answers, summarizes and suggests what to ask | Ask Spector (Task 36). Each point links to its passage. |
    | Bring in files with @ | @ for clients, matters and documents (Tasks 39 and 42), and the firm's records without being asked. |
    | Help me write, at the cursor | Help me write (Task 39). |
    | A whole first draft | Draft with AI (Task 40), from an outline, the firm's clauses first. |
    | Rewrite, shorten, change the tone, or one's own request | The selection menu (Tasks 37 and 39). It always goes in as a suggestion. |
    | Proofread | Proofread (Task 43). |
    | Fill in a template | Smart fill, with each value copied from its record. |
    | Translate the document | Translate document (Task 41). |
    | Sum up comments, find what's open, act on them | **Built with this task,** below. |
    | Not in Gemini | Checked against the firm's records and defined terms (Task 38), and work handed on to tasks, the calendar, time, messages and agreements (Task 44). |

  - **Missing, and listed** in [OPEN-ITEMS](../OPEN-ITEMS.md), "From Docs AI, beside Gemini": writing in the style of another document, a selection made into a list or a table, reading aloud, dictation, pictures and diagrams, saved prompts, a thumbs up or down, help about Docs itself.
  - **Left out on purpose:** answers from the web in this panel (that's Research, in the chat), and Gemini's actions in Drive, Gmail, Sheets and Slides.
  - **Comments: built (2026-12-29).** No migration. Its switch is `docs-comments`.
    - **Draft a reply,** under the box in a thread. It's written from the document, the thread and what the person typed ("the closing one, but lets say so"), and goes in the box for them to change and post. Back to my words undoes it. It links to the passages it rests on, and says which figures are in none of them. A yes, a no or a doubt they typed stays one.
    - **It doesn't decide for them.** Where the comment asks for a decision or for something to be done, or the document doesn't say, it says so and writes nothing.
    - **It never uses the firm's other records,** since everyone who can open the document reads its comments.
    - **Make this change** puts what the thread asks for on the selection's own change card, for the paragraphs the comment is on. It's read first and goes in as a suggestion, and the thread stays open. This part needs `docs-rewrite` on, and someone who can edit.
    - **"What's still open in the comments?"** is suggested in Ask Spector's panel when a thread is open, and any question about the comments is answered from them. A point opens the thread it rests on. This part needs `docs-read` on. Threads go to the model only for a question about them, 40 at most, open ones first.
    - A client who declined AI use stops all of it.
    - 13 eval cases (`docs-comments.jsonl`, about $0.20), and three more in `docs-read.jsonl` for questions about comments.

**9. Acceptance.** A side-by-side review against Google Docs' home and editor, the screen-reader pass of the editor and its menus, the phone layout, and the acceptance list below as Playwright tests.

- **Task 34: Acceptance. Built (2026-12-25).** No migration.
  - Docs' home, menus, toolbar and shortcuts were compared with Google Docs' and its own list of shortcuts. What was missing and is there now:
    - **Starred on the Docs home**: a toggle beside the filters (`?starred=1`), a star on every starred row and card, and Star and Unstar in a row's menu, with Undo. A star is each person's own.
    - **File > Share**, the same dialog as the button.
    - **Format > Text > Capitalization**: lowercase, UPPERCASE and Title Case, on what's selected (`letter-case.ts`, here and in `packages/core/src/docs`). It keeps formatting, and comments too outside Suggesting, and leaves footnotes alone. In Suggesting, each stretch it changes is a suggestion of its own. Title Case keeps "LLC" and "2(a)(ii)", reads a merge field as a word, and brings text typed all in capitals down to one capital a word, its Roman numerals as they are.
    - By keyboard: Copy and Paste formatting (⌘⌥C, ⌘⌥V), Find again and Find previous (⌘G, ⌘⇧G), Open link (⌥Enter), Check or uncheck an item (⌘⌥Enter), and Save (⌘S), which worked already and is now on the list of shortcuts.
  - `e2e/docs-acceptance.spec.ts` walks the list below: one engagement letter from its template to a restored version, the new commands by keyboard, and what a screen reader hears on the home and in the editor (names, headings, landmarks, and axe's own advice besides its WCAG rules). Every menu item and toolbar control by keyboard, and axe with each menu open, are in `docs-menus.spec.ts` and `docs-toolbar.spec.ts`; the phone layout in `docs-phone.spec.ts`.
  - **A call where the blueprint is silent:** what Google Docs has beyond the Small list is left out, with the reasons in OPEN-ITEMS.

- **Task 35: The small issues put off in Slice 3. Built (2026-12-25).** No migration, and nothing new in the schema.
  - **Lists pasted from Word** are lists: their kinds of numbers, nesting, start and continued numbering (`word-lists.ts`, read from Word's own HTML). A numbering Docs has no scheme for ("Article I", "1.01", a list that starts at "(a)") stays as typed, and "1)" becomes "1.". Pasted into a line that has text, a list goes in beside it, and headings that are numbered keep their own numbers. Word isn't on the computer this was built on: the tests are on HTML written after Word's own format.
  - **Headers and footers:** Remove link; a web address turns into a link only as it's typed, never on opening; a screen reader hears each header and footer once, after the text, as the region "Headers and footers"; keys typed while a header opens don't land in the text; the ruler is off while a header is edited; Different first page gives the keyboard back; the bar says when a header is cut to its page; typing with an input method is one undo step; a double-click on text that runs over a margin selects the word.
  - **Pages:** a page break after a full page leaves no blank page; the layout no longer stops early after a row or an image taller than a page; Word count says "Counting…" until every page is laid out, then follows.
  - **The ruler covers nothing:** the desk's scroll padding is the ruler's height, and everything that scrolls it stops there: the caret, a heading jumped to from the outline or a table of contents (which used to end up behind the ruler), find, footnotes. `scrollWithin` (`src/lib`) now minds a scroller's padding, as the browser does.
  - **Styles and tables:** the font menu sets text back to the page's own font where the paragraph's style has another; Use and Reset say when there was nothing to change; a table's columns keep their shares when the margins or the page change, and the neighbor moves while a border is dragged. For color, the palette's Reset goes to the style's own and black is in it, as in Google Docs.
  - **Accept all and Reject all** no longer join two paragraphs when one ends and the next begins with suggestions of their own.
  - **Help > Search the menus** finds a submenu's commands by the submenu's name ("Numbered list").
  - Measured and left alone: numbering 300 pages again takes 1.7 ms a change. `"sideEffects": false` was already in `packages/core`.

## Acceptance list (demo)

- [x] A document made from the engagement letter template has its merge fields filled from the client and matter.
- [x] In Suggesting mode, a change is suggested, discussed in a comment and accepted. A version is named and later restored.
- [x] Draft with AI produces a complete document with its AI paragraphs marked, and the run appears in the AI work log. (Slice 8, AI: on recordings.)
- [x] A side-by-side review against Google Docs' home and editor finds nothing missing from the Small list.
- [x] Every menu and toolbar action can be reached by keyboard, and axe reports no violations.
