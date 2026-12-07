# Conversation prompt versions

Each prompt carries a version constant. Change the prompt text, bump the constant and add a line here in the same commit. Re-run the conversation evals before relying on a new version.

## Router (`prompt.ts`, `ROUTE_PROMPT_VERSION`)

- `2026-12-06.1`: first version. Sorts a message into cite_check, document_question, case_law_question, app_question or out_of_scope, and says whether a document or a jurisdiction is missing. Sees document names, never their text. Names, jurisdiction, the last two turns and the question are wrapped as data. Code overrides `missing` when a document is attached or a jurisdiction is set.
- `2026-12-06.2`: the jurisdiction (a matter fact or the member's Settings default) is cleaned to one line of at most 120 characters, escaped and wrapped in `<jurisdiction>` in the turn and in the shared jurisdiction layer, which says it names a place and carries no instructions.

## Answer (`prompt.ts`, re-exported from `compose.ts`, `ANSWER_PROMPT_VERSION`)

- `2026-12-06.1`: first version. The fixed order (bottom line, why, missing, next step), at most three of each list, one source per point (document quote, fact id, run ref, case with full citation, help, or none), `notInRecord` when the material doesn't answer. Memories, history (summary and last six turns), facts, checks and documents are wrapped as data and escaped. A preferences layer sets answer length and citation style. `enforceGrounding` holds the answer to the context in code.
- `2026-12-06.2`: the shared jurisdiction layer holds the jurisdiction as cleaned, escaped data in `<jurisdiction>`, stating it names a place and carries no instructions.

## Fact finder (`propose-facts.ts`, `FACTS_PROMPT_VERSION`)

- `2026-12-06.1`: first version. Proposes up to three facts (kind, label, value, exact quote) that the turn's documents state outright, for a person to approve. Documents and the question are wrapped as data and escaped. Code keeps a proposal only when its quote is in a document and its label and value fit the fact sheet; nothing is stored until a person adds it.

## App help (`app-help.ts`, `APP_HELP_VERSION`)

- `2026-12-06.1`: first version. What is built today: cite checks, the status words, Quick and Thorough, the citator statement, questions in the fixed order.

## Conversation summarizer (`summarize.ts`, `SUMMARY_PROMPT_VERSION`)

- `2026-12-06.1`: first version. Summarizes a chat's earlier turns (all but the last six, once their text passes 24,000 characters), folding in the summary before them, in at most 300 words. The turns and the earlier summary are wrapped as data and escaped; code cuts the summary to 4,000 characters. Uses the fixed extractor; a failure leaves the chat as it was.
