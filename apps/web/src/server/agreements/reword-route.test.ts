import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { agreementsFixtureModel, userText, type StructuredModel } from "@spector/brain";
import { markupToDoc, partyNames, readableBody, type PMDoc } from "@spector/core/agreements";
import { rewritePieces, type DocJSON, type DocRewrite, type RewriteTarget } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGREEMENT_EXTENSIONS } from "@/components/agreements/agreement-editor";
import { putInReword } from "@/components/agreements/reword-at";
import { targetsAt } from "@/components/docs/rewrite-selection";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY } from "../ai/run";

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
      const model = agreementsFixtureModelOf(actual);
      return { generate: (req) => (asked.push(actual.userText(req.user)), model.generate(req)) };
    },
  };
});
const agreementsFixtureModelOf = (actual: { agreementsFixtureModel: typeof agreementsFixtureModel }) => actual.agreementsFixtureModel();

const { POST } = await import("@/app/api/agreements/[id]/reword/route");
const { runAgreementAction } = await import("./run");
const { saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
type Detail = import("./queries").AgreementDetail;

const ORIGIN = "http://localhost:3000";
const LETTER = SEED_AGREEMENTS.engagementDraft;
const ENDING = "You may end our representation at any time.";
const FEES = "We send invoices monthly";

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
const TARGET: RewriteTarget = { index: 0, start: 0, end: 4, text: "Text" };
/** A selection of this whole paragraph, as the page sends it. */
const paragraph = async (id: string, words: string) => editorOf((await detail(id)).content).selected(words).map((t) => t.target);
const logged = async () =>
  (await db.asServer((q) => q.query<{ purpose: string; memberId: string; matterId: string | null; outcome: string }>(`select purpose, member_id as "memberId", matter_id as "matterId", outcome from public.model_calls order by created_at desc, id desc`))).rows;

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
  vi.stubEnv("SPECTOR_BRAIN_MODE", "fixture");
  asked.length = 0;
  as("dana");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
