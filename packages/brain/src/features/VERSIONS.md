# Feature prompts

One line a version. A new version needs a live eval before it is on ([docs/phases/ai-slices.md](../../../../docs/phases/ai-slices.md)).

## Docs: reading a document (`docs/read.ts`, `DOC_READ_PROMPT_VERSION`)

- `2026-12-28.1`: first version. Two calls on the quick profile's composer: a question answered from the document open in Docs, and a summary of it. The document goes in as numbered passages, suggested words marked and table cells with their row and column, and each point names the passages it rests on. Code drops a point that names none, and marks the numbers and quotations that aren't in the passages named. Not run live yet.
- `2026-12-28.2`: a question can be about the words selected in the document (`<selected>`), for Explain and Ask about this in the selection menu. The summary's text is unchanged but for the version. Not run live yet.
- `2026-12-28.3`: a question is answered from the firm's records too (`<records>`, `features/records.ts`), numbered on from the passages. The document comes first; a record is used for what it doesn't say, and to compare the two. The summary's text is unchanged but for the version. Not run live yet.
- `2026-12-29.1`: what's asked for may be new text or a change, not an answer: then it's handed on (`todo`), with the request said in full and the passages it's for, and nothing is written here. Code keeps the person's own words when the full request has a figure nobody said. The summary's text is unchanged but for the version. Not run live yet.
- `2026-12-29.2`: a record can be a thread of the document's comments, given only for a question about them. It says what colleagues think or ask for, and not what the document says. The summary's text is unchanged but for the version. Not run live yet.

## Docs: rewriting a selection (`docs/rewrite.ts`, `DOC_REWRITE_PROMPT_VERSION`)

- `2026-12-28.1`: first version. One call on the quick profile's composer. The selection goes in as numbered passages, with chips, merge fields, footnotes and line breaks as `<keep>` tags, beside the passages around it and those that define its terms. Six ways: more protective of our client, plainer, shorter, more formal, tighter, fuller. Code uses a rewrite only when every passage came back once with everything it kept, in order, and lists the numbers and quotations it added or lost. Not run live yet.

## Docs: a change in one's own words (`docs/change.ts`, `DOC_CHANGE_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, under the `docs-rewrite` switch. The selection goes in as it does for a rewrite, with the request and any changes asked for after it, the last draft, the whole document (or what's near, when it's too long) and the firm's records. The model names what the change came from, and says when it was asked for new text, or a question, and not a change. Code holds it to a rewrite's rules on what's kept, and lists the blanks and every day, figure, quotation and citation that's in none of what it was given. Not run live yet.

## Docs: writing something new (`docs/write.ts`, `DOC_WRITE_PROMPT_VERSION`)

- `2026-12-28.1`: first version. One call on the quick profile's composer. A request in the person's own words, the place the new text goes, the document's passages and the firm's records in; blocks out (paragraphs, headings, list items), each naming what its facts came from. What nothing gives is a `[NEEDED: …]` blank, and a case nothing names is an `[AUTHORITY NEEDED: …]` one. A change ("shorter", or their own words) sends the draft back with it, and with the changes made before. Code takes off numbers and bullets typed into a block, and lists the blanks and every day, figure, quotation and citation that isn't in what was asked for or in what the block names. Not run live yet.

## Docs: drafting a whole document (`docs/draft.ts`, `DOC_DRAFT_PROMPT_VERSION`)

- `2026-12-29.1`: first version. Two calls on the quick profile's composer. The plan: a title, up to 20 sections with a line on what each covers, and what the document needs that nothing gives, from the person's request, what they added and the firm's records; a change they ask for sends the plan back with it. Then a section: the approved plan and everything written so far in, blocks out, held to the rules for new text in a document. Code takes typed numbers off a section's name, and says block by block what's in none of its sources. A figure that's only in the plan, or that an earlier section had from nowhere, isn't a source. The records, the request and the plan come first, so every section after the first reads them from the cache. Not run live yet.
- `2026-12-29.2`: the plan is given the firm's own clauses and templates (up to 40 and 30, each with how it starts) and says which clause a section is, and which template is for the very document asked for. The model only chooses: code takes a clause no section has yet, by its number, and puts its words in from the library with no call. A section the lawyer gave the clause up for stays Spector's when the plan is changed. The section's rules didn't change. Six cases more, 22 in all. Not run live yet.

## Docs: proofreading (`docs/proofread.ts`, `DOC_PROOFREAD_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer for up to 30,000 characters: the paragraphs in, each slip out by the words as they stand and as they should be. Style is left alone, and "none" is a good answer. Code finds the words, keeps only what changes, and drops a fix that touches a number, a date, a citation, quoted words, a blank, a known name or a defined term, or that rewrites more than six words. One that could change the meaning, or is on what may be a name, is kept apart. Not run live yet.

## Docs: findings (`docs/findings.ts`, `DOC_FINDINGS_PROMPT_VERSION`)

- `2026-12-29.1`: first version. Three calls on the quick profile's composer. The document in, and its defined terms with what each covers, and words used as if they were defined, out. The document in, and its dates and deadlines out, by their own words and what happens then. Only the paragraphs that changed since a version in, with what was suggested marked, and what changed out, each point naming its changes. Code finds where a term is defined and counts its uses, keeps a date only when its words are in the passage named, and reads the day only from words that are the date itself. It says how many terms and dates it left out, and lists every change no point is about. Not run live yet.

## Docs: against the records (`docs/record-check.ts`, `DOC_RECORDS_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer. The document and the records of its client and matter in; pairs out, each an amount, a date, a time or a name copied from the document beside the same thing copied from a record. The model doesn't say whether they match. Code finds each copy where it's said to be and compares the two however they're written. A pair it can't compare is given to the person as one to look at. Not run live yet.

## Docs: filling in the blanks (`docs/fill.ts` and `blanks.ts`, `DOC_FILL_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, and none when the client's and the matter's own pages answer every blank. The blanks with the words around each, and the records of the document's client and matter in; out, which record answers which blank, with the value copied from it. The document itself isn't sent. Code finds each value whole in the record it names, puts the ones that say the same together, and gives them all when records differ. Not run live yet.

## Docs: translating (`docs/translate.ts`, `DOC_TRANSLATE_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer for each part of a document, up to 8,000 characters or 60 passages. The part's passages, with what isn't words and what looks different in tags, and how earlier parts put their terms; out, each passage once and the terms new in it. Code puts back everything that isn't words. It leaves a passage in its own language when something it holds is gone, and lists each figure, month and citation that isn't the original's, and words that lost their look. The eval cases don't judge how well it reads. Not run live yet.

## Docs: handing work on (`docs/hand-on.ts`, `DOC_HAND_ON_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, only for a request that code reads as one for a task, a date on the calendar, time, a message to colleagues or an agreement. The model says what each is and copies out the words for who, when and how long; code finds the colleague, works out the day, the time and the minutes, and leaves open what nobody said. An item that names no place in the document and isn't in the lawyer's own words is dropped. A request that turns out to be for none of these is asked as a question. Not run live yet.

## Docs: a reply to a comment (`docs/comment-reply.ts`, `DOC_COMMENT_REPLY_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: the document's passages, the thread, who the reply is from and what they typed; out, one to three sentences for them to post, with the passages it rests on. It keeps a yes, a no or a doubt they typed as it is, and writes nothing where the comment asks for a decision or the document doesn't say. Code takes out any "@" and lists each figure, day and quotation that is in neither the document, the thread nor their words. Not run live yet.

## Messages: reading a conversation (`messages/read.ts`, `CONVERSATION_PROMPT_VERSION`)

- `2026-12-28.1`: first version. Two calls on the quick profile's composer: a question answered from the conversation it was asked in, and a thread summed up as what was decided, what is open and what else was said. The messages go in numbered, with who said each and when, and each point names the messages it rests on. What holds up is decided as for a document. Not run live yet.
- `2026-12-28.2`: a question is answered from the firm's records too (`<records>`, `features/records.ts`), numbered on from the messages. What was said comes first; a record is used for what nobody said, and to compare the two. A thread's summary is unchanged but for the version. Not run live yet.

## Messages: what's new (`messages/catch-up.ts`, `CATCH_UP_PROMPT_VERSION`)

- `2026-12-29.1`: the reader's own later messages, in the channel and in the threads of what's new, are given too, so that something they've already answered isn't told as asked of them. Not run live yet.
- `2026-12-28.1`: first version. One call on the quick profile's composer for all of a person's conversations with something new, each in a block of its own with its messages numbered on from the one before. What was asked of the reader, what was decided and what changed, by conversation. Code drops a point that names no message of its own conversation. Not run live yet.

## Messages: an answer from a search (`messages/search.ts`, `FOUND_PROMPT_VERSION`)

- `2026-12-28.1`: first version. One call on the quick profile's composer: what was typed in the search box, answered from the messages the search found, each in its own conversation's block. The answer says which conversation a point is from, and doesn't join two of them. What holds up is decided as for a document. Not run live yet.

## Messages: action items (`messages/tasks.ts`, `TASKS_PROMPT_VERSION`)

- `2026-12-28.1`: first version. One call on the quick profile's composer: what's still to be done in a conversation, who has it and the words for when, as the messages have them. Code drops an item that names no message, and leaves an owner or a time empty when the item's own messages don't have those words. It works out the day itself. Not run live yet.

## Meetings: reading the notes (`meetings/read.ts`, `MEETING_PROMPT_VERSION`)

- `2026-12-29.1`: first version. Two calls on the quick profile's composer: a question answered from the notes typed at a meeting and from the firm's records, and the notes summed up as what was decided, what comes next, what is still open and what else was noted. Each person's shared notes go in as numbered lines under their name, with ticked and crossed-out lines marked, beside the meeting's details. Private notes are never given. Each point names the lines, or the records, it rests on, and what holds up is decided as for a document. Not run live yet.

## Meetings: tasks in the notes (`meetings/tasks.ts`, `MEETING_TASKS_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: what the notes leave to be done, who has it, the words for when, and whether it's the firm's to do or the client's promise. Code drops an item that names no line, leaves an owner or a time empty when the item's own lines don't have those words, and works out the day itself. Not run live yet.

## Meetings: the client's recap (`meetings/recap.ts`, `MEETING_RECAP_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: a recap for the client, from the shared notes, for someone at the firm to change. The model lists the lines it kept out as the firm's own, and code drops a paragraph that rests on one of them. It isn't given the firm's own title for the meeting, or how it's filed. Not run live yet.

## Agreements: rewording a selection (`agreements/reword.ts`, `AGREEMENT_REWORD_PROMPT_VERSION`)

- `2026-12-29.2`: "More protective" and "Fuller" ask for a marked blank (`[NEEDED: …]`), as a lawyer's own words already did. They asked for plain brackets ("[number of days]"), which didn't stop a send. Not run live yet.
- `2026-12-29.1`: first version. One call on the quick profile's composer, for the menu's ways and for a lawyer's own words, on an agreement that's still a draft. It uses Docs' rewrite for the stretches, the ways and the checks (`docs/rewrite.ts`, `docs/change.ts`), and says what an agreement is: the client is bound by it, so nothing a signer fills in, nothing of the firm's own notes or strategy, and no word on whether it's valid. Not run live yet.

## Agreements: writing a clause (`agreements/write.ts`, `AGREEMENT_WRITE_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, for a clause asked for in a lawyer's own words, on an agreement that's still a draft. It's given the clauses of the firm's library nearest to what was asked, each by a number, and says which one fits as it stands, which one it wrote from, or that it wrote its own. A clause that fits goes in as the library has it: the content is the library's, never the model's copy of it, and a number that wasn't offered is no clause. What it writes itself goes through Docs' checks for writing (`docs/write.ts`), with a line to sign on refused. Not run live yet.

## Agreements: proofreading a draft (`docs/proofread.ts`, `DOC_PROOFREAD_PROMPT_VERSION`)

- Docs' proofread and its version, on an agreement that's still a draft: its variables and its signers' fields come as what is kept, and its names on file are the client's, the matter's, the signers' and the draft's own values. It has cases of its own (`agreements-proofread`). Not run live yet.

## Agreements: a draft's loose ends (`agreements/improve.ts`, `AGREEMENT_IMPROVE_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, on an agreement that's still a draft. It's given the draft as numbered passages, the references code found that lead nowhere, and the sections of its template that code found nothing like, each by a number. It says which terms with capitals nobody defined, which two passages give one amount, date or time two ways, and which of the listed references and sections matter. Every word it names is looked up in the passage, a pair that agrees is dropped, and a number that wasn't listed is nothing. What to change is code's, and a section that goes in is the template's own. Not run live yet.

## Agreements: filling in a draft (`agreements/fill.ts`, `AGREEMENT_FILL_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, on an agreement that's still a draft. It's given the blanks and empty variables that the client's page, the matter's, the draft's recipients and the firm's rates didn't answer, with the words around each, and the client's records as the client may be told them. How to answer, and what code keeps of it, are Docs' Smart fill's (`blanks.ts`): the model names the record and code copies the value out of it, and two records that differ are both given. One rule is its own: what another agreement or an invoice charged for other work isn't what this one charges. A signer's field is never a blank, and isn't sent. Not run live yet.

## Agreements: planning one from words (`agreements/plan.ts`, `AGREEMENT_PLAN_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, before there's a draft, and one more when the closest template wasn't sent whole, which reads it in full. It's given the firm's templates and the starters by section, with their blanks, and what the lawyer says they need; no record, note or earlier agreement. It names the template for that kind of agreement, or none, and sorts what was asked for: said in the template already, said otherwise, or not there. It writes nothing: the template goes in as it is, and what it lacks is written later, a part at a time, by the calls for a clause and a reword. Code keeps only words that are in the request, copies a blank's value as it was typed, turns "there" into a change when the section doesn't have the figure, the name or the place (the client's, the firm's and the matter's names aside), tells a figure by what it counts and a length of time by what it comes to ("one and a half years" is 18 months), looks in the whole template for what they want left out, drops a name or a suggestion with a figure, a length ("a year"), a law or a place nobody gave, and lists what the request says that the plan has nowhere. Of the words given for the kind of agreement, or for who signs, it keeps what says that and no more. A template past 80,000 characters is read in part, and the plan says so. What's said of who signs is kept apart. Not run live yet.

## Invoicing: an invoice in words (`invoices/from-words.ts`, `INVOICE_WORDS_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: what a lawyer typed to have a matter billed, that matter's unbilled work by number with no hours or amounts, and the names of the firm's flat fees the words may mean, in; which of the typed words are the days, the terms, the discount, the note and the amounts, and which work they mean, out. The matter is found in code before the call. The model writes nothing: code drops a part that wasn't typed and work that wasn't given, works out what the words come to (core's `billing/in-words.ts`), and says which words no part took up. Not run live yet.
- `2026-12-29.2`: a retainer or a deposit asked for goes with the amounts, where code says it isn't a fee; a credit, a refund, money off for one thing and money already paid have no part; a cost named without an amount that's among the work is a choice of that work. Alongside, in code: an amount is a charge only when every word around it is known (`invoices/certain.ts`), number words ("$5 thousand") are read as part of it, and a bare number is never money. Not run live yet.

## Review Tables: a document's answers (`tables/fill.ts`, `TABLE_FILL_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer for one document and up to ten of a table's questions. Its pages go in numbered, up to 200,000 characters from the first, with each question's answer type and choices; out, for each question, the passage copied from a page and the answer it gives, or nothing. Code finds the passage on that page and drops the answer when it isn't there. It reads a date and a number out of the passage itself, leaves out a number it can't read for certain (a fraction, or a part of a longer number) and one in another unit than the question asks for (5% for an amount in dollars), takes only a choice the question has, and gives the passage's own words where a text answer has a figure, a date or a name the passage doesn't. A page that may answer it differently is named beside it, its own page too. When the first answer, the one that governs, doesn't hold up, no other takes its place. "Not found" is said of the pages that were read, never of the document. Not run live yet.

## Invoicing: descriptions for time (`invoices/day-words.ts`, `INVOICE_DAY_WORDS_PROMPT_VERSION`)

- `2026-12-29.2`: what someone else did is theirs, and what's still to do isn't done. Code keeps "filed", "served", "sent" or "signed", said as the person's own act, only when a finished task's name asked for it, the entry's first words say it, or the person's own note of a call opens with it. A description that gives a conclusion ("found that") is dropped. Not run live yet.
- `2026-12-29.1`: first version. One call on the quick profile's composer: what a person did on one matter in a day, each thing with what it holds, in; a description of each, as the client will read it, out. Code drops one that names a length of time, money, or a figure, day, name or quotation its own thing doesn't have, or that says something was filed, served, sent or signed when the thing doesn't. Not run live yet.

## Invoicing: a draft's descriptions (`invoices/narratives.ts`, `INVOICE_NARRATIVES_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: the words of up to 40 time lines, or of one time entry, in, by number, with no hours, day, person or rate; out, only the lines there's something to say of: better words for the same work, whether it's several pieces of work or too little to see what it was, and its own words that say what the firm thinks. Code keeps new words only when each comes from the line, in its order, and none is lost but the ones that say what the firm thinks. Not run live yet.

## Invoicing: the agreement's terms (`invoices/terms.ts`, `INVOICE_TERMS_PROMPT_VERSION`)

- `2026-12-29.2`: a limit on one kind of expense (travel, experts, copies) isn't a limit on any expense, so `whole` is false for it. Not run live yet.
- `2026-12-29.1`: first version. One call on the quick profile's composer: the terms in a client's signed agreements that decide what may be billed (rates, caps, flat fees, expense limits, what isn't billed, what needs a yes, the increment, how often), each copied from its passage, with the lines of a draft invoice it may bear on. It doesn't say whether the draft follows them. Code drops a term whose words aren't in the passage named, reads the figure out of the agreement, and compares. Not run live yet.

## Clients: the brief (`clients/brief.ts`, `CLIENT_BRIEF_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: three to five sentences on a client or a matter, as what's next, what's waiting and on whom, and what changed since the last contact. It's given the firm's records alone, with the last contact, worked out in code, as the first of them. Code drops a sentence that names no record, and one said to have changed since the contact that rests only on what came before it. Not run live yet.

## Clients: log from notes (`clients/log.ts`, `CLIENT_LOG_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: rough notes of a call or a meeting, written out as a note, with what they leave to be done and what they say has changed on file. Tasks are kept by the same code as Meetings' (`noted-tasks.ts`), and changes by the code any filled-in property goes through (`fields.ts`). Code drops a sentence that rests on no line of the notes, and says which figures weren't typed and which lines were left out. Not run live yet.

## Clients: a follow-up email (`clients/follow-up.ts`, `CLIENT_FOLLOW_UP_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: the email that follows the latest call, meeting or note, for the person asking to change and send. The note goes in as numbered lines, beside what the client may see of their own file (the matter, agreements and invoices they've been given) and the last two updates that went to them, for their tone. The model lists the lines it kept out as the firm's own. Code drops a paragraph that rests on one of them or on nothing, or that has a date, an amount or a quotation what it rests on doesn't have. The greeting and the sign-off are code's. Not run live yet.

## Clients: the next step (`clients/next-step.ts`, `CLIENT_NEXT_STEP_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: one task for a matter that has stalled, and the reason, from the firm's records and where the matter stands, worked out in code. Code drops one whose reason names no record, and keeps an open task it names as the same step only when that record is an open task. Not run live yet.

## Clients: Smart fill (`clients/paste.ts`, `CLIENT_PASTE_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: a pasted email signature, letterhead, engagement letter or list of contacts, read for the clients or the people in it. The model says who they are and which words give each detail. Code reads each value out of those words (`fields.ts`), joins an address that runs over lines, and leaves out the firm itself and its people. Not run live yet.

## Clients: Filters in words (`clients/filters.ts`, `CLIENT_FILTERS_PROMPT_VERSION`)

- `2026-12-29.2`: a condition's words are all of the part it comes from, with any "not" in it. Code finds what was typed that's in no filter and wasn't said to be left out, and says it too. Not run live yet.
- `2026-12-29.1`: first version. One call on the quick profile's composer: what a list of clients, people or matters should show, in words, as the list's own filters. It's given the words and what the list can be filtered by, and none of the firm's records. The model names a property by its number and an option by its label. Code keeps a condition only if the list would take it from a person and its words were typed, and says which words it couldn't use. Not run live yet.

## Clients: Cleanup (`clients/cleanup.ts`, `CLIENT_CLEANUP_PROMPT_VERSION`)

- `2026-12-29.2`: a reason never says two records have an email, a phone number or a website in common, since a pair that does is in Manage duplicates and isn't read here. One that says so, or says they share an address or a job they don't, gives way to code's own. Not run live yet.
- `2026-12-29.1`: first version. One call on the quick profile's composer: which look-alike clients and people are one and the same, which companies are a client written another way, and what role a job title points to. Code picks what is read, and the model answers by number. A reason with a figure, a date or a quotation that isn't on file gives way to code's own. Not run live yet.

## Calendar: an event in words (`calendar/create.ts`, `CALENDAR_CREATE_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer: one typed line in, and nothing of the firm's. Out come its kind, a title, and the words that are the time, the length, the place, the people, the client or matter, a repeat and anything else worth keeping, each copied as typed. Code drops what wasn't typed, works the day and the hours out from the words, and looks the colleagues and the matter up in what the person can open. Not run live yet.

## Calendar: the prep brief (`calendar/prep.ts`, `CALENDAR_PREP_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, when someone asks for it on an event's card: the event, the last contact and the firm's records of its client and matter in, what's at stake, what's still open and what to have in hand out. Each point rests on a record, and one that names none is left out, as is something to bring that rests only on whose matter it is. Figures, days and quotations that aren't in those records are marked. Not run live yet.

## Calendar: what needs preparing this week (`calendar/week.ts`, `CALENDAR_WEEK_PROMPT_VERSION`)

- `2026-12-29.1`: first version. One call on the quick profile's composer, held to 6,000 tokens out, when someone presses What needs preparing in My week: at most six events ahead and the calendar, tasks, offers, waiting items and promises of their clients and matters in, what's still open before each out, two for an event at most. Each item names one of those events and rests on it or on records of its own client and matter. One that rests on anybody else's is left out whole. Figures, days and quotations that aren't in those records are marked. Not run live yet.
