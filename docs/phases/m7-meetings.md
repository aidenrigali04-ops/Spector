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

- No Zoom and no transcripts. Manual notes only. AI reads the typed notes since the owner opened it on 2026-12-28 (see "AI from the typed notes").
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

## Redesign: Spector's take on Granola (R1 to R5)

The owner turned down the slice 1–5 interface on 2026-12-22 and asked for Granola's way of working, for lawyers, in Spector's own look. The design is the canvas "Spector Meetings: Granola for lawyers" (claude.ai artifact AEveGjcwJrEA1e78i5gZAB): Home, during a call, after, Chat, the client portal, and every way in.

The owner said yes to the parts that need no AI, transcription or Zoom. Those three wait for the owner (a speech-to-text provider, live AI spend, the Zoom integration). Until then no screen shows a control for them, and no control appears before it works. One PR per slice, each from a fresh `origin/main`. Migrations use code 70.

| Slice | What you can do at the end |
|---|---|
| **R1. Home and the shell** | Open Meetings and see Coming up from your calendar, with Take notes. Below it, the meetings that have happened, by day. Use the Meetings sidebar's folders and search, start a Quick note, and ask Spector from the bar at the bottom |
| R2. The notepad | Take notes on a meeting page built on the Docs editor: a big title, a row of chips, a private-note block, lines that become tasks, templates, and attendee roles |
| R3. The right panel | File the meeting, open it in Docs as a memo to file, and schedule the follow-up. Post to the matter's channel and log time only once Messages and time entries exist |
| R4. The client portal | Share a recap the lawyer picks, the client's to-dos and the next meeting to the portal. Never internal or private notes |
| R5. Across products | A meeting's link in Messages opens the meeting in the preview (from a chip in Chat, once Chat can read meetings). The meeting shows on the client record as well as the matter timeline. ⌘K finds meetings by title and notes |

### R1: Home and the shell

- **The Meetings sidebar:** search, Home, Shared with me, Ask Spector, then My notes, the matters as folders with their counts (the eight most recently met), and Not filed. Each folder is an address (`?in=shared|mine|unfiled`, `?matter=<id>`, a search is `?q=`), so Back and a shared link land on it. On a phone the folders sit in a row above the list.
- **Coming up:** the person's own calendar for the next four weeks, read the way Calendar's Schedule reads it, repeating events included. It shows the meetings, hearings, depositions and consultations they organize or haven't declined, plus meetings they run or are in that have no event. It shows the first three days that have something. Take notes finds or makes the event's meeting (slice 3's `meeting_for_event`) and opens it. Once a meeting exists, the button says Open notes.
- **Past meetings by day,** newest first: how each happened, its length, its first people and its matter (or Not filed). A lock marks a meeting whose readable notes are all private, and Needs review marks one whose time has passed with nobody having marked it completed. This replaces the Upcoming, Needs review and Completed tabs.
- **Quick note** starts a meeting now, for half an hour, and opens it. Its menu starts a Phone call or an In person meeting, or plans one for later (the slice 1 form). Upload a recording appears only once transcription exists.
- **The Ask bar** opens Chat with what was typed, ready to send. Ask Spector in the sidebar opens a new chat.
- **How a meeting happened:** `meeting_sessions.medium` (video, phone or in person, unset by default). A meeting made from an event goes by the event's video link (named: Zoom, Google Meet, Teams, Webex) or its place.

**Done when:** Take notes on a Coming up event opens one meeting, and opening it again from Home gives the same one. A Quick note phone call is listed under Today as a phone call and found under Not filed and by search. The Ask bar's question is in Chat's composer. Home passes axe at desktop and phone widths.

**Built** (migration `20261224005570_meeting_medium.sql`; database test `packages/db/test/meeting-medium.test.ts`; browser test `e2e/local-meetings-home.spec.ts`; slice 3's `local-meetings-calendar` now finds the meeting on Home).

### R2: The notepad

- **The notes are the Docs editor** (`components/docs/notes-body.tsx`, agreed with M4, 2026-12-22). It's a pared-down set: paragraphs, headings 1–3, lists, checklists, bold, italic, underline, strike, links and highlight. There are no pages, footnotes, images, tables, suggestions or contents, and no document save, and it never imports `doc-body.tsx`. A note keeps the editor's document in `meeting_notes.doc` beside its plain text (`body`, which search, tasks and the timeline still read). A change to the document alone is a save and counts a revision. A note written before R2 opens as its text, one paragraph per line.
- **The page:** a top bar (Back to Meetings, the matter, Open the event, Edit), a big title, and a chip row:
  - when and how, with its length (the organizer's opens Edit)
  - the matter (opens it), or "Not filed · File it" for the organizer
  - the people and Consent n of m (both jump to People)
  - Privileged
  - the template
- **Notes:** the notepad is shared with everyone who can open the meeting and marked privileged and confidential. A private block beneath it is the author's alone. Words selected in either become a task (slice 4's Make a task).
- **The bottom pill:** My notes and Team notes (colleagues' shared notes, read only, shown when there are any), and Template. A template's headings go into the notepad: they fill an empty one, or are added at the end. The organizer's choice is kept on the meeting (`meeting_sessions.template`): Client intake, Settlement call, Deposition prep, Witness interview or Engagement call.
- **Attendee roles:** Firm, Client, Opposing counsel or Other (`meeting_participants.role`). The organizer sets them in People, and everyone else sees a badge. A member reads as the firm's until someone says otherwise. Only the organizer can change a role: a member may mark their own attendance, never their own role.
- **Waits:** the consent chip counts who agreed to transcription. Each state's recording rule (one-party or all-party) comes with recording, once transcription is approved, because Spector holds no state rule data yet.

**Done when:** a template's headings and a line written under them are still there after a reload, and the template shows as a chip. A private note shows only to its author. A guest marked opposing counsel shows as opposing counsel to a colleague. A colleague's shared note is under Team notes.

**Built** (migration `20261224005670_meeting_notepad.sql`; database test `packages/db/test/meeting-notepad.test.ts`; browser test `e2e/local-meetings-notepad.spec.ts`; slice 1's and slice 4's specs now write in the editor).

### R3: The right panel

- **Where it sits:** beside the notes on a wide screen (from 1024px), and under People on a narrower one. Its label is "File and share".
- **Filed:** the matter (or client), with a check. It says where the meeting shows: on the matter's timeline and the client's record, once it starts. The organizer gets Change, or File it when it isn't filed. That picks a matter (the matter brings its client). Moving a meeting that's already filed asks the same question as Edit, since it changes who can open it.
- **Open in Docs:** the meeting becomes a memo to file, a new document filed with the meeting's client and matter. It's made the way Docs' Word upload is: `document_create`, then `document_save` as the first revision, in one transaction, with body text from `bodyText` (M4 agreed, 2026-12-22). The memo carries:
  - the privilege line, To/From/Re and the meeting's time and medium
  - the people, with their roles
  - the person's shared notes, then each colleague's under their name
  - the action items
  Private notes never go in. A meeting that isn't filed can't make one yet, and the panel says so.
- **Schedule the follow-up:** the meeting form, filled with "Follow-up: title", a week later at the same time, and the same matter. It makes the event with Calendar's own `createEvent`, so Calendar's rules hold: the firm's people are invited, behind the matter's wall. It then makes the event's meeting (`meeting_for_event`) and copies everyone onto it: guests from outside the firm, their roles, and the medium. It opens on the new meeting.
- **Post to the matter's channel** (added after Messages): a message from the person who posts it, with a few words if they like and the meeting's link. A meeting filed to a client alone goes to the client's channel.
  - The message never holds the title, a note or a name. The link's card shows the title to whoever may open the meeting, and nothing to anyone else. When the meeting comes from an event that's private, or that belongs to another matter or client, the dialog says the link opens only for those who can open that.
  - If the link is already there, the dialog says who posted it and when, and Post becomes Post again. "@channel" in the words calls nobody.
  - It goes only to the channel the dialog named, as the person who opened it. If the meeting was moved or someone else signed in meanwhile, it's refused and the dialog says why. When no answer comes, the words stay as they were and trying again can't post it twice.
  - Somebody who can only view the matter isn't offered it, and the server refuses it too. Nor can anyone post in an archived channel: the dialog says so.
- **Log your time** (added after Invoicing's time entries): the person's own time on the meeting's matter, saved with Invoicing's `time_entry_save` as an entry on the Time page.
  - Hours start from the meeting's times, and the words from how it happened and who was there ("Phone call with Mara Quinlan"). Never the title or a note: the client may see the words on an invoice. A meeting that's down for whole days starts with no hours.
  - The day is the one the meeting started on, on the firm's clock. The rate and the rounding are Invoicing's.
  - The dialog says how much time the person has on that matter that day already. If that changed since it opened, or the meeting was moved to another matter or day, nothing is saved and it says what's there now. The look and the save are one step in the database, so two tries that overlap can't bill the same hour twice.
  - It isn't offered to staff, who record no time, or to somebody who can only view the matter. A meeting that hasn't started or was canceled takes none, nor does a closed matter.
- **Not offered yet:**
  - The canvas's Ask Spector chips need Chat to read a meeting, which is live AI.

**Done when:** an unfiled meeting is filed from the panel and the panel says where it shows. The follow-up opens with the same matter, people and medium, and with its event. The memo opens in Docs with the notes and the privilege line.

**Built** (no migration; core test `packages/core/src/meetings/panel.test.ts`; browser test `e2e/local-meetings-panel.spec.ts`).

### R4: The client portal

- **Share with the client,** in the panel, for anyone who can open the meeting. It waits until the meeting is filed. The dialog asks what the client sees it called. It starts from "Meeting with Dana Okafor", never from the firm's own title, which may say too much. It asks whether the video link or the place shows, when the event has one, and takes a recap.
- **The recap** is written there. Under it are the lines of the notes shared with the matter, each with Add. A private note is never offered. Have an attorney read it first holds it, and the panel lets an attorney, an admin or an owner send it. A recap half written stays with the client it was written for if the meeting is filed somewhere else, and one that's sent again after a lost connection goes once.
- **A recap is a client update** (`client_updates`, through Portal), tied to its meeting (`meeting_recaps`). So its review, who it shows to, when it was read and the matter's timeline are what they are for any update. One that's sent can't be changed: write another.
- **In the panel, once shared:** the name the client sees, who shared it, and where each recap stands (waiting for an attorney, sent, reached them). Change, write another, or take it out.
- **In the portal:** a Meetings section beside the updates, over who acts for them; with no updates it has their place. The meetings to come are first, with Join and Add to my calendar (one event, as a calendar file with its times in UTC, so it's right in any calendar and zone). Then the last two that were, and any with something new to read; the rest are folded away. A new recap is said at the top of the page. An all-day meeting has its days and no hours, and one that ends on another day has both. If meetings can't be read, the rest of the page is still there. A meeting's page has its time on the firm's clock, its recap, what the firm still needs from them on that matter, and a line asking them not to forward it. A recap is read there and isn't repeated under Updates.
- **When it is comes from Calendar as it stands** (`private.meeting_on_calendar`, `onCalendar` in `@spector/core/meetings`), because a meeting only takes its event's new time when it's opened from there. An event that moves takes the client's time with it. One that's deleted shows as canceled. One time of a series uses its own changes. If the series no longer has that time, the client isn't shown it, and the panel says so. An event that's on another client or matter now gives nothing: no link, no place, no time. An invitation read from a file has its call's link as the place: it's a way to join all the same (`callLinkIn`).
- **What it never has:** the meeting's own title, notes, people or tasks.
- **Who sees it** is decided as for everything in the portal (`private.portal_shows`), on the matter it's filed with now. Filing it somewhere else ends the share. If its client is merged, it stays with the kept client.
- **Not built:** the canvas's box for asking the legal team a question (messages with clients), and confirming attendance.

**Done when:** a call's recap, made from a shared line, reaches the client on a phone, and the panel says it did. Nothing the server sends them has the firm's title or notes. A meeting to come goes in their calendar. Taken out, it's gone, and its address says so.

**Built** (migration `20261228001042_meeting_shares.sql`: `meeting_shares`, `meeting_recaps` and `public.portal_meetings`; database test `packages/db/test/meeting-shares.test.ts`; `packages/core/src/meetings/on-calendar.test.ts`; `src/server/portal/meetings.test.ts`; browser test `e2e/local-meetings-portal.spec.ts`).

### R5: Across products

- **The preview:** a meeting beside whatever led to it, as clients, matters and documents have. It says when and how it happened, what it's filed under (which opens in the preview too), who ran it and who was there, the notes the reader may read, and its action items. Open meeting goes to its page. Times are on the reader's own clock, as on the meeting's card. A colleague's private note is never in it.
- **From Messages:** a meeting's address in a message unfolds into a card for the people who can open the meeting, and stays a plain link for everyone else. The message holds only the address.
- **From Chat:** waits. Chat can't read meetings yet (that's live AI), so nothing in an answer can name one. The preview is ready for the chip.
- **The client's record** lists its meetings and its matters' under Activities. Slice 3 built it; R5 checks it in the browser.
- **⌘K** finds up to five meetings. The ones with the words in their title come after the matters. The ones with them only in notes the person may read come after the actions, beside the documents, so typing "draft a document" and pressing Enter still starts one. Each says its day and matter.
- **Search and the folders are quick at a large firm.** They used to check every meeting's access one by one: at 20,000 meetings a search took 22 seconds and the sidebar's folders 7. They now look for the words first, and ask who can open what once per client and matter. A search takes about 0.1 seconds there. A search matches words from their start ("depo" finds "Deposition", "position" doesn't), and "words in quotes" together.

**Done when:** ⌘K finds a meeting by a word only its note has. The meeting's link in the matter's channel opens it beside the conversation, note and all. A colleague who opens the same card sees the meeting without the private note, and can't find it by that note's words. The client's record lists the meeting.

**Built** (migration `20261228001040_meetings_found.sql`: two word indexes and three functions, no table; database test `packages/db/test/meetings-found.test.ts`, which holds the functions to the row policies for five people; browser test `e2e/local-meetings-across.spec.ts`).

## AI from the typed notes

The owner opened live AI on 2026-12-28. There is still no recording and no transcript, so this reads what people typed. It's built on the pattern in [ai-slices.md](ai-slices.md), on recordings, and on for the live site since 2026-12-29, on the owner's word. No paid run for now (owner, 2026-12-29).

### Calls made for this slice

- **It reads the notes shared with the matter, and no private note.** Not a colleague's, and not the asking person's own either: a private note is never given to the model, so nothing of one can come back in an answer, a task or a recap. The panel says so under the box.
- **A question is answered from the firm's records too** (`server/ai/records.ts`): the client's, the matter's and their files', read as the person asking. Not everyone who can open a meeting may open each record. So once records were given, an answer can be added only to the asker's private note. So can the answer to a question that follows another. A summary is given no records, and goes in the shared note.
- **A recorded "no" to AI use stops it.** When anyone on the meeting refused AI use, or withdrew their consent, nothing is read and the panel says who. When nobody was asked, the notes can be read, because they are the firm's own words and not a recording. Transcripts will need everyone's consent. A client whose own answer to AI use is Declined stops it too, on a meeting filed to them (`server/ai/consent.ts`).
- **An owner and a date are proposals.** An owner is a colleague the note names, or empty. A date is worked out from the day of the meeting, in its time zone, and shown beside its words. What isn't clear stays empty.
- **What the client promised is told apart from what the firm did** (`commitment`), as a task made by hand is.
- **Words crossed out in a line aren't given.** A line crossed out whole is given as crossed out, so a question about it can be answered.
- **It says when there may be more.** A summary, a list of tasks or a recap that came back as long as it can be says that the notes may have more.
- **Somebody who can only look at the matter** can ask, and sum the notes up, and keep the answer in their private note. Making tasks and drafting a recap aren't offered to them.

### Tasks

| Task | Switch | Log names |
| --- | --- | --- |
| **1. Ask about a meeting, and its summary** | `meetings-read` | `meetings_ask`, `meetings_summarize` |
| **2. Proposed tasks** | `meetings-tasks` | `meetings_tasks` |
| **3. A draft of the recap** | `meetings-recap` | `meetings_recap` |

- [x] **Task 1: Ask, and Summarize.** At the top of the meeting's right panel. A summary has what was decided, what comes next and what is still open, each linked to its line, which the page scrolls to and selects. **Add to my notes** puts it at the end of the person's own note, once.
- [x] **Task 2: Proposed tasks.** **Find tasks** lists each with its line, owner, date and whose promise it is. **Make task** opens the dialog filled in, and saving it is `makeTaskFromNote`: the same words never make two tasks, and one like it already on the matter is offered instead. One already made says so.
- [x] **Task 3: A draft of the recap.** In Share with the client, **Draft with Spector** writes the recap from the shared notes, for the person to change. "Have an attorney read it first" is ticked. The lines it kept out as the firm's own are listed under it. It's never put over words that are there, and nothing is sent until they press the button.

**Done when:** a meeting with typed notes gives one summary with its lines linked, one firm task and one editable recap, on recordings. Asking twice makes nothing twice. A private note is in none of them.

**Built** (no migration): `packages/brain/src/features/meetings/`, `apps/web/src/server/meetings/for-spector.ts` (what Spector is given, and who may ask: use it for anything else that reads a meeting), `components/meetings/meeting-spector.tsx`. Tests: `src/server/meetings/spector-routes.test.ts` and `e2e/local-meetings-spector.spec.ts`. The live eval has 35 cases: `meetings-read` 20, `meetings-tasks` 8, `meetings-recap` 7. It hasn't been run.

### Later

Zoom transcripts, recording consent capture, the AI summary, proposed tasks and follow-up drafts (edition 3, I07 and W19). These need integrations and live AI.
