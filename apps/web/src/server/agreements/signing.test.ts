import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FEE_TABLE, fieldsIn, fieldsToFill, type PMDoc, type SigningValues } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Sending for signature and signing, as the app does them: a lawyer sends (the chat may only propose it), the links
 * wait in the outbox to be passed on, and each signer signs through their own link, in order, until it completes.
 * Against a local Postgres with the real migrations and the seeded firm.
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
// The browser's cookies, as the signing page's actions read and write them.
const jar = new Map<string, { value: string; path?: string; httpOnly?: boolean; expires?: Date }>();
// What runs once the answer is out: here, straight away.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (then: () => unknown) => void then() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1", "user-agent": "Vitest browser" }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, opts: { path?: string; httpOnly?: boolean; expires?: Date }) => jar.set(name, { value, ...opts }),
  }),
}));

const { runAgreementAction } = await import("./run");
const { agreementAction, markOutboxHandled, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
const { declineSigning, enterAccessCode, finishSigning, signingPageOpened } = await import("@/app/(paper)/(sign)/sign/[token]/actions");
const { signingHost, signingLock, signingView } = await import("./signing");
const { accessCookieName } = await import("./access-cookie");

const ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-signing-"));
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

type Detail = {
  status: string;
  content_hash: string | null;
  missing: string[];
  recipients: { id: string; name: string; status: string; decline_reason: string | null }[];
  outbox: { id: string; kind: string; to_name: string; link_path: string | null; handled_how: string | null }[];
  values: { field_id: string; kind: string; value: string | null; method: string | null }[];
  events: { kind: string; ip: string | null; actor_label: string | null; details: Record<string, unknown> }[];
};

const detail = async (id: string) => ((await runAgreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;
const tokenOf = (path: string | null | undefined) => path!.replace("/sign/", "");

/** A draft of the engagement letter for Bellhaven, every value filled: in order, Marcus signs first, then Sam. */
async function readyDraft({ ordered = true } = {}): Promise<string> {
  as("sam");
  const made = await agreementAction("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven, matter_id: SEED.matters.contractDispute });
  const id = (made as { data: { agreement_id: string } }).data.agreement_id;
  const a = await detail(id);
  await agreementAction("set_agreement_variables", {
    agreement_id: id,
    values: Object.fromEntries(a.missing.map((k) => [k, k === "Fee.Retainer" ? "$5,000" : `Value for ${k}`])),
  });
  if (ordered) await agreementAction("set_agreement_signing_order", { agreement_id: id, on: true });
  return id;
}

/** What a signer fills: a typed signature, a line of text, a ticked box. */
function fill(content: Parameters<typeof fieldsIn>[0], roleKey: string): SigningValues {
  const out: SigningValues = {};
  for (const f of fieldsToFill(fieldsIn(content), roleKey)) {
    out[f.id] = f.kind === "signature" || f.kind === "initials" ? { method: "typed", text: "Marcus Hale" } : f.kind === "checkbox" ? "true" : "Answer";
  }
  return out;
}

describe("sending", () => {
  it("is a lawyer's: the chat proposes it, a paralegal can't, and a draft that isn't ready says why", async () => {
    as("sam");
    const made = await agreementAction("create_agreement", { template_id: ENGAGEMENT, client_id: SEED.clients.bellhaven, matter_id: SEED.matters.contractDispute });
    const id = (made as { data: { agreement_id: string } }).data.agreement_id;

    expect(await runAgreementAction("send_agreement", { agreement_id: id }, "chat")).toMatchObject({ ok: false, error: "approval_required" });
    const early = await agreementAction("send_agreement", { agreement_id: id });
    expect(early).toMatchObject({ ok: false, error: "not_ready" });
    expect((early as { message: string }).message).toMatch(/ is empty\.$/);

    as("priya");
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({
      ok: false,
      error: "forbidden",
      message: "Only a lawyer sends agreements.",
    });
    expect(await agreementAction("send_agreement", { agreement_id: SEED_AGREEMENTS.ndaWalledDraft })).toMatchObject({ ok: false, error: "not_found" });
  });

  it("freezes the text, opens the first signer's link and leaves it in the outbox to pass on", async () => {
    const id = await readyDraft();
    const sent = await agreementAction("send_agreement", { agreement_id: id, message: "Please sign by Friday.", expires_in_days: 14 });
    expect(sent).toMatchObject({ ok: true, data: { status: "sent", opened: 1 } });

    const a = await detail(id);
    expect(a.status).toBe("sent");
    expect(a.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.outbox).toHaveLength(1);
    expect(a.outbox[0]).toMatchObject({ kind: "request", to_name: "Marcus Hale", handled_how: null });
    expect(a.outbox[0]!.link_path).toMatch(/^\/sign\/[0-9a-f]{64}$/);
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: false, error: "not_draft" });

    // The chat reads what's waiting; copying the link is on the trail and takes it off the list.
    const waiting = (await runAgreementAction("list_agreement_outbox", { agreement_id: id }, "chat")) as { data: { id: string }[] };
    expect(waiting.data.map((m) => m.id)).toEqual([a.outbox[0]!.id]);
    expect(await markOutboxHandled(a.outbox[0]!.id, "copied")).toEqual({ ok: true, data: null });
    const after = (await runAgreementAction("list_agreement_outbox", { agreement_id: id })) as { data: unknown[] };
    expect(after.data).toEqual([]);
    expect((await detail(id)).events.map((e) => e.kind)).toContain("link_copied");
  });
});

describe("who signs", () => {
  it("takes one signer per party", async () => {
    const id = await readyDraft();
    const r = await agreementAction("add_agreement_recipient", { agreement_id: id, name: "Ivy Hale", email: "ivy@example.com", role: "signer", role_key: "client" });
    expect(r).toMatchObject({ ok: false, error: "duplicate", message: "Someone already signs as that party. Each party has one signer." });
    // As a CC, or an approver with no fields, they can still be on it.
    expect(await agreementAction("add_agreement_recipient", { agreement_id: id, name: "Ivy Hale", email: "ivy@example.com", role: "cc", role_key: "client" })).toMatchObject({ ok: true });
  });

  it("gives a signer who is no party in the text one of their own, whose fields they fill", async () => {
    const id = await readyDraft();
    const added = (await runAgreementAction("add_agreement_recipient", { agreement_id: id, name: "Ivy Hale", email: "ivy@example.com" })) as { ok: boolean; data: { recipient_id: string; party: string } };
    expect(added).toMatchObject({ ok: true, data: { party: expect.stringMatching(/^signer_\d$/) } });
    expect(await runAgreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: false, message: "Ivy Hale has nothing to sign: place a field for them." });
    expect(await runAgreementAction("add_agreement_field", { agreement_id: id, kind: "signature", party: added.data.party })).toMatchObject({ ok: true });
    // Taken off and added again, the field is theirs again.
    await runAgreementAction("remove_agreement_recipient", { agreement_id: id, recipient_id: added.data.recipient_id });
    expect(await runAgreementAction("add_agreement_recipient", { agreement_id: id, name: "Ivy Hale", email: "ivy@example.com" })).toMatchObject({ ok: true, data: { party: added.data.party } });
    expect(await runAgreementAction("add_agreement_recipient", { agreement_id: id, name: "Lee Park", email: "lee@example.com", role: "cc" })).toMatchObject({ ok: true, data: { party: null } });
  });

  it("says so on the hosted database too, whose driver names the index constraint_name", async () => {
    const { refusalOf } = await import("./run");
    const hosted = Object.assign(new Error("duplicate key value violates unique constraint"), {
      code: "23505",
      constraint_name: "agreement_recipients_signer_role_idx",
    });
    expect(refusalOf(hosted)).toEqual({ error: "duplicate", message: "Someone already signs as that party. Each party has one signer." });
  });
});

describe("the order they sign in", () => {
  it("opens everyone's link at once with no order, and the first one's alone with one", async () => {
    const free = await readyDraft({ ordered: false });
    expect(await agreementAction("send_agreement", { agreement_id: free })).toMatchObject({ ok: true, data: { opened: 2 } });
    expect(await agreementAction("set_agreement_signing_order", { agreement_id: free, on: true })).toMatchObject({ ok: false, error: "not_draft" });

    // Sam moved first: his link opens, Marcus's waits.
    const ordered = await readyDraft();
    const before = await detail(ordered);
    const samId = before.recipients.find((r) => r.name === "Sam Reyes")!.id;
    expect(await agreementAction("move_agreement_recipient", { agreement_id: ordered, recipient_id: samId, position: 1 })).toMatchObject({ ok: true });
    expect((await detail(ordered)).recipients.map((r) => r.name)).toEqual(["Sam Reyes", "Marcus Hale"]);
    expect(await agreementAction("send_agreement", { agreement_id: ordered })).toMatchObject({ ok: true, data: { opened: 1 } });
    expect((await detail(ordered)).outbox.map((m) => m.to_name)).toEqual(["Sam Reyes"]);
  });
});

describe("signing", () => {
  it("takes each signer through their own link, in order, to a completed agreement", async () => {
    const id = await readyDraft();
    await agreementAction("send_agreement", { agreement_id: id });
    const marcus = tokenOf((await detail(id)).outbox[0]!.link_path);

    const view = await signingView(marcus);
    expect(view).toMatchObject({ me: { name: "Marcus Hale", role_key: "client", turn: true }, firm: { name: "Marrow & Lisle LLP" } });
    expect(view!.agreement.content.type).toBe("doc");
    expect(view!.agreement.variables["Fee.Retainer"]).toBe("$5,000");

    await signingPageOpened(marcus);
    const viewed = await detail(id);
    expect(viewed.status).toBe("viewed");
    expect(viewed.events.at(-1)).toMatchObject({ kind: "viewed", ip: "203.0.113.5", actor_label: "Marcus Hale (marcus.hale@example.com)" });

    expect(await finishSigning(marcus, {}, true)).toMatchObject({ ok: false, error: "incomplete" });
    expect(await finishSigning(marcus, fill(view!.agreement.content, "client"), false)).toMatchObject({ ok: false, error: "consent" });
    expect(await finishSigning(marcus, { "Not an id": "x" }, true)).toMatchObject({ ok: false, error: "invalid" });
    expect(await finishSigning(marcus, fill(view!.agreement.content, "client"), true)).toMatchObject({ ok: true, data: { status: "viewed", opened: 1 } });
    expect(await finishSigning(marcus, fill(view!.agreement.content, "client"), true)).toMatchObject({ ok: false, error: "done" });

    // Sam's turn came: his link is in the outbox now.
    as("sam");
    const middle = await detail(id);
    const samLink = middle.outbox.find((m) => m.to_name === "Sam Reyes" && m.kind === "request");
    expect(samLink).toBeDefined();
    const samToken = tokenOf(samLink!.link_path);
    expect((await signingView(samToken))!.me.turn).toBe(true);
    expect(await finishSigning(samToken, fill(view!.agreement.content, "firm"), true)).toMatchObject({ ok: true, data: { status: "completed" } });

    as("sam");
    const done = await detail(id);
    expect(done.status).toBe("completed");
    expect(done.values.some((v) => v.kind === "signature" && v.method === "typed")).toBe(true);
    expect(done.values.find((v) => v.kind === "date")?.value).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
    // The signed copy goes to Marcus; Sam is at the firm and has it here.
    expect(done.outbox.filter((m) => m.kind === "completed").map((m) => m.to_name)).toEqual(["Marcus Hale"]);
    expect(done.outbox.find((m) => m.to_name === "Sam Reyes" && m.kind === "request")?.handled_how).toBe("in_app");
    // Marcus's link now opens the signed copy.
    expect((await signingView(marcus))!.agreement.status).toBe("completed");
  });

  it("lets a signer decline with a reason, which ends it for everyone", async () => {
    const id = await readyDraft();
    await agreementAction("send_agreement", { agreement_id: id });
    const marcus = tokenOf((await detail(id)).outbox[0]!.link_path);
    expect(await declineSigning(marcus, "   ")).toMatchObject({ ok: false, error: "reason" });
    expect(await declineSigning(marcus, "The retainer is too high.")).toEqual({ ok: true, data: null });

    as("sam");
    const a = await detail(id);
    expect(a.status).toBe("declined");
    expect(a.recipients.find((r) => r.name === "Marcus Hale")).toMatchObject({ status: "declined", decline_reason: "The retainer is too high." });
    expect(await finishSigning(marcus, {}, true)).toMatchObject({ ok: false, error: "closed" });
  });

  it("keeps a typed signature's hand and an uploaded picture as signed, and refuses a hand it doesn't offer", async () => {
    const id = await readyDraft({ ordered: false });
    await agreementAction("send_agreement", { agreement_id: id });
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const requests = (await detail(id)).outbox.filter((m) => m.kind === "request");
    const signers = await Promise.all(requests.map(async (m) => ({ token: tokenOf(m.link_path), view: (await signingView(tokenOf(m.link_path)))! })));
    const withSignature = (view: (typeof signers)[number]["view"], signature: object) => {
      const values: Record<string, unknown> = fill(view.agreement.content, view.me.role_key!);
      for (const f of fieldsToFill(fieldsIn(view.agreement.content), view.me.role_key)) if (f.kind === "signature") values[f.id] = signature;
      return values;
    };
    const [first, second] = signers;
    expect(await finishSigning(first!.token, withSignature(first!.view, { method: "typed", text: "Marcus Hale", style: "gothic" }), true)).toMatchObject({
      ok: false,
      error: "invalid",
    });
    expect(await finishSigning(first!.token, withSignature(first!.view, { method: "typed", text: "Marcus Hale", style: "casual" }), true)).toMatchObject({ ok: true });
    expect(await finishSigning(second!.token, withSignature(second!.view, { method: "uploaded", text: "Sam Reyes", image: PNG }), true)).toMatchObject({ ok: true });
    as("sam");
    const signatures = (await detail(id)).values.filter((v) => v.kind === "signature");
    expect(signatures.map((v) => [v.method, (v as { style?: string | null }).style ?? null]).sort()).toEqual([
      ["typed", "casual"],
      ["uploaded", null],
    ]);
  }, 30_000);

  it("opens nothing for a link that isn't one, and opens a seeded open agreement's", async () => {
    expect(await signingView("0".repeat(64))).toBeNull();
    expect(await signingView("not-a-token")).toBeNull();
    as("dana");
    const viewed = await detail(SEED_AGREEMENTS.hourlyViewed);
    // The client's link, passed on by mail; Dana, at the firm, signs in Spector once Jordan has.
    const link = viewed.outbox.find((m) => m.kind === "request" && m.link_path && m.handled_how !== "in_app");
    expect(link?.handled_how).toBe("mailed");
    const seeded = await signingView(tokenOf(link!.link_path));
    expect(seeded!.agreement.content.type).toBe("doc");
  });
});

describe("a fee table", () => {
  type Draft = { content: PMDoc; body_version: string; missing: string[] };
  const REVIEW = { service: "Work on [Matter.Name]", detail: null, charge: "flat", cents: 250_000, quantity: 1 };
  const table = (rows: unknown[]) => ({ type: FEE_TABLE, attrs: { rows } });
  const read = async (id: string) => (await detail(id)) as unknown as Draft;
  /** The draft's text with this table at its end, saved as the editor saves it. */
  const save = async (id: string, rows: unknown[]) => {
    const { content, body_version } = await read(id);
    const doc = { ...content, content: [...content.content.filter((n) => n.type !== FEE_TABLE), table(rows)] };
    return saveAgreementBody(id, JSON.stringify(doc), body_version);
  };
  const tableIn = (doc: PMDoc) => doc.content.find((n) => n.type === FEE_TABLE)?.attrs?.rows;

  it("can't go out with a price or a variable left empty, whoever sends it", async () => {
    const id = await readyDraft();
    expect(await save(id, [{ ...REVIEW, cents: null }])).toMatchObject({ ok: true });
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: false, error: "not_ready", message: "Work on [Matter.Name] has no price in the fee table." });
    expect(await save(id, [{ ...REVIEW, detail: "As in [Terms.Annex]" }])).toMatchObject({ ok: true });
    // Listed with the text's own blanks, to be filled where they are.
    expect((await read(id)).missing).toEqual(["Terms.Annex"]);
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: false, error: "not_ready", message: "Terms.Annex is empty." });
    await agreementAction("set_agreement_variables", { agreement_id: id, values: { "Terms.Annex": "Annex B" } });
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: true });
  });

  it("is what the signer signs, and never changes once it's sent", async () => {
    const id = await readyDraft({ ordered: false });
    // No amount or total is taken from the browser: only what they're worked out from.
    await save(id, [{ ...REVIEW, amount: 1, total: 1 }]);
    expect(tableIn((await read(id)).content)).toEqual([REVIEW]);
    await agreementAction("send_agreement", { agreement_id: id });

    expect(await save(id, [{ ...REVIEW, cents: 1 }])).toMatchObject({ ok: false, error: "not_draft" });
    await expect(
      db.asMember(sam, (q) => q.query("update public.agreements set content = $2::jsonb where id = $1", [id, JSON.stringify({ type: "doc", content: [table([{ ...REVIEW, cents: 1 }])] })])),
    ).rejects.toThrow("A sent agreement can't be edited.");

    const token = tokenOf((await detail(id)).outbox.find((m) => m.to_name === "Marcus Hale")!.link_path);
    const view = (await signingView(token))!;
    expect(tableIn(view.agreement.content)).toEqual([REVIEW]);
    expect(view.agreement.variables["Matter.Name"]).toBeTruthy();
    expect(await finishSigning(token, fill(view.agreement.content, "client"), true)).toMatchObject({ ok: true });
    as("sam");
    expect(await save(id, [{ ...REVIEW, cents: 1 }])).toMatchObject({ ok: false, error: "not_draft" });
    expect(tableIn((await read(id)).content)).toEqual([REVIEW]);
  });
});

describe("after sending", () => {
  // Many steps against the database (send, remind, void, revert, duplicate): slow on a busy runner.
  it("a lawyer reminds, voids and reverts (the chat only proposes them), and anyone can duplicate", async () => {
    const id = await readyDraft();
    await agreementAction("send_agreement", { agreement_id: id, remind_every_days: null });
    for (const name of ["remind_agreement", "void_agreement", "revert_agreement"] as const) {
      expect(await runAgreementAction(name, { agreement_id: id, reason: "Changed" }, "chat")).toMatchObject({ ok: false, error: "approval_required" });
    }
    as("priya");
    expect(await agreementAction("remind_agreement", { agreement_id: id })).toMatchObject({ ok: false, error: "forbidden", message: "Only a lawyer can do that." });

    as("sam");
    expect(await agreementAction("remind_agreement", { agreement_id: id })).toEqual({ ok: true, data: { reminded: 1 } });
    const reminded = await detail(id);
    const request = reminded.outbox.find((m) => m.kind === "request")!;
    expect(reminded.outbox.find((m) => m.kind === "reminder")).toMatchObject({ to_name: "Marcus Hale", link_path: request.link_path });
    expect(await runAgreementAction("get_signed_copy", { agreement_id: id }, "chat")).toMatchObject({
      ok: true,
      data: { path: `/agreements/${id}/certificate`, status: "sent", final: false },
    });

    expect(await agreementAction("void_agreement", { agreement_id: id, reason: " " })).toMatchObject({ ok: false, error: "invalid" });
    expect(await agreementAction("void_agreement", { agreement_id: id, reason: "Wrong retainer." })).toEqual({ ok: true, data: null });
    expect((await detail(id)).status).toBe("voided");
    expect(await agreementAction("void_agreement", { agreement_id: id, reason: "Again." })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "Only an agreement out for signature can be voided.",
    });
    expect(await signingView(tokenOf(request.link_path))).toMatchObject({ agreement: { status: "voided" } });

    expect(await agreementAction("revert_agreement", { agreement_id: id })).toEqual({ ok: true, data: null });
    expect((await detail(id)).status).toBe("draft");
    expect(await signingView(tokenOf(request.link_path))).toBeNull();
    expect(await runAgreementAction("get_signed_copy", { agreement_id: id })).toMatchObject({ ok: false, error: "conflict" });

    // Changed and sent again: the copy and audit trail fingerprint this round's text, not the first one's.
    await agreementAction("set_agreement_variables", { agreement_id: id, values: { "Fee.Retainer": "$7,500" } });
    await agreementAction("send_agreement", { agreement_id: id });
    const { asViewer } = await import("../sql");
    const { signedCopyOn } = await import("./queries");
    const { latestRound } = await import("@/components/agreements/signed-copy");
    const again = (await asViewer((q, v) => signedCopyOn(q, v, id)))!;
    const firstSent = again.agreement.events.find((e) => e.kind === "sent")!.details.hash;
    expect(latestRound(again.agreement).sentHash).toBe(again.agreement.content_hash);
    expect(latestRound(again.agreement).sentHash).not.toBe(firstSent);
    expect(latestRound(again.agreement).round[0]!.kind).toBe("sent");
    expect(again.sent.variables["Fee.Retainer"]).toBe("$7,500");
    expect(await agreementAction("revert_agreement", { agreement_id: id })).toEqual({ ok: true, data: null });

    as("priya");
    const copy = await agreementAction("duplicate_agreement", { agreement_id: id });
    expect(copy).toMatchObject({ ok: true });
    const made = await detail((copy as { data: { agreement_id: string } }).data.agreement_id);
    expect(made).toMatchObject({ status: "draft", missing: [] });
    expect(made.recipients.map((r) => [r.name, r.status])).toEqual([
      ["Marcus Hale", "pending"],
      ["Sam Reyes", "pending"],
    ]);
  }, 30_000);

  it("a lawyer changes who signs without a revert (the chat only proposes it): the old link closes, the new one waits", async () => {
    const id = await readyDraft();
    await agreementAction("send_agreement", { agreement_id: id, remind_every_days: null });
    const before = await detail(id);
    const marcus = before.recipients.find((r) => r.name === "Marcus Hale")!;
    const oldLink = before.outbox.find((m) => m.kind === "request" && m.to_name === "Marcus Hale")!.link_path;
    const input = { agreement_id: id, recipient_id: marcus.id, name: "Nora Hale", email: "nora@bellhaven.example", reason: "Marcus is away" };
    expect(await runAgreementAction("change_agreement_recipient", input, "chat")).toMatchObject({ ok: false, error: "approval_required" });
    as("priya");
    expect(await agreementAction("change_agreement_recipient", input)).toMatchObject({ ok: false, error: "forbidden" });

    as("sam");
    expect(await agreementAction("change_agreement_recipient", input)).toEqual({
      ok: true,
      data: { recipient_id: marcus.id, link: "new", in_app: false },
    });
    const after = await detail(id);
    expect(after.recipients.find((r) => r.id === marcus.id)).toMatchObject({ name: "Nora Hale", status: "sent" });
    const nora = after.outbox.find((m) => m.kind === "request" && m.to_name === "Nora Hale")!;
    expect(nora.handled_how).toBeNull();
    expect(await signingView(tokenOf(oldLink))).toBeNull();
    expect(await signingView(tokenOf(nora.link_path))).toMatchObject({ me: { name: "Nora Hale" } });
    expect(after.events.at(-1)).toMatchObject({ kind: "reassigned" });
    // Sam's own place can't take someone already on it.
    const sam = after.recipients.find((r) => r.name !== "Nora Hale")!;
    expect(await agreementAction("change_agreement_recipient", { ...input, recipient_id: sam.id })).toMatchObject({
      ok: false,
      error: "duplicate",
      message: "nora@bellhaven.example is already on this agreement.",
    });
  }, 30_000);

  it("a lawyer opens it for a client signing in person (the chat only proposes it): the page says who hosts, the trail says in person", async () => {
    const id = await readyDraft();
    await agreementAction("send_agreement", { agreement_id: id, remind_every_days: null });
    const before = await detail(id);
    const marcus = before.recipients.find((r) => r.name === "Marcus Hale")!;
    const samOn = before.recipients.find((r) => r.name === "Sam Reyes")!;
    const input = { agreement_id: id, recipient_id: marcus.id };
    expect(await runAgreementAction("start_in_person_signing", input, "chat")).toMatchObject({ ok: false, error: "approval_required" });
    as("priya");
    expect(await agreementAction("start_in_person_signing", input)).toMatchObject({ ok: false, error: "forbidden" });
    as("sam");
    // Sam is at the firm: he signs from his own account.
    expect(await agreementAction("start_in_person_signing", { ...input, recipient_id: samOn.id })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "Sam Reyes is at the firm: they sign from their own account.",
    });

    const started = await agreementAction("start_in_person_signing", input);
    expect(started).toMatchObject({ ok: true, data: { recipient_id: marcus.id } });
    const token = tokenOf((started as { data: { path: string } }).data.path);
    const view = (await signingView(token))!;
    expect(view).toMatchObject({ me: { name: "Marcus Hale", turn: true }, host: { name: "Sam Reyes" } });
    // His emailed link is the usual page.
    expect((await signingView(tokenOf(before.outbox.find((m) => m.to_name === "Marcus Hale")!.link_path)))!.host).toBeNull();

    member = null;
    await signingPageOpened(token);
    expect(await finishSigning(token, fill(view.agreement.content, "client"), true)).toMatchObject({ ok: true });
    as("sam");
    const after = await detail(id);
    expect(after.recipients.find((r) => r.id === marcus.id)).toMatchObject({ status: "signed" });
    expect(after.events.find((e) => e.kind === "hosted")).toMatchObject({ actor_label: "Sam Reyes", details: { name: "Marcus Hale" } });
    expect(after.events.find((e) => e.kind === "signed")).toMatchObject({ ip: "203.0.113.5", details: { in_person: true, host: "Sam Reyes" } });
    // Once its time is up, the page knows it was a sitting and whose.
    await db.asServer((q) => q.query("update public.agreement_host_sessions set expires_at = now() - interval '1 second' where recipient_id = $1", [marcus.id]));
    expect(await signingView(token)).toBeNull();
    expect(await signingHost(token)).toEqual({ name: "Sam Reyes", agreementId: id });
    expect(await signingHost("0".repeat(64))).toBeNull();
  }, 30_000);

  it("a lawyer puts an access code on a link (the chat only proposes it): the page asks for it, then this browser signs", async () => {
    const id = await readyDraft();
    const marcus = (await detail(id)).recipients.find((r) => r.name === "Marcus Hale")!;
    const input = { agreement_id: id, recipient_id: marcus.id, code: "48 21 93" };
    expect(await runAgreementAction("set_agreement_access_code", input, "chat")).toMatchObject({ ok: false, error: "approval_required" });
    as("priya");
    expect(await agreementAction("set_agreement_access_code", input)).toMatchObject({ ok: false, error: "forbidden" });
    as("sam");
    expect(await agreementAction("set_agreement_access_code", { ...input, code: "12" })).toMatchObject({
      ok: false,
      error: "invalid",
      message: "An access code is 6 to 20 letters or digits.",
    });
    expect(await agreementAction("set_agreement_access_code", input)).toEqual({ ok: true, data: { recipient_id: marcus.id, access_code: true } });
    await agreementAction("send_agreement", { agreement_id: id, remind_every_days: null });
    const sent = await detail(id);
    expect(sent.recipients.find((r) => r.id === marcus.id)).toMatchObject({ access_code: true });
    const token = tokenOf(sent.outbox.find((m) => m.kind === "request" && m.to_name === "Marcus Hale")!.link_path);

    member = null;
    jar.clear();
    // Nothing of the agreement without the code: the page knows to ask, and whom.
    expect(await signingView(token)).toBeNull();
    expect(await signingLock(token)).toEqual({ firm: "Marrow & Lisle LLP", name: "Marcus", locked_until: null, minutes_left: null, tries_left: 5 });
    expect(await finishSigning(token, {}, true)).toMatchObject({ ok: false, error: "locked" });
    expect(await enterAccessCode(token, "000000")).toEqual({ ok: false, message: "That code doesn't match. 4 tries left.", lockedMinutes: null });
    expect(jar.size).toBe(0);
    expect(await enterAccessCode(token, "482193")).toEqual({ ok: true });
    // The key lives in a cookie of the link's own, sent only to its page, unreadable by scripts.
    const cookie = jar.get(accessCookieName(token))!;
    expect(cookie).toMatchObject({ path: `/sign/${token}`, httpOnly: true });
    expect(cookie.value).toMatch(/^[0-9a-f]{64}$/);
    expect(accessCookieName(token)).not.toContain(token.slice(0, 16));

    await signingPageOpened(token);
    const view = (await signingView(token, cookie.value))!;
    expect(view.me.name).toBe("Marcus Hale");
    expect(await finishSigning(token, fill(view.agreement.content, "client"), true)).toMatchObject({ ok: true });
    as("sam");
    const after = await detail(id);
    expect(after.recipients.find((r) => r.id === marcus.id)).toMatchObject({ status: "signed" });
    expect(after.events.filter((e) => e.kind === "verified")).toEqual([
      expect.objectContaining({ ip: "203.0.113.5", actor_label: "Marcus Hale (marcus.hale@example.com)", details: { method: "access_code" } }),
    ]);
    expect(after.events.some((e) => e.kind === "viewed")).toBe(true);
  }, 30_000);

  it("leaves a completed agreement as the signed record: its copy is final, and it's duplicated to change it", async () => {
    const id = await readyDraft({ ordered: false });
    await agreementAction("send_agreement", { agreement_id: id });
    const sent = await detail(id);
    for (const m of sent.outbox.filter((x) => x.kind === "request")) {
      const token = tokenOf(m.link_path);
      const view = (await signingView(token))!;
      await finishSigning(token, fill(view.agreement.content, view.me.role_key!), true);
    }
    as("sam");
    expect((await detail(id)).status).toBe("completed");
    expect(await agreementAction("revert_agreement", { agreement_id: id })).toMatchObject({
      ok: false,
      error: "conflict",
      message: "A completed agreement is a signed record. Duplicate it to make changes.",
    });
    expect(await runAgreementAction("get_signed_copy", { agreement_id: id })).toMatchObject({ ok: true, data: { status: "completed", final: true } });

    const { asViewer } = await import("../sql");
    const { signedCopyOn } = await import("./queries");
    const copy = await asViewer((q, v) => signedCopyOn(q, v, id));
    expect(copy!.sent.content.type).toBe("doc");
    expect(copy!.sent.variables["Fee.Retainer"]).toBe("$5,000");
    expect(copy!.agreement.events.find((e) => e.kind === "completed")?.details.sent_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("has a copy for people outside the firm: who signed, and nothing of how the firm handled it", async () => {
    const id = await readyDraft({ ordered: false });
    const { asViewer } = await import("../sql");
    const { outsideCopyOn } = await import("./queries");
    await agreementAction("send_agreement", { agreement_id: id });
    expect(await asViewer((q, v) => outsideCopyOn(q, v, id))).toBeNull();
    // Taken back with a reason of the firm's own, then sent again with a colleague approving and someone copied in.
    await agreementAction("void_agreement", { agreement_id: id, reason: "Marcus may be insolvent." });
    await agreementAction("revert_agreement", { agreement_id: id });
    await agreementAction("add_agreement_recipient", { agreement_id: id, name: "Dana Okafor", email: people.dana.email, role: "approver" });
    await agreementAction("add_agreement_recipient", { agreement_id: id, name: "Rosa Counsel", email: "rosa@example.com", role: "approver" });
    await agreementAction("add_agreement_recipient", { agreement_id: id, name: "Lena Ortiz", email: "lena@example.com", role: "cc" });
    await agreementAction("send_agreement", { agreement_id: id });
    const sign = async (token: string) => {
      const view = (await signingView(token))!;
      expect(await finishSigning(token, view.me.role_key ? fill(view.agreement.content, view.me.role_key) : {}, true)).toMatchObject({ ok: true });
    };
    for (const name of ["Marcus Hale", "Rosa Counsel"]) await sign(tokenOf((await detail(id)).outbox.find((m) => m.to_name === name && m.link_path)!.link_path));
    for (const who of ["sam", "dana"] as const) {
      as(who);
      const mine = (await runAgreementAction("get_my_signing_link", { agreement_id: id })) as { data: { link_path: string } };
      await sign(tokenOf(mine.data.link_path));
    }
    as("sam");
    expect((await detail(id)).status).toBe("completed");

    const copy = (await asViewer((q, v) => outsideCopyOn(q, v, id)))!;
    expect(copy.outside).toBe(true);
    expect(copy.agreement.recipients.map((r) => r.name).sort()).toEqual(["Marcus Hale", "Rosa Counsel", "Sam Reyes"]);
    const { latestRound } = await import("@/components/agreements/signed-copy");
    expect(latestRound(copy.agreement).sentHash).toMatch(/^[0-9a-f]{64}$/);
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { SignedCopy } = await import("@/components/agreements/signed-copy");
    const page = renderToStaticMarkup(createElement(SignedCopy, { copy, timeZone: "America/New_York" }));
    expect(page).toContain("Marcus Hale");
    for (const inside of ["insolvent", "Lena", people.dana.email, "marcus.hale@example.com", "203.0.113.5", "Trail", "Sent again"]) expect(page).not.toContain(inside);

    // Lena, only copied in, has a link of her own in the Outbox: it opens the same copy, from her side, and nothing else.
    const lena = (await detail(id)).outbox.find((m) => m.kind === "completed" && m.to_name === "Lena Ortiz")!;
    expect(lena.link_path).toMatch(/^\/copy\/[0-9a-f]{64}$/);
    const token = lena.link_path!.replace("/copy/", "");
    expect(await signingView(token)).toBeNull();
    expect(await finishSigning(token, {}, true)).toMatchObject({ ok: false });
    const { copyView } = await import("./signing");
    expect(await copyView("f".repeat(64))).toBeNull();
    const theirs = (await copyView(token))!;
    expect(theirs.copy.outside).toBe(true);
    expect(theirs.copy.agreement.recipients.map((r) => r.name).sort()).toEqual(["Marcus Hale", "Rosa Counsel", "Sam Reyes"]);
    expect(latestRound(theirs.copy.agreement).sentHash).toBe(latestRound(copy.agreement).sentHash);
    expect(theirs.copy.agreement.content_hash).toBe(copy.agreement.content_hash);
    const own = renderToStaticMarkup(createElement(SignedCopy, { copy: theirs.copy, timeZone: theirs.timeZone, recipient: true }));
    expect(own).toContain("Marcus Hale");
    expect(own).toContain("copied you in");
    expect(own).not.toContain(`/agreements/${id}`);
    for (const inside of ["insolvent", "Lena", people.dana.email, "marcus.hale@example.com", "203.0.113.5", "Trail", "Sent again"]) expect(own).not.toContain(inside);
  });
});
