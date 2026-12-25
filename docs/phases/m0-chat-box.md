# M0: the chat box ("The glide" with smart chips)

**Approved by the owner on 2026-12-23**, from the design canvas: design 3, "The glide", with the integrations where the microphone was, smart chips in the sentence, and seven behaviours ("the 7"). The same day the owner asked for the setup section to come off Home; that ships here too.

**Goal:** one box where a lawyer writes a sentence and Spector works out what to do with it. Names, files, dates, cases and apps turn into chips as they're typed. The verbs under the text (Ask, Check, Write, Do) follow the sentence, and the button says what will happen.

**Modeled on:** Google Docs' smart chips, inside ChatGPT's box.

## The seven behaviours

1. **Follows your integrations.** "email" keeps its word and carries the connected mail app's logo. `@Gmail` works too.
2. **Asks for what's missing.** An empty chip ("who?", "which file?") waits where the answer goes. Tab opens the list.
3. **Finishes names.** Type the start of a name; Tab completes it.
4. **A chip opens.** Click it to choose another person with that name, one part of a document, or another time.
5. **Catches mistakes.** A time someone is busy, a case that isn't where the citation says, a privileged document going to the other side or into a letter.
6. **Connects an app from the sentence.** An app that isn't connected shows as an outline and opens its page in Integrations.
7. **Backspace gives the words back.** A chip made for you is one key from plain text.

## Rules

- **Only what works is shown.** Every integration is still "Coming soon", so an app's chip says that, and nothing pretends to send. Messages are written in the chat. Events, invoices and agreements open filled in, and nothing is saved until the person saves it.
- **Everything is read as the member**, with row-level security: a name behind a wall is never offered, never recognized, and never sent to the model.
- **A question without chips is sent and answered exactly as before**, byte for byte.
- **Chips are guesses the person can see.** A wrong chip changes what is asked, so a word that is only a word is left alone:
  - A name that is also a word (Will, Mark, Grant) needs its capital, and never at the start of a sentence. So does a client called by ordinary words: "superior court" isn't Superior Roofing LLC. The server holds the list of ordinary words and tells the box which of its own names are on it.
  - A document needs "the", "my", or its whole title (one of two words, with both capitals: "Exhibit B"). By one word ("the lease") it's only the one document of the client in view, and never one beside a file that's already here.
  - A day or a time is a chip when the sentence books something. "We met Friday at 10" and "the hearing was moved to January 5" are words. "At 5 people were there" isn't five o'clock.
  - `@` always works.
- **What is typed stays in the browser** until it's sent. Names are matched there, against a list loaded once.
- **A pasted text is something to read, not an order.** Past 200 characters it's marked as pasted. When the person's own words point at it ("is this right?"), its names stay words and it asks for nothing itself.

## How it's built

| Part | Where |
| --- | --- |
| The logic: names, dates, functions, what's missing, completion, warnings. Pure, tested. | `apps/web/src/lib/smart/` |
| The box: the editor, chip, card, @ list, slider, tiles | `apps/web/src/components/composer/smart/` |
| Names and a document's text, as the member | `GET /api/composer/names`, `GET /api/composer/documents/[id]` |
| What goes with a question: its chips by place, and the documents it reads, by id | `lib/smart/sent.ts` |
| The same, checked as the member before anything is counted: each document read as it is now, each name described | `server/composer/turn.ts` (`namedInTurn`), in `POST /api/chats/[id]/messages` |
| Who and what the names are, for the model: `<named>`, data and never a source | `packages/brain/src/conversation/prompt.ts` |
| A sent question with its chips, stored with the message (JSON, no migration) | `components/chat/sent-words.tsx` |

- The editor is ProseMirror, which Docs already ships. It loads after the page. Until then, and for a visitor, the box is the plain field it was.
- A chip is Docs' own chip on the clipboard, so chips copy between the box and a document.
- Twelve functions, three under each verb. What the sentence asks for picks one; a tap pins one; after sending it goes back to following the sentence.

| Ask | Check | Write | Do |
| --- | --- | --- | --- |
| Answer | Citations | Document | Invoice |
| Research | File review | Agreement | Event |
| Strategy | Conflicts | Message | Debrief |

## Decided while building

- **The slider turns once.** It holds what the words said while the next word is typed, and lets go when the person pauses or sends. "Bill R" doesn't flash back to Ask on the way to Ridgeway.
- **Esc leaves it out.** Where Spector can't go on without something (a file to review), Send opens its list. Esc there turns the box to Ask, and the words go as a question. In a chat, "review this" goes without a file: it may be about what was just said.
- **A tile asks only for what isn't there yet.** "Needs a file" goes once one is attached or named, and "Needs a matter" once the sentence or the chat has one. The same rule (`missingFrom` in `lib/smart/needs.ts`) draws the empty chip in the box, so the two never disagree.
- **What isn't open says so.** While citation checking is off, its tile reads "Not open yet", a press says the same with a link, and `/cite-check` isn't listed. A file dropped in is reviewed instead.
- **The mode control reads "Auto"** until something is set by hand; then it names what holds, and "Auto" lets go of it.
- **"/" opens at the text**, the same list as "@".
- **An agreement opens on the template the words ask for**, for the client, matter and signer they name.
- **An invoice or an agreement is for who the words say it's for.** For someone the firm doesn't know, it opens for nobody and the person chooses: never for another client who happens to be in the sentence.
- **A conflict check looks up every name it was given**, known or not, in pieces when the list is long. If any piece fails, the check says it didn't run. "Run a conflict check on them" asks which name.
- **A sentence the box writes itself is whole before anything is done with it.** A key, Send, or leaving the page halfway through an example puts the rest in first.
- **Leaving the page keeps the box as it was**: the words, the chips, the caret, Undo, and which words were pasted or turned back into plain text.
- **A document named in a question is read with it, and stays for the next one**, as a chip above the text, until it's taken out. A follow-up is most often about the same thing. A message or a letter reads them too, and the line under the box says which.
- **A question or a text reads up to five documents**, all of each or one part, 4 MB together. Past five kept, the oldest falls off; a sentence that names more is told so and keeps its words.
- **Asked to write, Spector writes.** A message, a letter or a write-up is written from what they type and the documents they name, attach or keep, never answered in points or with "which document?" (see "Writing from a file").
- **"Is this still good law?" is a question.** The chat answers it from the case's own treatment. "Is this case real?" and "Shepardize" run the citation check.
- **A matter is known by its whole name, its number, or "the Ridgeway matter".** Half a name can be followed by anything ("the Ridgeway acquisition agreement"), and a wrong chip is worse than none.
- **A new chat is filed on the first client or matter its question names**, and the line under the box says when a matter's fact sheet is read.
- **A sent question looks like the box did.** A record's chip opens its page. Copied, it is the sentence, and nothing that is only drawn.
- **Typing never waits for the page.** Words typed while it loads are in the box, with the caret where it was.
- **Sending doesn't either.** Send pressed while the page loads goes once the box is awake and knows the names in the sentence, and goes once. Before, the browser loaded the page again and the words were gone. A sentence the page opened with (the sample firm's first question) can't be changed for that moment, because the change would be lost.
- **The sentences to try step aside** as soon as someone writes words of their own, and nothing on the page moves.

## Writing from a file

**Approved by the owner on 2026-12-24:** "let emails and letters read the file I name". It loosens the ruling of 2026-12-07 for writing only. A question sent with a document is still answered from it in the fixed order, each quotation checked.

- **What is written:** a message, a letter or another document, or notes written up. The box decides from the words, and the button says so before it's sent: "Email Marcus about the lease amendment", and "Summarize the lease in an email to Marcus" too. "Write a summary of the lease" is still a question about the lease, so it gets the checked answer.
- **What it's written from:** what they type, their earlier messages in the chat, and the documents they name, attach or keep, up to five. The line under the box names them. The matter's fact sheet, its records and the checked answers above it in the chat are not read.
- **What it says about itself:** "Written from Lease amendment, not checked against it", above the text from its first word, and in the Defense Report. The names are stored with the answer (JSON, no migration).
- **What is checked:** every quotation is looked for in the documents and in the member's own words, in code; one that isn't there is marked. Cases it names are looked up. A name, date or amount the document doesn't hold is left as a blank to fill in.
- **"Make it shorter" changes that text.** Code finds it (`changesTheText`), only in a chat that holds a written text. It keeps its documents and its label. Any other message is sent no text that was written from a document.
- **"Marked privileged" warns for letters too**, and for a document kept from the question before. One click takes it out.

| Part | Where |
| --- | --- |
| Whether a turn writes, and from what | `packages/brain/src/conversation/writing.ts` |
| The writer's instructions and what it's sent | `WRITING_PLAYBOOK`, `writingUserTurn` in `prompt.ts`; notes in `VERSIONS.md` |
| The label | `generalAnswerLabel` in `packages/core/src/answer.ts` |
| Its test cases: the text itself and not points, its documents on the label, quotations marked rightly, an instruction planted in a letter ignored | `document_written` and `conv-planted-letter` in `packages/evals`; gate `conversation.document_written_wrong` = 0 |

## Tasks (one commit each, test first)

1. Home without the setup section.
2. The sentence logic.
3. The names and documents routes.
4. The chip editor, its card and the @ list.
5. The glide: slider, settings, button, tiles.
6. Warnings and their fixes.
7. Chips on the server: checked, stored, described to the model, shown in the sent message.
8. Browser test, the look at every width, hand-off notes.

## Not in this slice

- Sending anything outside Spector, and connecting an app: they wait for integrations.
- A message or a letter written from the matter's fact sheet or records. The box says the fact sheet isn't read, before it's sent.
- A live run of the prompt changes (`2026-12-23.1`, and the writer's `2026-12-24.1`): they have passed the recorded evals only. `pnpm evals:live` spends money and waits for the owner.
- The same box on every page ("On every page" on the canvas). The parts here are built to be reused for it.
