import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Getting paid on the server (M5, slice 3a), against a local Postgres with the real migrations and the seeded firm:
 * the pay link, the simulated processor and its signed events, Record payment, and the simulated clock. Dana owns
 * the firm; Priya is a paralegal and sees no billing.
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

const { advanceBillingClock, invoicePayLink, recordPayment } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { payLinkToken, signEvent, billingWebhookSecret, verifyEventSignature, isPayLinkToken } = await import("./pay-link");
const { PayError, SimulatedProvider, receiveProviderEvent } = await import("./provider");
const { readPayPage, readPaymentsOn, readInvoicePaymentsOn, settleDueTransfers } = await import("./payments");
const { asViewer } = await import("@/server/sql");

const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const provider = () => new SimulatedProvider(process.env);
const key = () => crypto.randomUUID();
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};

/** A new open invoice on the contract dispute for `cents`, finalized by Dana. */
async function openInvoice(cents: number): Promise<string> {
  return db.asMember(dana, async (q) => {
    const made = await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute]);
    const d = made.rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([{ kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: cents }]),
    ]);
    await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
    return d.id;
  });
}

async function invoiceRow(id: string) {
  return (await db.asServer((q) => q.query<{ status: string; amount_due_cents: number }>("select status::text as status, amount_due_cents::int as amount_due_cents from public.invoices where id = $1", [id]))).rows[0]!;
}

/** Makes the link as Dana and returns its token. */
async function linkFor(id: string): Promise<string> {
  as("dana");
  const r = ok(await invoicePayLink(id));
  return r.path.replace("/pay/", "");
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-payments-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, firmId))!, priya: (await memberOf(db, priya, firmId))! };
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("the pay link", () => {
  it("is the same for an invoice every time, is 43 URL-safe characters, and opens only that invoice's page", async () => {
    const id = await openInvoice(30000);
    const token = await linkFor(id);
    expect(token).toBe(payLinkToken(id));
    expect(isPayLinkToken(token)).toBe(true);
    const view = await readPayPage(token, false);
    expect(view).toMatchObject({ status: "open", amountDueCents: 30000, clientName: "Bellhaven Marine Supply Inc.", firmName: "Marrow & Lisle LLP" });
    expect(await readPayPage(payLinkToken(crypto.randomUUID()), false)).toBeNull();
    expect(await readPayPage("not-a-token", false)).toBeNull();
  });

  it("a paralegal can't make one", async () => {
    const id = await openInvoice(30000);
    as("priya");
    expect(await invoicePayLink(id)).toMatchObject({ ok: false });
  });
});

describe("the processor's events", () => {
  it("are believed only with the webhook secret's signature, within five minutes", async () => {
    const secret = billingWebhookSecret(process.env);
    const body = JSON.stringify({ id: "evt_x", type: "payment_intent.succeeded", data: { object: { id: "pi_sim_x" } } });
    const now = 1_800_000_000;
    expect(verifyEventSignature(body, signEvent(body, secret, now), secret, now)).toBe(true);
    expect(verifyEventSignature(body, signEvent(body, secret, now), secret, now + 301)).toBe(false);
    expect(verifyEventSignature(body, signEvent(body, "another secret entirely, long enough", now), secret, now)).toBe(false);
    expect(verifyEventSignature(`${body} `, signEvent(body, secret, now), secret, now)).toBe(false);
    expect(verifyEventSignature(body, null, secret, now)).toBe(false);
    expect((await receiveProviderEvent(body, "t=1,v1=00")).status).toBe(400);
    const unknown = JSON.stringify({ id: "evt_unknown", type: "payment_intent.succeeded", data: { object: { id: "pi_sim_nothing" } } });
    expect((await receiveProviderEvent(unknown, signEvent(unknown, secret, Date.now() / 1000))).status).toBe(404);
  });
});

describe("paying by card", () => {
  it("4242 pays the amount due, with Stripe's fee charged to operating; the same event twice applies once", async () => {
    const id = await openInvoice(25000);
    const token = await linkFor(id);
    const ref = { token, key: key() };
    const intent = await provider().confirmCard(ref, "4242424242424242");
    expect(intent).toMatchObject({ status: "succeeded", amountCents: 25000, cardLast4: "4242" });
    expect(await invoiceRow(id)).toMatchObject({ status: "paid", amount_due_cents: 0 });
    as("dana");
    const [paid] = await asViewer((q) => readInvoicePaymentsOn(q, id));
    expect(paid).toMatchObject({ method: "card", status: "succeeded", feeCents: 755, destination: "operating" });
    // A second confirm with the same key changes nothing and starts nothing.
    expect(await provider().confirmCard(ref, "4242424242424242")).toMatchObject({ id: intent.id, status: "succeeded" });
    // The processor sending an event again: applied once.
    const secret = billingWebhookSecret(process.env);
    const body = JSON.stringify({ id: "evt_again", type: "payment_intent.payment_failed", data: { object: { id: intent.id } } });
    expect(await receiveProviderEvent(body, signEvent(body, secret, Date.now() / 1000))).toEqual({ status: 200, outcome: "ignored" });
    expect(await receiveProviderEvent(body, signEvent(body, secret, Date.now() / 1000))).toEqual({ status: 200, outcome: "duplicate" });
    expect((await readPayPage(token, false))!.status).toBe("paid");
  });

  it("0002 is declined and nothing is paid; 3220 asks to authenticate, then pays", async () => {
    const id = await openInvoice(40000);
    const token = await linkFor(id);
    expect(await provider().confirmCard({ token, key: key() }, "4000000000000002")).toMatchObject({ status: "failed", failureMessage: "Your card was declined.", cardLast4: "0002" });
    expect(await invoiceRow(id)).toMatchObject({ status: "open", amount_due_cents: 40000 });
    const ref = { token, key: key() };
    expect(await provider().confirmCard(ref, "4000000000003220")).toMatchObject({ status: "requires_action" });
    expect(await provider().authenticate(ref, true)).toMatchObject({ status: "succeeded", cardLast4: "3220" });
    expect(await invoiceRow(id)).toMatchObject({ status: "paid" });
  });

  it("only test cards are taken, and a failed authentication pays nothing", async () => {
    const id = await openInvoice(10000);
    const token = await linkFor(id);
    await expect(provider().confirmCard({ token, key: key() }, "5555555555554444")).rejects.toBeInstanceOf(PayError);
    const ref = { token, key: key() };
    await provider().confirmCard(ref, "4000000000003220");
    expect(await provider().authenticate(ref, false)).toMatchObject({ status: "failed" });
    expect(await invoiceRow(id)).toMatchObject({ status: "open", amount_due_cents: 10000 });
  });
});

describe("a card payment that was started and left", () => {
  it("doesn't hold the invoice: the next attempt ends it and pays", async () => {
    const id = await openInvoice(45000);
    const token = await linkFor(id);
    // The client reaches the bank's step and closes the tab.
    const left = await provider().confirmCard({ token, key: key() }, "4000000000003220");
    expect(left.status).toBe("requires_action");
    // They come back (a new page, so a new key) and pay.
    const paid = await provider().confirmCard({ token, key: key() }, "4242424242424242");
    expect(paid).toMatchObject({ status: "succeeded", amountCents: 45000 });
    expect(await invoiceRow(id)).toMatchObject({ status: "paid" });
    const rows = await db.asServer((q) => q.query<{ status: string }>("select status::text as status from public.payments where invoice_id = $1 order by created_at", [id]));
    expect(rows.rows.map((r) => r.status)).toEqual(["failed", "succeeded"]);
  });
});

describe("events this doesn't act on", () => {
  it("are acknowledged when signed, and refused when not", async () => {
    const body = JSON.stringify({ id: "evt_other_1", type: "charge.updated", data: { object: { id: "pi_sim_nothing" } } });
    const at = Math.floor(Date.now() / 1000);
    expect(await receiveProviderEvent(body, signEvent(body, billingWebhookSecret(process.env), at))).toEqual({ status: 200, outcome: "ignored" });
    expect((await receiveProviderEvent(body, "t=1,v1=00")).status).toBe(400);
  });
});

describe("online payment", () => {
  it("is on for a local database, and on a hosted one only when asked for", async () => {
    const { onlinePaymentsOn } = await import("./payments");
    expect(onlinePaymentsOn({})).toBe(true);
    expect(onlinePaymentsOn({ VERCEL: "1" })).toBe(false);
    expect(onlinePaymentsOn({ VERCEL: "1", SPECTOR_BILLING_TEST_PAYMENTS: "1" })).toBe(false);
    expect(onlinePaymentsOn({ VERCEL: "1", SPECTOR_BILLING_TEST_PAYMENTS: "true" })).toBe(true);
  });
});

describe("the pay page's attempt limits", () => {
  it("count each attempt on a link, and stop the eleventh in an hour", async () => {
    const { countPayAttempt, countPayView } = await import("./payments");
    const token = await linkFor(await openInvoice(1000));
    expect(await countPayView("local")).toBe("ok");
    for (let i = 0; i < 10; i++) expect(await countPayAttempt(token, "local")).toBe("ok");
    expect(await countPayAttempt(token, "local")).toBe("limited");
    // Another invoice's link is not held up by it.
    expect(await countPayAttempt(await linkFor(await openInvoice(1000)), "local")).toBe("ok");
  });
});

describe("paying by bank transfer", () => {
  it("processes for three business days on the firm's clock, holds the invoice, then settles", async () => {
    const id = await openInvoice(70000);
    const token = await linkFor(id);
    const intent = await provider().createIntent({ token, key: key() }, "bank_transfer");
    expect(intent).toMatchObject({ status: "processing", amountCents: 70000 });
    expect(intent.settlesOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await readPayPage(token, false)).toMatchObject({ processingCents: 70000 });
    // Nothing more can start while it is on its way.
    await expect(provider().confirmCard({ token, key: key() }, "4242424242424242")).rejects.toMatchObject({ reason: "in_flight" });
    expect(await settleDueTransfers(firmId)).toBe(0);
    as("dana");
    expect(ok(await advanceBillingClock({ days: 7 })).settled).toBeGreaterThanOrEqual(1);
    expect(await invoiceRow(id)).toMatchObject({ status: "paid" });
  });
});

describe("Record payment", () => {
  it("takes part of what is due, then the rest; refuses more than is due and a transfer from trust into trust", async () => {
    const id = await openInvoice(50000);
    as("dana");
    ok(await recordPayment(id, key(), { method: "check", amountCents: 20000, receivedOn: "2020-01-02", reference: "Check 1001", destination: "operating" }));
    expect(await invoiceRow(id)).toMatchObject({ status: "open", amount_due_cents: 30000 });
    expect(await recordPayment(id, key(), { method: "wire", amountCents: 30001, receivedOn: "2020-01-02", reference: "", destination: "operating" })).toMatchObject({ ok: false });
    expect(await recordPayment(id, key(), { method: "trust_transfer", amountCents: 100, receivedOn: "2020-01-02", reference: "", destination: "trust" })).toMatchObject({ ok: false });
    ok(await recordPayment(id, key(), { method: "trust_transfer", amountCents: 30000, receivedOn: "2020-01-02", reference: "Retainer applied", destination: "operating" }));
    expect(await invoiceRow(id)).toMatchObject({ status: "paid", amount_due_cents: 0 });
  });

  it("the same key records once", async () => {
    const id = await openInvoice(9000);
    as("dana");
    const k = key();
    ok(await recordPayment(id, k, { method: "cash", amountCents: 1000, receivedOn: "2020-01-02", reference: "", destination: "trust" }));
    ok(await recordPayment(id, k, { method: "cash", amountCents: 1000, receivedOn: "2020-01-02", reference: "", destination: "trust" }));
    expect(await invoiceRow(id)).toMatchObject({ amount_due_cents: 8000 });
  });
});

describe("the Payments list", () => {
  it("lists the seeded payments with the month's figures, and none for a paralegal", async () => {
    as("dana");
    const { rows, summary } = await asViewer((q) => readPaymentsOn(q, firmId));
    expect(rows.some((p) => p.method === "check" && p.reference === "Check 4418")).toBe(true);
    expect(rows.some((p) => p.status === "failed" && p.cardLast4 === "0002")).toBe(true);
    expect(rows.every((p) => p.status !== "requires_payment_method")).toBe(true);
    expect(summary.processingCents).toBeGreaterThanOrEqual(0);
    as("priya");
    expect((await asViewer((q) => readPaymentsOn(q, firmId))).rows).toEqual([]);
  });
});
