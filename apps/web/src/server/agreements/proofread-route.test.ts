import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import { FEE_TABLE, partyNames, readableBody, type PMDoc } from "@spector/core/agreements";
import type { DocJSON, DocProof } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGREEMENT_EXTENSIONS } from "@/components/agreements/agreement-editor";
import { makeFixes, placeFixes } from "@/components/docs/proof-fixes";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * Proofreading a draft agreement through its route (/api/agreements/[id]/proofread), and what comes of a fix: the
 * lawyer's own edit, saved by the editor's save. Against a local Postgres with the real migrations and the seeded firm, answering
 * from recordings: never a paid call. Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
/** What the model was given, call by call. */
const asked: string[] = [];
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
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    agreementsFixtureModel: (): StructuredModel => {
      const model = actual.agreementsFixtureModel();
      return { generate: (req) => (asked.push(JSON.stringify(req.user)), model.generate(req)) };
    },
  };
});

const { POST } = await import("@/app/api/agreements/[id]/proofread/route");
const { runAgreementAction } = await import("./run");
const { agreementAction, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
type Detail = import("./queries").AgreementDetail;

const ORIGIN = "http://localhost:3000";
const LETTER = SEED_AGREEMENTS.engagementDraft;
/** A paragraph typed into the letter, with its slips. The recording has them. */
const TYPED = "You agree to recieve our invoices by email. Each invoice are due in 30 days, and the principle contact is Jordan.";
const RIGHT = "You agree to receive our invoices by email. Each invoice is due in 30 days, and the principle contact is Jordan.";

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const detail = async (id: string) => ((await runAgreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;
const server = (sql: string, params: unknown[] = []) => db.asServer((q) => q.query<{ id: string }>(sql, params));

/** The draft as its editor has it open, without a page to draw it on. */
function editorOf(content: PMDoc) {
  const schema = getSchema(AGREEMENT_EXTENSIONS);
  const editor = {
    isDestroyed: false,
    isEditable: true,
    state: EditorState.create({ schema, doc: schema.nodeFromJSON(content) }),
    view: { dispatch: (tr: Transaction) => void (editor.state = editor.state.apply(tr)) },
  };
  return editor as unknown as Editor;
}

const proofread = async (id: string, body: unknown = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/agreements/${id}/proofread`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { proof?: DocProof; reads?: { values: Record<string, string>; roles: Record<string, string> }; error?: string } };
};
const logged = async () =>
  (await db.asServer((q) => q.query<{ purpose: string; memberId: string; outcome: string }>(`select purpose, member_id as "memberId", outcome from public.ai_work_log where purpose = 'agreements_proofread' order by id desc`))).rows;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-proofread-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, SEED.people.dana, SEED.firmId))!, priya: (await memberOf(db, SEED.people.priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  asked.length = 0;
  as("dana");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A copy of the seeded letter, a draft of its own. */
async function copy(id: string = LETTER) {
  const made = (await runAgreementAction("duplicate_agreement", { agreement_id: id })) as { ok: boolean; data: { agreement_id: string } };
  expect(made.ok).toBe(true);
  return made.data.agreement_id;
}

/** A copy whose third paragraph is the one with slips. */
async function withSlips() {
  const id = await copy();
  const { content, body_version } = await detail(id);
  const typed = { ...content, content: content.content.toSpliced(3, 0, { type: "paragraph", content: [{ type: "text", text: TYPED }] }) };
  expect(await saveAgreementBody(id, JSON.stringify(typed), body_version)).toMatchObject({ ok: true });
  return id;
}

describe("proofreading a draft agreement", () => {
  it("lists each slip with where it is, one that could change the meaning apart; it's logged as the person's, and nothing changes", async () => {
    const id = await withSlips();
    const [was, before] = [await detail(id), (await logged()).length];
    const { status, cache, body } = await proofread(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.proof).toMatchObject({
      status: "checked",
      fixes: [{ was: "recieve", now: "receive" }, { was: "are", now: "is" }, { was: "principle", now: "principal", look: "meaning" }],
      next: null,
      skipped: [],
    });
    const now = await detail(id);
    expect([now.body_version, now.updated_at, now.events.length]).toEqual([was.body_version, was.updated_at, was.events.length]);
    expect(await logged()).toHaveLength(before + 1);
    expect((await logged())[0]).toEqual({ purpose: "agreements_proofread", memberId: SEED.people.dana, outcome: "ok" });
  });

  it("is given the values and the signers' fields as what isn't its to change, and no record of the client's", async () => {
    const id = await copy();
    const { variables, recipients } = await detail(id);
    // With what each was given as, so the page finds the words again when its own values are older.
    expect((await proofread(id)).body).toEqual({ proof: { status: "checked", fixes: [], next: null, skipped: [] }, reads: { values: variables, roles: partyNames(recipients) } });
    expect(asked[0]).toMatch(new RegExp(`<keep n=[^>]+>${variables["Client.Name"]!.replace(".", "\\.")}</keep>`));
    // Where people sign there's nothing to read.
    expect(asked[0]).not.toMatch(/Signature|Date signed/);
    expect(asked[0]).not.toContain("Marcus Hale");
  });

  it("says that a fee table isn't checked, and makes no call when there's nothing to read, or nothing left", async () => {
    const id = await copy();
    const { content, body_version } = await detail(id);
    const table = { type: FEE_TABLE, attrs: { rows: [{ service: "Filing", detail: null, charge: "flat", cents: 90_000, quantity: 1 }] } };
    expect(await saveAgreementBody(id, JSON.stringify({ ...content, content: [table, ...content.content] }), body_version)).toMatchObject({ ok: true });
    expect((await proofread(id)).body.proof).toMatchObject({ status: "checked", skipped: ["fees"] });
    const before = (await logged()).length;
    expect((await proofread(id, { from: 900 })).body.proof).toEqual({ status: "checked", fixes: [], next: null, skipped: ["fees"] });
    expect(await saveAgreementBody(id, JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }), (await detail(id)).body_version)).toMatchObject({ ok: true });
    expect((await proofread(id)).body.proof).toEqual({ status: "empty" });
    expect(await logged()).toHaveLength(before);
  });

  it("is only for a draft they can see and change", async () => {
    const before = (await logged()).length;
    expect(await proofread(SEED_AGREEMENTS.waiverSent)).toMatchObject({ status: 409, body: { error: "This agreement has been sent, so its text can't change." } });
    const make = async (sql: string, params: unknown[]) => (await server(`${sql} returning id`, params)).rows[0]!.id;
    const matter = await make("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3)", [SEED.firmId, SEED.clients.bellhaven, SEED.people.dana]);
    const looked = await copy();
    await server("update public.agreements set matter_id = $2 where id = $1", [looked, matter]);
    await make("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, SEED.people.priya, matter, SEED.people.dana]);
    as("priya");
    for (const id of [SEED_AGREEMENTS.ndaWalledDraft, "0badc0de-0000-4000-8000-000000000000", "not-an-id"]) expect(await proofread(id)).toMatchObject({ status: 404, body: { error: "This agreement isn't available." } });
    expect(await proofread(looked)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this agreement can proofread it." } });
    expect(asked).toEqual([]);
    expect(await logged()).toHaveLength(before);
  });

  it("reads nothing of a client who declined AI use, and answers a bad request, another site and a switch that's off with no list", async () => {
    const id = await copy();
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]);
    try {
      expect(await proofread(id)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]);
    }
    expect((await proofread(id, {}, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [null, { from: -1 }, { from: "2" }, { text: "Proofread this instead." }]) expect((await proofread(id, body)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await proofread(id)).status).toBe(404);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    as(null);
    expect((await proofread(id)).status).toBe(401);
    expect(asked).toEqual([]);
  });
});

/* A fix is the lawyer's own edit: the list makes it in the open editor, whose save is the one every edit goes by. */
describe("a fix that's made", () => {
  /** Proofreads it and makes the plain fixes in the open editor, as "Fix all" does. */
  async function fixed(id: string) {
    const open = await detail(id);
    const editor = editorOf(open.content);
    const { proof } = (await proofread(id)).body;
    if (proof?.status !== "checked") throw new Error(JSON.stringify(proof));
    const placed = placeFixes(editor.state.doc, proof.fixes, (content) => readableBody(content as PMDoc, open.variables, partyNames(open.recipients)) as DocJSON);
    expect(placed.map((p) => p.state)).toEqual(["open", "open", "open"]);
    expect(makeFixes(editor, placed.filter((p) => !p.fix.look))).toBe(2);
    return { content: JSON.stringify(editor.state.doc.toJSON()), base: open.body_version };
  }

  it("is saved as an edit of the draft's text, its values and fields as they were", async () => {
    const id = await withSlips();
    const was = await detail(id);
    const { content, base } = await fixed(id);
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: true });
    const now = await detail(id);
    expect(now.body_text).toBe(was.body_text.replace(TYPED, RIGHT));
    expect([now.fields, now.variables]).toEqual([was.fields, was.variables]);
  });

  it("isn't saved once the agreement was sent, nor over someone's newer save", async () => {
    const id = await withSlips();
    const { content, base } = await fixed(id);
    const theirs = await detail(id);
    expect(await saveAgreementBody(id, JSON.stringify({ ...theirs.content, content: [...theirs.content.content, { type: "paragraph", content: [{ type: "text", text: "Theirs." }] }] }), base)).toMatchObject({ ok: true });
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: false, error: "stale" });
    expect((await detail(id)).body_text).toContain("Theirs.");

    const sent = await withSlips();
    const made = await fixed(sent);
    await server("update public.agreements set status = 'sent', sent_at = now() where id = $1", [sent]);
    expect((await saveAgreementBody(sent, made.content, made.base)).ok).toBe(false);
    expect((await detail(sent)).body_text).toContain("recieve");
  });

  it("affects an approval exactly as typing the same words does", async () => {
    const approved = async () => {
      as("priya");
      const id = await withSlips();
      expect(await runAgreementAction("request_agreement_approval", { agreement_id: id, approver_id: SEED.people.dana })).toMatchObject({ ok: true });
      as("dana");
      const { approval } = await detail(id);
      expect(await agreementAction("decide_agreement_approval", { agreement_id: id, approve: true, fingerprint: approval.fingerprint! })).toMatchObject({ ok: true });
      expect((await detail(id)).approval).toMatchObject({ status: "approved", current: true });
      as("priya");
      return id;
    };
    const [typed, mended] = [await approved(), await approved()];
    const open = await detail(typed);
    expect(await saveAgreementBody(typed, JSON.stringify(open.content).replace(TYPED, RIGHT), open.body_version)).toMatchObject({ ok: true });
    const { content, base } = await fixed(mended);
    expect(await saveAgreementBody(mended, content, base)).toMatchObject({ ok: true });
    const [a, b] = [await detail(typed), await detail(mended)];
    expect(b.approval).toMatchObject({ status: a.approval.status, current: false });
    expect(a.approval.current).toBe(false);
    as("dana");
    const [first, second] = [await agreementAction("send_agreement", { agreement_id: typed }), await agreementAction("send_agreement", { agreement_id: mended })];
    expect(first).toMatchObject({ ok: false, error: "conflict", message: "It changed after Dana Okafor approved it: ask again." });
    expect(second).toEqual(first);
  });
});
