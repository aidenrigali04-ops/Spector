# Phase 4: The templates library

**Goal:** One firm library of approved templates and clauses for Agreements and Docs. A draft always records which template version and field values it came from.

**Source:** PLAN.md Phases 4 and 5, and the Spector master reference (Dec 2026), edition 3, W11 (native part). Each slice carries what it needs.

**Today:** `/templates` is a preview screen. Agreements already has firm templates with roles and a clause library (M6 Slice 5). Docs Slice 6 plans templates and clauses. **Start only after Docs Slice 6 is planned, and build on both. Don't make a third set of tables.** If the two can't share one model, stop and say why.

## Global constraints

- No AI drafting and no Word import (that's Phase 4's later Word work).
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`.
- One PR per slice, from `origin/main`. Run the full gates once per slice.

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. One library** | `/templates` lists the firm's Agreements and Docs templates and clauses in one place, with search and filters |
| 2. Versions and approval | Templates have versions with approved and retired states. Only approved, active versions can start a draft |
| 3. Typed merge fields | Each field maps to a typed source on the client or matter, with a format rule and an allowed override. Preview with a client |
| 4. Drafts that remember | A new draft records the template revision and where each value came from. A retired template blocks new drafts but leaves existing ones alone |
| 5. Acceptance | Walls, keyboard, axe, and the done-when lists as Playwright tests |

**Done when, across the phase:**
- A draft from an approved template fills its fields correctly and asks once for a missing one.
- A note about a different fee leaves the approved fee unchanged.
- Reopening a draft shows its template version and field origins.
- Retiring a template after a preview makes the old preview fail with a clear message.
- No signing link or access code ever appears in a template's data.
