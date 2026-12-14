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
- Every AI feature runs through the gateway in `@spector/brain`, appears in the AI work log with its cost, and saves nothing until a person accepts it. Nothing leaves the firm without a lawyer's approval. Parts that need a live model call wait (see "Skipped for now").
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
| 4. People | Guests and RSVP, Meet with, private events and walled matters as Busy on the overlay, working hours and out of office, Find a time, and recurrence (this event, this and following, all) |
| 5. More views and the records | Day, 4 days, Month, Year and Schedule; search; preferences (week start, 12 or 24 hour clock, your own and a second time zone); print; ICS import and export; the Upcoming card and Events tab on client and matter records; the phone layout |
| 6. Acceptance | Live updates, the shortcut sheet's Calendar section, a side-by-side review against Google Calendar, axe, and the done-when list as Playwright tests |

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

### Skipped for now: needs a live AI model

Create in words, Deadlines from documents, finding a deadline's trigger, Prep brief, Find a time in words, What's my week, and Meeting follow-up. Each is listed in its slice's report and built when the gateway has credits. The fields they fill (an event's matter, a deadline's rule and trigger, guests) are built by hand in the slices above, so the AI later fills a form that already works.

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

## Slices 2 to 6 (outlined; each gets its tasks when it starts)

**2. Create and edit:**
- **Creating:** clicking a slot creates an event of the default length (60 minutes); dragging across slots sets the length, and Esc cancels the drag.
- **Quick create:** opens beside the slot, with tabs for Event and Deadline (Task opens Clients' task form). It has the title, date and time, client or matter, and location, plus Save and More options.
- **The full editor:** at `/calendar/event/[id]`, with every field for the kind.
- **Move and resize:** drag to move an event, drag its bottom edge to resize it, both snapping to 15 minutes.
- **Undo:** every move, resize and delete shows it.
- **Failures:** a failed save springs back with "Couldn't move" and Retry.
- **Delete:** a soft delete, restorable from Trash for 30 days.
- **Keys:** c, e, Delete and Esc.
- **Also:** the event card gets Edit and Delete, and a double-click opens the editor.

**3. Deadlines:**
- **Data:** a migration adds `responsible_id`, `backup_id`, `rule`, `trigger_event` and `trigger_date`, `done_at` and `done_by` to deadline events, plus a `deadline_reminders` schedule.
- **Reminders:** notifications to both attorneys at 7, 3 and 1 days and the morning itself, made by a scheduled job. Locally, a test calls the job.
- **Mark done** records who and when.
- **Delete** asks for a reason, which goes to the audit log.
- **Hiding Deadlines** shows a notice above the grid, with Show.
- **A changed trigger date** lists the deadlines that count from it, each with its old and new date. They move only after review.

**4. People:**
- **Guests:** `event_guests` holds firm members and, later, people records. Members answer Yes, No or Maybe with a note, and the card shows who answered.
- **Declined events** are shown faded and struck through.
- **Meet with** lays a colleague's calendar over yours.
- **Working hours and out of office** are per member. Inviting someone outside their hours warns first. Out of office can decline new invitations.
- **Find a time** shows guests side by side, with suggested slots.
- **Recurrence:** RRULE text, expanded in `@spector/core`, with exceptions. A change asks: this event, this and following, or all.

**5. More views and the records:**
- **Views:** Day (d), 4 days (x), Month (m), Year (y) and Schedule (a), from the view menu and keys.
- **Search:** titles, guests, matters and descriptions, filtered by calendar, kind and dates.
- **Preferences:** week start, 12 or 24 hour clock, your own time zone and a second one in the gutter.
- **Print:** the week or the schedule, to PDF.
- **ICS:** import an `.ics` file; export a calendar or a matter's dates.
- **Records:** client and matter records' Upcoming card shows events beside tasks, and a new Events tab lists them all.
- **Phone:** opens on Schedule, with a 3-day view and a Create button.

**6. Acceptance:**
- **Live updates:** colleagues' changes appear without a reload.
- **Shortcuts:** the shortcut sheet gets a Calendar section.
- **Review:** a side-by-side review against Google Calendar's week view, event card and quick create.
- **Tests:** axe, and the done-when list below as Playwright tests.

## Done when (from the blueprint)

- [ ] A new firm opens Calendar on an empty week grid.
- [ ] Creating, moving, resizing, editing and deleting an event all work by mouse and by keyboard.
- [ ] A deadline reminds both the responsible and the backup attorney at 7, 3 and 1 days.
- [ ] A walled colleague sees Busy.
- [ ] A side-by-side review against Google Calendar's week view, event card and quick create finds nothing missing from the Small list.
- [ ] axe reports no violations.
- [ ] (Waits for the gateway) A synthetic scheduling order, uploaded, has its dates listed, each with its sentence, and only the approved rows become deadlines.
