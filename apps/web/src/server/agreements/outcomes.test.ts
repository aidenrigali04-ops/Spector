import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fieldsIn, fieldsToFill, type SigningValues } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * What came of an agreement, in the rail: a client signs last or declines from their link, or it expires, and the
 * lawyer whose it is hears so. Against a local Postgres with the real migrations, through the signing page's actions.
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
vi.mock("next/cache", () => ({ revalidatePath: () => {}, refresh: () => {} }));
// What runs once the answer is out: here, straight away.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (then: () => unknown) => void then() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.5", "user-agent": "Vitest browser" }),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

const { runAgreementAction } = await import("./run");
const { agreementAction } = await import("@/app/(paper)/(app)/agreements/actions");
const { finishSigning, declineSigning } = await import("@/app/(paper)/(sign)/sign/[token]/actions");
const { signingView } = await import("./signing");
const { inbox, notificationPreferences, unreadCount } = await import("@/server/notifications");
const { markRead } = await import("@/app/(paper)/(app)/notification-actions");
const { savePreference } = await import("@/app/(paper)/(app)/settings/notifications/actions");
type Detail = import("./queries").AgreementDetail;

const ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
const { dana, sam } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-outcomes-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))! };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

const detail = async (id: string) => ((await runAgreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;
const tokenOf = (path: string | null | undefined) => path!.replace("/sign/", "");
const endings = async () => (await inbox({ unread: false })).filter((n) => n.ending);
const about = async (id: string) => (await endings()).filter((n) => n.href === `/agreements/${id}`);

/** Sam's engagement letter for Bellhaven, sent: Sam has signed first, so Marcus, the client, is the last. */
async function waitingOnMarcus(): Promise<{ id: string; token: string }> {
  as("sam");
  const made = await agreementAction("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven, matter_id: SEED.matters.contractDispute });
  const id = (made as { data: { agreement_id: string } }).data.agreement_id;
  await agreementAction("set_agreement_variables", {
    agreement_id: id,
    values: Object.fromEntries((await detail(id)).missing.map((k) => [k, k === "Fee.Retainer" ? "$5,000" : `Value for ${k}`])),
  });
  const sent = (await agreementAction("send_agreement", { agreement_id: id, sign_first: true })) as { ok: boolean; data: { sign_path: string } };
  expect(sent.ok).toBe(true);
  await sign(tokenOf(sent.data.sign_path), "firm", "Sam Reyes");
  as("sam");
  const request = (await detail(id)).outbox.find((m) => m.kind === "request" && m.to_name === "Marcus Hale");
  return { id, token: tokenOf(request!.link_path) };
}

async function sign(token: string, roleKey: string, name: string): Promise<void> {
  const view = await signingView(token);
  const values: SigningValues = {};
  for (const f of fieldsToFill(fieldsIn(view!.agreement.content), roleKey)) {
    values[f.id] = f.kind === "signature" || f.kind === "initials" ? { method: "typed", text: name } : f.kind === "checkbox" ? "true" : "Answer";
  }
  expect(await finishSigning(token, values, true)).toMatchObject({ ok: true });
}

describe("hearing how an agreement ended", () => {
  it("the client signs last: the lawyer reads who, and that everyone has", async () => {
    const { id, token } = await waitingOnMarcus();
    expect(await about(id)).toEqual([]);
    const before = await unreadCount();
    await sign(token, "client", "Marcus Hale");

    as("sam");
    const [notice, ...rest] = await about(id);
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({
      kind: "agreement_signed",
      count: 1,
      object: "matter",
      recordName: "Bellhaven contract dispute",
      ending: { title: (await detail(id)).title, by: "Marcus Hale", approver: false, reason: null },
      read: false,
    });
    expect(await unreadCount()).toBe(before + 1);
    expect(await markRead(notice!.key)).toEqual({ ok: true });
    expect(await unreadCount()).toBe(before);
    // Dana neither owns it, sent it nor signs it.
    as("dana");
    expect(await about(id)).toEqual([]);
  });

  it("the client declines: the notice carries their reason", async () => {
    const { id, token } = await waitingOnMarcus();
    expect(await declineSigning(token, "We'd like the retainer split over two months.")).toMatchObject({ ok: true });
    as("sam");
    expect(await about(id)).toEqual([
      expect.objectContaining({
        kind: "agreement_declined",
        ending: expect.objectContaining({ by: "Marcus Hale", approver: false, reason: "We'd like the retainer split over two months." }),
      }),
    ]);
  });

  it("several that expire together are one notice, opening the reader's expired agreements", async () => {
    const [a, b] = [await waitingOnMarcus(), await waitingOnMarcus()];
    await db.asServer((q) => q.query("update public.agreements set expires_at = now() - interval '1 minute' where id = any($1)", [[a.id, b.id]]));
    await db.asServer((q) => q.query("select public.sweep_all_agreements()"));
    as("sam");
    const several = (await endings()).find((n) => n.kind === "agreement_expired" && n.count > 1);
    expect(several).toMatchObject({ count: 2, href: "/agreements?status=expired&owner=me", ending: { by: null, reason: null } });
  });

  it("the seeded fee agreement Elena Voss declined has told Dana", async () => {
    as("dana");
    expect(await about(SEED_AGREEMENTS.flatDeclined)).toEqual([
      expect.objectContaining({
        kind: "agreement_declined",
        recordName: "Ridgeway Holdings LLC",
        ending: expect.objectContaining({ by: "Elena Voss", reason: "We'd like to discuss the fee before signing." }),
      }),
    ]);
  });

  it("Settings turns them off, and leaves the rest on", async () => {
    as("sam");
    expect(await savePreference({ kind: "agreements", on: false })).toEqual({ ok: true });
    expect(await notificationPreferences()).toEqual({ mentions: true, assignments: true, follows: true, agreements: false, requests: true });
    const { id, token } = await waitingOnMarcus();
    await sign(token, "client", "Marcus Hale");
    as("sam");
    expect(await about(id)).toEqual([]);
    expect(await savePreference({ kind: "agreements", on: true })).toEqual({ ok: true });
    expect((await notificationPreferences()).agreements).toBe(true);
  });
});
