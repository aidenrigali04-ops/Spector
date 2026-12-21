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
| **2. Booking a consultation** | The inquirer picks an open time from the attorney's working hours. It lands on Calendar as a consultation |
| 3. Client accounts | A client signs in to their own portal and sees their agreements and matter status, nothing else |
| 4. One missing item | Staff request one document or answer. The client uploads it or says they don't have it. Staff accept or send it back |
| 5. Acceptance | Walls between clients, expired and forwarded links, the phone layout, axe, and the done-when lists as Playwright tests |

## Slice 2: Booking a consultation (built)

After sending the intake form, the inquirer picks an open time from the attorney's working hours. The booking lands on that attorney's calendar as a consultation, on the new lead.

**Calls made where the plan is silent:**
- *Who takes consultations, and for how long,* is set on Settings → Brand, under the form's link. It's a member of the firm (the menu offers owners, admins and attorneys) and 15, 30, 45 or 60 minutes. With nothing set, the firm's owner takes them, for 30 minutes. If the named member leaves the firm, the owner takes them again. Owners and admins change it (`public.intake_settings`, with RLS).
- *The inquirer's only key is a booking token.* Sending the form returns one, and it's kept as its hash. The browser holds it in an http-only cookie scoped to that form's address, for seven days and one booking. Nothing else opens with it, and a forwarded link carries nothing.
- *The inquirer only ever sees open times.* `public.intake_availability` reads the attorney's hours and busy times through Calendar's own `member_hours` and `member_busy`, as the attorney, for that one call. It returns times only, never what the attorney is doing. The app turns them into open starts (`openSlots` in `@spector/core/intake`): at least 4 hours ahead, at most 30 days, with 14 days offered. Times are shown on the attorney's clock and say which city it is.
- *A time is checked again when it's booked.* `public.book_consultation` locks, then checks that the time is inside the attorney's hours, far enough ahead, the right length, and free. A time taken a moment ago is refused, and the open times are read again. The event is the attorney's (kind consultation, "Consultation: <name>"), on the lead, and audited (`client.consultation_booked`).
- *Staff see it on the lead.* The inquiry panel says "Consultation booked from the form", with a link to its day on Calendar.

**Tests:**
- db: `packages/db/test/intake-booking.test.ts`
- core: `openSlots`
- web: the booking step, the panel line, the settings
- e2e: `e2e/local-intake-booking.spec.ts`. Dana sets 45 minutes. An inquirer sends the form and books a time. It's on Dana's calendar, and the lead's inquiry says when.

## Slice 4: One missing item

- Each request is for one item, with an example and the exact date range. Its link expires and needs the client's identity, so a forwarded link opens nothing.
- The client can upload a photo or file, say they don't have it, or ask for help.
- Uploads are checked for unreadable pages, wrong dates and duplicates before staff file them. The client can fix one item without resubmitting everything.

**Done when, across the phase:**
- A client sees nothing from another client and nothing from private notes.
- An expired or forwarded link reveals nothing.
- A poor image stays pending until staff accept it.
- An inquiry that matches an existing client is flagged for staff, never merged automatically.
