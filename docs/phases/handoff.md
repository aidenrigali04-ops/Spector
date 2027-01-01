# Hand-off: module owners

Dec 21, 2026; last brought up to date Dec 29, 2026, about 12:30 pm Pacific, by Merge desk. Replaces the Dec 15 hand-off.

This is for the engineers building Spector on their own computers. Each engineer owns one or more **modules** (M0 to M8). An owner finishes every slice on the module's list, one pull request per slice, and coordinates with the other owners through GitHub. This file covers:

- who owns what, what is open right now, and where each module stopped
- every branch with work on it
- how to set up a computer
- how to ship a slice, with GitHub's checks as the gate
- the rules that hold

Read [CLAUDE.md](../../CLAUDE.md) and [docs/PLAN.md](../PLAN.md) first. "The owner" is the person who gave you this link. Ask them which modules are yours, and for any access or decision this file mentions. Names don't go in this repo because it's public, so the owner keeps the list of who holds each module.

## How the work is organized

The product is built as modules, each modeled on a product people already know. Each module has a plan in this folder, split into **slices**. A slice is one pull request that a person can try on its own. Older plans written from the master reference (track D, track F, track O and Phases 3 to 5) still have their own files. Their slices now belong to the modules below; the file names haven't changed.

| Module | Modeled on | Its plans |
| --- | --- | --- |
| **M0. Chat and Verify** (the core under every module) | ChatGPT, Harvey | [d-defensible-core.md](d-defensible-core.md), [f-workflow-foundations.md](f-workflow-foundations.md) |
| **M1. Clients and matters**, with firm operations, intake and firm setup | HubSpot | [m1-clients-and-matters.md](m1-clients-and-matters.md), [o-firm-operations.md](o-firm-operations.md), [phase-1-firm-setup.md](phase-1-firm-setup.md) |
| **M2. Calendar**, with booking from the website | Google Calendar | [m2-calendar.md](m2-calendar.md), [phase-3-client-portal.md](phase-3-client-portal.md) Slice 2 |
| **M3. Messages** | Slack | [m3-messages.md](m3-messages.md), [m3-m5-start-here.md](m3-m5-start-here.md) (its product rules; its setup steps are out of date) |
| **M4. Docs**, with the template library | Google Docs | [m4-docs.md](m4-docs.md), [m4-docs-footnotes.md](m4-docs-footnotes.md), [phase-4-templates.md](phase-4-templates.md) |
| **M5. Invoicing** | Stripe | [m5-invoicing.md](m5-invoicing.md), [m3-m5-start-here.md](m3-m5-start-here.md) |
| **M6. Agreements**, with the client portal's accounts | PandaDoc | [m6-agreements.md](m6-agreements.md), [m6-agreements-next.md](m6-agreements-next.md), [phase-3-client-portal.md](phase-3-client-portal.md) Slices 3 to 5 |
| **M7. Meetings** | Granola | [m7-meetings.md](m7-meetings.md) |
| **M8. Review Tables** | Harvey's review tables | [phase-5-review-tables.md](phase-5-review-tables.md) |
| **S. Site, lawyer directory and claim onboarding** (takes over track S) | Avvo and LinkedIn profiles, with Rankbox's landing page as the bar | [s-site-and-directory.md](s-site-and-directory.md) |
| **C. The connector**: Spector inside ChatGPT, Claude and Cursor | Nothing: it's Spector's own checks, inside other assistants | [its design and roadmap](../superpowers/specs/2026-12-27-spector-connector-design.md), [the review panel's plan](../superpowers/plans/2026-12-28-connector-review-panel.md) |

**Not now:**
- **Paid AI test runs.** The AI slices themselves are open (owner, Dec 28): the AI owner writes the pattern they all follow, and reviews each one (see "AI slices" below). No paid run (owner, Dec 29): a finished AI feature goes on for the live site without one (see "AI is on for the live site" below). `pnpm evals:live` still needs the owner's yes.
- **The Word and Outlook add-ins.** Other integrations are open (owner, Dec 29), in the order of [integrations.md](integrations.md). Members connect their own tools through WorkOS Pipes, which is never used for signing in to Spector. Nothing in a module mentions a tool until someone has connected it.
  - Slice 1 (`integrations/hubspot-connect`, no migration): Connect, the account that's connected, and Disconnect, on HubSpot's page in Integrations. Code: `lib/integrations/` and `api/integrations/callback`. It's off, and HubSpot says "Coming soon", until `WORKOS_API_KEY` and `SPECTOR_INTEGRATIONS=hubspot` are set. Tried for real on localhost (Dec 29); what that turned up is fixed (#355, no migration). What's left before it goes live is in integrations.md, "Before HubSpot is switched on".
  - A member's connections end when they leave the firm, and Slack, DocuSign and Sheets are off the Integrations screen (`integrations/leave-and-tidy`, no migration).
  - Slice 2, part 1 (`integrations/hubspot-into-clients`, no migration): companies and contacts come into Clients at `/clients/imports/hubspot`, with the properties the firm chooses, through the import that exists. How it works and what isn't built yet: integrations.md, "Slice 2, what's built". Still off on the live site.
  - Slice 2, part 2 (`integrations/from-hubspot`, migration `20261228001574_integration_links.sql`, Dec 29): Spector keeps each client's and person's HubSpot id, so the next import finds them after a rename, and their page says "From HubSpot". A table that points at clients or people from another tool belongs in `integration_links`. Still off on the live site, and tried only with made-up data.
  - Slice 2, part 3 (`integrations/keep-up-to-date`, migration `20261228001576_keep_up_to_date.sql`, Dec 29): a switch that brings later changes in HubSpot to the clients and people that came from it, unless someone changed them in Spector. It runs after the Clients page is sent (`after()` in `clients/page.tsx`), and what it changes is an import with Undo. Any new way to import from a tool has to save `integration_links.seen` in the same transaction as the values. Still off on the live site, and tried only with made-up data.
  - Slice 2, part 4 (`integrations/stops-and-waiting`, migration `20261228001578_updates_say_when_they_stop.sql`, Dec 29): one notice when a member's HubSpot connection stops (kind `tool_stopped`), and how many new companies and contacts HubSpot has. A link to a tool's page in Integrations is `toolPath` in `lib/integrations/return.ts`. Still off on the live site.
  - Slice 2, part 5 (`integrations/differences`, migration `20261228001582_dismiss_a_hubspot_difference.sql`, Dec 29): a HubSpot tab in Data quality, for the details that aren't what HubSpot has, with "Use HubSpot's" and "Keep Spector's". It also fixes Keep up to date (#402), which stopped bringing in changes to a detail once its formatting was tidied. A tab whose suggestions are each one edit can use `useEdits` in `components/crm/data-quality-parts.tsx`: taking one or all, with Undo. Still off on the live site.
  - Slice 2, part 6 (`integrations/browser-spec`, no migration, Dec 29): HubSpot from beginning to end in a browser, with a made-up WorkOS and HubSpot (`pnpm e2e:integrations`). Only that project's server has a tool turned on. It found that connecting again within 30 seconds of a stop didn't carry on (#408), which is fixed.
  - Slice 2, part 7 (`integrations/away-checks`, no migration, Dec 29): Keep up to date also checks while nobody has Spector open, through `/api/cron/integrations`, as the member who turned it on. Nothing calls it yet: the timer and `CRON_SECRET` are in integrations.md under "Before HubSpot is switched on". Any scheduled route can check its secret with `fromSchedule` in `server/cron.ts`, as billing's now does.
  - Slice 2, the real run (`integrations/real-run`, migration `20261229000102_import_shared_websites.sql`, Dec 29): the first try with a real HubSpot account, on localhost. Imports of every kind no longer take two people with the same website for one client. A website is matched for organizations only, inside `private.import_facts`. What's still to try is in integrations.md under "Before HubSpot is switched on".
  - Slice 2, part 8 (`integrations/all-of-them`, no migration, Dec 29): any number of companies and contacts come in from one press, one go after another while the page is open. It stops to ask when a name is on the other side of a matter. Still off on the live site.
  - Next: what's left of Slice 2, in the order integrations.md gives ("Not built yet").

**Case Review** ([cr-case-review.md](cr-case-review.md)). The M1 owner has Slices 1 and 2 since Dec 29; what was left of them is three parts, listed at the top of §3 there. Part 1 (the notice of what's kept, and reading a record again) and part 2 (the passage on the page image, printed page numbers) are built, and part 3 (deleting a closed matter's records for good) waits for the owner. Slices 3 to 5 hold the parts that only suit personal injury (chronology, providers, records tracker and bill lines) and wait for the owner; other practice areas come later.

[OPEN-ITEMS.md](../OPEN-ITEMS.md) has the smaller things parked along the way. Each slice adds its own section.

## Right now

**Paused (owner, Dec 29, about 2:30 pm Pacific).** The owner asked for the open pull requests to be finished and for nothing new to be started. It resumes when the owner says so. What was half-built is on its own branch, listed below under "Paused".

Dec 29, about 3:30 pm Pacific, after #278 merged. The newest migration on `main`, and on the live database, was then `20261229000100_case_text.sql`. A new one takes `20261229000101` or later, never a `20261228…` number: ask Merge desk. **Only Merge desk edits this section,** except E1's updates at its end. In a pull request, change your module's own lines under "Where each module stands" and leave this part alone: its tables were making every open pull request conflict with the next. Where it disagrees with a module's own lines below, this one is newer, and `gh pr list` is newer still.

**What's finished goes on (owner, Dec 29).** The owner wants everything that works on for the live site, in every product. Leave something off only if it isn't finished, or needs an account, a key or a decision from the owner. Merging puts it in front of firms: there's no later step that catches a mistake.

**AI is on for the live site.** These thirty-five are on since Dec 29: `docs-read`, `docs-rewrite`, `docs-write`, `docs-draft`, `docs-proofread`, `docs-findings`, `messages-read`, `messages-catch-up`, `messages-search`, `messages-tasks`, `meetings-read`, `meetings-tasks`, `meetings-recap`, `clients-brief`, `clients-log`, `clients-paste`, `clients-follow-up`, `clients-next-step`, `docs-fill`, `docs-translate`, `docs-hand-on`, `agreements-reword`, `agreements-write`, `agreements-proofread`, `clients-filters`, `clients-cleanup`, `docs-comments`, `invoices-prebill`, `agreements-improve`, `agreements-fill`, `invoices-time`, `calendar-create`, `agreements-draft`, `invoices-narratives`, `calendar-prep`. Chat, and Spector beside an agreement, were on already.

- A change to one of them reaches firms as soon as it merges.
- A new one still gets a name of its own in `lib/ai-features.ts`, so it can be turned off alone. Say its name in the pull request, and say when it's ready to go on. Merge desk adds the name to `SPECTOR_AI_FEATURES` in Vercel just before the merge, so the merge's own deploy turns it on.
- **AI use on a client:** Declined stops every AI feature for that client. "Not on file" doesn't: Spector may read their files until somebody chooses Declined (#368 made the page say so). Every check goes through `server/ai/consent.ts`. It's asked before each scanned page of a record is read, in the connector, before a matter is opened or named, a draft is written or a text is checked, and in chat (#411), for its answers, what it recalls, its cards and its citation checks. `server/ai/model-callers.test.ts` lists every file that gets a model and how it follows the choice: a new one fails until it's listed.
- **What a person types goes by the same choice (#433).** `runAiFeature` takes `typed`, and it's required: give it what was typed for the run, or null with a comment when there's nowhere to type. A run that names a client who declined stops before any model, and says who. Text already on file under another client is read, whoever it mentions. The rule in full is number 6 in [ai-slices.md](ai-slices.md).
- They haven't been tried on the real model as features: their tests run on recorded replies. So the slow, empty, failed and out-of-budget states have to be right.
- All AI on the live site shares one spend cap, chat included, and stops when it's used up. Raising it is the owner's decision. Keep each call as small as the job allows.
- **Test a panel with the real cards.** The panel beside an agreement crashed on the live site because its tests put a stand-in where the chat's answer cards go (#358). Outside `AppFrame`, those cards need a `PreviewContext`.

**Two green pull requests can still break `main`.** #352 and #356 each passed their checks, and together they didn't build, so the live site couldn't be updated until #360. Checks run against `main` as it was when they started. So once `main` has moved, merge it into your branch and run `pnpm typecheck` before you mark the pull request Ready. Merge desk checks the two together before merging as well.

**A blank an AI feature leaves has to stop a send.** In Agreements that's `[NEEDED: …]`, and nothing else. Rewording once left "[number of days]", which the send check didn't count, and a clause taken from the library brought a variable's name as plain words (#400, #396). When you build or review a feature that writes, look at what its blanks look like against what stops a send (`packages/core/src/agreements/stand-ins.ts`).

**A description never says more was done than its record shows.** Review found that Invoicing's descriptions could say "filed" or "sent" for something still to do, or done by the other side (#418). A feature that writes about what somebody did needs a test for both: the act that hasn't happened yet, and the act that was someone else's.

**An amount read out of words is wrong until the code is certain of it.** Review of an invoice from words (#432) found "$5 thousand" read as $5, a credit added as a charge, a retainer billed as a fee, and "net 30" read as $30, each after its own tests had passed. For money, test with a wrong reply from the model, and try multiples, "each", "less", credits, retainers, lists after "leave out", and numbers that aren't money. What the code can't read for certain is left off, and the page says so.

**Ask for more than there is.** Records are read fifty pages at a time, whatever the file has. A change to the page numbers passed every check and lost them for any file shorter than that, and only a browser run found it (#435). When a loop's range changes, test the last batch.

**A new database function is granted to members, and refuses inside.** On the live Postgres version, calling a function without the right to it once crashed the database server. So the server's own functions start by refusing anyone who isn't the server, as in `20261207500000_refuse_inside_record_work.sql`, and `rls.test.ts` fails on one that's closed by a missing grant.

**Every AI pull request adds to the same five lists:** `lib/ai-features.ts`, `lib/ai-purposes.ts`, and in `packages/brain`, `features/index.ts`, `features/VERSIONS.md` and `worklog/purposes.ts`. Two that are open together will conflict there. Keep both sides, and merge `main` in once, just before your last browser run.

**Merged since the last update (after #420).** All of it is live.

- **AI and a client's choice:** what's typed in any product's AI box goes by it (#433), and so do Draft with AI's library (#431), the clause library and an agreement's template (#430), and the files a chat keeps (#425).
- **Agreements AI,** part 6: a whole agreement from the lawyer's own words, from the firm's closest template first (#422). All six parts are done.
- **Calendar AI,** part 4 of 7: a prep brief for a hearing, a deposition, a meeting or a consultation, each point linked to its record (#428).
- **Invoicing AI:** better words for a draft's time lines and for one time entry, to use or leave (#424). Only words change.
- **Records:** somebody can type in a page nobody could read, and everything that uses it says a person typed it (#429, `20261228001584`). A citation gives the number printed on the page beside the file's own (#435, `20261228001587`). A quote is found when a line breaks one of its words in two (#426).
- **Review Tables AI,** part 1: Fill with Spector asks one question of a table's documents, and suggests an answer beside its passage, to accept, change or dismiss (#436, `20261228001588`). **Its switch, `tables-fill`, is off** until the owner has decided on the AI limit: each document is read whole, five a press.
- **Our own copy of the court opinions:** the tables, the loader, and Research and the treatment check reading it before CourtListener (#278, `20261229000100`). It's empty, so nothing has changed for a firm yet: it waits for the owner's second database (`SPECTOR_CASE_TEXT_DATABASE_URL`), then the load.
- **Clients AI:** "Tidy with Spector" comes back once the notes it wouldn't read are changed (#437).
- **Integrations:** an import no longer takes two people with the same website for one client (`20261229000102`), found by the first real HubSpot run. This changes file imports on the live site too. HubSpot is still off there.
- **Integrations:** everyone in HubSpot comes in from one press, one group after another while the page is open, with one Undo for all of them. Four slow queries are fixed for a big firm (#434). HubSpot is still off on the live site.
- **E1:** the hand-off for chat's changes on a confirm card (#438), below.

**Merged earlier on Dec 29 (after #407).** All of it is live.

- **Agreements AI:** a draft's loose ends, which are terms nobody defined, amounts and dates that disagree, and references that lead nowhere (#409). And filling a draft's blanks from the firm's records, with where each value came from, never a signature or anything the signer fills in (#415).
- **Chat** follows AI use on the client's page (#411).
- **Docs AI:** Smart fill lists each blank once in a long document, and gets past a paragraph with more than 60 (#417).
- **Shared components:** sheets and dialogs give the keyboard back to what opened them (#412). Nothing to do in your own screens.
- **Integrations:** a HubSpot tab in Data quality, to choose between two values that differ (#413, `20261228001582`). Connecting again right after a stop works at once, and HubSpot has its own browser tests, against a made-up HubSpot: project `integrations` (#419). Keep up to date can also check while nobody has Spector open (#421), but nothing calls it until the owner says so. HubSpot is still off on the live site.
- **Case Review,** part 1: a notice of what Spector keeps before a firm's first upload, and Try again on a record, which also reads the pages left unread (#416, `20261228001583`). Part 2: a cited passage is marked on the page's image, with the number printed on the page (#423).
- **Invoicing AI:** Spector writes the descriptions for time from a person's own day (#418). It never fills in hours.
- **Calendar AI,** part 1 of 7: a line typed as an event's title fills in the form, and nothing is saved before Save (#420).

**Merged earlier on Dec 29 (after #402).** All of it is live. The AI planned for Docs and for Clients is complete.

- **Docs AI:** Spector on a document's comments (#405): a reply drafted into the box, the change a comment asks for as a suggestion, and what's still open in the comments.
- **Agreements AI:** proofread a draft before it goes out (#403).
- **Clients AI:** filters from words, on the lists of clients, people and matters, and a Cleanup tab in Data quality, where a person accepts each proposal (#404).
- **Invoicing:** a draft beside the billing terms its client signed (#401), and time from the person's own day, by code (#407, `20261228001580`).
- **Records and the connector** follow AI use on the client's page (#410). A new file that gets a model has to be listed in `server/ai/model-callers.test.ts`.
- **Integrations:** a notice when keeping up to date with HubSpot stops, and how many are new there (#408, `20261228001578`). Off on the live site.

**Merged earlier on Dec 29 (after #395).** All of it is live.

- **Docs AI:** hand work on from a document (#399). Tasks, dates, time, a message or an agreement come back as cards, eight at most, and nothing is made until one is confirmed.
- **Agreements AI:** Spector finds the firm's own clause for a draft, or writes one (#396). A blank left as plain words now stops a send (#400).
- **Clients AI:** a follow-up email, which opens in the person's own mail app, and the next step on a stalled matter (#392). Spector sends nothing.
- **Invoicing:** a draft is checked against the rest of the file before it goes out (#397). It's all code, so it also runs for a client who declined AI. The acceptance list is done, each row with its test (#394), which finishes Slice 7 but for a VoiceOver pass by a person.
- **Integrations:** what came in from HubSpot can be kept up to date (#402, `20261228001576`). Off on the live site, and tried only with made-up data.

**Merged earlier on Dec 29 (after #382).** All of it is live.

- **Docs AI:** Smart fill, which fills a document's blanks from the firm's records (#389), and Translate document, into a new document in one of 18 languages (#393).
- **Agreements AI:** what's selected in a draft is reworded (#386). An agreement that still has a "[NEEDED: …]" blank can't be sent, whoever wrote it.
- **Clients AI:** Create client, Create person and Import start from a pasted signature, letter or list (#383).
- **Invoicing:** sales tax (#384, `20261228001573`), the firm's logo and colors on bills, emails and payment pages (#388), and every Invoicing page on a phone (#390).
- **Clients:** undoing an import gives its clients' names back, so the same file can come in again (#395, `20261228001575`). Restoring a client can now be refused with `name_taken`.
- **Integrations:** up to 2,000 new clients from HubSpot at a time (#387), and each one's HubSpot id is kept, so a rename doesn't make it twice (#391, `20261228001574`). Both are off on the live site.

**A browser run counts for the specs it ran.** Before you give a run as proof, check that it ran the specs of the screens you changed, and that it ran on your newest commit. The `acceptance` project isn't a test of a client's or a person's page: those are `local-client-details`, `local-client-brief` and `local-merge`.

**Merged earlier on Dec 29 (after #367).** All of it is live.

- **Docs AI:** Proofread reads a whole document for spelling and grammar (#373). Ask Spector's panel also lists a document's defined terms, its dates, and what changed since an earlier version (#379), and checks its amounts, dates, times and names against the firm's records (#382). Code does the comparing, not the model.
- **Clients AI:** Log from notes, which writes a call or a meeting out of rough notes, with tasks and changes to accept (#371).
- **Agreements:** a retainer can be asked for in an agreement, and the request goes out when everyone has signed (#374, `20261228001568`).
- **Invoicing:** the firm's expense types and flat fees (#375, `20261228001567`), and task and activity codes on time (#380, `20261228001570`).
- **Clients:** the conflict search and large imports are much faster (#378, `20261228001572`): 250 new clients into a firm with 4,000 names took 130 seconds and now take 4. About 5,000 at once is the most that fits in the time limit. Past that nothing is saved, and it says to split the file.
- **Tests:** two that failed at random no longer do. The facts test waits for the clock to tick (#381), and the scheduled jobs stand still while database tests run (#377).

**Merged earlier on Dec 29 (after #363).** All of it is live.

- **Docs AI:** Draft with AI writes a whole document from an outline the person edits (#353), and puts in the firm's own clauses and templates word for word (#370). The library goes by clients' AI choices, and so does what's typed in any product's AI box. Download, Print and Share say so before a draft nobody has read goes out.
- **Clients AI:** the Spector brief on a client and a matter (#361).
- **Agreements:** a fee table in an agreement, a template or a clause, with its total worked out from its rows (#369). A client can be asked for a retainer as an agreement is signed (#374, `20261228001568`).
- **Invoicing:** the firm's settings page (#364, `20261228001566`): numbering, terms, rounding of time, reminders, and what an invoice says.
- **Imports:** two people who share a phone number stay two people, and a large file is much faster (#362, `20261228001565`).
- **Verify:** a word-for-word quote that holds square brackets, like an agreement's unfilled blank, is no longer marked Mismatch (#365). Answers saved before keep their old mark.
- **Integrations:** HubSpot's companies and contacts can come into Clients (#367), off on the live site. A leaving member's connections end (#366).

**Merged before that on Dec 29 (after #343).** All of it is live.

- **Agreements:** the AI panel no longer crashes on an answer that quotes the agreement. A quote selects its words on the page, and a case opens its check in the panel (#358).
- **The Viewer level is on:** what leaves the firm and money (#342, `20261228001559`), messages and chat (#347, `20261228001560`), and sharing a matter or a client to view (#352, `20261228001562`). When somebody can now only view a matter, their open tasks on it are offered to a colleague who works on it. A viewer can ask to work on it.
- **Docs AI:** Help me write at the cursor (#340), and a change in one's own words (#349).
- **Meetings AI,** from the typed notes: ask, summary, tasks and the client's recap (#345).
- **Messages AI:** an answer from the messages alone can be shared, and Spector can be asked where you can't post (#354).
- **Invoicing:** billing on Clients' pages (#344), matter budgets (#350, `20261228001561`), and retainer requests, paid into trust (#356, `20261228001563`). A payment can now be on a request instead of an invoice, so anything that reads payments has to allow for an empty `invoice_id`.
- **Meetings:** a meeting's link can be posted to its matter's or client's channel (#357), and people log their own time from it (#363).
- **Integrations:** connecting your own HubSpot, off on the live site (#348, #355).
- **Site:** what Spector's LEDES files do and don't have (#351).

**Uploaded case records on the live site:** the verify service only opens files from the addresses in `SPECTOR_STORAGE_ORIGINS`. It wasn't set in Vercel, so every upload would have been refused. It's set since Dec 29. Nobody has uploaded a record there yet, so the first one is worth watching.

**Open pull requests:**

| PR | What it brings | Migration | Waits on |
| --- | --- | --- | --- |
| #432 | Invoicing AI: an invoice from words (`invoices-draft`) | None | Parked as a draft until the resume. It reads most amounts right, and what comes after one still isn't held to the same rule as what comes before: "The filing fee was $400, so keep it off the bill" charges $400 when the model's reply is wrong. The list and the way to close it are in its description. Then a yes from the AI owner and Merge desk |

**Migration numbers already given out:** none are waiting. The next free one is `20261229000101`. Anything numbered `20261228…` that isn't on `main` yet has to be renamed after it. The live database takes them in number order, so when a later one is ready first, ask Merge desk to swap.

**A test whose rows need an order gives each row its own time.** PGlite's clock ticks in milliseconds, so rows saved one after another can share one, and then which comes first is chance. Some tables set `created_at` themselves and ignore the one they're given (`matter_facts` does): there, wait for the clock to tick between rows.

**Paused, with no pull request.** Each branch is pushed. Take `main` in before going on with one.

| Module | What | Branch | Where it stops |
| --- | --- | --- | --- |
| AI owner | Calendar AI: "My week" (`calendar-week`) | `calendar/my-week` | Code works out a person's deadlines, double bookings, nearly full days and open tasks, and reads them. No button, panel or AI call yet, and the read has no test. What's left is under item 6 in `m2-calendar.md` on that branch |
| M3 | Review Tables: Fill with Spector, part 2: a document's row, and every empty cell | `review-tables/fill-rest` | Both work, with unit tests. The browser test is written and hasn't been run, and there are no docs. It's built on #436 as it was before its last changes, so update it first. Two notes from review go in with it: a number cell drops its unit, and "ten days and thirty days for other defaults" is left out when it could be kept |
| M5 | Invoicing AI, Slice 6f: reminder drafts for late invoices (`invoices-collections`) | `invoices/slice6f-reminders` | The call and its checks are there. No read of the invoice's facts, route, Send dialog, recordings or eval cases yet |

**Not started:**

- **M5,** after the reminder drafts: billing answers in chat.
- **AI owner,** after "My week": Calendar's parts 2, 3 and 5 ([m2-calendar.md](m2-calendar.md)). Later, a mark in a document that links a statement to the exact passage of a record, the Defense Report for a draft, and a side-by-side with Gemini in Google Docs.
- **M1:** a source for a typed-in fact, which has a design and no code, and an undo of a bulk change that puts back what it can.
- **M3:** a mark on a record's citation in an answer about messages (`record.mark` in `packages/core/src/messages/spector.ts`), and test cases for lengths of time in a plan for a new agreement ("a half year", "one and a half years").
- **A small fix for anyone:** `packages/db/test/agreement-access-codes.test.ts` can fail by chance. It checks that the log never holds the access code, by looking for "ab12", and a random id can have those four characters. Run the job again when it does. The fix is to look only at the details, or for the whole code.
- **Case Review,** the rest: deleting a closed matter's records for good waits for the owner's decision. Slices 3 to 5 are held until the owner says.
- **The connector:** the review panel, `find_authorities` and the demo test (see its section below).

**Paid AI tests: none (owner, Dec 29).** None has run, and nothing waits for one. Don't ask for one. The cases are written, so if an answer turns out poor on the live site, this is what it costs to measure that feature. Costs are estimates.

| Test | Cases | About |
| --- | --- | --- |
| `docs-read` | 44 | $0.70 |
| `docs-rewrite` | 29 | $0.45 |
| `docs-write` | 18 | $0.25 |
| `docs-draft` | 22 | $0.35 |
| `docs-proofread` | 16 | $0.20 |
| `docs-findings` | 18 | $0.30 |
| `docs-records` | 14 | $0.30 |
| `docs-fill` | 15 | $0.30 |
| `docs-translate` | 14 | $0.20 |
| `docs-hand-on` | 21 | $0.35 |
| `docs-comments` | 13 | Not worked out |
| `clients-brief`, `clients-log`, `clients-paste`, `clients-follow-up`, `clients-next-step`, `clients-filters`, `clients-cleanup` | 85 | Not worked out |
| `agreements-reword`, `agreements-write`, `agreements-proofread`, `agreements-improve`, `agreements-fill`, `agreements-draft` | 68 | Not worked out |
| `invoices-prebill`, `invoices-time`, `invoices-narratives` | 56 | Not worked out |
| `calendar-create`, `calendar-prep` | 34 | Not worked out |
| `messages-read`, `messages-catch-up`, `messages-search`, `messages-tasks` | 51 | $0.85 |
| `meetings-read`, `meetings-tasks`, `meetings-recap` | 35 | $0.56 |

### E1's updates

E1 updates this same file. Each of E1's updates starts with "E1" and its date, so everyone can tell whose it is, and the newest goes first:

> **"E1", Dec 29:** what changed, its pull request or branch, and what's next.

**Check the date first.** An update from E1 that isn't dated today may be out of date. Look at `gh pr list` and `main` before you rely on it.

**"E1", Dec 29: chat changes on a confirm card are finished. Don't build any of this again.** Everything below is merged and on the live site. No migration was needed for any of it.

What's done:

- **Chat reads every section** on the clients and matters a question is about (#246).
- **Chat offers five kinds of change, each on a card, and nothing changes until someone presses Confirm:** moving an event (#248), an edit to a document as a tracked suggestion and a change to an agreement's draft (#260), a field on a client or matter (#274), and an unsent draft in a firm channel (#280). Sending an invoice or a message stays a person's own click (owner).
- **The fields chat can change** are a client's email, phone, address, website, industry and status, and a matter's jurisdiction and fee terms. The answer names them correctly (#296).
- **The answer's words match the card.** With a card it says nothing has changed yet and to confirm below. With no card it says so and why, for example that no single client was found (#283, #292). It waits up to six seconds to learn which before it writes.
- **A reopened chat says where a card was** (#290). Cards aren't stored. The message keeps a mark, `changeOffered`, in its stored content, and the thread shows one line asking the reader to ask again if they didn't confirm.
- **Fixes from trying it on the live site:** the composer and the note (#272), the time zone of a moved event (#277), the words on a draft's card (#282).
- **Eval cases for all five proposers** (#283, #285): 31 cases in `packages/evals/datasets/changes.seed.jsonl`, 20 that should offer a change and 11 that shouldn't. They're built and confirmed by `packages/evals/scripts/build-datasets.ts` (`-- --changes`), so change the builder and not the file. The live run got 31 of 31 on Dec 28 for under one cent. To run it again: `pnpm --filter @spector/evals evals:changes`, which spends money and needs the owner's yes.

Each of these was tried on the live site after its merge and worked.

Where the code is: the proposers in `packages/brain/src/conversation/propose-changes.ts`, the cards and the note in `apps/web/src/server/chat/change-proposals.ts`, the turn in `apps/web/src/lib/chat-server.ts`, the fixed words in `apps/web/src/lib/change-copy.ts`.

What's still open, all of it in OPEN-ITEMS under "From chat changes with a confirm card":

- No gate is set on the 31 cases. That's the owner's to decide.
- The note that tells the model whether a card is shown has tests but no eval cases.
- Invoices have no card. They stay with the chat box's shortcut (owner).

Left on the live site's test firm from the trials: one engagement letter with a new name ending in "2027", and one unsent draft in a firm channel. The 17 chats used for the trials have been deleted.

Next for E1: nothing is in progress on chat changes. Ask the owner before starting anything here.

## Where each module stands

Last brought up to date on Dec 29 by Merge desk, after #421 merged. What's open and what's next is under "Right now" above; this part says what each module holds and what the next person needs to know. Unfinished work is on the 🌿 branches and 🔄 pull requests below, each with what's left to do. The table of [PLAN.md §6](../PLAN.md) has the module-level done-when for each one.

**At a glance (Dec 29):**

| Module | Status | Next |
| --- | --- | --- |
| **M0. Chat and Verify** | ✅ D1 to D8, F1 to F3, the chat box, Research's case search, the case index, the new look, and chat reading the firm's records and offering changes on a card | Nothing open. Our own copy of the opinions (#278) is merged and empty: it waits for the owner's second database, then the load |
| **M1. Clients and matters** | ✅ Every slice merged, the AI one too (on for the live site), with O1 to O7 and Firm setup 1 to 5, the Viewer level included | Nothing open. The M1 owner session is on Case Review and records |
| **M2. Calendar** | ✅ Every slice merged, and parts 1, 4 and 7 of its AI: an event typed in words, and the prep brief of a hearing or a meeting | AI parts 6, 2, 3 and 5 (the AI owner) |
| **M3. Messages** | ✅ Slices 1 to 5 (live channels; the composer; threads, direct messages, Activity, Later and tasks; search, history and holds; channels and the sidebar), 6 (AI, on for the live site since Dec 29) and 7 (acceptance) | Nothing unfinished |
| **M4. Docs** | ✅ Every slice merged. The AI one, all on for the live site: Ask and Summarize, the selection menu, the firm's records, Help me write, changes in one's own words, Draft with AI, Proofread, findings, the check against the records, Smart fill, Translate, hand work on, and comments | Later: a mark that links a statement to a record's exact passage, and the Defense Report for a draft (the AI owner) |
| **M5. Invoicing** | ✅ Slices 1 to 4, 5a (billing runs), 5b (the Overview, exports, Clients' pages), 5c (matter budgets, retainer requests) and 5d (settings, lists, codes, sales tax) merged, 7 (letterhead, phones, acceptance), and of 6: the pre-bill check, the signed agreement's terms (AI, on for the live site), and time from your day with its descriptions (AI, on for the live site) | The rest of 6 (AI): narrative cleanup, an invoice from words, collections drafts, billing answers in chat. Email needs a mail provider. |
| **M6. Agreements and the portal** | ✅ Slices 1 to 29, the client portal, and of AI in Agreements: reword, a clause, proofread, a draft's loose ends, and filling the blanks (on for the live site) | A whole agreement from a description (the M3 owner session) |
| **M7. Meetings** | ✅ Slices 1 to 5, R1 to R5, and AI from the typed notes (on for the live site since Dec 29) | Transcription and Zoom wait for the owner |
| **M8. Review Tables** | ✅ Every slice merged | Nothing open |
| **S. Site and directory** | ✅ S1 to S28 merged | About waits for the owner. |
| **C. The connector** | ✅ Live: checks, a matter's context, first drafts and Word files, from inside ChatGPT, Claude and Cursor | The review panel, `find_authorities`, the demo test |

Open issues: #221, #184, #151, #145.

**AI slices (owner, Dec 28: open).** The live site already has its model key, live chat and a spend cap. The AI owner writes the shared pattern in Docs' Slice 8 and reviews every other one. To go faster, each module's owner builds its own: the AI owner 1, 5 and 7, the M1 owner 2, the M3 owner 3, 4 and 6, the M5 owner 8. One or more pull requests each:

1. Docs, Slice 8: AI in Docs ([m4-docs.md](m4-docs.md))
2. Clients, Slice 6: AI in Clients ([m1-clients-and-matters.md](m1-clients-and-matters.md)), after M1's stack
3. Meetings: a summary, proposed tasks and a follow-up draft from the typed notes, and asking Spector about a meeting ([m7-meetings.md](m7-meetings.md)), after R4
4. Messages, Slice 6: AI in Messages ([m3-messages.md](m3-messages.md))
5. Calendar: the items under "Skipped for now: needs a live AI model" ([m2-calendar.md](m2-calendar.md))
6. Agreements: filling in, improving and adding clauses, as edits you keep or undo ([m6-agreements-next.md](m6-agreements-next.md))
7. Review Tables: AI fills a cell as an unapproved suggestion ([phase-5-review-tables.md](phase-5-review-tables.md))
8. Invoicing, Slice 6: AI in Invoicing ([m5-invoicing.md](m5-invoicing.md)), after Slice 5

**What AI in a product reads and does (owner, Dec 28).** It isn't limited to the page it's on. To finish what a lawyer asks for, it reads what the job needs from the whole firm: the client and its people, the matter and its facts, agreements and their terms, documents, records, dates, meetings, notes, tasks and invoices. The AI owner writes that reading part once, starting from chat's (`apps/web/src/server/chat/firm-context.ts`), and every product uses it.

- **The rules don't change.** It reads as the person asking, so walls, limited matters and who sees billing all hold. A client's no to AI use holds for every client whose records are read. Each statement links to its record. A fact that isn't on file is a marked blank, and no case or citation is ever made up. It proposes, and a person accepts: nothing is sent, posted or saved elsewhere by itself.
- **Docs** does what a lawyer would expect of Gemini in Google Docs (whole drafts, new content in place, spelling and grammar, rewriting, summaries, asking in your own words, @ to bring in a file, client or matter), and then more, because the products are connected. It starts from the matter's file, writes with the firm's own clauses and templates, checks a draft against the agreement, invoice and calendar, and hands work on (a date, a task, an agreement, a time entry, a message) on a card to confirm. In order: Task 37, the firm's records, Help me write (39), Draft with AI (40), Proofread, findings (38), Smart fill, Translate (41), then a side-by-side with Gemini.
- **Messages:** asking in a conversation reads the firm's records too. Such an answer goes only to the person who asked, and can't be shared from there. Summaries and Catch me up stay about the messages.
- **Agreements** (right after Docs' writing tasks) does the same for an agreement that's still a draft, from the panel beside it:
  1. Fill it in: the variables and other blanks, from the client, the matter and the rest of the records. Each value shows where it came from. If two records disagree, it asks; if nothing is on file, the blank stays and is listed.
  2. **It never fills in** signatures, initials, the date someone signs, a signer's own fields, the consent to sign electronically or access codes, and it never approves or sends.
  3. Improve it: undefined terms, dates and amounts that disagree, broken cross-references, and clauses the firm's template has that this one lacks, each with a fix to keep or undo.
  4. Add or change a clause, from the firm's clause library first. Spelling and grammar, as in Docs. A whole agreement from words, from the firm's template first.

  Every change goes through the action list, as a button does. A sent agreement stays locked. The client reads this text, so nothing from a private note, another client or the firm's strategy goes into it.
- **Invoicing** (after Slice 5), in this order:
  1. The pre-bill check: a draft's lines against the signed agreement and fee terms (rates, caps, flat fees, expense limits), the calendar, the budget and closed matters. Code finds duplicates and wrong rates; the model reads only terms and narratives.
  2. Time suggestions from the person's own day. Hours come only from something measured (an event, a meeting, a timer), and are left empty otherwise.
  3. Narrative cleanup, which never changes hours, dates or rates.
  4. An invoice from words, always as a draft.
  5. Collections drafts, with no interest or late fee unless the agreement has one.
  6. Billing answers in chat.

  Every amount comes from the database, never from the model. It never finalizes, sends, records a payment, credits, refunds or touches trust money. It works on one matter at a time, and nothing a client reads carries an internal note.

Transcription, recording, Zoom, Gmail and Outlook still wait: they need other providers.

**Key:** ✅ merged · 🔄 open pull request · 🌿 branch with work, no pull request yet (a few are still only on the owner's computer; those say so) · ⬜ not started · 🔒 waits on something

**Who's on what (Dec 29).** A session that finishes its own list takes the next unowned work. What each one is on this minute is under "Right now".

- **The M1 owner session** (it also took over the M6 owner session's list): Case Review. Clients and its AI are finished.
- **The M3 owner session** (Messages and Meetings, both finished): AI in Agreements. Agreements' fee tables and retainers are done.
- **The M5 owner session:** the rest of Invoicing's Slice 6, its AI. Slice 7 is finished.
- **The AI owner session:** the rest of Calendar's AI, then Review Tables'. Docs' AI is live. It reviews every other module's AI pull request.
- **The connector** is built by a session of its own. Ask the owner before you start on it.
- **Merge desk:** merges ready pull requests, pushes their migrations, checks the live site after each, and keeps this file.
- **Finished:** the client onboarding session (all seven parts of the portal redesign), the S owner (S1 to S28), and M2, M6 and M8 apart from their AI slices.
- **Case Review:** the M1 owner session, since Dec 29. The notice, Try again and the mark on the page's image are live. Typing in a page nobody could read is live (#429, `20261228001584`): search, chat, the reviews and the review tables use the text, and each says that a person typed it. The number printed on a page is built (`20261228001587`, `records/printed-page`): it's kept with the page and follows the file's page in every citation, "p. 4 (printed p. 12)". `printedMark` in `packages/core/src/record-page.ts` writes it, and nothing else should. Next, one pull request each: a source for a fact typed in by hand, and an undo of a bulk change that puts back what it can. The rest is held (see "Right now").
- **Waits for the owner:** see "Questions for the owner" at the end.

### M0. Chat and Verify

- ✅ Chat, cite-check, recall, client context, records and evidence spans, and the composer's tabs (PRs #1 to #111)
- ✅ D1: a chat keeps the client or matter it was started from (#117). Its gaps are in OPEN-ITEMS under "Client chats (D1)": a client chat isn't shared, filed, recalled or offered in the @ picker yet, and reads no client context yet.
- ✅ D2: an approval goes stale when its fact changes (#116)
- ✅ D3: low-confidence scans can't reach Verified (#149). Its open items are in OPEN-ITEMS under "From D, Slice 3".
- ✅ D4: fact history (#153). Its open items are in OPEN-ITEMS under "From D, Slice 4".
- ✅ D5: every page accounted for (#154, migration `20261224004700_record_reviews.sql`; the older `review/d5-every-page` was carried into it). Its open items are in OPEN-ITEMS under "From D, Slice 5".
- ✅ D6: open the exact passage (#155, migration `20261224004800_evidence_spans.sql`). Its open items are in OPEN-ITEMS under "From D, Slice 6".
- ✅ D7: portable citations (#156, no migration). Its open items are in OPEN-ITEMS under "From D, Slice 7".
- ✅ D8: acceptance (#157, no migration): the five review-focus cases as release tests, and the walk as Dana, Sam and Priya in [d-defensible-core.md](d-defensible-core.md). Its open items are in OPEN-ITEMS under "From D, Slice 8".
- ✅ F1: scoped readers (#190, no migration). Off unless `SPECTOR_WORKFLOW_READERS=true`; nothing calls them until F2. What was built is in [f-workflow-foundations.md](f-workflow-foundations.md), "Slice 1: built"; its open items are in OPEN-ITEMS under "From F, Slice 1".
- ✅ F2: review once, commit once (#191, migration `20261224005800_workflow_review.sql`). Off unless `SPECTOR_WORKFLOW_REVIEW=true`. What was built is in [f-workflow-foundations.md](f-workflow-foundations.md), "Slice 2: built"; its open items are in OPEN-ITEMS under "From F, Slice 2".
- ✅ F3: durable events and resume (#193, migration `20261224005900_workflow_events.sql`). The recovery list is off unless `SPECTOR_WORKFLOW_EVENTS=true`; no product has a consumer or a schedule yet. What was built is in [f-workflow-foundations.md](f-workflow-foundations.md), "Slice 3: built"; its open items are in OPEN-ITEMS under "From F, Slice 3".
- ✅ The chat box, "The glide" with smart chips (#208, no migration): names, files, dates, cases and apps turn into chips as they're typed, and the button follows the sentence. Home's setup section is gone with it. What was built and what was decided is in [m0-chat-box.md](m0-chat-box.md); its open items are in OPEN-ITEMS under "From M0, the chat box".
- ✅ Fixes from a lawyer's walkthrough of the chat (#215, no migration): each case in a "case: point" list is checked against its own point; Research writes an answer again with less thinking when it runs out of room, and says so after 270 seconds with no reply; a long chat keeps its first message in view. The Thorough composer's effort went from `max` to `xhigh`, same model.
- ✅ Emails and letters written from the file they name (#210, no migration): a text says which documents it was written from, and its quotations are looked for in them. A question sent with a document is answered as before. What was built is in [m0-chat-box.md](m0-chat-box.md), "Writing from a file".
- ✅ Chat and Research, Dec 25 to 27 (#232 to #242; one migration, `20261224013000_work_log_research_search.sql`, for the work log's new purpose). A Research turn now searches case law on CourtListener first (in the state's own courts when the question is about one), reads the first four opinions found, cites only what was found, and says so when a limit stopped the search; a case it names that wasn't found is marked by code. An answer's citation checks carry into the next question, general answers give the authority behind each rule and the dates of a time limit, chat answers run at `high` effort at most, and a finished answer is kept when a later step fails. Prompt versions are in `packages/brain/src/conversation/VERSIONS.md`; open items in OPEN-ITEMS.
- ✅ The app's new look (#244, no migration): light by default, the measured reference in `docs/design/ui-reference-claude-perplexity.md`, questions as right-aligned bubbles, answers in the serif, and a smaller Home. The rules are in `docs/UI-PLAN.md`.
- ✅ The plus menu (#245, no migration): one round plus button replaces the Ask, Check, Write, Do slider in the chat box. It adds files, photos, records, matters, dates and apps, and lists what Spector does under the same four headings.
- ✅ Chat reads the firm's records on the clients and matters a question is about (#246, no migration), and proposes moving an event on a confirm card (#248, no migration).
- ✅ A shared chat stays behind the walls of what it read (#250, `20261228000001_shared_chat_reads.sql`): each answer records the clients and matters its firm lines were of (`conversation_reads`) before it is given, and a member reads a chat shared with them only while they can read all of them. Lines that can't be recorded are left out of the answer.
- ✅ Chat offers changes on a card, and nothing changes until someone presses Confirm: moving an event (#248), an edit to a document as a tracked suggestion, a change to an agreement's draft (#260), a field on a client or matter (#274), and an unsent draft in a firm channel (#280). Fixes from trying them on the live site: #272, #277, #282, #283, #285, #290, #292, #296. Cards aren't stored, so a reopened chat only says where one was. Invoices stay with the chat box's shortcut (owner). Open items are in OPEN-ITEMS under "From chat changes with a confirm card".
- ✅ The case index (#249, #261, #264, migration `20261227000100_case_index.sql`): which case sits at a citation, from CourtListener's bulk files, in our own database. It's loaded on the live site with the files of Sep 30, 2026. A citation it holds costs no request, and a made-up one in an older volume is settled without one. It's refreshed by hand each quarter: [case-index.md](../runbooks/case-index.md).
- ✅ Research reads opinions from the Caselaw Access Project first, with page numbers (#253). When CourtListener's limit is reached, it falls back to a web search and keeps only cases the index confirms (#266, #267, #269). A cite check asks a busy source again before it leaves a citation unchecked (#263).
- **CourtListener's free key allows 5 requests a minute and 125 a day, for the whole product.** Research's searches and the treatment check still need it. Our own copy of the opinions is the way past that. Its code is merged (#278), and it does nothing until it has a second database and is loaded ([the runbook](../runbooks/case-index.md)).
- ✅ The support check's tie-breaker runs at `high` effort, not `max` (#243): it caught 9 of 9 in its live test, for less.
- ✅ One blue mark, the same widths and headings on every page, and faster navigation (#257). One icon for each kind of record, `RecordIcon` in `components/brand/record-icon.tsx` (#286): use it wherever a record is drawn.
- ✅ `/api/health` also says when the database's disk is filling up (#264), and answers 503 at 80%. Nothing watches it yet.
- ✅ Chat follows AI use on the client's page (no migration), as every other AI feature does. `apps/web/src/server/chat/client-choice.ts` decides on every question, before a model is called, and the box says so before anyone types (`GET /api/chats/choice`). A new way for chat to read something goes through it. A member's citation check follows the choice too, by the names in the draft.
- ✅ A chat's kept files follow the client's AI use at once (no migration, no switch). When Declined is saved, on the client's page or on many at once, the files the firm's chats kept from before are removed. Each chat still names its document and asks for it again. The same check runs with every chat question, and any later change to that client's page counts too. The code is `removeFilesFromBeforeADecline` in `apps/web/src/lib/chat-server.ts`.
- Every slice on M0's D and F lists has merged. The three F switches (`SPECTOR_WORKFLOW_READERS`, `SPECTOR_WORKFLOW_REVIEW`, `SPECTOR_WORKFLOW_EVENTS`) are unset on the hosted site.

### M1. Clients and matters, firm operations, intake and firm setup

- ✅ Slices 1 to 5: index, record, matters and pipelines, views and bulk work, import
- ✅ Slice 7: notifications, shortcuts, phone layout, merge and data quality, and its last checks: by hand, every acceptance flow by keyboard, and the wall (#127)
- ✅ Slice 8: status and follow-through (#181, migration `20261224005510_follow_through.sql`): the status pane, the waiting list, promises, client updates and marked notes.
- ✅ O1: approval before anything leaves the firm (#123)
- ✅ O2: temporary coverage (#119)
- ✅ O3: offers and client instructions (#187, migration `20261224005710_offer_timeline.sql`): a Negotiations tab with a versioned offer timeline, the client's confirmed instructions, and counsel's notes kept apart. `o/slice3-offers` is superseded by it.
- ✅ O4: discovery register (#118, migration renamed `20261224004410` when it merged). Two small accessibility follow-ups are in OPEN-ITEMS under "From O slice 4".
- ✅ O6: a cleared matter goes back for review when its parties change (#125)
- ✅ O7: case theory and intake assumptions (#185, migration `20261224005610_case_theory.sql`): a matter's versioned theory for its lawyers, a review list on change, and intake assumptions with their original beside the current. `ops/o7-case-theory` and `firm-ops/o7-case-theory-early-start` are superseded by it.
- ✅ A merge moves everything (#229, migration `20261224012910_merges_move_everything.sql`, pushed Dec 25): events, meetings, invoices, time, expenses, rates, shares and inquiries go with the client, two clients with a wall between them stay apart, and the sheet names who will see more and who will lose it. **A new table with a key to clients or people belongs in `private.move_client_rows` or `move_person_rows`**; `merge-moves.test.ts` fails until it's there. One people add to from a client's or a person's page also gets the triggers `aa_on_kept_client` or `aa_on_kept_person`, so a page left open on a merged record saves to the kept one. Before it was pushed, a read-only check for open work on clients merged earlier found none on the hosted database. What was decided is Task 33d in [m1-clients-and-matters.md](m1-clients-and-matters.md).
- ✅ O5: closing a matter (`ops/o5-closing`, migration `20261228000510_closing_a_matter.sql`): a checklist read from every product, exceptions with a reason, one closing however many presses, and reopening. **Work of a new kind that should hold up a closing belongs in `private.closing_items`, and its rows among those `public.close_matter` locks.** What was decided is under Slice 5 in [o-firm-operations.md](o-firm-operations.md).
- ✅ Intake form: a web inquiry becomes a lead (#122)
- ✅ Firm setup Slices 1 to 3: the firm profile, the brand kit (#64) and guided setup (#68). Their small deferred items are at the end of [phase-1-brand-kit.md](phase-1-brand-kit.md) and [phase-1-guided-setup.md](phase-1-guided-setup.md).
- ✅ An import no longer takes two people who share a phone number for one (`fix/import-shared-phone`, migration `20261228001565_import_shared_phones.sql`, Dec 29). Before it, the second was left out, or their email and title were written onto the first one's record. What makes someone else is one function, `private.import_someone_else`: a phone counts only with a name that fits and no other email or domain, and two people of one name with their own emails are both added. Suggested duplicates still pair by phone or name alone, since a person looks at each pair.
- ✅ Firm setup Slice 4b, the Viewer level, in six parts (`firm-setup/viewer-level`, migration `20261228001551_view_only.sql`; `firm-setup/viewer-documents`, migration `20261228001555_view_only_documents.sql`; `firm-setup/viewer-dates`, migration `20261228001556_view_only_dates_and_case.sql`; `firm-setup/viewer-money`, migration `20261228001559_view_only_out_and_money.sql`; `firm-setup/viewer-messages`, migration `20261228001560_view_only_messages_and_chat.sql`; `firm-setup/viewer-on`, migration `20261228001562_viewer_level_on.sql`): a matter or a client can be shared to look at and not work on. Whoever shares it says which, on the matter's file and in Settings → Access, and can change it there (`public.set_share_level`). Somebody who views a matter asks to work on it from the top of its page. When a share is narrowed, what's still theirs to do is listed, and their tasks can be given to somebody else. **`private.refuse_viewer()` is a trigger on each table, and a new table that hangs on a matter needs it:** `view-only.test.ts` in `packages/db` fails until it has one, or says there whose own it is. Pages ask `viewOnly` (`apps/web/src/server/crm/view-only.ts`), and actions pass the database's own words on with `viewOnlyWords`. **A write the server makes for somebody asks `refuseIfViewOnly` first**, as the guard can't see who asked. Guarded so far: the matter, its team, parties, facts, closing, conflicts, tasks, timeline and follow-through, the client, documents, records, review tables, the calendar, meetings, discovery, negotiations, the case theory, intake assumptions, agreements, the client portal, intake links, packages to send, filed email, invoices with payments and credits, time, expenses, rates, Spector's proposed steps, channels with their messages, sharing a chat, and checks filed on a matter. **A signer's link is shown to nobody who only views, unless it's their own** (`private.link_not_to_view`, on `agreement_outbox`). Whoever only views approves no agreement and no package, and a billing run leaves out matters its maker only views. What somebody says for themself (an answer to an invitation, private meeting notes, their consent) stays theirs: `private.says_for_themself` lists it. Channel queries return `onlyView` beside `canPost` (`ONLY_VIEWED` in `apps/web/src/server/messages/names.ts`). `supabase/tests/share-narrowed-race.sh` narrows a share while its holder saves, on CI's real Postgres. Open items: OPEN-ITEMS, "From M1, the Viewer level".
- ✅ Firm setup Slice 4: shares and access requests (#217, migration `20261224012310_access_shares.sql`, renamed from `005810` to sort after main's newest when it merged). Matter and client shares with end days, Ask for access from a matter's link or a conflict result, one-click approve or decline, and Settings → Access (requests, your shares, and the owner's and admins' "Who can see what" review). Slice 4b's first half is built too (`firm-setup/slice4b-request-notices`, migration `20261228000910_access_notices.sql`): the lead is told of a request, and whoever asked is told the answer. So is whoever is given a share or a cover (`firm-setup/slice4b-share-notices`, migration `20261228001018_told_of_shares_and_covers.sql`). Still to do in 4b: the read-only Viewer level (needs write rules on other modules' tables).
- ✅ Whoever something waits on is told (`clients/told-what-waits`, migration `20261228001010_told_what_waits.sql`): a package's approver and whoever asked hear from each other, a closing check reaches whoever it's given to, and a matter's new lead hears of the requests for access waiting on it. **A new kind of notice that isn't a mention, an assignment or a follow inserts its own row and asks `private.hears` first;** `private.notify` counts any kind it doesn't know as a follow.
- ✅ A cover and a share count wherever somebody else is asked about (`clients/someone-elses-access`, migration `20261228001015_someone_elses_access.sql`): someone covering for a colleague, or given a share, can be invited to a matter's events and meetings, be given its discovery items, and keeps the work that waits in their name. When it ends, they come off whatever is copied from an event (one date changed on its own, a follow-up), and a conflicts question put to them is the owners' and admins' too. **Whether somebody else can open a matter is `private.agreement_member_reads_matter`, and a client `private.member_reads_client`: ask those, never write the rule out again.** `someone-elses-access.test.ts` holds every such function to what the person can open themselves.
- ✅ Names and numbers (`clients/names-and-numbers`, no migration): what else a client or a contact goes by is kept on their own page, not only from a party's menu on a matter, and Create matter offers the next number as the firm numbers its matters. **The next number is `suggestMatterNumber` in `packages/core/src/crm/matter-number.ts`, given every matter the person can see** (`nextNumberFor`): never work one out from one client's matters alone. It reads the firm's own way from its latest numbers (by the year, before or after the count; by client; by practice or initials, each with a count of its own or sharing one), and is null where only a person knows what comes next.
- ✅ Whoever leads a matter can open it (`clients/lead-on-the-team`, migration `20261228001017_lead_on_the_team.sql`): choosing a lead attorney puts them on the matter's team as a lead, when whoever chooses could add them there. When they couldn't, the choice stands only if the lead can open the matter as it is. A walled matter's team is its wall, so they're added to it first, on the matter's page. **A trigger does it wherever `matters.lead_id` is set, so a new place that sets it only has to say why it was refused:** hints `lead_cant_open` and `lead_not_on_team`, as `clients/property-actions.ts` does. **Being named a matter's lead attorney no longer says who can open it:** its team's leads, the owner and admins do (`private.can_decide_access`).
- ✅ Undo of a bulk change puts back what it can, one record at a time when it has to (`public.bulk_revert`, since `20261228001017`), and `clients/bulk-undo-says` (no migration) makes its message true when nothing went back and says how many deleted records couldn't be restored. The wording is in `components/crm/undo-message.ts`.
- ✅ Held updates (`clients/held-updates`, migration `20261228001041_held_updates.sql`): an update to a client that was held for review goes out only when an attorney, an admin or the owner sends it, also from draft (`client_updates.held_at`, which only the database writes). Two people adding a party to one matter at once wait for each other instead of one being refused.
- ✅ Firm setup Slice 5: documents and search (`firm-setup/slice5-documents`, migrations `20261228000610_record_search.sql` and `20261228000710_record_kinds.sql`): records found by what their pages say on a matter, across the firm and in ⌘K, and Word files, photos and scans as records beside PDFs. **A new kind of record goes in three places that have to agree:** `RECORD_TYPES` in `packages/db`, `lib/record-files.ts`, and the check, storage path and bucket in a migration. **What somebody searches for never goes in an address:** search routes are POSTs. **Whatever quotes a record reads `evidence_pages.text`, never `unshown`,** which holds a Word file's deletions, comments and hidden words. What was decided is under "As built (Slice 5)" in [phase-1-firm-setup.md](phase-1-firm-setup.md).
- ✅ Conflict searches read other names (`clients/other-names-in-conflicts`, migration `20261228000810_other_names_in_conflicts.sql`): a person, client or organization is found by any name it goes by, and the hit says which. A matter's own search asks about its client's and parties' other names, and a name they get later (added, changed, or a merged record's) asks for another search. **What a search looks for in a name is `private.searched_words`;** only a name with the same words as one it asked about asks for nothing. An organization has a row for each role it's had on a matter, and its names are read from all of them (`private.same_party`).
- ✅ Whoever is given a share or asked to cover is told (`firm-setup/slice4b-share-notices`, #316, migration `20261228001018_told_of_shares_and_covers.sql`). With #310, #314, #315 and #323, that is all of the stack but its last pull request.
- ✅ A conflict search stays quick after an import (`clients/steady-access-checks`, migration `20261228001038_steady_access_checks.sql`): `private.can_read_client` and `private.can_read_matter`, the search, the names it asks about and what it found no longer depend on when Postgres last counted the tables. Answers are the same.
- ✅ Slice 6a, the Spector brief (`clients/ai-brief`, no migration, switch `clients-brief`): three to five sentences at the top of a client's or a matter's Overview, on what's next, what's waiting and what changed since the last contact, each linked to its record. **The records reader every product's AI uses now also reads what the firm is waiting for, its promises and its client updates**, and an `AiRecord` can say when it happened (`at`). Not run live: its cases are `packages/evals/datasets/features/clients-brief.jsonl`.
- ✅ Slice 6b, Log from notes (`clients/ai-log`, no migration, switch `clients-log`): in Log call and Log meeting, "Tidy with Spector" writes rough notes out and finds tasks and changes to what's on file. Each is ticked or not, and all of it is saved with the call, or none. Notes Spector may not read stay as they were typed and can be logged; once the title or the notes change, they can be tidied (`clients/notes-asked-again`). **What it may change is a list in code** (`FACTS` in `server/crm/log-notes.ts`): a new built-in property isn't on it until it's added. **`packages/brain/src/features/fields.ts` fills in properties from written words for any product,** and `noted-tasks.ts` is Meetings' rule for tasks, moved so both use it. Not run live: its cases are `packages/evals/datasets/features/clients-log.jsonl`.
- ✅ Large imports finish (`clients/search-speed`, migration `20261228001572_quick_conflict_search.sql`): adding a client, by hand or in a file, no longer asks who can open every record in the firm. What a search finds is the same, for the same reader. **A rule that looks a name up in the firm should compare the stored folded name for equality first:** Postgres can use an index for that, and runs any other comparison only after the access rules. 5,000 new clients come in just inside the live database's two minutes. A file that needs longer saves nothing and says to split it.
- ✅ Slice 6c, Smart fill (`clients/ai-fill`, no migration, switch `clients-paste`): Create client, Create person and Import can start from a pasted signature, letterhead, engagement letter or list. Each value shows the words it's from and stays marked until someone has looked at it, and Import ticks nobody by itself. **What it may fill in is a list in code** (`FACTS` in `server/crm/paste.ts`), with no amounts of money. A text that names a client who declined AI use isn't read. Not run live: its cases are `packages/evals/datasets/features/clients-paste.jsonl`.
- ✅ Slice 6d, a follow-up email and the next step (`clients/ai-follow-up`, no migration, switches `clients-follow-up` and `clients-next-step`): Email on a client's or a person's page opens a sheet where Spector can draft what follows the latest call, meeting or note. It goes to the person's own mail app, and Spector never sends it. A stalled matter offers one next step, with the reason, that becomes a task in one press. **The email reads the firm's records through `clientReads`**, and a paragraph with a date or an amount that isn't in what it rests on is taken out. Not run live: the cases are `clients-follow-up.jsonl` and `clients-next-step.jsonl` in `packages/evals/datasets/features/`.
- ✅ Undoing an import gives its clients' names back (`clients/undo-gives-names-back`, migration `20261228001575_undo_gives_names_back.sql`), so the same file, or the same HubSpot companies, can come in again. A client deleted by hand still holds its name. **A restore can now be refused with `name_taken`,** when a live client has the name: whatever restores clients has to say so.
- ✅ Slice 6e, Filters in words and Cleanup (`clients/ai-filters`, no migration, switches `clients-filters` and `clients-cleanup`): the search box of Clients, People and Matters takes what the list should show and turns it into the list's own filters, on screen and with Undo. Data quality has a Cleanup tab where Spector proposes duplicates, companies written two ways and missing roles, and a person accepts each one. **Filters in words is given none of the firm's records.** **What Cleanup reads is picked in code** (`server/crm/cleanup.ts`), and clients who declined AI use are left out with their people and any record that names them. Not run live: the cases are `clients-filters.jsonl` and `clients-cleanup.jsonl` in `packages/evals/datasets/features/`. That's all of Slice 6 ([m1-clients-and-matters.md](m1-clients-and-matters.md), "Slice 6: AI in Clients").
- ✅ Somebody who joins a firm again starts with no team places (`team/rejoin-starts-fresh`, migration `20261229000105_joining_again.sql`): their places on matter teams, covers, the matters, clients, documents and chats shared with them, invitations to private events and assistant links end in the step that adds them, and what they had asked to open is taken back. Whoever wants them on a matter adds them, and what they did keeps their name. **A new table that gives one person a place or a share clears it in `private.clear_old_places`,** goes with the membership (a foreign key to `workspace_members`), or counts only what was given since they joined, everywhere it's read or listed. Add its case to `packages/db/test/joining-again.test.ts`.

### M2. Calendar

- ✅ Slices 1 to 5b: week grid, editing, deadlines, people, recurrence, views and phone, search and print, with 5b's small fixes (#114)
- ✅ 5c: preferences: week start, the 24 hour clock, your own zone and a second one (#132)
- ✅ 5d: import a calendar file, export any of yours, and 4b's last two (#134)
- ✅ Slice 6: acceptance: live updates, Duplicate, the shortcut sheet, the review against Google Calendar, and the done-when list as tests (#137)
- ✅ Slice 7a: a critical deadline waits for a second attorney's confirmation (#140)
- ✅ Slice 7b: an amended scheduling order moves many dates as one approved group (#141)
- ✅ Booking from the website: an inquirer books a consultation in the attorney's open time (#142). It finished `intake/slice2-booking`, which is now superseded.
- ✅ 5d's records part: events on client and matter records (#152), which settled issue #131. Every M2 slice has merged.
- ✅ Dates that moved (Dec 29, no migration). A calendar file that comes again with an event at another time shows both times, and what the person ticks moves, with the deadlines on the matter counted from the old day that they tick too (`acceptImportedMoves`). It doesn't use `prepare_schedule_change`, which moves whole days and needs an order. The amended order form says when it isn't listing every event.
- 🔄 Calendar's AI, seven parts, listed in [m2-calendar.md](m2-calendar.md) under "Calendar's AI" (the AI owner builds them).
  - Part 1, Create in words (`calendar/ai-create`, no migration, switch `calendar-create`): a line typed as an event's title fills the form in. The model is given the line and nothing of the firm's. Code works out the day, the hours, the colleagues and the matter (`packages/core/src/calendar/in-words.ts`, `apps/web/src/server/calendar/in-words.ts`), only from what the person can open, and stops for a client who declined AI use. The route is `POST /api/calendar/in-words`; it saves nothing. A later part that reads a day or an hour from words uses `whenInWords`, which settles AM or PM first (`hours-in-words.ts`): the reader Docs and the chat share takes "tonight 8:30" for the morning. The kind, the matter and the client already on the form stay.
  - Part 4, the prep brief (`calendar/ai-week-and-brief`, no migration, switch `calendar-prep`), with part 7's line on the card. The route is `POST /api/calendar/prep`; it saves nothing. The event is read as the person asking sees it (`apps/web/src/server/calendar/prep.ts`), so a private one of somebody else's and one behind a wall aren't there. Its matter's records come from `firmRecords` with `only`, which looks up nobody the event's words name. The panel is `components/calendar/prep-brief.tsx`, opened from the event's card.

### M3. Messages

Restarted on Dec 23. Slice 1 comes first, then Slice 2 is rebased on it.

- ✅ Slice 1: the frame and live channels (#214, `messages/slice1-frame-live-3`). Migrations `20261224012130_messages_core.sql` and `20261224012230_messages_live.sql`. Its browser tests (`pnpm --filter web e2e:messages`, 26 tests) run on a production build: the dev server drops the page when the browser goes offline, so the offline-retry test can't pass there. Found while getting them green (2026-12-24):
  - Scrolling up jumped to the top and loaded page after page. The list is laid out bottom first, which already holds the view still, and the browser's own scroll anchoring moved it a second time. The scroller now has `overflow-anchor: none`, and a page of older messages that doesn't arrive is asked for again.
  - The sign-in setup opened the contract dispute's channel as Dana, which could read her two unread messages before the sidebar test looked for them. It opens the lease renewal's channel instead.
  - The two-person live tests used the Bellhaven client channel, which Priya isn't in. They use the contract dispute's.
  - From the review: the live stream now starts from the server's clock (a device whose clock ran fast got no live messages), reads on past a burst of more than 500 changes, and a change to a message older than the loaded pages no longer lands in the open conversation with a gap above it. Deleting a firm, client or matter outright takes its messages' earlier versions with it; nothing else can remove one.
  - The 10,000-message channel's history took about 430 ms in the local database until the test data ran `analyze` (PGlite has no autovacuum); 4 ms after. The page shows its newest messages in 230 to 630 ms on a production build, against the plan's 300 ms; the test's gate is 900 ms (see OPEN-ITEMS).
  - After the merge (#218, `messages/retry-after-offline`): an unsent message outlives the page. A refresh in flight when the connection drops becomes a full page load (Next's fallback), and the message on screen as Not sent was gone with it, which is why the offline-retry test failed on some runs. Unsent messages are now kept in the tab's session storage (`components/messages/outbox.ts`), by person and conversation. On opening the conversation, one that was cut off while sending goes out again, once, and one that failed waits for Retry. A send whose answer is lost on the way back is let go as soon as its stored row arrives, so it isn't offered again.
  - In the same pull request: coming back to a conversation by a link or Back showed it as it was left. What was posted or deleted there meanwhile was missing, and the conversation was then marked read past it. Next keeps the last few pages mounted but hidden, and the tab's one stream had moved on with the conversation on screen. Each conversation now keeps its own place in the stream and picks up from there (`follow` in `components/messages/live.tsx`), and a fresh visit starts over from its newest messages, with the New line. The stream also reopens after an error page (a deploy or a restart), which the browser gives up on for good.
- ✅ Slice 2: the composer and the message (#219, `messages/slice2-composer-2`, which replaces `messages/slice2-composer`). Migration `20261224012430_messages_composer.sql`. Formatting, @ # : completion, files, drafts, scheduled messages, reactions, pins, the topic, copied links and record cards. What was decided on the way is in [m3-messages.md](m3-messages.md), under Slice 2. Worth knowing for the next slices:
  - The composer sends what was typed (`Typed`: the text and the people picked), and the server makes the body with `composeMessage`. Threads and new messages should use the same call.
  - A reaction, a pin, an edit and a delete all move `channel_messages.changed_at`, and `mergeMessages` keeps the newest version by it. A new thing that changes how a message looks should move it too, and then needs no stream of its own.
  - A merge is live a few minutes before its migration, so each slice's new tables need a check that lets the page work without them (Slice 3's is `threadsReady` in `server/messages/rows.ts`). The next slice takes the last one's out.
  - Next keeps the last pages mounted but hidden, so a second composer can be on the page. Tests have to ask for the visible one, and a draft is read through `useDraft`, so a hidden composer sees it change.
  - Two bugs from Slice 1 are fixed here. Jump to unread and copied links (`?m=`) didn't scroll to their message: `lib/scroll-within.ts` worked out the wrong range for a list laid out bottom first. And a link followed by thousands of closing brackets froze the browser of everyone reading that conversation; reading links now takes time in proportion to the text.
  - The browser tests are `pnpm --filter web e2e:messages`, on a production build.
- ✅ Slice 3: threads, direct messages and Activity (#222, `messages/slice3-threads`). Migration `20261224012530_messages_threads.sql`. Threads beside the conversation and in their own view, New message, DMs, Activity, Later with reminders, a status, the profile card, Mark unread, and a task made from a message. What was decided on the way is in [m3-messages.md](m3-messages.md), under Slice 3. Worth knowing for the next slices:
  - A reply is a row in `channel_messages` with a `thread_parent_id`. A query for a conversation's messages has to leave out replies that weren't also sent to it (`ownMessages` in `server/messages/rows.ts`).
  - `useMessages` holds what every list of messages shares (the people, the clock, the tools and their dialogs). A new screen with messages in it goes inside a `MessagesProvider`.
  - A page keeps its state while it's hidden, so each view starts over on a fresh visit: its screen is keyed by `useRouter().bfcacheId`.
  - After a write that changes the sidebar, call `router.push` first and `router.refresh()` second. A layout isn't drawn again by going to another page.
  - What's typed and what's attached are held for the page by conversation or thread (`drafts.ts`, `uploads.ts`), not in the composer, so closing one loses neither. A draft that isn't known yet is `undefined`, and nothing is saved over it.
  - A direct message's people are `channels.dm_key`, not `channel_members`: a member's row goes when they leave the firm.
  - The merged stream sent the newest messages again every 15 seconds, for as long as a conversation stayed open. `lately` (`server/messages/known.ts`) remembers what went out.
  - A group's name was in one order in the sidebar and in another at the top of the conversation. Both now go by name.
- ✅ Slice 5: search, history and holds (#228, `messages/slice5-search`). Migration `20261224012830_messages_search_holds.sql`. Search (⌘G) with Slack's modifiers over messages, files, channels and people; earlier versions; how long messages are kept, in Settings, Messages; legal holds and exports, from a matter's Actions; what's written offline goes out in order once there's a connection; and Messages on a phone. What was decided on the way is in [m3-messages.md](m3-messages.md), under Slice 5. Worth knowing for the next slices:
  - A hold blocks deleting a matter in the database (`private.keep_held`), so whatever deletes or closes matters has to expect a refusal. `deleteRecord` answers `on_hold`. O5's closing checklist lists an active hold: it's released first, or a lawyer leaves it in place with a reason.
  - `message_sweep` deletes a firm's old messages for good, with their files, and skips a matter on hold. Anything new that hangs off a message has to go with it (`on delete cascade`), or the sweep fails on it.
  - Messages are sent through `/api/messages/post`, not a server action, and only by `outbox.ts`. A send that has no answer yet may have been stored: sending the same `client_msg_id` again gives back the one there is.
  - Signing out has to go through `SignOutButton` or the shell's menu, which clear what Messages keeps in the browser (`kept.ts`: unsent messages and recent searches). The shell's asks first while something is unsent.
  - `/api/messages/post` answers 503 only when Spector is away, and 500 when it broke on the message. The outbox waits out the first for as long as it takes, and gives up on the second after six tries.
  - On a phone each list and each conversation is a page of its own. A new view goes in `VIEWS` in `places.ts`, which decides whether the tabs show under it, and gets `back` on its `ViewFrame` if it's opened from another. Something that covers a page there takes a step with `useStep`, so the phone's Back closes it; `go` leads on from it to another page.
  - A `router.refresh()` drops the pages Next was holding, so a list you came back to had lost its tab, its filter and its place. `useLeft` and `useLeftAt` (`left.ts`) keep them by step of the browser's history. A new list should use both.
  - What hides when the keyboard leaves has to wait for the click that took it (`useWriting` in `phone.tsx`): the composer's formatting tools moved the list between the press and the click, which missed.
  - A word is found from its beginning, without case or accents, and in the plural or the singular (`searchQuery` in core). There's no stemming: "agreed" doesn't find "agreement". `private.search_words` and `wordsIn` split a text into the same words, and have to go on doing so.
- ✅ Slice 4: channels and the sidebar (`messages/slice4-channels`). Migrations `20261228000130_messages_line_kinds.sql` and `20261228000131_messages_channels.sql` (renamed from `012930` and `012931`, contents unchanged, to sort after main's `20261228000060` when it merged). Creating, finding, joining, leaving and looking after channels; the sidebar in your own sections, with muting and Unreads; desktop notifications on any page of Spector, with levels, pausing and quiet hours; Preferences; seven commands; conversations and people in ⌘K; and a merged client's messages in the kept client's channel. What was decided on the way is in [m3-messages.md](m3-messages.md), under Slice 4. Worth knowing for the next slices:
  - What a channel says about itself (joined, renamed, archived) is a row in `channel_messages` too, with a `kind` other than `message`. A query for what someone wrote has to keep `kind = 'message'`.
  - Someone added to `matter_team` is in the matter's channel from then on (`private.follow_matter_team`). Nothing else has to add them, and nothing says so in the channel.
  - A row in `record_merges` moves the merged client's messages (`private.merge_client_channels`), so it has to be inserted while both clients are still open to whoever could open them, as `merge_records` does. It asks `private.merge_readers` (M1) who opens each. Where someone would come to read what they couldn't before, the channel closes instead: private, archived, with the people who could read it. `channels.from_record` marks one that was a client's, and `private.channel_scope` keeps it for as long as clients' channels are kept. `channel_redirects` leads the old channel's links to the new one.
  - Whatever writes to a channel locks its row first, then a thread's first message (`for no key update`), so it neither misses a merge nor waits on one in a circle.
  - Who may change a channel is `private.can_manage_channel`, and never someone who can't open it.
  - What Spector tells you of outside the page is decided in `server/messages/notices.ts`, as you. Another module with something to tell can add its own `Notice` there. `notifier.tsx` asks for them from the app's frame, outside the shell's context, in one tab at a time.
  - Dialogs that open from several places in Messages (New message, Create a channel, Details, Preferences, a status) are asked for with `useAsk` (`ask.tsx`), which also remembers where the keyboard goes back to.
  - ⌘K finds what the open page offers it: `offerFinder` (`finder.ts`). Another module can offer its own.
  - Times in words ("tomorrow at 9", "Jan 5 at 2pm") are read by `findWhen` in core's `messages/when.ts`.
  - A matter is opened and closed by its stage, and the database sets `matters.status` from it. A trigger `after update of status` never fires for that: compare `old` and `new` in its `when`, as `matters_follow_channel` does. Until this slice, a matter closed from its page kept its channel open.
- ✅ Slice 7: acceptance (`messages/slice7-acceptance`). Migrations `20261228001031_messages_records.sql` to `20261228001035_messages_reading.sql`, and `20261228001036_access_checks_keep_their_plan.sql`. The acceptance list as browser tests, and what was missing: records named with @ and words that link, ⌘Z, an event from a message, deletions in the firm's log, what's read in one window cleared in the others, and quick reads at a firm with thousands of matters. What was decided on the way is in [m3-messages.md](m3-messages.md), under Slice 7. Worth knowing:
  - A chip in a message's body holds a record's kind and id, never its name. Whatever shows a line of a message somewhere else asks for its chips with `chipsIn` and names them with `withNames` (`server/messages/chips.ts`), as the person reading may see them. `body_text` alone has "[matter]" in their place.
  - `message_records` is filled by a trigger, from the chips in a message; a pasted link isn't in it. A new kind of record that messages can name goes in `RECORD_KINDS` in core, `private.can_open_record` and `private.record_chips`.
  - `private.can_read_channel` answers for one channel. A read over many conversations takes them from `private.open_channels`, which asks once for each: row-level security asks again for every message, and at 200,000 messages that was the difference between a second and a minute.
  - A `language sql` function called inside another one is planned again on each call; one in plpgsql keeps its plan. `live_cover`, `live_grant`, `can_read_matter` and `can_read_client` are in plpgsql for that, and have to stay so.
  - The composer's field keeps its own text (`typing.tsx`): given a `value`, React would take ⌘Z's steps from it. Change what's in it through `put` or `insert`, which the browser counts as typed.
  - What's drawn for a closed menu is still built on the server, so nothing in one may read `location` or `window` while it's drawn.
  - A context above a page keeps one value for good: `names.tsx` holds a store that whoever reads the names subscribes to. A context whose value changes before the page below has hydrated makes React throw the server's messages away and draw them all again.
- ✅ Slice 6, AI in Messages (#336, no migration): built, on recordings. @Spector at the start of a message asks it instead of posting; a thread can be summed up; Catch me up is over All unreads and at a channel's New line; a search can be answered from the messages it finds; action items become tasks or deadlines; and the main chat opens inside Messages (`/messages/spector`). Four switches, all on for the live site since Dec 29 on the owner's word, with no paid test run, so a change here reaches firms once it merges: `messages-read`, `messages-catch-up`, `messages-search`, `messages-tasks`. For whoever works on it next:
  - Nothing here posts, marks read or makes a task by itself. The card shows only to whoever asked, and Share, Make task and the calendar's form are theirs to press.
  - What may be shared is decided in one place, `mayShare` in `server/messages/for-spector.ts`. An answer that was given any of the firm's records isn't to share, whatever it links to: the people in a conversation can read its messages, and not every record. A new thing that an answer can rest on has to be looked at there first. **Answer from the messages only** on such a card asks again without the records (`onlyMessages` in the route), and that one can be shared.
  - `for-spector.ts` is the only reader of messages for AI, and `firmRecords` (`server/ai/records.ts`) the only reader of records. Both read as the person asking.
  - Its browser walk is `local-messages-spector.spec.ts`, with the records specs and not the Messages project: a production build refuses recordings. A page that was left stays in the document, hidden, so look for what's visible.
  - A copied answer names each record with what to know before it's relied on ("Needs review", "Client-reported"), as the card does beside its link (`answerMessage` in core's `messages/spector.ts`).
  - Where somebody can't post, `no-composer.tsx` stands in the message box's place: why, and a field to ask Spector. A new way to write in a conversation goes in the composer, not there.

### M4. Docs

- ✅ Slices 1 and 2: home and the editor
- ✅ Slice 3: legal numbering, styles, tables, pages, headers and footers, footnotes (#110, #135), the table of contents (#139), spelling with a legal dictionary and the firm's words (#144), and images (#146)
- ✅ The old-tab guard (#109) and kept text that's never deleted when someone else saves first (#126)
- ✅ The small issues put off during Slice 3, and lists pasted from Word (#306, no migration; [m4-docs.md](m4-docs.md), Task 35). What's left of them is in OPEN-ITEMS under "From Docs, the small issues of Slice 3".
- ✅ Slice 4, comments (Task 20): comments on documents, with their history (#148)
- ✅ Slice 4, @mentions and Assign to (4b) (#169, migration `20261224005440_document_comment_mentions.sql`). Its open items are in OPEN-ITEMS under "From Docs @mentions and Assign to".
- ✅ Slice 4, Suggesting and Viewing modes (4c) (#165, no migration). Its open items are in OPEN-ITEMS under "From Docs Suggesting and Viewing".
- ✅ Slice 4, the phone layout (4d) (#172, no migration). Its open items are in OPEN-ITEMS under "From Docs, the phone layout".
- ✅ Slice 5, version history (5a) (#175, migration `20261224005640_document_versions.sql`)
- ✅ Slice 5, sharing with viewers, commenters and editors (5b) (#178, migration `20261224005740_document_shares.sql`)
- ✅ Slice 6a: merge fields, Save as template, approval and the gallery (#198, migration `20261224010340_document_template_library.sql`). Its open items are in OPEN-ITEMS under "From Docs templates (M4 Slice 6a)". It shares the Agreements' variable keys and values ([m4-docs.md](m4-docs.md), Task 26).
- ✅ Slice 6b: the clause library in Docs, on Agreements' `agreement_clauses`: one library for both. Insert > Clause and Insert > Save as clause ([m4-docs.md](m4-docs.md), Task 27) (#294, migration `20261228000540_docs_clauses.sql`).
- ✅ Slice 7: Word, PDF and print (#160, no migration). Its open items are in OPEN-ITEMS under "From Docs Word, PDF and print".
- ✅ Slice 9: acceptance, and what the side-by-side with Google Docs found missing (no migration). Its open items are in OPEN-ITEMS under "From Docs acceptance".
- ✅ Known problems, first part (Dec 29, no migration). Somebody made a viewer while typing keeps their words, a comparison or a copy of a long document goes to its end, and a download says which characters and pictures the file couldn't hold. What's left is in OPEN-ITEMS, in the Docs sections.
- ✅ Two fixes the browser tests on Linux found: Ctrl+Shift+Z redoes on Windows and Linux, as Ctrl+Y does, and a menu opened just after another closed stays open (no migration).
- 🔄 Slice 8: AI in Docs. The AI owner's, task by task ([m4-docs.md](m4-docs.md), Tasks 36 to 45), each with its own switch. What's merged is on for the live site since Dec 29. The pattern every AI slice follows is [ai-slices.md](ai-slices.md).
  - ✅ Task 36: ask about the document and its summary (migration `20261228001028_product_ai_purposes.sql`). Its open items are in OPEN-ITEMS under "From the Docs assistant".
  - ✅ Task 37: Spector on what's selected: rewrites that go in as suggestions, Explain and Ask (no migration).
  - ✅ Task 42: a question is answered from the firm's records too, read as the person asking (no migration). Every product's AI reads them through `server/ai/records.ts`; how is in [ai-slices.md](ai-slices.md).
  - ✅ Task 39, first part: Help me write at the cursor, with @ to bring in a client, matter or document (no migration).
  - ✅ Task 39, second part: a change in one's own words to what's selected, and new text or a change asked for in the panel, which opens in the document to read first. @ in the panel too (no migration).
  - ✅ Task 40, first part: Draft with AI, from the Docs home or the Insert menu. An outline to change, then the document a section at a time, each paragraph marked until somebody has read it (no migration).
  - ✅ Task 40, second part: a word before a document with unread paragraphs or unfilled blanks is downloaded, printed or shared (no migration, no switch).
  - ✅ Task 40, last part: the firm's clauses put in word for word where one says what a section should, and its template offered for the same document (no migration).
  - ✅ Task 43: Proofread. Spelling, grammar and slips listed beside the page, fixed one at a time or together, with what could change the meaning kept apart (no migration, switch `docs-proofread`).
  - ✅ Task 38, first part: what Spector finds in a document. Its defined terms with what's wrong with them, its dates with Add to calendar, and what changed since a version (no migration, switch `docs-findings`).
  - ✅ Task 38, second part: the document checked against the firm's records. Amounts, dates, times and names that differ, each linked to its place and to the record (no migration, the same switch).
  - ✅ Smart fill: a document's blanks filled from the client's page and the firm's records, each beside where it's from, and never a signature (no migration, switch `docs-fill`). A document with more than 60 to look up is gone through in parts, each ending between two paragraphs, so no blank is listed twice (`docs/fill-in-parts`).
  - ✅ Task 41: Translate document. A new document beside this one in one of 18 languages, each paragraph marked until somebody has read it, with the figures that don't match the original's (no migration, switch `docs-translate`).
  - ✅ Task 44: work handed on from a document. Tasks, dates, time, a message to the team or an agreement, asked for in the panel, each on a card that can be changed, confirmed and undone (no migration, switch `docs-hand-on`).
  - ✅ Task 45: side by side with Gemini in Google Docs. What was missing is built or listed ([m4-docs.md](m4-docs.md), "Task 45"). Built: Spector on comments. A reply drafted into the box, the change a comment asks for as a suggestion, and "What's still open in the comments?" in the panel (no migration, switch `docs-comments`).
- The owner has a short private list of other Docs follow-ups. Ask for it.

### M5. Invoicing

- ✅ Slice 1: the list, the editor, the invoice page and its PDF (#170, migration `20261224005350_invoices_core.sql`). What was built and what differs from the plan is in [m5-invoicing.md](m5-invoicing.md), "Slice 1: built". Its open items are in OPEN-ITEMS under "From M5, Slice 1".
- ✅ Slice 2a: time, expenses and rates (#183, migration `20261224005450_time_entries.sql`): Time (weekly timesheet, quick entry, entries), the timer in the top bar, Expenses with receipts, Rates (matter, then client, then standard, from a date), "Add unbilled work" on a draft (work on an invoice is locked, and can't be billed twice), the money bar on Invoices, Invoice on the matter record's quick actions. Paralegals' Invoices opens on Time. Open items: OPEN-ITEMS, "From M5, Slice 2a".
- ✅ Slice 2b: pre-bill review and the approval request (#195, migration `20261224010150_prebill_review.sql`): write down, no charge, split, move to another matter and reprice on a draft's lines; ask for approval, approve or send back; an approved draft finalizes for whoever prepared it. Built and parked items are in [m5-invoicing.md](m5-invoicing.md), "Slice 2b: built", and OPEN-ITEMS under "From M5, Slice 2b". UTBMS pickers were not built.
- ✅ Slice 3a: getting paid (#194, migration `20261224010050_payments.sql`): payments, the simulated processor (Stripe's shape, until test keys arrive), the pay page, Record payment, the Payments tab and its test clock. Every billing screen now scrolls. What was built is in [m5-invoicing.md](m5-invoicing.md), "Slice 3a: built"; open items are in OPEN-ITEMS under "From M5, Slice 3a".
- ✅ Slice 3b: send by email, reminders and receipts (#196, migration `20261224010250_invoice_email.sql`): Send invoice with a preview and the PDF attached, "Finalize and send", the firm's reminder schedule and a per-invoice pause, receipts for online payments. Email is off on the hosted site until `SPECTOR_SMTP_URL` and `SPECTOR_EMAIL_FROM` are set, and nothing runs `/api/cron/billing` on a schedule yet: see OPEN-ITEMS, "From M5, Slice 3b". Built: [m5-invoicing.md](m5-invoicing.md), "Slice 3b: built".
- Ignore `invoices/slice1-list-editor` if you find it on the owner's computer: it's a stale local copy of Slice 1. Never push it; delete it.
- ✅ Slice 4a: revising a sent invoice, and credit notes on what is still owed (#303, migration `20261228001016_credit_notes.sql`). The invoice page's actions moved under a More menu. What was built is in [m5-invoicing.md](m5-invoicing.md), "Slice 4a: built"; open items are in OPEN-ITEMS under "From M5, Slice 4a".
- ✅ Slice 4b: refunds, and credit notes on paid invoices (#320, migration `20261228001019_refunds.sql`). Money goes back from the payment it came by and out of the account it went into. A refund the client's bank refuses stays owed to them until the firm records how it sent it. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 4b: built"; open items: OPEN-ITEMS, "From M5, Slice 4b".
- ✅ Slice 4c: a client's credit (#322, migration `20261228001020_client_credit.sql`). A credit note on a paid invoice can keep the money as the client's credit. It comes off their next invoice when that is finalized, comes back when that one is voided, and can be refunded from the Payments tab. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 4c: built"; open items: OPEN-ITEMS, "From M5, Slice 4c".
- ✅ Slice 4d: simulated disputes (#327, migration `20261228001037_disputes.sql`). A client's bank holds a card payment, the firm answers once with files or accepts, and the bank decides on the test clock. Losing takes the payment back and the invoice is owed again. The matter's lead and billing are told. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 4d: built"; open items: OPEN-ITEMS, "From M5, Slice 4d".
- ✅ Fix: a paralegal's and staff member's own time shows on their Time page (#337, migration `20261228001554_own_time_shows.sql`). It was saved and never listed, because the list read the firm's billing settings.
- ✅ Slice 5a: billing runs (#331, migration `20261228001550_billing_runs.sql`). Bill clients makes a draft for every matter ticked, with its unbilled work up to a day; the run's page asks for approval, approves, and finalizes and sends them. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 5a: built"; open items: OPEN-ITEMS, "From M5, Slice 5a".
- ✅ Slice 5b, first part: the billing Overview (#334, no migration). What is owed by age and by client, what was collected each month, what isn't billed yet, and realization and collection by lead attorney or practice area. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 5b: the Overview, built"; open items: OPEN-ITEMS, "From M5, Slice 5b".
- ✅ Slice 5b, second part: exports (#341, migrations `20261228001557_billing_exports.sql` and `20261228001558_client_due.sql`). Invoices, time, expenses and payments to CSV or Excel, and one issued invoice as a LEDES 1998B file. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 5b: exports, built"; open items: OPEN-ITEMS, "From M5, Slice 5b (exports)".
- ✅ Slice 5b, last part: billing on Clients' pages (#344, no migration). A Billing section on a client's and a matter's record, Amount due as a column of the clients list, and overdue invoices under Needs attention. Built: [m5-invoicing.md](m5-invoicing.md), "Slice 5b: billing on Clients' pages, built".
- ✅ Slice 5c, first part: matter budgets (#350, migration `20261228001561_matter_budgets.sql`). A fee budget on a matter, how much of it is used, a line on its drafts from 80%, and a notice to whoever leads the matter at 80% and when it is all used. Built: [m5-invoicing.md](m5-invoicing.md), "5c tasks".
- ✅ Slice 5c, second part: retainer requests (#356, migration `20261228001563_retainer_requests.sql`). Ask a client for money into trust on a matter, by email or with a link; they pay by card or bank transfer on the same payment page, or the firm records a check, wire or cash. Card fees come from operating. A payment now belongs to an invoice or to a request (`payments.invoice_id` can be empty), so anything that reads payments has to allow for that. Built: [m5-invoicing.md](m5-invoicing.md), "Retainer requests: built"; open items: OPEN-ITEMS, "From M5, Slice 5c (retainer requests)".
- ✅ Slice 5d, first part: Settings, Invoicing (#364, migration `20261228001566_billing_settings.sql`). The number prefix and first number, terms, memo and footer, payment instructions for invoices and for trust, rounding (6, 15 or 30 minutes), approval, reminders and the tax ID. Each invoice keeps the increment it was billed by: read `invoices.time_increment_minutes`, never the firm's, for an invoice's hours. Built: [m5-invoicing.md](m5-invoicing.md), "The settings page: built"; open items: OPEN-ITEMS, "From M5, Slice 5d (billing settings)".
- ✅ Slice 5d, second part: the firm's lists (#375, migration `20261228001567_billing_lists.sql`). Expense types with their LEDES codes, and flat fees the editor's Add item offers, each a tab in Settings, Invoicing. `expenses.expense_type` is now a key into `expense_types`: read a type's name from there (`readExpenseTypesOn`), not from core's list. Built: [m5-invoicing.md](m5-invoicing.md), "The firm's lists: built"; open items: OPEN-ITEMS, "From M5, Slice 5d (the firm's lists)".
- ✅ Slice 5d, third part: task and activity codes (#380, migration `20261228001570_time_codes.sql`). UTBMS codes on a time entry and on a draft's time line, open from the start on litigation and for clients who take LEDES files, and behind Add task code elsewhere. `time_entry_save` also takes `meeting_id`, for time logged from a meeting. Built: [m5-invoicing.md](m5-invoicing.md), "Task and activity codes: built"; open items: OPEN-ITEMS, "From M5, Slice 5d (task and activity codes)".
- ✅ Slice 5d, last part: sales tax (#384, migration `20261228001573_sales_tax.sql`). Off until a firm adds a rate in Settings, Invoicing, Sales tax. An invoice has one rate or none and keeps its own copy, a line can be marked Not taxed, and a credit note says how much of it is tax. Fees leave tax out. Built: [m5-invoicing.md](m5-invoicing.md), "Sales tax: built"; open items: OPEN-ITEMS, "From M5, Slice 5d (sales tax)".
- ✅ Slice 7, first part: the firm's letterhead (#388, no migration). The brand a firm publishes in Settings, Brand is on its invoice and credit note PDFs, billing emails and payment pages: logo, color, contact lines, sender name and reply-to. **Read it with `letterheadSql` or `letterheadOn` in `apps/web/src/server/billing/letterhead.ts`, which never read the draft.** Built: [m5-invoicing.md](m5-invoicing.md), "7a tasks"; open items: OPEN-ITEMS, "From M5, Slice 7a".
- ✅ Slice 7, second part: Invoicing on a phone (#390, no migration). The lists, an invoice, its review, a credit note and the payment page at 390 and 320 pixels. **A new list takes its phone classes from `components/billing/phone-row.tsx`.** Built: [m5-invoicing.md](m5-invoicing.md), "7b tasks".
- ✅ Slice 7, the rest: the acceptance list (#394, no migration). Every row of [m5-invoicing.md](m5-invoicing.md), "Acceptance", names the test that proves it. **A new billing table, view or function fails `packages/db/test/billing-paralegal.test.ts` until it says what a paralegal gets from it.** Left: a VoiceOver pass by a person.
- ✅ Slice 6a, the pre-bill check by code (#397, no migration, no switch, no model): a draft beside the matter's other invoices, the rates on file, the calendar and the signed agreement's fee table, in the review and on the draft's page. The rules are in `packages/core/src/billing/prebill.ts`. Built: [m5-invoicing.md](m5-invoicing.md), "6a tasks"; open items: OPEN-ITEMS, "From M5, Slice 6a".
- ✅ Slice 6b, the agreement's written terms (#401, switch `invoices-prebill`, no migration): in the review, "Check against the agreement" has Spector find the billing terms in what the client signed, and code compares the draft with them. The comparing is in `packages/core/src/billing/terms.ts`, and the reading in `packages/brain/src/features/invoices/terms.ts`. Built: [m5-invoicing.md](m5-invoicing.md), "6b tasks"; open items: OPEN-ITEMS, "From M5, Slice 6b".
- ✅ Slice 6c, first part: time from your day (#407, migration `20261228001580_time_from_the_day.sql`, no switch, no model): on Time, "From your day" lists the person's meetings, events, calls, documents, agreements and finished tasks on their matters, with hours only where they were measured, and records what has hours. **A time entry says what it was logged from in `from_kind`, `from_id` and `from_day`, once a person and day.** Built: [m5-invoicing.md](m5-invoicing.md), "6c tasks"; open items: OPEN-ITEMS, "From M5, Slice 6c".
- ✅ Slice 6c, second part: the words (#418, switch `invoices-time`, on since Dec 29, no migration): in "From your day", one press has Spector write one matter's descriptions. It never fills in hours, never writes over what was typed, and reads only what everyone on the matter can open. **What a description may say is checked by code** in `packages/brain/src/features/invoices/day-words.ts` (its own source) and `apps/web/src/server/billing/day-words.ts` (other clients' names).
- ✅ Slice 6d, narrative cleanup (#424, switch `invoices-narratives`, on since Dec 29, no migration): in the draft's editor, "Check descriptions" shows better words for each time line, to use or leave, and says which lines bill several things under one time, say too little or say what the firm thinks. Only words can change. **Whether the new words are the same work is decided by code**, in `packages/brain/src/features/invoices/same-work.ts`. "Check narrative" does the same for one time entry, in its own form.
- ✅ Slice 6e, an invoice from words (#432, switch `invoices-draft`, which goes on when it merges, no migration): in New invoice, "Bill Bellhaven for the contract dispute through Friday, net 15, and leave out the travel" is read, shown, and made into a draft only on Create draft. The model copies out the lawyer's words and points at recorded work by number; **code works out the matter, the days, the terms and every amount**, in `packages/core/src/billing/in-words.ts`. An amount with nothing recorded behind it is only ever one the lawyer typed, and an expense like that says so on the draft. **An amount goes on only when every word before it and every clause after it is one code knows** (`certain.ts` and `after.ts` in the brain package, with over 250 requests in their test): money off, a retainer, a list that's left out, "$150 each", "that's on us" and anything unclear stay off, and the page says so. It shows each amount with the words it was read from. To let a new wording through, add it to that test first. Nothing is finalized or sent.
- ⬜ Slice 6 (AI), the rest: the M5 owner session builds it, and the AI owner reviews each pull request. Collections drafts and billing answers in chat are left.
- Money held for a client goes to the trust account and never pays card fees. The plan has the rules.

### M6. Agreements, and the client portal's accounts

- ✅ Slices 1 to 23 and 26 (the send-and-sign browser test, #121)
- ✅ Slice 24: everyone copied in gets their own link to the signed copy (#115, migration renamed `20261224004460` when it merged, which closed issue #143). Ignore `agreements/s24-copied-signed-copy`: it was a second attempt at the same slice.
- ✅ Slice 25: a chat asked beside an agreement stays with it (#224, migration `20261224012560`). It's filed where the agreement is and read only by who can read the agreement. Its own page links back.
- ✅ Slice 27: an onboarding checklist when an engagement is signed (#220, migration `20261224012460`). The checklist is on the matter's record, engagements with no matter wait on Agreements' home for an attorney, an admin or an owner to file (and can come off again), and the firm sets its checklists at Agreements → Templates → After signing. Opening the matter from it goes through `move_matter`, so the stage's rules hold. Ignore `agreements/slice27-engagement-onboarding`: its work is in this one.
- ✅ Portal Slice 3: client accounts (#225, migration `20261224012660`). A lawyer gives someone at a client a sign-in from the client's record and passes the link on. They choose a password, and find their agreements and the updates sent through Portal. On each client, a sign-in shows only what someone whose link they used there can open. To show a client something new (M7's R4, M5's invoices), read "For other modules" under Slice 3 in [phase-3-client-portal.md](phase-3-client-portal.md).
- ✅ Portal Slice 4: one missing item (#226, migration `20261224012760`). "Ask the client" on a matter asks one person there for one document or answer, which the matter then waits for. They answer in the portal, and an attorney accepts it into Records or sends it back. The waiting list's rows can now come from a client (`waiting_item_parts.received_through`): accepting or sending one back names the last thing the page showed (`reviewPart`'s `seen`), and an item with something sent on it can't be cancelled until an attorney has looked.
- ✅ Portal Slice 5: acceptance (#227, no migration). Phase 3's done-when list, walked as two clients and a stranger in `apps/web/e2e/local-portal-acceptance.spec.ts`. What proves each line is under Slice 5 in [phase-3-client-portal.md](phase-3-client-portal.md).
- ✅ Portal redesign, part 1 (#247, no migration): signing in, every way of using a link, the portal's first page and sending what was asked for, on desktop, tablet and phone. How it's put together is under "How it looks" in [phase-3-client-portal.md](phase-3-client-portal.md).
  - ✅ Part 2, "Your lawyer" on the first page (migration `20261228000060`): who acts for them, the firm's phone, and the lawyer's email when their published profile shows it. "Coming up" comes with M7's R4, whose branch changes the old first page: its meetings go above "Your lawyer", beside the updates.
  - ✅ Part 3, the intake form (#258, no migration): one question at a time, on desktop, tablet and phone, then a time to talk. It asks and saves what it did before. How it's put together is under "How it looks" in [phase-3-client-portal.md](phase-3-client-portal.md).
  - ✅ Part 4, the firm hears of a new lead (#268, migration `20261228000140`): owners, admins and whoever takes consultations get a notice that opens the lead, and that attorney gets it again when a time is booked. The rules are in [phase-3-client-portal.md](phase-3-client-portal.md).
  - ✅ Part 5, sending the form from Create client (#270, migration `20261228000220`): once an email is typed, a box sends the form: it makes the client and their link, and opens an email with it in the lawyer's mail app. What they answer lands on that client. The rules are in [phase-3-client-portal.md](phase-3-client-portal.md).
  - ✅ Part 6, the firm's own forms (#273, migration `20261228000320`): the Forms tab in Clients, thirteen ready-made forms, and one link where new clients pick what they need. The rules are under "The firm's own forms" in [phase-3-client-portal.md](phase-3-client-portal.md).
  - ✅ Part 7, the builder (#276, no migration): a form is changed where it stands, by dragging questions in and moving them. An attorney still has to read the thirteen templates.
- ✅ Slice 28: fee tables (#369, no migration). A table of what the firm charges, in an agreement, a template or a clause: Fees on the toolbar. The total is worked out from the rows with Invoicing's arithmetic and never saved, and a price or variable left empty stops it being sent. How it works is under Slice 28 in [m6-agreements-next.md](m6-agreements-next.md).
- ✅ Slice 29: a retainer asked for in the agreement (#374, migration `20261228001568_agreement_retainers.sql`). A switch in the Send dialog: the client is asked as the last person signs, into trust, and pays it from the page they signed on. It's one of Invoicing's own requests. If it can't be made the agreement still completes, and whoever set it up is told why. How it works is under Slice 29 in [m6-agreements-next.md](m6-agreements-next.md).
- ✅ Slice 30: AI in Agreements, in six parts (the M3 owner session's; the AI owner reviews). Part 1 rewords what's selected in a draft, as the lawyer's own edit (switch `agreements-reword`, no migration). Part 2 finds the library's own clause for what's asked, word for word, or writes one (switch `agreements-write`, no migration). Part 3 proofreads the draft in Spector's panel (switch `agreements-proofread`, no migration). Part 4 finds its loose ends there, each with a change to make or undo (switch `agreements-improve`, no migration). Part 5 fills in its blanks from the client's records, each value beside where it's from (switch `agreements-fill`, no migration). Part 6 makes one from the lawyer's own words: the closest of the firm's templates goes in word for word once they pick it, and what it lacks is written or changed one at a time, when they ask (switch `agreements-draft`, no migration). How it works is under Slice 30 in [m6-agreements-next.md](m6-agreements-next.md); what it never does is under "AI slices" above.

### M7. Meetings

- ✅ Slice 1: meetings and notes (#124)
- ✅ Slice 2: people and consent (#159, migration `20261224004870_meeting_people.sql`)
- ✅ Slice 3: the Calendar link and the matter (#162, migration `20261224005070_meeting_events.sql`)
- ✅ Slice 4: action items to tasks (#163, migration `20261224005270_meeting_tasks.sql`)
- ✅ Slice 5: acceptance (#164, no migration). Every M7 slice has merged. Transcripts, recording and the AI summary are under "Later" in [m7-meetings.md](m7-meetings.md): they need integrations and live AI, so they wait for the owner.
- Redesign, Spector's take on Granola (owner, 2026-12-22): the "M7 owner" session builds the parts that need no AI first, R1 to R5 under "Redesign" in [m7-meetings.md](m7-meetings.md). Transcription, live AI and Zoom wait for the owner.
  - ✅ R1: Home and the shell: the Meetings sidebar, Coming up from Calendar with Take notes, past meetings by day, Quick note, and the Ask bar that opens Chat (#180, migration `20261224005570_meeting_medium.sql`)
  - ✅ R2: the notepad on the Docs editor: chips, a private block, templates, attendee roles, Team notes (#186, migration `20261224005670_meeting_notepad.sql`). Adds `components/docs/notes-body.tsx` (M4 reviews).
  - ✅ R3: the right panel: file it, Open in Docs as a memo to file, schedule the follow-up (#197, no migration). Its link can be posted to its matter's or client's channel (`server/meetings/channel.ts`; the message never holds the title or a note). One's own time on it is logged from there too (`server/meetings/time.ts`, saved with Invoicing's `time_entry_save`); an entry doesn't remember its meeting until M5 adds a column for it. Ask Spector came with #345.
  - ✅ R4: the client portal (migration `20261228001042_meeting_shares.sql`): from its panel, a meeting is shared with its client under a name written for them, with a recap. The portal has a Meetings section and a page for each. A recap is a client update tied to its meeting, so anything that lists or counts `client_updates` has it already. `public.portal_meetings` is the only thing that shows a client a meeting: never add the firm's title or notes to it.
  - ✅ R5: across products (migration `20261228001040_meetings_found.sql`): a meeting opens in the preview from its link in Messages, ⌘K finds meetings by title and notes, and the client's record lists them. Meetings' search and folders no longer slow down at a large firm: list meetings through `private.meetings_in` and `private.meeting_folders`, never by reading `meeting_sessions` row by row. A meeting chip in Chat waits for Chat being able to read meetings (live AI); `openRecord({ kind: "meeting", … })` is ready for it.
- ✅ A meeting still to come is shown at the time its event has on Calendar now (Dec 29, no migration), on its page and in the preview, and its time is changed there (`atCalendarTime`).
- ✅ AI from the typed notes (#345, no migration; the plan is under that name in [m7-meetings.md](m7-meetings.md)): at the top of a meeting's panel, ask about it, sum its notes up or find what they leave to be done; and in Share with the client, a first draft of the recap. Three switches, all on for the live site since Dec 29 on the owner's word, with no paid test run, so a change here reaches firms once it merges: `meetings-read`, `meetings-tasks`, `meetings-recap`. For whoever works on it next:
  - Read a meeting for a model only through `server/meetings/for-spector.ts`. It leaves out every private note, and stops when somebody at the meeting or its client declined AI use. Nothing may tell the model, or the reader, that a private note exists.
  - An answer that was given the firm's records goes only in the asker's private note, because not everyone who can open the meeting may open each record.
  - Nothing here writes by itself. A task is saved in the same dialog as one made by hand, and a recap is sent by the person who read it.
  - The card, its waiting and its Stop button are shared with Messages: `components/ai/spector-frame.tsx` and `components/ai/asking.ts`.

### M8. Review Tables

- ✅ Slice 1: tables and cells filled in by hand (#120)
- ✅ Slice 2: sources and review (#161, migration `20261224004980_review_sources.sql`; the older `review-tables/slice2-sources-review` was carried into it). Its open items are in OPEN-ITEMS under "From M8, Slice 2".
- ✅ Slice 3: versions and export (#166, migration `20261224005180_review_question_versions.sql`). Its open items are in OPEN-ITEMS under "From M8, Slice 3".
- ✅ Slice 4: acceptance (#168, no migration). Its open items are in OPEN-ITEMS under "From M8, Slice 4". The walk is `apps/web/e2e/local-review-acceptance.spec.ts`.
- ✅ Documents added together keep the order they were ticked (#188, no migration). Before it, their order was a tie, and `local-review-acceptance` and `local-review-tables` failed now and then on it.
- 🔨 Slice 5: Fill with Spector, in two parts (the M3 owner session's; the AI owner reviews). Part 1 (#436, migration `20261228001588_review_suggestions.sql`, switch `tables-fill`, off until the owner has decided on the AI limit) asks one question of the documents and suggests an answer beside its passage, to accept, change or dismiss. Part 2 (#442, no migration, the same switch) asks a document's open questions from its own menu, and every empty cell from a button above the table. What each does is in [phase-5-review-tables.md](phase-5-review-tables.md).

### S. Site, lawyer directory and claim onboarding

The public site: the landing page, sign-up, lawyer and intern profiles, the directory, a sample firm anyone can open, and the pages around them. The plan, the decisions and each page's notes are in [s-site-and-directory.md](s-site-and-directory.md). On Dec 23 the owner asked for it to go live in pieces, through Merge desk:

- ✅ **The site** (#201, `site/public`): S1 to S21, and S23, which decides what comes out when.
- ✅ **The sign-in pages** (S2, #203): Google and Microsoft buttons that say "Coming soon", always white, with a contract read, written and signed beside the form.
- ✅ **Pages stop carrying what they never open** (#206): the pages' shared server function went from 44 MB to 10 MB, and the route handlers' from 41 MB to 7 MB, so the first visitor after a quiet spell no longer waits about 1.5 seconds.
- ✅ **The article library and the Legal AI pages** (S12, #202, `site/launch`): 180 articles and 8 more pages. Six articles are out from the first day and 34 follow, two a week, until April 22, 2027. The other 140 state law and wait for an attorney to read them. **Adding or moving an article:** [content-library.md](../content-library.md).
- ✅ **Help center** (S22, #205, `site/help-center`): `/help` and 54 answers, each with the steps beside the product's real screen.
- ✅ **Share tab** (S25, #209, `site/profile-kit`, migration `20261224011990_profile_visits.sql`): a link, a business card ready to print, an email signature and a badge for a lawyer's page, and how often each brought someone. The numbers S6 left open are here.
- ✅ **Lighter pages** (S26, #213, `site/lighter-for-visitors`): public pages show up sooner, and one line of CSS that made every page of the site and the app restyle itself at each change is gone.
- ✅ **The sample firm's chat is the real one** (S27, #216, no migration): `/try` has the product's own chat box, and its answers claim only what the real chat can do. It's on the screen in less than half the time.
  - While gating it, the "Book a call…" example lost a click made as the page loaded. The server draws the sample from its own day, so that sentence named another weekday there, and the examples were keyed by their text. They're now keyed by what each one does (`function-tiles.tsx`).
  - Still open from its notes: `docs-comments.spec.ts:81` failed once on a production build (a comment 40 px from its words; the test allows 24). It passed in the full dev-server run, and nobody has checked a production build of `main`.
- ✅ **Nothing typed or pressed early is lost** (S28, `site/keeps-early-main`, no migration): on a slow connection, what someone types, chooses or presses before a page's scripts are here is kept and done once they are. It's on the public pages, sign-in, onboarding, `/try`, and the intake, signing and payment pages. **A new page with something to type in needs its own `<KeepsEarly>`: the site's frames bring it, the layout around a page can't stand in for it, and a part inside a `<Suspense>` needs one inside that `<Suspense>`.** The workspace's own pages don't have it yet (OPEN-ITEMS).
- ✅ **A consultation request sent before the page's scripts load is answered** (#223, `fix/consultation-form`, no migration). `form-without-scripts.test.ts` keeps every form in the app to the same rule: a component that keeps an action's answer binds nothing as it's drawn. What the action needs goes in the form.
- ⬜ **About**: waits for the owner's story and names.
- ✅ **Advertising rules** (S7, #212, `site/ad-rules`, migration `20261224012090_advertising_rules.sql`): notes under a lawyer's words, and a firm's, while they write, a look before publishing, the sentences some states ask for, and every published version of a lawyer's page kept to print.

**What changed for everyone:**

- **`/` is the landing page. The workspace's home is `/dashboard`.** Link to it with `HOME_PATH` from `lib/site-routing.ts`; a test fails on a link to `/`. A signed-in person who opens `/` is sent to `/dashboard`.
- **Sign-up exists, and it's closed on the live site.** Until the owner opens it, `/sign-up` says so, takes an email, and points at the sample firm. Invites work as before. The steps to open it are in the plan, "Going live with S2".
- **Signing in with Google or Microsoft isn't built.** The owner asked for the look only (Dec 23): both buttons are on the sign-in and sign-up screens, say "Coming soon" and can't be pressed. Whoever builds it starts from `components/auth/provider-buttons.tsx`.
- **There are three ways in (owner, Dec 23).** Start free trial → sign up → 3 questions → the workspace, with 7 days free. Create free profile → sign up → 5 questions → a public page and its link → the trial. Create intern profile → sign up → 3 questions → a public page and its link.
- **Not every workspace has a trial running.** An account made only for a public page has `workspaces.profile_only` set until its owner starts the trial.
- **The price is $195 a month after the trial, and nothing charges anyone yet.** Only the trial's start is recorded (`workspaces.trial_started_at`). **M5:** billing starts from that column and from `PRICE` and `TRIAL_DAYS` in `components/site/links.ts`. The owner shouldn't open sign-up before it exists.
- **There are two "not found" pages.** The app's, `(app)/not-found.tsx`, sits in the app's frame. The other, `components/site/not-found-page.tsx`, is for everywhere else, and for addresses that match nothing (`app/global-not-found.tsx`). **Never draw anything that needs the visitor's request in `(paper)/not-found.tsx`:** Next sends that file along with every page, and the app's frame in it had made every public page run a function on each visit.
- **A public page that's the same for everyone says `ensureStatic = "navigation"`** and is served as a finished file. If your change makes the build stop on one, move what needs the request into the browser or onto another page.
- **Never write a style like `html:has(…) body` or `main:has(…) .card`.** It asks the page's frame what it holds on behalf of something inside it, and then the browser styles the whole page again whenever anything is added or taken away, wherever you are. Ask the element itself: `body:has(…)`. A test (`style-reach.test.ts`) finds these.
- **The typeface of documents, Source Serif 4, isn't fetched ahead any more.** It comes with the first words set in it. If you measure words in it, measure again when it arrives (`document.fonts`, event `loadingdone`), as Docs does.
- **A file in `packages/core` does nothing when it's imported.** It only defines things: no call, no bare `import "…"`, no change to something outside it. `package.json` there says so (`"sideEffects": false`), and that lets a page leave out the parts of the library it doesn't use. 89 of our 149 pages got lighter, the payment page by almost half. A file that does something on import could be left out without a word, so a test (`no-work-on-import.test.ts`) finds it first.
- **Browsers keep a picture from `public/site` or `public/brand` for a day.** If you change one and it can't wait, give it a new name.
- **`/templates` and `/agents` lead somewhere else for now.** Both had been a mock-up anyone could open. When you build one, take its line out of `src/deploy/redirects.ts`. The old screens' parts are still in `components/modules/`.
- **Eleven migrations**, `20261224011090_site_inquiries.sql` to `20261224012090_advertising_rules.sql`. They replace nothing of yours.
- **A bar that sticks to the bottom of a phone's screen** gets `data-bottom-bar`. Without it, a field that takes the focus can end up hidden behind the bar.
- **Every page carries what any page might open.** On Vercel all the pages share one server function, and all the route handlers another. Each holds every file the build thinks one of them could read, and naming a folder in `join()` is enough to pack all of it. The library's Word and PDF files had taken both past 40 MB (10 MB and 7 MB since #206). **If your code reads files from disk:** keep big ones in a folder of their own, and give the route that serves them its own `maxDuration`, which gives it its own function (`/library/[file]` does both). `vercel inspect <address> --json` lists each function's size.

**What's out, and when (S23).** The owner doesn't want templates and articles released all at once, and Google treats a flood of pages made for search as spam.

- 425 legal templates are written. **101 come out with the site, and 324 more come out eight at a time each Monday from January 4 to October 11, 2027.** Each one's day is in `components/site/templates/releases.ts`. A new one waits in its `WAITING` list until what it says about the law has been read.
- On the live site, a page whose day hasn't come can't be opened, isn't in the sitemap, and is named but not linked by other pages. It comes out at midnight in New York, with no deployment.
- On your computer and on previews everything shows. To see the site as it will be on some day, start it with `SPECTOR_RELEASE_DAY=2027-01-15`.
- **If you add pages in numbers, give each one a day the same way.** `lib/release.ts` is all it takes: `await release()`, then `isOut(day, r)`.
- **Search engines are kept out of everything** until `SPECTOR_SITE_URL` is a real domain. An address on `vercel.app` doesn't count. The articles stay closed even then, until the owner says so and `SPECTOR_BLOG_INDEXING=open` is set.

**What each page promises, and who has to know:**

- **S7, a lawyer's public page:** it's an advertisement, and the states have rules for those. **If you add anything a lawyer types that ends up on it,** pass it through `adNotes()` in `packages/core/src/firm/ad-rules.ts` and add it to `private.member_profile_copy`. What a page holds is fixed when it's published, and every version is kept.
- **S8, `/try`:** a full sample firm in the visitor's own tab, with recorded answers and no server. It copies the look of each product, so when you change how yours looks, tell the S owner. **Its chat isn't a copy any more (S27):** it's the product's own box, sent line, answer card, citation lines and conflict list, so a change to those shows at `/try` at once. Three things to know. A link inside a shared component goes through `useAppHref()` (`components/shell/app-href.tsx`), or it would lead a visitor into the real app. The box asks for names, documents and conflicts through `chat.smart`, never by importing a server action, and `try-isolation.test.ts` fails if it does. What a sample firm can't do hides behind `chat.sample`.
- **S9, the product pages:** they state what each product does and doesn't do yet. When you ship something they list as missing, tell the S owner.
- **S10, Terms and Privacy:** written, not in effect. The Privacy policy states what the code does, so if your slice collects, keeps, sends out or stores something new, change `components/site/legal/documents.ts` in the same PR.
- **S11, `/firms/[slug]`:** edited at `/settings/firm/page`. Which lawyers show comes from the directory's own `LISTED` rule in `repo/directory.ts`, so change it there and both follow.
- **S13, the menus and the sign-up steps:** what the menus hold is in `components/site/site-nav-menus.tsx`.
- **S15, `/contact`:** letters are read at `/internal/inquiries` and answered by hand. **For any form with `useActionState`:** send it from `onSubmit` with `startTransition` (or use `components/firm/guarded-form.ts`). Passed as the form's `action` alone, React clears what was typed, dropdowns included, even when the answer is an error.
- **S16, `/check-a-lawyer`:** for any link to a state's lawyer record use `barLookup(state)` from `lib/bar-lookup.ts`, and read its `as`: two states can only be asked. **For anything laid out with `preserve-3d`:** give the container `pointer-events: none` and its parts `auto`, or the browser hands some of their clicks to the container.
- **S17, `/find-a-lawyer/<area>`:** link to a practice area's public page with `findPath(area, state?)` from `components/site/find/areas.ts`. **A practice area added to `PRACTICE_AREAS` needs an entry there** (`find.test.ts` fails without one) and a share picture (`scripts/build-site-og.mjs`). `listedPlaces` in `packages/db` says which areas have a listed lawyer in which states.
- **S18, `/legal-templates`:** the templates live in `components/site/templates/library/`, outside the database; a firm's own templates in Agreements are separate. A filled-in one becomes a firm template through `firmTemplate()` and the ordinary `create_agreement_template` action, so **if you change what that action accepts, or the markup in `@spector/core/agreements`, run `firm-template.test.ts`** (it carries all of them across). The dashboard sends someone who signed up from a template to `/agreements/templates/from-library` first (`FIRST_TEMPLATE_KEY`, read in `components/site/first-question.tsx`).
- **S19, five kinds of practice under `/for/`:** their tools (court dates from the day of service, nights per parent, a deed checker, a version compare, an ownership table) run in the visitor's browser and are **not in the product**. If your slice builds one for real, start from the tested file in `components/site/practice/` and tell the S owner, because the page's questions say Spector doesn't do it yet.
- **S20, `/product/meetings` and `/product/messages`.** **M7:** the page says Spector doesn't record or transcribe yet, and shows the five templates' headings word for word (`meeting-kinds.ts`). If you ship recording, transcripts or AI notes, or change a heading in `packages/core/src/meetings`, tell the S owner. **M3:** the page promises what Messages does: a channel opens with every client and matter, takes its name, and is read-only while the matter is closed; someone who can't open a matter can't tell its channel exists; edits and deletions stay on record. If a slice of yours does one of these differently, tell the S owner before it merges.
- **S21, `/citation-checker`:** free, without an account. **Three things moved, and the old imports still work.** The cite check's name rule (`names.ts`, `name-anchor.ts`) is now in `packages/core/src/case-names/`, because the free checker runs it in the browser: import it from `@spector/core/case-names`, and if you change it, run the tests in `packages/brain` and in `apps/web/src/components/site/cites`. `openZip` left the Excel import for `@spector/core/zip`. `@spector/sources` has a second reader of Harvard's volumes, `getVolumeIndex`, for the public page only: it answers "whose case is on this page?", and the product's cite check keeps `getCapVolume`.
- **S22, `/help`:** **if you rename, move or remove a control, run `pnpm e2e:help`** (from `apps/web`, about 20 minutes, one browser). Always by that script, and add `-g "Dana|<the article>"` for one article: it switches citation checks on and starts the file reader, and without them the articles about citations and documents fail. It does what each article says and names the step that no longer works. Change the words in `components/site/help/articles`, then take that article's pictures again with `pnpm help:pictures -g "<part of the question>"`. When you ship something people will ask about, write its article there too: about 15 lines, and the test takes the pictures. Mark what only exists on a developer's computer (a test clock, say) with `data-local-only`, and the pictures leave it out. Help in the account menu opens at the subject of the page someone is on: a new part of the app gets its subject in `components/shell/help-link.ts`.
- **Your local copy can now say "Verified".** Its citation check used to stop at "Needs review" for every correct case. It now accepts a citation when the words your brief quotes are in the recorded opinion, word for word. The evaluation runs are unchanged.

**Working on it:**

- **Design:** the owner chose the "Open Matter" direction on Dec 22. Read "Site design" in the plan before touching a public page. No page draws a phone, tablet or laptop around a screen.
- **Don't start your own version of:** a landing or marketing page, public profiles, self-serve sign-up, or new-account onboarding.
- **Tell the S owner first** if you change any of these: `proxy.ts`, the sign-up and sign-in screens, guided setup's first-visit redirect or the firm profile (M1), Settings → Team (M1), the intake form (M1), or the home page and composer (M0). The full list is in its plan.

### C. The connector: Spector inside ChatGPT, Claude and Cursor

A lawyer adds one personal link to their assistant, and it can use Spector from there. It's live. `/connect` is the public page that sets it up. The design, the roadmap and what each slice built are in [its design](../superpowers/specs/2026-12-27-spector-connector-design.md).

- ✅ Slice 1: `check_draft` and `get_check` (#259, migration `20261228000100_connector_links.sql`), the page (#262) and its place in the site's menu (#288). A free link needs no account and lasts 7 days.
- ✅ Slice 2: a member's own links, in Settings → Assistants, with their checks saved to their history (#275, migration `20261228000330_connector_member_links.sql`); `get_matter_context`, one read of a matter with where each thing came from (#279); `check_document`, which also compares a draft's facts with the matter's file (#281, migration `20261228000400_work_log_matter_fact_check.sql`).
- ✅ Slice 3a: `draft_document` and `get_draft`, a first draft from a matter's own file, with a marked blank for whatever the file lacks (#287, #289, migration `20261228000401_work_log_matter_draft.sql`).
- ✅ Slice 4: `export_word`, a draft or a checked document as a Word file, the checked one with its corrections as tracked changes (#291, #297, #302, #304).
- 🔄 The review panel, step 0: a test page inside the conversation, only for a link that ends in `?panel=1` (#325). The owner has to open it in their own Claude and ChatGPT before steps 1 to 3 are built.
- 🔒 `find_authorities`: waits for our own copy of the opinions to be loaded (#278 is merged; it needs its database), or a larger CourtListener allowance.
- ⬜ The demo test: the whole workflow in Claude and in ChatGPT, on a sample matter with planted mistakes.
- **Before real client matters go through it at scale:** signing in from inside the assistant, a switch for each firm, and a log of every call.
- **Two of its answers have no test set,** the fact comparison and the drafts, so publish no numbers for them.
- **Rules for a new tool:** it follows the client's AI use choice (`server/ai/consent.ts`), reads as the link's owner, answers within the assistant's time limit or gives an id to ask again, never puts the lawyer's text in a log, and never calls a document "verified" as a whole.
- Its switches are `SPECTOR_CONNECTOR` and the ones beside it in `.env.example`.

**Picking up a 🌿 branch or a 🔄 draft.** Read its commits and its plan's slice first, and finish it rather than starting over. `wip` in a commit's title means the slice is unfinished. A branch that was cut before newer work merged needs `git rebase origin/main` (and the migration rename below) before you continue.

## Working together across computers

Each owner runs their own computer and their own Claude Code session, so you coordinate through GitHub:

- **Before each slice,** run `gh issue list` and `gh pr list`. They show what other owners are asking and doing.
- **When you need something from another module** (a change in its files, its tables or its core folder), open an issue titled `[M1 → M2] what you need`. Don't change another module's files until its owner agrees there. Close the issue when it's settled.
- **When your pull request merges and another module was waiting on it,** comment on that module's issue or its open pull request.
- **When you update this file,** say who you are and the date. E1 writes "E1" on each one, under "E1's updates". Take the newest `main` first, change it on a branch, and open a pull request, as with code.
- **Keep them short:** what, which pull request, what you need. The repo is public: no names, client details or private links.
- **Shared places** belong to M0: the app shell, `packages/core/src/index.ts`, `packages/db/src/index.ts` and the seed. Change them in small, separate commits so other owners' rebases stay easy.

## Shipping a slice

**GitHub's CI is the gate (owner, Dec 28).** It runs on every pull request, drafts included: lint, types, every unit and database test, evals on recorded fixtures, the build, the Python service, and every migration on real Postgres. Its jobs run side by side, so don't run the full suites on your own computer as well. **CI doesn't run the browser tests:** run your module's own once per pull request, on GitHub (see "Browser tests" below). A Claude Code session called **Merge desk** merges a ready pull request once CI is green, then pushes its migrations.

1. **Branch from the newest `main`:** `git fetch origin && git switch -c <module>/<slice-name> origin/main`. Don't branch from another branch.
2. **Write the slice's tasks** in its plan file first: the files, the tests, and what's done when.
3. **Build test first,** one commit per task. For each task, run only its own tests, `pnpm lint` and `pnpm typecheck`.
4. **Look at it** in the browser: wide, tablet and phone, light mode, keyboard alone, and signed in as Priya, who is walled off from one matter.
5. **Run your module's browser tests once** (see "Browser tests" below), and leave the full suites to CI. To repeat a CI failure, run that one test file.
6. **Get one review** of the whole slice (`/code-review` in Claude Code), and fix what it finds.
7. **Open the pull request to `main` as a draft** while you work. Say what's new, what you checked, and whether it has a migration. Update the plan's row in the same pull request.
8. **When it's done and CI is green,** put your browser test results in the pull request and mark it **Ready for review**. Ready is the signal Merge desk acts on; it never merges a draft.
9. **Merge desk merges it,** or comments what's in the way. Fix it on your branch and mark it ready again. Nobody pushes to `main`: every push to `main` goes live, and GitHub won't stop you.

Then start the next slice from the newest `main`. Work on one slice at a time.

**Reading CI.**
- There are 13 checks, and they take about 7 minutes. GitHub runs about 20 jobs at once for the whole account, so with several pull requests open they queue.
- **Only three checks, all green, means the pull request conflicts with `main`.** The others don't start until you merge `main` in.
- To run one failed job again: `gh run rerun --job <id>`. Do it once. If it fails twice, it's real until you've shown otherwise.
- **A pull request that sits on another one** shows both one's commits. When the lower one merges, point yours at `main` before you mark it Ready, or it merges into the lower branch.
- **Don't push to a green pull request only to touch up this file:** each push runs CI again.

**Browser tests.**
- **Run them on GitHub,** not on your computer. Push your branch, then:

  ```bash
  gh workflow run browser-tests.yml -f branch=<branch or full commit> -f specs="local-invoices local-payments"
  gh workflow run browser-tests.yml -f branch=<branch> -f project=messages      # the whole project
  gh workflow run browser-tests.yml -f branch=<branch> -f specs="local-early" -f production=true
  ```

  Many files are split over several machines. Each has its own server, page reader and seeded database, on Linux and in UTC, as the live site is.
- **Read a part as soon as it ends:** its notes on the run's page give the counts ("Results") and name every skipped test ("Skipped"). A test that skipped itself proves nothing. The full logs open when the whole run is done, and a failed part keeps its traces for three days.
- **A browser run can get stuck before it starts** (twice on the night of Dec 28). If it's still `queued` after about five minutes, and `gh run view <id> --json jobs` lists no jobs, cancel it and start another.
- **A failure that `main` has too isn't yours.** Run the same file with `-f branch=main` to find out. The six that failed on `main` on Dec 28 are fixed (#324). In that same fix, the closing statement's table fits its page on Windows.
- **Run `local-portal-acceptance` in a run of its own.** `local-agreements-onboarding` opens matters for the same client, so after it in the same run the portal lists a second lawyer and the test fails.
- **Every run is listed under `main`,** whatever branch it tests. Note the run's number when you start it: the branch is only in the run's log.
- Left out, because a shared machine's timings mean nothing: `docs-performance` and `messages-speed`. Run those on a quiet computer.
- `pnpm e2e` is out of date: its sign-in helper no longer matches the page. CI never ran it.
- On your own computer, for one file while you write it, the local-mode tests run on the app's own small database:

  ```bash
  pnpm --filter @spector/web exec playwright install --only-shell chromium   # once
  SPECTOR_E2E_PORT=3200 pnpm --filter @spector/web exec playwright test --project=docs-setup --project=docs e2e/local-<your-module>.spec.ts
  ```

- Add your module's specs as `e2e/local-*.spec.ts` (Agreements' `local-agreements-sign.spec.ts` is the example).

## Migrations

**Numbering.**
- A new file in `supabase/migrations/` must sort after the newest one on `origin/main`:

  ```bash
  git fetch origin && git ls-tree --name-only origin/main supabase/migrations/ | tail -1
  ```

- Several owners add migrations at once, so the last two digits of a version are your module's code: M0 `00`, M1 `10`, M2 `20`, M3 `30`, M4 `40`, M5 `50`, M6 `60`, M7 `70`, M8 `80`, and work outside M0–M8 (such as S) `90`. For a second file in the same slice, use the next number (`11`, `12`).
- Take the newest version on `main`, add at least one to the minutes, and end it with your code. If the newest is `20261224003910`, the M2 owner writes `20261224004020_<name>.sql`.
- If `main` gains a newer file before yours merges, rename yours after it and leave its contents alone. When several pull requests with migrations are waiting, Merge desk gives each its number at its turn, so nobody renames twice. Numbers may leave gaps: only the order matters. The live database refuses a file older than its newest, so a finished pull request may go ahead of an unfinished one, and the other takes a later number.
- **No new number is needed for a new kind of AI use:** the work log takes any name of the form `<product>_<what it does>`.
- Never edit a file that has been merged. Every new table needs row-level security and a test in `packages/db/test/`.

**Locks.** A migration that changes tables people are using takes them all at the start, or none of them yet. One after another, it can deadlock with somebody at work, and Postgres stops one of the two.
- Copy the block at the top of `20261228000510_closing_a_matter.sql` and put your own tables in it: `access exclusive` for one you alter, `exclusive` for one whose rows you update, `share row exclusive` for one that gets a trigger or that a new table refers to.
- **On the hosted database, `create policy` also takes the strongest lock on `auth.users`** and other tables of Supabase's own, until the migration is done. So do `alter policy`, `drop policy` and `drop trigger`. That block takes those first, with a policy it drops again; leave that part out if your migration has none of the four. The in-memory tests show none of this.

**Going live.** Merging puts the code live but not the migration. Merge desk pushes a PR's migrations straight after merging it, before merging anything else (2026-12-21: two merged migrations were never pushed, and chat and firm settings broke on the live site). Until then, the new code runs on the old database, so write it to cope with that for a few minutes.

1. Export exactly what's on `main`, so nothing from a branch can slip in:

   ```bash
   git fetch origin && mkdir ../spector-live && git archive origin/main supabase | tar -x -C ../spector-live
   ```

2. Connect: `supabase login`, then `supabase link --project-ref <ref> --workdir ../spector-live`.
3. Preview: `supabase db push --dry-run --linked --workdir ../spector-live`. It must list the new files and nothing else. If it doesn't, stop and ask.
4. Push: the same command without `--dry-run`. Preview again; it should say the database is up to date. Then delete the folder.
5. Check: once the merge's deploy has finished, `curl -s https://spector-zeta.vercel.app/api/health` must show `"schema":"current"`. `"behind"` means the live database lacks a migration the live code was built with (the check answers 503 until it's pushed); `"unknown"` means it couldn't read the database's record of migrations. Production runs with `SPECTOR_ENV=production` (owner, Dec 22), so there `/api/health` shows only `status` and `schema` and no longer lists `pendingMigrations`. To see which files are missing, run the dry run in step 3.

If the Supabase tool won't start and complains about Docker, put `DOCKER_CONTEXT=default` in front of the command. Pushing doesn't need Docker, but the tool stops when the computer's Docker setting names something that's gone. Check it with `supabase projects list` before you merge, not after.

Never use `--include-all`, and never apply a change through Supabase's website or Claude's Supabase connection. Either one leaves the live database's record of migrations out of step with the repo. Only the owner, or someone they give access to, does this.

## Set up your computer

You don't need Docker, API keys or a settings file. With no database configured, the app makes a small one of its own and fills it with a fictional firm, Marrow & Lisle LLP. On Windows, work inside WSL.

1. Install [Git](https://git-scm.com), the [GitHub CLI](https://cli.github.com), [Node 24](https://nodejs.org) and [uv](https://docs.astral.sh/uv/). `uv` runs the Python checks; the app itself starts without it.
2. Sign in to GitHub with the shared account and get the code. A repo name on its own means the signed-in account's repo.

   ```bash
   gh auth login
   gh repo clone Spector
   cd Spector
   ```

3. Install and start:

   ```bash
   corepack enable     # sets up the pnpm version the repo pins; add sudo if it says permission denied
   pnpm install
   pnpm dev
   ```

   Answer yes if Corepack asks to download pnpm. Node 25 and later don't include Corepack: use Node 24, or run `npm install -g pnpm@10.33.4`.

4. Open <http://127.0.0.1:3000/sign-in> and press **Sign in as Dana**. The first time takes up to half a minute while the database is made.

**The people.**
- **Dana** owns the firm.
- **Sam** is an attorney.
- **Priya** is a paralegal who is walled off from one matter, Ridgeway. Sign in as Priya to check that something private stays private.

**Before your first commit,** set your Git email to the account's private GitHub address, because commits here are public. GitHub → Settings → Emails shows it, ending in `@users.noreply.github.com`.

```bash
git config user.email "<that address>"
```

**Things that look broken but aren't**

- `pnpm install` warns about ignored build scripts. Nothing here needs them.
- The sidebar says "Couldn't load your checks." Cite checks are off on the local database.
- Chat is missing. To get recorded replies, put `SPECTOR_FIXTURE_MODE=true` in `apps/web/.env.local` and restart. A question with no recording is answered "Spector can't help with this request."
- `/api/health` returns 500 if you copied `.env.example` and left keys blank. Delete the blank lines. You don't need that file for the local database.

**Starting the data again.** Stop the server, delete `apps/web/.spector-data`, and start it. Do this whenever you edit or rename a migration it has already run. Only one server can use that folder at a time.

**A second server:** `cd apps/web && SPECTOR_DATA_DIR=<an empty folder> pnpm exec next dev -H 127.0.0.1 --port 3710`. Putting `SPECTOR_DATA_DIR` in front of `pnpm dev` does nothing. Two servers on `127.0.0.1` share one sign-in cookie, so use separate browser profiles.

**The full local Supabase** is needed only for real sign-in and live chat. It needs Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development); CI used version 2.101.0. `pnpm install` doesn't bring the CLI, whatever the README says.

**Claude Code.**
- Sign in with the shared Claude account, and run `claude` in the repo folder.
- The plans mention "superpowers" skills. Install them with `/plugin install superpowers@claude-plugins-official`.
- The notes Claude keeps on the owner's computer don't come with the account, so this file holds what matters from them.
- The account can also reach the live database and hosting. Don't let Claude change anything through those without the owner's yes.

**Designs** are in that account too, as artifacts: "Spector Agreements — alternative designs" (the owner chose C1 for the home and row E for the agreement page) and "Spector — Chat Composer".

## Rules for every module

- **The look:** white, blue and black, as in the live app. Sentence case. Plain text unless a card saves a step. Everything works by keyboard, and axe finds nothing.
- **Each module mirrors its product.** Match how HubSpot, Google Calendar, Slack, Google Docs, Stripe, PandaDoc or Granola does it, unless the plan says otherwise.
- **Walls hold everywhere:** lists, counts, search, notifications, files and error messages. Something walled looks like something that doesn't exist.
- **Nothing leaves the firm without a lawyer.** Only owners, admins and attorneys send. O1's approval gate and Agreements' rules both enforce it.
- **Synthetic data only.** Never use real client details, in code, tests, seeds or screenshots.
- **Don't run anything that calls a paid AI model without the owner's yes.** That includes `pnpm evals:live`. Building an AI slice on recorded fixtures needs no yes.
- **Every SQL function must be callable by signed-in people and refuse inside.** `rls.test.ts` checks it.
- **The product is Spector.** Write "Spector" in copy and code, and `SPECTOR_` in env names.
- `Sheet` and `Dialog` (`components/ui/overlay.tsx`) give the keyboard back to what had it when they close, opened by a trigger or from code. Pass `onCloseAutoFocus` only to send it somewhere else.

## Agreements: where the code is

| Part | Where |
| --- | --- |
| Rules with no server in them: statuses, steps, fields, text, and the list of every action | [packages/core/src/agreements](../../packages/core/src/agreements), starting with [actions.ts](../../packages/core/src/agreements/actions.ts) and [steps.ts](../../packages/core/src/agreements/steps.ts) |
| The one way anything acts on an agreement | `runAgreementAction` in [run.ts](../../apps/web/src/server/agreements/run.ts) |
| Reads | [queries.ts](../../apps/web/src/server/agreements/queries.ts), with the home in [desk.ts](../../apps/web/src/server/agreements/desk.ts) and the client's side in [signing.ts](../../apps/web/src/server/agreements/signing.ts) |
| The firm's pages | [agreements](<../../apps/web/src/app/(paper)/(app)/agreements>): home, one agreement, templates, clauses, outbox, reports |
| The client's signing page | [sign/[token]](<../../apps/web/src/app/(paper)/(sign)/sign>) |
| The client portal | [portal/[address]](<../../apps/web/src/app/(paper)/(portal)/portal>) for its pages, [server/portal](../../apps/web/src/server/portal) and [components/portal](../../apps/web/src/components/portal) for both sides of it |
| The signed copy and its certificate | [certificate](<../../apps/web/src/app/(paper)/(print)/agreements>); `?for=outside` is the copy for people outside the firm |
| Components | [components/agreements](../../apps/web/src/components/agreements); [agreement-view.tsx](../../apps/web/src/components/agreements/agreement-view.tsx) is the page, `ai-panel.tsx` the AI beside it, `signing/` the client's page |
| Sample agreements | [seed-agreements.ts](../../packages/db/src/seed-agreements.ts) |
| Tests | `packages/db/test/agreement*.test.ts` for the database; `*.test.ts(x)` beside the code for the rest; `e2e/local-agreements-sign.spec.ts` in the browser |

**The database does the deciding.** Sending, signing, voiding and the rest are SQL functions that check who is asking. Several have been replaced more than once, so copy the newest version before you change one:

```bash
grep -lE "function (public|private)\.agreement_sign\(" supabase/migrations/*.sql | tail -1   # the file with the newest agreement_sign
```

**Rules that must not break** (the reasons are in [m6-agreements.md](m6-agreements.md), under Rulings):

- **One rule decides whose turn it is: `private.agreement_can_act`.** Never write a second version of it.
- **A sent agreement never changes.** Its text is locked and fingerprinted when it's sent.
- **The firm can sign first.** Its signature belongs to the exact text that was sent.
- **A client sees who signs,** never who approved it inside the firm or who was copied.
- **Signed agreements show on the client and the matter,** read from the agreement itself, not copied.
- **Everything goes through the action list.** A button and the chat call the same action, so add new ones to `actions.ts`.
- **E-signature is our own,** with no outside vendor. There's no email service yet, so links go by Outbox, Copy link or the lawyer's own mail app.

## Problems already hit

- **One heavy run at a time on a shared computer (owner, Dec 25).** Several sessions on one Mac running full gates, browser tests or builds at once overheat it, and fail each other's timing tests. Start each heavy run under the shared lock, `lockf -k ~/.claude/spector-heavy.lock <command>`, which waits for the one before it. One test file alone doesn't need it.
- **Turbo's test cache doesn't see migrations.** The `test` task's hash leaves out `supabase/migrations`, so after a change to a migration alone, `turbo run test` can replay an old pass as a cache hit. Run the gates with `--force`.
- **A production build leaves its route types behind.** `e2e:messages` builds into `apps/web/.next-e2e`, and its `types/validator.ts` names that build's routes. `pnpm typecheck` on another branch then fails on routes it doesn't have. Delete `apps/web/.next-e2e` before typechecking a different head in the same folder.
- **A busy computer fails tests that are fine.** Timing and randomized tests hit their limits under load. Run one gate run at a time, and run a failed file alone before you believe it. To give slow tests more time without changing what they check: `pnpm exec turbo run test --continue -- --testTimeout=60000 --hookTimeout=180000`.
- **A query can be a hundred times slower just after an import** (Dec 28, a conflict search: 11.6 seconds against 0.14). Until Postgres counts a table again it may take it for a nearly empty one, and read all of it where it should look one row up. Row-level security then asks who may read every one of those rows. Two habits prevent it:
  - In a function that row-level security asks of each row, look other tables up by the function's own argument (`where mm.client_id = c`), not by a column of the row it's reading (`= x.id`).
  - When a query looks up one record for each row, use `cross join lateral (select … where r.id = x.client_id offset 0)`.
  - To see it in a test: `analyze` while the tables are nearly empty, add the rows, then ask. `packages/db/test/steady-access.test.ts` does, and counts blocks instead of seconds.
- **Two rows written one after the other can carry the same time.** The in-memory database's clock ticks in whole milliseconds, so a test that asks what came after something has to wait a few milliseconds in between.
  `messages-sidebar.test.ts` waits 5 of them and still failed once on GitHub ("leaves what came after they looked", Dec 28), most likely because that computer's clock stepped back. It passed when run again.
- **A test about a limit "in 15 minutes" fails when the clock crosses the quarter hour.** Fix the date in the test: `vi.useFakeTimers({ toFake: ["Date"] })`.
- **Known flakes that pass when run alone:**
  - the conflict-search speed test in `packages/db/test/crm.test.ts`
  - the access-code audit test in `agreement-access-codes.test.ts` (a random id can contain the letters it looks for)
  - "walled member: the same reads as Sam" in `packages/evals/src/conversation.test.ts`
  - the property tests in core's `calendar/recurrence.test.ts`, `agreements/sections.test.ts` and `docs/paginate-notes.test.ts`
  - in a full browser-test run: `docs-chips`, `docs-comments`, `docs-styles`, `docs-editor` (save) and `docs-toolbar` (the accessibility check)
  - `local-review-tables` beside another review spec on a second worker: its Select all also ticks the other spec's records on the same matter. Run the review specs on one worker.
  - the "corner drag" test in `e2e/docs-images.spec.ts`, at its width check after Undo. It fails now and then on a clean `main` too.
- **CI's Postgres was stricter than the local one.** Calling a function without permission to run it crashes its database, so check `has_function_privilege` instead. Add `collate "C"` when a test depends on text order.
- **Next.js here is newer than most guides.** Read the matching page in `apps/web/node_modules/next/dist/docs/` before writing Next code.
- **Next keeps a page you leave hidden and shows it again on Back.** State and refs survive; only effects run again. Reset anything that should happen once per visit in the effect's cleanup.
- **Never call `scrollIntoView`.** Use `@/lib/scroll-within`, so the page itself never moves.
- **A new group in the shortcut list changes two tests:** `shell/shortcuts.test.tsx` and `docs/sheet-shortcuts.test.tsx`.
- **Don't run Prettier over a whole existing file.** It rewrites lines you didn't change.
- **Two migrations took the same version, twice.** One pair was renamed on `main`, and one branch was renamed before it merged (issue #143). Use your module's code, above.
- **The first browser-test run after a fresh install can time out at sign-in** while Next compiles the pages for the first time. Run it again before you look for a bug.
- **`; echo` hides a failed run.** A command like `playwright test …; echo done` ends with exit code 0 even when tests failed. Search the output for "failed" instead.
- **React warns about a `describedBy` prop on a DOM element** in the browser console. It's already on `main`, not from your slice.
- **More that failed under load and passed alone (Dec 25):** in a full browser-test run, `local-review-tables:37`, `docs-menus:522`, `docs-images:157`, `docs-headers:475`, `docs-editor:509`, `local-calendar-done:143` and `local-try:257`; in `packages/db`, timeouts in `local-db.test.ts` and `seed-docs.test.ts`; and in `apps/web`, `beforeAll` timeouts in test files that build a database (calendar, calendar search, imports, notifications and others).
- **A Playwright locator that matches two elements fails the test.** A form and its field with the same name both answer `getByLabel`. Find the field by role instead: `getByRole("textbox", { name: "…", exact: true })`.

## Questions for the owner

1. ✅ Answered (Dec 29): live chat stays on, and so does every finished AI feature.
2. **Who reads the e-signature consent?** A lawyer should approve the wording before a firm relies on it.
3. **Slice 24's signed-copy links: keep what it chose?** A link lasts as long as a signer's link to the signed copy: while the agreement is kept, and moving it to the trash closes it. Agreements completed before Slice 24 got their links when its migration ran.
4. **Which mail provider sends invoices?** Invoice email, reminders and receipts (M5 Slice 3b) are off on the hosted site until `SPECTOR_SMTP_URL`, `SPECTOR_EMAIL_FROM` and `SPECTOR_SITE_URL` are set in Vercel, and the from-address's domain has SPF and DKIM records.
5. **When does billing's schedule start?** Nothing calls `/api/cron/billing` yet, so reminders, retries of a failed email and a bank transfer's receipt wait for it.
6. **Who may record a payment?** Today an attorney who can read a matter can record one on its invoices, into trust included. Say if that should be owners, admins and billing only.
7. **When does sign-up open?** Four things come first: billing (nothing charges $195 yet), `SPECTOR_STAFF_EMAILS` in Vercel (without it nobody can read letters, requests or bar admissions), "Allow new users to sign up" in Supabase, then `SPECTOR_SIGN_UP=open` in Vercel. Until then people can leave an email, and someone has to write to them when it opens.
8. **What's the site's own domain?** Search engines are kept out until `SPECTOR_SITE_URL` is one. Setting it also opens the site to them, all but the articles.
9. **When may Google read the articles?** Not yet (owner, Dec 23). On the owner's word, set `SPECTOR_BLOG_INDEXING=open` in Vercel and deploy again.
10. **Which lawyer reads the 140 articles that state law, and the templates?** The articles wait for one. The templates don't: we read the law behind each, but no lawyer has. `docs/OPEN-ITEMS.md` (From S, Slice 18) says where to start.
11. **May Florida lawyers be listed?** Florida's Rule 4-7.22 has requirements for anyone who publishes lawyers' listings together and gains from the referrals. A lawyer should say whether a free directory beside a paid workspace is one, before the first Florida lawyer is listed.

12. **How much may AI spend on the live site?** Chat and every AI feature share one cap, for everything and not per month, and most of it is used. When it runs out they all stop. Ask Merge desk what's left.
13. **Where does our copy of the court opinions go?** It's about 118 GB, and the live database holds 8. It needs a database of its own; the code for it is merged (#278). Until then Research and the connector live with CourtListener's 125 requests a day, or the owner asks them for a larger allowance.
14. **Does the connector's panel show in your Claude and ChatGPT?** About ten minutes with your own accounts: add a link that ends in `?panel=1` and check a document (#325).
15. **Who gets told when the site is in trouble?** `/api/health` answers 503 when the database is behind or nearly full, but nothing watches it. An outside uptime monitor pointed at it is enough.
16. **Which services for recording and transcription?** Meetings' recording, transcripts and Zoom wait for them, as Gmail and Outlook wait for theirs.
17. **What should About say?** It needs your story and names.
18. **How are a closed matter's records deleted for good?** The plan says they're deleted when the matter closes. We suggest a separate step on a closed matter that an owner or admin confirms, never by itself. That part of Case Review waits for the answer.
19. **May AI read a client's files before anyone has set their AI use?** Today it may, and only Declined stops it. We suggest keeping that.
20. **May we connect a HubSpot test account?** The owner approves it on HubSpot's own screen. HubSpot stays off on the live site until it has been tried for real.

## Your first message to Claude Code

Replace `M<n>` with your module and its name.

```text
Read CLAUDE.md, docs/PLAN.md and docs/phases/handoff.md. I'm the owner of M<n> (<name>) on my own computer.

First check the setup works: pnpm install, pnpm dev, and confirm the module's page opens signed in as Dana.

Then read my module's plans (listed in the hand-off's table), and my module's section under "Where each module stands". Run gh issue list and gh pr list for anything that involves my module.

Then finish my module's slices in order, one pull request each: open drafts (🔄) and branches with work (🌿) first, then the rest. For each slice, write its tasks in the plan file, build test first, open a draft pull request, run my module's browser tests once, and mark it Ready for review when it's done and CI is green. Merge desk merges it. Go on to the next slice without asking me; bring me only scope questions and blockers.

Rules: branch from origin/main, never push to main, and use my module's migration code. Open a [M<n> → M<x>] issue before changing another module's files. Don't run anything that calls a paid AI model, and don't touch the live database or hosting, without asking me. The repo is public, so keep names, keys and private links out of it.
```
