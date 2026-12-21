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

## Slice 3: Durable events and resume

- Write an event in the same transaction as the source change. For existing SQL-driven transitions, use a trigger on the authoritative state change. The event stores IDs, the previous and current revision, the actor and the cause. Medical text and document bodies never go in it.
- Consumers claim events with a lease, deduplicate by event and consumer version, re-read the current state and permissions, discard superseded work and record why they skipped something.
- Checkpoints before waits. Limits on retries, elapsed time and cost. Exhausted jobs go to a restricted recovery list with a Retry action. A background job may ask for a decision, never make one.
- A kill switch stops new claims without losing receipts.

**Done when:** a stub consumer gets a "signed" event twice, then an earlier status, and exactly one run survives. A worker killed between commit and acknowledgement is resumed by another worker. Revoking access while a job waits cancels it.
