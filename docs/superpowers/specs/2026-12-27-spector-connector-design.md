# Spector connector (MCP) — design

2026-12-27. Status: slice 1 is live in production (2026-12-27); `/connect` is its public page (2026-12-28).
The roadmap after slice 1 (below, 2026-12-28) awaits owner approval.

## Intent

Lawyers already draft in ChatGPT, Claude and Cursor. Those assistants invent and misquote authority. The
connector puts Spector's Cite Check inside them: the assistant sends its draft to Spector, gets back what is
verified, what is wrong and the fix, and rewrites. It is a new front door onto the existing engine
(`packages/brain/src/citecheck`), not a new brain, and it serves the core in PLAN.md §0: output a lawyer can
defend.

## Decided by the owner

- Works in ChatGPT, Claude and Cursor.
- Open with no sign-in for a 7-day demo, counted **per person**; signed-in users after that.

## Goals

- One connector URL a lawyer can add to all three assistants in under two minutes.
- A draft checked from inside the assistant gets the same six checks and badges as a check on the site.
- Every finding carries its evidence and, where code can prove one, a fix (corrected cite, corrected quote).
- A demo costs nothing to start and cannot run up spend or exhaust shared source quotas.

## Non-goals (first version)

- Silent interception of every reply. An assistant calls a tool when asked or when a standing instruction
  tells it to; the setup page gives the lawyer that one-line instruction to paste.
- Rewriting legal argument. Spector corrects cites and quotes; a proposition that the source does not
  support is flagged with the evidence, never reworded into something that passes.
- OAuth sign-in from inside the assistant (later; see Sign-in).
- A local installable package.

## Anti-goals

- A check that reports "verified" on anything the engine did not verify. Unchecked or timed-out citations
  come back labelled as not checked.
- Draft text in logs, in tool errors or kept longer than the site's existing retention for visitor checks.
- A demo link that works as an unlimited free API.

## Approaches

1. **Endpoint inside the web app (chosen).** `apps/web` serves the connector over Streamable HTTP. Reuses the
   check workflow, daily cap, spend ledger, visitor ownership and retention; ships with the normal deploy.
2. **Separate service.** Independent scaling, but a second deploy and duplicated access, cap and spend logic.
   Nothing needs it yet.
3. **Local stdio package.** Works only in Cursor and Claude desktop; lawyers will not run an installer.

The owner left the how to the builder; 1 is the builder's call.

## Design

### Access: connector links

A connector link is a personal URL, `…/mcp/<token>`. The token is the credential.

- **Demo link.** "Get demo link" on a public setup page, no account. Valid 7 days from issue. Its checks are
  owned by a visitor id, as site visitor checks are today (`visitor:<id>`). After expiry every tool answers
  with one plain message: the demo has ended, sign in at Spector and add your member link.
- **Member link.** Issued from a signed-in settings page, bound to the member, no expiry, revocable. Its
  checks land in the member's history and the firm's ledger like any check they run on the site.
- New table `connector_links` (id, token hash, kind, owner, issued, expires, revoked, last used). RLS; a test
  in `packages/db/test/`; migration version after the newest on `origin/main`. Only the hash is stored.
- Issuing a demo link is rate limited per IP and behind BotID, as the public checker is planned to be.

Sign-in call (builder's): a secret link for members now, OAuth later. It works identically in all three
assistants today and needs no OAuth server; the cost is a credential in a URL, mitigated by hashing, revoke
and last-used display.

### Tools

| Tool | Does | Who |
|---|---|---|
| `check_draft` | Starts a Cite Check on the text. Waits a bounded time; returns findings if finished, otherwise the run id and what is done so far. | demo, member |
| `get_check` | Findings for a run id (poll until finished). Includes the report link. | demo, member |

The tools after these two are in "Roadmap after slice 1". `check_record_cites` and `find_authority`, first
listed here, became part of `check_document` and `find_authorities` there.

A finding, per citation: the badge, the six check results with evidence, the fix where one is proven, and a
link to the source. The result ends with a fixed line telling the assistant to apply the fixes, to mark
anything not verified as not verified, and not to describe the draft as checked beyond what the findings say.

Tool descriptions say when to call: before presenting any legal draft that cites cases, statutes or the
record.

### Setup experience (owner, 2026-12-27: easy and clear for lawyers)

One page, three steps, no account, nothing to install. The lawyer never sees the words MCP, token, endpoint
or server: the page says "connector" and "your link".

1. **Pick your assistant**: ChatGPT, Claude or Cursor. The page then shows only that assistant's steps.
2. **Copy your link**: one button. The link is created on that click. The page shows "Works for 7 days".
3. **Paste it**: the exact clicks for the chosen assistant, in numbered plain words with the names of the
   menus as they appear there. Where the assistant supports a one-click add, the page offers that button
   first and the manual steps second.

Then **Try it**: a ready prompt to copy ("Check this with Spector:" plus a short sample paragraph with one
real and one wrong citation), so the first result shows a catch. The page watches the link and turns to
"Connected. Your first check came through." when the first call arrives; until then it shows what to look
at if nothing happens (the two or three usual causes for that assistant).

Also on the page, each in one or two lines:
- **Make it automatic** (optional): a one-line instruction to copy into the assistant's custom instructions,
  so legal drafts are checked without asking.
- **What Spector sees and keeps**: the text sent for checking, how long it is kept, that it is not used to
  train models.
- **What it does not do**: it does not check every reply by itself, and it does not rewrite argument.

A link that has already been issued in this browser is shown again with its days left, not reissued. After
day 7 the page and the assistant give the same message and one button: sign in to keep going. A signed-in
member sees the same page with their member link and no countdown.

Each assistant's steps are verified against that assistant as it is on the day of the build, and are kept in
one data file so they can be corrected without touching the page.

### Limits and spend

- Starts runs through the same path as `POST /api/checks`: same `checksEnabled` gate, daily run counter,
  spend ledger and production refusals. No second way to start a run.
- A per-link daily run cap on top (demo lower than member), and the existing per-run citation cap.
- Demo runs use the quick mode only.

### Privacy

- Draft text enters the workflow only, as it does today. Never logged; never echoed in errors.
- Demo checks follow the existing visitor retention purge. The setup page says what is kept and for how long.

### Where things live

- Route and tool wiring in `apps/web`. The copy naming ChatGPT, Claude and Cursor stays in `apps/web`:
  `@spector/core` must not mention model providers.
- Shaping a run into connector findings is pure and browser-safe, so it may live in `@spector/core` beside
  `run-summary.ts`, with tests.
- No new model calls; nothing changes in `packages/brain/src/profiles.ts`.

## Constraints

- **CourtListener quota.** The key allows 5 requests a minute and 125 a day, shared with production. An open
  demo can exhaust it. Slice 1 must rely on the source cache and the caps above, and `find_authority` (a new
  search call; none exists in `packages/sources` today) waits until the quota is raised or a search source
  with headroom is chosen. This is an owner decision before slice 3.
- **Tool time limits.** Assistants time out long tool calls, and a thorough check with treatment can outlast
  them; hence start-then-poll.
- The standard repo gates apply: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`.

## Amendments found while planning (2026-12-27)

- **Demo runs get their own table.** On the production deployment a signed-out visitor has no check store
  (`checkStoreAllowed` is false there), so a demo link's runs cannot be "owned by a visitor id". Slice 1 adds
  a server-only `connector_runs` table (link, run id, started) and reads findings straight from the run's
  events. This replaces the visitor-ownership line under Access.
- **No report link for demo links in slice 1.** The report page needs a check row a visitor cannot have in
  production. A demo result carries the full findings and ends with "Sign in to save a report". Member links
  (slice 2) get the report link.
- **Fixes in slice 1 are quote fixes.** The run's data proves a corrected quote (the source's exact text).
  It does not carry a corrected citation string, so a metadata mismatch returns the reason and the source
  found, not a rewritten cite.
- **BotID is not installed in the app yet.** Demo-link issue is limited per address in slice 1; BotID joins
  when the public checker adds it.

## Amendments from the branch review (2026-12-28)

- **A quote fix is offered only for an unaltered quote.** The "source text" is the nearest passage the quote
  check found. For a quote with an ellipsis or a bracket it would undo the lawyer's alteration, so the
  evidence is shown and no fix is offered. The assistant is told to show the lawyer the old and new wording
  of every quote it changes.
- **All demo links share a daily total** (`SPECTOR_CONNECTOR_DEMO_TOTAL_DAILY_RUNS`, default 20), below the
  site's daily cap, so the free demo cannot use up members' checks.
- **Retention does not depend on the connector being on.** Drafts already sent are deleted on time even
  after the connector is switched off.
- **"Connected" means a check ran.** An assistant connecting or listing the tools does not count.

## Slice 2a as built: member links (2026-12-28, live)

Slice 2 ships as three PRs: 2a member links, 2b `get_matter_context` and the sample matter, 2c record facts
in `check_document`.

- **A member's link names its firm** (`connector_links.firm_id`, migration 20261228000330). It acts as that
  member in that firm, and works only while they are a member of it: membership is looked up on every tool
  call, so someone who leaves the firm has a link that has ended whether or not anyone turned it off.
- **Made and turned off in Settings, Assistants.** At most 5 live links a person per firm. The address is
  shown once, when made: only its hash is kept.
- **A member's check lands in their history** (`verification_runs`, written as the member, so row-level
  security decides who reads it) and the result ends with the saved report's address. A check that cannot
  be saved is cancelled.
- **Its own daily cap** (`SPECTOR_CONNECTOR_MEMBER_DAILY_RUNS`, default 50), counted for the person across
  all their links, and no share of the demo total.
- **A link whose owner has left the firm is turned off for good** the first time it is used after that, so
  rejoining never revives an old link.
- **Every tool call is logged** (`connector_calls`: link, tool name, answered or not, when). Never the draft,
  a matter's name or anything a tool was sent or gave back. No screen reads it yet. A refusal (a cap, a check
  that could not start) is logged as not answered.
- **Live before its migration.** The code reads `firm_id` off the row as JSON and a demo link never names
  the column, so demo links keep working between the merge and the migration push. The call log's write is
  allowed to fail, and Settings, Assistants says it is not turned on yet.

Deferred from the review (minor): a history save that fails still spends the day's slot; the five-link
limit is counted then inserted, so two requests at once can pass it; with `SPECTOR_SITE_URL` unset the
link shown in Settings is built from the request's host; a removed member's link says it was "turned off";
no route-level or action-level tests.

## Slice 2b as built: `get_matter_context` (2026-12-28)

A third tool, read-only (`readOnlyHint`), with two optional inputs: `matter` (a name or number, as the lawyer
said it) and `question` (what the task needs).

- **Picking the matter.** No name lists the most recent matters (eight at most). A number or exact name wins;
  otherwise every word asked for must be a whole word of the matter's name, number or client. Several matches answer a short
  pick list and read nothing. One match is read.
- **A member's link** reads their firm as that member (`listMatterNames`, `readScoped`, `listFacts`,
  `searchRecordPages`), so row-level security and the matter walls decide what is there. It returns the matter's
  details, the fact sheet (each fact with how it is classed and the words it came from), document and record
  titles, agreements, dates in the next 62 days (timed ones in the event's own time zone, done deadlines left
  out), notes, and, when a question is asked, up to five record pages
  that match it.
- **A demo link** opens the sample matter only (Bellhaven v. Coastline Freight, the one `/try` is built around),
  whatever was asked for, and says first that it is made up. A question returns the paragraphs of the sample's
  documents that share the most words with it. A note's private part (`only`) is never read.
- **Honest gaps.** The answer ends with a "Not read" list: any reader that failed or was cut short, and what this
  tool does not read yet for a member's matter (parties and opposing counsel, meeting notes, the text of
  documents). It then tells the assistant to use only what is there, show both sides where sources disagree, and
  never fill in the rest.
- **Size.** Long text is cut at 600 characters with a mark; lists are 25 rows at most, the fact sheet 40 facts. No whole document is
  returned.
- **No model call, so no daily cap.** Calls are logged by tool name only (`connector_calls`), never the matter
  or the question.

Left for 2c: the pass that finds where the papers contradict each other, and the sample's amendment and
contradicting meeting note that show it. Deferred: parties, meeting notes and document passages for a member's
matter (the readers that exist do not give them to an actor yet); matter matching is by whole words over the 500 most recent matters, with no misspelling tolerance and no
filler-word or non-Latin handling; a repeating event shows the day it starts; a note's mark and the pinned
client note's role are not shown.

## Slice 2c as built: `check_document` and the version id (2026-12-28)

- **A report covers one version.** Every check started through the connector (`check_draft` too) is given the
  first twelve hex characters of the text's SHA-256 as its version. It rides in the run's document name
  ("Draft from your assistant (version 3f9a1c2b7d10)"), so it is in the saved report and the member's history
  with no new table, and `get_check` still names it later. The answer ends: "This report covers version X of
  the text, and only that version. After any change to the draft, check it again."
- **`check_document({ text, matter? })`.** Without a matter it is `check_draft`. With one, the matter is opened
  first (as `get_matter_context` does; a demo link gets the sample matter). A name that is not one matter
  answers the pick list and starts nothing. Otherwise the citation check starts, under the same daily caps,
  and beside it the draft's statements of fact are compared with the matter's sources.
- **The comparison** (`checkMatterFacts`, `packages/brain/src/conversation/matter-facts.ts`, prompt
  `2026-12-28.1`). The sources are the matter's details, summary, parties, fact sheet, agreement terms, dates,
  notes and the record pages that share the draft's words, each labelled as a lawyer would name it. One
  reviewer (`FIXED_ROLES.auditor`, purpose `matter_fact_check`) names each statement a source contradicts,
  with the draft's words and the source's words copied exactly. Code finds both where they are said to be and
  drops any conflict whose words are not there. It reads at most 60,000 characters of draft and 40,000 of
  sources, and says when part was left out.
- **What it says.** Each conflict shows both wordings and what differs, and tells the assistant to show the
  lawyer and not pick a side. No conflict is "not proof the facts are right". A failure, a spend refusal, a
  timeout (75 seconds) or fixture mode is "could not compare", never a clean result; the citations still come
  back.
- **Spend and privacy.** One model call per `check_document` with a matter, on Spector's server, metered by the
  spend ledger and written to the AI work log as the member (ids and purpose only). A check that is refused
  makes no call.
- **Migration** `20261228000400_work_log_matter_fact_check.sql` lets the work log take the new purpose. Until
  it is pushed the call still runs and is metered, and its log row is refused. The same migration allows
  `propose_changes`, which the product has named since chat change cards but the database never allowed.
- **The record search** uses the draft's first 4,000 characters, so a long draft's later pages do not pick
  record passages.

Not done, and said here so nobody assumes it: the comparison has **no eval set yet**, so no accuracy number
may be published for it (the seeded wrong-fact cases are slice 5's). Its result is in the tool's answer only:
it is not in the saved report, and `get_check` returns the citations alone. Flagged items are not sorted
first. The sample matter still has no amendment or contradicting meeting note; cross-source contradictions
(source against source, with no draft) are not looked for.

## Roadmap after slice 1 (2026-12-28)

Source: market research the owner commissioned and pasted into the build chat on 2026-12-28 (what other
legal connectors offer, what lawyers say about them, a ranked feature list, and what Claude and ChatGPT
allow). Its claims about other vendors, user comments, benchmarks and bar rules were **not re-verified** by
the builder. Any of them that reaches product copy (a competitor comparison, a statute, a disclosure line)
is checked against its source first.

### What the research changes

Slice 1 put one step, the citation check, inside the assistant. The research's finding is that search and
document access are already offered by others (CourtListener, Midpage, Clio, Harvey, NetDocuments, Everlaw),
and that the opening is **one connected workflow that shows the lawyer exactly what was verified**. That is
the core in PLAN.md §0, so the direction is adopted:

> The lawyer opens a matter, finds controlling and adverse authority, drafts a response, checks every
> citation and fact, and downloads a Word document with tracked changes. Five tools, one workflow.

The assistant's own model does the conversation. Spector's advantage is the data, the checks and the matter
around it, so each tool is a door onto a part of Spector that already exists, as slice 1 was.

### The five demo tools

| Tool | Does | Builds on (in the repo today) | New work |
|---|---|---|---|
| `check_document` | One call checks a draft or an opposing filing: each authority exists, name and court match, quotes and pin cites are exact, the source supports the point, and statements of fact match the matter's record. Returns a report saved against that exact version of the text. | `check_draft` and `get_check` (live); Cite Check; the record checks in `packages/brain/src/conversation/record-support.ts` | Record facts through the connector; a version id (a hash of the checked text) on every report; the saved report link for members; flagged items first |
| `get_matter_context` | Opens a matter by name or number and returns what the task needs: forum, parties, facts with sources, controlling agreement terms, timeline, open issues, and where the papers contradict each other. Ambiguous name: a short list to pick from. | Matters, Docs, Agreements, Meetings and Calendar in the workspace, each already behind the firm's row-level security | The joined read; the contradictions pass; member links |
| `find_authorities` | Authority for and against a proposition, for the matter's jurisdiction, each with its passage and pin cite. | The Researcher (`conversation/research.ts`), the case index, CAP opinion text | A source with search headroom (owner decision 1) |
| `draft_document` | Drafts from the matter's context and the authorities found, in the firm's style, as a job the assistant collects. | `conversation/draft.ts`, `writing.ts`, firm templates | Running it as a job; style from the firm's own past documents |
| `export_word` | The draft, or the checked draft with Spector's corrections as tracked changes, as a .docx behind a signed-in download link. | `apps/web/src/server/docs/word/write-docx.ts` | Tracked changes (the writer has none today); the download link |

`check_draft` stays as it is for links already in use; `check_document` is the same check with a matter.

### Rules every new tool follows

These come from the research's client constraints and from slice 1's own lessons.

- **Start, then collect.** Claude ends a tool call at about 240 seconds and cuts a result at about 150,000
  characters. Every tool that can run long returns a job id at once. Results carry ids, short passages and
  links, never whole documents.
- **Files come from Spector.** A connector added by link cannot receive a file from Claude. Matter papers
  are uploaded in Spector's workspace; a draft is sent as text; a finished file comes back as a link.
- **Read tools are marked read-only** (`readOnlyHint`), or ChatGPT asks the lawyer to approve each call.
  Anything that saves, sends or changes a calendar is its own tool, proposes first, and saves only after the
  lawyer says yes, and not at all if the document changed since it was shown.
- **A report covers one version.** The assistant can add a citation after the check returns. Each report
  names the version it checked, and the result tells the assistant to check again after any change.
- **Least text out.** What a tool returns enters the assistant's conversation. Return what the task needs,
  check the caller's permission on every call, and let a firm choose which assistants may connect.
- **Spector's model calls stay on Spector's server** (Claude offers no sampling), through
  `packages/brain/src/providers/anthropic.ts`, counted on the spend ledger.
- **An aid, never a guarantee.** The report helps the lawyer's own review; it ends with what is left for
  them to read. Unchanged from the anti-goals above.
- **Always a text answer.** A review panel may sit on top (below), but the same findings come back as text
  for an assistant that cannot show it.

### Slices (each a PR to main)

1. **Done.** Connector endpoint, `check_draft`, `get_check`, demo links, the `/connect` page.
2. **Matters.** Member links in Settings (signed in, no 7-day end). A sample matter for demo links: a
   made-up contract dispute citing real public opinions, with a contract, an amendment and a meeting note
   that contradicts them. `get_matter_context`. `check_document` with record facts, the version id and the
   saved report.
3. **Research and drafting.** `find_authorities`, after owner decision 1. `draft_document` as a job.
4. **Word and the review panel.** `export_word` with tracked changes. One review panel on the document
   check (an MCP App: problems first, the draft beside the source passage, accept a fix or mark as read).
5. **The demo test.** The whole workflow in Claude and in ChatGPT on the sample matter, seeded with a
   made-up case, a real case cited for the wrong point, an altered quote and a wrong fact. Compared with
   the plain assistant and with CourtListener's own connector. Recorded: errors missed, false alarms, time
   to finish. The seeded cases follow the eval rules in CLAUDE.md (`labelBasis: "constructed"`).

The check's speed (the open proposals of 2026-12-27: results before treatment finishes, larger batches,
kept opinion text) is done before slice 5, since the test measures time.

**Before real client matters go through an assistant at scale:** sign-in from inside the assistant (OAuth,
tested separately in Claude and ChatGPT), a per-firm switch for which assistants may connect, an audit log
of every tool call, and a commercial CourtListener agreement.

### Later

| Phase | Tools | Notes |
|---|---|---|
| 2: daily matter work | `extract_deadlines`, `prepare_meeting`, `review_agreement` | Calendar's deadline rules, Meetings and Agreements exist; each tool proposes and the lawyer approves in the review panel |
| 3: firm-wide | `prepare_deposition`, `get_matter_updates`, `submit_for_review` | Also where Clio, NetDocuments, iManage and Everlaw connections belong, so firms need not move files |

Role-based starting prompts ("Check this brief before filing") and practice-area templates ride on the same
tools; they are copy on `/connect` and in the tool descriptions, not new tools.

### Owner decisions

1. **The search source for `find_authorities`.** The CourtListener key (5 requests a minute, 125 a day,
   shared with production) cannot carry search. Builder's recommendation: ask Free Law Project for a
   commercial agreement now, since it gates slice 3 and real use alike.
2. **What a no-sign-in link may do.** Builder's recommendation: all five tools, on the sample matter only,
   under small daily caps. A lawyer's own matters need sign-in. Drafting and research spend model money,
   which a checks-only demo did not.
3. **The review panel in the demo, or after it.** Builder's recommendation: after the five tools work as
   text (slice 4), since text has to work everywhere first.
4. **An AI-use disclosure line in the report.** The research cites California SB 574 (effective
   2027-01-01). Builder's recommendation: offer the line only after an attorney confirms the rule's text
   and wording.

## Left to the builder

- The MCP library and exact route shape, checked against current docs for Next.js 16 and each assistant's
  connector requirements.
- The bounded wait in `check_draft` and the per-link caps (start conservative; env-configurable).
- Setup page layout, within the existing shell look.

## Slice 3a as built (2026-12-28)

`draft_document` and `get_draft`. `find_authorities` is not in this slice: it waits for our own copy of the
opinions to be loaded (PR #278).

- **What it does.** The assistant names a matter, a kind of document and what it should do. Spector opens the
  matter as the person the link belongs to (the same read as `get_matter_context`), and one writer drafts from
  that file alone (`draftFromMatter`, `packages/brain/src/conversation/matter-draft.ts`).
- **What keeps it honest.** Each paragraph names the sources its facts came from, and code keeps only ids that
  were given. A fact the file lacks is a marked blank (`[NEEDED: …]`), authority no source names is
  `[AUTHORITY NEEDED: …]`, and both are listed for the lawyer. The writer adds no case law. The answer says
  nothing in it has been verified and to run the final text through `check_document`.
- **A job.** The draft is a second workflow (`apps/web/src/workflows/draft-document.ts`). The call waits the
  connector's usual seconds and then answers an id for `get_draft`. A run is recorded in `connector_runs`, so
  only its link reads it and the retention purge removes its data (the matter's sources in, the draft out).
- **Caps.** A draft counts as one of the day's runs, under the same member and demo caps as a check.
- **Where it cannot run.** In fixture mode, or where production's spend store is not ready, the tool says it
  can't write a draft; it never returns a canned one.
- **Demo links** draft from the sample matter only.

Not done, and known:

- No eval set, so no quality number may be published for drafts.
- The draft is not saved as a Spector document, and there is no Word file (slice 4).
- "In the firm's style" is not built: the writer sees the matter's file, not the firm's past documents.
- It does not take authorities from `find_authorities` yet; a draft that needs law leaves a marked blank.
- A draft's sources are cut at the same 40,000 characters as the fact comparison; the answer says when.

From the review of this slice (2026-12-28), fixed: the writer's step is never retried and has a time limit, so a
draft is paid for once; a draft is refused where checks are off and counts against the site's daily runs; only
the sources one draft reads go into the run's input; `get_draft` on a check's id reads as not found; a matter
with only its name, summary and parties is not drafted from. Left for later: `get_check` on a draft's id reads
as a check that did not finish (the run's kind is not stored in `connector_runs`); the run's input still holds
the matter's sources for the retention window, where re-reading them in the step would hold only ids.

## Slice 4a as built (2026-12-28)

`export_word`: a finished draft as a Word file. The review panel and tracked changes are not in this slice.

- **What it does.** The assistant gives a finished draft's id and gets back a download link
  (`/api/connector/drafts/<id>/word`), never the file: a connector cannot hand an assistant a file.
- **Who can open the link.** The address holds no secret. The file is made only for the browser whose cookie
  names the link that started the draft (a free link), or the signed-in member who owns that link. Anywhere
  else it reads as not found. A free link's file is therefore reachable only from the browser that made the
  link; a member's from any browser they are signed in on.
- **What is in the file.** The draft's paragraphs as Spector wrote them, each blank highlighted, then a last
  page of Spector's notes (not verified, the matter, the version, the open items, each paragraph's sources)
  headed to be deleted before use. It is made on request from the draft's run, with the same Word writer as
  File > Download, and is stored nowhere.
- **No model call and no cap.** It reads a draft that was already paid for.

Not done, and known:

- It exports Spector's draft, not text the assistant changed afterwards; the answer says so.
- No tracked changes: the checked draft with Spector's corrections as revisions is the next part of slice 4.
- No PDF, and the firm's letterhead or styles are not applied.
- After the retention purge removes the draft's run, the link reads as not found.

From the review of this slice (2026-12-28), fixed: a member link's secret in the cookie opens nothing (a member's
drafts open through their sign-in only, which ends with their membership); a store that can't be reached answers
a failure to try again, not "not found"; a blank holding a bracket of its own, or never closed, is highlighted,
and the notes count the blanks actually marked.

## Slice 4b as built (2026-12-28)

`export_word` for a checked document: the text a check covered, with the check's corrections as tracked changes.

- **What the assistant sends.** The id of a finished check and the full text that check covered. The text's
  version (its hash) must equal the check's, so a correction is never laid over words the check did not read.
  Changed text is refused with "check it again".
- **What is changed.** Only the check's own fixes: a misquote, corrected to the source's words. Each is placed
  where its quote stands exactly once in the text (white space may differ), and only the words that differ are
  struck and put in. A quote found nowhere, twice, or overlapping another correction is not guessed at: it is
  listed on the last page to make by hand. Nothing else in the text is touched.
- **The file.** Word's own revisions (`w:ins`, `w:del`, author "Spector"), to accept or reject in the Review tab.
  A last page gives the check's summary, the version, the corrections not placed, every citation that is not
  Verified with its reason, and that Spector is not a citator. The Word writer learned tracked changes from the
  editor's own `insertion` and `deletion` marks; File > Download still rejects suggestions first, so it is
  unchanged.
- **Where the text waits.** In a run of its own (`apps/web/src/workflows/checked-word.ts`) that does no work,
  recorded in `connector_runs`: only its link reads it, the same download address and browser rule as a draft's
  file, and the retention purge removes it. It counts as one of the link's runs for the day; no model is called.

Not done, and known:

- The text goes out as plain paragraphs: headings, footnotes and formatting of the lawyer's own file are not
  kept, because the assistant can only send text. Tracked changes into the lawyer's own .docx need the file
  uploaded in Spector's workspace.
- The fact comparison's findings are not in the file.
- No comments in the margin: a citation that is not Verified is listed on the last page, not marked in place.
- The review panel (an MCP App) is not built.
- `get_check` on an export's id reads as a check that did not finish (the run's kind is still not stored).

From the review of this slice (2026-12-28), fixed: a tracked change keeps to one line (the source's own line ends
are dropped, and a change across the text's line end is left for the lawyer's hand); a long title no longer
fails the call; an export that could not be recorded has its text removed, not only stopped; a link is given
only once the file can be made; the same correction from two findings is made once, and a quote already right is
not listed as work to do. Deferred: a draft's or export's id sent with text reads as a check that did not
finish; each export counts as a run with no reuse for the same check; the text is held twice in the run (input
and output).

After the first real export on production (2026-12-28): the comparison is now word by word (the longest run of
words the text and the source share stays; each other word is struck or put in), where it had struck everything
between the first and last differing word. A source's capital letter at the start of a quoted sentence is still
put in as the source has it; the lawyer rejects that change if the quote sits mid-sentence.
