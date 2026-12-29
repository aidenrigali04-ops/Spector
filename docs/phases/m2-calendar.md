# M2: Calendar (Google Calendar) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calendar becomes Spector's calendar, modeled screen for screen on Google Calendar's week view, event card and quick create, with the parts a law firm needs that Google lacks: every event belongs to a client or matter, deadlines are their own kind of event and can't slip quietly, and walled matters stay walled.

**Architecture:** New migrations add `events` (with RLS that honours private events and matter walls) and each person's calendar list. A calendar is a lens over events: yours, a colleague's, Deadlines, Tasks and one per matter. None of them is a table. Pure logic (the week, overlap layout, the all-day row, time zones, recurrence) lives in `@spector/core/calendar` with Vitest tests. `/calendar` is a server page with a static frame and the week's events streamed in. The grid, card and editors are client components in `apps/web/src/components/calendar/`.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Supabase (Postgres 17, PostgREST), Vitest, PGlite, Playwright with axe.

**Spec:** the "Calendar (Google Calendar)" blueprint in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) (Module blueprints tab). Read it before each slice.

## Global constraints

- Look: white and blue, black only for text, corners 2 to 6px, the product logos as one suite. Use the tokens in `apps/web/src/app/(paper)/globals.css` (the `event-*` colours among them) and the components in `@/components/ui`.
- Calendar always opens on its grid, even for a firm with no events. Never a setup screen, never a redirect to chat.
- Database changes are new files in `supabase/migrations/`, sorting after the newest on `origin/main` and after the open Clients PRs (#59's `002400`, #60's `002500`). Every new table gets RLS and a test in `packages/db/test/`.
- Times are instants (`timestamptz`) plus the zone they were set in. All-day events are dates with an exclusive end, as in iCalendar. The grid draws in the firm's time zone until members set their own (Slice 5).
- Synthetic data only: `.example` domains, phone numbers in 555-0100 to 555-0199.
- Every AI feature runs through the gateway in `@spector/brain`, appears in the AI work log with its cost, and saves nothing until a person accepts it. Nothing leaves the firm without a lawyer's approval. Parts that need a live model call wait (see "Calendar's AI").
- axe reports no violations, and every flow works by keyboard alone.
- Copy: sentence case, plain verbs, the same name for an action from button to toast ("Delete event" → "Event deleted").
- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code. The grid draws at once; events fill in without shifting it.
- Work starts from `main` and goes back to `main` as a pull request per slice.

## Review focus

1. **Daylight saving.** In the week of Nov 1, 2026 (New York falls back), a 9 AM meeting on Nov 1 sits at 9 AM, and the 1 AM hour holds both 1:30s. On Mar 8, 2026, nothing is drawn in the missing 2 AM hour. Pinned by `placeTimed` tests in Task 2.
2. **Events that cross midnight or span days.** A meeting from 11 PM to 1 AM shows on both days, cut at midnight and marked as continuing. An all-day event on Dec 11 (end date Dec 12) fills Dec 11 only. Pinned in Task 2.
3. **A walled matter's event, read by someone outside the wall.** It is Busy everywhere: no title, matter, client, guests or location in any read. Pinned by the db tests in Task 1 and the reader test in Task 4.
4. **Hand-edited URLs** (`date=2026-02-30`, `date=soon`, `view=secret`) fall back to today's week. Pinned by `parseCalendarQuery` tests in Task 2.
5. **A crowded hour.** Six meetings at 10 AM stay readable side by side, and a fourth all-day item on a day becomes "+2 more". Pinned in Task 2.

---

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. The week grid** | Open Calendar on the week grid: your events, colleagues' and matters' calendars from the list (Busy where private or walled), tasks due that week, today ringed, the current time line, the mini month, Today and previous and next by mouse or key, and the event card |
| 2. Create and edit | Click or drag to create, quick create, the full editor, move and resize with 15-minute snapping, delete with Undo and a 30-day trash, keys c, e, Delete and Esc, and a failed save that springs back with Retry |
| 3. Deadlines | The Deadlines calendar, on by default with a notice when hidden; responsible and backup attorney; rule and trigger date; reminders at 7, 3 and 1 days and the morning itself, to both; Mark done; deleting with a reason; deadlines that count from one trigger moving together after review |
| 4. People (4a), Recurrence (4b) | Guests and RSVP, Meet with, private events and walled matters as Busy on the overlay, working hours and out of office, Find a time, and recurrence (this event, this and following, all) |
| 5. More views and the records | Day, 4 days, Month, Year and Schedule; search; preferences (week start, 12 or 24 hour clock, your own and a second time zone); print; ICS import and export; the Upcoming card and Events tab on client and matter records; the phone layout |
| 6. Acceptance | Live updates, the shortcut sheet's Calendar section, a side-by-side review against Google Calendar, axe, and the done-when list as Playwright tests |
| 7. Confirmed deadlines (7a, 7b) | A critical calculated deadline is "Pending verification" until an attorney who didn't prepare it confirms it against the exact inputs; changed inputs undo the confirmation and show both dates; an amended scheduling order is entered as old date against new, and an organizer approves the calendar edits as one group |

### Calls made where the blueprint is silent

- **A calendar is a lens, not a table.**
  - **Yours:** the events you organize, and later those you're a guest of.
  - **A colleague's:** theirs.
  - **Deadlines:** deadlines on matters you're on the team of, or that you're responsible or backup for.
  - **Tasks:** your open tasks that have a due date.
  - **A matter's:** its events and deadlines.

  Each person's list keeps what's shown and in which colour (`calendar_list`). There's no calendar to create or share, so nothing can be left unshared by mistake.
- **Colleagues see each other's events, as in a firm on Google Workspace.** Private events, and events on a matter behind a wall, show as Busy with nothing else. Only the organizer edits an event until delegated access arrives in Phase 1.
- **A deadline sits in the all-day row even when it has a time.** "Opposition due 5 PM" shows its time on the chip. Court deadlines are dates first.
- **Reminders are in-app first.** The blueprint also asks for email reminders and a morning agenda email. Spector has no mail sender yet; they arrive with it.
- **Events have six of the blueprint's seven kinds.** The seventh, tasks, are Clients' tasks drawn on the grid, so a task is never kept twice. A consultation has no booking page until Phase 3.
- **The grid shows all 24 hours** and opens scrolled to 8 AM. Working hours (Slice 4) shade the rest.

### Calendar's AI

The owner opened the AI slices on 2026-12-28. Each part is a pull request of its own, built the way [ai-slices.md](ai-slices.md) says, with its own switch. The fields they fill (an event's matter, a deadline's rule and trigger, guests) are built by hand in the slices above, so a form that already works is filled in, and a person saves it.

- [x] **1. Create in words** (`calendar-create`, `calendar/ai-create`). A line typed as the title, in quick create or the full editor ("Prep Sam for the Bellhaven hearing Thu 10-11 in Room 2"), gets **Fill in with Spector**. It says how it reads the line; Apply fills the form in, Undo takes back what nobody has changed since, and nothing is saved before Save. Hours without AM or PM are settled by the part of the day the words name, then by office hours, and what can't be settled is said and left as it was.
- [ ] **2. Deadlines from documents**: every date in a scheduling order or a letter with its sentence, in a table. Only the rows a person approves become deadlines.
- [ ] **3. A deadline's trigger and rule**, with the counting shown. It waits for an attorney's confirmation, as Slice 7a's do.
- [x] **4. Prep brief** (`calendar-prep`, `calendar/ai-week-and-brief`). A hearing, a deposition, a meeting or a consultation that isn't over, and is on a matter or a client, has **Prep brief** on its card. It opens a panel with what's at stake, what's still open and what to have with you, each point linked to the record it's from, and the last contact with the client, which code finds. Spector reads the event and its own matter's records as the person asking may, and nobody else's. It's written when it's asked for, only that person sees it, and it isn't saved. A point that names no record is left out, and a page that needs review says so beside its link.
- [ ] **5. Find a time in words.**
- [ ] **6. What's my week.**
  - Paused 2026-12-29 on branch `calendar/my-week`, no pull request. **Done:** the part code works out (`packages/core/src/calendar/my-week.ts`, tested) and its read (`apps/web/src/server/calendar/my-week.ts`, not tested yet): own deadlines, double bookings, nearly full days and open tasks, whichever calendars are shown.
  - **Left:** a "My week" button in the header that opens a 480px panel for the week on screen, each item linking to its event. Then "What needs preparing", on a press: `POST /api/calendar/week` { date }, switch `calendar-week`, one small call over at most 8 events ahead.
  - **Decided:** the list code makes needs no switch. For the call, read only `event`, `task`, `waiting`, `promise` and `offer` records, with `only` on `firmRecords`. Each item names one of the week's events and a record of that event's own client or matter, or it's dropped. An event of a client who declined AI use, or that names one, is left out and said (`server/ai/consent.ts`). Nothing is typed, so `typed: null`.
- [x] **7. Meeting follow-up.** Meetings has it (its recap and tasks). The card of an event that's over says so, beside **Meeting notes**, which opens it.

### Later phases, per the blueprint

Booking pages and portal sharing (Phase 3), the court-rule engine, time capture and the deadline audit report (Phase 6), rooms and travel time (Phase 7), and Google and Outlook sync (go-live).

---

## Slice 1: the week grid

### Task 1: Events in the database

**Files:**
- Create: `supabase/migrations/20261224000500_calendar.sql`
- Create: `packages/db/test/calendar.test.ts`
- Modify: `packages/db/test/team.test.ts` (the calendar list is a member's own, so it goes with them)

**Interfaces:**
- Produces `public.event_kind`: `meeting`, `hearing`, `deposition`, `deadline`, `consultation` and `out_of_office`. Tasks stay in `public.tasks` and are drawn from there.
- Produces `public.events`:
  - The event: `id`, `workspace_id`, `kind`, `title` (1–300), `description` (≤ 10,000), `location` (≤ 500), `video_url` (≤ 2,000, `https:` only), `client_id`, `matter_id`.
  - People and visibility: `organizer_id` (a member when set, checked as `private.require_firm_member` does, so removing a member keeps their events), `visibility` (`default` | `private`).
  - Kind details: hearing fields `court`, `judge`, `courtroom`; deposition fields `deponent`, `court_reporter`.
  - Time: `all_day`; timed events have `starts_at` and `ends_at` (`timestamptz`); all-day events have `start_date` and `end_date` (`date`, end exclusive). `time_zone` is an IANA name.
  - Bookkeeping: `created_by`, `created_at`, `updated_at`, `deleted_at`, `deleted_by`.
  - Checks: exactly one pair of times is set, as `all_day` says; the end is after the start; a matter's event carries the matter's client.
- Produces `public.calendar_list` (`user_id`, `workspace_id`, `calendar` text: `me`, `deadlines`, `tasks`, `member:<uuid>` or `matter:<uuid>`, `shown`, `color` (one of the palette's names), `position`), keyed on `(user_id, workspace_id, calendar)`.
- Produces `public.busy_blocks(ws uuid, members uuid[], range_from timestamptz, range_to timestamptz)`, security definer. For those members' live events in the range that the caller can't read (private, or on a matter they can't open), it returns `(organizer_id, all_day, starts_at, ends_at, start_date, end_date)` and nothing else.
- RLS on `events`:
  - Read: members of the firm, when the event is theirs, or is neither private nor on a matter they can't open (`private.can_read_matter`).
  - Insert: as yourself only, onto a matter you can open.
  - Update and soft delete: the organizer only.
  - Other firms: nothing.

- [ ] **Step 1: Write the failing tests** in `packages/db/test/calendar.test.ts`, on the existing two-firm fixture:
  - `a member reads the firm's events, and another firm reads none`
  - `an event is created as its organizer; another organizer is refused`
  - `only the organizer edits or deletes an event`
  - `an all-day event has dates and no times, a timed one ends after it starts, and anything else is refused`
  - `a matter's event carries the matter's client, and a matter from another firm is refused`
  - `a private event is hidden from colleagues, and busy_blocks gives them its times only`
  - `a walled matter's event is hidden outside the wall, and busy_blocks gives its times only`
  - `calendar_list rows are each person's own`
- [ ] **Step 2: Run** `pnpm --filter @spector/db test -- calendar` and see them fail (relations missing).
- [ ] **Step 3: Write the migration.** Update and truncate are revoked where the tests say so; anon gets nothing.
- [ ] **Step 4: Run** the db tests and see them pass, then the db package's whole suite (the types test catches drift).
- [ ] **Step 5: Commit** `feat(db): events, each person's calendar list, and busy blocks`.

### Task 2: The week, pure

**Files:**
- Create: `packages/core/src/calendar/{index,query,week,layout}.ts` and a test beside each; export from `packages/core/src/index.ts`.

**Interfaces:**
- `parseCalendarQuery(params: Record<string, string | string[] | undefined>, today: string): { view: "week"; date: string }`. An invalid date falls back to `today`, and an unknown view to `week`.
- `weekDays(date: string, weekStart: 0 | 1): string[]`: the seven dates of `date`'s week.
- `shiftWeek(date: string, by: number): string`, and `rangeFor(days: string[], timeZone: string): { from: string; to: string }`: the instants at the start of the first day and of the day after the last.
- `placeTimed(events: TimedEvent[], day: string, timeZone: string): Placed[]`.
  - `TimedEvent` is `{ id, startsAt, endsAt }`.
  - `Placed` is `{ id, top, height, column, columns, span, continuesBefore, continuesAfter }`, with `top` and `height` in minutes of wall-clock time. The minimum height is 15.
- `packAllDay(items: AllDayItem[], days: string[], rows = 3): { placed: AllDayPlaced[]; more: Record<string, number> }`.
  - `AllDayItem` is `{ id, startDate, endDate }`.
  - Items longer than one day span columns.
  - When a day needs more rows than `rows`, its last visible row becomes "+N more".
- `nowLine(now: Date, days: string[], timeZone: string): { index: number; minutes: number } | null`.
- `snapMinutes(minutes: number, step = 15): number`.

- [ ] **Step 1: Write the failing tests:**
  - `parseCalendarQuery` falls back on `2026-02-30`, `soon`, an array, and `view=secret`.
  - `weekDays("2026-12-09", 0)` starts Sun Dec 6; with `1`, Mon Dec 7. A week can span the new year.
  - `placeTimed`:
    - a 9 to 10 AM meeting on Nov 1, 2026 in New York is at top 540, height 60;
    - both 1:30 AM events that day are at 90;
    - Mar 8's 3 AM is at 180;
    - an 11 PM to 1 AM meeting is 60 minutes on the first day and 60 on the next, with `continuesAfter` and `continuesBefore` set;
    - two overlapping events share two columns, and a third that overlaps only the first takes the second column;
    - six at 10 AM take six columns;
    - an event with a free column to its right spans it.
  - `packAllDay`: Dec 11 with end Dec 12 fills one day; a three-day item spans three; a day with five items shows two and "+3 more".
  - `nowLine` is null outside the week.
  - `snapMinutes(52)` is 45, and `snapMinutes(53)` is 60.
- [ ] **Step 2: Run** `pnpm --filter @spector/core test -- calendar` and see them fail.
- [ ] **Step 3: Implement**, using `zonedTime` and `zonedParts` from `crm/time.ts` for zone arithmetic.
  - Wall-clock minutes come from `zonedParts`, so a day is always drawn as 24 hours.
  - Overlap layout:
    1. Sort by start, then longer first.
    2. Group events that overlap, transitively, into clusters.
    3. Give each event the first free column in its cluster.
    4. Divide the width by the cluster's column count.
    5. Let an event span free columns to its right.
- [ ] **Step 4: Run** them and see them pass.
- [ ] **Step 5: Commit** `feat(core): the calendar week: dates, overlap layout, the all-day row and the time line`.

### Task 3: A month of synthetic events

**Files:**
- Create: `packages/db/src/seed-events.ts` (the plan of events), `packages/db/src/seed-ids.ts` (the fixed ids, moved out of `seed.ts` so the two modules don't import each other).
- Modify: `packages/db/src/seed.ts` (`seedLocalFirm` adds the calendar, once).
- Test: `packages/db/test/seed-local-events.test.ts`.

**Interfaces:**
- The local firm (Marrow & Lisle, the PGlite demo) gets 40 events from three weeks before its today to three weeks after, densest this week: hearings, depositions, meetings, consultations, a weekly check-in, and Priya's out-of-office over a weekend.
- `localEvents(today)` gives the same events for the same day; Postgres turns each wall-clock time into an instant in the firm's time zone.
- Every event but the out-of-office has a client or one of its matters; team and walled matters' events are organized by their teams. One is private (Sam's). Several are on Ridgeway's walled acquisition, so Priya sees Busy.
- Places are invented; video links are `https://meet.example/...`.
- The generated firm (Hale & Ortiz, `pnpm db:seed` on a Supabase stack) gets its events in a later slice: it has no walled matter and isn't where demos run.

- [x] **Step 1: Write the failing test:** deterministic for a day and moving with it; about forty, densest this week; every matter's client; team and walled matters keep to their teams; one private and several walled; one out-of-office over a weekend, nothing else on one; in the database at the firm's wall-clock times, once; Priya can't read the private or walled ones and gets their Busy blocks.
- [x] **Step 2: Run** it and see it fail. **Step 3: Implement.** **Step 4: Run** it, then the db suite.
- [x] **Step 5: Commit** `feat(db): seed a month of synthetic events`.

### Task 4: The week page

**Files:**
- Replace: `apps/web/src/app/(paper)/(app)/calendar/page.tsx` (it shows the static `ModuleView` today).
- Create: `apps/web/src/server/calendar/week.ts`, `apps/web/src/app/(paper)/(app)/calendar/actions.ts`.
- Create: `apps/web/src/components/calendar/{calendar-page,week-grid,mini-month,calendar-list}.tsx`, with jsdom tests.
- Remove: the calendar's static screen and sample data, once nothing imports them.

**Interfaces:**
- `calendarWeek(date: string): Promise<CalendarWeek>`, read as the viewer:
  - `days`: the week's dates.
  - `events`: readable events in the range, from shown calendars, with client and matter names.
  - `busy`: from `busy_blocks`, for shown colleagues' calendars.
  - `tasks`: the viewer's open tasks due in the range, when Tasks is shown.
  - `calendars`: the list, with defaults (me, deadlines and tasks shown; colleagues hidden; matters as added).
  - `timeZone`, `now`.
- Server actions: `setCalendarShown(calendar, shown)`, `showOnly(calendar)`, `setCalendarColor(calendar, color)`, `addMatterCalendar(matterId)` and `removeMatterCalendar(matterId)` (a list you can add to needs a way out).
- Core: `packages/core/src/calendar/{calendars,format}.ts`: the calendar ids, palette and defaults, and how times read ("9:30 – 10 AM", the gutter, the mini month's grid).
- The calendar palette: `--color-cal-{blue,teal,green,amber,red,pink,violet,slate}` in light and dark, each at least 3:1 on paper (`lib/contrast.test.ts`), and a `calendar-busy` stripe.
- Each event is drawn in one shown calendar's colour: Deadlines for a deadline, then yours, then its matter's, then its organizer's.

**Behavior:**
- **Header:** Today, previous and next, and the range ("December 6 – 12, 2026").
- **Left column:** the mini month, which shades the week on screen and jumps on click. Below it, the calendar list:
  - My calendars: you, Deadlines and Tasks.
  - Firm: everyone else.
  - Matters, with + to add one.
  - Each calendar has a checkbox and a menu with Display this only, Hide and the colours.
- **Grid:**
  - A gutter in the firm's zone, and today ringed.
  - An all-day row above the hours.
  - Events in their calendar's colour, with the kind's icon.
  - Busy blocks striped, saying "Busy".
  - Tasks as chips with a checkbox; ticking one completes it as in Clients.
  - A line at the current time.
  - Opens scrolled to 8 AM.
- **Keys:** t, j or k, and the arrows.
- **URL:** `?date=` keeps the week, so Back and a shared link work.
- **Loading:** the frame and grid draw at once, and events stream in through `<Suspense>`. Moving a week changes the heading and days at once; the old week's events never draw under the new days.
- **Phone:** the list moves into a Calendars sheet; a day's events drop the icon and time and wrap their titles (Slice 5's day view is the phone's real view).
- The static calendar screen and its sample data are gone; the keys are in the shortcuts sheet.

- [x] **Step 1: Write the failing tests:**
  - PGlite: `calendarWeek` returns the week's events with names; Priya gets the walled event as busy only; a hidden calendar's events are left out; tasks appear only when Tasks is shown.
  - jsdom: the range heading; t, j and k move the week and the URL; a colleague's checkbox calls `setCalendarShown`; Display this only calls `showOnly`; a busy block has no title.
- [x] **Step 2: Run** them and see them fail. **Step 3: Implement.** **Step 4: Run** them, then demo on PGlite at 1440px and 390px.
- [x] **Step 5: Commit** `feat(web): the calendar's week grid, mini month and calendar list`.

### Task 5: The event card

**Files:**
- Create: `apps/web/src/components/calendar/event-card.tsx` and its jsdom test.

**Behavior:**
- One click on an event opens its card beside it; Esc or clicking away closes it, and focus returns to the event.
- The card shows:
  - the kind's icon and the title;
  - the date and time, plus the times in the event's own zone when it differs ("10:00 – 11:00 AM · 9:00 – 10:00 AM Chicago");
  - the location, or the video link as Join;
  - the matter and client as chips that open their records;
  - the organizer, the kind's details (court, judge, courtroom; deponent, reporter) and the description.
- A busy block's card says only "Busy" and whose.
- Edit and Delete arrive with Slice 2.

- [x] **Step 1: Write the failing tests:** the card shows each field; the other-zone line appears only when zones differ; Esc returns focus; a busy card shows nothing but Busy and the person.
- [x] **Step 2: Run** them and see them fail. **Step 3: Implement.** **Step 4: Run** them.
- [x] **Step 5: Commit** `feat(web): the calendar's event card`.

**As built:**
- `EventCard({ target, timeZone, colorOf, onClose })` is a non-modal Radix popover anchored to the clicked block (`virtualRef`), right of it, flipping left when there's no room. The page holds the open card and closes it once its event is off screen (another week, a hidden calendar).
- The core gained `eventWhen` (the card's when line, with both days for an event past midnight and the first and last day of a multi-day all-day event) and `zoneCity` ("America/New_York" is "New York").
- Busy blocks are now buttons, so a busy card can open.
- A click on another event or busy block moves the card there. A click anywhere else, or Esc, closes it and gives focus back to the event, unless the click landed on something that took focus.
- A matter or client chip opens the record in the preview and closes the card, which would otherwise float over the narrowed grid.

Slice 1 is done when the done gate passes, the demo shows the week for Dana and the Busy block for Priya, and the pull request is open.

## Slice 2: create and edit

Events can be created, moved, resized, edited and deleted, by mouse and by keyboard, each change with Undo. The data needs nothing new: Slice 1's `events` already takes inserts and the organizer's updates, and a delete is `deleted_at`.

### Task 1: Editing, pure

**Files:**
- Create: `packages/core/src/calendar/edit.ts` and its test.
- Create: `packages/core/src/calendar/event-input.ts` and its test.

**Interfaces:**
- `DEFAULT_MINUTES = 60`; `SNAP = 15`.
- `slotAt(offsetPx: number, hourPx: number): number`: the minutes after midnight under a point, snapped down to 15 and clamped to 0–1425.
- `dragSpan(from: number, to: number): { start: number; end: number }`: either direction, at least 15 minutes, never past midnight (1440).
- `timedAt(date: string, start: number, end: number, timeZone: string): { startsAt: string; endsAt: string }`, on the firm's clocks (`zonedTime`). An end of 1440 is the next midnight.
- `moveTimed(e: { startsAt; endsAt }, to: { date: string; start: number }, timeZone): { startsAt; endsAt }`: keeps the length in minutes, across a DST change too.
- `resizeTimed(e, end: number, timeZone)`: the end on the same day as the start, at least 15 minutes after it.
- `moveAllDay(e: { startDate; endDate }, days: number)`.
- `EventInput`: kind, title, all-day with dates or times, time zone, location, video URL, client or matter, visibility, description, and the kind's details.
- `parseEventInput(raw: unknown): { ok: true; value: EventInput } | { ok: false; field: keyof EventInput | "when"; message: string }`, with the database's own limits. It trims text, turns blank text into null, and accepts only https video links. The kind's details are cleared for other kinds (a meeting has no judge).

- [x] **Step 1: Write the failing tests:**
  - snapping;
  - a drag up and a drag down give the same span;
  - the 15-minute floor;
  - moving across the Mar 8, 2026 DST change keeps 60 minutes;
  - a resize can't end before the start;
  - parse errors name their field: "Add a title", "Ends before it starts", "Use an https link".
- [x] **Step 2–4: Run** them and see them fail, implement, then run them again.
- [x] **Step 5: Commit** `feat(core): event editing: slots, drags, moves and the event form's rules`.

### Task 2: Saving events

**Files:**
- Modify: `apps/web/src/app/(paper)/(app)/calendar/actions.ts`.
- Create: `apps/web/src/server/calendar/event.ts` (reads one event for the editor).
- Test: the PGlite calendar test.

**Interfaces:**
- `createEvent(input): Promise<{ ok: true; id: string } | { ok: false; message: string; field? }>`.
- `updateEvent(id, input)`; `moveEvent(id, { startsAt, endsAt } | { startDate, endDate })`.
- `deleteEvent(id)`, `restoreEvent(id)`: a restore refuses an event deleted more than 30 days ago.
- `eventForEdit(id): Promise<EditableEvent | null>`.
- Errors in the person's words:
  - 23503: "That matter can't be found."
  - No row updated: "Only the organizer can change this event."
  - The `check_violation` messages pass through.

- [x] **Step 1: Write the failing tests:**
  - Dana creates a meeting on the contract dispute, and its client is filled in.
  - Sam can't move Dana's event.
  - Priya can't create one on the walled Ridgeway matter, and gets "That matter can't be found."
  - A deleted event leaves the week, and a restore brings it back.
  - A restore after 31 days is refused.
- [x] **Step 2–4.** **Step 5: Commit** `feat(web): create, change, delete and restore events`.

### Task 3: Creating from the grid, and quick create

**Files:**
- Create: `apps/web/src/components/calendar/quick-create.tsx` and its test.
- Modify: `week-grid.tsx` and `calendar-page.tsx`.

**Behavior:**
- **On the grid:**
  - A click on a slot draws a 60-minute draft there; a drag sets its length.
  - Esc, or a click away, drops the draft.
  - A click in the all-day row makes an all-day draft.
- **The popover:** opens beside the draft, with tabs for Event, Deadline and Task.
  - Event and Deadline:
    - fields: the title (focused), the date and times, the client or matter (the matter search from the calendar list), and the location;
    - Save, and More options, which opens the full editor with what was typed;
    - Enter saves.
  - Task opens Clients' task sheet, with the date as its due date.
- **Saving:** the event draws at once, in your colour, and the toast says "Event saved". If the save fails, the draft stays and the field says why.

- [x] **Step 1: Write the failing jsdom tests:** a slot click opens quick create at that time; a drag from 2 PM to 3:30 PM gives 2 – 3:30 PM; Esc drops the draft; Save calls `createEvent` with the times on the firm's clocks; a failure keeps the draft.
- [x] **Step 2–4.** **Step 5: Commit** `feat(web): create an event from the week, with quick create`.

### Task 4: The full editor

**Files:**
- Create: `apps/web/src/app/(paper)/(app)/calendar/event/[id]/page.tsx` and `apps/web/src/app/(paper)/(app)/calendar/event/new/page.tsx`.
- Create: `apps/web/src/components/calendar/event-editor.tsx` and its test.

**Behavior:**
- **Fields:** every field for the kind (court, judge and courtroom for a hearing; deponent and court reporter for a deposition), visibility, the event's own time zone, and the notes.
- **The new-event page** reads `?start=&end=&allDay=&title=&kind=`, so More options and the c key land there filled in.
- **Saving:**
  - Save goes back to the week the event is on (`/calendar?date=`) with "Event saved".
  - Cancel and Esc go back without saving; with unsaved changes, they ask first.
- **Delete** is in the editor too.
- **Someone else's event:** the editor opens read-only, saying "Only Dana Okafor can change this event."

- [x] **Step 1: Write the failing tests:** the kind's fields follow the kind; Save sends the parsed input; a parse error marks its field; read-only for someone else's event.
- [x] **Step 2–4.** **Step 5: Commit** `feat(web): the event editor`.

### Task 5: Move, resize, delete and Undo

**Files:**
- Modify: `week-grid.tsx`, `event-card.tsx` and `calendar-page.tsx`.
- Create: `apps/web/src/app/(paper)/(app)/calendar/trash/page.tsx` and `apps/web/src/components/calendar/calendar-trash.tsx`.

**Behavior:**
- **Moving and resizing:**
  - Drag an event to move it, across days too; drag its bottom edge to resize it. Both snap to 15 minutes, and the times show while you drag.
  - Esc cancels a drag.
  - A drop moves the block at once, and the toast says "Event moved", with Undo.
  - If the save fails, the block springs back, and the toast says "Couldn't move" with Retry.
  - Only your own events drag. Busy blocks and colleagues' events don't.
- **The card:**
  - Edit and Delete, for the organizer.
  - A double-click on an event opens the editor.
- **Keys:**
  - c opens the editor for a new event at the next half hour.
  - With a card open, e edits and Delete deletes.
  - Esc closes the card.
- **Deleting:** a delete takes the event off at once, and the toast says "Event deleted", with Undo.
- **Trash:** `/calendar/trash` lists your events deleted in the last 30 days, each with Restore, as Docs' trash does.

- [x] **Step 1: Write the failing tests:**
  - a drag of 2 slots calls `moveEvent` 30 minutes later;
  - a failed move springs back, with the reason in the toast;
  - Undo after a move restores the old times;
  - Delete with the card open calls `deleteEvent`, and its Undo calls `restoreEvent`;
  - a colleague's event doesn't drag;
  - the trash lists and restores.
- [x] **Step 2–4,** then demo on PGlite. **Step 5: Commit** `feat(web): move, resize and delete events, with undo and a trash`.

**As built (Slice 2):**
- **Quick create** (`quick-create.tsx`) is a non-modal Radix popover anchored to the draft block. Clicks on the grid while it's open make the next draft rather than closing it. The matter search moved to `matter-field.tsx`, shared with the editor.
- **The editor** (`event-editor.tsx`, with the pure `event-form.ts`) edits dates and clock times in the event's own zone, as Google Calendar's does: a new zone keeps the clock times and moves the moment. Moving the start moves the end with it. An all-day event shows its last day though it's stored as the day after. The fields sit in a `<fieldset>` that is disabled for someone else's event. Save, Delete and Close replace the editor with the week (`router.replace`), so Back from the week doesn't reopen a finished form. `/calendar/event/new` reads quick create's fields, `?matter=` included (`matterLink`, read as the viewer).
- **Moving** listens on the window once a press on your own event has gone 4px, so a drag crosses days. The day under the pointer comes from the columns' boxes. Moves round to the nearest 15 minutes; a drop calls `onMove` and the page applies it through `useOptimistic`, so a failed save springs back by itself. Resizing is the event's bottom 6px. Only your own timed events drag, and not the parts of one that crosses midnight.
- **The card** now has a toolbar row: Edit and Delete (the organizer's), then Close. e and Delete work while the card is open, c opens `/calendar/event/new` (the next half hour), and a double-click opens the editor (read-only for others). The keys are in the shortcuts sheet.
- **Trash:** `/calendar/trash` (`calendar-trash.tsx`, `deletedEvents`) lists your own events deleted in the last 30 days, as Docs' trash does, with a Trash link under the calendar list.

**Rulings (Slice 2):**
- *Task tab in quick create: deferred.* Clients' task sheet takes no due date and needs a TaskProvider on Calendar. Cost if wrong: a task is made from Clients instead, one extra step.
- *Retry after a failed move: not built.* The shell's toasts offer only Undo, so a failed move springs back and the toast gives the reason; the person drags again. Cost: one extra drag.
- *All-day events don't drag on the grid:* the editor moves them. Cost: Google allows it; it's a Slice 5 polish item.
- *The editor links one matter:* its client comes from the database. A client-only link shows and can be removed, but can't be picked in the editor yet. Cost: an event for a client with no matter needs Clients' record for now.
- *Time zones offered:* the event's, the firm's, the US zones, London, Paris, Tokyo and UTC, rather than all 400. Cost: a rare zone needs a database edit.
- *A resize's toast says "End time changed"; a move's says "Event moved".* Both have Undo.
- *Touch screens: tap to create, swipe to scroll.* On touch, a tap on a slot makes a one-hour draft, and events move in the editor. Drags that create, move or resize are for a mouse or pen. Cost if wrong: Google moves events on touch with a long press; that's a Slice 5 item.
- *The card's e and Delete keys listen on the window while your own event's card is open.* Otherwise they would stop working once focus is back on the grid. They skip text fields and any other open dialog or menu.

**Review (Slice 2, 2026-12-14).** A fresh reviewer read the whole branch. Fixed, each with a test that failed first:
- the week couldn't scroll on touch;
- a Ctrl-click (a Mac's right-click) left a drag armed, so the next click moved the event;
- a move, delete or save that threw (offline, mid-deploy) broke the page or left Save disabled;
- after a drag, the next click on an event was swallowed;
- quick create's kind tabs pointed at panels that don't exist (now a toggle group).

Found in the demo and fixed, each with a test that failed first:
- the card's keys stopped once focus left the card;
- an event's name was its aria-label, not its text (axe: label-content-name-mismatch);
- the not-found page for an event threw on the server;
- on a phone, a tap's own mouse events closed quick create as it opened;
- on a phone, quick create ran off the left edge (it now opens above or below the draft);
- the editor's dates and times stacked full width instead of sitting on one line.

Fixed in a follow-up (2026-12-14), each with a test that failed first:
- the matter search is a full combobox: the arrow keys move, Enter picks without sending the form, Esc closes only its list, and options are the choices themselves;
- a 23503 refusal names its field, so "That matter can't be found." shows on the Matter field;
- clearing the start before retyping it keeps the event's length.
- a new event from More options asks before discarding what was typed, and a reload or Back out asks the browser's question;
- after a delete from the card, the keyboard goes to the next event (or the week), not the page.
- when quick create closes, the keyboard goes back to the week;
- the mini month's dates from other months are muted (5.2:1), not faint (3.1:1), so axe's color-contrast passes.

Deferred minors (Slice 6, keyboard and accessibility, unless noted):
- On the spring-forward day, a click in the 2 AM row makes an event with no length (Slice 5, time zones).
- A sidebar link out of a changed editor doesn't ask (Next has no way to hold a client navigation).
- Not Calendar's: the kit's `Input` joins classes with `clsx`, so a caller's width or size loses to its own `w-full` (brand kit `w-32`, the stage editor, CRM's `size-4` boxes). Switching it to `cn` is a kit change to check page by page; the editor sizes its When fields with boxes instead.

Slice 2 is done when the done gate passes and the demo shows each of these, by mouse and by keyboard:
- create from a slot and from c;
- move, resize, edit;
- delete and restore.

The pull request is then open.

## Slice 3: Deadlines

A deadline is the one kind of event that can't slip quietly. It has a responsible attorney and usually a backup, a rule and the trigger it counts from, reminders to both at 7, 3 and 1 days and on the morning itself, and Mark done. Deleting one asks for a reason, which goes to the audit log. Hiding the Deadlines calendar brings up a notice. When a trigger's date changes, the deadlines that count from it are listed with their old and new dates, and they move only after review.

### Calls made where the blueprint is silent (Slice 3)

- *The responsible and backup attorneys may change a deadline, as its organizer can.* They are the people the deadline is delegated to. Anyone else still reads it and can't change it. Cost if wrong: a firm that wants only the organizer to edit takes the two names out of one policy.
- *A backup is asked for, not required.* A firm of one has no one to name, so the editor says "No backup" instead of refusing. A deadline always has a responsible attorney: the person who creates it, unless they choose someone else.
- *The count is in calendar days, and a last day on a Saturday or Sunday moves to the next weekday* in the direction of counting (Fed. R. Civ. P. 6(a)(1)(C)). Court holidays and court days wait for the rules engine (Phase 6). The count is shown, and a lawyer reviews every moved date, so a holiday is caught by the person and not hidden by the arithmetic.
- *Deadlines that count from one trigger* are the live deadlines on the same matter whose trigger has the same name and the same date. A deadline with no matter counts alone.
- *Reminders can't be turned off,* unlike mentions and assignments. Each one names its deadline. They go to the responsible and backup attorneys only while they are in the firm and the deadline is open; a done or deleted deadline stops reminding.
- *A reminder missed is sent late, once.* The job runs every hour and sends the most urgent reminder not yet sent: a deadline made two days before it is due reminds at once ("due in 2 days"), not at 7 or 3 days. Moving the date starts its reminders again.
- *Reminders are sent from 7 AM on the firm's clock.* "The morning itself" is that day's 7 AM run.
- *A deadline with no count moves with its trigger by the same number of days, and off a weekend to the Friday before.* Without a count there is no direction of counting to follow, so it takes the earlier, safe side; the review shows the move.
- *Moving a deadline to another day by hand drops its count,* whether the date is typed or the chip is dragged. The database enforces it: a write that changes the due day but keeps the count and the trigger date clears the count, so the card stops saying it was counted. A new count or trigger date keeps it, and works the date out again.
- *A deadline is private only while it names no one but its organizer.* A private event is readable by its organizer alone, so a private deadline handed to someone, or with a backup, would hide itself from the people it reminds. The database refuses it, and the editor says so under Visibility. Cost if wrong: a firm that wants private delegated deadlines needs a reader rule for them, in one policy.
- *A reminder reads "Deadline in 3 days: Expert disclosure due"* ("today", "tomorrow"), with the matter under it, not "Expert disclosure due in 3 days": deadline titles usually end in "due" already.
- *A deadline the person marked done says "Done by you".* Anyone else's says the name.

### Task 1: Deadlines in the database

**Files:**
- Create: `supabase/migrations/20261224001300_calendar_deadlines.sql`.
- Create: `packages/db/test/calendar-deadlines.test.ts`.

**Schema:**
- `events` gains `responsible_id` and `backup_id` (firm members), `rule` (500), `trigger_event` (200), `trigger_date`, `count_days` (−999 to 999, not 0), `done_at`, `done_by` and `deleted_reason` (500).
  - Only a deadline has them, and a deadline always has a responsible attorney (existing deadlines get their organizer). The backup isn't the responsible attorney. A trigger has both its name and its date, and a count needs a trigger.
  - Deleting a deadline needs a reason (existing deleted deadlines get "Deleted before reasons were asked"). Restoring clears it.
  - Marking done stamps `done_at` and `done_by` from the database's clock and the person; reopening clears both. Neither can be set any other way, and nothing is created done.
- The update policy lets the responsible and backup attorneys change a deadline, as the organizer can, on matters they can read.
- `deadline_reminders (event_id, user_id, stage, sent_at)`: one row per reminder sent, stage 7, 3, 1 or 0. RLS on, and nothing granted to members. Changing a deadline's date clears its rows; changing its people clears the rows of those no longer on it.
- `notifications` gains `event_id` and `days_left`, and the kind `deadline`. Its record is the deadline's matter, else its client, else none. A deadline notice is readable while its event is (read as the reader, so walls and private events hold).
- `public.send_deadline_reminders(as_of timestamptz default now())`, run by the server only (granted like every function, refused inside). For each firm past 7 AM on its clock, each open, live deadline due within 7 days gets, for its responsible and backup attorneys, the most urgent stage not yet sent. It returns how many notices it made.
- Where `pg_cron` is available (the hosted database and the local stack), the job runs at five past every hour. PGlite skips the schedule; the tests call the job.
- The audit log gets "Marked … done", "Reopened …", "Deleted the deadline …: <reason>" and "Restored the deadline …", each on the deadline's matter.

**Tests (all on the database):**
- a deadline without a responsible attorney, a backup who is the responsible attorney, a count without a trigger, a meeting with a rule, and a deadline deleted without a reason are refused;
- marking done stamps who and when, even when the request names someone else or another time; reopening clears both;
- the backup marks a deadline done and changes its date; a colleague who is neither can't; nobody but the organizer changes a meeting;
- the job, at 6:59 AM firm time, sends nothing; at 7 AM it reminds the responsible and backup attorneys once at 7, 3, 1 and 0 days, and a second run the same day sends nothing new;
- a deadline made two days out reminds once, at stage 3; moving its date out and back starts again; a done or deleted deadline doesn't remind;
- a walled colleague named as backup gets the notice but can't read it; a member reads nothing in `deadline_reminders`;
- deleting with a reason writes the audit line with the reason; restoring writes its line.

### Task 2: Deadlines, pure

**Files:**
- Create: `packages/core/src/calendar/deadlines.ts` and its test.
- Modify: `packages/core/src/calendar/event-input.ts` and its test.

**Interfaces:**
- `countFrom(trigger: string, days: number): { date: string; rolled: boolean }`: the trigger plus `days` calendar days, off a weekend in the direction of counting.
- `triggerMoves(deadlines: { id, title, date, countDays }[], from: string, to: string): { id, title, from: string, to: string, rolled: boolean }[]`: a counted deadline is counted again from `to`; one without a count moves by the trigger's change and then off a weekend.
- `dueIn(due: string, today: string): string`: "Due today", "Due tomorrow", "Due in 3 days", "1 day overdue", "3 days overdue".
- `countSentence(days: number, triggerEvent: string, triggerDate: string): string`: "21 days after Motion served (Nov 20, 2026)".
- `EventInput` gains `responsibleId`, `backupId`, `rule`, `triggerEvent`, `triggerDate` and `countDays`, cleared for every other kind. No responsible attorney means the person saving it. Refusals name their field: "Choose who's responsible" (not a member id), "Choose a different backup", "Name what it counts from", "Choose the trigger date", "Count whole days, up to 999".

**Tests:** a count of 21 from Fri Nov 20, 2026 lands on Fri Dec 11; 22 lands on Sat Dec 12 and rolls to Mon Dec 14; −10 from Mon Dec 21 lands on Fri Dec 11; −8 lands on Sun Dec 13 and rolls back to Fri Dec 11. A trigger moved from Nov 20 to Nov 23 moves a 21-day deadline to Mon Dec 14 and an uncounted Dec 11 deadline to Mon Dec 14. Across a year end, and February 29, 2028.

### Task 3: Saving and reading deadlines

**Files:**
- Modify: `apps/web/src/app/(paper)/(app)/calendar/actions.ts` and `calendar.test.ts`.
- Modify: `apps/web/src/server/calendar/week.ts` and `event.ts`.
- Modify: the synthetic month's seed, so its deadlines have people, rules and triggers.

**Interfaces:**
- `createEvent` and `updateEvent` save the deadline fields. `updateEvent(id, raw, { move?: string[] })` moves the listed deadlines that count from the same trigger in the same transaction.
- `deadlineMoves(id: string, triggerDate: string): Promise<{ ok: true; moves: TriggerMove[] } | { ok: false; message }>`: the other deadlines that count from this one's trigger, each with its old and new date and whether the person may move it.
- `markDeadlineDone(id: string, done: boolean): Promise<EventResult>`.
- `deleteEvent(id: string, reason?: string)`: a deadline needs a reason ("Say why it's being deleted").
- `WeekEvent` and `EditableEvent` gain `deadline: { responsible: Named; backup: Named | null; rule; triggerEvent; triggerDate; countDays; done: { at: string; by: Named } | null } | null`. `canEdit` includes the responsible and backup attorneys of a deadline.

**Tests:** a deadline saves its people, rule and trigger; the backup marks it done; a colleague's Mark done says who can; deleting without a reason is refused with the field's message; moving a trigger lists the two other deadlines on it, and saving with `move` moves both in one transaction; a deadline the person may not change is listed but not moved.

### Task 4: The deadline on the card, the grid and the editor

**Files:**
- Modify: `event-card.tsx`, `week-grid.tsx`, `event-editor.tsx`, `event-form.ts` and `quick-create.tsx`, with their tests.
- Create: `apps/web/src/components/calendar/delete-deadline.tsx` and `trigger-review.tsx`, with tests.

**Behavior:**
- **The card** shows, under the date, how far off it is ("Due in 3 days"), the count ("21 days after Motion served (Nov 20, 2026)") and the rule; the people ("R. Lee, responsible. P. Shah, backup"); and "Reminders 7, 3 and 1 days before, and that morning". Its action is Mark done; a done deadline says "Done by R. Lee on Dec 10" with Mark not done. Each shows a toast ("Deadline marked done", with Undo).
- **The grid** draws a done deadline struck through, with a check in place of the !.
- **Delete** on a deadline (button or key) opens "Delete deadline?" with a required reason. "Delete deadline" stays disabled until there is one. The toast says "Deadline deleted", with Undo.
- **The editor**, for a deadline: Responsible (the firm's members, you first), Backup (or No backup), Rule, Counts from (a name and a date) and Count (days after or before). With a count, the date is worked out and shown with the counting; without one, the date is typed.
- **A changed trigger date**, when other deadlines count from it, opens "Move the deadlines on this trigger?" before saving: each with its old and new date, ticked, and the weekend roll said. A deadline the person can't move is listed, unticked, with who can. "Move N deadlines" saves them with this one; "Only this one" saves this one.
- **Quick create** makes a deadline with you as responsible.

### Task 5: Hidden deadlines and reminders in Notifications

**Files:**
- Modify: `calendar-page.tsx` and its test.
- Modify: `apps/web/src/server/notifications.ts`, `components/shell/notifications.tsx` and their tests.

**Behavior:**
- With the Deadlines calendar hidden, a notice above the grid says "Deadlines are hidden" with Show, which shows them again.
- A reminder reads "Opposition due in 3 days" ("due today" on the morning itself), with its matter, and opens the deadline's week with its card open (`/calendar?date=…&event=…`). Each deadline is its own notice: reminders made in one run never group.

Slice 3 is done when the done gate passes and the demo shows each of these, by mouse and by keyboard:
- a deadline with a responsible and a backup attorney, a rule and a count;
- Mark done and Mark not done;
- deleting with a reason, and its audit line;
- the hidden-deadlines notice;
- a trigger moved, reviewed, and its deadlines moved;
- the job's reminders in both attorneys' Notifications.

The pull request is then open.

## Slice 4a: People

Events get guests from the firm. A guest answers Yes, No or Maybe, with a note, and the card shows who answered what. An event you're invited to is on your calendar; once you decline it, it's shown faded and struck through. Each member keeps working hours, which shade the grid. Inviting someone outside their hours or while they're out of office shows a warning first, and out of office can decline new invitations. Meet with puts colleagues' calendars over yours and makes them the next event's guests. Find a time lays the guests' days side by side and suggests slots.

### Calls made where the blueprint is silent (Slice 4a)

- *Slice 4 ships as two pull requests:* 4a People, and 4b Recurrence. Recurrence needs its own expansion engine and its own edit question ("this event, this and following, or all"), and the guest list and answers are what recurrence later copies. Cost if wrong: one more review.
- *Guests are firm members for now.* People records (clients, opposing counsel) become guests when Spector can send them email; until then an outside guest couldn't learn they were invited.
- *A guest reads the event, even a private one,* as long as they can open its client and matter. Someone who can't open them can't be invited: "Priya Natarajan can't open this matter, so they can't be invited." A wall stays a wall.
- *Only the organizer changes the guest list or the event* (Google's default, where guests can't modify it). A guest changes only their own answer and note. Deadlines and out of office take no guests.
- *An event you're invited to is on Yours.* Yes, Maybe and No answers all show; No is faded and struck through, as in Google Calendar. An unanswered invitation is shown with a dashed outline until you answer.
- *Busy time counts the events you organize and the ones you haven't declined.* Declining frees the time.
- *Working hours are on by default: 9 AM to 5 PM, Monday to Friday, on the member's own clock* (the firm's until they change it). Law firms keep business hours; a member can change the days and times, or turn them off.
- *Outside someone's hours or out of office, the editor warns and still saves:* "Sam Reyes is outside working hours (9 AM–5 PM)." Out of office with "Decline new invitations" on (the default) answers No for them, with its message as the note.
- *Meet with* picks colleagues by name. It shows their calendars over yours, and the next event made by click, drag or quick create has them as guests, until it's cleared.
- *Find a time* shows one day, a column per person, their busy times only (never titles), shaded outside their hours. It suggests up to three slots of the event's length, at 15-minute steps, when everyone is free and within their hours.
- *Invitations and answers reach Notifications* ("Dana Okafor invited you: Lunch with Bellhaven's GC"; "Sam Reyes declined: Lunch with Bellhaven's GC"), under the existing Assignments switch. Cancellations wait for email.
- *An event a shown colleague is invited to (and hasn't declined) is drawn in their calendar* when its organizer's calendar and its matter's aren't shown. Otherwise turning on Priya's calendar would show her week with holes where her invitations are. Cost if wrong: one line in `calendarOf`.
- *Saving working hours answers by its own fields* (zone, days, start, end), not the event form's, so its result type is its own. *Find a time takes a day*, as the plan says, read midnight to midnight on the firm's clock as the grid is.
- *A guest check names no matter the person can't read.* If the event's matter or client isn't one they can open, the save refuses it as "can't be found", as before, and says nothing about who else could open it.
- *The seed adds its invitations after every event is in*, so Priya's out of office declines the one on her Friday with its message, the way it would in use.
- *Busy time says which blocks are out of office* (`member_busy` returns `away`), and nothing else about them, so the editor can warn "Sam Reyes is out of office" rather than only "busy". Out of office is a status meant for colleagues, as Google shows it. Cost if wrong: one column.
- *Quick create's guests go with More options* (`?guest=`, once each), and the editor keeps only firm members from them, never the organizer. A deadline has no Guests row; guests picked before switching to Deadline come back with Event.
- *Working hours live in your own calendar's menu*, as Google keeps them under your calendar's settings. Off saves no days; turned back on, they start at 9 to 5 on weekdays. Saving with them on and no day picked asks for a day rather than turning them off unasked.
- *Meet with lasts while the calendar is open*, and isn't saved. It remembers which calendars it turned on: clearing a chip hides only those, and a colleague's calendar that was already shown stays shown. The c key starts a new event with them as guests too.
- *Find a time leaves out the event being edited* (`member_busy` takes `except_event`), so its own slot isn't busy against it. Its columns are on the firm's clock, like the week. A click picks a time at 15-minute steps; from the keyboard, the suggestions and the When fields do the same. No suggestion starts in the past, and picking a time for an all-day event makes it a timed one.

### Task 1: Guests, answers and hours in the database

**Files:**
- Create: `supabase/migrations/20261224001400_calendar_people.sql`.
- Create: `packages/db/test/calendar-people.test.ts`.

**Schema:**
- `event_guests (event_id, workspace_id, user_id, response, note, responded_at, added_at)`:
  - PK `(event_id, user_id)`. `response` is `needs_action`, `yes`, `no` or `maybe`; `note` holds up to 300 characters.
  - Guests are firm members, never the organizer, and never on a deadline or an out-of-office event.
  - A guest must be able to open the event's client and matter, or the insert is refused (23503, `event_guests_matter`).
  - RLS: the event's readers read its guests. The organizer adds and removes guests. A guest updates only their own `response` and `note`, and `responded_at` is stamped by the database.
- `private.can_read_event` admits guests: its body checks `can_see_linked` and then `visibility = 'default'`, or the organizer is the reader, or the reader is a guest. It takes the event id as a sixth argument. `events_select`, `busy_blocks` and the deadline policies move to the new signature, and the old one is dropped.
- `events` gains `decline_invites boolean` and `decline_note text` (300), set only on out of office. The default is on, with "Out of office. I'll reply when I'm back."
  - A guest added while out of office with decline on is answered No, with that note.
- `calendar_settings (workspace_id, user_id, time_zone, work_days smallint[], work_start time, work_end time)`, own rows only. Without a row, the hours are 9 to 5, Monday to Friday, on the firm's clock. `work_days` empty means hours are off.
- `public.member_busy(ws, members uuid[], range_from, range_to)`: each member's busy times, never titles. A member is busy for an event they organize, or one they're a guest of and haven't declined. Deadlines don't count. Firm members only.
- `public.member_hours(ws, members uuid[])`: each member's zone, days and hours, defaults filled in.
- `notifications` kinds `invite` and `rsvp`, each with `event_id`; the record is the event's matter, else its client, else none.
  - Adding a guest notifies them.
  - A guest's changed answer notifies the organizer, with the answer in `detail`.
  - Both kinds sit under the Assignments preference.

**Tests:**
- the organizer adds a colleague; the colleague reads the private event; another colleague still sees only Busy;
- a guest who can't open the walled matter is refused; so are the organizer, an outsider, and a guest on a deadline;
- a guest answers Maybe with a note, and the database stamps when; they can't change another guest's answer, the event, or the guest list;
- a guest added during their out of office is answered No with its note, and with decline off they stay unanswered;
- `member_busy` counts organized, accepted and unanswered events, and not declined ones or deadlines; another firm gets nothing;
- hours default to 9–5, Monday to Friday, in the firm's zone; a member saves their own and can't save another's;
- inviting notifies the guest once, answering notifies the organizer, and a notice for a private event reaches only its guests.

### Task 2: People, pure

**Files:**
- Create: `packages/core/src/calendar/people.ts` and its test.
- Modify: `packages/core/src/calendar/event-input.ts` and its test.

**Interfaces:**
- `EventInput` gains `guestIds: string[]` (at most 50, no repeats, cleared for deadlines and out of office), `declineInvites: boolean` and `declineNote: string | null` (out of office only).
- `type WorkingHours = { timeZone: string; days: number[]; start: string; end: string }` (days 0 = Sunday; "09:00").
- `hoursLabel(h: WorkingHours): string`: "9 AM–5 PM, Mon–Fri"; "Off" when there are no days.
- `outsideHours(h: WorkingHours, startsAt: string, endsAt: string): boolean`.
- `suggestSlots(input: { day: string; timeZone: string; length: number; people: { busy: { from: string; to: string }[]; hours: WorkingHours }[]; after?: string }): { startsAt: string; endsAt: string }[]`: up to three, at 15-minute steps.
- `responseLabel(r): "Going" | "Not going" | "Maybe" | "Awaiting"` and `guestSummary(guests): string` ("2 yes, 1 maybe, 1 awaiting").

**Tests:**
- hours in New York against an event set in London;
- a slot that ends exactly when someone's meeting starts counts as free;
- nobody's hours overlap, so there are no slots;
- an event across midnight is outside hours;
- a list of repeated guests is refused ("Each guest once"), and so is one with 51 guests.

### Task 3: Saving guests and answers, reading them

**Files:**
- Modify: `apps/web/src/app/(paper)/(app)/calendar/actions.ts` and `calendar.test.ts`.
- Modify: `apps/web/src/server/calendar/week.ts` and `event.ts`.
- Modify: the synthetic month's seed, so a few events have guests and answers.

**Interfaces:**
- `createEvent` and `updateEvent` save the guest list: new guests are added, removed ones taken off, and answers kept.
- `respond(id: string, response: "yes" | "no" | "maybe", note?: string): Promise<EventResult>`.
- `saveWorkingHours(raw): Promise<EventResult>`.
- `findTime(day: string, members: string[]): Promise<{ ok: true; people: { id; name; hours: WorkingHours; busy: { from; to }[] }[] } | { ok: false; message }>`.
- `WeekEvent` and `EditableEvent` gain:
  - `guests: { id, name, response, note }[]`;
  - `myResponse: Response | null`, set when the viewer is a guest.
- The week's Yours includes events the viewer is a guest of.
- `CalendarWeek` gains `hours: WorkingHours`, the viewer's.

**Tests:**
- Dana invites Sam, and the event is on Sam's Yours, unanswered;
- Sam answers No with a note, and Dana's card data shows it;
- Dana takes Sam off, and the event leaves Sam's week;
- Priya can't be invited to a walled matter's event, and the refusal says so by the Guests field;
- `findTime` returns Sam's busy times without titles;
- hours save and come back.

### Task 4: Guests on the card, the grid and the editor

**Files:**
- Modify: `event-card.tsx`, `week-grid.tsx`, `event-editor.tsx`, `event-form.ts` and `quick-create.tsx`, with their tests.
- Create: `apps/web/src/components/calendar/guests-field.tsx` and its test.

**Behavior:**
- **The card** lists guests under the organizer: each with an answer mark (check, cross, question mark, clock), a note if any, and the summary "3 guests: 2 yes, 1 awaiting".
  - For a guest it asks "Going?" with Yes, No and Maybe, and "Add a note" under them.
  - The answer saves at once, with the toast "Answered Yes" and Undo.
- **The grid**:
  - a declined event is faded and struck through;
  - an unanswered invitation has a dashed outline until answered;
  - the screen reader text adds ", declined" or ", not answered".
- **The editor's Guests field** picks firm members by name, as chips with their answers. Each chip has a remove button, and a warning line shows under the field when the event is outside a guest's hours ("Sam Reyes is outside working hours (9 AM–5 PM)") or during their out of office ("Sam Reyes is out of office").
- **Out of office** in the editor shows "Decline new invitations" (on) and its message.
- **Quick create** has an "Add guests" row.

### Task 5: Working hours, Meet with and Find a time

**Files:**
- Create: `apps/web/src/components/calendar/working-hours.tsx`, `meet-with.tsx` and `find-a-time.tsx`, with tests.
- Modify: `calendar-page.tsx`, `calendar-list.tsx`, `week-grid.tsx` and `event-editor.tsx`, with their tests.

**Behavior:**
- **The grid** shades the hours outside the viewer's working hours, on their days.
- **Working hours** opens from the calendar list's menu as a dialog: days as toggles, a start and end time, and the zone. Save shows the toast "Working hours saved".
- **Meet with** is a search above Firm. Choosing a colleague shows their calendar and adds them to "Meeting with", shown as chips with ×. Quick create and the editor opened from the grid start with them as guests. Clearing the chips stops it.
- **Find a time** is a tab in the editor beside the details, enabled once there's a guest. It shows the event's day as columns (you, then each guest), with busy blocks, shading outside each person's hours, and the event's slot outlined. Previous and next day buttons move through days.
  - Up to three suggestions sit above the columns ("Tue, Dec 15, 2–3 PM"). Choosing one, or clicking a free time in the columns, moves the event there and returns to the details.

### Task 6: Invitations and answers in Notifications

**Files:**
- Modify: `apps/web/src/server/notifications.ts`, `components/shell/notifications.tsx` and their tests.

**Behavior:**
- An invitation reads "Dana Okafor invited you: Lunch with Bellhaven's GC". An answer reads "Sam Reyes declined: Lunch with Bellhaven's GC", or accepted or said maybe, with the note under it.
- Each opens the event's week with its card open.

Slice 4a is done when the done gate passes and the demo shows each of these, by mouse and by keyboard:
- Dana invites Sam to a private meeting; Sam reads it, answers Maybe with a note, and Dana sees the answer;
- a declined event faded on Sam's week;
- working hours shading, saved from the dialog;
- the outside-hours warning;
- out of office declining an invitation;
- Meet with Sam, then quick create with Sam as a guest;
- Find a time choosing a suggestion;
- both notifications.

The pull request is then open.

**Review (Slice 4a, 2026-12-14).** A fresh reviewer read the whole branch and found no leak through the SECURITY DEFINER helpers. Fixed, each with a test that failed first:
- a guest who had left the firm blocked every later save of the event. They now stay on it; only new guests must be members, and only new rows are written;
- Meet with dropped its chips on the way back from the editor while their calendars stayed on. Its people are now kept for the tab, per person signed in;
- Find a time on a multi-day all-day event saved a timed run across its days (25 hours for a two-day event). The time picked now runs an hour, as suggested.

Found in the demo and fixed: `actions.ts`, a "use server" file, exported a constant, and Next refused the page. A guard test now reads every "use server" module.

Deferred minors (Slice 4b or 5, unless noted):
- The editor reads the event's day on the event's own clock but asks for busy times on the firm's, so an event set in another zone can be checked against the wrong day. A multi-day all-day event is only checked on its first day. (Slice 5, time zones.)
- An out-of-office auto-decline doesn't notify the organizer (the card shows it), and an Undo back to unanswered leaves the earlier answer's notice.
- After a suggestion, the next one starts where it ended, not on the next 15-minute step (9:50 for a 50-minute event).
- With more than 20 guests, the editor's warnings don't show, and Find a time with 20 guests plus the organizer reports an error.

---

## Slice 4b: Recurrence

An event can repeat, as in Google Calendar: daily, weekly on a day, monthly on a date or on the nth weekday, yearly, every weekday, or a custom rule. A series ends never, on a date, or after a number of times. Every occurrence is drawn on the week, and busy time counts each one. Changing, moving, resizing or deleting an occurrence asks: this event, this and following events, or all events. A guest answers one occurrence or all of them.

### Calls made where the blueprint is silent (Slice 4b)

- *A series is one row with a rule, and an occurrence changed or deleted on its own is an exception row.* This is RFC 5545's RRULE and RECURRENCE-ID, as Google's API keeps them. Occurrences are worked out in `@spector/core` for the range on screen, and never stored. ICS import and export (Slice 5) and Google or Outlook sync (go-live) map to it one to one. Cost if wrong: occurrences would have to be stored later; the rule and the exceptions stay as they are.
- *The rules offered are Google's menu:*
  - Does not repeat; Daily; Weekly on Tuesday; Monthly on the third Tuesday (or the last one); Annually on December 15; Every weekday (Monday to Friday).
  - Custom: every N days, weeks, months or years; which weekdays; monthly on a date or on a weekday; ending never, on a date, or after N times.
  - The stored rule is that subset of RRULE (FREQ, INTERVAL, BYDAY, BYMONTHDAY, COUNT, UNTIL). Anything else is refused.
- *A series keeps its clock.* A 9 AM weekly meeting in New York stays at 9 AM across daylight saving. All-day series repeat by date. "Monthly on the 31st" skips months without one, and "yearly on February 29" falls only in leap years (RFC 5545).
- *"Ends on" a date includes that day*, on the event's own clock. *"After N times"* is capped at 730. A series that never ends is allowed.
- *Deadlines and out of office don't repeat.* A deadline is one date from a rule and a trigger, and an absence is one span. Cost: a weekly day off is entered week by week.
- *The question comes after the change, as in Google Calendar.* It follows Save, a drag, a resize, Delete, and an answer.
  - The first occurrence offers only "This event" and "All events", since there "following" is all.
  - A series' own fields (title, guests, place) under "All events" leave an occurrence changed on its own as it is.
  - A new rule, time or date under "All events" drops the occurrences changed on their own, since they no longer line up (Google does the same). The dialog says so before it happens.
- *"This and following" ends the series the day before and starts a new one from that occurrence*, with the change and a copy of the guest list. Occurrences changed on their own after that day are dropped.
- *Deleting offers the same three.*
  - This event: the occurrence goes to Trash and is restored from there.
  - This and following: the series ends the day before.
  - All events: the series goes to Trash, with the occurrences changed on their own.
  - Undo puts each back. Trash lists a deleted series once.
- *A guest answers one occurrence or all of them* ("This event" or "All events").
  - An answer to one occurrence is kept beside the series (`event_occurrence_answers`), so a guest never adds a row to the organizer's calendar.
  - Answering all clears the answers to single occurrences.
  - The organizer hears each answer, with the occurrence's date.
- *The guest list belongs to the series.* An occurrence changed on its own keeps a copy of the list, with everyone's answers, and nobody is told they were invited again.
- *Out of office declines a single event, not a series.* The guest answers the occurrences during their absence. The editor's warning still checks the occurrence being edited. Cost if wrong: a guest declines those occurrences by hand.
- *Busy time counts each occurrence.* `busy_blocks` and `member_busy` return the series' rule, its exceptions and each member's answers, and the week and Find a time expand them. A walled weekly meeting shows Busy every week.
- *The card says how it repeats*, under the time: "Weekly on Tuesday", "Every 2 weeks on Monday and Wednesday, 6 times", "Monthly on the third Tuesday, until Mar 31, 2027".
- *Quick create doesn't repeat*, as in Google. More options does.
- *An occurrence's address is its series' id and its original start:* `/calendar/event/<id>?at=2026-12-22T14:00:00.000Z`, and `?event=<id>&at=…` on the week. A link to one occurrence still opens it after the series around it changes.

### Task 1: Recurrence in the database

**Files:**
- Create: `supabase/migrations/20261224002600_calendar_recurrence.sql`.
- Create: `packages/db/test/calendar-recurrence.test.ts`.

**Schema:**
- `events` gains:
  - `recurrence text`: the rule, up to 200 characters, its parts checked;
  - `repeats_until date`: the last occurrence's day on the event's clock, or null for never;
  - `series_id uuid` and `occurrence text`: an exception's series, and its original start (an ISO instant when timed, a date when all-day).
- Constraints on `events`:
  - Only meetings, hearings, depositions and consultations repeat.
  - An exception doesn't repeat itself, and `series_id` and `occurrence` are set together.
  - `(series_id, occurrence)` is unique, deleted rows included.
  - `(series_id, workspace_id)` references the series and cascades on delete.
  - A trigger checks that an exception's series repeats and has the same organizer, and that a row's `series_id` and `occurrence` never change.
- `event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note, responded_at)`:
  - PK `(event_id, occurrence, user_id)`.
  - RLS: the series' readers read the answers. A guest of the series writes only their own, and the database stamps `responded_at`.
  - Saving one notifies the organizer (`rsvp`), with the occurrence in a new `notifications.occurrence` column.
- Guests:
  - A guest copied onto an exception keeps their answer: their answer to that occurrence, else their answer to the series. They aren't notified.
  - Out of office doesn't decline a series or its copies.
- `busy_blocks` and `member_busy` return a series once:
  - its rule and zone, the keys of its exceptions (live or deleted), and each member's answers to single occurrences;
  - read when its first occurrence starts before the range ends and `repeats_until` isn't before it begins.
  - Single events and exceptions are returned as before.

**Tests:**
- a deadline or an out of office with a rule is refused, and so is a rule with HOURLY or BYSETPOS;
- the organizer adds an exception, while a colleague can't add one to someone else's series or point one at a single event;
- a guest answers one occurrence and the organizer is notified with its date, while a non-guest can't answer;
- a guest copied onto an exception keeps their answer, and isn't notified;
- a guest added to a series during their out of office stays unanswered;
- `busy_blocks` returns a walled series once, with its rule, its exceptions' keys and the answers, and nothing a colleague may read.

### Task 2: Recurrence, pure

**Files:**
- Create: `packages/core/src/calendar/recurrence.ts` and its test.
- Modify: `packages/core/src/calendar/event-input.ts` and its test.

**Interfaces:**
- `type Repeat = { freq: "daily" | "weekly" | "monthly" | "yearly"; interval: number; days?: number[]; monthly?: { day: number } | { nth: 1 | 2 | 3 | 4 | -1; weekday: number }; ends: { never: true } | { until: string } | { count: number } }`.
- `parseRule(text: string): Repeat | null` and `ruleText(r: Repeat): string`. These round-trip, and a rule outside the subset reads as null.
- `repeatPresets(startDay: string): { label: string; rule: Repeat }[]`: Google's menu, built from the start day.
- `describeRepeat(r: Repeat): string`.
- `occurrences(series, range, skip?): Occurrence[]`:
  - each occurrence is `{ key, startsAt, endsAt }` or `{ key, startDate, endDate }`;
  - computed on the series' clock;
  - capped at 1,000 per call.
- `lastOccurrenceDay(series): string | null`, for `repeats_until`.
- `isOccurrence(series, key): boolean`.
- `splitSeries(series, key): { before: Repeat; after: Repeat }`: "this and following" keeps the count right on both sides.
- `EventInput` gains `recurrence: string | null`, cleared for deadlines and out of office.

**Tests:**
- weekly at 9 AM in New York stays at 9 AM across both clock changes;
- monthly on the 31st skips February; the third Tuesday; the last Friday; yearly on February 29;
- every weekday; every 2 weeks on Monday and Wednesday, 6 times; until a day, that day included;
- a range that starts mid-series; skipped keys; the 1,000 cap;
- the menu on a fifth Tuesday offers "Monthly on the last Tuesday";
- the descriptions;
- splitting a 10-time series at its fourth occurrence leaves 3 and 7;
- INTERVAL=0, COUNT=731 and FREQ=HOURLY are refused.

### Task 3: Reading a series

**Files:**
- Modify: `apps/web/src/server/calendar/week.ts`, `event.ts` and `actions.ts` (findTime), with `calendar.test.ts`.

**Interfaces:**
- `WeekEvent` and `EditableEvent` gain:
  - `seriesId: string | null` (the series an occurrence or exception belongs to);
  - `occurrence: string | null` (its key);
  - `repeat: string | null` (the series' rule).
- An occurrence's `id` is its series' id. An exception's is its own row.
- The week expands each series in range, minus its exceptions. Each occurrence has its guests, with answers to that occurrence applied, and its own `myResponse`.
- Busy blocks and `findTime` expand series the same way. `findTime` leaves out the occurrence being edited.
- `eventForEdit(id, at?)` reads one occurrence of a series with its own times, or refuses a key that isn't one.
- `deletedEvents` lists a deleted series once, and an occurrence deleted on its own with its date.

**Tests:**
- a weekly series shows every week, never before it starts or after it ends;
- a moved occurrence shows once, at its new time;
- a deleted occurrence is gone from the week and listed in Trash;
- a walled series is Busy every week for a colleague;
- a guest's No to one occurrence fades only that one, and frees only that time;
- `eventForEdit` with a key that isn't an occurrence returns null.

### Task 4: Saving with a scope

**Files:**
- Modify: `apps/web/src/app/(paper)/(app)/calendar/actions.ts` and `calendar.test.ts`.

**Interfaces:**
- `type Scope = "this" | "following" | "all"`.
- `createEvent(raw)` saves the rule and its `repeats_until`.
- `updateEvent(id, raw, { scope?, at? })`, `moveEvent(id, to, { scope?, at? })` and `deleteEvent(id, reason?, { scope?, at? })`:
  - "this" adds or changes the exception;
  - "following" splits the series;
  - "all" changes the series, dropping exceptions when the rule, time or date changed.
- `respond(id, response, note?, { at?, scope?: "this" | "all" })`.
- `restoreEvent(id)` brings back a series with its exceptions, or a single occurrence.
- Undo of each puts the rows back as they were.

**Tests:**
- moving one occurrence leaves the rest;
- "this and following" on the fourth of ten makes two series of 3 and 7, with guests copied;
- "all" with a new title keeps a moved occurrence where it was, and with a new time drops it;
- deleting one occurrence, then restoring it from Trash;
- deleting all, then Undo;
- Sam answers one occurrence No and the rest Yes, and each shows on Dana's card;
- an `at` that isn't an occurrence is refused ("That event can't be found.").

### Task 5: Repeat in the editor, the question, and the card

**Files:**
- Create: `apps/web/src/components/calendar/repeat-field.tsx`, `recurring-choice.tsx` and their tests.
- Modify: `event-editor.tsx`, `event-card.tsx`, `calendar-page.tsx`, `week-grid.tsx` and their tests.

**Behavior:**
- The editor has a Repeat select under the time: the menu from the start day, and "Custom…".
  - Custom opens a dialog: Repeat every N days, weeks, months or years; which weekdays; monthly on a date or on a weekday; Ends never, on a date, or after N times.
  - A changed start day rebuilds the menu, so "Weekly on Tuesday" follows the start to Wednesday.
- After a change, `RecurringChoice` asks "This event / This and following events / All events" as a radio group, with OK and Cancel.
  - It shows after Save, a drop, a resize, Delete, and an answer (which offers only "This event" and "All events").
  - Cancel puts a dragged occurrence back.
- The card shows the description with a repeat icon. A dashed, faded or answered occurrence looks as any event does.
- `?event=<id>&at=<key>` opens one occurrence's card. Edit opens `/calendar/event/<id>?at=<key>`.
- The keyboard: the radio group's arrow keys and Enter; Escape cancels.

**Tests:**
- the menu on a Tuesday;
- Custom: every 2 weeks on Monday and Wednesday, 6 times, saves `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6`;
- dragging an occurrence asks and sends the scope chosen, and Cancel springs it back;
- the first occurrence offers no "following";
- the card's description.

### Task 6: The seed and notifications

**Files:**
- Modify: the synthetic month's seed, `apps/web/src/server/notifications.ts` and `components/shell/notifications.tsx`, with their tests.

**Behavior:**
- The seed makes "Bellhaven: week in review" a weekly series with Sam and Priya as guests. One occurrence is moved, one is deleted, and Sam's answer to one is No.
- An answer to one occurrence reads "Sam Reyes declined: Bellhaven: week in review (Fri, Dec 25)", and opens that week with that occurrence's card.

Slice 4b is done when the done gate passes and the demo shows each of these, by mouse and by keyboard:
- a weekly meeting made in the editor, shown every week and at the same hour across a clock change;
- a custom rule: every 2 weeks on Monday and Wednesday, 6 times;
- one occurrence dragged under "This event";
- a new title under "This and following";
- one occurrence deleted, then restored from Trash;
- Sam answers one occurrence and then all of them, and Dana sees each answer;
- a walled series Busy every week for Priya.

The pull request is then open.

**Review (Slice 4b, 2026-12-14).** A fresh reviewer read the whole branch and found no leak: exceptions' keys, occurrence answers and notices all stay behind the event's RLS. Fixed, each with a test that failed first:
- a new date for one occurrence in the editor rewrote its rule, so "This event" was never offered, and on the first occurrence the change saved for all events without asking, dropping every single change. A rule that only follows the new day now keeps "This event", and a lone choice that loses changes still asks;
- "this and following" to another day gave the new series the whole count again, or the old weekday. It now shares the count and takes the new day;
- Yes to all events after a No to one week left that No when the series' answer was already Yes;
- editing a changed occurrence for all events left that occurrence as it was and gave the series its one-off fields. Only what the person changed is written, on both;
- a series made private, or moved to another matter, left its changed occurrences readable as before. They now go with it;
- an occurrence deleted on its own came back after a change for all or following events. It now stays deleted, moving with the series (a rule the person changes still drops it: the dialog says single changes go);
- an occurrence restored from Trash was a frozen copy that no longer followed its series. One that only stood for a deletion now goes back to being the series' own;
- Undo of "Delete this and following" failed when the series' first occurrence was in the trash;
- an answer to a changed occurrence reached the organizer without its date.

Deferred minors (Slice 5, unless noted):
- "This and following" invites the series' guests to the new series again, with their answers reset, and drops their later single answers, without saying so.
- Undo of an answer to all events notifies the organizer again for each single answer it puts back.
- `busy_blocks` and `member_busy` return each member's answer to a walled or private series, where only whether they attend is needed.
- After deleting one occurrence from its card, keyboard focus skips the series' other occurrences that week (`focusAfterDelete` compares event ids, not occurrence keys).
- Two changes to the same occurrence at once: the second shows the generic save error rather than "This event just changed".
- Opening a series without `?at=` when its first occurrence is in the trash gives Not found.
- The optimistic block for an all or following move moves only the dragged occurrence until the week refreshes; "Changes to single events after this one will be lost" shows even when there are none.

---

## Slice 5a: views and the phone

**What it adds:** Day, 4 days, Month, Year and Schedule beside Week, from the view menu and the keys; a Create button; and the calendar on a phone.

**Calls made where the blueprint is silent:**
- *The address holds the view:* `/calendar?view=month&date=2026-12-14`. Week has no `view`, so every link made so far still opens the week. Calendar opens on the week each time, as the blueprint says; it doesn't remember the last view. The editor goes back to the view it was opened from, for as long as the tab is open.
- *Previous and next move by what's on screen:* a day, 3 or 4 days, a week, a month, a year, or Schedule's 4 weeks. Month and Year land on today when they reach its month or year, else on the 1st, so W from there shows a sensible week.
- *Day, 3 days, 4 days and Week are one grid* with a different number of columns. All it does today (create, drag, resize, Busy, hours, the time now) works in each.
- *Month shows the weeks its month needs* (four to six). All-day events are bars across their days; a timed event is a dot, its time and its title on the day it starts. The cell shows what fits, then "3 more", which lists the day. A click on an empty part of a day starts an all-day draft, as in Google. A timed event of yours drags to another day and keeps its hour.
- *Year marks the days with a deadline not yet done*, which Google's doesn't: a year is for seeing what's due. It reads deadlines only. A day opens Day, and a month's name opens Month.
- *Schedule lists 4 weeks from the date*, the days that have something and always today. Its last line goes on to the next 4 weeks.
- *A day's number opens that day*, on the week, the month, the year and the schedule.
- *A phone is known by its browser* (the mobile client hint, else "Mobi" in the user agent), so the first paint is already Schedule. A narrow window on a computer keeps the week. On a phone, 3 days takes 4 days' place in the menu, and a date link with no view opens Schedule on that date.
- *Create offers Event and Deadline* and opens the editor: at the next half hour when today is on screen, else at 9 AM on the day shown. On a phone it floats at the bottom right.
- *More events than the page reads (2,000) says so* above the calendar. Nothing goes missing quietly.

### Task 1: Views, pure

**Files:**
- Create: `packages/core/src/calendar/views.ts` and its test.
- Modify: `packages/core/src/calendar/query.ts`, `layout.ts` and their tests.

**Interfaces:**
- `type CalendarView = "day" | "3days" | "4days" | "week" | "month" | "year" | "schedule"`, with `VIEW: Record<CalendarView, { label: string; key: string; step: string }>` (`step` names what Previous and Next move by: "week", "4 days").
- `viewsFor(phone: boolean): CalendarView[]`: the menu, in order.
- `viewDays(view, date, weekStart): string[]`: the dates on screen. Month's are whole weeks; Year's are Jan 1 to Dec 31; Schedule's are 28.
- `shiftView(view, date, by: 1 | -1, today): string`.
- `viewLabel(view, days, date): string`: "December 14, 2026", "December 13 – 19, 2026", "December 2026", "2026".
- `parseCalendarQuery(params, today, home: CalendarView = "week")`, and `calendarHref({ view, date }, { today, home }): string`, which it reads back.
- `AllDayItem` gains `order?: string`: within a day, all-day items come first, then timed ones by when they start.

**Tests:** each view's days, including a month of four weeks (February 2026, starting Sunday) and one of six (August 2026); a shift across a year's end, into today's month, and from Mar 31 to April; every label; the address both ways, from each home; an unknown view; the order of a day's items.

### Task 2: Reading any view

**Files:**
- Modify: `apps/web/src/server/calendar/week.ts`, `calendar/page.tsx`, `calendar/calendar.test.ts` (whose timeout also goes to 20 seconds).
- Create: `apps/web/src/server/phone.ts` and its test.

**Interfaces:**
- `calendarWeek(date, view = "week")`: the same shape for any view. Year reads deadlines only: no busy time, no tasks.
- `CalendarWeek` gains `cut: boolean`, true when there were more events than it reads.
- `isPhone(headers: Pick<Headers, "get">): boolean`.

**Tests:** a month holds its first and last days' events and not the next day's; a weekly series shows on each of a month's weeks; a walled matter is Busy in a month and absent from Year; Year holds a deadline and no meeting; 2,001 events are cut, and say so; `isPhone` for an iPhone, an Android phone, an iPad, a Mac and no headers.

### Task 3: The view menu, the keys, and Day, 3 days and 4 days

**Files:**
- Create: `apps/web/src/components/calendar/view-menu.tsx`.
- Modify: `calendar-page.tsx`, `week-grid.tsx`, `mini-month.tsx`, `event-card.tsx`, `quick-create.tsx`, `event-editor.tsx`, `shell/shortcuts.ts`, with their tests.

**Behavior:**
- The menu at the header's right names the view and lists the rest, each with its key. D, W, M, Y, A and X switch, unless someone is typing.
- The heading and the days change at once; events fill in when they arrive. The date stays.
- The mini month shades the days on screen: one, three, four, a week, or the month.
- Each view's root carries `data-calendar-view`, and its scroller `data-view-body`, which takes the keyboard when the event it was on is gone. Deleting one occurrence moves to the next block on the calendar, another occurrence of the same series included (a Slice 4b minor).

**Tests:** the menu and each key; Previous and Next in Day and 4 days; the columns; a day's number opens Day; the mini month's shading; the editor returns to the view it came from; the delete's focus.

### Task 4: Month

**Files:**
- Create: `month-grid.tsx`, `chips.tsx` (the week's all-day chips, moved, with a timed one beside them), `entries.ts`, and their tests.

**Tests:** weeks and other months' days; a bar over three days and a timed event with its time; done, declined and unanswered as on the week; "2 more" lists the day in order, and an event there opens its card; a click on a day starts quick create; a drop on another day keeps the hour, asks for a series, and Esc drops nothing; a task ticks.

### Task 5: Schedule and Year

**Files:**
- Create: `schedule-view.tsx`, `year-view.tsx` and their tests.

**Tests:** days in order, with empty ones left out and today always in; a three-day event on each of its days ("Day 2 of 3"); Busy with no title; a task ticks; nothing at all says so; the next 4 weeks; a year's twelve months, with a marked day named for its deadline and a done one unmarked; a day opens Day and a month opens Month.

### Task 6: Create, and the phone

**Files:**
- Create: `create-button.tsx`.
- Modify: `calendar-page.tsx`, `calendar/page.tsx`, with their tests.

**Tests:** Create's Event and Deadline, with today on screen and not, and with Meet with's people; a phone's menu and home; the address of Week on a phone.

Slice 5a is done when the done gate passes and the demo shows each of these, by mouse and by keyboard:
- each view from the menu and by its key, with the same events in each;
- an event made in Day, moved in 4 days and moved in Month, then undone;
- a crowded day's "more" in Month, and the card of an event in it;
- a deadline marked in Year, and gone from it once done;
- a walled matter Busy in Month and Schedule for Priya, and not marked in Year;
- an iPhone-sized browser opening on Schedule, then 3 days, then Create.

The pull request is then open.

**Review (Slice 5a, 2026-12-14).** A fresh reviewer read the whole branch and found no leak: a walled matter is Busy in every view and absent from Year, and nothing about it reaches the browser. Fixed, each with a test that failed first:
- past 2,000 events the last ones were left out, deadlines among them, and a year's done deadlines used up the limit. Open deadlines are now read first, a year reads no done ones, and Year has its own notice;
- on a crowded day in Month a colleague's Busy could push an open deadline behind "N more". Open deadlines are now placed first, and the line shows a flag when one is behind it;
- going Back with a card open left it open in the next view, where Delete still deleted the event. A change of view or days closes the card and quick create;
- a screen reader heard "all day" without the day.

Found in the demo and fixed:
- **the light theme shipped without the calendars' colours**, on the live site too: an all-day deadline was white on white. Tailwind drops a colour it can't find named in the source. Fixed on its own (#99), with a test that compiles the stylesheet;
- on a phone, Create covered the last week's events in Month, and the header took three lines.

Deferred minors (Slice 5b, unless noted):
- Deleting from the "N more" list moves the keyboard to the month's first event, and cancelling a series' question there loses it. Opening a day, a month or the next 4 weeks by keyboard loses it too; it should land on the new view.
- A drag dropped off Month's grid moves the event to the last day it crossed; a very fast one may land a day short. Week does the same.
- A grid opened later than the page shows the time as of the page, for up to a minute.
- More than 500 tasks, or 2,000 of a colleague's busy times, are still cut without a word.
- An event made from Year returns to Year, which shows only deadlines.
- A date at the end of the year 9999 in the address breaks the page.
- Year has a tab stop for every day. (Slice 6.)
- While a save is on its way, a new view's events wait for it: React finishes unfinished actions together.

---

## Slice 5b: search and print

**What it adds:** search over every event you may read (`/` or the search button), any view on paper or as a PDF, and the small fixes 5a's review left. Preferences need a migration and are Slice 5c's; import, export and the records move to 5d.

**Calls made where the blueprint is silent:**
- *Search has its own page,* `/calendar/search`. What's typed is kept in the tab, not in the address: a client's name stays out of addresses and access logs, as in ⌘K. Back from an event returns to the same results.
- *It looks through every event the person may read,* on a hidden calendar too. Each word must match somewhere: the title, the description, the place, the court, the judge, the deponent, the rule, the matter, the client, the organizer or a guest. An event the person can't read is never a result, not even as Busy.
- *Results are "Coming up", soonest first, then "Past", latest first.* A lawyer looks for the next hearing, or the last one. 50 of each, and it says when there are more.
- *A repeating event is one line:* its next time, else its last, with how it repeats. An occurrence changed on its own is its own line.
- *Filters:* whose calendar (yours, a colleague's, or a matter you added), the kind, and From and To. Any filter alone is a search: every hearing next month needs no words.
- *A result opens the calendar on its day with its card open,* even when its calendar is hidden. So does a deadline's reminder when Deadlines is hidden.
- *Print has its own page,* `/calendar/print`, with the view and date in its address, opened from the view menu in a new tab. Up to seven days print as columns on a landscape page, each day in order, so nothing is clipped at the bottom of an hour grid. Longer views print as a list.
- *Paper doesn't rely on colour:* a deadline says Deadline, a done one says Done, and Busy names whose it is. What's on paper is what the person's calendar shows. It names who printed it, when, and the time zone.

### Task 1: Search, read

**Files:**
- Create: `packages/core/src/calendar/search.ts` and its test; `apps/web/src/server/calendar/search.ts`; `apps/web/src/app/api/calendar/search/route.ts`; `apps/web/src/app/(paper)/(app)/calendar/calendar-search.test.ts`.

**Interfaces:**
- `interface EventSearch { q: string; calendar: CalendarId | null; kind: EventKindName | null; from: string | null; to: string | null }`; `parseEventSearch(body: unknown): EventSearch` (anything it can't read is left out; From after To swaps them); `isSearching(s): boolean`; `searchWords(q): string[]` (at most 8).
- `nearestOccurrence(series, { from, to, now, timeZone }, skip): Occurrence | null`: the first not over by now, else the last before it, inside the dates.
- `searchEvents(search): Promise<{ upcoming: FoundEvent[]; past: FoundEvent[]; more: { upcoming: boolean; past: boolean }; timeZone: string; today: string }>`. `FoundEvent` has the id, kind, title, when, matter, client, organizer, location, `seriesId`, `occurrence`, `repeat`, `done`, `private`.
- `POST /api/calendar/search`: 401 for a visitor, 400 for a body that isn't an object.

**Tests:** words in any order across the title, matter, guest and description; `%` and `_` read as themselves; a walled matter's event, a private one and a deleted one never found, by title or by matter; each filter alone and together; a date range's first and last day; a series once, at its next time, its last when it's over, and not when every time in the range was deleted; a changed occurrence on its own line; more than 50 says so.

### Task 2: The search page

**Files:**
- Create: `calendar/search/page.tsx`, `components/calendar/event-search.tsx` and its test.
- Modify: `calendar-page.tsx`, `week.ts`, `shell/shortcuts.ts`, with their tests.

**Interfaces:**
- `calendarWeek(date, view, named?: { id: string; at: string | null })`: reads the named event too, when the person may, on a hidden calendar or not.

**Tests:** `/` and the button open it with the field focused; results follow typing after a pause, and a slow earlier answer never replaces a later one; the arrows move through the results and Enter opens one; Esc clears, then goes back; filters; nothing found names what was looked for and offers to clear the filters; a failed search offers to try again; the words come back after Back; another person signed in to the same tab doesn't see them; a named event on a hidden calendar is on the week with its card open, and gone after Next.

### Task 3: Print

**Files:**
- Create: `app/(paper)/(print)/calendar/print/page.tsx`, `components/calendar/printed-calendar.tsx` and its test.
- Modify: `packages/core/src/calendar/query.ts` (`printHref`), `view-menu.tsx`.

**Tests:** a week's seven columns in order with all-day first; a list for a month and for Schedule; an event over several days on each of them; Busy with no title; a done deadline says so; tasks with a box; an empty week says so; the notice when some events are missing; the menu's link has the view and date on screen.

### Task 4: 5a's small fixes

**Done** (2026-12-20), on its own branch after Tasks 1 to 3 (#108). Each fix below has a test that failed first. What the review left is fixed too:
- From after To swaps the fields as well as the search, so what's shown is what's searched.
- A result's link always names its date, so a tab left open overnight opens the right day.
- Paper names both zones when its days cross a change of clocks ("EST and EDT").
- Signing out forgets what the tab kept (`forgetTab`): a search's words, the last view, Meet with.
- A series' next time is looked for as far as its longest gap (every 99 years), so it's never under Past while it still has one.
- Hiding a calendar, or Only, stops naming an event in the address, so a named event on that calendar goes with it.

Calls made where the plan was silent:
- *Deleting from "N more" keeps the keyboard on that line;* when the rest of the day now fits and the line goes, on the day's number. Cancel on a repeating event's question goes back to the line too.
- *A view opened by its key or from the menu takes the keyboard* (its `data-view-body`), so the arrows and Tab start there.
- *A drop is worked out where the button goes up,* not where the last move was seen. Off the grid a move moves nothing; a resize may still reach past the hours on screen.
- *Too many tasks or busy times says which:* `cut` is `"events"`, `"tasks"` or `"busy"`. `busy_blocks` stops at 2,000 rows, so a full answer counts as cut.
- *A date late in 9999 opens on November 30, 9999,* the last day whose every view (December's month grid, four weeks of Schedule) stays in a year a date can be written in. Next stops there too.

**Tests, each failing first:**
- deleting from "N more", and Cancel there, keep the keyboard in that day; opening another view by keyboard lands on the view;
- a drop outside the grid moves nothing, on Week and Month; a fast drop lands on the day under the pointer;
- the time-now line is right when a view opens later than the page;
- more than 500 tasks or 2,000 busy times says so;
- an event made from Year returns to Month on its day, and a deadline to Year;
- a date in the year 9999 opens the calendar.

Found in the demo of Tasks 1 to 3, and fixed with a test:
- letters typed right after `/` went to the calendar's own keys, so "m" opened Month; they now go into the search;
- Back from a result left the keyboard nowhere, because Next keeps the search page while it's hidden;
- on paper, "Hearing: Hearing: motion to compel", "Not answered" beside a colleague's name, and a day split over two pages with no date on the second.

Found in the review, and fixed with a test:
- paper left out deadlines without a word when the Deadlines calendar was hidden; it now says so;
- a result for an event over several days showed only its first day;
- "Mine" left out deadlines that reach a person through a matter's team, though their calendar shows them;
- "No events match" showed for new words before their answer came;
- the same result opened twice showed no card the second time;
- "Reyes, Sam" didn't find Sam Reyes.

Found in the review, and left for Task 4:
- From after To searches the range the other way round while the fields still show what was typed.
- A tab left open overnight links an event on its old today without a date, so on a phone its card may not open.
- Paper names the first day's time zone, so a March page says EST throughout. The times are right.
- What was searched for stays in the tab's storage after signing out, under the person's id, until the tab closes. No results are kept.
- A repeating event's next time is looked for 3,000 days ahead, so one every ten years is listed under Past.
- Hiding a calendar while the address still names an event on it leaves that one event on screen until you move on.

Slice 5b is done when the done gate passes and the demo shows each of these:
- `/`, two words that match a title and a guest, the arrows, Enter, the card, Back to the same results;
- every hearing in a range with no words, then a colleague's calendar;
- Priya searching the walled matter's name and finding nothing;
- an event on a hidden calendar opened from a result;
- a week, a month and Schedule as PDFs, read back;
- each small fix by hand (with Task 4).

---

## Slice 5c: preferences, and 4b's questions

**What it adds:** each person's week start, 12 or 24 hour clock, their own time zone and a second one down the gutter, as Google Calendar's settings; and four of 4b's leftovers.

### Calls made where the blueprint is silent (Slice 5c)

- *Settings is a dialog,* opened from the gear in Calendar's header. Google gives them a page; four fields don't need one. Save keeps them, Cancel and Esc drop them, and every view redraws at once.
- *Week start is Sunday or Monday.* Google also offers Saturday; a US firm doesn't need it. It applies to Week, Month, Year, the mini month, search's ranges and paper.
- *Your time zone is the firm's until you pick one.* Picking one draws every view, the card, search, the trash and paper in it, and new events are set in it. An event keeps the zone it was set in (the card names it when it differs, as now). Deadlines are dates and don't move.
- *The second zone is a second column in the week grid's gutter,* each headed with its short name ("EST", "PST"), on Day, 3 days, 4 days and Week. It is hidden under 640px, where the gutter has no room. A second zone that is the first is dropped.
- *The 24 hour clock reads everywhere Calendar writes a time:* the gutter, chips, the card, Schedule, search, Find a time, the trash and paper. The editor's time fields are the browser's own and follow its language, as every other form in Spector does.
- *A member's preferences are theirs alone* (`calendar_preferences`, one row each, read and written only by them while in the firm). They go when the member leaves.

### Task 1: Preferences in the database

**Done in the first commit.** Migration `20261224004020_calendar_preferences.sql`: `calendar_preferences (workspace_id, user_id, week_start 0|1, clock '12'|'24', time_zone, second_time_zone, updated_at)`, the zones checked as `workspaces.timezone` is, RLS for the member's own row while a member, gone with the membership. Tests in `packages/db/test/calendar-preferences.test.ts`: saves and changes their own, sees no one else's; refuses another firm, someone else's row, values out of range; goes when the member leaves.

### Task 2: Preferences, pure

**Done in the first commit.** `@spector/core/calendar/preferences.ts`: `calendarPrefs(row, firmZone)` (defaults, own zone, a second zone equal to the first dropped) and `secondZoneHour(day, minutes, from, to, clock)`; `clockLabel`, `timeRange`, `eventWhen` take a clock. Tests: the defaults; the member's own zone; a 24 hour clock for hours and spans; the 12 hour clock unchanged; the second zone's gutter on a day the clocks change.

### Task 3: Reading and saving them

**Done.**
- `calendarPreferences()` (once a request) and `saveCalendarPrefs(form)` (an action: validates the week start, clock and both zones against the list the browser knows, upserts the row, revalidates `/calendar`).
- Every Calendar read uses the member's zone and week start: the page, `calendarWeek`, search, the trash, the event pages, Find a time and `newEventWith`'s default zone. `CalendarWeek` carries the prefs, so the view draws with what it was read with.
- Tests: a member with Los Angeles reads a 9 AM New York meeting at 6 AM in the week, search and the trash; Monday starts the week read; a saved second zone equal to the first is dropped; an unknown zone is refused.

### Task 4: The settings dialog, and the views

**Done.** The second zone reads the view's first day's hours: one gutter serves every day shown, so in a week whose clocks change on one side only, the days after the change are an hour off in the second column (Google's gutter does the same).
- The gear opens "Settings": Week starts on (Sunday, Monday), Time format (1:00 PM, 13:00), Your time zone (the firm's, or one picked), Second time zone (none, or one picked). Save, Cancel. A toast says "Settings saved".
- The clock goes through every time Calendar writes; the week start through every view; the second zone down the gutter.
- Tests: the dialog saves and the week redraws on Monday with a 24 hour gutter; Cancel keeps what was there; the second zone's gutter reads Los Angeles beside New York; chips, card, Schedule and search on a 24 hour clock; axe on the dialog.

### Task 5: 4b's questions

**Done.** Calls made where the plan was silent:
- *A single change is* a live exception or a guest's answer to one occurrence. An occurrence deleted on its own stays deleted through any change, so it isn't one. Each occurrence the person may change carries `singleChanges: { before, after }` (from `singleChangeKeys`); one they can't change carries nothing, and the dialog warns as before.
- *Undo tells the organizer once:* by the answer to the series it puts back, or, when that goes back to unanswered (which tells no one), by the first single answer. The rest go back with `spector.quiet_answers` set for that transaction (migration `20261224004021_calendar_quiet_restores.sql`); PostgREST can't set it.
- *"This event just changed"* comes from the unique key on a series' occurrence: the second save's exception finds the first's standing, and the whole save rolls back.

- **"This and following" says that guests are asked again.** The choice dialog adds "Guests will be asked again." when the series has guests.
- **Undo of an answer to all events notifies the organizer once,** not once for each single answer it puts back.
- **Two changes to one occurrence at once say "This event just changed".** The second save sees the occurrence changed under it and says so, with Reload, instead of the generic error.
- **The dialog warns about lost changes only when there are some.** "Changes to single events after this one will be lost" shows only when the series has a changed occurrence after the one chosen.
- Tests, each failing first: one for each.

Slice 5c is done when the done gate passes and the demo shows: the settings saved and the week on Monday, 24 hour, in Los Angeles with New York down the gutter; the same in Month, Schedule, search and paper; Cancel; and each of 4b's four by hand.

---

## Slice 5d: import and export, and 4b's last two

**What it adds:** a calendar file (.ics) imported onto your calendar or a matter's, any of your calendars exported as one, and two leftovers from 4b. The records part (events on client and matter records) is its own PR: the repo owner asked M2 to build it, M1's record pages included, while no M1 owner was running (issue #131).

### Calls made where the blueprint is silent (Slice 5d)

- *Import is Google's Import:* from your own calendar's menu ("Import events"), a dialog takes one file (chosen or dropped), shows what's in it ("12 events, 3 of them repeating") and what won't come, and puts it on My calendar or on a matter in your list. The browser reads the file for the preview; the server reads it again to import.
- *An imported event is a meeting you organize, with no guests:* nobody is invited or told. Its title, times and zone, place, notes and CLASS:PRIVATE come; attendees, alarms and attachments don't. A time without a zone is on your clock.
- *Each event goes through the event form's own checks.* One that fails them is named in a note and left out ("Old series: ends before it starts, so not imported."); the rest still come.
- *A series keeps its deleted dates and its moved ones:* EXDATE becomes an occurrence deleted on its own, RECURRENCE-ID a changed one. A changed occurrence whose series isn't in the file comes as an event of its own. A rule Spector can't repeat keeps its first time, with a note.
- *The same file twice doesn't double anything.* An imported event keeps its UID (`events.ics_uid`, unique per organizer outside the trash), and one already there is counted, not imported again. Two members who import the same invitation each get their own.
- *Files are at most 800 KB,* under the 1 MB a server action takes, and 2,000 events.
- *Export is in the menu of your own calendar, Deadlines and each matter's* (a colleague's shows only busy times, so it has none). It saves `<calendar name>.ics` with what that calendar shows, at any date: its newest 2,000 events and series, each series with its deleted dates and changed occurrences. Times are written on their own zone's clock (TZID), so a weekly 9 AM stays 9 AM across a change of clocks. A Spector event's UID is `<id>@spector`; an imported one keeps the file's.
- *Export isn't audited yet.* The audit log's export line is for CRM records; a calendar's goes in when the audit log takes other kinds (open item).

### Task 1: The file, pure

**Done.** `@spector/core/calendar/ics.ts`: `parseIcs(text, fallbackZone)` and `toIcs(events, { name, now })`, and `icsExportable(calendar)`. Reading unfolds lines, takes quoted parameters, VALUE=DATE, UTC, TZID (IANA and Windows names), floating times, DURATION and X-WR-TIMEZONE, an end missing (15 minutes), RRULE (UNTIL as a date, WKST dropped), EXDATE lists and RECURRENCE-ID; skips cancelled events and alarms. Writing folds at 75 octets and escapes text. Tests: 8, among them a round trip and the folding.

### Task 2: The database

**Done.** Migration `20261224004022_calendar_ics.sql`: `events.ics_uid` (1 to 255 characters) and its unique index per organizer, outside the trash and leaving out exceptions; `busy_blocks` and `member_busy` return `attends` (the series) and `attending` (the occurrences where that differs) in place of each answer. Tests in `packages/db/test/calendar-ics.test.ts`: the UID once per organizer, a trashed one or an exception not counting, lengths refused; a private series with a maybe, a yes and a no gives only who attends, in both functions.

### Task 3: Import and export on the server

**Done.** `importEvents({ text, matterId })` (an action, through `importCalendarFile` in `server/calendar/ics.ts`) and `GET /api/calendar/export?calendar=` (through `exportCalendar`), each read with the person's own access. Tests in `calendar-ics.test.ts`: a file's one-off, series with a deleted and a moved date, private day and refused series; the same file again finds all three and tells nobody; onto a matter you can open, never one you can't; a file that isn't one; your calendar exported and read back the same; a matter's for someone who can open it, nothing of a walled one, a colleague's or a made-up one.

### Task 4: The dialog and the menus

**Done.** `ImportDialog` and `downloadCalendar` in `components/calendar/import-dialog.tsx`; Import events and Export in the calendar list's menus. A toast says "Imported 12 events. 3 were already there." An export that fails says so in a toast instead of saving an error as a file. Tests: which menus offer which; the preview, its notes, and Import onto your calendar; a file that isn't one, and a refusal kept in the dialog; Export saving the named file, and its failure.

### Task 5: 4b's last two

**Done.**
- **A series opens without `?at=` when its first occurrence is in the trash:** on its first occurrence that isn't (`firstLiveKey` in `server/calendar/event.ts`), or on the change standing for it.
- **`busy_blocks` and `member_busy` return only whether someone attends** (Task 2). A colleague shown a private series as Busy learns nothing of how anyone answered it.

Slice 5d is done when the done gate passes and the demo shows: a file previewed and imported, the same file again counted as already there, an import onto a matter, and an export of your calendar and a matter's opened in another calendar.

---

### The records part (built)

- *A record's events are Calendar's search, kept to the record:* `recordEvents(object, id)` in `server/calendar/search.ts` reads what search reads, through row-level security, so a walled matter's event, a team-only matter's for someone off its team, and a colleague's private one never show. A matter's are its own; a client's are its own and each of its matters'. A repeating event is one row at its next time, with how it repeats, as in search.
- *Upcoming lists the next five events under the open tasks* ("On the calendar"), and "All events" opens the Events tab when there are more.
- *The Events tab lists every one, coming up (soonest first) then past (latest first), 50 of each,* in Calendar's own rows (`components/calendar/event-rows.tsx`, shared with search), with the time under the day for the record's narrow column. A row leaves out the record's own name and keeps a matter's name on a client's record. Each opens its card on the calendar, on its day.
- *A matter's tab offers Add event* (`/calendar/event/new?matter=`, which fills in the matter); a client's doesn't, since an event is on a matter or on the client's calendar entry. A deleted matter's record offers nothing.
- *Events that can't be read don't stop the record:* `eventsForRecord` logs and gives null, and the record says "Couldn't load this record's events."
- *M1's files changed only where #131 said:* one read on each record page, an optional `events` prop, the tab, and the list under `UpcomingTasks`.

## Slice 6: acceptance

**What it adds:** colleagues' changes without a reload, Duplicate and a description in quick create from the review against Google Calendar, the spring-forward fix 2's review left, and the done-when list as tests.

### Calls made where the blueprint is silent (Slice 6)

- *Live updates poll, as Notifications does.* An open calendar asks `/api/calendar/version` every 20 seconds, and at once when its tab comes back, and reads the view again when the stamp changes. A tab out of sight doesn't ask. Push (a socket or Supabase Realtime) is a go-live item: polling needs nothing new to run locally or on Vercel.
- *The stamp covers the whole firm's events, guests and answers* (`calendar_version`, security definer), and the person's own tasks. A colleague's private event moving changes the Busy others see, so it counts. The stamp is a hash and says nothing of what changed.
- *A refresh waits for the person:* not over a drag (`data-calendar-hold` on the grid), a draft in quick create, or a change being saved. The change is read once they're done, or at the next ask.
- *Duplicate is on the card of any event the person can read, but not a deadline,* which is counted from a trigger. It opens the editor on a copy that's theirs (`/calendar/event/new?copy=`): every field and the rule, the guests asked afresh, the original organizer among them when it wasn't theirs. Nothing is saved until Save.
- *Quick create takes a description,* as Google's does; More options carries it to the editor.
- *The review is against Google Calendar's interface as it is documented,* not a live account: Spector's week view, card and quick create were read item by item against Google's. What's "Small" is what a lawyer would miss in a day's use and costs a few hours; the rest is listed as Later with its reason.

### Task 1: Live updates

**Done.** Migration `20261224004023_calendar_version.sql` (`calendar_version(ws)`; null outside the firm). `GET /api/calendar/version` (`server/calendar/version.ts`) and `useLiveCalendar(busy)` in `components/calendar/live.ts`, used by the grid's frame. Tests: db `calendar-version.test.ts` (a colleague's private event, its move, a guest, an answer and a note each change it; nothing new, nothing changed; another firm gets null); `live.test.tsx` (reads again on a change and only then; waits while busy and reads after; waits out a drag; a hidden tab doesn't ask).

### Task 2: The shortcut sheet

**Already done** (Slices 2 and 5a): the sheet's Calendar and Calendar search groups list every key the calendar answers (`T`, `J`/`→`, `K`/`←`, `D`, `W`, `M`, `Y`, `A`, `X`, `/`, `C`, `E`, `Delete`, `Esc`), checked against the key handler for this slice.

### Task 3: The review against Google Calendar

**Done.** Small items built: **Duplicate** on the card, and a **description** in quick create.

| Where | Google Calendar | Spector | Size |
|---|---|---|---|
| Week view | Today, previous and next, the range, views, search, settings | The same, plus Print | Same |
| Week view | Create, mini month, "Meet with", calendars with colours | The same, plus matters' calendars | Same |
| Week view | All-day row, hours, now line, working hours, second zone, drag to create, move and resize | The same | Same |
| Week view | Declined events struck through; invitations outlined | The same | Same |
| Week view | Show weekends, Show declined events (view menu) | Not built | Later: a preference each |
| Week view | Week numbers | Not built | Later: a preference |
| Week view | Dragging an all-day event | The editor moves it (Slice 2's call) | Later |
| Event card | Title, time, repeat, place, Join, guests with their answers and counts, description, Going? with a note | The same, plus the matter, client and a hearing's or deposition's details | Same |
| Event card | Edit, Delete, Close | The same | Same |
| Event card | Duplicate (Options) | **Built** | Small |
| Event card | Email guests, Print one event, Propose a new time, event notifications | Not built | Later: email and notifications are go-live; a view prints |
| Quick create | Title, when, guests, place, More options, Save | The same, plus the matter | Same |
| Quick create | Description | **Built** | Small |
| Quick create | Changing the time in the popover | More options | Later |
| Quick create | Meet link, Task and Appointment schedule tabs, notification | Not built | Later: Meet is go-live; tasks are Clients'; booking pages are Phase 3's |

### Task 4: The done-when list as tests

**Done.** `e2e/local-calendar-done.spec.ts`:
- create from a slot, move, resize, edit, delete and Undo by mouse;
- the same by keyboard: `c`, the card's `e`, the editor's fields, `Delete` and `z`;
- a walled colleague's event is Busy to Priya, with nothing of what it is;
- axe on Day, 4 days, Month, Year, Schedule, search, Trash, a new event and paper (the week is checked in `local-calendar.spec.ts`).

What the tests turned up, fixed here:
- Month's chips were 20px tall, 2px apart (axe: target-size). They're 22px now, the all-day row's height, so each target has room around it.
- The 1st of a month showed "Dec 1" but was named "Tuesday, December 1" (axe: label-content-name-mismatch). It's named "Tuesday, Dec 1".
- The import and working hours dialogs were both keyed by counters that start at 0, so React saw duplicate keys (fixed in 5d too).

A new firm's empty week is a server test (`calendar.test.ts`: no events, no busy times, its own three calendars), since local mode has one seeded firm. Reminders at 7, 3 and 1 days are Slice 3's db and server tests.

### Task 5: 2's minor

**Done.** A click in the hour the clocks skip (2 AM on the spring-forward day) made an event with no length. `timedAt` now keeps its length from the hour after. Test in `edit.test.ts`.

Slice 6 is done when the done gate passes and the demo shows: a change in one window appearing in another within 20 seconds, Duplicate, a description from quick create, and the e2e specs passing.

## Slice 7: Confirmed deadlines (7a and 7b built)

**Source:** master reference pages 29 (W08, "Review an amended scheduling order") and 77 (R18, "Require independent deadline confirmation"), and PLAN.md §0: "A calculated deadline is never shown as confirmed until an attorney verifies it." Today a deadline counted from a trigger shows its date as fact. This slice keeps the counting and adds a second person's check.

**Not in this slice:** AI extraction of dates from an order (the gateway's), Google Calendar sync and Zoom (go-live), court holidays and court days (the rules engine, Phase 6), and linking the order's passage (Track D's records store; until then the order is named in words).

**What it adds:**
- **7a. Pending verification and confirmation.** Critical calculated dates, a confirmation bound to the exact inputs, and what happens when they change.
- **7b. An amended scheduling order.** Old date against new, by hand, approved as one group, with history kept.

### Calls made where the blueprint is silent (Slice 7)

- *A deadline is critical when it is counted from a trigger,* and when someone ticks Critical in the editor (a typed date can be critical too). A counted one can't be unticked. Only critical deadlines need confirming.
- *A critical deadline starts as "Pending verification"* (amber, the Defense standard's Needs review colour), on the card, the chip, Schedule, search results and paper. The card shows what it rests on: the trigger and where it came from, the jurisdiction, the rule, the count, the counting assumptions ("Calendar days. A last day on a weekend moves to the next weekday. Court holidays aren't counted in: check them."), and who is responsible.
- *The inputs* are the trigger's name, date and source, the jurisdiction, the rule, the count and the due date. Their canonical form and its hash (`inputs_hash`) are what a confirmation is bound to.
- *Who confirms:* a member whose role is owner, admin or attorney, who can read the deadline, and who isn't its preparer. The preparer is whoever last changed an input (or created it). The database refuses anyone else, so a staff member's direct call fails as well as the button.
- *Confirming means entering the date independently, with its basis,* not ticking a box. A matching date confirms it. A different date records a disagreement: the deadline stays pending, says "Dates disagree", and notifies the responsible and backup attorneys and the matter's lead.
- *A confirmation names the inputs it saw.* `confirm_deadline` takes the hash the screen showed and refuses one that no longer matches. A stale card, or an acknowledged reminder, can't confirm a changed date.
- *Changed inputs undo the confirmation.* The deadline goes back to pending and shows both dates: "Confirmed Dec 11 by R. Lee. Now Dec 14 (trigger moved): not yet confirmed." The old review row stays.
- *Reminders stay on while a date is pending,* at the same stages, and say "not yet confirmed". A deadline with no one who may confirm it stays visibly pending and says why.
- *An amended scheduling order is entered by hand* from the matter's deadlines: the order's name and date, the order it amends, and for each event or deadline on the matter its old date and a new one (or "unchanged"), plus any new rows. A superseding order and an additional one are told apart.
- *An organizer approves the edits as one group:* someone who may change every event in it (its organizer, or a deadline's responsible or backup attorney). It applies in one transaction or not at all. If any listed event changed after the group was prepared, the group stays pending and says which. A rejected group changes nothing, and the old reminders keep running until a group is applied.
- *History is kept.* Each applied group, its rows and their old dates stay readable on the matter. A moved critical deadline goes back to pending, because its inputs changed.

### 7a: Pending verification and confirmation (built)

**Calls made while building it:**
- *The database alone computes the inputs' hash.* `private.deadline_inputs(e)` gives what a deadline rests on, as jsonb; the hash is the md5 of its text. The screen gets the hash with the review and sends it back. Because nothing else computes it, there's no second canonical form to keep in step, so the core has no `inputsHash`.
- *`public.deadline_review(e)`* gives the whole review in one call, for the week, the card, search and notifications: the state, the hash, the inputs now, the newest matching review on any inputs, the newest review when it differed, and how many members may confirm it. It's the plan's `deadline_status` plus what the card needs to show both dates.
- *The newest review of the current inputs decides the state.* A later matching date confirms a deadline that was disputed, and a later different date disputes one that was confirmed.
- *The preparer is stamped by a trigger, never taken from the request.* It's whoever creates the deadline, changes an input, or ticks it critical. The seed's deadlines and those written before this migration count their organizer as the preparer. The trigger runs only for rows that are or were deadlines, or that carry a deadline's fields, so a firm's meetings don't pay for it.
- *A disagreement is a notice of its own kind* (`deadline_review`), from the attorney who entered the date, to the responsible and backup attorneys and the matter's lead. Confirmations and disagreements are both audited (`event.deadline_confirmed`, `event.deadline_disputed`).
- *The Confirm date form never shows the date it checks against.* The attorney counts it from the trigger and the rule. The card above it shows the date, as it always has, so the check is honest only if the attorney uses the form as asked. That's the most a screen can do.

**Tasks:**
1. **Database.** Done: `20261224004024_calendar_deadline_reviews.sql`, tested in `packages/db/test/calendar-deadline-reviews.test.ts` (6 tests):
   - who may confirm: not staff, not the preparer, not someone who can't read the deadline;
   - a stale hash and a deadline that isn't critical are refused;
   - matching dates confirm, a different date disputes and notifies;
   - changed inputs go back to pending and keep what was confirmed;
   - reviews can't be written or changed directly.
2. **Pure.** Done: `@spector/core/calendar/confirmation.ts` has `countingAssumptions`, `changedInputs`, `reviewSentence` and `REVIEW_LABEL` (5 tests).
3. **Server.** Done:
   - the `confirmDeadline` action;
   - `DeadlineInfo` gains `critical`, `jurisdiction`, `triggerSource` and `review`, with `mayConfirm` worked out for the person looking;
   - search results carry the state.
4. **UI.** Done:
   - the card's verification panel and Confirm date form (`deadline-review.tsx`), and the card's source and jurisdiction rows;
   - a mark on chips and week blocks, the words in Schedule, search and paper;
   - the editor's Critical, Jurisdiction and Trigger source fields.
5. **Notifications.** Done: the disagreement notice, and a reminder for a pending date ends ", not yet confirmed".

**Tests:**
- web: card, views, editor, notifications and a server test of `confirmDeadline` against the database;
- e2e: `e2e/local-calendar-confirm.spec.ts`, where Dana disputes the seeded counted deadline and then confirms it.

### 7b: An amended scheduling order (built)

**Calls made while building it:**
- *An order lives on its matter.* "Amended orders" is on a matter calendar's menu and opens `/calendar/orders?matter=<id>`: the orders waiting for approval, then the history. "Prepare changes from an order" opens the form at `/calendar/orders/new`.
- *Anyone who can see the matter prepares an order,* a paralegal included. Only someone who may change every event in it approves it (its organizer, or a deadline's responsible or backup attorney). Whoever prepared it, or anyone who may approve it, can reject it with an optional reason. There is no preparer-can't-approve rule here as there is for confirming a date: the check is on each moved critical deadline, which goes back to pending.
- *The form lists the matter's one-off events and deadlines from 30 days back,* each with its day and a New date box. A row left blank, or set to its own day, isn't a change. Repeating events and series are refused ("…repeats: change it on the calendar."), so an order never splits a series. New deadlines are a title and a due day. They're created all-day on the firm's clock, organized by and the responsibility of whoever approves the order.
- *"Changed since it was prepared" is decided by the whole row.* Each row keeps the md5 of its event's row as it was when prepared (`seen`). Any later edit, deletion included, flags the row and stops approval (40001, naming the row as the order lists it). Comparing `updated_at` would miss a change made in the same transaction. The page disables Approve and says to prepare the order again.
- *A timed event moves by whole days in its own zone,* so its local time stays put across a daylight saving change. An all-day event moves its start and end dates together.
- *A moved counted deadline stops counting from its trigger.* Slice 3's trigger already clears the count when the day moves with the trigger unchanged. It stays critical, and because its inputs changed it goes back to Pending verification, with the approver as its preparer. So a second attorney has to check it.
- *One rule for who may change an event,* `private.may_change_event`, used by the database's checks and by the page's read. It is always true or false: an earlier form returned null for a deadline with no backup, and `not null` let a refused event through. The database test covers that case.
- *Applied and rejected orders stay readable,* with who decided, when and why, and each row's old and new day. Both are audited (`event.schedule_change_applied`, `event.schedule_change_rejected`). Nothing notifies anyone about a waiting order yet (see OPEN-ITEMS).

**Tasks:**
1. **Database.** Done: `20261224004025_calendar_schedule_changes.sql` (`schedule_changes`, `schedule_change_rows`, RLS through the matter, select only). Writes go through `prepare_schedule_change`, `apply_schedule_change` and `reject_schedule_change`. Tested in `packages/db/test/calendar-schedule-changes.test.ts` (5 tests).
2. **Server.** Done: `server/calendar/orders.ts` (`matterOrders`: the movable events, and the orders with `changed`, `mayChange`, `mayApply` and `mayReject` for the person looking). The actions are in `calendar/orders/actions.ts`.
3. **UI.** Done:
   - `components/calendar/amended-orders.tsx`: the list (old → new with the shift, New deadline, Changed since it was prepared, You can't change this, Approve N changes, Reject with a reason, history) and the form;
   - the pages `calendar/orders` and `calendar/orders/new`;
   - the matter menu's "Amended orders".

**Tests:**
- web: the component (8), the matter menu, and a server test of the actions against the database (`calendar/orders/orders.test.ts`);
- e2e: `e2e/local-calendar-orders.spec.ts`. Priya prepares an order on the dispute and can't approve it. Dana approves it, and the hearing and the new deadline are on their days.

**Acceptance (from the source):**
- Move one hearing and the preparation deadline that depends on it, and keep a second hearing unchanged. After the approvals, each dated task appears once and the old dates are in history.
- A missing service trigger, a holiday with no approved rule, and an organizer's edit at the same time each stay pending with a reason. A rejected update leaves the old reminders running.
- Change a trigger across a weekend next to a holiday that isn't counted in: the assumptions are shown and a new check is required. A staff member's direct call fails. An acknowledged reminder can't confirm a changed date.
- Release gate: an attorney independently confirms each critical date; the organizer approves the edits; a disagreement makes a review item for the lead and the backup; the task list shows each confirmed date once.

## Done when (from the blueprint)

- [x] A new firm opens Calendar on an empty week grid. (`calendar.test.ts`)
- [x] Creating, moving, resizing, editing and deleting an event all work by mouse and by keyboard. (`local-calendar-done.spec.ts`)
- [x] A deadline reminds both the responsible and the backup attorney at 7, 3 and 1 days. (Slice 3's db and server tests)
- [x] A walled colleague sees Busy. (`local-calendar-done.spec.ts`)
- [x] A side-by-side review against Google Calendar's week view, event card and quick create finds nothing missing from the Small list. (Slice 6, Task 3)
- [x] axe reports no violations. (`local-calendar-done.spec.ts`, `local-calendar.spec.ts`)
- [ ] (Waits for the gateway) A synthetic scheduling order, uploaded, has its dates listed, each with its sentence, and only the approved rows become deadlines.
