import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 2b: pre-bill review. Dana owns the firm, Sam leads the contract dispute, Priya is a paralegal, Bea does
 * the billing. Bea builds the draft, adjusts it and asks Sam to approve; only then can she finalize it.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b111f";
const outsider = "5eed0000-0000-4000-8000-00000000077f";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1273";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;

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
  narrative: string;
}
interface Line {
  id: string;
  position: number;
  kind: string;
  minutes: number | null;
  rate_cents: number;
  amount_cents: number;
  list_cents: number | null;
  write_down_cents: number;
  no_charge: boolean;
  adjust_note: string | null;
  time_entry_id: string | null;
  expense_id: string | null;
}
interface Inv {
  version: number;
  status: string;
  approval: string;
  subtotal_cents: number;
  approved_by: string | null;
  approval_requested_by: string | null;
  approval_request_note: string | null;
  approval_returned_by: string | null;
  approval_return_note: string | null;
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
const ENTRY = "id::text, version, timekeeper_id::text, matter_id::text, work_date::text, minutes, rate_cents::int, narrative";
const record = (who: string, fields: object) =>
  one<Entry>(who, `select ${ENTRY} from public.time_entry_save(null, null, $1::jsonb)`, [JSON.stringify(fields)]);
const entry = (id: string) => pg.query<Entry>(`select ${ENTRY} from public.time_entries where id = $1`, [id]).then((r) => r.rows[0]!);
const draftOn = (who: string, matter: string) =>
  one<{ id: string; version: number }>(who, "select id::text, version from public.invoice_create_draft($1)", [matter]);
const saveLines = (who: string, invoice: string, lines: object[]) =>
  one<{ version: number; subtotal_cents: number }>(
    who,
    "select version, subtotal_cents::int from public.invoice_save_draft($1, (select i.version from public.invoices i where i.id = $1), null, $2::jsonb)",
    [invoice, JSON.stringify(lines)],
  );
const lineFor = (e: Entry, more: object = {}) => ({
  kind: "time",
  minutes: e.minutes,
  rate_cents: e.rate_cents,
  description: e.narrative,
  timekeeper_id: e.timekeeper_id,
  entry_date: e.work_date,
  time_entry_id: e.id,
  ...more,
});
const lines = (invoice: string) =>
  pg
    .query<Line>(
      `select id::text, position, kind::text, minutes, rate_cents::int, amount_cents::int, list_cents::int, write_down_cents::int, no_charge,
              adjust_note, time_entry_id::text, expense_id::text
       from public.invoice_lines where invoice_id = $1 order by position`,
      [invoice],
    )
    .then((r) => r.rows);
const inv = (invoice: string) =>
  pg
    .query<Inv>(
      `select version, status::text, approval::text, subtotal_cents::int, approved_by::text, approval_requested_by::text, approval_request_note,
              approval_returned_by::text, approval_return_note from public.invoices where id = $1`,
      [invoice],
    )
    .then((r) => r.rows[0]!);
const events = (invoice: string) =>
  pg.query<{ type: string; details: Record<string, unknown> | null }>("select type, details from public.invoice_events where invoice_id = $1 order by at, id", [invoice]).then((r) => r.rows);
const act = <T = { v: number }>(who: string, fn: string, invoice: string, rest: unknown[] = [], version?: number) =>
  one<T>(
    who,
    `select ${fn.startsWith("invoice_line") || fn === "invoice_reprice" ? `public.${fn}` : `(public.${fn}`}($1, ${version === undefined ? "(select i.version from public.invoices i where i.id = $1)" : version}${rest.map((_, i) => `, $${i + 2}`).join("")})${fn.startsWith("invoice_line") || fn === "invoice_reprice" ? " as v" : ").version as v"}`,
    [invoice, ...rest],
  );
const key = (n: number) => `00000000-0000-4000-8000-${String(700 + n).padStart(12, "0")}`;
const finalize = (who: string, invoice: string, n: number) =>
  one<{ number: string }>(who, "select number from public.invoice_finalize($1, $2, (select i.version from public.invoices i where i.id = $1))", [invoice, key(n)]);
/** A fresh draft on the dispute with one 90-minute entry of Sam's at $400. */
async function draftWithTime(minutes = 90, narrative = "Drafted the reply brief") {
  const e = await record(sam, { matter_id: dispute, minutes, narrative, work_date: "2026-03-09" });
  const d = await draftOn(bea, dispute);
  await saveLines(bea, d.id, [lineFor(e)]);
  return { e, id: d.id };
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, bea, "bea3@example.com");
  await createUser(pg, outsider, "outsider3@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  await pg.query("update public.matters set lead_id = $2 where id = $1", [dispute, sam]);
  await pg.exec("delete from public.timers; delete from public.time_entries; delete from public.expenses; delete from public.billing_rates;");
  await pg.query(
    "update public.billing_settings set clock_offset_seconds = extract(epoch from ('2026-03-10T15:00:00Z'::timestamptz - now()))::bigint where workspace_id = $1",
    [firmId],
  );
  await one(dana, "select id::text from public.billing_set_rate($1, $2, null, null, 40000, '2026-01-01')", [firmId, sam]);
});

describe("write-downs and no charge", () => {
  it("a write-down keeps the full amount beside what is billed, with the reason", async () => {
    const { e, id } = await draftWithTime();
    const saved = await saveLines(bea, id, [lineFor(e, { write_down_cents: 15000, adjust_note: "Duplicated research" })]);
    const [l] = await lines(id);
    expect(l).toMatchObject({ list_cents: 60000, write_down_cents: 15000, amount_cents: 45000, no_charge: false, adjust_note: "Duplicated research" });
    expect(saved.subtotal_cents).toBe(45000);
  });

  it("a no-charge line bills nothing and still shows the work and its value", async () => {
    const { e, id } = await draftWithTime(30, "Courtesy call");
    const saved = await saveLines(bea, id, [lineFor(e, { no_charge: true })]);
    const [l] = await lines(id);
    expect(l).toMatchObject({ list_cents: 20000, amount_cents: 0, no_charge: true, write_down_cents: 0, minutes: 30 });
    expect(saved.subtotal_cents).toBe(0);
  });

  it("a write-down is not more than the line, and taking it off restores the line", async () => {
    const { e, id } = await draftWithTime(60, "Reviewed the contract");
    expect(await codeOf(saveLines(bea, id, [lineFor(e, { write_down_cents: 40001 })]))).toBe("23514");
    await saveLines(bea, id, [lineFor(e, { write_down_cents: 10000 })]);
    await saveLines(bea, id, [lineFor(e)]);
    const [l] = await lines(id);
    expect(l).toMatchObject({ list_cents: null, write_down_cents: 0, amount_cents: 40000 });
  });
});

describe("moving, splitting and repricing", () => {
  it("moving a line takes the work to the other matter, off this draft, with the note on the timeline", async () => {
    // 45 minutes bill as 48 at the firm's six-minute increment.
    await one(dana, "select id::text from public.billing_set_rate($1, $2, null, $3, 35000, '2026-01-01')", [firmId, sam, lease]);
    const { e, id } = await draftWithTime(45, "Lease research filed under the wrong matter");
    const keep = await record(sam, { matter_id: dispute, minutes: 60, narrative: "Stays on the dispute", work_date: "2026-03-09" });
    await saveLines(bea, id, [lineFor(e), lineFor(keep)]);
    const [l] = await lines(id);
    expect(await codeOf(act(bea, "invoice_line_move", id, [l!.id, lease, " "]))).toBe("23514");
    expect(await codeOf(act(bea, "invoice_line_move", id, [l!.id, dispute, "Same matter"]))).toBe("23514");
    const before = (await inv(id)).version;
    // Bea is not on the lease, a team-only matter, so she cannot send work to it; Dana can.
    expect(await codeOf(act(bea, "invoice_line_move", id, [l!.id, lease, "Belongs to the lease renewal"]))).toBe("23503");
    const { v } = await act(dana, "invoice_line_move", id, [l!.id, lease, "Belongs to the lease renewal"]);
    expect(v).toBe(before + 1);
    // The line after it takes its place, so the next action on "line 1" finds it.
    expect((await lines(id)).map((x) => [x.position, x.time_entry_id])).toEqual([[0, keep.id]]);
    expect((await entry(e.id)).matter_id).toBe(lease);
    expect((await inv(id)).subtotal_cents).toBe(40000);
    const moved = (await events(id)).find((x) => x.type === "line_moved");
    expect(moved?.details).toMatchObject({ note: "Belongs to the lease renewal", to_matter: lease, amount_cents: 32000 });
    // The time took Sam's rate on the lease, and the audit log says what happened in words.
    expect((await entry(e.id)).rate_cents).toBe(35000);
    expect((await pg.query<{ row: string }>("select to_jsonb(a)::text as row from public.audit_events a where a.action = 'invoice.line_moved'")).rows[0]?.row).toMatch(/Moved work off /);
    // The work can be billed on the lease now.
    const onLease = await draftOn(dana, lease);
    const moved2 = await entry(e.id);
    expect((await saveLines(dana, onLease.id, [lineFor(moved2)])).subtotal_cents).toBe(28000);
  });

  it("a typed line does not move, and a matter the member cannot see is not found", async () => {
    const d = await draftOn(bea, dispute);
    await saveLines(bea, d.id, [{ kind: "flat_fee", quantity: 1, rate_cents: 50000, description: "Filing package" }]);
    const [l] = await lines(d.id);
    expect(await codeOf(act(bea, "invoice_line_move", d.id, [l!.id, lease, "Wrong matter"]))).toBe("23514");
    expect(await codeOf(act(outsider, "invoice_line_move", d.id, [l!.id, lease, "Wrong matter"]))).toBe("23503");
  });

  it("splitting a time line makes two lines and two entries that add up to the first", async () => {
    const { e, id } = await draftWithTime(90, "Research and drafting");
    const more = await record(sam, { matter_id: dispute, minutes: 30, narrative: "Call with the client", work_date: "2026-03-09" });
    await saveLines(bea, id, [lineFor(e), lineFor(more)]);
    const [first] = await lines(id);
    expect(await codeOf(act(bea, "invoice_line_split", id, [first!.id, 90]))).toBe("23514");
    expect(await codeOf(act(bea, "invoice_line_split", id, [first!.id, 0]))).toBe("23514");
    // Off the six-minute increment the two parts would round up to more than the line: refused.
    expect(await codeOf(act(bea, "invoice_line_split", id, [first!.id, 1]))).toBe("23514");
    // Hours edited on the line are not the entry's: the split would rewrite recorded time, so it is refused.
    await saveLines(bea, id, [lineFor(e, { minutes: 60 }), lineFor(more)]);
    expect(await codeOf(act(bea, "invoice_line_split", id, [(await lines(id))[0]!.id, 30]))).toBe("23514");
    expect((await entry(e.id)).minutes).toBe(90);
    await saveLines(bea, id, [lineFor(e), lineFor(more)]);
    const [first2] = await lines(id);
    await act(bea, "invoice_line_split", id, [first2!.id, 30]);
    const after = await lines(id);
    expect(after.map((l) => [l.position, l.minutes, l.amount_cents])).toEqual([
      [0, 30, 20000],
      [1, 60, 40000],
      [2, 30, 20000],
    ]);
    expect(after[1]!.time_entry_id).not.toBe(e.id);
    expect((await entry(e.id)).minutes).toBe(30);
    expect((await entry(after[1]!.time_entry_id!)).minutes).toBe(60);
    expect((await inv(id)).subtotal_cents).toBe(80000);
    // One half can now be written off by itself.
    const [a, b, c] = await Promise.all(after.map((l) => entry(l.time_entry_id!)));
    expect((await saveLines(bea, id, [lineFor(a!), lineFor(b!, { no_charge: true }), lineFor(c!)])).subtotal_cents).toBe(40000);
  });

  it("repricing brings time lines to today's rate and keeps a write-down; nothing to change keeps the version", async () => {
    const { e, id } = await draftWithTime(60, "Hearing preparation");
    await saveLines(bea, id, [lineFor(e, { write_down_cents: 5000 })]);
    const v0 = (await inv(id)).version;
    expect((await act(bea, "invoice_reprice", id)).v).toBe(v0);
    await one(dana, "select id::text from public.billing_set_rate($1, $2, null, $3, 45000, '2026-03-01')", [firmId, sam, dispute]);
    expect((await act(bea, "invoice_reprice", id)).v).toBe(v0 + 1);
    const [l] = await lines(id);
    expect(l).toMatchObject({ rate_cents: 45000, list_cents: 45000, write_down_cents: 5000, amount_cents: 40000 });
    expect((await inv(id)).subtotal_cents).toBe(40000);
    expect((await events(id)).find((x) => x.type === "repriced")?.details).toMatchObject({ lines: 1 });
    await pg.query("delete from public.billing_rates where matter_id = $1", [dispute]);
  });
});

describe("approval", () => {
  it("billing staff ask, the lead attorney approves, and only then can billing staff finalize", async () => {
    const { id } = await draftWithTime(120, "Deposition");
    expect(await codeOf(finalize(bea, id, 1))).toBe("42501");
    expect(await codeOf(act(bea, "invoice_approve", id))).toBe("SP403");
    await act(bea, "invoice_request_approval", id, ["Ready for your review"]);
    expect(await inv(id)).toMatchObject({ approval: "waiting", approval_requested_by: bea, approval_request_note: "Ready for your review" });
    await act(sam, "invoice_approve", id);
    expect(await inv(id)).toMatchObject({ approval: "approved", approved_by: sam });
    const done = await finalize(bea, id, 1);
    expect(done.number).toBeTruthy();
    // The record says who approved, not who pressed finalize.
    expect(await inv(id)).toMatchObject({ status: "open", approval: "approved", approved_by: sam });
    expect((await events(id)).map((x) => x.type)).toEqual(expect.arrayContaining(["approval_requested", "approved"]));
  });

  it("a finalized invoice keeps its write-downs and no-charge lines, and totals what is billed", async () => {
    const { e, id } = await draftWithTime(120, "Trial brief");
    const call = await record(sam, { matter_id: dispute, minutes: 30, narrative: "Courtesy update", work_date: "2026-03-09" });
    await saveLines(bea, id, [lineFor(e, { write_down_cents: 20000, adjust_note: "Agreed cap" }), lineFor(call, { no_charge: true })]);
    await act(bea, "invoice_request_approval", id);
    await act(sam, "invoice_approve", id);
    await finalize(bea, id, 4);
    expect((await lines(id)).map((l) => [l.list_cents, l.write_down_cents, l.no_charge, l.amount_cents])).toEqual([
      [80000, 20000, false, 60000],
      [20000, 0, true, 0],
    ]);
    expect(await pg.query("select subtotal_cents::int as s, total_cents::int as t from public.invoices where id = $1", [id]).then((r) => r.rows[0])).toEqual({ s: 60000, t: 60000 });
  });

  it("a duplicate of a written-down invoice bills what the first did", async () => {
    const { e, id } = await draftWithTime(60, "Settlement conference");
    const call = await record(sam, { matter_id: dispute, minutes: 30, narrative: "Courtesy update", work_date: "2026-03-09" });
    await saveLines(sam, id, [lineFor(e, { write_down_cents: 10000, adjust_note: "Agreed cap" }), lineFor(call, { no_charge: true })]);
    await finalize(sam, id, 5);
    const copy = await one<{ id: string }>(sam, "select id::text from public.invoice_duplicate($1)", [id]);
    expect((await lines(copy.id)).map((l) => [l.list_cents, l.write_down_cents, l.no_charge, l.amount_cents, l.adjust_note])).toEqual([
      [40000, 10000, false, 30000, "Agreed cap"],
      [20000, 0, true, 0, null],
    ]);
    expect((await inv(copy.id)).subtotal_cents).toBe(30000);
  });

  it("a draft changed after approval needs approval again", async () => {
    const { e, id } = await draftWithTime(60, "Motion drafting");
    await act(bea, "invoice_request_approval", id);
    await act(sam, "invoice_approve", id);
    await saveLines(bea, id, [lineFor(e, { write_down_cents: 1000 })]);
    expect(await inv(id)).toMatchObject({ approval: "waiting", approved_by: null, approval_requested_by: null });
    expect(await codeOf(finalize(bea, id, 2))).toBe("42501");
  });

  it("the attorney sends a draft back with a note, and a new request clears it", async () => {
    const { id } = await draftWithTime(60, "Witness outline");
    await act(bea, "invoice_request_approval", id);
    expect(await codeOf(act(sam, "invoice_return", id, [" "]))).toBe("23514");
    expect(await codeOf(act(bea, "invoice_return", id, ["Not mine to send back"]))).toBe("SP403");
    await act(sam, "invoice_return", id, ["Write down the outline to one hour"]);
    expect(await inv(id)).toMatchObject({ approval: "waiting", approval_requested_by: null, approval_returned_by: sam, approval_return_note: "Write down the outline to one hour" });
    await act(bea, "invoice_request_approval", id);
    expect(await inv(id)).toMatchObject({ approval_requested_by: bea, approval_returned_by: null, approval_return_note: null });
  });

  it("a stale version, an empty draft, a paralegal off the matter and another firm are refused", async () => {
    const { id } = await draftWithTime(30, "Status letter");
    const v = (await inv(id)).version;
    expect(await codeOf(act(bea, "invoice_request_approval", id, [null], v - 1))).toBe("SP409");
    expect(await codeOf(act(sam, "invoice_approve", id, [], v - 1))).toBe("SP409");
    expect(await codeOf(act(outsider, "invoice_request_approval", id))).toBe("23503");
    expect(await codeOf(act(priya, "invoice_approve", id))).toBe("23503");
    const empty = await draftOn(bea, dispute);
    expect(await codeOf(act(bea, "invoice_request_approval", empty.id))).toBe("23514");
    expect(await codeOf(act(sam, "invoice_approve", empty.id))).toBe("23514");
  });

  it("a firm that does not require approval has nothing to ask for", async () => {
    await pg.query("update public.billing_settings set approval_required = false where workspace_id = $1", [firmId]);
    const { id } = await draftWithTime(30, "Short call");
    expect(await codeOf(act(bea, "invoice_request_approval", id))).toBe("23514");
    expect((await finalize(bea, id, 3)).number).toBeTruthy();
    await pg.query("update public.billing_settings set approval_required = true where workspace_id = $1", [firmId]);
  });
});
