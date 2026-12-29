# Feature prompts

One line a version. A new version needs a live eval before it is on ([docs/phases/ai-slices.md](../../../../docs/phases/ai-slices.md)).

## Docs: reading a document (`docs/read.ts`, `DOC_READ_PROMPT_VERSION`)

- `2026-12-28.1`: first version. Two calls on the quick profile's composer: a question answered from the document open in Docs, and a summary of it. The document goes in as numbered passages, suggested words marked and table cells with their row and column, and each point names the passages it rests on. Code drops a point that names none, and marks the numbers and quotations that aren't in the passages named. Not run live yet.
