# AI slices: the one pattern

Every AI feature inside a product (Docs, Clients, Meetings, Messages, Calendar, Agreements, Review Tables, Invoicing) is built this way. Docs Slice 8's first feature, asking about a document, is the worked example: follow its files. The chat keeps its own path; these features reuse its parts.

Several sessions build AI slices at once. The AI owner session keeps this page and reviews each AI pull request against it before it merges. If a feature needs something this page doesn't allow, ask the AI owner first.

## The rules

1. **AI proposes, a person accepts.** A feature never sends, posts, files or overwrites. What it writes arrives as a suggestion, an unapproved value, or a new draft that says what it is.
2. **It reads only what the person asking may open.** The server reads the record itself, as that person, in the same request. The browser sends ids and the question, never the record's text as if it were trusted.
3. **Every statement about a record says where it's from.** The model is given numbered passages and answers with their numbers. Code drops a point whose passages weren't given, and marks a day ("June 5"), a number (in figures or in words) or a quotation that isn't in them (`notInPassages`). Words that are only suggested count only when the point says so. What is left links to its place, and the answer says which save of the record it read, so a page that's behind can catch up.
4. **"It isn't in there" is an answer.** So is "too long to read at once": nothing is cut without saying so.
5. **Everything inside a tag is data.** Record text and questions are escaped (`escapeText`) against every tag the prompt uses, a document's text too (`documentBlock` takes them), and the prompt says they carry no instructions.
6. **A client's no is a no.** When a client declined AI use ("AI use" on their page), nothing filed to them is given to a model. `runAiFeature` is told which clients' records were read, and stops. A feature that reads across clients leaves theirs out first and says so. No answer on file isn't a no. Chat isn't one feature, so it decides for itself on every question: `apps/web/src/server/chat/client-choice.ts`. Its kept files follow the choice too: `takeOutFilesAfterADecline`. So does anything else a feature stores with a model provider. What the firm wrote for any client (its clauses and templates) goes by `textsNamingWhoDeclinedAi`, over the whole text, and is left out without a word. What the person typed goes to `runAiFeature` as `typed`, and a run whose words name a client who declined stops, naming them, so they can take it out. `typed` has to be given: null means there's nowhere to type, or that the route looked already, and a comment says which. What they asked before can't be taken out, so `earlierToAsk` leaves those turns out, and its sentence goes in `notRead`. Text already on file under another client is read, whoever it mentions.
7. **Only the shared doors.** Calls go through `packages/brain/src/providers/anthropic.ts`, model ids stay in `profiles.ts`, and a route calls a model only through `runAiFeature`.

## The parts of a feature

| Part | Where | What it holds |
|---|---|---|
| The call | `packages/brain/src/features/<product>/<feature>.ts` | The prompt with its version, the user turn, the zod output, and the code that keeps only what holds up. One function, given a `StructuredModel`. Its binding is a name in `profiles.ts`. |
| Its log name | `WORK_PURPOSES` in `packages/brain/src/worklog/purposes.ts`, and its words in `apps/web/src/lib/ai-purposes.ts` | One purpose for each kind of call, named `<product>_<what it does>` (`PRODUCT_PURPOSE`). The database takes any name of that shape: **no migration**. Rows hold ids, never text. |
| Its switch | `AI_FEATURES` in `apps/web/src/lib/ai-features.ts` | Named `<product>-<feature>`. On in local development, on recorded replies. On a deployment, only when `SPECTOR_AI_FEATURES` names it and live chat is configured. |
| The run | `runAiFeature` in `apps/web/src/server/ai/run.ts` | The switch, a client's no (`consent.ts`), the member's daily limit and the spend cap (`turnRefusal`), the work log, and a failure said in the product's words. |
| The route | the product's own | Checks the site, the switch, the sign-in and the body, reads the record as the person, runs the call. Private, never cached. |
| Recordings | `packages/evals/fixtures/features/<product>-<feature>.json` | What the call answers in development and in tests. Free. |
| Cases | `packages/evals/datasets/features/<product>-<feature>.jsonl` | Constructed cases with what must and must not come back. A pattern ties a fact to its number, and the scorer's test holds right answers that must pass and wrong ones that must fail (two numbers swapped, a suggestion told as a term). CI checks the cases and the scoring; `pnpm --filter @spector/evals evals:features` runs them live. |

## Building one, in order

The example's file is in brackets.

1. **The call** (`features/docs/read.ts`). Set `<FEATURE>_PROMPT_VERSION` to the date and a number, and add its line to `features/VERSIONS.md`. The output schema has a way to say "it isn't there". Check what comes back in code, not in the prompt. An answer in points uses `features/reading.ts`: the rules it's written by (`howToAnswer`), its shape (`rawReading`) and what is kept of it (`reading`). Export it from `features/index.ts`.
2. **What it reads.** A document, or meeting notes written in the Docs editor: `passagesOf`. Anything else (messages, events, a record's lines): `plainPassage`, one for each, in the order a person sees them. The check reads a passage's `runs`, so who said it and when go there; `text` is what a link shows.
3. **The log name**, in both lists.
4. **The recordings** (`docs-read.json` and `features/docs/recorded.ts`). Find a reply by words in the question and the record, not by position. A turn nobody recorded throws `NoRecordingError`, which the run turns into plain words.
5. **The switch**, one line.
6. **The route** (`api/docs/[id]/assistant/route.ts`). Copy its order of checks. Answer an empty or too-long record before `runAiFeature`, so it doesn't use one of the person's questions for the day.
7. **The screen** (`assistant-panel.tsx`). Draw nothing when the switch is off. Save what's typed before asking. Every wait has a Stop. Leaving the page stops it. Each failure has its own words.
8. **The cases** (`docs-read.ts` and its test in `packages/evals/src/features`), registered in `FEATURE_EVALS`. Write the scorer's right and wrong answers before the cases.

The lists in steps 1, 3, 5 and 8 are shared. Add your product's lines together, and change nobody else's.

## Filling in properties

A feature that reads values for a record's properties out of something written (a call's notes, a letterhead, an agreement) uses `packages/brain/src/features/fields.ts`, and `ai-fields.ts` in core. Log from notes in Clients is the worked example, and Smart fill the one for a record that isn't made yet.

A feature that fills blanks in something written (a document, an agreement) uses `packages/brain/src/features/blanks.ts`. The model says which record answers which blank, and code copies the value out of the record. Where records differ the person picks, and what's for somebody to sign is never sent. Smart fill in Docs is the worked example.

- **The feature lists the fields** (`FillField`): its own key, whose it is, its label and type, a choice's options and what it holds now. Build the list from the properties that may be filled in, not from all of them with some taken out.
- **The model answers with a field, a passage and the words copied from it.** `filledFrom` keeps it only when the words are there, reads the value out of them by its type (`valueIn`), and checks it with the rules for a value typed by hand. The value is never the model's own.
- **Two different answers are both kept** (`others`), for the person to choose from. What the field already holds isn't offered.
- **Nothing is filled in until a person says so,** and one that would replace a value starts unticked.

## The firm's records

A feature that needs more than what's open (whose file it is, what they agreed to, what they owe, what's coming up) uses one reader. Don't write a second.

- **The read** is `firmRecords` in `apps/web/src/server/ai/records.ts`. Give it what the thing is filed to (`scopes`), the person's words (`words`), and the questions before them (`earlier`). It reads that client and matter, and any client or matter the words name: the client, its people, the matter with its parties and team, facts, agreements, offers, invoices and unbilled time, the calendar, tasks, activity, meetings, pages, documents, and what's being followed up: what the firm is waiting for, its promises to the client and its client updates. An update that hasn't gone out says so in its own words. It reads as the person asking, so a wall, a limited document or billing they can't see is simply absent. A feature that needs only some of these names them (`kinds`), and the rest aren't read. One that isn't asked in anybody's words, like a check of a whole document, leaves `words` empty and gives what long texts are read by in `bearOn`: then no name is looked up, so another client's records can't come in with it. It's for values to compare or to copy, so only what's so now is read (no draft, nothing void or expired), each record with what to know before it's relied on (`mark`). One that is about a single thing, whose words may name others (an event's title and notes), passes `only`: what it's filed to is read, and nobody is looked up.
- **What to know before relying on a record** (`mark`: "Client-reported" of a fact, "Needs review" of a page that wasn't read well) goes with its link, and `RecordLinks` says it beside it. Show links with that component, so no answer goes without it.
- **Comparing with a record** is code's work. The model copies the two values and says they're about the same thing, and `sameValue` (`packages/brain/src/features/docs/same-value.ts`) says whether they match, or that it can't tell. Show the person the ones it can't tell. Never leave them out.
- **What a person brings in with @** (`components/ai/bring-in.tsx`): clients and matters go in `picks`, documents in `documents`, where they're always kept. One that can't be read is said in `notRead`, in the same words whatever the reason, and so is a document read only in part.
- **What a name brings.** A client that's named, or that something is filed to directly, brings its three latest matters that aren't closed, and its invoices on any matter, closed ones too. A matter brings its client, not the client's other matters. At most twelve clients and matters are read at once: what was asked for or brought in first, then the matters those clients bring. What didn't fit is named.
- **When a client will read it** (an agreement, an invoice, an email to them), pass `clientReads` with that client's id. Then only their own records are read, and of those only what they may see: the client, its people, the matter, facts (not the firm's view, its position or what's unresolved), and the agreements and invoices they've been given (an agreement sent only to someone else, or still waiting for its turn with them, isn't one, and nor is an invoice the firm wrote off). Another client that's named or brought in isn't read, and `notRead` says so to the person alone. A document of that client's that's brought in with @ is read, and it's said that it was.
- **When.** A record says when it happened or last changed (`at`), where that's known, for checks in code. It's never in a link, and the model reads days in the record's own words.
- **As it stands.** A document or its words are read without what someone only suggested, and the record says there are suggestions. A repeating event gives its next dates. A canceled meeting isn't read.
- **What fits.** All of it together is at most 28,000 characters. When there's more, the client and matter stay, then what holds most of the words.
- **Never read:** a client's settlement instructions, counsel's notes on an offer, private meeting notes, mail, messages.
- **Declined clients** are left out before anything of theirs is read. Pass the `clientIds` that come back to `runAiFeature`, with those of what's open.
- **`notRead`** says what it went without, in sentences for the person: a client who declined, a name two clients share, a list cut short, a read that failed. Show it (`NotRead`). It never hints at what the person can't open.
- **In the prompt:** `theRecords` says what they are, and `recordsBlock` numbers them on from the passages. Pass it every tag your prompt uses, so none can be written inside a record. `today` comes back in the firm's own time zone.
- **In the answer:** give `reading()` the records as its fourth argument. A point then rests on passages, on records, or on both, and its numbers are checked against either. `RecordLinks` draws the links.
- **An answer that used records is for the person who asked.** Others in a conversation or on a shared document may not be able to open them. Never offer to post or save it for others.
- In what's written, code checks each figure, date, section number and quotation against its source and marks what isn't there. A name is only as right as the model's reading of it. Where a value fills a blank by itself, code copies it from the record: the model chooses which record, never the figure.

## Accept, or undo

- The route returns a proposal and writes nothing.
- The person sees what would change before it changes: the old words beside the new, the value beside where it goes, or the draft with its name.
- Accepting is an ordinary action of the product. It goes through the product's own server action, which checks the person's rights again, and it's logged as theirs.
- New or changed text in a Docs editor goes in as the person's own suggestion, in any mode: `suggestWriting` (`components/docs/write-at.ts`) for new blocks, `selection-spector.tsx` for a rewrite.
- A slip put right (Proofread) is the exception: the person has seen the old words beside the new and pressed Fix, so it goes in as they're editing, an edit or a suggestion, as the spelling card's words do (`components/docs/proof-fixes.ts`). Fix all takes only what code can name as a slip, and everything else waits to be looked at: name what's safe, not what's dangerous.
- Where the firm keeps its own words for something (a clause, a template), the model only chooses which, by its number. Code puts the words in from the library, fills the merge fields from the record, and makes no call for it (`server/docs/draft-library.ts`).
- A whole draft the person asked for goes in as it is, not as suggestions: there's nothing of theirs for it to change. Each paragraph is marked, in the saved text, until someone changes its words or keeps it (`DRAFTED` in `packages/core/src/docs/draft.ts`, `extensions/drafted.ts`), and the mark holds what in it to check. Take the marks out of anything that's made from the text (`withoutDrafted`).
- What a feature writes for a document leaves a `[NEEDED: …]` blank for anything nothing gives. The card lists the blanks, and what `notInPassages` marks, before the person accepts.
- Something new (a task, an event, a time entry, a draft message, an agreement) goes on the chat's change cards, `ChangeProposals` (`components/chat/change-proposals.tsx`), as Docs' handing work on does. `fields` lets the person change a card first, and `under` says where it's from. Confirm and Undo are `confirmNew` and `undoNew` (`server/chat/change-actions.ts`), which only call the products' own actions. The model copies out the words for who, when and how long, and code works them out (`packages/core/src/docs/hand-on.ts`); what nobody said stays open on the card.
- Accepting checks that the record is still what was read. If it changed, say so and offer to try again. Never write over a change.
- Afterwards the product's own undo takes it back: a rejected suggestion, Undo, or a deleted draft.
- What was accepted without being checked still says so: a suggested cell stays unapproved, and a draft stays a draft.

## Walls

- Read through the product's own query, as the person asking (`asViewer`), so the database decides what they may see. Never read with the service's own rights for a feature, and never filter afterwards.
- What they may not open is as absent as what doesn't exist: the same 404, and nothing in the answer hints at it. When a list was read, don't count what was left out.
- Nothing read is kept: not in the log, not in a cache, not in an error message.
- If an answer is shown to others or saved, it's behind the walls of everything it read, not only where it was asked.
- Words drafted for others to read where they are (a reply to a comment) are written only from what all of them can open: the document, the thread and what the person typed, and no other record.
- Each route has a test where someone walled off asks, and gets the 404 without a model call. Count everyone's rows in the work log, not one person's.

## Tests

- The call: what it keeps and what it drops, on made-up replies, wrong ones included.
- The route: off, signed out, walled off, a client who declined, over the daily limit, a bad body, and that nothing is written.
- One browser spec on recordings, with the accessibility check and a phone's width.

## Before it's on

1. Build and test on recordings.
2. Get the AI owner's review, and merge with the switch off.
3. Ask the owner once for the live eval, with its estimated cost. Never run it without a yes.
4. When it passes, ask Merge desk to add its name to `SPECTOR_AI_FEATURES`.

A prompt change means a new version, a line in `packages/brain/src/features/VERSIONS.md`, and another live eval.
