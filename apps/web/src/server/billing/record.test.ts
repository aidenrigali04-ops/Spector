import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseClientQuery } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Billing on Clients' pages (M5, Slice 5b): a record's Billing section, the list's Amount due, and overdue invoices under
 * Needs attention, each as the reader sees them. Against a local Postgres with the real migrations and the demo firm:
 * Dana owns it, Sam is an attorney who can't open Bellhaven's lease, and Priya is a paralegal.
 */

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

const { recordBilling } = await import("./record");
const { clientCounts, listClients } = await import("@/server/crm/clients");
const { exportRecords } = await import("@/server/crm/export");

const firmId = SEED.firmId;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal } = SEED.matters;
const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
let today: string;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const run = <T>(sql: string, params: unknown[] = []) => db.asMember(dana, (q) => q.query<T>(sql, params));
const list = async (address: string) => (await listClients(parseClientQuery(new URLSearchParams(address)))).rows;

async function invoice(matter: string, cents: number, terms = "net_30"): Promise<string> {
  const d = (await run<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [matter])).rows[0]!;
  await run("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [d.id, d.version, JSON.stringify({ terms }), JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Filing" }])]);
  await run("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
  return d.id;
}
/** What the invoice list says of the client or matter, which the section has to agree with. */
const listed = async (column: string, id: string) =>
  (
    await run<{ due: number; overdue: number; late: number; n: number }>(
      `select coalesce(sum(amount_due_cents) filter (where status = 'open'), 0)::float8 as due, coalesce(sum(amount_due_cents) filter (where display_status = 'past_due'), 0)::float8 as overdue,
              count(*) filter (where display_status = 'past_due')::int as late, count(*)::int as n from public.invoice_index where ${column} = $1`,
      [id],
    )
  ).rows[0]!;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-record-billing-"));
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

describe("a record's Billing section", () => {
  it("says what is due, what is late, what isn't billed yet, and the newest invoices", async () => {
    const before = await listed("matter_id", leaseRenewal);
    const id = await invoice(leaseRenewal, 41_000);
    await run("select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: leaseRenewal, minutes: 60, rate_cents: 20_000, narrative: "Read the lease", timekeeper_id: dana, work_date: today })]);
    as("dana");
    const matter = (await recordBilling("matter", leaseRenewal))!;
    expect(matter).toMatchObject({ dueCents: before.due + 41_000, overdueCents: before.overdue, overdueCount: before.late, invoiceCount: before.n + 1, creditCents: 0 });
    expect(matter.invoices[0]).toMatchObject({ id, status: "open", totalCents: 41_000, on: today, daysPastDue: 0 });
    expect(matter.unbilledCents).toBeGreaterThanOrEqual(20_000);
    const client = (await recordBilling("client", bellhaven))!;
    const all = await listed("client_id", bellhaven);
    expect(client).toMatchObject({ dueCents: all.due, overdueCents: all.overdue, overdueCount: all.late, invoiceCount: all.n });
    expect(client.invoices.length).toBe(Math.min(5, all.n));
    // The client's is the sum of their matters'.
    const matters = (await run<{ id: string }>("select id::text as id from public.matters where client_id = $1 and deleted_at is null", [bellhaven])).rows;
    const each = await Promise.all(matters.map((m) => recordBilling("matter", m.id)));
    expect(client.unbilledCents).toBe(each.reduce((s, m) => s + m!.unbilledCents!, 0));
  });

  it("leaves out a matter the reader can't open, and isn't there for someone who doesn't see billing", async () => {
    as("dana");
    const whole = (await recordBilling("client", bellhaven))!;
    const lease = (await recordBilling("matter", leaseRenewal))!;
    as("sam");
    const his = (await recordBilling("client", bellhaven))!;
    expect(his.dueCents).toBe(whole.dueCents - lease.dueCents);
    expect(his.unbilledCents).toBe(whole.unbilledCents! - lease.unbilledCents!);
    expect(his.invoiceCount).toBe(whole.invoiceCount - lease.invoiceCount);
    expect(await recordBilling("matter", leaseRenewal)).toBeNull();
    as("priya");
    expect(await recordBilling("client", bellhaven)).toBeNull();
    expect(await recordBilling("matter", leaseRenewal)).toBeNull();
    as("dana");
    expect(await recordBilling("client", "not-an-id")).toBeNull();
    expect(await recordBilling("client", contractDispute)).toBeNull();
  });
});

describe("the clients list", () => {
  it("shows what is due when the column is chosen, and exports it only to someone who sees billing", async () => {
    as("dana");
    const all = await listed("client_id", bellhaven);
    const row = (await list("cols=due,status")).find((r) => r.id === bellhaven)!;
    expect([row.dueCents, row.overdueInvoices]).toEqual([all.due, all.late]);
    // Not added up for a table that doesn't show it.
    expect((await list("")).find((r) => r.id === bellhaven)!.dueCents).toBe(0);
    const sheet = async () => {
      const done = await exportRecords("client", "cols=due,status", [bellhaven]);
      if (!done.ok) throw new Error(done.reason);
      return [done.sheet.header, done.sheet.rows[0]];
    };
    expect(await sheet()).toEqual([["Name", "Amount due", "Status"], ["Bellhaven Marine Supply Inc.", all.due / 100, "Lead"]]);
    as("priya");
    expect(await sheet()).toEqual([["Name", "Status"], ["Bellhaven Marine Supply Inc.", "Lead"]]);
  });

  it("puts a client with an overdue invoice under Needs attention, by the tab, its count and the filter alike", async () => {
    // No task is overdue, so an invoice is the only reason either client has.
    await db.asServer((q) => q.query("update public.tasks set completed_at = now() where workspace_id = $1 and completed_at is null", [firmId]));
    const filter = `more=${encodeURIComponent(JSON.stringify([["attention", "is", true]]))}&cols=attention`;
    const found = async () => {
      const tab = (await list("view=attention")).map((r) => [r.id, r.overdueInvoices]);
      const filtered = (await list(filter)).map((r) => [r.id, r.overdueInvoices]);
      expect(filtered).toEqual(tab);
      expect((await clientCounts()).attention).toBe(tab.length);
      return tab;
    };
    as("dana");
    const { late } = await listed("client_id", ridgeway);
    await invoice(SEED.matters.ridgewayAcquisition, 9_000, "net_15");
    expect((await found()).find(([c]) => c === ridgeway)?.[1] ?? 0).toBe(late);
    await db.asServer((q) => q.query("update public.billing_settings set clock_offset_seconds = clock_offset_seconds + 16 * 86400 where workspace_id = $1", [firmId]));
    expect((await found()).find(([c]) => c === ridgeway)?.[1]).toBeGreaterThan(late);
    // Not to a paralegal, whom the list may not tell that a client owes money.
    as("priya");
    expect(await found()).toEqual([]);
  });

  it("leaves out what isn't billed yet on a matter the reader can only view, since they could bill none of it", async () => {
    as("sam");
    expect(await recordBilling("matter", leaseRenewal)).toBeNull();
    await db.asServer((q) =>
      q.query("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by) values ($1, $2, $3, 'viewer', $4)", [firmId, sam, leaseRenewal, dana]),
    );
    const viewed = await recordBilling("matter", leaseRenewal);
    expect(viewed).toMatchObject({ unbilledCents: null, budget: { canSet: false } });
    expect(viewed!.invoiceCount).toBeGreaterThan(0);
    expect((await recordBilling("matter", contractDispute))!.unbilledCents).toBeGreaterThan(0);
    await db.asServer((q) => q.query("delete from public.access_grants where grantee_id = $1 and matter_id = $2", [sam, leaseRenewal]));
  });
});
