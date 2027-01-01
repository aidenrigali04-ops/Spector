import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, slice 1: invoices. Dana owns the firm, Sam is an attorney and leads the contract dispute, Priya is a
 * paralegal (no billing), Bea does the billing (sees money, approves nothing). Ridgeway is walled: Dana and Sam.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b111e";
const outsider = "5eed0000-0000-4000-8000-00000000077e";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1272";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const ridgeway = SEED.matters.ridgewayAcquisition;

interface Invoice {
  id: string;
  status: string;
  approval: string;
  number: string | null;
  version: number;
  terms: string;
  issued_on: string | null;
  due_on: string | null;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  total_cents: number;
  amount_due_cents: number;
  pdf_path: string | null;
  bill_to: { client_name: string; recipients: { email: string }[] } | null;
}
interface Case {
  name: string;
  lines: { kind: string; minutes?: number; quantity?: number; rateCents: number }[];
  discount: { kind: "percent"; basisPoints: number } | { kind: "amount"; cents: number } | null;
  increment: number;
  taxPpm?: number;
  untaxed?: number[];
  expected: { lineAmounts: number[]; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };
}
const CASES = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../core/src/billing/money-cases.json", import.meta.url)), "utf8"),
) as Case[];

let pg: TestPg;
let db: SpectorDb;

const COLS =
  "id::text as id, status::text as status, approval::text as approval, number, version, terms, issued_on::text as issued_on, due_on::text as due_on, subtotal_cents, discount_cents, tax_cents, total_cents, amount_due_cents, pdf_path, bill_to";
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
const draft = (who: string, matter: string) => one<Invoice>(who, `select ${COLS} from public.invoice_create_draft($1)`, [matter]);
const save = (who: string, id: string, version: number, fields: object | null, lines: object[] | null) =>
  one<Invoice>(who, `select ${COLS} from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)`, [
    id,
    version,
    fields === null ? null : JSON.stringify(fields),
    lines === null ? null : JSON.stringify(lines),
  ]);
const finalize = (who: string, id: string, key: string) => one<Invoice>(who, `select ${COLS} from public.invoice_finalize($1, $2, (select i.version from public.invoices i where i.id = $1))`, [id, key]);
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hour = (cents = 30000, minutes = 60) => ({ kind: "time", minutes, rate_cents: cents, description: "Review of the supply agreement" });
/** A draft with one line, ready to finalize. */
const ready = async (who: string, matter: string, lines: object[] = [hour()]) => {
  const d = await draft(who, matter);
  return save(who, d.id, d.version, null, lines);
};
const otherFirmOrSelf = () => firmId;
const setClock = (iso: string) =>
  pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [firmId, iso]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  // These tests count numbers from 1: the seeded invoices and their counter are taken out first.
  await pg.exec(`
    set session_replication_role = replica;
    delete from public.invoice_events; delete from public.invoice_lines; delete from public.invoice_recipients;
    delete from public.invoices; delete from public.invoice_number_counters;
    set session_replication_role = origin;
    update public.billing_settings set number_prefix = 'INV', starting_number = 1, memo = null, payment_instructions = null;
  `);
  await createUser(pg, bea, "bea@example.com");
  await createUser(pg, outsider, "outsider@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'billing')", [firmId, bea]);
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
  await pg.query("update public.matters set lead_id = $2 where id = $1", [dispute, sam]);
  await pg.query("update public.matters set lead_id = $2 where id = any($1::uuid[])", [[lease, ridgeway], dana]);
  await setClock("2026-03-10T15:00:00Z");
});

describe("who sees money", () => {
  it("every firm has billing settings, and a new firm gets them", async () => {
    const rows = await pg.query<{ n: number }>("select count(*)::int as n from public.billing_settings where workspace_id = any($1::uuid[])", [[firmId, otherFirm]]);
    expect(rows.rows[0]!.n).toBe(2);
  });

  it("owners, attorneys and billing read invoices; paralegals and other firms read nothing", async () => {
    const inv = await ready(dana, dispute);
    const seen = async (who: string) => {
      const r = await run<{ t: string; n: number }>(
        who,
        `select 'invoices' as t, count(*)::int as n from public.invoices where id = $1
         union all select 'lines', count(*)::int from public.invoice_lines where invoice_id = $1
         union all select 'recipients', count(*)::int from public.invoice_recipients where invoice_id = $1
         union all select 'events', count(*)::int from public.invoice_events where invoice_id = $1
         union all select 'index', count(*)::int from public.invoice_index where id = $1
         union all select 'settings', count(*)::int from public.billing_settings where workspace_id = $2`,
        [inv.id, firmId],
      );
      return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
    };
    for (const who of [dana, sam, bea]) expect(await seen(who)).toMatchObject({ invoices: 1, lines: 1, events: 2, index: 1, settings: 1 });
    for (const who of [priya, outsider]) {
      expect(await seen(who)).toMatchObject({ invoices: 0, lines: 0, recipients: 0, events: 0, index: 0 });
    }
    expect((await seen(priya)).settings).toBe(0);
    expect(await codeOf(run(sam, "select * from public.invoice_number_counters"))).toBe("42501");
  });

  it("a paralegal and another firm cannot start, save, finalize or delete", async () => {
    const inv = await ready(dana, dispute);
    for (const who of [priya, outsider]) {
      expect(await codeOf(draft(who, dispute))).toBe("23503");
      expect(await codeOf(save(who, inv.id, inv.version, null, [hour(1)]))).toBe("23503");
      expect(await codeOf(finalize(who, inv.id, key(900)))).toBe("23503");
      expect(await codeOf(run(who, "select public.invoice_delete_draft($1)", [inv.id]))).toBe("23503");
      expect(await codeOf(run(who, "select public.invoice_duplicate($1)", [inv.id]))).toBe("23503");
      expect(await codeOf(run(who, "select private.write_invoice_lines($1, '[]'::jsonb)", [inv.id]))).toBe("23503");
      expect(await codeOf(run(who, "select private.total_invoice($1)", [inv.id]))).toBe("23503");
    }
    const after = await one<Invoice>(dana, `select ${COLS} from public.invoices where id = $1`, [inv.id]);
    expect(after).toMatchObject({ status: "draft", version: inv.version, total_cents: 30000 });
  });

  it("a walled matter's invoices are zero rows outside the wall, billing included", async () => {
    const inv = await ready(dana, ridgeway);
    expect((await run(sam, "select 1 from public.invoices where id = $1", [inv.id])).rows).toHaveLength(1);
    // Control: Bea reads the open matter's invoices, so the zero below is the wall and not her role.
    expect((await run<{ n: number }>(bea, "select count(*)::int as n from public.invoices")).rows[0]!.n).toBeGreaterThan(0);
    expect((await run(bea, "select 1 from public.invoices where id = $1", [inv.id])).rows).toHaveLength(0);
    expect((await run(bea, "select 1 from public.invoice_lines where invoice_id = $1", [inv.id])).rows).toHaveLength(0);
    expect((await run(bea, "select 1 from public.invoice_index where id = $1", [inv.id])).rows).toHaveLength(0);
    expect(await codeOf(draft(bea, ridgeway))).toBe("23503");
    expect(await codeOf(save(bea, inv.id, inv.version, null, []))).toBe("23503");
    expect(await codeOf(run(bea, "select public.invoice_void($1, 'x')", [inv.id]))).toBe("23503");
  });

  it("members write nothing directly", async () => {
    const inv = await ready(dana, dispute);
    expect(await codeOf(run(dana, "update public.invoices set total_cents = 1, amount_due_cents = 1, subtotal_cents = 1 where id = $1", [inv.id]))).toBe("42501");
    expect(await codeOf(run(dana, "delete from public.invoices where id = $1", [inv.id]))).toBe("42501");
    expect(await codeOf(run(dana, "update public.invoice_lines set amount_cents = 1 where invoice_id = $1", [inv.id]))).toBe("42501");
    expect(await codeOf(run(dana, "insert into public.invoice_events (invoice_id, workspace_id, type) values ($1, $2, 'finalized')", [inv.id, firmId]))).toBe("42501");
    expect(await codeOf(run(dana, "update public.billing_settings set clock_offset_seconds = 0"))).toBe("42501");
  });
});

describe("drafts", () => {
  it("a draft takes the matter's client, the firm's terms and the billing contacts", async () => {
    const person = (
      await pg.query<{ id: string }>(
        "insert into public.people (workspace_id, first_name, last_name, email, client_id, client_roles) values ($1, 'Lena', 'Voss', 'lena.voss@example.com', $2, '{billing_contact}') returning id::text as id",
        [firmId, SEED.clients.bellhaven],
      )
    ).rows[0]!.id;
    const d = await draft(sam, dispute);
    expect(d).toMatchObject({ status: "draft", approval: "waiting", number: null, terms: "net_30", total_cents: 0, version: 1 });
    const r = await run<{ name: string; email: string; kind: string }>(sam, "select name, email, kind from public.invoice_recipients where invoice_id = $1", [d.id]);
    expect(r.rows).toEqual([{ name: "Lena Voss", email: "lena.voss@example.com", kind: "to" }]);
    await pg.query("delete from public.people where id = $1", [person]);
  });

  it("the amounts are added up in the database, whatever the request says", async () => {
    const d = await draft(sam, dispute);
    const saved = await save(sam, d.id, d.version, { discount: { kind: "percent", value: 1000 } }, [
      { ...hour(33333, 7), amount_cents: 1 },
      { kind: "expense", quantity: 3, rate_cents: 1250, description: "Courier" },
      { kind: "adjustment", quantity: 1, rate_cents: -500, description: "Courtesy credit" },
    ]);
    // 7 minutes rounds up to 12 at a 6-minute step: 12 × 333.33 / 60 = 66.666 → $66.67.
    const lines = await run<{ amount_cents: number; timekeeper_name: string | null }>(sam, "select amount_cents, timekeeper_name from public.invoice_lines where invoice_id = $1 order by position", [d.id]);
    expect(lines.rows.map((l) => l.amount_cents)).toEqual([6667, 3750, -500]);
    expect(saved).toMatchObject({ subtotal_cents: 9917, discount_cents: 992, tax_cents: 0, total_cents: 8925, amount_due_cents: 8925, version: 2 });
  });

  it("a time line names its timekeeper only when they are in the firm", async () => {
    const d = await draft(dana, dispute);
    await save(dana, d.id, d.version, null, [
      { ...hour(), timekeeper_id: sam },
      { ...hour(), timekeeper_id: outsider },
    ]);
    const lines = await run<{ timekeeper_id: string | null; timekeeper_name: string | null }>(dana, "select timekeeper_id::text as timekeeper_id, timekeeper_name from public.invoice_lines where invoice_id = $1 order by position", [d.id]);
    expect(lines.rows).toEqual([
      { timekeeper_id: sam, timekeeper_name: "Sam Reyes" },
      { timekeeper_id: null, timekeeper_name: null },
    ]);
  });

  it("someone who has left the firm stays on the lines they worked, through later saves", async () => {
    const gone = "5eed0000-0000-4000-8000-0000000090e1";
    await createUser(pg, gone, "gone@example.com");
    await pg.query("update public.profiles set display_name = 'Gil Onwe' where id = $1", [gone]);
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, gone]);
    const d = await draft(dana, dispute);
    const first = await save(dana, d.id, d.version, null, [{ ...hour(), timekeeper_id: gone }]);
    await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, gone]);
    await save(dana, d.id, first.version, { memo: "Edited after Gil left" }, [{ ...hour(), timekeeper_id: gone }, { ...hour(), timekeeper_id: outsider }]);
    const lines = await run<{ timekeeper_id: string | null; timekeeper_name: string | null }>(dana, "select timekeeper_id::text as timekeeper_id, timekeeper_name from public.invoice_lines where invoice_id = $1 order by position", [d.id]);
    expect(lines.rows).toEqual([
      { timekeeper_id: gone, timekeeper_name: "Gil Onwe" },
      { timekeeper_id: null, timekeeper_name: null },
    ]);
  });

  it("a stale save is refused and changes nothing", async () => {
    const d = await ready(dana, dispute);
    const mine = await save(dana, d.id, d.version, { memo: "First" }, null);
    expect(await codeOf(save(sam, d.id, d.version, { memo: "Second" }, [hour(1)]))).toBe("SP409");
    const now = await one<{ memo: string; version: number; total_cents: number }>(dana, "select memo, version, total_cents from public.invoices where id = $1", [d.id]);
    expect(now).toEqual({ memo: "First", version: mine.version, total_cents: 30000 });
  });

  it("bad lines, terms and recipients are refused whole", async () => {
    const d = await ready(dana, dispute);
    expect(await codeOf(save(dana, d.id, d.version, null, [{ kind: "time", minutes: -5, rate_cents: 100 }]))).toBe("23514");
    expect(await codeOf(save(dana, d.id, d.version, null, [{ kind: "expense", quantity: 1, rate_cents: -100 }]))).toBe("23514");
    expect(await codeOf(save(dana, d.id, d.version, null, [{ kind: "gift", quantity: 1, rate_cents: 100 }]))).toBe("22P02");
    expect(await codeOf(save(dana, d.id, d.version, { terms: "net_7" }, null))).toBe("23514");
    expect(await codeOf(save(dana, d.id, d.version, { recipients: [{ email: "not an address" }] }, null))).toBe("23514");
    expect(await codeOf(save(dana, d.id, d.version, { discount: { kind: "percent", value: 10001 } }, null))).toBe("23514");
    const now = await one<Invoice>(dana, `select ${COLS} from public.invoices where id = $1`, [d.id]);
    expect(now).toMatchObject({ version: d.version, total_cents: 30000, terms: "net_30" });
  });

  it("a draft is deleted and the audit log says so; a duplicate is a new draft", async () => {
    const d = await ready(dana, dispute);
    const copy = await one<Invoice>(sam, `select ${COLS} from public.invoice_duplicate($1)`, [d.id]);
    expect(copy).toMatchObject({ status: "draft", number: null, total_cents: 30000 });
    expect(copy.id).not.toBe(d.id);
    await run(dana, "select public.invoice_delete_draft($1)", [d.id]);
    expect((await run(dana, "select 1 from public.invoices where id = $1", [d.id])).rows).toHaveLength(0);
    const log = await pg.query<{ action: string }>("select action from public.audit_events where target_id = $1", [d.id]);
    expect(log.rows.map((r) => r.action).sort()).toEqual(["invoice.created", "invoice.draft_deleted"]);
  });
});

describe("the arithmetic matches the editor's", () => {
  it(`all ${CASES.length} shared cases`, async () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
    const d = await draft(dana, lease);
    let version = d.version;
    // A rate for each percentage the cases have.
    const rates = new Map<number, string>();
    for (const ppm of new Set(CASES.flatMap((c) => c.taxPpm ?? [])))
      rates.set(ppm, (await one<{ id: string }>(dana, "select public.tax_rate_save($1, null, $2, null, $3, false)::text as id", [firmId, `Rate ${ppm}`, ppm])).id);
    for (const c of CASES) {
      await pg.query("update public.billing_settings set time_increment_minutes = $2 where workspace_id = $1", [firmId, c.increment]);
      const saved = await save(
        dana,
        d.id,
        version,
        { discount: c.discount === null ? null : { kind: c.discount.kind, value: c.discount.kind === "percent" ? c.discount.basisPoints : c.discount.cents }, tax: c.taxPpm ? { rate_id: rates.get(c.taxPpm), ppm: c.taxPpm } : null },
        c.lines.map((l, i) => ({ kind: l.kind, minutes: l.minutes, quantity: l.quantity, rate_cents: l.rateCents, taxed: !c.untaxed?.includes(i) })),
      );
      version = saved.version;
      const lines = await run<{ amount_cents: number }>(dana, "select amount_cents from public.invoice_lines where invoice_id = $1 order by position", [d.id]);
      expect(lines.rows.map((l) => l.amount_cents), c.name).toEqual(c.expected.lineAmounts);
      expect(
        { subtotalCents: saved.subtotal_cents, discountCents: saved.discount_cents, taxCents: saved.tax_cents, totalCents: saved.total_cents },
        c.name,
      ).toEqual({ subtotalCents: c.expected.subtotalCents, discountCents: c.expected.discountCents, taxCents: c.expected.taxCents, totalCents: c.expected.totalCents });
    }
    await pg.query("update public.billing_settings set time_increment_minutes = 6 where workspace_id = $1", [firmId]);
    await run(dana, "select public.invoice_delete_draft($1)", [d.id]);
  });
});

describe("finalizing", () => {
  it("needs the matter's lead attorney, an admin or the owner", async () => {
    const d = await ready(bea, dispute);
    expect(await codeOf(finalize(bea, d.id, key(1)))).toBe("42501");
    // Sam leads the dispute; on the lease (Dana leads) an attorney who isn't the lead is refused. Sam can't read
    // the lease at all, so the check is made on the dispute with the lead moved away and back.
    await pg.query("update public.matters set lead_id = $2 where id = $1", [dispute, dana]);
    expect(await codeOf(finalize(sam, d.id, key(1)))).toBe("42501");
    await pg.query("update public.matters set lead_id = $2 where id = $1", [dispute, sam]);
    expect((await one<Invoice>(dana, `select ${COLS} from public.invoices where id = $1`, [d.id])).status).toBe("draft");
    const done = await finalize(sam, d.id, key(1));
    expect(done).toMatchObject({ status: "open", approval: "approved", total_cents: 30000, amount_due_cents: 30000 });
    expect(done.number).toMatch(/^INV-2026-\d{4}$/);
  });

  it("where approval is off, billing finalizes", async () => {
    await pg.query("update public.billing_settings set approval_required = false where workspace_id = $1", [firmId]);
    const d = await ready(bea, dispute);
    expect(d.approval).toBe("not_required");
    expect((await finalize(bea, d.id, key(2))).status).toBe("open");
    await pg.query("update public.billing_settings set approval_required = true where workspace_id = $1", [firmId]);
  });

  it("the same key returns the same invoice and uses one number; another key is refused", async () => {
    const d = await ready(dana, dispute);
    const first = await finalize(dana, d.id, key(3));
    const again = await finalize(dana, d.id, key(3));
    expect(again.number).toBe(first.number);
    expect(await codeOf(finalize(dana, d.id, key(4)))).toBe("SP410");
    const next = await finalize(dana, (await ready(dana, dispute)).id, key(5));
    expect(Number(next.number!.slice(-4))).toBe(Number(first.number!.slice(-4)) + 1);
  });

  it("numbers have no gaps: a failed finalize uses none, and each year starts at 1", async () => {
    const before = await finalize(dana, (await ready(dana, dispute)).id, key(10));
    const empty = await draft(dana, dispute);
    expect(await codeOf(finalize(dana, empty.id, key(11)))).toBe("23514");
    const negative = await ready(dana, dispute, [{ kind: "adjustment", quantity: 1, rate_cents: -100 }]);
    expect(await codeOf(finalize(dana, negative.id, key(12)))).toBe("23514");
    const after = await finalize(dana, (await ready(dana, dispute)).id, key(13));
    expect(Number(after.number!.slice(-4))).toBe(Number(before.number!.slice(-4)) + 1);
    const all = await pg.query<{ number_sequence: number }>("select number_sequence from public.invoices where workspace_id = $1 and number_year = 2026 order by number_sequence", [firmId]);
    expect(all.rows.map((r) => r.number_sequence)).toEqual(all.rows.map((_, i) => i + 1));

    await setClock("2027-01-04T15:00:00Z");
    const newYear = await finalize(dana, (await ready(dana, dispute)).id, key(14));
    expect(newYear).toMatchObject({ number: "INV-2027-0001", issued_on: "2027-01-04", due_on: "2027-02-03" });
    await setClock("2026-03-10T15:00:00Z");
  });

  it("what is finalized is the version that was reviewed", async () => {
    const d = await ready(dana, dispute);
    await save(sam, d.id, d.version, null, [hour(5000000)]);
    expect(await codeOf(run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(80), d.version]))).toBe("SP409");
    expect((await one<Invoice>(dana, `select ${COLS} from public.invoices where id = $1`, [d.id])).status).toBe("draft");
  });

  it("a number past 9999 is written whole", async () => {
    await pg.query("update public.invoice_number_counters set next_sequence = 10000 where workspace_id = $1", [otherFirmOrSelf()]);
    const a = await finalize(dana, (await ready(dana, dispute)).id, key(81));
    const b = await finalize(dana, (await ready(dana, dispute)).id, key(82));
    expect([a.number, b.number]).toEqual(["INV-2026-10000", "INV-2026-10001"]);
  });

  it("a firm's first number is its starting number", async () => {
    await pg.query("update public.billing_settings set starting_number = 412, number_prefix = 'OF' where workspace_id = $1", [otherFirm]);
    const client = (await pg.query<{ id: string }>("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Client of the other firm', 'organization', $2) returning id::text as id", [otherFirm, outsider])).rows[0]!.id;
    const matter = (await pg.query<{ id: string }>("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'A matter', $3) returning id::text as id", [otherFirm, client, outsider])).rows[0]!.id;
    // The other firm keeps the real clock, so its numbers carry the real year.
    const a = await finalize(outsider, (await ready(outsider, matter)).id, key(20));
    const b = await finalize(outsider, (await ready(outsider, matter)).id, key(21));
    const year = a.number!.slice(3, 7);
    expect(year).toMatch(/^\d{4}$/);
    expect([a.number, b.number]).toEqual([`OF-${year}-0412`, `OF-${year}-0413`]);
    // Neither firm reads the other's invoices.
    expect((await run(dana, "select 1 from public.invoices where id = $1", [a.id])).rows).toHaveLength(0);
    expect(await codeOf(run(dana, "select public.invoice_void($1, 'x')", [a.id]))).toBe("23503");
  });

  it("dates are the firm's calendar day, not UTC's", async () => {
    // 03:30 UTC on 11 March is still 10 March in New York.
    await setClock("2026-03-11T03:30:00Z");
    const d = await ready(dana, dispute);
    const done = await finalize(dana, (await save(dana, d.id, d.version, { terms: "on_receipt" }, null)).id, key(30));
    expect(done).toMatchObject({ issued_on: "2026-03-10", due_on: "2026-03-10" });
    const fixed = await ready(dana, dispute);
    expect(await codeOf(finalize(dana, (await save(dana, fixed.id, fixed.version, { terms: "date:2026-03-09" }, null)).id, key(31)))).toBe("23514");
    await setClock("2026-03-10T15:00:00Z");
  });

  it("an invoice for nothing is paid at once", async () => {
    const d = await ready(dana, dispute, [hour(), { kind: "adjustment", quantity: 1, rate_cents: -30000, description: "Written off" }]);
    expect(await finalize(dana, d.id, key(40))).toMatchObject({ status: "paid", total_cents: 0, amount_due_cents: 0 });
  });

  it("the bill-to is copied, and the audit log names the number without amounts", async () => {
    const d = await ready(dana, dispute);
    const done = await finalize(dana, (await save(dana, d.id, d.version, { recipients: [{ name: "Lena Voss", email: "lena.voss@example.com" }] }, null)).id, key(50));
    expect(done.bill_to).toMatchObject({ client_name: "Bellhaven Marine Supply Inc.", recipients: [{ email: "lena.voss@example.com" }] });
    const log = await pg.query<{ action: string; summary: string; details: string }>("select action, summary, detail::text as details from public.audit_events where target_id = $1 and action = 'invoice.finalized'", [done.id]);
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0]!.summary).toBe(`Finalized invoice ${done.number}`);
    expect(log.rows[0]!.summary + log.rows[0]!.details).not.toMatch(/300|supply agreement/i);
  });
});

describe("a finalized invoice is locked", () => {
  let open: Invoice;
  beforeAll(async () => {
    const d = await ready(dana, dispute);
    open = await finalize(dana, (await save(dana, d.id, d.version, { recipients: [{ name: "Lena Voss", email: "lena.voss@example.com" }] }, null)).id, key(60));
  });

  it("no save, delete or line change, for members or the server", async () => {
    expect(await codeOf(save(dana, open.id, open.version, { memo: "Later" }, [hour(1)]))).toBe("23514");
    expect(await codeOf(run(dana, "select public.invoice_delete_draft($1)", [open.id]))).toBe("23514");
    expect(await codeOf(run(dana, "select private.write_invoice_lines($1, '[]'::jsonb)", [open.id]))).toBe("23514");
    for (const sql of [
      "update public.invoices set total_cents = 1, subtotal_cents = 1, amount_due_cents = 1 where id = $1",
      "update public.invoices set memo = 'x' where id = $1",
      "update public.invoices set status = 'draft', number = null, number_year = null, number_sequence = null, issued_on = null, finalized_at = null where id = $1",
      "update public.invoices set status = 'paid' where id = $1",
      "delete from public.invoices where id = $1",
      "update public.invoice_lines set amount_cents = 1 where invoice_id = $1",
      "delete from public.invoice_lines where invoice_id = $1",
      "insert into public.invoice_lines (invoice_id, workspace_id, position, kind, quantity, rate_cents) select id, workspace_id, 9, 'expense', 1, 1 from public.invoices where id = $1",
      "delete from public.invoice_recipients where invoice_id = $1",
      "update public.invoice_events set type = 'voided' where invoice_id = $1",
      "delete from public.invoice_events where invoice_id = $1",
    ]) {
      expect(await codeOf(pg.query(sql, [open.id])), sql).toBe("23514");
    }
    const now = await one<Invoice>(dana, `select ${COLS} from public.invoices where id = $1`, [open.id]);
    expect(now).toMatchObject({ status: "open", number: open.number, total_cents: 30000 });
    expect((await run(dana, "select 1 from public.invoice_lines where invoice_id = $1", [open.id])).rows).toHaveLength(1);
  });

  it("its PDF is stored once, at its own path", async () => {
    const path = `${firmId}/${open.id}.pdf`;
    expect(await codeOf(run(dana, "select public.invoice_set_pdf($1, $2)", [open.id, `${firmId}/other.pdf`]))).toBe("23514");
    expect((await one<Invoice>(dana, `select ${COLS} from public.invoice_set_pdf($1, $2)`, [open.id, path])).pdf_path).toBe(path);
    await run(dana, "select public.invoice_set_pdf($1, $2)", [open.id, path]);
    const events = await run(dana, "select 1 from public.invoice_events where invoice_id = $1 and type = 'pdf_stored'", [open.id]);
    expect(events.rows).toHaveLength(1);
    const d = await ready(dana, dispute);
    expect(await codeOf(run(dana, "select public.invoice_set_pdf($1, $2)", [d.id, `${firmId}/${d.id}.pdf`]))).toBe("23514");
  });

  it("voiding takes a reason and keeps the number; a void invoice stays void", async () => {
    expect(await codeOf(run(dana, "select public.invoice_void($1, '  ')", [open.id]))).toBe("23514");
    const v = await one<Invoice>(bea, `select ${COLS} from public.invoice_void($1, $2)`, [open.id, "Sent to the wrong entity"]);
    expect(v).toMatchObject({ status: "void", number: open.number, total_cents: 30000 });
    expect(await codeOf(run(dana, "select public.invoice_void($1, 'again')", [open.id]))).toBe("23514");
    expect(await codeOf(run(dana, "select public.invoice_mark_uncollectible($1)", [open.id]))).toBe("23514");
    const types = await run<{ type: string }>(dana, "select type from public.invoice_events where invoice_id = $1 order by at, type", [open.id]);
    expect(types.rows.map((r) => r.type)).toEqual(expect.arrayContaining(["created", "edited", "finalized", "pdf_stored", "voided"]));
  });

  it("an open invoice is marked uncollectible, and can then be voided", async () => {
    const inv = await finalize(dana, (await ready(dana, dispute)).id, key(61));
    const draftOnly = await ready(dana, dispute);
    expect(await codeOf(run(dana, "select public.invoice_mark_uncollectible($1)", [draftOnly.id]))).toBe("23514");
    expect((await one<Invoice>(dana, `select ${COLS} from public.invoice_mark_uncollectible($1)`, [inv.id])).status).toBe("uncollectible");
    expect((await one<Invoice>(dana, `select ${COLS} from public.invoice_void($1, 'Client dissolved')`, [inv.id])).status).toBe("void");
  });
});

describe("the list's statuses", () => {
  it("past due starts the day after the due date on the firm's calendar", async () => {
    const d = await ready(dana, dispute);
    const inv = await finalize(dana, (await save(dana, d.id, d.version, { terms: "net_15" }, null)).id, key(70));
    expect(inv.due_on).toBe("2026-03-25");
    const status = () => one<{ display_status: string; days_past_due: number }>(dana, "select display_status, days_past_due from public.invoice_index where id = $1", [inv.id]);
    // 03:00 UTC on the 26th is still the 25th in New York: due today, not past due.
    await setClock("2026-03-26T03:00:00Z");
    expect(await status()).toEqual({ display_status: "open", days_past_due: 0 });
    await setClock("2026-03-26T05:00:00Z");
    expect(await status()).toEqual({ display_status: "past_due", days_past_due: 1 });
    await setClock("2026-03-10T15:00:00Z");
    const mine = await one<{ display_status: string }>(dana, "select display_status from public.invoice_index where id = $1", [d.id]);
    expect(mine.display_status).toBe("open");
  });
});
