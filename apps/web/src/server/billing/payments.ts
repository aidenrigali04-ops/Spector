import "server-only";
import { PostgresAttemptLimiter, serverQueryable, type AttemptLimit, type Queryable } from "@spector/db";
import { authHash, addressKey } from "@/lib/auth-limits";
import type { Letterhead } from "@/lib/billing-letterhead";
import type { InvoicePayment, InvoiceRefund, PaymentListRow, PaymentsSummary, PayView, PayViewVoid } from "@/lib/billing-pay";
import { firmDbFromEnv } from "@/lib/db";
import { localDbOn } from "@/lib/local-db";
import { call, row, rows } from "@/server/sql";
import { logoBytes, payPageLetterhead } from "./letterhead";
import { isPayLinkToken, payLinkHash, payLinkToken } from "./pay-link";
import { hasDisputes } from "./disputes";
import { paymentProvider, type RefundRef } from "./provider";

/*
 * Getting paid on the server (M5, slice 3a): an invoice's payments and the firm's Payments list, read as the
 * member (the database shows each payment to whoever sees its invoice); the pay link, registered by a member who
 * sees the invoice; and the pay page, read as the server through the link alone.
 */

type Env = Record<string, string | undefined>;

/** A payment, with where its dispute stands where the database keeps disputes. */
const paymentColumns = (disputes: boolean) => `p.id::text as id, p.method::text as method, p.status::text as status, p.amount_cents::float8 as "amountCents",
  p.destination::text as destination, p.fee_cents::float8 as "feeCents", p.received_on::text as "receivedOn", p.reference,
  p.card_last4 as "cardLast4", p.settles_on::text as "settlesOn", p.failure_message as "failureMessage",
  coalesce((to_jsonb(p) ->> 'refunded_cents')::float8, 0) as "refundedCents",
  coalesce((to_jsonb(p) ->> 'kept_cents')::float8, 0) as "keptCents",
  coalesce((to_jsonb(p) ->> 'disputed_cents')::float8, 0) as "disputedCents",
  ${disputes ? "(select d.amount_cents::float8 from public.payment_disputes d where d.payment_id = p.id)" : "null"} as "disputeAmountCents",
  ${disputes ? "(select d.status from public.payment_disputes d where d.payment_id = p.id)" : "null"} as "disputeStatus",
  ${disputes ? "coalesce((select d.fee_cents::float8 from public.payment_disputes d where d.payment_id = p.id), 0)" : "0"} as "disputeFeeCents",
  ${disputes ? "(select d.respond_by::text from public.payment_disputes d where d.payment_id = p.id and d.status = 'needs_response' and d.responded_at is null)" : "null"} as "disputeRespondBy",
  (select coalesce(nullif(pr.display_name, ''), pr.email) from public.profiles pr where pr.id = p.created_by) as "createdByName",
  p.created_at as "createdAt"`;

/** An invoice's payments, oldest first, including those that failed. */
export async function readInvoicePaymentsOn(q: Queryable, invoiceId: string): Promise<InvoicePayment[]> {
  return rows<InvoicePayment>(q, `select ${paymentColumns(await hasDisputes(q))} from public.payments p where p.invoice_id = $1 order by p.created_at, p.id`, [invoiceId]);
}

/** Whether the live database has retainer requests yet: a deploy's code is on for a few minutes before its migration. */
export async function hasRetainers(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.retainer_requests') is not null as "on"`))?.on === true;
}

/** The payments on a retainer request, oldest first, including those that failed. */
export async function readRetainerPaymentsOn(q: Queryable, retainerId: string): Promise<InvoicePayment[]> {
  return rows<InvoicePayment>(q, `select ${paymentColumns(await hasDisputes(q))} from public.payments p where p.retainer_id = $1 order by p.created_at, p.id`, [retainerId]);
}

/** Whether the live database has refunds yet: a deploy's code is on for a few minutes before its migration. */
export async function hasRefunds(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.refunds') is not null as "on"`))?.on === true;
}

const REFUND_COLUMNS = `r.id::text as id, r.payment_id::text as "paymentId", r.credit_note_id::text as "creditNoteId", r.amount_cents::float8 as "amountCents",
  r.status, r.method::text as method, r.from_account::text as "fromAccount", r.to_trust as "toTrust", r.reason, r.reference, r.refunded_on::text as "refundedOn",
  r.settles_on::text as "settlesOn", r.failure_message as "failureMessage",
  (select coalesce(nullif(pr.display_name, ''), pr.email) from public.profiles pr where pr.id = r.created_by) as "createdByName"`;

/** An invoice's refunds, oldest first; null where the database has none to keep yet. */
export async function readInvoiceRefundsOn(q: Queryable, invoiceId: string): Promise<InvoiceRefund[] | null> {
  if (!(await hasRefunds(q))) return null;
  return rows<InvoiceRefund>(q, `select ${REFUND_COLUMNS} from public.refunds r where r.invoice_id = $1 order by r.created_at, r.id`, [invoiceId]);
}

/** The newest 500 payments the member can see, by the day they were received, and any older one a bank is deciding on, with the month's figures on the firm's clock. */
export async function readPaymentsOn(q: Queryable, firmId: string): Promise<{ rows: PaymentListRow[]; summary: PaymentsSummary; today: string }> {
  const [refunds, disputes, retainers] = [await hasRefunds(q), await hasDisputes(q), await hasRetainers(q)];
  const list = await rows<PaymentListRow>(
    q,
    `with newest as (
       select x.id from public.payments x where x.workspace_id = $1 and x.status <> 'requires_payment_method' order by x.received_on desc, x.created_at desc, x.id limit 500)
     select ${paymentColumns(disputes)},
            ${refunds ? "(select coalesce(sum(r.amount_cents), 0)::float8 from public.refunds r where r.payment_id = p.id and r.status = 'failed')" : "0"} as "refundNotSentCents",
            i.id::text as "invoiceId", ${retainers ? "p.retainer_id::text" : "null"} as "retainerId", i.number as "invoiceNumber", c.name as "clientName", m.name as "matterName"
       from public.payments p
       left join public.invoices i on i.id = p.invoice_id
       ${retainers ? "left join public.retainer_requests rr on rr.id = p.retainer_id" : ""}
       join public.matters m on m.id = ${retainers ? "coalesce(i.matter_id, rr.matter_id)" : "i.matter_id"}
       join public.clients c on c.id = coalesce(i.client_id, m.client_id)
      where p.id in (select n.id from newest n)
         ${disputes ? "or p.id in (select d.payment_id from public.payment_disputes d where d.workspace_id = $1 and d.status in ('needs_response', 'under_review'))" : ""}
      order by p.received_on desc, p.created_at desc, p.id`,
    [firmId],
  );
  const today = (await row<{ today: string }>(q, "select private.billing_today($1)::text as today", [firmId]))!.today;
  const month = today.slice(0, 7);
  const refunded = refunds
    ? await row<{ all: number; trust: number }>(
        q,
        `select coalesce(sum(r.amount_cents), 0)::float8 as "all",
                coalesce(sum(r.amount_cents) filter (where r.from_account = 'trust'), 0)::float8 as trust
           from public.refunds r where r.workspace_id = $1 and to_char(r.refunded_on, 'YYYY-MM') = $2`,
        [firmId, month],
      )
    : null;
  const disputeFees = disputes
    ? await row<{ cents: number }>(
        q,
        "select coalesce(sum(d.fee_cents), 0)::float8 as cents from public.payment_disputes d where d.workspace_id = $1 and to_char(d.opened_on, 'YYYY-MM') = $2",
        [firmId, month],
      )
    : null;
  const inMonth = (p: PaymentListRow) => p.status === "succeeded" && p.receivedOn.slice(0, 7) === month;
  const sum = (xs: PaymentListRow[], f: (p: PaymentListRow) => number) => xs.reduce((t, p) => t + f(p), 0);
  return {
    rows: list,
    today,
    summary: {
      receivedThisMonthCents: sum(list.filter(inMonth), (p) => p.amountCents),
      processingCents: sum(
        list.filter((p) => p.status === "processing"),
        (p) => p.amountCents,
      ),
      feesThisMonthCents: sum(list.filter(inMonth), (p) => p.feeCents),
      disputeFeesThisMonthCents: Number(disputeFees?.cents ?? 0),
      disputedThisMonthCents: sum(list.filter(inMonth), (p) => p.disputedCents),
      intoTrustThisMonthCents: sum(
        list.filter((p) => inMonth(p) && p.destination === "trust"),
        (p) => p.amountCents,
      ),
      refundedThisMonthCents: Number(refunded?.all ?? 0),
      refundedFromTrustThisMonthCents: Number(refunded?.trust ?? 0),
    },
  };
}

/**
 * The invoice's pay link, registered as the member (the database refuses one they can't see, or a draft). Returns
 * the path; the browser puts its own address in front.
 */
export async function registerPayLinkOn(q: Queryable, invoiceId: string, env: Env = process.env): Promise<string> {
  const token = payLinkToken(invoiceId, env);
  await row(q, "select 1 as one from public.invoice_pay_link_register($1, $2)", [invoiceId, payLinkHash(token)]);
  return `/pay/${token}`;
}

async function asServer<T>(fn: (q: Queryable) => Promise<T>, env: Env): Promise<T> {
  const db = await firmDbFromEnv(env);
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

interface RawPayView {
  status: string;
  number: string;
  firm_name: string;
  client_name: string;
  matter_name: string;
  matter_number: string | null;
  issued_on: string;
  due_on: string;
  past_due: boolean;
  bill_to: PayView["billTo"];
  memo: string | null;
  footer: string | null;
  payment_instructions: string | null;
  time_increment_minutes: number | null;
  time_zone: string;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  /** Absent until the database has the firm's rates, as each line's mark is. */
  tax_name?: string | null;
  tax_ppm?: number | null;
  total_cents: number;
  amount_paid_cents: number;
  credited_cents?: number;
  client_credit_cents?: number;
  kept_cents?: number;
  credit_notes?: { number: string; issued_on: string; total_cents: number }[];
  replaced?: boolean;
  amount_due_cents: number;
  processing_cents: number;
  has_pdf: boolean;
  paid_at: string | null;
  lines: {
    kind: PayView["lines"][number]["kind"];
    entry_date: string | null;
    timekeeper_name: string | null;
    description: string;
    minutes: number | null;
    quantity: number | null;
    rate_cents: number;
    amount_cents: number;
    taxed?: boolean;
  }[];
  refunds?: { method: PayView["refunds"][number]["method"]; status: PayView["refunds"][number]["status"]; amount_cents: number; refunded_on: string; card_last4: string | null; to_trust: boolean }[];
  payments: { method: PayView["payments"][number]["method"]; status: PayView["payments"][number]["status"]; amount_cents: number; received_on: string; card_last4: string | null; settles_on: string | null; taken_back_cents?: number | null }[];
}

/**
 * The pay page's invoice, or null for a link that isn't one. With `viewed`, the opening is on the invoice's
 * timeline (once a firm day).
 */
export async function readPayPage(token: string, viewed: boolean, env: Env = process.env): Promise<PayView | PayViewVoid | null> {
  if (!isPayLinkToken(token)) return null;
  const raw = await asServer((q) => call<RawPayView | null>(q, "public.pay_page($1, $2)", [token, viewed]), env);
  if (!raw) return null;
  if (raw.status === "void") return { status: "void", number: raw.number, firmName: raw.firm_name, replaced: raw.replaced === true };
  return {
    status: raw.status as PayView["status"],
    number: raw.number,
    firmName: raw.firm_name,
    clientName: raw.client_name,
    matterName: raw.matter_name,
    matterNumber: raw.matter_number,
    issuedOn: raw.issued_on,
    dueOn: raw.due_on,
    pastDue: raw.past_due,
    billTo: raw.bill_to,
    memo: raw.memo,
    footer: raw.footer,
    paymentInstructions: raw.payment_instructions,
    timeIncrementMinutes: raw.time_increment_minutes ?? 6,
    timeZone: raw.time_zone,
    subtotalCents: Number(raw.subtotal_cents),
    discountCents: Number(raw.discount_cents),
    taxName: raw.tax_name ?? null,
    taxPpm: raw.tax_ppm ?? null,
    taxCents: Number(raw.tax_cents),
    totalCents: Number(raw.total_cents),
    amountPaidCents: Number(raw.amount_paid_cents),
    creditedCents: Number(raw.credited_cents ?? 0),
    creditNotes: (raw.credit_notes ?? []).map((n) => ({ number: n.number, issuedOn: n.issued_on, totalCents: Number(n.total_cents) })),
    clientCreditCents: Number(raw.client_credit_cents ?? 0),
    keptCents: Number(raw.kept_cents ?? 0),
    amountDueCents: Number(raw.amount_due_cents),
    processingCents: Number(raw.processing_cents),
    hasPdf: raw.has_pdf,
    paidAt: raw.paid_at,
    lines: raw.lines.map((l) => ({
      kind: l.kind,
      entryDate: l.entry_date,
      timekeeperName: l.timekeeper_name,
      description: l.description,
      minutes: l.minutes,
      quantity: l.quantity,
      rateCents: Number(l.rate_cents),
      amountCents: Number(l.amount_cents),
      taxed: l.taxed !== false,
    })),
    refunds: (raw.refunds ?? []).map((r) => ({
      method: r.method,
      status: r.status,
      amountCents: Number(r.amount_cents),
      refundedOn: r.refunded_on,
      cardLast4: r.card_last4,
      toTrust: r.to_trust,
    })),
    payments: raw.payments.map((p) => ({
      method: p.method,
      status: p.status,
      amountCents: Number(p.amount_cents),
      receivedOn: p.received_on,
      cardLast4: p.card_last4,
      settlesOn: p.settles_on,
      takenBackCents: Number(p.taken_back_cents ?? 0),
    })),
  };
}

/** The firm's letterhead on its payment page. A page that can't read it is the page of a firm without one: still a page to pay from. */
export async function readPayPageLetterhead(token: string, env: Env = process.env): Promise<Letterhead | null> {
  try {
    return await asServer((q) => payPageLetterhead(q, payLinkHash(token)), env);
  } catch (error) {
    console.error("[spector] The payment page's letterhead could not be read", error);
    return null;
  }
}

/** The logo on that page, or null: the link isn't one, or its firm has none. */
export async function readPayPageLogo(token: string, env: Env = process.env): Promise<{ type: string; bytes: Buffer } | null> {
  if (!isPayLinkToken(token)) return null;
  return asServer(async (q) => {
    const logo = (await payPageLetterhead(q, payLinkHash(token)))?.logo;
    const bytes = logo ? await logoBytes(q, logo.id) : null;
    return logo && bytes ? { type: logo.type, bytes } : null;
  }, env);
}

/** The stored PDF's path behind a pay link, or null. */
export async function payPagePdfPath(token: string, env: Env = process.env): Promise<string | null> {
  if (!isPayLinkToken(token)) return null;
  return asServer((q) => call<string | null>(q, "public.pay_page_pdf($1)", [token]), env);
}

/**
 * The pay page's limits: per address, its openings (60 in 15 minutes) and its payment attempts (20 an hour); per
 * link, its payment attempts (10 an hour), so no one tries card after card against one invoice.
 */
export const PAY_LIMITS = {
  viewIp: { max: 60, windowSeconds: 900 },
  payIp: { max: 20, windowSeconds: 3600 },
  payLink: { max: 10, windowSeconds: 3600 },
} satisfies Record<string, AttemptLimit>;

export type PayAttempt = "ok" | "limited" | "unavailable";

async function countAll(env: Env, buckets: [string, AttemptLimit][]): Promise<PayAttempt> {
  try {
    const limiter = new PostgresAttemptLimiter(serverQueryable(() => firmDbFromEnv(env)));
    for (const [bucket, limit] of buckets) if (!(await limiter.tryAttempt(bucket, limit))) return "limited";
    return "ok";
  } catch (error) {
    // Refused, never let through; and said, so a limiter that can't count doesn't fail in silence.
    console.error("[spector] The pay page's attempt limit could not be counted", error);
    return "unavailable";
  }
}

export function countPayView(ip: string, env: Env = process.env): Promise<PayAttempt> {
  return countAll(env, [[`pay_view:ip:${authHash(env, `ip:${addressKey(ip)}`)}`, PAY_LIMITS.viewIp]]);
}

export function countPayAttempt(token: string, ip: string, env: Env = process.env): Promise<PayAttempt> {
  return countAll(env, [
    [`pay:ip:${authHash(env, `ip:${addressKey(ip)}`)}`, PAY_LIMITS.payIp],
    [`pay:link:${authHash(env, `link:${token}`)}`, PAY_LIMITS.payLink],
  ]);
}

/**
 * Settles every bank transfer whose day has come, on each firm's billing clock (one firm, or all): what
 * `/api/cron/billing` runs, and each advance of the simulated clock. Returns how many settled.
 */
export async function settleDueTransfers(firmId: string | null, env: Env = process.env): Promise<number> {
  const due = await asServer((q) => rows<{ provider_id: string }>(q, "select provider_id from public.payments_to_settle($1)", [firmId]), env);
  const provider = paymentProvider(env);
  let settled = 0;
  for (const p of due) {
    // One transfer that can't settle doesn't hold up the rest; it is tried again on the next run.
    try {
      await provider.settle(p.provider_id);
      settled++;
    } catch (error) {
      console.error("[spector] A bank transfer could not be settled", error);
    }
  }
  return settled;
}

/**
 * Works the refunds that are due, for one firm or all: asks the processor for each it doesn't have yet, and settles
 * the bank refunds whose day has come. A refund is written down before it is sent, so a run that stops partway is
 * finished by the next one, and never sent twice. Returns how many moved on.
 */
export async function workRefunds(firmId: string | null, env: Env = process.env): Promise<number> {
  const due = await asServer(
    async (q) =>
      (await hasRefunds(q))
        ? rows<{ id: string; unsent: boolean; method: RefundRef["method"]; cardLast4: string | null }>(
            q,
            `select w.provider_id as id, w.unsent, w.method::text as method, w.card_last4 as "cardLast4" from public.refunds_to_work($1) w`,
            [firmId],
          )
        : [],
    env,
  );
  const provider = paymentProvider(env);
  let worked = 0;
  for (const r of due) {
    try {
      await (r.unsent ? provider.refund(r) : provider.settleRefund(r));
      worked++;
    } catch (error) {
      console.error("[spector] A refund could not be sent or settled", error);
    }
  }
  return worked;
}

/** Moves a firm's billing clock forward. The caller has checked the member is an admin and the database is local. */
export async function advanceClockOn(firmId: string, seconds: number, env: Env = process.env): Promise<void> {
  if (!localDbOn(env)) throw new Error("The billing clock moves only on a local database.");
  await asServer((q) => row(q, "select public.billing_advance_clock($1, $2) as s", [firmId, seconds]), env);
}

/**
 * Whether the pay page takes money. The processor is simulated until Stripe's keys arrive, and a simulated payment
 * marks an invoice paid with no money behind it: so it is on for this computer's local database, and on a hosted
 * one only with `SPECTOR_BILLING_TEST_PAYMENTS=true` (a demo firm). Off, the page shows the invoice and the other
 * ways to pay.
 */
export const onlinePaymentsOn = (env: Env = process.env) => localDbOn(env) || env.SPECTOR_BILLING_TEST_PAYMENTS === "true";

/** The simulated clock's controls exist only on this computer's local database, never hosted. */
export const simulatedClockOn = (env: Env = process.env) => localDbOn(env);
