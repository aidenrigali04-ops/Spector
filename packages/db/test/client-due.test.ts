import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5b: what a client owes, on the Clients list's view (20261228001558). Dana owns the firm, Sam is an attorney
 * who can't open the client's lease, and Priya is a paralegal. Synthetic names.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const MANY = 250;

let pg: TestPg;
let db: SpectorDb;
let client: string;
let dispute: string;
let lease: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const owes = async (who: string) => {
  const r = (await run<{ overdue: unknown; due: unknown }>(who, "select overdue_invoices as overdue, due_cents as due from public.client_index where id = $1", [client])).rows[0]!;
  return [Number(r.overdue), Number(r.due)];
};
let keys = 0;
const invoice = async (matter: string, cents: number, terms: string) => {
  const d = (await run<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [matter])).rows[0]!;
  await run(dana, "select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
    d.id, d.version, JSON.stringify({ terms }), JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Filing" }]),
  ]);
  const finalize = () => run(dana, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, `00000000-0000-4000-8000-${String(8000 + ++keys).padStart(12, "0")}`]);
  return { id: d.id, finalize };
};
const daysOn = (n: number) => pg.query("update public.billing_settings set clock_offset_seconds = clock_offset_seconds + $2 * 86400 where workspace_id = $1", [firm, n]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  client = await one("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Oxbow Ferry Company', 'client', $2) returning id::text as v", [firm, dana]);
  const matter = (name: string, access: string) =>
    one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4::public.matter_access, $5, $5) returning id::text as v", [firm, client, name, access, dana]);
  [dispute, lease] = [await matter("Oxbow dispute", "open"), await matter("Oxbow lease", "team")];
}, 180_000);

describe("what a client owes", () => {
  it("is what is due on their open invoices that the reader can open, and how many are overdue", async () => {
    expect(await owes(dana)).toEqual([0, 0]);
    const filing = await invoice(dispute, 25_000, "net_15");
    const leaseWork = await invoice(lease, 10_000, "net_60");
    // A draft isn't owed.
    expect(await owes(dana)).toEqual([0, 0]);
    await filing.finalize();
    await leaseWork.finalize();
    expect([await owes(dana), await owes(sam), await owes(priya)]).toEqual([[0, 35_000], [0, 25_000], [0, 0]]);
    await daysOn(16);
    expect([await owes(dana), await owes(sam), await owes(priya)]).toEqual([[1, 35_000], [1, 25_000], [0, 0]]);
    const today = await one<string>("select private.billing_today($1)::text as v", [firm]);
    const pay = (id: string, cents: number) =>
      run(dana, "select public.payment_record($1, $2, $3::jsonb)", [id, `00000000-0000-4000-8000-${String(8500 + ++keys).padStart(12, "0")}`, JSON.stringify({ method: "check", amount_cents: cents, destination: "operating", received_on: today })]);
    await pay(filing.id, 5_000);
    expect(await owes(dana)).toEqual([1, 30_000]);
    await pay(filing.id, 20_000);
    expect(await owes(dana)).toEqual([0, 10_000]);
    await run(dana, "select public.invoice_void($1, 'Entered twice')", [leaseWork.id]);
    expect(await owes(dana)).toEqual([0, 0]);
  });
});

describe("with a few hundred clients, after an import Postgres hasn't counted yet", () => {
  const LIST = `select count(*) from public.client_index where workspace_id = '${firm}' and (overdue_tasks > 0 or unanswered_emails > 0 or stalled_matters > 0`;
  const without = `${LIST})`;
  const withDue = `${LIST} or overdue_invoices > 0)`;
  const blocks = (sql: string) =>
    db.asMember(dana, async (q) => {
      let read = 0;
      for (let i = 0; i < 2; i++) {
        const { rows } = await q.query<{ "QUERY PLAN": { Plan: Record<string, number> }[] | string }>(`explain (analyze, buffers, format json) ${sql}`);
        const plan = rows[0]!["QUERY PLAN"];
        const top = (typeof plan === "string" ? (JSON.parse(plan) as { Plan: Record<string, number> }[]) : plan)[0]!.Plan;
        read = top["Shared Hit Blocks"]! + top["Shared Read Blocks"]!;
      }
      return read;
    });

  beforeAll(async () => {
    await pg.query("analyze");
    await pg.query("insert into public.clients (workspace_id, kind, name, status, created_by) select $1, 'organization', 'Kittiwake' || i, 'client', $2 from generate_series(1, $3::int) i", [firm, dana, MANY]);
    await pg.query("insert into public.matters (workspace_id, client_id, name, access, created_by) select $1, c.id, 'Matter ' || c.name, 'open', $2 from public.clients c where c.name like 'Kittiwake%'", [firm, dana]);
    // Four invoices a client, written as a restore writes them: one is open, and one in five of those is overdue.
    await pg.exec("set session_replication_role = replica");
    await pg.query(
      `insert into public.invoices (workspace_id, client_id, matter_id, status, subtotal_cents, total_cents, amount_due_cents, amount_paid_cents, issued_on, due_on, number, number_year, number_sequence, created_by, finalized_at)
       select $1, m.client_id, m.id, case when n = 1 then 'open' else 'paid' end::public.invoice_status, 10000, 10000, case when n = 1 then 10000 else 0 end, case when n = 1 then 0 else 10000 end,
              current_date - 40, current_date + case when m.k % 5 = 0 then -10 else 400 end, 'K-' || m.k || '-' || n, 2020, m.k * 10 + n, $2, now()
       from (select id, client_id, row_number() over (order by id) as k from public.matters where name like 'Matter Kittiwake%') m, generate_series(1, 4) n`, [firm, dana]);
    await pg.exec("set session_replication_role = origin");
  }, 180_000);

  it("Needs attention finds the overdue ones, for not much more than it read before", async () => {
    const ours = async (sql: string) => Number((await run<{ n: unknown }>(dana, `${sql.replace("count(*)", "count(*) as n")} and name like 'Kittiwake%'`)).rows[0]!.n);
    const found = (await ours(withDue)) - (await ours(without));
    expect(found).toBe(MANY / 5);
    const before = [await blocks(without), await blocks(withDue)] as const;
    await pg.query("analyze");
    const counted = [await blocks(without), await blocks(withDue)] as const;
    // About ten blocks a client: the firm's day, and one step into the index of open invoices.
    for (const [had, has] of [before, counted]) expect(has - had, `${had} blocks, and ${has} with the invoices`).toBeLessThan(MANY * 20);
  });
});
