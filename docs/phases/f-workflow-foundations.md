# F: Workflow foundations Implementation Plan

**Goal:** The plumbing every later workflow (and the AI that drives them) stands on, built and tested now without any model:
- Readers that return only what the member may see.
- One review panel where an approved change is saved exactly once.
- Durable events that let unfinished work resume safely.

**Source:** the Spector master reference (Dec 2026), edition 3: F02, F04 and F05, plus appendices A to C. Each slice carries what it needs.

**Architecture:**
- Browser-safe schemas go in `packages/core/src/workflows/`.
- Transaction-aware repositories go in `packages/db/src/repo/`, taking `Queryable` and an actor derived from the server session.
- Server logic goes in `apps/web/src/server/workflows/`.
- Routes go in `apps/web/src/app/api/workflows/`.
- The panel goes in `apps/web/src/components/workflows/`.
- Nothing here calls a model.

## Global constraints

- No AI and no integrations. Proposals in this phase come from fixtures or from a person.
- Every read runs under the member's own permissions. A request for something the member can't see gets the same answer as a request for something that doesn't exist.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`, including tests that the right people are denied.
- Everything is off by default behind server-side flags. Turning a flag off also refuses direct API calls.
- One PR per slice, from `origin/main`. Run the full gates once per slice.

## Slices

| Slice | What you can do at the end | Waits on |
|---|---|---|
| **1. Scoped readers** | Readers for client, matter, activity, tasks, calendar, agreements, records and docs return only what the viewer may see, with sources and freshness | Phase D Slice 1; M1 Slice 8 (notes) |
| 2. Review once, commit once | Proposals shown in one panel (in Chat and on the product's page); each approved change is saved exactly once | 1 |
| 3. Durable events and resume | A committed change emits an event; consumers claim it once, survive a crash, and stop on a kill switch | 2 |

## Slice 1: Scoped readers

- Readers for client, matter, activity, tasks, calendar (busy-only where the calendar is private), agreements (status and version only, never signing secrets), records (dated metadata or bounded page spans) and docs (filing metadata by default).
- They run under the existing viewer identity in a member transaction, resolve IDs through joins to the current client or matter, and return paged rows with a source reference, a revision and the retrieval time.
- Partial, unavailable and empty are distinct results. A failed search never means "there is none".
- Notes: use the client-wide and matter-specific split from M1 Slice 8. Offers, diagnoses, deadlines and strategy never cross matters.

**Done when:** seed one client with two accessible matters, another firm and a restricted matter. Only a communication preference crosses matters. With Calendar forced down, the result labels the gap. Busy-only entries reveal no guest or case. No write is exposed.

### Slice 1: built (2026-12-22)

No migration. Nothing shows on screen: the readers are for Slice 2's proposals and the workflows after them.

- **Where.** Types and query shapes in `packages/core/src/workflows/readers.ts`; the readers in `packages/db/src/repo/readers.ts` (`readScoped`, `readRecordPageSpan`); the switches in `apps/web/src/server/workflows/readers.ts`; the routes `GET /api/workflows/read` and `GET /api/workflows/read/pages`. Neither route has another method.
- **Switches.** Off unless `SPECTOR_WORKFLOW_READERS=true`: the routes answer 404 before they look at who is asking. `SPECTOR_WORKFLOW_READERS_OFF=calendar,docs` switches single readers off; a read then answers `partial` and names each in `gaps`. A reader that fails while reading is named the same way (reason `failed`), and its section says `unavailable`, never `empty`.
- **A matter read** gives that matter's rows only, plus one thing from the client: the note pinned to the client, when it is client-wide and unmarked. It is labelled `communication_preference` and `crossesMatters`. A note pinned to the client but written on another matter does not cross.
- **A client read** gives the client-wide rows (those on no matter) and the names of the client's matters the member can open. It has no records: records belong to a matter.
- **Not found.** A client or matter that is missing, deleted, in another firm or closed to the member answers the same 404. Access is checked again inside each reader's own transaction.
- **Calendar.** The scope's events in a window (default: two weeks from now; at most 62 days), deadlines included with who owns them and when they were marked done. For a matter it adds when the team is otherwise busy: whose calendar and when, nothing else. That covers what the member cannot read and what they can read on another matter, both cut to times only. More than 200 busy blocks and the section says `truncated`. A repeating event or block comes once, with its rule and the occurrences cancelled or moved; one changed occurrence of a deleted series is gone with it.
- **Agreements** give title, status, version and dates. **Docs** give title, owner and version. **Records** give name, kind, dates, status, page count and flagged pages; pages come five at most per call, each cut at 4,000 characters and marked when cut.
- **Each row** has its source (kind, id, the screen that shows it), a revision (the save counter where the record has one, else the time it last changed) and the section's retrieval time. People are given by id and name.
- **Paging.** `limit` up to 50 and a cursor for one reader at a time.
- **Review (one round).** No leak found. Fixed: a deleted series' changed occurrences still showing; repeat rules given without their skips; teammates' readable events on other matters missing from busy time; the pinned note not re-checked against the client; an impossible `from` day answering 200.
- **Tests.** `packages/db/test/readers.test.ts` (the done-when, on the seeded firm plus a walled Bellhaven matter and a second firm) and `apps/web/src/server/workflows/readers.test.ts` (the routes and switches).

**Differs from the plan:** the client reader gives who the client is, not how to reach them (no email or phone); a repeating event is given once, with its rule, not as its occurrences. Both are in OPEN-ITEMS under "From F, Slice 1".

## Slice 2: Review once, commit once

- Add `workflow_proposals` (with revisions), `workflow_decisions`, `workflow_receipts` and `workflow_outbox`. Every decision is bound to an immutable proposal revision.
- Move the transaction-aware parts of task creation and note logging into shared handlers that existing forms also call. Don't nest a second `asViewer` transaction.
- The commit route accepts only a saved proposal ID, the expected revision and a request ID. It rebuilds the command from the stored proposal.
- Inside one transaction: lock the proposal, recheck access and the sources, run one product handler, and write the receipt, audit entry and outbox row.
- One applied result per proposal revision. A replay returns the existing receipt.
- Routes: `GET /api/workflows/runs/:id`, `PATCH /api/workflows/proposals/:id` (an edit makes a new revision and clears approval), and `POST /api/workflows/proposals/:id/decisions`.
- Status codes: 400 malformed, 401 no session, 404 no access, 409 stale or a reused key with different content, 503 retryable.
- The panel shows each item with its original value, proposed value, source, owner, due date and required role. Saved, skipped and failed show separately.

**Done when:** two tabs clicking at once create one task; a retry after a timeout returns the same task ID; an edited proposal needs a new decision; and a revoked user is denied without learning anything.

### Slice 2: built (2026-12-22)

Migration `20261224005800_workflow_review.sql`. Off unless `SPECTOR_WORKFLOW_REVIEW=true`.

- **Tables.** `workflow_runs` (a set of proposed changes about one client or one matter), `workflow_proposals`, `workflow_proposal_revisions` (what each revision proposes and what it was drawn from; never changed), `workflow_decisions` (one per revision, with the caller's request id), `workflow_receipts` (one per proposal, ever) and `workflow_outbox` (the server's alone). Members read the first five behind the client's or matter's wall and write none of them.
- **Writes are three database functions.** `workflow_run_create`, `workflow_proposal_edit` and `workflow_decide`. Each checks access as row-level security would and answers nothing for a client, matter or proposal the member cannot see, the same as for one that isn't there.
- **One decision, one transaction.** `workflow_decide` locks the proposal, checks the revision, the request id, the member's role and every source, rebuilds the task or note from the stored revision (the request carries no content), and writes the record, the decision, the receipt, the audit line and the outbox row together. The same request id again, a second tab, or a colleague approving later all get the first receipt back.
- **An edit** writes the next revision and puts the proposal back to pending. A decision that names the old revision is refused (409). A saved proposal is closed.
- **What stops a save.** A source that changed or can no longer be opened (`source_changed`, nothing written); a record the tables refuse, such as a colleague who left (`failed`, with words, and an edit lets it through); a proposal that asks for an attorney (403 for anyone else, for approve and skip alike).
- **Kinds.** `task.create` and `note.create` (a marked note stays on its matter). Both add; neither changes an existing record.
- **Routes.** `POST /api/workflows/runs`, `GET /api/workflows/runs/:id`, `PATCH /api/workflows/proposals/:id`, `POST /api/workflows/proposals/:id/decisions`. 400 malformed, 401 no session, 404 no access (and while off), 409 stale or a request id reused for something else, 503 to retry. One code the plan did not list: 403, when the proposal asks for an attorney.
- **The panel.** `apps/web/src/components/workflows/review-panel.tsx`, shown at `/workflows/runs/:id`: each item with what it adds, who it is for, its due time, what it was drawn from and who may approve it, under To review, Couldn't be saved, Saved and Skipped. A click keeps its request id, so pressing again after a dropped connection can't save twice.
- **Review (one round).** No escalation and no double save found. Fixed: a cover refusal looping as "try again" (now a failure with words); a source check looser than the tables' own for a person-only task or note; mention ids dropped when written in capitals; a member able to label a run a fixture; the row lock taken before the access check; tests that never called the functions directly.
- **Tests.** `packages/db/test/workflows.test.ts` (17), `apps/web/src/server/workflows/review.test.ts` (7), `apps/web/e2e/local-workflow-review.spec.ts` (3, with two tabs approving at once). Screens in [workflow-review-acceptance/](workflow-review-acceptance/).

### Slice 3: built (2026-12-22)

Migration `20261224005900_workflow_events.sql`. The recovery list and its Retry are off unless `SPECTOR_WORKFLOW_EVENTS=true`.

- **Events.** `workflow_events` holds one row per reported change: topic, the record's kind and id, its client and matter, the state and revision before and after, the actor, and the cause (the table or function it came through, and that row's id). No column can hold a note's text or a document's body. The same change reported twice (same topic, record, revision and state) is one row. An event is written by a trigger in the transaction of the change: the first source is slice 2's outbox row, so approving a proposal writes `task.created` or `note.created` with it. `workflow_event_emit` is the server's way in for a product with no trigger yet.
- **Consumers and jobs.** `workflow_consumers` is who listens: a name, a version, a label in plain words, topics and limits (tries, elapsed time, cents). A new event makes one `workflow_jobs` row per enabled consumer on its topic, unique on (event, consumer, version), so a new consumer version never mixes with the old one's jobs.
- **Claiming.** `workflow_job_claim` hands one job to a worker under a lease (`for update skip locked`), or nothing. Before handing it over the database checks it: the actor left the firm or can no longer see the client or matter → `cancelled`, `access_revoked` (queued and waiting jobs too, on every claim); the record's state is no longer the one the event reported, or a later event reports the same state → `skipped`, `superseded` (for a record whose state it cannot read, the newest event wins); out of tries or time → `exhausted`. A late event about an earlier status is the stale one whatever order they arrived in.
- **Resume.** A worker saves a checkpoint (ids and step names) before every wait. A worker that dies loses its lease; the next claim hands the job, with its checkpoint, to another worker, and everything the first one then tries (finish, checkpoint, fail) is refused, so one result stands.
- **Waiting.** A job can be put down until a time, or until a person decides: `workflow_job_ask` starts a slice 2 review run in the actor's name (origin `job`) and the job comes back once every proposal in it is decided. A job proposes; no server call approves. A member's own run is always a person's, whatever the call says.
- **Limits and recovery.** A failed try goes back in the queue after a pause that doubles; out of tries, time or budget, the job is `exhausted` and appears on the recovery list (`/workflows/recovery`, `GET /api/workflows/recovery`): owners and admins only, behind each matter's wall. Retry (`POST /api/workflows/jobs/:id/retry`) sends it back with tries, clock and spend reset and its checkpoint kept, and is written to the audit log. A failure is recorded by its kind (`TypeError`), never its message.
- **Kill switch.** `workflow_claims_stop(true)` stops every new claim. Events still arrive and queue, work in hand finishes, and no job, checkpoint or receipt is touched.
- **Who can do what.** Members have select on `workflow_jobs` only, and the policy shows them exhausted jobs if they are an owner or admin who can see the matter. Every other function refuses a member's session.
- **The runner.** `apps/web/src/server/workflows/worker.ts`: `runWorkflowJobs(db, consumer, { worker })` registers a consumer and runs its jobs; a handler answers done, skip, wait or ask. No product has a consumer yet, so nothing calls it outside tests.
- **Also.** Both workflow pages (review and recovery) now sit in the standard page padding.
- **Review (one round).** No escalation found. Fixed: picking a job up after a wait counted as a try and the time waited counted against its limit; a refused step left the lease to expire; the revoked-access sweep skipped firm-level jobs and stopped running under the kill switch; members could read every column of an exhausted job (now the listed ones only); the shared run insert trusted a member who named themselves. Parked: retired consumer versions, recurring states without a revision (OPEN-ITEMS).
- **Tests.** `packages/db/test/workflow-events.test.ts` (18, the three done-when cases among them), `apps/web/src/server/workflows/events.test.ts` (6), `apps/web/e2e/local-workflow-recovery.spec.ts` (2). Screens in [workflow-events-acceptance/](workflow-events-acceptance/).

**Differs from the plan:**
- The task and note are written by the database function, not by handlers shared with the task and note forms. The forms are M1's and were not changed. Both paths end in the same table rules; the form's own extras (a reminder counted back from the due time, @mentions read from the text) are not worked out for a proposal.
- Approving saves at once: there is no approved-but-not-saved state for an edit to clear. An edit reopens a skipped or failed proposal instead.
- The panel has its own page. It is not yet in Chat or on the matter page: those are other owners' screens.
- A run table was added (the plan names the route, not the table).

## Slice 3: Durable events and resume

- Write an event in the same transaction as the source change. For existing SQL-driven transitions, use a trigger on the authoritative state change. The event stores IDs, the previous and current revision, the actor and the cause. Medical text and document bodies never go in it.
- Consumers claim events with a lease, deduplicate by event and consumer version, re-read the current state and permissions, discard superseded work and record why they skipped something.
- Checkpoints before waits. Limits on retries, elapsed time and cost. Exhausted jobs go to a restricted recovery list with a Retry action. A background job may ask for a decision, never make one.
- A kill switch stops new claims without losing receipts.

**Done when:** a stub consumer gets a "signed" event twice, then an earlier status, and exactly one run survives. A worker killed between commit and acknowledgement is resumed by another worker. Revoking access while a job waits cancels it.
