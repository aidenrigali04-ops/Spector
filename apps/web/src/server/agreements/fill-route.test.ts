import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import { partyNames, readableBody, type PMDoc } from "@spector/core/agreements";
import { BLANKS_MAX, type DocFill, type DocJSON, type FilledBlank } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { getSchema, type Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGREEMENT_EXTENSIONS } from "@/components/agreements/agreement-editor";
import { followBlanks, putInBlanks, withValues } from "@/components/docs/blank-spots";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * A draft agreement's blanks through their route (/api/agreements/[id]/fill), and what comes of filling one: a variable's
 * action, or the lawyer's own edit of the text. Against a local Postgres with the real migrations and the seeded firm,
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

const { POST } = await import("@/app/api/agreements/[id]/fill/route");
const { runAgreementAction } = await import("./run");
const { agreementAction, saveAgreementBody } = await import("@/app/(paper)/(app)/agreements/actions");
type Detail = import("./queries").AgreementDetail;

const ORIGIN = "http://localhost:3000";
const ENGAGEMENT_LETTER = "a9ee0000-0000-4000-8000-000000000001";
const MUTUAL_NDA = "a9ee0000-0000-4000-8000-000000000005";
const { bellhaven } = SEED.clients;
const DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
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

const fill = async (id: string, headers: Record<string, string> = { origin: ORIGIN }, from = 0) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/agreements/${id}/fill`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify({ from }) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { fill?: DocFill; reads?: unknown; notRead?: string[]; error?: string } };
};
const logged = async () =>
  (await db.asServer((q) => q.query<{ purpose: string; memberId: string; outcome: string }>(`select purpose, member_id as "memberId", outcome from public.ai_work_log where purpose = 'agreements_fill' order by id desc`))).rows;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-fill-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  await db.asMember(SEED.people.dana, async (q) => {
    // Sam leads the matter, and has a rate of their own besides.
    await q.query("select public.billing_set_rate($1, (select lead_id from public.matters where id = $2), null, $2, 45000, '2025-01-01')", [SEED.firmId, DISPUTE]);
  });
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

/** A draft from a template or a blank page, for Bellhaven's contract dispute, with this text when one's given. */
async function draft(markup?: string) {
  const made = (await runAgreementAction("create_agreement", { template_id: ENGAGEMENT_LETTER, client_id: bellhaven, matter_id: DISPUTE })) as { ok: boolean; data: { agreement_id: string } };
  expect(made.ok).toBe(true);
  const id = made.data.agreement_id;
  if (markup) expect(await runAgreementAction("write_agreement_body", { agreement_id: id, markup })).toMatchObject({ ok: true });
  return id;
}
const blanksOf = async (id: string): Promise<FilledBlank[]> => {
  const { fill: got, error } = (await fill(id)).body;
  if (got?.status !== "filled") throw new Error(JSON.stringify(got ?? error));
  return got.blanks;
};
const valuesOf = (blanks: FilledBlank[]) => Object.fromEntries(blanks.map((b) => [b.key ?? b.asks, b.values.map((v) => v.text)]));
const set = (id: string, values: Record<string, string>, expected?: Record<string, string>) => agreementAction("set_agreement_variables", { agreement_id: id, values, ...(expected ? { expected } : {}) });

describe("a draft agreement's blanks", () => {
  it("are filled from its client's records, each value with where it's from, and nothing in it changes", async () => {
    const id = await draft();
    const [was, before] = [await detail(id), (await logged()).length];
    expect(was.missing).toEqual(expect.arrayContaining(["Engagement.Scope", "Fee.HourlyRate", "Fee.Retainer"]));
    const { status, cache, body } = await fill(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    const got = body.fill as Extract<DocFill, { status: "filled" }>;
    expect(got).toMatchObject({ status: "filled", more: 0, skipped: [], signing: was.fields.length });
    const scope = got.blanks.find((b) => b.key === "Engagement.Scope")!;
    expect(scope).toMatchObject({ asks: "Scope of work", values: [{ text: "the breach-of-contract claim against Northwind Freight, through trial if needed", from: { kind: "agreement", href: `/agreements/${SEED_AGREEMENTS.engagementCompleted}` } }] });
    // A rate that's set takes no model, and says whose it is: the lawyer decides.
    expect(got.blanks.find((b) => b.key === "Fee.HourlyRate")!.values).toEqual([{ text: "$450 per hour", from: null, also: [], look: "Sam Reyes’s rate for this matter" }]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toContain("Hourly rate\\\"");
    const now = await detail(id);
    expect([now.revision, now.body_version, now.variables]).toEqual([was.revision, was.body_version, was.variables]);
    expect(await logged()).toHaveLength(before + 1);
    expect((await logged())[0]).toEqual({ purpose: "agreements_fill", memberId: SEED.people.dana, outcome: "ok" });
  });

  it("take no model for what the client's page and the draft's own people answer", async () => {
    const id = await draft("For [Client name]: {{Client.Name}} at {{Client.Address}}, by {{Contact.Name}}.\n\nDated {{Agreement.Date}}.\n\n[[signature:client]] [[date:client]]");
    await set(id, { "Client.Name": "", "Contact.Name": "", "Agreement.Date": "" });
    await server("update public.clients set address = '410 Harbor Road, Portland, ME 04101' where id = $1", [bellhaven]);
    await server("update public.agreement_recipients set name = 'Robin Vale' where agreement_id = $1 and role_key = 'client'", [id]);
    const before = (await logged()).length;
    const blanks = await blanksOf(id);
    expect(valuesOf(blanks)).toMatchObject({ "Client name": ["Bellhaven Marine Supply Inc."], "Client.Name": ["Bellhaven Marine Supply Inc."], "Client.Address": ["410 Harbor Road, Portland, ME 04101"], "Agreement.Date": [] });
    // Who signs here, and the first person on the client's page, differ: the lawyer picks.
    const contact = blanks.find((b) => b.key === "Contact.Name")!.values;
    expect(contact).toMatchObject([{ text: "Robin Vale", from: null, look: "They sign for the client here" }, { from: { href: `/clients/${bellhaven}` } }]);
    // The day it's signed is looked up nowhere.
    expect(blanks.find((b) => b.key === "Agreement.Date")).toMatchObject({ byHand: true });
    expect(asked).toEqual([]);
    expect(await logged()).toHaveLength(before);
  });

  it("have the client's signer as the contact on a mutual NDA too, where the client is a party like the other", async () => {
    const made = (await runAgreementAction("create_agreement", { template_id: MUTUAL_NDA, client_id: bellhaven })) as { ok: boolean; data: { agreement_id: string } };
    expect(made.ok).toBe(true);
    const id = made.data.agreement_id;
    expect(await runAgreementAction("write_agreement_body", { agreement_id: id, markup: "Notices go to [Contact name].\n\n[[signature:party_a]]\n\n[[signature:party_b]]" })).toMatchObject({ ok: true });
    await server("update public.agreement_recipients set name = 'Robin Vale' where agreement_id = $1 and role_key = 'party_a'", [id]);
    expect((await blanksOf(id))[0]!.values).toMatchObject([{ text: "Robin Vale", look: "They sign for the client here" }, { from: { href: `/clients/${bellhaven}` } }]);
  });

  it("are gone through a part at a time in a long draft, each once, and always further", async () => {
    const things = (n: number, between: string) => Array.from({ length: n }, (_, i) => `[NEEDED: thing ${i + 1}]`).join(between);
    const parts = async (id: string) => {
      const seen: string[][] = [];
      for (let from: number | undefined = 0; from !== undefined && seen.length < 5; ) {
        const got = (await fill(id, undefined, from)).body.fill as Extract<DocFill, { status: "filled" }>;
        seen.push(got.blanks.map((b) => b.key ?? b.asks));
        expect(got.more > 0).toBe(got.next !== undefined);
        from = got.next;
      }
      return seen;
    };
    const long = await draft(`${things(BLANKS_MAX + 5, "\n\n")}\n\n[[signature:client]]\n\nDate: {{Agreement.Date}}`);
    await set(long, { "Agreement.Date": "" });
    const seen = await parts(long);
    expect(seen.map((s) => s.length)).toEqual([BLANKS_MAX, 6]);
    expect(new Set(seen.flat()).size).toBe(BLANKS_MAX + 6);
    // More than that in one paragraph are taken together.
    expect((await parts(await draft(`${things(BLANKS_MAX + 2, " ")}\n\n[NEEDED: the last]`))).map((s) => s.length)).toEqual([BLANKS_MAX + 2, 1]);
  });

  it("are answered from what the client may be told alone, and never sent with a signer's field", async () => {
    await server("insert into public.matter_facts (matter_id, workspace_id, kind, label, value, classification, approved_by) values ($1, $2, 'other', 'Lowest retainer', '$1,750, and no less', 'attorney_interpretation', $3), ($1, $2, 'other', 'Site visits', 'Two a month', 'client_reported', $3)", [DISPUTE, SEED.firmId, SEED.people.dana]);
    const id = await draft("The retainer is {{Fee.Retainer}}, for work on {{Engagement.Scope}}.\n\n[[text:client:Where we should write to you]]\n\n[[initials:client]]\n\nI choose [Text, for Jordan Pike to fill in].\n\n[[signature:client]]");
    await blanksOf(id);
    expect(asked).toHaveLength(1);
    const kinds = new Set([...asked[0]!.matchAll(/<record n=\\"\d+\\" kind=\\"(\w+)\\"/g)].map((m) => m[1]!));
    expect([...kinds].filter((kind) => !["client", "contacts", "matter", "fact", "agreement", "invoice"].includes(kind))).toEqual([]);
    expect(kinds.size).toBeGreaterThan(1);
    expect(asked[0]).not.toContain("Ridgeway");
    // The firm's own view of the file isn't the client's to read, and what's a fact is.
    expect(asked[0]).toContain("Site visits: Two a month");
    expect(asked[0]).not.toContain("$1,750");
    const blanks = [...asked[0]!.matchAll(/<blank n=/g)];
    expect(blanks).toHaveLength(2);
    expect(asked[0]).not.toMatch(/asks=\\"[^"]*(?:nitials|ignature|Where we should|to fill in)/);
  });

  it("are listed with nothing beside them where the records don't say", async () => {
    const id = await draft("We finish by [NEEDED: the closing date], and the filing fee is {{Fee.Filing}}.");
    expect(valuesOf(await blanksOf(id))).toEqual({ "the closing date": [], "Fee.Filing": [] });
  });

  it("are only for a draft they can see and change", async () => {
    const before = (await logged()).length;
    expect(await fill(SEED_AGREEMENTS.waiverSent)).toMatchObject({ status: 409, body: { error: "This agreement has been sent, so its text can't change." } });
    const make = async (sql: string, params: unknown[]) => (await server(`${sql} returning id`, params)).rows[0]!.id;
    const matter = await make("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3)", [SEED.firmId, bellhaven, SEED.people.dana]);
    const looked = await draft();
    await server("update public.agreements set matter_id = $2 where id = $1", [looked, matter]);
    await make("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, SEED.people.priya, matter, SEED.people.dana]);
    as("priya");
    for (const id of [SEED_AGREEMENTS.ndaWalledDraft, "0badc0de-0000-4000-8000-000000000000", "not-an-id"]) expect(await fill(id)).toMatchObject({ status: 404, body: { error: "This agreement isn't available." } });
    expect(await fill(looked)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this agreement can fill it in." } });
    expect(asked).toEqual([]);
    expect(await logged()).toHaveLength(before);
  });

  it("read nothing of a client who declined AI use, and nothing for another site, a switch that's off or nobody", async () => {
    const [id, scope] = [await draft(), await draft("Our work is {{Engagement.Scope}}.")];
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    try {
      expect(await fill(scope)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      // What takes no model is there all the same, and it says why the rest isn't.
      expect((await fill(id)).body.fill).toMatchObject({ status: "filled", unread: AI_DECLINED_COPY });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
    }
    expect((await fill(id, { origin: "https://elsewhere.example" })).status).toBe(403);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await fill(id)).status).toBe(404);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    as(null);
    expect((await fill(id)).status).toBe(401);
    expect(asked).toEqual([]);
  });
});

describe("a blank that's filled", () => {
  it("is a variable's value through its action, only while it still reads as it did, and undone to what it was", async () => {
    const id = await draft();
    const scope = "the claim against Northwind Freight";
    expect(await set(id, { "Engagement.Scope": scope }, { "Engagement.Scope": "" })).toMatchObject({ ok: true });
    const now = await detail(id);
    expect(now.body_text).toContain(scope);
    expect(now.missing).not.toContain("Engagement.Scope");
    // Somebody else has it filled in by now: theirs stays, and so does everything that came with it.
    expect(await set(id, { "Engagement.Scope": "ours", "Fee.Retainer": "$5,000" }, { "Engagement.Scope": "", "Fee.Retainer": "" })).toMatchObject({ ok: false, message: "Scope of work has been changed since. It was left as it is now, and nothing else was changed." });
    expect((await detail(id)).variables).toEqual(now.variables);
    expect(await set(id, { "Engagement.Scope": "" }, { "Engagement.Scope": scope })).toMatchObject({ ok: true });
    expect((await detail(id)).missing).toContain("Engagement.Scope");
    await server("update public.agreements set status = 'sent', sent_at = now() where id = $1", [id]);
    expect((await set(id, { "Fee.Retainer": "$5,000" }, { "Fee.Retainer": "" })).ok).toBe(false);
  });

  it("in the text is the lawyer's own edit, saved as any other", async () => {
    const id = await draft("We finish by [NEEDED: the closing date], and work for {{Client.Name}}.");
    const open = await detail(id);
    const editor = editorOf(open.content);
    const { fill: got } = (await fill(id)).body as { fill: Extract<DocFill, { status: "filled" }> };
    const reads = (content: DocJSON) => readableBody(content as PMDoc, open.variables, partyNames(open.recipients)) as DocJSON;
    const { placed } = followBlanks(Object.assign(editor, { on: () => {}, off: () => {} }), got.blanks, reads);
    expect(putInBlanks(editor, withValues(placed, new Map([[0, "June 1, 2027"]])), new Map([[0, "June 1, 2027"]]))).toBe(1);
    expect(await saveAgreementBody(id, JSON.stringify(editor.state.doc.toJSON()), open.body_version)).toMatchObject({ ok: true });
    const now = await detail(id);
    expect(now.body_text).toBe(open.body_text.replace("[NEEDED: the closing date]", "June 1, 2027"));
    expect(now.fields).toEqual(open.fields);
  });
});
