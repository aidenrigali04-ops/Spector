# Phase A UI and UX Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the app that exists today (Verify with its live run screen) into the owner's new design and interaction model: the new look, a chat with a preview panel, a composer with chips, Quick and Thorough modes, the new status words, and the "not a citator" statement.

**Architecture:**
- Design tokens live in `apps/web/src/app/globals.css` under shadcn/ui token names. Components read tokens only, so a later firm theme can swap values.
- The page becomes three regions: a sidebar, a chat column with the composer, and a preview panel with tabs. The run stream, reducer and API routes from Phase 1 Tasks 11–12 are reused unchanged.
- Status words and the mode-to-profile mapping live in `packages/core`, so every surface says the same thing.

**Tech Stack:** Next.js 16.5, React 19, Tailwind 4, shadcn/ui primitives (Radix), vitest. No new state library.

**Spec:** the owner's "Specter — Product Development Plan" (2026-12-06), pages 11–18 (main screen, composer, preview, answer format) and 55–57 (design system), as changed by `docs/superpowers/plans/2026-12-06-spector-platform-roadmap.md`. The roadmap wins where they differ. The PDF is not in the repo; every value this plan needs from it is written below.

**Owner decision (2026-12-06):** the items the roadmap placed in Phase B for the look, the model picker, the status words and the citator statement are done now, in Phase A. Still in their own phases: the shared data core (firms, clients, matters, walls) and the AI gateway with its work log. They sit under every later module and get their own plans.

## Global Constraints

- **The product name is "Spector".** Never "Specter", in any string, title or file.
- **Design tokens (starting values, shadcn/ui names):**
  - typeface Plus Jakarta Sans for everything; headlines weight 500 with letter-spacing about −3.5%;
  - `--background` `#fbfdfe`, `--foreground` `#0c121a`;
  - `--primary` `#166fe5`, hover `#1161cc`. The owner's plan says to tune the blue so Spector isn't mistaken for the reference site. Use `#1b63e0` with hover `#154fba` unless contrast checks fail, and record the final values in the report;
  - `--border` `#dce0e4`, `--muted` `#f1f4f7`, `--muted-foreground` `#616a74`;
  - success `#00722e`, warning `#f2a618`, error `#e40014`;
  - radius 10px for buttons, cards and inputs.
- **Status words and colours, the same on every surface:**

  | Badge (core) | Word | Colour |
  |---|---|---|
  | `verified` | Verified | green |
  | `caution` | Needs review | amber |
  | `unverified`, existence failed | Not found | red |
  | `unverified`, any other check failed | Mismatch | red |
  | `out_of_coverage` | Unchecked | grey |

  A run that didn't finish says "Not finished". Status is never shown by colour alone: every badge has its word and an icon.
- **Modes, not model names.** The user sees "Quick" and "Thorough". Quick runs the current default profile. Thorough gets a second opinion on every citation (the profile with `tiebreakEveryDisputedClaim: true`). The names Lyxe, Fyse, Sylis and Anton 3 no longer appear in any UI string. Provider names and model ids never reach the browser.
- **Not a citator.** Every finished run's summary and every place a treatment result is shown carries: "Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them."
- **Only what works is shown.** The sidebar and menus list nothing that isn't built. No dead links, no "coming soon" items.
- **Honest states** carry over from Task 12: nothing looks finished that isn't; a drop shows "Reconnecting…"; a failed run keeps partial results marked "Not finished".
- **Accessibility:** WCAG 2.2 AA contrast, visible focus, full keyboard use, touch targets at least 44px, reduced motion respected, works at 390px and at 1280px and wider.
- **Copy:** sentence case, plain words, numbers instead of adjectives, no hype.
- **Dark mode:** keep it working with derived dark tokens. Do not ship a broken dark theme; if time is short, light only with `color-scheme: light`, and say so in the report.
- **Kept from the old look:** the hexagon mark, redrawn only if its colour needs to follow the new primary.
- **No paid calls.** Verification uses the server-only fixture mode from Task 11.

## Review Focus

1. **A person on a 390px phone starts a check.** The composer, the document chip and the results are all reachable; the preview opens as a sheet, not a squeezed column.
2. **A keyboard-only user** can attach a file, pick a mode, send, move through results, open a citation's source, and close the preview, with focus always visible and never lost.
3. **A colour-blind user** can tell Verified, Needs review, Not found, Mismatch and Unchecked apart without colour.
4. **A long paste** (over 2,000 characters) becomes a file chip instead of filling the input, and can be removed with one action.
5. **The mode changes mid-session.** The next check uses the new mode; a running check is unaffected; the mode shown on a finished run is the one it ran with.

---

### Task U1: Tokens, type and base components

**Files:**
- Modify: `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx` (font via `next/font`), `apps/web/package.json` (shadcn/ui primitives as needed)
- Create: `apps/web/src/components/ui/` (button, input, textarea, badge, tabs, tooltip, dialog/sheet, menu, scroll area), `apps/web/src/app/(internal)/internal/design/page.tsx` updated to show every token and component
- Test: `apps/web/src/components/ui/ui.test.tsx`, `apps/web/src/lib/contrast.test.ts`

**Interfaces:**
- Produces: the token set above as CSS variables; `contrastRatio(fg, bg): number` in `src/lib/contrast.ts`; the base components, each reading tokens only.
- The old Ink & Glass variables are removed in Task U6, once nothing reads them.

- [ ] Step 1: Write failing tests:
  - every text/background token pair used for body text and for each status badge has a contrast ratio of at least 4.5;
  - the primary button's text on `--primary` is at least 4.5;
  - each base component renders with its accessible role and a visible-focus class.
- [ ] Step 2: Run `pnpm --filter @spector/web test`. Expected: FAIL.
- [ ] Step 3: Implement. Tune the primary blue if a contrast test fails, and record the final values.
- [ ] Step 4: Run tests, typecheck and `pnpm --filter @spector/web build`. Expected: PASS.
- [ ] Step 5: Commit `feat(web): new design tokens, type and base components`.

### Task U2: Status words and modes in core

**Files:**
- Modify: `packages/core/src/badge.ts`, `run-summary.ts`, `spector-models.ts`, `index.ts`; `packages/brain/src/profiles.ts` (mapping only; no model id or binding changes)
- Create: `packages/core/src/modes.ts`, `packages/core/test/modes.test.ts`, `packages/core/test/status-words.test.ts`
- Modify: the start route's input validation in `apps/web` to accept a mode

**Interfaces:**
- `RunMode = z.enum(["quick", "thorough"])`; `DEFAULT_RUN_MODE = "quick"`; `MODE_LABELS = { quick: "Quick", thorough: "Thorough" }`; `MODE_HINTS = { quick: "Checks every citation", thorough: "Adds a second opinion on every citation" }`.
- `statusWord(badge: Badge, decidingChecks: CheckKind[]): "Verified" | "Needs review" | "Not found" | "Mismatch" | "Unchecked"`.
- `NOT_A_CITATOR = "Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them."`
- `runSummary` uses the new words and ends a finished run's text with nothing extra; the citator statement is shown by the UI next to it, from the constant.
- `profileForMode(mode): BrainProfile["id"]` in brain. `POST /api/checks` accepts `{ mode }`; `spectorModel` is still accepted for one release and mapped, so the stream of an older client doesn't break.
- `run_started` carries `mode`.

- [ ] Step 1: Write failing tests:
  - the status-word table above, including existence-failed → "Not found" and quote-failed → "Mismatch";
  - summary strings for a mixed run use only the new words;
  - `thorough` maps to the profile that reviews every citation, `quick` to the default;
  - no UI-facing string in core contains "Lyxe", "Fyse", "Sylis", "Anton" or a provider name.
- [ ] Steps 2–4: Fail, implement, pass. Run `pnpm evals`; every gate unchanged.
- [ ] Step 5: Commit `feat(core): status words, run modes and the citator statement`.

### Task U3: App shell: sidebar, chat column, preview panel

**Files:**
- Create: `apps/web/src/components/shell/{app-frame.tsx,sidebar.tsx,preview-panel.tsx}`
- Modify: `apps/web/src/components/app-shell.tsx`, `apps/web/src/app/page.tsx`
- Remove after migration: `left-rail.tsx`, `top-bar.tsx`, `live-panel.tsx`, `pill-menus.tsx`
- Test: `apps/web/src/components/shell/shell.test.tsx`

**Interfaces:**
- Layout at 1024px and wider: sidebar (collapsible) · chat column (max width about 760px, centred when the preview is closed) · preview panel (resizable, closable, remembers its width).
- Below 1024px: the sidebar is a drawer and the preview is a sheet that opens over the chat.
- Sidebar contents, and nothing else: the mark and name, "New check", and "Recent" (this session's checks, from the stored run ids; empty state "Checks you run appear here").
- Preview panel tabs: **Document** (the brief's text with each citation marked by its status), **Sources** (the passage Spector compared, per citation), **Steps** (the live run timeline from Task 12). Tabs follow the WAI-ARIA tabs pattern.
- A new session opens with the composer centred and a one-line prompt: "Paste a brief or add a file to check its citations."

- [ ] Step 1: Write failing tests:
  - the three regions render with landmarks (`nav`, `main`, `complementary`);
  - closing the preview returns focus to the control that opened it;
  - at a narrow width the preview is a dialog with a labelled close button;
  - the sidebar lists no item beyond the three above.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(web): sidebar, chat column and preview panel`.

### Task U4: The composer

**Files:**
- Create: `apps/web/src/components/composer/{composer.tsx,context-chips.tsx,mode-select.tsx,slash-menu.tsx}`, `apps/web/src/lib/composer-state.ts`
- Remove after migration: `prompt-pill.tsx`
- Test: `apps/web/src/lib/composer-state.test.ts`, `apps/web/src/components/composer/composer.test.tsx`

**Interfaces:**
- At rest: the input, "+ Add" (file), the mode control, Send, and the context chips row.
- **Context chips** show what will be read: an attached file (name, size) or a pasted brief ("Pasted text · 3,400 words"). Each has a remove button labelled "Remove <name>".
- A paste over 2,000 characters becomes a "Pasted text" chip instead of entering the input. Files can be dropped anywhere on the page.
- Files over 4 MB are refused before upload with "Files up to 4 MB for now".
- **Slash menu:** typing `/` opens a menu with one action today, `/cite-check` ("Check the citations in this draft"). It follows the WAI-ARIA combobox pattern. No other actions are listed.
- **No @ picker yet.** There are no clients or matters to mention; it arrives with the shared core.
- Keys: Enter sends; Shift+Enter adds a line; Esc stops a running check (with a confirm when results would be lost); Up in an empty input restores the last message for editing.
- A typed question with no brief gets: "Answers aren't open yet. Spector can check the citations in a brief." plus "Check N citations" when the text holds citations.
- Status line under the composer: what is in context and the mode, e.g. "In context: 1 file · Quick".
- `composerReducer(state, action)` is pure and holds chips, mode, input and menu state.

- [ ] Step 1: Write failing tests for the reducer and the component:
  - a long paste becomes a chip; a short paste stays in the input;
  - removing a chip returns focus to the input;
  - a 5 MB file is refused with the exact copy and no upload starts;
  - `/` opens the menu, arrow keys move, Enter picks, Esc closes and keeps the text;
  - Enter sends, Shift+Enter doesn't;
  - the status line reflects chips and mode.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(web): composer with context chips, modes and the slash menu`.

### Task U5: Results in the new model

**Files:**
- Modify: `run-panel.tsx`, `run-summary.tsx`, `check-list.tsx`, `citation-chip.tsx`, `trust-badge.tsx`, `verification-strip.tsx`, `document-card.tsx` (restyle onto the base components and tokens)
- Create: `apps/web/src/components/results/{answer-card.tsx,document-view.tsx,source-view.tsx}`
- Test: extend `run-views.test.tsx`

**Interfaces:**
- The finished check appears in the chat column as an **answer card** in the plan's order:
  1. Bottom line: one or two sentences from `runSummary` ("12 of 14 citations verified. 2 need attention.").
  2. What needs attention: up to three problems, most serious first, each opening its citation; the rest under "More".
  3. Next step: one primary action, "Open the report" (opens the Steps and Document tabs). No second primary button.
  4. The citator statement, in muted text.
- **Citation chips** in the Document tab: hover or focus shows the status word, the deciding reason and the compared passage; click or Enter opens the Sources tab at that citation.
- **Sources tab** per citation: the case name and citation as the source has them, the status word, each check with its result and reason, the compared passage with the word-level difference for a misquote, and the date and data source of the treatment check. Added text in a difference is marked with an underline or a "+" as well as colour.
- While running, the answer card shows progress ("Checking · 6 of 14 checked") and the Steps tab is the live view.

- [ ] Step 1: Write failing tests:
  - the answer card shows at most three problems and a "More" control for the rest;
  - exactly one primary action is present;
  - the citator statement is present on every finished run;
  - a chip's accessible name includes its status word;
  - activating a chip selects the Sources tab and moves focus to that citation's heading;
  - a misquote's added and removed words are distinguishable without colour.
- [ ] Steps 2–4: Fail, implement, pass.
- [ ] Step 5: Commit `feat(web): results as an answer card with document and source views`.

### Task U6: Cleanup, accessibility and browser pass

**Files:**
- Modify: `globals.css` (remove unused old variables), `docs/UI-PLAN.md` (replace with the new system's tokens, components and patterns; note what was retired), `apps/web/src/lib/sample-run.ts` and its notice (the recording stays available, labelled "Sample")
- Create: `docs/runbooks/local-preview.md` (how to run the app locally in fixture mode)

**Do not revert (owner, 2026-12-06).** This task moves styles and deletes the old look; it does not change how the new screens look or behave. The items under "Locked" in `docs/superpowers/plans/2026-12-06-spector-platform-roadmap.md` stay exactly as built in U1–U5.
- [ ] Step 0: Before any change, take "before" screenshots of `/internal/new` in fixture mode at 1440px and 390px, light and dark: the first screen, the mode menu open, a document chip with typed text, a running check, the finished answer card, the Document tab with a chip's card open, and the Sources tab on a misquote.
- After the tokens move to `:root` and the route becomes the home page, take the same shots at `/`. They must match the "before" set apart from the address. List any difference in the report with its cause.
- Tests from U1–U5 are not edited to make them pass. If one fails, the change that broke it is fixed.
- `docs/UI-PLAN.md` records the locked items as the system's rules.

**Steps:**
- [ ] Step 1: Remove dead components and variables; `pnpm lint` and `pnpm typecheck` clean; no reference to the old model names in `apps/web/src`.
- [ ] Step 2: Browser pass in fixture mode, at 1440px, 1024px and 390px, light and dark:
  - start a check by paste and by file;
  - watch it stream; refresh mid-run;
  - open a citation's source from a chip; read a misquote difference;
  - complete the whole flow with the keyboard only;
  - run with reduced motion on.
  Save screenshots under `.superpowers/sdd/<this plan's workspace>/shots/`.
- [ ] Step 3: Fix what the pass finds, with a test for each behaviour fix.
- [ ] Step 4: Full gate from the repo root: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`, then `pnpm --filter @spector/web build`.
- [ ] Step 5: Commit `chore(web): retire the old look; document the new system and the local preview`.

**Phase A is done when** the owner can open the local preview, paste or upload a brief, and watch a check in the new look, and the final whole-branch review is clean.
