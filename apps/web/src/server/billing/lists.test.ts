import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { expenseTypeName } from "@/lib/billing-lists";

/**
 * The firm's expense types and flat fees on the server (M5, Slice 5d), against a local Postgres with the real migrations
 * and the seeded firm. Dana owns the firm, Sam is an attorney, Priya is a paralegal. The rules themselves are in
 * packages/db/test/billing-lists.test.ts.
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
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { removeExpenseType, removeFlatFee, saveExpenseType, saveFlatFee } = await import("@/app/(paper)/(app)/settings/invoicing/list-actions");
const { exportBilling, exportLedes } = await import("@/app/(paper)/(app)/invoices/export-actions");
const { saveExpense } = await import("@/app/(paper)/(app)/invoices/time/actions");
const { readExpenseTypesOn, readFlatFeesOn } = await import("./lists");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
const { contractDispute } = SEED.matters;
let dir: string;
let today: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const types = () => asViewer((q, v) => readExpenseTypesOn(q, v.firm.id));
const fees = () => asViewer((q, v) => readFlatFeesOn(q, v.firm.id));
const offered = async () => (await types()).filter((t) => !t.removed).map((t) => t.name);
const keyOf = async (name: string) => (await types()).find((t) => t.name === name)!.key;
const spend = (expenseType: string, description: string) => saveExpense(null, null, { matterId: contractDispute, incurredOn: today, expenseType, description, quantity: 1, unitCents: 2_500, billable: true }, null);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-billing-lists-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
  today = (await db.asServer((q) => q.query<{ d: string }>("select private.billing_today($1)::text as d", [SEED.firmId]))).rows[0]!.d;
}, 240_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("expense types", () => {
  it("are read by everyone, by name with Other last, and changed by owners and admins", async () => {
    as("priya");
    expect(await offered()).toEqual(["Copies", "Courier", "Court reporter", "Expert", "Filing fee", "Travel", "Other"]);
    as("sam");
    expect(await saveExpenseType({ key: null, name: "Mediator", ledesCode: "E121" })).toEqual({ ok: false, message: "Only owners and admins change invoicing settings." });
    as("dana");
    expect(await saveExpenseType({ key: null, name: " Mediator ", ledesCode: "E121" })).toEqual({ ok: true });
    expect(await saveExpenseType({ key: null, name: "mediator", ledesCode: "E121" })).toEqual({ ok: false, field: "name", message: "The firm has a type with this name." });
    expect(await saveExpenseType({ key: null, name: "Parking", ledesCode: "E999" })).toMatchObject({ ok: false });
    expect(await offered()).toContain("Mediator");
  });

  it("a paralegal records with one, and exports give its name and its code", async () => {
    as("priya");
    const key = await keyOf("Mediator");
    expect(await spend(key, "Lists: half day")).toMatchObject({ ok: true });
    as("dana");
    const file = await exportBilling({ list: "expenses", format: "csv", from: today, to: today, everyone: true });
    if (!file.ok) throw new Error(file.message);
    expect(String(file.content).split("\r\n").find((l) => l.includes("Lists: half day"))).toContain("Mediator");

    const made = await db.asMember(dana, async (q) => {
      const x = (await q.query<{ id: string }>("select id::text from public.expenses where description = 'Lists: half day'")).rows[0]!;
      const d = (await q.query<{ id: string; version: number }>("select id::text, version from public.invoice_create_draft($1)", [contractDispute])).rows[0]!;
      const lines = [
        { kind: "expense", quantity: 1, rate_cents: 2500, description: "Half day", expense_id: x.id },
        { kind: "expense", quantity: 1, rate_cents: 100, description: "Typed in" },
      ];
      await q.query("select public.invoice_save_draft($1, $2, '{}'::jsonb, $3::jsonb)", [d.id, d.version, JSON.stringify(lines)]);
      await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
      return d.id;
    });
    const ledes = await exportLedes({ invoiceId: made, taxId: "123456789", clientCode: "BELL-01", matterCode: "7731", was: { taxId: null, clientCode: null, matterCode: null } });
    if (!ledes.ok) throw new Error(ledes.message);
    const [, , half, typed] = ledes.content.split("\r\n");
    expect(half).toContain("|E121|");
    // One typed into the invoice has no type, so it goes out as Other.
    expect(typed).toContain("|E124|");

    // The file stays as it was sent when the type's code changes.
    expect(await saveExpenseType({ key, name: "Mediator", ledesCode: "E123" })).toEqual({ ok: true });
    const again = await exportLedes({ invoiceId: made, taxId: null, clientCode: "BELL-01", matterCode: "7731", was: { taxId: "12-3456789", clientCode: "BELL-01", matterCode: "7731" } });
    expect(again).toMatchObject({ ok: true, content: ledes.content });
    expect(await saveExpenseType({ key, name: "Mediator", ledesCode: "E121" })).toEqual({ ok: true });
  });

  it("one in use leaves the choices and keeps its name on what has it", async () => {
    as("dana");
    const key = await keyOf("Mediator");
    expect(await removeExpenseType(key)).toEqual({ ok: true, kept: true });
    expect(await offered()).not.toContain("Mediator");
    expect(expenseTypeName(await types(), key)).toBe("Mediator");
    as("priya");
    expect(await spend(key, "Lists: too late")).toEqual({ ok: false, message: "This expense type was removed. Choose another." });
    as("dana");
    expect(await removeExpenseType(key)).toEqual({ ok: false, message: "This type was removed. Reload to see the list as it is." });
    // Undo: the same name brings back the same type.
    expect(await saveExpenseType({ key: null, name: "Mediator", ledesCode: "E121" })).toEqual({ ok: true });
    expect(await keyOf("Mediator")).toBe(key);
    expect(await removeExpenseType(await keyOf("Expert"))).toMatchObject({ ok: true });
    expect(await removeExpenseType("other")).toMatchObject({ ok: false });
  });
});

describe("flat fees", () => {
  it("are read by whoever sees billing, and changed by owners and admins", async () => {
    as("priya");
    expect(await fees()).toEqual([]);
    as("sam");
    expect((await fees()).map((f) => f.name)).toEqual(["Demand letter", "Lease review", "LLC formation"]);
    expect(await saveFlatFee({ id: null, name: "Will", description: "", priceCents: 40_000 })).toMatchObject({ ok: false, message: "Only owners and admins change invoicing settings." });
    as("dana");
    expect(await saveFlatFee({ id: null, name: "Will", description: "  ", priceCents: 40_000 })).toEqual({ ok: true });
    const will = (await fees()).find((f) => f.name === "Will")!;
    expect(will).toMatchObject({ description: "Will", priceCents: 40_000 });
    expect(await saveFlatFee({ id: will.id, name: "Simple will", description: "Preparing a will", priceCents: 45_000 })).toEqual({ ok: true });
    expect(await saveFlatFee({ id: will.id, name: "lease review", description: "", priceCents: 1 })).toEqual({ ok: false, field: "name", message: "The firm has a flat fee with this name." });
    expect(await saveFlatFee({ id: will.id, name: "Simple will", description: "", priceCents: -1 })).toMatchObject({ ok: false });
    expect(await removeFlatFee(will.id)).toEqual({ ok: true });
    expect(await removeFlatFee(will.id)).toEqual({ ok: false, message: "This flat fee was removed. Reload to see the list as it is." });
  });
});

describe("before the live database has the lists", () => {
  it("the types are the seven every firm starts with, and there are no flat fees", async () => {
    const early = { query: async () => ({ rows: [{ on: false }] }) } as never;
    expect((await readExpenseTypesOn(early, SEED.firmId)).map((t) => [t.key, t.ledesCode])).toEqual([
      ["copies", "E101"],
      ["courier", "E107"],
      ["court_reporter", "E115"],
      ["expert", "E119"],
      ["filing_fee", "E112"],
      ["travel", "E110"],
      ["other", "E124"],
    ]);
    expect(await readFlatFeesOn(early, SEED.firmId)).toEqual([]);
  });
});
