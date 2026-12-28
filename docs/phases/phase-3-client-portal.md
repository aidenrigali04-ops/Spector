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
| **3. Client accounts** | A client signs in to their own portal and sees their agreements and matter status, nothing else |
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

## The firm hears of a new lead (built)

Someone who sends the intake form shows up in the bell, not only in Clients. Database: [20261228000140_inquiry_notices.sql](../../supabase/migrations/20261228000140_inquiry_notices.sql).

- *Who hears:* the firm's owners and admins, and the attorney who takes consultations. When a time is booked, that attorney hears again with the day and time, in place of the first notice.
- *What it says:* who sent it and the start of what they wrote, never who else is involved. It opens the lead.
- *When it goes away:* reviewing the inquiry marks it read for everyone.
- *The switch* is "New leads and requests" in notification settings, the one that covered requests.
- *A consultation asked for through a lawyer's page* keeps the notice it already had; it doesn't make a second one when it's added to Clients.

**Tests:** db: `intake-booking.test.ts`. web: `server/notifications.test.ts`, `components/shell/notifications.test.tsx`. e2e: `e2e/local-intake-booking.spec.ts`.

## Sending the form to a client you add (built)

The owner asked for the intake form to be sent from the adding step itself. Once an email is typed in Create client, "Send the intake form to leah@…" can be ticked. Create client then makes the client and a link to the firm's form, and opens an email to them with it in the lawyer's own mail app. With no email, or half of one, nothing about sending is shown. The client's page then says "Waiting for Leah's answers" until they answer. Database: [20261228000220_intake_links.sql](../../supabase/migrations/20261228000220_intake_links.sql). The server's side is `apps/web/src/server/intake-links.ts`; the firm's is `components/crm/intake-form-link.tsx`.

- *Spector sends nothing.* The lawyer presses send in their mail app, and the page says so rather than "sent". The link is copied too, to paste wherever they already talk to the client. Once a mail provider is set (`SPECTOR_SMTP_URL`, an open question for the owner), Spector could send it itself, as it does invoices.
- *If the client is made but the link isn't,* the message says so, and Send form is on the client's page.
- *A link is for one client,* works for 14 days and once, and is kept as its hash, so it's shown only in the tab that made it. Another can be made from the client's page; the ones already passed on keep working. Answering one closes them all.
- *Who can send it:* whoever can add a client. The firm's brand has to be published first, since that gives the form its address. Until then Create client says so in place of the box.
- *The client signs in to nothing* and is asked only what the firm doesn't know: what they need and who else is involved. Then they can book a time, as anyone who sends the form can.
- *What they write is an inquiry on that client,* never a new lead, with the conflict search on every name but their own. Whoever sent the form and the client's responsible attorney hear.
- *A link that has run out* and one that was never real read the same. One that's been answered says so, and shows nothing that was written.
- *When two clients are merged,* a link opens for the one that's kept.

**Tests:** db: `intake-links.test.ts`, `merge-moves.test.ts`. web: `create-client-dialog.test.tsx`, `intake-form.test.tsx`, `server/intake-links.test.ts`. e2e: `e2e/local-intake-send.spec.ts`.

## The firm's own forms (built)

The owner asked for forms a firm makes itself, starting from ready-made ones for each kind of law. They're in Clients, on the Forms tab. New clients still open one link: they pick what they need help with, then answer that form's questions. Database: [20261228000320_intake_forms.sql](../../supabase/migrations/20261228000320_intake_forms.sql). The rules and the thirteen templates are in `packages/core/src/intake` (`forms.ts`, `templates.ts`); the server's side is `apps/web/src/server/intake-forms.ts`; the pages are `components/crm/forms-index.tsx`, `new-form.tsx` and `form-page.tsx`.

- *Every form asks what it's about, who else is involved and how to reach them.* The conflict check needs those, so a form can only word the first. Its own questions come before it on the same step.
- *Seven kinds of question:* choose one, choose any, yes or no, a short or long answer, a date, and a note to read. A question can be asked only after one answer to an earlier one. A form has at most 20.
- *The templates are a start, not advice.* They're short, and ask what shows a deadline. Family law starts with a note on safety and asks how it's safe to reach them. **An attorney hasn't read them:** the pages tell the firm to check them against its practice and its state before publishing.
- *Owners and admins make, publish, turn off and delete forms;* everyone at the firm sees them. A form is a draft until it's published.
- *What's published is kept as it was.* Someone partway through a form when the firm changes it, turns it off or deletes it still sends what they were asked. Their answers are kept with each question as it was worded, and show on the lead.
- *A new lead* gets the practice area of the form it answered. A client the firm already had keeps what the firm put.
- *"Something else"* gets the firm's General form if it has one live, and otherwise Spector's short form, which is also what a firm with no live form has.
- *Sending one to a client:* Create client, once its box is ticked, and the client's page suggest the form for their practice area, and the lawyer can pick another. If that form is turned off before the client opens the link, the link asks Spector's short form.
- *Before the migration is applied,* everything outside the Forms tab works as it did.

**Tests:** core: `intake/forms.test.ts`. db: `intake-forms.test.ts`, `intake-links.test.ts`. web: `components/crm/forms.test.tsx`, `intake-form.test.tsx`, `inquiry-panel.test.tsx`, `create-client-dialog.test.tsx`. e2e: `e2e/local-intake-forms.spec.ts`.

### The builder (built)

A form's page, for owners and admins, is the form as clients see it, changed where it stands: `components/crm/form-builder.tsx`, with `question-editor.tsx`, `use-question-drag.ts` and `use-form-saves.ts`. How a form can change is in `packages/core/src/intake/edit.ts`.

- *Questions are dragged in from the side, or pressed.* Each is moved by its grip or with buttons, so everything works from a keyboard. The drag follows the pointer, so a finger works too. On a phone a question opens in a sheet.
- *A follow-up stays on its answer* as that's reworded. When the question it hangs on is moved below it, deleted, or loses that answer, everybody is asked the follow-up, and the page says so.
- *What's typed is kept as it's typed;* people go on getting the version published last until "Publish changes". A form can be left half written. Publishing says what's missing, on its question.
- *Two people at once:* the second to save is told the form changed, and nothing is written over.
- *Preview* is the form to try, follow-ups and all. Nothing typed there is kept.

**Tests:** core: `intake/edit.test.ts`. web: `components/crm/form-builder.test.tsx`. e2e: `e2e/local-intake-builder.spec.ts`.

## Slice 3: Client accounts (built)

A lawyer gives someone at a client a sign-in from the client's record and passes the link on. The client chooses a password, and finds the agreements sent to them and what the firm has told them about each matter, in the firm's brand. Database: [20261224012660_portal_accounts.sql](../../supabase/migrations/20261224012660_portal_accounts.sql). The client's side is `apps/web/src/server/portal/client.ts` and `components/portal`; the firm's is `server/portal/people.ts` and `components/portal/client-portal.tsx`.

**The rule everything follows:** nobody at the firm can use a client's sign-in to read what they can't read in Spector. Whoever makes a link knows the email address it's for, so they could use it themselves and know the password chosen with it. So:
- *On each client, a sign-in shows only what someone whose link they used for that client can open.* When that lawyer leaves a matter's team, the matter stops showing. When they leave the firm, everything does, signing links too, unless another lawyer whose link they used there can open it. The client's record says so, and a new link from someone who can see it brings it back.
- *A link from someone else, used while signed in, takes a new password.* No one at the firm had both the old password and that link, so no one there knows the new one. Every other browser is signed out, and from then on anyone's link is added as it is.

**Calls made where the plan is silent:**
- *An account is one password for one email address at one firm,* and the clients it opens. A new password is a new account. It isn't a staff member and has no `auth.users` row, so no staff policy ever reads anything for it. One person can have several clients on it (a company and themselves), each given separately.
- *A second client shows only once its own link is used,* and the lawyer who gave it is never told about the first. Used while signed in, or with a password they already have, it joins what they see. Used with a new password, it opens only its own client, and the other password goes on opening the rest. So a link for one client never changes what shows on another, or what that client's record says.
- *A password they've had before can't be chosen again,* however long ago: someone at the firm could know it. One that still signs in can be typed with a new link from whoever could know it, and the link is added. All the passwords one address has had share a salt, so checking them takes the same time for everyone.
- *Where it is:* `/portal/<address>`, the address the firm publishes with its brand, beside its intake form. Publishing the brand opens it. Changing a published address stops the old one, and Settings says so first.
- *Who gives it:* attorneys, admins and owners who can see the client, from "Client portal" on its record. The link is shown once, to copy or open in their own mail app: Spector sends nothing. It works once, for seven days, for whoever types the address it was made for. Five wrong addresses close it. The dialog says to pass it on yourself, since whoever uses it sees what you can open.
- *Forgetting a password* takes a new link from the firm. The page says so.
- *Someone at the firm can't have one* with the address they sign in to Spector with. Another address of theirs is like a client's: it shows what whoever passed on the link can open. If a client joins the firm later, their portal sign-in stops, and the client's record says so.
- *What shows, and nothing else:* agreements that reached their own address (to sign, signed and waiting for others, or completed), and updates with the channel Portal once they're marked sent. No draft, note, task, stage or file.
- *Matter status is what the firm last told them.* A matter's stage is staff's word for it, and nobody approved it for the client. So each matter shows its latest update, with the earlier ones under it, and a matter is named only once the firm has written about it.
- *An agreement opens through their own signing link,* found when it's pressed, so the portal's page never holds one. An access code is still asked for, and the page has a way back to the portal.
- *Delivered means it was on their screen.* An update turns from sent to delivered once it has been in view for a moment. The client's record says when each person was last there.
- *Before an update is sent,* the sheet says who would see it in the portal, who hasn't signed in, and who won't until they use a new link.
- *Turning it off* is for one client, and at once. When it was their last one, their password opens nothing and every browser is signed out. Given access again, they choose a new one.
- *Merged clients:* whoever had the portal for the merged client has it for the kept one, and it shows what someone whose link they used can open there. With a password for each, they keep the one they used last. An update the firm sent goes to the kept client with the rest of its records.
- *Signing in:* passwords are kept as scrypt hashes made by the server; links and sessions as hashes too. A session lasts twelve hours. Tries are limited per visitor's IP address, and per email from that address, as staff sign-ins are, and a wrong password reads the same whether or not the account exists.
- *The firm's audit log* says who gave access, made a link, or turned it off, and when a link was used. It's behind the client's wall, and never holds a link.

- *The forms work before the page's scripts load,* which a slow phone needs. A Referer header says only which site it came from: with none at all, a browser sends a form with no origin, and Next refuses it.

**For other modules** (M7's R4, M5's invoices, Slice 4): `private.portal_session(address, session)` is the account a browser is signed in to, or a row of nulls. `private.portal_shows(account, client, matter)` is whether it may show something on that client or matter. Ask both, inside a `security definer` function that starts with `private.agreement_server_only()`, before showing a client anything new. For staff, `portal_access.account_id` is the account someone at a client signs in with, null until they've used a link for that client. It changes with their password, so point at `portal_access`, never at an account.

**Tests:**
- db: `packages/db/test/portal-accounts.test.ts`
- web: `server/portal/portal.test.ts` (sign-in, limits and links on the local database), and the component tests in `components/portal`
- e2e: `e2e/local-client-portal.spec.ts`. Dana publishes the brand and gives someone at a client a link. A wrong address is refused; the right one sets a password. They find their agreement, open it and come back. An update Dana sends reaches them, and she sees that it did. She turns it off, and their password stops working.

What's parked is in [OPEN-ITEMS](../OPEN-ITEMS.md), "From Phase 3, Slice 3".

## Slice 4: One missing item (built)

Someone on a matter asks one person at the client for one thing: a photo or PDF, or a few words. The matter then waits for it, under Waiting on. The client opens a page about that one thing, sends it, says they don't have it, or asks for help. What they send waits until an attorney accepts it, which files it in the matter's Records, or sends it back with a reason. Database: [20261224012760_portal_requests.sql](../../supabase/migrations/20261224012760_portal_requests.sql). The client's side is `apps/web/src/server/portal/requests.ts` with `components/portal/portal-request.tsx` and `portal-files.tsx`; the firm's is `server/portal/asks.ts` with `ask-client.tsx` and `asked-part.tsx`.

**Calls made where the plan is silent:**
- *A request is always for a part of something the matter is waiting for* (M1's `waiting_item_parts`), so one list says where everything stands. "Ask the client" beside Waiting on adds a new one, and "Ask client" on a part asks for that part. A part has one open request at a time.
- *It says what makes a good one.* What's asked for most (pay stubs, bank statements and so on) starts with words for that, which can be changed. The dates it should cover are exact, both or neither.
- *Its link holds no key.* It's the request's own page, which asks whoever opens it to sign in and tells anyone else nothing. When the client can't see that matter in the portal yet, a lawyer's link also signs them in and shows it to them. A paralegal can ask someone who can already see the matter; for anyone else, they're told a lawyer has to make the link.
- *It's open until the end of a day the firm picks,* from tomorrow to 90 days off, on the firm's clock. After that the client sees nothing of it, and the matter says it ran out, with "Keep open longer"; one they've answered still shows, and takes nothing more. Sent back or answered, it stays open to the end of a day a week off at least.
- *Photos become one PDF, a page each,* made in their browser, so a page can be taken again without the rest. A PDF goes as it is. Up to 20 files of 100 MB, sent straight to storage by a link the server signs.
- *Each file is looked at as it arrives, with no AI* (the verify service): pages too blurred, dark or faint to read, blank pages, and dates that aren't the ones asked for. It's said to the client before they send, and to the firm. It never stops a file, and when a file can't be looked at, the firm is told that. When no date can be read, the client is asked whether it covers the dates.
- *The same file twice* is refused on the client's page. When the matter's Records hold it already, the firm is told, and accepting it files no second copy.
- *Nothing is filed without an attorney.* Until then the firm can open the files from the matter, and the client can add more. An attorney accepts, or sends back, what was on their page: when more has come since, they're told to look at it first (the review names the last thing it showed). Sent back, the client changes only what's wrong: the rest goes again as it is.
- *Whoever asked gets a notice* when the client answers, with the client's words. If they can't open the matter any more, whoever owns the waiting item does. Off with "Assignments" in notification settings.
- *It ends with what it's for:* the part logged as received another way, the item cancelled, or their portal turned off. A merged client's requests go to the kept client. What they said by then stays on the matter.
- *What a client has sent isn't lost with it.* An item can't be cancelled until an attorney has looked at what came for it. Turned off, what someone sent still waits there; sent back, nobody is asked, and someone else can be. Given the portal again, they're asked again.
- *The client's page works before its scripts load,* except adding a file. With no connection, it stays as it was, with what was typed and any photos, and says so.

**Tests:**
- db: `packages/db/test/portal-requests.test.ts`
- web: `server/portal/requests.test.ts` (the whole exchange on the local database), `server/before-migrations.test.ts`, and the component tests in `components/portal`
- verify: `services/verify/tests/test_pages.py`
- e2e: `e2e/local-portal-request.spec.ts`, with `SPECTOR_E2E_VERIFY=1` for what's found in a file

What's parked is in [OPEN-ITEMS](../OPEN-ITEMS.md), "From Phase 3, Slice 4".

## Slice 5: Acceptance (built)

The done-when list below, walked in a real browser as two clients of the seeded firm (Marcus Hale at Bellhaven on a phone, Elena Voss at Ridgeway) and as a stranger: `apps/web/e2e/local-portal-acceptance.spec.ts`. "Nothing" is looked for in everything the server sent the browser (the pages, their data and what each form got back), not only in what's on screen.

| Done when | How it's walked | The rules behind it |
|---|---|---|
| A client sees nothing from another client and nothing from private notes | Each signs in and reads their portal, then opens the other's request and agreement by address. The firm's notes, drafts and emailed updates are never sent to either | `portal-accounts.test.ts`, `portal-requests.test.ts` in `packages/db/test/` |
| An expired or forwarded link reveals nothing | A stranger, and then a client of the same firm, open someone else's sign-in link, request and agreement. A used link, one that ran out, and a request whose last day has passed open nothing | The same, and `server/portal/requests.test.ts` |
| A poor image stays pending until staff accept it | Marcus sends a dark photo. It's on the matter, marked as hard to read, and in Records only once Dana accepts it. Priya can read it and can't accept it | `portal-requests.test.ts`, `services/verify/tests/test_pages.py` |
| An inquiry that matches an existing client is flagged, never merged | The intake form is sent in Bellhaven's name from Marcus's address. It makes a lead of its own, flagged, and nothing of Marcus's portal changes | `intake.test.ts` |
| Money held for a client goes to trust and never pays card fees | Not walked here: clients pay on M5's pay page, not in the portal | `payments.test.ts` |

Every page a client can meet also fits a 320-pixel phone without sideways scrolling, with nothing axe can find.

**The test's data** comes from `/api/portal/e2e`, behind the same gate as Docs': a 404 anywhere but the local test server's database. Each step is taken as someone at the seeded firm, by the functions their screens use. The one exception puts a last day in the past, which nobody can do.

**Done when, across the phase:**
- A client sees nothing from another client and nothing from private notes.
- An expired or forwarded link reveals nothing.
- A poor image stays pending until staff accept it.
- An inquiry that matches an existing client is flagged for staff, never merged automatically.

## How it looks (owner, 2026-12-27)

The owner asked for every client portal screen to look better, on phones and tablets too, and chose a design for each. The words and the rules above stay as they were.

- **The frame** (`portal-frame.tsx`). Signed in, `PortalFrame`: the firm's bar, a page 1120px wide and the firm's contact line. At the door, `PortalDoor`: the firm and a signed letter on one side, the one thing to do on the other; above each other on a phone.
- **The first page** (`portal-home.tsx`). What closes first is large, with its own picture and "I don't have it" beside its button; the rest are rows. What never closes is last. An update can start below the screen, so the top says "There's a new update" and goes to it: the firm is told it was read only once it has been on screen. Then each matter's latest update, and everything done in one list.
- **Your lawyer** (on the first page, beside the updates; `public.portal_lawyers`, migration `20261228000060`). The lead attorney of each matter the firm acts for them on, of those the portal shows them: from when its engagement is signed, or it's open, until it's closed. With no such lead, the client's responsible attorney. An inquiry has nobody, because the firm hasn't said it acts for them. Only what's public already is there to reach them by: the firm's phone while its public page is published, and an email the lawyer's published profile shows. Never the email they sign in with otherwise.
- **One thing asked for** (`portal-request.tsx`). What's asked for on one side, the files on the other. Sent is on the firm's colour, sent back is in amber. `?say=none` opens "I don't have it".
- **Drawings** (`portal-pictures.tsx`) are in the firm's colour, hidden from screen readers, and carry no client's name.
- **Shared with the intake form**: the fields, buttons and cards in `firm-page.tsx`.
- **The intake form** (`components/intake`). One thing at a time, in `IntakeFrame`: what they need, who else is involved, how to reach them, then a time to talk. Each step is checked as they leave it, and is a step of the browser's history, so a phone's Back goes to the question before with what they wrote. Booking can be skipped, and taken up again. The end says what happens next, with the firm's phone while its public page is published. It asks what it always did: the questions for each kind of case, and who each person involved is, come with the firm's own forms.
