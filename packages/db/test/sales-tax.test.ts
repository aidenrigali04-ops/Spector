import { createHash } from "node:crypto";
import { creditableByLine } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5d: sales tax. Dana owns the firm, Sam is an attorney on the dispute, Priya is a paralegal. The sums
 * themselves are the shared money cases (invoices.test.ts); this is which rate an invoice has, and what a credit gives
 * back of it.
 */
const { dana, sam, priya } = SEED.people;
const { firmId } = SEED;
const { contractDispute: dispute, leaseRenewal: lease } = SEED.matters;
const outsider = "00000000-0000-4000-8000-0000000156d1";
const otherFirm = "00000000-0000-4000-8000-0000000156d2";

let pg: TestPg;
let db: SpectorDb;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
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
const key = () => `00000000-0000-4000-8000-${String(69000 + ++keys).padStart(12, "0")}`;

const rate = async (who: string, name: string, ppm: number, more: { id?: string; place?: string; def?: boolean; firm?: string } = {}) =>
  (await one<{ id: string }>(who, "select public.tax_rate_save($1, $2, $3, $4, $5, $6)::text as id", [more.firm ?? firmId, more.id ?? null, name, more.place ?? null, ppm, more.def ?? false])).id;
const remove = (who: string, id: string) => run(who, "select public.tax_rate_remove($1, $2)", [firmId, id]);

interface Inv {
  id: string;
  version: number;
  tax: string | null;
  ppm: number | null;
  taxable: number;
  taxed: number;
  total: number;
  due: number;
  status: string;
}
const read = async (id: string) =>
  (
    await pg.query<Inv>(
      `select id::text, version, tax_name as tax, tax_ppm as ppm, taxable_cents::int as taxable, tax_cents::int as taxed, total_cents::int as total,
              amount_due_cents::int as due, status::text from public.invoices where id = $1`,
      [id],
    )
  ).rows[0]!;
const lines = async (id: string) =>
  (await pg.query<{ id: string; taxed: boolean }>("select id::text, taxed from public.invoice_lines where invoice_id = $1 order by position", [id])).rows;
const fee = (cents: number, taxed?: boolean) => ({ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Agreed fee", ...(taxed === undefined ? {} : { taxed }) });
const start = async (matter: string = dispute) => (await one<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [matter])).id;
const save = async (id: string, fields: object, items: object[] | null = null) => {
  await run(dana, "select public.invoice_save_draft($1, (select version from public.invoices where id = $1), $2::jsonb, $3::jsonb)", [id, JSON.stringify(fields), items && JSON.stringify(items)]);
  return read(id);
};
const finalize = async (id: string) => {
  await run(dana, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [id, key()]);
  return read(id);
};
const credit = (id: string, items: object[], more: object = {}) =>
  one<{ id: string; tax: number; total: number }>(dana, "select id::text, tax_cents::int as tax, total_cents::int as total from public.credit_note_issue($1, $2, $3::jsonb)", [
    id,
    key(),
    JSON.stringify({ reason: "courtesy", lines: items, ...more }),
  ]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, outsider, "outside-tax@example.com");
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
});

describe("the firm's rates", () => {
  it("are kept by owners and admins, read by whoever sees billing, and never by another firm", async () => {
    const id = await rate(dana, "  New Mexico gross receipts tax ", 76250, { place: "Albuquerque clients" });
    const names = async (who: string) => (await run<{ name: string }>(who, "select name from public.tax_rates")).rows.map((r) => r.name);
    expect(await names(sam)).toEqual(["New Mexico gross receipts tax"]);
    expect(await names(priya)).toEqual([]);
    expect(await names(outsider)).toEqual([]);
    expect(await refusal(rate(sam, "Mine", 10000))).toMatch(/^SP403/);
    expect(await refusal(rate(outsider, "Mine", 10000))).toMatch(/^SP403/);
    expect(await refusal(remove(sam, id))).toMatch(/^SP403/);
    expect(await refusal(run(dana, "insert into public.tax_rates (workspace_id, name, rate_ppm) values ($1, 'By hand', 1)", [firmId]))).toMatch(/^42501/);
    expect(await refusal(rate(dana, "new mexico GROSS receipts tax", 50000))).toBe("23505: the firm has a tax rate with this name");
    expect(await refusal(rate(dana, "Nothing", 0))).toMatch(/^23514/);
    expect(await refusal(rate(dana, "Too much", 300001))).toMatch(/^23514/);
    expect(await refusal(rate(dana, " ", 10000))).toMatch(/^23514/);
    expect(await refusal(rate(outsider, "Theirs", 10000, { firm: otherFirm, id }))).toBe("23503: tax rate not found");
    await remove(dana, id);
    expect(await refusal(rate(dana, "Renamed", 10000, { id }))).toBe("23503: tax rate not found");
    // Undo adds it again by its name, and it is the same one.
    expect(await rate(dana, "New Mexico gross receipts tax", 76250)).toBe(id);
    await remove(dana, id);
    const log = (await pg.query<{ summary: string }>("select summary from public.audit_events where action ~ '^billing[.]tax_rate_' order by at, id")).rows.map((r) => r.summary);
    expect(log).toEqual([
      "Added the tax rate New Mexico gross receipts tax",
      "Removed the tax rate New Mexico gross receipts tax",
      "Brought back the tax rate New Mexico gross receipts tax",
      "Removed the tax rate New Mexico gross receipts tax",
    ]);
  });

  it("have one default, which every new draft starts with, and which goes with its rate", async () => {
    expect((await read(await start())).tax).toBeNull();
    const first = await rate(dana, "State tax", 45000, { def: true });
    const second = await rate(dana, "City tax", 50000, { def: true });
    expect((await pg.query("select id::text from public.tax_rates where is_default")).rows).toEqual([{ id: second }]);
    expect(await read(await start())).toMatchObject({ tax: "City tax", ppm: 50000 });
    await remove(dana, second);
    expect((await read(await start())).tax).toBeNull();
    await remove(dana, first);
  });
});

describe("an invoice's tax", () => {
  it("is what it was given: a changed or removed rate changes no draft until it is chosen again, and no issued invoice", async () => {
    const id = await rate(dana, "Gross receipts tax", 76250);
    const draft = await start();
    const tax = (ppm: number, rate_id = id) => ({ tax: { rate_id, ppm } });
    expect(await save(draft, tax(76250), [fee(100000), fee(50000, false)])).toMatchObject({ tax: "Gross receipts tax", taxable: 100000, taxed: 7625, total: 157625, due: 157625 });
    expect((await lines(draft)).map((l) => l.taxed)).toEqual([true, false]);
    await rate(dana, "Gross receipts tax", 80000, { id });
    // The page that shows the old one saves it; one the draft never had is refused.
    expect(await save(draft, tax(76250))).toMatchObject({ ppm: 76250, taxed: 7625 });
    expect(await refusal(save(draft, tax(77000)))).toBe("SP409: this tax rate changed since it was read");
    expect(await refusal(save(draft, { tax: { rate_id: id } }))).toMatch(/^23514/);
    expect(await refusal(save(draft, tax(80000, crypto.randomUUID())))).toMatch(/^SP409/);
    // A save that says nothing about tax keeps it.
    expect(await save(draft, { memo: "Thank you" })).toMatchObject({ ppm: 76250, taxed: 7625 });
    expect(await save(draft, tax(80000))).toMatchObject({ ppm: 80000, taxed: 8000, total: 158000 });
    await remove(dana, id);
    expect(await save(draft, tax(80000))).toMatchObject({ tax: "Gross receipts tax", taxed: 8000 });
    expect(await save(draft, { tax: null })).toMatchObject({ tax: null, ppm: null, taxable: 0, taxed: 0, total: 150000 });
    // Taken off, a removed rate can't be put back.
    expect(await refusal(save(draft, tax(80000)))).toMatch(/^SP409/);
    expect(await rate(dana, "Gross receipts tax", 80000)).toBe(id);
    await save(draft, tax(80000));
    const issued = await finalize(draft);
    expect(issued).toMatchObject({ status: "open", ppm: 80000, taxable: 100000, taxed: 8000, total: 158000, due: 158000 });
    await rate(dana, "Another name", 10000, { id });
    expect(await read(draft)).toEqual(issued);
    expect(await refusal(pg.query("update public.invoices set tax_cents = 0, total_cents = 150000, amount_due_cents = 150000 where id = $1", [draft]))).toMatch(/^23514/);

    // A copy and a revision have the original's.
    const copy = await one<{ id: string }>(dana, "select id::text from public.invoice_duplicate($1)", [draft]);
    expect(await read(copy.id)).toMatchObject({ tax: "Gross receipts tax", ppm: 80000, taxed: 8000, total: 158000 });
    expect((await lines(copy.id)).map((l) => l.taxed)).toEqual([true, false]);
    const revised = await one<{ id: string }>(dana, "select id::text from public.invoice_revise($1, 'Wrong date')", [draft]);
    expect(await read(revised.id)).toMatchObject({ ppm: 80000, taxed: 8000, total: 158000 });
    await rate(dana, "Gross receipts tax", 80000, { id });
  });

  it("is worked out again on a draft whose time the firm starts rounding differently", async () => {
    const id = await rate(dana, "City tax", 100000);
    const draft = await start();
    const before = await save(draft, { tax: { rate_id: id, ppm: 100000 } }, [{ kind: "time", minutes: 6, rate_cents: 40000, description: "A call" }]);
    expect(before).toMatchObject({ taxable: 4000, taxed: 400, total: 4400 });
    const setTo = (minutes: number) => run(dana, "select public.billing_settings_set($1, $2::jsonb)", [firmId, JSON.stringify({ time_increment_minutes: minutes })]);
    await setTo(15);
    expect(await read(draft)).toMatchObject({ taxable: 10000, taxed: 1000, total: 11000, due: 11000 });
    await setTo(6);
    expect(await read(draft)).toMatchObject({ taxable: 4000, taxed: 400, total: 4400, due: 4400 });
    await run(dana, "select public.invoice_delete_draft($1)", [draft]);
    await remove(dana, id);
  });

  it("stays off a line split in two, and out of a matter's fees", async () => {
    const id = await rate(dana, "Local tax", 50000);
    const used = async () => (await one<{ used: number }>(dana, "select used_cents::float8 as used from public.matter_budget($1)", [lease])).used;
    const before = await used();
    const draft = await start(lease);
    await save(draft, { tax: { rate_id: id, ppm: 50000 } }, [{ kind: "time", minutes: 120, rate_cents: 40000, description: "Read the lease", taxed: false }, fee(20000)]);
    expect(await read(draft)).toMatchObject({ taxable: 20000, taxed: 1000, total: 101000 });
    await run(dana, "select public.invoice_line_split($1, (select version from public.invoices where id = $1), $2, 60)", [draft, (await lines(draft))[0]!.id]);
    expect((await lines(draft)).map((l) => l.taxed)).toEqual([false, false, true]);
    expect(await read(draft)).toMatchObject({ taxed: 1000, total: 101000 });
    await finalize(draft);
    expect((await used()) - before).toBe(100000);
    // $105.00 back on the taxed fee is $100.00 off the fees.
    await credit(draft, [{ invoice_line_id: (await lines(draft))[2]!.id, amount_cents: 10500 }]);
    expect((await used()) - before).toBe(90000);
    await credit(draft, [{ description: "Goodwill", amount_cents: 10100 }]);
    expect((await used()) - before).toBe(80000);
  });

  it("is on the payment page, with the lines it isn't on", async () => {
    const id = await rate(dana, "Excise tax", 80000);
    const draft = await start();
    await save(draft, { tax: { rate_id: id, ppm: 80000 }, recipients: [{ kind: "to", name: "Pat Client", email: "pat@client.example" }] }, [fee(100000), fee(50000, false)]);
    await finalize(draft);
    const token = `tok-${draft}-${"y".repeat(20)}`;
    await run(dana, "select public.invoice_pay_link_register($1, $2)", [draft, createHash("sha256").update(token).digest()]);
    const page = (await db.asServer((q) => q.query<{ p: { lines: { taxed: boolean }[] } }>("select public.pay_page($1) as p", [token]))).rows[0]!.p;
    expect(page).toMatchObject({ tax_name: "Excise tax", tax_ppm: 80000, taxable_cents: 100000, tax_cents: 8000, total_cents: 158000 });
    expect(page.lines.map((l) => l.taxed)).toEqual([true, false]);
  });
});

describe("a credit note", () => {
  let id: string;
  beforeAll(async () => {
    id = await rate(dana, "County tax", 76250);
  });
  const issued = async (items: object[], fields: object = {}) => {
    const draft = await start();
    await save(draft, { tax: { rate_id: id, ppm: 76250 }, ...fields }, items);
    return finalize(draft);
  };

  it("says how much of what it gives back is tax", async () => {
    const inv = await issued([fee(100000), fee(50000, false)]);
    const [taxed, plain] = await lines(inv.id);
    expect(await credit(inv.id, [{ invoice_line_id: taxed!.id, amount_cents: 10763 }])).toMatchObject({ total: 10763, tax: 763 });
    expect(await credit(inv.id, [{ invoice_line_id: plain!.id, amount_cents: 20000 }])).toMatchObject({ tax: 0 });
    // For no line in particular, the invoice's share: $76.25 of $1,576.25.
    expect(await credit(inv.id, [{ description: "Goodwill", amount_cents: 15000 }])).toMatchObject({ tax: 726 });
    // No more than the line charged with its tax.
    expect(await refusal(credit(inv.id, [{ invoice_line_id: taxed!.id, amount_cents: 107626 - 10763 + 1 }]))).toBe("23514: a credit is no more than the line it is for charged");
    expect(await refusal(credit(inv.id, [{ invoice_line_id: plain!.id, amount_cents: 30001 }]))).toMatch(/^23514/);
  });

  it("gives back exactly the tax when an invoice is credited in full, in one note or many", async () => {
    const thirds = [fee(33333), fee(33333), fee(33334), fee(5000, false)];
    const whole = await issued(thirds, { discount: { kind: "percent", value: 1250 } });
    expect(await credit(whole.id, [{ description: "All of it", amount_cents: whole.total }])).toMatchObject({ tax: whole.taxed });
    expect(await read(whole.id)).toMatchObject({ status: "paid", due: 0 });

    const parts = await issued(thirds);
    const taxes: number[] = [];
    const [a, b, , d] = await lines(parts.id);
    for (const line of [{ invoice_line_id: a!.id, amount_cents: 35875 }, { description: "Goodwill", amount_cents: 101 }, { invoice_line_id: d!.id, amount_cents: 5000 }, { invoice_line_id: b!.id, amount_cents: 35001 }])
      taxes.push((await credit(parts.id, [line])).tax);
    const left = (await read(parts.id)).due;
    taxes.push((await credit(parts.id, [{ description: "The rest", amount_cents: left }])).tax);
    expect(taxes.reduce((x, y) => x + y, 0)).toBe(parts.taxed);
    const kept = (await pg.query<{ n: number; l: number }>("select sum(n.tax_cents)::int as n, (select sum(y.tax_cents)::int from public.credit_note_lines y join public.credit_notes m on m.id = y.credit_note_id where m.invoice_id = $1) as l from public.credit_notes n where n.invoice_id = $1", [parts.id])).rows[0]!;
    expect(kept).toEqual({ n: parts.taxed, l: parts.taxed });
  });

  it("gives a line back the tax it carried, whatever came off the others", async () => {
    // $1,000.00 taxed and $500.00 not, less $750.00 not taxed: each line charged half, and all $76.25 is on the first.
    const inv = await issued([fee(100000), fee(50000, false), { kind: "adjustment", quantity: 1, rate_cents: -75000, description: "Courtesy", taxed: false }]);
    expect(inv).toMatchObject({ taxed: 7625, total: 82625 });
    const [taxed, plain] = await lines(inv.id);
    // What creditableByLine offers for it: $500.00 and the tax. In two parts, the second settles it.
    expect(await credit(inv.id, [{ invoice_line_id: taxed!.id, amount_cents: 19209 }])).toMatchObject({ tax: 2542 });
    expect(await credit(inv.id, [{ invoice_line_id: taxed!.id, amount_cents: 57625 - 19209 }])).toMatchObject({ tax: 7625 - 2542 });
    expect(await credit(inv.id, [{ invoice_line_id: plain!.id, amount_cents: 25000 }])).toMatchObject({ tax: 0 });
    expect(await read(inv.id)).toMatchObject({ status: "paid", due: 0 });
  });

  it("puts no tax on a line that isn't taxed, to the cent, however the lines are split", async () => {
    // Three taxed lines whose shares of the tax each lose part of a cent, credited one at a time, the untaxed line last.
    const inv = await issued([fee(3333), fee(3333), fee(3335), fee(1000, false)]);
    const each = await lines(inv.id);
    const shares = creditableByLine([3333, 3333, 3335, 1000], inv.total, { taxCents: inv.taxed, taxed: each.map((l) => l.taxed) });
    const taxes: number[] = [];
    for (const [i, l] of each.entries()) taxes.push((await credit(inv.id, [{ invoice_line_id: l.id, amount_cents: shares[i] }])).tax);
    expect(taxes[3]).toBe(0);
    expect(taxes.reduce((x, y) => x + y, 0)).toBe(inv.taxed);

    // The same line twice in one note, and the untaxed one first.
    const again = await issued([fee(3333), fee(1000, false)]);
    const [a, b] = await lines(again.id);
    const note = await credit(again.id, [{ invoice_line_id: b!.id, amount_cents: 1000 }, { invoice_line_id: a!.id, amount_cents: 1111 }, { invoice_line_id: a!.id, amount_cents: again.total - 2111 }]);
    expect(note.tax).toBe(again.taxed);
    const kept = await pg.query<{ tax: number }>("select tax_cents::int as tax from public.credit_note_lines where credit_note_id = $1 order by position", [note.id]);
    expect(kept.rows[0]!.tax).toBe(0);
  });

  it("voided, leaves its tax to be given back again", async () => {
    const inv = await issued([fee(100000)]);
    const first = await credit(inv.id, [{ description: "Half", amount_cents: 53813 }]);
    await run(dana, "select public.credit_note_void($1, 'By mistake')", [first.id]);
    expect(await credit(inv.id, [{ description: "All of it", amount_cents: inv.total }])).toMatchObject({ tax: 7625 });
  });
});
