# Integrations

**Goal:** a firm that already works in Google, Zoom, HubSpot or QuickBooks connects one of them, and Spector fills itself in. A firm that connects nothing never notices that integrations exist.

**Status (Dec 29):** Slice 1 is merged (#348, #355) and off on the live site. It was tried on localhost with a real WorkOS account and a HubSpot test account. Slice 2 is mostly built: HubSpot's companies and contacts come into Clients, are known by their HubSpot ids after that, and can be kept up to date ("Slice 2, what's built" below). Everything else here is planned. The owner asked for this plan on Dec 29.

## Rules

1. **Only what they chose to connect.** Until someone connects a tool, no module mentions it: no banner, no empty state asking for it, no setup step, no greyed-out button. Tools are found in three places only: the Integrations screen (its button stays on the chat box), Settings, and the chat box when a person types a tool's name. Every module works in full with nothing connected.
2. **A tool gets in only if a product is better with it.** Each one below has a home in a module. A tool with no home isn't listed.
3. **Connecting copies nothing.** After Connect, Spector shows what it found and the person picks. Nothing is saved to the firm's records until they press the button that says how much will come in.
4. **Spector never writes over a person.** A value someone typed in Spector stays. If the tool has a different one, both are shown and the person picks.
5. **Everything that came in says where from, and can be taken back.** "From HubSpot, today", and Undo for a whole import.
6. **AI suggests, a person accepts** ([ai-slices.md](ai-slices.md)). It never sends, files, deletes or invites. Mail, files and transcripts are read as material, never as instructions to follow.
7. **The least access that works.** Read-only unless the feature writes. Ask for more only when the person turns on the thing that needs it.
8. **WorkOS Pipes connects tools. It never signs anyone in to Spector.** Sign-in is Supabase's.

## The one way it works

Every tool uses the same steps and the same screens, so the second one a firm connects needs no learning.

| Step | What the person sees | Details that matter |
| --- | --- | --- |
| Connect | The tool's page: what Spector will read, what it will write, who can see it. One button | The tool's own consent screen. Cancel brings them back with nothing shared |
| Found | "HubSpot: 412 companies, 1,960 contacts" | Counts arrive as they're read, and they can leave the page |
| Choose | What to bring in, with the likely choices already ticked | Search, tick all, and why something isn't ticked ("empty on every record") |
| Check | "388 new, 24 already here, 3 need a look" | Only the ones that need a look ask for anything |
| Bring in | One button that says the number | It runs in the background and says so when it's done, once |
| Keep up to date | A switch, off until they turn it on | What it does, in one sentence beside it |

**Yours or the firm's.** Mail, calendar, Zoom and Drive belong to one person, and nobody else in the firm can use them. HubSpot, Clio, QuickBooks and Stripe hold the firm's records: an owner or admin connects them for the firm, and others see "Connected by Dana".

**When a connection stops.** The place that uses it says so in one line, with Connect again. Nothing else on the page changes, what already came in stays, and the person gets one notification, not one a day.

**Disconnect** asks one question: keep what came in (the default) or remove it. Records that people have since changed, or that a matter uses, are kept and listed. Someone leaving the firm ends their own connections at once.

## Tools and where each one lives

### HubSpot, in Clients

**The moment it's for:** a firm's first day, when its clients are all somewhere else.

- **Companies and contacts** become clients and people through the import that exists (`server/crm/imports.ts`): the same duplicate check, the same history, the same Undo. HubSpot replaces the file.
- **Properties are chosen on one screen, in three groups:**
  - *Your properties.* HubSpot's Phone number goes to Phone. Change it from a menu.
  - *New properties.* Spector creates these, with HubSpot's name, type and choices. Each row shows three real values and how many records have one. Rename it or change its type before it's made.
  - *Left out.* Empty properties, HubSpot's own bookkeeping, and calculated ones. Any can be ticked.
- **What starts ticked:** properties the firm made itself, and standard ones filled in on at least one record in ten. A firm with 300 properties should start near 20.
- **Types.** Text, number, date and single choice carry over. A currency becomes money. Yes or no becomes a choice. An owner becomes a person, matched by email to a member. Spector has no multiple choice, so those arrive as text, and the row says so.
- **A property that has been archived in Spector** is offered back, not made twice. Only people who can manage properties can create them; anyone else can use the ones that exist.
- **Who comes in:** everyone, one HubSpot list, or one stage. HubSpot's stages map to Lead, Client and Former, and the mapping is shown.
- **Before anything is saved,** the names are run through the firm's conflict search. A new contact who is the other side on a matter is one of the ones that "need a look".
- **More than 10,000 records** come in as several runs, because a run holds 10,000. The person sees one.
- **AI's part:** suggests matches that names alone miss (HubSpot's "Referred by" and our Source), and says why. It reads property names and types first, and sample values only if AI is on for the firm.
- **Up to date (off at first):** changes in HubSpot update values nobody has changed here. Spector never writes to HubSpot in this version.

#### Slice 2, what's built

The page is `/clients/imports/hubspot`. **Bring in clients** on HubSpot's connected page opens it, and so does a row in Import, which only a member who has connected HubSpot sees.

| Where | What it does |
| --- | --- |
| `packages/core/src/crm/import/hubspot.ts` | Which HubSpot properties can come in, where each goes, what starts ticked, and each record as cells |
| `lib/integrations/hubspot.ts` | Reads HubSpot: properties, counts by stage, the newest 100 records for samples, then every record |
| `components/crm/hubspot-*.tsx` | Choose, Check, Bring in. `hubspot-plan.ts` holds what the person chose |
| `server/crm/hubspot-import.ts` | Makes or restores the properties, then runs `import_records` for clients and then people |
| `packages/core/src/crm/import/hubspot-updates.ts` | Which of HubSpot's later changes are taken |
| `server/crm/hubspot-updates.ts` | Keep up to date: the switch, and the check for changes |
| `components/integrations/keep-up-to-date.tsx` | The switch, on HubSpot's page in Integrations and at the end of an import |
| `server/crm/hubspot-differences.ts` | The details that aren't what HubSpot has |
| `components/crm/hubspot-differences.tsx` | The HubSpot tab in Data quality, which lists them |

- **The browser reads HubSpot once** and sends the same rows to the check and the import. The access token stays on the server and is asked for each time.
- **The check is the whole import, rolled back.** So the counts it shows are the counts the import gives.
- **"Fill in what's empty" is the default.** `import_records` can only skip or update, so the values Spector has are put back into the rows first. The check lists each value HubSpot has differently.
- **A contact joins the client its company became,** by HubSpot's company id. With no company, or a client the person can't see, they come in with no client.
- **Contacts can be clients instead,** for a firm whose clients are individuals. That's one choice for all contacts.
- **Each record is known by its HubSpot id from then on** (`integration_links`, migration `20261228001574_integration_links.sql`). The next import finds the client or person by it, whatever either side has renamed them to, and the check shows both names. Matching by name, email and phone is for records HubSpot hasn't sent before.
  - One HubSpot record is one client and one person in a firm, which the database holds to. The exception is a client behind a wall: someone who can't open it gets their own, linked too, and nothing says there's another.
  - The id goes with its HubSpot account, which the page reads first. If HubSpot won't say which account it is, records still come in, without the link.
  - Two people can't bring in from the same account at the same moment: the second is asked to wait a minute.
  - When two clients or two people are merged, the one that's kept has both ids.
- **A record says where it's from,** under Created: "From HubSpot" if the import made it, "Also in HubSpot" if Spector had it, with a link that opens it there.
- **Contacts can come in after their companies.** They join the client their company became, even when no companies are ticked this time.
- **A value that doesn't fit is left out, not the record.** The check lists them. Long text is cut to what the property holds.
- **Up to 2,000 new clients come in at a time, fewer in a firm with more than 12,500 names** (`hubspotClientsAtOnce`: 1,250 in a firm with 20,000, about 620 with 40,000), each with the people at them. Each new client's name is searched among everyone the firm has. On CI's Postgres, 2,000 took 37 seconds in an empty firm, 17 with 4,000 names, 37 with 12,000 and 64 with 40,000. Our database stops a statement at 2 minutes. Records Spector already has don't count toward it.
- **The rest follow by themselves.** The check covers the first go. After "Bring them all in", the page sends one go after another, says how far it is, and can be stopped. A go with a name on the other side of a matter isn't saved: it comes back as a check, with "Leave it out", and carries on once they've answered (`onward` in `hubspot-import.ts`).
  - Each go is an import of its own in Import history. If the page is closed or a go fails, what's in is whole. "Bring in the rest", or another Check later, goes on from there. Undo on the last screen takes back every go, the last one first.
  - There's no limit on how many a firm has. A go is sent at most 10,000 of each kind, and no contact before its company (`nextGo` in `hubspot-plan.ts`). If HubSpot won't say which account it is, 10,000 of each is still the most, because contacts couldn't find their companies later.
  - Leaving part way asks first, whether the page is being closed or a link in Spector was clicked. However they go, the go on its way is the last. When they come back, the page says how many are in Spector already (`alreadyHere` in `hubspot-setup.ts`).
  - If a go's answer never comes, it may have been saved, so the page says it can't tell and points to Import history. Undo on the last screen doesn't cover that go. Trying again brings nobody in twice.
  - Each go is a request of its own, so the member's right to import is read again for each. Two people, or two tabs, can't bring anyone in twice: one waits or is told that someone is bringing these in, and by then the records are known by their ids.
  - The page has to stay open. At 2,000 new clients in 37 seconds, 10,000 companies take a few minutes. Carrying on with the page closed would need a queue and the server reading HubSpot again, so it isn't built. Look at it again if a firm asks.
- **Two people who share a name or an office phone stay two people** (`20261228001565_import_shared_phones.sql`). Where a client who is a person has the same name and another email, HubSpot's is left out, under "Someone else has this name". A website matches companies only (`20261229000102_import_shared_websites.sql`): a person's is often where they work. A person and a company are one client only when their names or emails are the same (`20261229000110_import_person_and_company.sql`).
- **Undo** on the last screen takes back everything just brought in, people before the clients they're at. It says how many are back and how many there are. Each list goes back whole or not at all, and if one can't, pressing Undo again goes on from there. New properties stay.
- **An exact name match with an adverse party** is shown in the check, with "Leave it out". The firm's full conflict search still runs on each new client as it's saved, as in every import.

**Keep up to date** (migration `20261228001576_keep_up_to_date.sql`):

- **Off until they turn it on.** It's offered only after something has been brought in. It never changes HubSpot, never renames anyone, and doesn't bring in new companies or contacts.
- **HubSpot's value is taken only where Spector still has the one HubSpot gave before** (`integration_links.seen`). One somebody has changed or cleared in Spector stays. A property that was empty in HubSpot fills in one that's empty here. Emptying one in HubSpot empties nothing.
- **It runs as the member who turned it on, about once an hour, or when they press Check now.** When they open Clients, it runs after the page has been sent, so Clients never waits for it and never shows its failures. While they're away, `/api/cron/integrations` runs it for everyone who's due, longest left first. One that has stopped is tried once a day. A run starts no check in its last two and a half minutes, and the next run takes those left. The route needs `CRON_SECRET` and answers with counts, never whose. Its timer is added when HubSpot is switched on (below).
- **The role is read each time,** so somebody who may no longer import has theirs turned off, away or not.
- **What it changes is an import,** called "HubSpot company changes" or "HubSpot contact changes" in Import history. If nothing changed, nothing is listed. Undo works, and the next check doesn't put back what Undo took away.
- **The values, what HubSpot gave, and how far it looked are saved together or not at all.** A value saved without what HubSpot gave would count as somebody's own from then on.
- **One person keeps an account up to date in a firm** (`start_integration_updates`). A colleague who turns it on is told who does. They take over if the other's connection has gone, if that person may no longer import, or if theirs hasn't finished a check for 7 days.
- **When the connection stops,** they get one notice, which opens HubSpot's page in Integrations, and the switch says so too (`20261228001578_updates_say_when_they_stop.sql`). There's no second notice while it stays stopped, and none when they turned it off or disconnected HubSpot themselves. It carries on by itself once HubSpot is connected again, and an unread notice is then marked read. If HubSpot only fails to answer, the next check starts from the same moment, so nothing is missed.
- **An import is saved some time after its records were read,** and a check may have gone past that moment. So saving one makes everybody's checks of that account look again from when it was read (`integration_updates_look_from`).
- **New companies and contacts are counted, not brought in.** Each check counts those made in HubSpot since they last brought some in, in the stages they chose and not already in Spector. The switch says how many, and so does HubSpot's row in Import. It counts up to 1,000 of each. If HubSpot won't say, the changes still come in and the last count stays.
- **HubSpot is asked what changed since the last check,** and then read only for the records Spector has. Where it would be quicker, or more than 10,000 changed, it reads all of Spector's instead.
- **A detail written another way isn't a change.** Phone numbers, an email's capitals and spacing are compared as Data quality writes them (`sameDetail`), so accepting a formatting fix doesn't stop HubSpot's later changes to that detail.

**The details that differ** (migration `20261228001582_dismiss_a_hubspot_difference.sql`):

- **A HubSpot tab in Data quality,** only in a firm that has brought something in from HubSpot. The switch counts them and opens the tab (`/clients/data-quality?show=hubspot`).
- **A detail is listed when Spector's isn't what HubSpot last gave:** somebody changed or cleared it, an import left Spector's own, or an import from HubSpot was undone. HubSpot isn't asked, so the list is as new as the last check or import.
- **"Use HubSpot's" is an edit like any other,** in the detail's history, with Undo. From then on HubSpot's changes to that detail come in again. "Use HubSpot's for all" does every one shown.
- **"Keep Spector's" takes it off the list for the firm** until either value changes, with Undo. It's kept with both values in `data_quality_dismissals`, as `hubspot:<property>`.
- **Not listed:** a record they can't open or can only view, a property that's archived, and a client who came from two HubSpot companies and has either one's value. Names never are, as nothing from HubSpot renames anyone.
- With 10,000 clients from HubSpot it took 2 seconds on a busy laptop, most of it the access check that every list of clients makes.

**Not built yet, in this order:**

1. One HubSpot list, and owners as people. Both need more access from HubSpot, so everyone who has connected would have to approve it again.
2. Showing the full conflict search in the check, not only exact names.
3. A connection for the whole firm.
4. AI suggesting matches that names miss.

### Zoom, in Calendar and Meetings

**The moment it's for:** nobody pastes a link, and nobody types notes while a client is talking.

- **In the event editor,** the video row gains Zoom. Choosing it makes the link when the event is saved. Moving the event moves the Zoom meeting, and deleting it cancels it. The row stays "Paste a link" for anyone who hasn't connected.
- **It remembers.** If the last client meeting used Zoom, the next one starts that way. Court dates and deadlines never get a link.
- **Bookings from the website** and "Schedule the follow-up" get a link the same way.
- **After the call,** if it was recorded with a transcript, the meeting says "Transcript ready" with one button. Bringing them in without asking is a switch.
- **Consent comes first.** Spector already records consent for each person and purpose (`meeting_consents`). If someone hasn't agreed to transcription, the transcript waits, and the organizer is asked before it's opened or read by AI. State recording rules need a lawyer's reading before this ships.
- **In the meeting,** the transcript sits beside the notes with each speaker matched to a person. Press a line of notes to hear where it was said.
- **AI's part:** a summary in the firm's template, action items with an owner and a date, and a client recap. Each points to its place in the transcript, and each is a suggestion. It skips a client who has declined AI.
- **Never:** a bot that joins the call, or a transcript shown in the client's portal.
- **Later:** live transcripts while the call is on (Zoom charges for these), then Google Meet and Teams transcripts into the same place.

### Google Calendar and Outlook calendar, in Calendar

**The moment it's for:** one calendar to look at, on a phone too.

- **Both ways.** Events made in Spector appear in Google, and Google events appear in Spector.
- **Personal stays personal.** An event from Google is seen only by its owner. Colleagues see Busy. AI and client records don't see it until the owner puts it on a matter.
- **What Google sees.** Google calendars are often shared at home, so the person chooses once: full title, or just "Client meeting". Notes, matter names and the other side never go.
- **Deadlines go out and don't come back.** Moving one in Google doesn't move it here; Spector puts it back and says why.
- **One invitation.** When an event is in Google, only Google sends the invitations, so a client never gets two.
- **AI's part:** a Google event with a client's address on it gets a quiet "Acme v. Lisle?" chip. One press files it.
- **Watch for:** an event bouncing between the two, one changed date in a repeating event, all-day events across time zones, and a guest list too long to copy.

### Gmail and Outlook mail, across Spector

Two steps, because reading mail needs a much heavier approval than sending it.

- **First, sending from your own address.** Invoices, agreements, recaps and letters go out as the lawyer, land in their Sent folder, and replies reach them. Without it, sending works as it does today.
- **Then, reading and filing.**
  - Beside a client: the threads with the people on that record, for the mailbox's owner only. Nothing is copied until it's filed.
  - *File to matter* takes the thread and its attachments. "Always file mail with Jordan here" is offered after the second time, not the first.
  - Filed mail follows the matter's team and its walls. Unfiled mail stays the owner's alone, as the mailbox rule already says.
  - **AI's part:** suggests the matter, finds dates and promises in a thread and offers them as tasks, and drafts a reply into Drafts.
  - Before a draft leaves, Spector points out a recipient who is on the other side of the matter.

### Google Drive, in Docs and on a matter

- **Pick, don't sync.** Google's own file picker opens, and Spector can open only what was picked. This also avoids Google's heaviest review.
- **Bring in a copy** (it becomes a Spector document, with comments and history) or **link it** (it opens in Drive). A copy is the default for documents, a link for everything else.
- **A Google Sheet** can fill Clients through the same import, or become a review table. That is why Sheets isn't a tool of its own.
- **When the Drive file changes** after it was copied, the document says so and offers a comparison. It never replaces your version.
- **Save to Drive** sends a finished document or signed agreement to a folder chosen once for each matter.
- **Shared too widely?** If a file filed to a matter is open to anyone with its link, Spector says so.
- **AI's part:** suggests the matter from the file's name and first page.

### QuickBooks, in Invoices

**The moment it's for:** the bookkeeper stops typing invoices twice.

- **Out only.** Spector is where invoices are made. Finalized invoices, payments, credit notes and refunds go to QuickBooks. Drafts never do.
- **Set up once:** clients matched to customers (the same "need a look" list), then which QuickBooks account holds fees, expenses, operating and trust.
- **Trust money is separate or nothing is sent.** Sending can't be turned on until trust and operating are matched to different accounts.
- **Voided here is voided there.** Nothing is ever deleted in QuickBooks. If the books are closed for that month, the invoice says so and waits.
- **Each invoice shows** "In QuickBooks" with a link, or the reason it isn't.
- **Later:** expenses from QuickBooks, offered as costs on a matter.

### Stripe, in Invoices

Stripe is how clients pay, not a place to read data from. It becomes the real processor behind `PaymentProvider`, which is simulated today, and the firm uses its own Stripe account. The Invoicing owner builds it (M5), directly with Stripe and not through Pipes, because it needs Stripe's own payment events.

- The pay page looks the same. "Test mode" goes away.
- **Trust payments stay off at first.** Card fees must not come out of client money, and a lawyer should confirm how we handle that. Payments for earned fees come first.

### Clio, in Clients and Matters

For firms moving to Spector. It uses HubSpot's screens and adds matters, custom fields, and unbilled time. A firm can run both side by side for a while; Spector only reads. It isn't in WorkOS's list, so it goes in as a custom provider.

### Left out, and why

| Tool | Why |
| --- | --- |
| Slack | Messages does this inside Spector, with the matter's walls |
| DocuSign | Agreements signs documents. Signed files can be uploaded |
| Google Sheets | Part of Google Drive |

These three are off the Integrations screen, and Drive has Sheets' place on the chat box's button. They can return if firms ask.

## What gets built once

- **`integration_connections`:** the member or firm, the tool, what they chose, its state. No keys: WorkOS keeps those, and Spector asks for one when it needs it and never stores or logs it.
- ✅ **`integration_links`:** which outside record is which Spector record. This is what prevents duplicates, stops events bouncing, and makes "From HubSpot" possible. `seen` holds what the tool last gave, for the properties that were brought in and no others.
- ✅ **`integration_updates`:** what each member chose to bring in, whether it's kept up to date, and how the last check went. No client's details are in it, and only its member reads it.
- **Background work** uses the workflow jobs that exist (retries, limits, the recovery list).
- **One set of screens** for Choose, Check and Keep up to date, which each tool fills in.
- **Every table** has row-level security and a test, and every import, filing and disconnect is in the audit log.

## Slices

Each is one pull request (or two), off until its tool is named in `SPECTOR_INTEGRATIONS`.

| # | Slice | At the end, someone can |
| --- | --- | --- |
| 1 | Connect HubSpot | Connect, see the account, disconnect. **Built** |
| 2 | HubSpot into Clients | Choose properties, have new ones made, check, bring clients in, undo it |
| 3 | Zoom links | Make, move and cancel a Zoom meeting from a Spector event |
| 4 | Google Calendar | See one calendar in both places, without exposing either |
| 5 | Zoom transcripts | Open last week's call with its transcript, once everyone has agreed |
| 6 | Google Drive | Bring a file onto a matter, and save a finished one back |
| 7 | Send from your address | Send an invoice as yourself and find it in Sent |
| 8 | QuickBooks | Finalize an invoice and see it in the books |
| 9 | Clio | Move a firm's clients and matters across |
| 10 | Read and file mail | File a thread to a matter with its attachments |
| 11 | Outlook | Do slices 4, 7 and 10 with Microsoft |
| M5 | Stripe | Take a real card payment |

HubSpot goes first because it's half built and fills an empty Spector. Zoom links are next because they need the least and are used every day. AI parts follow each slice, after the plain version works.

**AI stays off on the live site** until the owner turns it on, as everywhere else. No paid run without a yes.

## Before HubSpot is switched on

Part of Slice 2. Turning it on for the live site is the owner's decision.

- ✅ Slice 1 with a real WorkOS account (its Staging environment) and a HubSpot test account, on localhost: connecting, disconnecting, and leaving HubSpot's screen by the browser's Back. WorkOS accepts the made-up `example.com` address, and shows nothing else about the member.
- Still to try: a connection HubSpot has stopped accepting, and refusing on HubSpot's own last screen.
- Name the HubSpot account that is connected. WorkOS doesn't pass on its name, so Slice 2 reads it from HubSpot.
- HubSpot's app is a marketplace app, read-only (companies, contacts and their fields), made with HubSpot's command line tool. Before HubSpot lists it, up to 25 accounts can connect, and only after the owner accepts HubSpot's app policy. Until then only HubSpot's test accounts can.
- The live site needs WorkOS's Production environment, with its own HubSpot entry. That entry's address goes in the HubSpot app, and `<site>/api/integrations/callback` goes in WorkOS.
- ✅ HubSpot's changes keep coming in after a formatting fix. Keep up to date merged without that (#402), and #413 fixed it.
- ✅ A browser spec that connects, brings clients in, keeps them up to date, chooses where the two differ, stops, reconnects and disconnects (`e2e/integrations-hubspot.spec.ts`), with a made-up WorkOS and HubSpot. `SPECTOR_E2E_PORT=3500 pnpm e2e:integrations`, or project `integrations` in the Browser tests workflow. The next tool's spec can use the same set-up.
- Must be done first: a whole run with a real HubSpot test account. Half of it is done (Dec 29, localhost, WorkOS Staging, HubSpot's two sample contacts):
  - ✅ Reading the account and the 295 details it offers for a contact, the check, bringing two people in with two new properties, their page's link back to HubSpot, a second check that adds nobody, turning Keep up to date on, a detail changed in Spector showing on Data quality and "Use HubSpot's", and Undo.
  - It found that two contacts with the same website came in as one client in a firm whose clients are individuals. Fixed (`20261229000102`).
  - Not yet: companies, people at their company, the firm's own properties, and a change made in HubSpot. The test account has none of these. Adding made-up ones needs the owner's yes.
- ✅ Finding who Spector has already takes a moment in a big firm too. Until `integrations/all-of-them` it went through every client for every record: 200 records took 38 seconds among 600 clients on a laptop, so among thousands it would have run past the database's 2 minutes. Three more reads had the same fault, and each took one to four minutes at 1,200 clients: how many are here already, which records the hourly check asks HubSpot about, and "HubSpot has something else" on Data quality. All take under half a second now.
  - The reason, for the next query that reads `integration_links`: straight after a big import the database takes these tables for nearly empty. Joined to clients or people, it reads every one of them again for each link. Look up a list instead (`STILL_HERE` in `hubspot-import.ts`), and time it with a thousand brought in, not ten.
- ✅ Connecting again within 30 seconds of a check that found HubSpot had stopped carries on at once. Before #419 the switch went on saying changes had stopped (#408).
- The timer for checks while nobody has Spector open. The switch says "even while you're away", so it has to be running first. The owner puts `CRON_SECRET` (16 random characters or more) into Vercel, marked sensitive, and a PR adds this to the root `vercel.json`. Vercel's published schema accepts it; it hasn't been deployed. After the deploy, look for a 200 from the route in the logs.

  ```json
  "schedules": {
    "integrations": { "schedule": "*/10 * * * *", "path": "/api/cron/integrations", "requestMethod": "GET" }
  }
  ```

- ✅ A member's connections end when they leave the firm (`lib/integrations/leaving.ts`). If WorkOS can't be reached then, the log says so. The connection stays at WorkOS, and nothing uses it.

## Approvals to start early

These take outside companies time, so they shouldn't wait for the code.

| Tool | What it needs | Known from |
| --- | --- | --- |
| Gmail, reading | Google's review, plus a security assessment every 12 months | Google's documentation |
| Google Calendar | Google's review for sensitive access. No yearly assessment that we know of | Partly confirmed |
| Google Drive | The picked-files access is non-sensitive. All-of-Drive access would need the assessment, so we don't ask for it | Google's documentation |
| Zoom | Its review before other firms can install a published app. Transcripts need the host on a paid plan with cloud recording | Zoom's documentation |
| Outlook | Publisher verification, free. Some firms' admins must approve apps themselves | Microsoft's documentation |
| HubSpot | Its marketplace listing, or a list of allowed accounts | HubSpot's documentation |
| QuickBooks, Clio | Not confirmed. Check before Slices 8 and 9 | |

**Also check at the start of its slice:** Zoom's calls for making meetings and fetching transcripts, whether picking a Drive folder opens the files in it, and what Pipes costs.

**Before real client data:** a contract and security review of WorkOS, because it will hold the keys to firms' tools.

## Done when

- A firm that connects nothing sees no trace of any tool outside the three places in rule 1. A browser test checks this for every module.
- A firm with 400 HubSpot companies goes from Connect to a filled Clients page without reading help, and Undo returns it to where it was.
- Turning off a connection in the tool itself never breaks a page in Spector.
- One firm, or one member, can never use or see another's connection. Database tests check this for each table.
