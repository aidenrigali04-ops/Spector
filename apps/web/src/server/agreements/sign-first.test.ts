import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fieldsIn, fieldsToFill, type SigningValues } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The firm signs in Spector: a lawyer who signs can sign first as they send, and is taken to their own signing
 * page; the client's link opens once they've signed. Anyone at the firm on an agreement signs from its page, never
 * by a link passed on, and sees where it's their turn. Against a local Postgres with the real migrations.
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
// What runs once the answer is out: here, straight away.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (then: () => unknown) => void then() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1", "user-agent": "Vitest browser" }),
  // No access codes here: a browser with no cookies.
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

const { runAgreementAction } = await import("./run");
const { agreementAction } = await import("@/app/(paper)/(app)/agreements/actions");
const { finishSigning } = await import("@/app/(paper)/(sign)/sign/[token]/actions");
const { signingView } = await import("./signing");
const { inbox } = await import("@/server/notifications");
type Detail = import("./queries").AgreementDetail;

const ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-sign-first-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, sam, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
  };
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

/** The engagement letter for Bellhaven, every value filled, in order: Marcus (the client) first, then Sam. */
async function readyDraft(): Promise<string> {
  as("sam");
  const made = await agreementAction("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven, matter_id: SEED.matters.contractDispute });
  const id = (made as { data: { agreement_id: string } }).data.agreement_id;
  const a = await detail(id);
  await agreementAction("set_agreement_variables", {
    agreement_id: id,
    values: Object.fromEntries(a.missing.map((k) => [k, k === "Fee.Retainer" ? "$5,000" : `Value for ${k}`])),
  });
  await agreementAction("set_agreement_signing_order", { agreement_id: id, on: true });
  return id;
}

function fill(content: Parameters<typeof fieldsIn>[0], roleKey: string, name: string): SigningValues {
  const out: SigningValues = {};
  for (const f of fieldsToFill(fieldsIn(content), roleKey)) {
    out[f.id] = f.kind === "signature" || f.kind === "initials" ? { method: "typed", text: name } : f.kind === "checkbox" ? "true" : "Answer";
  }
  return out;
}

describe("signing first", () => {
  it("knows who's at the firm, and the reader's own place, before it's sent", async () => {
    const id = await readyDraft();
    const a = await detail(id);
    expect(a.recipients.map((r) => [r.name, r.in_app])).toEqual([
      ["Marcus Hale", false],
      ["Sam Reyes", true],
    ]);
    expect(a.me).toMatchObject({ role: "signer", status: "pending", turn: false, link_path: null, ahead: ["Marcus Hale"], after: [] });
    as("priya");
    expect((await detail(id)).me).toBeNull();
  });

  it("puts the lawyer first, takes them to their own page, and opens the client's link once they've signed", async () => {
    const id = await readyDraft();
    // The chat only proposes sending, signing first or not.
    expect(await runAgreementAction("send_agreement", { agreement_id: id, sign_first: true }, "chat")).toMatchObject({ ok: false, error: "approval_required" });

    const sent = await agreementAction("send_agreement", { agreement_id: id, sign_first: true });
    expect(sent).toMatchObject({ ok: true, data: { status: "sent", opened: 1, sign_path: expect.stringMatching(/^\/sign\//) } });
    const signPath = (sent as { data: { sign_path: string } }).data.sign_path;

    const a = await detail(id);
    expect(a.recipients.map((r) => [r.name, r.status])).toEqual([
      ["Sam Reyes", "sent"],
      ["Marcus Hale", "pending"],
    ]);
    expect(a.me).toMatchObject({ turn: true, link_path: signPath, ahead: [], after: ["Marcus Hale"] });
    // Nothing waits to be passed on: Sam signs here, and Marcus's link isn't open yet.
    expect(a.outbox.map((m) => [m.to_name, m.handled_how])).toEqual([["Sam Reyes", "in_app"]]);

    // The chat can hand Sam his page; it never signs.
    expect(await runAgreementAction("get_my_signing_link", { agreement_id: id }, "chat")).toMatchObject({
      ok: true,
      data: { link_path: signPath, role: "signer" },
    });
    // It's on his list as his turn.
    const turn = (await runAgreementAction("list_agreements", { owner: "turn", limit: 50 })) as { data: { agreements: { id: string }[] } };
    expect(turn.data.agreements.map((x) => x.id)).toContain(id);

    const view = await signingView(tokenOf(signPath));
    expect(view!.me).toMatchObject({ name: "Sam Reyes", turn: true });
    expect(await finishSigning(tokenOf(signPath), fill(view!.agreement.content, "firm", "Sam Reyes"), true)).toMatchObject({ ok: true, data: { opened: 1 } });

    as("sam");
    const after = await detail(id);
    expect(after.me).toMatchObject({ status: "signed", turn: false });
    const marcus = after.outbox.find((m) => m.to_name === "Marcus Hale" && m.kind === "request");
    expect(marcus).toMatchObject({ handled_at: null, handled_how: null });
    expect(await runAgreementAction("get_my_signing_link", { agreement_id: id })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "You've already signed it.",
    });
    const listed = (await runAgreementAction("list_agreements", { owner: "turn", limit: 50 })) as { data: { agreements: { id: string }[] } };
    expect(listed.data.agreements.map((x) => x.id)).not.toContain(id);

    // Marcus signs on a copy Sam already signed, and it completes: the signed copy goes to Marcus alone.
    const client = await signingView(tokenOf(marcus!.link_path));
    expect(client!.recipients.find((r) => r.name === "Sam Reyes")?.status).toBe("signed");
    expect(await finishSigning(tokenOf(marcus!.link_path), fill(client!.agreement.content, "client", "Marcus Hale"), true)).toMatchObject({
      ok: true,
      data: { status: "completed" },
    });
    as("sam");
    expect((await detail(id)).outbox.filter((m) => m.kind === "completed").map((m) => m.to_name)).toEqual(["Marcus Hale"]);
  });

  it("is refused, saying why, to someone who doesn't sign it", async () => {
    const id = await readyDraft();
    as("dana");
    expect(await agreementAction("send_agreement", { agreement_id: id, sign_first: true })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "You aren't one of the people who sign it, so you can't sign it first.",
    });
    as("sam");
    expect((await detail(id)).status).toBe("draft");
  });
});

describe("a member's own turn", () => {
  it("waits for those before them, naming them", async () => {
    const id = await readyDraft();
    await agreementAction("send_agreement", { agreement_id: id });
    const a = await detail(id);
    expect(a.me).toMatchObject({ turn: false, ahead: ["Marcus Hale"] });
    expect(await runAgreementAction("get_my_signing_link", { agreement_id: id })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "It isn't your turn yet: Marcus Hale signs first.",
    });
    as("priya");
    expect(await runAgreementAction("get_my_signing_link", { agreement_id: id })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "You aren't one of the people who sign it.",
    });
  });
});

describe("someone else sends it to a lawyer who signs", () => {
  it("tells them it's their turn, keeps their link theirs alone, and says who signs with them", async () => {
    const id = await readyDraft();
    await agreementAction("set_agreement_signing_order", { agreement_id: id, on: false });
    as("dana");
    await agreementAction("send_agreement", { agreement_id: id });

    // Dana sees Sam signs in Spector, with nothing to pass on and no link to copy.
    const sams = (await detail(id)).outbox.find((m) => m.to_name === "Sam Reyes");
    expect(sams).toMatchObject({ handled_how: "in_app", link_path: null });

    as("sam");
    const a = await detail(id);
    expect(a.me).toMatchObject({ turn: true, link_path: expect.stringMatching(/^\/sign\//), alongside: ["Marcus Hale"], after: [] });
    expect(a.outbox.find((m) => m.to_name === "Sam Reyes")?.link_path).toBe(a.me!.link_path);
    const notices = await inbox({ unread: true });
    expect(notices.find((n) => n.kind === "sign")).toMatchObject({
      actorName: "Dana Okafor",
      agreement: { title: a.title, role: "signer", after: null, afterApproved: false },
      href: `/agreements/${id}`,
    });
  });
});

describe("whose turn it is, everywhere it's shown", () => {
  type Row = { id: string; my_turn: boolean };
  const listed = async (owner: "anyone" | "turn") =>
    ((await runAgreementAction("list_agreements", { owner, limit: 50 })) as { data: { agreements: Row[] } }).data.agreements;

  it("Dana signs the hourly fee agreement after Jordan: no Sign now, no Your turn, until Jordan has signed", async () => {
    const id = SEED_AGREEMENTS.hourlyViewed;
    as("dana");
    const before = await detail(id);
    expect(before.signing_order).toBe(true);
    expect(before.recipients.map((r) => [r.name, r.status, r.turn])).toEqual([
      ["Jordan Pike", "viewed", true],
      ["Dana Okafor", "pending", false],
    ]);
    expect(before.me).toMatchObject({ turn: false, link_path: null, ahead: ["Jordan Pike"], after: [], alongside: [] });
    expect(await runAgreementAction("get_my_signing_link", { agreement_id: id })).toMatchObject({
      ok: false,
      message: "It isn't your turn yet: Jordan Pike signs first.",
    });
    expect((await listed("turn")).map((a) => a.id)).not.toContain(id);
    expect((await listed("anyone")).find((a) => a.id === id)?.my_turn).toBe(false);

    // Jordan signs from the link Dana passed on: now it's Dana's, and every place says so.
    const jordan = before.outbox.find((m) => m.kind === "request" && m.to_name === "Jordan Pike");
    const view = await signingView(tokenOf(jordan!.link_path));
    expect(await finishSigning(tokenOf(jordan!.link_path), fill(view!.agreement.content, "client", "Jordan Pike"), true)).toMatchObject({ ok: true });

    as("dana");
    const after = await detail(id);
    expect(after.me).toMatchObject({ turn: true, link_path: expect.stringMatching(/^\/sign\//), ahead: [], after: [] });
    expect(after.recipients.find((r) => r.name === "Dana Okafor")?.turn).toBe(true);
    const link = (await runAgreementAction("get_my_signing_link", { agreement_id: id })) as { ok: boolean; data: { link_path: string } };
    expect(link).toMatchObject({ ok: true, data: { link_path: after.me!.link_path } });
    expect((await listed("turn")).map((a) => a.id)).toContain(id);
    expect((await listed("anyone")).find((a) => a.id === id)?.my_turn).toBe(true);
    // And the signing page agrees.
    expect((await signingView(tokenOf(link.data.link_path)))!.me).toMatchObject({ name: "Dana Okafor", turn: true });
    const notice = (await inbox({ unread: true })).find((n) => n.kind === "sign" && n.href === `/agreements/${id}`);
    expect(notice).toMatchObject({ agreement: { after: "Jordan Pike", role: "signer", afterApproved: false } });
  });
});
