import "server-only";
import { PostgresAttemptLimiter, serverQueryable, type AttemptLimit, type Queryable } from "@spector/db";
import { authHash, addressKey } from "@/lib/auth-limits";
import type { InvoicePayment, PaymentListRow, PaymentsSummary, PayView, PayViewVoid } from "@/lib/billing-pay";
import { firmDbFromEnv } from "@/lib/db";
import { localDbOn } from "@/lib/local-db";
import { call, row, rows } from "@/server/sql";
import { isPayLinkToken, payLinkHash, payLinkToken } from "./pay-link";
import { paymentProvider } from "./provider";

/*
 * Getting paid on the server (M5, slice 3a): an invoice's payments and the firm's Payments list, read as the
 * member (the database shows each payment to whoever sees its invoice); the pay link, registered by a member who
 * sees the invoice; and the pay page, read as the server through the link alone.
 */

type Env = Record<string, string | undefined>;

const PAYMENT_COLUMNS = `p.id::text as id, p.method::text as method, p.status::text as status, p.amount_cents::float8 as "amountCents",
  p.destination::text as destination, p.fee_cents::float8 as "feeCents", p.received_on::text as "receivedOn", p.reference,
  p.card_last4 as "cardLast4", p.settles_on::text as "settlesOn", p.failure_message as "failureMessage",
  (select coalesce(nullif(pr.display_name, ''), pr.email) from public.profiles pr where pr.id = p.created_by) as "createdByName",
  p.created_at as "createdAt"`;

/** An invoice's payments, oldest first, including those that failed. */
export function readInvoicePaymentsOn(q: Queryable, invoiceId: string): Promise<InvoicePayment[]> {
  return rows<InvoicePayment>(q, `select ${PAYMENT_COLUMNS} from public.payments p where p.invoice_id = $1 order by p.created_at, p.id`, [invoiceId]);
}

/** Every payment the member can see, newest first, with the month's figures on the firm's clock. */
export async function readPaymentsOn(q: Queryable, firmId: string): Promise<{ rows: PaymentListRow[]; summary: PaymentsSummary; today: string }> {
  const list = await rows<PaymentListRow>(
    q,
    `select ${PAYMENT_COLUMNS}, i.id::text as "invoiceId", i.number as "invoiceNumber", c.name as "clientName", m.name as "matterName"
       from public.payments p
       join public.invoices i on i.id = p.invoice_id
       join public.clients c on c.id = i.client_id
       join public.matters m on m.id = i.matter_id
      where p.workspace_id = $1 and p.status <> 'requires_payment_method'
      order by p.created_at desc, p.id
      limit 500`,
    [firmId],
  );
  const today = (await row<{ today: string }>(q, "select private.billing_today($1)::text as today", [firmId]))!.today;
  const month = today.slice(0, 7);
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
      intoTrustThisMonthCents: sum(
        list.filter((p) => inMonth(p) && p.destination === "trust"),
        (p) => p.amountCents,
      ),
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
  total_cents: number;
  amount_paid_cents: number;
  credited_cents?: number;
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
  }[];
  payments: { method: PayView["payments"][number]["method"]; status: PayView["payments"][number]["status"]; amount_cents: number; received_on: string; card_last4: string | null; settles_on: string | null }[];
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
    taxCents: Number(raw.tax_cents),
    totalCents: Number(raw.total_cents),
    amountPaidCents: Number(raw.amount_paid_cents),
    creditedCents: Number(raw.credited_cents ?? 0),
    creditNotes: (raw.credit_notes ?? []).map((n) => ({ number: n.number, issuedOn: n.issued_on, totalCents: Number(n.total_cents) })),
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
    })),
    payments: raw.payments.map((p) => ({
      method: p.method,
      status: p.status,
      amountCents: Number(p.amount_cents),
      receivedOn: p.received_on,
      cardLast4: p.card_last4,
      settlesOn: p.settles_on,
    })),
  };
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
