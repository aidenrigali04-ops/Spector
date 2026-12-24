# M0: the chat box ("The glide" with smart chips)

**Approved by the owner on 2026-12-23**, from the design canvas: design 3, "The glide", with the integrations where the microphone was, smart chips in the sentence, and seven behaviours ("the 7"). The same day the owner asked for the setup section to come off Home; that ships here too.

**Goal:** one box where a lawyer writes a sentence and Spector works out what to do with it. Names, files, dates, cases and apps turn into chips as they're typed. The verbs under the text (Ask, Check, Write, Do) follow the sentence, and the button says what will happen.

**Modeled on:** Google Docs' smart chips, inside ChatGPT's box.

## The seven behaviours

1. **Follows your integrations.** "email" keeps its word and carries the connected mail app's logo. `@Gmail` works too.
2. **Asks for what's missing.** An empty chip ("who?", "which file?") waits where the answer goes. Tab opens the list.
3. **Finishes names.** Type the start of a name; Tab completes it.
4. **A chip opens.** Click it to choose another person with that name, one part of a document, or another time.
5. **Catches mistakes.** A time someone is busy, a case that isn't where the citation says, a privileged document going to the other side.
6. **Connects an app from the sentence.** An app that isn't connected shows as an outline and opens its page in Integrations.
7. **Backspace gives the words back.** A chip made for you is one key from plain text.

## Rules

- **Only what works is shown.** Every integration is still "Coming soon", so an app's chip says that, and nothing pretends to send. Messages are written in the chat. Events, invoices and agreements open filled in, and nothing is saved until the person saves it.
- **Everything is read as the member**, with row-level security: a name behind a wall is never offered, never recognized, and never sent to the model.
- **A question without chips is sent and answered exactly as before**, byte for byte.
- **Chips are guesses the person can see.** A word that is also a name (Will, Mark, Grant) needs its capital, and never at the start of a sentence. A document needs "the", "my" or its title. `@` always works.
- **What is typed stays in the browser** until it's sent. Names are matched there, against a list loaded once.

## How it's built

| Part | Where |
| --- | --- |
| The logic: names, dates, functions, what's missing, completion, warnings. Pure, tested. | `apps/web/src/lib/smart/` |
| The box: the editor, chip, card, @ list, slider, tiles | `apps/web/src/components/composer/smart/` |
| Names and a document's text, as the member | `GET /api/composer/names`, `GET /api/composer/documents/[id]` |
| Chips with a question: checked, stored with the message (JSON, no migration), described to the model in `<named>` | `lib/chat-server.ts`, `packages/brain/src/conversation/prompt.ts` |

- The editor is ProseMirror, which Docs already ships. It loads after the page. Until then, and for a visitor, the box is the plain field it was.
- A chip is Docs' own chip on the clipboard, so chips copy between the box and a document.
- Twelve functions, three under each verb. What the sentence asks for picks one; a tap pins one; after sending it goes back to following the sentence.

| Ask | Check | Write | Do |
| --- | --- | --- | --- |
| Answer | Citations | Document | Invoice |
| Research | File review | Agreement | Event |
| Strategy | Conflicts | Message | Debrief |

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
- A written message or document reading an attached file: the server answers any turn with a document in the fixed answer order (owner, 2026-12-07). The box says it names the file and doesn't read it.
- The same box on every page ("On every page" on the canvas). The parts here are built to be reused for it.
