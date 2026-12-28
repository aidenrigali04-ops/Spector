# Spector connector (MCP) — design

2026-12-27. Status: awaiting owner approval.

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
| `check_record_cites` | Checks "R. at 14" cites and quotes against a matter's uploaded records. | member (slice 2) |
| `find_authority` | Verified case law for a proposition. | slice 3, see Constraints |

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

## Slices (each a PR to main)

1. Connector endpoint, `check_draft`, `get_check`, demo links, public setup page.
2. Member links in settings, `check_record_cites`.
3. `find_authority` (after the quota decision); OAuth sign-in.

## Left to the builder

- The MCP library and exact route shape, checked against current docs for Next.js 16 and each assistant's
  connector requirements.
- The bounded wait in `check_draft` and the per-link caps (start conservative; env-configurable).
- Setup page layout, within the existing shell look.
