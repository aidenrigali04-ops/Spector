# M5: Invoicing (Stripe) build brief

> **For agentic workers:** use superpowers:executing-plans (or superpowers:subagent-driven-development with few agents) to build this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Invoicing becomes the firm's Stripe Invoicing, screen for screen: the invoices list under status tabs, the full-page editor with a live preview, the invoice's page with its timeline, and the page where a client pays. Under it go the parts law firms need and Stripe lacks: time, expenses and rates feeding each draft, review and approval by the responsible attorney, and trust kept apart from earned fees.

**Architecture:** New migrations add billing settings, rates, timers, time entries, expenses, invoices with lines, recipients and events, a number counter, payments, refunds, credit notes, client credits and tax rates, each with RLS and a PGlite test. Money is visible only to owners, admins, billing and attorneys; paralegals and staff see their own time and expenses (`private.can_see_billing()`). Every state change goes through a SQL function (`invoice_finalize`, `invoice_void`, `payment_record`…) that enforces the allowed transitions and writes `invoice_events` and `audit_events`. Pure logic (cents, rounding, totals, discounts, tax, due dates and past due in the firm's time zone, durations, the index query) lives in `@spector/core/billing` with Vitest tests. Payments go through a `PaymentProvider` interface (server-only) with a simulated provider shaped like Stripe's PaymentIntents and events, and an idempotency key on every call; a real processor replaces it at go-live. Pages are server components under `/invoices`; the editor, preview and pay page are client components in `apps/web/src/components/billing/`.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, Supabase (Postgres 17, PostgREST, Storage), `@react-pdf/renderer` for the invoice PDF (one template, rendered in the browser for the preview and on the server when an invoice is finalized), React Email with `nodemailer` to the local Mailpit, Vitest, PGlite, and Playwright with axe.

**Spec:** the [Invoicing (Stripe) blueprint](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL#5b71dc3b-1821) in the Product Development Plan, the plan's Invoicing section under Clients, and the row this module adds to `docs/PLAN.md` §6: "Log a week of work on a matter, turn it into an invoice its attorney approves, send it, and take a test payment on the pay page." The blueprint's Small list is the bar for acceptance.

## Global constraints

Everything in Start here applies. On top of it:

- **Stripe's screens in Stripe's places, in Spector's look.** Module tabs Invoices, Time, Expenses, Payments and Overview, each added when its slice lands. The module opens on Invoices; for paralegals and staff it opens on their Time. Reuse Clients' index table, filters, pagination and column editor.
- **Money is whole cents.** `bigint` cents in the database, integers in TypeScript, USD only, never floating point. Each line rounds once, half away from zero, and totals add rounded lines. Hours derive from recorded minutes by the firm's increment (0.1 hour, rounded up, by default).
- **Who sees money.** Owners, admins, billing and attorneys see invoices, payments and rates; paralegals and staff see only their own time and expenses. Every policy reads through `private.can_see_billing()`, and approval through `private.can_approve(invoice_id)` (the matter's lead attorney, an admin or the owner), so Phase 1's matter access changes one place.
- **A finalized invoice is fixed.** A trigger refuses any change to a finalized invoice's lines, amounts, client or matter, whoever asks, the service role included. Only the state-change functions move it, and the time entries and expenses on it lock with it.
- **Gap-free numbers,** assigned at finalization from one counter row per firm and year: `HO-2026-0001`, the prefix from billing settings. Drafts have no number.
- **Nothing leaves without approval.** A draft can't be sent until its attorney approves it (a firm setting, on by default); reminders follow a schedule an admin sets; anything Spector drafts for a client waits for a lawyer.
- **Test mode, plainly.** Every surface that takes or shows a payment says Test mode while the processor is simulated. The pay form accepts only the listed test card numbers and never stores card data; at go-live the real processor's hosted fields replace it, so Spector never handles card numbers.
- **The pay link is a capability.** `/pay/<token>` sits outside the signed-in app: 32 random bytes per invoice, readable only through a function that returns that one invoice's client-facing fields, rate-limited, and showing Paid or Void once it can no longer be paid.
- **Mail lands in Mailpit.** Turn on `[inbucket] smtp_port` in this checkout's `config.toml` (54355) and send through it locally.
- **Dates in the firm's time zone:** entry dates, due dates, and past due from the firm's midnight.
- **Everything is on the record.** Every state change writes `invoice_events` (the invoice's timeline) and `audit_events`.

## Review focus

The reviewer checks these first. Each is pinned by tests named in the tasks.

1. **Money math:** 0.1 hour at $333.33, a one-third discount, three lines that each round, a $0.005 tax result, a 100% discount, a $0.00 invoice, the largest amount a client could owe. Totals always equal the sum of the rounded lines shown, to the cent. Pinned by `invoiceTotals` tests in Task 1 and the matching SQL in Task 2.
2. **Double actions:** a double-click on Finalize, two tabs finalizing the same draft, a retried payment. One number is used, one email goes out, one charge is taken. Pinned by the `invoice_finalize` tests in Task 2, idempotency tests in Slice 3, and the e2e in Task 5.
3. **Changing what was sent:** a finalized invoice's lines, amounts, client or matter can't change through the app, the API, RLS or the service role, and its time entries lock with it. Pinned in Task 2.
4. **Numbers:** gap-free and unique per firm and year, even when two people finalize at once; a voided invoice keeps its number. Pinned in Task 2 and by the concurrency e2e in Task 5.
5. **Who sees money:** a paralegal or staff member reads no invoice, rate, payment or colleague's time through any table, view or function. Pinned in Task 2, and again in Slices 2 and 3 as those tables arrive.
6. **The pay link:** a guessed token, another firm's token, a token for a void or paid invoice, and an amount altered in the request. The server takes the amount from the invoice, and the page shows only that invoice. Pinned in Slice 3.
7. **The firm's time zone:** "Net 30" counts the firm's days; Past due turns at the firm's midnight; an entry at 11:30 pm New York time belongs to that day. Pinned by `dueDate` and `isPastDue` tests in Task 1.

## Slices

M5 is extra-large and ships in seven slices. Each ends with working software, green tests and a local commit. Slice 1 is written task by task below; the rest are outlined and get their tasks when they start.

| Slice | What you can do at the end |
| --- | --- |
| **1. The invoices list and the editor** | Open Invoices in the seeded firm and work Stripe's list: status tabs with counts and totals, search, filters, columns and keys. Create a draft in the full-page editor with a live preview of the PDF; finalize it with a gap-free number; open any invoice's page with its lines and timeline; void it or mark it uncollectible |
| 2. Time, expenses and rates | Run the timer from the top bar; log time on the Time page; add expenses with receipts; set rates with client and matter overrides; approve entries; see a matter's unbilled work; add it to a draft in one click; review the draft (write down, no charge, move) and have the attorney approve it |
| 3. Sending and getting paid | Send by email with the PDF and pay link, previewed in the editor's Email and Payment page tabs; pay on the pay page with a test card or a bank transfer; get receipts; record a check, wire, cash or transfer from trust, in full or in part; reminders on the firm's schedule; Past due; the Payments tab; the simulated clock |
| 4. Corrections | Issue credit notes (reduce what's owed, refund, or credit the client), refund payments, revise a sent invoice, handle a simulated dispute, and apply a client's credit to the next invoice |
| 5. Billing across the firm | Billing runs; Overview with the aging chart, collected, unbilled work and realization; Clients' Due column, Billing card and overdue invoices under Needs attention; matter budgets; retainer requests into trust; CSV, Excel and LEDES exports; billing settings |
| 6. AI in Invoicing | Time suggestions with narratives, narrative cleanup, the pre-bill check, invoice from words, collections drafts and billing answers in the chat, each through the gateway |
| 7. Acceptance | The side-by-side review against Stripe, a screen-reader pass, the phone layout, and the acceptance list as Playwright tests |

## Calls made where the blueprint is silent

- **The list comes before time.** Slice 1 builds Stripe's list and editor with lines typed in, so the module's working surface exists from the first slice. Seeded invoices carry their time lines' date, timekeeper, hours and rate as line fields; Slice 2's seed adds the time entries behind them and links them.
- **One matter per invoice.** Stripe bills a customer; law firms bill a matter. Every invoice has a client and one of its matters. A combined invoice across matters waits until someone asks for it.
- **Bill to comes from the matter.** The matter's billing contacts first, then the client's people with the billing contact role, then the client's own email. Editable on the draft, and copied onto the invoice when it's finalized.
- **Stripe's statuses, stored; the rest derived.** Stored: draft, open, paid, void, uncollectible. Derived and never stored: Past due and Partially paid. Approval is its own field on a draft: not required, waiting or approved.
- **Finalize now, Send in Slice 3.** With no mail until Slice 3, Slice 1's main button is Finalize invoice. Slice 3 makes it Send invoice, with Finalize without sending in its menu.
- **Revise means void and redraft.** Revising an open invoice voids it and opens a new draft with the same lines, marked "Revision of HO-2026-0412", which takes the next number when finalized. A paid or partly paid invoice is corrected with a credit note instead.
- **No trust balance.** As the plan says, Spector lists payments made into trust through it but shows no trust balance. A transfer from trust to pay an invoice is recorded by hand as a payment method, with its date and reference.
- **The simulated processor follows Stripe's payment lifecycle:** waiting for a payment method, processing, then succeeded or failed. Cards settle at once or ask for authentication; bank transfers settle three business days later on the simulated clock. Its events land in `payment_provider_events` and move the invoice exactly once. Test cards are Stripe's own: 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined, and 4000 0000 0000 3220 asks for authentication.
- **A simulated clock, in development only,** modeled on Stripe's test clocks: an offset on the firm's billing "now", so reminders, Past due and bank settlement can be tested in seconds. It's refused outside development.
- **No surcharges.** Card fees aren't passed to clients; the rules differ by state and card network.
- **Tax is off by default.** Firms can define tax rates for the states that tax legal services and apply them per line.
- **The PDF is kept, not rebuilt.** It's rendered and stored when the invoice is finalized and never regenerated, because it's the record of what was sent. Drafts preview in the browser.
- **Rates are fixed on the entry.** An entry keeps the rate in force on its date. A later rate change reprices nothing unless someone chooses Reprice on the draft.
- **Approval is on by default.** The matter's lead attorney approves; owners and admins can approve any invoice; billing coordinators prepare and send but don't approve.

## Stripe, surface by surface

This is the reverse-engineering inventory: each part of Stripe Invoicing, what Spector builds for it, and the slice it lands in. Before each slice's screenshot review, put Stripe's dashboard beside Spector for the surfaces that slice owns and close every gap.

| Surface | What Stripe does | What Spector builds | Slice |
| --- | --- | --- | --- |
| Invoices list | Status tabs (All, Draft, Outstanding, Past due, Paid), search, filters, columns, export | The same, with client and matter columns and filters | 1, 5 |
| Create invoice | A full-page form beside a live preview of the PDF, email and payment page: customer, currency, items, quantity, price, tax, discounts, how to collect, due date, payment methods, memo, footer, custom fields | The same, with client and matter for customer, unbilled time and expenses for the catalog, USD only, and no automatic charging until go-live | 1, 2 |
| Review | A summary before the invoice is final | The same, with the approval state | 1, 2 |
| Invoice page | Amount, status, number and actions; summary; lines; payments; credit notes; a timeline of events | The same, with the matter chip and approval | 1, 3, 4 |
| Payment page | The customer's page to view, pay and download the invoice and receipt | The pay page in the firm's brand, marked Test mode | 3 |
| Invoice PDF | Branded, with number, dates, bill to, lines, totals, memo and footer | The same, with the matter, each time line's timekeeper and hours, and the firm's payment instructions | 1 |
| Invoice email | Branded, with the amount, due date, a pay button and the PDF attached | The same | 3 |
| Reminders | Settings to remind before, on and after the due date | The same, in the firm's billing settings | 3, 5 |
| Customers | Billing details, invoice settings and a credit balance | Clients and their people, billing contacts from the matter, and a client credit balance | 1, 4 |
| Product catalog | Products and prices | Rates per timekeeper with client and matter overrides, a firm list of flat-fee items, expense types | 2 |
| Payments | A list with statuses, refunds and disputes | The same, simulated | 3, 4 |
| Credit notes | Reduce what's owed, refund, or credit the balance, with a reason | The same | 4 |
| Status changes | Void, mark uncollectible, mark paid outside Stripe | The same; paid outside becomes Record payment | 1, 3 |
| Revising | Correcting a finalized invoice | Void and redraft, linked both ways | 4 |
| Billing overview | Charts of what's billed, paid and outstanding | Overview: aging, collected, unbilled work and realization | 5 |
| Test clocks | Move time forward to test billing | The simulated clock | 3 |
| Idempotency keys and events | Safe retries, and every change as an event | An idempotency key on every provider call and state change; `payment_provider_events` and `invoice_events` | 1, 3 |
| Subscriptions, quotes, payment links, automatic tax, revenue recognition, currencies | Recurring billing, proposals, links, tax, accounting, multi-currency | Not built here: quotes are Agreements' job, recurring flat fees come from billing runs, tax rates are set by hand, USD only | none |

## An invoice's life

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Draft
    Draft --> Open: finalize, after approval
    Open --> Open: partial payment
    Open --> Paid: paid in full
    Open --> Void: void or revise
    Open --> Uncollectible: mark uncollectible
    Uncollectible --> Void: void
    Uncollectible --> Paid: paid later
    Void --> Draft: revise opens a new draft
    Draft --> [*]: delete
```

Only the state-change functions move an invoice along these arrows, and each move writes the timeline. A draft can also be deleted. A partial payment keeps an invoice Open; credit notes and refunds adjust a Paid invoice without touching its lines. Revising voids the original and opens a new draft (the dashed line).

## Data

Every table has `workspace_id` and RLS, and gets a PGlite test in `packages/db/test/`. Policies on money read through `private.can_see_billing()`; time entries and expenses also let members read and write their own. Invoices and payments change only through SQL functions that check the caller and write the timeline; the browser never updates those rows directly. Amounts are `bigint` cents. Migration versions follow the rule in [m3-m5-start-here.md](m3-m5-start-here.md): each sorts after the newest file in `supabase/migrations/` on `origin/main`. No name below is taken yet.

| Table or function | What it holds or does | Slice |
| --- | --- | --- |
| `billing_settings` | One row per firm: number prefix (HO) and starting number, default terms (Net 30), memo, footer, payment instructions, time increment (6 minutes, rounded up), approval required (on), reminder schedule, and the simulated clock's offset (development only) | 1, 3, 5 |
| `invoice_number_counters` | One row per firm and year; finalizing takes the next number under a row lock | 1 |
| `invoices` | Client, matter, `status` (draft, open, paid, void, uncollectible), `approval` (not required, waiting, approved) with approver and time, `number`, issue and due dates, terms, `bill_to` (copied at finalization), memo, footer, discount, `subtotal_cents`, `discount_cents`, `tax_cents`, `total_cents`, `amount_paid_cents`, `amount_due_cents`, `pay_token`, `pdf_path`, `revision_of`, `finalized_at`, `paid_at`, `voided_at`, and `version` for the draft's save check | 1 |
| `invoice_lines` | Kind (time, flat fee, expense, adjustment), date, timekeeper, description, minutes, `rate_cents`, quantity, `amount_cents`, UTBMS task and activity codes, position; later `time_entry_id` or `expense_id` | 1, 2 |
| `invoice_recipients` | To and Cc, from the matter's billing contacts | 1 |
| `invoice_events` | The timeline: created, edited, approval asked, approved, finalized, sent, viewed, reminded, payment succeeded or failed, refunded, voided, marked uncollectible, revised; each with actor, time and details | 1 |
| `billing_rates` | A timekeeper's rate for the firm, one client or one matter, from a date; the most specific rate in force on the entry's date wins | 2 |
| `timers` | At most one running timer per member: matter, narrative, started, paused time | 2 |
| `time_entries` | Member, matter, date, minutes, narrative, billable kind (billable, no charge, non-billable), `rate_cents` fixed when entered, `amount_cents`, status (draft, submitted, approved, billed, written off), `invoice_id`, UTBMS codes | 2 |
| `expenses` and the `receipts` bucket | Member, matter, date, type, description, `amount_cents`, billable, receipt file, status as for time | 2 |
| `payments` | Invoice, method (card, bank transfer, check, wire, cash, transfer from trust), status (requires payment method, processing, succeeded, failed), `amount_cents`, destination (operating or trust), reference, `idempotency_key` (unique per firm), provider id | 3 |
| `payment_provider_events` | Every event the processor sends, kept once by its id and applied once | 3 |
| `email_outbox` | Invoice, reminder and receipt emails waiting to go; each sent once | 3 |
| `refunds`, `credit_notes`, `client_credits` | Money returned; amounts taken off an invoice with a reason; a client's credit balance and its uses | 4 |
| `tax_rates`, `matter_budgets`, `billing_runs`, `retainer_requests` | Firm tax rates; a matter's fee budget; drafts made in one batch; requests for money into trust | 5 |
| `private.can_see_billing()`, `private.can_approve(invoice_id)` | The two access checks: owners, admins, billing and attorneys see money; the matter's lead attorney, admins and the owner approve | 1 |
| `private.billing_now()` | `now()` plus the simulated clock's offset, used for due dates, Past due and every billing time | 1 |
| `invoice_create_draft`, `invoice_save_draft`, `invoice_delete_draft` | Start a draft for a matter; save its fields and lines only if `version` still matches (a stale save is refused, never merged); delete a draft | 1 |
| `invoice_finalize(invoice_id, idempotency_key)` | Checks approval, takes the number, copies bill to, totals the lines in SQL, sets the due date in the firm's time zone, locks the invoice and writes the timeline; the same key returns the same invoice | 1 |
| `invoice_void`, `invoice_mark_uncollectible`, `invoice_duplicate`, `invoice_set_pdf` | State changes from the invoice page; a new draft with the same lines; the stored PDF's path, set once | 1 |
| `invoice_index` view, `invoice_list`, `invoice_tab_totals` | List rows with the derived Past due and Partially paid and the client and matter names; the list and the tab counts and totals, both filtered by one private function so they always agree | 1 |
| `invoice_request_approval`, `invoice_approve`, `time_entry_…`, `expense_…`, `invoice_add_unbilled`, `matter_wip` view | Approval; time and expenses; unbilled work per matter and onto a draft | 2 |
| `invoice_send`, `payment_record`, `payment_start`, `payment_apply_event`, `pay_page(token)` | Sending; recording and taking payments; the pay page's read of one invoice | 3 |
| `invoice_revise`, `credit_note_issue`, `refund_create` | Corrections | 4 |
| `ar_aging` view | What each client owes, by age | 5 |

**The lock.** A trigger on `invoices` and `invoice_lines` refuses every change to a finalized invoice except its status, payment and PDF columns, and those only while a state-change function has set a transaction-local flag. The service role gets no exception. From Slice 2, the same trigger locks the time entries and expenses on a finalized invoice.

**The same math twice.** Amounts are computed in SQL inside `invoice_finalize`, so the stored total is the database's, and in core for the editor's live preview. Both test suites read one table of cases, `packages/core/src/billing/money-cases.json`: Vitest checks `lineAmountCents` and `invoiceTotals` against it, and the PGlite test checks `private.line_amount_cents` and `invoice_finalize`. If they drift, a test fails.

**The processor** (Slice 3). `apps/web/src/server/billing/provider.ts` defines `PaymentProvider`: `startPayment({ invoiceId, amountCents, method, idempotencyKey })`, `confirmCard(paymentId, cardNumber)` and `refund({ paymentId, amountCents, idempotencyKey })`. `SimulatedProvider` implements it and delivers its events to `/api/billing/events`, signed with `BILLING_WEBHOOK_SECRET`. That is the path the real processor's webhooks take at go-live. Each event is stored in `payment_provider_events` by its id and applied by `payment_apply_event`, so a repeated event changes nothing.

**Jobs** (Slice 3). `/api/cron/billing`, protected by `CRON_SECRET`, sends due reminders, settles bank transfers whose three business days have passed on the simulated clock, and empties `email_outbox`. Locally, the simulated clock's Advance button and the e2e helpers call it. A cron schedule waits for go-live; leave `apps/web/vercel.json` as it is.

## Slice 1: the invoices list and the editor

### Calls made for this slice

- **Only approvers finalize in Slice 1.** Finalizing as the matter's lead attorney, an admin or the owner counts as approval. A billing coordinator can make and edit drafts; where Finalize would be, they see "Needs Marcus Ortiz's approval", naming the matter's lead attorney, until Slice 2 lets them ask for it.
- **Lines are typed in.** Time lines take date, timekeeper, narrative, hours and rate; flat-fee and expense lines take a description, quantity and amount. Slice 2 adds unbilled work and links lines to entries.
- **One discount per invoice,** a percentage or an amount, taken off the subtotal and rounded once. Tax shows None until Slice 5.
- **The preview is the PDF.** `InvoiceDocument` is one `@react-pdf/renderer` component. The editor renders it in the browser, loaded only on the editor, and finalizing renders it on the server and stores it. Preview and stored PDF can't differ. The Email and Payment page tabs arrive in Slice 3.
- **The stored PDF is never rebuilt.** If storing fails after finalizing, the first Download PDF renders and stores it; once stored, it stays.
- **Addresses:** `/invoices`, `/invoices/new?matter=<id>`, `/invoices/<id>` for every invoice, `/invoices/<id>/edit` for drafts. A paralegal or staff member gets Not found at any invoice's address, which doesn't confirm it exists.
- **Autosave** runs 800 ms after typing stops and on leaving the page, through `invoice_save_draft` with the draft's version. A stale save shows "This draft changed in another tab. Reload to see it." and overwrites nothing.
- **The list shows 25 a page, newest first.** The tabs are Stripe's: All, Draft, Outstanding, Past due, Paid. Void and uncollectible invoices show under All. Each tab shows its count and total for the filters in force.
- **Numbers can start anywhere,** as in Stripe: `billing_settings` holds the starting number for the year. The seed starts Hale & Ortiz at 73, so its invoices run HO-2026-0073 to HO-2026-0420.
- **Seeded paid invoices have no payment rows yet.** Slice 3's seed adds the payments behind them, as Slice 2's adds the time entries behind the time lines.

### Task 1: Money, dates and numbers in core

**Files:**

- Create: `packages/core/src/billing/money.ts`, `totals.ts`, `dates.ts`, `numbers.ts`, `query.ts`, `index.ts`, each with a `.test.ts`, and `money-cases.json`
- Modify: `packages/core/src/index.ts` (export `./billing`)

**Interfaces:**

- Produces `formatMoney(cents: number): string` ("$1,980.00", "−$45.00") and `parseMoney(input: string): number | null`, which takes "1980", "$1,980.5" and "1,980.50" and refuses a third decimal or letters.
- Produces `billableMinutes(minutes: number, incrementMinutes: number): number` and `lineAmountCents(line: { kind: LineKind; minutes?: number; quantity?: number; rateCents: number }, incrementMinutes: number): number`, in whole numbers only, rounding half away from zero.
- Produces `invoiceTotals(lines: { amountCents: number }[], discount: { kind: "percent"; basisPoints: number } | { kind: "amount"; cents: number } | null): { subtotalCents; discountCents; taxCents; totalCents }`.
- Produces `firmDate(instant: Date, timeZone: string): string`, `dueDate(issuedOn: string, terms: Terms): string`, `isPastDue(dueOn: string, now: Date, timeZone: string): boolean` and `displayStatus(invoice, now, timeZone): DisplayStatus` (draft, open, past\_due, partially\_paid, paid, void, uncollectible).
- Produces `invoiceNumber(prefix: string, year: number, sequence: number): string` ("HO-2026-0001").
- Produces `parseInvoiceQuery(params: URLSearchParams): InvoiceQuery` and `invoiceQueryToParams(query: InvoiceQuery): URLSearchParams`, covering tab, search, client, matter, created and due ranges, amount range, sort and page.
- Produces `money-cases.json`: rows of `{ name, lines, discount, increment, expected }`, which Task 2's SQL test reads too.

* [ ] **Step 1: Write the failing tests** in the `.test.ts` files:
  - `lineAmountCents and invoiceTotals match every row of money-cases.json`
  - `0.1 hour at $333.33 is $33.33, and 7 minutes bill as 0.2 hours by default`
  - `a one-third discount rounds once, and the total equals the rounded lines less the rounded discount`
  - `a 100% discount gives $0.00, and $99,999,999.99 survives every step`
  - `formatMoney and parseMoney round-trip every amount; parseMoney refuses 19.805 and 12a`
  - `Net 30 issued Dec 6, 2026 is due Jan 5, 2027; Due on receipt is due the day it's issued`
  - `11:30 pm in New York on Dec 6 is Dec 6 for the firm, though it's Dec 7 in UTC`
  - `isPastDue turns at the firm's midnight after the due date, not UTC's`
  - `invoiceNumber pads to four digits and keeps counting past 9999`
  - `parseInvoiceQuery drops unknown or malformed values and round-trips through invoiceQueryToParams`
* [ ] **Step 2: Run** `pnpm --filter @spector/core test -- billing` and see them fail.
* [ ] **Step 3: Write the code.** Integers only: no `toFixed`, no floating-point multiply on money. Write at least 30 rows into `money-cases.json`, including every case in Review focus.
* [ ] **Step 4: Run** the tests green, then the whole `@spector/core` suite (the provider-name test must stay green).
* [ ] **Step 5: Commit** `feat(core): invoice money, dates and numbers`.

### Task 2: Invoices in the database

**Files:**

- Create: `supabase/migrations/<version>_invoices_core.sql`, `packages/db/test/invoices.test.ts`
- Modify: `packages/db/src/database.types.ts` (regenerated)

**Interfaces:**

- Produces enums `invoice_status` (draft, open, paid, void, uncollectible), `invoice_approval` (not\_required, waiting, approved) and `invoice_line_kind` (time, flat\_fee, expense, adjustment).
- Produces tables `billing_settings`, `invoice_number_counters`, `invoices`, `invoice_lines`, `invoice_recipients` and `invoice_events` as in Data, and a private `invoices` storage bucket for PDFs. A trigger gives every new firm its billing settings, and the migration gives them to existing firms.
- Produces `private.can_see_billing() returns boolean`, `private.can_approve(invoice_id uuid) returns boolean`, `private.billing_now() returns timestamptz` and `private.line_amount_cents(kind invoice_line_kind, minutes int, quantity int, rate_cents bigint, increment_minutes int) returns bigint`.
- Produces `public.invoice_create_draft(matter_id uuid) returns invoices`, `public.invoice_save_draft(invoice_id uuid, version int, fields jsonb, lines jsonb) returns invoices`, `public.invoice_delete_draft(invoice_id uuid) returns void`, `public.invoice_finalize(invoice_id uuid, idempotency_key uuid) returns invoices`, `public.invoice_void(invoice_id uuid, reason text) returns invoices`, `public.invoice_mark_uncollectible(invoice_id uuid) returns invoices`, `public.invoice_duplicate(invoice_id uuid) returns invoices` and `public.invoice_set_pdf(invoice_id uuid, path text) returns void`.
- Produces view `invoice_index` (security invoker): `id, number, status, display_status, approval, client_id, client_name, matter_id, matter_number, matter_name, lead_id, total_cents, amount_due_cents, issued_on, due_on, created_at, finalized_at`. Produces `public.invoice_list(filters jsonb, tab text, sort text, page int, page_size int) returns setof invoice_index` and `public.invoice_tab_totals(filters jsonb) returns table (tab text, invoices int, total_cents bigint)`, both filtered by `private.invoice_matches`.

* [ ] **Step 1: Write the failing tests** in `packages/db/test/invoices.test.ts`, on the Hale & Ortiz fixture:
  - `every firm has billing settings, and a new firm gets them`
  - `a draft starts with the matter's client, its billing contacts as recipients, the firm's terms and memo, and no number`
  - `saving with a stale version is refused and changes nothing`
  - `private.line_amount_cents and invoice_finalize match every row of money-cases.json`
  - `finalizing numbers invoices from the firm's starting number with no gaps, per year`
  - `finalizing twice with the same key returns the same invoice and uses one number`
  - `a finalized invoice's lines, amounts, client and matter can't change for any role, the service role included`
  - `voiding keeps the number; a void invoice can't be edited, voided again or marked uncollectible`
  - `only the matter's lead attorney, an admin or the owner finalizes; a billing coordinator's finalize is refused`
  - `paralegals and staff read no invoice, line, event or setting through tables, views or functions, and another firm reads nothing`
  - `the due date counts the firm's days, and past due turns at the firm's midnight on the simulated clock`
  - `invoice_list and invoice_tab_totals agree for every tab and filter`
* [ ] **Step 2: Run** `pnpm --filter @spector/db test -- invoices` and see them fail.
* [ ] **Step 3: Write the migration.** Every money policy calls `private.can_see_billing()`. `invoice_finalize` takes the counter row `for update` and stores totals computed by `private.line_amount_cents`. The lock trigger works as Data describes. Times come from `private.billing_now()`, never `now()`.
* [ ] **Step 4: Run** the tests green, then `pnpm db:reset`, `pnpm db:types` and the whole `@spector/db` suite.
* [ ] **Step 5: Commit** `feat(db): invoices, lines and numbering`.

### Task 3: A year of invoices in the seed

**Files:**

- Create: `packages/db/seed/billing.ts` (the data), `packages/db/seed/seed-billing.ts` (the writer), `packages/db/test/seed-billing.test.ts`
- Modify: `packages/db/seed/seed.ts` (one call, after matters are written, as Docs did)

**Interfaces:**

- Consumes the seeded firm, members, clients and matters. Produces one seed writer called once from `seed.ts`; running it twice changes nothing.
- Hale & Ortiz's settings: prefix HO, starting number 73, Net 30, memo "Thank you for your business.", payment instructions with a test bank account, approval on. Rates for the story: Rachel and Marcus $650, Priya $375, Daniel $175.
- The blueprint's list: 352 invoices from February to December, dated relative to the day the seed runs so the totals hold on any day. Draft 4 ($18,240.00), Outstanding 31 ($96,410.00), of which Past due 6 ($22,705.00), Paid 309 ($1,169,760.00), and 8 void or uncollectible. Each invoice's lines follow its matter's fee terms: hourly matters bill time lines, flat-fee matters a flat fee, contingency matters only expenses.
- The story rows from the wireframe: HO-2026-0412, Acme Corp, Office lease renewal, $12,480.00, past due; HO-2026-0418, Smith Dental Group, Smith v. Jones, $3,150.00, open; HO-2026-0398, Helen Greer, Estate plan, $8,920.00, paid; HO-2026-0420, Orbit Robotics, Series A financing, $41,600.00, open; and the $2,025.00 draft on Office lease renewal with the editor wireframe's four lines.
- Edge cases: a one-third discount, a 100% discount ($0.00), a client name with accents, a 40-line invoice, and a void invoice whose number stays in the sequence. Northgate has billing settings and no invoices.

* [ ] **Step 1: Write the failing tests** in `packages/db/test/seed-billing.test.ts`:
  - `the tab totals match the blueprint's list`
  - `numbers run HO-2026-0073 to HO-2026-0420 without gaps, in finalization order, and the story invoices have their numbers`
  - `every invoice's lines follow its matter's fee terms, and its stored totals equal invoiceTotals of its lines`
  - `the Office lease renewal draft is $2,025.00 with the wireframe's four lines`
  - `Northgate has billing settings and no invoices`
  - `seeding twice changes nothing`
* [ ] **Step 2: Run** `pnpm --filter @spector/db test -- seed-billing` and see them fail.
* [ ] **Step 3: Write the data and the writer.** Finalize through `invoice_finalize`, with the simulated clock set to each invoice's date, so the seed exercises the real path.
* [ ] **Step 4: Run** the tests green, then `pnpm db:reset && pnpm db:seed` and look at the numbers in Studio.
* [ ] **Step 5: Commit** `feat(seed): a year of invoices`.

### Task 4: The invoices list

**Files:**

- Create: `apps/web/src/app/(app)/invoices/layout.tsx` (the module tabs: Invoices now, the rest as their slices land), `apps/web/src/components/billing/invoices-index.tsx`, `status-tabs.tsx`, `status-pill.tsx`, `billing-nav.tsx`, `apps/web/src/server/billing/invoices.ts`, `apps/web/e2e/billing-support.ts`, `apps/web/e2e/invoices-index.spec.ts`
- Modify: `apps/web/src/app/(app)/invoices/page.tsx` (replace the placeholder), `apps/web/e2e/auth.setup.ts` and `support.ts` (sign-ins for Marcus, Sofia and Daniel, a few lines)

**Interfaces:**

- Consumes `IndexTable`, `RecordIndex`, `IndexToolbar`, `useTableColumns`, `MoreFilters` and the pagination from `components/crm`, unchanged, and `invoice_list` and `invoice_tab_totals`.
- Produces `readInvoices(query: InvoiceQuery): Promise<{ rows: InvoiceRow[]; total: number; tabs: TabTotal[] }>`.
- Columns by default: Amount, Status, Invoice, Client, Matter, Due, Created. Also available: Amount due, Finalized, Lead attorney. Status pills: Draft gray, Open blue, Past due red, Partially paid amber, Paid green, Void and Uncollectible gray. The client and matter chips open their previews; the row opens the invoice.
- Header actions: Export (Slice 5) and Create invoice, which asks for the matter first.

* [ ] **Step 1: Write the failing e2e tests** in `invoices-index.spec.ts`:
  - `the tabs show the seeded counts and totals, and choosing one filters the list`
  - `search finds an invoice by number, client or matter`
  - `client, matter, created, due date and amount filters combine, show as chips and survive a reload`
  - `columns can be shown, hidden and reordered, and the choice is remembered`
  - `Past due shows on open invoices after their due date, with the days overdue on hover`
  - `Daniel, a paralegal, sees no invoices, totals or tabs`
  - `Northgate's empty list offers Create invoice`
  - `the list works by keyboard and passes axe`
* [ ] **Step 2: Run** `pnpm --filter @spector/web e2e invoices-index` and see them fail.
* [ ] **Step 3: Build the list.** Stripe's list in Spector's look: tab cards with count and total above the table, filter chips beside search, the column editor at the right.
* [ ] **Step 4: Run** the tests green and screenshot the list beside Stripe's at 1440 and 390 wide.
* [ ] **Step 5: Commit** `feat(invoices): the invoices list`.

### Task 5: The editor

**Files:**

- Create: `apps/web/src/app/(app)/invoices/new/page.tsx`, `apps/web/src/app/(app)/invoices/[id]/edit/page.tsx`, `apps/web/src/components/billing/invoice-editor.tsx`, `line-editor.tsx`, `invoice-preview.tsx`, `invoice-document.tsx`, `review-sheet.tsx`, `apps/web/src/server/billing/drafts.ts` (server actions), `apps/web/src/server/billing/pdf.ts`, `apps/web/e2e/invoices-editor.spec.ts`
- Modify: `apps/web/package.json` (add `@react-pdf/renderer`)

**Interfaces:**

- Produces server actions `createDraft(matterId)`, `saveDraft(id, version, fields, lines)` (the new version, or `{ stale: true }`), `deleteDraft(id)` and `finalizeInvoice(id, idempotencyKey)`. `finalizeInvoice` calls `invoice_finalize`, renders `InvoiceDocument` with `renderToBuffer`, stores it at `invoices/<firm id>/<invoice id>.pdf` and calls `invoice_set_pdf`.
- Produces `InvoiceDocument({ invoice, lines, firm })`: the firm's name and logo, INVOICE, number, dates, bill to, matter, time lines with timekeeper and hours, fees, expenses, discount, total due, memo, footer and payment instructions. A draft shows DRAFT across the page.
- The editor follows the blueprint's wireframe: Client, Matter (the client's open matters), Bill to (add or remove recipients), the lines, + Add item, Discount, Tax (None), Terms (Due on receipt, Net 15, 30, 45, 60, or a date), Memo, and "Footer, custom fields and more". The PDF preview sits on the right and can be hidden. The header shows "Draft saved", Save draft and Review invoice.
- Keys: ⌘S saves now, ⌘Enter opens Review, Esc closes the editor (and asks first only if a save is pending).
- Review is a sheet with the summary (client, matter, bill to, total, due date) and Finalize invoice. The idempotency key is made when the sheet opens, so a double-click or a retry reuses it.

* [ ] **Step 1: Write the failing e2e tests** in `invoices-editor.spec.ts`:
  - `creating from a matter fills client, bill to, terms and memo, and saves a draft without a number`
  - `typing a line updates its amount, the totals and the preview within a second`
  - `edits survive a reload; a stale tab is told to reload and overwrites nothing`
  - `Review shows the summary, and Finalize takes the next number, stores the PDF and opens the invoice page`
  - `a double-click on Finalize, and a second tab finalizing the same draft, use one number`
  - `ten drafts finalized at once get ten consecutive numbers` (the concurrency check, against the local database)
  - `Sofia, a billing coordinator, sees "Needs Marcus Ortiz's approval" where Finalize would be`
  - `amounts accept $1,980.50 and 1980.5, and refuse 19.805`
  - `the editor works by keyboard (⌘S, ⌘Enter, Esc) and passes axe`
* [ ] **Step 2: Run** `pnpm --filter @spector/web e2e invoices-editor` and see them fail.
* [ ] **Step 3: Build the editor.** Totals come from core's `invoiceTotals` while editing; the stored total always comes from `invoice_finalize`. Load `@react-pdf/renderer` with a dynamic import on the editor only, and keep typing under 16 ms a keystroke on a 40-line draft.
* [ ] **Step 4: Run** the tests green and screenshot the editor and the stored PDF beside Stripe's.
* [ ] **Step 5: Commit** `feat(invoices): the editor, review and finalize`.

### Task 6: The invoice page

**Files:**

- Create: `apps/web/src/app/(app)/invoices/[id]/page.tsx`, `apps/web/src/app/(app)/invoices/[id]/pdf/route.ts`, `apps/web/src/components/billing/invoice-page.tsx`, `invoice-timeline.tsx`, `invoice-actions.tsx`, `void-dialog.tsx`, `apps/web/src/server/billing/invoice.ts`, `apps/web/e2e/invoices-page.spec.ts`
- Modify: `apps/web/src/components/crm/matter-record.tsx` (a Create invoice action, a few lines)

**Interfaces:**

- The page follows Stripe's: amount, status pill, number, and the client and matter chips at the top; then Summary (bill to, issued, due, terms, memo), Lines, and the Timeline from `invoice_events`. Payments joins in Slice 3.
- Actions by state. Draft: Edit invoice, Delete draft. Open: Download PDF, Duplicate, Void, Mark uncollectible. Paid, void or uncollectible: Download PDF, Duplicate. The number copies on click.
- `/invoices/<id>/pdf` streams the stored file to people who can see billing; anyone else gets Not found.

* [ ] **Step 1: Write the failing e2e tests** in `invoices-page.spec.ts`:
  - `an open invoice shows its amount, status, number, client, matter, lines and timeline`
  - `Download PDF returns the stored file, the same bytes every time`
  - `Void asks for a reason, keeps the number, and the invoice leaves Outstanding`
  - `Mark uncollectible moves it out of Outstanding and records who did it`
  - `Duplicate opens a new draft with the same lines and no number`
  - `a draft's page offers Edit invoice and Delete draft, and deleting returns to the list`
  - `Create invoice on Office lease renewal's record opens the editor for that matter`
  - `Daniel gets Not found at an invoice's address and its PDF's`
* [ ] **Step 2: Run** `pnpm --filter @spector/web e2e invoices-page` and see them fail.
* [ ] **Step 3: Build the page.**
* [ ] **Step 4: Run** the tests green, then the full gates and the whole e2e suite.
* [ ] **Step 5: Commit** `feat(invoices): the invoice page`, then the review and the slice report.

### Slice 1: built (2026-12-22)

Built as planned in its rules: whole-cent money added up in the database, one discount, numbers without gaps per firm and year, a finalized invoice locked by trigger for every role, billing open to owners, admins, attorneys and billing staff behind each matter's wall, and one PDF component for the preview and the stored file.

| Where | What |
|---|---|
| `packages/core/src/billing/` | Money, totals, dates, terms, numbers and the list's address. `money-cases.json` (35 cases) is checked by core and by the SQL test. |
| `supabase/migrations/20261224005350_invoices_core.sql` | `billing_settings`, `invoice_number_counters`, `invoices`, `invoice_lines`, `invoice_recipients`, `invoice_events`, the view `invoice_index`, the lock triggers, and the functions `invoice_create_draft`, `invoice_save_draft`, `invoice_delete_draft`, `invoice_duplicate`, `invoice_finalize`, `invoice_void`, `invoice_mark_uncollectible`, `invoice_set_pdf`. |
| `packages/db/src/seed-invoices.ts` | Twelve invoices for the local firm, made through the real functions. |
| `apps/web/src/server/billing/`, `app/(paper)/(app)/invoices/` | The list with tab totals, one invoice, the actions, the PDF store and `/invoices/<id>/pdf`. |
| `apps/web/src/components/billing/` | The list, the new-invoice chooser, the editor with its preview and review sheet, the invoice page, the PDF document. |
| Tests | `packages/db/test/invoices.test.ts` (28), `seed-invoices.test.ts` (6), `apps/web/src/server/billing/billing.test.ts` (16), `apps/web/e2e/local-invoices.spec.ts` (7, with axe). Screens in [invoicing-acceptance/](invoicing-acceptance/). |

What differs from the plan above, and why:

- **The firm.** Database and browser tests run on local mode's Marrow & Lisle (Dana owner, Sam attorney, Priya paralegal), as every other module's do. The 352-invoice Hale & Ortiz story is not seeded; the local firm has twelve invoices, one in every state.
- **No `invoice_list` or `invoice_tab_totals` functions.** The list and its tab totals are one server query pair over `invoice_index`, sharing one filter builder, run as the member.
- **The matter is chosen when the draft is made** and can't be changed in the editor. Delete the draft and start another.
- **Finalize names the version reviewed.** `invoice_finalize(id, key, version)` refuses a draft saved since the review sheet opened, as a stale save is refused.
- **The audit log is written by triggers** on `invoice_events` and on a draft's deletion, with the number and no amounts.
- **Times come from the firm's billing clock** (`private.billing_now`), including each invoice's created time, so seeded invoices read as made on their dates.
- **Paid** is set by the seed only, as the server. Payments arrive in Slice 3.
- **Columns can't be shown, hidden or reordered** on the list, and there is no client or matter preview from a row; the row's links open the records.
- **The matter record has no Create invoice button yet**: that file belongs to M1. `/invoices/new?matter=<id>` is ready for it.
- **Not found pages answer 200** with the not-found screen, as every streamed page here does; the PDF route answers a real 404.

The lawyer's read, and what it changed: a new time line now starts as the work of whoever types it; the review sheet says, before finalizing, when a time line names no timekeeper, a line has no description or is for $0.00, or nobody is named under Bill to; the copy-number button's label includes the number.

The independent review found five defects, all fixed: numbers past 9999 were cut short; finalize issued whatever was stored, not what was reviewed; a save dropped a departed timekeeper from their lines; leaving the editor by a sidebar link within 0.8 s lost the last edit; a storage read error could lead to a stored PDF being drawn again.

## Slice 2: time, expenses and rates

Split in two PRs, as Calendar's Slice 5 was: **2a** (this one) is the work itself and getting it onto invoices; **2b** is pre-bill review (write down, no charge, move, split, reprice) and the approval request.

### Calls made for Slice 2a

- **A line remembers the work it bills.** `invoice_lines` gains `time_entry_id` and `expense_id`. Whether work is unbilled, on a draft or billed is worked out from its line's invoice, never stored: removing the line or voiding the invoice frees the work again, with nothing to keep in step. One piece of work is on at most one invoice that isn't void.
- **Billed work is locked.** An entry or expense on a finalized invoice (open, paid or uncollectible) can't be changed or deleted. On a draft, it can't be changed either: remove it from the draft first. The line's own hours and rate can still be edited on the draft; the entry keeps what was worked (that gap is realization, Slice 5).
- **Rates.** A timekeeper's default rate, with client and matter overrides, each from a date. An entry takes the rate in force on its date when it is made (matter, then client, then default), and keeps it. Admins and the owner set rates; billing staff and attorneys read them.
- **Who writes time.** Everyone who works on matters (owner, admin, attorney, paralegal, billing) records their own time on matters they can open. Admins and the owner can record and edit anyone's. Staff can't. A paralegal sees only their own time and no money but their own entries' amounts.
- **The timer** is one per person, kept in the database, so it survives a reload and shows in every tab. Stopping it makes an entry for the minutes run (at least one). Switching matters stops the running timer (saving its entry) and starts a new one.
- **Quick entry** (`parseQuickEntry` in core) reads "1.5 contract draft reply to motion" or "1h30m …" or "90m …" as the time, then the matter (the words that best match a matter's number, name or client), then the narrative.
- **Expense types** are a fixed list in core for now (filing fee, court reporter, courier, copies, travel, expert, other). The firm's own list is Slice 5's settings page.
- **UTBMS codes** wait for 2b; the columns exist on lines.
- **The seed** adds unbilled work only (entries and expenses on the open matters, and a running timer for nobody). The entries behind already-finalized seeded lines aren't added: finalized lines don't change, for any role.
- **Ported from the parallel Slice 1 build:** the QuickBooks money bar on the list (overdue, not due yet, paid in the last 30 days) and Create invoice on the matter record.

### Slice 2a tasks

- [x] **Core:** `parseDuration`, `parseQuickEntry`, `EXPENSE_TYPES`, `formatElapsed`, `timerMinutes` (the week reuses calendar's `weekDays`). 28 tests.
- [x] **Database** (`20261224005450_time_entries.sql`): `billing_rates`, `time_entries`, `expenses`, `timers`; lines' `time_entry_id`/`expense_id`; `write_invoice_lines` keeps them; `private.rate_for`; functions `billing_set_rate`, `billing_delete_rate`, `time_entry_save`, `time_entry_delete`, `expense_save`, `expense_delete`, `timer_start`, `timer_pause`, `timer_resume`, `timer_stop`, `timer_discard`; the view `work_items` (each entry and expense with its billing state); `receipts` bucket. RLS on every table; tests in `packages/db/test/time-entries.test.ts` first.
- [x] **Seed:** rates for the local firm's people, unbilled entries and expenses (`seed-time.ts`, 4 tests).
- [x] **Web:** Time (week grid and list, quick entry, entry sheet), Expenses (list, sheet with receipt), Rates; the timer in the top bar; "Add unbilled work" on the draft; the money bar; Create invoice on the matter record; paralegals open on Time.
- [x] **E2E:** `local-invoices-time.spec.ts` on port 3700 (6 tests); `local-invoices.spec.ts` updated: Priya's Invoices opens on Time, and the list test waits for a tab before searching.
- [x] Hand-off and OPEN-ITEMS.

## Slice 3a: getting paid

Slice 3 ships in two PRs. **3a (this one) is getting paid**: payments, the simulated processor, the pay page, Record payment and the Payments list. **3b is sending**: the email outbox, Send invoice, reminders and the cron job. 3a starts from main while Slice 2a (#183) is in review; it touches none of 2a's tables.

### Calls made for this slice

- **The processor is simulated and shaped like Stripe's PaymentIntents.** `apps/web/src/server/billing/provider.ts` defines `PaymentProvider` (`startPayment`, `confirmCard`, `authenticate`), and `SimulatedProvider` implements it. A payment moves through Stripe's statuses: `requires_payment_method`, `requires_action`, `processing`, then `succeeded` or `failed`. Every call takes an idempotency key: the same key returns the same payment and charges once. The simulated provider signs each event with `BILLING_WEBHOOK_SECRET` (a development default locally) and hands it to the same handler `/api/billing/events` uses, so the real processor's webhooks take the path the tests already cover. Events are kept once by id in `payment_provider_events` and applied once by `payment_apply_event`.
- **Stripe's test cards, and only those.** 4242 4242 4242 4242 succeeds; 4000 0000 0000 0002 is declined; 4000 0000 0000 3220 asks for authentication, which the page approves or fails. Any other number is refused before the processor. Card numbers are never stored or logged: the server keeps only the brand and last four.
- **The amount comes from the server.** The pay page pays the invoice's amount due as the database has it, never a figure from the browser. Stripe's hosted invoice page works the same way: no partial payments from the client side.
- **Trust and operating.** Every payment has a destination. Invoice payments (earned fees) go to operating. Record payment can put money into trust for an advance, as a retainer. A transfer from trust pays an earned invoice from money already held, so its destination is operating and the database refuses anything else. **Card fees never come from trust:** a payment's `fee_cents` is charged to operating whatever the destination (a check constraint pins it), and the client pays exactly the amount due, with no surcharge. Spector shows no trust balance (plan call above).
- **Bank transfers settle three business days later on the firm's billing clock** (Saturdays and Sundays skipped; holidays are an open item). Until then the payment is `processing` and the invoice stays open, showing "Payment processing". The settle step runs from `/api/cron/billing` (protected by `CRON_SECRET`) and, in development only, from the simulated clock's Advance buttons.
- **The simulated clock moves here from 3b.** Bank transfers need it. Advance 1 day, Advance 1 week and Advance to a date are on the Payments page in development only, and refused by the server elsewhere. Reminders join it in 3b.
- **The pay link is derived, not stored.** The token is an HMAC-SHA256 of the invoice id under the server's session secret (32 bytes, base64url). The database keeps only its SHA-256 in `invoice_pay_links`, the way Agreements keeps signing links, and the page reads one invoice through `pay_page(token)`. The firm can copy the same link again at any time. A session-secret change invalidates every pay link; reissuing one is an open item. The page is rate-limited per address with the sign-in limiter, kept out of search engines, sends no Referer, and writes "viewed" at most once a day.
- **The timeline gains** `payment_recorded`, `payment_processing`, `payment_succeeded`, `payment_failed`, `viewed` and `pay_link_created`.
- **The seed's paid invoices get real payments** (a check, a wire, a card, and a transfer from trust). One open invoice is partly paid by check, and one card attempt was declined.

### Tasks

- [x] **Core:** `TEST_CARDS` and `testCardOutcome(number)` (Luhn, spaces ignored), `cardBrandLast4`, `addBusinessDays`, `PAYMENT_METHODS` and labels, `PAYMENT_STATUS_LABELS`. Tests first.
- [x] **Database** (`20261224010050_payments.sql`): `payments`, `payment_provider_events`, `invoice_pay_links`; the widened `invoice_events.type`; functions `payment_record`, `payment_start`, `payment_apply_event`, `payment_settle_due`, `invoice_pay_link_register`, `pay_page`, `pay_page_viewed`, `billing_advance_clock`. RLS on every table; tests in `packages/db/test/payments.test.ts` first: the money rules, idempotency, a retried event, an altered amount, another firm's token, a void or paid invoice, and who sees payments.
- [x] **Server:** `provider.ts` (`PaymentProvider`, `SimulatedProvider`), the events route and its signature check, `pay-link.ts`, the cron route.
- [x] **Web:** Record payment on the invoice page (QuickBooks' Receive payment) and its Payments section; Copy payment link and Open payment page; the pay page `/pay/<token>` (summary, Download invoice, card and bank transfer, authentication, paid and void states, Test mode); the Payments list with the dev-only clock.
- [x] **Seed:** payments behind the paid invoices, a partly paid invoice, a declined card attempt. Test first.
- [x] **E2E:** `local-payments.spec.ts` on port 3700 (6 tests, with screens `pay-*.png` in [invoicing-acceptance/](invoicing-acceptance/)).
- [x] Hand-off and OPEN-ITEMS (the provider is simulated until Stripe test keys arrive).

### Slice 3a: built (2026-12-23)

- As planned above. Payments is a tab beside Invoices, Time, Expenses and Rates.
- **Found in the browser walkthrough and fixed.** No payment could be made from a link: the pay page counted its attempts in a bucket kind (`pay:link:…`) that the attempt limiter and its table refuse, and the refusal was swallowed as "Something went wrong". `link` is now a bucket kind (the limiter's pattern, and the table's check in this migration), the failure is logged, and a test counts ten attempts on a link and stops the eleventh.
- The invoices index, Time, Expenses and Rates had no scroll box and were cut off below the fold. Each now sits in `BillingScroll`.
- The test-card buttons on the pay page were smaller than the 24px target size.
- **Review (one round).** No way to pay twice or over-pay was found. Fixed: a card payment started and left (a closed tab at the bank's step) held the invoice for good, so it could not be paid, recorded against or voided: the next attempt now ends it, and only money on its way holds an invoice; the test clock could be moved by an admin on a hosted database: it is now the server's call only; on a hosted database the simulated processor would have let anyone with a link mark an invoice paid with a test card: the pay page takes payments there only with `SPECTOR_BILLING_TEST_PAYMENTS=true`, and otherwise shows the invoice and how to pay; an event of a kind this doesn't act on is acknowledged, not refused; the same event delivered twice at once no longer errors; one transfer that can't settle no longer stops the rest. Parked in OPEN-ITEMS: pay links and secret rotation, the 500-row summary, who may record a payment.

### Slice 3b: built (2026-12-23)

Migration `20261224010250_invoice_email.sql`. Screens in `invoicing-acceptance/send-*.png`.

- **Spector had no way to send email.** This slice adds one for billing: SMTP (nodemailer) when `SPECTOR_SMTP_URL` and `SPECTOR_EMAIL_FROM` are set. On a local database each email is written to `<data dir>/sent-email/*.json` instead. On a hosted site with neither set, email is off and Send invoice says so.
- **The outbox.** `email_outbox` holds what to send (invoice, reminder, receipt), for which invoice and to whom. The words, the PDF and the pay link are made when it is sent, so no link that opens a pay page is stored. The server claims queued rows, sends them, and records how each went: sent, or failed after three tries (5 and 10 minutes apart), both on the invoice's history and in the audit log.
- **Send invoice** on an open invoice: a dialog shows To, Cc, the subject and the email as it will read, takes an optional note, and sends with the PDF attached. "Finalize and send…" in the editor's review finalizes and opens that dialog. Replies go to whoever sent it.
- **Reminders.** Off until an owner or admin turns them on (Payments tab), with steps from 7 days before to 30 days past due. Each step goes once, to an open invoice with money due and no bank transfer on its way, and not more than a week late. "Pause reminders" on an invoice holds back that invoice's only (a bill in dispute, a payment plan); the pause is on its history.
- **Receipts.** An online payment that succeeds emails a receipt with the amount, date, method and balance, right after a card payment and with the next scheduled run for a bank transfer. A payment the firm records by hand sends none.
- `/api/cron/billing` now also queues due reminders and sends queued email. The test clock's Advance buttons do the same on a local database.
- **Found in the lawyer's read-through and fixed.** A reminder's and a receipt's replies went nowhere a person reads: they now go to whoever last sent the invoice. Two past-due notices read the same: each now says how many days past due. A receipt gave no date or method. Nothing could stop reminders for one client: the pause above.
- **Review (one round).** No way for a member to choose an address, read another matter's outbox or work the outbox was found. Fixed: emails are now claimed one at a time with short mail-server timeouts, so a slow server can't lead to a second copy; a failure to record one email's outcome no longer stops the rest; an email whose run keeps dying fails after three tries and says so on the history; a reminder is worded for the day it goes, not the step that queued it; a receipt names its own payment's day and method; a receipt that waited a week is dropped; email counts as on only when the site's address is set too.
- **Tests.** `packages/db/test/invoice-email.test.ts`, `apps/web/src/lib/billing-email.test.ts`, `apps/web/src/server/billing/email.test.ts`, `apps/web/e2e/local-send-invoice.spec.ts` (4 tests, port 3700).

## Slice 2b: pre-bill review and the approval request

### Slice 2b: built (2026-12-23)

Migration `20261224010150_prebill_review.sql`. Screens in `invoicing-acceptance/prebill-*.png`.

- **On a draft's line** (the "…" menu beside the bin): **Write down** takes an amount off and keeps the full amount beside what is billed; **No charge** bills nothing and still shows the work and its value; **Bill in full** undoes either. Each takes a reason that only the firm sees. **Split in two** makes two time lines (and two time entries, when the line bills recorded time) that add up to the first. **Move to another matter** takes recorded time or an expense off the draft and leaves it unbilled on the other matter, with a required note on the draft's history. **Update to today's rates** reprices every time line at its timekeeper's rate for the matter today, keeping write-downs.
- **What the client sees.** Under an adjusted line the invoice and its PDF say "Courtesy discount of $100.00 from $800.00" or "No charge (value $400.00)"; a no-charge line's amount reads "No charge"; the totals show the amount before courtesy discounts and what they came to. The firm's reason is never printed.
- **Approval.** Someone who can't finalize asks for approval from the review sheet or the draft's page, with an optional note. The approver (the matter's lead attorney, an admin or the owner) finds it under "waiting for your approval" on the invoices list, and approves it or sends it back with a note. An approved draft can be finalized by whoever prepared it, and the record keeps who approved it. Any change to a draft after a request or an approval clears both: it is asked for again.
- **Found in the browser walkthrough and fixed.** Finalizing a draft with a write-down failed, because finalizing recomputed each line in full; it now keeps the write-down. A no-charge line read "$0.00"; it now reads "No charge". The approver had no total of what was written off; the totals now show it.
- **Review (one round).** Access, the approval reset and the firm-only reason came back clean. Fixed: after a move the lines below kept their old places, so the next move or split acted on the wrong line; a split of a line whose hours had been edited rewrote the recorded time (now refused); a split off the billing increment could bill more than the line (now refused); a duplicate dropped write-downs and no-charge marks, so a reissued invoice billed in full; moved time kept the old matter's rate; the audit log called every new event "Stored the PDF". Parked: the two low findings on firm-setting changes.
- **Not built, parked in OPEN-ITEMS:** UTBMS code pickers, write-downs in bulk, and a notification to the approver.

## Slice 4: corrections

Four PRs, each something a person can try: **4a** revising a sent invoice, and credit notes against what is still owed; **4b** refunds, and credit notes on paid invoices; **4c** a client's credit; **4d** simulated disputes. (4b and 4c were one PR in the first plan; two are easier to review.)

### Calls made for this slice

- **Every cent is paid, credited or due.** An invoice's total never changes. `amount_due = total − paid − credited − client credit used`, held by a check constraint, and an invoice is Paid exactly when nothing is due. This is stricter than Stripe, where a refund leaves an invoice marked paid though the money went back.
- **A refund says what happens to the bill.** Either the client no longer owes it (a credit note goes with it) or they still do (the invoice reopens for that amount). Nothing is refunded without one of the two.
- **Who may give money up.** Credit notes and refunds follow the approval rule: with approval on, the matter's lead attorney, an admin or the owner; with it off, anyone who sees billing. Revising is open to whoever can void, because the new draft needs approval anyway.
- **A credit note is a document.** Its number comes from its invoice (`HO-2026-0412-CN-01`, no gaps), its PDF is stored once, and it never changes. It can be voided while it only took money off what was owed. The reason (billing error, courtesy, duplicate, other) is the firm's; the note is what the client reads. "Billing error" is never printed.
- **Credit by line.** Pick lines and how much of each, or type another amount. A line's suggested credit is its share after the invoice's discount. Credited work stays billed: it isn't offered for billing again.
- **Trust stays trust.** A refund comes from the account its payment went into. Money that came from trust goes back to trust. Only money in operating can become a client's credit, so nothing held in trust is spent by applying one, and nothing from trust waits in operating. The processor's fee on a refunded card stays the firm's, from operating.
- **Revising** voids the invoice and opens a linked draft with the same lines, in one step, with a reason. It's offered while nothing is paid and no credit note stands. The recorded work moves to the new draft.
- **A changed balance ends an unfinished card payment.** A card left at the bank's step was for the old amount, so it can't be completed after a credit note, a recorded payment or a void changes what's due.

### 4a tasks

- [x] **Core:** `CREDIT_REASONS` and labels, `creditNoteNumber`, `creditableByLine` (each line's share after the discount, adding up to the total), the `credited` display status (closed by credit, nothing paid). Tests first.
- [x] **Database** (`credit_notes`, `credit_note_lines`, `invoices.credited_cents`): `credit_note_issue`, `credit_note_void`, `credit_note_set_pdf`, `credit_note_send`, `invoice_revise`; `invoice_duplicate` shares one copier with it; the pay page, the outbox, the list and the audit log learn both. RLS on both tables; tests in `packages/db/test/credit-notes.test.ts` first: the balance rule, the same key twice, too much credit, a bank transfer on its way, who may, walls, another firm, voiding, the lock against the service role, revising twice.
- [x] **Server:** the reads (which work before the migration is live), the actions, the credit note's PDF and its email to the outbox.
- [x] **Web:** Stripe's action row (Send, View PDF, More); Issue credit note; Credit notes on the invoice; Revise, with links both ways; credits on the pay page and in emails.
- [x] **E2E:** `local-revise-invoice.spec.ts`, with axe. Hand-off and OPEN-ITEMS.

### Slice 4a: built (2026-12-28)

Migration `20261228001016_credit_notes.sql`. Browser spec `apps/web/e2e/local-revise-invoice.spec.ts` (3 tests).

- **The invoice page's actions** follow Stripe's: Send invoice and View PDF stay out, and the rest is under **More** (Revise invoice, Issue credit note, Duplicate, Download PDF, Pause reminders, Mark uncollectible, Void invoice). An action that doesn't apply isn't listed. Revise and Void stay listed while a credit note stands, switched off, and say to void it first.
- **Issue credit note** opens a sheet: tick lines and change how much of each, or type another amount and what it's for; the reason (the firm's only); a note the client reads; whether to email it; and what's owed before and after. Each line offers its share after the invoice's discount, less what was credited before. It can't pass what is owed, and a bank transfer on its way counts as covered.
- **Credit notes** on the invoice lists each one with its PDF, reason and who issued it. Its menu downloads, emails or voids it. The totals gain a Credit notes row.
- **Credited** is a status of its own: an invoice closed by credit with nothing received. The Paid tab adds up money received, and the money bar's last figure is now "Received, last 30 days": payments by the day they came in, opening Payments. Credit never counts as income.
- **Revise invoice** takes a reason, voids the invoice and opens the linked draft in the editor. Both pages link to each other, the new PDF and email say which invoice it replaces, and the old one's payment page says a corrected invoice was issued once it has been.
- **The client's side:** the payment page lists each credit note's number and amount; a credit note's email carries its PDF, what's now due and the pay link. The firm's reason appears in neither.
- **Review (one round).** Fixed: a client could be charged a different amount from the one on the button, now that what is due can go up as well as down (the page sends the amount it showed, and any other is refused); a credit note and a card payment at the same moment could block each other (both now lock the invoice first); voiding an older credit note could reopen an invoice the firm had written off (it goes back to uncollectible); a transfer arriving ended a card payment that was still for the right amount; the payment page kept the old amount after a failed try; a credit note's email asked for money a transfer already covered; and closing an old part-paid invoice by credit counted its old payments as recent.
- **Tests.** `packages/core/src/billing/corrections.test.ts`, `packages/db/test/credit-notes.test.ts` (21), `apps/web/src/server/billing/corrections.test.ts` (8), `apps/web/src/lib/billing-email.test.ts`.

### 4b: how refunds work

- **What a refund is.** Money going back from one payment, up to what is left of it (`payments.refunded_cents`). An invoice's amount paid is what it received less what went back, so every cent stays paid, credited or due.
- **Two ways in.** *Refund* on a payment, for the client who still owes it (the invoice reopens) or no longer does (a credit note goes with it). *Issue credit note* on a paid invoice, where whatever passes the amount owed is refunded, newest payment first.
- **Which account.** The one the payment went into. A transfer from trust goes back to trust. The card fee on a refunded card isn't returned; it stays the firm's, from operating.
- **How it's sent.** A card or bank payment is refunded through the processor: a card at once, a bank transfer in three business days. A check, wire or cash is sent by the firm, which records its number. A refund that fails stays counted as owed to the client, and the invoice asks the firm to send it another way and record how.
- **A refund is written before it is sent.** The database keeps it as pending under the invoice's lock; then the processor is asked. One left unsent is picked up by the next billing run.
- **A credit note that refunded money can't be voided.** The money has gone.

### 4b tasks

- [x] **Core:** `allocateRefund` (newest payment first, or not enough), refund statuses and labels, the test card whose refund fails (4000 0000 0000 5126). Tests first.
- [x] **Database** (`refunds`, `payments.refunded_cents`, `credit_notes.refunded_cents`): `refund_create`, `refund_apply_event`, `refund_record_sent`, `refunds_to_work`; `credit_note_issue` on a paid invoice; `credit_note_void` refuses one that refunded; the pay page, outbox and audit log learn refunds. RLS; tests first: never more than was paid, never twice, trust to trust, the same key twice, who may, walls, a failed refund, reopening a written-off invoice.
- [x] **Server:** `refund` and `settleRefund` on `PaymentProvider`, the refund events, the billing run, the refund email.
- [x] **Web:** Refund on a payment; the refund on a credit note; refunds under their payment on the invoice, the pay page and the Payments tab; what to do when one fails.
- [x] **E2E:** `local-refunds.spec.ts`, with axe. Hand-off and OPEN-ITEMS.

### Slice 4b: built (2026-12-28)

Migration `20261228001019_refunds.sql`. Browser spec `apps/web/e2e/local-refunds.spec.ts` (4 tests).

- **Refund** is a button on each payment that has something left to give back, for whoever may issue a credit note. Its sheet asks how much, then "Does the client still owe this amount?". *No, credit it* sends a credit note with the refund, so the invoice stays settled. *Yes, they still owe it* takes a reason and opens the invoice again. It says how the money goes back, that a payment into trust is refunded out of trust, and that the card fee isn't returned.
- **Issue credit note** is now offered on a paid invoice. What it takes past the amount owed is listed under "Goes back to the client", payment by payment, newest first, with a field for the number of any check or wire the firm sends.
- **Where refunds show.** Under their payment on the invoice, with their status (On its way, Refunded, Not sent); as a Refunded row in the invoice's totals; on the client's payment page; and on the Payments tab, which has a Refunded filter and the month's refunds under its figures. A payment reads "Partly refunded" or "Refunded". The money bar's "Received, last 30 days" is less what went back.
- **When a refund fails**, the invoice says the client is still owed the money, with *Record how you sent it* (check, wire or cash, its number and day). The client's page keeps saying it is on its way. The Payments tab flags it too.
- **The client is told** by email of a refund the processor makes: how much, where to, the credit note if there is one, and what is now due. The firm's reason is never in it. A check, wire or cash refund emails nobody.
- **The billing run** (`/api/cron/billing`, and the test clock) sends any refund left unsent and settles bank refunds whose day has come.
- **Differs from the outline:** the test card whose refund fails is Stripe's 4000 0000 0000 5126, on the payment page's own list.
- **Review (one round).** Fixed: a refund with a credit note could end a card payment the client was partway through, because the amount due passed through a figure nobody owed (the refund and the credit now change the invoice in one step); a refund's email could ask for money on an invoice voided since; pressing Refund again with the other answer, after a lost reply, reported the first one as done (it is refused, and says to reload); and the client could be told of a refund the processor never took (the email waits for it).
- **Tests.** `packages/core/src/billing/corrections.test.ts`, `packages/db/test/refunds.test.ts` (15), `apps/web/src/server/billing/refunds.test.ts` (8).

### 4c tasks: a client's credit

- [x] **Core:** `allocateReturn` (what of a payment is refunded, kept, or given back as credit). Tests first.
- [x] **Database** (`client_credits`, `client_credit_uses`, `invoices.client_credit_cents`, `payments.kept_cents`): keep a credit note's excess as the client's credit (operating money only), apply it when their next invoice is finalized, return it when that invoice is voided, refund it. Tests first: never spent twice, two people at once, nothing from trust.
- [x] **Server and web:** refund or keep on a credit note; the credit on the draft's review, the invoice, the PDF, the pay page and the Payments tab.
- [x] **E2E** and docs.

### Slice 4c: built (2026-12-28)

Migration `20261228001020_client_credit.sql`. Browser spec `apps/web/e2e/local-refunds-credit.spec.ts` (4 tests).

- **Keep it as their credit** sits beside *Refund it* on a credit note that takes back money already paid. Money in operating is kept, newest payment first. Money from trust is refunded, and only for what the rest can't cover. The credit note says how much was kept, and can't be voided.
- **It pays the client's next invoice by itself**, oldest credit first, when that invoice is finalized. The review shows *Client's credit* and what is due after it, read again each time the review opens. If another invoice has used the credit since, finalizing stops and the review shows the new amount. An invoice the credit covers in full is paid; its email says so and asks for nothing.
- **Which invoices.** The same client's. Credit from a matter whose access is limited is used on that matter only, so another matter's invoice never shows that it exists. New matters start with limited access, so this is the usual case. What the client reads says "toward a later invoice", which is true either way.
- **Voiding or revising** an invoice gives back the credit it used. An invoice that credit paid in full can be voided too, as long as no money was received on it.
- **Client credit** on the Payments tab lists what is left, by client, with where it came from and where it can be used. *Refund* sends it back the way it was paid, with a reason.
- **Two clients merged** share their credit: it belongs to whoever the invoice's client is, so nothing has to move.
- **Closing a matter** lists credit left on it under billing, until it is used, refunded, or left with a reason.
- **Differs from the outline:** the credit is kept as pieces of real payments, not as one balance per client, so each cent can be refunded the way it came and nothing from trust can become credit.
- **Review (one round).** Fixed: an invoice paid entirely by credit couldn't be voided or revised; the client was told the credit comes off their next invoice when it might not; *Keep* could refund a newer trust payment while an older check could be kept; the Payments tab's total left out credit past the first 200; a $0.00 invoice said the client's credit paid it; the review could show credit another invoice had used; and closing a matter didn't mention credit left on it.
- **Tests.** `packages/core/src/billing/corrections.test.ts`, `packages/db/test/client-credit.test.ts` (17), `packages/db/test/closing.test.ts`, `apps/web/src/server/billing/client-credit.test.ts` (3).

### 4d tasks: disputes

- [x] **Core:** the dispute test card (4000 0000 0000 0259), dispute reasons and statuses.
- [x] **Database** (`payment_disputes`, evidence files): opened, evidence sent, won or lost on the billing clock; a lost dispute takes the payment back and the invoice reopens; its fee is the firm's, from operating.
- [x] **Server and web:** the dispute on the invoice and the Payments tab, the response with files, reminders held while one is open.
- [x] **E2E** and docs.

### Slice 4d: built (2026-12-28)

Migration `20261228001037_disputes.sql`. Browser spec `apps/web/e2e/local-refunds-dispute.spec.ts` (4 tests).

- **Paying with 4000 0000 0000 0259** succeeds, and the client's bank then disputes the payment. The invoice stays paid. It says why the client disputed it, how much the bank holds, and the last day to answer, 14 days on.
- **Respond** opens an answer drafted from dates and amounts. It names no work, because a bank reads it. Files go with it: PDF, JPEG or PNG, up to 5 files and 4 MB in all. The invoice's own PDF goes only if someone ticks it, since its lines describe the work. The firm answers once, and *See the answer* shows what was sent.
- **Accept dispute** lets the client keep the money, after saying what will be owed again. Whoever may issue a credit note may answer or accept.
- **The bank decides** 7 days after the answer, on the billing clock. An answer that contains `losing_evidence` loses, as Stripe's test value does. Not answering in time loses too.
- **Lost:** the payment is taken back, the invoice is owed again and the client's page says their bank returned the money. Credit kept from that payment goes too, from any invoice that used it. **Won:** nothing changed.
- **The $15.00 fee** is the firm's, from operating, won or lost.
- **While a dispute is open**, nothing more of the payment is refunded or kept, credit kept from it waits, and no reminder goes out. After a loss, reminders stay off until someone resumes them.
- **Who hears:** the matter's lead and the firm's billing people, when a dispute opens and when the bank decides. Owners and admins hear when no lead does. An answer marks the first notice read for everyone.
- **Payments** asks for the answer that is due soonest, has a Disputed filter, and counts dispute fees and money held by banks.
- **Closing a matter** lists an open dispute under billing.
- **Review (one round).** Fixed: credit could be used on an invoice finalized at the moment its payment was disputed; the notices gave the whole disputed amount as owed on the invoice when part of it had been kept as credit; an old payment's dispute was missing from the Payments tab in a firm with more than 500 newer payments; that tab showed the payment's amount, not the dispute's; the drafted answer could say the client opened the invoice when only the firm had; files close to 4.5 MB could be refused by the host with a message about the connection; and line breaks counted twice toward the answer's limit.
- **Tests.** `packages/core/src/billing/disputes.test.ts` (9), `packages/db/test/disputes.test.ts` (20), `apps/web/src/server/billing/disputes.test.ts` (8), and one in each of the notifications and closing tests.

## Slice 5: billing across the firm

Four PRs, each something a person can try: **5a** billing runs; **5b** the Overview, exports, and billing on Clients' pages; **5c** matter budgets and retainer requests; **5d** the billing settings page.

### Calls made for this slice

- **A run is a batch of ordinary drafts.** One invoice per matter, each with that matter's unbilled work up to a day. After that every invoice is reviewed, approved, finalized, sent, voided or deleted as any other is, and the run's page only gathers them.
- **Fee terms decide what a run bills.** Time goes on the draft for hourly and retainer matters, and for those with no fee terms set. On flat-fee, contingency and pro bono matters only expenses do: their time isn't billed by the hour. The row says so.
- **Work up to a day.** The last day of last month, until someone picks another. Later work stays unbilled.
- **A matter with a draft already** is listed and not ticked, so nobody gets two bills by accident.
- **What doesn't fit stays unbilled.** An invoice holds 500 lines. A run takes the oldest work first and says what it left.
- **Each invoice stands alone.** Approving or sending many goes one invoice at a time, from the page, and one that fails is named and doesn't stop the rest. What is done is done: the page shows each invoice's own state, so a run can be picked up later by anyone.
- **Who runs it:** whoever sees billing, over the matters they can open. A run shows each reader only the invoices they can open, and its counts and totals are of those. Nothing says that there are others.
- **Realization is billed ÷ worked value; collection is collected ÷ billed.** Worked value is hours at the rate recorded, before write-downs. What time was billed for is after write-downs, discounts, adjustments and credit notes. What was collected counts payments and the client's own credit. Both are by the invoice's issue date, so a month's figures settle once its invoices go out. Drafts and void invoices don't count; uncollectible ones do.
- **"By attorney" is the matter's lead,** not who did the work: an invoice is paid as a whole, so what was collected can't be split among timekeepers without a rule the firm hasn't given.
- **Collected by month is money into operating,** in the month it came, less what has gone back of it since by refund or dispute. Money put into trust isn't the firm's and isn't counted. The money bar on Invoices does count it, since that shows what clients have paid.
- **No trust balance,** as before. A retainer request says what was asked and what came in, not what is left.

### 5a tasks: billing runs

- [x] **Core:** `lastDayOfLastMonth`, `runBillsTime` for which fee terms bill time, and `runStep` for what an invoice in a run waits for. Unit tests first.
- [x] **Database:** `billing_runs` with row-level security; `invoices.billing_run_id`; `billing_run_candidates(through)`, each matter with unbilled work, its hours, amounts, oldest day and whether it has a draft; `billing_run_create(through, matters, key)`, once per key, every draft or none; `billing_run_left`. Tests: a walled matter is never listed or counted, the same work never lands on two invoices, a repeat makes nothing twice, fee terms, and the 500-line limit.
- [x] **Server and web:** Bill clients, on Invoices: pick a day, filter by client, lead attorney, practice area and smallest amount, tick matters, create the drafts. The run's page: its invoices by what they wait for, with Ask for approval, Approve, and Finalize and send for those ticked. Past runs.
- [x] **E2E** and docs.

### Slice 5a: built

Migration `20261228001550_billing_runs.sql`, live. Browser spec `apps/web/e2e/local-run-billing.spec.ts` (5 tests).

- **Bill clients** (`/invoices/runs`) lists every matter with unbilled work up to a day. A matter that has a draft already, or nothing to charge, starts unticked. What a filter hides isn't billed, even if it is ticked.
- **A run** (`/invoices/runs/<id>`) groups its invoices: to review, waiting for approval, approved, finalized, paid, void or uncollectible. Each person is offered only what they can do. An invoice's own page links back to its run.
- **Finalize and send** goes one invoice at a time from the page. One that names nobody under Bill to, or comes to $0.00, is left as a draft, since finalizing can't be undone. What failed stays ticked, with the reason beside it. An email the mail server hasn't taken yet is said to be waiting, never sent.
- **Leaving the page** stops the batch after the invoice in hand. Closing or reloading it asks first.
- **One finalized but not sent** can be ticked again and is only sent.
- **Runs in one firm go one at a time.** A second waits, then bills what the first left.
- **Where email isn't set up,** the button says Finalize, and nothing claims to have been sent.
- **Every draft that bills recorded time** now keeps who worked it after they leave the firm, and the task and activity codes it was recorded with, whether a run or the editor wrote it.
- **Review (one round).** Seven findings, all fixed: a changed choice after a dropped connection opened the first run; a $0.00 invoice was finalized and then couldn't be sent; emails still waiting were called sent; the batch went on after someone left the page; someone who had left the firm lost their name on the lines; task and activity codes were dropped; and a run could bill an entry as it was before an edit that was still saving.
- **Tests.** `packages/core/src/billing/runs.test.ts` (3), `packages/db/test/billing-runs.test.ts` (11), `apps/web/src/server/billing/runs.test.ts` (5) and `apps/web/src/components/billing/billing-runs.test.tsx` (7).

### 5b tasks: the Overview, exports, and Clients

- [x] **Core and server:** the ages, periods and rates in core; the figures read as the member from the tables, with no database functions of their own, so there is no migration.
- [x] **Overview tab:** what is owed by age (not due yet, 1–30, 31–60, 61–90, over 90 days) with the clients behind each, collected this month and in the last twelve, unbilled work by age, and realization and collection by attorney and practice area.
- [x] **Exports,** as its own PR:
  - **Lists:** Export on Invoices (the list as filtered), and on Time, Expenses and Payments (between two days, mine or everyone's as the page shows), to CSV or Excel. Up to 10,000 rows. Each export is in the audit log, with how many rows and never what was in them. A person exports only what they can see.
  - **LEDES 1998B** for one issued invoice, from its menu, checked against a fixture file. The first export asks for what Spector doesn't hold: the firm's tax ID (an owner or admin sets it once), the client's code and the client's own matter number (kept on the matter).
  - **How an invoice maps to LEDES:** time is a fee line with its hours, rate and codes; an expense has the code for its type; a flat fee, an adjustment and a discount are invoice-level adjustments, as the format has it. The format has no field for tax, so tax is an expense line of its own. The lines always add up to the invoice's total. Payments and credit notes aren't in the file.
  - **What the file can't say** is shown before it is downloaded, such as time lines with no task code, which many clients' systems refuse.
- [x] **Clients** (M1's pages, agreed with its owner on Dec 28), as its own PR:
  - **Billing card** beside `RecordAgreements` on the client and matter records. It loads its own data and only reads and links, so each file gains an import and a line.
  - **Due column:** in `CLIENT_TABLE.columns` (`packages/core/src/crm/columns.ts`) and not in `CLIENT_DEFAULTS`, so people choose it in Edit columns. Someone who can't see billing isn't offered it, and the export (`server/crm/export.ts`) never gives it to them.
  - **Needs attention:** the rule is in three places that have to agree: `NEEDS_ATTENTION` in `server/crm/clients.ts`, the `attention` filter in `packages/core/src/crm/filters.ts`, and the cell in `clients-index.tsx`. They read `public.client_index`, so overdue invoices are a count column at its end, 0 for anyone who can't see billing.
  - **Speed:** the list and its count timed with a few hundred clients, the tables analyzed while nearly empty and then filled.

### Slice 5b: the Overview, built

No migration. Browser spec `apps/web/e2e/local-run-overview.spec.ts` (5 tests).

- **Overview** (`/invoices/overview`) is the last of billing's tabs, for people who see billing. Every figure is of the matters the reader can open, and nothing says that there are others.
- **Four figures at the top:** owed to the firm, past due, collected this month, and not billed yet. Each opens what is behind it.
- **What is owed, by age,** as bars that open the invoice list narrowed to those due dates, then a row for each client. The 25 clients who owe most are listed, and the page says so when there are more.
- **Collected** is a column a month for twelve months, with the amount in a tip on each. Table shows the same months as rows.
- **Not billed yet** is by how long ago the work was done, under the rule a billing run uses, so the total is what Bill clients would bill through today. It is left out until billing runs are in the database.
- **Realization and collection** by lead attorney or practice area, for the last 12 months, this year, or the last 90 days.
- **Review (one round).** Three findings, all fixed: time recorded before its person had a rate made realization too high; the page said everything was billed when the work left had no rate yet; and on a phone each bar was drawn on its own width.
- **Tests.** `packages/core/src/billing/overview.test.ts` (5), `apps/web/src/server/billing/overview.test.ts` (6) and `apps/web/src/components/billing/billing-overview.test.tsx` (7).

### Slice 5b: exports, built

Migration `20261228001557_billing_exports.sql`. Browser spec `apps/web/e2e/local-run-exports.spec.ts` (6 tests).

- **Export** on Invoices takes the list as filtered, every page of it. On Time, Expenses and Payments it asks for two days; Time starts from the week shown, the others from this month. Time and expenses are mine or everyone's as the page shows.
- **CSV or Excel.** Amounts are plain numbers with two decimals, days are dates, hours are decimal. Up to 10,000 rows; over that it says so and makes no file.
- **An expense's amount** is what it cost, whether or not the client pays it; the Billable column says which.
- **The audit log** says "Exported 12 invoices to Excel", and for LEDES names the invoice, on its matter.
- **LEDES 1998B** is in an issued invoice's More menu. It asks for the firm's tax ID, the client's code and the client's matter number, keeps them, and starts the client's next matter from the same code. Before the download it says which time lines have no task code or timekeeper, and lists the timekeeper IDs the file uses, for the firm to register with the client.
- **Someone who can only view the matter** exports with the codes as they are, and can't change them.
- **An old page never undoes a newer code or tax ID.** If someone changed them since, the dialog shows what they are now and asks for another look. Only owners and admins send the tax ID; everyone else's file has the one that is kept.
- **A LEDES file is never wrong about the total.** If the lines didn't add up to the invoice, no file would be made.
- **For Clients, next:** migration `20261228001558_client_due.sql` puts a client's overdue invoices and what they owe at the end of `client_index`, so they are live before the Clients page reads them. Someone who can't see billing gets 0. `packages/db/test/client-due.test.ts` holds what the list may cost with 250 clients.
- **Tests.** `packages/core/src/billing/ledes.test.ts` (14, against `ledes-1998b.txt`, written by hand from the LEDES field list), `packages/db/test/billing-exports.test.ts` (8), `apps/web/src/server/billing/exports.test.ts` (9) and `apps/web/src/components/billing/export-dialogs.test.tsx` (7).

### Slice 5b: billing on Clients' pages, built

The view's columns came with the exports (`20261228001558_client_due.sql`), so this has no migration. Browser spec `apps/web/e2e/local-run-clients.spec.ts` (6 tests).

- **Billing,** a section of a client's and a matter's record under Agreements: what is due and how much of it is overdue, what isn't billed yet, the client's credit, and the five newest invoices. It only reads and links.
- **Amount due** is a column people can add to the clients list. It says how many invoices are overdue beside the amount. The list adds it up only when a column shows it.
- **Needs attention** includes clients with an overdue invoice. The tab, its count and the filter find the same clients.
- **Who sees it:** people who see billing, over the matters they can open. Anyone else has no Billing section and isn't offered the column, a link that names it doesn't show it, an export leaves it out, and an overdue invoice never puts a client on their list.
- **Speed.** Needs attention finds the firm's overdue invoices once and not for every client. With 254 clients and 1,000 invoices its count takes an owner 144 ms, against 163 before invoices were part of it.
- **Tests.** `apps/web/src/server/billing/record.test.ts` (4), `apps/web/src/components/billing/record-billing.test.tsx` (4), and `packages/db/test/client-due.test.ts` (2).

### 5c tasks: budgets and retainer requests

Two PRs: **budgets**, then **retainer requests**.

**Budgets: calls made**

- **A budget is for fees,** as clients set them: time and flat fees, before tax. Expenses don't count, and the page says so.
- **Used is billed plus not billed yet:** fees on issued invoices after discounts, adjustments and credit notes, fees on drafts, and unbilled time by the rule a billing run has. A void invoice doesn't count, and its work is unbilled again. On flat-fee, contingency and pro bono matters time isn't billed by the hour, so only what is invoiced counts.
- **It warns and never blocks.** Nobody is stopped from recording time or sending an invoice.
- **Who sets it:** anyone who sees billing for the matter and can do more than view it. The audit log keeps each change. Paralegals and staff don't see it, as they don't see billing.
- **The lead is told once at 80% and once at 100%.** A new budget starts that over. If nobody leads the matter, its owners and admins are told. Whoever sets a budget that is already past a mark sees it there and isn't also told.
- **No new table.** `matter_billing` (from exports) holds billing's own facts about a matter, with its access rules and the view-only guard. The budget is two columns on it: the amount, and the mark the lead was last told of.

**Budgets: tasks**

- [x] **Core:** `budgetState(used, budget)`: the share used, what is left or over, and whether that is under 80%, near or over. Unit tests first.
- [x] **Database:** the columns; `private.matter_fees` (issued, on drafts, not billed yet); `matter_budget` to read, `matter_budget_set` to set, change or remove, refusing a stale page; the notice, worked out when a change is committed (an invoice's lines and totals are written in steps), from time entries, invoices and a matter's fee terms. Tests: the sum against each kind of invoice, a walled matter, a paralegal, a viewer, two marks told once each, a raised budget, a matter with no lead, and that a paralegal's own time entry still tells the lead.
- [x] **On the matter:** in its Billing section, a bar with what is used of the budget, what is left or over, and Set budget or Change.
- [x] **On its drafts:** one line from 80%, counting the draft.
- [x] **The notice** in the inbox, opening the matter.
- [x] **Seed:** one matter near its budget. **Browser spec:** set one, pass 80% by recording time, see it on the draft, and the lead's notice.

**Budgets: built** (`20261228001561_matter_budgets.sql`)

- `private.matter_fees(matter)` adds the fees up for the whole matter, whoever's work set it off, so members can't ask it. `matter_budget(matter)` gives the budget and what is used to those who see the matter's billing.
- The lead is told by `private.tell_budget`, from triggers that run when a change is committed. A rejected change tells nobody.
- A draft's line counts the draft as it was last saved.
- Billing lines in the audit log are read by whoever sees billing (`audit_billing_select`): `billing.`, `invoice.` and `retainer.` actions.
- On a matter the reader can only view, the Billing section leaves out Not billed yet, since they could bill none of it.
- **Tests.** `packages/core/src/billing/budget.test.ts` (2), `packages/db/test/matter-budgets.test.ts` (20), `apps/web/src/server/billing/budget.test.ts` (4), `apps/web/src/components/billing/matter-budget.test.tsx` (6), and one each in the record's and the notifications' tests. Browser: `local-run-budgets`.

**Retainer requests: calls made**

- **A request is for one matter,** with an amount, an optional note to the client and a day to pay by. It isn't an invoice: nothing is earned, so it never counts as billed, collected or overdue in the Overview.
- **The money goes into trust, whole.** A payment belongs to an invoice or to a request, never both, and one on a request can only go to trust. A card's fee is charged to operating, as for every payment, and the client pays exactly what was asked.
- **The same payment page and processor** as an invoice, with its own link. It names the matter and the firm, and says the money is held in trust for the client until it's earned.
- **Email** goes to the outbox. There is no mail provider yet, so nothing leaves until there is one; the link can be copied.
- **Asked and paid, never a balance.** A Retainers page lists each request with what was asked, what came in and when. What is left in trust stays in the firm's trust accounting, and the page says so.
- **Part payments** by check, wire or cash are recorded by hand, up to what was asked. Online, the client pays the rest at once.
- **A request can be canceled** while nothing is on its way. What has already come in stays recorded.
- **Not in it:** reminders for requests, evergreen retainers that ask by themselves when trust runs low (Spector doesn't know the balance), and refunds from trust.

**Retainer requests: tasks**

- [x] **Database:** `retainer_requests` with row-level security, the view-only guard and its audit lines; payments that belong to a request; its link and page; the events that settle it. Every reader of payments checked, since a payment may now have no invoice: its read policy, the Payments list, exports (`paymentSheetOn`), the Overview, the clock, refunds and disputes. The view-only guard on payments, their events and refunds finds the matter through the request too. Tests: trust only, card fee from operating, paid once under two clicks, a walled matter, who can read a payment on a request, and a viewer writing one.
- [x] **Asking:** Request retainer from a matter's Billing section and from the Retainers page, with a preview of the email.
- [x] **Paying:** the payment page, by card or bank transfer, and Record payment for the rest.
- [x] **The list,** with status and search, and the request's own page with its timeline.
- [x] **Seed and browser spec:** ask, pay as the client, see it in the list, and see that the card fee is the firm's.

**Retainer requests: built** (`20261228001563_retainer_requests.sql`)

- `retainer_ask`, `retainer_send`, `retainer_cancel` and `retainer_payment_record` are for whoever sees the matter's billing and can do more than view it. `retainer_page` and `retainer_payment_start` serve the payment page by its token, and only the server can call them with one.
- A payment has an invoice or a request, never both, and one on a request must be to trust (a check on the table). An open request holds one unfinished online payment at a time.
- `payment_apply_event`, `email_outbox_claim` and `email_outbox_finish` handle both kinds. What they did for invoices is unchanged.
- **Asking** is in a matter's Billing section, where its open requests are listed, and on the Retainers tab. The email is previewed as it is written, and goes to the outbox.
- **The payment page** is the invoice's, with the request's amount and a line saying the money is held in trust. It leaves out the firm's payment instructions, which are for invoices and may name its operating account.
- A closed matter takes no new request.
- **The Retainers tab** filters by All, Waiting, Paid and Canceled, and has a search. Each request has its own page with what is left to pay, its payments and its history. Both say that what is left in trust is in the firm's trust accounting.
- Payments and its export name the request where an invoice's number would be, so that column is now called For.
- Until the migration is applied, the tab leads back to Invoices and matters don't offer to ask.
- **Tests.** `packages/db/test/retainer-requests.test.ts` (28), one in `seed-invoices.test.ts`, `apps/web/src/server/billing/retainers.test.ts` (11) and `apps/web/src/components/billing/retainers.test.tsx` (13). Browser: `local-run-retainers` (8).

### 5d tasks: billing settings

Four PRs: the **settings page**, the **firm's lists** (expense types and flat fees), **task and activity codes**, then **sales tax**.

**The settings page: calls made**

- **Settings, Invoicing,** beside the firm's other settings, with a link from Invoices' tabs. Owners and admins change it; whoever else sees billing reads it. Reminders move here from the Payments tab.
- **One form, one Save,** as Settings, Firm. Only what changed is written, and each change is in the audit log with what it was and what it became. Payment instructions are where a fraudster would put their own account, so their old and new words are both kept.
- **Numbers.** The prefix can change at any time; the count goes on. The first number can change only until an invoice has taken one. The page shows the next invoice's number.
- **Payment instructions come in two:** for invoices (operating), and for retainers (trust). A retainer's page shows only the second.
- **The time increment is kept on each invoice.** Today every reader works hours out from the firm's setting, so changing it would change the hours on bills already sent. An issued invoice keeps the increment it was billed by; drafts and unbilled time take the new one, and a draft whose amounts change needs approval again.
- **Increments offered:** 6, 15 and 30 minutes, which are exact in hundredths of an hour, as LEDES files need.
- **Approval.** Turning it on makes every draft wait for its attorney. Turning it off lets anyone who sees billing finalize, and the page says so first.

**The settings page: tasks**

- [x] **Database:** the trust instructions; the increment on each invoice, kept in step while it is a draft; `billing_settings_set` for owners and admins, with drafts locked before the settings change; the audit lines; the next number to show; `pay_page`, `retainer_page` and `work_items` reading the right increment and instructions. Tests: who may change it, each field's limits, a sent invoice's hours after a change, a draft's amounts and approval, a write-down larger than the new amount, the first number once one is taken, and approval on and off.
- [x] **Page:** the form, its read-only view, and the link from Invoices. The invoice's page, PDF, payment page and LEDES file read the invoice's own increment.
- [x] **Browser spec:** change the prefix and terms and see them on a new invoice; set trust instructions and see them on a retainer's page and not on an invoice's; Sam reads and can't change; Priya sees nothing.

**The settings page: built** (`20261228001566_billing_settings.sql`)

- Settings, Invoicing: invoice numbers, what invoices say, how clients pay, time and approval, payment reminders, and the tax ID for LEDES files. Settings at the end of Invoices' tabs opens it, for whoever sees billing. Reminders moved here from the Payments tab.
- `billing_settings_set` takes only the settings that changed, so two admins changing different ones keep both. Owners and admins only; the table's own rule decides who reads them. Each change is an audit line (`billing.settings_changed`) with what it was and what it became.
- `invoices.time_increment_minutes` is the increment an invoice was billed by. A trigger keeps it in step with the firm's while the invoice is a draft. The invoice's page, PDF, payment page, LEDES file, the Overview and the Time and Expenses lists read it, so a new rounding never changes the hours on an issued invoice.
- A new rounding works every draft out again. A draft whose amounts change needs approval again, and its history says who changed the rounding. The other drafts keep their approval but take a new version, so an editor open on one is told to reload.
- A write-down that would be more than a line's new amount is lowered to it, and the draft's history says so. Changing the rounding back doesn't raise it again; the page says that before saving.
- Time nobody has billed counts toward its matter's budget at the new rounding, so the change can send a budget notice.
- Turning approval off clears the approvals drafts have. Turning it on makes every draft wait.
- Starting a draft holds the settings (`invoices_increment`), so one started during a change ends up with the new ones.
- `trust_payment_instructions` shows on a retainer's payment page, and never on an invoice's.
- It replaces `copy_to_draft` (from `20261228001016`), `work_items` (`20261228001554`), `pay_page` (`20261228001037`) and `retainer_page` (`20261228001563`).
- Until the migration is applied, the page says it opens in a few minutes, and invoices read the firm's increment as before.
- **Tests.** `packages/db/test/billing-settings.test.ts` (15), `apps/web/src/lib/billing-settings.test.ts` (4), `apps/web/src/server/billing/settings.test.ts` (5) and `apps/web/src/components/billing/billing-settings.test.tsx` (8). Browser: `local-run-settings` (8).

**The firm's lists: calls made**

- **Tabs in Settings, Invoicing:** General, Expense types, Flat fees. Owners and admins change the lists; the rest read them as they read the settings.
- **An expense type** is a name and the LEDES code it goes out as. Every firm starts with the seven there are today, under the same keys, so nothing recorded changes. Other can be renamed but not removed: it is what an expense gets when it says nothing.
- **Removing a type** deletes it when no expense has it, and otherwise keeps it on those expenses and out of the choices. Adding a type with a removed one's name brings that one back.
- **A flat fee** is a name, a price and what the invoice says. Picking one in the editor fills the line in, and the line is then its own: changing the flat fee later changes no invoice, so removing one deletes it.
- **Not in it:** prices for expense types (a rate per copy or per mile), and flat fees that apply to a matter by themselves.

**The firm's lists: tasks**

- [x] **Database:** `expense_types` and `billing_items` with row-level security, seeded for every firm and for each new one; `expenses.expense_type` a key into the first; saving and removing for owners and admins, with audit lines. Tests: who may change and read them, a type in use, a type brought back, two types with one name, a new expense with a removed type, a firm that is deleted, and a new firm's list.
- [x] **Settings:** the tabs and the two lists, with a sheet to add or change one.
- [x] **Expenses** choose from the firm's list. Exports use its names, and the LEDES file its codes.
- [x] **The editor's Add item** offers the firm's flat fees.
- [x] **Browser spec:** add a type and record an expense with it; remove it; add a flat fee and bill it.

**The firm's lists: built** (`20261228001567_billing_lists.sql`)

- `expense_types` holds each firm's types by a key that never changes, which is what `expenses.expense_type` holds. The seven every firm starts with keep the keys they had, so no recorded expense changed. Any member reads them: a paralegal records expenses too.
- `billing_items` holds the flat fees. Whoever sees billing reads them.
- `expense_type_save`, `expense_type_remove`, `billing_item_save` and `billing_item_remove` are owners' and admins'. Each change is an audit line (`billing.expense_type_*`, `billing.flat_fee_*`).
- An expense that is new, or whose type changes, takes a type the firm has now (`expenses_type_offered`). One recorded with a type that was removed later keeps it, and its sheet shows it as removed.
- Settings, Invoicing has three tabs, each its own page. Removing a type or a flat fee has Undo, which adds it again by its name.
- The expense export uses the firm's names. The LEDES file uses its codes, and `invoice_lines.expense_code` keeps the one each expense was issued with (`invoices_expense_codes`), so changing a type's code later doesn't change the file of an invoice already sent. An expense line typed into an invoice has no type, so it goes out as E124, Other.
- Add item in the editor lists the flat fees under "Your flat fees", with their prices.
- Until the migration is applied, expenses choose from the seven, there are no flat fees, and the two pages say they open in a few minutes.
- The local firm starts with three flat fees.
- **Tests.** `packages/db/test/billing-lists.test.ts` (10), `apps/web/src/server/billing/lists.test.ts` (5) and `apps/web/src/components/billing/billing-lists.test.tsx` (8). Browser: `local-run-lists` (7).

**Task and activity codes: calls made**

- **The codes** are UTBMS's: the litigation, counseling, project and bankruptcy tasks, and activities A101 to A112. A phase that has tasks under it (L100, B200) isn't offered, since a client's system wants the task. A client's own codes and the e-discovery set aren't in it.
- **Where they are:** on a time entry, and on an invoice's time lines. Both are optional. Expenses and flat fees have none here (a flat fee's line has no place for one in our file yet).
- **When they show.** The two fields are open on a litigation matter (by its practice area), on any matter of a client that has a LEDES client code, and on an entry that has a code already. Anywhere else, Add task code opens them, so a firm can code its first matter before it has made a LEDES file.
- **None is an answer.** Today an empty code on a draft's line is filled from its time entry whenever the draft is saved. A line that says what its codes are, none included, now keeps that. A line that says nothing (a billing run's) still takes its entry's.
- **A line's codes are its own.** Changing them on a draft doesn't change the time entry, as with its words and hours.
- **They show** beside an entry's words in the Time list and on a draft's line, never on the invoice the client reads. The LEDES file and the time export have them already.
- **The meeting an entry came from.** `time_entries` also takes an optional `meeting_id`, so Meetings can say which time was logged from a meeting. Moving an entry to another matter clears it.

**Task and activity codes: tasks**

- [x] **Core:** the code sets with their labels, a lookup by code, and the check on one.
- [x] **Database:** a draft's line keeps the codes it names, none included; whether a matter's fields are open; `time_entries.meeting_id`, taken by `time_entry_save`. Tests: a code changed and cleared on a draft, a run's lines, who may ask about a matter, a meeting on another matter or that the person can't open.
- [x] **Time entries:** the two fields in the sheet, and the codes in the list.
- [x] **The editor:** the two fields on a time line, and Add task code in its menu.
- [x] **Public pages:** the seven that say Spector's LEDES files go out without task codes.
- [x] **Browser spec:** code an entry, bill it, change one code and clear the other on the draft, and find them in the LEDES file.

**Task and activity codes: built** (`20261228001570_time_codes.sql`)

- Core's `TASK_SETS` and `ACTIVITY_CODES` (`packages/core/src/billing/codes.ts`) are the lists both screens offer. A code from elsewhere that isn't in them stays a choice where it is.
- `write_invoice_lines` reads a line's `task_code` and `activity_code`. A line that has the keys keeps what they say, none included; a line without them (a billing run's, or a page opened before this went live) takes its entry's.
- `private.matter_takes_codes` says whether a matter's time is asked for codes. Practice areas are the firm's own words, so it looks for "litigat" and "bankrupt" in them.
- `time_entry_save` takes `task_code` and `activity_code` when they are sent, and `meeting_id` when an entry is made: a meeting on the same matter that the person can open. Once the entry or the meeting is on another matter, the link is cleared. Its signature is the one it had.
- The LEDES dialog says where codes go when a file has lines without them.
- Four of the local firm's entries on the Bellhaven dispute start with codes.
- **Tests.** `packages/db/test/time-codes.test.ts`, `packages/core/src/billing/codes.test.ts`, `apps/web/src/server/billing/task-codes.test.ts` and `apps/web/src/components/billing/time-sheet.test.tsx`. Browser: `local-run-task-codes` (4).

**Sales tax: calls made**

- **Off until a firm adds a rate.** Most states don't tax legal services; Hawaii, New Mexico and South Dakota do. Spector never says what is taxable or at what rate: the firm does.
- **A rate** has a name the client reads ("New Mexico gross receipts tax"), a percentage to four decimals (Hawaii passes on 4.712%), and a note on where it applies, for the firm. Owners and admins keep them in Settings, Invoicing, Sales tax. One can be added to new invoices by default.
- **One rate on an invoice, or none,** in the editor's Tax row. A new draft starts with the default. A client in another state often owes none, so None is one click.
- **Every line is taxed unless it's marked Not taxed,** from the line's menu. States differ on reimbursed expenses, so Spector doesn't guess.
- **The sum:** the taxed lines, less their share of the discount, times the rate, rounded once to the cent. A firm that writes everything down to nothing owes no tax on it.
- **An invoice keeps its own copy** of the rate's name and percentage. When the rate changes, a draft that has the old one says so and offers the new one, as hourly rates do. An issued invoice never changes.
- **A removed rate** stays on the drafts and invoices that have it, and can't be chosen again. Removing has Undo.
- **A credit note's amounts include tax,** so what is typed is what the client gets back. The note says how much of it is tax. Crediting an invoice in full credits its tax to the cent.
- **Fees are before tax** on the Overview and in budgets, and a credit's tax doesn't count against them.
- **The invoice export** gains the taxable amount, the tax, its name, and the tax credited, which is what a firm needs to file. A LEDES file has tax as an expense line, by its name, as it does today.

**Sales tax: tasks**

- [x] **Core:** a percentage read from what is typed and written back; totals with tax. Cases in `money-cases.json`, a half cent and a discount among them, which the database runs too.
- [x] **Database:** `tax_rates` with its two functions, audit lines and RLS; the rate's copy, the taxable amount and each line's mark on an invoice; totals at saving and finalizing; copies, revisions and split lines keep it; a credit note's tax; fees before tax; the pay page.
- [x] **Settings:** the Sales tax tab.
- [x] **The editor:** the Tax row, the line's mark, and the notice when a rate has changed.
- [x] **Where the client reads it:** the invoice page, its PDF, the payment page, and the credit note's page and PDF.
- [x] **Exports:** the four columns, and the name in the LEDES file.
- [x] **Browser spec:** add a rate, bill a draft with one line not taxed, change the rate, credit part of it, export, and remove the rate.

**Sales tax: built** (`20261228001573_sales_tax.sql`)

- `tax_rates` holds a firm's rates in millionths (`rate_ppm`: 76,250 is 7.625%), changed only by `tax_rate_save` and `tax_rate_remove`. A removed rate is kept as archived, and adding its name again brings it back.
- An invoice has `tax_rate_id`, `tax_name`, `tax_ppm` and `taxable_cents`, and a line has `taxed`. **Read an invoice's tax from the invoice, never from the firm's rate.**
- `private.invoice_sums` is the one sum in the database, and core's `invoiceTotals` the one on screen. Both run `money-cases.json`.
- A save names the rate and the percentage the editor shows. A draft may keep the one it has after the firm changes or removes it. Any other that isn't the firm's now is refused, and the editor says to choose again.
- A rate that is only renamed reaches a draft by its new name, at the latest as it is finalized.
- `credit_note_issue` works out the tax inside each amount. A credit for the whole invoice, in one note or many, gives back exactly its tax. Core's `creditableByLine` says what the screen can offer on each line.
- Fees leave out tax, and a credit's tax with it: `private.matter_fees` for budgets, and the Overview's query.
- **Tests.** `packages/db/test/sales-tax.test.ts` (8), `packages/core/src/billing/tax.test.ts`, `apps/web/src/server/billing/tax.test.ts` and `apps/web/src/components/billing/tax-rates.test.tsx`. Browser: `local-run-sales-tax` (8).

## Slice 6: AI in Invoicing

Built by the M5 owner, and each part with a model in it is reviewed by the AI owner against [ai-slices.md](ai-slices.md). One pull request a part, in this order. The outline under "Slices 2 to 7, outlined" says what each part is, with the rules on top.

**What an AI part reads, and where the right figure is:**

- **Hours:** an invoice's own increment, `invoices.time_increment_minutes`. Never the firm's setting, which may have changed since.
- **Tax:** from the invoice (`tax_name`, `tax_ppm`, `taxable_cents`, `tax_cents`). Never from the firm's rate.
- **A line's facts:** `task_code`, `activity_code`, `no_charge`, `write_down_cents`, `list_cents` and `taxed`. `adjust_note` is the firm's own reason and never goes in what a client reads. The work behind a line is `time_entry_id` or `expense_id`. An expense line has no day of its own: read it from the expense.
- **The rate on file:** `private.rate_for(firm, timekeeper, matter, day)`, for the day of the work.
- **Fees so far on a matter, and its budget:** `private.matter_fees` and `matter_budget`, before tax. **Work not billed yet:** `public.matter_wip`.
- **The meeting time was logged from:** `time_entries.meeting_id`.
- **An expense type's name:** `readExpenseTypesOn` in `apps/web/src/server/billing/lists.ts`, not core's list.
- **What was agreed:** the fee tables in a signed agreement's `sent_content` (`{ content, variables }`, the text as it went out), read with `feeRows` from core.
- **What a client will read** (a line's words, a memo, a reminder): the firm's records come through `clientReads` in `firmRecords` (#386). It leaves out work not billed yet, so a part that rewords an entry passes that entry in itself.

### 6a tasks: the pre-bill check, by code

No model, no switch and no migration, so it also runs for a client who said no to AI.

- [x] The rules in core (`billing/prebill.ts`), each finding naming its lines and what to open: the same work twice on the draft, or on another invoice of the matter; more than 24 hours in a day for one person; a rate that isn't the one on file for the day of the work; work dated after the matter closed, or after today; a hearing, deposition or consultation whose event was deleted; time logged from a canceled meeting.
- [x] The signed agreement's fee table: a rate that isn't one of its rates, time by the hour where it has none, and flat fees past what it adds up to. The matter's own agreement comes before the client's. With none on file, one still out for signature, or one with no fee table, it says so: a draft is never called clean against terms nobody compared.
- [x] The read (`server/billing/prebill.ts`), as the person asking, on the draft's matter alone. A void invoice, and a line credited in full, bill nothing.
- [x] The review sheet lists what was found under "Before you finalize", and a line in it goes to that line. A draft with nothing to look at says what it was compared with. The draft's page shows the same to whoever approves it. A check that can't run says so.
- [x] The budget isn't repeated: the draft already shows it from 80%.

### 6b tasks: the agreement's written terms

- [x] A button in the review, "Check against the agreement", when the matter (or its client, when the matter has none) has a signed agreement. Nothing is read by a model until it's pressed. Switch `invoices-prebill`, purpose `invoices_prebill`, route `/api/billing/invoices/[id]/terms`.
- [x] The model (`packages/brain/src/features/invoices/terms.ts`) gets up to three signed agreements, the newest first, as numbered passages, and the draft's lines, numbered. It answers with terms: the passage, the words copied from it, the figure copied from it, what kind of term it is, whose rate it is, whether it's for everything or for part of the work, and the lines it may bear on. It never says whether the draft follows one, and nothing it wrote itself is shown.
- [x] Code keeps a term only when its words are in the passage, reads the figure whole out of the agreement, and does the comparing (`packages/core/src/billing/terms.ts`). A rate is held against all of that person's lines, whichever lines the model named. A newer agreement's term comes before an older one's.
- [x] What code can't compare is shown as one to compare yourself, with its lines, and never as a fault: a cap on a stage, a rate for some of the work, a client's own agreement's cap, an amount whose words and figure disagree, work that isn't billed, something that needs the client's yes.
- [x] Each finding shows its clause and links to the agreement. Too long to read at once, no text to read, and a client who declined AI are said in words. The answer stays while the draft is unchanged, and an edit clears it.
- [x] A recording for the demo firm's signed letter, 14 constructed cases (`invoices-prebill`), the scorer's test, the route's test with the wall, and a browser test (`local-run-terms`).

### 6c tasks: time suggestions

Two parts, so the first is of use to a client who said no to AI, and to a firm before the switch is on.

**First part: time from your day, by code** (no model, no switch, migration `20261228001580_time_from_the_day.sql`).

- [x] On Time, "From your day" lists what the person did on their matters on a day, matter by matter: meetings, events, calls and meetings they wrote up in Clients, documents they saved, agreements they prepared or sent, and tasks they finished. Only matters they can record time on, and only what they can open.
- [x] The hours start from what was measured: a meeting's, an event's or a call's own length. Two things at once start empty, each saying what the other was, so two clients are never billed for one hour without somebody deciding so. A document says when it was open that day, and its hours are for the person to fill in.
- [x] The words start from what was done ("Attended hearing", "Phone call with Mara Quinlan"). An event's, a meeting's or a task's own name is shown and never put in the words, since they can end up on the client's bill. A private event's words, and those of a meeting made from one, name nobody: more people read a matter's time than can open the event.
- [x] What has hours is recorded, all of it or none, after one look. An entry keeps what it came from, so nothing is suggested twice, in two tabs either. Time already on the matter that day is shown beside it.
- [x] Time logged from a meeting's own page says which meeting too.

Where it is: the rules in `packages/core/src/billing/day.ts`, the reading in `apps/web/src/server/billing/day.ts` (as the person asking), recording in `invoices/time/day-actions.ts`, the sheet in `components/billing/day-sheet.tsx`. What proves it: `packages/db/test/time-from-the-day.test.ts`, `server/billing/day.test.ts`, `day-sheet.test.tsx` and the browser spec `local-run-day`.

**Second part: the words** (switch `invoices-time`): Spector writes the descriptions of one matter's things, from what was done that day. It never fills in hours.

- [x] On a matter in "From your day", one press has Spector write its descriptions, from the things themselves: what the person added or changed in a document that day, the shared notes of a meeting they were at, what they typed about a call, an event's title, a finished task, what they did with an agreement. One matter and one call a press (`POST /api/billing/time/words`), read again as the person asking.
- [x] Never hours: the answer has no place for them. A description that names a length of time, an amount of money, or a figure, a day or a quotation its own source doesn't have is dropped, as is one that says something was filed, served or signed when the source doesn't, or that names another client. The first words stay in its place, and it's said.
- [x] A client will read it, so it says what was worked on and not what was thought: no strategy, no view of the judge or the other side, no settlement position. Cases for each, and for a source with instructions in it.
- [x] What's written goes only into fields the person hasn't typed in, says it was written by Spector until it's changed, and can be put back. Nothing is recorded until they press Record.
- [x] A client who said no to AI is refused before anything is given to a model. A meeting where someone said no has its notes left out, and the person is told. So are private notes left out, and what was too long to read whole is said.
- [x] Tests: what's kept and dropped, the route (walls, off, declined, nothing written), the sheet, a browser spec on recordings, and the cases.

Where it is: the call and what's kept of its answer in `packages/brain/src/features/invoices/day-words.ts`, what each thing holds and the check for other clients' names in `apps/web/src/server/billing/day-words.ts`, the route, and `WriteWords` in `components/billing/day-sheet.tsx`. At most twelve things are written at once; the button then offers the rest.

### 6d tasks: narrative cleanup

Switch `invoices-narratives`, no migration. Two parts, in one pull request.

**First part: a draft.**

- [x] In the draft's editor, "Check descriptions" beside "Add item" saves the draft and shows each time line whose words could be better, as it is and as it would be. Use one or all, and undo any. One that leaves words out is used by itself. Nothing changes before that.
- [x] Only the words can change. The model isn't given hours, dates, people or rates, and has no place to answer with one. The time entry behind a line keeps its own words.
- [x] Three things are said and left to the person: more than one piece of work under one time (block billing), too little for a client to see what it was, and words that say what the firm thinks. For the last, the better words leave them out.
- [x] Code holds the new words to the line's own: no work, name, figure, day, quotation, length of time or money that isn't in it, and no work, figure or day lost. What doesn't hold up isn't shown, and the line says so.
- [x] `POST /api/billing/invoices/[id]/descriptions`, on the last save, as the person asking. Forty lines a call; the sheet says how many are left and offers the next.
- [x] Tests: what's kept and dropped, the route (walls, off, declined, a finalized invoice), the sheet, a browser spec on recordings, and the cases.

Where it is: the call in `packages/brain/src/features/invoices/narratives.ts`, whether two descriptions are the same work in `same-work.ts` beside it (every word that says something comes from the line, in its order, and none is lost), what both description features may never say in `checks.ts`, the reading in `apps/web/src/server/billing/narratives.ts`, and the sheet in `components/billing/check-descriptions.tsx`. What proves it: `narratives.test.ts`, `server/billing/narratives-route.test.ts`, `check-descriptions.test.tsx`, the cases in `invoices-narratives.jsonl` and the browser spec `local-run-descriptions`.

**Second part: time that isn't on an invoice yet.**

- [x] The same check on one time entry, from its own form, before it's saved: "Check narrative" under the narrative. A person checks only their own words, or those of an entry they may edit. What was said goes as soon as the narrative says something else.
- [x] `POST /api/billing/time/check`, with the matter and the words as typed. Nothing on file is read but whose matter it is, so it works the same for a paralegal, who sees no rates.

Where it is: `CheckNarrative` in `components/billing/check-descriptions.tsx`, used by the entry's form in `time-sheet.tsx`. What proves it: the same test files and browser spec as the first part.

### 6e tasks: an invoice from words

"Bill Bellhaven for the contract dispute through December 15, net 15, and leave out the travel", typed in New invoice. Spector says how it reads that, and Create draft makes the draft and opens it in the editor. Nothing is made before that, and nothing is ever finalized or sent from here. The switch is `invoices-draft`, and it starts off.

The model writes nothing. It copies out the lawyer's own words for each part, and points at the pieces of work they mean by number. So no word on the bill is a model's, and an amount, a date or a term is only ever one that code read from what the lawyer typed or from the firm's records.

**Which matter: `packages/core/src/billing/in-words.ts`**

- [x] Found in code, from the words and the names of the matters this person can bill, before any call. Dates, amounts and billing words aren't names. One that fits is used. When several fit, or none, the person is asked, and no call is made until they say. A matter that was chosen already (the form's own, or a link from its page) is used as it is.
- [x] A client who declined AI: no call when the words name one, whichever matter is chosen, and none for that client's matters.

**The call: `packages/brain/src/features/invoices/from-words.ts`**

- [x] In: the words, the client and the matter by name, the matter's unbilled work (day, who, kind and its words, with no hours, rates or amounts), and the names of those of the firm's flat fees that the words may mean. One matter, and at most 120 pieces of work.
- [x] Out: whether it asks for an invoice at all; which recorded work (all, time, expenses, none); and, copied word for word, the days, each choice among the work (only these, leave these out, no charge for these) with the pieces it means, any amount to bill that isn't recorded work, when it's due, a discount, a note for the client, and what was asked that an invoice can't do.
- [x] Code keeps a part only when its words are in what was typed, and a piece of work only when it's one that was given. What was typed and that no part took up is said to the person.

**What it comes to, in core**

- [x] The days: "through December 15", "in November", "since October 1", "Dec 1-15", "last month", "Q3", "to date". Today is the billing clock's. A choice by person ("only Sam's time") is every entry of theirs, worked out in code.
- [x] The fee terms decide what's billed, as in a billing run: on a flat fee, a contingency or pro bono, time stays off the draft and it says so.
- [x] Terms are the ones an invoice has (on receipt, Net 15, 30, 45 or 60, a date). An amount is one figure in dollars, a discount a percentage or an amount. One of the firm's flat fees goes in at its own price, unless the words give another.
- [x] Anything that can't be worked out is left as the firm has it, and said, with the words it was about.
- [x] An amount they type with no entry behind it is a flat fee, or an expense when its words are a cost ("$400 for the filing fee"). It says it's from their words, and the hours billed beside a flat fee are said.
- [x] **An amount is a charge only for certain** (`packages/brain/src/features/invoices/certain.ts`): every word before it, after it, and between it and what it's for has to be one that code knows leaves it as it is. "Credit them $300", "$150 each", "about $400", "half the $400 filing fee" and a word nobody thought of all stay off the draft, and the page says which words and why. Money off is never a charge, and a retainer, a deposit or other money for trust is never a fee: it points to Retainers. The model's reply isn't trusted for any of this.
- [x] What governs an amount can stand further back. "Leave out the travel and the $400 filing fee", "credit them $300 for the travel and $400 for the filing" and "we already billed $400" are read back past commas and "and" to the nearest instruction, and only one to bill or add puts it on. The firm's own flat fees go by the same rule when no amount is typed.
- [x] What follows an amount or a discount is read a clause at a time, past commas and full stops, up to the next part (`after.ts`). Only a clause that's listed there leaves it alone (when it was done, the terms, "as agreed", "thanks", the rest of the work), so "that's on us", "or so", "keep it off the bill" and "10% off, only the time" keep it off, however small the words. What the reply left out or put under another part counts as well.
- [x] The page shows each amount and the discount with the words it was read from, up to the next part.
- [x] A figure is money only with a dollar sign, "dollars", "k" or "thousand" and the like, so "net 30" is never $30. A discount has to say that it comes off, with nothing before it that says not to give it.
- [x] Words that say no ("no charge", "no expenses", "take $300 off") are always said when nothing took them up. So are small words, unless they ask for the invoice or join its parts (`unused.ts`): "Bill them for December, that's on us" says so.
- [x] A cost or a flat fee that's the same as one on the matter already is said, and where that one is: on this draft, unbilled, on another draft, or on an invoice, by its number. One on a void invoice doesn't count.

**The page and its action**

- [x] `POST /api/billing/invoices/words`, read as the person asking, for those who see billing. It writes nothing.
- [x] A box at the top of New invoice, in the dialog on Invoices and on its own page, with the matter list under it as before (one form, `components/billing/start-invoice.tsx`). The answer shows the matter, what goes on the draft and what it comes to at the recorded rates, each choice with the pieces it took, the terms, the discount and the note, and what was left.
- [x] `createInvoiceFromWords` makes the draft and fills it in one step, so a failure leaves nothing behind. Rates, hours and days are read again from the work itself, and work billed meanwhile stops it.
- [x] An expense on a draft that no recorded expense is behind says so, in the editor and on the draft's page, for whoever approves it. It's never printed.

**What proves it**

- [x] Core's tests for the matter, the days, the terms, the amounts and the choices. The call's tests on made-up replies, wrong ones included: a word nobody typed (such as "filed", "sent", "signed" or "paid"), a piece of work that wasn't given, an amount the words don't have. The route's: off, signed out, a role that doesn't see billing, a walled matter, a client who declined, several matters and no call, and that nothing is written. The action's: what's saved, and a failure that leaves no draft. The component's, and one browser spec, with axe and at 390 pixels.
- [x] An eval set built from invented requests, with the right answer following from the words by construction.

### 6f and 6g

- [ ] 6f, collections drafts (`invoices-collections`). 6g, billing answers in the chat. Each gets its tasks here before it's built.

## Slice 7: acceptance

Every invoicing page was walked at 1440, 390 and 320 pixels beside Stripe's (2026-12-29), with axe and with what a screen reader is given. What came out of it is below, in three PRs. A pass with VoiceOver itself, by ear, still needs a person.

### Beside Stripe, row by row

| Surface | Holds up | Closed in this slice | Left as it is |
| --- | --- | --- | --- |
| Invoices list | Tabs with counts and totals, search, filters, sorting, export | Cards on a phone | No column chooser, no menu on a row |
| Create invoice | Form beside the PDF, unbilled work, discount, tax, autosave | | The preview is the PDF; the email is previewed in Finalize and send |
| Review | Everything an invoice says before it's final | Its buttons fit a phone | |
| Invoice page | Amount, status, actions, lines, payments, credit notes, history | Lines read as a list on a phone | |
| Payment page | Pay by card or bank transfer, download, receipt | The firm's logo, color and address; on a phone, paying comes before the details | |
| Invoice PDF | Number, dates, bill to, matter, lines, totals, memo, footer | The firm's logo, color and address | |
| Invoice email | Amount, due date, a pay button, the PDF attached | The firm's color and address, and its logo | |
| Payments | Statuses, refunds, disputes, fees, trust or operating | Newest first by the day received | No filter by month |
| Reminders, credit notes, voiding, revising, overview, test clock | As the plan has them | | |

### 7a tasks: the firm's letterhead

**Calls**

- The published brand kit (Settings, Brand) is the letterhead: the logo for light backgrounds, the color, and the contact lines. Nothing new to set up, and a draft of the kit changes nothing a client sees.
- A firm that has published no brand looks as it does today: its name, in black.
- The PDF keeps the letterhead it was issued with, since it is never redrawn. The payment page and later emails have the firm's current one.
- A PDF and an email take a PNG logo. With an SVG they show the firm's name in its color. The payment page takes both.
- The brand's font is on the payment page. A PDF and an email have their own.
- Where the color goes is what Settings, Brand already shows a firm: the rule under the table's headings and the one over the total due, and the email's button.
- Emails come from the brand's sender name, and replies go to its reply-to address. Without one, they go to whoever sent the email, as before.
- A logo that can't be drawn never stops a bill. That PDF has the firm's name.

**Tasks**

- [x] `letterheadOn(q, firmId)` in `apps/web/src/server/billing/letterhead.ts`: the published kit's color, contact lines and logo, or null.
- [x] The invoice and the credit note PDF: the logo or name, the contact lines under it, and the two rules in the firm's color. The editor's preview has the same.
- [x] Emails about invoices, credit notes, refunds and retainers: the logo or name on top, the button in the firm's color, the contact lines at the end.
- [x] The payment page and the retainer's: the logo or name, the font, the color on its links and buttons, and the contact lines under From. The logo is served at `/pay/<token>/logo`.
- [x] Tests: with a kit, without one, an SVG logo, a damaged logo, and a draft kit that shows nowhere. `apps/web/src/server/billing/letterhead.test.ts`, `apps/web/src/lib/billing-letterhead.test.ts`, and `local-send-letterhead` in the browser, which is named to run after the specs that expect emails with no logo.

### 7b tasks: phones, and what the walk found

- [x] Invoices, Payments and Retainers fit below 640 pixels as the client and matter lists do: a row keeps its amount, its status and its name, with the client and the day under the name, and the whole row opens it (`phone-row.tsx`).
- [x] An invoice's lines keep their words and amount, with the day, the person, the hours and the rate under them, as on the payment page. The summary keeps its two columns.
- [x] The payment page on a phone: the amount, then paying, then the details. A retainer request's page is the same.
- [x] The buttons of Review invoice, and the reasons of a credit note, fit at 320 pixels. So do New entry on Time, the test clock and the status tiles.
- [x] Payments are listed by the day they were received, newest first.
- [x] The editor's box for a line's words: nothing to do. It already has a label of its own, which the walk's tool didn't see.

`e2e/local-run-phones.spec.ts` opens each of these at 390 and 320 pixels and checks that nothing sticks out, with the accessibility check on each.

### 7c tasks: the acceptance list

- [x] Every row of Acceptance below names the test that proves it, and the ones that had none get one: `local-z-billing-acceptance` in the browser, `amounts.test.ts` for the shared money cases, `billing-paralegal.test.ts` for every table and function, and `invoice-number-race.sh` for ten invoices finalized at once.

## Slices 2 to 7, outlined

**2. Time, expenses and rates.** Rates: a timekeeper's default with client and matter overrides from a date, on a Rates page under billing settings. The timer sits in the top bar (a few lines in the shell): start, pause and stop, switch matters, one running timer per person, and the elapsed time in the tab's title. The Time tab has a week grid and a list, both by matter. Quick entry, "1.5 smith v jones draft reply to motion", is parsed in core by `parseQuickEntry` into hours, matter and narrative. Each entry has a billable kind (billable, no charge, non-billable), UTBMS task and activity codes on litigation matters, and a status: submitted, then approved by the matter's attorney. The Expenses tab takes receipts by drag or paste into the `receipts` bucket, with expense types. A matter's unbilled work (`matter_wip`) shows on the draft as "+ Add unbilled work (6)"; added entries become linked lines, are billed and locked when the invoice is finalized, and are released if the line is removed or the invoice voided. Pre-bill review on the draft: write down by amount or percent, no charge, move to another matter with a note, split, and Reprice at today's rates. Approval: a billing coordinator asks, the lead attorney sees it under Needs attention and approves or sends it back with a note, and Finalize needs approval when the firm requires it. For paralegals and staff, the module opens on their Time. The seed adds the entries behind every seeded time line and the six unbilled entries on Office lease renewal.

**3. Sending and getting paid.** The editor's main button becomes Send invoice, with Finalize without sending in its menu. The email is a React Email template with the amount, due date, a Pay button and the PDF attached. It goes to the To and Cc recipients through `email_outbox` and nodemailer to Mailpit. Resend is in the invoice's menu. The editor gains Email and Payment page preview tabs. The pay page at `/pay/<token>` shows the firm's brand, the invoice summary, Download invoice, and Pay by card or Pay by bank transfer, all under a Test mode banner. Card payments go through `SimulatedProvider` with Stripe's test cards. A bank transfer settles three business days later on the simulated clock. Opening the page writes "viewed" once a day, and the page is rate-limited per address. Receipts go by email and stay on the page as Paid. Record payment covers check, wire, cash and transfer from trust, in full or in part, and destination trust for retainers. The Payments tab lists every payment with its status. Reminders go before, on and after the due date by the firm's schedule, once each, and stop when the invoice is paid or voided. The simulated clock, in development only, has Advance 1 day, Advance 1 week and Advance to a date, and each advance calls `/api/cron/billing`. The seed adds payments behind the paid invoices, a partly paid invoice, and a failed card attempt.

**4. Corrections.** Credit notes reduce what's owed, refund to the original payment, or credit the client's balance. Each has a reason (billing error, courtesy, duplicate, other), its own PDF and a number like HO-2026-0412-CN-01. Refunds can be full or partial, with an idempotency key, through the processor. Revise voids the original and opens a linked draft, "Revision of HO-2026-0412", and is offered only while nothing has been paid. Disputes are simulated with Stripe's test card 4000 0000 0000 0259: the dispute needs a response, evidence can be uploaded, and the simulated clock decides won or lost. A client's credit balance applies by itself when their next invoice is finalized, as Stripe's customer balance does. An uncollectible invoice can still be paid later.

**5. Billing across the firm.** Billing runs: pick matters with unbilled work (by client, lead attorney, practice area or minimum amount), make every draft at once, then work the review queue, approve in bulk and send in bulk. The Overview tab shows aging (current, 1–30, 31–60, 61–90, over 90 days), collected this month, unbilled work, realization (billed ÷ worked value) and collection rate (collected ÷ billed), by attorney and practice area. Export from the list to CSV or Excel with core's `toCsv` and `toXlsx`, and LEDES 1998B for one invoice, pinned by a fixture file. In Clients, a few lines each: a Due column on the client index, a Billing card on client and matter records, and overdue invoices under Needs attention. Matter budgets alert at 80% and 100%. Retainer requests ask for money into trust through the pay page and are listed with no trust balance shown. The billing settings page: prefix and starting number, terms, memo, footer, payment instructions, time increment, approval, reminder schedule, tax rates, flat-fee items and expense types.

**6. AI in Invoicing.** After Slice 5, following the AI owner's ai-slices.md. Each is a gateway feature with structured output, a versioned prompt, sample fixtures for tests and an eval set. The part that reads the firm's records is shared with the other AI slices; only the billing pieces are added here. Everything is read as the person asking.

- [ ] **The pre-bill check, first.** A draft's lines against the signed engagement agreement and the matter's fee terms (rates, caps, flat fees, expense limits, how often to bill), the calendar and meetings (a hearing billed on a day it was canceled), closed matters and the budget. Code finds duplicates, rate mismatches and overruns; the model only reads terms and narratives. Each finding links to its clause or entry. With no agreement in Spector, "No agreement on file" is a finding of its own, never a clean result.
- [ ] **Time suggestions.** The person's own day: events, meetings, documents and agreements they worked on and tasks they finished, less what is already logged. Hours come only from something measured (an event, a meeting, a timer). Otherwise they are left empty for the person to fill in.
- [ ] **Narrative cleanup,** on drafts and unbilled entries only. It can't change hours, date or rate, or add work the entry doesn't mention. It flags block billing, vague entries, and strategy that shouldn't be on a bill.
- [ ] **Invoice from words.** Finds the client and matter, and asks when more than one fits. Code then picks the unbilled work and applies the fee terms. The result is a draft.
- [ ] **Collections drafts,** from the invoice, payments, credit, refunds, disputes, earlier reminders, the agreement's late-payment terms, and what the client promised in notes or meetings. No interest or late fee unless the agreement has it. None while a dispute is open, or after one is lost until someone resumes reminders.
- [ ] **Billing answers in the chat,** from the queries the pages use.

Rules on top of ai-slices.md:

- Every amount, total, date and rate comes from the database or from code, never from the model.
- It proposes and a person acts. It never finalizes, sends, records a payment, credits, refunds or touches trust money.
- What a client will read never carries an internal note, another client's matter or legal strategy.
- One matter per call, in a billing run too, so nothing crosses between clients.
- Paralegals and staff get only their own time, with no rates or amounts.
- A client's no to AI holds for all of it.
- Live evals run once per feature, after the owner's yes. Until then: the screens, the plumbing, the access checks and fixture replays.

**7. Acceptance.** The side-by-side review against Stripe for every row of the inventory. A VoiceOver pass: amounts read with their currency, status pills carry text, and the editor's preview is labeled. The phone layout, with the list as cards, the invoice page, and the pay page treated as first class because clients pay from their phones. Every keyboard shortcut. And the acceptance list below as Playwright tests.

## Acceptance

M5 is done when each of these passes on the seeded data, and the full gates are green. Under each is the test that proves it (Slice 7c): browser specs are in `apps/web/e2e`, database tests in `packages/db/test`, server tests in `apps/web/src/server/billing`.

- [x] A week of logged work becomes a draft that the attorney reviews and approves; it's sent, paid with 4242 4242 4242 4242 on the pay page, and shows as paid on the client's record, with the invoice and the receipt emailed.
  - `local-z-billing-acceptance` ("a week of work", "approved, sent and paid"). It bills Ridgeway's acquisition: Dana leads both that and the lease, but only on the acquisition does somebody else prepare the bill for Dana's approval. Local mode writes each email to a folder, and the test reads them there.
- [x] The list's tabs, counts and totals match the seeded data and change as soon as an invoice changes state.
  - `local-invoices` and `billing.test.ts` for the seeded counts and totals; `local-z-billing-acceptance` for the counts before and after sending and paying.
- [x] Every amount agrees to the cent in the editor, the PDF, the email, the pay page and the database, for every case in `money-cases.json`.
  - `amounts.test.ts`: each case is saved, finalized, read back from the PDF's own words, emailed and opened by its link. The editor adds up with the function that `packages/core/src/billing/money.test.ts` holds to the same cases, and the database's own sums are in `invoices.test.ts`.
- [x] Numbers stay gap-free and unique when ten drafts are finalized at once, and a voided invoice keeps its number.
  - `supabase/tests/invoice-number-race.sh`: ten connections at one moment on a real Postgres, on every pull request. A failed finalize uses no number: `invoices.test.ts`.
- [x] A finalized invoice can't change by any path; corrections go through credit notes or revision, and both show on the timeline.
  - `invoices.test.ts` ("a finalized invoice is locked"), `credit-notes.test.ts`, and in the browser `local-z-billing-acceptance`, `local-revise-invoice` and `local-refunds-credit`.
- [x] A paralegal sees their own time and expenses and nothing else of billing, on every page, address and function.
  - `billing-paralegal.test.ts` asks every table, view and function that touches billing, from the database's own lists, so one added later fails until it has an answer. `local-z-billing-acceptance` opens every page under Invoices and its settings the same way.
- [x] The pay link shows one invoice to whoever holds it and nothing else; a void or paid invoice can't be paid; the amount always comes from the server.
  - `payments.test.ts` in the database ("the pay link", "the processor") and on the server; `local-z-billing-acceptance` for a paid and a voided invoice's link.
- [x] The declined and authentication cards behave as they do in Stripe, and a retried payment charges once.
  - `payments.test.ts` in both places, `local-payments`, and a double press on Pay in `local-z-billing-acceptance`.
- [x] Reminders go out on the firm's schedule on the simulated clock, once each, and stop when the invoice is paid or voided.
  - `invoice-email.test.ts` ("reminders"), `email.test.ts` and `local-send-invoice`.
- [x] Every page passes axe, works by keyboard alone, and holds up at 390 pixels wide.
  - `local-z-billing-acceptance` opens every page for axe and at 390 pixels, and writes and finalizes an invoice without a mouse; `local-run-phones` goes down to 320 pixels. What a screen reader says has been checked by name and role, not yet by a person listening.

### Skipped until a live AI key

Built anyway: every AI feature's UI, its gateway plumbing, access checks and fixture replays, and each eval set's cases with `source` set and `reviewed: false`. Skipped: live prompt tuning, live eval runs and any published numbers for time suggestions, narrative cleanup, the pre-bill check, invoice from words, collections drafts and billing answers. The real payment processor also waits for go-live: hosted card fields replace the test form, and its webhooks use `/api/billing/events`.
