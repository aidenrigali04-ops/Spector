# Feature prompts

One line a version. A new version needs a live eval before it is on ([docs/phases/ai-slices.md](../../../../docs/phases/ai-slices.md)).

## Docs: reading a document (`docs/read.ts`, `DOC_READ_PROMPT_VERSION`)

- `2026-12-28.1`: first version. Two calls on the quick profile's composer: a question answered from the document open in Docs, and a summary of it. The document goes in as numbered passages, suggested words marked and table cells with their row and column, and each point names the passages it rests on. Code drops a point that names none, and marks the numbers and quotations that aren't in the passages named. Not run live yet.
- `2026-12-28.2`: a question can be about the words selected in the document (`<selected>`), for Explain and Ask about this in the selection menu. The summary's text is unchanged but for the version. Not run live yet.
- `2026-12-28.3`: a question is answered from the firm's records too (`<records>`, `features/records.ts`), numbered on from the passages. The document comes first; a record is used for what it doesn't say, and to compare the two. The summary's text is unchanged but for the version. Not run live yet.

## Docs: rewriting a selection (`docs/rewrite.ts`, `DOC_REWRITE_PROMPT_VERSION`)

- `2026-12-28.1`: first version. One call on the quick profile's composer. The selection goes in as numbered passages, with chips, merge fields, footnotes and line breaks as `<keep>` tags, beside the passages around it and those that define its terms. Six ways: more protective of our client, plainer, shorter, more formal, tighter, fuller. Code uses a rewrite only when every passage came back once with everything it kept, in order, and lists the numbers and quotations it added or lost. Not run live yet.

## Docs: writing something new (`docs/write.ts`, `DOC_WRITE_PROMPT_VERSION`)

- `2026-12-28.1`: first version. One call on the quick profile's composer. A request in the person's own words, the place the new text goes, the document's passages and the firm's records in; blocks out (paragraphs, headings, list items), each naming what its facts came from. What nothing gives is a `[NEEDED: …]` blank, and a case nothing names is an `[AUTHORITY NEEDED: …]` one. A change ("shorter", or their own words) sends the draft back with it, and with the changes made before. Code takes off numbers and bullets typed into a block, and lists the blanks and every day, figure, quotation and citation that isn't in what was asked for or in what the block names. Not run live yet.
