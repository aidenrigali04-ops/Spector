import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src/seed-ids";
import { allowSeveralFirms, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5d: the firm's expense types and flat fees. Who changes them, what a type in use does when it is removed,
 * and that nothing recorded before changes. Dana owns the firm, Sam is an attorney, Bea does its billing, Priya is a paralegal.
 */
const { dana, sam, priya } = SEED.people;
const bea = "00000000-0000-4000-8000-0000000156a7";
const outsider = "00000000-0000-4000-8000-0000000156a8";
const { firmId } = SEED;
const dispute = SEED.matters.contractDispute;

let pg: TestPg;
let db: ReturnType<typeof testSpectorDb>;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    const e = err as { code?: string; message?: string };
    return `${e.code}: ${e.message}`;
  }
};
const saveType = async (who: string, name: string, code = "E124", key: string | null = null) =>
  (await run<{ k: string }>(who, "select public.expense_type_save($1, $2, $3, $4) as k", [firmId, key, name, code])).rows[0]!.k;
const removeType = async (who: string, key: string) => (await run<{ kept: boolean }>(who, "select public.expense_type_remove($1, $2) as kept", [firmId, key])).rows[0]!.kept;
const types = async (who: string = dana) => (await run<{ key: string; name: string; code: string; gone: boolean }>(who, "select key, name, ledes_code as code, archived_at is not null as gone from public.expense_types where workspace_id = $1 order by name", [firmId])).rows;
const spend = async (type: string | null, id: string | null = null, version: number | null = null) =>
  (
    await run<{ id: string; type: string; version: number }>(sam, "select id::text, expense_type as type, version from public.expense_save($1, $2, $3::jsonb)", [
      id,
      version,
      JSON.stringify({ ...(id ? {} : { matter_id: dispute, description: "Spent", unit_cents: 100_00 }), ...(type === null ? {} : { expense_type: type }) }),
    ])
  ).rows[0]!;
const saveFee = async (who: string, name: string, cents: number | null, words = "", id: string | null = null) =>
  (await run<{ id: string }>(who, "select public.billing_item_save($1, $2, $3, $4, $5)::text as id", [firmId, id, name, words, cents])).rows[0]!.id;
const fees = async (who: string) => (await run<{ name: string; words: string; cents: number }>(who, "select name, description as words, price_cents::int as cents from public.billing_items order by name")).rows;
const audits = async () => (await pg.query<{ summary: string }>("select summary from public.audit_events where workspace_id = $1 and action ~ '^billing[.](expense_type|flat_fee)_' order by at, id", [firmId])).rows.map((r) => r.summary);

beforeAll(async () => {
  pg = await createTestDb();
  await allowSeveralFirms(pg);
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea-lists@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await createUser(pg, outsider, "outside-lists@example.com");
  await pg.query("delete from public.billing_items where workspace_id = $1", [firmId]);
});

describe("expense types", () => {
  it("every firm starts with the seven, a new one included, and anyone at it reads them", async () => {
    const seven = ["Copies", "Courier", "Court reporter", "Expert", "Filing fee", "Other", "Travel"];
    expect((await types(priya)).map((t) => t.name)).toEqual(seven);
    expect(await run(outsider, "select 1 from public.expense_types where workspace_id = $1", [firmId]).then((r) => r.rows)).toEqual([]);
    const fresh = (await pg.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'New firm', $1) returning id::text", [outsider])).rows[0]!.id;
    expect((await pg.query<{ n: number }>("select count(*)::int as n from public.expense_types where workspace_id = $1", [fresh])).rows[0]!.n).toBe(7);
  });

  it("are an owner's or an admin's to change", async () => {
    for (const who of [sam, bea, priya, outsider]) {
      expect(await refusal(saveType(who, "Mileage"))).toMatch(/^SP403/);
      expect(await refusal(removeType(who, "copies"))).toMatch(/^SP403/);
    }
    expect(await refusal(run(dana, "insert into public.expense_types (workspace_id, key, name) values ($1, 'mine', 'Mine')", [firmId]))).toMatch(/^42501/);
  });

  it("are added, renamed and given a LEDES code, each once by name", async () => {
    const key = await saveType(dana, "  Mileage ", "E109");
    expect(await types()).toContainEqual({ key, name: "Mileage", code: "E109", gone: false });
    expect(await refusal(saveType(dana, "mileage"))).toMatch(/^23505/);
    expect(await refusal(saveType(dana, "MILEAGE", "E101", "copies"))).toMatch(/^23505/);
    expect(await refusal(saveType(dana, " "))).toMatch(/^23514/);
    expect(await refusal(saveType(dana, "x".repeat(61)))).toMatch(/^23514/);
    for (const code of ["E100", "E125", "A101", "E1010"]) expect(await refusal(saveType(dana, "Parking", code))).toMatch(/^23514/);
    expect(await refusal(saveType(dana, "Parking", "E110", "nothing"))).toMatch(/^23503/);
    // Its own name in other letters, and the same again, which writes nothing.
    expect(await saveType(dana, "Mileage (car)", "E109", key)).toBe(key);
    const before = await audits();
    await saveType(dana, "Mileage (car)", "E109", key);
    expect(await audits()).toEqual(before);
    expect(before).toEqual(["Added the expense type Mileage", "Renamed the expense type Mileage to Mileage (car)"]);
    expect(await removeType(dana, key)).toBe(false);
    expect((await types()).map((t) => t.key)).not.toContain(key);
  });

  it("one in use is kept for its expenses, out of the choices, and comes back by its name", async () => {
    const key = await saveType(dana, "Parking", "E109");
    const spent = await spend(key);
    expect(await removeType(dana, key)).toBe(true);
    expect(await types()).toContainEqual({ key, name: "Parking", code: "E109", gone: true });
    // Nothing new takes it. The expense that has it can still be changed, and keeps it.
    expect(await refusal(spend(key))).toMatch(/^23514/);
    const again = await spend(key, spent.id, spent.version);
    expect(again.type).toBe(key);
    const other = await spend("other", spent.id, again.version);
    expect(await refusal(spend(key, spent.id, other.version))).toMatch(/^23514/);
    expect(await refusal(removeType(dana, key))).toMatch(/^23503/);
    expect(await saveType(dana, "parking", "E110")).toBe(key);
    expect(await types()).toContainEqual({ key, name: "parking", code: "E110", gone: false });
    expect((await audits()).slice(-2)).toEqual(["Removed the expense type Parking", "Brought back the expense type parking"]);
  });

  it("Other can be renamed and never removed, and is what an expense gets when it says nothing", async () => {
    expect(await refusal(removeType(dana, "other"))).toMatch(/^23514/);
    expect(await saveType(dana, "Everything else", "E124", "other")).toBe("other");
    expect((await spend(null)).type).toBe("other");
    expect(await refusal(spend("made_up"))).toMatch(/^23514/);
  });

  it("an issued invoice keeps the code an expense went out by, whatever happens to its type", async () => {
    const key = await saveType(dana, "Tolls", "E109");
    const spent = await spend(key);
    const codes = async (id: string) => (await run<{ code: string | null }>(dana, "select expense_code as code from public.invoice_lines where invoice_id = $1 order by position", [id])).rows.map((r) => r.code);
    const d = (await run<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [dispute])).rows[0]!;
    const lines = [
      { kind: "expense", quantity: 1, rate_cents: 10000, description: "Tolls", expense_id: spent.id },
      { kind: "expense", quantity: 1, rate_cents: 500, description: "Typed in" },
    ];
    await run(dana, "select public.invoice_save_draft($1, $2, '{}'::jsonb, $3::jsonb)", [d.id, d.version, JSON.stringify(lines)]);
    expect(await codes(d.id)).toEqual([null, null]);
    // Until it is issued it follows the type.
    await saveType(dana, "Tolls", "E110", key);
    await run(dana, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
    expect(await codes(d.id)).toEqual(["E110", null]);
    await saveType(dana, "Tolls", "E123", key);
    expect(await removeType(dana, key)).toBe(true);
    expect(await codes(d.id)).toEqual(["E110", null]);
  });

  it("a firm that is deleted takes its types and expenses with it", async () => {
    const [{ id: ws }] = (await pg.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Leaving', $1) returning id::text", [outsider])).rows as [{ id: string }];
    const client = (await pg.query<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'A client', $2) returning id::text", [ws, outsider])).rows[0]!.id;
    const matter = (await pg.query<{ id: string }>("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'A matter', $3) returning id::text", [ws, client, outsider])).rows[0]!.id;
    await pg.query(
      "insert into public.expenses (workspace_id, matter_id, client_id, spent_by, incurred_on, expense_type, description, unit_cents, created_by) values ($1, $2, $3, $4, '2026-12-01', 'copies', 'Copies', 100, $4)",
      [ws, matter, client, outsider],
    );
    // The audit log keeps a real firm from being deleted, so it is set aside here: what's asked is whether the types would.
    await pg.exec(`set session_replication_role = replica; delete from public.audit_events where workspace_id = '${ws}'; set session_replication_role = origin`);
    await pg.query("delete from public.workspaces where id = $1", [ws]);
    expect((await pg.query("select 1 from public.expense_types where workspace_id = $1", [ws])).rows).toEqual([]);
  });
});

describe("flat fees", () => {
  it("are read by whoever sees billing and changed by owners and admins", async () => {
    const id = await saveFee(dana, " Demand letter ", 750_00, "Draft and send one demand letter");
    await saveFee(dana, "LLC formation", 1200_00);
    const both = [
      { name: "Demand letter", words: "Draft and send one demand letter", cents: 750_00 },
      // With no words of its own, the invoice says the name.
      { name: "LLC formation", words: "LLC formation", cents: 1200_00 },
    ];
    expect(await fees(dana)).toEqual(both);
    expect(await fees(bea)).toEqual(both);
    expect(await fees(sam)).toEqual(both);
    expect(await fees(priya)).toEqual([]);
    expect(await fees(outsider)).toEqual([]);
    for (const who of [bea, sam, priya, outsider]) {
      expect(await refusal(saveFee(who, "Mine", 1))).toMatch(/^SP403/);
      expect(await refusal(run(who, "select public.billing_item_remove($1, $2)", [firmId, id]))).toMatch(/^SP403/);
    }
  });

  it("each has a name of its own and a price", async () => {
    expect(await refusal(saveFee(dana, "demand LETTER", 1))).toMatch(/^23505/);
    expect(await refusal(saveFee(dana, "", 1))).toMatch(/^23514/);
    expect(await refusal(saveFee(dana, "Free", null))).toMatch(/^23514/);
    expect(await refusal(saveFee(dana, "Refund", -1))).toMatch(/^23514/);
    expect(await refusal(saveFee(dana, "Gone", 1, "", "00000000-0000-4000-8000-00000000dead"))).toMatch(/^23503/);
  });

  it("changing or removing one says so in the audit log", async () => {
    const id = (await pg.query<{ id: string }>("select id::text from public.billing_items where name = 'Demand letter'")).rows[0]!.id;
    await saveFee(dana, "Demand letter", 800_00, "Draft and send one demand letter", id);
    await saveFee(dana, "Demand letter", 800_00, "Draft and send one demand letter", id);
    await run(dana, "select public.billing_item_remove($1, $2)", [firmId, id]);
    expect((await fees(dana)).map((f) => f.name)).toEqual(["LLC formation"]);
    expect(await refusal(run(dana, "select public.billing_item_remove($1, $2)", [firmId, id]))).toMatch(/^23503/);
    expect((await audits()).filter((s) => /flat fee/.test(s))).toEqual(["Added the flat fee Demand letter", "Added the flat fee LLC formation", "Changed the flat fee Demand letter", "Removed the flat fee Demand letter"]);
  });
});
