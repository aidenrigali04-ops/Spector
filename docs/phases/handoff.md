# Hand-off: module owners

Dec 21, 2026. Replaces the Dec 15 hand-off.

This is for the engineers building Spector on their own computers. Each engineer owns one or more **modules** (M0 to M8). An owner finishes every slice on the module's list, one pull request per slice, and coordinates with the other owners through GitHub. This file covers:

- who owns what, and where each module stopped
- every branch with work on it
- how to set up a computer
- how to ship a slice while GitHub's checks are off
- the rules that hold

Read [CLAUDE.md](../../CLAUDE.md) and [docs/PLAN.md](../PLAN.md) first. "The owner" is the person who gave you this link. Ask them which modules are yours, and for any access or decision this file mentions. Names don't go in this repo because it's public, so the owner keeps the list of who holds each module.

## How the work is organized

The product is built as modules, each modeled on a product people already know. Each module has a plan in this folder, split into **slices**. A slice is one pull request that a person can try on its own. Older plans written from the master reference (track D, track F, track O and Phases 3 to 5) still have their own files. Their slices now belong to the modules below; the file names haven't changed.

| Module | Modeled on | Its plans |
| --- | --- | --- |
| **M0. Chat and Verify** (the core under every module) | ChatGPT, Harvey | [d-defensible-core.md](d-defensible-core.md), [f-workflow-foundations.md](f-workflow-foundations.md) |
| **M1. Clients and matters**, with firm operations, intake and firm setup | HubSpot | [m1-clients-and-matters.md](m1-clients-and-matters.md), [o-firm-operations.md](o-firm-operations.md), [phase-1-firm-setup.md](phase-1-firm-setup.md) |
| **M2. Calendar**, with booking from the website | Google Calendar | [m2-calendar.md](m2-calendar.md), [phase-3-client-portal.md](phase-3-client-portal.md) Slice 2 |
| **M3. Messages** | Slack | [m3-messages.md](m3-messages.md), [m3-m5-start-here.md](m3-m5-start-here.md) (its product rules; its setup steps are out of date) |
| **M4. Docs**, with the template library | Google Docs | [m4-docs.md](m4-docs.md), [m4-docs-footnotes.md](m4-docs-footnotes.md), [phase-4-templates.md](phase-4-templates.md) |
| **M5. Invoicing** | Stripe | [m5-invoicing.md](m5-invoicing.md), [m3-m5-start-here.md](m3-m5-start-here.md) |
| **M6. Agreements**, with the client portal's accounts | PandaDoc | [m6-agreements.md](m6-agreements.md), [m6-agreements-next.md](m6-agreements-next.md), [phase-3-client-portal.md](phase-3-client-portal.md) Slices 3 to 5 |
| **M7. Meetings** | Granola | [m7-meetings.md](m7-meetings.md) |
| **M8. Review Tables** | Harvey's review tables | [phase-5-review-tables.md](phase-5-review-tables.md) |
| **S. Site, lawyer directory and claim onboarding** (takes over track S) | Avvo and LinkedIn profiles, with Rankbox's landing page as the bar | [s-site-and-directory.md](s-site-and-directory.md) |

**Not now:**
- **AI slices.** Every module's AI slice, and anything that calls a paid model, waits for the owner's yes.
- **Integrations.** Gmail, Zoom, Word and Outlook wait too.
- **Case Review** ([cr-case-review.md](cr-case-review.md)). The owner approved Slices 1 and 2 on Dec 20; they overlap M0's D4 to D6, so ask the owner before starting. Slices 3 to 5 wait for the owner. They hold the parts that only suit personal injury (chronology, providers, records tracker and bill lines), and other practice areas come later.

[OPEN-ITEMS.md](../OPEN-ITEMS.md) has the smaller things parked along the way. Each slice adds its own section.

## Where each module stands

Last brought up to date on the night of Dec 21, when the newest migration on `main` was `20261224004800_evidence_spans.sql` (D6, #155). Nothing is waiting in an open pull request. The table of [PLAN.md §6](../PLAN.md) has the module-level done-when for each one.

**Key:** ✅ merged · 🔄 open pull request · 🌿 branch with work, no pull request yet (a few are still only on the owner's computer; those say so) · ⬜ not started · 🔒 waits on something

### M0. Chat and Verify

- ✅ Chat, cite-check, recall, client context, records and evidence spans, and the composer's tabs (PRs #1 to #111)
- ✅ D1: a chat keeps the client or matter it was started from (#117). Its gaps are in OPEN-ITEMS under "Client chats (D1)": a client chat isn't shared, filed, recalled or offered in the @ picker yet, and reads no client context yet.
- ✅ D2: an approval goes stale when its fact changes (#116)
- ✅ D3: low-confidence scans can't reach Verified (#149). Its open items are in OPEN-ITEMS under "From D, Slice 3".
- ✅ D4: fact history (#153). Its open items are in OPEN-ITEMS under "From D, Slice 4".
- ✅ D5: every page accounted for (#154, migration `20261224004700_record_reviews.sql`; the older `review/d5-every-page` was carried into it). Its open items are in OPEN-ITEMS under "From D, Slice 5".
- ✅ D6: open the exact passage (#155, migration `20261224004800_evidence_spans.sql`). Its open items are in OPEN-ITEMS under "From D, Slice 6".
- ✅ D7: portable citations (#156, no migration). Its open items are in OPEN-ITEMS under "From D, Slice 7".
- 🌿 D8: acceptance (`chat/d8-acceptance`, no migration): the five review-focus cases as release tests, and the walk as Dana, Sam and Priya in [d-defensible-core.md](d-defensible-core.md). Its open items are in OPEN-ITEMS under "From D, Slice 8".
- 🔒 F1: scoped readers. Waits on M1 Slice 8.
- ⬜ F2: review once, commit once
- ⬜ F3: durable events and resume

### M1. Clients and matters, firm operations, intake and firm setup

- ✅ Slices 1 to 5: index, record, matters and pipelines, views and bulk work, import
- ✅ Slice 7: notifications, shortcuts, phone layout, merge and data quality, and its last checks: by hand, every acceptance flow by keyboard, and the wall (#127)
- 🌿 Slice 8: follow-through (`clients/slice8-follow-through`, 3 commits)
- ✅ O1: approval before anything leaves the firm (#123)
- ✅ O2: temporary coverage (#119)
- 🌿 O3: offers and client instructions (`o/slice3-offers`, work in progress)
- ✅ O4: discovery register (#118, migration renamed `20261224004410` when it merged). Two small accessibility follow-ups are in OPEN-ITEMS under "From O slice 4".
- ✅ O6: a cleared matter goes back for review when its parties change (#125)
- 🌿 O7: case theory and intake assumptions (`ops/o7-case-theory`, work in progress). `firm-ops/o7-case-theory-early-start` is an earlier, separate start that was superseded; ignore it unless something is missing.
- 🔒 O5: closing a matter. Waits on O3 (O4 has merged).
- ✅ Intake form: a web inquiry becomes a lead (#122)
- ✅ Firm setup Slices 1 to 3: the firm profile, the brand kit (#64) and guided setup (#68). Their small deferred items are at the end of [phase-1-brand-kit.md](phase-1-brand-kit.md) and [phase-1-guided-setup.md](phase-1-guided-setup.md).
- ⬜ Firm setup Slice 4: shares and access requests
- ⬜ Firm setup Slice 5: documents and search
- Waiting on M1: issue #131 asks how Calendar's events show on client and matter records.

### M2. Calendar

- ✅ Slices 1 to 5b: week grid, editing, deadlines, people, recurrence, views and phone, search and print, with 5b's small fixes (#114)
- ✅ 5c: preferences: week start, the 24 hour clock, your own zone and a second one (#132)
- ✅ 5d: import a calendar file, export any of yours, and 4b's last two (#134)
- ✅ Slice 6: acceptance: live updates, Duplicate, the shortcut sheet, the review against Google Calendar, and the done-when list as tests (#137)
- ✅ Slice 7a: a critical deadline waits for a second attorney's confirmation (#140)
- ✅ Slice 7b: an amended scheduling order moves many dates as one approved group (#141)
- ✅ Booking from the website: an inquirer books a consultation in the attorney's open time (#142). It finished `intake/slice2-booking`, which is now superseded.
- 🔒 5d's records part: events on client and matter records. It changes M1's record pages, so it waits on M1's answer in issue #131. This is the only M2 work left.

### M3. Messages

- 🌿 Slice 1: the frame and live channels (`messages/slice1-frame-live`, 11 commits). Built, but its browser test wasn't green yet.
- 🌿 Slice 2: the composer (`messages/slice2-composer`: core markup, emoji, migration and db test). It started from an earlier copy of Slice 1 and lacks Slice 1's last fix, so rebase it on Slice 1.
- ⬜ Slice 3: threads, direct messages and Activity
- ⬜ Slice 4: channels and the sidebar
- ⬜ Slice 5: search, history and holds
- ⬜ Slice 7: acceptance

### M4. Docs

- ✅ Slices 1 and 2: home and the editor
- ✅ Slice 3: legal numbering, styles, tables, pages, headers and footers, footnotes (#110, #135), the table of contents (#139), spelling with a legal dictionary and the firm's words (#144), and images (#146)
- ✅ The old-tab guard (#109) and kept text that's never deleted when someone else saves first (#126)
- ⬜ The small issues put off during Slice 3 ([m4-docs-footnotes.md](m4-docs-footnotes.md), "Small issues put off")
- ✅ Slice 4, comments (Task 20): comments on documents, with their history (#148)
- ⬜ Slice 4, Suggesting
- ⬜ Slice 5: versions and sharing
- ⬜ Slice 6: templates and clauses, built as the one template library M6 uses too ([phase-4-templates.md](phase-4-templates.md)). Agree the shape with the M6 owner first.
- ⬜ Slice 7: Word, PDF and print
- ⬜ Slice 9: acceptance
- The owner has a short private list of other Docs follow-ups. Ask for it.

### M5. Invoicing

- ⬜ Slices 1 to 5 and 7: list and editor; time, expenses and rates; sending and getting paid; corrections; billing runs; acceptance. Nothing is built yet.
- Money held for a client goes to the trust account and never pays card fees. The plan has the rules.

### M6. Agreements, and the client portal's accounts

- ✅ Slices 1 to 23 and 26 (the send-and-sign browser test, #121)
- ✅ Slice 24: everyone copied in gets their own link to the signed copy (#115, migration renamed `20261224004460` when it merged, which closed issue #143). Ignore `agreements/s24-copied-signed-copy`: it was a second attempt at the same slice.
- ⬜ Slice 25: a chat that stays with its agreement. D1 has merged, so it can start.
- 🌿 Slice 27: an onboarding checklist when an engagement is signed (`agreements/slice27-engagement-onboarding`: database and server side). Slice 24 has merged, so it can go on: rebase it on `origin/main` first.
- ⬜ Client accounts, one missing item, portal acceptance ([phase-3-client-portal.md](phase-3-client-portal.md) Slices 3 to 5)
- 🔒 Fee tables and payments. Wait on M5.
- 🔒 AI edits you keep or undo. Needs AI tool use, and the owner's yes to paid test runs.

### M7. Meetings

- ✅ Slice 1: meetings and notes (#124)
- 🌿 Slice 2: people and consent (`meetings/slice2-people-consent`, 1 commit, no pull request yet)
- ⬜ Slice 3: the Calendar link. It can start: Calendar is stable on `main` (issue #145 names the files it will use).
- ⬜ Slice 4: action items to tasks
- ⬜ Slice 5: acceptance

### M8. Review Tables

- ✅ Slice 1: tables and cells filled in by hand (#120)
- 🌿 Slice 2: sources and review (`review-tables/slice2-sources-review`; its browser test is unverified)
- ⬜ Slice 3: versions and export
- ⬜ Slice 4: acceptance

### S. Site, lawyer directory and claim onboarding

New on Dec 21, by the owner. It's being built locally first. **Nothing is pushed until the owner says "Go live"**; then each slice goes to the Merge desk as its own pull request. The plan, decisions and slices are in [s-site-and-directory.md](s-site-and-directory.md).

- **What's coming:**
  - a landing page at `/`; the workspace's home moves to `/dashboard`, where a signed-in person opening `/` is sent (link to it with `HOME_PATH`, never `/`)
  - a public directory of lawyers, with profiles and firm pages
  - self-serve sign-up and an onboarding that sets up Spector for each person
- **The ways in (owner, Dec 23):**
  - Start free trial → sign up → 3 questions → the workspace, with 7 days free
  - Create free profile → sign up → 5 questions → a public page and its link → the trial
  - Create intern profile → sign up → 3 questions → a public page and its link
- **The price is $195 a month after the trial.** Only the start of a trial is recorded so far (`workspaces.trial_started_at`). Nothing charges or closes a workspace. **Whoever builds billing (M5):** start from that column and from `PRICE` and `TRIAL_DAYS` in `components/site/links.ts`, and tell the S owner, because the site waits for it before it goes live.
- **Status:**
  - ⬜ S1: landing page
  - ⬜ S2: sign-up and onboarding
  - ⬜ S3: profiles inside the firm
  - ⬜ S4: public directory
  - ⬜ S5: claim your profile
  - ⬜ S6: consults and stats
  - ⬜ S7: ad-rule checks and sharing
  - ⬜ S8: `/try`, a full sample firm open to anyone, in the visitor's own tab. It copies the look of each product, so when you change how yours looks, tell the S owner
  - 🌿 S9: public product pages, twelve of them, on the owner's computer (`site/product-pages`): one for each product, Security, and solo, small and larger firms. They state what each product does and what it doesn't do yet, so when you ship something they list as missing, tell the S owner
  - 🌿 S10: Terms and Privacy, as drafts (`site/legal-pages`). The Privacy policy states what the code does, so if your slice collects, keeps, sends out or stores something new, change `components/site/legal/documents.ts` in the same PR
  - 🌿 S11: firm pages at `/firms/[slug]`, edited at `/settings/firm/page` (`site/firm-pages`). Adds the `firm_pages` table; which lawyers show comes from the directory's own `LISTED` rule in `repo/directory.ts`, so change it there and both follow
  - 🌿 S12: the blog at `/blog`, with one post to set the design (`site/blog`). Posts are data plus a component in `components/site/blog/`; no database or CMS
  - 🌿 S13: the site's menu, sign-up steps, "your page is live" screen and trial record (`site/flows`). What the menus hold is in `components/site/site-nav-menus.tsx`. An account made only for a public page has `workspaces.profile_only` set until its owner starts the trial, so don't assume every workspace has one running
  - 🌿 S14: `/pricing` (`site/pricing`). The price, trial length and offer are constants in `components/site/links.ts`; the page and the landing page's plans both read them
  - 🌿 S15: `/contact` (`site/contact`), with `submit_site_letter`. **For any form with `useActionState`:** send it from `onSubmit` with `startTransition` (or use `components/firm/guarded-form.ts`). Passed as the form's `action` alone, React clears what was typed, dropdowns included, even when the answer is an error
  - 🌿 S16: `/check-a-lawyer` (`site/check-a-lawyer`): every state's own record of who may practice law, and how Spector checks. For any link to a state's lawyer record use `barLookup(state)` from `lib/bar-lookup.ts`, and read its `as`: two states can only be asked. **For anything laid out with `preserve-3d`:** give the container `pointer-events: none` and its parts `auto`, or the browser hands some of their clicks to the container
  - 🌿 S17: `/find-a-lawyer/<area>` and `/find-a-lawyer/<area>/<state>` (`site/find-pages`). To link to a practice area's public page use `findPath(area, state?)` from `components/site/find/areas.ts`. **A practice area added to `PRACTICE_AREAS` needs an entry there** (`find.test.ts` fails without one) and a share picture (`scripts/build-site-og.mjs`). `listedPlaces` in `packages/db` says which areas have a listed lawyer in which states
  - 🌿 S18: `/legal-templates`, 425 legal templates to fill in, download, print or carry into Spector (`site/templates`). They live in `components/site/templates/library/`, outside the database, and a firm's own templates in Agreements are separate. A filled-in one becomes a firm template through `firmTemplate()` and the ordinary `create_agreement_template` action, so **if you change what that action accepts, or the markup in `@spector/core/agreements`, run `firm-template.test.ts`** (it carries all of them across). The dashboard sends someone who signed up from a template to `/agreements/templates/from-library` first (`FIRST_TEMPLATE_KEY`, read in `components/site/first-question.tsx`)
  - 🌿 S19: a page for each of five kinds of practice, under `/for/` (`site/practice-pages`). Their tools (court dates from the day of service, nights per parent, a deed checker, a version compare, an ownership table) run in the visitor's browser and are **not in the product**. If your slice builds one for real, start from the tested file in `components/site/practice/` and tell the S owner, because the page's questions say Spector doesn't do it yet
  - 🌿 S20: `/product/meetings` and `/product/messages` (`site/meetings-messages`). **M7:** the page says Spector doesn't record or transcribe yet, and shows the five templates' headings word for word (`meeting-kinds.ts`). If you ship recording, transcripts or AI notes, or change a heading in `packages/core/src/meetings`, tell the S owner. **M3:** the page promises what your plan says: a channel opens with every client and matter, takes its name, and is read-only while the matter is closed; someone who can't open a matter can't tell its channel exists; edits and deletions stay on record. If a slice of yours does one of these differently, tell the S owner before Go live
  - 🌿 S21: `/citation-checker` (`site/citation-checker`), free and without an account. **Three things moved, and the old imports still work.** The cite check's name rule (`names.ts`, `name-anchor.ts`) is now in `packages/core/src/case-names/`, because the free checker runs it in the browser: import it from `@spector/core/case-names`, and if you change it, run the tests in `packages/brain` and in `apps/web/src/components/site/cites`. `openZip` left the Excel import for `@spector/core/zip`. `@spector/sources` has a second reader of Harvard's volumes, `getVolumeIndex`, for the public page only: it answers "whose case is on this page?", and the product's cite check keeps `getCapVolume`
- **Don't start your own version of:** a landing or marketing page, public profiles, self-serve sign-up, or new-account onboarding.
- **Tell the S owner first** if you change any of these: `proxy.ts`, the sign-up and sign-in screens, guided setup's first-visit redirect or the firm profile (M1), Settings → Team (M1), the intake form (M1), or the home page and composer (M0). The full list is in its plan.
- **Sign-up is now open (owner, Dec 21).** Until now only a firm's owner or an admin could create accounts. S2 adds self-serve sign-up for new firms. Invites still work the same way.

**Picking up a 🌿 branch or a 🔄 draft.** Read its commits and its plan's slice first, and finish it rather than starting over. `wip` in a commit's title means the slice is unfinished. A branch that was cut before newer work merged needs `git rebase origin/main` (and the migration rename below) before you continue.

## Working together across computers

Each owner runs their own computer and their own Claude Code session, so you coordinate through GitHub:

- **Before each slice,** run `gh issue list` and `gh pr list`. They show what other owners are asking and doing.
- **When you need something from another module** (a change in its files, its tables or its core folder), open an issue titled `[M1 → M2] what you need`. Don't change another module's files until its owner agrees there. Close the issue when it's settled.
- **When your pull request merges and another module was waiting on it,** comment on that module's issue or its open pull request.
- **Keep them short:** what, which pull request, what you need. The repo is public: no names, client details or private links.
- **Shared places** belong to M0: the app shell, `packages/core/src/index.ts`, `packages/db/src/index.ts` and the seed. Change them in small, separate commits so other owners' rebases stay easy.

## Shipping a slice while GitHub's checks are off

**GitHub Actions is off** for billing reasons, so the CI checks don't run on pull requests. The Vercel check still runs: it builds the app for your branch and must pass. Until Actions is back, the owner runs a Claude Code session called **Merge desk**. Merge desk brings each ready pull request up to date with `main`, runs the full gates again, renumbers any migration that clashes, merges it, and comments the results on the pull request.

1. **Branch from the newest `main`:** `git fetch origin && git switch -c <module>/<slice-name> origin/main`. Don't branch from another branch.
2. **Write the slice's tasks** in its plan file first: the files, the tests, and what's done when.
3. **Build test first,** one commit per task. For each task, run only its own tests, `pnpm lint` and `pnpm typecheck`.
4. **Look at it** in the browser: wide, tablet and phone, light mode, keyboard alone, and signed in as Priya, who is walled off from one matter.
5. **Run everything once:**

   ```bash
   pnpm lint && pnpm typecheck && pnpm exec turbo run test --continue && pnpm evals && pnpm verify:test
   ```

   Run your module's browser tests too (see "Browser tests" below).
6. **Get one review** of the whole slice (`/code-review` in Claude Code), and fix what it finds.
7. **Open the pull request to `main` as a draft** while you work. Say what's new, what you checked, and whether it has a migration. Update the plan's row in the same pull request.
8. **When it's done,** paste your gate results into the pull request and mark it **Ready for review**. Ready is the signal Merge desk acts on; it never merges a draft.
9. **Merge desk merges it,** or comments what failed. Fix it on your branch and mark it ready again. Nobody pushes to `main`: every push to `main` goes live, and GitHub won't stop you.

Then start the next slice from the newest `main`. Work on one slice at a time.

**Browser tests.**
- `pnpm e2e` is out of date: its sign-in helper no longer matches the page. CI never ran it.
- Use the local-mode tests, which run on the app's own small database:

  ```bash
  pnpm --filter @spector/web exec playwright install --only-shell chromium   # once
  SPECTOR_E2E_PORT=3200 pnpm --filter @spector/web exec playwright test --project=docs-setup --project=docs e2e/local-<your-module>.spec.ts
  ```

- Add your module's specs as `e2e/local-*.spec.ts` (Agreements' `local-agreements-sign.spec.ts` is the example).
- The Docs owner runs all of `pnpm --filter @spector/web e2e:docs`, which takes about 15 minutes.

## Migrations

**Numbering.**
- A new file in `supabase/migrations/` must sort after the newest one on `origin/main`:

  ```bash
  git fetch origin && git ls-tree --name-only origin/main supabase/migrations/ | tail -1
  ```

- Several owners add migrations at once, so the last two digits of a version are your module's code: M0 `00`, M1 `10`, M2 `20`, M3 `30`, M4 `40`, M5 `50`, M6 `60`, M7 `70`, M8 `80`, and work outside M0–M8 (such as S) `90`. For a second file in the same slice, use the next number (`11`, `12`).
- Take the newest version on `main`, add at least one to the minutes, and end it with your code. If the newest is `20261224003910`, the M2 owner writes `20261224004020_<name>.sql`.
- If `main` gains a newer file before yours merges, rename yours after it and leave its contents alone. Merge desk does this when it merges, but check before you mark the pull request ready.
- Never edit a file that has been merged. Every new table needs row-level security and a test in `packages/db/test/`.

**Going live.** Merging puts the code live but not the migration. Merge desk pushes a PR's migrations straight after merging it, before merging anything else (2026-12-21: two merged migrations were never pushed, and chat and firm settings broke on the live site). Until then, the new code runs on the old database, so write it to cope with that for a few minutes.

1. Export exactly what's on `main`, so nothing from a branch can slip in:

   ```bash
   git fetch origin && mkdir ../spector-live && git archive origin/main supabase | tar -x -C ../spector-live
   ```

2. Connect: `supabase login`, then `supabase link --project-ref <ref> --workdir ../spector-live`.
3. Preview: `supabase db push --dry-run --linked --workdir ../spector-live`. It must list the new files and nothing else. If it doesn't, stop and ask.
4. Push: the same command without `--dry-run`. Preview again; it should say the database is up to date. Then delete the folder.
5. Check: once the merge's deploy has finished, `curl -s https://spector-zeta.vercel.app/api/health` must show `"schema":"current"`. `"behind"` means the live database lacks a migration the live code was built with (the check answers 503 until it's pushed); `"unknown"` means it couldn't read the database's record of migrations.

Never use `--include-all`, and never apply a change through Supabase's website or Claude's Supabase connection. Either one leaves the live database's record of migrations out of step with the repo. Only the owner, or someone they give access to, does this.

## Set up your computer

You don't need Docker, API keys or a settings file. With no database configured, the app makes a small one of its own and fills it with a fictional firm, Marrow & Lisle LLP. On Windows, work inside WSL.

1. Install [Git](https://git-scm.com), the [GitHub CLI](https://cli.github.com), [Node 24](https://nodejs.org) and [uv](https://docs.astral.sh/uv/). `uv` runs the Python checks; the app itself starts without it.
2. Sign in to GitHub with the shared account and get the code. A repo name on its own means the signed-in account's repo.

   ```bash
   gh auth login
   gh repo clone Spector
   cd Spector
   ```

3. Install and start:

   ```bash
   corepack enable     # sets up the pnpm version the repo pins; add sudo if it says permission denied
   pnpm install
   pnpm dev
   ```

   Answer yes if Corepack asks to download pnpm. Node 25 and later don't include Corepack: use Node 24, or run `npm install -g pnpm@10.33.4`.

4. Open <http://127.0.0.1:3000/sign-in> and press **Sign in as Dana**. The first time takes up to half a minute while the database is made.

**The people.**
- **Dana** owns the firm.
- **Sam** is an attorney.
- **Priya** is a paralegal who is walled off from one matter, Ridgeway. Sign in as Priya to check that something private stays private.

**Before your first commit,** set your Git email to the account's private GitHub address, because commits here are public. GitHub → Settings → Emails shows it, ending in `@users.noreply.github.com`.

```bash
git config user.email "<that address>"
```

**Things that look broken but aren't**

- `pnpm install` warns about ignored build scripts. Nothing here needs them.
- The sidebar says "Couldn't load your checks." Cite checks are off on the local database.
- Chat is missing. To get recorded replies, put `SPECTOR_FIXTURE_MODE=true` in `apps/web/.env.local` and restart. A question with no recording is answered "Spector can't help with this request."
- `/api/health` returns 500 if you copied `.env.example` and left keys blank. Delete the blank lines. You don't need that file for the local database.

**Starting the data again.** Stop the server, delete `apps/web/.spector-data`, and start it. Do this whenever you edit or rename a migration it has already run. Only one server can use that folder at a time.

**A second server:** `cd apps/web && SPECTOR_DATA_DIR=<an empty folder> pnpm exec next dev -H 127.0.0.1 --port 3710`. Putting `SPECTOR_DATA_DIR` in front of `pnpm dev` does nothing. Two servers on `127.0.0.1` share one sign-in cookie, so use separate browser profiles.

**The full local Supabase** is needed only for real sign-in and live chat. It needs Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development); CI used version 2.101.0. `pnpm install` doesn't bring the CLI, whatever the README says.

**Claude Code.**
- Sign in with the shared Claude account, and run `claude` in the repo folder.
- The plans mention "superpowers" skills. Install them with `/plugin install superpowers@claude-plugins-official`.
- The notes Claude keeps on the owner's computer don't come with the account, so this file holds what matters from them.
- The account can also reach the live database and hosting. Don't let Claude change anything through those without the owner's yes.

**Designs** are in that account too, as artifacts: "Spector Agreements — alternative designs" (the owner chose C1 for the home and row E for the agreement page) and "Spector — Chat Composer".

## Rules for every module

- **The look:** white, blue and black, as in the live app. Sentence case. Plain text unless a card saves a step. Everything works by keyboard, and axe finds nothing.
- **Each module mirrors its product.** Match how HubSpot, Google Calendar, Slack, Google Docs, Stripe, PandaDoc or Granola does it, unless the plan says otherwise.
- **Walls hold everywhere:** lists, counts, search, notifications, files and error messages. Something walled looks like something that doesn't exist.
- **Nothing leaves the firm without a lawyer.** Only owners, admins and attorneys send. O1's approval gate and Agreements' rules both enforce it.
- **Synthetic data only.** Never use real client details, in code, tests, seeds or screenshots.
- **Don't run anything that calls a paid AI model without the owner's yes.** That includes `pnpm evals:live`.
- **Every SQL function must be callable by signed-in people and refuse inside.** `rls.test.ts` checks it.
- **The product is Spector.** Write "Spector" in copy and code, and `SPECTOR_` in env names.

## Agreements: where the code is

| Part | Where |
| --- | --- |
| Rules with no server in them: statuses, steps, fields, text, and the list of every action | [packages/core/src/agreements](../../packages/core/src/agreements), starting with [actions.ts](../../packages/core/src/agreements/actions.ts) and [steps.ts](../../packages/core/src/agreements/steps.ts) |
| The one way anything acts on an agreement | `runAgreementAction` in [run.ts](../../apps/web/src/server/agreements/run.ts) |
| Reads | [queries.ts](../../apps/web/src/server/agreements/queries.ts), with the home in [desk.ts](../../apps/web/src/server/agreements/desk.ts) and the client's side in [signing.ts](../../apps/web/src/server/agreements/signing.ts) |
| The firm's pages | [agreements](<../../apps/web/src/app/(paper)/(app)/agreements>): home, one agreement, templates, clauses, outbox, reports |
| The client's signing page | [sign/[token]](<../../apps/web/src/app/(paper)/(sign)/sign>) |
| The signed copy and its certificate | [certificate](<../../apps/web/src/app/(paper)/(print)/agreements>); `?for=outside` is the copy for people outside the firm |
| Components | [components/agreements](../../apps/web/src/components/agreements); [agreement-view.tsx](../../apps/web/src/components/agreements/agreement-view.tsx) is the page, `ai-panel.tsx` the AI beside it, `signing/` the client's page |
| Sample agreements | [seed-agreements.ts](../../packages/db/src/seed-agreements.ts) |
| Tests | `packages/db/test/agreement*.test.ts` for the database; `*.test.ts(x)` beside the code for the rest; `e2e/local-agreements-sign.spec.ts` in the browser |

**The database does the deciding.** Sending, signing, voiding and the rest are SQL functions that check who is asking. Several have been replaced more than once, so copy the newest version before you change one:

```bash
grep -lE "function (public|private)\.agreement_sign\(" supabase/migrations/*.sql | tail -1   # the file with the newest agreement_sign
```

**Rules that must not break** (the reasons are in [m6-agreements.md](m6-agreements.md), under Rulings):

- **One rule decides whose turn it is: `private.agreement_can_act`.** Never write a second version of it.
- **A sent agreement never changes.** Its text is locked and fingerprinted when it's sent.
- **The firm can sign first.** Its signature belongs to the exact text that was sent.
- **A client sees who signs,** never who approved it inside the firm or who was copied.
- **Signed agreements show on the client and the matter,** read from the agreement itself, not copied.
- **Everything goes through the action list.** A button and the chat call the same action, so add new ones to `actions.ts`.
- **E-signature is our own,** with no outside vendor. There's no email service yet, so links go by Outbox, Copy link or the lawyer's own mail app.

## Problems already hit

- **A busy computer fails tests that are fine.** Timing and randomized tests hit their limits under load. Run one gate run at a time, and run a failed file alone before you believe it. To give slow tests more time without changing what they check: `pnpm exec turbo run test --continue -- --testTimeout=60000 --hookTimeout=180000`.
- **Known flakes that pass when run alone:**
  - the conflict-search speed test in `packages/db/test/crm.test.ts`
  - the access-code audit test in `agreement-access-codes.test.ts` (a random id can contain the letters it looks for)
  - "walled member: the same reads as Sam" in `packages/evals/src/conversation.test.ts`
  - the property tests in core's `calendar/recurrence.test.ts`, `agreements/sections.test.ts` and `docs/paginate-notes.test.ts`
- **CI's Postgres was stricter than the local one.** Calling a function without permission to run it crashes its database, so check `has_function_privilege` instead. Add `collate "C"` when a test depends on text order.
- **Next.js here is newer than most guides.** Read the matching page in `apps/web/node_modules/next/dist/docs/` before writing Next code.
- **Next keeps a page you leave hidden and shows it again on Back.** State and refs survive; only effects run again. Reset anything that should happen once per visit in the effect's cleanup.
- **Never call `scrollIntoView`.** Use `@/lib/scroll-within`, so the page itself never moves.
- **A new group in the shortcut list changes two tests:** `shell/shortcuts.test.tsx` and `docs/sheet-shortcuts.test.tsx`.
- **Don't run Prettier over a whole existing file.** It rewrites lines you didn't change.
- **Two migrations took the same version, twice.** One pair was renamed on `main`, and one branch was renamed before it merged (issue #143). Use your module's code, above.
- **The first browser-test run after a fresh install can time out at sign-in** while Next compiles the pages for the first time. Run it again before you look for a bug.
- **A Playwright locator that matches two elements fails the test.** A form and its field with the same name both answer `getByLabel`. Find the field by role instead: `getByRole("textbox", { name: "…", exact: true })`.

## Questions for the owner

1. **Is live chat meant to be on?** It's switched on for the live site, so signed-in people's questions go to the paid model.
2. **Who reads the e-signature consent?** A lawyer should approve the wording before a firm relies on it.
3. **Slice 24's signed-copy links: keep what it chose?** A link lasts as long as a signer's link to the signed copy: while the agreement is kept, and moving it to the trash closes it. Agreements completed before Slice 24 got their links when its migration ran.

## Your first message to Claude Code

Replace `M<n>` with your module and its name.

```text
Read CLAUDE.md, docs/PLAN.md and docs/phases/handoff.md. I'm the owner of M<n> (<name>) on my own computer.

First check the setup works: pnpm install, pnpm dev, and confirm the module's page opens signed in as Dana.

Then read my module's plans (listed in the hand-off's table), and my module's section under "Where each module stands". Run gh issue list and gh pr list for anything that involves my module.

Then finish my module's slices in order, one pull request each: open drafts (🔄) and branches with work (🌿) first, then the rest. For each slice, write its tasks in the plan file, build test first, run the full gates once, open a draft pull request, and mark it Ready for review with the gate results when it's done. Merge desk merges it. Go on to the next slice without asking me; bring me only scope questions and blockers.

Rules: branch from origin/main, never push to main, and use my module's migration code. Open a [M<n> → M<x>] issue before changing another module's files. Don't run anything that calls a paid AI model, and don't touch the live database or hosting, without asking me. The repo is public, so keep names, keys and private links out of it.
```
