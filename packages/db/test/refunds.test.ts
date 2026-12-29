import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * Refunds (M5, Slice 4b): money going back from an invoice's payments, and credit notes on paid invoices. Every cent
 * of a finalized invoice stays paid, credited or due; nothing goes back twice; and money from trust returns to trust.
 */

const { dana, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b112d";
const outsider = "5eed0000-0000-4000-8000-0000000007c1";
const otherFirm = "5eed0000-0000-4000-8000-0000000f12c1";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;

interface Refund {
  id: string;
  status: string;
  method: string;
  amount: number;
  from: string;
  to_trust: boolean;
  reference: string | null;
  provider_id: string | null;
  payment: string;
  note: string | null;
  settles_on: string | null;
}
const RCOLS = `id::text, status, method::text, amount_cents::int as amount, from_account::text as from, to_trust, reference, provider_id,
  payment_id::text as payment, credit_note_id::text as note, settles_on::text`;

let pg: TestPg;
let db: SpectorDb;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;
const said = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return `${(err as { code?: string }).code ?? ""} ${(err as Error).message}`;
  }
};
let keys = 0;
const key = () => `00000000-0000-4000-8000-${String(52000 + ++keys).padStart(12, "0")}`;
const invoice = async (id: string) =>
  (
    await pg.query<{ status: string; total: number; paid: number; credited: number; due: number; paid_at: string | null }>(
      `select status::text, total_cents::int as total, amount_paid_cents::int as paid, credited_cents::int as credited, amount_due_cents::int as due,
              paid_at::text from public.invoices where id = $1`,
      [id],
    )
  ).rows[0]!;
const events = async (id: string) =>
  (await pg.query<{ type: string; details: Record<string, unknown> }>("select type, details from public.invoice_events where invoice_id = $1 order by id", [id])).rows;
const refundsOn = async (id: string) => (await pg.query<Refund>(`select ${RCOLS} from public.refunds where invoice_id = $1 order by created_at, id`, [id])).rows;

/** An open invoice on the dispute for $1,000.00, finalized by Dana, with a pay link. */
async function open(cents = 100000): Promise<string> {
  const d = await one<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [dispute]);
  const saved = await one<{ version: number }>(dana, "select version from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
    d.id,
    d.version,
    JSON.stringify({ terms: "net_30", recipients: [{ kind: "to", name: "Pat Client", email: "pat@client.example" }] }),
    JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Agreed fee" }]),
  ]);
  await run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(), saved.version]);
  await run(dana, "select public.invoice_pay_link_register($1, $2)", [d.id, createHash("sha256").update(tokenFor(d.id)).digest()]);
  return d.id;
}
const tokenFor = (id: string) => `tok-${id}-${"z".repeat(20)}`;
const record = async (id: string, cents: number, method = "check", destination = "operating") =>
  (await one<{ id: string }>(dana, "select id::text from public.payment_record($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ method, amount_cents: cents, destination })])).id;
/** Pays what is due through the processor, and settles it. */
async function payOnline(id: string, method: "card" | "bank_transfer"): Promise<string> {
  const [p] = await server<{ id: string; provider_id: string }>("select id::text, provider_id from public.payment_start($1, $2::public.payment_method, $3)", [tokenFor(id), method, key()]);
  await server("select public.payment_apply_event($1, 'payment_intent.succeeded', $2, $3::jsonb)", [`evt_${key()}`, p!.provider_id, JSON.stringify(method === "card" ? { last4: "4242" } : {})]);
  return p!.id;
}
type Part = { payment_id: string; amount_cents: number; reference?: string };
const part = (payment_id: string, amount_cents: number, reference?: string): Part => ({ payment_id, amount_cents, ...(reference ? { reference } : {}) });
const refund = async (who: string, id: string, refunds: Part[], k = key(), reason: string | null = "Paid twice") =>
  (await run<Refund>(who, `select ${RCOLS} from public.refund_create($1, $2, $3::jsonb)`, [id, k, JSON.stringify({ reason, refunds })])).rows;
const credit = (who: string, id: string, cents: number, refunds: Part[] = [], k = key()) =>
  one<{ id: string; number: string; total: number; refunded: number }>(
    who,
    "select id::text, number, total_cents::int as total, refunded_cents::int as refunded from public.credit_note_issue($1, $2, $3::jsonb)",
    [id, k, JSON.stringify({ reason: "billing_error", lines: [{ description: "Overcharge", amount_cents: cents }], ...(refunds.length ? { refunds } : {}) })],
  );
const event = async (type: string, providerId: string, payload: object = {}, id = `evt_${key()}`) =>
  (await server<{ r: string }>("select public.refund_apply_event($1, $2, $3, $4::jsonb) as r", [id, type, providerId, JSON.stringify(payload)]))[0]!.r;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea.refunds@example.com");
  await createUser(pg, outsider, "outsider.refunds@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  // A Wednesday, so three business days on is the next Monday.
  await pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ('2026-12-16T19:00:00Z'::timestamptz - now()))::bigint where workspace_id = $1", [firmId]);
});

describe("a refund the client still owes for", () => {
  it("reopens the paid invoice by that much, and a check goes back as sent by the firm", async () => {
    const id = await open();
    const check = await record(id, 100000);
    expect((await invoice(id)).status).toBe("paid");
    const [r] = await refund(dana, id, [part(check, 30000, " Check 5130 ")]);
    expect(r).toMatchObject({ status: "succeeded", method: "check", amount: 30000, from: "operating", to_trust: false, reference: "Check 5130", provider_id: null, note: null });
    expect(await invoice(id)).toMatchObject({ status: "open", total: 100000, paid: 70000, credited: 0, due: 30000, paid_at: null });
    expect((await events(id)).at(-1)).toMatchObject({ type: "refunded", details: { amount_cents: 30000, method: "check", reference: "Check 5130", reason: "Paid twice" } });
    // It can be paid again.
    await record(id, 30000);
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 100000, due: 0 });
  });

  it("is never more than is left of its payment, over every refund, and with the same key happens once", async () => {
    const id = await open();
    const check = await record(id, 60000);
    const k = key();
    const [first] = await refund(dana, id, [part(check, 40000)], k);
    const [again] = await refund(dana, id, [part(check, 40000)], k);
    expect(again!.id).toBe(first!.id);
    expect(await invoice(id)).toMatchObject({ paid: 20000, due: 80000 });
    expect(await said(refund(dana, id, [part(check, 20001)]))).toMatch(/^23514 .*no more than is left/);
    await refund(dana, id, [part(check, 20000)]);
    expect(await said(refund(dana, id, [part(check, 1)]))).toMatch(/^23514/);
    // The key is that refund's: not one with a credit note, nor one on another invoice.
    expect(await said(credit(dana, id, 1000, [], k))).toMatch(/^23514 .*key was used/);
    const other = await open();
    const theirs = await record(other, 100000);
    expect(await said(refund(dana, other, [part(theirs, 1000)], k))).toMatch(/^23514 .*key was used/);
    expect(await refundsOn(other)).toEqual([]);
    expect(await invoice(id)).toMatchObject({ status: "open", paid: 0, due: 100000 });
  });

  it("names payments this invoice received, each once, with a reason", async () => {
    const id = await open();
    const check = await record(id, 50000);
    const elsewhere = await record(await open(), 50000);
    expect(await said(refund(dana, id, [part(elsewhere, 100)]))).toMatch(/^23514 .*this invoice received/);
    expect(await said(refund(dana, id, [part(check, 100), part(check, 100)]))).toMatch(/^23514/);
    expect(await said(refund(dana, id, [part(check, 0)]))).toMatch(/^23514/);
    expect(await said(refund(dana, id, []))).toMatch(/^23514/);
    expect(await said(refund(dana, id, [part("not-an-id", 100)]))).toMatch(/^23514/);
    expect(await said(refund(dana, id, [part(check, 100)], key(), " "))).toMatch(/^23514 .*reason/);
    const [processing] = await server<{ id: string }>("select id::text from public.payment_start($1, 'bank_transfer', $2)", [tokenFor(id), key()]);
    expect(await said(refund(dana, id, [part(processing!.id, 100)]))).toMatch(/^23514/);
    expect(await invoice(id)).toMatchObject({ paid: 50000, due: 50000 });
  });

  it("returns a transfer from trust to trust, and leaves the account the payment went into", async () => {
    const id = await open();
    const fromTrust = await record(id, 40000, "trust_transfer");
    const advance = await record(id, 60000, "check", "trust");
    const made = await refund(dana, id, [part(fromTrust, 40000), part(advance, 60000)]);
    expect(made.find((r) => r.payment === fromTrust)).toMatchObject({ method: "trust_transfer", from: "operating", to_trust: true });
    expect(made.find((r) => r.payment === advance)).toMatchObject({ method: "check", from: "trust", to_trust: false });
  });

  it("puts a written-off invoice back to uncollectible, not open", async () => {
    const id = await open();
    await run(dana, "select public.invoice_mark_uncollectible($1)", [id]);
    const check = await record(id, 100000);
    expect((await invoice(id)).status).toBe("paid");
    await refund(dana, id, [part(check, 100000)]);
    expect(await invoice(id)).toMatchObject({ status: "uncollectible", due: 100000 });
  });
});

describe("who refunds", () => {
  it("is whoever may issue a credit note; everyone else is refused, and reads none of them", async () => {
    const id = await open();
    const check = await record(id, 100000);
    expect(await said(refund(bea, id, [part(check, 100)]))).toMatch(/^SP403/);
    for (const who of [priya, outsider]) expect(await said(refund(who, id, [part(check, 100)]))).toMatch(/^23503/);
    // The step behind both is nobody's to call alone, not even hers: the invoice would not know the money had gone.
    for (const who of [dana, bea, priya])
      expect(await said(run(who, "select private.refund_payments($1, $2, $3::jsonb, null)", [id, key(), JSON.stringify([part(check, 100)])]))).toMatch(/^42501/);
    const [r] = await refund(dana, id, [part(check, 100)]);
    expect((await run(bea, "select 1 from public.refunds where id = $1", [r!.id])).rows).toHaveLength(1);
    for (const who of [priya, outsider]) expect((await run(who, "select 1 from public.refunds")).rows).toHaveLength(0);
    for (const sql of ["insert into public.refunds (id) values (gen_random_uuid())", "update public.refunds set amount_cents = 1", "delete from public.refunds"])
      expect(await said(run(dana, sql)), sql).toMatch(/^42501/);
    expect(await said(run(dana, "select public.refund_apply_event('e', 'refund.failed', 're_x', '{}'::jsonb)"))).toMatch(/^42501/);
    expect(await said(run(dana, "select * from public.refunds_to_work()"))).toMatch(/^42501/);
  });
});

describe("a credit note on a paid invoice", () => {
  it("refunds what it takes past what is owed, and the invoice stays closed", async () => {
    const id = await open();
    const check = await record(id, 100000);
    const k = key();
    const cn = await credit(dana, id, 25000, [part(check, 25000, "Check 5131")], k);
    expect(cn).toMatchObject({ total: 25000, refunded: 25000 });
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 75000, credited: 25000, due: 0 });
    expect(await refundsOn(id)).toMatchObject([{ amount: 25000, note: cn.id, reference: "Check 5131" }]);
    expect((await credit(dana, id, 25000, [part(check, 25000)], k)).id).toBe(cn.id);
    // Asked again as one they still owe, it is refused, not taken for done.
    expect(await said(refund(dana, id, [part(check, 25000)], k))).toMatch(/^23514 .*key was used/);
    expect(await refundsOn(id)).toHaveLength(1);
    expect(await said(run(dana, "select public.credit_note_void($1, 'Changed my mind')", [cn.id]))).toMatch(/^23514 .*refunded money/);
  });

  it("on a part-paid invoice, takes off what is owed first and refunds the rest", async () => {
    const id = await open();
    const check = await record(id, 70000);
    expect(await said(credit(dana, id, 50000))).toMatch(/^23514 .*no more than is owed/);
    expect(await said(credit(dana, id, 50000, [part(check, 19999)]))).toMatch(/^23514 .*no more than is owed/);
    expect(await invoice(id)).toMatchObject({ status: "open", paid: 70000, credited: 0, due: 30000 });
    await credit(dana, id, 50000, [part(check, 20000)]);
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 50000, credited: 50000, due: 0 });
  });

  it("can refund more than that and leave the rest owed, but never more than it credits", async () => {
    const id = await open();
    const check = await record(id, 40000);
    await credit(dana, id, 40000, [part(check, 40000)]);
    expect(await invoice(id)).toMatchObject({ status: "open", paid: 0, credited: 40000, due: 60000 });
    const next = await open();
    const paid = await record(next, 100000);
    expect(await said(credit(dana, next, 100, [part(paid, 101)]))).toMatch(/^23514 .*no more than it credits/);
    expect(await said(credit(dana, next, 100))).toMatch(/^23514 .*open or uncollectible/);
    expect(await invoice(next)).toMatchObject({ status: "paid", paid: 100000 });
    expect(await refundsOn(next)).toHaveLength(0);
  });
});

describe("a card payment the client is partway through", () => {
  const atTheBank = async (id: string) => {
    const [p] = await server<{ id: string; provider_id: string }>("select id::text, provider_id from public.payment_start($1, 'card', $2)", [tokenFor(id), key()]);
    await server("select public.payment_apply_event($1, 'payment_intent.requires_action', $2, $3::jsonb)", [`evt_${key()}`, p!.provider_id, JSON.stringify({ last4: "3220" })]);
    return p!;
  };
  const status = async (id: string) => (await pg.query<{ status: string }>("select status::text from public.payments where id = $1", [id])).rows[0]!.status;

  it("goes on when a refund with a credit note leaves what they owe as it was, and ends when they owe more", async () => {
    const id = await open();
    const check = await record(id, 40000);
    const p = await atTheBank(id);
    await credit(dana, id, 40000, [part(check, 40000)]);
    expect(await status(p.id)).toBe("requires_action");
    await server("select public.payment_apply_event($1, 'payment_intent.succeeded', $2, $3::jsonb)", [`evt_${key()}`, p.provider_id, JSON.stringify({ last4: "3220" })]);
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 60000, credited: 40000, due: 0 });

    const next = await open();
    const paid = await record(next, 40000);
    const q = await atTheBank(next);
    await refund(dana, next, [part(paid, 40000)]);
    expect(await status(q.id)).toBe("failed");
  });
});

describe("the processor's refunds", () => {
  it("wait for it: a card's is done at once, and its event applies once", async () => {
    const id = await open();
    const card = await payOnline(id, "card");
    const [r] = await refund(dana, id, [part(card, 100000)]);
    expect(r).toMatchObject({ status: "pending", method: "card", provider_id: expect.stringMatching(/^re_sim_/), settles_on: null });
    expect((await server<{ provider_id: string; unsent: boolean }>("select provider_id, unsent from public.refunds_to_work($1)", [firmId]))).toContainEqual({ provider_id: r!.provider_id, unsent: true });
    expect(await event("refund.updated", r!.provider_id!, { status: "succeeded" }, "evt_card_refund")).toBe("applied");
    expect(await event("refund.updated", r!.provider_id!, { status: "succeeded" }, "evt_card_refund")).toBe("duplicate");
    expect((await refundsOn(id))[0]!.status).toBe("succeeded");
    // The fee stays the firm's.
    expect((await pg.query("select fee_cents::int as fee, refunded_cents::int as back from public.payments where id = $1", [card])).rows[0]).toEqual({ fee: 2930, back: 100000 });
  });

  it("a bank transfer's arrives in three business days, on the firm's clock", async () => {
    const id = await open();
    const bank = await payOnline(id, "bank_transfer");
    const [r] = await refund(dana, id, [part(bank, 100000)]);
    expect(await event("refund.updated", r!.provider_id!, { status: "pending" })).toBe("applied");
    expect((await refundsOn(id))[0]).toMatchObject({ status: "pending", settles_on: "2026-12-21" });
    const working = async () => (await server<{ provider_id: string }>("select provider_id from public.refunds_to_work($1)", [firmId])).map((x) => x.provider_id);
    expect(await working()).not.toContain(r!.provider_id);
    expect(await event("refund.updated", r!.provider_id!, { status: "succeeded" })).toBe("applied");
    expect((await events(id)).at(-1)!.type).toBe("refund_succeeded");
  });

  it("one that fails, even after it was sent, stays the client's money until the firm sends it another way", async () => {
    const id = await open();
    const card = await payOnline(id, "card");
    await credit(dana, id, 100000, [part(card, 100000)]);
    const [r] = await refundsOn(id);
    await event("refund.updated", r!.provider_id!, { status: "succeeded" });
    expect(await said(run(dana, "select public.refund_record_sent($1, $2::jsonb)", [r!.id, JSON.stringify({ method: "check" })]))).toMatch(/^23514/);
    expect(await event("refund.failed", r!.provider_id!, { message: "The card was closed." })).toBe("applied");
    expect((await refundsOn(id))[0]).toMatchObject({ status: "failed" });
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 0, credited: 100000, due: 0 });
    expect((await events(id)).at(-1)).toMatchObject({ type: "refund_failed", details: { message: "The card was closed." } });

    const sent = (who: string, fields: object) => run(who, "select public.refund_record_sent($1, $2::jsonb)", [r!.id, JSON.stringify(fields)]);
    expect(await said(sent(dana, { method: "card" }))).toMatch(/^23514/);
    expect(await said(sent(dana, { method: "check", sent_on: "2027-01-30" }))).toMatch(/^23514/);
    expect(await said(sent(bea, { method: "check" }))).toMatch(/^SP403/);
    expect(await said(sent(priya, { method: "check" }))).toMatch(/^23503/);
    await sent(dana, { method: "check", reference: "Check 5140" });
    expect((await refundsOn(id))[0]).toMatchObject({ status: "succeeded", method: "check", reference: "Check 5140" });
    // The processor has nothing more to say about it.
    expect(await event("refund.failed", r!.provider_id!, {})).toBe("ignored");
    expect((await refundsOn(id))[0]!.status).toBe("succeeded");
  });
});

describe("what the client hears", () => {
  const outbox = async (id: string) =>
    (await pg.query<{ kind: string; status: string; amount: number | null }>("select kind, status, amount_cents::int as amount from public.email_outbox where invoice_id = $1 and kind = 'refund'", [id])).rows;

  it("an email for a refund once the processor has it, none for one the firm sends, and none once it has failed", async () => {
    const id = await open();
    const check = await record(id, 40000);
    const card = await payOnline(id, "card");
    await refund(dana, id, [part(check, 100), part(card, 200)]);
    const r = (await refundsOn(id)).find((x) => x.method === "card")!;
    expect(await outbox(id)).toEqual([]);
    await event("refund.updated", r.provider_id!, { status: "pending" });
    await event("refund.updated", r.provider_id!, { status: "pending" });
    expect(await outbox(id)).toEqual([{ kind: "refund", status: "queued", amount: 200 }]);
    await event("refund.failed", r.provider_id!, {});
    await server("select id from public.email_outbox_claim(100, $1)", [firmId]);
    expect((await outbox(id))[0]!.status).toBe("skipped");
  });

  it("the pay page lists refunds with no reason, and a failed one as still on its way", async () => {
    const id = await open();
    const card = await payOnline(id, "card");
    const [r] = await refund(dana, id, [part(card, 30000)], key(), "Our mistake, between us");
    await event("refund.failed", r!.provider_id!, {});
    const [page] = await server<{ p: Record<string, unknown> }>("select public.pay_page($1) as p", [tokenFor(id)]);
    expect(page!.p).toMatchObject({
      status: "open",
      amount_paid_cents: 70000,
      amount_due_cents: 30000,
      refunds: [{ method: "card", card_last4: "4242", amount_cents: 30000, status: "pending", to_trust: false }],
    });
    expect(JSON.stringify(page!.p)).not.toContain("Our mistake");
  });
});
