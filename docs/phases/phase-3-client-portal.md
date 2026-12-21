# Phase 3: Intake and the client portal

**Goal:** A prospective client's inquiry becomes a lead and books a consultation. A client gets their own sign-in, separate from staff, where they see only what the firm approved: agreements to sign, documents the firm asked for, and their matter's status.

**Source:** PLAN.md Phase 3, and the Spector master reference (Dec 2026), idea C (one missing item) and idea 06 (client experience). Each slice carries what it needs.

## Global constraints

- No integrations: no email or SMS sending (links are copied, as in the Agreements Outbox), and payments use the existing fake provider only.
- No AI.
- A client account is a different kind of account from a staff member. It never sees staff screens, internal notes, other clients, or anything the firm didn't approve for that client.
- Every public page uses the firm's brand kit.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`.
- One PR per slice, from `origin/main`. Run the full gates once per slice. Synthetic data only.

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. The intake form** | A public form in the firm's brand creates a lead in Clients and runs the conflict search for staff to review |
| 2. Booking a consultation | The inquirer picks an open time from the attorney's working hours. It lands on Calendar as a consultation |
| 3. Client accounts | A client signs in to their own portal and sees their agreements and matter status, nothing else |
| 4. One missing item | Staff request one document or answer. The client uploads it or says they don't have it. Staff accept or send it back |
| 5. Acceptance | Walls between clients, expired and forwarded links, the phone layout, axe, and the done-when lists as Playwright tests |

## Slice 4: One missing item

- Each request is for one item, with an example and the exact date range. Its link expires and needs the client's identity, so a forwarded link opens nothing.
- The client can upload a photo or file, say they don't have it, or ask for help.
- Uploads are checked for unreadable pages, wrong dates and duplicates before staff file them. The client can fix one item without resubmitting everything.

**Done when, across the phase:**
- A client sees nothing from another client and nothing from private notes.
- An expired or forwarded link reveals nothing.
- A poor image stays pending until staff accept it.
- An inquiry that matches an existing client is flagged for staff, never merged automatically.
