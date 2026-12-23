import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * Sending (M5, Slice 3b): an invoice's email is queued by a member who sees it, claimed and finished by the server,
 * and said on the invoice's timeline. Reminders follow the firm's schedule on its clock, once each, and stop when
 * the invoice is paid or void. A receipt follows an online payment.
 */

const { dana, sam, priya } = SEED.people;
const outsider = "5eed0000-0000-4000-8000-00000000079f";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1293";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;

interface Mail {
  id: string;
  invoice_id: string;
  kind: string;
  status: string;
  attempts: number;
  reminder_offset: number | null;
  amount_cents: number | null;
  to_recipients: { name: string; email: string }[];
  cc_recipients: { name: string; email: string }[];
  note: string | null;
}

let pg: TestPg;
let db: SpectorDb;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
let keys = 0;
const key = () => `00000000-0000-4000-8000-${String(8000 + ++keys).padStart(12, "0")}`;
const MCOLS = "id::text, invoice_id::text, kind, status, attempts, reminder_offset, amount_cents::int, to_recipients, cc_recipients, note";
const mail = async (invoiceId: string) =>
  (await pg.query<Mail>(`select ${MCOLS} from public.email_outbox where invoice_id = $1 order by created_at, id`, [invoiceId])).rows;
const events = async (id: string) =>
  (await pg.query<{ type: string; details: Record<string, unknown> }>("select type, details from public.invoice_events where invoice_id = $1 order by at, id", [id])).rows;
const setClock = (iso: string) =>
  pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [firmId, iso]);
const TO = [
  { kind: "to", name: "Marcus Hale", email: "marcus.hale@example.com" },
  { kind: "cc", name: "", email: "ap@example.com" },
];

async function draft(recipients: object[] = TO) {
  const d = (await run<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [dispute])).rows[0]!;
  const saved = (
    await run<{ version: number }>(dana, "select version from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", memo: "", footer: "", discount: null, recipients }),
      JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: 100000, description: "Agreed fee" }]),
    ])
  ).rows[0]!;
  return { id: d.id, version: saved.version };
}
/** An open invoice for $1,000 on the dispute, finalized by Dana on the firm's clock; due thirty days on. */
async function openInvoice(recipients: object[] = TO) {
  const d = await draft(recipients);
  await run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(), d.version]);
  return d.id;
}
const send = (who: string, id: string, note: string | null = null) => run<{ id: string }>(who, "select public.invoice_send($1, $2)::text as id", [id, note]);
const claim = () => server<Mail>(`select ${MCOLS} from public.email_outbox_claim(50, $1)`, [firmId]);
const finish = async (id: string, ok: boolean, error: string | null = null) =>
  (await server<{ r: string }>("select public.email_outbox_finish($1, $2, $3) as r", [id, ok, error]))[0]!.r;
/** Runs the reminder job for the firm, and answers how many reminders this invoice has had queued in all. */
const queueReminders = async (id: string) => {
  await server("select public.invoice_reminders_queue($1)", [firmId]);
  return (await mail(id)).filter((m) => m.kind === "reminder").length;
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, outsider, "outsider.email@example.com");
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  // The seeded invoices are taken out of the reminder runs below: each test counts its own.
  await pg.exec("alter table public.invoice_recipients disable trigger user; update public.invoice_recipients set kind = 'cc'; alter table public.invoice_recipients enable trigger user;");
  // The seed's online payments queued their receipts as it ran.
  await pg.exec("delete from public.email_outbox");
  await setClock("2026-12-16T19:00:00Z");
});

describe("sending an invoice", () => {
  it("queues one email to the invoice's recipients, and the server sends it and says so on the timeline", async () => {
    const id = await openInvoice();
    await send(dana, id, "  Thank you for your patience.  ");
    expect(await mail(id)).toMatchObject([
      { kind: "invoice", status: "queued", attempts: 0, to_recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }], cc_recipients: [{ email: "ap@example.com" }], note: "Thank you for your patience." },
    ]);
    // A double click sends once.
    expect(await codeOf(send(dana, id))).toBe("23514");
    const [taken] = await claim();
    expect(taken).toMatchObject({ kind: "invoice", status: "sending", attempts: 1 });
    expect(await claim()).toHaveLength(0);
    expect(await finish(taken!.id, true)).toBe("sent");
    expect(await finish(taken!.id, true)).toBe("ignored");
    expect((await mail(id))[0]).toMatchObject({ status: "sent" });
    expect((await events(id)).at(-1)).toMatchObject({ type: "sent", details: { to: ["marcus.hale@example.com"] } });
    // Sent once, it can be sent again.
    await send(sam, id);
    expect(await mail(id)).toHaveLength(2);
  });

  it("an email left as sending (its run died) is taken again after ten minutes, and has failed after three tries", async () => {
    const id = await openInvoice();
    await send(dana, id);
    const [taken] = (await claim()).filter((m) => m.invoice_id === id);
    expect((await claim()).filter((m) => m.invoice_id === id)).toHaveLength(0);
    await pg.query("update public.email_outbox set claimed_at = now() - interval '11 minutes' where id = $1", [taken!.id]);
    expect((await claim()).filter((m) => m.invoice_id === id)).toMatchObject([{ id: taken!.id, attempts: 2 }]);
    await pg.query("update public.email_outbox set claimed_at = now() - interval '11 minutes', attempts = 3 where id = $1", [taken!.id]);
    expect((await claim()).filter((m) => m.invoice_id === id)).toHaveLength(0);
    expect((await mail(id))[0]).toMatchObject({ status: "failed" });
    expect((await events(id)).at(-1)).toMatchObject({ type: "email_failed", details: { kind: "invoice" } });
  });

  it("refuses a draft, an invoice with nobody to send to, a long note, and anyone who can't see the invoice", async () => {
    const d = await draft();
    expect(await codeOf(send(dana, d.id))).toBe("23514");
    const nobody = await openInvoice([{ kind: "cc", name: "", email: "ap@example.com" }]);
    expect(await codeOf(send(dana, nobody))).toBe("23514");
    const id = await openInvoice();
    expect(await codeOf(send(dana, id, "x".repeat(1001)))).toBe("23514");
    expect(await codeOf(send(priya, id))).toBe("23503");
    expect(await codeOf(send(outsider, id))).toBe("23503");
    expect(await mail(id)).toHaveLength(0);
  });

  it("the outbox is the server's to work: a member can't claim, finish, queue reminders or keep a pay link", async () => {
    const id = await openInvoice();
    await send(dana, id);
    const row = (await mail(id))[0]!;
    expect(await codeOf(run(dana, "select * from public.email_outbox_claim(5, $1)", [firmId]))).toBe("42501");
    expect(await codeOf(run(dana, "select public.email_outbox_finish($1, true, null)", [row.id]))).toBe("42501");
    expect(await codeOf(run(dana, "select public.invoice_reminders_queue($1)", [firmId]))).toBe("42501");
    expect(await codeOf(run(dana, "select public.invoice_pay_link_ensure($1, $2)", [id, createHash("sha256").update("t").digest()]))).toBe("42501");
    expect(await codeOf(run(dana, "update public.email_outbox set status = 'sent' where id = $1", [row.id]))).toBe("42501");
    // Whoever sees the invoice sees its emails; nobody else does.
    const seen = async (who: string) => (await run<{ n: number }>(who, "select count(*)::int as n from public.email_outbox where invoice_id = $1", [id])).rows[0]!.n;
    expect([await seen(dana), await seen(sam), await seen(priya), await seen(outsider)]).toEqual([1, 1, 0, 0]);
    await server("select public.invoice_pay_link_ensure($1, $2)", [id, createHash("sha256").update("t").digest()]);
    expect((await pg.query("select 1 from public.invoice_pay_links where invoice_id = $1", [id])).rows).toHaveLength(1);
    for (const r of await claim()) await finish(r.id, true);
  });

  it("an email that fails is tried three times, then the timeline says it could not be sent", async () => {
    const id = await openInvoice();
    await send(dana, id);
    const now = () => pg.query("update public.email_outbox set send_after = now() where invoice_id = $1", [id]);
    for (const expected of ["retry", "retry", "failed"]) {
      await now();
      const [taken] = await claim();
      expect(await finish(taken!.id, false, "The mail server refused it")).toBe(expected);
      // Until its time comes again it is not taken.
      if (expected === "retry") expect(await claim()).toHaveLength(0);
    }
    expect((await mail(id))[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect((await events(id)).at(-1)).toMatchObject({ type: "email_failed", details: { kind: "invoice" } });
    // It can be sent again once the trouble is fixed.
    await send(dana, id);
    for (const r of await claim()) await finish(r.id, true);
  });

  it("an email queued for an invoice that is then voided is not sent", async () => {
    const id = await openInvoice();
    await send(dana, id);
    await run(dana, "select public.invoice_void($1, 'Sent to the wrong client')", [id]);
    expect(await claim()).toHaveLength(0);
    expect((await mail(id))[0]).toMatchObject({ status: "skipped" });
  });
});

describe("reminders", () => {
  it("are off until an owner or admin turns them on, with a schedule of up to eight steps", async () => {
    await setClock("2026-12-16T19:00:00Z");
    const id = await openInvoice();
    await setClock("2027-01-15T19:00:00Z");
    expect(await queueReminders(id)).toBe(0);
    expect(await codeOf(run(sam, "select public.billing_set_reminders($1, true, '{-3,0,7,14}')", [firmId]))).toBe("SP403");
    expect(await codeOf(run(dana, "select public.billing_set_reminders($1, true, '{1,2,3,4,5,6,7,8,9}')", [firmId]))).toBe("23514");
    expect(await codeOf(run(dana, "select public.billing_set_reminders($1, true, '{-90}')", [firmId]))).toBe("23514");
    await run(dana, "select public.billing_set_reminders($1, true, '{14,0,-3,7,7}')", [firmId]);
    expect((await pg.query("select reminder_offsets from public.billing_settings where workspace_id = $1", [firmId])).rows[0]).toEqual({ reminder_offsets: [-3, 0, 7, 14] });
    await run(dana, "select public.invoice_void($1, 'Test invoice')", [id]);
  });

  it("go once per step on the firm's clock: before, on and after the due date, and never late or twice", async () => {
    await setClock("2026-12-16T19:00:00Z");
    const id = await openInvoice(); // due 15 January 2027
    expect(await queueReminders(id)).toBe(0);
    await setClock("2027-01-12T19:00:00Z");
    expect(await queueReminders(id)).toBe(1);
    expect(await queueReminders(id)).toBe(1);
    await setClock("2027-01-15T19:00:00Z");
    expect(await queueReminders(id)).toBe(2);
    for (const r of await claim()) expect(await finish(r.id, true)).toBe("sent");
    expect((await mail(id)).map((m) => [m.kind, m.reminder_offset, m.status])).toEqual([
      ["reminder", -3, "sent"],
      ["reminder", 0, "sent"],
    ]);
    expect((await events(id)).at(-1)).toMatchObject({ type: "reminder_sent", details: { offset: 0, to: ["marcus.hale@example.com"] } });
    // The seven-day step passed unseen; two weeks late only the fourteen-day one goes.
    await setClock("2027-01-30T19:00:00Z");
    expect(await queueReminders(id)).toBe(3);
    expect((await mail(id)).at(-1)).toMatchObject({ reminder_offset: 14, status: "queued" });
    // Months on, nothing more: the last step's week has passed.
    await setClock("2027-04-01T19:00:00Z");
    expect(await queueReminders(id)).toBe(3);
  });

  it("are held back for one invoice while it is paused, by anyone who sees it, and go again once resumed", async () => {
    await setClock("2026-12-16T19:00:00Z");
    const id = await openInvoice();
    await setClock("2027-01-12T19:00:00Z");
    expect(await queueReminders(id)).toBe(1);
    await run(dana, "select public.invoice_pause_reminders($1, true)", [id]);
    await run(dana, "select public.invoice_pause_reminders($1, true)", [id]);
    expect((await events(id)).filter((e) => e.type === "reminders_paused")).toHaveLength(1);
    // The one already queued is skipped, and the due day brings none.
    expect((await claim()).filter((m) => m.invoice_id === id)).toHaveLength(0);
    await setClock("2027-01-15T19:00:00Z");
    expect(await queueReminders(id)).toBe(1);
    await run(dana, "select public.invoice_pause_reminders($1, false)", [id]);
    expect((await events(id)).at(-1)).toMatchObject({ type: "reminders_resumed" });
    expect(await queueReminders(id)).toBe(2);
    // An invoice that isn't there has nothing to pause.
    expect(await codeOf(run(dana, "select public.invoice_pause_reminders($1, true)", ["00000000-0000-4000-8000-000000000000"]))).toBe("23503");
  });

  it("stop when the invoice is paid: one already queued is skipped, and none follows", async () => {
    await setClock("2026-12-16T19:00:00Z");
    const id = await openInvoice();
    await setClock("2027-01-15T19:00:00Z");
    expect(await queueReminders(id)).toBe(1);
    await run(dana, "select public.payment_record($1, $2, $3::jsonb)", [id, key(), JSON.stringify({ method: "check", amount_cents: 100000, reference: "Check 100" })]);
    expect((await claim()).filter((m) => m.invoice_id === id)).toHaveLength(0);
    expect((await mail(id)).filter((m) => m.kind === "reminder").map((m) => m.status)).toEqual(["skipped"]);
    await setClock("2027-01-22T19:00:00Z");
    expect(await queueReminders(id)).toBe(1);
    // A check recorded by the firm sends no receipt.
    expect((await mail(id)).filter((m) => m.kind === "receipt")).toHaveLength(0);
  });
});

describe("receipts", () => {
  it("an online payment that succeeds queues one receipt to the invoice's recipients", async () => {
    const id = await openInvoice();
    const insert = () =>
      pg.query(
        "insert into public.invoice_events (invoice_id, workspace_id, type, at, details) values ($1, $2, 'payment_succeeded', now(), $3::jsonb) returning id",
        [id, firmId, JSON.stringify({ amount_cents: 100000, method: "card" })],
      );
    await insert();
    expect((await mail(id)).filter((m) => m.kind === "receipt")).toMatchObject([{ status: "queued", amount_cents: 100000, to_recipients: [{ email: "marcus.hale@example.com" }], cc_recipients: [] }]);
    const taken = (await claim()).filter((m) => m.kind === "receipt");
    expect(await finish(taken[0]!.id, true)).toBe("sent");
    expect((await events(id)).at(-1)).toMatchObject({ type: "receipt_sent", details: { amount_cents: 100000 } });
  });
});
