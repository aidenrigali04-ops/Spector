import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * A client's credit (M5, Slice 4c): money a credit note gives back that stays with the firm for the client's next
 * invoice. It is used once, never comes from trust, and can always go back to the client.
 */

const { dana, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b113d";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;

interface Lot {
  id: string;
  amount: number;
  left: number;
  payment: string;
}
interface Fields {
  lines?: { description: string; amount_cents: number }[];
  refunds?: { payment_id: string; amount_cents: number }[];
  keeps?: { payment_id: string; amount_cents: number }[];
  credit_back_cents?: number;
}

let pg: TestPg;
let db: SpectorDb;
/** Two more matters of the dispute's client: one the whole firm sees, one with limited access. */
let openMatter: string;
let walledMatter: string;
/** Another client's matter. */
let elsewhere: string;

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
const key = () => `00000000-0000-4000-8000-${String(53000 + ++keys).padStart(12, "0")}`;
const invoice = async (id: string) =>
  (
    await pg.query<{ status: string; total: number; paid: number; credited: number; credit: number; due: number }>(
      `select status::text, total_cents::int as total, amount_paid_cents::int as paid, credited_cents::int as credited,
              client_credit_cents::int as credit, amount_due_cents::int as due from public.invoices where id = $1`,
      [id],
    )
  ).rows[0]!;
const lots = async (invoiceId: string) =>
  (
    await pg.query<Lot>(
      `select id::text, amount_cents::int as amount, left_cents::int as left, payment_id::text as payment
       from public.client_credits where invoice_id = $1 order by created_at, id`,
      [invoiceId],
    )
  ).rows;
const payment = async (id: string) =>
  (await pg.query<{ refunded: number; kept: number }>("select refunded_cents::int as refunded, kept_cents::int as kept from public.payments where id = $1", [id])).rows[0]!;
const types = async (id: string) => (await pg.query<{ type: string }>("select type from public.invoice_events where invoice_id = $1 order by id", [id])).rows.map((r) => r.type);

const tokenFor = (id: string) => `tok-${id}-${"z".repeat(20)}`;
async function draft(cents: number, matter: string = dispute): Promise<{ id: string; version: number }> {
  const d = await one<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [matter]);
  const saved = await one<{ version: number }>(dana, "select version from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
    d.id,
    d.version,
    JSON.stringify({ terms: "net_30", recipients: [{ kind: "to", name: "Pat Client", email: "pat@client.example" }] }),
    JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Agreed fee" }]),
  ]);
  return { id: d.id, version: saved.version };
}
const finalize = (d: { id: string; version: number }) => run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(), d.version]);
async function open(cents = 100000, matter: string = dispute): Promise<string> {
  const d = await draft(cents, matter);
  await finalize(d);
  await run(dana, "select public.invoice_pay_link_register($1, $2)", [d.id, createHash("sha256").update(tokenFor(d.id)).digest()]);
  return d.id;
}
const record = async (id: string, cents: number, method = "check", destination = "operating") =>
  (await one<{ id: string }>(dana, "select id::text from public.payment_record($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ method, amount_cents: cents, destination })])).id;
const credit = (id: string, cents: number, fields: Fields, k = key(), who: string = dana) =>
  one<{ id: string; number: string; kept: number; back: number; refunded: number }>(
    who,
    `select id::text, number, kept_cents::int as kept, credit_back_cents::int as back, refunded_cents::int as refunded
     from public.credit_note_issue($1, $2, $3::jsonb)`,
    [id, k, JSON.stringify({ reason: "billing_error", lines: [{ description: "Too much", amount_cents: cents }], ...fields })],
  );
const available = async (id: string, who: string = dana) => (await one<{ cents: number }>(who, "select public.client_credit_available($1)::int as cents", [id])).cents;
const giveBack = (lot: string, cents: number, k = key(), who: string = dana, reference?: string) =>
  one<{ id: string; amount: number; status: string; note: string }>(
    who,
    "select id::text, amount_cents::int as amount, status, credit_note_id::text as note from public.client_credit_refund($1, $2, $3::jsonb)",
    [lot, k, JSON.stringify({ amount_cents: cents, reason: "They asked for it back", reference })],
  );

/** An invoice paid by one check. Finalized before anything is kept, or it would use the credit itself. */
async function paid(matter: string = dispute): Promise<{ id: string; p: string }> {
  const id = await open(100000, matter);
  return { id, p: await record(id, 100000) };
}
/** Keeps `cents` of its check as the client's credit. */
async function keep(from: { id: string; p: string }, cents: number): Promise<{ id: string; lot: Lot }> {
  await credit(from.id, cents, { keeps: [{ payment_id: from.p, amount_cents: cents }] });
  return { id: from.id, lot: (await lots(from.id))[0]! };
}
const kept = async (cents: number, matter: string = dispute) => keep(await paid(matter), cents);
/** Uses up whatever credit the client has, so each test starts from nothing. */
async function spend() {
  await pg.exec("update public.client_credits set left_cents = 0");
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea-credit@haldenoakes.example");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  const { rows } = await pg.query<{ client_id: string }>("select client_id::text from public.matters where id = $1", [dispute]);
  const client = rows[0]!.client_id;
  const make = async (name: string, access: string, clientId: string) =>
    (
      await pg.query<{ id: string }>(
        "insert into public.matters (workspace_id, client_id, name, number, access, lead_id, created_by) values ($1, $2, $3, $4, $5::public.matter_access, $6, $6) returning id::text",
        [firmId, clientId, name, `T-${name}`, access, dana],
      )
    ).rows[0]!.id;
  await pg.query("update public.matters set access = 'open' where id = $1", [dispute]);
  openMatter = await make("Open", "open", client);
  walledMatter = await make("Walled", "walled", client);
  const other = await pg.query<{ id: string }>("select id::text from public.clients where workspace_id = $1 and id <> $2 limit 1", [firmId, client]);
  elsewhere = await make("Elsewhere", "open", other.rows[0]!.id);
  for (const m of [openMatter, walledMatter, elsewhere])
    await pg.query("insert into public.matter_team (workspace_id, matter_id, user_id, added_by) values ($1, $2, $3, $3) on conflict do nothing", [firmId, m, dana]);
});

describe("keeping money as the client's credit", () => {
  it("takes the credit note past what is owed without a refund, and the invoice stays closed", async () => {
    await spend();
    const id = await open();
    const p = await record(id, 100000);
    const note = await credit(id, 30000, { keeps: [{ payment_id: p, amount_cents: 30000 }] });
    expect(note).toMatchObject({ kept: 30000, refunded: 0, back: 0 });
    expect(await invoice(id)).toMatchObject({ status: "paid", total: 100000, paid: 70000, credited: 30000, credit: 0, due: 0 });
    expect(await payment(p)).toEqual({ refunded: 0, kept: 30000 });
    expect(await lots(id)).toEqual([expect.objectContaining({ amount: 30000, left: 30000, payment: p })]);
    // The money is spoken for: it can't be refunded from the payment too, or kept twice.
    expect(await said(run(dana, "select public.refund_create($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ reason: "x", refunds: [{ payment_id: p, amount_cents: 70001 }] })]))).toMatch(/^23514.*left of its payment/);
    expect(await said(credit(id, 70001, { keeps: [{ payment_id: p, amount_cents: 70001 }] }))).toMatch(/^23514/);
    expect(await said(run(dana, "select public.credit_note_void($1, 'Undo')", [note.id]))).toMatch(/^23514/);
  });

  it("can refund part and keep the rest, and never gives back more than it credits", async () => {
    await spend();
    const id = await open();
    const p = await record(id, 100000);
    expect(await said(credit(id, 20000, { refunds: [{ payment_id: p, amount_cents: 15000 }], keeps: [{ payment_id: p, amount_cents: 15000 }] }))).toMatch(/^23514.*gives back no more/);
    expect(await payment(p)).toEqual({ refunded: 0, kept: 0 });
    await credit(id, 30000, { refunds: [{ payment_id: p, amount_cents: 15000 }], keeps: [{ payment_id: p, amount_cents: 15000 }] });
    expect(await payment(p)).toEqual({ refunded: 15000, kept: 15000 });
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 70000, credited: 30000, due: 0 });
  });

  it("holds nothing from trust: not a payment into trust, nor a transfer from it", async () => {
    await spend();
    const id = await open();
    const moved = await record(id, 60000, "trust_transfer");
    const held = await record(id, 40000, "check", "trust");
    for (const p of [moved, held])
      expect(await said(credit(id, 10000, { keeps: [{ payment_id: p, amount_cents: 10000 }] }))).toMatch(/^23514.*goes back to trust/);
    expect(await lots(id)).toEqual([]);
  });

  it("is asked for properly, by whoever may issue the credit note", async () => {
    await spend();
    const id = await open();
    const p = await record(id, 100000);
    const other = await open();
    const theirs = await record(other, 100000);
    for (const keeps of [[{ payment_id: theirs, amount_cents: 100 }], [{ payment_id: p, amount_cents: 0 }], [{ payment_id: p, amount_cents: 50 }, { payment_id: p, amount_cents: 50 }], [{ payment_id: "no", amount_cents: 100 }]])
      expect(await said(credit(id, 100, { keeps }))).toMatch(/^23514/);
    expect(await said(credit(id, 100, { keeps: [{ payment_id: p, amount_cents: 100 }] }, key(), bea))).toMatch(/^SP403/);
    // The steps inside are nobody's to call alone.
    expect(await said(run(dana, "select private.keep_payments($1, $2::jsonb)", [id, JSON.stringify([{ payment_id: p, amount_cents: 100 }])]))).toMatch(/^42501/);
    expect(await said(run(dana, "select private.use_client_credit($1, 100)", [id]))).toMatch(/^42501/);
    expect(await said(run(dana, "select private.return_client_credit($1, 100)", [id]))).toMatch(/^42501/);
  });
});

describe("the client's next invoice", () => {
  it("uses it by itself when it is finalized, oldest first, and only what it needs", async () => {
    await spend();
    const [first, second] = [await paid(), await paid(openMatter)];
    const a = await keep(first, 30000);
    const b = await keep(second, 20000);
    const d = await draft(45000);
    expect(await available(d.id)).toBe(50000);
    expect(await invoice(d.id)).toMatchObject({ status: "draft", credit: 0 });
    await finalize(d);
    expect(await invoice(d.id)).toMatchObject({ status: "paid", total: 45000, paid: 0, credit: 45000, due: 0 });
    expect([(await lots(a.id))[0]!.left, (await lots(b.id))[0]!.left]).toEqual([0, 5000]);
    expect(await types(d.id)).toContain("client_credit_applied");
    expect(await one(dana, "select display_status from public.invoice_index where id = $1", [d.id])).toEqual({ display_status: "paid" });

    const next = await draft(100000);
    await finalize(next);
    expect(await invoice(next.id)).toMatchObject({ status: "open", credit: 5000, due: 95000 });
    expect(await available(next.id)).toBe(0);
  });

  it("is only that client's, and credit from a limited matter stays on that matter", async () => {
    await spend();
    await kept(30000, walledMatter);
    const others = await draft(10000, elsewhere);
    const sameClient = await draft(10000);
    const sameMatter = await draft(10000, walledMatter);
    expect([await available(others.id), await available(sameClient.id), await available(sameMatter.id)]).toEqual([0, 0, 30000]);
    await finalize(sameClient);
    expect(await invoice(sameClient.id)).toMatchObject({ status: "open", credit: 0, due: 10000 });
    expect(await said(available(sameMatter.id, priya))).toMatch(/^23503/);
    expect((await run(priya, "select 1 from public.client_credits where invoice_id in (select id from public.invoices where matter_id = $1)", [walledMatter])).rows).toEqual([]);
  });

  it("can't use the same credit twice, however many are finalized", async () => {
    await spend();
    const a = await kept(30000);
    const ds = [await draft(25000), await draft(25000), await draft(25000)];
    await Promise.all(ds.map(finalize));
    const used = await Promise.all(ds.map(async (d) => (await invoice(d.id)).credit));
    expect(used.reduce((x, y) => x + y, 0)).toBe(30000);
    expect((await lots(a.id))[0]!.left).toBe(0);
  });

  it("gives it back when it is voided or revised, to be used again", async () => {
    await spend();
    const a = await kept(30000);
    const id = await open(50000);
    expect(await invoice(id)).toMatchObject({ credit: 30000, due: 20000 });
    const draftId = (await one<{ id: string }>(dana, "select id::text from public.invoice_revise($1, 'Wrong matter')", [id])).id;
    expect(await invoice(id)).toMatchObject({ status: "void", credit: 0, due: 50000 });
    expect(await types(id)).toContain("client_credit_returned");
    expect((await lots(a.id))[0]!.left).toBe(30000);
    expect(await available(draftId)).toBe(30000);
  });

  it("is what the review said it would pay, or the invoice isn't finalized", async () => {
    await spend();
    const a = await kept(30000);
    const [first, second] = [await draft(30000), await draft(50000)];
    const reviewed = (d: { id: string; version: number }, cents: number | null) => run(dana, "select public.invoice_finalize($1, $2, $3, $4)", [d.id, key(), d.version, cents]);
    await reviewed(first, 30000);
    // The first used it all, so the second isn't issued for more than its review said, and nothing of it is kept.
    expect(await said(reviewed(second, 30000))).toMatch(/^SP412/);
    expect(await invoice(second.id)).toMatchObject({ status: "draft", credit: 0 });
    expect((await lots(a.id))[0]!.left).toBe(0);
    await reviewed(second, 0);
    expect(await invoice(second.id)).toMatchObject({ status: "open", credit: 0, due: 50000 });
    // Credit nobody was told of is refused too. A page from before this says nothing, and isn't asked.
    await run(dana, "select public.invoice_void($1, 'Wrong client')", [first.id]);
    const third = await draft(10000);
    expect(await said(reviewed(third, 0))).toMatch(/^SP412/);
    await reviewed(third, null);
    expect(await invoice(third.id)).toMatchObject({ status: "paid", credit: 10000 });
  });

  it("follows the client when two are merged", async () => {
    await spend();
    await kept(12000, elsewhere);
    const d = await draft(5000);
    expect(await available(d.id)).toBe(0);
    const clientOf = async (matter: string) => (await pg.query<{ id: string }>("select client_id::text as id from public.matters where id = $1", [matter])).rows[0]!.id;
    const merged = await one<{ v: { merged: boolean; reason?: string } }>(dana, "select public.merge_records('client', $1, $2) as v", [await clientOf(dispute), await clientOf(elsewhere)]);
    expect(merged.v).toMatchObject({ merged: true });
    expect(await available(d.id)).toBe(12000);
  });
});

describe("an invoice the client's credit paid", () => {
  it("is voided or revised while no money was received on it, and the credit is the client's again", async () => {
    await spend();
    const a = await kept(30000);
    const id = await open(20000);
    expect(await invoice(id)).toMatchObject({ status: "paid", credit: 20000, due: 0 });
    const draftId = (await one<{ id: string }>(dana, "select id::text from public.invoice_revise($1, 'A wrong line')", [id])).id;
    expect(await invoice(id)).toMatchObject({ status: "void", credit: 0, due: 20000 });
    expect((await pg.query("select 1 from public.invoices where id = $1 and paid_at is null", [id])).rows).toHaveLength(1);
    expect((await lots(a.id))[0]!.left).toBe(30000);
    expect(await available(draftId)).toBe(30000);
    // One with a credit note on it, or money received, still isn't.
    const noted = await open(20000);
    await credit(noted, 5000, { credit_back_cents: 5000 });
    expect(await said(run(dana, "select public.invoice_void($1, 'No')", [noted]))).toMatch(/^23514/);
    expect(await said(run(dana, "select public.invoice_void($1, 'No')", [a.id]))).toMatch(/^23514/);
  });

  it("takes a credit note that gives the credit back, up to what it used", async () => {
    await spend();
    const a = await kept(30000);
    const id = await open(20000);
    expect(await invoice(id)).toMatchObject({ status: "paid", credit: 20000 });
    expect(await said(credit(id, 5000, {}))).toMatch(/^23514/);
    expect(await said(credit(id, 20000, { credit_back_cents: 20001 }))).toMatch(/^23514/);
    const note = await credit(id, 5000, { credit_back_cents: 5000 });
    expect(note).toMatchObject({ back: 5000, kept: 0 });
    expect(await invoice(id)).toMatchObject({ status: "paid", credited: 5000, credit: 15000, due: 0 });
    expect((await lots(a.id))[0]!.left).toBe(15000);
    expect(await said(run(dana, "select public.credit_note_void($1, 'Undo')", [note.id]))).toMatch(/^23514/);
  });

  it("is still sent, once, to say so; one with nothing on it is not", async () => {
    await spend();
    await kept(30000);
    const id = await open(20000);
    await run(dana, "select public.invoice_send($1)", [id]);
    const sent = await server<{ invoice_id: string; kind: string }>("select invoice_id::text, kind from public.email_outbox_claim(100, $1)", [firmId]);
    expect(sent).toContainEqual({ invoice_id: id, kind: "invoice" });
    const paid = await open(20000);
    await record(paid, (await invoice(paid)).due);
    expect(await said(run(dana, "select public.invoice_send($1)", [paid]))).toMatch(/^23514/);
  });
});

describe("refunding it", () => {
  it("sends it back to the payment it came from, changes no invoice, and once per key", async () => {
    await spend();
    const [mine, others] = [await paid(), await paid(openMatter)];
    const { id, lot } = await keep(mine, 30000);
    const before = await invoice(id);
    const k = key();
    const r = await giveBack(lot.id, 10000, k, dana, "4821");
    expect(r).toMatchObject({ amount: 10000, status: "succeeded" });
    expect(r.note).not.toBeNull();
    expect((await giveBack(lot.id, 10000, k)).id).toBe(r.id);
    expect(await invoice(id)).toEqual(before);
    expect((await lots(id))[0]!.left).toBe(20000);
    expect(await payment(lot.payment)).toEqual({ refunded: 10000, kept: 20000 });
    expect(await said(giveBack(lot.id, 20001))).toMatch(/^23514/);
    expect(await said(giveBack(lot.id, 0))).toMatch(/^23514/);
    // The same key for another credit is refused, not answered with this refund.
    const b = await keep(others, 5000);
    expect(await said(giveBack(b.lot.id, 5000, k))).toMatch(/^23514/);
    expect((await lots(b.id))[0]!.left).toBe(5000);
  });

  it("goes through the processor when the client paid by card, and they hear of it", async () => {
    await spend();
    const id = await open();
    const [p] = await server<{ id: string; provider_id: string }>("select id::text, provider_id from public.payment_start($1, 'card', $2)", [tokenFor(id), key()]);
    await server("select public.payment_apply_event($1, 'payment_intent.succeeded', $2, '{\"card_last4\": \"4242\"}'::jsonb)", [`evt_cc_${id}`, p!.provider_id]);
    await credit(id, 25000, { keeps: [{ payment_id: p!.id, amount_cents: 25000 }] });
    const r = await giveBack((await lots(id))[0]!.id, 25000);
    expect(r.status).toBe("pending");
    expect((await server<{ provider_id: string }>("select provider_id from public.refunds_to_work($1)", [firmId])).length).toBeGreaterThan(0);
  });

  it("is for whoever may issue a credit note", async () => {
    await spend();
    const walled = await kept(5000, walledMatter);
    const { lot } = await kept(5000);
    expect(await said(giveBack(lot.id, 100, key(), bea))).toMatch(/^SP403/);
    expect(await said(giveBack(walled.lot.id, 100, key(), priya))).toMatch(/^23503/);
    expect(await said(run(dana, "update public.client_credits set left_cents = 1", []))).toMatch(/^42501/);
  });
});

describe("the pay page", () => {
  it("says what the client's credit paid, and what is held for them", async () => {
    await spend();
    const { id } = await kept(30000);
    const next = await open(50000);
    const page = async (x: string) => (await server<{ p: Record<string, unknown> }>("select public.pay_page($1) as p", [tokenFor(x)]))[0]!.p;
    expect(await page(id)).toMatchObject({ kept_cents: 30000, client_credit_cents: 0, credited_cents: 30000 });
    expect(await page(next)).toMatchObject({ client_credit_cents: 30000, amount_due_cents: 20000, kept_cents: 0 });
  });
});
