import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import { partyNames, readableBody, type DraftGaps, type Gap, type PMDoc } from "@spector/core/agreements";
import type { DocJSON } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGREEMENT_EXTENSIONS } from "@/components/agreements/agreement-editor";
import { makeFixes, placeFixes } from "@/components/docs/proof-fixes";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * A draft agreement's loose ends through their route (/api/agreements/[id]/improve), and what comes of a change that's
 * made: the lawyer's own edit, saved by the editor's save. Against a local Postgres with the real migrations and the
 * seeded firm, answering from recordings: never a paid call. Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
/** What the model was given, call by call. */
const asked: string[] = [];
/** The lookup of who is named in a text fails. */
let unread = false;
vi.mock("../ai/consent", async (importActual) => {
  const actual = await importActual<typeof import("../ai/consent")>();
  return { ...actual, textsNamingWhoDeclinedAi: async (...args: Parameters<typeof actual.textsNamingWhoDeclinedAi>) => (unread ? Promise.reject(new Error("no answer")) : actual.textsNamingWhoDeclinedAi(...args)) };
});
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

const { POST } = await import("@/app/api/agreements/[id]/improve/route");
const { runAgreementAction } = await import("./run");
const { agreementAction, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
type Detail = import("./queries").AgreementDetail;

const ORIGIN = "http://localhost:3000";
const LETTER = SEED_AGREEMENTS.engagementDraft;
/** A paragraph typed into the letter, with its loose ends. The recording has them. */
const TYPED = "As Section 9 says, each invoice is paid within 45 days, and the Deliverables stay with the Firm until then.";
const RIGHT = TYPED.replace("45", "30");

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

const improve = async (id: string, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/agreements/${id}/improve`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: "{}" }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { found?: DraftGaps; error?: string } };
};
const logged = async () =>
  (await db.asServer((q) => q.query<{ purpose: string; memberId: string; outcome: string }>(`select purpose, member_id as "memberId", outcome from public.ai_work_log where purpose = 'agreements_improve' order by id desc`))).rows;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-improve-"));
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

/** A copy with that paragraph in it, and without its section on what the client does. */
async function withLooseEnds() {
  const id = await copy();
  const { content, body_version } = await detail(id);
  const gone = content.content.findIndex((b) => b.type === "heading" && b.content?.[0]?.text === "Your responsibilities");
  const typed = { ...content, content: content.content.toSpliced(gone, 2, { type: "paragraph", content: [{ type: "text", text: TYPED }] }) };
  expect(await saveAgreementBody(id, JSON.stringify(typed), body_version)).toMatchObject({ ok: true });
  return id;
}
const gapsOf = async (id: string): Promise<Gap[]> => {
  const { found } = (await improve(id)).body;
  if (found?.status !== "checked") throw new Error(JSON.stringify(found));
  return found.gaps;
};

describe("a draft agreement's loose ends", () => {
  it("are listed with where each is and what would put it right; it's logged as the person's, and nothing changes", async () => {
    const id = await withLooseEnds();
    const [was, before] = [await detail(id), (await logged()).length];
    const { status, cache, body } = await improve(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.found).toMatchObject({ status: "checked", template: "Engagement letter" });
    const gaps = (body.found as { gaps: Gap[] }).gaps;
    expect(gaps.map((g) => [g.kind, g.ways.map((w) => w.label).toSorted()])).toEqual([["value", ["Use “within 30 days”", "Use “within 45 days”"]], ["term", []], ["reference", []], ["missing", []]]);
    expect(gaps[3]!.section).toMatchObject({ title: "Your responsibilities", after: ["Fees and billing", "Scope of the engagement"], before: ["Ending the engagement"] });
    const now = await detail(id);
    expect([now.body_version, now.updated_at, now.events.length]).toEqual([was.body_version, was.updated_at, was.events.length]);
    expect(await logged()).toHaveLength(before + 1);
    expect((await logged())[0]).toEqual({ purpose: "agreements_improve", memberId: SEED.people.dana, outcome: "ok" });
  });

  it("are found in the draft and its template alone: no record of the firm's is read", async () => {
    const id = await copy();
    expect((await improve(id)).body.found).toEqual({ status: "checked", gaps: [], template: "Engagement letter" });
    expect(asked[0]).toContain((await detail(id)).variables["Client.Name"]);
    expect(asked[0]).not.toContain("<record ");
    expect(asked[0]).not.toContain("Marcus Hale");
    // Made from no template, there's nothing to compare it with.
    await server("update public.agreements set template_id = null where id = $1", [id]);
    expect((await improve(id)).body.found).toEqual({ status: "checked", gaps: [], template: null });
    expect(await saveAgreementBody(id, JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }), (await detail(id)).body_version)).toMatchObject({ ok: true });
    const before = (await logged()).length;
    expect((await improve(id)).body.found).toEqual({ status: "empty" });
    expect(await logged()).toHaveLength(before);
  });

  it("are found without the template's sections that name a client who declined AI use, which it says it didn't compare", async () => {
    const id = await copy();
    const { template_id } = await detail(id);
    const was = (await server("select body as id from public.agreement_templates where id = $1", [template_id])).rows[0]!.id;
    const name = (await server("select name as id from public.clients where id = $1", [SEED.clients.ridgeway])).rows[0]!.id;
    const added = "\n\n## Storage\n\nBoxes from Ridgeway Holdings LLC stay in our warehouse until spring.\n\n## Parking\n\nVisitors may park behind the building on weekdays before noon.";
    await server("update public.agreement_templates set body = body || $2 where id = $1", [template_id, added]);
    await server("update public.clients set name = 'Ridgeway Holdings LLC' where id = $1", [SEED.clients.ridgeway]);
    try {
      expect((await improve(id)).body.found).not.toHaveProperty("skipped");
      expect(asked.at(-1)).toContain("stay in our warehouse");
      await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.ridgeway]);
      expect((await improve(id)).body.found).toMatchObject({ status: "checked", template: "Engagement letter", skipped: ["Storage"] });
      expect(asked.at(-1)).toContain("park behind the building");
      expect(asked.at(-1)).not.toMatch(/Ridgeway|warehouse/);
      // When that can't be looked up, none is compared, and each is said the same way.
      unread = true;
      const { found } = (await improve(id)).body as { found: Extract<DraftGaps, { status: "checked" }> };
      expect(found.skipped).toEqual(expect.arrayContaining(["Storage", "Parking"]));
      expect(found.gaps.filter((g) => g.kind === "missing")).toEqual([]);
      expect(asked.at(-1)).not.toMatch(/warehouse|park behind the building/);
    } finally {
      unread = false;
      await server("update public.clients set ai_consent = null, name = $2 where id = $1", [SEED.clients.ridgeway, name]);
      await server("update public.agreement_templates set body = $2 where id = $1", [template_id, was]);
    }
  });

  it("are only for a draft they can see and change", async () => {
    const before = (await logged()).length;
    expect(await improve(SEED_AGREEMENTS.waiverSent)).toMatchObject({ status: 409, body: { error: "This agreement has been sent, so its text can't change." } });
    const make = async (sql: string, params: unknown[]) => (await server(`${sql} returning id`, params)).rows[0]!.id;
    const matter = await make("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3)", [SEED.firmId, SEED.clients.bellhaven, SEED.people.dana]);
    const looked = await copy();
    await server("update public.agreements set matter_id = $2 where id = $1", [looked, matter]);
    await make("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, SEED.people.priya, matter, SEED.people.dana]);
    as("priya");
    for (const id of [SEED_AGREEMENTS.ndaWalledDraft, "0badc0de-0000-4000-8000-000000000000", "not-an-id"]) expect(await improve(id)).toMatchObject({ status: 404, body: { error: "This agreement isn't available." } });
    expect(await improve(looked)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this agreement can improve it." } });
    expect(asked).toEqual([]);
    expect(await logged()).toHaveLength(before);
  });

  it("read nothing of a client who declined AI use, and nothing for another site, a switch that's off or nobody", async () => {
    const id = await copy();
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]);
    try {
      expect(await improve(id)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]);
    }
    expect((await improve(id, { origin: "https://elsewhere.example" })).status).toBe(403);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await improve(id)).status).toBe(404);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    as(null);
    expect((await improve(id)).status).toBe(401);
    expect(asked).toEqual([]);
  });
});

/* A change is the lawyer's own edit: the list makes it in the open editor, whose save is the one every edit goes by. */
describe("a change that's made", () => {
  /** Reads it, and makes one value match the other in the open editor, as its button does. */
  async function mended(id: string) {
    const open = await detail(id);
    const editor = editorOf(open.content);
    const way = (await gapsOf(id)).flatMap((g) => g.ways).find((w) => w.label === "Use “within 30 days”")!;
    const placed = placeFixes(editor.state.doc, way.fixes, (content) => readableBody(content as PMDoc, open.variables, partyNames(open.recipients)) as DocJSON);
    expect(makeFixes(editor, placed)).toBe(1);
    return { content: JSON.stringify(editor.state.doc.toJSON()), base: open.body_version };
  }

  it("is saved as an edit of the draft's text, its values and fields as they were", async () => {
    const id = await withLooseEnds();
    const was = await detail(id);
    const { content, base } = await mended(id);
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: true });
    const now = await detail(id);
    expect(now.body_text).toBe(was.body_text.replace(TYPED, RIGHT));
    expect([now.fields, now.variables]).toEqual([was.fields, was.variables]);
  });

  it("isn't saved once the agreement was sent, nor over someone's newer save", async () => {
    const id = await withLooseEnds();
    const { content, base } = await mended(id);
    const theirs = await detail(id);
    expect(await saveAgreementBody(id, JSON.stringify({ ...theirs.content, content: [...theirs.content.content, { type: "paragraph", content: [{ type: "text", text: "Theirs." }] }] }), base)).toMatchObject({ ok: true });
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: false, error: "stale" });

    const sent = await withLooseEnds();
    const made = await mended(sent);
    await server("update public.agreements set status = 'sent', sent_at = now() where id = $1", [sent]);
    expect((await saveAgreementBody(sent, made.content, made.base)).ok).toBe(false);
    expect((await detail(sent)).body_text).toContain(TYPED);
  });

  it("affects an approval exactly as typing the same words does", async () => {
    const approved = async () => {
      as("priya");
      const id = await withLooseEnds();
      expect(await runAgreementAction("request_agreement_approval", { agreement_id: id, approver_id: SEED.people.dana })).toMatchObject({ ok: true });
      as("dana");
      const { approval } = await detail(id);
      expect(await agreementAction("decide_agreement_approval", { agreement_id: id, approve: true, fingerprint: approval.fingerprint! })).toMatchObject({ ok: true });
      expect((await detail(id)).approval).toMatchObject({ status: "approved", current: true });
      as("priya");
      return id;
    };
    const [typed, changed] = [await approved(), await approved()];
    const open = await detail(typed);
    expect(await saveAgreementBody(typed, JSON.stringify(open.content).replace(TYPED, RIGHT), open.body_version)).toMatchObject({ ok: true });
    const { content, base } = await mended(changed);
    expect(await saveAgreementBody(changed, content, base)).toMatchObject({ ok: true });
    const [a, b] = [await detail(typed), await detail(changed)];
    expect(b.approval).toMatchObject({ status: a.approval.status, current: false });
    expect(a.approval.current).toBe(false);
    as("dana");
    const [first, second] = [await agreementAction("send_agreement", { agreement_id: typed }), await agreementAction("send_agreement", { agreement_id: changed })];
    expect(first).toMatchObject({ ok: false, error: "conflict", message: "It changed after Dana Okafor approved it: ask again." });
    expect(second).toEqual(first);
  });
});
