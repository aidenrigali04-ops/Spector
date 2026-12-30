import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { docsFixtureModel } from "@spector/brain";
import { BLANKS_MAX, bodyText, draftedSection, type DocAnswer, type DocFill, type DocFindings, type DocJSON, type DocOutlining, type DocProof, type DocReading, type DocRecordCheck, type DocRewrite, type DocWriting, type DraftOutline } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { draftLibrary } from "./draft-library";
import { misspelledFor } from "./misspelled";
import { AI_DECLINED_COPY, EARLIER_LEFT_OUT, namesDeclinedCopy } from "../ai/consent";
import { AI_LIMIT_COPY, AI_NO_RECORDING_COPY, AI_SPEND_COPY, runAiFeature } from "../ai/run";

/**
 * Ask Spector about a document, and have it rewrite a part, through their routes (/api/docs/[id]/assistant and
 * /rewrite), against a local Postgres with the real migrations and the seeded firm, answering from recordings: never a
 * paid call. Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});

const { POST } = await import("@/app/api/docs/[id]/assistant/route");
const { POST: REWRITE } = await import("@/app/api/docs/[id]/rewrite/route");

const { POST: WRITE } = await import("@/app/api/docs/[id]/write/route");
const { POST: DRAFT } = await import("@/app/api/docs/[id]/draft/route");
const { POST: PROOFREAD } = await import("@/app/api/docs/[id]/proofread/route");
const { POST: FILL } = await import("@/app/api/docs/[id]/fill/route");
const { POST: FINDINGS } = await import("@/app/api/docs/[id]/findings/route");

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

/** A document of Priya's own, on a matter they were then given only to look at. */
async function onlyToLookAt() {
  const make = async (sql: string, params: unknown[]) => (await db.asServer((q) => q.query<{ id: string }>(`${sql} returning id`, params))).rows[0]!.id;
  const matter = await make("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3)", [SEED.firmId, SEED.clients.bellhaven, dana]);
  const id = await newDoc(TERMS, { matter });
  await db.asServer((q) => q.query("update public.documents set owner_id = $2 where id = $1", [id, SEED.people.priya]));
  await make("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, SEED.people.priya, matter, dana]);
  return id;
}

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
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { reading?: DocAnswer; notRead?: string[]; error?: string } };
};
const RENT = AMENDMENT.content![1]!.content![0]!.text!;
const NOTICE = "Tenant shall give notice prior to the end of the Term.";
const TERMS: DocJSON = { type: "doc", content: [p(RENT), p(NOTICE)] };
const whole = (index: number, text: string) => ({ index, start: 0, end: text.length, text });
const rewrite = async (id: string, body: unknown = { style: "plainer", targets: [whole(1, NOTICE)] }, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await REWRITE(
    new Request(`${ORIGIN}/api/docs/${id}/rewrite`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { rewrite?: DocRewrite; revision?: number; notRead?: string[]; error?: string } };
};
const write = async (id: string, body: unknown = { request: "A late fee clause", after: 1 }, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await WRITE(
    new Request(`${ORIGIN}/api/docs/${id}/write`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { writing?: DocWriting; revision?: number; notRead?: string[]; error?: string } };
};
const NDA = "A mutual confidentiality agreement with Coastline Freight";
const draft = async (id: string, body: unknown = { step: "outline", request: NDA }, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await DRAFT(
    new Request(`${ORIGIN}/api/docs/${id}/draft`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { outlining?: DocOutlining; writing?: DocWriting; kept?: { content: DocJSON; missing: string[]; named?: { title: string[]; section: string[] } }; revision?: number; notRead?: string[]; error?: string } };
};
const SLIPS: DocJSON = { type: "doc", content: [p("We will send you a invoice each month, and you agree to pay it."), p("We write for Belhaven in the the lease dispute.")] };
const proofread = async (id: string, body: unknown = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await PROOFREAD(
    new Request(`${ORIGIN}/api/docs/${id}/proofread`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { proof?: DocProof; revision?: number; error?: string } };
};
const LEASE: DocJSON = {
  type: "doc",
  content: [
    p("This lease is between Bellhaven Marine Supply Inc. (the “Tenant”) and Harbor Point LLC (the “Landlord”) for the ground floor of the warehouse (the “Storage Area”)."),
    p("Tenant shall pay a deposit of $18,000 no later than April 15, 2031."),
    p("Lessee shall give Landlord notice by October 31, 2035 to extend the term."),
    p("Landlord shall return the deposit within thirty days after the term ends."),
  ],
};
const find = async (id: string, body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await FINDINGS(
    new Request(`${ORIGIN}/api/docs/${id}/findings`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { findings?: DocFindings; revision?: number; notRead?: string[]; error?: string } };
};
/** A version of a document, as it was then. */
const versionOf = async (id: string, content: DocJSON) =>
  (await db.asServer((q) => q.query<{ id: string }>("insert into public.document_versions (workspace_id, document_id, title, content, author_id) values ($1, $2, 'Lease', $3::jsonb, $4) returning id", [SEED.firmId, id, JSON.stringify(content), dana]))).rows[0]!.id;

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

  it("says the header wasn't read when the document doesn't answer, and not when it does", async () => {
    const id = await newDoc({ ...AMENDMENT, attrs: { header: { type: "doc", content: [p("Parking is at Landlord's cost.")] } } });
    as("dana");
    expect((await ask(id, { kind: "question", question: "Who pays for parking?" })).body).toMatchObject({ reading: { status: "not_in_document" }, notRead: ["This document's header wasn't read."] });
    expect((await ask(id)).body.notRead).toEqual([]);
  });

  it("says so when a local copy has no recording for a question", async () => {
    as("dana");
    expect(await ask(await newDoc(), { kind: "question", question: "What colour is it?" })).toMatchObject({ status: 422, body: { error: AI_NO_RECORDING_COPY } });
  });
});

describe("asking for new text or a change", () => {
  it("comes back as what's to be done and where, and nothing is written", async () => {
    const id = await newDoc();
    const read = async () => (await db.asServer((q) => q.query("select content, revision, updated_at from public.documents where id = $1", [id]))).rows[0];
    const was = await read();
    as("dana");
    const LATE = "Add a late fee clause after the rent";
    expect(await ask(id, { kind: "question", question: LATE })).toMatchObject({ status: 200, body: { reading: { status: "to_do", todo: "write", request: LATE, at: [{ index: 1, text: RENT }] } } });
    expect((await logged())[0]).toMatchObject({ purpose: "docs_ask", memberId: dana, outcome: "ok" });
    expect(await read()).toEqual(was);
  });

  it("reads what's brought in with @ as the person, and says what it couldn't", async () => {
    const id = await newDoc();
    const theirs = await newDoc(TERMS, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    const body = { kind: "question", question: "How does it end?", picks: [{ kind: "document", id: theirs }] };
    const GONE = "A document you brought in isn't available any more, so it wasn't read.";
    as("dana");
    expect((await ask(id, body)).body.notRead).not.toContain(GONE);
    as("priya");
    expect((await ask(id, body)).body.notRead).toContain(GONE);
    for (const picks of [[{ kind: "person", id: dana }], Array.from({ length: 6 }, () => ({ kind: "document", id: theirs }))]) expect((await ask(id, { ...body, picks })).status).toBe(400);
  });
});

describe("the firm's records in an answer", () => {
  const PAY = { kind: "question", question: "What has the client agreed to pay us?" };
  const declined = (client: string, value: false | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [client, value]));

  it("are linked where they open, apart from the document's passages", async () => {
    const id = await newDoc();
    as("dana");
    const { status, body } = await ask(id, PAY);
    expect(status).toBe(200);
    expect(body.notRead).toEqual([]);
    expect(body.reading).toMatchObject({ status: "answered", dropped: 0 });
    const { points } = body.reading as Extract<DocReading, { status: "answered" }>;
    expect(points).toHaveLength(2);
    for (const point of points) {
      expect(point).toMatchObject({ from: [], unsure: [] });
      expect(point.records).toEqual([{ kind: "agreement", title: expect.stringMatching(/^Engagement letter/), of: expect.stringMatching(/^Matter 2026-0001 /), href: expect.stringMatching(/^\/agreements\/[0-9a-f-]{36}$/) }]);
    }
    expect((await logged())[0]).toMatchObject({ purpose: "docs_ask", memberId: dana, matterId: SEED.matters.contractDispute });
  });

  it("aren't read for a summary, which is the document's own", async () => {
    as("dana");
    const { body } = await ask(await newDoc(), { kind: "summary" });
    expect(body.reading?.status).toBe("answered");
    expect(body.notRead).toBeUndefined();
  });

  it("leave out a client who declined AI use, and say whose weren't read", async () => {
    const id = await newDoc();
    as("dana");
    await declined(SEED.clients.ridgeway, false);
    try {
      const { status, body } = await ask(id, { ...PAY, earlier: [{ question: "What does Ridgeway owe us?", answer: "The records don't say." }] });
      expect(status).toBe(200);
      expect(body.reading?.status).toBe("answered");
      expect(body.notRead).toEqual([expect.stringMatching(/^Ridgeway.* declined AI use, so Spector didn't read their records\.$/)]);
    } finally {
      await declined(SEED.clients.ridgeway, null);
    }
  });
});

describe("what the person typed", () => {
  const RIDGEWAY = "Ridgeway Holdings LLC";
  const declines = async (run: () => Promise<void>) => {
    const say = (value: false | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.ridgeway, value]));
    await say(false);
    try {
      await run();
    } finally {
      await say(null);
    }
  };

  it("stops at the name of a client who declined AI use, in every box, and uses none of the day's questions", async () => {
    const id = await newDoc(TERMS);
    as("dana");
    const names = `The same as ${RIDGEWAY} has.`;
    const change = { draft: [{ kind: "paragraph", text: "A bill is late after 30 days." }], change: "Shorter" };
    const boxes = [
      () => ask(id, { kind: "question", question: names }),
      () => write(id, { request: names, after: 1 }),
      () => write(id, { request: "A late fee clause", after: 1, redo: { ...change, change: names } }),
      () => write(id, { request: "A late fee clause", after: 1, redo: { ...change, earlier: [names] } }),
      () => rewrite(id, { words: [names], targets: [whole(1, NOTICE)] }),
      () => rewrite(id, { style: "plainer", words: [names, "Shorter"], draft: [NOTICE], targets: [whole(1, NOTICE)] }),
    ];
    const mine = async () => (await logged()).filter((r) => r.memberId === dana);
    const before = await mine();
    await declines(async () => {
      for (const box of boxes) {
        const { status, body } = await box();
        expect([status, body.error]).toEqual([403, namesDeclinedCopy(RIDGEWAY)]);
      }
      // Priya can't open that client, so its choice isn't said to them.
      as("priya");
      expect((await ask(id, { kind: "question", question: names })).body.error).not.toBe(namesDeclinedCopy(RIDGEWAY));
    });
    as("dana");
    expect(await mine()).toEqual(before);
  });

  it("goes on without an earlier question that names one, and says so", async () => {
    const id = await newDoc();
    as("dana");
    const earlier = [{ question: `What does ${RIDGEWAY} pay?`, answer: "It isn't in this document." }];
    const question = { kind: "question", question: "How does it end?", earlier };
    expect((await ask(id, question)).body.notRead).not.toContain(EARLIER_LEFT_OUT);
    await declines(async () => {
      const { status, body } = await ask(id, question);
      expect([status, body.reading?.status]).toEqual([200, "answered"]);
      expect(body.notRead).toEqual([EARLIER_LEFT_OUT]);
    });
  });
});

describe("asking about what's selected", () => {
  it("answers about those words, in the document they're in", async () => {
    as("dana");
    const { body } = await ask(await newDoc(TERMS), { kind: "question", question: "Explain this in plain words.", about: [whole(1, NOTICE)] });
    expect(body.reading).toMatchObject({ status: "answered", points: [{ from: [{ index: 1, text: NOTICE }] }] });
    for (const about of [[whole(0, "x".repeat(4001))], [whole(0, "x".repeat(2001)), whole(1, "x".repeat(2000))], [], NOTICE])
      expect((await ask(await newDoc(TERMS), { kind: "question", question: "And this?", about })).status).toBe(400);
  });

  it("reads those words from the document, where they are now, and says when they're gone", async () => {
    as("dana");
    const before = (await logged()).length;
    // A paragraph went in above it since it was picked.
    const { body } = await ask(await newDoc({ type: "doc", content: [p("New first line."), ...TERMS.content!] }), { kind: "question", question: "Explain this in plain words.", about: [whole(1, NOTICE)] });
    expect(body.reading).toMatchObject({ status: "answered", points: [{ from: [{ index: 2, text: NOTICE }] }] });
    // Words the document doesn't have aren't taken as its own, and cost none of the day's questions.
    expect(await ask(await newDoc(TERMS), { kind: "question", question: "Explain this.", about: [whole(1, "Tenant may stay for free.")] })).toMatchObject({
      status: 409,
      body: { error: "The text changed before Spector could read it. Select it again." },
    });
    expect(await logged()).toHaveLength(before + 1);
  });
});

describe("rewriting what's selected", () => {
  it("gives the new words beside the old ones, logs the call as the person's, and changes nothing", async () => {
    const id = await newDoc(TERMS);
    const read = async () => (await db.asServer((q) => q.query("select content, revision, updated_at from public.documents where id = $1", [id]))).rows[0];
    const was = await read();
    as("dana");
    const before = (await logged()).length;
    const { status, cache, body } = await rewrite(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.rewrite).toEqual({
      status: "rewritten",
      pieces: [{ index: 1, start: 0, end: NOTICE.length, before: NOTICE, after: "Tenant must give notice before the end of the Term.", kept: [] }],
      added: [],
      dropped: [],
    });
    expect(await read()).toEqual(was);
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toMatchObject({ purpose: "docs_rewrite", memberId: dana, matterId: SEED.matters.contractDispute, outcome: "ok" });
  });

  it("changes it as asked in one's own words, from the firm's records too, and again from what came back", async () => {
    const id = await newDoc(TERMS);
    as("dana");
    const before = (await logged()).length;
    const targets = [whole(1, NOTICE)];
    const first = await rewrite(id, { words: ["Make it 30 days"], targets });
    expect(first.body.rewrite).toMatchObject({ status: "rewritten", pieces: [{ after: expect.stringContaining("at least 30 days' written notice") }], added: [], records: [] });
    const draft = first.body.rewrite!.status === "rewritten" ? first.body.rewrite!.pieces.map((x) => x.after) : [];
    expect((await rewrite(id, { words: ["Make it 30 days", "Shorter"], draft, targets })).body.rewrite).toMatchObject({ pieces: [{ before: NOTICE, after: expect.stringMatching(/^Tenant shall give 30 days'/) }], added: [] });
    expect((await rewrite(id, { style: "formal", words: ["Shorter"], draft, targets })).status).toBe(200);
    expect((await rewrite(id, { words: ["Say what our time costs"], targets })).body.rewrite).toMatchObject({ added: [], records: [{ kind: "agreement", title: expect.stringMatching(/^Engagement letter/) }] });
    expect((await rewrite(id, { words: ["Add a late fee clause"], targets })).body.rewrite).toMatchObject({ status: "declined", write: true });
    const rows = await logged();
    expect(rows).toHaveLength(before + 5);
    expect(new Set(rows.slice(0, 5).map((r) => r.purpose))).toEqual(new Set(["docs_rewrite"]));
  });

  it("reads what's brought into a change as the person", async () => {
    const id = await newDoc(TERMS);
    const theirs = await newDoc(TERMS, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    await db.asServer((q) => q.query("update public.documents set general_role = 'editor' where id = $1", [id]));
    const body = { words: ["Make it 30 days"], picks: [{ kind: "document", id: theirs }], targets: [whole(1, NOTICE)] };
    const GONE = "A document you brought in isn't available any more, so it wasn't read.";
    as("dana");
    expect((await rewrite(id, body)).body.notRead).not.toContain(GONE);
    as("priya");
    expect((await rewrite(id, body)).body.notRead).toContain(GONE);
  });

  it("won't read words that aren't the saved ones, are only suggested, or are too many", async () => {
    const suggested: DocJSON = { type: "paragraph", content: [{ type: "text", text: "Tenant shall pay ", marks: [] }, { type: "text", text: "twice", marks: [{ type: "insertion", attrs: { id: "s1" } }] }] };
    const id = await newDoc({ type: "doc", content: [p(RENT), suggested] });
    as("dana");
    const before = (await logged()).length;
    const why = async (targets: unknown[]) => {
      const { status, body } = await rewrite(id, { style: "plainer", targets });
      return [status, body.error];
    };
    expect(await why([whole(0, "Base Rent is $15,000.")])).toEqual([409, "The text changed before Spector could read it. Select it again."]);
    expect(await why([whole(1, "Tenant shall pay twice")])).toEqual([409, "Part of this is only suggested. Accept or reject those suggestions, then try again."]);
    const code = await newDoc({ type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "npm start" }] }] });
    expect((await rewrite(code, { style: "plainer", targets: [whole(0, "npm start")] })).body.error).toBe("Part of this is code, which Spector leaves as it is. Select the text around it.");
    // A draft of something else, or one with a chip nobody has.
    for (const draft of [["a", "b"], ["\uE000"]]) expect((await rewrite(id, { words: ["Shorter"], draft, targets: [whole(0, RENT)] })).status).toBe(409);
    expect(await why([whole(0, "x".repeat(8001))])).toEqual([409, expect.stringContaining("too much to rewrite at once")]);
    expect(await logged()).toHaveLength(before);
  });

  it("is for someone who may edit the document: not a commenter, and one behind a wall or in the trash isn't there", async () => {
    const shared = await newDoc(TERMS);
    await db.asServer((q) => q.query("update public.documents set general_role = 'commenter' where id = $1", [shared]));
    const walled = await newDoc(TERMS, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    const trashed = await newDoc(TERMS, { trashed: true });
    as("sam");
    const before = (await logged()).length;
    expect(await rewrite(shared)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this document can rewrite it." } });
    // A commenter may still ask what it means.
    expect((await ask(shared, { kind: "question", question: "Explain this in plain words.", about: [whole(1, NOTICE)] })).status).toBe(200);
    as("priya");
    for (const a of [await rewrite(walled), await rewrite(trashed), await rewrite("0badc0de-0000-4000-8000-000000000000")])
      expect(a).toEqual({ status: 404, cache: "private, no-store", body: { error: "This document isn't available." } });
    // Only the commenter's question.
    expect(await logged()).toHaveLength(before + 1);
  });

  it("isn't for somebody the matter was shared with to look at, whose own document it is too; they still ask about it", async () => {
    const id = await onlyToLookAt();
    as("priya");
    const before = (await logged()).length;
    expect(await rewrite(id)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this document can rewrite it." } });
    // Nothing was asked of a model.
    expect(await logged()).toHaveLength(before);
    expect((await ask(id, { kind: "summary" })).status).toBe(200);
  });

  it("answers someone signed out, another site, a body it can't read and a switch that's off with no rewrite", async () => {
    const id = await newDoc(TERMS);
    expect((await rewrite(id)).status).toBe(401);
    as("dana");
    expect((await rewrite(id, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [null, {}, { style: "pirate", targets: [whole(1, NOTICE)] }, { style: "plainer", targets: [] }, { style: "plainer", targets: [{ ...whole(1, NOTICE), start: -1 }] }, { words: [" "], targets: [whole(1, NOTICE)] }, { words: ["x".repeat(2001)], targets: [whole(1, NOTICE)] }, { style: "plainer", words: ["Shorter"], targets: [whole(1, NOTICE)] }, { style: "plainer", draft: ["x"], targets: [whole(1, NOTICE)] }])
      expect((await rewrite(id, body)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect(await rewrite(id)).toMatchObject({ status: 404, body: { error: "This document isn't available." } });
  });
});

describe("new text at the cursor", () => {
  it("comes back as blocks to read first, with its blanks, logged as the person's, and changes nothing", async () => {
    const id = await newDoc();
    const read = async () => (await db.asServer((q) => q.query("select content, revision, updated_at from public.documents where id = $1", [id]))).rows[0];
    const was = await read();
    as("dana");
    const before = (await logged()).length;
    const { status, cache, body } = await write(id);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.writing).toMatchObject({
      status: "written",
      blocks: [{ kind: "numbered", text: expect.stringMatching(/^Late charge\./) }],
      needed: ["number of days", "the late charge's rate"],
      unsure: [],
      records: [],
    });
    expect(await read()).toEqual(was);
    const rows = await logged();
    expect(rows).toHaveLength(before + 1);
    expect(rows[0]).toMatchObject({ purpose: "docs_write", memberId: dana, matterId: SEED.matters.contractDispute, outcome: "ok" });
  });

  it("is written again with a change, and from the firm's records, each linked", async () => {
    const id = await newDoc();
    as("dana");
    const redo = { draft: [{ kind: "numbered", text: "Late charge." }], change: "Make it 5%, after ten days" };
    expect((await write(id, { request: "A late fee clause", after: 1, redo })).body.writing).toMatchObject({ status: "written", needed: [], unsure: [] });
    const fees = (await write(id, { request: "Say how we bill, from the engagement letter", after: null })).body.writing;
    expect(fees).toMatchObject({ status: "written", unsure: [], records: [{ kind: "agreement", title: expect.stringMatching(/^Engagement letter/) }] });
    expect((await write(id, { request: "Who pays for parking?", after: 0 })).body.writing).toMatchObject({ status: "declined" });
  });

  it("reads what's brought in as the person, and says what it couldn't", async () => {
    const id = await newDoc();
    const theirs = await newDoc(TERMS, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    const picks = [{ kind: "document", id: theirs }, { kind: "client", id: SEED.clients.ridgeway }];
    // The tests before this one filed more documents to the matter than are read.
    const GONE = "A document you brought in isn't available any more, so it wasn't read.";
    as("dana");
    const got = await write(id, { request: "A late fee clause", after: 1, picks });
    expect(got.status).toBe(200);
    expect(got.body.notRead).not.toContain(GONE);
    as("priya");
    await db.asServer((q) => q.query("update public.documents set general_role = 'editor' where id = $1", [id]));
    expect(await write(id, { request: "A late fee clause", after: 1, picks })).toMatchObject({ status: 200, body: { notRead: expect.arrayContaining([GONE]) } });
  });

  it("isn't for somebody the matter was shared with to look at, whose own document it is too", async () => {
    const id = await onlyToLookAt();
    as("priya");
    const before = (await logged()).length;
    expect(await write(id)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this document can write in it." } });
    // Nothing was asked of a model.
    expect(await logged()).toHaveLength(before);
  });

  it("is for someone who may edit the document, from Spector, with a request it can read", async () => {
    const shared = await newDoc();
    await db.asServer((q) => q.query("update public.documents set general_role = 'commenter' where id = $1", [shared]));
    const walled = await newDoc(AMENDMENT, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    expect((await write(shared)).status).toBe(401);
    const before = (await logged()).length;
    as("sam");
    expect(await write(shared)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this document can write in it." } });
    as("priya");
    for (const id of [walled, await newDoc(AMENDMENT, { trashed: true }), "0badc0de-0000-4000-8000-000000000000"]) expect(await write(id)).toEqual({ status: 404, cache: "private, no-store", body: { error: "This document isn't available." } });
    as("dana");
    expect((await write(shared, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    const picks = Array.from({ length: 6 }, () => ({ kind: "client", id: SEED.clients.bellhaven }));
    for (const body of [null, {}, { request: " ", after: 1 }, { request: "x".repeat(2001), after: 1 }, { request: "A clause" }, { request: "A clause", after: 1, picks }, { request: "A clause", after: 1, picks: [{ kind: "person", id: dana }] }, { request: "A clause", after: 1, redo: { draft: [], change: "Shorter" } }])
      expect((await write(shared, body)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await write(shared)).status).toBe(404);
    expect(await logged()).toHaveLength(before);
  });
});

describe("a whole document, drafted", () => {
  const outlined = async (id: string, body?: Record<string, unknown>) => {
    const got = (await draft(id, { step: "outline", request: NDA, ...body })).body.outlining;
    return got?.status === "outlined" ? got : expect.fail(JSON.stringify(got));
  };

  it("is planned first, then written a section at a time, each logged as the person's, and changes nothing", async () => {
    const id = await newDoc({ type: "doc", content: [{ type: "paragraph" }] });
    const read = async () => (await db.asServer((q) => q.query("select content, revision, updated_at from public.documents where id = $1", [id]))).rows[0];
    const was = await read();
    as("dana");
    const before = (await logged()).length;
    const { outline, missing } = await outlined(id);
    expect(outline).toMatchObject({ numbered: true, sections: [{ name: "Parties", titled: false }, { name: "Confidential Information", titled: true }, {}, { name: "Term" }, { name: "Signatures", titled: false }] });
    expect(missing).not.toEqual([]);
    const term = await draft(id, { step: "section", request: NDA, outline, at: 3 });
    expect([term.status, term.cache]).toEqual([200, "private, no-store"]);
    // Two years is nobody's figure but Spector's: it's said with the block it's in.
    expect(term.body.writing).toMatchObject({ status: "written", unsure: ["two"], blocks: expect.arrayContaining([expect.objectContaining({ kind: "numbered", unsure: ["two"] })]) });
    expect(await read()).toEqual(was);
    const rows = await logged();
    expect(rows.slice(0, rows.length - before).map((r) => r.purpose)).toEqual(["docs_section", "docs_outline"]);
    expect(rows[0]).toMatchObject({ memberId: dana, matterId: SEED.matters.contractDispute, outcome: "ok" });
  });

  it("is planned again with a change, from the plan as it stands, and from the matter's records", async () => {
    const id = await newDoc();
    as("dana");
    const { outline } = await outlined(id);
    const more = await outlined(id, { redo: { outline, change: "Add a section on insurance" } });
    expect(more.outline.sections.map((s) => s.name)).toContain("Insurance");
    const letter = await outlined(id, { request: "A letter to the client on where the dispute stands" });
    expect(letter.records.map((r) => r.kind)).toEqual(expect.arrayContaining(["event"]));
    expect((await draft(id, { step: "outline", request: "What is the filing fee?" })).body.outlining).toMatchObject({ status: "declined" });
  });

  it("takes what Spector had from nowhere in an earlier section for no source, until it's kept or changed", async () => {
    as("dana");
    const { outline } = await outlined(await newDoc());
    const term = (await draft(await newDoc(), { step: "section", request: NDA, outline, at: 3 })).body.writing as Extract<DocWriting, { status: "written" }>;
    const content = draftedSection(outline.sections[3]!, term.blocks, { numbered: true, id: "d1" });
    const kept = JSON.parse(JSON.stringify(content).replaceAll('"drafted":["two"]', '"drafted":null')) as DocJSON[];
    expect(kept).not.toEqual(content);
    const again = async (body: DocJSON[]) => ((await draft(await newDoc({ type: "doc", content: body }), { step: "section", request: NDA, outline, at: 3 })).body.writing as Extract<DocWriting, { status: "written" }>).unsure;
    // The recorded section names the paragraph that has it, once there is one: it's a source when somebody has kept it.
    expect(await again(content)).toEqual(["two"]);
    expect(await again(kept)).toEqual([]);
  });

  it("uses the library's clauses and templates word for word, filled from the file, and no call is made for them", async () => {
    const id = await newDoc({ type: "doc", content: [{ type: "paragraph" }] });
    as("dana");
    const letter = { request: "An engagement letter for this matter" };
    const { outline } = await outlined(id, letter);
    expect(outline.sections.map((s) => s.clause?.title)).toEqual([undefined, "Scope limited to this matter", "Hourly fees and monthly bills", undefined, "Ending the engagement", undefined]);
    const before = (await logged()).length;
    const section = (at: number, over = outline) => draft(id, { step: "section", ...letter, outline: over, at });
    const scope = await section(1);
    expect([scope.status, scope.cache]).toEqual([200, "private, no-store"]);
    expect(bodyText(scope.body.kept!.content)).toContain("Anything else, including appeals and related disputes, needs a new agreement in writing before we start on it.");
    expect(bodyText(scope.body.kept!.content)).toContain("Bellhaven");
    expect(scope.body.kept!.missing).toEqual([]);
    expect((await section(2)).body.kept!.missing).toHaveLength(1);
    // The title over it is the outline's: a figure nothing gives is one to check.
    expect((await section(1, { ...outline, title: "Engagement for $45,000" })).body.kept!.named).toEqual({ title: ["45,000"], section: [] });
    // One that's no longer there says so, and the section is still to be written.
    const gone = { ...outline, sections: outline.sections.map((s) => ({ ...s, clause: { id: SEED.firmId, title: "Gone" } })) };
    const none = await section(1, gone);
    expect([none.status, none.body.error]).toEqual([404, expect.stringContaining("isn't in your library any more")]);

    const { template } = await outlined(id);
    expect(template?.name).toBe("Mutual NDA");
    const start = await draft(id, { step: "template", request: NDA, template: template!.id });
    expect(bodyText(start.body.kept!.content)).toContain("Mutual Non-Disclosure Agreement");
    expect((await draft(id, { step: "template", request: NDA, template: SEED.firmId })).status).toBe(404);
    // The plans are the only calls.
    expect((await logged()).slice(0, -before).map((r) => r.purpose)).toEqual(["docs_outline"]);
  });

  const declines = async (client: string, run: () => Promise<void>) => {
    const say = (value: false | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [client, value]));
    await say(false);
    try {
      await run();
    } finally {
      await say(null);
    }
  };

  it("is given the library as clients chose: a clause or template that names one who declined, anywhere in it, is left out", async () => {
    as("dana");
    // Past what an outline is shown of it: the outline could still choose it.
    const ends = (text: string) => `${"The parties agree to the terms below. ".repeat(12)}${text}`;
    const doc = (text: string) => JSON.stringify({ type: "doc", content: [p(text)] });
    const made = await db.asServer(async (q) => {
      const clause = async (title: string, text: string) =>
        (await q.query<{ id: string }>("insert into public.agreement_clauses (workspace_id, title, body, content, source, created_by) values ($1, $2, $3, $4::jsonb, 'firm', $5) returning id", [SEED.firmId, title, text, doc(text), dana])).rows[0]!.id;
      const template = async (name: string, text: string, description: string) =>
        (await q.query<{ id: string }>("insert into public.document_templates (workspace_id, name, source, content, body_text, description) values ($1, $2, 'firm', $3::jsonb, $4, $5) returning id", [SEED.firmId, name, doc(text), text, description])).rows[0]!.id;
      return {
        clauses: [await clause("Storage terms", ends("Ridgeway Holdings LLC pays for storage.")), await clause("Storage terms, any client", ends("The client pays for storage."))],
        templates: [await template("Storage letter", ends("Dear Ridgeway Holdings LLC,"), "A letter on storage"), await template("Storage letter, any client", ends("Dear client,"), "A letter on storage")],
      };
    });
    const titles = async () => {
      const library = await draftLibrary(db, SEED.firmId);
      return library && [...library.clauses.map((c) => c.title), ...library.templates.map((t) => t.name)].filter((t) => t.startsWith("Storage")).toSorted();
    };
    const every = ["Storage letter", "Storage letter, any client", "Storage terms", "Storage terms, any client"];
    try {
      expect(await titles()).toEqual(every);
      // Another client's no takes nothing out, and nothing but how each starts goes with it.
      await declines(SEED.clients.bellhaven, async () => expect(await titles()).toEqual(every));
      await declines(SEED.clients.ridgeway, async () => {
        expect(await titles()).toEqual(["Storage letter, any client", "Storage terms, any client"]);
        // It counts for someone who can't open that client, too, and isn't said.
        as("priya");
        expect(await titles()).toEqual(["Storage letter, any client", "Storage terms, any client"]);
      });
      for (const kept of (await draftLibrary(db, SEED.firmId))!.clauses) expect(Object.keys(kept)).toEqual(["id", "title", "starts"]);
      // When it can't be told whose names are in it, no library is given.
      const said = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await draftLibrary({ ...db, asMember: db.asMember.bind(db), asServer: () => Promise.reject(new Error("down")) } as LocalDb, SEED.firmId)).toBeUndefined();
      said.mockRestore();
    } finally {
      await db.asServer(async (q) => {
        await q.query("delete from public.agreement_clauses where id = any($1::uuid[])", [made.clauses]);
        await q.query("delete from public.document_templates where id = any($1::uuid[])", [made.templates]);
      });
    }
  });

  it("stops at the name of a client who declined AI use in what the person typed, before anything is read", async () => {
    const id = await newDoc();
    as("dana");
    const { outline } = await outlined(id);
    const before = (await logged()).length;
    const name = "The same terms as Ridgeway Holdings LLC has.";
    await declines(SEED.clients.ridgeway, async () => {
      for (const body of [
        { step: "outline", request: name },
        { step: "outline", request: NDA, known: name },
        { step: "outline", request: NDA, redo: { outline, change: name } },
        { step: "outline", request: NDA, redo: { outline, earlier: [name], change: "Shorter" } },
        { step: "section", request: NDA, known: name, outline, at: 3 },
      ]) {
        const { status, body: said } = await draft(id, body);
        expect([status, said.error]).toEqual([403, "This names Ridgeway Holdings LLC, a client who declined AI use, so Spector didn't read it. Take it out, then ask again."]);
      }
      expect((await draft(id, { step: "outline", request: NDA })).status).toBe(200);
    });
    expect(await logged()).toHaveLength(before + 1);
  });

  it("is for someone who may edit the document, from Spector, with a plan it can read, where the switch is on", async () => {
    const shared = await newDoc();
    await db.asServer((q) => q.query("update public.documents set general_role = 'commenter' where id = $1", [shared]));
    const walled = await newDoc(AMENDMENT, { matter: SEED.matters.ridgewayAcquisition, client: SEED.clients.ridgeway });
    expect((await draft(shared)).status).toBe(401);
    as("dana");
    const { outline } = await outlined(shared);
    const before = (await logged()).length;
    as("sam");
    const clause = { id: SEED.firmId, title: "Ours" };
    const steps = [
      undefined,
      { step: "section", request: NDA, outline, at: 0 },
      { step: "section", request: NDA, outline: { ...outline, sections: [{ ...outline.sections[0]!, clause }] }, at: 0 },
      { step: "template", request: NDA, template: SEED.firmId },
    ];
    for (const body of steps) expect(await draft(shared, body)).toMatchObject({ status: 403, body: { error: "Only someone who can edit this document can draft in it." } });
    as("priya");
    for (const body of steps) for (const id of [walled, await newDoc(AMENDMENT, { trashed: true }), "0badc0de-0000-4000-8000-000000000000"]) expect(await draft(id, body)).toEqual({ status: 404, cache: "private, no-store", body: { error: "This document isn't available." } });
    as("dana");
    expect((await draft(shared, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    const long: DraftOutline = { ...outline, sections: Array.from({ length: 21 }, () => outline.sections[0]!) };
    for (const body of [null, {}, { step: "outline", request: " " }, { step: "all", request: NDA }, { step: "section", request: NDA, at: 0 }, { step: "section", request: NDA, outline: long, at: 0 }, { step: "section", request: NDA, outline: { ...outline, sections: [] }, at: 0 }, { step: "section", request: NDA, outline, at: -1 }, { step: "outline", request: NDA, known: "x".repeat(2001) }])
      expect((await draft(shared, body)).status, JSON.stringify(body)?.slice(0, 80)).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await draft(shared)).status).toBe(404);
    expect(await logged()).toHaveLength(before);
  });
});

describe("proofreading", () => {
  it("lists each slip with where it is, a name's apart, logs the call as the person's, and changes nothing", async () => {
    const id = await newDoc(SLIPS);
    as("dana");
    const before = (await logged()).length;
    const { status, cache, body } = await proofread(id);
    expect({ status, cache }).toEqual({ status: 200, cache: "private, no-store" });
    expect(body.proof).toEqual({
      status: "checked",
      fixes: [
        expect.objectContaining({ index: 0, start: 17, end: 18, was: "a", now: "an" }),
        // The client's own name is on file: a word like it may be meant.
        expect.objectContaining({ index: 1, was: "Belhaven", now: "Bellhaven", look: "name" }),
        expect.objectContaining({ index: 1, was: "the the", now: "the" }),
      ],
      next: null,
      skipped: [],
    });
    expect(body.revision).toBe(0);
    const all = await logged();
    expect(all).toHaveLength(before + 1);
    expect(all[0]).toMatchObject({ purpose: "docs_proofread", memberId: dana, matterId: SEED.matters.contractDispute });
    expect((await db.asServer((q) => q.query<{ content: unknown }>("select content from public.documents where id = $1", [id]))).rows[0]!.content).toEqual(SLIPS);
  });

  it("makes no call when there's nothing to read, or nothing left", async () => {
    as("dana");
    const before = (await logged()).length;
    expect((await proofread(await newDoc({ type: "doc", content: [{ type: "paragraph" }] }))).body.proof).toEqual({ status: "empty" });
    expect((await proofread(await newDoc(SLIPS), { from: 2 })).body.proof).toEqual({ status: "checked", fixes: [], next: null, skipped: [] });
    expect(await logged()).toHaveLength(before);
  });

  it("has a respelled word looked at in a translated document: the dictionary is an English one", async () => {
    as("dana");
    const respelled = async (attrs?: DocJSON["attrs"]) => {
      const { body } = await proofread(await newDoc({ type: "doc", ...(attrs ? { attrs } : {}), content: [...SLIPS.content!, p("Pay within 30 days of reciept.")] }));
      return (body.proof as Extract<DocProof, { status: "checked" }>).fixes.find((f) => f.was === "reciept");
    };
    expect(await respelled()).not.toHaveProperty("look");
    expect(await respelled({ language: "es" })).toMatchObject({ now: "receipt", look: "meaning" });
  });

  it("goes by the dictionary the page underlines by, and the firm's own words", async () => {
    as("dana");
    const wrong = async () => (await misspelledFor(people.dana))!;
    const before = await wrong();
    expect(["recieve", "Lessee's", "lessor", "estoppel", "receive", "the"].filter(before)).toEqual(["recieve"]);
    expect(before("fernbrook")).toBe(true);
    await db.asServer((q) => q.query("insert into public.firm_words (workspace_id, word, added_by) values ($1, 'Fernbrook', $2)", [people.dana.firmId, dana]));
    const after = await wrong();
    expect([after("fernbrook"), after("fernbrook's"), after("recieve")]).toEqual([false, false, true]);
  });

  it("is for someone who may edit the document, from Spector, with a client who hasn't declined AI use", async () => {
    const id = await newDoc(SLIPS);
    const before = (await logged()).length;
    as("priya");
    expect((await proofread(await newDoc(SLIPS, { client: SEED.clients.ridgeway, matter: SEED.matters.ridgewayAcquisition }))).status).toBe(404);
    expect((await proofread(await onlyToLookAt())).status).toBe(403);
    as(null);
    expect((await proofread(id)).status).toBe(401);
    as("dana");
    expect((await proofread(await newDoc(SLIPS, { trashed: true }))).status).toBe(404);
    expect((await proofread(id, {}, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [{ from: -1 }, { from: "2" }, { text: "Proofread this instead." }]) expect((await proofread(id, body)).status).toBe(400);
    await db.asServer((q) => q.query("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]));
    try {
      expect(await proofread(id)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await db.asServer((q) => q.query("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]));
    }
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "docs-read,docs-rewrite");
    expect((await proofread(id)).status).toBe(404);
    expect(await logged()).toHaveLength(before);
  });
});

describe("filling in a document's blanks", () => {
  const LETTER: DocJSON = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "mergeField", attrs: { key: "Client.Name" } }] },
      p("[Client address]"),
      p("Dear [Contact name]:"),
      p("Our time is billed at $____ per hour, and $[Amount still owed] is owed so far."),
      p("Copy to [Opposing counsel]"),
      p("By: ______________"),
    ],
  };
  const fill = async (id: string, headers: Record<string, string> = { origin: ORIGIN }, ask: object = {}) => {
    const res = await FILL(new Request(`${ORIGIN}/api/docs/${id}/fill`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(ask) }), { params: Promise.resolve({ id }) } as never);
    return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { fill?: DocFill; revision?: number; notRead?: string[]; error?: string } };
  };
  const values = (body: { fill?: DocFill }) => (body.fill?.status === "filled" ? body.fill.blanks.map((b) => [b.asks, b.values.map((v) => [v.text, v.from?.kind ?? null])]) : body.fill);
  const consent = (yes: boolean | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.bellhaven, yes]));

  it("gives each blank what the client's page or a record says, each with where it's from, and changes nothing", async () => {
    const id = await newDoc(LETTER);
    as("dana");
    const before = (await logged()).length;
    const { status, cache, body } = await fill(id);
    expect({ status, cache }).toEqual({ status: 200, cache: "private, no-store" });
    expect(values(body)).toEqual([
      ["Client name", [["Bellhaven Marine Supply Inc.", "client"]]],
      ["Client address", [["410 Harbor Road, Portland, ME 04101", "agreement"]]],
      ["Contact name", [["Marcus Hale", "contacts"]]],
      ["", [["$450 per hour", "agreement"]]],
      // Two invoices, and each says something else: the person picks.
      ["Amount still owed", [["$8,635.00", "invoice"], ["$3,150.00", "invoice"]]],
      ["Opposing counsel", []],
    ]);
    expect(body).toMatchObject({ fill: { signing: 1, skipped: [], more: 0 }, revision: 0 });
    const all = await logged();
    expect(all).toHaveLength(before + 1);
    expect(all[0]).toMatchObject({ purpose: "docs_fill", memberId: dana, matterId: SEED.matters.contractDispute });
    expect((await db.asServer((q) => q.query<{ content: unknown }>("select content from public.documents where id = $1", [id]))).rows[0]!.content).toEqual(LETTER);
  });

  it("makes no call when there's no blank, or when the client's page has them all", async () => {
    as("dana");
    const before = (await logged()).length;
    expect((await fill(await newDoc({ type: "doc", content: [p("Dear Marcus:"), p("Signature: ________")] }))).body.fill).toEqual({ status: "no_blanks", signing: 1, skipped: [] });
    expect(values((await fill(await newDoc({ type: "doc", content: [p("Dear [Contact name]:")] }))).body)).toEqual([["Contact name", [["Marcus Hale", "contacts"]]]]);
    expect(await logged()).toHaveLength(before);
  });

  it("takes so many to the records at once, and goes on from there when asked, with each blank listed once", async () => {
    as("dana");
    const lines = Array.from({ length: BLANKS_MAX + 2 }, (_, i) => p(`Item ${i + 1} costs $____ to replace.`));
    const id = await newDoc({ type: "doc", content: [p("Dear [Contact name]:"), ...lines, p("Copy to [Client address].")] });
    const { body } = await fill(id);
    // What the client's page answers isn't counted, and is listed where it stands.
    expect(body.fill).toMatchObject({ status: "filled", more: 3, next: BLANKS_MAX + 1 });
    expect(values(body)).toHaveLength(BLANKS_MAX + 1);
    expect((values(body) as unknown[])[0]).toEqual(["Contact name", [["Marcus Hale", "contacts"]]]);
    const rest = await fill(id, undefined, { from: BLANKS_MAX + 1 });
    expect(rest.body.fill).toMatchObject({ more: 0 });
    expect(rest.body.fill).not.toHaveProperty("next");
    expect(values(rest.body)).toHaveLength(3);
    const places = [body, rest.body].flatMap((r) => (r.fill?.status === "filled" ? r.fill.blanks.map((b) => `${b.places[0]!.block}:${b.places[0]!.start}`) : []));
    expect(new Set(places).size).toBe(BLANKS_MAX + 4);
  });

  it("takes a paragraph with more blanks than that whole, and gets past it", async () => {
    as("dana");
    const crowded = p(Array.from({ length: BLANKS_MAX + 5 }, (_, i) => `item ${i + 1} costs $____`).join(", "));
    const id = await newDoc({ type: "doc", content: [crowded, p("The deposit is $____ in all.")] });
    const { body } = await fill(id);
    expect(body.fill).toMatchObject({ more: 1, next: 1 });
    expect(values(body)).toHaveLength(BLANKS_MAX + 5);
    const rest = await fill(id, undefined, { from: 1 });
    expect(rest.body.fill).toMatchObject({ more: 0 });
    expect(values(rest.body)).toHaveLength(1);
    for (const ask of [{ from: -1 }, { from: "2" }, { text: "Fill this instead" }]) expect((await fill(id, undefined, ask)).status).toBe(400);
  });

  it("has the person look first at today's date, and at their own firm's name where only brackets ask for one", async () => {
    as("dana");
    const { body } = await fill(await newDoc({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "We wrote to you on " }, { type: "mergeField", attrs: { key: "Agreement.Date" } }, { type: "text", text: " and copied [Firm name] on it." }] }] }));
    expect(body.fill?.status === "filled" && body.fill.blanks.map((b) => b.values.map((v) => v.look))).toEqual([["Today's date"], ["Your own firm's"]]);
  });

  it("still gives what the client's page has when the client declined AI use, and says why the rest is left", async () => {
    as("dana");
    const [id, onlyRecords] = [await newDoc(LETTER), await newDoc({ type: "doc", content: [p("[Client address]")] })];
    const before = (await logged()).length;
    await consent(false);
    try {
      const { status, body } = await fill(id);
      expect(status).toBe(200);
      expect(body.fill).toMatchObject({ unread: AI_DECLINED_COPY });
      expect(values(body)).toEqual([["Client name", [["Bellhaven Marine Supply Inc.", "client"]]], ["Client address", []], ["Contact name", [["Marcus Hale", "contacts"]]], ["", []], ["Amount still owed", []], ["Opposing counsel", []]]);
      expect(await fill(onlyRecords)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await consent(null);
    }
    expect(await logged()).toHaveLength(before);
  });

  it("is for someone who may edit the document, from Spector", async () => {
    const id = await newDoc(LETTER);
    const before = (await logged()).length;
    as("priya");
    expect((await fill(await newDoc(LETTER, { client: SEED.clients.ridgeway, matter: SEED.matters.ridgewayAcquisition }))).status).toBe(404);
    expect((await fill(await onlyToLookAt())).status).toBe(403);
    as(null);
    expect((await fill(id)).status).toBe(401);
    as("dana");
    expect((await fill(await newDoc(LETTER, { trashed: true }))).status).toBe(404);
    expect((await fill(id, { origin: "https://elsewhere.example" })).status).toBe(403);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "docs-read,docs-findings");
    expect((await fill(id)).status).toBe(404);
    expect(await logged()).toHaveLength(before);
  });
});

describe("what's found in a document", () => {
  it("is its terms, counted and with what's wrong with them, and its dates, read by code", async () => {
    const id = await newDoc(LEASE);
    as("dana");
    const before = (await logged()).length;
    const { status, cache, body } = await find(id, { kind: "terms" });
    expect({ status, cache, revision: body.revision }).toEqual({ status: 200, cache: "private, no-store", revision: 0 });
    expect(body.findings).toMatchObject({
      status: "terms",
      terms: [{ term: "Tenant", uses: 1 }, { term: "Landlord", uses: 2 }, { term: "Storage Area", uses: 0 }],
      loose: [{ term: "Lessee", meant: "Tenant", used: [{ index: 2 }] }],
    });
    expect((await find(id, { kind: "dates" })).body.findings).toMatchObject({
      status: "dates",
      dates: [{ date: "2031-04-15", from: { index: 1 } }, { date: "2035-10-31", from: { index: 2 } }, { date: null, from: { index: 3 } }],
    });
    const all = await logged();
    expect(all.slice(0, all.length - before).map((r) => [r.purpose, r.memberId, r.matterId])).toEqual([
      ["docs_dates", dana, SEED.matters.contractDispute],
      ["docs_terms", dana, SEED.matters.contractDispute],
    ]);
  });

  it("is what changed since one of its own versions, and nothing is asked when nothing did", async () => {
    const now: DocJSON = { ...LEASE, content: LEASE.content!.map((block, i) => (i === 1 ? p("Tenant shall pay a deposit of $18,000 no later than April 15, 2031. It is held in trust.") : block)) };
    const id = await newDoc(now);
    as("dana");
    const { body } = await find(id, { kind: "changes", version: await versionOf(id, LEASE) });
    expect(body.findings).toMatchObject({ status: "changes", points: [{ what: "The $18,000 deposit is now to be held in trust.", changes: [{ n: 1, at: { index: 1 } }], unsure: [] }], rest: [] });
    const before = (await logged()).length;
    expect((await find(id, { kind: "changes", version: await versionOf(id, now) })).body.findings).toEqual({ status: "none" });
    expect((await find(await newDoc({ type: "doc", content: [{ type: "paragraph" }] }), { kind: "terms" })).body.findings).toEqual({ status: "empty" });
    // Another document's version isn't one of this one's.
    const other = await versionOf(await newDoc(LEASE), LEASE);
    expect(await find(id, { kind: "changes", version: other })).toMatchObject({ status: 404, body: { error: "That version isn't available any more. Pick another one." } });
    expect(await logged()).toHaveLength(before);
  });

  it("is for whoever may open the document, from Spector, with a client who hasn't declined AI use", async () => {
    const id = await newDoc(LEASE);
    const walled = await newDoc(LEASE, { client: SEED.clients.ridgeway, matter: SEED.matters.ridgewayAcquisition });
    const theirs = await versionOf(walled, LEASE);
    const before = (await logged()).length;
    expect((await find(id, { kind: "terms" })).status).toBe(401);
    as("priya");
    expect((await find(walled, { kind: "terms" })).status).toBe(404);
    expect((await find(walled, { kind: "changes", version: theirs })).status).toBe(404);
    expect((await find(id, { kind: "changes", version: theirs })).status).toBe(404);
    as("dana");
    expect((await find(await newDoc(LEASE, { trashed: true }), { kind: "terms" })).status).toBe(404);
    expect((await find(id, { kind: "terms" }, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [{}, { kind: "names" }, { kind: "changes" }, { kind: "changes", version: "latest" }, { kind: "terms", version: theirs }]) expect((await find(id, body)).status).toBe(400);
    await db.asServer((q) => q.query("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]));
    try {
      for (const body of [{ kind: "terms" }, { kind: "dates" }, { kind: "changes", version: await versionOf(id, AMENDMENT) }]) expect(await find(id, body)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await db.asServer((q) => q.query("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]));
    }
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "docs-read,docs-proofread");
    expect((await find(id, { kind: "terms" })).status).toBe(404);
    expect(await logged()).toHaveLength(before);
    // Someone who can only look at it may still have it read.
    vi.unstubAllEnvs();
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
    as("priya");
    expect((await find(await onlyToLookAt(), { kind: "dates" })).status).toBe(200);
  });
});

describe("a document against the firm's records", () => {
  const STATUS: DocJSON = {
    type: "doc",
    content: [
      p("Bellhaven Marine Supply LLC asked us where its account stands."),
      p("Our work is billed at $475 per hour, as the engagement letter to Marcus Hale says, and $8,635 is still owed on our November invoice."),
    ],
  };
  const titles = (pairs: { record: { title: string } }[]) => pairs.map((pair) => pair.record.title);

  it("is what differs and what's the same, each with its place in the text and its record", async () => {
    const id = await newDoc(STATUS);
    as("dana");
    const before = (await logged()).length;
    const { status, body } = await find(id, { kind: "records" });
    expect({ status, revision: body.revision }).toEqual({ status: 200, revision: 0 });
    const found = body.findings as unknown as Extract<DocRecordCheck, { status: "compared" }>;
    expect(found).toMatchObject({
      status: "compared",
      differ: [
        { kind: "name", about: "The client", words: "Bellhaven Marine Supply LLC", says: "Bellhaven Marine Supply Inc.", from: { index: 0 }, same: [] },
        { kind: "amount", about: "The hourly rate", words: "$475 per hour", says: "$450 per hour", from: { index: 1 }, record: { kind: "agreement" }, same: [] },
      ],
      agree: [
        { about: "What is still owed on the invoice", words: "$8,635", record: { kind: "invoice", href: expect.stringMatching(/^\/invoices\//) as string } },
        { about: "The client's general counsel", words: "Marcus Hale" },
      ],
    });
    expect(titles(found.differ)[1]).toMatch(/^Engagement letter/);
    const all = await logged();
    expect(all.slice(0, all.length - before).map((r) => [r.purpose, r.memberId, r.matterId])).toEqual([["docs_records", dana, SEED.matters.contractDispute]]);
  });

  it("is against what the person asking may open, and stops for a client who declined AI use", async () => {
    const id = await newDoc(STATUS);
    as("priya");
    // Priya can't see billing: nothing is said of the invoice.
    const { body } = await find(id, { kind: "records" });
    const found = body.findings as unknown as Extract<DocRecordCheck, { status: "compared" }>;
    expect(found.agree.map((pair) => pair.words)).toEqual(["Marcus Hale"]);
    expect([...found.differ, ...found.agree].map((pair) => pair.record.kind)).not.toContain("invoice");
    expect(JSON.stringify([body.notRead, titles(found.differ)])).not.toMatch(/invoice|billing/i);
    as("dana");
    const before = (await logged()).length;
    expect((await find(id, { kind: "records", version: await versionOf(id, STATUS) })).status).toBe(400);
    expect((await find(await newDoc({ type: "doc", content: [{ type: "paragraph" }] }), { kind: "records" })).body.findings).toEqual({ status: "empty" });
    await db.asServer((q) => q.query("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]));
    try {
      expect(await find(id, { kind: "records" })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await db.asServer((q) => q.query("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]));
    }
    expect(await logged()).toHaveLength(before);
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
      for (const how of [{ style: "plainer" }, { words: ["Make it 30 days"] }]) expect(await rewrite(id, { ...how, targets: [whole(1, RENT)] })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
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
  const input = (call: () => Promise<string>) => ({ feature: "docs-read" as const, member: people.dana, clientIds: [], typed: null, recorded: docsFixtureModel, call });

  it("isn't started past the person's daily limit, or when it can't be counted", async () => {
    const call = vi.fn(async () => "x");
    const counter = (answer: boolean | null) => ({ counter: () => ({ tryStart: async () => answer as boolean }) });
    expect(await runAiFeature(input(call), RECORDED, counter(false))).toEqual({ ok: false, status: 429, message: AI_LIMIT_COPY });
    expect(await runAiFeature(input(call), RECORDED, counter(null))).toMatchObject({ ok: false, status: 503 });
    expect(call).not.toHaveBeenCalled();
    expect(await runAiFeature(input(call), RECORDED, counter(true))).toEqual({ ok: true, data: "x" });
  });

  it("isn't started when it can't be told whether what was typed names a client who declined AI use", async () => {
    const call = vi.fn(async () => "x");
    const tryStart = vi.fn(async () => true);
    const down = vi.spyOn(db, "asMember").mockRejectedValueOnce(new Error("down"));
    await expect(runAiFeature({ ...input(call), typed: "Add a late fee" }, RECORDED, { counter: () => ({ tryStart }) })).rejects.toThrow("down");
    down.mockRestore();
    expect(call).not.toHaveBeenCalled();
    expect(tryStart).not.toHaveBeenCalled();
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
