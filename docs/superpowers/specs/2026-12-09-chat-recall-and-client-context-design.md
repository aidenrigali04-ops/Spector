# Chat recall and client context: design

Status: proposal approved by the owner 2026-12-09. Calls marked *(call)* were made in this doc.

## Why

Lawyers work across many chats. "Prepare an agreement for @ the landlord agreement from last chat" must work without pasting the agreement again. The same goes for "the clause you wrote earlier" in a long chat. Today every chat is sealed (only `/remember` notes and the matter's facts and checks cross over), and within a chat only the last 6 turns and a summary reach the model, so older drafts survive only as a summary.

Lawyers also want to keep what Spector produces. Highlighting part of an answer and adding it to the client's record in Clients turns a good answer into lasting client context.

## Goals

- A reference to earlier material in plain language is found and used: "from last chat", "the lease we drafted Tuesday", "the clause from earlier".
- Typing @ in the composer picks a past chat exactly.
- Every answer that used recalled material shows which chat it came from, with one tap to swap it.
- Highlighting text in an answer adds it to a client as a note, linked back to the chat.
- Chats on that client's matters see the client's notes as context.

## Non-goals

- Searching other members' private chats. Only chats the member can already open are searched.
- Semantic or vector search. Postgres full-text search plus recency is enough for titles and drafts. Revisit if misses show up.
- Writing to HubSpot itself. "Clients" is Spector's own CRM module, built HubSpot-style.

## Anti-goals (failure even if it works)

- Using the wrong chat silently. When two chats match about equally, Spector asks which one.
- One client's material reaching another client's matter without the member choosing it.
- A walled matter's chat ever reaching a member outside the wall.

## Approaches considered

1. **Plain language only.** The router detects the reference and code searches. Natural, but it can pick the wrong chat and offers no precise way.
2. **@ picker only.** Exact, but "from last chat" typed in plain words would still fail, which is the owner's example.
3. **Both, with a visible source chip** (chosen). Plain language works, @ is exact, and the chip makes every recall visible and correctable.

## How it works

### 1. Detecting a reference

- The router's decision gains `recall: null | { scope: "this_chat" | "other_chats", about: string, last: boolean }`.
  - `about` is the thing referred to, such as "landlord agreement".
  - `last` marks phrases like "last chat" or "previous chat".
- Code also detects it deterministically (`refersBack` in route-guards: "earlier", "above", "before", "last/previous/other chat", "we drafted/wrote", a weekday or date with a drafting verb), so a router miss never loses it.
- An @-picked chat arrives as `recall: [conversationId]` on the turn. It is used as-is, with no search.

### 2. Finding the material

- **This chat:** search this conversation's stored assistant answers older than the history window for `about`. Take the best match, newest first on ties.
- **Other chats:** search the member's own chats and chats shared with them.
  - Searched: the current matter's chats and chats with no matter.
  - Chats on other matters are used only when the member names them: by @, or by naming that client or matter in the message *(call)*.
  - "Last chat" means the most recent other chat in that scope that has an answer.
  - Ranking: full-text match on title and answers, ties broken by recency.
- All reads go through `asMember`, so RLS keeps walls and shares exactly as they are.
- **Ambiguity:** if the top two scores are within 20% of each other, the turn is a clarify: "Which one: Landlord agreement (Dec 8) or Lease renewal notes (Dec 5)?", with both offered as chips *(call)*.
- **Nothing found:** one sentence saying what was looked for, and an offer to use @. Never "Which document?".

### 3. Using the material

- The recalled answer's text, capped at 12,000 characters (start and end kept when longer), goes in a new escaped tag: `<recalled from="Landlord agreement" date="2026-12-08" matter="…">`.
  - The general and composed playbooks say it is the member's earlier work in Spector, to be used as asked.
  - It is not a legal source, so the composed path never cites it as one.
- A new event, `recalled { conversationId, title, matterName, at }`, comes before the answer. The UI shows the chip "Using: Landlord agreement · Dec 8" with Swap, which opens the @ picker and resends the turn with the chosen chat.
- The message stores `recalled_from` (conversation ids) for audit and for reloads.

### 4. The @ picker

- Typing @ in the composer opens a list: recent chats (title, date, matter), filtered as you type, keyboard first.
- A pick inserts a token chip in the composer and sends its id with the turn.
- The existing CRM mention field pattern is reused.

### 5. Highlight to add to client context

- Selecting text inside an answer shows a small toolbar with "Add to client" and Copy.
- "Add to client" opens a dialog:
  - **Client:** defaults to the chat's matter's client; otherwise a picker.
  - **Title:** optional.
  - **Text:** editable, prefilled with the selection.
- Saving creates a client note (`activities`, kind `note`) with `source_conversation_id` and `source_message_id`. The client timeline shows it with "From chat: <title>", linking back.
- The member must be able to add notes to that client. Walls apply as for any note.
- **Client context in chat** *(call)*: chats on a matter of that client receive the client's pinned note and the notes added from chats as `<client_context>`, newest first, capped at 20 notes or 8,000 characters.

## Data changes (new migrations after 20261223001900)

- `messages`: a generated `tsvector` (title from the conversation plus text) and a GIN index. A `recalled_from uuid[]` column.
- `activities`: `source_conversation_id`, `source_message_id`, both nullable, with foreign keys within the workspace.
- RLS is unchanged in spirit. Tests in packages/db/test cover search through the wall, shares, and the client note's source link.

## Delivery

- **PR 1, recall in the brain and db:** detection, search (this chat and other chats), the `<recalled>` tag, the `recalled` event, the clarify on a tie, and the migrations. Tests and eval cases cover "last chat", "earlier in this chat", ties, walls and nothing found.
- **PR 2, UI:** the @ picker, the "Using:" chip with Swap, and reload showing the chip.
- **PR 3, client context:** highlight toolbar, the Add to client dialog, the note's source link on the timeline, and `<client_context>` in chats.

## Left to the builder

Exact regexes, ranking weights within the stated rules, and component structure following the existing composer and CRM patterns.
