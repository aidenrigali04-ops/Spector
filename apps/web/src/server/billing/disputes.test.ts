// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_INVOICE_QUERY } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Disputes on the server (M5, slice 4d), as a person meets them: a payment by the test card the client's bank disputes,
 * the firm's answer through the route with its files, the bank deciding on the billing clock, and what every list says
 * meanwhile. The database's own rules are in packages/db/test/disputes.test.ts.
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
vi.mock("@/server/crm/route-guard", async (importActual) => ({ ...(await importActual<object>()), refuseVisitor: async () => (member ? null : new Response(null, { status: 404 })) }));

const { acceptDispute, issueCreditNote, refundPayment } = await import("@/app/(paper)/(app)/invoices/correction-actions");
const { advanceBillingClock, invoicePayLink } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const answerRoute = await import("@/app/api/billing/disputes/[id]/answer/route");
const fileRoute = await import("@/app/(paper)/(app)/invoices/dispute-files/[id]/route");
const { readInvoiceDisputesOn, workDisputes } = await import("./disputes");
const { readInvoiceOn } = await import("./invoice");
const { readInvoicesOn } = await import("./invoices");
const { billingWebhookSecret, payLinkToken, signEvent } = await import("./pay-link");
const { readInvoicePaymentsOn, readPaymentsOn, readPayPage } = await import("./payments");
const { receiveProviderEvent, SimulatedProvider } = await import("./provider");
const { inbox } = await import("@/server/notifications");
const { asViewer } = await import("@/server/sql");

const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};
const read = async (id: string) => (await asViewer((q, v) => readInvoiceOn(q, v.firm.id, id)))!;
const paymentOn = async (id: string) => (await asViewer((q) => readInvoicePaymentsOn(q, id)))[0]!;
const disputeOn = async (id: string) => (await asViewer((q) => readInvoiceDisputesOn(q, id)))[0]!;
const list = () => asViewer((q, v) => readPaymentsOn(q, v.firm.id));
const received = async () => (await asViewer((q, v) => readInvoicesOn(q, v.firm.id, v.firm.timezone, DEFAULT_INVOICE_QUERY))).bar.received30.cents;
const key = () => crypto.randomUUID();
const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** A $1,000.00 invoice on the contract dispute, paid with the card whose payments are disputed. */
async function disputed(): Promise<string> {
  const id = await db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([{ kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: 100000 }]),
    ]);
    await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, key()]);
    return d.id;
  });
  ok(await invoicePayLink(id));
  const paid = await new SimulatedProvider().confirmCard({ token: payLinkToken(id), key: key() }, "4000 0000 0000 0259");
  expect(paid).toMatchObject({ status: "succeeded", cardLast4: "0259" });
  return id;
}

const file = (name: string, type: string, bytes: number) => new File([new Uint8Array(bytes).fill(65)], name, { type });
/** Answers as the form does. */
async function send(disputeId: string, text: string, files: File[] = [], more: Record<string, string> = {}, headers: Record<string, string> = { "Sec-Fetch-Site": "same-origin" }) {
  const body = new FormData();
  body.set("answer", text);
  for (const [k, v] of Object.entries(more)) body.set(k, v);
  for (const f of files) body.append("file", f);
  const res = await answerRoute.POST(new Request("http://localhost:3000/x", { method: "POST", body, headers }), { params: Promise.resolve({ id: disputeId }) });
  return { status: res.status, ...((await res.json()) as { ok: boolean; message?: string }) };
}
const open = (fileId: string) => fileRoute.GET(new Request("http://localhost:3000/x"), { params: Promise.resolve({ id: fileId }) });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-disputes-"));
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

describe("a disputed payment", () => {
  it("is still paid while the bank decides, and every list says what is held and what it cost", async () => {
    as("dana");
    const [before, bar] = [(await list()).summary, await received()];
    const id = await disputed();
    expect(await read(id)).toMatchObject({ status: "paid", amountDueCents: 0 });
    const d = await disputeOn(id);
    expect(d).toMatchObject({ status: "needs_response", reason: "fraudulent", amountCents: 100000, feeCents: 1500, accepted: false, answer: null, files: [] });
    expect(await paymentOn(id)).toMatchObject({ status: "succeeded", disputedCents: 100000, disputeStatus: "needs_response", disputeRespondBy: d.respondBy, disputeFeeCents: 1500 });
    const after = (await list()).summary;
    expect(after.receivedThisMonthCents - before.receivedThisMonthCents).toBe(100000);
    expect(after.disputedThisMonthCents - before.disputedThisMonthCents).toBe(100000);
    expect(after.disputeFeesThisMonthCents - before.disputeFeesThisMonthCents).toBe(1500);
    expect(await received()).toBe(bar);

    // None of it goes back twice.
    const payment = await paymentOn(id);
    expect(await refundPayment(id, key(), { paymentId: payment.id, amountCents: 100, reference: "", reason: "Asked" })).toMatchObject({ ok: false });
    expect(await issueCreditNote(id, key(), { reason: "courtesy", note: "", lines: [{ invoiceLineId: null, description: "Less", amountCents: 100 }], keeps: [{ paymentId: payment.id, amountCents: 100 }] })).toMatchObject({ ok: false });
  });

  it("tells the matter's lead, and says how it ended", async () => {
    as("dana");
    const id = await disputed();
    const about = async () => (await inbox({ unread: true })).filter((n) => n.href === `/invoices/${id}`);
    const { number } = await read(id);
    const d = await disputeOn(id);
    expect(await about()).toEqual([
      expect.objectContaining({ kind: "dispute", recordName: "Bellhaven contract dispute", dispute: { state: "opened", invoice: number, cents: 100000, respondBy: d.respondBy } }),
    ]);
    // 4,999 characters in the box, though the form sends 5,048.
    const written = Array.from({ length: 50 }, () => "a".repeat(99)).join("\n");
    expect(await send(d.id, written.replaceAll("\n", "\r\n"))).toMatchObject({ status: 200, ok: true });
    expect((await disputeOn(id)).answer).toBe(written);
    expect(await about()).toEqual([]);
  });

  it("is answered once, with files, and won a week later on the billing clock", async () => {
    as("dana");
    const id = await disputed();
    const d = await disputeOn(id);
    expect(await send(d.id, "The client opened the invoice on Dec 5.", [file("Email.pdf", "application/pdf", 1_500_000), file("Signed.png", "image/png", 800)], { withInvoice: "1" })).toEqual({ status: 200, ok: true });
    const answered = await disputeOn(id);
    expect(answered).toMatchObject({ status: "under_review", answer: "The client opened the invoice on Dec 5.", respondedByName: "Dana Okafor" });
    expect(answered.decidesOn).not.toBeNull();
    const number = (await read(id)).number;
    expect(answered.files.map((f) => f.name)).toEqual([`Invoice ${number}.pdf`, "Email.pdf", "Signed.png"]);
    expect((await paymentOn(id)).disputeRespondBy).toBeNull();
    expect(await send(d.id, "Again")).toMatchObject({ ok: false, message: expect.stringContaining("already been answered") });

    // What went can be read again, by whoever sees the invoice.
    const sent = await open(answered.files[1]!.id);
    expect(sent.status).toBe(200);
    expect(sent.headers.get("content-type")).toBe("application/pdf");
    expect((await sent.arrayBuffer()).byteLength).toBe(1_500_000);
    const invoicePdf = Buffer.from(await (await open(answered.files[0]!.id)).arrayBuffer());
    expect(invoicePdf.subarray(0, 5).toString()).toBe("%PDF-");
    as("priya");
    expect((await open(answered.files[1]!.id)).status).toBe(404);

    as("dana");
    ok(await advanceBillingClock({ to: dayBefore(answered.decidesOn!) }));
    expect((await disputeOn(id)).status).toBe("under_review");
    ok(await advanceBillingClock({ days: 1 }));
    expect(await disputeOn(id)).toMatchObject({ status: "won", closedOn: answered.decidesOn });
    expect(await read(id)).toMatchObject({ status: "paid", amountPaidCents: 100000, amountDueCents: 0 });
    expect(await paymentOn(id)).toMatchObject({ disputedCents: 0, disputeStatus: "won" });
    const page = await readPayPage(payLinkToken(id), false);
    expect(page).toMatchObject({ status: "paid", payments: [{ takenBackCents: 0 }] });
  });

  it("is lost with Stripe's losing answer: the invoice is owed again, and the client's page says why", async () => {
    as("dana");
    const id = await disputed();
    expect(await send((await disputeOn(id)).id, "losing_evidence")).toMatchObject({ ok: true });
    ok(await advanceBillingClock({ days: 7 }));
    expect((await disputeOn(id)).status).toBe("lost");
    expect(await read(id)).toMatchObject({ status: "open", amountPaidCents: 0, amountDueCents: 100000 });
    expect(await paymentOn(id)).toMatchObject({ disputedCents: 100000, disputeStatus: "lost" });
    const page = await readPayPage(payLinkToken(id), false);
    expect(page).toMatchObject({ status: "open", amountPaidCents: 0, amountDueCents: 100000, payments: [{ amountCents: 100000, takenBackCents: 100000 }] });
    expect(JSON.stringify(page)).not.toContain("losing_evidence");
  });

  it("is lost at once when the firm accepts it, and after its last day when nobody answers", async () => {
    as("dana");
    const accepted = await disputed();
    ok(await acceptDispute((await disputeOn(accepted)).id));
    expect(await disputeOn(accepted)).toMatchObject({ status: "lost", accepted: true });
    expect((await read(accepted)).status).toBe("open");

    const ignored = await disputed();
    ok(await advanceBillingClock({ to: (await disputeOn(ignored)).respondBy }));
    expect((await disputeOn(ignored)).status).toBe("needs_response");
    ok(await advanceBillingClock({ days: 1 }));
    expect(await disputeOn(ignored)).toMatchObject({ status: "lost", accepted: false, answer: null });
  });

  it("an answer the processor never got is handed over by the next billing run", async () => {
    as("dana");
    const id = await disputed();
    const d = await disputeOn(id);
    const lost = vi.spyOn(SimulatedProvider.prototype, "submitEvidence").mockRejectedValueOnce(new Error("The processor is down"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await send(d.id, "Here is the invoice.")).toMatchObject({ ok: true });
    expect(quiet).toHaveBeenCalled();
    lost.mockRestore();
    quiet.mockRestore();
    expect(await disputeOn(id)).toMatchObject({ status: "needs_response", answer: "Here is the invoice." });
    expect(await workDisputes(null)).toBeGreaterThanOrEqual(1);
    expect((await disputeOn(id)).status).toBe("under_review");
  });
});

describe("what the answer route refuses", () => {
  it("another site, nobody signed in, someone who can't see the invoice, and what the bank doesn't read", async () => {
    as("dana");
    const d = await disputeOn(await disputed());
    expect(await send(d.id, "Hello", [], {}, { "Sec-Fetch-Site": "cross-site", Origin: "https://elsewhere.example" })).toMatchObject({ status: 403, ok: false });
    expect(await send("not-an-id", "Hello")).toMatchObject({ status: 404, ok: false });
    expect(await send(d.id, "  ")).toMatchObject({ ok: false, message: expect.stringContaining("what the bank should know") });
    expect(await send(d.id, "Hello", [file("Notes.txt", "text/plain", 10)])).toMatchObject({ ok: false, message: "Notes.txt: The bank takes a PDF, JPEG or PNG." });
    expect(await send(d.id, "Hello", [file("A.pdf", "application/pdf", 3_000_000), file("B.pdf", "application/pdf", 1_600_000)])).toMatchObject({ ok: false, message: "B.pdf: Files can be up to 4 MB in all." });
    // A form sends each line break as two characters; the box, and the limit, count one.
    const long = `${"a".repeat(98)}\r\n`.repeat(51);
    expect(await send(d.id, long)).toMatchObject({ ok: false, message: expect.stringContaining("up to 5,000 characters") });
    as("priya");
    expect(await send(d.id, "Hello")).toMatchObject({ ok: false, message: expect.stringContaining("no longer have access") });
    member = null;
    expect(await send(d.id, "Hello")).toMatchObject({ status: 404, ok: false });
    as("dana");
    expect(await disputeOnId(d.id)).toBe("needs_response");
  });

  const disputeOnId = async (id: string) =>
    (await db.asServer((q) => q.query<{ status: string }>("select status from public.payment_disputes where id = $1 and answer is null", [id]))).rows[0]?.status;
});

describe("the processor's dispute events", () => {
  const event = (type: string, object: Record<string, string>) => {
    const body = JSON.stringify({ id: `evt_${key()}`, type, data: { object } });
    return receiveProviderEvent(body, signEvent(body, billingWebhookSecret(process.env), Date.now() / 1000));
  };
  it("one about a payment Spector doesn't have, or named as something else, isn't taken", async () => {
    expect(await event("charge.dispute.created", { id: "dp_1", payment_intent: "pi_nobody", reason: "fraudulent" })).toEqual({ status: 404 });
    expect(await event("charge.dispute.closed", { id: "pi_1", status: "lost" })).toEqual({ status: 400 });
    expect(await event("payment_intent.succeeded", { id: "dp_1" })).toEqual({ status: 400 });
    expect(await event("charge.dispute.funds_withdrawn", { id: "dp_1" })).toEqual({ status: 200, outcome: "ignored" });
  });
});
