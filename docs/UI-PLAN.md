# Specter — Interface Plan

Status: draft for approval · Last updated: 2026-12-04 · Companion to [PLAN.md](PLAN.md)

This is the layout, component and interaction spec for every Specter surface. It takes the patterns from the reference platforms (Gemini, Claude, ChatGPT, the Manus live display, Google Docs/Sheets/Slides, PandaDoc, Miro, Monday.com, CRM tools), keeps what serves Specter's promise ("the AI that checks the AI"), and drops what adds friction.

**The test for every decision:** does it shorten the path from "I have a legal question or a brief" to "I can trust this answer"? Trust must be visible at all times, not discovered later.

---

## 1. Five principles

1. **Trust is always on screen.** Every answer shows its verification status before its prose. Nobody has to hunt for whether something was checked.
2. **Controls sit where the hand already is.** Per-message choices (model, jurisdiction, attachments) live in the prompt pill, not in a distant top bar (Fitts's law).
3. **Infer first, ask last.** Jurisdiction, Learn/Work mode, persona and "is this a brief?" are inferred, then shown as editable chips. Nothing is asked before the first result.
4. **Show the work, don't make people read it.** The Manus-style live panel shows each step as it happens. It's one click away, collapsed by default for quick answers and opened automatically for verification runs.
5. **Calm by default.** Ink on white and one brand color. Trust colors (green, amber, red, grey) are reserved for citation status and never used decoratively. Space separates groups; borders are the exception.

---

## 2. What we take from each reference

| Reference | Take | Leave behind |
|---|---|---|
| **Gemini** | Centered greeting and pill on the empty home; mode picker inside the composer; **editable research plan before a Deep run** | Open-web citations; long tool menus |
| **Claude** | Reading column and typography; unbubbled assistant answers; **artifact side panel** becomes our canvas; collapsible reasoning | — (closest to Specter's tone) |
| **ChatGPT** | Branching edits (`‹ 2/3 ›`); Projects become Spaces; composer `+` menu | Model sprawl in the picker; memory shared across everything (confidentiality risk) |
| **Manus** | **Live side panel** that follows the agent; step timeline with scrubber and "Jump to live"; replay and share | Raw terminal and browser views (lawyers need passages, not shells) |
| **Cursor** | Branded model picker (name, one-line purpose, speed/depth), Auto as the default | Exposing provider names |
| **Google Docs** | Suggesting mode (tracked changes); comments in the margin; smart chips; outline sidebar | Heavy ribbon toolbar (we use a selection toolbar) |
| **PandaDoc** | Templates with fields; content library; **approval before sending**, which becomes the export gate | E-signature build (integrate instead) |
| **Google Sheets** | Grid, frozen header and first column, keyboard navigation | Formulas (the Review Table is not a spreadsheet) |
| **Google Slides** | — | The editor. Decks are an export, later |
| **Miro** | Argument maps and timelines as a *view* | Infinite canvas as a default workspace |
| **Monday.com** | Status columns, owner and due date; switchable views (table / kanban / calendar) | Rainbow status colors (they would collide with trust colors) |
| **CRM (Clio sync)** | Matter header: client, court, deadlines, all read-only from Clio | Building contacts, pipelines or intake |

---

## 3. The app frame

```
┌──────────┬──────────────────────────────────────────────┬─────────────────────────────┐
│          │ Torts › Palsgraf brief        Learn│Work  ⤴  ▣ │  LIVE PANEL (when open)     │  ← top bar 56px
│  RAIL    ├──────────────────────────────────────────────┤  ─────────────────────────  │
│          │                                              │  Checking citations  ● Live │
│ 264px    │        conversation column                   │                             │
│ open     │        max 720px, centered                   │  current step view          │
│          │                                              │  (passage, quote diff,      │
│ 64px     │  ┌ 7 citations · 6 Verified · 1 Check ──┐    │   check results)            │
│ collapsed│  │ answer prose…  [Palsgraf ✓]          │    │                             │
│          │  └──────────────────────────────────────┘    │                             │
│          │                                              │  ├──●──●──●──◐──○──┤ scrub   │
│          │  ╭──────────────────────────────────────╮    │  [Jump to live]             │
│          │  │ +  Ask, paste a brief, @ a case…     │    │                             │
│          │  │    Auto ▾  Federal ▾       🎙  (↑)   │    │  resizable 360px – 60%      │
│          │  ╰──────────────────────────────────────╯    │                             │
└──────────┴──────────────────────────────────────────────┴─────────────────────────────┘
```

| Zone | Size | Contents | Rule |
|---|---|---|---|
| **Rail** | 264px open, 64px collapsed (icons + tooltips), drawer under 768px | New chat · Search (⌘K) · Spaces (Courses & Matters) with their recent chats · Case Vault · account and usage at the bottom | Hide what the user can't use yet: **Team Rooms appears only for org members** |
| **Top bar** | 56px | Left: Space breadcrumb. Right: Learn/Work switch, Share, panel toggle | Only what applies to the whole conversation |
| **Conversation column** | max 720px (≈ 68 characters of serif body), 24px side padding | Messages, then the prompt pill docked at the bottom | Never wider: long lines tire legal readers |
| **Live panel** | 360px min, default 45%, max 60%; drag to resize; remembers width | Live verification, sources, the doc canvas, the review table | Opens by itself only for verification runs and documents; the user's "keep closed" choice is respected |

**Breakpoints:** ≥1280px split view · 768–1279px the panel slides over the conversation · <768px the rail is a drawer and the panel is a bottom sheet (snaps at 40% and 92%).

---

## 4. Tokens

Implemented in [globals.css](../apps/web/src/app/globals.css); this section is the contract.

**Spacing:** one scale, nothing off it: `4 · 8 · 12 · 16 · 24 · 32 · 48 · 64`. Inside a group the gap is smaller than between groups (label to field 8, field to field 16, section to section 32).

**Type**

| Use | Font | Size / line height |
|---|---|---|
| UI (buttons, labels, rail) | Inter | 14/20, 500 for actions |
| Small meta (timestamps, counts) | Inter | 12/16 |
| Answer and document body | Source Serif 4 | 17/28 |
| Headings in answers and docs | Source Serif 4 | 22/30 · 18/26 |
| Greeting | Source Serif 4 | 32/40 |
| Quotes and passages | Source Serif 4, accent left rule 2px | 16/26 |

**Radius:** pill 28px · cards and bubbles 20px · chips and buttons fully round · menus 12px · inputs inside panels 10px.

**Elevation:** two levels only. Resting cards use a 1px border and no shadow; floating layers (pill, menus, hover cards) use one soft shadow. No nested cards beyond two levels.

**Color (Ink & Glass):** white `--bg` and `--surface`, ink `--text` (#0B0F1C), and one brand color, Specter Blue #3366EE (#7EA2FF in dark mode), taken from the logo. Specter Blue is the accent and appears only on the primary action and when Specter is working (send, live, thinking). No gradients anywhere. The logo is the flat Specter Blue hexagon with its ribs as a subtle texture; ink and white versions are in `apps/web/public/brand/`. Trust colors: Verified green, Check amber, Problem red, Not covered grey, each always paired with an icon and a word, never color alone. Dark mode mirrors every token.

**Motion:** 150ms for hover and press, 200ms for panels (ease-out), a shimmer only on "thinking" text. Everything respects `prefers-reduced-motion`.

---

## 5. The prompt pill

The most-used control in the product, so it gets the most care.

```
╭────────────────────────────────────────────────────────────────╮
│ [📎 brief.pdf ×]  [@ Palsgraf v. LIRR ×]          ← attachments │
│ Ask a legal question, paste a brief, or @ a case               │
│                                                                │
│ (+)   Auto ▾   Federal ▾   Learn                   (🎙)  (↑)   │
╰────────────────────────────────────────────────────────────────╯
```

| Property | Spec |
|---|---|
| Shape | Radius 28px, 1px border, soft shadow, `--surface`. Focus: 4px `--ring` halo, no border color change |
| Width | 760px max on the home screen; the conversation column width inside a chat |
| Height | 56px for one line; grows with content up to 40% of the viewport, then scrolls inside |
| Padding | 8px outer; text area 12px horizontal, 10px vertical; 8px between footer controls |
| Placement | **Empty home:** vertically centered at ~40% of the height, greeting above, 4 chips below (Gemini). **In a chat:** docked to the bottom with 16px clearance and a fade behind it |
| Footer, left | `+` (upload, camera, Vault, Google Drive) · **Model chip** · **Jurisdiction chip** · mode tag when it differs from the Space default |
| Footer, right | Voice · Send (40px accent circle; turns into **Stop** while generating) |
| Hit targets | 40px on desktop, 44px on touch |

**Behavior that removes steps**
- **Paste a brief, get an offer.** Pasting more than ~1,500 characters, or text with 2 or more citations, turns it into an attachment chip and shows a one-tap suggestion: *"Check 23 citations?"* No mode hunting.
- **Drop anywhere.** The whole window is a drop target for PDF, DOCX and images; the drop overlay names what will happen ("Drop to check citations").
- `@` opens the Vault picker inline (cases, outlines, files); `/` opens actions (`/brief`, `/coldcall`, `/check`, `/outline`, `/draft`).
- Enter sends, Shift+Enter adds a line, Esc stops, ↑ in an empty pill edits your last message.
- Drafts persist per conversation; a reload never loses typing.

**Model chip** (Cursor pattern). Shows **Auto** by default. The popover lists Auto, Lyxe, Fyse, Sylis and Anton 3, each with its tagline and two small meters (speed, depth). A lock and the plan name show on gated models, and the footer line reads: *"Every model runs the same verification."* Provider names never appear.

**Jurisdiction chip.** Inferred in this order: the message itself ("under NY law"), then the Space, then the profile (school or bar admission), then Federal. It shows a small "auto" dot when inferred. One click changes it for this message; "Set for this Space" is the second option.

**Suggestion chips** (empty state only, at most 4, 8px apart, 36px tall). They **start the flow** instead of pasting text: "Check my citations" opens the file picker, "Cold-call me" asks one question ("Which case?") with the student's reading list pre-filled. The set depends on the persona: students see *Brief a case · Cold-call me · Build my outline · Check my citations*; lawyers see *Check citations · Draft a memo · Review documents · Research a question*.

---

## 6. Answers

**Anatomy, top to bottom**
1. **Verification strip** (always first, 32px): `7 citations · 6 Verified · 1 Check  ›`. Clicking it opens the live panel on the citation list. Answers with no legal claims say so: "No citations in this answer."
2. **Body** in the serif reading style. The assistant is unbubbled and full-width (Claude); user messages are right-aligned bubbles on `--surface-2`, radius 20px.
3. **Citation chips** inline: `Palsgraf, 248 N.Y. at 344 ✓`, with a trust-colored icon and a short name. Hover (desktop) or tap (mobile) opens a **hover card**: the six checks with their results, the matched passage, and "Open source". Click opens the passage in the live panel with the span highlighted.
4. **Action row** (appears on hover; always visible on the latest answer): Copy · Export to Word · Open as Doc · Regenerate with `‹ 2/3 ›` branches · Report a problem. Copy and export carry the citations and their badges.

**Thinking and progress.** Within 400ms of sending, the user's message is shown and a shimmer line appears: *"Planning…"* then *"Checking 23 citations · 9 done"*. The line expands into the step trail (Claude's collapsible reasoning combined with Manus's steps). There is never a bare spinner.

**Deep runs (Sylis, Anton 3).** Before running, a **plan card** (Gemini Deep Research) lists the questions, sources and estimated time, with **Start research** as the primary action and Edit plan as the secondary. Quick and Standard runs skip the plan; they're fast enough not to need one.

**Learn mode.** Same layout. The answer area becomes a coach: one question at a time, a "Hint" button and an "Show me the answer" escape (with a note that it ends the exercise). IRAC grading appears as a 4-row rubric card, not a wall of text.

---

## 7. The live panel (Manus pattern, made for law)

```
┌ Checking citations ──────────────── ● Live  ✕ ┐
│ 23 found · 18 Verified · 2 Check · 1 Problem  │  ← summary + filter pills
│ ───────────────────────────────────────────── │
│ ▸ Smith v. Jones, 512 F.3d 100, 104   ✓       │
│ ▾ Varghese v. China Southern…          ✕      │
│     Existence  ✕  No case at 925 F.3d 1339    │
│     "We could not find this case in any court │
│      record. It may be fabricated."           │
│ ▸ Palsgraf, 248 N.Y. 339, 344          ◐      │
│     Quote fidelity: 1 word differs            │
│     − "risk reasonably to be perceived"       │
│     + "risk reasonably perceived"             │
│ ───────────────────────────────────────────── │
│ ├──●──●──●──●──◐──✕──○──○──┤   [Jump to live]  │  ← step timeline
└───────────────────────────────────────────────┘
```

- **Header:** run title, status (`● Live`, `Done · 14s`, `Replay`), Share, close.
- **Summary row:** counts per badge, each a filter pill. "Problem" sorts to the top by default; problems before praise.
- **Rows:** one per citation, 44px collapsed. Expanding shows each check with its plain-language reason and evidence (the passage, or the quote diff with insertions and deletions marked by symbol and color, never color alone).
- **Timeline:** every RunEvent is a tick colored by its outcome. Dragging back shows the panel as it was; **Jump to live** returns. Finished runs keep the timeline as a replay (it doubles as the audit trail).
- **Source view:** opening a source shows the opinion with the matched passage highlighted and scrolled into view, the pin page marked, and "Copy cite" / "Add to Vault".

---

## 8. Work surfaces in the panel

All four share the same citation chip, hover card and badge rules, so trust looks identical everywhere.

| Surface | Reference | Layout | Key interactions |
|---|---|---|---|
| **Doc canvas** (Phase 3) | Google Docs + PandaDoc | Outline on the left (collapsible), page at 720px max, comments in the right margin; expands to full width ("Focus") | Specter's edits arrive as **suggestions** (insertions underlined, deletions struck, both with an author tag); accept/reject each, or **Accept all verified**. A selection toolbar replaces the ribbon: *Ask · Check · Rewrite · Cite*. Smart chips for cases, dates and people |
| **Export gate** (Phase 5) | PandaDoc approvals | The Export button shows its state: `Export · 2 problems` | Clicking it lists the problems first, each with Fix. A red citation needs an explicit "Export anyway (marked unverified)". In org workspaces a supervising attorney's approval is the last step |
| **Review Table** (Phase 5) | Sheets + Hebbia matrix | Rows = documents, columns = questions; frozen header and first column; 36px rows (compact) or 44px (comfortable) | Each cell is an answer plus a badge dot; clicking a cell opens its passage. Add a column by typing a question. Arrow keys move between cells; Enter opens one |
| **Tracker** (Phase 4) | Monday.com | Table by default, with Kanban and Calendar as alternate views | Syllabus upload builds the reading tracker (one row per class date). Statuses use neutral tones, never trust colors |
| **Board** (Later) | Miro | Argument map / issue tree / case timeline as a view of existing data | Generated from the outline or brief; editable nodes. Not a blank infinite canvas |

---

## 9. Critical paths and their targets

The **free citation checker** (Phase 2) is the launch product, so its path is tuned hardest.

| Step | Design | Target |
|---|---|---|
| Arrive | The landing page *is* the checker: headline, the pill in "check" mode, a sample brief link | 0 fields, 0 sign-up |
| Give it text | Paste, drop or upload; pasting **starts the check automatically** (a typed question still needs Send) | 1 action |
| See value | Live panel streams; the first badge appears | first badge < 3s |
| Understand | Summary counts with filters; Problems first; plain reasons | — |
| Keep it | "Download report (PDF)" or "Save" (sign up only here, Google/Microsoft SSO or email link) | sign-up only after value |
| Trust the privacy | Inline line under the pill: *"Not stored. Closing this tab deletes it."* | always visible |

**Student: cold-call prep.** Open a Course Space → chip "Cold-call me" → Specter suggests tomorrow's assigned case from the tracker → one question at a time → rubric score at the end with "Try another". Target: first question within 2 clicks of opening the Space.

**Lawyer: verify before filing.** Drop the brief anywhere → "Check 41 citations?" → live panel → fix problems inline (each has *Replace with suggested cite* or *Open source*) → Export (gate) → report with certification text. Target: no screen change between upload and report.

---

## 10. States (designed, not left to chance)

| State | Treatment |
|---|---|
| **Empty home** | Greeting by time of day, one tagline, the pill, 4 persona chips |
| **Empty Space** | One line explaining it ("Everything for Torts lives here"), primary action "Add syllabus" or "Start a chat", a faint preview of a filled Space |
| **Loading** | Skeletons shaped like the content (citation rows, table cells), never a full-screen spinner; regions load independently |
| **Partial** | Rows show `Checking…` with a 3-step mini progress; finished rows are usable immediately |
| **Out of coverage** | Grey "Not covered" with the reason ("We don't have Delaware trial court opinions yet") and what still ran |
| **Error** | What happened, why if known, the next step as a button. "We couldn't reach the case-law service. Your other 22 citations are done. [Retry this one]". No codes, no blame, no provider names |
| **Success** | A run ends with the summary and one clear next step ("Download report"), not a celebration |

---

## 11. Keyboard and accessibility

- ⌘K search and commands · ⌘⇧O new chat · ⌘. toggle panel · ⌘/ shortcut list · Esc stop or close · J/K move through citation rows · A/R accept or reject a suggestion.
- WCAG AA contrast in both themes (trust colors are checked against their backgrounds); visible focus rings everywhere; every icon button has a label; live regions announce run progress ("18 of 23 checked").
- Touch targets 44px; the bottom sheet can be dragged and closed with a button; nothing essential is hover-only (hover cards also open on tap and focus).

---

## 12. Friction audit of the shell

| # | Friction | Fix | Status |
|---|---|---|---|
| 1 | Suggestion chips only pasted text into the pill, which added a step | Chips start the flow (§5) | Done |
| 2 | Model and jurisdiction were native selects in the top bar, far from where you type | Moved into the pill footer as menus (§5) | Done |
| 3 | Jurisdiction was a manual choice | Inferred from the question, shown as an editable chip | Done |
| 4 | "Team Rooms" showed for users with no team | Hidden until the user joins an org | Done |
| 5 | Learn was the default for everyone | Default by persona now; by Space (Courses → Learn, Matters → Work) when Spaces ship | Partly done |
| 6 | No drop target or paste detection | Window-wide drop and paste-to-check (§5) | Done |
| 7 | The rail couldn't collapse | 64px icon rail, state remembered | Done |

**Built so far (2026-12-04):** app frame, prompt pill, model and jurisdiction menus, `/` actions, citation chip with hover card, verification strip, quote diff, live panel with the scrubbable timeline, and a labeled sample run. All of them are shown on `/internal/design`. Still to come: the doc canvas, Review Table and Tracker (their phases), `@` Vault mentions, voice, ⌘K search, and Playwright + axe tests with the first real flow (Phase 2).

---

## 13. How this gets built

- **Components:** shadcn/ui primitives (Radix underneath for focus, keyboard and ARIA), restyled with the tokens above. Custom: PromptPill, ModelChip, JurisdictionChip, CitationChip + HoverCard, VerificationStrip, LivePanel + Timeline, CheckRow, QuoteDiff.
- **Reference page:** every component appears on `/internal/design` in all its states, in light and dark, before a feature uses it.
- **Tests:** Playwright covers the three critical paths (§9) and checks the targets (first badge < 3s on the sample brief); axe runs on every page in CI.
