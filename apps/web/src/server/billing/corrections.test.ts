// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_INVOICE_QUERY } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Corrections on the server (M5, slice 4a): credit notes and revising a sent invoice, as a person does them, against a
 * local Postgres with the real migrations and the seeded firm. Dana owns the firm; Priya is a paralegal and sees no
 * billing. The database's own rules are tested in packages/db/test/credit-notes.test.ts.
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

const { issueCreditNote, reviseInvoice, sendCreditNote, voidCreditNote } = await import("@/app/(paper)/(app)/invoices/correction-actions");
const { finalizeInvoice, voidInvoice } = await import("@/app/(paper)/(app)/invoices/actions");
const { invoicePayLink, recordPayment } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { readCreditNotesOn } = await import("./credit-notes");
const { readLocalEmails } = await import("./email");
const { readInvoiceOn } = await import("./invoice");
const { readInvoicesOn } = await import("./invoices");
const { payLinkToken } = await import("./pay-link");
const { readPayPage } = await import("./payments");
const { storedCreditNotePdf } = await import("./pdf");
const { SimulatedProvider } = await import("./provider");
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
const notesOn = (id: string) => asViewer((q) => readCreditNotesOn(q, id));
const other = (cents: number, description = "Goodwill credit") => ({ invoiceLineId: null, description, amountCents: cents });

/** A finalized invoice on the contract dispute: two flat fees, billed to Marcus Hale. */
async function invoice(): Promise<string> {
  return db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([
        { kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: 80000 },
        { kind: "expense", description: "Court reporter", quantity: 1, rate_cents: 20000 },
      ]),
    ]);
    await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
    return d.id;
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-corrections-"));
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

describe("issuing a credit note", () => {
  it("takes a line and another amount off what is owed, stores its PDF once, and a second press issues nothing", async () => {
    as("dana");
    const id = await invoice();
    const before = await read(id);
    const reporter = before.lines.find((l) => l.description === "Court reporter")!;
    const key = crypto.randomUUID();
    const input = { reason: "billing_error" as const, note: "The reporter was billed twice.", lines: [{ invoiceLineId: reporter.id!, description: "Court reporter", amountCents: 20000 }, other(5000)] };
    const first = ok(await issueCreditNote(id, key, input));
    expect(first.number).toBe(`${before.number}-CN-01`);
    expect(ok(await issueCreditNote(id, key, input)).id).toBe(first.id);

    const after = await read(id);
    expect(after).toMatchObject({ displayStatus: "open", totalCents: 100000, creditedCents: 25000, amountPaidCents: 0, amountDueCents: 75000 });
    const notes = await notesOn(id);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ status: "issued", totalCents: 25000, issuedByName: "Dana Okafor", hasPdf: true, note: "The reporter was billed twice." });
    expect(notes[0]!.lines.map((l) => l.amountCents)).toEqual([20000, 5000]);

    const [one, two] = await asViewer(async (q, v) => [await storedCreditNotePdf(q, v.firm.id, after, notes[0]!), await storedCreditNotePdf(q, v.firm.id, after, notes[0]!)]);
    expect(Buffer.from(one!).subarray(0, 5).toString()).toBe("%PDF-");
    expect(Buffer.compare(Buffer.from(one!), Buffer.from(two!))).toBe(0);
  });

  it("refuses more than is owed, an amount for nothing and a paralegal, in words", async () => {
    as("dana");
    const id = await invoice();
    const issue = (lines: Parameters<typeof issueCreditNote>[2]["lines"]) => issueCreditNote(id, crypto.randomUUID(), { reason: "other", note: "", lines });
    expect(await issue([other(100001)])).toEqual({ ok: false, message: "That's more than is owed on this invoice now. Reload to see it as it stands." });
    expect(await issue([other(1000, " ")])).toEqual({ ok: false, message: "Say what the other amount is for." });
    expect(await issue([])).toEqual({ ok: false, message: "Check the credit note's lines and amounts." });
    const line = (await read(id)).lines.find((l) => l.description === "Court reporter")!;
    expect(await issue([{ invoiceLineId: line.id!, description: line.description, amountCents: 20001 }])).toEqual({
      ok: false,
      message: "A line can't be credited for more than it charged, less what was credited before.",
    });
    as("priya");
    expect(await issue([other(1000)])).toMatchObject({ ok: false });
    as("dana");
    expect(await notesOn(id)).toEqual([]);
  });

  it("for all that is owed closes the invoice as credited, which counts as no money received", async () => {
    as("dana");
    const bar = async () => (await asViewer((q, v) => readInvoicesOn(q, v.firm.id, v.firm.timezone, DEFAULT_INVOICE_QUERY))).bar.received30;
    const id = await invoice();
    const before = await bar();
    ok(await issueCreditNote(id, crypto.randomUUID(), { reason: "courtesy", note: "", lines: [other(100000)] }));
    expect(await read(id)).toMatchObject({ status: "paid", displayStatus: "credited", amountDueCents: 0, amountPaidCents: 0 });
    expect(await bar()).toEqual(before);

    // Paid long ago in part, and the rest credited today: nothing was received in the last 30 days.
    const part = await invoice();
    ok(await recordPayment(part, crypto.randomUUID(), { amountCents: 60000, method: "check", destination: "operating", reference: "Check 7001", receivedOn: "2020-01-02" }));
    ok(await issueCreditNote(part, crypto.randomUUID(), { reason: "courtesy", note: "", lines: [other(40000)] }));
    expect(await read(part)).toMatchObject({ status: "paid", displayStatus: "paid", amountPaidCents: 60000, creditedCents: 40000 });
    expect(await bar()).toEqual(before);
    const now = await invoice();
    const today = await asViewer(async (q, v) => (await q.query<{ d: string }>("select private.billing_today($1)::text as d", [v.firm.id])).rows[0]!.d);
    ok(await recordPayment(now, crypto.randomUUID(), { amountCents: 25000, method: "check", destination: "operating", reference: "", receivedOn: today }));
    expect(await bar()).toEqual({ count: before.count + 1, cents: before.cents + 25000 });
  });
});

describe("voiding a credit note", () => {
  it("makes its amount owed again; until then the invoice can't be voided or revised", async () => {
    as("dana");
    const id = await invoice();
    const note = ok(await issueCreditNote(id, crypto.randomUUID(), { reason: "other", note: "", lines: [other(10000)] }));
    expect(await voidInvoice(id, "Wrong client")).toEqual({ ok: false, message: "Void this invoice's credit note first, then void the invoice." });
    expect(await reviseInvoice(id, "Wrong client")).toEqual({ ok: false, message: "Void this invoice's credit note first. Its amount comes off once." });
    expect(await voidCreditNote(note.id, "  ")).toEqual({ ok: false, message: "Say why, in up to 500 characters." });
    ok(await voidCreditNote(note.id, "Issued on the wrong invoice"));
    expect(await read(id)).toMatchObject({ creditedCents: 0, amountDueCents: 100000 });
    expect((await notesOn(id))[0]).toMatchObject({ status: "void", voidReason: "Issued on the wrong invoice" });
    expect(await voidCreditNote(note.id, "Again")).toEqual({ ok: false, message: "This credit note is already void. Reload to see it." });
    ok(await voidInvoice(id, "Wrong client"));
  });
});

describe("emailing a credit note", () => {
  it("goes to the invoice's recipients with its PDF and without the firm's reason, and is on the history; a void one isn't sent", async () => {
    as("dana");
    const id = await invoice();
    const note = ok(await issueCreditNote(id, crypto.randomUUID(), { reason: "courtesy", note: "With our thanks.", lines: [other(10000, "Settlement work")] }));
    expect(ok(await sendCreditNote(note.id)).sent).toBe(true);
    const mail = readLocalEmails().filter((m) => m.kind === "credit_note" && m.text.includes(note.number));
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toEqual([{ name: "Marcus Hale", address: "marcus.hale@example.com" }]);
    expect(mail[0]!.attachments.map((a) => a.filename)).toEqual([`Credit note ${note.number}.pdf`]);
    expect(mail[0]!.text).toContain("With our thanks.");
    expect(mail[0]!.text).not.toMatch(/courtesy/i);
    expect((await read(id)).events.at(-1)).toMatchObject({ type: "credit_note_sent", details: { number: note.number, to: ["marcus.hale@example.com"] } });

    ok(await voidCreditNote(note.id, "Issued twice"));
    expect(await sendCreditNote(note.id)).toEqual({ ok: false, message: "This credit note was voided, so it isn't sent." });
    as("priya");
    expect(await sendCreditNote(note.id)).toMatchObject({ ok: false });
  });
});

describe("the amount a client is shown", () => {
  it("is the only one they are charged: a voided credit note's amount is asked for again, not taken", async () => {
    as("dana");
    const id = await invoice();
    const note = ok(await issueCreditNote(id, crypto.randomUUID(), { reason: "other", note: "", lines: [other(20000)] }));
    ok(await invoicePayLink(id));
    const token = payLinkToken(id);
    ok(await voidCreditNote(note.id, "Issued by mistake"));
    const pay = (expectedCents: number) => new SimulatedProvider().confirmCard({ token, key: crypto.randomUUID(), expectedCents }, "4242424242424242");
    await expect(pay(80000)).rejects.toMatchObject({ reason: "amount_changed", message: expect.stringContaining("nothing was charged") });
    expect(await read(id)).toMatchObject({ amountPaidCents: 0, amountDueCents: 100000 });
    expect(await pay(100000)).toMatchObject({ status: "succeeded", amountCents: 100000 });
  });
});

describe("revising a sent invoice", () => {
  it("voids it and opens a linked draft with the same lines; once that is issued, the client's page says it was replaced", async () => {
    as("dana");
    const id = await invoice();
    const { number } = await read(id);
    ok(await invoicePayLink(id));
    expect(await reviseInvoice(id, "")).toEqual({ ok: false, message: "Say why, in up to 500 characters." });
    const draft = ok(await reviseInvoice(id, "Wrong rate on the settlement work"));
    const old = await read(id);
    expect(old).toMatchObject({ status: "void", number, voidReason: "Wrong rate on the settlement work", revisedAs: { id: draft.id, number: null } });
    const next = await read(draft.id);
    expect(next).toMatchObject({ status: "draft", number: null, totalCents: 100000, revisionOf: { id, number }, duplicateOfNumber: null });
    expect(next.lines.map((l) => l.description)).toEqual(["Settlement work", "Court reporter"]);
    // Pressed again, it is the same draft.
    expect(ok(await reviseInvoice(id, "Again")).id).toBe(draft.id);
    // The client's page only says there is a corrected invoice once there is one.
    expect(await readPayPage(payLinkToken(id), false)).toMatchObject({ status: "void", replaced: false });
    const issued = ok(await finalizeInvoice(draft.id, crypto.randomUUID(), next.version));
    expect(await readPayPage(payLinkToken(id), false)).toMatchObject({ status: "void", replaced: true });
    expect((await read(id)).revisedAs).toEqual({ id: draft.id, number: issued.number });
  });

  it("an invoice with a payment on it takes a credit note instead", async () => {
    as("dana");
    const id = await invoice();
    ok(await recordPayment(id, crypto.randomUUID(), { amountCents: 10000, method: "check", destination: "operating", reference: "", receivedOn: "2020-01-02" }));
    expect(await reviseInvoice(id, "Wrong rate")).toEqual({ ok: false, message: "This invoice has a payment on it, so it's corrected with a credit note instead." });
    as("priya");
    expect(await reviseInvoice(id, "Wrong rate")).toMatchObject({ ok: false });
  });
});
