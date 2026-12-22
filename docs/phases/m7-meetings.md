# M7: Meetings (Granola) Implementation Plan, without recording

**Goal:** Meetings becomes a working product without AI or Zoom. Every meeting has one record:
- the client and matter it belongs to
- who was actually there
- each participant's consent
- the lawyer's notes, private or shared with the matter
- action items that become real tasks

Recording, transcripts and AI summaries come later and plug into the same record.

**Source:** PLAN.md Phase 7, and the Spector master reference (Dec 2026), edition 3: F10 and the Meetings data pages. Each slice carries what it needs.

**Today:** `/meetings` shows an empty "Nothing in Meetings yet" page.

## Global constraints

- No AI, no Zoom and no transcripts. Manual notes only.
- A scheduled meeting is never treated as attended or billable on its own.
- Consent is per participant, per purpose, and has a time. An invitation is never consent.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`.
- Calendar is being built in parallel. Touch its event card only in Slice 3, after rebasing on the latest Calendar work.
- One PR per slice, from `origin/main`. Run the full gates once per slice. The look follows Granola.

## Slices

| Slice | What you can do at the end |
|---|---|
| **1. Meetings and notes** | Open Meetings and see Upcoming, Needs review and Completed. Open a meeting, link its client and matter, write notes (private or shared) and reopen them |
| 2. People and consent | Record who actually attended, separately from who was invited, and each person's consent with its time |
| 3. Calendar and the matter | Open the same meeting from a Calendar event, the matter timeline or Meetings. Start a meeting with no calendar event |
| 4. Action items | Turn a line of notes into a task with an owner and a due date, and see it on that person's Calendar |
| 5. Acceptance | Walls, the phone layout, keyboard, axe, and the done-when list as Playwright tests |

## Slice 1: Meetings and notes

- `meeting_sessions`: firm, organizer, title, start, end, time zone, client and matter (linked only with access), state.
- `meeting_notes`: session, author, body, visibility (private or matter), revisions.
- Views: Upcoming, Needs review, Completed.

**Done when:** a note saved and reopened is one record, and a private note is invisible to everyone else.

## Slice 2: People and consent

- `meeting_participants`: invited, attended, and how attendance is known.
- `meeting_consents`, append-only: participant, purpose (transcription, AI use, sharing), decision, time, notice version, who recorded it, and withdrawal.
- The page shows consent status before the meeting. A late joiner has no consent until it's recorded. A Spector consent record never claims that Zoom stopped recording.

**Done when:** a withdrawn consent shows as withdrawn with its time, and an invited person who didn't attend isn't counted as attended.

**Built** (migration `20261224004870_meeting_people.sql`; browser test `e2e/local-meetings-people.spec.ts`): attendance starts unknown and records who marked it, how and when; consent is append-only, and a withdrawal needs consent that stands. Only the organizer changes the list; a member marks and consents for themself.

## Slice 3: Calendar and the matter

- One session per real calendar occurrence (recurring series keep the occurrence key). A session can also exist without an event.
- The Calendar event card links to its session. The matter timeline lists the matter's meetings.
- Changing the matter needs fresh authorization.

**Done when:** opening one occurrence from three screens gives one record; an external guest and a busy-only colleague can't open it; and moving the event keeps the link.

**Built** (migration `20261224005070_meeting_events.sql`; browser test `e2e/local-meetings-calendar.spec.ts`):
- *One meeting per occurrence:* `meeting_sessions.event_id` and `occurrence`, unique together. A repeating event's meeting is keyed on its series and the occurrence's original start, which an exception keeps, so moving one time, or the whole event, keeps the link. A meeting still to come follows the event's new time; a held one keeps its own.
- *`public.meeting_for_event(event, at)` finds or makes it,* race-safe (`on conflict do nothing`), for meetings, hearings, depositions and consultations. The event's organizer runs it. A time called off has none.
- *Reading a meeting made from an event also takes reading the event* (`private.can_open_meeting_event`, in the session policy, `can_read_meeting` and `runs_meeting`), so a colleague who sees only "busy", or anyone walled off its matter, can't open it or its notes. Guests outside the firm have no membership, so they never reach it. A link is made only to an event the person can open, and never changes; an event emptied from the trash leaves its meeting unlinked.
- *Three ways in:* "Meeting notes" on the Calendar event card; the matter's and client's timelines, which list a started meeting that wasn't canceled, under Meetings ("Open meeting notes"); and Meetings itself. From the meeting, "Open the event" opens its card on the calendar.
- *Moving a filed meeting to another client or matter needs a fresh yes:* the server answers `confirmMove` until the person confirms in a dialog, and the database checks the new matter as before.

## Slice 4: Action items

- Select note text and choose "Make a task". The person picks the owner and the due date. The task links back to the note. If a task with the same purpose already exists, offer to link it instead.
- A client's promise and a staff duty are kept apart.

**Done when:** a task made from a note appears on its owner's Calendar, and doing it twice doesn't create a duplicate.

**Built** (migration `20261224005270_meeting_tasks.sql`; browser test `e2e/local-meetings-tasks.spec.ts`): selected words become a task with an owner, a due day (9:00 on the firm's clocks, as the task sheet's "Tomorrow" is) and whose it is: "Ours to do" or "Client's promise". The task keeps the meeting, the note and the words, and sits on the meeting's client and matter, so it's on its owner's calendar like any task. The database folds case and spacing into a fingerprint, so the same words of one meeting are one task (until it's deleted); trying again gives back that task. A task with the same title already open on the matter is offered to link instead, once. Only someone who can open the meeting, and read the note, makes or links one, and the link never changes; the task follows the meeting if the meeting moves, and goes nowhere else. The meeting lists its tasks under Action items, with a checkbox to mark one done.

## Slice 5: Acceptance

Run the done-when lists as Playwright tests, as Dana, Sam and Priya, with axe clean, plus the phone layout.

**Built** (`e2e/local-meetings-acceptance.spec.ts`, beside each slice's own spec: `local-meetings-people`, `local-meetings-calendar`, `local-meetings-tasks`):
- Slice 1: Sam's private note saved and reopened is his one note, and neither Dana nor Priya sees it.
- Slice 3: Priya, who sees the Ridgeway review only as Busy, gets "Page not found" from its meeting link. When Priya moves the event she organized, she and Dana both open the same meeting.
- Phone layout: Sam and Priya get a 390-wide meeting page and task dialog with nothing running off the side.
- Axe is clean on every page these walk, for Dana, Sam and Priya.

The seven Meetings tests pass together (10/10 with sign-ins).

### Later

Zoom transcripts, recording consent capture, the AI summary, proposed tasks and follow-up drafts (edition 3, I07 and W19). These need integrations and live AI.
