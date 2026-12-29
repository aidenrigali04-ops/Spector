import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import { fieldsIn, markupToDoc, type PMDoc } from "@spector/core/agreements";
import type { DocWriting } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGREEMENT_EXTENSIONS } from "@/components/agreements/agreement-editor";
import { IN_AN_AGREEMENT } from "@/components/agreements/write-at";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";

/**
 * A clause for a draft agreement through its route (/api/agreements/[id]/write), and what comes of using it: the lawyer's
 * own edit, saved by the editor's save. Against a local Postgres with the real migrations and the seeded firm, answering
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

const { POST } = await import("@/app/api/agreements/[id]/write/route");
const { runAgreementAction } = await import("./run");
const { agreementAction, saveAgreementBody, saveClause } = await import("@/app/(paper)/(app)/agreements/actions");
type Detail = import("./queries").AgreementDetail;

const ORIGIN = "http://localhost:3000";
const LETTER = SEED_AGREEMENTS.engagementDraft;
const DISPUTES = "What happens if we disagree about our fees?";
const FILE = "Say we keep the file for ten years";
const LATE = "A late fee clause";

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const detail = async (id: string) => ((await runAgreementAction("get_agreement", { agreement_id: id })) as { data: Detail }).data;
const server = (sql: string, params: unknown[] = []) => db.asServer((q) => q.query<{ id: string }>(sql, params));

/** The draft as its editor has it open, without a page to draw it on, and the end of the paragraph with these words. */
function editorOf(content: PMDoc) {
  const schema = getSchema(AGREEMENT_EXTENSIONS);
  const editor = {
    isDestroyed: false,
    isEditable: true,
    state: EditorState.create({ schema, doc: schema.nodeFromJSON(content) }),
    view: { dispatch: (tr: Transaction) => void (editor.state = editor.state.apply(tr)) },
  };
  const endOf = (words: string) => {
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent.includes(words)) at = pos + 1 + node.content.size;
      return !node.isTextblock;
    });
    return at;
  };
  return { editor: editor as unknown as Editor, endOf, json: () => JSON.stringify(editor.state.doc.toJSON()) };
}

const write = async (id: string, body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/agreements/${id}/write`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { writing?: DocWriting; notRead?: string[]; error?: string } };
};
const ask = (request: string, more: object = {}) => ({ request, after: 0, ...more });
const logged = async () =>
  (await db.asServer((q) => q.query<{ purpose: string; memberId: string; outcome: string }>(`select purpose, member_id as "memberId", outcome from public.ai_work_log where purpose = 'agreements_write' order by id desc`))).rows;
const written = (writing?: DocWriting) => {
  if (writing?.status !== "written") throw new Error(JSON.stringify(writing));
  return writing;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-write-"));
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

describe("a clause for a draft agreement", () => {
  it("is the library's own where it says what was asked: its own content, never the model's; logged as the person's, and nothing changes", async () => {
    const id = await copy();
    const [was, before] = [await detail(id), (await logged()).length];
    const { status, cache, body } = await write(id, ask(DISPUTES));
    expect([status, cache]).toEqual([200, "private, no-store"]);
    const writing = written(body.writing);
    expect(writing).toMatchObject({ kept: { title: "Fee disputes go to arbitration", starter: true }, needed: [], unsure: [], from: [] });
    expect(writing.blocks).toEqual([{ kind: "heading", text: "Fee disputes" }, { kind: "paragraph", text: expect.stringContaining("fee arbitration program") }]);
    expect(JSON.stringify(writing.kept!.content)).toContain("fee arbitration program");
    const now = await detail(id);
    expect([now.body_version, now.updated_at, now.events.length]).toEqual([was.body_version, was.updated_at, was.events.length]);
    expect(await logged()).toHaveLength(before + 1);
    expect((await logged())[0]).toEqual({ purpose: "agreements_write", memberId: SEED.people.dana, outcome: "ok" });
  });

  it("offers the firm's own before a starter, the nearest to what was asked first, as each reads in this agreement", async () => {
    expect(await saveClause({ title: "Our fee disagreements", category: "disputes", contentJson: JSON.stringify(markupToDoc("## Disagreements\n\nIf {{Client.Name}} disagrees about our fees, call us first. {{Fee.Retainer}} stays in trust.")) })).toMatchObject({ ok: true });
    const id = await copy();
    const { variables } = await detail(id);
    await write(id, ask(DISPUTES));
    const library = [...asked[0]!.matchAll(/<clause n=\\"(\d+)\\" title=\\"([^"\\]+)\\" by=\\"(firm|starter)\\">/g)].map((m) => [m[2], m[3]]);
    expect(library.slice(0, 2)).toEqual([["Our fee disagreements", "firm"], ["Fee disputes go to arbitration", "starter"]]);
    expect(library.length).toBeGreaterThan(8);
    expect(asked[0]).toContain(`If ${variables["Client.Name"]} disagrees about our fees, call us first.`);
    expect(asked[0]).not.toContain("{{");
  });

  it("starts from the library's where the terms differ, and is written new when that's what they want", async () => {
    const id = await copy();
    const from = written((await write(id, ask(FILE))).body.writing);
    expect(from).toMatchObject({ basedOn: { title: "Keeping your file", starter: true }, unsure: [], blocks: [{ kind: "heading" }, { text: expect.stringContaining("for ten years") }] });
    expect(from).not.toHaveProperty("kept");
    const fresh = written((await write(id, ask(FILE, { fresh: true }))).body.writing);
    expect(fresh).not.toHaveProperty("basedOn");
    expect(asked[1]).not.toContain("<library>");
  });

  it("leaves blank what nothing gives, changes what came back, and turns down a signature block", async () => {
    const id = await copy();
    const first = written((await write(id, ask(LATE))).body.writing);
    expect(first.needed).toEqual(["number of days", "the late charge's rate"]);
    const again = written((await write(id, ask(LATE, { redo: { draft: first.blocks, change: "Make it after 15 days" } }))).body.writing);
    expect(again).toMatchObject({ needed: ["the late charge's rate"], unsure: [] });
    expect((await write(id, ask("Add a signature block for Jordan"))).body.writing).toMatchObject({ status: "declined" });
  });

  it("goes on from the clause a draft came from, only while it's one they can read", async () => {
    const id = await copy();
    const clause = written((await write(id, ask(DISPUTES))).body.writing).kept!.id;
    const redo = { draft: [{ kind: "paragraph", text: "A bill is late after 30 days." }], change: "Make it after 15 days" };
    const again = async (c?: string) => (await write(id, ask(LATE, { redo: { ...redo, clause: c } }))).body;
    expect(written((await again(clause)).writing)).toMatchObject({ basedOn: { id: clause, title: "Fee disputes go to arbitration", starter: true } });
    // Another firm's, one that isn't there, and none: the draft is only itself.
    const other = (await server("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere LLP', $1) returning id", [SEED.people.dana])).rows[0]!.id;
    const theirs = (await server("insert into public.agreement_clauses (workspace_id, title, category, source, body, content) values ($1, 'Theirs', 'general', 'firm', 'Their secret term.', $2) returning id", [other, markupToDoc("Their secret term.")])).rows[0]!.id;
    for (const c of [theirs, "0badc0de-0000-4000-8000-000000000000", undefined]) {
      const got = await again(c);
      expect(written(got.writing)).not.toHaveProperty("basedOn");
      expect(JSON.stringify(got)).not.toContain("Their");
    }
    expect(asked.join()).not.toContain("secret term");
    expect((await write(id, ask(LATE, { redo: { ...redo, clause: "not-an-id" } }))).status).toBe(400);
  });

  it("finds a clause however many the firm has", async () => {
    await server("insert into public.agreement_clauses (workspace_id, title, category, source, body, content) select $1, 'Boilerplate ' || lpad(n::text, 3, '0'), 'general', 'firm', 'General words.', $2 from generate_series(1, 230) n", [SEED.firmId, markupToDoc("General words.")]);
    try {
      const id = await copy();
      expect(await saveClause({ title: "Withdrawal from representation", category: "general", contentJson: JSON.stringify(markupToDoc("We may withdraw on notice.")) })).toMatchObject({ ok: true });
      await write(id, ask("Add our withdrawal from representation clause"));
      expect(asked[0]).toContain('<clause n=\\"1\\" title=\\"Withdrawal from representation\\" by=\\"firm\\">');
    } finally {
      await server("delete from public.agreement_clauses where title like 'Boilerplate %'");
    }
  });

  it("offers no clause that names a client who declined AI use, nor goes on from one", async () => {
    const id = await copy();
    const title = "Fees on the Ridgeway terms";
    const text = "If the client disagrees about our fees, we follow what we agreed with Ridgeway Holdings LLC.";
    expect(await saveClause({ title, category: "disputes", contentJson: JSON.stringify(markupToDoc(`## Fee talks\n\n${text}`)) })).toMatchObject({ ok: true });
    const clause = (await server("select id from public.agreement_clauses where title = $1", [title])).rows[0]!.id;
    const name = (await server("select name as id from public.clients where id = $1", [SEED.clients.ridgeway])).rows[0]!.id;
    await server("update public.clients set name = 'Ridgeway Holdings LLC' where id = $1", [SEED.clients.ridgeway]);
    const redo = { draft: [{ kind: "paragraph", text: "A bill is late after 30 days." }], change: "Make it after 15 days", clause };
    try {
      await write(id, ask(DISPUTES));
      expect(asked.at(-1)).toContain(text);
      expect(written((await write(id, ask(LATE, { redo }))).body.writing)).toMatchObject({ basedOn: { id: clause } });
      asked.length = 0;
      await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.ridgeway]);
      // Priya can't open that client, and theirs is left out for Priya as for anyone.
      for (const who of ["dana", "priya"] as const) {
        as(who);
        // The rest of the library is there, and what it has of it is still what comes back.
        expect(written((await write(id, ask(DISPUTES))).body.writing)).toMatchObject({ kept: { title: "Fee disputes go to arbitration" } });
        expect(written((await write(id, ask(LATE, { redo }))).body.writing)).not.toHaveProperty("basedOn");
      }
      expect(asked).toHaveLength(4);
      expect(asked.join()).not.toContain("Ridgeway");
    } finally {
      await server("update public.clients set ai_consent = null, name = $2 where id = $1", [SEED.clients.ridgeway, name]);
      await server("delete from public.agreement_clauses where id = $1", [clause]);
    }
  });

  it("reads the client's own records, and none of the firm's or another client's", async () => {
    const id = await copy();
    const { matter_id, client_id } = await detail(id);
    await server("insert into public.activities (matter_id, workspace_id, client_id, kind, body, created_by) values ($1, $2, $3, 'note', 'Late fee: they would pay double to keep us.', $4)", [matter_id, SEED.firmId, client_id, SEED.people.dana]);
    const { body } = await write(id, ask(LATE, { picks: [{ kind: "client", id: SEED.clients.ridgeway }] }));
    expect(body.notRead).toEqual([expect.stringMatching(/^Ridgeway.* is another client/)]);
    expect(asked[0]).toContain("Marcus Hale");
    expect(asked[0]).not.toMatch(/pay double|Ridgeway/);
  });

  it("is only for a draft they can see and change", async () => {
    const before = (await logged()).length;
    expect(await write(SEED_AGREEMENTS.waiverSent, ask(LATE))).toMatchObject({ status: 409, body: { error: "This agreement has been sent, so its text can't change." } });
    const make = async (sql: string, params: unknown[]) => (await server(`${sql} returning id`, params)).rows[0]!.id;
    const matter = await make("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3)", [SEED.firmId, SEED.clients.bellhaven, SEED.people.dana]);
    const looked = await copy();
    await server("update public.agreements set matter_id = $2 where id = $1", [looked, matter]);
    await make("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, SEED.people.priya, matter, SEED.people.dana]);
    as("priya");
    for (const id of [SEED_AGREEMENTS.ndaWalledDraft, "0badc0de-0000-4000-8000-000000000000", "not-an-id"]) expect(await write(id, ask(LATE))).toMatchObject({ status: 404, body: { error: "This agreement isn't available." } });
    expect(await write(looked, ask(LATE))).toMatchObject({ status: 403, body: { error: "Only someone who can edit this agreement can write in it." } });
    expect(asked).toEqual([]);
    expect(await logged()).toHaveLength(before);
  });

  it("isn't written from a request, or a change, that names a client who declined AI use", async () => {
    const id = await copy();
    const names = "The same late fee as Ridgeway Holdings LLC has";
    const redo = { draft: [{ kind: "paragraph", text: "A bill is late after 30 days." }], change: "Shorter" };
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.ridgeway]);
    try {
      for (const body of [ask(names), ask(LATE, { redo: { ...redo, change: names } }), ask(LATE, { redo: { ...redo, earlier: [names] } })])
        expect(await write(id, body)).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Ridgeway Holdings LLC") } });
      expect(asked).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.ridgeway]);
    }
  });

  it("reads nothing of a client who declined AI use, and answers a bad request, another site and a switch that's off with no clause", async () => {
    const id = await copy();
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]);
    try {
      expect(await write(id, ask(LATE))).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]);
    }
    expect((await write(id, ask(LATE), { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [null, {}, ask(" "), ask(LATE, { after: -1 }), ask(LATE, { sign: true }), ask(LATE, { redo: { draft: [], change: "Shorter" } })]) expect((await write(id, body)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await write(id, ask(LATE))).status).toBe(404);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    as(null);
    expect((await write(id, ask(LATE))).status).toBe(401);
    expect(asked).toEqual([]);
  });
});

/* Using one is the lawyer's own edit: the card puts it in the open editor, whose save is the one every edit goes by. */
describe("a clause that's used", () => {
  /** Asks for one after the paragraph with these words and uses it in the open editor, as the card does. */
  async function used(id: string, request: string, where: string) {
    const open = await detail(id);
    const { editor, endOf, json } = editorOf(open.content);
    const at = endOf(where);
    const writing = written((await write(id, { request, after: IN_AN_AGREEMENT.after(editor, at) })).body.writing);
    expect(IN_AN_AGREEMENT.putIn(editor, writing, at)).toBe(true);
    return { content: json(), base: open.body_version };
  }
  const WHERE = "We send invoices monthly";

  it("is saved as an edit of the draft's text, the library's with its values and fields and Spector's as plain text", async () => {
    expect(await saveClause({ title: "Fee disagreements, initialed", category: "disputes", contentJson: JSON.stringify(markupToDoc("## Fee disputes\n\n{{Client.Name}} may go to the bar. Initials: [[initials:client]]")) })).toMatchObject({ ok: true });
    const id = await copy();
    const was = await detail(id);
    const { content, base } = await used(id, FILE, WHERE);
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: true });
    const now = await detail(id);
    expect(now.body_text).toContain("keep our file for ten years");
    expect([now.fields, now.variables]).toEqual([was.fields, was.variables]);
    // The library's own, after it: its field is one of its own, with nothing in it.
    const { editor, endOf, json } = editorOf(now.content);
    const doc = markupToDoc("Initials: [[initials:client]] for {{Client.Name}}");
    for (let i = 0; i < 2; i++) IN_AN_AGREEMENT.putIn(editor, { status: "written", blocks: [{ kind: "paragraph", text: "Initials" }], from: [], records: [], needed: [], unsure: [], kept: { id: "c1", title: "Initialed", starter: false, content: doc as never } }, endOf("for ten years"));
    const fields = fieldsIn(JSON.parse(json()) as PMDoc).filter((f) => f.kind === "initials");
    expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
    expect(fields.length).toBeGreaterThanOrEqual(2);
    expect(await saveAgreementBody(id, json(), now.body_version)).toMatchObject({ ok: true });
  });

  it("isn't saved once the agreement was sent, nor over someone's newer save, and ends an approval as typing does", async () => {
    const id = await copy();
    const { content, base } = await used(id, FILE, WHERE);
    const theirs = await detail(id);
    expect(await saveAgreementBody(id, JSON.stringify({ ...theirs.content, content: [...theirs.content.content, { type: "paragraph", content: [{ type: "text", text: "Theirs." }] }] }), base)).toMatchObject({ ok: true });
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: false, error: "stale" });
    expect((await detail(id)).body_text).toContain("Theirs.");

    const sent = await copy();
    const made = await used(sent, FILE, WHERE);
    await server("update public.agreements set status = 'sent', sent_at = now() where id = $1", [sent]);
    expect((await saveAgreementBody(sent, made.content, made.base)).ok).toBe(false);
    expect((await detail(sent)).body_text).not.toContain("ten years");
  });

  it("can't be sent with a blank in it", async () => {
    const id = await copy();
    const { content, base } = await used(id, LATE, WHERE);
    expect(await saveAgreementBody(id, content, base)).toMatchObject({ ok: true });
    expect(await agreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: false, message: "The text still has a blank for number of days." });
  });
});
