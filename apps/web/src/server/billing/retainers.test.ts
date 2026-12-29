import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { retainerEventText } from "@/lib/billing-retainers";

/**
 * Retainer requests on the server (M5, Slice 5c), against a local Postgres with the real migrations and the seeded firm.
 * Dana owns the firm; Priya is a paralegal and sees no billing. Mail goes to this computer's disk.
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

const { cancelRetainer, recordRetainerPayment, requestRetainer, retainerPayLink, retainerSetup, sendRetainer } = await import("@/app/(paper)/(app)/invoices/retainers/actions");
const { advanceBillingClock } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { deliverDueEmail, readLocalEmails } = await import("./email");
const { paymentSheetOn } = await import("./exports");
const { readPaymentsOn, readPayPage } = await import("./payments");
const { payLinkToken } = await import("./pay-link");
const { PayError, SimulatedProvider } = await import("./provider");
const { recordBillingOn } = await import("./record");
const { readRetainerOn, readRetainerPage, readRetainersOn } = await import("./retainers");
const { asViewer } = await import("@/server/sql");

const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const CLIENT = { name: "Marcus Hale", email: "marcus.hale@example.com" };
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
let today: string;
/** Past the week the billing clock moves in one test. */
let later: string;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const key = () => crypto.randomUUID();
const provider = () => new SimulatedProvider(process.env);
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};
const ask = async (cents: number, more: Partial<Parameters<typeof requestRetainer>[0]> = {}) => {
  as("dana");
  const r = ok(await requestRetainer({ matterId: dispute, key: key(), amountCents: cents, dueOn: later, note: "", to: [], ...more }));
  return { ...r, token: r.path.replace("/pay/", "") };
};
const detail = async (id: string) => (await asViewer((q) => readRetainerOn(q, firmId, id)))!;
const mailAbout = (cents: string) => readLocalEmails().filter((m) => m.subject.includes(cents));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-retainers-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, firmId))!, priya: (await memberOf(db, priya, firmId))! };
  today = (await db.asServer((q) => q.query<{ d: string }>("select private.billing_today($1)::text as d", [firmId]))).rows[0]!.d;
  later = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("asking", () => {
  it("starts from the matter's billing contacts, and refuses someone who sees no billing", async () => {
    await db.asServer((q) => q.query("update public.people set client_roles = array['billing_contact'] where email = 'marcus.hale@example.com'"));
    as("dana");
    const { setup } = ok(await retainerSetup(dispute));
    expect(setup).toMatchObject({ matterId: dispute, firmName: "Marrow & Lisle LLP", contacts: [CLIENT], today, emailOn: true });
    as("priya");
    expect(await retainerSetup(dispute)).toMatchObject({ ok: false });
    expect(await requestRetainer({ matterId: dispute, key: key(), amountCents: 100, dueOn: today, note: "", to: [] })).toEqual({ ok: false, message: "This matter isn't there any more, or you can't see its billing." });
  });

  it("a matter closed since the page was opened takes no request", async () => {
    as("dana");
    const matterId = SEED.matters.ridgewayAcquisition;
    expect(await retainerSetup(matterId)).toMatchObject({ ok: true });
    await db.asServer((q) => q.query("update public.matters set status = 'closed' where id = $1", [matterId]));
    expect(await retainerSetup(matterId)).toMatchObject({ ok: false });
    expect(await requestRetainer({ matterId, key: key(), amountCents: 100, dueOn: today, note: "", to: [] })).toEqual({ ok: false, message: "This matter is closed. Reopen it to ask for a retainer." });
  });

  it("emails the request at once with a link that opens its page; a second press asks once", async () => {
    const k = key();
    const one = await ask(511100, { key: k, note: "For the hearing.", to: [CLIENT] });
    const two = await ask(511100, { key: k, note: "For the hearing.", to: [CLIENT] });
    expect(one.sent).toBe(true);
    expect(two.id).toBe(one.id);
    const mail = mailAbout("$5,111.00");
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ kind: "retainer", to: [{ name: "Marcus Hale", address: "marcus.hale@example.com" }], replyTo: people.dana.email, attachments: [] });
    expect(mail[0]!.text).toContain("For the hearing.");
    expect(mail[0]!.text).toContain(one.path);
    expect(mail[0]!.text).toContain("held in trust");
    expect(await readRetainerPage(one.token, false)).toMatchObject({ status: "open", amountCents: 511100, leftCents: 511100, clientName: "Bellhaven Marine Supply Inc.", note: "For the hearing." });
    as("dana");
    expect((await detail(one.id)).events.map(retainerEventText)).toEqual([expect.stringContaining("asked for $5,111.00"), expect.stringContaining("sent it by email to marcus.hale@example.com")]);
  });

  it("with nobody named, sends nothing and gives the link", async () => {
    const before = readLocalEmails().length;
    const r = await ask(1200);
    expect(r.sent).toBeNull();
    expect(readLocalEmails()).toHaveLength(before);
    expect(ok(await retainerPayLink(r.id)).path).toBe(r.path);
  });

  it("says what is wrong with a day in the past or an amount of nothing", async () => {
    as("dana");
    const input = { matterId: dispute, key: key(), amountCents: 100, dueOn: "2020-01-01", note: "", to: [] };
    expect(await requestRetainer(input)).toEqual({ ok: false, message: "Choose a day from today to a year from now." });
    expect(await requestRetainer({ ...input, dueOn: today, amountCents: 0 })).toMatchObject({ ok: false });
  });
});

describe("paying", () => {
  it("by card puts the whole amount into trust, charges the fee to operating and sends a receipt", async () => {
    const r = await ask(200000, { to: [CLIENT] });
    const paid = await provider().confirmCard({ on: "retainer", token: r.token, key: key(), expectedCents: 200000 }, "4242424242424242");
    expect(paid).toMatchObject({ status: "succeeded", amountCents: 200000 });
    await deliverDueEmail(firmId);
    as("dana");
    const d = await detail(r.id);
    expect(d).toMatchObject({ status: "paid", state: "paid", receivedCents: 200000 });
    expect(d.payments).toMatchObject([{ method: "card", destination: "trust", amountCents: 200000, feeCents: 5830 }]);
    expect(mailAbout("$2,000.00 received")).toHaveLength(1);
    // The Payments list and its export say what it was for, and count it into trust.
    const listed = await asViewer((q) => readPaymentsOn(q, firmId));
    expect(listed.rows.find((p) => p.retainerId === r.id)).toMatchObject({ invoiceId: null, clientName: "Bellhaven Marine Supply Inc.", destination: "trust" });
    expect(listed.summary.intoTrustThisMonthCents).toBeGreaterThanOrEqual(200000);
    const sheet = await asViewer((q) => paymentSheetOn(q, firmId, { from: today, to: today }));
    expect(sheet.rows.some((cells) => cells.includes("Retainer request"))).toBe(true);
  });

  it("a request's link pays only a request, and an invoice's only an invoice", async () => {
    const r = await ask(3000);
    await expect(provider().confirmCard({ token: r.token, key: key() }, "4242424242424242")).rejects.toBeInstanceOf(PayError);
    expect(await readPayPage(r.token, false)).toBeNull();
    expect(await readRetainerPage(payLinkToken(crypto.randomUUID()), false)).toBeNull();
  });

  it("the card that opens a dispute on an invoice opens none here", async () => {
    const r = await ask(4000);
    await provider().confirmCard({ on: "retainer", token: r.token, key: key() }, "4000000000000259");
    as("dana");
    expect((await detail(r.id)).payments).toMatchObject([{ status: "succeeded", disputeStatus: null }]);
  });

  it("a check in part leaves the rest for the client; a transfer for the rest processes, then settles", async () => {
    const r = await ask(100000);
    ok(await recordRetainerPayment(r.id, key(), { method: "check", amountCents: 40000, receivedOn: today, reference: "Check 12" }));
    expect(await detail(r.id)).toMatchObject({ state: "part_paid", receivedCents: 40000 });
    expect(await recordRetainerPayment(r.id, key(), { method: "wire", amountCents: 60001, receivedOn: today, reference: "" })).toMatchObject({ ok: false, message: expect.stringContaining("more than what's left") });
    await provider().createIntent({ on: "retainer", token: r.token, key: key(), expectedCents: 60000 }, "bank_transfer");
    expect(await detail(r.id)).toMatchObject({ state: "processing", processingCents: 60000 });
    expect(await cancelRetainer(r.id)).toMatchObject({ ok: false, message: expect.stringContaining("bank transfer is on its way") });
    ok(await advanceBillingClock({ days: 7 }));
    expect(await detail(r.id)).toMatchObject({ status: "paid", receivedCents: 100000, processingCents: 0 });
  });

  it("a canceled request takes no payment, and its page says only that", async () => {
    const r = await ask(5000);
    ok(await cancelRetainer(r.id));
    expect(await readRetainerPage(r.token, false)).toEqual({ status: "canceled", firmName: "Marrow & Lisle LLP" });
    await expect(provider().confirmCard({ on: "retainer", token: r.token, key: key() }, "4242424242424242")).rejects.toMatchObject({ reason: "not_payable", message: "This request can no longer be paid here." });
    expect(await sendRetainer(r.id, [CLIENT])).toMatchObject({ ok: false });
  });
});

describe("who sees them", () => {
  it("the firm's list and a matter's Billing section, for whoever sees its billing", async () => {
    as("dana");
    const { rows } = await asViewer((q) => readRetainersOn(q, firmId));
    expect(rows.length).toBeGreaterThan(5);
    const onMatter = await asViewer((q) => recordBillingOn(q, firmId, "matter", dispute));
    expect(onMatter!.canAskRetainer).toBe(true);
    expect(onMatter!.retainers!.length).toBeGreaterThan(0);
    expect(onMatter!.retainers!.every((r) => r.status === "open" && r.matterId === dispute)).toBe(true);
    const onClient = await asViewer((q) => recordBillingOn(q, firmId, "client", SEED.clients.bellhaven));
    expect(onClient).toMatchObject({ canAskRetainer: false });
    expect(onClient!.retainers!.length).toBeGreaterThanOrEqual(onMatter!.retainers!.length);
    as("priya");
    expect((await asViewer((q) => readRetainersOn(q, firmId))).rows).toEqual([]);
    expect(await asViewer((q) => readRetainerOn(q, firmId, rows[0]!.id))).toBeNull();
    expect(await asViewer((q) => readRetainerOn(q, firmId, "not-an-id"))).toBeNull();
  });
});
