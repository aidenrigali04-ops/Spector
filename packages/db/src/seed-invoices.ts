import type { SpectorDb } from "./types";

/*
 * Invoices for the local firm (Marrow & Lisle): three months of billing on its three matters, one in each state
 * the list shows, dated back from the day the seed runs so "past due" holds on any day. Every invoice goes
 * through the real functions (invoice_create_draft, invoice_save_draft, invoice_finalize) with the firm's billing
 * clock set to its date, so the numbers, dates and totals are the database's own. Payments go through the real
 * functions too: checks and wires through payment_record, cards through a pay link and the simulated processor's
 * events. Invented names, amounts and card numbers (Stripe's public test cards).
 */

const FIRM = "5eed0000-0000-4000-8000-00000000f177";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
const CONTRACT_DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const LEASE_RENEWAL = "5eed0000-0000-4000-8000-00000000a772";
const RIDGEWAY_ACQUISITION = "5eed0000-0000-4000-8000-00000000a773";

/** Hourly rates in cents. */
const RATE = { [DANA]: 65000, [SAM]: 47500, [PRIYA]: 17500 } as const;

interface SeedLine {
  kind: "time" | "flat_fee" | "expense" | "adjustment";
  description: string;
  /** Days before the invoice's date the work was done (time lines). */
  daysBefore?: number;
  timekeeper?: keyof typeof RATE;
  minutes?: number;
  quantity?: number;
  rateCents?: number;
}

export interface SeedInvoice {
  /** A name the tests use; not stored. */
  key: string;
  matter: string;
  by: string;
  /** Days before today it was made and (unless a draft) finalized. */
  daysAgo: number;
  terms: "on_receipt" | "net_15" | "net_30" | "net_45" | "net_60";
  lines: SeedLine[];
  discount?: { kind: "percent" | "amount"; value: number };
  memo?: string;
  recipients: { name: string; email: string }[];
  /** What happens after finalizing. A draft is never finalized. */
  then: "draft" | "open" | "paid" | "void" | "uncollectible";
  voidReason?: string;
  /** Who finalizes: the matter's lead attorney or the owner. */
  finalizedBy?: string;
  /** Payments after finalizing, oldest first. A "paid" invoice's last one pays what is left. */
  payments?: SeedPayment[];
}

export interface SeedPayment {
  /** Days after the invoice's date it arrived. */
  daysAfter: number;
  method: "check" | "wire" | "trust_transfer" | "card";
  /** Leave out for what is left on the invoice. */
  amountCents?: number;
  reference?: string;
  /** Cards: the test card's last four; 0002 is declined. */
  card?: "4242" | "0002";
}

const MARCUS = { name: "Marcus Hale", email: "marcus.hale@example.com" };
const JORDAN = { name: "Jordan Pike", email: "jordan.pike@example.com" };
const ELENA = { name: "Elena Voss", email: "elena.voss@example.com" };

const time = (timekeeper: keyof typeof RATE, minutes: number, daysBefore: number, description: string): SeedLine => ({
  kind: "time",
  timekeeper,
  minutes,
  daysBefore,
  description,
});
const expense = (description: string, cents: number, quantity = 1): SeedLine => ({ kind: "expense", description, quantity, rateCents: cents });

/** In the order they were finalized, oldest first: the numbers follow this order. */
export const SEED_INVOICES: SeedInvoice[] = [
  {
    key: "disputePaid",
    matter: CONTRACT_DISPUTE,
    by: SAM,
    daysAgo: 82,
    terms: "net_30",
    recipients: [MARCUS],
    then: "paid",
    payments: [{ daysAfter: 24, method: "check", reference: "Check 4418" }],
    lines: [
      time(SAM, 150, 20, "Review the supply agreement and the notice of breach; outline the response"),
      time(SAM, 96, 14, "Draft the response to the notice of breach"),
      time(DANA, 30, 12, "Review and revise the response; call with M. Hale on strategy"),
      time(PRIYA, 120, 16, "Assemble the purchase orders and delivery records for March to June"),
      expense("Courier, signed response to opposing counsel", 4850),
    ],
  },
  {
    key: "leaseUncollectible",
    matter: LEASE_RENEWAL,
    by: DANA,
    daysAgo: 74,
    terms: "net_15",
    recipients: [JORDAN],
    then: "uncollectible",
    lines: [expense("County recorder, certified copy of the 2019 lease", 4200), expense("Title search, 14 Harbor Road", 37800)],
  },
  {
    key: "leasePaid",
    matter: LEASE_RENEWAL,
    by: DANA,
    daysAgo: 63,
    terms: "net_30",
    recipients: [JORDAN, MARCUS],
    then: "paid",
    // Part from the retainer the firm holds in trust, the rest by wire.
    payments: [
      { daysAfter: 15, method: "trust_transfer", amountCents: 250000, reference: "Retainer applied" },
      { daysAfter: 19, method: "wire", reference: "Wire ref. HB-20931" },
    ],
    lines: [{ kind: "flat_fee", description: "Lease renewal: review of the landlord's draft and first round of comments", quantity: 1, rateCents: 450000 }],
  },
  {
    key: "ridgewayPaid",
    matter: RIDGEWAY_ACQUISITION,
    by: DANA,
    daysAgo: 56,
    terms: "net_30",
    recipients: [ELENA],
    then: "paid",
    payments: [{ daysAfter: 11, method: "card", card: "4242" }],
    lines: [
      time(DANA, 240, 18, "Review the draft purchase agreement; mark up the indemnity and escrow sections"),
      time(SAM, 330, 15, "Due diligence: review the target's customer contracts for change-of-control terms"),
      time(SAM, 84, 9, "Call with E. Voss and the seller's counsel on the disclosure schedules"),
      expense("Data room access, one month", 25000),
    ],
  },
  {
    key: "disputePastDue",
    matter: CONTRACT_DISPUTE,
    by: SAM,
    daysAgo: 48,
    terms: "net_30",
    recipients: [MARCUS],
    then: "open",
    // Part paid by check; a card for the rest was declined.
    payments: [
      { daysAfter: 30, method: "check", amountCents: 500000, reference: "Check 4502" },
      { daysAfter: 38, method: "card", card: "0002" },
    ],
    lines: [
      time(SAM, 480, 22, "Draft the demand letter and the damages schedule"),
      time(SAM, 360, 15, "Prepare for and attend the settlement conference"),
      time(DANA, 420, 15, "Prepare for and attend the settlement conference; follow-up call with M. Hale"),
      time(PRIYA, 396, 19, "Build the exhibit binder for the settlement conference"),
      expense("Mediator's fee, one half", 125000),
      expense("Parking and mileage, settlement conference", 3000),
    ],
  },
  {
    key: "disputeVoid",
    matter: CONTRACT_DISPUTE,
    by: SAM,
    daysAgo: 41,
    terms: "net_30",
    recipients: [MARCUS],
    then: "void",
    voidReason: "Addressed to the parent company; reissued to Bellhaven Marine Supply Inc.",
    lines: [time(SAM, 180, 6, "Research on consequential damages under the supply agreement's limitation clause")],
  },
  {
    key: "leasePastDueDiscount",
    matter: LEASE_RENEWAL,
    by: DANA,
    daysAgo: 33,
    terms: "net_15",
    recipients: [JORDAN],
    then: "open",
    discount: { kind: "percent", value: 3333 },
    memo: "One third off this invoice, as agreed with J. Pike on the call about the delayed draft.",
    lines: [
      { kind: "flat_fee", description: "Lease renewal: second round of comments and the signing set", quantity: 1, rateCents: 300000 },
      expense("Notary, two signatures", 3000),
    ],
  },
  {
    key: "ridgewayOpen",
    matter: RIDGEWAY_ACQUISITION,
    by: DANA,
    daysAgo: 20,
    terms: "net_30",
    recipients: [ELENA],
    then: "open",
    lines: [
      time(DANA, 1200, 21, "Negotiate the purchase agreement: indemnity cap, escrow and the non-compete"),
      time(SAM, 2700, 18, "Due diligence memorandum: contracts, employment and the two open claims"),
      time(PRIYA, 1500, 16, "Index the data room; chart consents needed for the 41 customer contracts"),
      time(DANA, 300, 4, "Board call on the revised offer; revise the closing checklist"),
      expense("Lien and litigation searches, three states", 61250),
    ],
  },
  {
    key: "disputeOpen",
    matter: CONTRACT_DISPUTE,
    by: SAM,
    daysAgo: 12,
    terms: "net_30",
    recipients: [MARCUS],
    then: "open",
    lines: [
      time(SAM, 270, 10, "Draft the settlement agreement and the mutual release"),
      time(DANA, 66, 8, "Review the settlement agreement; call with opposing counsel on the payment schedule"),
      time(PRIYA, 102, 9, "Proof and cite-check the settlement agreement's exhibits"),
    ],
  },
  {
    key: "leaseCourtesy",
    matter: LEASE_RENEWAL,
    by: DANA,
    daysAgo: 9,
    terms: "on_receipt",
    recipients: [JORDAN],
    then: "paid",
    discount: { kind: "percent", value: 10000 },
    memo: "No charge for this call, as a courtesy.",
    lines: [time(DANA, 30, 2, "Call with J. Pike on the renewal option's notice date")],
  },
  {
    key: "disputeDraft",
    matter: CONTRACT_DISPUTE,
    by: SAM,
    daysAgo: 2,
    terms: "net_30",
    recipients: [MARCUS],
    then: "draft",
    lines: [
      time(SAM, 150, 6, "Revise the settlement agreement after opposing counsel's comments"),
      time(SAM, 54, 4, "Call with M. Hale on the revised payment schedule"),
      time(PRIYA, 90, 3, "Prepare the signing set and the wire instructions"),
      expense("Courier, signing set", 4750),
    ],
  },
  {
    key: "ridgewayDraft",
    matter: RIDGEWAY_ACQUISITION,
    by: DANA,
    daysAgo: 1,
    terms: "net_30",
    recipients: [ELENA],
    then: "draft",
    lines: [time(DANA, 180, 3, "Closing call; revise the escrow agreement")],
  },
];

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Adds the invoices, once: skipped when the firm has any invoice, or has lost one of the people who made them. */
export async function seedLocalInvoices(db: SpectorDb, now: Date = new Date()): Promise<void> {
  const ready = await db.asServer(async (q) => {
    const have = await q.query("select 1 from public.invoices where workspace_id = $1 limit 1", [FIRM]);
    if (have.rows.length > 0) return false;
    const members = await q.query("select 1 from public.workspace_members where workspace_id = $1 and user_id = any($2::uuid[])", [FIRM, [DANA, SAM, PRIYA]]);
    const matters = await q.query("select 1 from public.matters where id = any($1::uuid[])", [[CONTRACT_DISPUTE, LEASE_RENEWAL, RIDGEWAY_ACQUISITION]]);
    if (members.rows.length !== 3 || matters.rows.length !== 3) return false;
    // Each matter gets its lead attorney, who approves its invoices, unless someone has already named one.
    await q.query("update public.matters set lead_id = $2 where id = $1 and lead_id is null", [CONTRACT_DISPUTE, SAM]);
    await q.query("update public.matters set lead_id = $2 where id = any($1::uuid[]) and lead_id is null", [[LEASE_RENEWAL, RIDGEWAY_ACQUISITION], DANA]);
    await q.query(
      `update public.billing_settings set number_prefix = 'ML', starting_number = 137,
         memo = coalesce(memo, 'Thank you for your business.'),
         payment_instructions = coalesce(payment_instructions, 'Pay by check to Marrow & Lisle LLP, or by wire. Wire details are sent on request by phone, never by email.')
       where workspace_id = $1`,
      [FIRM],
    );
    // The firm's flat fees, unless it has some of its own. A test may seed a database from before they were kept.
    const { rows: lists } = await q.query<{ on: boolean }>(`select to_regclass('public.billing_items') is not null as "on"`);
    if (lists[0]?.on) {
      await q.query(
        `insert into public.billing_items (workspace_id, name, description, price_cents)
         select $1, f.name, f.description, f.price_cents
         from (values
           ('Demand letter', 'Preparing and sending a demand letter', 75000),
           ('LLC formation', 'Forming a limited liability company: articles, operating agreement and tax ID', 150000),
           ('Lease review', 'Reviewing a commercial lease, with written comments', 90000)
         ) f (name, description, price_cents)
         where not exists (select 1 from public.billing_items i where i.workspace_id = $1)`,
        [FIRM],
      );
    }
    return true;
  });
  if (!ready) return;

  const setClock = (at: number | null) =>
    db.asServer((q) =>
      at === null
        ? q.query("update public.billing_settings set clock_offset_seconds = 0 where workspace_id = $1", [FIRM])
        : q.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [FIRM, new Date(at).toISOString()]),
    );

  try {
    let n = 0;
    for (const inv of SEED_INVOICES) {
      n += 1;
      // Mid-afternoon in New York, so the firm's day is the same day in UTC.
      const at = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 19, 0, 0) - inv.daysAgo * DAY_MS;
      await setClock(at);
      const lines = inv.lines.map((l) => ({
        kind: l.kind,
        description: l.description,
        entry_date: l.kind === "time" ? isoDay(at - (l.daysBefore ?? 0) * DAY_MS) : null,
        timekeeper_id: l.timekeeper ?? null,
        minutes: l.minutes,
        quantity: l.quantity,
        rate_cents: l.kind === "time" ? RATE[l.timekeeper!] : l.rateCents,
      }));
      const id = await db.asMember(inv.by, async (q) => {
        const made = await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [inv.matter]);
        const d = made.rows[0]!;
        await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
          d.id,
          d.version,
          JSON.stringify({ terms: inv.terms, discount: inv.discount ?? null, recipients: inv.recipients, ...(inv.memo ? { memo: inv.memo } : {}) }),
          JSON.stringify(lines),
        ]);
        return d.id;
      });
      if (inv.then === "draft") continue;
      const key = `5eed1a00-0000-4000-8000-${String(n).padStart(12, "0")}`;
      await db.asMember(inv.finalizedBy ?? inv.by, (q) => q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [id, key]));
      if (inv.then === "void") {
        await setClock(at + 2 * DAY_MS);
        await db.asMember(DANA, (q) => q.query("select public.invoice_void($1, $2)", [id, inv.voidReason ?? "Issued in error"]));
      } else if (inv.then === "uncollectible") {
        await setClock(at + 60 * DAY_MS);
        await db.asMember(DANA, (q) => q.query("select public.invoice_mark_uncollectible($1)", [id]));
      }
      let p = 0;
      for (const pay of inv.payments ?? []) {
        p += 1;
        await setClock(Math.min(at + pay.daysAfter * DAY_MS, now.getTime()));
        await seedPayment(db, id, `5eed1a01-0000-4000-8000-${String(n * 100 + p).padStart(12, "0")}`, pay);
      }
    }
    // The seeded card payments queued their receipts (Slice 3b); they were "sent" long ago, not on the next run.
    await db.asServer((q) => q.query("update public.email_outbox set status = 'skipped' where workspace_id = $1 and status = 'queued'", [FIRM]));
  } finally {
    await setClock(null);
  }
}

/** One payment on a finalized invoice, through the functions the app uses. */
async function seedPayment(db: SpectorDb, invoice: string, key: string, pay: SeedPayment): Promise<void> {
  if (pay.method !== "card") {
    await db.asMember(DANA, (q) =>
      q.query(
        "select public.payment_record($1, $2, jsonb_build_object('method', $3::text, 'amount_cents', coalesce($4::bigint, (select amount_due_cents from public.invoices where id = $1)), 'reference', $5::text))",
        [invoice, key, pay.method, pay.amountCents ?? null, pay.reference ?? null],
      ),
    );
    return;
  }
  // The client pays from the pay page. The seed's link is its own token; the app's replaces it the first time
  // someone copies the invoice's link.
  const token = `seed-pay-link-${invoice}`;
  await db.asMember(DANA, (q) => q.query("select public.invoice_pay_link_register($1, sha256(convert_to($2, 'UTF8')))", [invoice, token]));
  await db.asServer(async (q) => {
    const started = await q.query<{ provider_id: string }>("select provider_id from public.payment_start($1, 'card', $2)", [token, key]);
    const declined = pay.card === "0002";
    await q.query("select public.payment_apply_event($1, $2, $3, $4::jsonb)", [
      `evt_seed_${key}`,
      declined ? "payment_intent.payment_failed" : "payment_intent.succeeded",
      started.rows[0]!.provider_id,
      JSON.stringify(declined ? { last4: pay.card, message: "Your card was declined." } : { last4: pay.card }),
    ]);
  });
}
