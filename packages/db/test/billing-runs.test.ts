import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5a: billing runs. Dana owns the firm, Sam is an attorney on the contract dispute and Ridgeway (walled),
 * Priya is a paralegal, Bea does the billing and is on neither Ridgeway nor the lease. The clock is stopped at Mar 10, 2026.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b511f";
const outsider = "5eed0000-0000-4000-8000-00000000577f";
const otherFirm = "5eed0000-0000-4000-8000-0000000f5273";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const ridgeway = SEED.matters.ridgewayAcquisition;
const THROUGH = "2026-02-28";

let pg: TestPg;
let db: SpectorDb;

interface Candidate {
  matter_id: string;
  items: number;
  minutes: number;
  time_cents: number;
  expense_cents: number;
  oldest: string;
  draft_id: string | null;
  fee_terms: string | null;
}
interface Line {
  kind: string;
  description: string;
  amount_cents: number;
  no_charge: boolean;
  time_entry_id: string | null;
  expense_id: string | null;
}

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
const newKey = () => `00000000-0000-4000-8000-${String(5000 + ++keys).padStart(12, "0")}`;
const candidates = async (who: string, through = THROUGH) =>
  (
    await run<Candidate>(
      who,
      `select matter_id::text, items, minutes::int, time_cents::int, expense_cents::int, oldest::text, draft_id::text, fee_terms
       from public.billing_run_candidates($1, $2)`,
      [firmId, through],
    )
  ).rows;
const startRun = async (who: string, matters: string[], key = newKey(), through = THROUGH) =>
  (await run<{ id: string }>(who, "select public.billing_run_create($1, $2, $3, $4::uuid[])::text as id", [firmId, key, through, matters])).rows[0]!.id;
const madeBy = async (id: string) =>
  (
    await pg.query<{ id: string; matter_id: string; status: string; total: number }>(
      "select id::text, matter_id::text, status::text, total_cents::int as total from public.invoices where billing_run_id = $1 order by matter_id",
      [id],
    )
  ).rows;
const linesOf = async (invoice: string) =>
  (
    await pg.query<Line>(
      "select kind::text, description, amount_cents::int, no_charge, time_entry_id::text, expense_id::text from public.invoice_lines where invoice_id = $1 order by position",
      [invoice],
    )
  ).rows;
const time = async (matter: string, day: string, narrative: string, more: { minutes?: number; billable?: string; rate?: number } = {}) =>
  (
    await run<{ id: string }>(dana, "select id::text from public.time_entry_save(null, null, $1::jsonb)", [
      JSON.stringify({ matter_id: matter, work_date: day, narrative, minutes: more.minutes ?? 60, rate_cents: more.rate ?? 40000, billable: more.billable ?? "billable" }),
    ])
  ).rows[0]!.id;
const expense = async (matter: string, day: string, description: string, cents: number, billable = true) =>
  (
    await run<{ id: string }>(dana, "select id::text from public.expense_save(null, null, $1::jsonb)", [
      JSON.stringify({ matter_id: matter, incurred_on: day, description, quantity: 1, unit_cents: cents, expense_type: "filing_fee", billable }),
    ])
  ).rows[0]!.id;
const terms = (matter: string, value: string | null) => pg.query("update public.matters set fee_terms = $2::public.fee_terms where id = $1", [matter, value]);
const reset = async () => {
  await pg.exec("delete from public.invoices where status = 'draft'; delete from public.time_entries e where not exists (select 1 from public.invoice_lines l where l.time_entry_id = e.id);");
  await pg.exec("delete from public.expenses x where not exists (select 1 from public.invoice_lines l where l.expense_id = x.id);");
  for (const m of [dispute, lease, ridgeway]) await terms(m, "hourly");
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea5@example.com");
  await createUser(pg, outsider, "outsider5@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  await pg.exec("delete from public.timers; delete from public.time_entries; delete from public.expenses;");
  await pg.query(
    "update public.billing_settings set clock_offset_seconds = extract(epoch from ('2026-03-10T15:00:00Z'::timestamptz - now()))::bigint where workspace_id = $1",
    [firmId],
  );
});

describe("what a run could bill", () => {
  beforeAll(reset);

  it("adds up each matter's unbilled work up to the day, and leaves out the rest", async () => {
    await time(dispute, "2026-02-03", "Reviewed the reply", { minutes: 90 });
    await time(dispute, "2026-02-28", "Call, no charge", { billable: "no_charge" });
    await time(dispute, "2026-02-10", "Firm admin", { billable: "non_billable" });
    await time(dispute, "2026-03-01", "March work");
    await expense(dispute, "2026-02-05", "Courier", 4500);
    await expense(dispute, "2026-02-05", "Lunch", 2000, false);
    await time(ridgeway, "2026-01-15", "Diligence", { minutes: 30 });
    const mine = await candidates(dana);
    expect(mine.find((c) => c.matter_id === dispute)).toMatchObject({ items: 3, minutes: 150, time_cents: 60000, expense_cents: 4500, oldest: "2026-02-03", draft_id: null });
    expect(mine.map((c) => c.matter_id).sort()).toEqual([dispute, ridgeway].sort());
    // Through March, its later work counts too.
    expect((await candidates(dana, "2026-03-10")).find((c) => c.matter_id === dispute)).toMatchObject({ items: 4, time_cents: 100000 });
  });

  it("shows nobody a matter they can't open, or anything without billing", async () => {
    expect((await candidates(bea)).map((c) => c.matter_id)).toEqual([dispute]);
    expect(await candidates(priya)).toEqual([]);
    expect(await candidates(outsider)).toEqual([]);
  });

  it("counts only expenses where the matter isn't billed by the hour", async () => {
    await terms(dispute, "flat_fee");
    expect((await candidates(dana)).find((c) => c.matter_id === dispute)).toMatchObject({ items: 1, minutes: 0, time_cents: 0, expense_cents: 4500 });
    await terms(dispute, null);
    expect((await candidates(dana)).find((c) => c.matter_id === dispute)).toMatchObject({ items: 3 });
  });

  it("names the draft a matter already has", async () => {
    const draft = (await run<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [dispute])).rows[0]!.id;
    expect((await candidates(dana)).find((c) => c.matter_id === dispute)!.draft_id).toBe(draft);
  });
});

describe("making the drafts", () => {
  it("makes one draft a matter with its work up to the day, once per key", async () => {
    await reset();
    const t = await time(dispute, "2026-02-03", "Reviewed the reply", { minutes: 90 });
    await time(dispute, "2026-02-28", "Call, no charge", { billable: "no_charge" });
    await time(dispute, "2026-03-01", "March work");
    const x = await expense(dispute, "2026-02-05", "Courier", 4500);
    await time(lease, "2026-02-04", "Lease call");
    const key = newKey();
    const id = await startRun(dana, [lease, dispute, dispute], key);
    expect(await startRun(dana, [lease, dispute], key)).toBe(id);
    const made = await madeBy(id);
    expect(made).toHaveLength(2);
    const d = made.find((i) => i.matter_id === dispute)!;
    expect(d).toMatchObject({ status: "draft", total: 64500 });
    expect(await linesOf(d.id)).toEqual([
      { kind: "time", description: "Reviewed the reply", amount_cents: 60000, no_charge: false, time_entry_id: t, expense_id: null },
      expect.objectContaining({ kind: "time", description: "Call, no charge", amount_cents: 0, no_charge: true }),
      { kind: "expense", description: "Courier", amount_cents: 4500, no_charge: false, time_entry_id: null, expense_id: x },
    ]);
    // Nothing is left up to that day, so a second run has nothing to make.
    expect(await candidates(dana)).toEqual([]);
    expect(await codeOf(startRun(dana, [lease, dispute]))).toBe("23514");
    // Another person can't pick up the first one's key.
    expect(await codeOf(startRun(bea, [dispute], key))).toBe("23514");
  });

  it("leaves out a matter with nothing left, and bills a voided invoice's work again", async () => {
    await reset();
    await time(dispute, "2026-02-03", "Reviewed the reply");
    const first = (await madeBy(await startRun(dana, [dispute, lease])))[0]!;
    expect(first.matter_id).toBe(dispute);
    await run(dana, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [first.id, newKey()]);
    await run(dana, "select public.invoice_void($1, 'Wrong month')", [first.id]);
    expect((await candidates(dana)).map((c) => c.matter_id)).toEqual([dispute]);
    expect(await madeBy(await startRun(dana, [dispute]))).toHaveLength(1);
  });

  it("bills only expenses on a flat fee, and time again once the matter is hourly", async () => {
    await reset();
    await time(lease, "2026-02-03", "Flat fee work");
    await expense(lease, "2026-02-04", "Recording fee", 7500);
    await terms(lease, "flat_fee");
    const made = await madeBy(await startRun(dana, [lease]));
    expect(made).toMatchObject([{ total: 7500 }]);
    expect((await linesOf(made[0]!.id)).map((l) => l.kind)).toEqual(["expense"]);
    await terms(lease, "hourly");
    expect((await candidates(dana)).find((c) => c.matter_id === lease)).toMatchObject({ items: 1, time_cents: 40000, expense_cents: 0 });
  });

  it("keeps who did the work after they leave the firm, and its task and activity codes", async () => {
    await reset();
    const leaver = "5eed0000-0000-4000-8000-00000000571a";
    await createUser(pg, leaver, "leaver5@example.com");
    await pg.query("update public.profiles set display_name = 'Lena Ortiz' where id = $1", [leaver]);
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, leaver]);
    await pg.query(
      `insert into public.time_entries (workspace_id, client_id, matter_id, timekeeper_id, work_date, minutes, rate_cents, narrative, task_code, activity_code, created_by)
       select $1, m.client_id, m.id, $3, '2026-02-03', 60, 40000, 'Drafted the motion', 'L210', 'A103', $3 from public.matters m where m.id = $2`,
      [firmId, dispute, leaver],
    );
    await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, leaver]);
    const made = (await madeBy(await startRun(dana, [dispute])))[0]!;
    const line = async () =>
      (await pg.query("select timekeeper_id::text, timekeeper_name, task_code, activity_code, time_entry_id::text from public.invoice_lines where invoice_id = $1 and description = 'Drafted the motion'", [made.id])).rows[0];
    const before = await line();
    expect(before).toMatchObject({ timekeeper_id: leaver, timekeeper_name: "Lena Ortiz", task_code: "L210", activity_code: "A103" });
    // The editor sends no codes, so saving the draft must not lose them.
    await run(dana, "select public.invoice_save_draft($1, (select version from public.invoices where id = $1), null, $2::jsonb)", [
      made.id,
      JSON.stringify([{ kind: "time", minutes: 60, rate_cents: 40000, description: "Drafted the motion", timekeeper_id: leaver, time_entry_id: (before as { time_entry_id: string }).time_entry_id }]),
    ]);
    expect(await line()).toEqual(before);
  });

  it("puts the oldest 500 items on the draft and says how many are left", async () => {
    await reset();
    await pg.query(
      `insert into public.time_entries (workspace_id, client_id, matter_id, timekeeper_id, work_date, minutes, rate_cents, narrative, created_by)
       select $1, m.client_id, m.id, $3, '2025-01-01'::date + n % 300, 6, 10000, 'Item ' || n, $3 from public.matters m, generate_series(1, 503) n where m.id = $2`,
      [firmId, lease, dana],
    );
    const id = await startRun(dana, [lease]);
    expect(await linesOf((await madeBy(id))[0]!.id)).toHaveLength(500);
    const left = (await run<{ matter_id: string; items: number }>(dana, "select matter_id::text, items from public.billing_run_left($1)", [id])).rows;
    expect(left).toEqual([{ matter_id: lease, items: 3 }]);
    expect((await candidates(dana))[0]!.oldest > "2025-10-20").toBe(true);
  });

  it("makes every draft or none, and refuses what the person can't bill", async () => {
    await reset();
    await time(dispute, "2026-02-03", "Reviewed the reply");
    await time(ridgeway, "2026-02-03", "Diligence");
    // Bea isn't on Ridgeway: the whole run is refused, and says no more than that it wasn't found.
    expect(await codeOf(startRun(bea, [dispute, ridgeway]))).toBe("23503");
    expect(await candidates(bea)).toHaveLength(1);
    expect((await pg.query("select 1 from public.invoices where status = 'draft'")).rows).toHaveLength(0);
    expect(await codeOf(startRun(priya, [dispute]))).toBe("42501");
    expect(await codeOf(startRun(outsider, [dispute]))).toBe("42501");
    expect(await codeOf(startRun(dana, [dispute], newKey(), "2026-03-11"))).toBe("23514");
    expect(await codeOf(startRun(dana, []))).toBe("23514");
  });
});

describe("who sees a run", () => {
  it("is whoever can open one of its invoices, and nobody writes to it", async () => {
    await reset();
    await time(ridgeway, "2026-02-03", "Diligence");
    const walled = await startRun(sam, [ridgeway]);
    await time(dispute, "2026-02-03", "Reviewed the reply");
    const open = await startRun(sam, [dispute]);
    const seen = async (who: string) =>
      (await run<{ id: string }>(who, "select id::text from public.billing_runs where id = any($1::uuid[])", [[walled, open]])).rows.map((r) => r.id).sort();
    expect(await seen(sam)).toEqual([walled, open].sort());
    expect(await seen(bea)).toEqual([open]);
    expect(await seen(priya)).toEqual([]);
    expect(await seen(outsider)).toEqual([]);
    expect((await run(bea, "select * from public.billing_run_left($1)", [walled])).rows).toEqual([]);
    expect(await codeOf(run(sam, "update public.billing_runs set through_date = '2026-01-01' where id = $1", [open]))).toBe("42501");
    expect(await codeOf(run(sam, "update public.invoices set billing_run_id = $2 where billing_run_id = $1", [walled, open]))).toBe("42501");
  });
});
