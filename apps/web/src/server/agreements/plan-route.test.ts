import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import type { AgreementPlanning } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * An agreement planned from a lawyer's words, through its route (/api/agreements/draft): which template, and what it
 * lacks. Against a local Postgres with the real migrations and the seeded firm, answering from recordings: never a paid
 * call. Priya is walled off Ridgeway.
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
      return { generate: (req) => (asked.push(typeof req.user === "string" ? req.user : req.user.map((b) => (b.type === "text" ? b.text : "")).join("\n")), model.generate(req)) };
    },
  };
});

const { POST } = await import("@/app/api/agreements/draft/route");
const { runAgreementAction } = await import("./run");

const ORIGIN = "http://localhost:3000";
const LETTER = { id: "a9ee0000-0000-4000-8000-000000000001", name: "Engagement letter" };
const { bellhaven, ridgeway } = SEED.clients;
const DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const REQUEST = "An engagement letter at $350 an hour with a $5,000 retainer. Invoices are due in 15 days, keep their file for ten years, and they can end it at any time. Jordan Pike signs for them.";
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = (sql: string, params: unknown[] = []) => db.asServer((q) => q.query<Record<string, string>>(sql, params));

const plan = async (over: Record<string, unknown> = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(new Request(`${ORIGIN}/api/agreements/draft`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify({ request: REQUEST, client_id: bellhaven, matter_id: DISPUTE, ...over }) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { planning?: AgreementPlanning; error?: string } };
};
const plannedOf = ({ body }: Awaited<ReturnType<typeof plan>>) => (body.planning?.status === "planned" ? body.planning.plan : null);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-plan-"));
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
});

describe("a plan for a new agreement", () => {
  it("is the closest template by name, and what was asked for by what that template says of it", async () => {
    const before = (await server("select count(*)::text as n from public.agreements")).rows[0]!.n;
    const got = await plan();
    expect([got.status, got.cache]).toEqual([200, "private, no-store"]);
    expect(plannedOf(got)).toEqual({
      template: LETTER,
      partly: false,
      called: "",
      parts: [
        { kind: "change", name: "Invoices", words: ["Invoices are due in 15 days"], covers: "", section: "Fees and billing" },
        { kind: "add", name: "Keeping the file", words: ["keep their file for ten years"], covers: "", section: "Your responsibilities" },
        { kind: "there", name: "Ending", words: ["they can end it at any time"], covers: "", section: "Ending the engagement" },
      ],
      values: [
        { key: "Fee.HourlyRate", label: "Hourly rate", value: "$350" },
        { key: "Fee.Retainer", label: "Retainer", value: "$5,000" },
      ],
      signing: ["Jordan Pike signs for them"],
      unplaced: [],
    });
    // It's one call, and makes nothing.
    expect(asked).toHaveLength(1);
    expect((await server("select count(*)::text as n from public.agreements")).rows[0]!.n).toBe(before);
    expect((await server("select matter_id, outcome from public.ai_work_log where purpose = 'agreements_draft'")).rows).toEqual([{ matter_id: DISPUTE, outcome: "ok" }]);
  });

  it("is given the templates and the lawyer's words, and nothing of the client's file or an earlier agreement", async () => {
    await plan();
    const [given] = asked;
    expect(given).toContain('name="Engagement letter" by="starter"');
    expect(given).toContain(`<client>${(await server("select name from public.clients where id = $1", [bellhaven])).rows[0]!.name}</client>`);
    // No field of a signer's is given as a blank, nor anything a record fills.
    expect(given).not.toMatch(/<blank n="\d+" name="(?:Signature|Initials|Date signed|Client name)"/);
    const earlier = (await server("select title from public.agreements where client_id = $1", [bellhaven])).rows.map((r) => r.title!);
    expect(earlier.length).toBeGreaterThan(0);
    for (const title of earlier) expect(given).not.toContain(title);
    expect(given).not.toContain("Harbor Road");
  });

  it("is for the template they choose, or for none, and no other is given then", async () => {
    const none = plannedOf(await plan({ template_id: null }))!;
    expect([none.template, none.called, none.values]).toEqual([null, "Engagement letter", []]);
    expect(none.parts.map((p) => [p.kind, p.name, p.words.length])).toEqual([["add", "Scope of the work", 0], ["add", "Rates", 1], ["add", "Retainer", 1], ["add", "Invoices", 1], ["add", "Keeping the file", 1], ["add", "Ending", 1]]);
    expect(asked[0]).not.toContain("<template n=");
    asked.length = 0;
    await plan({ template_id: LETTER.id });
    expect(asked[0]!.match(/<template n=/g)).toHaveLength(1);
    expect(await plan({ template_id: SEED_AGREEMENTS.engagementDraft })).toMatchObject({ status: 404, body: { error: "Spector can't read that template. You can still start from it, or pick another." } });
  });

  it("reads the firm's own templates before the starters, and none that names a client who declined AI use", async () => {
    const name = (await server("select name from public.clients where id = $1", [ridgeway])).rows[0]!.name!;
    const add = (called: string, text: string) =>
      server("insert into public.agreement_templates (workspace_id, name, category, roles, body, content, source, created_by) select $1, $2, 'fees', t.roles, '', $3::jsonb, 'firm', $4 from public.agreement_templates t where t.id = $5 returning id", [SEED.firmId, called, JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }), SEED.people.dana, LETTER.id]);
    const own = (await add("House letter", "We send a bill each quarter.")).rows[0]!.id!;
    const theirs = (await add("Letter as agreed once", `Terms first agreed with ${name}.`)).rows[0]!.id!;
    try {
      await plan();
      expect(asked[0]!.indexOf('name="House letter" by="firm"')).toBeGreaterThan(0);
      expect(asked[0]!.indexOf('name="House letter"')).toBeLessThan(asked[0]!.indexOf('by="starter"'));
      expect(asked[0]).toContain("Letter as agreed once");
      await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
      asked.length = 0;
      await plan();
      expect(asked[0]).not.toContain("Letter as agreed once");
      asked.length = 0;
      expect((await plan({ template_id: theirs })).status).toBe(404);
      expect(asked).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [ridgeway]);
      await server("delete from public.agreement_templates where id = any($1::uuid[])", [[own, theirs]]);
    }
  });

  it("asks the client's choice first, for the client it's for and for anyone it names", async () => {
    const name = (await server("select name from public.clients where id = $1", [ridgeway])).rows[0]!.name!;
    try {
      await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
      expect(await plan()).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
      await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
      const named = await plan({ request: `${REQUEST} Same terms as ${name}.` });
      expect(named.status).toBe(403);
      expect(named.body.error).toContain(name);
      expect(asked).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = any($1::uuid[])", [[bellhaven, ridgeway]]);
    }
  });

  it("is only for someone who can start an agreement for the client", async () => {
    as("priya");
    expect((await plan({ client_id: ridgeway, matter_id: null })).status).toBe(404);
    as("dana");
    // A matter that's another client's.
    expect((await plan({ client_id: ridgeway })).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("is refused for another site, a switch that's off, a request that can't be read, and nobody", async () => {
    expect((await plan({}, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await plan({ request: "  " })).status).toBe(400);
    expect((await plan({ template: LETTER.id })).status).toBe(400);
    as(null);
    expect((await plan()).status).toBe(401);
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    vi.stubEnv("SPECTOR_AI_FEATURES", "agreements-fill");
    expect((await plan()).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("goes into the draft by the actions a person's own go by: the template word for word, and its blanks as typed", async () => {
    const { template, values } = plannedOf(await plan())!;
    const made = (await runAgreementAction("create_agreement", { template_id: template!.id, client_id: bellhaven, matter_id: DISPUTE, title: "Engagement letter · planned" })) as { ok: true; data: { agreement_id: string } };
    const id = made.data.agreement_id;
    const given = Object.fromEntries(values.map((v) => [v.key, v.value]));
    expect(await runAgreementAction("set_agreement_variables", { agreement_id: id, values: given, expected: { "Fee.HourlyRate": "", "Fee.Retainer": "" } })).toMatchObject({ ok: true });
    const { data } = (await runAgreementAction("get_agreement", { agreement_id: id })) as { data: { variables: Record<string, string>; content: unknown; status: string } };
    expect(data).toMatchObject({ status: "draft", variables: { "Fee.HourlyRate": "$350", "Fee.Retainer": "$5,000" } });
    expect(JSON.stringify(data.content)).toContain("each is due within 30 days");
  });
});
