# Hand-off: the unfinished work

Dec 15, 2026

This is for the engineer taking over Spector on their own computer. It says where each module stopped, how to get the app running, the rules that hold, and what to build next. Agreements has the most detail because it's the most recent large build. The other modules get a short section each and a link to their plan.

Read [CLAUDE.md](../../CLAUDE.md) and [docs/PLAN.md](../PLAN.md) first. The setup section of [m3-m5-start-here.md](m3-m5-start-here.md) is out of date, so use the one below. Its product rules still hold.

"The owner" is the person who gave you this link. Ask them for any access or decision this file mentions.

## Where things stand

Everything pushed to `main` is live within minutes. On December 15 the newest migration on `main` was `20261224003500_agreement_outcomes.sql`, and the live database had it too.

| Module | State | Plan |
| --- | --- | --- |
| **Agreements** (modeled on PandaDoc) | Slices 1 to 23 are live, the last in PR #107. Nothing is half-built. | [m6-agreements.md](m6-agreements.md) |
| **Docs** (Google Docs) | **Unfinished code is live.** PRs #109 and #110 merged on December 15 before they were ready. Fix this first. | [m4-docs.md](m4-docs.md), [m4-docs-footnotes.md](m4-docs-footnotes.md) |
| **Calendar** (Google Calendar) | Live through search and print (PR #108). Small fixes, then Slices 5c, 5d and 6 are left. | [m2-calendar.md](m2-calendar.md) |
| **Chat composer** | Tabs, quick actions and an Integrations screen are live (PR #111). The integrations themselves aren't started. | The PR's description |
| **Clients and matters** (HubSpot) | Live, and the checks by hand are done. Slice 8 (status and follow-through) is planned. Slice 6 (AI) is left. | [m1-clients-and-matters.md](m1-clients-and-matters.md) |
| **Firm setup** (Phase 1) | Slices 1 to 3 are live. Slices 4 (shares and access requests) and 5 (documents and search) aren't started. | [phase-1-firm-setup.md](phase-1-firm-setup.md) |
| **Messages** (Slack), **Invoicing** (Stripe) | Plans only, no code. Ask the owner who is building them before you start. | [m3-messages.md](m3-messages.md), [m5-invoicing.md](m5-invoicing.md) |
| **Case Review** | A proposal, waiting for the owner's approval. | [cr-case-review.md](cr-case-review.md) |

[OPEN-ITEMS.md](../OPEN-ITEMS.md) has the smaller things parked along the way.

## Set up your computer

You don't need Docker, API keys or a settings file. With no database configured, the app makes a small one of its own and fills it with a fictional firm, Marrow & Lisle LLP. These steps were tested on a Mac on December 15. On Windows, work inside WSL.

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

4. Open <http://127.0.0.1:3000/sign-in> and press **Sign in as Dana**. The first time takes up to half a minute while the database is made. Wait for Home to appear.
5. Open **Agreements** in the left rail, or <http://127.0.0.1:3000/agreements>. You should see *Start an agreement* with a row of templates, and the firm's agreements under it.

**The people.** Dana owns the firm. Sam is an attorney. Priya is a paralegal who is walled off from one matter, Ridgeway. Sign in as Priya to check that something private stays private.

**Playing the client.** No email is ever sent, so you pass the link on yourself:

1. As Dana, open the Bellhaven engagement letter that's waiting on you, and press **Approve**, then **Send**.
2. Turn off **Sign it yourself first**, and send. If you leave it on, the client's link appears only after Dana signs.
3. Open **Outbox**, press **Copy link**, and open it in a private window.

**Before your first commit,** set your Git email to the account's private GitHub address, because commits here are public: GitHub → Settings → Emails shows it, ending in `@users.noreply.github.com`.

```bash
git config user.email "<that address>"
```

**Things that look broken but aren't**

- `pnpm install` warns about ignored build scripts. Nothing here needs them.
- The sidebar says "Couldn't load your checks." Cite checks are off on the local database.
- Chat is missing. To get recorded replies, put `SPECTOR_FIXTURE_MODE=true` in `apps/web/.env.local` and restart. A question with no recording is answered "Spector can't help with this request."
- `/api/health` returns 500 if you copied `.env.example` and left keys blank. Delete the blank lines. You don't need that file for the local database.

**Starting the data again.** Stop the server, delete `apps/web/.spector-data`, start it. Do this whenever you edit or rename a migration it has already run. Only one server can use that folder at a time.

**A second server:** `cd apps/web && SPECTOR_DATA_DIR=<an empty folder> pnpm exec next dev -H 127.0.0.1 --port 3710`. Setting `SPECTOR_DATA_DIR` in front of `pnpm dev` does nothing. Two servers on `127.0.0.1` share one sign-in cookie, so use separate browser profiles.

**The full local Supabase** is needed only for real sign-in, live chat and `pnpm e2e`. It needs Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development). The README says `pnpm install` brings the CLI; it doesn't. CI uses version 2.101.0. Then follow the README.

**Claude Code.** Sign in with the shared Claude account and run `claude` in the repo folder. The plans mention "superpowers" skills: install them with `/plugin install superpowers@claude-plugins-official`. The notes Claude kept on the owner's computer don't come with the account, so this file holds what matters from them. The account can also reach the live database and hosting. Don't let Claude change anything through those without the owner's yes.

**Designs** are in that account too, as artifacts: "Spector Agreements — alternative designs" (the owner chose C1 for the home and row E for the agreement page) and "Spector — Chat Composer".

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
| Database | [supabase/migrations](../../supabase/migrations): 20261224001000, 002100 to 002500, and 002700 to 003500 |
| Sample agreements | [seed-agreements.ts](../../packages/db/src/seed-agreements.ts) |
| Tests | `packages/db/test/agreement*.test.ts` for the database; `*.test.ts(x)` beside the code for the rest |

**The database does the deciding.** Sending, signing, voiding and the rest are SQL functions that check who is asking. Several have been replaced more than once, so copy the newest version before you change one:

```bash
grep -lE "function (public|private)\.agreement_sign\(" supabase/migrations/*.sql | tail -1   # the file with the newest agreement_sign
```

An hourly job in the database expires agreements and puts reminders in the Outbox. The pages also run it when they load.

## Agreements: rules that must not break

The reasons are in [m6-agreements.md](m6-agreements.md), under Rulings.

- **One rule decides whose turn it is: `private.agreement_can_act`.** The page, the list, the notifications, the counts, in-person signing and signing itself all read it, and a trigger refuses to open a link out of turn. Never write a second version of it. Test any new place that shows a turn against it.
- **Nothing leaves the firm without a lawyer.** Only owners, admins and attorneys send, remind and void. Chat may prepare; `runAgreementAction` refuses those actions from chat.
- **A sent agreement never changes.** Its text is locked and fingerprinted when it's sent. Changing it means taking it back to a draft, which starts signing over. Once everyone has signed, it's a permanent record.
- **The firm can sign first.** Its signature belongs to the exact text that was sent, and the client's link opens after it.
- **A client sees who signs,** never who approved it inside the firm or who was copied.
- **Walls hold everywhere:** lists, counts, search, notifications, files, and error messages. A walled agreement looks like one that doesn't exist.
- **Signed agreements show on the client and the matter,** read from the agreement itself, not copied.
- **Everything goes through the action list.** A button and the chat call the same action, so add new ones to `actions.ts`.
- **E-signature is our own,** with no outside vendor. There's no email service yet, so links go by Outbox, Copy link or the lawyer's own mail app. When one is added, send links by email and limit who can copy them.
- **Don't run anything that calls a paid AI model without the owner's yes.** That includes `pnpm evals:live`.
- **The look:** white and blue, sentence case, plain text unless a card saves a step. Everything works by keyboard, and axe finds nothing. Editing by hand comes first; the AI stays behind its button.

## Build and ship a slice

1. **Branch from the newest `main`:** `git fetch origin && git switch -c agreements/<name> origin/main`. Don't branch from another branch.
2. **Write the tasks** in the module's plan file first: the files, the tests, and what's done when.
3. **Build test first,** one commit per task. For each task run only its own tests, `pnpm lint` and `pnpm typecheck`.

   ```bash
   pnpm --filter @spector/web exec vitest run src/components/agreements src/server/agreements
   pnpm --filter @spector/core exec vitest run src/agreements
   pnpm --filter @spector/db exec vitest run test/agreement
   ```

4. **Look at it** in the browser: wide, tablet and phone, in light mode, by keyboard alone, and as Priya.
5. **Run everything once:** `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`. For Docs, also run its browser tests, because CI doesn't.
6. **Get one review** of the whole slice (`/code-review` in Claude Code) and fix what it finds.
7. **Open a pull request to `main`.** Say what's new, what you checked, and whether it has a migration. Update the plan's row in the same PR. Keep it a **draft** until it's ready to go live: merging is what puts it live.
8. **Bring `main` in again and wait for green checks on your last commit:**

   ```bash
   gh api "repos/{owner}/{repo}/commits/$(git rev-parse HEAD)/check-runs" --jq '.check_runs[] | "\(.name): \(.status) \(.conclusion)"'
   ```

9. **Tell the owner it's ready. They merge it.** Nobody pushes to `main`: every push goes live, and GitHub won't stop you.

The repo is public. Keep names, real client details, keys and private links out of code, commits and pull requests. Treat the preview link Vercel adds to a PR as the live app, and don't try things out on it.

## Migrations

**Numbering.** A new file in `supabase/migrations/` must sort after the newest one on `origin/main`. Fetch, then look:

```bash
git fetch origin && git ls-tree --name-only origin/main supabase/migrations/ | tail -1
```

If `main` gains a newer one before yours merges, rename yours after it and leave its contents alone. Never edit a file that has been merged. Every new table needs row-level security and a test in `packages/db/test/`.

**Going live.** Merging puts the code live but not the migration. Someone has to push it, straight after the merge. Until then the new code runs on the old database, so write it to cope with that for a few minutes.

1. Export exactly what's on `main`, so nothing from a branch can slip in:

   ```bash
   git fetch origin && mkdir ../spector-live && git archive origin/main supabase | tar -x -C ../spector-live
   ```

2. Connect: `supabase login`, then `supabase link --project-ref <ref> --workdir ../spector-live`.
3. Preview: `supabase db push --dry-run --linked --workdir ../spector-live`. It must list your new file and nothing else. If it doesn't, stop and ask.
4. Push: the same command without `--dry-run`. Preview again: it should say the database is up to date. Then open the live site and delete the folder.

Never use `--include-all`, and never apply a change through Supabase's website or Claude's Supabase connection. Either one leaves the live database's record of migrations out of step with the repo.

**Access you need:** membership of the Supabase project, its ref, and perhaps its database password. Ask the owner. If they'd rather not give it, tell them when your PR is ready that it has a migration, and they push it.

## What to build next

This is the order I recommend. Finish one before starting the next, and ask the owner whether anyone is still working on a module before you pick it up.

| # | Work | Needs | Waits on |
| --- | --- | --- | --- |
| 1 | **Docs:** stop losing kept text | No migration | Nothing |
| 2 | **Agreements:** a signed-copy link for people only copied in | A migration | Nothing |
| 3 | **Agreements:** a chat that stays with its agreement | A migration | Nothing |
| 4 | **Docs:** finish footnotes, then the table of contents | No migration | 1 |
| 5 | **Calendar:** the small fixes, then 5c, 5d and 6 | A migration in 5c | Nothing |
| 6 | **Agreements:** AI edits you keep or undo | New AI tools and evals | 3, and the owner's yes to paid test runs |
| 7 | **Docs:** spelling, images, then Slices 4 to 9 | A migration for spelling | 4 |
| 8 | **Messages**, then **Invoicing** | See their plans | The owner, on who builds them |
| 9 | **Agreements:** fee tables and payments | See below | Invoicing |

Firm setup's Slices 4 and 5 and the rest of Clients fit in wherever the owner wants them.

### Agreements: a signed-copy link for people only copied in

Someone outside the firm who is only copied in gets no link. The page asks the firm to print the signed copy and attach it to an email.

- **Build:** when the last person signs, give each outside person who was copied a link of their own. It opens the copy made for outsiders and nothing else. It can never sign, and it never shows the trail, addresses, or who approved or was copied.
- **Start from:** `outsideCopyOn` in `queries.ts`, which already makes that copy. The completion step of `agreement_sign` reuses the link from each person's signing request; a copied person never had one, so theirs is empty.
- **It touches:** the newest `agreement_sign`, `agreement_by_token` and `agreement_for_signing`, the Outbox, and the "copies" step in `steps.ts`.
- **Decide:** whether agreements already signed get links too, and how long a link lasts.

### Agreements: a chat that stays with its agreement

Questions asked in the AI panel start a chat under the matter, but the panel forgets it on reload, because a conversation records only its matter.

- **Build:** let a conversation belong to an agreement. Reopening the panel brings the chat back, and the chat's own page links to the agreement.
- **Start from:** `chatId` in `ai-panel.tsx`, the `conversations` table and its `check_conversation_matter` trigger.
- **Watch for:** walls. Losing access to the agreement must lose the chat too. Decide what happens when the agreement changes matter or is deleted.
- Recorded replies are enough to build and test it.

### Agreements: AI edits you keep or undo

Ask for a change, see it marked on the page, and press Keep or Undo. This is the rest of the row E design.

- **Ready:** the action list, and `runAgreementAction(…, "chat")`, which refuses anything a lawyer must approve.
- **Missing:** the AI can't use tools at all yet. `packages/brain` needs that first, then cards that ask for approval, then the marks on the page, then evals.
- **Rules:** nothing is saved until a person keeps it, only drafts can change, and one Undo takes the whole edit back.
- Live chat doesn't run on the small local database. This needs the full local Supabase, a key and the owner's yes.

### Agreements: fee tables and payments

A fee table in the agreement, and a retainer paid when it's signed. It waits on Invoicing, which owns payments. Money held for a client must go to the trust account and never pay card fees; [m5-invoicing.md](m5-invoicing.md) has the rules.

### Worth adding beside any of these

Agreements has no browser test. One that sends an agreement and signs it as the client, on the local database as Docs' tests do, would catch the most.

## The other modules

### Docs

**What went live early**

- **PR #109** stops a tab left open on an old version from saving over newer formatting. Its description lists what to fix under "Not ready to merge", and none of it is done. The serious one: if a save fails, the app keeps what you typed in the browser and offers it back after a reload, but if a colleague saves first, it deletes that text without a word. Offer it to copy instead. The fix is in `keptCopy` in [doc-saves.ts](../../apps/web/src/components/docs/doc-saves.ts). Two tests expect the deletion today and have to change with it: "isn't offered, and is let go…" in `doc-saves.test.ts` and "kept text offered, then the document opened again after Sam saved…" in `docs-lock.spec.ts`. Fix items 1, 3 and 4. Item 2 is too late to help: footnotes have since raised the number, so older tabs are refused either way.
- **PR #110** is half of footnotes. No menu adds one yet, so people shouldn't meet it, but its page layout code runs on every document.

[m4-docs-footnotes.md](m4-docs-footnotes.md) is the guide to finishing: steps 4 to 7, then the table of contents, spelling, images and a list of small issues. Ignore its lines about not merging the branch and about #109 being a draft; both are now on `main`.

Run Docs' browser tests before and after your first change. The first line downloads their browser, once:

```bash
pnpm --filter @spector/web exec playwright install --only-shell chromium
SPECTOR_E2E_PORT=3200 pnpm --filter @spector/web e2e:docs
```

All 138 passed on `main` on December 15, after both PRs merged, in about 15 minutes. So documents work as they did; what's left is the list above.

The owner has a short private list of other Docs follow-ups. Ask for it.

### Calendar

The plan's [Slice 5b, Task 4](m2-calendar.md#task-4-5as-small-fixes) has the small fixes, with the tests to write. Then 5c (preferences), 5d (import, export and the records) and 6 (acceptance). The last line of its done-when list waits for live AI.

Learned while building it, and not in the plan:

- Next keeps a page you leave hidden and shows it again on Back. State and refs survive; only effects run again. Reset anything that should happen once per visit in the effect's cleanup, and test it with React's `Activity`.
- Never call `scrollIntoView`. Use `@/lib/scroll-within`, so the page itself never moves.
- A new group in the shortcut list changes two tests: `shell/shortcuts.test.tsx` and `docs/sheet-shortcuts.test.tsx`.

### Chat composer

PR #111 added four tabs (Ask, Research, Strategy, Citations), three quick actions and an Integrations screen. Every integration says "Coming soon", and none connects. The new wording sent to the AI for Research and Strategy is live, but it hasn't been through the live evals. They cost money, so they need the owner's yes.

## Problems already hit

Agreements' own gaps are in [m6-agreements.md](m6-agreements.md) under "Not built yet, and why". These are the ones that cost time:

- **CI's Postgres is stricter than the local one.** Calling a function without permission to run it crashes CI's database, so check `has_function_privilege` instead. Add `collate "C"` when a test depends on text order.
- **Every SQL function must be callable by signed-in people and refuse inside.** `rls.test.ts` checks it.
- **Two CI failures are chance:** the `lock.test.ts` race and "port 54322 in use". Run the failed job again with `gh run rerun <id> --failed`.
- **On a busy computer** a speed test in `crm.test.ts` can fail and stop the run. Run it alone: `pnpm --filter @spector/db exec vitest run test/crm.test.ts`. If web tests time out, run the packages one at a time: `pnpm exec turbo run test --concurrency=1 --continue`.
- **`pnpm e2e` is out of date:** its sign-in helper no longer matches the page. `e2e:docs` and `e2e:acceptance` work.
- **Next.js here is newer than most guides.** Read the matching page in `apps/web/node_modules/next/dist/docs/` before writing Next code.
- **Don't run Prettier over a whole existing file.** It rewrites lines you didn't change.

## Questions for the owner

1. **Is live chat meant to be on?** It's switched on for the live site, so signed-in people's questions go to the paid model. Nobody has checked an answer in the Agreements AI panel there.
2. **Who reads the e-signature consent?** A lawyer should approve the wording before a firm relies on it.
3. **Who builds Messages and Invoicing?** Both were set aside for a second engineer.
4. **Who pushes migrations to the live database,** you or them?

## Your first message to Claude Code

```text
Read CLAUDE.md, docs/PLAN.md and docs/phases/handoff.md, then the plan for the module we're starting with.

I'm taking over this project on a new computer. First check the setup works: run pnpm install and pnpm dev, and confirm /agreements opens signed in as Dana.

Then fetch origin and tell me what has changed since the hand-off was written: new pull requests, and new files in supabase/migrations.

Then start the first unfinished item under "What to build next". Write its tasks in the module's plan file and show me before you write code.

Rules: branch from origin/main, never push to main, and open a draft pull request. The owner merges. Don't run anything that calls a paid AI model, and don't touch the live database or hosting, without asking me. The repo is public, so keep names, keys and private links out of it.
```
