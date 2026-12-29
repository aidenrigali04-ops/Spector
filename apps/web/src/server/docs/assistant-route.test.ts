import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { docsFixtureModel } from "@spector/brain";
import type { DocJSON, DocReading } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY, AI_NO_RECORDING_COPY, AI_SPEND_COPY, runAiFeature } from "../ai/run";

/**
 * Ask Spector about a document through its route (/api/docs/[id]/assistant), against a local Postgres with the real
 * migrations and the seeded firm, answering from recordings: never a paid call. Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});

const { POST } = await import("@/app/api/docs/[id]/assistant/route");

const { dana } = SEED.people;
const ORIGIN = "http://localhost:3000";
const p = (text: string): DocJSON => ({ type: "paragraph", content: [{ type: "text", text }] });
const AMENDMENT: DocJSON = {
  type: "doc",
  content: [
    p("FIRST AMENDMENT TO LEASE"),
    p("Base Rent is $14,800 a month, increasing by three percent on each anniversary."),
    p("Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months' notice."),
  ],
};

let dir: string;
let people: Record<"dana" | "priya" | "sam", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};

async function newDoc(content: DocJSON = AMENDMENT, { matter = SEED.matters.contractDispute as string, client = SEED.clients.bellhaven as string, trashed = false } = {}) {
  return (
    await db.asServer((q) =>
      q.query<{ id: string }>(
        `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, created_by, deleted_at)
         values ($1, $2, $3, 'Amendment', $4::jsonb, $5, $5, case when $6 then now() end) returning id`,
        [SEED.firmId, client, matter, JSON.stringify(content), dana, trashed],
      )
    )
  ).rows[0]!.id;
}

const ask = async (id: string, body: unknown = { kind: "question", question: "How does it end?" }, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/docs/${id}/assistant`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { reading?: DocReading; error?: string } };
};
/** Every call logged for these features, whoever's, the newest first. */
const logged = async () =>
  (
    await db.asServer((q) =>
      q.query<{ purpose: string; memberId: string; matterId: string | null; costUsd: number; outcome: string }>(
        `select purpose, member_id as "memberId", matter_id as "matterId", cost_usd::float as "costUsd", outcome
         from public.ai_work_log where purpose like 'docs\\_%' order by id desc`,
      ),
    )
  ).rows;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-assistant-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), priya: await row(SEED.people.priya), sam: await row(SEED.people.sam) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => vi.stubEnv("SPECTOR_FIXTURE_MODE", "true"));
afterEach(() => {
  member = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("asking about a document", () => {
  it("answers from its last save with a link to each passage, and logs the call as the person's", async () => {
    const id = await newDoc();
    as("dana");
    const before = (await logged()).length;
    const { status, cache, body } = await ask(id);
    expect(status).toBe(200);
    expect(cache).toBe("private, no-store");
    expect(body.reading).toMatchObject({
      status: "answered",
      points: [{ from: [{ index: 2, text: AMENDMENT.content![2]!.content![0]!.text }] }, { from: [{ index: 2 }] }],
      dropped: 1,
    });
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toMatchObject({ purpose: "docs_ask", memberId: dana, matterId: SEED.matters.contractDispute, costUsd: 0, outcome: "ok" });
  });

  it("sums it up, and changes nothing", async () => {
    const id = await newDoc();
    const read = async () => (await db.asServer((q) => q.query("select content, revision, updated_at from public.documents where id = $1", [id]))).rows[0];
    const was = await read();
    as("sam");
    expect((await ask(id, { kind: "summary" })).body.reading?.status).toBe("answered");
    expect(await read()).toEqual(was);
  });

  it("says when the document is empty, without a call", async () => {
    const id = await newDoc({ type: "doc", content: [{ type: "paragraph" }] });
    as("dana");
    const before = (await logged()).length;
    expect((await ask(id, { kind: "summary" })).body.reading).toEqual({ status: "empty" });
    expect(await logged()).toHaveLength(before);
  });

  it("says so when a local copy has no recording for a question", async () => {
    as("dana");
    expect(await ask(await newDoc(), { kind: "question", question: "What colour is it?" })).toMatchObject({ status: 422, body: { error: AI_NO_RECORDING_COPY } });
  });
});

describe("who may ask", () => {
  it("answers one behind a wall, in the trash or missing alike: not there, and nothing read", async () => {
    const walled = await newDoc(AMENDMENT, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    const trashed = await newDoc(AMENDMENT, { trashed: true });
    as("priya");
    const before = (await logged()).length;
    const answers = [await ask(walled), await ask(trashed), await ask("0badc0de-0000-4000-8000-000000000000"), await ask("not-an-id")];
    for (const a of answers) expect(a).toEqual({ status: 404, cache: "private, no-store", body: { error: "This document isn't available." } });
    expect(await logged()).toHaveLength(before);
    as("dana");
    expect((await ask(walled)).status).toBe(200);
  });

  it("reads nothing of a client who declined AI use; no answer on file isn't a no", async () => {
    const id = await newDoc();
    const consent = (value: boolean | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.bellhaven, value]));
    as("dana");
    const before = (await logged()).length;
    try {
      await consent(false);
      expect(await ask(id)).toEqual({ status: 403, cache: "private, no-store", body: { error: AI_DECLINED_COPY } });
      expect((await ask(id, { kind: "summary" })).status).toBe(403);
      expect(await logged()).toHaveLength(before);
    } finally {
      await consent(null);
    }
    expect((await ask(id)).status).toBe(200);
  });

  it("answers someone signed out, another site and a body it can't read with no answer", async () => {
    const id = await newDoc();
    expect((await ask(id)).status).toBe(401);
    as("dana");
    expect((await ask(id, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask(id, undefined, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    for (const body of [null, {}, { kind: "question", question: " " }, { kind: "question", question: "x".repeat(2001) }, { kind: "summary", question: "and?" }])
      expect((await ask(id, body)).status).toBe(400);
  });

  it("isn't there where the switch is off", async () => {
    const id = await newDoc();
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect(await ask(id)).toMatchObject({ status: 404, body: { error: "This document isn't available." } });
  });
});

describe("a feature's run", () => {
  const RECORDED = { NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "true" };
  const input = (call: () => Promise<string>) => ({ feature: "docs-read" as const, member: people.dana, clientIds: [], recorded: docsFixtureModel, call });

  it("isn't started past the person's daily limit, or when it can't be counted", async () => {
    const call = vi.fn(async () => "x");
    const counter = (answer: boolean | null) => ({ counter: () => ({ tryStart: async () => answer as boolean }) });
    expect(await runAiFeature(input(call), RECORDED, counter(false))).toEqual({ ok: false, status: 429, message: AI_LIMIT_COPY });
    expect(await runAiFeature(input(call), RECORDED, counter(null))).toMatchObject({ ok: false, status: 503 });
    expect(call).not.toHaveBeenCalled();
    expect(await runAiFeature(input(call), RECORDED, counter(true))).toEqual({ ok: true, data: "x" });
  });

  it("says what a person can do when the firm's cap is reached, and never prints what was asked", async () => {
    const { BrainError } = await import("@spector/brain");
    const printed = vi.spyOn(console, "error").mockImplementation(() => {});
    const go = { counter: () => ({ tryStart: async () => true }) };
    expect(await runAiFeature(input(async () => Promise.reject(new BrainError("cap", "spend_cap"))), RECORDED, go)).toEqual({ ok: false, status: 503, message: AI_SPEND_COPY });
    expect(await runAiFeature(input(async () => Promise.reject(new Error("the client's secret"))), RECORDED, go)).toMatchObject({ ok: false, status: 502 });
    expect(JSON.stringify(printed.mock.calls)).not.toContain("secret");
  });
});
