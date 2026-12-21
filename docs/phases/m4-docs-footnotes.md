# Docs: footnotes, half built, and what comes after

This is for whoever picks up the document editor next. It covers the unfinished footnotes on this branch, the table of contents after it, and the small issues put off along the way. The spec is [m4-docs.md](m4-docs.md), "Slice 3: Legal formatting", Tasks 16 and 17. Where this file and the spec disagree, the spec wins.

**Steps 4 to 7 are done (2026-12-21, the `docs/footnotes-draw` pull request).** Footnotes are drawn at the foot of their pages, edited in place, put in by Insert > Footnote and ⌘⌥F, and measured. What's left from them is in [OPEN-ITEMS.md](../OPEN-ITEMS.md), "From Docs footnotes, steps 4 to 7". The table of contents is next.

## Where Docs stands

- **On main:** Slices 1 and 2, and from Slice 3 legal numbering, paragraph styles, tables, real pages, headers, footers and page numbers.
- **PR #109** (merged): the guard that stops a tab on an older build from saving over formatting it doesn't know. Its fix list is done in the `docs/keptcopy-conflict` PR.
- **Footnotes:** done, steps 1 to 7 (#110, then `docs/footnotes-draw`).
- **Not started:** the table of contents, spelling with the firm's words, images, the small issues below, then Slices 4 to 9.

**How steps 4 to 7 were built**

- `footnotes.tsx` draws each page's notes from the layout's pages, read as parts (a note, its number, which lines) and never as places, so typing elsewhere draws nothing again. Pageless and a narrow window list them after the text; on pages that list is there for screen readers and for printing.
- `footnote-editor.ts` (`NoteDesk`) is the note's own editor: made and focused in the same task as the key or click, placed over the drawn note once it's drawn, its changes put into the footnote node as the one smallest replace (a diff), marked `FROM_NOTE`. An undo there comes back as a diff too. `extensions/note-schema.ts` is its schema: one paragraph, Enter a line break.
- The header's way to send commands to what's edited in place is now general: `DocUi.nestedEditor()`, `nestedOnly(tr)` and `leaveNested()` serve a header, a footer or a note, and `openNote(pos)` opens one.
- A reference's click had never worked: `posAtDOM` on it gives a place inside the note. `referenceAt` now tries the place before.
- `longAgreement(pages, seed, { footnotes })` has a footnote on each page's opening paragraph, one in seven a long one; the text is the same without.

## What's on this branch

| Commit                                                           | What                                                       | State        |
| ---------------------------------------------------------------- | ---------------------------------------------------------- | ------------ |
| `feat(docs): footnotes in the text…`                             | The note in the text, its number, and what leaves it alone | Done, tested |
| `feat(docs): paginate lays footnotes at the foot of their pages` | The page maths, pure, in `@spector/core/docs`              | Done, tested |
| `wip(docs): the page layout measures footnotes…`                 | The editor measures notes and lays them out                | Half done    |

**The note in the text** (`extensions/footnote.ts`, core `footnotes.ts`)

- An inline atom `footnote` whose content is the note: text and line breaks, with bold, italic, underline and links.
- Numbered 1, 2, 3 in document order, tables included. A table's repeated header row shows the same number.
- Formatting the text around a note doesn't reach into it (`keepNotes`), and the caret never stays inside one (`keepOut`).
- Copy carries the note and plain-text copy leaves it out. Code blocks, headers and footers refuse it.
- Find, the word count, the outline, previews, styles, paint format, numbering and mentions leave notes alone. Search includes them.
- `insertFootnote(editor)` exists and is tested, but nothing calls it.
- `DOC_SCHEMA` is 2 here.

**The page maths** (`paginate.ts`)

- `PageBlock.notes`, `PageNote { at, lines }` and `carried` (what a page takes over from the one before).
- A line with a reference and the first two lines of its note are always on the same page. A note that doesn't fit runs on to the next page, ahead of that page's own notes, with two lines on each side. Notes of three lines or fewer never split.
- Without notes it gives the same pages as main.

**The half-done part** (`extensions/lines.ts`, `extensions/note-lines.ts`, `extensions/page-layout.ts`)

- Each `PageMark` now has `notes` and `carried`. A note's lines are measured off the page and remembered by node and width.
- It typechecks, and documents without notes page as before. It has no test of its own and has never run on a document with a footnote.
- Doubts to settle first, none proven:
  - When a layout stops early because it met the old one (`ended.match`) inside a run of pages that are all note, the gap there may be too short.
  - `standIn()`, which keeps notes on screen when a layout turn runs out of time, guesses which old notes belong to a page.
  - `unchanged()` skips the quick path whenever a touched block's note runs on. Check that typing there stays fast.

## What's next, in order

4. **Draw the notes.** Write `apps/web/e2e/docs-footnotes.spec.ts` first (a note shows at the foot of its page). Then a `footnotes.tsx` of its own, rendered by `PagedSheet`: each page's notes from `pageLayoutOf(state).pages[i].notes`, a short rule above, above the footer. Pages that didn't change keep their object, so React skips them. Pageless and a narrow window list the notes once after the text.
5. **Edit a note in place.** One nested editor whose steps are mapped into the footnote node of the main document (ProseMirror's footnote example), so there is one history. It has to be created and focused in the same tick as the shortcut, or what's typed next lands in the text. An undo that only changes the open note stays in it; any other leaves it and scrolls to the change. It needs `BrowsersUndo` from the header's editor, which stops the browser's own undo.
6. **The menu, the shortcut and the jumps.** Insert > Footnote (`menus.ts`), ⌘⌥F (`shortcuts.ts`), reference to note and back, and names for screen readers. Headers already have a way to send commands to what's being edited (`inHeader`, `headerEditor()`, `leaveHeaderFooter`): make that general instead of adding a second.
7. **Measure it.** `longAgreement` gains footnotes, with a way to build it without them. Then the rest of the browser tests, and `docs-performance.spec.ts` against main.

If notes that run on make the layout unstable after a serious try, fall back to notes that never split: the line goes to the next page with its note, and a note taller than a page is clipped and scrolls while it's edited, as a long header does.

**Tests it still needs:** insert by keyboard; a note added before another renumbers both; deleting the reference removes the note and one undo restores both; reload; Pageless; copying into another document; undo in a note after typing in the text; axe.

**Decided:** printing lists the notes after the text, as endnotes, until Slice 7 prints the pages as they're drawn.

## Calls made

- ⌘⌥F puts the reference after a selection, never over it, and the caret in the new note. Escape returns to just after the reference. An empty note stays, as in Google Docs.
- Backspace beside a reference selects it first, so one key can't lose a note. An empty note goes at once.
- Typing or pasting on a selected reference goes after it.
- Notes are 10 pt beside 12 pt text, with the number in a hanging gutter, so renumbering never rewraps a note.
- `bodyText` gives a note its own line after its block's, so a search preview doesn't splice it into a sentence.

**Tried, and didn't work**

- Treating only `AddMarkStep` and `RemoveMarkStep` as formatting. Undoing them gives a step type prosemirror-transform doesn't export, so undo changed notes. `markSteps()` flattens it.
- Letting history place the caret: undo put it inside a note.
- A non-isolating node: a lone copied reference lost its note on paste.
- Placing a whole block at once in `paginate` when a note only partly fits: starting again from that page gave different pages.

## Checking it

- Docs' unit tests: `pnpm --filter @spector/core exec vitest run src/docs` and `pnpm --filter @spector/web exec vitest run src/components/docs src/server/docs`. On this branch 222 and 365 pass.
- Docs' browser tests: `SPECTOR_E2E_PORT=3200 pnpm --filter @spector/web e2e:docs`, with a spec's name for one file. GitHub's checks don't run these, so run them all before a Docs PR merges.
- Speed: `pnpm --filter @spector/web e2e:docs:perf`, with `SPECTOR_E2E_BUILD=production` for a production build. Its 16 ms budgets fail on main too, so compare with main instead.

## Rules to keep

- **Raise `DOC_SCHEMA`** (`packages/core/src/docs/schema.ts`) in every PR that adds a node, mark or document setting. `doc-schema.test.ts` lists what each number covers. Without it, a tab left open on the older build can drop the new formatting when it saves.
- **Typing never waits on the layout.** No keystroke may measure every note or walk the whole document. A layout that ends without moving a page sends no transaction; it emits `pagesDone`.
- **`data-layout="done"` isn't enough in a browser test.** The text also says it before its first layout starts, so wait for the pages too.
- **Only the desk scrolls,** through its own `scrollTop` or `scrollWithin`. `page-scroll-guard.test.ts` checks it.
- **`keepTextOnSettings`** (`extensions/document.ts`) uses names from prosemirror-view 1.44.2 that aren't public. Recheck it on an upgrade.

## Then: the table of contents

- A block atom `tableOfContents` with `style: "page_numbers" | "links"`, made by Insert > Table of contents. Its entries are drawn, never stored, so they stay out of search, find, the outline and the word count.
- Entries come from `outlineOf`, without the Title, indented by level. They update at most once a frame, and only when an entry changed.
- "With page numbers" has a dotted leader and a fixed-width number, so a page number never changes an entry's height and the layout settles. Pageless shows no numbers.
- A list longer than its page splits between entries. A decoration can't go inside an atom, so its node view draws the gap itself, from the layout.
- An entry is a link: click or Enter jumps to the heading. With no headings it says "Headings you add will show here."
- Browser tests in `docs-toc.spec.ts`: both styles; a new and a renamed heading; page numbers that match; click and Enter; a list longer than a page; undo of its removal; axe.

## Then: spelling and images

- **Spelling** needs a migration (`firm_words`). Its version sorts after the newest file on main, so check with whoever else is adding one.
- **Images** have to keep the view steady when one above loads: the browser's scroll anchoring is off on the desk, because it fought the page layout.

## Small issues put off

Meant for one cleanup pass before Slice 3 ends.

**Headers and footers**

- A web address typed in a header becomes a link that can't be turned back into text there.
- Headers aren't read out by screen readers for people who can only read the document.
- Keys typed before the header's editor has loaded go to the text.
- The ruler still changes the text while a header is edited, and ticking Different first page leaves the keyboard on the checkbox.
- A header cut to its page doesn't say so.
- A slow input-method composition splits into several undo steps.
- Links are added on their own when a header is loaded (`preventAutolink`).
- Double-clicking text that crosses a page boundary opens the header.
- `headerFooterSetOf`, `hasHeaderFooter` and `pageTextGap` are used only by tests.

**Pages**

- A page break can leave a blank page.
- The layout can stop too early after a block taller than a page.
- Justified text loses its justification on the line before a page gap.
- Spacing after a Title, Subtitle, rule or another heading can differ by a few pixels.
- The word count's Pages can read a layout that isn't finished.
- Zoom lays out the whole document again, and can shift the view.
- The ruler can cover a caret that counts as in view.
- An edit's own pages can wait for the 500 ms pause when an older layout is still pending.
- Typing in a block that a page starts inside measures once more per key.

**Styles and tables**

- Once a style has a font or colour, the toolbar can't set text back to the page's own.
- Set column widths aren't refitted when the margins or page size change.
- While a column is dragged only that column moves; the rest follows on release.
- Use and Reset say they worked even when nothing changed.

**Numbering and paste**

- A numbered list pasted from Word comes in as typed "1." paragraphs. Google Docs works.
- Enter, Backspace and Tab renumber the whole document.
- Help > Search the menus no longer finds "Numbered list".

**Other**

- `@spector/core/docs` is in every page's client bundle, through the shortcut list. `"sideEffects": false` in `packages/core/package.json` would trim it.
