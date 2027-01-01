// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** The first matter a firm opens is numbered by the year it is opened in. */
const FIRST_MATTER = `${new Date().getUTCFullYear()}-0001`;

/** Billing's exports (M5, slice 5b) on the seeded firm: what each file holds, for whom, and its line in the audit log. */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { exportBilling, exportLedes } = await import("@/app/(paper)/(app)/invoices/export-actions");
const { ledesSetupOn } = await import("./exports");
const { asViewer } = await import("@/server/sql");

const firmId = SEED.firmId;
const { contractDispute, leaseRenewal } = SEED.matters;
const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
let today: string;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const run = <T>(sql: string, params: unknown[] = []) => db.asMember(dana, (q) => q.query<T>(sql, params));
/** Fields of a CSV these tests write: none has a quote in it. */
const table = (content: string | Uint8Array) => {
  if (typeof content !== "string") throw new Error("not a CSV");
  const [header, ...rows] = content
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split("\r\n")
    .map((r) => [...`,${r}`.matchAll(/,("[^"]*"|[^,]*)/g)].map((m) => m[1]!.replace(/^"|"$/g, "")));
  return rows.map((r) => Object.fromEntries(header!.map((h, i) => [h, r[i] ?? ""])));
};
const csv = async (ask: Parameters<typeof exportBilling>[0]) => {
  const done = await exportBilling(ask);
  if (!done.ok) throw new Error(done.message);
  return { ...done, rows: table(done.content) };
};
const lastAudit = async () => (await run<{ summary: string }>("select summary from public.audit_events where workspace_id = $1 and action like '%.exported' order by id desc limit 1", [firmId])).rows[0]?.summary;

async function invoice(matter: string, lines: object[]): Promise<{ id: string; number: string }> {
  const d = (await run<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [matter])).rows[0]!;
  await run("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [d.id, d.version, JSON.stringify({ terms: "net_30" }), JSON.stringify(lines)]);
  await run("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
  return (await run<{ id: string; number: string }>("select id::text, number from public.invoices where id = $1", [d.id])).rows[0]!;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-exports-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await of(dana), sam: await of(sam), priya: await of(priya) };
  today = (await run<{ d: string }>("select private.billing_today($1)::text as d", [firmId])).rows[0]!.d;
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("the invoice list as a file", () => {
  it("holds the rows the filters show, with amounts a spreadsheet can add up", async () => {
    const made = await invoice(contractDispute, [{ kind: "flat_fee", quantity: 1, rate_cents: 123456, description: "Filing" }]);
    await run("select public.payment_record($1, $2, $3::jsonb)", [made.id, crypto.randomUUID(), JSON.stringify({ method: "check", amount_cents: 23456, destination: "operating", received_on: today, reference: "Check 7" })]);
    as("dana");
    const file = await csv({ list: "invoices", format: "csv", params: `tab=outstanding&q=${made.number}` });
    expect(file.rows).toEqual([
      {
        Number: made.number,
        Status: "Partially paid",
        Client: "Bellhaven Marine Supply Inc.",
        "Matter number": FIRST_MATTER,
        Matter: "Bellhaven contract dispute",
        Issued: today,
        Due: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        "Taxable amount": "0.00",
        Tax: "0.00",
        "Tax name": "",
        Total: "1234.56",
        Paid: "234.56",
        Credited: "0.00",
        "Tax credited": "0.00",
        "Client credit used": "0.00",
        "Amount due": "1000.00",
        Created: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    ]);
    expect(file.name).toMatch(/^Invoices – Outstanding – \d{4}-\d{2}-\d{2}\.csv$/);
    expect(await lastAudit()).toBe("Exported 1 invoice to CSV");
    // Every page of the list, not the one on screen.
    const all = await csv({ list: "invoices", format: "csv", params: "page=9" });
    expect(all.count).toBe((await run<{ n: number }>("select count(*)::int as n from public.invoice_index where workspace_id = $1", [firmId])).rows[0]!.n);
  });

  it("keeps an amount below zero a number, and what people typed no formula", async () => {
    const d = (await run<{ id: string; version: number }>("select id::text, version from public.invoice_create_draft($1)", [contractDispute])).rows[0]!;
    await run("select public.invoice_save_draft($1, $2, '{}'::jsonb, $3::jsonb)", [d.id, d.version, JSON.stringify([{ kind: "adjustment", quantity: 1, rate_cents: -5000, description: "Courtesy" }])]);
    await run("select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: contractDispute, minutes: 6, rate_cents: 20000, narrative: "=1+1", timekeeper_id: dana, work_date: today })]);
    as("dana");
    expect((await csv({ list: "invoices", format: "csv", params: "tab=draft" })).rows.map((r) => r.Total)).toContain("-50.00");
    const time = await csv({ list: "time", format: "csv", from: today, to: today, everyone: true });
    expect(time.rows.map((r) => r.Description ?? r.Narrative)).toContain("'=1+1");
  });

  it("holds only what the reader can open, and is refused to a paralegal", async () => {
    const lease = await invoice(leaseRenewal, [{ kind: "flat_fee", quantity: 1, rate_cents: 5000, description: "Lease" }]);
    as("dana");
    expect((await csv({ list: "invoices", format: "csv", params: "" })).rows.some((r) => r.Number === lease.number)).toBe(true);
    as("sam");
    expect((await csv({ list: "invoices", format: "csv", params: "" })).rows.some((r) => r.Number === lease.number)).toBe(false);
    as("priya");
    const said = await lastAudit();
    expect(await exportBilling({ list: "invoices", format: "csv", params: "" })).toEqual({ ok: false, message: "Your role can't export this." });
    expect(await exportBilling({ list: "payments", format: "csv", from: today, to: today, everyone: true })).toMatchObject({ ok: false });
    expect(await lastAudit()).toBe(said);
  });
});

describe("time, expenses and payments", () => {
  it("gives a person their own time, with its codes, even when they ask for everyone's", async () => {
    const entry = (who: string, narrative: string) =>
      run("select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: leaseRenewal, minutes: 75, rate_cents: 20000, narrative, timekeeper_id: who, work_date: today, task_code: "L120", activity_code: "A103" })]);
    await entry(priya, "Export: hers");
    await entry(dana, "Export: not hers");
    const ask = { list: "time", format: "csv", from: today, to: today, everyone: true } as const;
    as("priya");
    const hers = (await csv(ask)).rows;
    expect(hers.every((r) => r.Timekeeper === "Priya Natarajan")).toBe(true);
    expect(hers.find((r) => r.Description === "Export: hers")).toMatchObject({ Hours: "1.25", "Task code": "L120", "Activity code": "A103", Billable: "Billable", Billing: "Unbilled" });
    as("dana");
    const names = (await csv(ask)).rows.map((r) => r.Description);
    expect(names).toEqual(expect.arrayContaining(["Export: hers", "Export: not hers"]));
    expect((await csv({ ...ask, everyone: false })).rows.map((r) => r.Description)).not.toContain("Export: hers");
    as("sam");
    expect((await csv(ask)).rows.map((r) => r.Description)).not.toContain("Export: hers");
  });

  it("gives expenses at what they cost, and payments with the account they went to", async () => {
    await run("select public.expense_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: contractDispute, incurred_on: today, description: "Export: copies", quantity: 40, unit_cents: 25, expense_type: "copies", billable: false })]);
    as("dana");
    const expenses = await csv({ list: "expenses", format: "csv", from: today, to: today, everyone: true });
    expect(expenses.rows.find((r) => r.Description === "Export: copies")).toMatchObject({ Quantity: "40", Each: "0.25", Amount: "10.00", Billable: "Non-billable", Receipt: "No" });
    const payments = await csv({ list: "payments", format: "csv", from: today, to: today, everyone: true });
    expect(payments.rows.find((r) => r.Reference === "Check 7")).toMatchObject({ Amount: "234.56", Method: "Check", Status: "Succeeded", Account: "Operating account" });
    expect(payments.name).toContain(`Payments – ${today}`);
  });

  it("makes an Excel workbook, and says what is wrong with the days", async () => {
    as("dana");
    const file = await exportBilling({ list: "time", format: "xlsx", from: "2020-01-01", to: today, everyone: true });
    expect(file).toMatchObject({ ok: true, name: expect.stringMatching(/\.xlsx$/) });
    if (file.ok) expect([...(file.content as Uint8Array).slice(0, 2)]).toEqual([0x50, 0x4b]);
    expect(await exportBilling({ list: "time", format: "csv", from: today, to: "2020-01-01", everyone: true })).toEqual({ ok: false, message: "The first day is after the last." });
    expect(await exportBilling({ list: "time", format: "csv", from: "", to: today, everyone: true })).toEqual({ ok: false, message: "Enter both days." });
  });
});

describe("a LEDES file", () => {
  const setup = (id: string) => asViewer((q) => ledesSetupOn(q, id));

  it("asks once for what it needs, keeps it, and writes the invoice", async () => {
    const made = await invoice(contractDispute, [
      { kind: "time", minutes: 60, rate_cents: 40000, description: "Drafted | the reply", timekeeper_id: sam, entry_date: today, task_code: "L120", activity_code: "A103" },
      { kind: "expense", quantity: 2, rate_cents: 1500, description: "Courier" },
    ]);
    as("sam");
    expect(await setup(made.id)).toMatchObject({ taxId: null, clientCode: null, matterCode: null, matterNumber: FIRST_MATTER });
    const none = { taxId: null, clientCode: null, matterCode: null };
    const ask = { invoiceId: made.id, taxId: "123456789", clientCode: "BELL-01", matterCode: "7731", was: none };
    // An attorney can't set the firm's tax ID, and nothing else is kept when it is refused.
    expect(await exportLedes(ask)).toMatchObject({ ok: false, field: "taxId" });
    expect(await exportLedes({ ...ask, taxId: null })).toMatchObject({ ok: false, message: expect.stringMatching(/^The firm's tax ID isn't set\./) });
    expect(await setup(made.id)).toMatchObject({ clientCode: null });
    as("dana");
    expect(await exportLedes({ ...ask, taxId: "12" })).toMatchObject({ ok: false, field: "taxId" });
    expect(await exportLedes({ ...ask, clientCode: "" })).toMatchObject({ ok: false, field: "clientCode" });
    expect(await exportLedes({ ...ask, matterCode: "a|b" })).toMatchObject({ ok: false, field: "matterCode" });
    const file = await exportLedes(ask);
    if (!file.ok) throw new Error(file.message);
    expect(file.name).toBe(`${made.number}.txt`);
    const [, , fee, expense, ...rest] = file.content.trimEnd().split("\r\n");
    const day = today.replace(/-/g, "");
    expect(fee).toBe(`${day}|${made.number}|BELL-01|${FIRST_MATTER}|430.00|${day}|${day}|Professional services, Bellhaven contract dispute|1|F|1.00||400.00|${day}|L120||A103|${sam.slice(-12).toUpperCase()}|Drafted / the reply|12-3456789|400.00|Reyes, Sam||7731[]`);
    expect(expense).toContain("|2|E|2.00||30.00|");
    expect(rest).toEqual([]);
    expect(await lastAudit()).toBe(`Exported ${made.number} as a LEDES file`);
    // Kept: an attorney exports the next one without the tax ID being asked for.
    as("sam");
    expect(await setup(made.id)).toMatchObject({ taxId: "12-3456789", clientCode: "BELL-01", matterCode: "7731" });
    const kept = { taxId: "12-3456789", clientCode: "BELL-01", matterCode: "7731" };
    expect(file.now).toEqual(kept);
    expect(await exportLedes({ ...ask, taxId: null, was: kept })).toMatchObject({ ok: true, now: kept });
  });

  it("never undoes what someone changed since the page was opened", async () => {
    const made = await invoice(contractDispute, [{ kind: "flat_fee", quantity: 1, rate_cents: 5000, description: "Filing" }]);
    const old = { taxId: "12-3456789", clientCode: "BELL-01", matterCode: "7731" };
    const ask = { invoiceId: made.id, clientCode: "BELL-01", matterCode: "7731", was: old };
    as("dana");
    // Another owner's page corrects the tax ID: an attorney's file has the new one, and an owner's old page is told.
    expect(await exportLedes({ ...ask, taxId: "98-7654321" })).toMatchObject({ ok: true });
    as("sam");
    const file = await exportLedes({ ...ask, taxId: null });
    expect(file.ok && file.content).toContain("|98-7654321|");
    as("dana");
    const now = { ...old, taxId: "98-7654321" };
    expect(await exportLedes({ ...ask, taxId: "12-3456789" })).toEqual({ ok: false, message: expect.stringContaining("Someone changed these"), now });
    // The same of a code, whoever has the old page.
    expect(await exportLedes({ ...ask, taxId: "12-3456789", clientCode: "BELL-02", was: now })).toMatchObject({ ok: true });
    as("sam");
    expect(await exportLedes({ ...ask, taxId: null })).toMatchObject({ ok: false, now: { ...old, clientCode: "BELL-02" } });
    expect(await setup(made.id)).toMatchObject({ ...old, clientCode: "BELL-02" });
    as("dana");
    expect(await exportLedes({ ...ask, taxId: "12-3456789", was: { ...old, clientCode: "BELL-02" } })).toMatchObject({ ok: true });
  });

  it("knows the client's code from their other matters, and not to someone who can't open those", async () => {
    const lease = await invoice(leaseRenewal, [{ kind: "flat_fee", quantity: 1, rate_cents: 5000, description: "Lease" }]);
    as("dana");
    expect(await setup(lease.id)).toMatchObject({ clientCode: "BELL-01", matterCode: null });
    as("sam");
    expect(await setup(lease.id)).toBeNull();
    expect(await exportLedes({ invoiceId: lease.id, taxId: null, clientCode: "X", matterCode: "", was: { taxId: null, clientCode: null, matterCode: null } })).toMatchObject({ ok: false });
  });
});
