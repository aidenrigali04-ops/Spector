# M6: Agreements, the next slices

**Goal:** Finish the Agreements work that's left without live AI: everyone who was copied gets the signed copy, the agreement's chat stays with it, a browser test guards sending and signing, and a signed engagement opens the client's file.

**Read first:** [m6-agreements.md](m6-agreements.md) (Rulings, Built so far) and the Agreements sections of [handoff.md](handoff.md), especially "rules that must not break". Slices 1 to 23 are live (the last is #107). Numbering continues from 23.

## Global constraints

- No live AI and no integrations. No email is ever sent: links are copied from the Outbox.
- A signing link or access code never goes into a chat, a prompt, a log or an export.
- Migrations sort after the newest on `origin/main`. Every new table gets RLS and a test in `packages/db/test/`.
- One PR per slice, from `origin/main`. Run the full gates once per slice. Synthetic data only.

## Slices

| Slice | What you can do at the end | Waits on |
|---|---|---|
| **24. Signed copy for people copied in** | Everyone copied on an agreement gets their own link to the signed copy when the last person signs. **Built:** branch `agreements/slice24-copied-links`, migration `20261224004460` | Nothing |
| **25. A chat that stays with its agreement** | The AI panel's chat comes back on reload, and the chat page links to its agreement. **Built:** branch `agreements/slice25-kept-chat`, migration `20261224012560` | Phase D Slice 1 (both change `conversations`) |
| 26. Send and sign, end to end (built) | A Playwright test sends an agreement and signs it as the client, on the local database | Nothing |
| **27. Open the file after an engagement is signed** | Signing an engagement letter opens one onboarding checklist for the intake owner to confirm. **Built:** branch `agreements/onboarding`, migration `20261224012460` | Slice 24 |
| **30. AI in Agreements** | Spector rewords, writes, checks and fills in a draft, each as a change the lawyer keeps or undoes. In five parts, below. Part 1 is #386, part 2 **built:** branch `agreements/ai-write`, part 3 is #403, part 4 **built:** branch `agreements/ai-improve`, no migrations | The shared AI pattern ([ai-slices.md](ai-slices.md)) |
| **28. Fee tables** | A draft or a template has a table of what the firm charges, with a total. **Built:** branch `agreements/fee-table`, no migration | Nothing |
| **29. A retainer asked for in the agreement** | When the last person signs, the client is asked for the retainer, into trust, and pays it from the page they signed on. **Built:** branch `agreements/retainer-on-signing`, migration `20261228001568` | Slice 28, M5's retainer requests (#356) |

## Slice 24: Signed copy for people copied in

- When the last person signs, give each outside person who was copied a link of their own.
- The link opens the copy made for outsiders, and nothing else. It can never sign, and it never shows the trail, addresses, or who approved or was copied.
- Start from `outsideCopyOn` in `queries.ts`. The completion step of `agreement_sign` reuses each signer's link; a copied person never had one. This touches the newest `agreement_sign`, `agreement_by_token`, `agreement_for_signing`, the Outbox, and the "copies" step in `steps.ts`.
- Decide, and write the decisions in the PR: how long a link lasts, and whether agreements already signed get links.

**Done when:** a copied person's link opens the signed copy only; it can't sign or see the trail; it shows in the Outbox; and a walled colleague sees none of it.

## Slice 25: A chat that stays with its agreement

- Let a conversation belong to an agreement. Reopening the panel brings the chat back. The chat's own page links to the agreement.
- Start from `chatId` in `ai-panel.tsx`, the `conversations` table and its `check_conversation_matter` trigger. Rebase on Phase D Slice 1, which adds a client scope to conversations.
- Losing access to the agreement loses the chat. Decide what happens when the agreement changes matter or is deleted.
- Recorded replies are enough to build and test it.

**Done when:** a reload keeps the chat; Priya can't open a chat whose agreement is behind the Ridgeway wall; and a deleted agreement's chat follows the rule you chose.

**Built (2026-12-24).** A chat asked beside an agreement carries `conversations.agreement_id` ([20261224012560_agreement_chats.sql](../../supabase/migrations/20261224012560_agreement_chats.sql)). [chat.ts](../../apps/web/src/server/agreements/chat.ts) reads the reader's latest one as the agreement opens, and the panel goes on from there.

**Calls made where the plan is silent:**
- *Whose chat comes back:* the reader's own latest chat on the agreement. A colleague's never shows in the panel, even when it's shared; it's in Chats, as any shared chat is.
- *New chat* in the panel's header starts over. The one before stays in Chats, and the newest is what comes back next time. An archived chat isn't brought back.
- *Where it's filed:* where the agreement is: on its matter, or on its client while it has no matter. When the agreement is filed under a matter later, or its client is merged into another, its chats go with it. When it comes off a matter it was filed on by mistake, they come off too, except those of someone who can't open that matter now: what they were told there was the matter's, so those stay on it as ordinary chats. It can't be moved to another agreement.
- *Who can read it:* the chat's own rule, and only while they can read the agreement. This holds for its owner and for anyone it's shared with.
- *A deleted agreement:* in the trash it takes its chats with it, and restoring it brings them back. Deleting it for good deletes them.
- *The chat's own page* shows the agreement before the chat's title. The link opens the agreement with the panel beside it. What's asked in one place shows in the other.
- *If the chat can't be read,* the agreement still opens, with an empty panel.

**Tests:** `packages/db/test/agreement-chats.test.ts`, `ai-panel.test.tsx`, `use-chat.test.tsx`, `chat-routes.test.ts`, `chat.test.ts` in `apps/web/src/server/agreements`, and `e2e/local-agreements-chat.spec.ts`, on recorded replies.

## Slice 26: Send and sign, end to end

- One Playwright test on the local database, the way the Docs tests run. As Dana: open the Bellhaven letter, approve, send with "Sign it yourself first" off, copy the link from the Outbox. In a fresh context: open the link, sign as the client. Back as Dana: the agreement is completed and the signed copy opens.
- Add a second run where Dana signs first, and check that the client's link appears only after that.

**Done when:** both runs pass with axe clean, and the test runs in the `e2e` project.

**Built (2026-12-20):** [local-agreements-sign.spec.ts](../../apps/web/e2e/local-agreements-sign.spec.ts). There's no Playwright project called `e2e`: the test runs with the other local-mode specs in the `docs` project, `pnpm e2e:docs`, because main's `pnpm e2e` project needs the Supabase stack. The second run duplicates the seeded letter, so the two runs don't depend on each other. Axe found three places where the signed and signing pages read `text-faint` as body text, and a signed agreement's scrolling page that the keyboard couldn't reach. Both are fixed.

## Slice 27: Open the file after an engagement is signed

- On the first move to completed, check that the agreement is an engagement, using the template revision and the firm's setting. Resolve its matter. An engagement with no matter goes to an intake queue, where a person picks or creates the matter.
- Open one versioned onboarding checklist per engagement revision and matter. The firm sets the checklist by practice and engagement type. Match existing tasks by checklist key, so existing work is linked, not duplicated.
- Conflict clearance and assigned staff are required. An intake owner confirms the matter's stage change and each assignment separately. Each dated task appears on its owner's Calendar.
- A declined, expired or superseded agreement takes a follow-up path instead. Muting a notification doesn't change anything.
- No AI: matching is by rule.

**Done when:** replaying the signed event creates nothing new; one checklist exists, with an existing task linked rather than copied; and missing conflict clearance blocks activation.

**Built (2026-12-25).** The database opens the checklist as the engagement completes ([20261224012460_engagement_onboarding.sql](../../supabase/migrations/20261224012460_engagement_onboarding.sql)); [onboarding.ts](../../apps/web/src/server/agreements/onboarding.ts) reads it.

**Calls made where the plan is silent:**
- *Where it shows:* "After signing", above Agreements on the matter's record. It stays until the matter is open and every step is done.
- *What counts as an engagement:* an agreement made from a template in one of the firm's engagement categories (an engagement letter, by default). The category is kept on the agreement, so it still counts after the firm deletes the template.
- *The intake queue* is "Signed, needs a matter" on Agreements' home. Filing marks the matter's engagement signed, so it's for the people the database already lets do that: attorneys, admins and owners. Owners and admins see every one they can read; an attorney sees those they wrote, sent or confirm. They pick one of the client's matters or create one there, and the agreement itself is filed under it: until now an agreement always stayed where it was made. What was signed doesn't change, and the firm's audit log says who filed it.
- *No matter is picked for them,* though the client has only one they can see. The letter may be for a matter behind a wall, so the queue says who wrote it, and that whoever sent it can file it too. It never says such a matter exists.
- *Filed on the wrong matter,* it comes off again: Undo straight away, or "Take it off its matter" on the agreement later. The steps nobody finished go, the matter says of its engagement what it said before, and the letter waits again. A matter that has opened since stays open, with no signed engagement. While another letter is on that matter, the steps and the signature are that one's, and go when the last one comes off. It only comes off the matter the person saw it on, so a page that's out of date can't undo a correction. An engagement written for its matter stays there.
- *Who owns intake* is asked each time, so it follows a new lead and someone leaving. The first of these who can read the matter: whoever the firm names, the matter's lead, the agreement's owner, whoever sent it, a lead on the matter's team, an owner of the firm. While there's no matter, it's the first who may file it. A paralegal can own intake: they confirm people and open matters, and the letters with no matter wait for the others.
- *Who's confirmed:* whoever leads the matter and is on its team now, not when it was signed. Someone put on the team later has a step, and someone taken off has none. Confirming a lead who isn't on the team adds them, but only when the person confirming could add them there themselves; otherwise it's refused.
- *Opening the matter* goes through `move_matter`, as the board does, so the stage's own rules hold. When Open still needs something (fee terms, say), the same dialog the stage track uses asks for it. Someone who can't change the matter is told what it needs.
- *Conflicts on hold* count as not cleared: a party who joins after clearing stops the matter opening until the reviewer decides.
- *A matter that's already open* has nothing to open, so its checklist is confirmed instead. *A closed one* shows no checklist; reopened, it has it back.
- *A template that's deleted* leaves its checklist, for the agreements already made from it. The settings page says so, and an admin deletes it when it's no longer needed.
- *A deleted matter's engagement* stays with it, behind its wall, and comes back when the matter is restored. It never goes to the intake queue.
- *A declined, expired or voided engagement* gives its owner one task per sending, due the next day, and says so on the matter until it's done. Sending the engagement again completes it. It's behind the matter's wall, like the agreement.
- *A step's key* is made from its first title and kept when it's reworded. A second engagement on the same matter links the first one's tasks. Nothing on screen gives an existing task a key.
- *Failing to open a checklist never undoes a signature:* it's logged, and `private.agreement_onboard` can be run again.

**Also fixed:**
- After "Send and sign", the links to pass on didn't open by themselves unless the page had been reloaded.
- Merging two clients now takes the merged client's agreements to the kept one, with any left behind by an earlier merge.

**Left:** the checklist would read better at the top of the matter's Overview, which is M1's page. The steps can't be reordered in Settings except by removing and adding them.

**Tests:** `packages/db/test/engagement-onboarding.test.ts`, `onboarding.test.ts` in core and in `apps/web/src/server/agreements`, `record-agreements.test.tsx`, `desk-intake.test.tsx`, `agreement-page.test.tsx`, `onboarding-settings.test.tsx`, and `e2e/local-agreements-onboarding.spec.ts`. What's parked is in [OPEN-ITEMS](../OPEN-ITEMS.md), "From M6, Slice 27".

## Slice 28: Fee tables

- **What it is:** a block of the agreement's text, put in with Fees on the toolbar and changed with Edit fees. Each row is a service, how it's charged (a flat fee, by the hour, or so many at a price each), its price, and what's included. It stands on its own, never inside a list.
- **Where the arithmetic is:** `packages/core/src/agreements/fee-table.ts`, on Invoicing's `lineAmountCents` and `formatMoney`. Amounts and the total are worked out each time the table is drawn, from its rows. They're never saved, and an amount sent by the browser is dropped.
- **The total leaves out work by the hour,** and says so under it. A table that's all by the hour has no total.
- **A price can be left for later.** The table marks it, "What's left" lists it, and the agreement can't be sent until it's there. The server checks this (`feeTableGaps` in `sendAgreementOn`), and since Slice 29 so does the database (`private.agreement_fees_ready`), in the same words.
- **Variables work in it:** `[Matter.Name]` or `{{Matter.Name}}` in a row's words is found, filled and asked for with the text's own.
- **Once it's sent it never changes:** its rows are part of the text, which the database locks. The signing page and the signed copy draw the same rows.
- **It goes everywhere the text goes:** templates, saved clauses, the chat's markup (`[[fees]]`, then a row a line), and Docs, where it becomes a plain table.
- **Nothing is cut to fit.** A table with more than 30 services, or words that are too long, is refused with the reason, so no fee or term goes missing unseen.
- **It sets no rates.** A signed table doesn't fill in the matter's rate or fee terms in Invoicing.

## Slice 29: A retainer asked for in the agreement

- **What it is:** a switch in the Send dialog, off unless the sender turns it on: an amount, and how many days after signing it's due. The amount starts as `Fee.Retainer` has it, and the dialog says so when the two differ.
- **Who can ask:** a lawyer who sees the matter's billing and can work on it. The agreement has to be on an open matter, with someone outside the firm signing as the client (`client`, or `client_2` for a second one). A guarantor or the other side is never asked.
- **When it's asked:** the database makes the request as the last person signs (`private.agreement_ask_retainer`), due that many days from then. It's one of Invoicing's own requests (Slice 5c), with the agreement's id as its key, so there's never a second one. It's in the name of whoever set it up, whoever signs last. All of it goes into trust.
- **Where the client sees it:** on the signing page before they sign, and there again once everyone has signed, with "Pay the retainer". It's emailed too where email is on. On the firm's own device, signing in person, there's no button: the host has the link.
- **It never stops a signature.** If whoever set it up has left, no longer does billing or can't work on the matter, or the matter is closed, the agreement still completes. The agreement's page says why the client wasn't asked, with "Ask for it now" for anyone who can bill on the matter. Whoever set it up is told, with whoever else does the matter's billing when they can't ask themselves, and the firm's owners when nobody else is left to tell. The notice has no amount, and names the agreement and its matter only for someone who can open them.
- **Sent again, it's asked again:** reverted to a draft, the dialog starts from what was asked before. Each sending sets it or clears it, and nothing changes it once it's out.
- **One rule for asking:** `private.retainer_ask_as` holds what `public.retainer_ask` did after its own checks, for the member there and for the agreement here.
- **Not here:** bulk send asks for no retainers, and a template doesn't keep one.

**Tests:** `packages/db/test/agreement-retainers.test.ts`, `retainers.test.ts` in `apps/web/src/server/agreements`, `retainers.test.tsx` in `apps/web/src/components/agreements`, and `e2e/local-signing-retainer.spec.ts`.

## Slice 30: AI in Agreements

What it does and never does is the owner's list under "AI slices" in [handoff.md](handoff.md). Asking about an agreement and summing it up are chat's, in the panel beside it (Slice 25). The parts, a pull request each:

1. ✅ **Reword what's selected** (#386, switch `agreements-reword`): below.
2. ✅ **Write or add a clause,** the firm's own word for word where it has one (switch `agreements-write`): below.
3. ✅ **Spelling and grammar,** as in Docs (switch `agreements-proofread`): below.
4. ✅ **Improve it:** undefined terms, dates and amounts that disagree, broken cross-references, and clauses the template has that this one lacks, each with a change to make or undo (switch `agreements-improve`): below.
5. ✅ **Fill it in** from the client, the matter and their records, after Docs' Smart fill (switch `agreements-fill`): below.
6. ✅ **A whole agreement from words,** from the firm's template first (switch `agreements-draft`): below.

**The rules every part keeps:**

- **Drafts only.** The server refuses to read an agreement that was sent, or one somebody was only given to look at.
- **Never a signature,** initials, the date someone signs, a signer's own field, the consent to sign electronically, an access code, an approval or a send. A signer's field reads to Spector as what it is ("[Signature, for Jordan Pike to fill in]"), and it stays where it was.
- **Two ways a change goes in, and no third.** One used in the open editor is the lawyer's own edit: it's saved by the editor's save (`saveAgreementBody`), which refuses a sent agreement and a save over someone's newer one, and ends an approval of the words before. One made without the editor goes through `runAgreementAction`, as a button's does.
- **The client reads it.** The records it's written from are read with `clientReads` (`firmRecords`): the client's own, and of those only what they may see. A prompt says so too, but what may not go in is never read.

### Part 1: Reword what's selected

- **Where:** select words in a draft, then the button beside them, or Reword on the toolbar (the keyboard's way, and a phone's). In one of six ways, or in one's own words, and changed again until it's right.
- **"Use it" is an edit,** not a suggestion: an agreement has no suggestions. Only the words that change are touched, and one undo takes it back. When the text changed meanwhile, nothing goes in, and the words stay in the card to copy.
- **What it reads:** the agreement as last saved, each value where the text has its variable, and what its fee tables say. For one's own words, the client's records too. A document brought in with @ is read if it's that client's, and the card says that it was.
- **Values and fields are kept.** A reword that loses one, or moves it, isn't shown (`checkRewrite`). Figures it added or dropped are listed, and what nothing on file gives is a marked blank ("[NEEDED: the retainer]").
- **A marked blank stops a send,** from the page, in bulk or from chat (`blanksLeft` in `packages/core/src/agreements/blanks.ts`). So does an empty value or a signer's field that was written out as words, just as Spector reads it ("[Hourly rate]", "[Initials, for Jordan Pike to fill in]"). Other brackets don't: "[sic]", "[Exhibit A]", or "[date]" in a form that's attached. What's left to do names it, and its button selects it in the text.
- **"More protective"** is of the side the firm drafts for: the firm itself in an engagement letter, never by taking a right from the client or limiting what the firm answers to them for.

**Where the code is:** `packages/core/src/agreements/readable.ts` (an agreement as Docs' readers read it), `packages/brain/src/features/agreements/reword.ts`, `server/agreements/reading.ts` and `records.ts`, `components/agreements/reword-at.ts` and `reword-card.tsx`. The card is Docs' own (`components/docs/selection-spector.tsx`).

**Tests:** `reword-route.test.ts` in `apps/web/src/server/agreements` (the route, and the three rules of the save), `reword-at.test.ts` and `reword-card.test.tsx` in `apps/web/src/components/agreements`, `records.test.ts` in `apps/web/src/server/ai`, eleven constructed cases (`features/agreements-reword.jsonl`), and `e2e/local-spector-agreement.spec.ts`.

### Part 2: Write or add a clause

- **Where:** the toolbar's Spector menu ("Write a clause…"), and the clause library beside the draft: "Write a clause with Spector", or "Write one with Spector" when a search finds nothing, which asks for what was searched.
- **The library first.** Spector is given the library's clauses nearest to what was asked, the firm's own ahead of the starters, each by a number. When one fits as it stands, that clause is what goes in: its own content, with its variables and fields, as if it had been picked from the list. The model's copy of it is never used. The card says whose it is, word for word, and what was asked for that it doesn't say. The library goes by clients' AI choices (`textsNamingWhoDeclinedAi`).
- **A clause that nearly fits is written from,** and the card says which one. The "word for word" line goes once anything is changed. "Write a new one" sets the library's aside.
- **A clause is never looked up by a name the model gives.** One that wasn't offered is no clause at all.
- **What only stands for something else never goes in as words.** Spector reads an empty value as its name in brackets, and a signer's field as what it is. In text written from a clause, that value goes in as the variable itself, and so does one that's filled in, where the clause has it. A field's words are taken out, and the card names what the clause has that the text doesn't (a field, a fee table), since only a person places those.
- **A change goes on from the clause it started from.** The card sends its id, the server reads it again as that person, and what the clause says isn't listed as something to check.
- **A clause too long to send back** (over 40 paragraphs) can be used as it is. The card says to select the part to change once it's in.
- **Where it goes:** after the paragraph the caret is in, or after its section when it brings a heading, which is made like the others' (a heading, or bold words that open the paragraph). Never among the signatures or after them. "Use it" is the lawyer's own edit, and one undo takes it back.
- **What nothing on file gives is a marked blank,** and stops a send, as in part 1. A line to sign on isn't written: the card says that signatures are placed from the Fields tab.

**Where the code is:** `packages/brain/src/features/agreements/write.ts`, `packages/core/src/agreements/written.ts` (a clause's lines, and what's written as an agreement's blocks) and `stand-ins.ts` (what a value and a field read as, and back), `server/agreements/clauses-to-offer.ts`, `app/api/agreements/[id]/write/route.ts`, `components/agreements/write-at.ts` and `write-card.tsx`. The card is Docs' own (`components/docs/help-me-write.tsx`).

**Tests:** `write-route.test.ts` in `apps/web/src/server/agreements`, `write-at.test.ts` and `write-card.test.tsx` in `apps/web/src/components/agreements`, `write.test.ts` in the brain, `written.test.ts` in core, twelve constructed cases (`features/agreements-write.jsonl`), and `e2e/local-spector-agreement.spec.ts`.

### Part 3: Spelling and grammar

- **Where:** "Proofread it" on the toolbar's Spector menu, in Spector's panel, or asked there in words ("fix the typos"). The list stands beside the text, in the panel (`check-text.tsx`), which is where part 4's findings go too.
- **It's Docs' proofread,** with its rules (`packages/brain/src/features/docs/proofread.ts`): code leaves out a fix that touches a figure, a date, a citation, quoted words, a blank or a name on file. "Fix all" makes only the plain ones. One that could change what the agreement says, or is on what may be a name, is listed apart and made by itself.
- **Values and signers' fields are kept.** The model sees a value where the text has its variable, and can't change either. A fee table isn't checked, and the list says so.
- **A long draft is read a part at a time.** What was found stays while the rest is read, or when it can't be, and the rest goes on from where it was, whatever was changed above it.
- **A fix is the lawyer's own edit,** made in the open editor and saved by its save. Undone, it's there to make again. In Preview, and once somebody else has changed the draft, nothing can be fixed, and the panel says why.

**Where the code is:** `app/api/agreements/[id]/proofread/route.ts`, `components/agreements/check-text.tsx`, and Docs' list (`components/docs/proofread.tsx`, `proof-fixes.ts`), which takes how the text reads (`reads`), since an agreement's variables don't carry their values.

**Tests:** `proofread-route.test.ts` in `apps/web/src/server/agreements`, `check-text.test.tsx` and `draft-tools.test.tsx` in `apps/web/src/components/agreements`, eight constructed cases (`features/agreements-proofread.jsonl`), and `e2e/local-spector-agreement.spec.ts`.

### Part 4: Improve it

- **Where:** "Improve it" on the toolbar's Spector menu, in Spector's panel, or asked there in words ("find the loose ends", "check the cross-references"). The list stands in the panel, above the proofread's.
- **What it finds:** a term with capitals that nobody defined, amounts, dates and times that should match and don't, a reference to a section or an exhibit that isn't there, and sections of its template that it has nothing like.
- **Code finds what code can.** It lists the references that lead nowhere (not another document's, nor a law's), the template's sections that aren't here, and "thirty (60)". The model says which of those matter, which terms are loose, and which two passages say one thing two ways. Its words are looked up in the draft before anything is listed, and a pair that agrees after all is dropped (the comparing is Docs' record check's).
- **Each has a change to make and to undo,** from the same row. Two amounts that disagree have one for either way: which is right is the lawyer's to say. One that would lose a date's year, or that code can't tell is the right figure to change, isn't offered. A term meant as another is changed everywhere at once, but for longer names it's part of ("Customer Records Act"). One with no change of its own can be shown in the text, or, for a term, have its definition written (part 2's card).
- **A change stands only while what it was copied from does.** Once the other place no longer says that amount, by hand, by another change in the list or in its variable, or the section it points to has another number, it isn't offered, and the row says the words have changed.
- **A section comes from the template,** as its own content with its variables and fields, after the section it follows there. Where sections are numbered it takes the next number, so no other section's number changes. A part of a section goes inside it, and an exhibit after the signatures. It's read first, and nothing of it is the model's. What its words say of its own numbers goes with it, and a reference of the template's to another section is named to check. Undone, what was numbered after it goes back.
- **It reads the draft, its template and the names on file for it** (so no fix touches a name), and no other records. An agreement made without a template says so. The template's sections go by clients' AI choices, and any section that wasn't compared is named, in the same words whatever the reason.
- **It never says that the agreement is sound:** what was checked is listed under it, and that it isn't a legal review.
- **A change is the lawyer's own edit,** made in the open editor and saved by its save, as a proofread's is.

**Where the code is:** `packages/core/src/agreements/improve.ts` (what code finds, and the changes), `packages/brain/src/features/agreements/improve.ts`, `app/api/agreements/[id]/improve/route.ts`, `components/agreements/improve-draft.tsx`, `improve-at.ts` and `draft-check.ts` (what this and the proofread share).

**Tests:** `improve-route.test.ts` in `apps/web/src/server/agreements`, `improve-draft.test.tsx` in `apps/web/src/components/agreements`, `improve.test.ts` in core and the brain, twelve constructed cases (`features/agreements-improve.jsonl`), and `e2e/local-spector-agreement.spec.ts`.

### Part 5: Fill it in

- **Where:** "Fill in the blanks" on the toolbar's Spector menu, in Spector's panel, or asked there in words ("fill in what's missing"). The list is Docs' Smart fill's, in the panel.
- **What a blank is:** a variable with no value, a "[NEEDED: …]" and a line to write on. A variable is listed once, with every place it's in, a fee table's rows too. A signer's field is never one: they're counted, and left. A date variable where people sign, or one named for a signature, is listed for the lawyer to fill by hand, and nothing is looked up for it.
- **Where a value comes from, in this order.** The client's page, the matter's, the draft's own recipients and the firm's rates answer with no model, and use none of the day's questions. For the rest, the model says which of the client's records answers which blank, and code copies the value out of it. Each value is shown with its record or with whose it is ("Sam Reyes's rate for this matter").
- **When records differ, the lawyer picks.** That goes for two records, and for who signs here and the first person on the client's page. A blank nothing on file answers stays blank, and is listed.
- **Whose terms they are:** what another agreement or an invoice charged for other work isn't what this one charges. The prompt says so, and cases check it.
- **What it reads:** the client's records as the client may be told them (`clientReads`), and those of the matter first. A rate is read as the person asking: one they may not see isn't there.
- **Nothing goes in until it's pressed,** one at a time or with "Fill all". A variable is set by its action (`set_agreement_variables`), only while it's still empty, and Undo puts back what was there, only while it still has what Spector put in. A blank in the text is the lawyer's edit in the open editor, undone as any edit is.

**Where the code is:** `packages/core/src/agreements/blanks.ts` (`draftBlanks`), `packages/brain/src/features/agreements/fill.ts`, `app/api/agreements/[id]/fill/route.ts`, `server/agreements/fill.ts` (what takes no model), `components/agreements/fill-draft.tsx`, and Docs' `components/docs/blank-fills.tsx` and `blank-spots.ts`, which take a host's own variables.

**Tests:** `fill-route.test.ts` in `apps/web/src/server/agreements`, `fill-draft.test.tsx` in `apps/web/src/components/agreements`, `blanks.test.ts` in core, `fill.test.ts` in the brain, thirteen constructed cases (`features/agreements-fill.jsonl`), and `e2e/local-spector-agreement.spec.ts`.

### Part 6: Make one from words

- **Where:** "Describe it", over the templates in New agreement, wherever that's opened from. The lawyer says what they need and whose it is.
- **The template is the lawyer's pick.** Spector names the closest, and says no more of it than that, never that it fits. "Use another" and "None of these" are beside it. Nothing is made until Create, which makes the draft from that template word for word, by the action a template picked by hand goes by (`create_agreement`).
- **One call, for the plan** (two, when the closest wasn't sent whole: each template goes whole when there's room for all of them, and else the closest is read in full before anything is said of it). It sorts what was asked for: the template says it, says otherwise, or doesn't have it. Nothing is written then. What's to add or change is listed beside the draft, in Spector's panel, and each is written when it's pressed, by part 2's card or part 1's, and read before it goes in. The list says which came word for word from the clause library and which is in Spector's words.
- **What it says of the template is checked by code.** "The template says it" becomes "says otherwise" when the section doesn't have the lawyer's figure (30% isn't 30 days) or length of time ("one and a half years" and "one year and six months" are 18 months, and neither is one year; "two to five years" is not two, nor five), or a name or a place of theirs: another state, county or court. The client's, the firm's, the matter's and their people's names don't count. A template past 80,000 characters is read only in part: the plan and the list beside the draft both say so, and to look in the rest.
- **What they want left out is looked for in the whole template.** A section that has it is one to change. When none does, Spector says only that it didn't find it: code looks for the lawyer's own words, and a template may say it in others.
- **Nothing asked for is dropped quietly.** Code compares the request with the plan, and what's in neither is listed as not placed, and on the draft's list. That holds for words the plan has as the kind of agreement or as who signs: only what does say that is taken for it (`asked.ts`).
- **Figures, dates and names go in as they were typed,** in the template's own blanks and shown first, or as part of what a clause is written from. A figure, a law or a place of the model's own is dropped. What's still blank is for part 5.
- **Who signs is the lawyer's to set.** What they said of it is shown, and nothing is done with it.
- **What it reads:** the firm's templates, its own first, and the request. No record, note or earlier agreement. A template that names a client who declined AI use is left out, and a request that names one isn't read (`clientInDraftWhoDeclinedAi`).
- **With no template,** it starts from a blank page. What was asked for stands among the sections that kind of agreement needs, each marked as one Spector suggests.
- **The list is kept in the browser's tab,** until it's put away, the tab is closed or they sign out. The agreement has only what the lawyer put in it.

**Where the code is:** `packages/core/src/agreements/plan.ts` and `asked.ts`, `packages/brain/src/features/agreements/plan.ts`, `app/api/agreements/draft/route.ts`, `server/agreements/plan.ts`, and in `components/agreements`: `describe-agreement.tsx` (the dialog's step), `plan-draft.tsx` and `plan-rows.ts` (the list beside the draft).

**Tests:** `plan-route.test.ts` in `apps/web/src/server/agreements`, `describe-agreement.test.tsx` and `plan-draft.test.tsx` in `apps/web/src/components/agreements`, `plan.test.ts` in core and in the brain, `asked.test.ts` in core, twelve constructed cases (`features/agreements-draft.jsonl`), and `e2e/local-spector-agreement.spec.ts`.
