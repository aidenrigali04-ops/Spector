# Phase 5: Review tables, filled in by hand

**Goal:** Review Tables becomes a working product: ask the same questions across a matter's documents, answer each cell with a link to its source passage, review the answers, and export the table. AI filling comes later and only adds unapproved suggestions to the same cells.

**Source:** PLAN.md Phase 5, and the Spector master reference (Dec 2026), edition 3, F09 step 1. Each slice carries what it needs.

**Today:** `/review-tables` is a preview screen with sample data.

## Global constraints

- No AI. Every cell is filled by a person.
- Access is checked against every underlying document, on screen, in search and on export. A walled document's row doesn't exist for someone outside the wall.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`.
- One PR per slice, from `origin/main`. Run the full gates once per slice.

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. Tables and cells** | Create a table on a matter, add question columns and document rows, fill cells, reload |
| 2. Sources and review | Link a cell to a page and passage, mark it reviewed or needing review, and record a reason for excluding a row |
| 3. Versions and export | Changing a question makes a new column version; export to CSV and Excel, with access checked |
| 4. Acceptance | Walls, keyboard, axe, and the done-when lists as Playwright tests |

## Slice 1: Tables and cells

- `review_tables`: matter, name, creator.
- `review_columns`: question text, answer type (text, yes/no, date, number, choice), version.
- `review_rows`: one per document revision.
- `review_cells`: answer, author, time.
- Replace the preview screen with the real grid.

**Done when:** four cells are filled by hand and survive a reload.

## Slice 2: Sources and review

- A cell links to a page and passage, reusing the Records viewer's page and offset convention. Opening the link shows the passage.
- Reviewer decisions are append-only: reviewed, needs review, excluded (with a reason).
- A cell whose source changes shows as stale.

**Done when:** a linked cell opens its passage, and a changed source marks it stale.

## Slice 3: Versions and export

- Editing a question keeps the old column version and its answers.
- Export to CSV (cells that start with formula characters are guarded) and Excel. The export carries the review state and the source references.

**Done when:** an export by Priya leaves out the walled document's rows.

## Slice 4: Acceptance

Run the done-when lists as Playwright tests, with axe clean.

### Later

AI cell filling, batch runs with a manifest, budgets and pause and resume (F09 steps 2 and 3), and investigations (W17). The schema keeps room for a cell to hold an unapproved suggestion with its model and prompt version.
