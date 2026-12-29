import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5b: billing's exports. Dana owns the firm, Sam is an attorney on the contract dispute, Priya is a
 * paralegal on the lease, and Bea does the billing and is on neither Ridgeway nor the lease.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b522f";
const outsider = "5eed0000-0000-4000-8000-00000000588f";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;

let pg: TestPg;
let db: SpectorDb;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
let keys = 0;
const invoice = async (matter: string, finalize = true) => {
  const d = (await run<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [matter])).rows[0]!;
  await run(dana, "select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
    d.id,
    d.version,
    JSON.stringify({ terms: "net_30" }),
    JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: 25000, description: "Filing" }]),
  ]);
  if (finalize) {
    await run(dana, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, `00000000-0000-4000-8000-${String(6000 + ++keys).padStart(12, "0")}`]);
  }
  return d.id;
};
const record = (who: string, object: string, format = "csv", n = 3) => run(who, "select public.record_export($1, $2, $3, $4)", [firmId, object, format, n]);
const ledes = (who: string, id: string, client: string | null = "BELL-01", matter: string | null = "7731") => run(who, "select public.invoice_ledes_export($1, $2, $3)", [id, client, matter]);
const lines = async () =>
  (await pg.query<{ action: string; summary: string; matter_id: string | null; detail: object }>("select action, summary, matter_id::text, detail from public.audit_events where action like '%.exported' order by id")).rows;
const codes = async (who: string, matter: string) =>
  (await run<{ client: string | null; matter: string | null }>(who, "select ledes_client_code as client, ledes_matter_code as matter from public.matter_billing where matter_id = $1", [matter])).rows;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea6@example.com");
  await createUser(pg, outsider, "outsider6@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
});

describe("an export's line in the audit log", () => {
  it("says how many of what, and to which format", async () => {
    await pg.exec("delete from public.record_exports");
    const before = (await lines()).length;
    await record(bea, "invoice", "xlsx", 12);
    await record(bea, "payment", "csv", 1);
    await record(priya, "time", "csv", 1);
    await record(priya, "time", "csv", 40);
    await record(priya, "expense", "xlsx", 2);
    expect((await lines()).slice(before).map((l) => [l.action, l.summary, l.matter_id])).toEqual([
      ["invoices.exported", "Exported 12 invoices to Excel", null],
      ["payments.exported", "Exported 1 payment to CSV", null],
      ["time.exported", "Exported 1 time entry to CSV", null],
      ["time.exported", "Exported 40 time entries to CSV", null],
      ["expenses.exported", "Exported 2 expenses to Excel", null],
    ]);
  });

  it("isn't written for someone who can't see billing, someone outside the firm, or a LEDES file without its invoice", async () => {
    expect([
      await codeOf(record(priya, "invoice")),
      await codeOf(record(priya, "payment")),
      await codeOf(record(outsider, "time")),
      await codeOf(record(dana, "invoice", "ledes", 1)),
      await codeOf(record(dana, "agreement")),
    ]).toEqual(["42501", "42501", "42501", "23514", "23514"]);
  });
});

describe("a LEDES file", () => {
  it("keeps the matter's codes, and is recorded on its matter", async () => {
    const id = await invoice(dispute);
    await ledes(sam, id);
    expect(await codes(dana, dispute)).toEqual([{ client: "BELL-01", matter: "7731" }]);
    // The client gives no matter numbers after all.
    await ledes(bea, id, " BELL-02 ", "");
    expect(await codes(sam, dispute)).toEqual([{ client: "BELL-02", matter: null }]);
    const number = (await pg.query<{ number: string }>("select number from public.invoices where id = $1", [id])).rows[0]!.number;
    expect((await lines()).at(-1)).toEqual({ action: "invoice.exported", summary: `Exported ${number} as a LEDES file`, matter_id: dispute, detail: { format: "ledes" } });
  });

  it("is only of an issued invoice, and only for someone who can open it", async () => {
    const draft = await invoice(dispute, false);
    const walled = await invoice(lease);
    const gone = await invoice(dispute);
    await run(dana, "select public.invoice_void($1, 'Entered twice')", [gone]);
    const said = (await lines()).length;
    expect([
      await codeOf(ledes(dana, draft)),
      await codeOf(ledes(dana, gone)),
      await codeOf(ledes(bea, walled)),
      await codeOf(ledes(sam, walled)),
      await codeOf(ledes(priya, walled)),
      await codeOf(ledes(outsider, walled)),
    ]).toEqual(["23514", "23514", "23503", "23503", "23503", "23503"]);
    expect((await lines()).length).toBe(said);
    await ledes(dana, walled, "LEASE", "L-9");
    expect([(await codes(dana, lease)).length, (await codes(bea, lease)).length, (await codes(priya, lease)).length, (await codes(outsider, lease)).length]).toEqual([1, 0, 0, 0]);
  });

  it("is made with the codes as they are by someone who can only view the matter, who doesn't change them", async () => {
    const id = await invoice(lease);
    await ledes(dana, id, "LEASE", "L-9");
    await pg.query("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by) values ($1, $2, $3, 'viewer', $4)", [firmId, sam, lease, dana]);
    const said = (await lines()).length;
    expect(await codeOf(ledes(sam, id, "LEASE", "L-9"))).toBe("ok");
    expect((await lines()).length).toBe(said + 1);
    await expect(ledes(sam, id, "OTHER", "L-9")).rejects.toMatchObject({ code: "42501", hint: "view_only" });
    expect(await codes(dana, lease)).toEqual([{ client: "LEASE", matter: "L-9" }]);
    expect((await lines()).length).toBe(said + 1);
    await pg.query("delete from public.access_grants where grantee_id = $1", [sam]);
  });

  it("refuses codes the format can't hold", async () => {
    const id = await invoice(dispute);
    for (const bad of ["A|B", "A[1]", "Café", "x".repeat(21)]) {
      expect(await codeOf(ledes(dana, id, bad))).toBe("23514");
      expect(await codeOf(ledes(dana, id, "BELL-01", bad))).toBe("23514");
    }
  });

  it("can't be written around the function", async () => {
    expect(await codeOf(run(dana, "insert into public.matter_billing (matter_id, workspace_id) values ($1, $2)", [SEED.matters.ridgewayAcquisition, firmId]))).toBe("42501");
    expect(await codeOf(run(dana, "update public.matter_billing set ledes_client_code = 'X'"))).toBe("42501");
  });
});

describe("the firm's tax ID", () => {
  it("is set by an owner or an admin, as nine digits", async () => {
    const set = (who: string, value: string | null) => codeOf(run(who, "select public.billing_set_tax_id($1, $2)", [firmId, value]));
    expect([await set(dana, "12-3456789"), await set(bea, "12-3456789"), await set(sam, "98-7654321"), await set(outsider, "98-7654321"), await set(dana, "123456789"), await set(dana, null)]).toEqual([
      "ok",
      "SP403",
      "SP403",
      "SP403",
      "23514",
      "23514",
    ]);
    const seen = async (who: string) => (await run<{ tax_id: string }>(who, "select tax_id from public.billing_settings where workspace_id = $1", [firmId])).rows.map((r) => r.tax_id);
    expect([await seen(sam), await seen(priya), await seen(outsider)]).toEqual([["12-3456789"], [], []]);
  });
});
