# O: Firm operations Implementation Plan

**Goal:** The controls a firm needs to run matters safely, for any practice:
- Nothing leaves the firm unapproved.
- A colleague can cover for a while, and the cover ends cleanly.
- Offers and the client's instructions are on the record.
- Discovery is tracked item by item.
- A matter closes only when it's clear.

**Source:** the Spector master reference (Dec 2026): implementation guide R12, R13, R17, R18 (now in M2 Slice 7), R27, R34, X4 and X7; edition 3's W12 and W18; and idea K. Each slice carries what it needs. The slices are independent unless noted.

## Global constraints

- No AI and no integrations. Everything is entered and decided by people. No email or sending: links and packages are handed off by copying, as in the Agreements Outbox.
- Practice-neutral.
- Store money in integer cents.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`. Test walls as Priya.
- Every decision records who made it, when, and against which version.
- One PR per slice, from `origin/main`. Run the full gates once per slice.

## Slices

| Slice | What you can do at the end | Waits on |
|---|---|---|
| **1. Approval before anything leaves** | Advice, filings and client messages need an attorney's approval of the exact content and recipients; a manual outbox tracks each package to a receipt | Nothing |
| 2. Temporary coverage | Cover a colleague's named matters until a date; access ends on its own and untouched work goes back | Nothing |
| 3. Offers and client instructions | A versioned negotiation timeline, with counsel's strategy kept apart | Nothing |
| 4. Discovery register | Requests, subparts, responses, objections and productions tracked item by item | Nothing |
| 5. Closing a matter | A closing checklist that blocks closure until every item is resolved or recorded | 1, 2, 3 and 4 for their checks |
| 6. Conflicts when parties change | Adding a party after intake asks the conflicts reviewer whether to reopen the check | Nothing |
| 7. Case theory and intake assumptions | Versioned case theory with a review list on change; intake assumptions revisited at milestones | Nothing |

## Slice 1: Approval before anything leaves

- Add `release_requests`, bound to the content revision, recipients, attachment revisions, purpose and expiry. Any relevant edit invalidates the approval.
- Recheck the actor, the inputs and the scope both when approving and when handing off.
- Reuse the Agreements approval pattern. Advice, filings and outbound case messages need an attorney's approval. Internal drafts are labelled internal.
- A case outbox with these states: Draft, Awaiting approval, Approved, Handed off, Confirmed, Failed, Delivery unknown. Copying a link records "Handed off", never "Delivered".

**Done when:** approve a letter, then change one recipient, one attachment or one cited fact, and each change blocks the old approval. Two retries can't release the same revision twice.

## Slice 2: Temporary coverage

- A delegation record: named matters, substitute, grantor, allowed actions, start, expiry, and what happens to tasks when it ends. Only permitted people can grant. Existing matter walls still apply.
- The time window is enforced on every read, including search and stored summaries. A colleague's private events show only as busy.
- A supervisor approves each reassignment. The original assignee and the task's revision are stored.
- At expiry, access stops at once. Untouched temporary tasks return to the original owner. Completed work stays as it is. A manual change made during the cover is flagged for the supervisor and never overwritten.

**Done when:** Alex covers two of Dana's matters through Thursday. At expiry an unfinished task returns to Dana, and a completed one keeps its completion and actor. A restricted third matter leaks no label or count.

## Slice 3: Offers and client instructions

- `offer_events`, versioned: offers, counteroffers, expiry, terms in separate fields, amounts in cents, the source correspondence, and who logged it and when.
- Counsel's assessment lives in a separate relation that only authorized people can read.
- Staff can log a received offer. Only authorized people can record advice or confirm a client instruction (with time, channel, speaker and the offer revision it answers). Corrections append a new entry.
- New terms reopen the decision. Nothing here communicates an acceptance.

**Done when:** two counteroffers and an amended expiry show in order; a staff export excludes strategy; and an internal preference can't be displayed as the client's instruction.

### Built (Dec 22)

- **Calls made:** a Negotiations tab on the matter, one card per negotiation (a settlement with one other side, say). Anyone who can open the matter logs an entry; only the firm's lawyers (owner, admin, attorney) read counsel's notes, record advice or confirm a client's instruction. Export timeline downloads a CSV of the entries and the client's instructions, never counsel's notes.
- **Migration** `20261224005710_offer_timeline.sql`: `negotiations`, `offer_events` (numbered revisions with the kind, side, amount in cents, payment terms, conditions, other terms, expiry and source; a correction is a new revision naming the one it corrects), `offer_counsel_notes` (assessments and advice, lawyers only), `client_instructions` (the instruction, the revision it answers, who said it, when and how, confirmed by a lawyer), and the `negotiation_status` view (new terms after an instruction reopen the decision). Insert-only; RLS on all four tables through `can_read_matter`.
- **Code:** `packages/db/src/repo/offers.ts`, the actions under `matters/[id]/negotiations`, and `components/negotiations` (the tab, and the shared words and CSV in `offers-copy.ts`).
- **Tests:** `packages/db/test/offer-timeline.test.ts` (the order, corrections, staff limits and the export, an instruction needs its speaker and time, walls), `packages/db/test/offers-repo.test.ts`, `components/negotiations/offers-copy.test.ts`, and the browser test `e2e/local-offers.spec.ts` (Dana's timeline, instruction, counsel's note and an export without it; Priya logs an entry but sees no strategy).
- **Fixed on the way:** M1's forms that spread a Field's `ids` onto an input (negotiations, discovery, bulk edit and segments) put `describedBy` on the DOM, so hints and errors weren't announced. They now pass `aria-describedby`.

## Slice 4: Discovery register

- `discovery_sets`, `discovery_items` (numbered, with subparts), `response_versions` and `production_links`, for discovery both received and served.
- Each item carries objections, assignments, a deadline, and a history of service, responses and extensions.
- States: requested, partly answered, disputed, supplemented, reviewed.
- A filter for late, incomplete and disputed items. A partial response can close a subpart only.
- Substantive objections need an attorney's resolution. Permissions are checked on every attachment.

**Done when:** a request has three subparts and one stays overdue; replacing a response keeps the earlier version; and a walled colleague sees nothing.

## Slice 5: Closing a matter

- A versioned closing checklist per matter. It collects the blockers each product can report: unsigned agreements, open tasks, future deadlines, open offers, active coverage, open discovery items, and the balance.
- A source that can't be read, or a balance that isn't known, stays unresolved. It is never treated as clear.
- Each item has an owner and a resolution rule. Only designated roles can resolve an item or record an exception.
- Counsel closes the matter in one transaction that re-checks every blocker and guards against new inserts. There is an explicit path to reopen.
- Closing never deletes files, cancels dates or moves money. The client and its other matters are untouched.

**Done when:** close one of a client's two matters and the other is unchanged; a task added after the preview blocks closing; and a double click makes one transition.

### Built (Dec 25)

- **Calls made:** closing is a page of its own, `/matters/[id]/closing`, reached from the matter's Actions menu, its stage track and the matters board. What's left to settle comes first, each item with a link to where it's dealt with; what's settled is listed under it.
- **Thirteen checks.** Ten are read each time from the product that holds them: open tasks; dates to come, with meetings filed on the matter in Meetings (one whose event is on the matter too counts once), deadlines not done and court orders not approved yet; unsigned agreements; open discovery requests; open offers; what the matter still waits for or promised, with updates to the client that are held for review or didn't go through; documents on their way out, with those sent back for changes; live cover; a legal hold; and work or invoices not settled. Three are asked of a person, because Spector can't know: money held for the client, the closing letter, and the client's original documents. **Until Spector keeps trust balances, held money is never taken as none.**
- **Who does what:** a check is the lead's to settle, a paralegal's too when they lead it, unless a lawyer gives it to someone who can open the matter. Closing, reopening, and saying an item may stay open are for the firm's owner, admins and attorneys who can open the matter in their own right; standing in for a colleague isn't enough.
- **Leaving something open** takes a reason, asked beside the whole list of what it covers. It covers each item as it read then: a task added since, another title, a moved date, new terms or a changed amount is open again. Someone else's private event, and a task or promise about a contact the reader has no access to, is counted and never described: the page says it's for a colleague, not that there's a contact. Billing is only for whoever sees billing. What nobody is left to settle can be left open by a lawyer, under a label that says only that: a private event or a timer of someone who can't open the matter any more, and a task or a promise about a contact nobody left at the firm can open.
- **Closing** reads every check again while it holds the matter and everything the checks are read from, so nothing can be added in between, and two presses close it once. It deletes no file, cancels no date and moves no money. The matter's channel in Messages is archived with it and opens again with it, which Messages does itself (`private.follow_matter`). Reopening takes a reason, puts the work back at its stage and starts a new version of the list.
- **No other way in:** a member's own write (a stage move, a bulk change, the Data API) can't take an open matter to Closed or a closed one back, or change the day a matter opened, which is how Spector knows it was. A matter that was never open is still turned down by its stage. Nor does removing a stage take one there: when an admin sends the stage's matters to Closed, Edit stages says how many were open before and asks for another stage, and one the admin can't open goes to the first stage without a word, as one that can't go to Open does. A matter on hold for a conflicts review counts as one that can't go to Open; before, removing its stage failed.
- **Migration** `20261228000510_closing_a_matter.sql`: `matter_closings` (a version each, with what every check read at that moment), `matter_closing_owners`, `matter_closing_answers` (never edited); `matter_closing`, `answer_closing_check`, `give_closing_check`, `close_matter`, `reopen_matter`, `move_matter` with the refusals `closing` and `reopening`, and `save_pipeline` with the refusal `was_open`.
- **Code:** `lib/closing.ts` (the words), `server/crm/closing.ts`, the page and actions under `matters/[id]/closing`, and `components/crm/matter-closing.tsx`. A matter's tabs have addresses now (`?tab=discovery`).
- **Tests:** `packages/db/test/closing.test.ts`, `matters/[id]/closing/closing.test.ts`, `components/crm/matter-closing.test.tsx`, `components/crm/stage-track.test.tsx`, `components/crm/stage-editor.test.tsx`, `lib/closing.test.ts`, and the browser test `e2e/local-closing.spec.ts`.

## Slice 6: Conflicts when parties change

- When a person or organization is added to a matter after intake, compare it, with its aliases, against the last cleared party set.
- Privately ask the designated conflicts reviewer whether to reopen. The team sees only the hold status.
- The earlier clearance is kept, and the reason for reopening is logged. Nothing clears or withdraws automatically.

**Done when:** a common name, a hidden matter and an unrelated affiliate produce no automatic decision and no leak of restricted names.

## Slice 7: Case theory and intake assumptions

- **Case theory:** a private Theory tab on the matter, holding claimed issues, priorities, assumptions and supporting evidence. An attorney publishes versions, each with a reason, and can compare two.
- A theory change produces a review list: still relevant, reassess, newly important, new work proposed. It never cancels a task or request.
- **Intake assumptions:** an intake checklist where each item is Known, Unknown, Investigable or Confirmed absent, with its origin, the decision it affects, an owner and a follow-up.
- Revisit the assumptions at milestones, showing the original beside the current state. Missing information never rejects a case automatically.

**Done when:** a theory change leaves every open task and deadline in place, and restoring an old theory creates a new entry. An unknown insurance limit, later known, shows both values.

### Built (Dec 22)

- **Calls made:** the Theory is its own page, `/matters/[id]/theory`, opened from a Theory button on the matter's header rather than a tab, so a lawyer can keep it open beside the record. The case theory is readable and writable only by the matter's lawyers (owner, admin or attorney who can open the matter). The intake assumptions are for anyone who can open the matter. A walled matter's page reads "This matter isn't available".
- **Migration** `20261224005610_case_theory.sql`: `case_theory_versions` (issues with priorities, assumptions and evidence as checked JSON, a reason, `restored_from`) and `theory_review_items` (pointers to open tasks and coming deadlines, issues added or dropped, and proposals, each with a verdict), plus `intake_assumptions`, `intake_assumption_revisions` (every change kept, so the original stands beside the current) and `intake_reviews` (a revisit at a milestone). Writes go through `publish_case_theory`, `restore_case_theory`, `mark_theory_review`, `propose_theory_work`, `add_intake_assumption`, `update_intake_assumption` and `revisit_intake_assumptions`. A publish names the version it was based on and is refused if another lawyer published first. Nothing touches a task, deadline or request. RLS on all five tables. Publishing and revisits are audited.
- **Code:** `packages/core/src/theory` (labels and the version diff), `apps/web/src/server/theory.ts`, `apps/web/src/components/theory/theory-screen.tsx`, and the page and actions under `matters/[id]/theory`.
- **Tests:** `packages/db/test/case-theory.test.ts` (versions, the review list, and tasks and deadlines left in place; private to the lawyers, walls still apply; assumptions keep their original, revisits decide nothing), `packages/core/src/theory/theory.test.ts` (compare), and the browser test `e2e/local-case-theory.spec.ts` (Dana publishes, restores version 1 as version 3, and records an unknown insurance limit later known; Priya sees the assumptions but not the theory, and not the walled matter).
- **Left for later:** a verdict's note, and a filter on the review list by verdict.
