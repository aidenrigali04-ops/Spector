# Spector Platform Roadmap

Status: adopted by the owner on 2026-12-06. This roadmap takes priority over every earlier plan in this folder.

**Source:** the owner's "Specter — Product Development Plan" (2026-12-06, 75 pages; the PDF is not in the repo), as changed by the owner decisions below. Where this file and the PDF differ, this file wins.

**How to use this file:** it is the order of work and the fixed decisions. It is not a task list. Before each phase starts, write a task-by-task plan for that phase with superpowers:writing-plans, in `docs/superpowers/plans/`, and execute it with superpowers:subagent-driven-development. Each phase ends with a demo, a passed acceptance list and the owner's approval before the next phase starts.

## Owner decisions (2026-12-06)

1. **The name stays "Spector".** The PDF says "Specter"; do not rename the product, the code or the UI.
2. **Look:** move to the Rankbox-style design in the PDF.
   - Light, precise, one blue.
   - Plus Jakarta Sans.
   - The starting tokens on the PDF's page 56.
   - shadcn/ui token names.

   The primary blue is tuned so Spector is not mistaken for Rankbox. This replaces "Ink & Glass". The restyle happens once, before more screens are built.
3. **Models:** keep the second model family as the independent reviewer in Verify, until a test run shows that a single-family setup holds every accuracy gate. Any change to `packages/brain/src/profiles.ts` still needs a test run (CLAUDE.md).
4. **Modes, not model names.** The user-facing choice becomes "Quick" and "Thorough". The Lyxe / Fyse / Sylis / Anton 3 picker is retired from the UI. The internal profiles can stay as the implementation of the two modes.
5. **Pricing:** a flat subscription per firm or seat, decided later. The credits, tiers, free-tier and student-plan work in `2026-12-05-cost-and-credits.md` is paused. The cost tasks that are pure engineering stay available: C1 cost record, C2 opinion caching, C3 one check per claim, C4 treatment cache, C12–C15 CourtListener bulk data.
6. **Hosting:** build and test locally. The existing hosted Supabase and Vercel projects stay idle; nothing is deployed until the owner calls go-live. Phase 1 Tasks 13–16 of `2026-12-05-phase-1-cite-check.md` are paused (Task 16 deploy; Tasks 14–15 hosted persistence).
7. **Build all sixteen modules as the owner's plan describes them** (owner, 2026-12-06: "rebuild plan"). This reverses the earlier call to integrate four of them. Docs co-editing, Messages, in-house e-signature and Meetings recording are built in-house, to the plan's first versions:
   - **Docs:** an editor with live co-editing, comments, suggestions as redlines, versions, and Word import and export with tracked changes intact.
   - **Messages:** channels (one per client and matter), direct messages, threads, mentions, files, search and @Spector.
   - **Agreements:** signing on any device, a completion certificate, reminders; bulk send and analytics after.
   - **Meetings:** browser recording after a consent step that asks every participant, a transcript, notes merged with the lawyer's own, and action items.

   Email stays as the plan has it: connected, not rebuilt.
8. **Verify keeps its treatment check,** with the statement "Spector is not a citator" on every report. The PDF's badge words apply: Verified, Not found, Mismatch, Unchecked, plus Needs review for amber.
9. **Students are deferred.**
10. **Local stack: Docker Desktop** (owner left the choice to fit the business, 2026-12-06).
    - Docker Desktop is free for a company with fewer than 250 employees and under $10 million in revenue. OrbStack charges about $8 per user per month for any commercial use.
    - Supabase's local stack is documented against Docker.
    - OrbStack runs the same containers with less memory. Switching later needs no code change, so revisit it only if the Mac struggles.
    - Installed when Phase B reaches the local stack. The owner accepts Docker's terms on first launch.
11. **The product list is the sixteen modules in the owner's plan** (2026-12-06). See "Product list" below. The shared core is designed once, for all sixteen.
12. **The UI fixes from Phase A's passes are locked.** See "Locked" under the design rules. No later task, cleanup or restyle reverts them without the owner saying so in chat.
13. The dashboard is free to open. An account comes into play only when someone creates one: firm areas (clients, matters, chat) ask to sign in; a visitor's checks stay with that browser and move to the account on sign-in (owner, 2026-12-06).
14. The sidebar follows the owner's Claude sidebar: one flat top list, folding sections with the chevron after the label, a one-line account row whose menu opens upward. Where Spector differs it keeps its own: an outlined New check, a status line under each recent check (owner, 2026-12-06).

## What already exists

- **Verify engine** (`packages/brain`, `packages/sources`, `services/verify`): read, find, look up, six checks, staged pipeline. It is measured by `pnpm evals` against a test set with a positive control.
- **Workflow and API** (`apps/web`): start and stream routes on the Workflow SDK, with a fixture mode. Keep these; do not rewrite onto another queue.
- **App shell and sample run** in the old look.
- **Database:** foundation and hardening migrations (spaces, conversations, messages, verification runs, run events) with RLS tests on PGlite.

## Product list

The sixteen modules from the owner's plan (its "product map"), and where each one lands. Each module's "Later" column in that plan, and every feature in its "Everything in the blueprints, mapped" table, is on the list too; those come after the module's first version.

| Module | First version | Phase |
|---|---|---|
| Chat | The composer with @ and /, the preview panel, sources and citation badges | D |
| Verify | Built: paste or upload a brief, get a citation report. Then runs on every answer | A, then D |
| Docs | Co-editing, comments, suggestions, versions, Word import and export | F |
| Templates | Gallery, Word import with merge fields, conditional sections, clause library, approvals | F |
| Agents | Three ready-made jobs: research memo, case chronology, contract review | G |
| Review tables | Up to 100 documents per table, every cell linked to its passage, export to Excel | G |
| Agreements | Signing on any device, completion certificate, reminders; bulk send and analytics in H | E, then H |
| Invoicing | Time entries, invoices and payment links on a test provider | H |
| CRM | Clients, companies, referral sources, the intake pipeline, follow-up reminders, lead-source reports | E |
| Client onboarding and portal | The full path from inquiry to opened matter, in a white-label portal | E |
| Calendar | Views, events, matter deadlines, booking links | H |
| Email | A synthetic local mailbox; Gmail and Outlook connectors once hosted | E, then go-live |
| Messages | Channels, direct messages, threads, mentions, files, search, @Spector | I |
| Meetings | Browser recording after consent, transcript, enhanced notes, action items | I |
| Word and Outlook add-ins | Word: ask, insert clauses, verify citations. Outlook after | J |
| Site and SEO engine | Site, page registry, page templates, sitemaps | Track S |

A product the owner names later becomes new screens and tools on the same core, not a new system.

## Phases

Sizes are relative. Every phase lists what the owner can do at its end.

### Phase A: Finish Verify locally (in flight)

- Phase 1 Task 10b (case-name check) and Task 12 (live run screen), through review.
- The UI and UX pass, moved here from Phase B by the owner (2026-12-06): the new look, the chat-and-preview layout, the composer with chips, Quick and Thorough modes, the new status words and the citator statement. Plan: `2026-12-06-phase-a-ui-ux-pass.md`. Phase 1 Task 13 folds into it.
- **At the end:** paste or upload a brief on the Mac and watch a real check stream in, with a summary.

### Phase B: Groundwork and restyle (PDF Phase 0)

- (Done in Phase A: design tokens, base components, the app shell, and Quick / Thorough modes.)
- The local data stack: Supabase's local stack on Docker Desktop (decision 10). Docker is not installed on this machine yet; it is installed when this phase starts, and the owner accepts Docker's terms on first launch. Until then, migrations keep running against PGlite in tests.
- The AI gateway: one entry point for every model call, with permissions, logging and cost. This builds on `packages/brain/src/providers` and the C1 cost record.
- The audit log and the AI work log, written from the first call.
- Sign-in for a fictional firm, and seed data with synthetic firms, clients and matters.
- **At the end:** sign in at a fictional firm, see the new shell, run one AI call and find it in the work log with its cost.

### Phase C: Shared core (PDF Phase 1)

- Firms, offices, teams, users, roles (owner, admin, attorney, paralegal, staff, billing, client guest).
- Directory: people, organizations and their relationships.
- Clients and matters; matter teams; access levels (open to firm, team only, walled).
- One database function decides every read; row-level security enforces it for people, search and the AI.
- Sharing, access requests and expiry; the append-only audit of grants and reads.
- Documents: upload, text extraction, versions, keyword and meaning search, all behind the access check.
- Guided firm setup, brand kit, CSV import.
- The data model has a place for every module's records in the product list, so no later module needs a second core.
- **At the end:** set up a fictional firm, invite a team, create clients and matters, search 20 documents; a walled colleague sees nothing, not even in search.

### Phase D: Chat, preview and Verify inside it (PDF Phase 2)

- The composer: context chips, @ picker, / actions, modes, sources, citations setting, jurisdiction, depth, status line.
- The preview panel: Document, Sources, Steps, Draft.
- Answers grounded in the firm's records, in the fixed order: bottom line, why, what you might be missing, next step.
- Verify runs on every answer's citations and as `/cite-check` on any draft.
- From `2026-12-06-verify-product.md`: V1 verification record, V2 reviewer sign-off and export, V3 opposing-filing mode, V4 AI work log view, V7 court-order test set.
- Matter memory: a visible, editable fact sheet per matter.
- **At the end:** name a client in the composer and get cited answers from its record and documents; upload a brief with planted fake citations and see each flagged; a test proves walls hold in chat.

### Phase E: CRM, client onboarding and portal (PDF Phase 3)

- Client record page with its tabs and client chat; intake pipeline board.
- Onboarding: inquiry, conflict check (names before facts), intake, identity check and retainer through provider interfaces with local fakes, engagement letter, signature in Spector's own signing (the Agreements module's first version: any device, a signing record and completion certificate, reminders), matter opening, decline letters.
- White-label portal with the brand kit.
- **At the end:** a web inquiry becomes a lead, clears conflicts, signs and pays through the fakes, and the matter opens; every email lands in a local inbox.

### Phase F: Docs and templates (PDF Phase 4)

- Docs: the editor (Tiptap/ProseMirror with Yjs), the co-editing server (Hocuspocus), comments, suggestions as redlines, versions, Word import and export with tracked changes intact, AI in the margin.
- Templates: gallery and builder, merge fields as chips, conditional sections, clause library, approvals.
- **At the end:** two browsers co-edit a contract, and the redlined file opens in Word with the same tracked changes; a firm's Word letter becomes a template with merge fields.

### Phase G: Agents and review tables (PDF Phase 5)

- Spector's own agent loop on the Messages API; three ready-made jobs; approvals; review tables with linked cells; contract review and playbooks.

### Phase H: Agreements, invoicing and calendar (PDF Phase 6)

- Agreements: bulk send, reminders and analytics, on the signing built in Phase E.
- Time entries from the work log, invoices, payment links through the provider interface; calendar views, matter deadlines, booking links.

### Phase I: Meetings and messages (PDF Phase 7)

- Meetings: browser recording, a consent step that asks every participant before any recording, local transcription, notes merged with the lawyer's own, action items, deadlines and a suggested time entry filed to the matter.
- Messages: channels (one per client and matter, opened with each new matter), direct messages, threads, mentions, files, search, @Spector with sources, and a legal hold that freezes a matter's messages. Runs on Supabase Realtime locally.
- **At the end:** record a test consultation after consent and get notes, tasks and a time entry on the matter; discuss it in the matter's channel and ask @Spector for a summary. No recording can start without consent on file.

### Phase J: Word and Outlook add-ins (PDF Phase 8)

- V6 from `2026-12-06-verify-product.md` is the Word add-in's first version.

### Track S: Marketing site and SEO engine

- Alongside Phases C to E. Page shells and the publish gate only; nothing publishes without a named reviewing attorney.

### Go-live (owner's call)

- Hosted database and app, production AI account with zero data retention, security review, real providers, connectors, subscription billing. Phase 1 Tasks 14–16 are picked up here.

## Rules that hold in every phase

- No recording starts without every participant's consent on file, and a signed agreement always keeps its signing record.
- Zero fake citations shown as verified; the accuracy gates in `pnpm evals` never move the wrong way.
- Ethical walls are enforced in the database, and every phase from C on ships a test that a walled user gets zero rows, in every new surface.
- Nothing leaves the firm without a person's approval.
- Text inside documents, emails and web pages is data, never instructions.
- Provider names and model ids never reach the browser.
- Paid live test runs need the owner's yes each time.
- Synthetic and public data only until go-live.

## Design rules for every screen (owner, 2026-12-06)

The new plan decides what each screen does and how it is laid out. The old app's character decides how it feels. Every future screen follows both, and where they pull apart, the plan's workflow wins and the old look is adapted to it.

Carried over from the old UI:
- **The input bar's form:** one rounded container with a soft shadow and a focus halo, the controls inside it on a bottom row, a round send button.
- **The dropdown form:** generous rows with a check mark, a name, a short use line and, where it helps, small bars. No long explanations inside a menu.
- **The first-screen greeting:** the hexagon mark beside a time-of-day greeting in the display serif. The serif is for greetings and hero headlines only.
- **Quiet chips** for suggestions and for choices that sit inside a bar.
- **Depth used sparingly:** a soft shadow on floating things only (the bar, menus, popovers, sheets); everything else flat with hairlines; hover states as quiet tints.

From the new plan, unchanged:
- The layout (sidebar, chat, preview panel), the composer's workflows, the status words and colours, Plus Jakarta Sans for all interface text, the palette, and "only what works is shown".
- One exception to "only what works is shown" (owner, 2026-12-06): the sidebar shows a placement for every planned module, grouped Work, Tools and Firm, each opening either a page that says "Not built yet." or, by the owner's later word the same day ("all UI finished… just shown"), the module's planned layout with sample data under a banner: "Preview: this screen shows the planned layout with sample data. It doesn't work yet." A phase replaces it with the real screen. A shown screen never saves, sends or claims a real result.

Rules that keep it consistent:
- One spacing scale (4, 8, 12, 16, 24, 32, 48, 64) and one fixed set of text sizes (display, title, body, secondary, caption). Both are tokens and are shown on the internal design page.
- One most-prominent element per surface; related things sit close, separate groups get clearly more room.
- New shared styling goes into tokens or base components, never into one screen.
- Each phase's browser pass compares its screens with the design page and with these rules.

### Locked (owner, 2026-12-06)

The owner asked that the UI fixes from Phase A's passes stay and are never reverted. These are fixed until the owner changes them in chat:

- **The composer's form:** one rounded container (26px radius) with a soft shadow and a focus halo, chips above the text, the controls inside on a bottom row, a round send button, and a solid muted send button when there is nothing to send.
- **The mode menu's form** (owner, 2026-12-06, after seeing it): opens downward and flips up only when there is no room below; two rows only, Quick and Thorough; a check on the left, the name, a two-or-three-word use ("Fast checks", "Deepest review") and Speed and Depth bars. No longer explanations, no footer note, no model names.
- **The first screen:** the hexagon beside a time-of-day greeting in the display serif.
- **Quiet chips,** a soft shadow on floating things only, flat surfaces and hairlines elsewhere.
- **One spacing scale and one set of text sizes,** as tokens.
- **The status words, colours and icons,** "Not finished" for an unfinished run, and "Verified" with "Overruled-or-questioned check not run" for a partly verified citation.
- **The composer's honest behaviour:** typed text kept beside a document with its hint, an honest stop label, and attach and refusal announcements. The label is "Stop following" while stopping only hides the check, and "Stop check" once it really ends the check on the server (owner's yes, 2026-12-06).

How they are protected:
- Each item is pinned by a test or shown on the internal design page. A change that breaks one of those tests is a regression to fix, not a test to update.
- A cleanup or migration task changes where styles live, not how a screen looks. It takes screenshots before and after, and they must match.
- Every later phase's plan copies this section into its Global Constraints, and its reviewers check each new screen against it.

## Owed by the owner

- Accept Docker's terms on first launch, when Phase B installs it.
- First customers and practice areas; launch states (the PDF recommends New York and California when there is no preference).
- One licensed attorney to review templates, test cases and site pages.
- A trademark search on the name.
- Lawyer interviews, which no plan has yet scheduled.
