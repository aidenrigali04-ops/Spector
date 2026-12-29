import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fieldsIn, fieldsToFill, type SigningValues } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A retainer asked for in the agreement (Agreements, Slice 29), from sending it to the page the client pays on, with the
 * real migrations and the seeded firm. What the database holds it to is packages/db/test/agreement-retainers.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => {
    if (!member) throw new Error("redirect:/sign-in");
    return member;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// What runs once the answer is out: here, straight away.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (then: () => unknown) => void then() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.5", "user-agent": "Vitest browser" }),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

// The mail server, as far as it goes here: what would be sent is counted by who queued it.
const deliver = vi.hoisted(() => vi.fn(async () => ({ sent: 0, failed: 0 })));
vi.mock("@/server/billing/email", async (original) => ({ ...(await original<typeof import("@/server/billing/email")>()), emailOn: () => true, deliverDueEmail: deliver }));

const { agreementAction } = await import("@/app/(paper)/(app)/agreements/actions");
const { finishSigning } = await import("@/app/(paper)/(sign)/sign/[token]/actions");
const { askForRetainerNow } = await import("@/app/(paper)/(app)/agreements/retainer-actions");
const { signingRetainer, signingView } = await import("./signing");
const { agreementRetainerOn } = await import("./retainers");
const { readRetainerPage } = await import("../billing/retainers");
const { inbox } = await import("../notifications");
const { asViewer } = await import("../sql");

const ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
let dir: string;
let sam: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-retainers-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Detail {
  status: string;
  missing: string[];
  recipients: { name: string; role_key: string | null; in_app: boolean }[];
  outbox: { kind: string; to_name: string; link_path: string | null }[];
}
const detail = async (id: string) => ((await agreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;
/** The engagement letter for Bellhaven, filled in: Marcus signs as the client, Sam for the firm. */
async function draft(): Promise<string> {
  member = sam;
  const made = await agreementAction("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven, matter_id: SEED.matters.contractDispute });
  const id = (made as { data: { agreement_id: string } }).data.agreement_id;
  const { missing } = await detail(id);
  await agreementAction("set_agreement_variables", { agreement_id: id, values: Object.fromEntries(missing.map((k) => [k, k === "Fee.Retainer" ? "$5,000" : `Value for ${k}`])) });
  return id;
}
const retainerOf = (id: string) => asViewer((q) => agreementRetainerOn(q, id));
/** Everyone's link, by name, as the outbox has it. */
const links = async (id: string) => new Map((await detail(id)).outbox.filter((m) => m.kind === "request").map((m) => [m.to_name, m.link_path!.replace("/sign/", "")]));
async function signs(token: string) {
  const view = (await signingView(token))!;
  const values: SigningValues = {};
  for (const f of fieldsToFill(fieldsIn(view.agreement.content), view.me.role_key)) {
    values[f.id] = f.kind === "signature" || f.kind === "initials" ? { method: "typed", text: view.me.name } : f.kind === "checkbox" ? "true" : "Answer";
  }
  const r = await finishSigning(token, values, true);
  expect(r).toMatchObject({ ok: true });
}

describe("a retainer asked for in the agreement", () => {
  it("goes out with it, is asked for as the last person signs, and is paid from the client's own page", async () => {
    const id = await draft();
    expect(await retainerOf(id)).toMatchObject({ matterId: SEED.matters.contractDispute, canAsk: true, asks: null });
    expect(await agreementAction("send_agreement", { agreement_id: id, retainer: { amount_cents: 500_000, due_in_days: 14 } })).toMatchObject({ ok: true });
    expect(await retainerOf(id)).toMatchObject({ canAsk: false, asks: { amountCents: 500_000, dueInDays: 14, unasked: null, request: null } });

    const [client, firm] = (await detail(id)).recipients.toSorted((a, b) => Number(a.in_app) - Number(b.in_app));
    const by = await links(id);
    const [theirs, ours] = [by.get(client!.name)!, by.get(firm!.name)!];
    // Said before they sign; the firm's own signer isn't asked.
    expect(await signingRetainer(theirs, null, false)).toEqual({ amountCents: 500_000, dueInDays: 14, request: null });
    expect(await signingRetainer(ours, null, false)).toBeNull();

    await signs(theirs);
    expect((await signingRetainer(theirs, null, false))!.request).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
    await signs(ours);
    // Its email goes as soon as the last signature is in, to the client's signer.
    expect(deliver).toHaveBeenCalledOnce();
    const queued = await db.asServer((q) => q.query("select kind, to_recipients from public.email_outbox where retainer_id = (select retainer_id from public.agreement_retainers where agreement_id = $1)", [id]));
    expect(queued.rows).toEqual([{ kind: "retainer", to_recipients: [{ name: client!.name, email: expect.stringContaining("@") }] }]);
    expect((await detail(id)).status).toBe("completed");

    const asked = (await signingRetainer(theirs, null, false))!;
    expect(asked.request).toMatchObject({ status: "open", leftCents: 500_000 });
    // The page it opens is this request's, and nobody had to sign in to make its link.
    const page = await readRetainerPage(asked.request!.payPath!.replace("/pay/", ""), false);
    expect(page).toMatchObject({ status: "open", amountCents: 500_000, leftCents: 500_000 });
    // On the firm's own device there's no link.
    expect((await signingRetainer(theirs, null, true))!.request!.payPath).toBeNull();

    const now = (await retainerOf(id))!;
    expect(now.asks!.request).toMatchObject({ status: "open", receivedCents: 0, dueOn: asked.request!.dueOn });
    member = priya;
    expect(await retainerOf(id)).toBeNull();
  });

  it("asks for nothing when it's sent again without one", async () => {
    const id = await draft();
    await agreementAction("send_agreement", { agreement_id: id, retainer: { amount_cents: 500_000, due_in_days: 14 } });
    await agreementAction("revert_agreement", { agreement_id: id });
    // What it asked for is still there to start from.
    expect(await retainerOf(id)).toMatchObject({ canAsk: true, asks: { amountCents: 500_000 } });
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: true });
    expect((await retainerOf(id))!.asks).toBeNull();
  });

  it("is refused with the agreement, in words for people", async () => {
    member = sam;
    const made = await agreementAction("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven, matter_id: null });
    const id = (made as { data: { agreement_id: string } }).data.agreement_id;
    expect(await retainerOf(id)).toBeNull();
    const { missing } = await detail(id);
    await agreementAction("set_agreement_variables", { agreement_id: id, values: Object.fromEntries(missing.map((k) => [k, `Value for ${k}`])) });
    expect(await agreementAction("send_agreement", { agreement_id: id, retainer: { amount_cents: 500_000, due_in_days: 14 } })).toEqual({
      ok: false,
      error: "not_ready",
      message: "A retainer is held for a matter, and this agreement isn't on one.",
    });
    expect((await detail(id)).status).toBe("draft");
    expect(await agreementAction("send_agreement", { agreement_id: id, retainer: { amount_cents: 0, due_in_days: 14 } })).toMatchObject({ ok: false, error: "invalid" });
  });

  it("is asked for from the agreement's page when it couldn't be as it was signed", async () => {
    const id = await draft();
    await agreementAction("send_agreement", { agreement_id: id, retainer: { amount_cents: 500_000, due_in_days: 14 } });
    const by = await links(id);
    const role = (to: string) => db.asServer((q) => q.query("update public.workspace_members set role = $1 where workspace_id = $2 and user_id = $3", [to, SEED.firmId, SEED.people.sam]));
    await role("paralegal");
    for (const token of by.values()) await signs(token);
    await role("attorney");
    member = sam;
    expect(await retainerOf(id)).toMatchObject({ canAskNow: true, asks: { unasked: "billing", askedSince: false, request: null } });
    member = priya;
    expect(await askForRetainerNow(id)).toEqual({ ok: false, message: "You can't bill on this matter, so you can't ask for its retainer." });
    member = sam;
    deliver.mockClear();
    expect(await askForRetainerNow(id)).toEqual({ ok: true });
    expect(deliver).toHaveBeenCalledOnce();
    expect(await retainerOf(id)).toMatchObject({ canAskNow: false, asks: { unasked: null, request: { status: "open" } } });
    expect((await inbox({ unread: true })).filter((n) => n.kind === "retainer_unasked")).toEqual([]);
  });

  it("tells whoever set it up when the client couldn't be asked", async () => {
    const id = await draft();
    await agreementAction("send_agreement", { agreement_id: id, retainer: { amount_cents: 500_000, due_in_days: 14 } });
    const by = await links(id);
    await db.asServer((q) => q.query("update public.matters set status = 'closed' where id = $1", [SEED.matters.contractDispute]));
    for (const token of by.values()) await signs(token);
    member = sam;
    expect((await detail(id)).status).toBe("completed");
    expect((await retainerOf(id))!.asks).toMatchObject({ unasked: "closed", request: null });
    const told = (await inbox({ unread: true })).filter((n) => n.kind === "retainer_unasked");
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ unasked: "closed", recordName: "Bellhaven contract dispute", href: `/agreements/${id}` });
    // Closed, it can't be asked for from here either.
    expect(await retainerOf(id)).toMatchObject({ canAskNow: false });
    expect(await askForRetainerNow(id)).toEqual({ ok: false, message: "This matter is closed. Reopen it to ask for the retainer." });
  });
});
