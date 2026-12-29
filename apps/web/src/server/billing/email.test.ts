import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Sending on the server (M5, slice 3b), against a local Postgres with the real migrations and the seeded firm. Mail
 * goes to this computer's disk, as it does in local mode. Dana owns the firm; Priya is a paralegal and sees no billing.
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

const { sendInvoice } = await import("@/app/(paper)/(app)/invoices/actions");
const { saveBillingSettings } = await import("@/app/(paper)/(app)/settings/invoicing/actions");
const { readBillingSettingsOn } = await import("./settings");
const { advanceBillingClock, recordPayment } = await import("@/app/(paper)/(app)/invoices/payments/actions");
const { deliverDueEmail, emailOn, readLocalEmails, readInvoiceEmailsOn, readReminderSettingsOn } = await import("./email");
const { payLinkToken } = await import("./pay-link");
const { readPayPage } = await import("./payments");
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

/** Sets the firm's reminders as Settings, Invoicing does. */
async function setReminders(remindersOn: boolean, reminderOffsets: number[]) {
  const seen = (await db.asMember(dana, (q) => readBillingSettingsOn(q, firmId)))!.settings;
  return saveBillingSettings({ settings: { ...seen, remindersOn, reminderOffsets }, seen });
}

/** A new invoice on the contract dispute for `cents`, billed to Marcus Hale; finalized by Dana unless `draft`. */
async function invoice(cents: number, draft = false): Promise<{ id: string; dueOn: string | null }> {
  return db.asMember(dana, async (q) => {
    const d = (await q.query<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [SEED.matters.contractDispute])).rows[0]!;
    await q.query("select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
      d.id,
      d.version,
      JSON.stringify({ terms: "net_30", recipients: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }] }),
      JSON.stringify([{ kind: "flat_fee", description: "Settlement work", quantity: 1, rate_cents: cents }]),
    ]);
    if (!draft) await q.query("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [d.id, crypto.randomUUID()]);
    const due = (await q.query<{ due: string | null }>("select due_on::text as due from public.invoices where id = $1", [d.id])).rows[0]!.due;
    return { id: d.id, dueOn: due };
  });
}
const events = async (id: string) =>
  (await db.asServer((q) => q.query<{ type: string }>("select type from public.invoice_events where invoice_id = $1 order by at, id", [id]))).rows.map((r) => r.type);
const mailFor = (number: string) => readLocalEmails().filter((m) => m.subject.includes(number));
const numberOf = async (id: string) => (await db.asServer((q) => q.query<{ number: string }>("select number from public.invoices where id = $1", [id]))).rows[0]!.number;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-email-"));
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
  vi.stubEnv("SPECTOR_SMTP_URL", "");
  vi.stubEnv("SPECTOR_EMAIL_FROM", "");
});

describe("where mail goes", () => {
  it("is on with a mail server and a from address, on this computer's database without, and off hosted without", () => {
    expect(emailOn({ VERCEL: "1" })).toBe(false);
    expect(emailOn({ VERCEL: "1", SPECTOR_SMTP_URL: "smtps://user:pass@mail.example:465" })).toBe(false);
    // The pay link is built from the site's address, so email waits for it too.
    expect(emailOn({ VERCEL: "1", SPECTOR_SMTP_URL: "smtps://user:pass@mail.example:465", SPECTOR_EMAIL_FROM: "billing@firm.example" })).toBe(false);
    expect(emailOn({ VERCEL: "1", SPECTOR_SITE_URL: "https://firm.example", SPECTOR_SMTP_URL: "smtps://user:pass@mail.example:465", SPECTOR_EMAIL_FROM: "billing@firm.example" })).toBe(true);
    expect(emailOn({ VERCEL: "1", SPECTOR_SMTP_URL: "http://mail.example", SPECTOR_EMAIL_FROM: "billing@firm.example" })).toBe(false);
    expect(emailOn({ VERCEL: "1", SPECTOR_SMTP_URL: "smtp://mail.example", SPECTOR_EMAIL_FROM: "Billing <billing@firm.example>" })).toBe(false);
    expect(emailOn({})).toBe(true);
    expect(readLocalEmails({ VERCEL: "1" })).toEqual([]);
  });

  it("the seed's receipts are not sent on the first run", async () => {
    expect(await deliverDueEmail(firmId)).toEqual({ sent: 0, failed: 0 });
    expect(readLocalEmails()).toEqual([]);
  });
});

describe("sending an invoice", () => {
  it("goes to the invoice's recipients with the PDF and a pay link that opens, replies to the sender, and is on the history", async () => {
    as("dana");
    const inv = await invoice(125000);
    const number = await numberOf(inv.id);
    expect(ok(await sendInvoice(inv.id, "  Thank you for your patience.  "))).toMatchObject({ sent: true });
    const [mail] = mailFor(number);
    expect(mail).toMatchObject({
      kind: "invoice",
      to: [{ name: "Marcus Hale", address: "marcus.hale@example.com" }],
      cc: [],
      replyTo: people.dana.email,
      from: { name: "Marrow & Lisle LLP" },
    });
    expect(mail!.subject).toMatch(new RegExp(`^Invoice ${number} from Marrow & Lisle LLP: \\$1,250\\.00 due `));
    expect(mail!.text).toContain("Thank you for your patience.");
    expect(mail!.attachments).toMatchObject([{ filename: `Invoice ${number}.pdf` }]);
    expect(mail!.attachments[0]!.bytes).toBeGreaterThan(1000);
    const token = payLinkToken(inv.id);
    expect(mail!.text).toContain(`/pay/${token}`);
    expect(await readPayPage(token, false)).toMatchObject({ number });
    expect(await events(inv.id)).toContain("sent");
    expect(await asViewer((q) => readInvoiceEmailsOn(q, inv.id))).toMatchObject([{ kind: "invoice", status: "sent" }]);
    // Sending again is a second email.
    expect(ok(await sendInvoice(inv.id, ""))).toMatchObject({ sent: true });
    expect(mailFor(number)).toHaveLength(2);
  }, 60_000);

  it("refuses a draft and a paralegal, in words", async () => {
    as("dana");
    const d = await invoice(5000, true);
    expect(await sendInvoice(d.id, "")).toMatchObject({ ok: false, message: expect.stringMatching(/open invoice/) });
    const inv = await invoice(5000);
    as("priya");
    expect(await sendInvoice(inv.id, "")).toMatchObject({ ok: false, message: expect.stringMatching(/deleted, or you no longer have access/) });
    expect(await asViewer((q) => readInvoiceEmailsOn(q, inv.id))).toEqual([]);
  });

  it("a mail server that can't be reached leaves the email queued, with a reason that names no server", async () => {
    as("dana");
    const inv = await invoice(7000);
    vi.stubEnv("SPECTOR_SMTP_URL", "smtp://user:secret@127.0.0.1:1");
    vi.stubEnv("SPECTOR_EMAIL_FROM", "billing@firm.example");
    expect(ok(await sendInvoice(inv.id, ""))).toMatchObject({ sent: false });
    const kept = (await db.asServer((q) => q.query<{ status: string; last_error: string }>("select status, last_error from public.email_outbox where invoice_id = $1", [inv.id]))).rows[0]!;
    expect(kept.status).toBe("queued");
    expect(kept.last_error).toMatch(/^The mail server could not be reached \([A-Z_]+\)$/);
    expect(kept.last_error).not.toMatch(/secret|127\.0\.0\.1/);
    expect(await sendInvoice(inv.id, "")).toMatchObject({ ok: false, message: "This invoice is already on its way." });
    await db.asServer((q) => q.query("update public.email_outbox set status = 'skipped' where invoice_id = $1", [inv.id]));
  }, 60_000);
});

describe("reminders and receipts", () => {
  it("an admin turns reminders on; one goes on the due date, and none once the invoice is paid", async () => {
    as("priya");
    expect(await setReminders(true, [0])).toMatchObject({ ok: false });
    as("dana");
    const inv = await invoice(90000);
    const number = await numberOf(inv.id);
    ok(await setReminders(true, [0, 7]));
    expect(await asViewer((q, v) => readReminderSettingsOn(q, v.firm.id))).toEqual({ on: true, offsets: [0, 7] });
    ok(await advanceBillingClock({ to: inv.dueOn! }));
    const reminders = () => mailFor(number).filter((m) => m.kind === "reminder");
    expect(reminders()).toHaveLength(1);
    expect(reminders()[0]!.subject).toBe(`Reminder: invoice ${number} from Marrow & Lisle LLP is due today`);
    expect(reminders()[0]!.replyTo).toBeNull();
    expect(reminders()[0]!.attachments).toHaveLength(1);
    // The same day again sends nothing more.
    ok(await advanceBillingClock({ days: 1 }));
    expect(reminders()).toHaveLength(1);
    ok(await recordPayment(inv.id, crypto.randomUUID(), { method: "check", amountCents: 90000, receivedOn: inv.dueOn!, reference: "Check 77", destination: "operating" }));
    ok(await advanceBillingClock({ days: 7 }));
    expect(reminders()).toHaveLength(1);
    expect(await events(inv.id)).toContain("reminder_sent");
    ok(await setReminders(false, [0, 7]));
  }, 120_000);

  it("an online payment's receipt says what was received and carries no PDF", async () => {
    as("dana");
    const inv = await invoice(30000);
    const number = await numberOf(inv.id);
    await db.asServer((q) =>
      q.query("insert into public.invoice_events (invoice_id, workspace_id, type, at, details) values ($1, $2, 'payment_succeeded', now(), $3::jsonb)", [inv.id, firmId, JSON.stringify({ amount_cents: 30000 })]),
    );
    expect(await deliverDueEmail(firmId)).toEqual({ sent: 1, failed: 0 });
    const [receipt] = mailFor(number).filter((m) => m.kind === "receipt");
    expect(receipt!.subject).toBe(`Receipt from Marrow & Lisle LLP: $300.00 received on invoice ${number}`);
    expect(receipt!.attachments).toEqual([]);
    expect(await events(inv.id)).toContain("receipt_sent");
  }, 60_000);
});
