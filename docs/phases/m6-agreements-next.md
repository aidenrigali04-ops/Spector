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
| **24. Signed copy for people copied in** (built) | Everyone copied on an agreement gets their own link to the signed copy when the last person signs | Nothing |
| 25. A chat that stays with its agreement | The AI panel's chat comes back on reload, and the chat page links to its agreement | Phase D Slice 1 (both change `conversations`) |
| 26. Send and sign, end to end (built) | A Playwright test sends an agreement and signs it as the client, on the local database | Nothing |
| 27. Open the file after an engagement is signed | Signing an engagement letter opens one onboarding checklist for the intake owner to confirm | Slice 24 |
| Later: AI edits you keep or undo | Waits on live AI and the owner's yes to paid runs | |
| Later: fee tables and payments | Waits on M5 Invoicing | |

## Slice 24: Signed copy for people copied in

- When the last person signs, give each outside person who was copied a link of their own.
- The link opens the copy made for outsiders, and nothing else. It can never sign, and it never shows the trail, addresses, or who approved or was copied.
- Start from `outsideCopyOn` in `queries.ts`. The completion step of `agreement_sign` reuses each signer's link; a copied person never had one. This touches the newest `agreement_sign`, `agreement_by_token`, `agreement_for_signing`, the Outbox, and the "copies" step in `steps.ts`.
- Decide, and write the decisions in the PR: how long a link lasts, and whether agreements already signed get links.

**Done when:** a copied person's link opens the signed copy only; it can't sign or see the trail; it shows in the Outbox; and a walled colleague sees none of it.

**Built (2026-12-20):** migration `20261224003700_agreement_copied_links.sql`, tested in `packages/db/test/agreement-copied-links.test.ts`. When the last person signs, each person outside the firm who was copied gets a link of their own, in the Outbox with the other completed copies. It opens the copy for outsiders and nothing else: it can't sign (`signing_copy_only`), decline or mark the agreement viewed, and the page lists only who signed, with no addresses, no trail, and nobody else who was copied. A colleague who was copied keeps a notice without a link, as before, and opens the agreement in Spector. Decisions:
- **How long a link lasts:** as long as a signer's link does, for as long as the agreement is kept. Deleting the agreement closes it. A completed agreement can't be reverted, so nothing else changes it.
- **Agreements already signed:** they don't get links. Their copied people were told to attach the copy, and minting links for old agreements would put new links in the Outbox that nobody asked for.

## Slice 25: A chat that stays with its agreement

- Let a conversation belong to an agreement. Reopening the panel brings the chat back. The chat's own page links to the agreement.
- Start from `chatId` in `ai-panel.tsx`, the `conversations` table and its `check_conversation_matter` trigger. Rebase on Phase D Slice 1, which adds a client scope to conversations.
- Losing access to the agreement loses the chat. Decide what happens when the agreement changes matter or is deleted.
- Recorded replies are enough to build and test it.

**Done when:** a reload keeps the chat; Priya can't open a chat whose agreement is behind the Ridgeway wall; and a deleted agreement's chat follows the rule you chose.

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
