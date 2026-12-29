import { invoiceTotals, lineAmountCents, type Discount, type LineKind } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, SEED_INVOICES, seedLocalInvoices, seedLocalRetainers, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * The local firm's invoices (seed-invoices.ts): twelve, made through the real functions, dated back from the day
 * the seed runs. Priya is a paralegal and reads none; the Ridgeway ones sit behind its wall.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;

interface Row {
  id: string;
  number: string | null;
  number_year: number | null;
  number_sequence: number | null;
  status: string;
  display_status: string;
  matter_id: string;
  total_cents: number;
  amount_due_cents: number;
  days_past_due: number;
}
let pg: TestPg;
let db: SpectorDb;
let all: Row[];
const list = (who: string) =>
  db.asMember(who, (q) =>
    q.query<Row>(
      "select id::text as id, number, number_year, number_sequence, status::text as status, display_status, matter_id::text as matter_id, total_cents, amount_due_cents, days_past_due from public.invoice_index order by finalized_at nulls last, created_at",
    ),
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  all = (await list(dana)).rows;
});

describe("the local firm's invoices", () => {
  it("there is one in every state the list shows", () => {
    expect(all).toHaveLength(SEED_INVOICES.length);
    const count = (s: string) => all.filter((r) => r.display_status === s).length;
    expect({ draft: count("draft"), open: count("open"), past_due: count("past_due"), paid: count("paid"), void: count("void"), uncollectible: count("uncollectible") }).toEqual({
      draft: 2,
      open: 2,
      past_due: 2,
      paid: 4,
      void: 1,
      uncollectible: 1,
    });
    // The seed counts back from the UTC day and the list counts from the firm's day (New York): between midnight
    // UTC and midnight there, the firm is a day behind, so 17.
    const late = all.filter((r) => r.display_status === "past_due").map((r) => r.days_past_due);
    expect(late).toHaveLength(2);
    expect(late[0]).toBe(late[1]);
    expect([17, 18]).toContain(late[0]);
  });

  it("numbers start at ML-…-0137 and run in finalization order without gaps", () => {
    const numbered = all.filter((r) => r.number !== null);
    expect(numbered).toHaveLength(10);
    expect(numbered[0]!.number).toMatch(/^ML-\d{4}-0137$/);
    for (let i = 1; i < numbered.length; i += 1) {
      const [a, b] = [numbered[i - 1]!, numbered[i]!];
      // A new year starts again at 1; inside a year each number is the one before plus one.
      expect(b.number_sequence).toBe(b.number_year === a.number_year ? a.number_sequence! + 1 : 1);
    }
    // The void invoice keeps its number in the run.
    expect(numbered.some((r) => r.status === "void")).toBe(true);
  });

  it("every stored total is what the editor's arithmetic gives for its lines", async () => {
    for (const r of all) {
      const lines = await db.asMember(dana, (q) =>
        q.query<{ kind: LineKind; minutes: number | null; quantity: number | null; rate_cents: number; amount_cents: number }>(
          "select kind::text as kind, minutes, quantity, rate_cents, amount_cents from public.invoice_lines where invoice_id = $1 order by position",
          [r.id],
        ),
      );
      const inv = (
        await db.asMember(dana, (q) =>
          q.query<{ discount_kind: "percent" | "amount" | null; discount_value: number | null; subtotal_cents: number; discount_cents: number }>(
            "select discount_kind, discount_value, subtotal_cents, discount_cents from public.invoices where id = $1",
            [r.id],
          ),
        )
      ).rows[0]!;
      const discount: Discount | null =
        inv.discount_kind === "percent" ? { kind: "percent", basisPoints: inv.discount_value! } : inv.discount_kind === "amount" ? { kind: "amount", cents: inv.discount_value! } : null;
      const amounts = lines.rows.map((l) => lineAmountCents({ kind: l.kind, minutes: l.minutes ?? undefined, quantity: l.quantity ?? undefined, rateCents: l.rate_cents }, 6));
      expect(lines.rows.map((l) => l.amount_cents), r.number ?? "draft").toEqual(amounts);
      const t = invoiceTotals(amounts.map((amountCents) => ({ amountCents })), discount);
      expect(lines.rows.length, r.number ?? "draft").toBeGreaterThan(0);
      expect({ sub: inv.subtotal_cents, off: inv.discount_cents, total: r.total_cents }, r.number ?? "draft").toEqual({ sub: t.subtotalCents, off: t.discountCents, total: t.totalCents });
    }
  });

  it("the story's amounts: a one-third discount, a courtesy invoice at $0.00, a paid one owing nothing", () => {
    const of = (key: string) => all[SEED_INVOICES.filter((i) => i.then !== "draft").findIndex((i) => i.key === key)]!;
    expect(of("leasePastDueDiscount")).toMatchObject({ total_cents: 202010, display_status: "past_due" });
    expect(of("leaseCourtesy")).toMatchObject({ total_cents: 0, status: "paid" });
    expect(of("disputePaid")).toMatchObject({ status: "paid", amount_due_cents: 0 });
    expect(of("disputePaid").total_cents).toBeGreaterThan(0);
    expect(all.find((r) => r.status === "draft" && r.matter_id === SEED.matters.contractDispute)!.total_cents).toBe(192500);
  });

  it("paid invoices are paid by real payments: a check, a transfer from trust and a wire, a card with its fee; one is part paid with a declined card", async () => {
    const of = (key: string) => all[SEED_INVOICES.filter((i) => i.then !== "draft").findIndex((i) => i.key === key)]!;
    const payments = await db.asMember(dana, (q) =>
      q.query<{ invoice_id: string; method: string; status: string; amount_cents: number; fee_cents: number; reference: string | null; card_last4: string | null }>(
        "select invoice_id::text as invoice_id, method::text as method, status::text as status, amount_cents::int as amount_cents, fee_cents::int as fee_cents, reference, card_last4 from public.payments order by created_at",
      ),
    );
    const on = (key: string) => payments.rows.filter((p) => p.invoice_id === of(key).id);
    expect(on("disputePaid")).toMatchObject([{ method: "check", status: "succeeded", reference: "Check 4418", fee_cents: 0 }]);
    expect(on("leasePaid")).toMatchObject([
      { method: "trust_transfer", status: "succeeded", amount_cents: 250000 },
      { method: "wire", status: "succeeded" },
    ]);
    const card = on("ridgewayPaid");
    expect(card).toMatchObject([{ method: "card", status: "succeeded", card_last4: "4242" }]);
    expect(card[0]!.fee_cents).toBeGreaterThan(0);
    expect(on("leaseCourtesy")).toEqual([]);
    for (const key of ["disputePaid", "leasePaid", "ridgewayPaid"]) {
      expect(on(key).reduce((t, p) => t + p.amount_cents, 0)).toBe(of(key).total_cents);
    }
    const partly = on("disputePastDue");
    expect(partly.map((p) => [p.method, p.status, p.card_last4])).toEqual([
      ["check", "succeeded", null],
      ["card", "failed", "0002"],
    ]);
    expect(of("disputePastDue")).toMatchObject({ display_status: "past_due", amount_due_cents: of("disputePastDue").total_cents - 500000 });
  });

  it("there is a retainer request paid by check into trust, and one still waiting, added once", async () => {
    const requests = async () =>
      (
        await db.asMember(dana, (q) =>
          q.query("select r.matter_id::text as matter, r.status, r.amount_cents::int as asked, r.received_cents::int as received, (select string_agg(p.method::text || ' ' || p.destination::text, ',') from public.payments p where p.retainer_id = r.id) as paid from public.retainer_requests r order by r.created_at"),
        )
      ).rows;
    const two = [
      { matter: SEED.matters.leaseRenewal, status: "paid", asked: 500000, received: 500000, paid: "check trust" },
      { matter: SEED.matters.contractDispute, status: "open", asked: 750000, received: 0, paid: null },
    ];
    expect(await requests()).toEqual(two);
    // A computer whose billing clock was moved keeps its day.
    await pg.query("update public.billing_settings set clock_offset_seconds = 86400 where workspace_id = $1", [firmId]);
    await seedLocalRetainers(db);
    expect(await requests()).toEqual(two);
    expect((await pg.query("select clock_offset_seconds::int as s from public.billing_settings where workspace_id = $1", [firmId])).rows).toEqual([{ s: 86400 }]);
    await pg.query("update public.billing_settings set clock_offset_seconds = 0 where workspace_id = $1", [firmId]);
  });

  it("the paralegal reads none, and the attorney reads those on his matters", async () => {
    expect((await list(priya)).rows).toHaveLength(0);
    const sams = (await list(sam)).rows;
    expect(sams.length).toBeGreaterThan(0);
    expect(sams.every((r) => r.matter_id !== SEED.matters.leaseRenewal)).toBe(true);
    expect(sams.some((r) => r.matter_id === SEED.matters.ridgewayAcquisition)).toBe(true);
  });

  it("seeding twice changes nothing, and the firm's clock is back to now", async () => {
    await seedLocalInvoices(db);
    expect((await list(dana)).rows.map((r) => r.id)).toEqual(all.map((r) => r.id));
    const s = await pg.query<{ clock_offset_seconds: number }>("select clock_offset_seconds from public.billing_settings where workspace_id = $1", [firmId]);
    expect(s.rows[0]!.clock_offset_seconds).toBe(0);
  });
});
