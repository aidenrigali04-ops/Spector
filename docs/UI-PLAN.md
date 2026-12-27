# Spector: interface system

Status: current as of the Phase A UI pass (2026-12-06) · Companion to [PLAN.md](PLAN.md)

The look and behaviour of the chat and check screens (the `(classic)` route group). The values here are read from `apps/web/src/app/(classic)/classic.css`, and the live reference is the internal page `/internal/design-classic` (tokens, type and spacing scales, base components, the status badges). When this file and the code disagree, fix whichever is wrong in the same change.

The test for every decision: does it shorten the path from "I have a brief" to "I can trust this answer"? Trust is on screen at all times, never discovered later.

## Two systems while the shell lands (2026-12-07)

The firm screens (clients, people, matters, pipelines, board, tasks, notes, timeline, firm settings) came from the UI engineer's shell branch and use its "ink and paper" system: tokens in `apps/web/src/app/(paper)/globals.css`, components in `apps/web/src/components/ui`, reference page `/internal/design`, intent in [phases/m1-clients-and-matters.md](phases/m1-clients-and-matters.md). The chat and check screens keep the system below (`components/ui-classic`). Each group has its own root layout, so neither stylesheet reaches the other's screens; moving from one to the other is a full page load. Bringing the chat screens into the shell's frame is an open item (docs/OPEN-ITEMS.md) because the composer and the other Phase A forms are locked.

## Reference redesign (owner, 2026-12-25)

The owner asked for the look to follow the measured reference in [design/ui-reference-claude-perplexity.md](design/ui-reference-claude-perplexity.md), leaning to the white, sleek one, with nothing removed. Where this section and an older line below disagree, this section wins.

- **Light is the default theme.** A member with no stored choice gets light, whatever the device says. "System" and "Dark" stay in Settings; `html.system` follows the device, `html.dark` forces dark.
- **Surfaces:** the rail and page backdrop are `--desk` `#fbfbfb`; the work surface, fields, dialogs and cards are white. Fills are ink tints (`--surface` `#f2f3f4`, `--surface-strong` `#e9ebed`). Hairlines are 8% ink.
- **Depth:** raised things carry a layered shadow (a 0.5px ring, a 1px bottom edge, soft drops) in place of a drawn border. The composer has no idle border; its edge is the shadow, and focus adds the blue edge and halo.
- **Radius:** 10 for controls, rows, inputs and cards (`rounded-md`); 14 for menus and dialogs (`rounded-lg`); 20 for the sent-message bubble and the composer (`rounded-2xl`).
- **Type:** interface text is 14/20 sans (`text-sm`); `text-base` is 15/22; answer text is 16/26 in the serif (`prose-answer`), with the bottom line in serif 18 semibold. The serif is now for greetings, headlines, answers and quoted text.
- **Icons:** 16px in rows and buttons, drawn with a 1.6px line (the set's default is 2); icon buttons are round and bare until hovered. Status marks and check marks keep their own heavier weight.
- **The thread:** the question is a right-aligned bubble with a tint fill; follow-ups are full-width rows with a turn arrow and hairlines between them; the status line under a running answer is 14px.
- **Home (owner, 2026-12-27):** the heading is 28px; the chat box types at 16/24; under it, three pills (a sky circle with a white sign, and the name) for what the tab in front does, then at most three example sentences for that tab. The group sits a little above the middle of the page.
- **The plus (owner, 2026-12-27):** one round button in the chat box, in place of the Ask, Check, Write and Do slider. It opens a menu: what to add (a file, a photo or scan, a client or person or file, a matter, a date, an app), then what Spector does, under those four headings. Every row works; the tiles and the words typed still choose the function as before.
- **The chat box's edge:** idle, a faint shadow; with focus, a blue line drawn round it once with a shining white head; while an answer is made, the head keeps circling. Reduced motion gets the whole edge at once.
- **The rail:** product rows are grey line icons; the page you are on has its icon in white on a small sky circle.
- **Unchanged:** every control, the composer's form and behaviour, the mode menu, the greeting, and the status words, colours and icons.

## Rules for every screen

Carried over from the old interface:
- **The input bar's form:** one rounded container with a soft shadow and a focus halo, the controls inside it on a bottom row, a round send button.
- **The dropdown form:** generous rows with a check mark, a name, a short use line and, where it helps, small bars. No long explanations inside a menu.
- **The first-screen greeting:** the Spector mark (the white hexagon on a blue hexagon) beside a time-of-day greeting in the display serif. The serif is for greetings and hero headlines only.
- **Quiet chips** for suggestions and for choices that sit inside a bar.
- **Depth used sparingly:** a soft shadow on floating things only (the bar, menus, popovers, sheets); everything else is flat with hairlines; hover states are quiet tints.

From the plan, unchanged: the layout (sidebar, chat, preview panel), the composer's workflows, the status words and colours, Plus Jakarta Sans for all interface text, the palette, and "only what works is shown".

Keeping it consistent:
- One spacing scale and one set of text sizes (below). Both are tokens.
- One most-prominent element per surface. Related things sit close; separate groups get clearly more room.
- New shared styling goes into tokens or base components, never into one screen.
- Each phase's browser pass compares its screens with the design page and with these rules.

### Locked (owner, 2026-12-06)

These stay as built until the owner changes them in chat. A test or the design page pins each one; a change that breaks one of them is a regression to fix, not a test to update.

- **The composer's form:** one rounded container (26px radius) with a soft shadow and a focus halo, chips above the text, the controls inside on a bottom row, a round send button, and a solid muted send button when there is nothing to send.
- **The mode menu's form:** opens downward and flips up only when there is no room below; two rows only, Quick and Thorough; a check on the left, the name, a two-or-three-word use ("Fast checks", "Deepest review") and Speed and Depth bars. No longer explanations, no footer note, no model names.
- **The first screen:** the Spector mark beside a time-of-day greeting in the display serif.
- **Quiet chips,** a soft shadow on floating things only, flat surfaces and hairlines elsewhere.
- **One spacing scale and one set of text sizes,** as tokens.
- **The status words, colours and icons,** "Not finished" for an unfinished run, and "Verified" with "Overruled-or-questioned check not run" for a partly verified citation.
- **The composer's honest behaviour:** typed text kept beside a document with its hint, "Stop following", and attach and refusal announcements.

A cleanup or migration changes where styles live, not how a screen looks. It takes screenshots before and after, and they must match.

## Tokens

Defined once on `:root` in `globals.css` as `light-dark(light, dark)` pairs, so `color-scheme` picks the theme (the OS by default; `html.light` or `html.dark` forces one). Names follow shadcn/ui. `src/lib/contrast.test.ts` reads the block and checks every text pair at 4.5:1 and the focus ring and field edges at 3:1, in both themes. Keep values as plain hex.

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` / `foreground` | `#fbfdfe` / `#0c121a` | `#0b1017` / `#e8edf3` | page, text |
| `card`, `popover` | `#ffffff` | `#121821`, `#161d27` | surfaces |
| `primary` (hover) | `#1b63e0` (`#154fba`) | `#5b93ff` (`#7aa8ff`) | the one action, links, the mark |
| `muted` / `muted-foreground` | `#f1f4f7` / `#616a74` | `#1a212b` / `#98a2ad` | quiet fills, secondary text |
| `accent` | `#eef2f7` | `#1e2631` | hover tint |
| `border` / `input` / `ring` | `#dce0e4` / `#8c949d` / `#1b63e0` | `#252d38` / `#5d6773` / `#5b93ff` | hairlines, field edges, focus |
| `destructive`, `success`, `warning` | `#e40014`, `#00722e`, `#f2a618` | adjusted | actions and states |
| `status-*` (verified, review, problem, unchecked) | green, amber, red, grey | derived | badges, dots, bars |

- **Type:** Plus Jakarta Sans for everything (`--font-sans`). Headlines weight 500, letter-spacing -3.5% (`tracking-headline`). The display serif (Source Serif 4, `font-serif`) is the first-screen greeting only.
- **Text sizes (these five only):** display 32 (greeting), title 18 (weight 500), body 16 (also the composer's input, which stops iOS zooming), small 14 (menu rows, chips, controls, hints), caption 12 (status lines, descriptions; muted).
- **Spacing (4px base, these steps only):** 4, 8, 12, 16, 24, 32, 48, 64. 8 inside a group, 16 between groups on a surface, 24 to 32 between surfaces, 48 to 64 around a page's first block. An arbitrary value is allowed only where a component's geometry needs it, with a comment.
- **Radius:** 10 for buttons, cards and inputs (`rounded-control`); 12 for menus and their 10px rows; 26 for the composer.
- **Depth:** `shadow-float` for floating things only; `shadow-halo` for the composer's focus.
- **Touch targets:** `tap-target` grows a control's hit area to at least 44 by 44 without changing how it looks.

## Components

Base components (`src/components/ui`): Button, Badge and StatusBadge, Card, Chip, Dialog and Sheet, HoverCard, Input, Textarea, Menu, Meter, ScrollArea, Separator, Skeleton, Tabs, Tooltip. They are built on Radix primitives, share `FOCUS_RING` (a 2px `ring` outline, 2px out) and live on the design page in every state.

Shell (`components/shell`): AppFrame (sidebar, chat column, preview panel; the preview is a sheet below 1024px), Sidebar (New check and Recent only), FirstRunIntro, ResizeHandle, and the preview state that owns the open tab and the selected citation.

Composer (`components/composer`): the input bar, context chips, the Quick and Thorough menu, the slash menu.

Results (`components/results`): AnswerCard, DocumentView with inline CitationChip, SourceView, ResultBadge, SentLine, and the pure logic in `results.ts`.

## Patterns

- **Chat first.** A check starts from the composer: paste (a long paste becomes a chip), attach a file, or pick a suggestion. The run appears as what was sent, then one answer card.
- **The answer card,** in this order: the bottom line ("N of M citations verified. X need attention."), up to three problems most serious first (the rest under "More"), one primary button "Open the report", then the citator statement.
- **The preview panel** has three tabs. Document: the checked text with a chip on each citation. Sources: one citation's status, the passage compared, the word difference for a misquote, and each check with its word. Steps: the stages as they run. A person's open stays open; an automatic open never takes the tab they are reading. Escape closes it and focus returns to what opened it.
- **Modes, not model names.** The person sees Quick and Thorough. Model and provider names never reach the browser, and the browser sends `mode`, never `spectorModel`.
- **Status words and colours, the same on every surface:**

  | Core badge | Word | Colour |
  |---|---|---|
  | `verified` | Verified | green |
  | `caution` | Needs review | amber |
  | `unverified`, existence failed | Not found | red |
  | `unverified`, another check failed | Mismatch | red |
  | `out_of_coverage` | Unchecked | grey |

  A run that didn't finish says "Not finished". Status is never shown by colour alone: every badge has its word and its own icon.
- **Not a citator.** Every finished run's card and every treatment result carries: "Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them."
- **Honest states.** Nothing looks finished that isn't. A dropped connection shows "Reconnecting…" and everything that was turning holds still (badges, chips and the Steps tab). A failed run keeps its partial results marked "Not finished". A refresh keeps the run's facts but not pasted text, and says so.
- **Only what works is shown.** The sidebar and menus list nothing that isn't built: no dead links, no "coming soon".
- **Copy:** sentence case, plain words, numbers instead of adjectives, no hype.

## Accessibility

WCAG 2.2 AA contrast; visible focus on everything; full keyboard use (attach, choose a mode, send, move through results, open a source, close the preview) with focus never lost; touch targets of at least 44px; reduced motion respected (spinners stop, transitions collapse); works from 390px to 1440px and wider; light and dark both supported.

## Retired

Removed when the new look became the home page (2026-12-06): the Ink & Glass tokens (`--bg`, `--surface`, `--text`, `--accent` as brand blue, `--trust-*`, `--rail-*`), Inter, the old shell and rail, the prompt pill and its pill menus and model picker (Lyxe, Fyse, Sylis, Anton 3), the old run panel, run summary, document card, verification strip, trust badge and citation chip, the `touch-target` utility, the `.spector-ui` wrapper class and the `/internal/new` route. The old brand blue `#3366ee` is replaced by `primary`; the hexagon mark was recoloured to match.

Still to come (each needs its own plan): a Steps timeline with replay, a case name as the source spells it, and screens for the platform's later phases. Each follows the rules above.
