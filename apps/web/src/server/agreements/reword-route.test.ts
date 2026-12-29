import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import { partyNames, type PMDoc } from "@spector/core/agreements";
import type { DocRewrite } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGREEMENT_EXTENSIONS } from "@/components/agreements/agreement-editor";
import { putInReword } from "@/components/agreements/reword-at";
import { targetsAt } from "@/components/docs/rewrite-selection";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";

/**
 * Rewording part of a draft agreement through its route (/api/agreements/[id]/reword), and what comes of using it: the
 * lawyer's own edit, saved by the editor's save. Against a local Postgres with the real migrations and the seeded firm,
 * answering from recordings: never a paid call. Priya is walled off Ridgeway.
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

const { POST } = await import("@/app/api/agreements/[id]/reword/route");
const { runAgreementAction } = await import("./run");
const { agreementAction, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
type Detail = import("./queries").AgreementDetail;

const ORIGIN = "http://localhost:3000";
const LETTER = SEED_AGREEMENTS.engagementDraft;
const ENDING = "You may end our representation at any time.";
const FEES = "We send invoices monthly";
const IN_WRITING = "You may end our representation at any time by telling us in writing.";

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const detail = async (id: string) => ((await runAgreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;
const server = (sql: string, params: unknown[] = []) => db.asServer((q) => q.query<{ id: string }>(sql, params));

/** The draft as its editor has it open, without a page to draw it on. */
function editorOf(content: PMDoc) {
  const editor = {
    isDestroyed: false,
    isEditable: true,
    state: EditorState.create({ schema: getSchema(AGREEMENT_EXTENSIONS), doc: undefined }),
    view: { dispatch: (tr: Transaction) => void (editor.state = editor.state.apply(tr)) },
  };
  editor.state = EditorState.create({ schema: editor.state.schema, doc: editor.state.schema.nodeFromJSON(content) });
  const selected = (words: string) => {
    let spot = { from: 0, to: 0 };
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent.includes(words)) spot = { from: pos + 1, to: pos + 1 + node.content.size };
      return !node.isTextblock;
    });
    return targetsAt(editor.state.doc, [spot]);
  };
  return { editor: editor as unknown as Editor, selected, json: () => JSON.stringify(editor.state.doc.toJSON()) };
}

const reword = async (id: string, body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/agreements/${id}/reword`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { rewrite?: DocRewrite; notRead?: string[]; error?: string } };
};
/** A selection of this whole paragraph, as the page sends it. */
const paragraph = async (id: string, words: string) => editorOf((await detail(id)).content).selected(words).map((t) => t.target);
const logged = async () =>
  (await db.asServer((q) => q.query<{ purpose: string; memberId: string; matterId: string | null; outcome: string }>(`select purpose, member_id as "memberId", matter_id as "matterId", outcome from public.ai_work_log where purpose = 'agreements_reword' order by id desc`))).rows;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-reword-"));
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
/** Rewords a paragraph through the route and uses it in the open editor, as the card does. What the editor's save sends. */
async function used(id: string) {
  const open = await detail(id);
  const { editor, selected, json } = editorOf(open.content);
  const targets = selected(ENDING);
  const { body } = await reword(id, { words: ["Say it has to be in writing"], targets: targets.map((t) => t.target) });
  if (body.rewrite?.status !== "rewritten") throw new Error(JSON.stringify(body));
  expect(putInReword(editor, body.rewrite.pieces, targets.map((t) => t.spot), { values: open.variables, roles: partyNames(open.recipients) })).toBe(true);
  return { content: json(), base: open.body_version };
}

describe("rewording part of a draft agreement", () => {
  it("gives the new words beside the old ones, logs the call as the person's, and changes nothing", async () => {
    const id = await copy();
    const [was, before] = [await detail(id), (await logged()).length];
    const { status, cache, body } = await reword(id, { style: "shorter", targets: await paragraph(id, ENDING) });
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.rewrite).toMatchObject({ status: "rewritten", pieces: [{ before: expect.stringContaining(ENDING), after: expect.stringContaining("Otherwise it ends when"), kept: [] }], added: [] });
    const now = await detail(id);
    expect([now.body_version, now.updated_at, now.events.length]).toEqual([was.body_version, was.updated_at, was.events.length]);
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toEqual({ purpose: "agreements_reword", memberId: SEED.people.dana, matterId: was.matter_id, outcome: "ok" });
  });

  it("reads each value where the text has its variable, and keeps every one", async () => {
    const id = await copy();
    const { body } = await reword(id, { words: ["Make it 15 days"], targets: await paragraph(id, FEES) });
    expect(body.rewrite).toMatchObject({
      status: "rewritten",
      pieces: [{ after: expect.stringContaining("each is due within 15 days"), kept: [{ reads: "Dana Okafor" }, { reads: "$450" }, { reads: "Dana Okafor" }, { reads: "$3,000" }] }],
      added: [],
    });
    // A place to sign is read as that, with whose it is, and never as something to fill in.
    expect(asked[0]).toContain("[Signature, for Jordan Pike to fill in]");
    expect(asked[0]).not.toContain("{{");
  });

  it("changes what came back again, and turns down signing for someone", async () => {
    const id = await copy();
    const targets = await paragraph(id, ENDING);
    const first = await reword(id, { words: ["Say it has to be in writing"], targets });
    const draft = first.body.rewrite?.status === "rewritten" ? first.body.rewrite.pieces.map((p) => p.after) : [];
    expect(draft[0]).toContain(IN_WRITING);
    expect((await reword(id, { words: ["Say it has to be in writing", "Shorter."], draft, targets })).status).toBe(200);
    expect((await reword(id, { words: ["Sign it for Jordan"], targets })).body.rewrite).toMatchObject({ status: "declined", why: "Only the people who sign this agreement can sign it." });
    expect((await reword(id, { words: ["Shorter."], draft: ["a", "b"], targets })).status).toBe(409);
  });

  it("reads the client's own records for what's asked in one's own words, and none of the firm's or another client's", async () => {
    const id = await copy();
    const { matter_id, client_id } = await detail(id);
    await server("insert into public.activities (matter_id, workspace_id, client_id, kind, body, created_by) values ($1, $2, $3, 'note', 'In writing: they would pay double to keep us.', $4)", [matter_id, SEED.firmId, client_id, SEED.people.dana]);
    const targets = await paragraph(id, ENDING);
    const { body } = await reword(id, { words: ["Say it has to be in writing, as we did for Ridgeway"], targets, picks: [{ kind: "client", id: SEED.clients.ridgeway }] });
    expect(body.notRead).toEqual([expect.stringMatching(/^Ridgeway.* is another client/)]);
    expect(asked[0]).toContain("Marcus Hale");
    expect(asked[0]).not.toContain("pay double");
    // What they typed, and nothing of it from the file: not that it wasn't read either.
    expect(asked[0]!.match(/Ridgeway/g)).toHaveLength(1);
    // One of the menu's ways reads no records.
    await reword(id, { style: "shorter", targets });
    expect(asked[1]).not.toContain("Marcus Hale");
  });

  it("is only for a draft: not one that was sent, nor words that aren't in it", async () => {
    const before = (await logged()).length;
    const sent = SEED_AGREEMENTS.waiverSent;
    expect(await reword(sent, { style: "shorter", targets: [{ index: 0, start: 0, end: 4, text: "Text" }] })).toMatchObject({ status: 409, body: { error: "This agreement has been sent, so its text can't change." } });
    const id = await copy();
    const [target] = await paragraph(id, ENDING);
    expect(await reword(id, { style: "shorter", targets: [{ ...target!, index: target!.index - 1 }] })).toMatchObject({ status: 409, body: { error: "The text changed before Spector could read it. Select it again." } });
    expect((await reword(id, { style: "shorter", targets: [{ ...target!, end: 8001, text: "x".repeat(8001) }] })).body.error).toMatch(/too much to reword at once/);
    expect(await logged()).toHaveLength(before);
  });

  it("isn't there behind a wall, in the trash or by a wrong id; nor for somebody who can only look at it", async () => {
    const before = (await logged()).length;
    const trashed = await copy();
    await server("update public.agreements set deleted_at = now() where id = $1", [trashed]);
    const make = async (sql: string, params: unknown[]) => (await server(`${sql} returning id`, params)).rows[0]!.id;
    const matter = await make("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3)", [SEED.firmId, SEED.clients.bellhaven, SEED.people.dana]);
    const looked = await copy();
    await server("update public.agreements set matter_id = $2 where id = $1", [looked, matter]);
    await make("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, SEED.people.priya, matter, SEED.people.dana]);
    const targets = await paragraph(looked, ENDING);
    as("priya");
    for (const id of [SEED_AGREEMENTS.ndaWalledDraft, trashed, "0badc0de-0000-4000-8000-000000000000", "not-an-id"])
      expect(await reword(id, { style: "shorter", targets })).toEqual({ status: 404, cache: "private, no-store", body: { error: "This agreement isn't available." } });
    expect(await reword(looked, { style: "shorter", targets })).toMatchObject({ status: 403, body: { error: "Only someone who can edit this agreement can reword it." } });
    expect(await logged()).toHaveLength(before);
  });

  it("reads nothing of a client who declined AI use", async () => {
    const id = await copy();
    const targets = await paragraph(id, ENDING);
    const before = (await logged()).length;
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]);
    try {
      for (const how of [{ style: "shorter" }, { words: ["Say it has to be in writing"] }]) expect(await reword(id, { ...how, targets })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect(asked).toEqual([]);
      expect(await logged()).toHaveLength(before);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]);
    }
    // Nor are their own words read when they name one.
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.ridgeway]);
    try {
      expect(await reword(id, { words: ["Say it as we did for Ridgeway Holdings LLC"], targets })).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Ridgeway Holdings LLC") } });
      expect(asked).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.ridgeway]);
    }
  });

  it("answers someone signed out, another site, a body it can't read and a switch that's off with no reword", async () => {
    const id = await copy();
    const targets = await paragraph(id, ENDING);
    expect((await reword(id, { style: "shorter", targets }, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [null, {}, { style: "pirate", targets }, { style: "shorter", targets: [] }, { words: [" "], targets }, { style: "shorter", targets, sign: true }]) expect((await reword(id, body)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect(await reword(id, { style: "shorter", targets })).toMatchObject({ status: 404, body: { error: "This agreement isn't available." } });
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    as(null);
    expect((await reword(id, { style: "shorter", targets })).status).toBe(401);
  });
});

/* Using one is the lawyer's own edit: the card puts it in the open editor, whose save is the one every edit goes by. */
describe("a reword that's used", () => {
  it("is saved as an edit of the draft's text, with its fields as they were", async () => {
    const id = await copy();
    const was = await detail(id);
    const { content, base } = await used(id);
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: true, data: { fields: was.fields.length } });
    const now = await detail(id);
    expect(now.body_text).toContain(IN_WRITING);
    expect(now.fields).toEqual(was.fields);
    expect(now.variables).toEqual(was.variables);
  });

  it("isn't saved once the agreement was sent", async () => {
    const id = await copy();
    const { content, base } = await used(id);
    await server("update public.agreements set status = 'sent', sent_at = now() where id = $1", [id]);
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: false, error: "not_draft" });
    expect((await detail(id)).body_text).not.toContain(IN_WRITING);
  });

  it("isn't saved over someone's newer save", async () => {
    const id = await copy();
    const { content, base } = await used(id);
    const theirs = JSON.stringify((await detail(id)).content).replace("Thank you for choosing", "We thank you for choosing");
    expect(await saveAgreementBody(id, theirs, base)).toMatchObject({ ok: true });
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: false, error: "stale" });
    const now = (await detail(id)).body_text;
    expect(now).toContain("We thank you for choosing");
    expect(now).not.toContain(IN_WRITING);
  });

  it("affects an approval exactly as typing the same words does", async () => {
    const approved = async () => {
      as("priya");
      const id = await copy();
      expect(await runAgreementAction("request_agreement_approval", { agreement_id: id, approver_id: SEED.people.dana })).toMatchObject({ ok: true });
      as("dana");
      const { approval } = await detail(id);
      expect(await agreementAction("decide_agreement_approval", { agreement_id: id, approve: true, fingerprint: approval.fingerprint! })).toMatchObject({ ok: true });
      expect((await detail(id)).approval).toMatchObject({ status: "approved", current: true });
      as("priya");
      return id;
    };
    const [typed, reworded] = [await approved(), await approved()];
    const open = await detail(typed);
    expect(await saveAgreementBody(typed, JSON.stringify(open.content).replace(ENDING, IN_WRITING), open.body_version)).toMatchObject({ ok: true });
    const { content, base } = await used(reworded);
    expect(await saveAgreementBody(reworded, content, base)).toMatchObject({ ok: true });
    const [a, b] = [await detail(typed), await detail(reworded)];
    expect(b.approval).toMatchObject({ status: a.approval.status, current: false });
    expect(a.approval.current).toBe(false);
    // Neither goes out on the approval of the words before.
    as("dana");
    const [sentTyped, sentReworded] = [await agreementAction("send_agreement", { agreement_id: typed }), await agreementAction("send_agreement", { agreement_id: reworded })];
    expect(sentTyped).toMatchObject({ ok: false, error: "conflict", message: "It changed after Dana Okafor approved it: ask again." });
    expect(sentReworded).toEqual(sentTyped);
  });
});
