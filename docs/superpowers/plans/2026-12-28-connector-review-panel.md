# Connector review panel: plan

**Status:** the owner said yes on 2026-12-28 (step 0 goes ahead; decisions 2 and 3 as recommended). Step 0 is
built: `apps/web/src/lib/connector/panel.ts`. Steps 1 to 3 wait on what step 0 shows.

**Step 0 as built.** The switch is `SPECTOR_CONNECTOR_PANEL`: `off`, `on`, or unset, which means `test`: only a
link whose address ends `?panel=1` gets the page, so it can be tried on production without reaching anyone
else. Reading the page on the stateless endpoint works (settled locally). The tool carries the standard key
and the two older spellings (`ui/resourceUri`, `openai/outputTemplate`). The page lists what the assistant's
app handed it, which is what the owner reads back to us.
**Spec:** `docs/superpowers/specs/2026-12-27-spector-connector-design.md` (slice 4, "the review panel").
**Research:** read 2026-12-28 from the MCP Apps docs and spec draft, OpenAI's Apps SDK docs and Claude's
connector docs. Points marked *unconfirmed* could not be settled from the pages and are settled in step 0.

## What it is

When a lawyer runs `check_document` in Claude or ChatGPT, the answer today is text the assistant retells.
The panel is the same findings shown by Spector itself, inside the conversation: problems first, the draft's
words beside the source's passage, and a button for each fix. The lawyer reads Spector's result, not the
assistant's summary of it.

It is an **MCP App**: the tool's result points at an HTML page Spector serves, and the assistant's app shows it
in a locked-down frame. An assistant that cannot show it still gets the full text answer, unchanged.

## Goals

- The lawyer sees every citation that is not Verified before anything else, with why and the evidence.
- A misquote shows the draft's wording and the source's wording side by side, with the differing words marked
  (the same word-by-word comparison as the Word file).
- A check still running shows progress and fills in by itself; the assistant does not need to ask again.
- One button gets the Word file with the corrections as tracked changes.
- What the lawyer accepts or sets aside is told to the assistant, so its next draft follows the lawyer.

## Not in this plan

- Saving the lawyer's decisions in Spector (recommendation below).
- Panels for `draft_document` or `get_matter_context`.
- Editing the draft inside the panel.

## What must never happen

- The panel calls a document "verified" or "safe to file". It ends, as the text does, with what is left for the
  lawyer to read.
- The panel shows something the text answer does not, or the reverse. One set of findings feeds both.
- The panel loads anything from the network, or sends the draft anywhere but Spector's own tools.

## How it works

- **Declaring it.** `check_document` and `get_check` carry `_meta.ui.resourceUri: "ui://spector/review-v1.html"`.
  The page is a resource with MIME type `text/html;profile=mcp-app`.
- **One file, no network.** The page is a single HTML file with its script and styles inline. The frame's
  default rule is no network at all, and the panel keeps it: it asks for nothing but the host's own bridge.
  No cookies, no sign-in inside the frame.
- **Getting the data.** The host hands the page the tool's input (the draft's text) and its result (the
  findings Spector already returns as structured content). No new data leaves Spector.
- **Asking Spector.** The page calls Spector's tools through the host (`tools/call`): `get_check` to refresh a
  running check, `export_word` for the file. The link's own rules and daily caps apply as they do for the
  assistant.
- **Telling the assistant.** Accepting or setting aside a fix updates the model's context
  (`ui/update-model-context`) with a short list: which fixes to apply, which the lawyer declined. The Word
  link opens with `ui/open-link`.
- **Written without a framework.** Plain TypeScript for the page's script, tested in vitest with a fake host,
  and inlined into the HTML by a small build script whose output a test keeps current. Recommended over React
  or the `@modelcontextprotocol/ext-apps` package: that package wants version 2 of the MCP SDK and Spector is
  on 1.32 (*unconfirmed* whether it works with 1.32); the bridge the page needs is about six message types.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| **A. MCP App, hand-written page (recommended)** | The open standard; one page for Claude and ChatGPT | We write the small host bridge ourselves; no new dependency |
| B. MCP App with `ext-apps` and React | Less bridge code, React components | Needs the SDK's version 2 or a compatibility risk; a larger bundle in every result |
| C. A link to a review page on Spector's site | No new technology; works in every assistant | The lawyer leaves the conversation, and the assistant never learns what they accepted. Already partly there: a member's saved report link |

C stays as the fallback the text answer already gives. A is the plan.

## Steps (each a pull request to main)

**0. Prove it shows (a spike, behind `SPECTOR_CONNECTOR_PANEL`, off in production).**
A page that prints the check's summary, on `check_document` only. Settles the unconfirmed points:
- Does a personal-link connector show an MCP App in Claude (web and desktop) and in ChatGPT? Claude's docs
  mention organisation access for some app features.
- Does reading the resource work on our stateless endpoint?
- Which domain value each host wants (`_meta.ui.domain`; Claude derives it from the server's address).
- How the server learns the host can show panels (the two documents disagree on the key).
Done when the owner sees the page in both assistants on a preview, or we know which one cannot. **This step
needs the owner: about ten minutes with their own Claude and ChatGPT accounts.**

**1. The read-only panel.** Problems first; each citation with status, reason and evidence; misquotes side by
side with the differing words marked; the fact comparison below when a matter was named; the not-a-citator
notice and "what is left for you" at the foot. A running check refreshes itself through `get_check`.
Done when the panel and the text answer are built from the same findings in one test, and the page passes
keyboard and screen-reader checks.

**2. The actions.** "Use this fix" and "Set aside" on each misquote, "Mark as read" on each flagged citation,
and "Get the Word file". Decisions go to the assistant's context; nothing is saved in Spector.
Done when a fake host in tests receives the right context update and tool calls, and a declined fix is named
as declined.

**3. Turn it on.** Flag on for demo links and member links, the `/connect` page shows a picture of the panel,
and the slice-5 demo test covers it in both assistants.

## Tests

- The server: the two tools carry the panel's address only when the flag is on; `resources/list` and
  `resources/read` answer the page; the text and structured answers are byte-for-byte what they are today.
- The page, in vitest with a fake host: start-up handshake, a finished check, a running check that finishes,
  no findings, 200 findings, a host that refuses a tool call, text that contains HTML (shown as text, never
  run).
- The built page: one file, no address of any other site in it, and under a size limit we set (100 KB).

## Risks

- **A host does not show it for personal links.** Then the panel ships for the host that does, and the other
  keeps the text. Step 0 finds this before anything is built.
- **The standard is young.** The spec read was a draft; keys may change. The page's address carries a version
  (`review-v1`) so a later page does not break open conversations.
- **The page is sent with a result.** A lean single file keeps that small; no fonts or pictures are embedded.

## Decisions for the owner

1. **Go ahead with step 0?** It is the only way to know the panel shows in your Claude and ChatGPT.
2. **Save the lawyer's decisions in Spector?** Recommendation: not in this plan. They stay in the
   conversation and go to the assistant. Saving them means a new table and a view in the workspace; worth
   doing once lawyers use the panel.
3. **Demo links too?** Recommendation: yes. The panel is the most convincing thing a free link can show, and
   it costs no model money.
