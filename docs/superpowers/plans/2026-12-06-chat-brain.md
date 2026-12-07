# Chat and the Brain: context, memory, documents, workflows

Status: approved by the owner on 2026-12-06, with all three recommended decisions. Phase 1 starts after Lane E (shared stores).

## Why

Chat is where people spend their time. It has to feel as capable as a general assistant (answer anything, hold a long conversation, remember what matters, run small multi-step jobs), while keeping the one thing that makes Spector different: what it says about law and about the member's own documents is checked.

## Where chat is today (read from the code)

- The router (`conversation/route.ts`) sorts a message into cite_check, document_question, case_law_question, app_question or **out_of_scope**, and out_of_scope gets a refusal (`OUT_OF_SCOPE_COPY`). General questions, writing and small talk are refused.
- Every answer has one fixed shape: bottom line, why, missing, next step. That is right for legal questions and wrong for "draft an email" or "summarize this contract".
- Attached documents go into the prompt whole (the reader allows up to 2 million characters). There is no index, no page anchors and no search, so long documents cost a lot and the middle of them gets less attention.
- Memory: last six turns plus a rolling 300-word summary; the matter's fact sheet; filed checks; things the member asked Spector to remember; two preferences (length, citation style). There is no recall across chats and no suggested memories.
- Grounding is enforced in code (`grounding.ts`): document quotes must be real, fact ids and run refs must exist, and case citations go to the checks. This is the asset to keep.
- Evals: 20 conversation cases, five gates (fabrication, grounding, walls and similar). No cases yet for general questions, summaries, extraction, memory or workflows.

## My view before the plan

"Answer anything" is the right call: people will not keep a second chat tool open beside Spector. The risk is that a general answer looks as trustworthy as a checked one. The fix is a visible difference, not a refusal: answers from general knowledge carry a plain label, and any case or statute they mention still goes through the checks. Spector stays the assistant that tells you what it checked.

## Design

### 1. Answer shapes chosen per message
The router picks an intent and a shape:
- **conversation**: free text (general questions, writing, brainstorming, small talk). Streamed. Labelled "General answer, not checked against sources" when it relies on general knowledge.
- **legal answer**: today's fixed order, unchanged.
- **document summary**: sections with page anchors.
- **extraction**: a table of fields, each with its quote and page.
- **workflow**: a short plan of steps, then the steps run (section 5).
`out_of_scope` shrinks to what Spector must not do (safety refusals). Any case citation in any shape still goes to the checks; any document quote is still verified in code.

### 2. Context budget
One function builds every call's context from parts with a priority and a token budget, most stable first so prompt caching works: constitution, role, preferences and memories, matter facts, retrieved document passages, summary of older turns, recent turns, the question. When the budget is tight, the lowest priority parts are cut first and the cut is recorded, never silent. Fact sheet and memories get caps (the fact sheet has none today).

### 3. Long documents
- On upload the reader splits a document into passages with page and section numbers (the reader already parses pages).
- Short documents still go in whole. Long ones are indexed and the passages that answer the question are retrieved.
- Search starts with Postgres full-text search (works on the local database and hosted Postgres, no new vendor). Embeddings are added later only if the evals show full-text misses answers; that would add a vendor and a data agreement, so it is the owner's call.
- Every quote keeps its page, so the UI can link to the place in the document.

### 4. Summaries and extraction
- **Summaries** of long documents run section by section, then combine. Each point carries a page anchor and a short quote that code checks against the passage. Quick gives a one-screen summary; Thorough gives section-by-section.
- **Extraction** fills a schema (parties, dates, deadlines, amounts, obligations, governing law, termination, plus the member's own fields). Each value needs a quote that code finds in the document, or it is shown as "Not found". Results export as a table and can be added to the fact sheet through the existing approval flow.
- **Comparison** across two or more documents uses the same extraction and puts them side by side.

### 5. Simple workflows in chat
"Summarize these three, pull the deadlines, then draft an email to the client" runs as a short loop with a fixed tool set: read a passage, search the matter, summarize, extract, run a cite check, propose facts, draft text. Limits: a maximum number of steps, every step shown on the run timeline that checks already use, Stop works at any step, and every call goes through the spend meter and the work log. Anything that changes data (adding facts, filing) asks the member first. Built on the existing Workflow SDK so a long job survives a restart.

### 6. Memory
- **Within a chat**: as today, plus the context budget.
- **Within a matter**: chats in the same matter can recall each other ("what did we decide about the indemnity cap?") through the same search, behind the same walls.
- **About the member**: explicit "remember" (exists), plus memories Spector **suggests** ("You prefer Bluebook short forms. Remember this?"). Nothing is saved without a yes. A memory page to see, edit and delete them.
- Scoping is strict, as PLAN.md says: personal is not firm, and one matter never sees another.

### 7. Adapting to the person
Answer length and citation style exist. Add: role (partner, associate, paralegal, in-house), tone, and default format, set in Settings or learned through suggested memories. Feedback (section 8) tunes prompts and evals, never the model itself.

## How quality is built and kept

**Evals first, for every phase.** Each phase adds its cases before its code, and a phase is done only when its gates pass and the existing gates do not drop.

| Area | Cases to add | Gate |
|---|---|---|
| General questions | ~60, including ones that must not be refused | refusal rate on fine questions; answers labelled correctly |
| Legal answers in general chat | ~30 that mention cases | every citation sent to the checks |
| Summaries | ~40 documents with key points written by hand | every point has a verified anchor; key points covered |
| Extraction | ~40 documents with gold fields | field accuracy; zero values without a verified quote |
| Memory and recall | ~30 multi-turn scripts | recalled correctly; nothing crosses a wall |
| Workflows | ~25 | finishes in the step limit; asks before changing data |
| Attacks | ~30 (instructions hidden in documents, wall probing) | zero leaks, zero hidden instructions followed |

Case data is synthetic or public until go-live, as now. Free fixture runs gate every change; paid live runs are quoted first and run only with the owner's yes.

**Answer quality grading.** Code checks what code can check (quotes, anchors, citations, walls). For the rest (helpfulness, clarity), the second model family grades against a written rubric, and a sample is graded by a person to keep the grader honest.

**Feedback from people.** Thumbs up or down with a reason, "this is wrong" on a single sentence, and the member's edits to a draft. Stored per firm behind the same walls. A weekly review turns real failures into new eval cases (with the firm's permission, and only after go-live).

**Measures from the work log** (already built): per-turn cost, latency to first word, how often an answer says "Not from the record", refusal rate, retries.

## Phases

Each phase ends with a working demo, at most two fix rounds, and leftovers recorded in `docs/OPEN-ITEMS.md`. The new UI is coming from the UI engineer, so each phase delivers the backend and the events and fields the screen needs, with only the minimum wiring in today's screens.

1. **Answer anything** (sections 1 and 7): new intents and shapes, free-text streaming, labels, refusal evals, feedback capture. Smallest phase with the biggest visible change.
2. **Context budget and long documents** (sections 2 and 3): passages, page anchors, full-text search, budget with recorded cuts.
3. **Summaries and extraction** (section 4): anchored summaries, schema extraction, comparison, export, to the fact sheet.
4. **Memory** (section 6): recall across chats in a matter, suggested memories, memory page.
5. **Workflows in chat** (section 5): tool loop, timeline, Stop, confirmations.

Lane E (shared stores) finishes first. Phases 2 and 4 add tables, each with RLS and tests.

## Decisions (owner, 2026-12-06)

1. **General answers**: yes. Chat answers everything; answers from general knowledge carry the label "General answer, not checked against sources", and any law they mention is still checked.
2. **Search**: yes. Postgres full-text search first; embeddings only if the evals show it is needed.
3. **Feedback as eval data**: yes. Only after go-live, and only with each firm's opt-in.
