import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * Payments (M5, Slice 3a): recorded by hand, or taken through the simulated processor from the pay page. The money
 * rules (trust and operating, card fees, amounts from the server), idempotency, events applied once, the pay link,
 * bank transfers on the firm's clock, and who sees payments.
 */

const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b112f";
const outsider = "5eed0000-0000-4000-8000-00000000078f";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1283";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;

interface Payment {
  id: string;
  status: string;
  method: string;
  amount_cents: number;
  fee_cents: number;
  destination: string;
  provider_id: string | null;
  settles_on: string | null;
  failure_message: string | null;
}
interface Inv {
  id: string;
  status: string;
  amount_paid_cents: number;
  amount_due_cents: number;
  total_cents: number;
}

let pg: TestPg;
let db: SpectorDb;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows[0]!;
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
let keys = 0;
const key = () => `00000000-0000-4000-8000-${String(7000 + ++keys).padStart(12, "0")}`;
const PCOLS =
  "id::text, status::text, method::text, amount_cents::int, fee_cents::int, destination::text, provider_id, settles_on::text, failure_message";
const invoice = async (id: string) =>
  (await pg.query<Inv>("select id::text, status::text, amount_paid_cents::int, amount_due_cents::int, total_cents::int from public.invoices where id = $1", [id])).rows[0]!;
const events = async (id: string) =>
  (await pg.query<{ type: string }>("select type from public.invoice_events where invoice_id = $1 order by id", [id])).rows.map((r) => r.type);

/** An open invoice for `cents` on a matter, finalized by Dana. */
async function openInvoice(matter: string = dispute, cents = 100000): Promise<Inv> {
  const d = await one<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [matter]);
  const saved = await one<{ version: number }>(dana, "select version from public.invoice_save_draft($1, $2, null, $3::jsonb)", [
    d.id,
    d.version,
    JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Agreed fee" }]),
  ]);
  await run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(), saved.version]);
  return invoice(d.id);
}

const record = (who: string, invoiceId: string, fields: object, k = key()) =>
  one<Payment>(who, `select ${PCOLS} from public.payment_record($1, $2, $3::jsonb)`, [invoiceId, k, JSON.stringify(fields)]);
const tokenFor = (invoiceId: string) => `tok-${invoiceId}-${"x".repeat(20)}`;
const hashOf = (token: string) => createHash("sha256").update(token).digest();
const link = (who: string, invoiceId: string) =>
  run(who, "select public.invoice_pay_link_register($1, $2)", [invoiceId, hashOf(tokenFor(invoiceId))]);
const start = (token: string, method: string, k = key()) =>
  server<Payment>(`select ${PCOLS} from public.payment_start($1, $2::public.payment_method, $3)`, [token, method, k]);
let evts = 0;
const apply = (providerId: string, type: string, payload: object = {}, eventId = `evt_test_${++evts}`) =>
  server<{ r: string }>("select public.payment_apply_event($1, $2, $3, $4::jsonb) as r", [eventId, type, providerId, JSON.stringify(payload)]);
const page = (token: string, viewed = false) => server<{ p: Record<string, unknown> | null }>("select public.pay_page($1, $2) as p", [token, viewed]);
const setClock = (iso: string) =>
  pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [firmId, iso]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea.payments@example.com");
  await createUser(pg, outsider, "outsider.payments@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  // Wednesday 16 December 2026, mid-afternoon in New York.
  await setClock("2026-12-16T19:00:00Z");
});

describe("recording a payment", () => {
  it("in part keeps the invoice open with less due; the rest pays it, and each is on the timeline", async () => {
    const inv = await openInvoice(dispute, 100000);
    const first = await record(dana, inv.id, { method: "check", amount_cents: 40000, reference: "Check 1043" });
    expect(first).toMatchObject({ status: "succeeded", method: "check", amount_cents: 40000, fee_cents: 0, destination: "operating" });
    expect(await invoice(inv.id)).toMatchObject({ status: "open", amount_paid_cents: 40000, amount_due_cents: 60000 });
    await record(bea, inv.id, { method: "wire", amount_cents: 60000, reference: "Fed ref 88231" });
    expect(await invoice(inv.id)).toMatchObject({ status: "paid", amount_paid_cents: 100000, amount_due_cents: 0 });
    expect((await events(inv.id)).filter((t) => t === "payment_recorded")).toHaveLength(2);
  });

  it("is idempotent: the same key returns the same payment and counts once", async () => {
    const inv = await openInvoice(dispute, 50000);
    const k = key();
    const a = await record(dana, inv.id, { method: "cash", amount_cents: 10000 }, k);
    const b = await record(dana, inv.id, { method: "cash", amount_cents: 10000 }, k);
    expect(b.id).toBe(a.id);
    expect((await invoice(inv.id)).amount_due_cents).toBe(40000);
  });

  it("refuses more than is due, nothing, a draft and a void invoice", async () => {
    const inv = await openInvoice(dispute, 30000);
    expect(await codeOf(record(dana, inv.id, { method: "check", amount_cents: 30001 }))).toBe("23514");
    expect(await codeOf(record(dana, inv.id, { method: "check", amount_cents: 0 }))).toBe("23514");
    const d = await one<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [dispute]);
    expect(await codeOf(record(dana, d.id, { method: "check", amount_cents: 100 }))).toBe("23514");
    await run(dana, "select public.invoice_void($1, 'Wrong matter')", [inv.id]);
    expect(await codeOf(record(dana, inv.id, { method: "check", amount_cents: 100 }))).toBe("23514");
    await run(dana, "select public.invoice_delete_draft($1)", [d.id]);
  });

  it("can go into trust as an advance, but a transfer from trust pays an earned invoice into operating", async () => {
    const inv = await openInvoice(lease, 80000);
    const advance = await record(dana, inv.id, { method: "check", amount_cents: 20000, destination: "trust", reference: "Retainer" });
    expect(advance.destination).toBe("trust");
    expect(await codeOf(record(dana, inv.id, { method: "trust_transfer", amount_cents: 20000, destination: "trust" }))).toBe("23514");
    const fromTrust = await record(dana, inv.id, { method: "trust_transfer", amount_cents: 60000, reference: "Trust ledger 2026-114" });
    expect(fromTrust.destination).toBe("operating");
    expect((await invoice(inv.id)).status).toBe("paid");
    // Card and bank transfer come through the pay page, never recorded by hand.
    const other = await openInvoice(lease, 1000);
    expect(await codeOf(record(dana, other.id, { method: "card", amount_cents: 1000 }))).toBe("23514");
  });

  it("card fees are charged to operating, never to trust, and only cards carry one", async () => {
    const inv = await openInvoice(dispute, 1000);
    const p = await record(dana, inv.id, { method: "check", amount_cents: 500 });
    const set = (sql: string) => codeOf(db.asServer((q) => q.query(sql, [p.id])));
    expect(await set("update public.payments set fee_account = 'trust' where id = $1")).toBe("23514");
    expect(await set("update public.payments set fee_cents = 30 where id = $1")).toBe("23514");
  });

  it("only those who see the invoice record one; paralegals and other firms see no payments", async () => {
    const inv = await openInvoice(dispute, 20000);
    await record(sam, inv.id, { method: "check", amount_cents: 5000 });
    expect(await codeOf(record(priya, inv.id, { method: "check", amount_cents: 5000 }))).toBe("23503");
    expect(await codeOf(record(outsider, inv.id, { method: "check", amount_cents: 5000 }))).toBe("23503");
    const seen = async (who: string) => (await one<{ n: number }>(who, "select count(*)::int as n from public.payments where invoice_id = $1", [inv.id])).n;
    expect(await seen(dana)).toBe(1);
    expect(await seen(bea)).toBe(1);
    expect(await seen(priya)).toBe(0);
    expect(await seen(outsider)).toBe(0);
    // Members never write payments directly.
    expect(await codeOf(run(dana, "update public.payments set amount_cents = 1 where invoice_id = $1", [inv.id]))).toBe("42501");
  });
});

describe("the pay link", () => {
  it("opens one invoice's client-facing fields to whoever holds it, and nothing for a wrong token", async () => {
    const inv = await openInvoice(dispute, 45000);
    await link(dana, inv.id);
    const p = (await page(tokenFor(inv.id))).p!;
    expect(p).toMatchObject({ status: "open", amount_due_cents: 45000, client_name: "Bellhaven Marine Supply Inc." });
    expect(p).not.toHaveProperty("id");
    expect((p.lines as unknown[]).length).toBe(1);
    expect((await page("tok-not-a-real-token-at-all-xxxxxxxxxxxxx")).p).toBeNull();
    // Only someone who sees the invoice registers its link, and never on a draft.
    expect(await codeOf(link(priya, inv.id))).toBe("23503");
    const d = await one<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [dispute]);
    expect(await codeOf(link(dana, d.id))).toBe("23514");
    await run(dana, "select public.invoice_delete_draft($1)", [d.id]);
  });

  it("says Void and nothing else once the invoice is voided, and marks viewed once a day", async () => {
    const inv = await openInvoice(dispute, 12000);
    await link(dana, inv.id);
    await page(tokenFor(inv.id), true);
    await page(tokenFor(inv.id), true);
    expect((await events(inv.id)).filter((t) => t === "viewed")).toHaveLength(1);
    await run(dana, "select public.invoice_void($1, 'Sent to the wrong client')", [inv.id]);
    const p = (await page(tokenFor(inv.id))).p!;
    expect(p.status).toBe("void");
    expect(p).not.toHaveProperty("lines");
  });

  it("is read only by the server", async () => {
    const inv = await openInvoice(dispute, 1000);
    await link(dana, inv.id);
    expect(await codeOf(run(dana, "select public.pay_page($1, false)", [tokenFor(inv.id)]))).toBe("42501");
    expect(await codeOf(run(dana, "select * from public.invoice_pay_links"))).toBe("42501");
  });
});

describe("the processor", () => {
  it("takes the amount from the invoice, charges a card once whatever is retried, and applies each event once", async () => {
    const inv = await openInvoice(dispute, 25000);
    await link(dana, inv.id);
    const k = key();
    const p = await start(tokenFor(inv.id), "card", k);
    expect(p).toMatchObject({ status: "requires_payment_method", amount_cents: 25000, method: "card", destination: "operating" });
    expect(p.provider_id).toMatch(/^pi_sim_/);
    expect((await start(tokenFor(inv.id), "card", k)).id).toBe(p.id);
    expect((await apply(p.provider_id!, "payment_intent.succeeded", { last4: "4242" }, "evt_once")).r).toBe("applied");
    expect((await apply(p.provider_id!, "payment_intent.succeeded", { last4: "4242" }, "evt_once")).r).toBe("duplicate");
    expect((await apply(p.provider_id!, "payment_intent.payment_failed", { message: "late" })).r).toBe("ignored");
    expect(await invoice(inv.id)).toMatchObject({ status: "paid", amount_paid_cents: 25000 });
    const paid = await server<Payment>(`select ${PCOLS} from public.payments where id = $1`, [p.id]);
    // Stripe's standard 2.9% + 30¢, rounded once, borne by operating; the client paid exactly what was due.
    expect(paid).toMatchObject({ status: "succeeded", fee_cents: 755, amount_cents: 25000 });
    expect(await codeOf(start(tokenFor(inv.id), "card"))).toBe("23514");
  });

  it("a declined card fails and leaves the invoice open; authentication then succeeds", async () => {
    const inv = await openInvoice(dispute, 9000);
    await link(dana, inv.id);
    const declined = await start(tokenFor(inv.id), "card");
    await apply(declined.provider_id!, "payment_intent.payment_failed", { message: "Your card was declined." });
    expect((await server<Payment>(`select ${PCOLS} from public.payments where id = $1`, [declined.id])).status).toBe("failed");
    expect((await invoice(inv.id)).status).toBe("open");
    const auth = await start(tokenFor(inv.id), "card");
    await apply(auth.provider_id!, "payment_intent.requires_action");
    expect((await server<Payment>(`select ${PCOLS} from public.payments where id = $1`, [auth.id])).status).toBe("requires_action");
    await apply(auth.provider_id!, "payment_intent.succeeded");
    expect((await invoice(inv.id)).status).toBe("paid");
    expect(await events(inv.id)).toEqual(expect.arrayContaining(["payment_failed", "payment_succeeded"]));
  });

  it("a bank transfer processes for three business days on the firm's clock, holds the invoice, then settles", async () => {
    const inv = await openInvoice(lease, 70000);
    await link(dana, inv.id);
    const p = await start(tokenFor(inv.id), "bank_transfer");
    expect(p).toMatchObject({ status: "processing", settles_on: "2026-12-21" });
    // While it processes nothing else is taken for the same money, and the invoice can't be voided.
    expect(await codeOf(record(dana, inv.id, { method: "check", amount_cents: 1 }))).toBe("23514");
    expect(await codeOf(start(tokenFor(inv.id), "card"))).toBe("23514");
    expect(await codeOf(run(dana, "select public.invoice_void($1, 'Changed our mind')", [inv.id]))).toBe("23514");
    expect((await page(tokenFor(inv.id))).p).toMatchObject({ processing_cents: 70000 });
    const due = async () => (await db.asServer((q) => q.query<{ id: string }>("select id::text from public.payments_to_settle($1)", [firmId]))).rows.map((r) => r.id);
    expect(await due()).not.toContain(p.id);
    await setClock("2026-12-21T19:00:00Z");
    expect(await due()).toContain(p.id);
    await apply(p.provider_id!, "payment_intent.succeeded");
    expect(await invoice(inv.id)).toMatchObject({ status: "paid", amount_due_cents: 0 });
    expect(await due()).not.toContain(p.id);
    await setClock("2026-12-16T19:00:00Z");
  });

  it("only the server starts payments and applies events", async () => {
    const inv = await openInvoice(dispute, 1000);
    await link(dana, inv.id);
    expect(await codeOf(run(dana, "select public.payment_start($1, 'card', $2)", [tokenFor(inv.id), key()]))).toBe("42501");
    expect(await codeOf(run(dana, "select public.payment_apply_event('evt_x', 'payment_intent.succeeded', 'pi_sim_x', '{}')"))).toBe("42501");
    expect(await codeOf(run(dana, "select * from public.payment_provider_events"))).toBe("42501");
    expect(await codeOf(start("tok-unknown-xxxxxxxxxxxxxxxxxxxxxxxx", "card"))).toBe("23503");
  });
});

describe("the simulated clock", () => {
  it("moves forward only, and only by the server", async () => {
    const before = await server<{ s: number }>("select clock_offset_seconds::int as s from public.billing_settings where workspace_id = $1", [firmId]);
    await server("select public.billing_advance_clock($1, 86400)", [firmId]);
    const after = await server<{ s: number }>("select clock_offset_seconds::int as s from public.billing_settings where workspace_id = $1", [firmId]);
    expect(after.s - before.s).toBe(86400);
    expect(await codeOf(server("select public.billing_advance_clock($1, -60)", [firmId]))).toBe("23514");
    // No member moves it, an owner included: only the server does, and only on a development database.
    expect(await codeOf(run(dana, "select public.billing_advance_clock($1, 60)", [firmId]))).toBe("42501");
    expect(await codeOf(run(sam, "select public.billing_advance_clock($1, 60)", [firmId]))).toBe("42501");
    await setClock("2026-12-16T19:00:00Z");
  });
});
