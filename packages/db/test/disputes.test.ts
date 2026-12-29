import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * Disputes (M5, Slice 4d): a client's bank holds a payment while it decides. Won, nothing changed; lost, the payment and
 * everything it paid for is owed again. The fee is the firm's, and nobody answers twice.
 */

const { dana, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b114d";
const firmId = SEED.firmId;
const matterId = SEED.matters.contractDispute;

interface Dispute {
  id: string;
  provider: string;
  status: string;
  reason: string;
  amount: number;
  fee: number;
  account: string;
  opened: string;
  by: string;
  decides: string | null;
  closed: string | null;
  answer: string | null;
}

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
const key = () => `00000000-0000-4000-8000-${String(54000 + ++keys).padStart(12, "0")}`;

const invoice = async (id: string) =>
  (
    await pg.query<{ status: string; paid: number; credited: number; credit: number; due: number; at: string | null }>(
      `select status::text, amount_paid_cents::int as paid, credited_cents::int as credited, client_credit_cents::int as credit,
              amount_due_cents::int as due, paid_at::text as at from public.invoices where id = $1`,
      [id],
    )
  ).rows[0]!;
const payment = async (id: string) =>
  (
    await pg.query<{ refunded: number; kept: number; disputed: number }>(
      "select refunded_cents::int as refunded, kept_cents::int as kept, disputed_cents::int as disputed from public.payments where id = $1",
      [id],
    )
  ).rows[0]!;
const dispute = async (paymentId: string) =>
  (
    await pg.query<Dispute>(
      `select id::text, provider_id as provider, status, reason, amount_cents::int as amount, fee_cents::int as fee, fee_account::text as account,
              opened_on::text as opened, respond_by::text as by, decides_on::text as decides, closed_on::text as closed, answer
       from public.payment_disputes where payment_id = $1`,
      [paymentId],
    )
  ).rows[0]!;
const types = async (id: string) => (await pg.query<{ type: string }>("select type from public.invoice_events where invoice_id = $1 order by id", [id])).rows.map((r) => r.type);
const paused = async (id: string) => (await pg.query<{ it: boolean }>("select private.reminders_paused($1) as it", [id])).rows[0]!.it;

const at = (iso: string) =>
  pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [firmId, `${iso}T19:00:00Z`]);

const tokenFor = (id: string) => `tok-${id}-${"z".repeat(20)}`;
async function open(cents = 100000): Promise<string> {
  const d = await one<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [matterId]);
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
async function payByCard(id: string): Promise<{ p: string; intent: string }> {
  const [p] = await server<{ id: string; provider_id: string }>("select id::text, provider_id from public.payment_start($1, 'card', $2)", [tokenFor(id), key()]);
  await server("select public.payment_apply_event($1, 'payment_intent.succeeded', $2, $3::jsonb)", [`evt_${key()}`, p!.provider_id, JSON.stringify({ last4: "0259" })]);
  return { p: p!.id, intent: p!.provider_id };
}
const event = async (type: string, provider: string, payload: Record<string, string>, id = `evt_${key()}`) =>
  (await server<{ said: string }>("select public.dispute_apply_event($1, $2, $3, $4::jsonb) as said", [id, `charge.dispute.${type}`, provider, JSON.stringify(payload)]))[0]!.said;
/** An invoice paid by card, and disputed. */
async function disputed(cents = 100000, before?: (id: string, p: string) => Promise<unknown>) {
  const id = await open(cents);
  const { p, intent } = await payByCard(id);
  await before?.(id, p);
  await event("created", `dp_${p}`, { payment_intent: intent, reason: "fraudulent" });
  return { id, p, intent, d: await dispute(p) };
}
const respond = (d: string, answer = "Here is the invoice, and when it was opened.", files: unknown[] = [], who: string = dana) =>
  run(who, "select public.dispute_respond($1, $2, $3::jsonb)", [d, answer, JSON.stringify(files)]);
const accept = (d: string, who: string = dana) => run(who, "select public.dispute_accept($1)", [d]);
const credit = (id: string, cents: number, more: Record<string, unknown>) =>
  run(dana, "select public.credit_note_issue($1, $2, $3::jsonb)", [
    id,
    key(),
    JSON.stringify({ reason: "billing_error", lines: [{ description: "Too much", amount_cents: cents }], ...more }),
  ]);
const work = () => server<{ provider_id: string; step: string; answer: string | null }>("select * from public.disputes_to_work($1)", [firmId]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea-disputes@haldenoakes.example");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await at("2026-12-16");
}, 120_000);

describe("a dispute opening", () => {
  it("holds the payment and leaves the invoice paid", async () => {
    const { id, p, d } = await disputed();
    expect(d).toMatchObject({ status: "needs_response", reason: "fraudulent", amount: 100000, fee: 1500, account: "operating", opened: "2026-12-16", by: "2026-12-30" });
    expect(await payment(p)).toEqual({ refunded: 0, kept: 0, disputed: 100000 });
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 100000, due: 0 });
    expect((await types(id)).at(-1)).toBe("dispute_opened");
    expect(await paused(id)).toBe(true);
  });

  it("is applied once, and one payment has one dispute", async () => {
    const id = await open();
    const { p, intent } = await payByCard(id);
    const evt = `evt_${key()}`;
    expect(await event("created", "dp_once", { payment_intent: intent, reason: "duplicate" }, evt)).toBe("applied");
    expect(await event("created", "dp_once", { payment_intent: intent, reason: "duplicate" }, evt)).toBe("duplicate");
    expect(await event("created", "dp_again", { payment_intent: intent, reason: "fraudulent" })).toBe("ignored");
    expect((await dispute(p)).reason).toBe("duplicate");
  });

  it("waits for its payment, and takes a reason it doesn't know as none", async () => {
    const id = await open();
    const [p] = await server<{ id: string; provider_id: string }>("select id::text, provider_id from public.payment_start($1, 'card', $2)", [tokenFor(id), key()]);
    expect(await said(event("created", "dp_early", { payment_intent: p!.provider_id, reason: "fraudulent" }))).toMatch(/^23503/);
    expect(await said(event("closed", "dp_nobody", { status: "lost" }))).toMatch(/^23503/);
    await server("select public.payment_apply_event($1, 'payment_intent.succeeded', $2, '{}'::jsonb)", [`evt_${key()}`, p!.provider_id]);
    expect(await event("created", "dp_early", { payment_intent: p!.provider_id, reason: "something_new" })).toBe("applied");
    expect((await dispute(p!.id)).reason).toBe("general");
  });

  it("comes only from the server", async () => {
    expect(await said(run(dana, "select public.dispute_apply_event('evt_x', 'charge.dispute.closed', 'dp_x', '{}'::jsonb)"))).toMatch(/^42501/);
    expect(await said(run(dana, "select * from public.disputes_to_work(null)"))).toMatch(/^42501/);
    const { d } = await disputed();
    expect(await said(run(dana, "select private.dispute_take_back(d) from public.payment_disputes d where d.id = $1", [d.id]))).toMatch(/^42501/);
  });

  it("covers what hasn't been refunded, and nothing more goes back meanwhile", async () => {
    const { id, p, d } = await disputed(100000, (id, p) => credit(id, 20000, { refunds: [{ payment_id: p, amount_cents: 20000 }] }));
    expect(d.amount).toBe(80000);
    expect(await payment(p)).toEqual({ refunded: 20000, kept: 0, disputed: 80000 });
    expect(await said(credit(id, 1000, { refunds: [{ payment_id: p, amount_cents: 1000 }] }))).toMatch(/^23514 a refund is no more/);
    expect(await said(credit(id, 1000, { keeps: [{ payment_id: p, amount_cents: 1000 }] }))).toMatch(/^23514 no more is kept/);
  });
});

describe("answering", () => {
  it("is done once, by whoever may credit the invoice, and the bank then decides", async () => {
    const { id, p, d } = await disputed();
    expect(await said(respond(d.id, "Hello", [], bea))).toMatch(/^SP403/);
    expect(await said(respond(d.id, "Hello", [], priya))).toMatch(/^23503|^SP403/);
    expect(await said(respond(d.id, "  "))).toMatch(/^23514/);
    expect(await said(respond(d.id, "x".repeat(5001)))).toMatch(/^23514/);
    await respond(d.id, "The client opened it on Dec 5.", [
      { path: `${firmId}/${d.id}/1.pdf`, name: "Invoice.pdf", content_type: "application/pdf", size_bytes: 1200 },
      { path: `${firmId}/${d.id}/2.png`, name: "Message.png", content_type: "image/png", size_bytes: 900 },
    ]);
    expect(await said(respond(d.id))).toMatch(/^SP409/);
    expect(await said(accept(d.id))).toMatch(/^SP409/);
    expect((await run<{ name: string }>(dana, "select name from public.payment_dispute_files where dispute_id = $1 order by position", [d.id])).rows.map((f) => f.name)).toEqual(["Invoice.pdf", "Message.png"]);
    expect((await work()).filter((w) => w.provider_id === d.provider)).toEqual([{ provider_id: d.provider, step: "submit", answer: "The client opened it on Dec 5." }]);
    expect(await event("updated", d.provider, { status: "under_review" })).toBe("applied");
    expect(await dispute(p)).toMatchObject({ status: "under_review", decides: "2026-12-23" });
    expect((await work()).some((w) => w.provider_id === d.provider)).toBe(false);
    expect((await types(id)).slice(-2)).toEqual(["dispute_opened", "dispute_responded"]);
  });

  it("takes the bank's files only", async () => {
    const { d } = await disputed();
    const file = (n: number, more: Record<string, unknown> = {}) => ({ path: `${firmId}/${d.id}/${n}.pdf`, name: `${n}.pdf`, content_type: "application/pdf", size_bytes: 1000, ...more });
    expect(await said(respond(d.id, "Hello", [file(1, { path: `${firmId}/${matterId}/1.pdf` })]))).toMatch(/^23514 a file sent/);
    expect(await said(respond(d.id, "Hello", [file(1, { content_type: "text/html" })]))).toMatch(/^23514/);
    expect(await said(respond(d.id, "Hello", [file(1, { size_bytes: "lots" })]))).toMatch(/^23514/);
    expect(await said(respond(d.id, "Hello", [file(1, { name: undefined })]))).toMatch(/^23514/);
    expect(await said(respond(d.id, "Hello", [file(1, { size_bytes: 3_000_000 }), file(2, { size_bytes: 3_000_000 })]))).toMatch(/^23514 the bank takes up to 4 MB/);
    expect(await said(respond(d.id, "Hello", [1, 2, 3, 4, 5, 6].map((n) => file(n))))).toMatch(/^23514 the bank takes up to 5/);
    expect((await dispute(d.provider.slice(3))).answer).toBeNull();
  });

  it("runs out of time", async () => {
    const { p, d } = await disputed();
    try {
      await at("2026-12-30");
      expect((await work()).some((w) => w.provider_id === d.provider)).toBe(false);
      await at("2026-12-31");
      expect(await said(respond(d.id))).toMatch(/^23514 the time to answer/);
      expect((await work()).find((w) => w.provider_id === d.provider)).toMatchObject({ step: "lose" });
      expect(await event("closed", d.provider, { status: "lost" })).toBe("applied");
      expect(await dispute(p)).toMatchObject({ status: "lost", closed: "2026-12-31" });
    } finally {
      await at("2026-12-16");
    }
  });
});

describe("the bank deciding", () => {
  it("won: the payment is the firm's again", async () => {
    const { id, p, d } = await disputed();
    await respond(d.id);
    await event("updated", d.provider, { status: "under_review" });
    await at("2026-12-23");
    expect((await work()).find((w) => w.provider_id === d.provider)).toMatchObject({ step: "decide" });
    expect(await event("closed", d.provider, { status: "won" })).toBe("applied");
    await at("2026-12-16");
    expect(await payment(p)).toEqual({ refunded: 0, kept: 0, disputed: 0 });
    expect(await invoice(id)).toMatchObject({ status: "paid", due: 0 });
    expect(await paused(id)).toBe(false);
    expect((await types(id)).at(-1)).toBe("dispute_won");
    expect(await event("closed", d.provider, { status: "lost" })).toBe("ignored");
    await credit(id, 5000, { refunds: [{ payment_id: p, amount_cents: 5000 }] });
    expect((await payment(p)).refunded).toBe(5000);
  });

  it("lost: the invoice is owed again, can be paid again, and isn't chased until someone says so", async () => {
    const { id, p, d } = await disputed();
    await accept(d.id);
    expect((await work()).find((w) => w.provider_id === d.provider)).toMatchObject({ step: "lose" });
    await event("closed", d.provider, { status: "lost" });
    expect(await payment(p)).toEqual({ refunded: 0, kept: 0, disputed: 100000 });
    expect(await invoice(id)).toEqual({ status: "open", paid: 0, credited: 0, credit: 0, due: 100000, at: null });
    expect((await types(id)).slice(-2)).toEqual(["dispute_accepted", "dispute_lost"]);
    expect(await paused(id)).toBe(true);
    await run(dana, "select public.invoice_pause_reminders($1, false)", [id]);
    expect(await paused(id)).toBe(false);
    const [page] = await server<{ p: { amount_due_cents: number; payments: { taken_back_cents: number | null }[] } }>("select public.pay_page($1) as p", [tokenFor(id)]);
    expect(page!.p).toMatchObject({ amount_due_cents: 100000, payments: [{ taken_back_cents: 100000 }] });
    await payByCard(id);
    expect(await invoice(id)).toMatchObject({ status: "paid", paid: 100000, due: 0 });
  });

  it("lost after a refund: only the rest is owed again", async () => {
    const { id, p, d } = await disputed(100000, (id, p) => credit(id, 30000, { refunds: [{ payment_id: p, amount_cents: 30000 }] }));
    await event("closed", d.provider, { status: "lost" });
    expect(await payment(p)).toEqual({ refunded: 30000, kept: 0, disputed: 70000 });
    expect(await invoice(id)).toMatchObject({ status: "open", paid: 0, credited: 30000, due: 70000 });
  });
});

describe("credit kept from a disputed payment", () => {
  const lot = async (p: string) =>
    (await pg.query<{ id: string; left: number; held: boolean }>("select id::text, left_cents::int as left, held from public.client_credits where payment_id = $1", [p])).rows[0]!;
  const available = async (id: string) => (await one<{ c: number }>(dana, "select public.client_credit_available($1)::int as c", [id])).c;

  it("waits for the bank, and is the client's again when the firm wins", async () => {
    const { p, d } = await disputed(100000, (id, p) => credit(id, 30000, { keeps: [{ payment_id: p, amount_cents: 30000 }] }));
    expect((await pg.query<{ kept: number }>("select credit_cents::int as kept from public.payment_disputes where id = $1", [d.id])).rows).toEqual([{ kept: 30000 }]);
    expect(d.amount).toBe(100000);
    expect(await payment(p)).toEqual({ refunded: 0, kept: 30000, disputed: 70000 });
    const held = await lot(p);
    expect(held).toMatchObject({ left: 30000, held: true });
    const other = await open(10000);
    expect(await invoice(other)).toMatchObject({ credit: 0, due: 10000 });
    expect(await available(other)).toBe(0);
    expect(await said(run(dana, "select public.client_credit_refund($1, $2, $3::jsonb)", [held.id, key(), JSON.stringify({ amount_cents: 100, reason: "Asked" })]))).toMatch(/^23514 the client's bank/);
    await event("closed", d.provider, { status: "won" });
    expect(await lot(p)).toMatchObject({ left: 30000, held: false });
    expect(await available(other)).toBe(30000);
    await pg.exec("update public.client_credits set left_cents = 0");
  });

  it("is gone when the firm loses, and an invoice that used it owes that much again", async () => {
    let used = "";
    const { id, p, d } = await disputed(100000, async (id, p) => {
      await credit(id, 30000, { keeps: [{ payment_id: p, amount_cents: 30000 }] });
      used = await open(20000);
      expect(await invoice(used)).toMatchObject({ status: "paid", credit: 20000, due: 0 });
    });
    await event("closed", d.provider, { status: "lost" });
    expect(await payment(p)).toEqual({ refunded: 0, kept: 0, disputed: 100000 });
    expect(await invoice(id)).toMatchObject({ status: "open", paid: 0, credited: 30000, due: 70000 });
    expect(await invoice(used)).toEqual({ status: "open", paid: 0, credited: 0, credit: 0, due: 20000, at: null });
    expect(await lot(p)).toMatchObject({ left: 0, held: false });
    expect((await types(used)).at(-1)).toBe("client_credit_taken_back");
    expect(await paused(used)).toBe(true);
    const uses = await pg.query<{ kind: string; cents: number }>(
      "select u.kind, u.amount_cents::int as cents from public.client_credit_uses u join public.client_credits c on c.id = u.credit_id where c.payment_id = $1 order by u.created_at, u.kind",
      [p],
    );
    expect(uses.rows).toEqual(expect.arrayContaining([{ kind: "applied", cents: 20000 }, { kind: "returned", cents: 20000 }, { kind: "disputed", cents: 30000 }]));
  });

  it("a voided invoice that had used it isn't owed again", async () => {
    let used = "";
    const { d } = await disputed(100000, async (id, p) => {
      await credit(id, 30000, { keeps: [{ payment_id: p, amount_cents: 30000 }] });
      used = await open(50000);
    });
    await run(dana, "select public.invoice_void($1, 'Raised twice')", [used]);
    await event("closed", d.provider, { status: "lost" });
    expect(await invoice(used)).toMatchObject({ status: "void", credit: 0, due: 50000 });
    expect((await types(used)).at(-1)).toBe("voided");
  });
});

describe("who sees it", () => {
  it("whoever sees the invoice, and closing the matter counts it while it is open", async () => {
    const { p, d } = await disputed();
    const seen = async (who: string) => (await run(who, "select 1 from public.payment_disputes where id = $1", [d.id])).rows.length;
    expect(await seen(dana)).toBe(1);
    const items = async () =>
      (await run<{ label: string; day: string; cents: number }>(dana, "select label, day::text, cents::int as cents from private.closing_items($1) where state = 'dispute' and id = $2", [matterId, d.id])).rows;
    expect(await items()).toEqual([{ label: expect.stringMatching(/^Payment on /), day: "2026-12-30", cents: 100000 }]);
    await event("closed", d.provider, { status: "won" });
    expect(await items()).toEqual([]);
    expect(await said(run(dana, "update public.payment_disputes set fee_cents = 0 where payment_id = $1", [p]))).toMatch(/^42501/);
  });
});

describe("telling the firm of a dispute", () => {
  const told = async (d: string) =>
    (
      await pg.query<{ who: string; detail: string; unread: boolean }>(
        `select split_part(u.email, '@', 1) as who, n.detail, n.read_at is null as unread
         from public.notifications n join auth.users u on u.id = n.user_id
         where n.dispute_id = $1 and n.kind = 'dispute' and n.object = 'matter' and n.record_id = $2 and n.actor_id is null
         order by n.created_at, who`,
        [d, matterId],
      )
    ).rows;
  const of = (rows: Awaited<ReturnType<typeof told>>, detail: string) => rows.filter((r) => r.detail === detail);
  // Its attorney, and whoever leads its team.
  let leads: string[] = [];
  beforeAll(async () => {
    leads = (
      await pg.query<{ who: string }>(
        `select split_part(u.email, '@', 1) as who from auth.users u where u.id in (
           select lead_id from public.matters where id = $1 union select user_id from public.matter_team where matter_id = $1 and role = 'lead') order by 1`,
        [matterId],
      )
    ).rows.map((r) => r.who);
    expect(leads.length).toBeGreaterThan(0);
  });
  const hearing = () => ["bea-disputes", ...leads].sort();

  it("reaches the matter's lead and the firm's billing people, and is read once somebody answers", async () => {
    const { d } = await disputed();
    expect(await told(d.id)).toEqual(hearing().map((who) => ({ who, detail: "opened", unread: true })));
    await respond(d.id);
    expect((await told(d.id)).filter((r) => r.unread)).toEqual([]);
  });

  it("says what the bank decided, to the same people", async () => {
    const { d } = await disputed();
    await event("closed", d.provider, { status: "lost" });
    const all = await told(d.id);
    expect(of(all, "opened").every((r) => !r.unread)).toBe(true);
    expect(of(all, "lost")).toEqual(hearing().map((who) => ({ who, detail: "lost", unread: true })));
  });

  it("says nothing more of one the firm accepted", async () => {
    const { d } = await disputed();
    await accept(d.id);
    await event("closed", d.provider, { status: "lost" });
    expect(await told(d.id)).toEqual(hearing().map((who) => ({ who, detail: "opened", unread: false })));
  });

  it("reaches nobody who can't open the matter, and nobody who turned assignments off", async () => {
    await pg.query("update public.matters set access = 'team' where id = $1", [matterId]);
    const { d } = await disputed();
    expect((await told(d.id)).map((r) => r.who)).toEqual(leads);
    await pg.query("update public.matters set access = 'open' where id = $1", [matterId]);
    await pg.query("insert into public.notification_preferences (workspace_id, user_id, assignments) values ($1, $2, false)", [firmId, bea]);
    const { d: next } = await disputed();
    expect((await told(next.id)).map((r) => r.who)).toEqual(leads);
    await pg.query("delete from public.notification_preferences where user_id = $1", [bea]);
  });

  it("isn't for a signed-in person to ask", async () => {
    expect(await said(run(dana, "select private.dispute_hearers($1)", [matterId]))).toMatch(/^42501/);
  });
});
