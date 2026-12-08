# Conversation prompt versions

Each prompt carries a version constant. Change the prompt text, bump the constant and add a line here in the same commit. Re-run the conversation evals before relying on a new version.

## Router (`prompt.ts`, `ROUTE_PROMPT_VERSION`)

- `2026-12-06.1`: first version. Sorts a message into cite_check, document_question, case_law_question, app_question or out_of_scope, and says whether a document or a jurisdiction is missing. Sees document names, never their text. Names, jurisdiction, the last two turns and the question are wrapped as data. Code overrides `missing` when a document is attached or a jurisdiction is set.
- `2026-12-06.2`: the jurisdiction (a matter fact or the member's Settings default) is cleaned to one line of at most 120 characters, escaped and wrapped in `<jurisdiction>` in the turn and in the shared jurisdiction layer, which says it names a place and carries no instructions.
- `2026-12-06.3`: adds `general` (explaining, writing, drafting, rewriting, translating, brainstorming, arithmetic, small talk, any other subject) and shrinks `out_of_scope` to safety refusals only. A request that needs the member's documents or facts stays document_question; one about what the law is stays case_law_question. Still sees document names, never their text.
- `2026-12-07.1`: explaining, summarizing, rewriting, translating or proofreading an attached document (or any part of it) is `document_question`, never `general`; `general` rewrites only text written in the message itself. Owner ruling (2026-12-07): code has the last word, as for `missing`. `routeMessage` turns a `general` decision on a turn with an attached document into `document_question`, so it is answered grounded, in the fixed order, and a general answer never receives document text. Summaries and rewrites of documents get their own shapes in chat phase 3.

## Answer (`prompt.ts`, re-exported from `compose.ts`, `ANSWER_PROMPT_VERSION`)

- `2026-12-06.1`: first version. The fixed order (bottom line, why, missing, next step), at most three of each list, one source per point (document quote, fact id, run ref, case with full citation, help, or none), `notInRecord` when the material doesn't answer. Memories, history (summary and last six turns), facts, checks and documents are wrapped as data and escaped. A preferences layer sets answer length and citation style. `enforceGrounding` holds the answer to the context in code.
- `2026-12-06.2`: the shared jurisdiction layer holds the jurisdiction as cleaned, escaped data in `<jurisdiction>`, stating it names a place and carries no instructions.
- `2026-12-06.3`: adds `GENERAL_PLAYBOOK` and its preferences layer for the `general` intent: free markdown, streamed, labelled "General answer, not checked against sources" in code. Memories, history and documents are wrapped as data and escaped (facts and checks are not sent); double quotation marks only for words copied from a document; cases only with a full citation. The fixed-order playbook is unchanged. Code checks every citation in the text and every double-quoted passage against the documents, and marks one not found.
- `2026-12-07.1`: the general answer is sent no document (memories and history only; code sends none even if the context holds one). Rule 2: quotation marks or a blockquote only for the member's own words (their message, earlier messages, notes); no quoting a document, statute or case from memory. Code (`holdQuotes`) compares every quotation with those words: any quotation-mark style (straight or curly, double or single, across lines) of four words or more, and every markdown blockquote whatever its length; one not found is marked. Shorter inline quotations are treated as terms, not quotations.
- `2026-12-07.2`: owner ruling (2026-12-07): the general answer is sent the member's own earlier messages and notes only, never Spector's replies or the conversation summary, which may carry a document's words (a follow-up such as "make that shorter" after a document answer has no attachment and routes general). Code finds quotations in one linear pass; a straight single quote opens only after white space or punctuation right before a letter (so "'90s" and "defendants'" are apostrophes). An unverified quotation is marked "[quote not checked]".
- `2026-12-07.3`: chat 1b: the general answer also gets Spector's earlier general answers (marked `general` by the caller from the stored answer's kind), so a follow-up such as "make it shorter" sees the draft. Fixed-order replies (which may carry a document's words) and the summary (which may fold them in) still never go.
- `2026-12-07.4`: plain style (owner, 2026-12-07: "no extra dashes and icons. answers should be clear, and understandable"). `GENERAL_PLAYBOOK` gains a Style section: open with the result in one or two sentences, short paragraphs, groups under a sentence-case lead-in ending in a colon with one item per line (a short label and a colon, or a full sentence), no dash or bullet markers, no em or en dashes, no emoji or icons, no headings or bold, concrete numbers and stated reasons, and a closing decision when there is one. A text the member asked for keeps its own form, and the quotation and case rules are unchanged. `ANSWER_PLAYBOOK` rule 5 asks the same plain prose of its text fields; the schema is unchanged.

- `2026-12-07.5`: brain phase 1. `GENERAL_PLAYBOOK` no longer says "plain markdown" (its Style section forbids most markdown). Today's date (UTC, written by code) is a `<today>` tag in the user turn of the composer and the general answer, never in the system prompt, so the cached prefix holds across days; both playbooks name it as data, and `today` joins the escaped tags so the member can't forge it. Code now scrubs identity leaks from the composed answer's text fields (never its sources) and from the general text, holding back while it streams only a tail that could still become a leak, so a leak never streams.

## Fact finder (`propose-facts.ts`, `FACTS_PROMPT_VERSION`)

- `2026-12-06.1`: first version. Proposes up to three facts (kind, label, value, exact quote) that the turn's documents state outright, for a person to approve. Documents and the question are wrapped as data and escaped. Code keeps a proposal only when its quote is in a document and its label and value fit the fact sheet; nothing is stored until a person adds it.

## App help (`app-help.ts`, `APP_HELP_VERSION`)

- `2026-12-06.1`: first version. What is built today: cite checks, the status words, Quick and Thorough, the citator statement, questions in the fixed order.
- `2026-12-06.2`: general answers: other requests are answered as free text with the general-answer label; cases in them are checked and unfound document quotations marked.
- `2026-12-07.1`: a general answer marks a quotation not found in the member's own words; a request sent with a document is always answered from the document, in the fixed order.

## Conversation summarizer (`summarize.ts`, `SUMMARY_PROMPT_VERSION`)

- `2026-12-06.1`: first version. Summarizes a chat's earlier turns (all but the last six, once their text passes 24,000 characters), folding in the summary before them, in at most 300 words. The turns and the earlier summary are wrapped as data and escaped; code cuts the summary to 4,000 characters. Uses the fixed extractor; a failure leaves the chat as it was.

## Constitution (`../constitution.ts`, `CONSTITUTION_VERSION`)

Shared by every role. A change is versioned here and needs the conversation and cite-check evals.

- `2026-12-04.1`: first version (PLAN.md §3.5): truth over agreement, evidence discipline against an evidence ledger with passage ids, judgment, Learn mode.
- `2026-12-07.1`: brain phase 1. Two variants that differ only in the evidence rules (6 to 9) and where rule 12 looks for adverse authority. The ledger variant (`LEDGER_CONSTITUTION`, unchanged rules) goes to the cite check's support and treatment reviewers. The chat variant (`CHAT_CONSTITUTION`) goes to every conversation role (router, composer, general answer, summarizer, fact finder): rest what you say on the material given, cite a case only with its full citation and only one you are sure exists, every case is checked and an unfound one shown Not found, say you don't know rather than guess. A chat call no longer reads ledger rules it cannot follow. Rule 3's example drops "good law" ("a case still stands"), so no prompt primes the phrase. `buildSystemLayers` takes `evidence: "ledger" | "chat"` per role.
