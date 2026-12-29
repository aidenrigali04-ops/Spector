import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * Corrections (M5, Slice 4a): credit notes against what is still owed, and revising a sent invoice. Every cent of a
 * finalized invoice is paid, credited or due; its lines never change; and only those who may approve it give money up.
 */

const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b112c";
const outsider = "5eed0000-0000-4000-8000-0000000007c0";
const otherFirm = "5eed0000-0000-4000-8000-0000000f12c0";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;

interface Inv {
  id: string;
  number: string;
  status: string;
  total: number;
  paid: number;
  credited: number;
  due: number;
}
interface Note {
  id: string;
  number: string;
  status: string;
  reason: string;
  note: string | null;
  total: number;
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
const key = () => `00000000-0000-4000-8000-${String(41000 + ++keys).padStart(12, "0")}`;
const invoice = async (id: string) =>
  (
    await pg.query<Inv>(
      `select id::text, number, status::text, total_cents::int as total, amount_paid_cents::int as paid, credited_cents::int as credited,
              amount_due_cents::int as due from public.invoices where id = $1`,
      [id],
    )
  ).rows[0]!;
const lineIds = async (id: string) =>
  (await pg.query<{ id: string }>("select id::text from public.invoice_lines where invoice_id = $1 order by position", [id])).rows.map((r) => r.id);
const events = async (id: string) => (await pg.query<{ type: string }>("select type from public.invoice_events where invoice_id = $1 order by id", [id])).rows.map((r) => r.type);

const RECIPIENTS = [{ kind: "to", name: "Pat Client", email: "pat@client.example" }];
type Line = Record<string, unknown>;
const fee = (cents: number, description = "Agreed fee"): Line => ({ kind: "flat_fee", quantity: 1, rate_cents: cents, description });

/** An open invoice on the dispute with these lines, finalized by Dana. */
async function open(lines: Line[] = [fee(60000), fee(40000, "Second fee")], fields: object = {}): Promise<Inv> {
  const d = await one<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [dispute]);
  const saved = await one<{ version: number }>(dana, "select version from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
    d.id,
    d.version,
    JSON.stringify({ terms: "net_30", memo: "Thank you.", footer: "", discount: null, recipients: RECIPIENTS, ...fields }),
    JSON.stringify(lines),
  ]);
  await run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(), saved.version]);
  return invoice(d.id);
}
const issue = (who: string, id: string, lines: Line[], more: object = {}, k = key()) =>
  one<Note>(who, `select id::text, number, status, reason, note, total_cents::int as total from public.credit_note_issue($1, $2, $3::jsonb)`, [
    id,
    k,
    JSON.stringify({ reason: "courtesy", lines, ...more }),
  ]);
const other = (cents: number, description = "Goodwill credit"): Line => ({ description, amount_cents: cents });
const voidNote = (who: string, id: string, reason = "Issued by mistake") => run(who, "select public.credit_note_void($1, $2)", [id, reason]);
const record = (id: string, cents: number, method = "check") =>
  run(dana, "select public.payment_record($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ method, amount_cents: cents })]);
const revise = (who: string, id: string, reason = "Wrong rate on two lines") =>
  one<{ id: string; status: string; revision_of: string }>(who, "select id::text, status::text, revision_of::text from public.invoice_revise($1, $2)", [id, reason]);

const tokenFor = (id: string) => `tok-${id}-${"y".repeat(20)}`;
const link = (id: string) => run(dana, "select public.invoice_pay_link_register($1, $2)", [id, createHash("sha256").update(tokenFor(id)).digest()]);
const page = async (id: string) => (await server<{ p: Record<string, unknown> }>("select public.pay_page($1) as p", [tokenFor(id)]))[0]!.p;
const start = async (id: string, method: string) =>
  (await server<{ id: string; status: string; provider_id: string }>("select id::text, status::text, provider_id from public.payment_start($1, $2::public.payment_method, $3)", [tokenFor(id), method, key()]))[0]!;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea.credits@example.com");
  await createUser(pg, outsider, "outsider.credits@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  await pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ('2026-12-16T19:00:00Z'::timestamptz - now()))::bigint where workspace_id = $1", [firmId]);
});

describe("a credit note", () => {
  it("takes its amount off what is owed, numbered from its invoice, and the invoice's total and lines stay", async () => {
    const inv = await open();
    const [first] = await lineIds(inv.id);
    const cn = await issue(dana, inv.id, [{ invoice_line_id: first, amount_cents: 15000 }], { reason: "billing_error", note: "One hour was entered twice." });
    expect(cn).toMatchObject({ number: `${inv.number}-CN-01`, status: "issued", reason: "billing_error", note: "One hour was entered twice.", total: 15000 });
    expect(await invoice(inv.id)).toMatchObject({ status: "open", total: 100000, credited: 15000, paid: 0, due: 85000 });
    const second = await issue(dana, inv.id, [other(5000)]);
    expect(second.number).toBe(`${inv.number}-CN-02`);
    expect(await invoice(inv.id)).toMatchObject({ credited: 20000, due: 80000 });
    expect((await events(inv.id)).filter((t) => t === "credit_note_issued")).toHaveLength(2);
    const lines = await run<{ description: string; amount: number; of: string | null }>(
      dana,
      "select description, amount_cents::int as amount, invoice_line_id::text as of from public.credit_note_lines where credit_note_id = $1",
      [cn.id],
    );
    expect(lines.rows).toEqual([{ description: "Agreed fee", amount: 15000, of: first }]);
  });

  it("with the same key is the same credit note, once", async () => {
    const inv = await open();
    const k = key();
    const a = await issue(dana, inv.id, [other(10000)], {}, k);
    const b = await issue(dana, inv.id, [other(10000)], {}, k);
    expect(b.id).toBe(a.id);
    expect(await invoice(inv.id)).toMatchObject({ credited: 10000, due: 90000 });
    const elsewhere = await open();
    expect(await said(issue(dana, elsewhere.id, [other(100)], {}, k))).toMatch(/^23514 that key was used/);
  });

  it("closes the invoice when nothing is left: credited if nothing was paid, paid if something was", async () => {
    const whole = await open();
    const ids = await lineIds(whole.id);
    await issue(dana, whole.id, [
      { invoice_line_id: ids[0], amount_cents: 60000 },
      { invoice_line_id: ids[1], amount_cents: 40000 },
    ]);
    expect(await invoice(whole.id)).toMatchObject({ status: "paid", credited: 100000, due: 0 });
    const shown = async (id: string) => (await one<{ s: string }>(dana, "select display_status as s from public.invoice_index where id = $1", [id])).s;
    expect(await shown(whole.id)).toBe("credited");

    const part = await open();
    await record(part.id, 70000);
    await issue(dana, part.id, [other(30000)]);
    expect(await invoice(part.id)).toMatchObject({ status: "paid", paid: 70000, credited: 30000, due: 0 });
    expect(await shown(part.id)).toBe("paid");
  });

  it("is refused for more than is owed, for nothing, for more than a line charged, and off anything but an open or uncollectible invoice", async () => {
    const inv = await open();
    const [first] = await lineIds(inv.id);
    expect(await said(issue(dana, inv.id, [other(100001)]))).toMatch(/^23514 .*no more than is owed/);
    expect(await said(issue(dana, inv.id, [other(0)]))).toMatch(/^23514/);
    expect(await said(issue(dana, inv.id, [other(-500)]))).toMatch(/^23514/);
    expect(await said(issue(dana, inv.id, []))).toMatch(/^23514/);
    expect(await said(issue(dana, inv.id, [other(100, "  ")]))).toMatch(/^23514 .*says what it is for/);
    expect(await said(issue(dana, inv.id, [other(100)], { reason: "because" }))).toMatch(/^23514/);
    expect(await said(issue(dana, inv.id, [{ invoice_line_id: first, amount_cents: "lots" }]))).toMatch(/^23514/);
    await issue(dana, inv.id, [{ invoice_line_id: first, amount_cents: 50000 }]);
    expect(await said(issue(dana, inv.id, [{ invoice_line_id: first, amount_cents: 10001 }]))).toMatch(/^23514 .*more than the line/);
    // Split over two entries of one credit note, a line still can't give back more than it charged.
    expect(
      await said(
        issue(dana, inv.id, [
          { invoice_line_id: first, amount_cents: 6000 },
          { invoice_line_id: first, amount_cents: 6000 },
        ]),
      ),
    ).toMatch(/^23514 .*more than the line/);
    const [strange] = await lineIds((await open()).id);
    expect(await said(issue(dana, inv.id, [{ invoice_line_id: strange, amount_cents: 100 }]))).toMatch(/^23514 .*this invoice's lines/);

    const draft = await one<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [dispute]);
    expect(await said(issue(dana, draft.id, [other(100)]))).toMatch(/^23514/);
    const gone = await open();
    await run(dana, "select public.invoice_void($1, 'Sent twice')", [gone.id]);
    expect(await said(issue(dana, gone.id, [other(100)]))).toMatch(/^23514/);
    const bad = await open();
    await run(dana, "select public.invoice_mark_uncollectible($1)", [bad.id]);
    await issue(dana, bad.id, [other(100)]);
    expect(await invoice(bad.id)).toMatchObject({ status: "uncollectible", credited: 100, due: 99900 });
  });

  it("leaves a bank transfer on its way whole, and ends a card payment left unfinished for the old amount", async () => {
    const inv = await open();
    await link(inv.id);
    await record(inv.id, 30000);
    const card = await start(inv.id, "card");
    await issue(dana, inv.id, [other(10000)]);
    const after = (await pg.query<{ status: string; why: string }>("select status::text, failure_message as why from public.payments where id = $1", [card.id])).rows[0]!;
    expect(after).toMatchObject({ status: "failed", why: expect.stringContaining("amount due changed") });
    const late = await server<{ r: string }>("select public.payment_apply_event('evt_late_card', 'payment_intent.succeeded', $1, '{}'::jsonb) as r", [card.provider_id]);
    expect(late[0]!.r).toBe("ignored");
    expect(await invoice(inv.id)).toMatchObject({ paid: 30000, credited: 10000, due: 60000 });

    await start(inv.id, "bank_transfer");
    expect(await said(issue(dana, inv.id, [other(1)]))).toMatch(/^23514 .*no more than is owed/);
  });

  it("is issued by whoever approves the invoice; with approval off, by anyone who sees it; never by others", async () => {
    const inv = await open();
    expect(await said(issue(bea, inv.id, [other(100)]))).toMatch(/^SP403/);
    expect(await said(issue(priya, inv.id, [other(100)]))).toMatch(/^23503/);
    expect(await said(issue(outsider, inv.id, [other(100)]))).toMatch(/^23503/);
    expect((await run(priya, "select 1 from public.credit_notes")).rows).toHaveLength(0);
    const cn = await issue(dana, inv.id, [other(100)]);
    expect((await run(bea, "select 1 from public.credit_notes where id = $1", [cn.id])).rows).toHaveLength(1);
    for (const who of [priya, outsider]) {
      expect((await run(who, "select 1 from public.credit_notes where id = $1", [cn.id])).rows).toHaveLength(0);
      expect((await run(who, "select 1 from public.credit_note_lines where credit_note_id = $1", [cn.id])).rows).toHaveLength(0);
      expect(await said(voidNote(who, cn.id))).toMatch(/^23503/);
    }
    expect(await said(voidNote(bea, cn.id))).toMatch(/^SP403/);
    await pg.query("update public.billing_settings set approval_required = false where workspace_id = $1", [firmId]);
    try {
      expect((await issue(bea, inv.id, [other(100)])).status).toBe("issued");
    } finally {
      await pg.query("update public.billing_settings set approval_required = true where workspace_id = $1", [firmId]);
    }
  });

  it("can be voided with a reason, which puts the amount back and reopens an invoice it had closed", async () => {
    const inv = await open();
    const cn = await issue(dana, inv.id, [other(100000)]);
    expect((await invoice(inv.id)).status).toBe("paid");
    expect(await said(voidNote(dana, cn.id, " "))).toMatch(/^23514/);
    await voidNote(dana, cn.id);
    expect(await invoice(inv.id)).toMatchObject({ status: "open", credited: 0, due: 100000 });
    expect(await said(voidNote(dana, cn.id))).toMatch(/^23514/);
    expect((await events(inv.id)).at(-1)).toBe("credit_note_voided");
    // The number is not used again.
    expect((await issue(dana, inv.id, [other(1)])).number).toBe(`${inv.number}-CN-02`);
  });

  it("puts an uncollectible invoice it had closed back to uncollectible", async () => {
    const inv = await open();
    await run(dana, "select public.invoice_mark_uncollectible($1)", [inv.id]);
    const cn = await issue(dana, inv.id, [other(100000)]);
    await voidNote(dana, cn.id);
    expect(await invoice(inv.id)).toMatchObject({ status: "uncollectible", due: 100000 });
  });

  it("puts it back to uncollectible though the voided one was issued before the invoice was written off", async () => {
    const inv = await open();
    const first = await issue(dana, inv.id, [other(10000)]);
    await run(dana, "select public.invoice_mark_uncollectible($1)", [inv.id]);
    await issue(dana, inv.id, [other(90000)]);
    expect(await invoice(inv.id)).toMatchObject({ status: "paid", due: 0 });
    await voidNote(dana, first.id);
    expect(await invoice(inv.id)).toMatchObject({ status: "uncollectible", due: 10000 });
  });

  it("a card payment waiting at the bank's step outlives a transfer arriving, since what is left to pay is the same", async () => {
    const inv = await open();
    await link(inv.id);
    const note = await issue(dana, inv.id, [other(20000)]);
    const transfer = await start(inv.id, "bank_transfer");
    await voidNote(dana, note.id);
    const card = await start(inv.id, "card");
    const event = (id: string, type: string) => server("select public.payment_apply_event($1, $2, $3, '{}'::jsonb)", [`evt_${key()}`, type, id]);
    await event(card.provider_id, "payment_intent.requires_action");
    await event(transfer.provider_id, "payment_intent.succeeded");
    expect(await invoice(inv.id)).toMatchObject({ status: "open", paid: 80000, due: 20000 });
    await event(card.provider_id, "payment_intent.succeeded");
    expect(await invoice(inv.id)).toMatchObject({ status: "paid", paid: 100000, due: 0 });
  });

  it("a payment for an amount other than the one shown is refused, and the same key still answers with its payment", async () => {
    const inv = await open();
    await link(inv.id);
    const note = await issue(dana, inv.id, [other(20000)]);
    await voidNote(dana, note.id);
    const pay = (cents: number, k = key()) =>
      server<{ id: string; cents: number }>("select id::text, amount_cents::int as cents from public.payment_start($1, 'card', $2, $3)", [tokenFor(inv.id), k, cents]);
    await expect(pay(80000)).rejects.toThrow(/the amount to pay changed/);
    const k = key();
    const [first] = await pay(100000, k);
    expect(first!.cents).toBe(100000);
    expect((await pay(100000, k))[0]!.id).toBe(first!.id);
  });

  it("doesn't change once issued, for any role, and no member writes one directly", async () => {
    const inv = await open();
    const cn = await issue(dana, inv.id, [other(100)]);
    expect(await said(pg.query("update public.credit_notes set total_cents = 1 where id = $1", [cn.id]))).toMatch(/^23514/);
    expect(await said(pg.query("update public.credit_notes set status = 'void' where id = $1", [cn.id]))).toMatch(/^23514/);
    expect(await said(pg.query("delete from public.credit_notes where id = $1", [cn.id]))).toMatch(/^23514/);
    expect(await said(pg.query("update public.credit_note_lines set amount_cents = 1 where credit_note_id = $1", [cn.id]))).toMatch(/^23514/);
    expect(await said(pg.query("delete from public.credit_note_lines where credit_note_id = $1", [cn.id]))).toMatch(/^23514/);
    expect(await said(pg.query("update public.invoices set credited_cents = 5 where id = $1", [inv.id]))).toMatch(/^23514/);
    expect(await said(run(dana, "insert into public.credit_notes (workspace_id) values ($1)", [firmId]))).toMatch(/^42501/);
    expect(await said(run(dana, "update public.credit_notes set note = 'x'"))).toMatch(/^42501/);
  });

  it("stores its PDF once, at its own path", async () => {
    const inv = await open();
    const cn = await issue(dana, inv.id, [other(100)]);
    const path = `${firmId}/${cn.id}.pdf`;
    expect(await said(run(dana, "select public.credit_note_set_pdf($1, $2)", [cn.id, `${firmId}/${inv.id}.pdf`]))).toMatch(/^23514/);
    expect(await said(run(outsider, "select public.credit_note_set_pdf($1, $2)", [cn.id, path]))).toMatch(/^23503/);
    await run(dana, "select public.credit_note_set_pdf($1, $2)", [cn.id, path]);
    await run(dana, "select public.credit_note_set_pdf($1, $2)", [cn.id, path]);
    expect((await one<{ p: string }>(dana, "select pdf_path as p from public.credit_notes where id = $1", [cn.id])).p).toBe(path);
  });

  it("shows on the pay page as what was taken off, with no reason", async () => {
    const inv = await open();
    await link(inv.id);
    const cn = await issue(dana, inv.id, [other(2500)], { reason: "billing_error", note: "Sorry about that." });
    const gone = await issue(dana, inv.id, [other(100)]);
    await voidNote(dana, gone.id);
    const p = await page(inv.id);
    expect(p).toMatchObject({ credited_cents: 2500, amount_due_cents: 97500, credit_notes: [{ number: cn.number, total_cents: 2500, issued_on: "2026-12-16" }] });
    expect(JSON.stringify(p)).not.toContain("billing_error");
  });
});

describe("emailing a credit note", () => {
  const send = (who: string, id: string, note: string | null = null) => run(who, "select public.credit_note_send($1, $2)", [id, note]);
  const queued = (id: string) => pg.query<{ kind: string; status: string; to: { email: string }[] }>("select kind, status, to_recipients as to from public.email_outbox where credit_note_id = $1", [id]);
  const claim = () => server<{ id: string; kind: string; note_id: string }>("select id::text, kind, credit_note_id::text as note_id from public.email_outbox_claim(50, $1)", [firmId]);

  it("queues one to the invoice's recipients, and the timeline names the credit note once it goes", async () => {
    await pg.exec("delete from public.email_outbox");
    const inv = await open();
    const cn = await issue(dana, inv.id, [other(100000)]);
    await send(bea, cn.id, "With our apologies.");
    expect((await queued(cn.id)).rows).toEqual([{ kind: "credit_note", status: "queued", to: [{ name: "Pat Client", email: "pat@client.example" }] }]);
    expect(await said(send(dana, cn.id))).toMatch(/^23514 .*already on its way/);
    const [mail] = await claim();
    expect(mail).toMatchObject({ kind: "credit_note", note_id: cn.id });
    await server("select public.email_outbox_finish($1, true)", [mail!.id]);
    const last = (await pg.query<{ type: string; details: { number: string } }>("select type, details from public.invoice_events where invoice_id = $1 order by id desc limit 1", [inv.id])).rows[0]!;
    expect(last).toMatchObject({ type: "credit_note_sent", details: { number: cn.number } });
  });

  it("sends none for a voided one, and none to anyone who can't see it", async () => {
    await pg.exec("delete from public.email_outbox");
    const inv = await open();
    const cn = await issue(dana, inv.id, [other(100)]);
    expect(await said(send(priya, cn.id))).toMatch(/^23503/);
    expect(await said(send(outsider, cn.id))).toMatch(/^23503/);
    await send(dana, cn.id);
    await voidNote(dana, cn.id);
    expect(await claim()).toEqual([]);
    expect((await queued(cn.id)).rows[0]!.status).toBe("skipped");
    expect(await said(send(dana, cn.id))).toMatch(/^23514/);
  });
});

describe("revising a sent invoice", () => {
  it("voids it and opens a linked draft with the same lines, terms and recipients, and the recorded work moves with it", async () => {
    const entry = await one<{ id: string }>(dana, "select id::text from public.time_entry_save(null, null, $1::jsonb)", [
      JSON.stringify({ matter_id: dispute, minutes: 60, narrative: "Draft reply brief" }),
    ]);
    const inv = await open([{ kind: "time", minutes: 60, rate_cents: 50000, description: "Draft reply brief", time_entry_id: entry.id }, fee(40000)], {
      discount: { kind: "percent", value: 1000 },
    });
    const next = await revise(sam, inv.id);
    expect(next).toMatchObject({ status: "draft", revision_of: inv.id });
    expect(await invoice(inv.id)).toMatchObject({ status: "void", number: inv.number });
    expect((await events(inv.id)).slice(-2)).toEqual(["voided", "revised"]);
    const copied = await invoice(next.id);
    expect(copied).toMatchObject({ total: 81000, credited: 0, due: 81000 });
    const lines = (await pg.query<{ e: string | null }>("select time_entry_id::text as e from public.invoice_lines where invoice_id = $1 order by position", [next.id])).rows;
    expect(lines.map((l) => l.e)).toEqual([entry.id, null]);
    expect((await pg.query("select 1 from public.invoice_recipients where invoice_id = $1", [next.id])).rows).toHaveLength(1);
    const made = (await pg.query<{ details: object }>("select details from public.invoice_events where invoice_id = $1 and type = 'created'", [next.id])).rows[0]!;
    expect(made.details).toMatchObject({ revision_of_number: inv.number });
  });

  it("asked twice returns the one draft", async () => {
    const inv = await open();
    const a = await revise(dana, inv.id);
    const b = await revise(dana, inv.id);
    expect(b.id).toBe(a.id);
  });

  it("needs a reason, nothing paid, no credit note standing, no money on its way, and someone who sees the invoice", async () => {
    const inv = await open();
    expect(await said(revise(dana, inv.id, " "))).toMatch(/^23514 .*reason/);
    expect(await said(revise(priya, inv.id))).toMatch(/^23503/);
    expect(await said(revise(outsider, inv.id))).toMatch(/^23503/);
    const cn = await issue(dana, inv.id, [other(100)]);
    expect(await said(revise(dana, inv.id))).toMatch(/^23514 .*credit note/);
    expect(await said(run(dana, "select public.invoice_void($1, 'x')", [inv.id]))).toMatch(/^23514 .*credit note/);
    await voidNote(dana, cn.id);
    await link(inv.id);
    await start(inv.id, "bank_transfer");
    expect(await said(revise(dana, inv.id))).toMatch(/^23514 .*still processing/);
    const paid = await open();
    await record(paid.id, 100);
    expect(await said(revise(dana, paid.id))).toMatch(/^23514 .*payment on it/);
    expect(await invoice(paid.id)).toMatchObject({ status: "open" });
  });

  it("tells whoever holds the old link that it was replaced, once the new one is issued", async () => {
    const inv = await open();
    await link(inv.id);
    const next = await revise(dana, inv.id);
    expect(await page(inv.id)).toMatchObject({ status: "void", replaced: false });
    const v = (await pg.query<{ v: number }>("select version as v from public.invoices where id = $1", [next.id])).rows[0]!.v;
    await run(dana, "select public.invoice_finalize($1, $2, $3)", [next.id, key(), v]);
    const p = await page(inv.id);
    expect(p).toMatchObject({ status: "void", replaced: true });
    expect(JSON.stringify(p)).not.toContain((await invoice(next.id)).number);
  });

  it("a duplicate is still a plain copy", async () => {
    const inv = await open();
    const d = await one<{ id: string; duplicate_of: string; revision_of: string | null }>(dana, "select id::text, duplicate_of::text, revision_of::text from public.invoice_duplicate($1)", [inv.id]);
    expect(d).toMatchObject({ duplicate_of: inv.id, revision_of: null });
    expect(await invoice(inv.id)).toMatchObject({ status: "open" });
    expect(await said(run(priya, "select public.invoice_duplicate($1)", [inv.id]))).toMatch(/^23503/);
  });
});
