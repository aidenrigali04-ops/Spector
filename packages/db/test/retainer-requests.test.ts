import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * Retainer requests (M5, Slice 5c): money asked for in advance, into trust. Asking, paying online and by hand, what a
 * request takes and no more, its emails, canceling, and who sees and changes any of it.
 */

const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b1563";
const viv = "5eed0000-0000-4000-8000-0000000a1563";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;

interface Request {
  id: string;
  status: string;
  amount_cents: number;
  received_cents: number;
}
interface Payment {
  id: string;
  status: string;
  amount_cents: number;
  fee_cents: number;
  fee_account: string;
  destination: string;
  invoice_id: string | null;
  provider_id: string | null;
  settles_on: string | null;
}

let pg: TestPg;
let db: SpectorDb;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows[0]!;
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    const e = err as { code?: string; message?: string };
    return `${e.code}: ${e.message}`;
  }
};
let keys = 0;
const key = () => `00000000-0000-4000-8000-${String(15630000 + ++keys).padStart(12, "0")}`;
const RCOLS = "id::text, status, amount_cents::int, received_cents::int";
const PCOLS = "id::text, status::text, amount_cents::int, fee_cents::int, fee_account::text, destination::text, invoice_id::text, provider_id, settles_on::text";
const MARCUS = { name: "Marcus Hale", email: "marcus.hale@example.com" };

const ask = (who: string, fields: object = {}, matter: string = dispute, k = key()) =>
  one<Request>(who, `select ${RCOLS} from public.retainer_ask($1, $2, $3::jsonb)`, [
    matter,
    k,
    JSON.stringify({ amount_cents: 500000, due_on: "2026-12-30", recipients: [MARCUS], ...fields }),
  ]);
const request = async (id: string) => (await pg.query<Request>(`select ${RCOLS} from public.retainer_requests where id = $1`, [id])).rows[0]!;
const record = (who: string, id: string, fields: object, k = key()) =>
  one<Payment>(who, `select ${PCOLS} from public.retainer_payment_record($1, $2, $3::jsonb)`, [id, k, JSON.stringify({ method: "check", ...fields })]);
const events = async (id: string) =>
  (await pg.query<{ type: string }>("select type from public.retainer_events where retainer_id = $1 order by id", [id])).rows.map((r) => r.type);
const emails = async (id: string) =>
  (await pg.query<{ kind: string; status: string }>("select kind, status from public.email_outbox where retainer_id = $1 order by created_at, id", [id])).rows;

const tokenFor = (id: string) => `tok-${id}-${"r".repeat(20)}`;
const link = (who: string, id: string) => run(who, "select public.retainer_pay_link_register($1, $2)", [id, createHash("sha256").update(tokenFor(id)).digest()]);
const page = async (id: string, viewed = false) => (await server<{ p: Record<string, unknown> | null }>("select public.retainer_page($1, $2) as p", [tokenFor(id), viewed])).p;
const start = (id: string, method: string, k = key(), shown: number | null = null) =>
  server<Payment>(`select ${PCOLS} from public.retainer_payment_start($1, $2::public.payment_method, $3, $4)`, [tokenFor(id), method, k, shown]);
let evts = 0;
const apply = async (providerId: string, type: string, payload: object = {}, eventId = `evt_retainer_${++evts}`) =>
  (await server<{ r: string }>("select public.payment_apply_event($1, $2, $3, $4::jsonb) as r", [eventId, type, providerId, JSON.stringify(payload)])).r;
const payment = async (id: string) => (await pg.query<Payment>(`select ${PCOLS} from public.payments where id = $1`, [id])).rows[0]!;
const setClock = (iso: string) =>
  pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [firmId, iso]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  for (const [id, email, role] of [[bea, "bea.retainers@example.com", "billing"], [viv, "viv.retainers@example.com", "attorney"]] as const) {
    await createUser(pg, id, email);
    await pg.query(`insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, '${role}')`, [firmId, id]);
  }
  // Wednesday 16 December 2026, mid-afternoon in New York.
  await setClock("2026-12-16T19:00:00Z");
});

describe("asking", () => {
  it("makes one open request, its email and its line in the audit log, however often the button is pressed", async () => {
    const k = key();
    const first = await ask(sam, { note: "  Toward the hearing.  ", email: true }, dispute, k);
    expect(first).toMatchObject({ status: "open", amount_cents: 500000, received_cents: 0 });
    expect((await ask(sam, { email: true }, dispute, k)).id).toBe(first.id);
    expect(await events(first.id)).toEqual(["asked"]);
    expect(await emails(first.id)).toEqual([{ kind: "retainer", status: "queued" }]);
    const kept = await one<{ note: string; asked: string }>(sam, "select note, asked_on::text as asked from public.retainer_requests where id = $1", [first.id]);
    expect(kept).toEqual({ note: "Toward the hearing.", asked: "2026-12-16" });
    const said = await pg.query<{ summary: string; matter_id: string }>("select summary, matter_id::text from public.audit_events where target_id = $1", [first.id]);
    expect(said.rows).toEqual([{ summary: "Asked the client for a retainer", matter_id: dispute }]);
  });

  it("queues no email unless asked to", async () => {
    expect(await emails((await ask(dana, { recipients: [] })).id)).toEqual([]);
  });

  it.each([
    [{ amount_cents: 0 }, /more than nothing/],
    [{ amount_cents: "lots" }, /check the amount/],
    [{ due_on: "2026-12-15" }, /today or later/],
    [{ due_on: "2028-01-01" }, /within a year/],
    [{ note: "x".repeat(1001) }, /1,000 characters/],
    [{ recipients: [{ name: "Marcus", email: "not an address" }] }, /email address/],
    [{ recipients: [], email: true }, /at least one person/],
  ])("refuses %j", async (fields, why) => {
    expect(await refusal(ask(dana, fields))).toMatch(why);
  });

  it("is for whoever sees the matter's invoices", async () => {
    expect(await refusal(ask(priya))).toMatch(/^23503/);
    // Sam sees billing and can't open the lease.
    expect(await refusal(ask(sam, {}, lease))).toMatch(/^23503/);
    const onLease = await ask(dana, {}, lease);
    for (const sql of ["select 1 from public.retainer_requests where id = $1", "select 1 from public.retainer_events where retainer_id = $1"]) {
      expect((await run(sam, sql, [onLease.id])).rows).toEqual([]);
      expect((await run(dana, sql, [onLease.id])).rows).toHaveLength(1);
    }
    for (const sql of ["select public.retainer_cancel($1)", "select public.retainer_send($1, '[{\"email\": \"a@example.com\"}]')", "select public.retainer_pay_link_register($1, sha256('x'))"])
      expect(await refusal(run(sam, sql, [onLease.id]))).toMatch(/^23503/);
    expect(await refusal(record(sam, onLease.id, { amount_cents: 100 }))).toMatch(/^23503/);
  });

  it("a closed matter takes no new request, and one already made is still returned", async () => {
    const matter = SEED.matters.ridgewayAcquisition;
    const k = key();
    const made = await ask(dana, {}, matter, k);
    await pg.query("update public.matters set status = 'closed' where id = $1", [matter]);
    expect(await refusal(ask(dana, {}, matter))).toBe("23514: a closed matter takes no request");
    expect((await ask(dana, {}, matter, k)).id).toBe(made.id);
  });

  it("is written only through its functions", async () => {
    const r = await ask(dana);
    expect(await refusal(run(dana, "update public.retainer_requests set received_cents = 1 where id = $1", [r.id]))).toMatch(/^42501/);
    expect(await refusal(run(dana, "insert into public.retainer_events (retainer_id, workspace_id, type) values ($1, $2, 'viewed')", [r.id, firmId]))).toMatch(/^42501/);
    expect(await refusal(run(dana, "select 1 from public.retainer_pay_links"))).toMatch(/^42501/);
    expect(await refusal(run(dana, "select private.count_retainer_payment(p, 'payment_recorded') from public.payments p limit 1"))).toMatch(/^42501/);
    expect(await refusal(run(dana, "select private.retainer_end_unfinished($1, 'x')", [r.id]))).toMatch(/^42501/);
    expect(await refusal(run(dana, "select public.retainer_page('x')"))).toMatch(/^42501/);
  });
});

describe("paying by hand", () => {
  it("goes into trust in parts, up to what was asked, and pays the request when all of it is in", async () => {
    const r = await ask(dana);
    const k = key();
    const first = await record(bea, r.id, { amount_cents: 200000, reference: "Check 1187" }, k);
    expect(first).toMatchObject({ status: "succeeded", destination: "trust", amount_cents: 200000, fee_cents: 0, invoice_id: null });
    expect((await record(bea, r.id, { amount_cents: 200000 }, k)).id).toBe(first.id);
    expect(await request(r.id)).toMatchObject({ status: "open", received_cents: 200000 });
    expect(await refusal(record(dana, r.id, { amount_cents: 300001 }))).toMatch(/no more than is left/);
    await record(dana, r.id, { method: "wire", amount_cents: 300000 });
    expect(await request(r.id)).toMatchObject({ status: "paid", received_cents: 500000 });
    expect(await events(r.id)).toEqual(["asked", "payment_recorded", "payment_recorded"]);
    // The firm tells its client: no receipt goes by itself.
    expect(await emails(r.id)).toEqual([]);
    expect(await refusal(record(dana, r.id, { amount_cents: 1 }))).toMatch(/only an open request/);
  });

  it("takes a check, a wire or cash, received by today", async () => {
    const r = await ask(dana);
    for (const method of ["card", "bank_transfer", "trust_transfer"]) expect(await refusal(record(dana, r.id, { method, amount_cents: 100 }))).toMatch(/recorded by hand/);
    expect(await refusal(record(dana, r.id, { amount_cents: 100, received_on: "2026-12-17" }))).toMatch(/not ahead/);
  });
});

describe("the pay page", () => {
  it("shows the client the request, and puts its opening on the timeline once a day", async () => {
    const r = await ask(dana, { note: "Toward the hearing." });
    await link(dana, r.id);
    expect(await page(r.id, true)).toMatchObject({
      status: "open", client_name: "Bellhaven Marine Supply Inc.", matter_name: "Bellhaven contract dispute", amount_cents: 500000, left_cents: 500000,
      due_on: "2026-12-30", past_due: false, note: "Toward the hearing.", payments: [],
    });
    await page(r.id, true);
    expect(await events(r.id)).toEqual(["asked", "viewed"]);
    // The firm's instructions are for invoices, and may name its operating account.
    await pg.query("update public.billing_settings set payment_instructions = 'Wire to operating' where workspace_id = $1", [firmId]);
    expect(JSON.stringify(await page(r.id))).not.toContain("operating");
    expect((await server<{ p: unknown }>("select public.retainer_page($1) as p", ["z".repeat(43)])).p).toBeNull();
    // An invoice's page and payment don't open with a request's link.
    expect((await server<{ p: unknown }>("select public.pay_page($1) as p", [tokenFor(r.id)])).p).toBeNull();
    expect(await refusal(server("select public.payment_start($1, 'card', $2)", [tokenFor(r.id), key()]))).toMatch(/^23503/);
  });

  it("takes a card for all of it: the client pays what was asked, trust gets it whole, and the fee is the firm's", async () => {
    const r = await ask(dana);
    await link(dana, r.id);
    const k = key();
    const p = await start(r.id, "card", k, 500000);
    expect(p).toMatchObject({ status: "requires_payment_method", amount_cents: 500000, destination: "trust" });
    expect((await start(r.id, "card", k)).id).toBe(p.id);
    expect(await apply(p.provider_id!, "payment_intent.succeeded", { last4: "4242" }, "evt_retainer_once")).toBe("applied");
    expect(await apply(p.provider_id!, "payment_intent.succeeded", { last4: "4242" }, "evt_retainer_once")).toBe("duplicate");
    expect(await apply(p.provider_id!, "payment_intent.succeeded", { last4: "4242" })).toBe("ignored");
    expect(await payment(p.id)).toMatchObject({ status: "succeeded", amount_cents: 500000, destination: "trust", fee_cents: 14530, fee_account: "operating" });
    expect(await request(r.id)).toMatchObject({ status: "paid", received_cents: 500000 });
    expect(await emails(r.id)).toEqual([{ kind: "retainer_receipt", status: "queued" }]);
    expect(await refusal(start(r.id, "card"))).toMatch(/can no longer be paid/);
    expect(await page(r.id)).toMatchObject({ status: "paid", left_cents: 0, payments: [{ method: "card", card_last4: "4242" }] });
  });

  it("holds what a bank transfer covers until it arrives, and settles it on the firm's clock", async () => {
    const r = await ask(dana);
    await link(dana, r.id);
    const p = await start(r.id, "bank_transfer");
    expect(p).toMatchObject({ status: "processing", settles_on: "2026-12-21" });
    expect(await refusal(start(r.id, "card"))).toMatch(/already processing/);
    expect(await refusal(record(dana, r.id, { amount_cents: 1 }))).toMatch(/no more than is left/);
    expect(await refusal(run(dana, "select public.retainer_cancel($1)", [r.id]))).toMatch(/still processing/);
    const due = () => db.asServer((q) => q.query<{ id: string }>("select id::text from public.payments_to_settle($1)", [firmId])).then((x) => x.rows.map((d) => d.id));
    expect(await due()).not.toContain(p.id);
    await setClock("2026-12-21T19:00:00Z");
    expect(await due()).toContain(p.id);
    await apply(p.provider_id!, "payment_intent.succeeded");
    await setClock("2026-12-16T19:00:00Z");
    expect(await request(r.id)).toMatchObject({ status: "paid", received_cents: 500000 });
    expect(await events(r.id)).toEqual(["asked", "payment_processing", "payment_succeeded"]);
  });

  it("a card that is declined leaves the request as it was", async () => {
    const r = await ask(dana);
    await link(dana, r.id);
    const p = await start(r.id, "card");
    await apply(p.provider_id!, "payment_intent.payment_failed", { last4: "0002", message: "Your card was declined." });
    expect(await payment(p.id)).toMatchObject({ status: "failed" });
    expect(await request(r.id)).toMatchObject({ status: "open", received_cents: 0 });
    expect(await events(r.id)).toEqual(["asked", "payment_failed"]);
  });

  it("never charges an amount that has changed: not a new payment, and not one left at the bank's step", async () => {
    const r = await ask(dana);
    await link(dana, r.id);
    const left = await start(r.id, "card");
    await apply(left.provider_id!, "payment_intent.requires_action");
    await record(dana, r.id, { amount_cents: 200000 });
    expect(await apply(left.provider_id!, "payment_intent.succeeded", { last4: "3220" })).toBe("ignored");
    expect(await request(r.id)).toMatchObject({ status: "open", received_cents: 200000 });
    expect(await refusal(start(r.id, "card", key(), 500000))).toMatch(/amount to pay changed/);
    expect((await start(r.id, "card", key(), 300000)).amount_cents).toBe(300000);
  });

  it("keys belong to one request", async () => {
    const [a, b] = [await ask(dana), await ask(dana)];
    await link(dana, a.id);
    await link(dana, b.id);
    const k = key();
    await start(a.id, "card", k);
    expect(await refusal(start(b.id, "card", k))).toMatch(/another payment/);
    expect(await refusal(record(dana, b.id, { amount_cents: 1 }, k))).toMatch(/another payment/);
  });
});

describe("canceling", () => {
  it("closes the page and ends a card left at the bank's step; what came in stays recorded", async () => {
    const r = await ask(dana, { email: true });
    await link(dana, r.id);
    await record(dana, r.id, { amount_cents: 100000 });
    const left = await start(r.id, "card");
    await run(dana, "select public.retainer_cancel($1)", [r.id]);
    await run(dana, "select public.retainer_cancel($1)", [r.id]);
    expect(await request(r.id)).toMatchObject({ status: "canceled", received_cents: 100000 });
    expect(await payment(left.id)).toMatchObject({ status: "failed" });
    expect(await page(r.id)).toEqual({ status: "canceled", firm_name: "Marrow & Lisle LLP" });
    expect((await events(r.id)).filter((t) => t === "canceled")).toHaveLength(1);
    expect(await refusal(start(r.id, "card"))).toMatch(/can no longer be paid/);
    // Its email hadn't gone, and now it doesn't.
    await db.asServer((q) => q.query("select public.email_outbox_claim(100, $1)", [firmId]));
    expect(await emails(r.id)).toEqual([{ kind: "retainer", status: "skipped" }]);
  });

  it("doesn't take back one that was paid", async () => {
    const r = await ask(dana);
    await record(dana, r.id, { amount_cents: 500000 });
    expect(await refusal(run(dana, "select public.retainer_cancel($1)", [r.id]))).toMatch(/stays paid/);
  });
});

describe("its emails", () => {
  it("are sent one at a time, to whoever it goes to now, and the timeline says how each went", async () => {
    const r = await ask(dana, { recipients: [] });
    const send = (to: object[]) => one<{ id: string }>(dana, "select public.retainer_send($1, $2::jsonb)::text as id", [r.id, JSON.stringify(to)]);
    expect(await refusal(send([]))).toMatch(/at least one person/);
    const sent = await send([MARCUS, { name: "Again", email: "MARCUS.HALE@example.com" }]);
    expect(await refusal(send([MARCUS]))).toMatch(/already on its way/);
    const claimed = await db.asServer((q) => q.query<{ id: string; to: unknown }>("select id::text, to_recipients as to from public.email_outbox_claim(100, $1)", [firmId]));
    expect(claimed.rows.find((c) => c.id === sent.id)?.to).toEqual([MARCUS]);
    await server("select public.email_outbox_finish($1, true)", [sent.id]);
    expect(await events(r.id)).toEqual(["asked", "sent"]);

    const again = await send([MARCUS]);
    for (let n = 0; n < 3; n++) {
      await pg.query("update public.email_outbox set send_after = now() where id = $1", [again.id]);
      await db.asServer((q) => q.query("select public.email_outbox_claim(100, $1)", [firmId]));
      await server("select public.email_outbox_finish($1, false, 'The mail server answered 550')", [again.id]);
    }
    expect(await events(r.id)).toEqual(["asked", "sent", "email_failed"]);
  });

  it("one whose run died three times has failed, on the request's timeline", async () => {
    const r = await ask(dana, { email: true });
    await pg.query("update public.email_outbox set status = 'sending', attempts = 3, claimed_at = now() - interval '11 minutes' where retainer_id = $1", [r.id]);
    await db.asServer((q) => q.query("select public.email_outbox_claim(1, $1)", [firmId]));
    expect(await events(r.id)).toEqual(["asked", "email_failed"]);
  });
});

describe("a payment on a request", () => {
  it("is on one thing, and in trust, whatever writes it", async () => {
    const r = await ask(dana);
    const inv = (await pg.query<{ id: string }>("select id::text from public.invoices where status = 'open' limit 1")).rows[0]!;
    const put = (invoice: string | null, retainer: string | null, destination: string) =>
      refusal(pg.query(
        `insert into public.payments (workspace_id, invoice_id, retainer_id, method, status, amount_cents, destination, received_on, idempotency_key)
         values ($1, $2, $3, 'check', 'succeeded', 100, $4::public.payment_destination, '2026-12-16', $5)`, [firmId, invoice, retainer, destination, key()]));
    expect(await put(null, r.id, "operating")).toMatch(/payments_retainer_to_trust/);
    expect(await put(inv.id, r.id, "trust")).toMatch(/payments_on_one/);
    expect(await put(null, null, "trust")).toMatch(/payments_on_one/);
  });

  it("is read by whoever sees billing on its matter, and by nobody else", async () => {
    const onLease = await ask(dana, { email: true }, lease);
    const p = await record(dana, onLease.id, { amount_cents: 100 });
    const reads = async (who: string) => [
      (await run(who, "select 1 from public.payments where id = $1", [p.id])).rows.length,
      (await run(who, "select 1 from public.email_outbox where retainer_id = $1", [onLease.id])).rows.length,
    ];
    expect(await reads(dana)).toEqual([1, 1]);
    // Sam sees billing and can't open the lease; Priya sees no billing.
    expect(await reads(sam)).toEqual([0, 0]);
    expect(await reads(priya)).toEqual([0, 0]);
  });
});

describe("whoever can only view the matter", () => {
  it("reads a request and changes nothing on it", async () => {
    // The lease is walled off: a share to view is Viv's only way in.
    const r = await ask(dana, {}, lease);
    await record(dana, r.id, { amount_cents: 100 });
    expect((await run(viv, "select 1 from public.retainer_requests where id = $1", [r.id])).rows).toEqual([]);
    await pg.query("insert into public.access_grants (workspace_id, matter_id, grantee_id, granted_by, level) values ($1, $2, $3, $4, 'viewer')", [firmId, lease, viv, dana]);
    expect((await run(viv, "select 1 from public.payments where retainer_id = $1", [r.id])).rows).toHaveLength(1);
    const tries: [string, () => Promise<unknown>][] = [
      ["asking", () => ask(viv, {}, lease)],
      ["recording a payment", () => record(viv, r.id, { amount_cents: 100 })],
      ["canceling", () => run(viv, "select public.retainer_cancel($1)", [r.id])],
      ["sending", () => run(viv, "select public.retainer_send($1, $2::jsonb)", [r.id, JSON.stringify([MARCUS])])],
      ["making its link", () => link(viv, r.id)],
    ];
    for (const [what, attempt] of tries) expect(await refusal(attempt()), what).toMatch(/^42501: You can view this matter, not change it/);
  });

  it("is refused by the guard on each table by itself", async () => {
    const r = await ask(dana, { email: true }, lease);
    await link(dana, r.id);
    const p = await start(r.id, "card");
    await apply(p.provider_id!, "payment_intent.requires_action");
    const asViv = (sql: string, params: unknown[]) =>
      refusal(pg.transaction(async (tx) => {
        // The tables' owner, so nothing but the guard refuses it, with Viv signed in.
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [viv]);
        await tx.query(sql, params);
      }));
    for (const [table, where, set] of [
      ["retainer_requests", "id = $1", "note = 'x'"],
      ["retainer_pay_links", "retainer_id = $1", "last_viewed_on = '2026-12-16'"],
      ["retainer_events", "retainer_id = $1", "details = '{\"a\": 1}'"],
      ["payments", "retainer_id = $1", "reference = 'x'"],
      ["payment_provider_events", "payment_id in (select id from public.payments where retainer_id = $1)", "payload = '{\"a\": 1}'"],
      ["email_outbox", "retainer_id = $1", "note = 'x'"],
    ] as const) {
      expect(await asViv(`update public.${table} set ${set} where ${where}`, [r.id]), table).toMatch(/^42501: You can view this matter/);
    }
  });
});
