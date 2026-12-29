import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 2a: time, expenses and rates. Dana owns the firm, Sam is an attorney on the contract dispute (open) and
 * Ridgeway (walled: Dana and Sam), Priya is a paralegal on the lease, Bea does the billing, Stan is staff.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b111f";
const stan = "5eed0000-0000-4000-8000-00000005ea4f";
const outsider = "5eed0000-0000-4000-8000-00000000077f";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1273";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const ridgeway = SEED.matters.ridgewayAcquisition;

let pg: TestPg;
let db: SpectorDb;

interface Entry {
  id: string;
  version: number;
  timekeeper_id: string;
  matter_id: string;
  work_date: string;
  minutes: number;
  rate_cents: number;
  billable: string;
  narrative: string;
}
interface Work {
  id: string;
  kind: string;
  state: string;
  amount_cents: number;
  invoice_id: string | null;
  invoice_number: string | null;
}

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
const ENTRY = "id::text, version, timekeeper_id::text, matter_id::text, work_date::text, minutes, rate_cents::int, billable::text, narrative";
const record = (who: string, fields: object, id: string | null = null, version: number | null = null) =>
  one<Entry>(who, `select ${ENTRY} from public.time_entry_save($1, $2, $3::jsonb)`, [id, version, JSON.stringify(fields)]);
const setRate = (who: string, timekeeper: string, cents: number, from: string, scope: { client?: string; matter?: string } = {}) =>
  one<{ id: string }>(who, "select id::text from public.billing_set_rate($1, $2, $3, $4, $5, $6)", [
    firmId,
    timekeeper,
    scope.client ?? null,
    scope.matter ?? null,
    cents,
    from,
  ]);
const work = (who: string, id: string) =>
  one<Work>(who, "select id::text, kind, state, amount_cents::int, invoice_id::text, invoice_number from public.work_items where id = $1", [id]);
const draftOn = (who: string, matter: string) =>
  one<{ id: string; version: number }>(who, "select id::text, version from public.invoice_create_draft($1)", [matter]);
const saveLines = (who: string, invoice: string, lines: object[]) =>
  one<{ version: number; subtotal_cents: number }>(
    who,
    "select version, subtotal_cents::int from public.invoice_save_draft($1, (select i.version from public.invoices i where i.id = $1), null, $2::jsonb)",
    [invoice, JSON.stringify(lines)],
  );
const lineFor = (e: Entry) => ({ kind: "time", minutes: e.minutes, rate_cents: e.rate_cents, description: e.narrative, timekeeper_id: e.timekeeper_id, entry_date: e.work_date, time_entry_id: e.id });
const spend = (who: string, fields: object, id: string | null = null, version: number | null = null) =>
  one<{ id: string; version: number; receipt_path: string | null }>(
    who,
    "select id::text, version, receipt_path from public.expense_save($1, $2, $3::jsonb)",
    [id, version, JSON.stringify(fields)],
  );
const expenseLine = (x: { id: string }) => ({ kind: "expense", quantity: 1, rate_cents: 4500, description: "Courier", expense_id: x.id });
const finalize = (who: string, invoice: string, key: string) =>
  one<{ number: string }>(who, "select number from public.invoice_finalize($1, $2, (select i.version from public.invoices i where i.id = $1))", [invoice, key]);
const key = (n: number) => `00000000-0000-4000-8000-${String(900 + n).padStart(12, "0")}`;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea2@example.com");
  await createUser(pg, stan, "stan@example.com");
  await createUser(pg, outsider, "outsider2@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing'), ($1, $3, 'staff')", [firmId, bea, stan]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  await pg.query("update public.matters set lead_id = $2 where id = $1", [dispute, sam]);
  // The seeded work and rates are taken out, so each test counts its own.
  await pg.exec("delete from public.timers; delete from public.time_entries; delete from public.expenses; delete from public.billing_rates;");
  await pg.query(
    "update public.billing_settings set clock_offset_seconds = extract(epoch from ('2026-03-10T15:00:00Z'::timestamptz - now()))::bigint where workspace_id = $1",
    [firmId],
  );
});

describe("rates", () => {
  it("an admin sets a default, a client and a matter rate, each from a date; the most specific in force wins", async () => {
    const bellhaven = (await pg.query<{ id: string }>("select client_id::text as id from public.matters where id = $1", [dispute])).rows[0]!.id;
    await setRate(dana, sam, 40000, "2026-01-01");
    await setRate(dana, sam, 45000, "2026-03-01");
    await setRate(dana, sam, 42000, "2026-01-01", { client: bellhaven });
    await setRate(dana, sam, 50000, "2026-03-05", { matter: dispute });
    const rate = async (matter: string, on: string) =>
      (await pg.query<{ r: number | null }>("select private.rate_for($1, $2, $3, $4)::int as r", [firmId, sam, matter, on])).rows[0]!.r;
    expect(await rate(ridgeway, "2026-02-01")).toBe(40000); // default, before March
    expect(await rate(ridgeway, "2026-03-02")).toBe(45000); // default, from March
    expect(await rate(lease, "2026-03-02")).toBe(42000); // Bellhaven's client rate
    expect(await rate(dispute, "2026-03-04")).toBe(42000); // the matter rate isn't in force yet
    expect(await rate(dispute, "2026-03-06")).toBe(50000);
    expect(await rate(dispute, "2025-12-31")).toBeNull();
    // Setting the same rate on the same day again replaces it.
    await setRate(dana, sam, 51000, "2026-03-05", { matter: dispute });
    expect(await rate(dispute, "2026-03-06")).toBe(51000);
  });

  it("only admins and the owner set rates; billing and attorneys read them; a paralegal reads only their own", async () => {
    expect(await codeOf(setRate(sam, sam, 99999, "2026-01-01"))).toBe("42501");
    expect(await codeOf(setRate(bea, sam, 99999, "2026-01-01"))).toBe("42501");
    await setRate(dana, priya, 22500, "2026-01-01");
    const count = async (who: string) => (await one<{ n: number }>(who, "select count(*)::int as n from public.billing_rates where workspace_id = $1", [firmId])).n;
    // Sam's default twice, his Bellhaven rate, his dispute rate (replaced in place) and Priya's.
    expect(await count(bea)).toBe(5);
    expect(await count(sam)).toBe(5);
    expect(await count(priya)).toBe(1);
    expect(await count(stan)).toBe(0);
    expect(await count(outsider)).toBe(0);
    // A rate names a member of the firm, and a scope inside it.
    expect(await codeOf(setRate(dana, outsider, 10000, "2026-01-01"))).toBe("23503");
  });

  it("an admin deletes a rate", async () => {
    const r = await setRate(dana, dana, 65000, "2026-01-01");
    expect(await codeOf(run(sam, "select public.billing_delete_rate($1)", [r.id]))).toBe("42501");
    await run(dana, "select public.billing_delete_rate($1)", [r.id]);
    expect((await pg.query("select 1 from public.billing_rates where id = $1", [r.id])).rows).toHaveLength(0);
  });
});

describe("recording time", () => {
  it("a timekeeper records their own time; the rate in force on its date is kept", async () => {
    const e = await record(sam, { matter_id: dispute, minutes: 90, narrative: "Drafted the reply brief", work_date: "2026-03-09" });
    expect(e).toMatchObject({ timekeeper_id: sam, minutes: 90, rate_cents: 51000, billable: "billable", version: 1 });
    // Today on the firm's clock, when no date is given.
    const t = await record(sam, { matter_id: ridgeway, minutes: 30, narrative: "Call with the seller's counsel" });
    expect(t.work_date).toBe("2026-03-10");
    expect(t.rate_cents).toBe(45000);
    expect((await work(sam, e.id)).amount_cents).toBe(76500);
  });

  it("a paralegal records their own time, but not someone else's, and not on a matter they can't open", async () => {
    const e = await record(priya, { matter_id: lease, minutes: 42, narrative: "Assembled the lease exhibits" });
    expect(e.rate_cents).toBe(22500);
    expect(await codeOf(record(priya, { matter_id: lease, minutes: 30, timekeeper_id: sam }))).toBe("42501");
    expect(await codeOf(record(priya, { matter_id: ridgeway, minutes: 30 }))).toBe("23503");
    // A paralegal can't set a rate on their own entry.
    const r = await record(priya, { matter_id: lease, minutes: 6, rate_cents: 99900 });
    expect(r.rate_cents).toBe(22500);
  });

  it("staff record no time; the owner records anyone's", async () => {
    expect(await codeOf(record(stan, { matter_id: dispute, minutes: 30 }))).toBe("42501");
    const e = await record(dana, { matter_id: dispute, minutes: 12, timekeeper_id: sam, narrative: "Logged for Sam" });
    expect(e.timekeeper_id).toBe(sam);
    // Someone who isn't in the firm can't be the timekeeper.
    expect(await codeOf(record(dana, { matter_id: dispute, minutes: 12, timekeeper_id: outsider }))).toBe("23503");
  });

  it("an edit names the version it read; a stale one is refused", async () => {
    const e = await record(sam, { matter_id: dispute, minutes: 30, narrative: "First pass" });
    const edited = await record(sam, { narrative: "Second pass", minutes: 36 }, e.id, e.version);
    expect(edited).toMatchObject({ narrative: "Second pass", minutes: 36, version: 2 });
    expect(await codeOf(record(sam, { narrative: "Stale" }, e.id, e.version))).toBe("SP409");
    // Someone else's entry is theirs to change, or an admin's.
    expect(await codeOf(record(bea, { narrative: "Not mine" }, e.id, edited.version))).toBe("42501");
    expect(await codeOf(run(priya, "select public.time_entry_delete($1)", [e.id]))).toBe("42501");
    await run(sam, "select public.time_entry_delete($1)", [e.id]);
  });

  it("shows a paralegal the time they recorded, at what it is billed for, on the Time page's view", async () => {
    // The firm bills in tenths of an hour, which a paralegal can't read in the settings: 42 minutes at $225.00.
    const read = (who: string) => run<{ minutes: number; amount: number; state: string }>(who, "select minutes, amount_cents::int as amount, state from public.work_items where kind = 'time' and person_id = $1 order by minutes desc", [priya]);
    const hers = (await read(priya)).rows;
    expect(hers).toHaveLength((await one<{ n: number }>(priya, "select count(*)::int as n from public.time_entries")).n);
    expect(hers[0]).toMatchObject({ minutes: 42, state: "unbilled" });
    expect(hers).toEqual((await read(dana)).rows);
    expect(hers[0]!.amount).toBeGreaterThan(0);
    // The settings themselves stay closed to her.
    expect((await run(priya, "select 1 from public.billing_settings where workspace_id = $1", [firmId])).rows).toHaveLength(0);
  });

  it("each sees their own time; billing and attorneys see the matter's; nobody sees across the wall or the firm", async () => {
    const seen = async (who: string) => (await one<{ n: number }>(who, "select count(*)::int as n from public.time_entries")).n;
    const all = (await pg.query<{ n: number }>("select count(*)::int as n from public.time_entries")).rows[0]!.n;
    expect(await seen(dana)).toBe(all);
    expect(await seen(priya)).toBe(2); // her own two lease entries
    // Billing sees the matters it can open: the dispute's two, not Ridgeway (walled) or the lease (its team's).
    expect(await seen(bea)).toBe(2);
    expect(await seen(sam)).toBe(3);
    expect(await seen(stan)).toBe(0);
    expect(await seen(outsider)).toBe(0);
    // Members write nothing directly.
    expect(await codeOf(run(sam, "update public.time_entries set minutes = 1"))).toBe("42501");
    expect(await codeOf(run(sam, "insert into public.time_entries (workspace_id) values ($1)", [firmId]))).toBe("42501");
  });
});

describe("work on invoices", () => {
  it("added to a draft, work can't change; removed, it's unbilled again", async () => {
    const e = await record(sam, { matter_id: dispute, minutes: 60, narrative: "Reviewed the expert report" });
    expect((await work(sam, e.id)).state).toBe("unbilled");
    const inv = await draftOn(dana, dispute);
    const saved = await saveLines(dana, inv.id, [lineFor(e)]);
    expect(saved.subtotal_cents).toBe(51000);
    expect(await work(sam, e.id)).toMatchObject({ state: "on_draft", invoice_number: null });
    expect(await codeOf(record(sam, { minutes: 120 }, e.id, e.version))).toBe("23514");
    expect(await codeOf(run(sam, "select public.time_entry_delete($1)", [e.id]))).toBe("23514");
    // The same work can't go on a second invoice, nor twice on one.
    const other = await draftOn(dana, dispute);
    expect(await codeOf(saveLines(dana, other.id, [lineFor(e)]))).toBe("23514");
    expect(await codeOf(saveLines(dana, inv.id, [lineFor(e), lineFor(e)]))).toBe("23514");
    // Saving the draft without its line frees the work.
    await saveLines(dana, inv.id, []);
    expect((await work(sam, e.id)).state).toBe("unbilled");
    await run(dana, "select public.invoice_delete_draft($1)", [other.id]);
    await run(dana, "select public.invoice_delete_draft($1)", [inv.id]);
  });

  it("a line keeps its work through every save, and edits to the line leave the entry as worked", async () => {
    const e = await record(sam, { matter_id: dispute, minutes: 90, narrative: "Deposition prep" });
    const inv = await draftOn(dana, dispute);
    await saveLines(dana, inv.id, [lineFor(e)]);
    // Written down on the draft to an hour: the line changes, the entry doesn't.
    await saveLines(dana, inv.id, [{ ...lineFor(e), minutes: 60 }]);
    expect((await pg.query<{ m: number }>("select minutes as m from public.invoice_lines where time_entry_id = $1", [e.id])).rows[0]!.m).toBe(60);
    expect((await pg.query<{ m: number }>("select minutes as m from public.time_entries where id = $1", [e.id])).rows[0]!.m).toBe(90);
    await run(dana, "select public.invoice_delete_draft($1)", [inv.id]);
    expect((await work(sam, e.id)).state).toBe("unbilled");
  });

  it("finalized, work is billed and locked; voided, it's free to bill again", async () => {
    const e = await record(sam, { matter_id: dispute, minutes: 30, narrative: "Settlement call" });
    const inv = await draftOn(dana, dispute);
    await saveLines(dana, inv.id, [lineFor(e)]);
    const fin = await finalize(dana, inv.id, key(1));
    expect(await work(sam, e.id)).toMatchObject({ state: "billed", invoice_number: fin.number });
    expect(await codeOf(record(dana, { minutes: 6 }, e.id, e.version))).toBe("23514");
    await run(dana, "select public.invoice_void($1, 'Billed twice')", [inv.id]);
    expect((await work(sam, e.id)).state).toBe("unbilled");
    const again = await draftOn(dana, dispute);
    await saveLines(dana, again.id, [lineFor(e)]);
    expect((await work(sam, e.id)).state).toBe("on_draft");
    // The void invoice's work is on another draft now: a duplicate copies the line but not the work.
    const dup = await one<{ id: string }>(dana, "select id::text from public.invoice_duplicate($1)", [inv.id]);
    expect((await pg.query("select 1 from public.invoice_lines where invoice_id = $1 and time_entry_id is not null", [dup.id])).rows).toHaveLength(0);
    await run(dana, "select public.invoice_delete_draft($1)", [dup.id]);
    await run(dana, "select public.invoice_delete_draft($1)", [again.id]);
  });

  it("a void invoice's duplicate bills its free work again, so the work can't be offered twice", async () => {
    const e = await record(sam, { matter_id: dispute, minutes: 126, narrative: "Opposition brief" });
    const x = await spend(sam, { matter_id: dispute, expense_type: "courier", description: "Courier", quantity: 1, unit_cents: 4500 });
    const inv = await draftOn(dana, dispute);
    await saveLines(dana, inv.id, [lineFor(e), expenseLine(x)]);
    await finalize(dana, inv.id, key(2));
    await run(dana, "select public.invoice_void($1, 'Wrong client contact')", [inv.id]);
    const dup = await one<{ id: string }>(dana, "select id::text from public.invoice_duplicate($1)", [inv.id]);
    expect(await work(sam, e.id)).toMatchObject({ state: "on_draft", invoice_id: dup.id });
    expect(await work(sam, x.id)).toMatchObject({ state: "on_draft", invoice_id: dup.id });
    // A second duplicate of the same void invoice finds the work taken.
    const dup2 = await one<{ id: string }>(dana, "select id::text from public.invoice_duplicate($1)", [inv.id]);
    expect((await pg.query("select 1 from public.invoice_lines where invoice_id = $1 and (time_entry_id is not null or expense_id is not null)", [dup2.id])).rows).toHaveLength(0);
    await run(dana, "select public.invoice_delete_draft($1)", [dup2.id]);
    await run(dana, "select public.invoice_delete_draft($1)", [dup.id]);
    expect((await work(sam, e.id)).state).toBe("unbilled");
  });

  it("only billable or no-charge work on the invoice's own matter goes on its lines", async () => {
    const off = await record(sam, { matter_id: dispute, minutes: 30, billable: "non_billable", narrative: "Internal training" });
    const elsewhere = await record(sam, { matter_id: ridgeway, minutes: 30, narrative: "Data room" });
    const free = await record(sam, { matter_id: dispute, minutes: 30, billable: "no_charge", narrative: "Courtesy call" });
    const inv = await draftOn(dana, dispute);
    expect(await codeOf(saveLines(dana, inv.id, [lineFor(off)]))).toBe("23514");
    expect(await codeOf(saveLines(dana, inv.id, [lineFor(elsewhere)]))).toBe("23514");
    expect((await work(sam, free.id)).amount_cents).toBe(0);
    await saveLines(dana, inv.id, [{ ...lineFor(free), rate_cents: 0 }]);
    expect((await work(sam, free.id)).state).toBe("on_draft");
    await run(dana, "select public.invoice_delete_draft($1)", [inv.id]);
  });
});

describe("expenses", () => {

  it("are recorded, billed through an expense line, and locked the same way", async () => {
    const x = await spend(sam, { matter_id: dispute, expense_type: "court_reporter", description: "Deposition transcript", quantity: 1, unit_cents: 48000, incurred_on: "2026-03-08" });
    expect(await work(sam, x.id)).toMatchObject({ kind: "expense", state: "unbilled", amount_cents: 48000 });
    const withReceipt = await spend(sam, { receipt_path: `${firmId}/${x.id}/receipt.pdf` }, x.id, x.version);
    expect(withReceipt.receipt_path).toBe(`${firmId}/${x.id}/receipt.pdf`);
    expect(await codeOf(spend(sam, { receipt_path: "elsewhere/receipt.pdf" }, x.id, withReceipt.version))).toBe("23514");
    const inv = await draftOn(dana, dispute);
    await saveLines(dana, inv.id, [{ kind: "expense", quantity: 1, rate_cents: 48000, description: "Deposition transcript", expense_id: x.id }]);
    expect((await work(sam, x.id)).state).toBe("on_draft");
    expect(await codeOf(spend(sam, { description: "Changed" }, x.id, withReceipt.version))).toBe("23514");
    // An expense goes on an expense line; time on a time line.
    expect(await codeOf(saveLines(dana, inv.id, [{ kind: "flat_fee", quantity: 1, rate_cents: 48000, description: "x", expense_id: x.id }]))).toBe("23514");
    await run(dana, "select public.invoice_delete_draft($1)", [inv.id]);
  });

  it("are read like time: your own, or the matter's if you see billing", async () => {
    await spend(priya, { matter_id: lease, expense_type: "copies", description: "Exhibit binders", quantity: 3, unit_cents: 1250 });
    const seen = async (who: string) => (await one<{ n: number }>(who, "select count(*)::int as n from public.expenses")).n;
    expect(await seen(priya)).toBe(1);
    expect(await seen(bea)).toBe(2); // Sam's two on the dispute (one kept from a void invoice); Priya's is on the lease's team
    expect(await seen(stan)).toBe(0);
    expect(await codeOf(spend(stan, { matter_id: dispute, description: "x", unit_cents: 100 }))).toBe("42501");
  });
});

describe("the timer", () => {
  const timer = (who: string) =>
    run<{ matter_id: string; running: boolean; elapsed_seconds: number }>(
      who,
      "select matter_id::text, run_started_at is not null as running, elapsed_seconds from public.timers",
    );
  const backdate = (who: string, seconds: number) =>
    pg.query("update public.timers set run_started_at = run_started_at - make_interval(secs => $2) where user_id = $1", [who, seconds]);

  it("runs, pauses and resumes; stopping records an entry for the minutes run", async () => {
    await run(sam, "select public.timer_start($1, $2)", [dispute, "Drafting the motion"]);
    expect((await timer(sam)).rows).toMatchObject([{ matter_id: dispute, running: true }]);
    await backdate(sam, 600);
    await run(sam, "select public.timer_pause()");
    const paused = (await timer(sam)).rows[0]!;
    expect(paused.running).toBe(false);
    expect(paused.elapsed_seconds).toBeGreaterThanOrEqual(600);
    await run(sam, "select public.timer_resume()");
    await backdate(sam, 125);
    const e = await one<Entry>(sam, `select ${ENTRY} from public.timer_stop(null)`);
    expect(e).toMatchObject({ matter_id: dispute, narrative: "Drafting the motion", timekeeper_id: sam });
    expect(e.minutes).toBe(Math.ceil((paused.elapsed_seconds + 125) / 60));
    expect((await timer(sam)).rows).toHaveLength(0);
  });

  it("one timer each: starting on another matter stops the running one into an entry", async () => {
    await run(sam, "select public.timer_start($1, 'Seller diligence')", [ridgeway]);
    await backdate(sam, 30);
    const before = (await pg.query<{ n: number }>("select count(*)::int as n from public.time_entries where timekeeper_id = $1", [sam])).rows[0]!.n;
    await run(sam, "select public.timer_start($1, 'Back to the dispute')", [dispute]);
    const after = (await pg.query<{ n: number; m: number }>(
      "select count(*)::int as n, (select minutes from public.time_entries where timekeeper_id = $1 and narrative = 'Seller diligence') as m from public.time_entries where timekeeper_id = $1",
      [sam],
    )).rows[0]!;
    expect(after.n).toBe(before + 1);
    expect(after.m).toBe(1);
    expect((await timer(sam)).rows).toMatchObject([{ matter_id: dispute }]);
    // Each sees only their own timer, and discarding records nothing.
    expect((await timer(dana)).rows).toHaveLength(0);
    await run(sam, "select public.timer_discard()");
    expect((await timer(sam)).rows).toHaveLength(0);
    expect(await codeOf(run(priya, "select public.timer_start($1, 'x')", [ridgeway]))).toBe("23503");
    expect(await codeOf(run(stan, "select public.timer_start($1, 'x')", [dispute]))).toBe("42501");
  });
});
