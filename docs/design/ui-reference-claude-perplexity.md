# UI reference: Claude and Perplexity

Measured from the live apps on 2026-12-25 with computed styles and stylesheet tokens. Reference only; nothing in Spector has changed yet.

How to read it: all sizes are CSS px. Claude was measured in dark mode and Perplexity in light; the other theme's colours were read by switching the theme attribute. Sections 2 and 3 were measured at an 868 px viewport; section 5 adds the desktop (1440 px) and mobile (390 px) measurements, the interaction states, inline code and the document pane.

Still not measured: the exact type sizes inside Claude's document pane (it renders in a cross-origin frame, so section 5.4 gives screenshot estimates), and enter/exit animations beyond the duration and easing tokens. Section 6 covers the answer itself: timing, length, structure, fenced code blocks and the controls around an answer.

Both products use proprietary typefaces, logos and brand colours. Spector should copy the structure, scale and behaviour below, with its own fonts, mark and accent.

## 1. What the two have in common

These are the rules to carry into Spector first, because both products agree on them.

| Rule | Claude | Perplexity |
|---|---|---|
| Neutral surfaces, one accent | Greys only; blue `#257de0` for selection and focus, clay `#d97757` for brand | Blue-black ink `#0b2833` on `#fbfbfb`; teal `#016a71` accent |
| Text colours are one ink at several opacities | 93% / 57% / 45% of white (dark); 90% / 60% / 54% of black (light) | 100% / 75% / 50% / 20% of `#0b2833` |
| Fills are the ink at low opacity, not separate greys | 3%, 5%, 7.5%, 10%, 15%, 20% | 3.5%, 7%, 10.5% |
| Sans for interface, serif for the answer | anthropic-sans UI, anthropic-serif answer | pplxSans UI, pplxSerif answer |
| Interface text is 14 px; answer text is 15–16 px | 14/20 UI, 15/21 answer | 14/20 UI, 16/26 answer |
| Rows and controls are 28–32 px tall | 28 control, 32 nav row | 32 control, 32 nav row |
| Borders are hairlines or absent | 1 px inset ring at 4–12% | 0.5 px ring at 5–16% |
| Shadows only on floating things | composer, popover, tooltip | composer, cards, popover |
| Composer is the largest radius on the page | 14 px | 20–24 px inside a 26–30 px halo |
| Icon buttons are bare until hovered | 28 px, 8 px radius | 32 px, round |
| Motion is short | 60–200 ms | 150–300 ms |

## 2. Claude

### 2.1 Colour

| Token | Dark | Light |
|---|---|---|
| Page background | `#191919` | `#ffffff` |
| Deepest surface (under panes) | `#0b0b0b` | `#f9f9f9` |
| Sidebar, panels | `#1f1f1f` | `#fafafa` (sidebar), `#fff` (panels) |
| Popover, composer, tooltip | `#303030` | `#ffffff` (tooltip `#0b0b0b`) |
| Text primary | `#ffffffed` (93%) | `#000000e6` (90%) |
| Text secondary / muted | `#ffffff91` (57%) | `#00000099` (60%) |
| Placeholder | `#ffffff74` (45%) | `#00000089` (54%) |
| Disabled text | white 35% | black 35% |
| Border (default) | `#ffffff0a` (4%) | `#00000014` (8%) |
| Border line / divider | white 12% (muted 10%) | black 12% (muted 10%) |
| Border strong | white 20% | black 20% |
| Composer ring | white 8% | black 12% |
| Card fill | white 3% | black 3% |
| Field fill, user message bubble | white 5% | black 5% |
| Ghost hover | white 7.5% | black 5% |
| Ghost selected (active nav row, checked menu row) | white 15% | black 10% |
| Control fill / hover | white 10% / 20% | black 10% |
| Primary button | `#efefef`, text `#191919`, hover `#d7d7d7` | `#191919`, text `#fff`, hover `#3c3c3c` |
| Accent (focus, check marks, selection) | `#257de0`, hover `#2370cd` | same |
| Accent text | `#6aabf1` | `#1757ac` |
| Brand (clay) | `#d97757`, emphasised `#ba5b3c` | same |
| Danger fill / text | `#dc3c3d` / `#f49090` | `#c83839` / `#a42528` |
| Success fill / text | `#10a122` / `#53c556` | `#10a122` / `#006c10` |
| Warning fill / text | `#fbb315` / `#e49c06` | `#fbb315` / `#895902` |
| Tinted backgrounds (accent, success, danger) | role colour at 12% (danger 20%, warning 8%) | same pattern |

Grey ramp (shared by both themes, reversed in dark): `#fff, #fcfcfc, #f9f9f9, #f6f6f6, #f3f3f3, #efefef, #ececec, #e9e9e9, #e6e6e6, #e3e3e3, #e0e0e0, #d1d1d1, #c2c2c2, #b3b3b3, #a4a4a4, #959595, #878787, #797979, #6b6b6b, #5e5e5e, #515151, #444, #383838, #2c2c2c, #202020, #1e1e1e, #1c1c1c, #1a1a1a, #181818, #151515, #131313, #111, #0f0f0f, #0d0d0d, #0b0b0b`. The greys are pure neutral, with no warm or cool tint.

### 2.2 Type

Families: `anthropic-sans` (interface), `anthropic-serif` (assistant answers and the greeting), `anthropic-mono` (code). All are variable fonts; rendering is antialiased.

| Role | Size / line height | Weight |
|---|---|---|
| Caption, section label | 12 / 17 (labels sit on a 20 line) | 400; labels 520 |
| Footnote, menu description, disclaimer | 13 / 17 | 400–435 |
| Code | 13 / 19 | 400 |
| Body, controls, nav | 14 / 20 | 400 body, 435 controls |
| Heading | 15 / 20 | 520 |
| Prose (answer, user message, composer input) | 15 / 21 | 400; bold 600 |
| Title | 22 / 28 | 520 |
| Page title | 24 / 32 | 520 |
| Display | 28 / 36 | — |
| Greeting | 27 / 32.5 serif | 360 (light) |

Weight scale: 400 regular, 435 control, 500 medium, 520 header, 580 semibold, 600 bold. The half-steps matter: controls are slightly heavier than body text without reading as bold. Letter spacing is normal everywhere.

### 2.3 Space, radius, shadow, motion

- Base unit 4 px. Gaps: 8, 12, 16, 28, 40. Padding: 8, 12, 16, 24.
- Control height 28 (small 24, large 40, nested 22). Icons 20. Avatars 20, 24, 32, 40.
- Toolbar height 44 (28 control + 8 padding each side), 45 with its 1 px line.
- Radius: 8 default (buttons, nav rows, menu rows), 6 for small action buttons, 12 for cards and the user bubble, 14 for the composer and menus, full for chips.
- Shadows, dark: small `0 1px 2px rgb(11 11 11 / 6%), 0 2px 8px #0000003d`; medium `0 2px 4px …7%, 0 6px 16px #0000003d`; large `0 4px 8px …8%, 0 12px 28px -2px #0000003d`; popover `0 8px 24px #00000052, 0 2px 6px #00000033`. Light uses the same shapes at 8% (popover `0 8px 24px #0000001f, 0 2px 6px #00000014`).
- Focus: 1 px `#257de0` ring plus a soft seven-step halo out to 7 px in `#1757ac` at 2–4%.
- Durations: 60 ms fast, 120 ms snap, 200 ms base, 300 ms sheet, 450 ms slow. Easing: out `cubic-bezier(.165,.84,.44,1)`, snap `cubic-bezier(.32,.72,0,1)`, overshoot `cubic-bezier(.34,1.3,.64,1)`. Button hovers transition in 60 ms.
- Layers: modal 40, popover and tooltip 50, toast 60.
- Transcript reading width 768 px maximum.

### 2.4 Layout and components

**Shell.** Sidebar on the left with a 1 px right border at white 10%; main area on the page background. A second pane (artifact or document) opens to the right of the chat with its own tab strip, and the chat narrows to a column beside it.

**Sidebar.** Background `#1f1f1f`. Header row 45 px: collapse icon, serif wordmark, and a two-button segmented switch (chat / code) at the right. Nav padding 4 top, 8 sides, 8 bottom.
- Nav row: 32 tall, padding 0 4 0 8, gap 8, radius 8, 14/20 weight 435, 20 px icon. Active row has the 15% fill; hover has 7.5%.
- Section label ("Pinned", "Recents"): 12/20, weight 520, secondary colour, with a small chevron; a filter icon appears at the right on hover.
- Recent chat row: 32 tall, 14/21, weight 400, single line, truncated; a trailing icon marks chats with an artifact; hover shows a "…" menu at the right.
- Footer: avatar (24) + name + plan in secondary colour + chevron, as a 28 px ghost button; one icon button at the far right.

**Empty state.** Vertically centred: brand mark + serif greeting that changes with the time of day (27 px, light weight), then the composer directly beneath, then a row under the composer with a project picker on the left and model + effort on the right. Recent items appear as small cards below.

**Composer.** Background `#303030` (white in light), radius 14, padding 8, no border. Shadow `0 4px 20px rgb(0 0 0 / 7.5%)` plus a 1 px inset ring at white 8%. Input 15/21 with placeholder at 45%. Bottom row inside the box: "+" at the left, mic and voice at the right, each a 28 px bare icon button with radius 8. The model and effort controls sit outside the box, below it, as 28 px ghost buttons (padding 0 10, gap 4): model name in primary, effort in secondary. In a conversation the composer collapses to a single 44 px row with the same radius.

**Conversation.**
- User message: right-aligned bubble, fill white 5%, radius 12, padding 12 16, sans 15/21.
- Assistant message: no bubble, no avatar, serif 15/21, full column width, 4 px left padding. Paragraph spacing about 11 px. Lists: disc markers in text colour, 30 px indent, 7.5 px gap after the marker. Bold is 600.
- Citation chip: inline pill, sans 12/17, secondary colour, fill `#0b0b0b`, padding 0 6, fully rounded, max width 180 with truncation.
- Action bar under the answer: 24 px icon buttons (copy, read aloud, thumbs up, thumbs down, retry), radius 6, secondary colour, no fill until hover.
- Disclaimer line: 13/17 secondary.
- Chat header: 45 px, title at 14/21 weight 400 with a "…" menu; no heavy bar, just the 1 px line.

**Menu (model picker).** Background `#303030`, radius 14, 6 px inner padding, inset 1 px ring at white 4% plus the popover shadow. Rows: radius 8, padding 4 10, gap 8, 14/20 weight 435. A row can carry a second line at 13/17 in secondary colour (46 px tall). The selected row has the 15% fill and a blue check at the right. Submenu rows show the current value in secondary colour and a chevron. Divider: 1 px at white 10%, margin 4 10.

## 3. Perplexity

### 3.1 Colour

| Token | Light | Dark |
|---|---|---|
| Page background | `#fbfbfb` | `#15171b` |
| Raised surface (cards, composer) | `#ffffff` | `#1b1d21` (composer: ink at 5%) |
| Underlay | `#f0f0f0` | `#101216` |
| Inverse surface (solid neutral button) | `#252525` | `#dbdee3` |
| Text primary | `#0b2833` | `#dbdee3` |
| Text secondary | ink 75% | ink 65% |
| Text tertiary | ink 50% | ink 50% |
| Text disabled | ink 20% | ink 20% |
| Border soft / base / heavy | ink 7% / 15% / 100% | ink 7% / 14% / 100% |
| Subtle fill / soft fill | `#1c1c1c` at 3.5% / 7% | `#dbdee3` at 3% / 6% |
| Accent (teal) | `#016a71`, hover `#0c4f54`, pressed `#0f3639` | `#4e99a3` |
| Accent tints | 5.5% subtle, 9% soft, 12.5% hover, 20% pressed | same pattern |
| Positive | `#016b1d` | `#539e55` |
| Negative | `#a23544` | `#dc6973` |
| Warning | `#97431a` | `#d57141` |
| Backdrop | `#d4d4d4` at 70% | — |

The ink is a blue-black, not a pure grey, and the dark background has the same cool cast. This is the main difference in feel from Claude's neutral greys. A fixed set of decoration colours (blue `#006495`, gold `#825503`, green `#016b1d`, indigo `#3053b3`, magenta `#a12c7b`, orange `#97431a`, purple `#7a3abb`, teal `#016a71`) is used at 16% for tag backgrounds with the full colour as text.

### 3.2 Type

Families: `pplxSans` (interface), `pplxSerif` (answer body and large headings), `pplxMonoCode` (code and citation pills).

| Role | Size / line height | Weight | Tracking |
|---|---|---|---|
| Caption | 12 / 16 | 400 (strong 500) | 0 |
| Body medium (UI default) | 14 / 20 | 400 (strong 500, stronger 600) | 0 |
| Body large | 16 / 24 | 400 | 0 |
| Section heading | 16 / 24 sans | 600 | 0 |
| Title | 20 / 28 serif | 600 | 0 |
| Headline | 28 / 36 serif | 400 | −0.56 |
| Display | 36 / 48 serif | 400 | −0.72 |
| Hero | 46 / 56 serif | 400 | −0.92 |
| Code medium / small | 14 / 20, 12 / 16 mono | 400 | −0.56 / −0.24 |
| Answer body | 16 / 26 serif | 400; bold 700 | 0 |
| Answer h2 | 18 / 28 serif | 600 | 0 |
| Home prompt ("What do you want to know?") | 26 / 39 sans | 400 | −0.13 |
| Citation pill | 10 / 13.75 mono | 400 | 0 |

Large headings tighten by 2% of their size. Weights are the standard 400, 500, 600, 700.

### 3.3 Space, radius, shadow, motion

- Spacing: 2, 4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 96.
- Control sizes: 14, 16, 24, 32 (default), 40. Minimum touch target 44.
- Radius: 2, 4, 6, 8, 10 (buttons, nav rows), 12 (tables), 16 (cards), 20 (composer, promo card), 24 (follow-up composer), full (chips, icon buttons).
- Header height 56. Sidebar 220 expanded (200 pinned), 56 as an icon rail. Thread width 1100, content width 720, context pane 336 with a 16 gutter.
- Shadows are five stacked layers in the ink colour: a 0.5 px hairline ring, a 1 px bottom edge, and three soft drops. They get darker on hover and focus without changing shape.
  - Small: `0 0 0 .5px 5%, 0 1px 0 0 1%, 0 1px 1px 0 5%, 0 0 2px 0 8%, 0 2px 6px -2px 8%`
  - Medium: `0 0 0 .5px 8%, 0 1px 0 0 2%, 0 1px 2px 0 1%, 0 2px 6px -2px 8%, 0 6px 20px -5px 10%`
  - Large: `0 0 0 .5px 8%, 0 1px 0 0 2%, 0 1px 4px 0 1%, 0 2px 8px -1px 16%, 0 10px 40px -6px 14%`
  - Extra large: `0 0 0 .5px 8%, 0 1px 0 0 2%, 0 1px 8px 0 1%, 0 5px 20px -4px 22%, 0 15px 48px -12px 20%`
  - Composer idle: `0 0 0 .5px 10%, 0 1px 0 0 2%, 0 1px 1px 0 1%, 0 0 2px 0 8%, 0 2px 4px -2px 16%`; focused: ring 16%, last drop `0 2px 7px -2px 13%`.
  - Inner (segmented track): `inset 0 0 0 .5px 2.85%, inset 0 0 2px 0 7%`.
- Motion: nav rows 150 ms `cubic-bezier(.4,0,.2,1)`; buttons 300 ms `cubic-bezier(0,0,.2,1)`; cards 200 ms. Named curves: out-quint `(.22,1,.36,1)`, out-soft `(.36,1.3,.64,1)`, in-out-cubic `(.65,0,.35,1)`.

### 3.4 Layout and components

**Shell.** Sidebar has no fill of its own and no visible border; it shares the page background, and a single hairline separates it from the main area. Main area has a 56 px header and a centred column.

**Sidebar.** Header: wordmark (83×17) at the left, then bell, search and collapse icons. Rows are inset 12 px from the edge.
- Nav row: 32 tall, padding 0 8, gap 10, radius 10, 14/20 weight 400, 16 px icon. Active row fill is 7%; hover 3.5%.
- Section label ("Teammates", "Projects", "Sessions"): 13 px, weight 500, secondary colour. "Sessions" has a chevron and an open-all arrow at the right.
- Empty hint ("No projects"): 14/20 tertiary.
- Promo card: white, radius 20, padding 8, shadow `0 1px 2px rgb(0 0 0 / 5%)`, small illustration in the corner, tonal button below (32 tall, radius 10, 7% fill, 14 px weight 500).
- Session row: same as a nav row, no icon, truncated with a fade; hover shows a "…" at the right.
- Footer: avatar + username as a nav row.

**Home.** Small brand mark, then the prompt at 26 px sans, then the composer; all centred in the upper third. Terms links sit at the bottom in 12 px tertiary.

**Composer.** White box, radius 20, top padding 12, inside a transparent 6 px halo wrapper with radius 26. Input 16/24. Bottom row: a round 32 px "+" at the left; next to it a segmented mode switch (track 36 tall, fully rounded, 7% fill with the inner shadow, 2 px padding; each segment 32 tall, padding 0 12 0 8, the selected one a raised white pill); at the right, model, mic and a round 32 px send button in `#252525` with a light arrow. The follow-up composer in a thread is one row, 48 tall, radius 24 inside a radius-30 halo, pinned to the bottom, with the mode picker as a small chip underneath (12/16, fully rounded).

**Thread.**
- Header: back arrow, then tabs "Answer / Links / Images", each an icon + label at 14/20 weight 500, 56 tall, gap 6; the active tab has a 2 px underline in the ink colour. Right side: "…", share, and outline icons.
- The question sits in a right-aligned bubble: fill 3.5%, radius 20, padding 12 16, max width 600, sans 16/24.
- Answer: serif 16/26. Paragraph margin 8 top and bottom. h2 18/28 weight 600, margin 16 top, 8 bottom. Lists indent 32 with 6 px after the marker. Rule: 1 px at 7%, margin 32. Section gap in the column: 32.
- Tables switch back to sans 14/20: radius 12, cell padding 8, 1 px cell borders at 7%, header cells bold on a 3.5% fill with a sticky white header row.
- Citation pill: mono 10 px, fill 7%, padding 3 4.8, radius 8, vertically centred in the line; extra sources collapse to "+2".
- Under the answer: 24 px round icon buttons with 14 px icons (copy, share, thumbs, branch), then overlapping source favicons with "30 sources", and "…" at the far right.
- Links tab: a result list. Each row has a 28 px round favicon, site name (14) over the URL (12, tertiary, truncated), then the page title in teal at 14 weight 500, then a two-line description in secondary; a 80×80 thumbnail with radius 12 sits at the right.

**Buttons.** Four styles on one shape (32 tall, radius 10, 14 px weight 500, padding 0 10–12): solid neutral (`#252525`, light text; hover 65% opacity), solid accent (teal), tonal (3.5% → 7% → 10.5%), ghost (transparent → 3.5% → 7%).

## 4. Where they differ

| | Claude | Perplexity |
|---|---|---|
| Temperature | Pure neutral grey | Cool blue-black ink |
| Density | Tighter: 15/21 prose, 28 px controls | Looser: 16/26 prose, 32 px controls |
| Corners | 8 and 14 | 10, 20 and full pills |
| Edges | 1 px inset rings | 0.5 px rings with layered drops |
| Sidebar | Own surface and border | Same surface as the page |
| User message | Bubble, right-aligned, radius 12, 5% fill | Bubble, right-aligned, radius 20, 3.5% fill |
| Composer controls | Model below the box | Mode switch and send inside the box |
| Send button | None shown until there is text | Always visible, round, dark |
| Sources | Small inline chips | Mono pills, a sources count, and a full Links tab |
| Greeting | Serif, personal, time-aware | Sans, a neutral prompt |
| Weights | Half-steps (435, 520, 580) | Standard (400, 500, 600, 700) |

## 5. Second pass: desktop, mobile, states, inline code, document pane

### 5.1 Desktop widths (1440 px viewport)

| | Claude | Perplexity |
|---|---|---|
| Sidebar | 420 (it is resizable; this is the width in this account) | 279 |
| Reading column | 768 maximum, 16 side padding | 720 maximum |
| User message bubble | 582 maximum (about 76% of the column) | 600 maximum |
| Empty-state composer | 656 wide, 103 tall | 640 wide, 120 tall |
| In-thread composer | 768 wide, 44 tall | 720 wide, 48 tall |
| Greeting / prompt | 32 / 38.4 serif | 26 / 39 sans (same at every width) |
| With a side pane open | Chat narrows to about 420; the pane takes the rest | — |

Claude's greeting scales with width: 32 px at desktop, 27 at 868, 24 at 390.

### 5.2 Interaction states

**Claude**

| Element | Hover | Pressed | Focus | Disabled |
|---|---|---|---|---|
| Ghost and icon buttons | fill 7.5% of ink | same fill with a second 7.5% layer on top (about 15%) | 1 px accent ring + soft halo, 1 px page-colour inset | text at 40% white, no pointer events |
| Message action buttons | as ghost, and the icon goes from secondary to primary colour | as ghost | as ghost | icon at 40% |
| Sidebar row | fill 7.5% (5% in light); the trailing "…" button appears | — | 1 px inset accent ring + 6 px glow | — |
| Recent chat row | the hover fill is on the row wrapper, not the link; the trailing icon swaps for the "…" menu | — | as sidebar row | — |
| Composer | no change | — | no visible ring on the box itself | — |

Buttons change in 60 ms; nothing moves or scales on hover.

**Perplexity**

| Element | Hover | Disabled |
|---|---|---|
| Nav and session rows | fill 7% | — |
| Ghost icon buttons, answer action buttons | fill 7% and icon to full ink | 50% opacity |
| Tonal button (sidebar card) | fill lightens from 7% to 3.5% | 50% opacity |
| Solid round buttons (send, voice) | 80% opacity | 50% opacity |
| Tabs | no hover rule; the active tab is marked only by a 2 px `#252525` bar under it (75 wide, the width of the tab) | — |
| Composer | shadow darkens from the idle to the focus stack (ring 10% → 16%) on focus | — |

Perplexity does not define separate pressed styles for most controls beyond its tonal and ghost tokens (hover 3.5% → pressed 7%).

### 5.3 Inline code and ordered lists

| | Claude | Perplexity |
|---|---|---|
| Inline code font | anthropic-mono 13.5 px (0.9 em) | pplxMonoCode 12.25 px, weight 500 |
| Inline code box | fill white 7.5%, padding 1 4, radius 4, no border | fill 7%, padding 2 4, radius 5, no border |
| Ordered list | decimal, 30 indent, 7.5 after the marker, about 4 px between items | decimal, 32 indent, 8 px between items |
| List marker | text colour, regular weight | ink at 75% |

Claude's prose spacing rules, in em of the 15 px body: paragraph and list top margin 0.75, after a heading 0.5, before a heading or rule 1.5, between list items 0.25. Block quotes are in secondary colour with a left border, 0.5 em margin and 1 em padding.

### 5.4 Claude's document pane

The pane opens to the right of the chat with its own tab strip (32 px tabs with a file icon, title, "…" and close, plus a "+" for a new tab, and expand and collapse buttons at the far right).

- Toolbar under the tabs: copy menu at the left; "Editing" mode menu, comments and "Share" at the right, all 28 px ghost buttons.
- The document sits on the page background in a centred column of roughly 600–650 px.
- Type, estimated from a screenshot: serif title about 30 / 36, serif section heading about 20, sans body about 15 / 22 with bold lead-ins, links in accent blue with an underline. A date chip and an author chip sit under the title, joined by a dot.
- A small outline rail of tick marks sits in the left margin.
- A floating toolbar is pinned bottom-centre: table, embed, list and insert menus, "…", and an "Ask Claude" button. It uses the popover surface `#303030`, radius 14, a 0.5 px ring at white 20% and the small shadow.

### 5.5 Mobile (390 px viewport)

**Claude**
- The sidebar becomes a full-width drawer (390 wide, fixed, layer 20) that slides in over 300 ms with the "out" easing. There is no scrim, because it covers the whole screen. Its rows grow to 44 px tall, search becomes a filled field at the top, and the close button replaces the collapse icon.
- Header stays 45 px with 28 px buttons; the title truncates.
- Reading column is full width with 16 px side padding. Type sizes do not change (15 / 21).
- User bubble maximum width is 85%.
- Composer is 16 px from each edge, 358 wide and two rows tall (80), with the same radius 14 and padding 8. Model and effort stay on a row beneath it.
- Empty state: greeting 24 / 28.8 near the top third, recent artifacts as a two-up row, and the composer pinned to the bottom.

**Perplexity**
- The sidebar is removed from the layout and replaced by a menu button in the header; the header keeps the wordmark.
- Header stays 56 px. In a thread the tabs lose their labels and show icons only (42 wide each); back, "…", share and outline remain as 32 px buttons.
- Reading column is full width with 16 px side padding. Type sizes do not change (16 / 26).
- Tables keep their radius 12 and scroll sideways inside their own wrapper.
- Follow-up suggestions appear under the answer as a list: each row 48 tall, padding 12, a "↳" arrow, 16 / 24 sans, with a hairline between rows.
- Composer is 16 px from each edge, 358 wide and pinned to the bottom: 120 tall on the home screen, 48 in a thread. The mode switch collapses to icons only. The hero prompt moves to the vertical centre.

## 6. The answer: timing, length, structure and next steps

Method: the same prompt was sent once to each app on 2026-12-25 at a 1440 px viewport ("What is the best way to debounce a search input in React? Show a short code example."), with a 100 ms timer on the page. Claude ran Opus 5.6 at medium effort; Perplexity ran its default Search mode. Each timing is a single run, so treat it as an indication, not a benchmark. Structure figures also draw on four earlier answers already in the two accounts (three research answers in Claude, one in Perplexity).

### 6.1 Timing

| | Claude | Perplexity |
|---|---|---|
| First feedback after send | under 1 s: the user bubble appears and a small pulsing brand mark sits where the answer will start | 0.5 s: a "Working" status line appears under the question |
| First answer text | about 3.5 s | 1.7 s |
| Answer complete | 8.5 s | 6.5 s |
| Streaming rate | about 400 characters a second | about 480 characters a second |
| Time shown to the user | none during or after; a relative timestamp ("just now") sits beside the action bar | the status line becomes "Finished 1s" with a chevron that opens the steps |
| Sources shown | none for this prompt | a "Sources 10" card appeared top-right within the first second, before the text |

Both swap the send button for a square stop button while streaming. Neither auto-scrolls past the top of a long answer: the view stays where the answer began and a round scroll-to-bottom button appears above the composer (36 px in Claude, 32 px in Perplexity). Both name the conversation in the sidebar while the answer is still streaming: Claude writes a short title ("React search input debounce"), Perplexity uses the question itself.

### 6.2 Length and structure

| | Claude (test prompt) | Perplexity (test prompt) |
|---|---|---|
| Total words | 233 | 296 (125 of them code) |
| Rendered height | about 1,530 px | about 1,620 px |
| Opening | one 22-word paragraph that gives the verdict | one 44-word paragraph that gives the verdict, with a citation |
| Body | one code block, then four bullets | one code block, then two short headed sections with six bullets |
| Headings | none visible | two |
| Emphasis | each bullet starts with a bold label ("Why this works:", "Common bug:") | no bold; inline code carries the emphasis |
| Inline code | 8 | 7 |
| Citations | 0 | 10 pills, one or two per paragraph or bullet |
| Closing | ends on the last bullet; no question, no offer | ends on the last bullet; the follow-ups do the offering |

Longer research answers follow the same shape in both apps:

- Claude: 400 to 510 words for a 30 to 56 word question; 9 to 13 short paragraphs, one to five headings, two or three bullet lists with bold lead-ins, and 4 to 12 inline source chips. One ended with a question to the user; another ended with a bold "Next step:" paragraph. When it produced a document, the answer carried a card for it with View, Share and Screenshot controls.
- Perplexity: tables for comparisons, a bolded key insight in the closing paragraph, and a source pill on nearly every claim (30 sources on the answer sampled).

Shared pattern: answer first in one or two sentences, then evidence, then caveats as bullets. Neither opens with a greeting or restates the question.

### 6.3 Fenced code blocks

| | Claude | Perplexity |
|---|---|---|
| Container | radius 12, fill about `#212121` at 50%, 0.5 px border at white 4% | `figure`, radius 12, fill 3.5%, 1 px border |
| Top margin | 11.25 px | 12 px top and bottom |
| Header | language label top-left: sans 12/17, secondary colour, padding 14 14 0 | `figcaption`, 28 px tall: language label in mono 12/16 at 75%, padding 4 4 0 8 |
| Header buttons | Copy only, 28 px, radius 8, 9 px from the right edge; hidden until the block is hovered | Wrap lines and Copy code, 24 px each; always visible |
| Code text | mono 14 / 22.75, padding 14 | mono 12 / 20 weight 500, padding 4 8 8 |
| Overflow | scrolls sideways | scrolls sideways unless Wrap lines is on |
| Height | full height, no collapse | full height, no collapse |
| Syntax colours (approximate, read from screenshots) | base `#eaecf0`; keywords purple; function names blue; strings green; numbers and parameters orange; tags red | base `#3f3b35`; keywords bold dark red; function names brown-orange; strings navy; numbers blue; comments italic grey |

### 6.4 Controls on and around an answer

| Where | Claude | Perplexity |
|---|---|---|
| On the question | bubble only (edit and copy appear on hover) | Edit query, Copy query |
| Above the answer | nothing | status row "Finished 1s" that expands into the steps taken |
| Beside the answer | nothing; a pane opens only when there is a document or artifact | "Sources" card top-right with overlapping favicons, the count and a chevron |
| Tabs | none | Answer, Links, Images |
| Action bar under the answer | Copy, Read aloud, Good response, Bad response, Retry, then a relative timestamp | Copy, Share, Helpful, Not helpful, Fork, "10 sources" with favicons, and "…" at the far right |
| Suggested next steps | none | five follow-up questions under a hairline, each a full-width row with a "↳" arrow; a click sends it |
| Header | title, "…", Share, outline, pane toggle | back, "…", Share, outline |
| Composer after the answer | "Reply", with model and effort beneath | "Ask a follow-up", with the mode switch and model beneath |
| Disclaimer | "Claude is AI and can make mistakes." under the composer | none |

### 6.5 What this means for the two products

- Perplexity feels faster because it shows a status line at 0.5 s and sources before the text, and it starts writing about two seconds sooner. Claude shows only a pulsing mark until the text arrives.
- Perplexity puts the next action on the page (five follow-ups, a sources count, a fork button). Claude leaves the next step to the user, or writes it into the answer as a closing question or a "Next step:" line.
- Claude's answer is shorter and leans on bold lead-ins; Perplexity's is longer, headed, and cited on almost every claim.
- Both keep the action bar to icon-only buttons in the secondary colour, directly under the last line, and both keep the reader at the top of a long answer instead of chasing the stream.
