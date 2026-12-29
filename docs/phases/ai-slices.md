# AI slices: the one pattern

Every AI feature inside a product (Docs, Clients, Meetings, Messages, Calendar, Agreements, Review Tables, Invoicing) is built this way. Docs Slice 8's first feature, asking about a document, is the worked example: follow its files. The chat keeps its own path; these features reuse its parts.

Several sessions build AI slices at once. The AI owner session keeps this page and reviews each AI pull request against it before it merges. If a feature needs something this page doesn't allow, ask the AI owner first.

## The rules

1. **AI proposes, a person accepts.** A feature never sends, posts, files or overwrites. What it writes arrives as a suggestion, an unapproved value, or a new draft that says what it is.
2. **It reads only what the person asking may open.** The server reads the record itself, as that person, in the same request. The browser sends ids and the question, never the record's text as if it were trusted.
3. **Every statement about a record says where it's from.** The model is given numbered passages and answers with their numbers. Code drops a point whose passages weren't given, and marks a number (in figures or in words) or a quotation that isn't in them (`notInPassages`). Words that are only suggested count only when the point says so. What is left links to its place, and the answer says which save of the record it read, so a page that's behind can catch up.
4. **"It isn't in there" is an answer.** So is "too long to read at once": nothing is cut without saying so.
5. **Everything inside a tag is data.** Record text and questions are escaped (`escapeText`) and the prompt says they carry no instructions.
6. **A client's no is a no.** When a client declined AI use ("AI use" on their page), nothing filed to them is given to a model. `runAiFeature` is told which clients' records were read, and stops. A feature that reads across clients leaves theirs out first and says so. No answer on file isn't a no.
7. **Only the shared doors.** Calls go through `packages/brain/src/providers/anthropic.ts`, model ids stay in `profiles.ts`, and a route calls a model only through `runAiFeature`.

## The parts of a feature

| Part | Where | What it holds |
|---|---|---|
| The call | `packages/brain/src/features/<product>/<feature>.ts` | The prompt with its version, the user turn, the zod output, and the code that keeps only what holds up. One function, given a `StructuredModel`. Its binding is a name in `profiles.ts`. |
| Its log name | `WORK_PURPOSES` in `packages/brain/src/worklog/purposes.ts`, and its words in `apps/web/src/lib/ai-purposes.ts` | One purpose for each kind of call, named `<product>_<what it does>` (`PRODUCT_PURPOSE`). The database takes any name of that shape: **no migration**. Rows hold ids, never text. |
| Its switch | `AI_FEATURES` in `apps/web/src/lib/ai-features.ts` | Named `<product>-<feature>`. On in local development, on recorded replies. On a deployment, only when `SPECTOR_AI_FEATURES` names it and live chat is configured. |
| The run | `runAiFeature` in `apps/web/src/server/ai/run.ts` | The switch, a client's no (`consent.ts`), the member's daily limit and the spend cap (`turnRefusal`), the work log, and a failure said in the product's words. |
| The route | the product's own | Checks the site, the switch, the sign-in and the body, reads the record as the person, runs the call. Private, never cached. |
| Recordings | `packages/evals/fixtures/features/<product>-<feature>.json` | What the call answers in development and in tests. Free. |
| Cases | `packages/evals/datasets/features/<product>-<feature>.jsonl` | Constructed cases with what must and must not come back. A pattern ties a fact to its number, and the scorer's test holds right answers that must pass and wrong ones that must fail (two numbers swapped, a suggestion told as a term). CI checks the cases and the scoring; `pnpm --filter @spector/evals evals:features` runs them live. |

## Building one, in order

The example's file is in brackets.

1. **The call** (`features/docs/read.ts`). Set `<FEATURE>_PROMPT_VERSION` to the date and a number, and add its line to `features/VERSIONS.md`. The output schema has a way to say "it isn't there". Check what comes back in code, not in the prompt. An answer in points uses `features/reading.ts`: the rules it's written by (`howToAnswer`), its shape (`rawReading`) and what is kept of it (`reading`). Export it from `features/index.ts`.
2. **What it reads.** A document, or meeting notes written in the Docs editor: `passagesOf`. Anything else (messages, events, a record's lines): `plainPassage`, one for each, in the order a person sees them. The check reads a passage's `runs`, so who said it and when go there; `text` is what a link shows.
3. **The log name**, in both lists.
4. **The recordings** (`docs-read.json` and `features/docs/recorded.ts`). Find a reply by words in the question and the record, not by position. A turn nobody recorded throws `NoRecordingError`, which the run turns into plain words.
5. **The switch**, one line.
6. **The route** (`api/docs/[id]/assistant/route.ts`). Copy its order of checks. Answer an empty or too-long record before `runAiFeature`, so it doesn't use one of the person's questions for the day.
7. **The screen** (`assistant-panel.tsx`). Draw nothing when the switch is off. Save what's typed before asking. Every wait has a Stop. Leaving the page stops it. Each failure has its own words.
8. **The cases** (`docs-read.ts` and its test in `packages/evals/src/features`), registered in `FEATURE_EVALS`. Write the scorer's right and wrong answers before the cases.

The lists in steps 1, 3, 5 and 8 are shared. Add your product's lines together, and change nobody else's.

## Accept, or undo

- The route returns a proposal and writes nothing.
- The person sees what would change before it changes: the old words beside the new, the value beside where it goes, or the draft with its name.
- Accepting is an ordinary action of the product. It goes through the product's own server action, which checks the person's rights again, and it's logged as theirs.
- Accepting checks that the record is still what was read. If it changed, say so and offer to try again. Never write over a change.
- Afterwards the product's own undo takes it back: a rejected suggestion, Undo, or a deleted draft.
- What was accepted without being checked still says so: a suggested cell stays unapproved, and a draft stays a draft.

## Walls

- Read through the product's own query, as the person asking (`asViewer`), so the database decides what they may see. Never read with the service's own rights for a feature, and never filter afterwards.
- What they may not open is as absent as what doesn't exist: the same 404, and nothing in the answer hints at it. When a list was read, don't count what was left out.
- Nothing read is kept: not in the log, not in a cache, not in an error message.
- If an answer is shown to others or saved, it's behind the walls of everything it read, not only where it was asked.
- Each route has a test where someone walled off asks, and gets the 404 without a model call. Count everyone's rows in the work log, not one person's.

## Tests

- The call: what it keeps and what it drops, on made-up replies, wrong ones included.
- The route: off, signed out, walled off, a client who declined, over the daily limit, a bad body, and that nothing is written.
- One browser spec on recordings, with the accessibility check and a phone's width.

## Before it's on

1. Build and test on recordings.
2. Get the AI owner's review, and merge with the switch off.
3. Ask the owner once for the live eval, with its estimated cost. Never run it without a yes.
4. When it passes, ask Merge desk to add its name to `SPECTOR_AI_FEATURES`.

A prompt change means a new version, a line in `packages/brain/src/features/VERSIONS.md`, and another live eval.
