import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5d: the firm's billing settings. Dana owns the firm, Sam is an attorney who leads the contract dispute, Priya
 * is a paralegal, and Bea does the billing.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b5cd1";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;

let pg: TestPg;
let db: SpectorDb;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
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
const set = (who: string, fields: object) => run(who, "select public.billing_settings_set($1, $2::jsonb)", [firmId, JSON.stringify(fields)]);
const settings = async () => (await pg.query<Record<string, unknown>>("select * from public.billing_settings where workspace_id = $1", [firmId])).rows[0]!;
const next = async (who: string) => (await run<{ n: unknown }>(who, "select public.billing_next_number($1) as n", [firmId])).rows[0]!.n;
const audits = async () =>
  (await pg.query<{ summary: string; detail: { from: object; to: object } }>("select summary, detail from public.audit_events where workspace_id = $1 and action = 'billing.settings_changed' order by at, id", [firmId])).rows;

let keys = 0;
const key = () => `00000000-0000-4000-8000-${String(15640000 + ++keys).padStart(12, "0")}`;
type Line = { kind: string; minutes?: number; quantity?: number; rate_cents: number; write_down_cents?: number; no_charge?: boolean };
/** Twenty minutes at $600 an hour: $240 by sixes, $300 by fifteens. */
const TWENTY: Line = { kind: "time", minutes: 20, rate_cents: 600_00 };
const draft = async (lines: Line[], header: object = {}) => {
  const d = (await run<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [dispute])).rows[0]!;
  await run(dana, "select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [d.id, d.version, JSON.stringify(header), JSON.stringify(lines.map((l) => ({ description: "Work", ...l })))]);
  return d.id;
};
const finalize = (who: string, id: string) => run(who, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [id, key()]);
interface Inv {
  total: number;
  due: number;
  step: number;
  approval: string;
  asked: boolean;
  version: number;
  number: string | null;
}
const invoice = async (id: string) =>
  (
    await pg.query<Inv>(
      `select total_cents::int as total, amount_due_cents::int as due, time_increment_minutes as step, approval::text, approval_requested_at is not null as asked, version, number
       from public.invoices where id = $1`,
      [id],
    )
  ).rows[0]!;
const lines = async (id: string) =>
  (await pg.query("select amount_cents::int as amount, list_cents::int as list, write_down_cents::int as down, no_charge as free from public.invoice_lines where invoice_id = $1 order by position", [id])).rows;
const linkTo = async (fn: "invoice_pay_link_register" | "retainer_pay_link_register", id: string) => {
  const token = `tok-${id}-${"s".repeat(20)}`;
  await run(dana, `select public.${fn}($1, $2)`, [id, createHash("sha256").update(token).digest()]);
  return token;
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea-5d@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("update public.matters set lead_id = $2 where id = $1", [dispute, sam]);
  // As a firm that hasn't billed yet.
  await pg.exec("set session_replication_role = replica; delete from public.invoice_lines; delete from public.invoice_events; delete from public.invoice_recipients; delete from public.invoices; delete from public.invoice_number_counters; set session_replication_role = origin");
  await pg.query("update public.billing_settings set payment_instructions = null where workspace_id = $1", [firmId]);
});

describe("changing them", () => {
  it("is for owners and admins", async () => {
    for (const who of [sam, bea, priya]) expect(await refusal(set(who, { memo: "Mine" }))).toMatch(/^SP403/);
    await set(dana, { memo: "Thank you." });
    expect((await settings()).memo).toBe("Thank you.");
  });

  it("changes what is named, tidied, and leaves the rest", async () => {
    await set(dana, { number_prefix: " ml ", footer: "  ", default_terms: "net_15", tax_id: "12-3456789", reminders_on: true, reminder_offsets: [7, 0, 7] });
    expect(await settings()).toMatchObject({ number_prefix: "ML", footer: null, default_terms: "net_15", tax_id: "12-3456789", reminders_on: true, reminder_offsets: [0, 7], memo: "Thank you.", time_increment_minutes: 6 });
    await set(dana, { tax_id: "" });
    expect((await settings()).tax_id).toBeNull();
  });

  it("refuses what a setting can't be", async () => {
    const no = async (fields: object) => (await refusal(set(dana, fields))).replace(/^23514: /, "");
    expect(await no({ number_prefix: "TOOLONG" })).toBe("a prefix is one to six letters or digits");
    expect(await no({ number_prefix: null })).toBe("a prefix is one to six letters or digits");
    expect(await no({ starting_number: 0 })).toBe("the first number is from 1 to 9,999,999");
    expect(await no({ starting_number: "ten" })).toMatch(/not a number/);
    expect(await no({ default_terms: "net_7" })).toMatch(/^terms are/);
    expect(await no({ memo: "x".repeat(2001) })).toMatch(/up to 2,000/);
    expect(await no({ trust_payment_instructions: "x".repeat(2001) })).toMatch(/up to 2,000/);
    for (const step of [0, 7, 60, null]) expect(await no({ time_increment_minutes: step })).toMatch(/6, 15 or 30/);
    expect(await no({ approval_required: null })).toMatch(/on or off/);
    expect(await no({ reminder_offsets: [1, 2, 3, 4, 5, 6, 7, 8, 9] })).toMatch(/up to eight/);
    expect(await no({ reminder_offsets: [181] })).toMatch(/up to eight/);
    expect(await no({ reminder_offsets: 3 })).toMatch(/a list where it should be/);
    expect(await no({ tax_id: "123456789" })).toMatch(/^a tax ID/);
    expect(await no({ clock_offset_seconds: 5 })).toBe("name the settings to change");
    expect(await no([])).toBe("name the settings to change");
  });

  it("keeps each change in the audit log with what it was and what it became, for whoever sees billing", async () => {
    const before = (await audits()).length;
    await set(dana, { payment_instructions: "Checks to the firm." });
    await set(dana, { payment_instructions: "Checks to the firm." });
    const now = await audits();
    expect(now).toHaveLength(before + 1);
    expect(now.at(-1)).toMatchObject({ summary: "Changed invoicing settings: payment instructions for invoices", detail: { from: { payment_instructions: null }, to: { payment_instructions: "Checks to the firm." } } });
    const sees = async (who: string) => (await run(who, "select 1 from public.audit_events where action = 'billing.settings_changed'")).rows.length;
    expect(await sees(dana)).toBe(now.length);
    expect(await sees(priya)).toBe(0);
  });
});

describe("numbers", () => {
  it("shows the next one, and lets the first change until an invoice has taken it", async () => {
    await set(dana, { number_prefix: "ML", starting_number: 412 });
    // Numbers carry the year on the firm's clock, which here is the real one.
    const { year } = (await next(bea)) as { year: number };
    expect(year).toBeGreaterThanOrEqual(2026);
    expect(await next(bea)).toEqual({ year, sequence: 412, taken: false });
    expect(await next(priya)).toBeNull();
    const id = await draft([TWENTY]);
    await finalize(dana, id);
    expect((await invoice(id)).number).toBe(`ML-${year}-0412`);
    expect(await next(dana)).toEqual({ year, sequence: 413, taken: true });
    expect(await refusal(set(dana, { starting_number: 500 }))).toBe("23514: an invoice has already taken the first number");
    // The same number again is no change; the prefix may change, and the count goes on.
    await set(dana, { starting_number: 412, number_prefix: "NEW" });
    const after = await draft([TWENTY]);
    await finalize(dana, after);
    expect((await invoice(after)).number).toBe(`NEW-${year}-0413`);
  });
});

describe("how time is rounded", () => {
  it("an issued invoice keeps the increment it was billed by, and drafts are worked out again", async () => {
    const issued = await draft([TWENTY]);
    await finalize(dana, issued);
    const open = await draft([TWENTY, { kind: "flat_fee", quantity: 1, rate_cents: 100_00 }], { discount: { kind: "percent", value: 1000 } });
    const fees = await draft([{ kind: "flat_fee", quantity: 1, rate_cents: 100_00 }]);
    const was = { open: await invoice(open), fees: await invoice(fees) };
    expect(was.open).toMatchObject({ total: 306_00, step: 6 });

    await set(dana, { time_increment_minutes: 15 });
    expect(await invoice(issued)).toMatchObject({ total: 240_00, step: 6 });
    expect(await invoice(open)).toMatchObject({ total: 360_00, due: 360_00, step: 15, version: was.open.version + 1 });
    // Nothing on it changed but the increment it will be billed by. An editor open on it is told to reload all the same.
    expect(await invoice(fees)).toMatchObject({ total: 100_00, step: 15, version: was.fees.version + 1 });
    expect((await pg.query("select 1 from public.invoice_events where invoice_id = $1 and type = 'edited' and details ? 'increment_minutes'", [fees])).rows).toEqual([]);
    const events = await pg.query("select details from public.invoice_events where invoice_id = $1 and type = 'edited' order by id desc limit 1", [open]);
    expect(events.rows[0]).toEqual({ details: { increment_minutes: 15 } });

    const token = await linkTo("invoice_pay_link_register", issued);
    expect((await server<{ p: object }>("select public.pay_page($1) as p", [token])).p).toMatchObject({ time_increment_minutes: 6 });
    // And it finalizes for what it says.
    await finalize(dana, open);
    expect(await invoice(open)).toMatchObject({ total: 360_00, step: 15 });
    await set(dana, { time_increment_minutes: 6 });
    expect(await invoice(open)).toMatchObject({ total: 360_00, step: 15 });
  });

  it("recorded work keeps the increment it was billed by", async () => {
    const entry = (
      await run<{ id: string }>(sam, "select (public.time_entry_save(null, null, $1::jsonb)).id::text as id", [JSON.stringify({ matter_id: dispute, work_date: "2026-12-01", minutes: 20, narrative: "Work", rate_cents: 600_00 })])
    ).rows[0]!.id;
    const amount = async (who: string) => (await run<{ a: number }>(who, "select amount_cents::int as a from public.work_items where id = $1", [entry])).rows[0]!.a;
    const id = await draft([{ ...TWENTY, time_entry_id: entry } as Line]);
    await set(dana, { time_increment_minutes: 15 });
    expect(await amount(sam)).toBe(300_00);
    await finalize(dana, id);
    await set(dana, { time_increment_minutes: 6 });
    expect(await amount(sam)).toBe(300_00);
  });

  it("a write-down is never more than its line, and what is free stays free", async () => {
    await set(dana, { time_increment_minutes: 15 });
    const id = await draft([
      { ...TWENTY, write_down_cents: 290_00 },
      { ...TWENTY, write_down_cents: 100_00 },
      { ...TWENTY, no_charge: true },
    ]);
    expect((await invoice(id)).total).toBe(210_00);
    await set(dana, { time_increment_minutes: 6 });
    expect(await lines(id)).toEqual([
      { amount: 0, list: 240_00, down: 240_00, free: false },
      { amount: 140_00, list: 240_00, down: 100_00, free: false },
      { amount: 0, list: 240_00, down: 0, free: true },
    ]);
    expect((await invoice(id)).total).toBe(140_00);
    // Its history says so: changing back would not raise the write-down again.
    const event = await pg.query("select details from public.invoice_events where invoice_id = $1 and type = 'edited' order by id desc limit 1", [id]);
    expect(event.rows[0]).toEqual({ details: { increment_minutes: 6, write_downs_lowered: 1 } });
  });

  it("a copy of an invoice is worked out by the firm's increment today", async () => {
    const id = await draft([{ ...TWENTY, write_down_cents: 40_00 }]);
    await finalize(dana, id);
    await set(dana, { time_increment_minutes: 15 });
    const copy = (await run<{ id: string }>(dana, "select id::text from public.invoice_duplicate($1)", [id])).rows[0]!.id;
    expect(await invoice(copy)).toMatchObject({ total: 260_00, step: 15 });
    await set(dana, { time_increment_minutes: 6 });
  });

  it("tells whoever leads a matter when its unbilled work passes the budget at the new rounding", async () => {
    // Ridgeway has no draft, so nothing but this change would look at its budget. Three quarters of it is used at first.
    const matter = SEED.matters.ridgewayAcquisition;
    await pg.query("update public.matters set lead_id = $2 where id = $1", [matter, sam]);
    await run(sam, "select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: matter, work_date: "2026-12-01", minutes: 6, narrative: "A call", rate_cents: 600_00 })]);
    const used = (await run<{ used: number }>(dana, "select used_cents::int as used from public.matter_budget($1)", [matter])).rows[0]!.used;
    await run(dana, "select public.matter_budget_set($1, $2, null)", [matter, Math.round(used * 1.3)]);
    const told = async () => (await pg.query<{ detail: string }>("select detail from public.notifications where kind = 'budget' and record_id = $1 and user_id = $2", [matter, sam])).rows.map((r) => r.detail);
    expect(await told()).toEqual([]);
    await set(dana, { time_increment_minutes: 30 });
    expect(await told()).toEqual(["80"]);
    await set(dana, { time_increment_minutes: 6 });
  });

  it("a draft whose amounts changed needs approval again", async () => {
    const timed = await draft([TWENTY]);
    const flat = await draft([{ kind: "flat_fee", quantity: 1, rate_cents: 100_00 }]);
    for (const id of [timed, flat]) await run(sam, "select public.invoice_approve($1, (select version from public.invoices where id = $1))", [id]);
    await set(dana, { time_increment_minutes: 30 });
    expect((await invoice(timed)).approval).toBe("waiting");
    expect((await invoice(flat)).approval).toBe("approved");
    expect((await pg.query("select approved_by from public.invoices where id = $1", [flat])).rows[0]).toEqual({ approved_by: sam });
    await set(dana, { time_increment_minutes: 6 });
  });
});

describe("approval", () => {
  it("off, no draft waits and anyone in billing finalizes; on, drafts nobody approved wait", async () => {
    const asked = await draft([TWENTY]);
    await run(bea, "select public.invoice_request_approval($1, (select version from public.invoices where id = $1), null)", [asked]);
    expect(await invoice(asked)).toMatchObject({ approval: "waiting", asked: true });
    await set(dana, { approval_required: false });
    expect(await invoice(asked)).toMatchObject({ approval: "not_required", asked: false });
    await finalize(bea, asked);
    const other = await draft([TWENTY]);
    expect((await invoice(other)).approval).toBe("not_required");
    await set(dana, { approval_required: true });
    expect((await invoice(other)).approval).toBe("waiting");
    expect(await refusal(finalize(bea, other))).toMatch(/^42501/);
  });

  it("off, a draft already approved doesn't ask again when it is edited", async () => {
    const id = await draft([TWENTY]);
    await run(sam, "select public.invoice_approve($1, (select version from public.invoices where id = $1))", [id]);
    await set(dana, { approval_required: false });
    expect((await invoice(id)).approval).toBe("not_required");
    await run(bea, "select public.invoice_save_draft($1, (select version from public.invoices where id = $1), '{}'::jsonb, $2::jsonb)", [id, JSON.stringify([{ description: "Less", ...TWENTY, minutes: 12 }])]);
    expect(await invoice(id)).toMatchObject({ approval: "not_required", total: 120_00 });
    await set(dana, { approval_required: true });
    expect((await invoice(id)).approval).toBe("waiting");
  });

  it("a new draft goes by the settings as they are when it is written, whatever its maker read before", async () => {
    // As invoice_create_draft would write it, had it read the settings just before someone changed them.
    const id = (
      await pg.query<{ id: string }>(
        `insert into public.invoices (workspace_id, client_id, matter_id, approval, terms, created_by, time_increment_minutes)
         select workspace_id, client_id, id, 'not_required', 'net_30', $2, 60 from public.matters where id = $1 returning id::text`,
        [dispute, dana],
      )
    ).rows[0]!.id;
    expect(await invoice(id)).toMatchObject({ approval: "waiting", step: 6 });
  });
});

describe("how to pay", () => {
  it("an invoice shows the firm's instructions and a retainer the trust account's", async () => {
    await set(dana, { payment_instructions: "Wire to operating", trust_payment_instructions: "Wire to trust" });
    const inv = await draft([TWENTY]);
    await finalize(dana, inv);
    const paid = await linkTo("invoice_pay_link_register", inv);
    expect((await server<{ p: object }>("select public.pay_page($1) as p", [paid])).p).toMatchObject({ payment_instructions: "Wire to operating" });
    // The day to pay by must be today or later: a fixed date failed every run from the day after it (2026-12-31).
    const asked = (
      await run<{ id: string }>(dana, "select id::text from public.retainer_ask($1, $2, $3::jsonb)", [dispute, key(), JSON.stringify({ amount_cents: 500_00, due_on: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), recipients: [] })])
    ).rows[0]!.id;
    const token = await linkTo("retainer_pay_link_register", asked);
    expect((await server<{ p: object }>("select public.retainer_page($1) as p", [token])).p).toMatchObject({ payment_instructions: "Wire to trust" });
  });
});
