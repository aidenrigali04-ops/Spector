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

**Built** (migration `20261224004570_meeting_people.sql`; browser test `e2e/local-meetings-people.spec.ts`): attendance starts unknown and records who marked it, how and when; consent is append-only, and a withdrawal needs consent that stands. Only the organizer changes the list; a member marks and consents for themself.

## Slice 3: Calendar and the matter

- One session per real calendar occurrence (recurring series keep the occurrence key). A session can also exist without an event.
- The Calendar event card links to its session. The matter timeline lists the matter's meetings.
- Changing the matter needs fresh authorization.

**Done when:** opening one occurrence from three screens gives one record; an external guest and a busy-only colleague can't open it; and moving the event keeps the link.

## Slice 4: Action items

- Select note text and choose "Make a task". The person picks the owner and the due date. The task links back to the note. If a task with the same purpose already exists, offer to link it instead.
- A client's promise and a staff duty are kept apart.

**Done when:** a task made from a note appears on its owner's Calendar, and doing it twice doesn't create a duplicate.

## Slice 5: Acceptance

Run the done-when lists as Playwright tests, as Dana, Sam and Priya, with axe clean, plus the phone layout.

### Later

Zoom transcripts, recording consent capture, the AI summary, proposed tasks and follow-up drafts (edition 3, I07 and W19). These need integrations and live AI.
