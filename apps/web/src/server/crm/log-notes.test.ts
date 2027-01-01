import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { LogDraft } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";

/**
 * Log from notes (M1, Slice 6): what the notes are read against (/api/crm/log-notes), and saving the call with the parts
 * someone accepted (`logWithParts`), against a local Postgres with the real migrations and the seeded firm. Answers are
 * recordings, never a paid call. Dana owns the firm; Priya is walled off Ridgeway. What's kept of an answer is proven in
 * packages/brain/src/features/clients/log.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member, requireMember: async () => member }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: member!.userId, role: member!.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
const prompts: string[] = [];
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    clientsFixtureModel: () => {
      const model = actual.clientsFixtureModel();
      const generate = model.generate.bind(model);
      model.generate = (req) => {
        prompts.push(actual.userText(req.user));
        return generate(req);
      };
      return model;
    },
  };
});
const { POST } = await import("@/app/api/crm/log-notes/route");
const { logWithParts } = await import("@/app/(paper)/(app)/clients/activity-actions");
const { getClientSummary } = await import("./client-record");
const { getMatterSummary } = await import("./matters");
const { getPersonSummary } = await import("./people");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
/** Tuesday, December 29, 2026, 10:30 in New York. */
const AT = "2026-12-29T15:30:00.000Z";
const NOTES = "called back re the hearing on the motion to compel. wants to settle but not under $125k... said $125,000 firm\ndoes he have to be there in person? told him prob yes, I'll confirm\nnew cell (206) 555-0177\nhe'll send the sept delivery receipts by Friday\nasked @Sam Reyes to sit in next time";
let dir: string;
let marcus: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const matter = (id: string) => ({ object: "matter" as const, id });
const client = (id: string) => ({ object: "client" as const, id });
const ask = async (over: Record<string, unknown> = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const body = { kind: "call", target: matter(contractDispute), matterId: null, personId: marcus, at: AT, title: "", notes: NOTES, ...over };
  const res = await POST(new Request(`${ORIGIN}/api/crm/log-notes`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as LogDraft & { error?: string } };
};
const read = async (over: Record<string, unknown> = {}) => {
  const { body } = await ask(over);
  if (body.status !== "read") throw new Error(JSON.stringify(body));
  return body;
};
const kept = async () =>
  (
    await server<Record<string, string>>(
      "select (select count(*) from public.activities) as activities, (select count(*) from public.tasks) as tasks, (select count(*) from public.property_changes) as changes, (select phone from public.people where id = $1) as phone",
      [marcus],
    )
  )[0]!;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-log-notes-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  marcus = (await server<{ id: string }>("select id::text as id from public.people where client_id = $1 and first_name = 'Marcus'", [bellhaven]))[0]!.id;
  for (const [object, key, label, type] of [["client", "policy_number", "Policy number", "text"], ["client", "handled_by", "Handled by", "person"], ["person", "old_fax", "Old fax", "text"]])
    await server("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, $2, $3, $4, $5, '[]')", [SEED.firmId, object, key, label, type]);
  await server("update public.property_definitions set archived_at = now() where key = 'old_fax'");
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  as("dana");
  prompts.length = 0;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what the notes come back as", () => {
  it("is a note, tasks with who and what day, and a change with what it replaces, and nothing is saved", async () => {
    const before = await kept();
    const { status, cache, body } = await ask();
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    if (body.status !== "read") throw new Error(JSON.stringify(body));
    expect(body.note!.text.split("\n")).toHaveLength(4);
    expect(body.note!.leftOut).toEqual(["asked @Sam Reyes to sit in next time"]);
    expect(body.unmentioned).toEqual(["Sam Reyes"]);
    expect(body.tasks).toMatchObject([
      { text: "Confirm whether Marcus has to attend the hearing in person", whose: "firm", owner: { id: dana, name: "Dana Okafor" }, due: null },
      // Friday after that Tuesday, whatever day it is now. It's the client's promise, so nobody's here.
      { text: "Send the September delivery receipts", whose: "client", owner: null, due: { words: "by Friday", day: "2027-01-01" } },
    ]);
    expect(body.changes).toEqual([{ key: `person:${marcus}:phone`, object: "person", id: marcus, property: "phone", label: "Phone", of: "Marcus Hale", type: "phone", was: before.phone, value: "(206) 555-0177", words: "(206) 555-0177", from: 4 }]);
    expect(await kept()).toEqual(before);
  });

  it("is read against facts, and never who's responsible, a status, fees or AI use, nor an archived property or one that's a person", async () => {
    await read();
    const labels = [...prompts[0]!.matchAll(/<field n="\d+" of="([^"]*)" label="([^"]*)"/g)].map((m) => `${m[1]}: ${m[2]}`);
    expect(labels).toEqual([
      ...["Email", "Phone", "Job title", "Company"].map((l) => `Marcus Hale: ${l}`),
      ...["Email", "Phone", "Address", "Website", "Industry", "Policy number"].map((l) => `Bellhaven Marine Supply Inc.: ${l}`),
      expect.stringMatching(/^Matter \d{4}-0001 .*: Jurisdiction$/),
    ]);
  });

  it("offers someone else at the client only when the notes name them", async () => {
    await read({ personId: null, notes: "nobody in particular" });
    expect(prompts[0]).not.toContain('of="Marcus Hale"');
    await read({ personId: null, notes: "hale's number changed" });
    expect(prompts[1]).toContain('of="Marcus Hale" label="Phone"');
  });
});

describe("who may ask", () => {
  it("is someone signed in, from Spector, about a record they can open, and a wall reads as nothing there", async () => {
    expect((await ask({}, { origin: "https://elsewhere.example" })).status).toBe(403);
    member = null;
    expect((await ask()).status).toBe(401);
    as("priya");
    const walled = await ask({ target: matter(ridgewayAcquisition), personId: null });
    const gone = await ask({ target: matter(crypto.randomUUID()), personId: null });
    expect(walled).toEqual(gone);
    expect(walled.status).toBe(404);
    // Nor through a matter of another client's named beside it.
    as("dana");
    expect((await ask({ target: client(bellhaven), matterId: ridgewayAcquisition, personId: null })).status).toBe(404);
    expect((await ask({ target: { object: "firm", id: bellhaven } })).status).toBe(400);
    expect(prompts).toEqual([]);
  });

  it("isn't anyone, for a client who declined AI use, or whose contact was on a call about another", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    try {
      expect(await ask()).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect(await ask({ target: client(ridgeway), personId: marcus })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect(prompts).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
    }
  });

  it("isn't read when the title or the notes name a client who declined AI use", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    try {
      // The title goes with the call's details, and the notes on their own.
      for (const over of [{ title: "Call about Ridgeway Holdings LLC" }, { notes: `${NOTES}\nAsk Ridgeway Holdings LLC for the same.` }]) expect(await ask(over)).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Ridgeway Holdings LLC") } });
      expect(prompts).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [ridgeway]);
    }
  });

  it("isn't offered on the client, the matter or the contact of a client who declined", async () => {
    as("dana");
    const offered = async () => (await Promise.all([getClientSummary(bellhaven), getMatterSummary(contractDispute), getPersonSummary(marcus)])).map((s) => s!.choices.tidy);
    expect(await offered()).toEqual([true, true, true]);
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    expect(await offered()).toEqual([false, false, false]);
    await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
  });

  it("is told it isn't here when the switch is off, and nothing typed asks nothing", async () => {
    expect((await ask({ notes: "  \n " })).body).toEqual({ status: "empty" });
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await ask()).status).toBe(404);
    expect(prompts).toEqual([]);
  });
});

describe("saving the call with what was accepted", () => {
  const input = () => ({ kind: "call" as const, target: matter(contractDispute), personId: marcus, occurredAt: new Date(Date.now() - 86_400_000).toISOString(), body: "He wants to settle.", direction: "inbound" as const, outcome: "connected" as const });
  const task = (over = {}) => ({ title: "Marcus: send the September delivery receipts", day: "2027-01-01", assigneeId: sam, commitment: "client" as const, ...over });
  const phone = (over = {}) => ({ object: "person" as const, id: marcus, property: "phone", expected: null as string | null, value: "(206) 555-0177", ...over });
  const undo = async () => {
    await server("delete from public.tasks where title like 'Marcus: %'");
    await server("delete from public.activities where body = 'He wants to settle.'");
    await server("update public.people set phone = null where id = $1", [marcus]);
  };
  beforeEach(undo);

  it("saves the call, its tasks at nine on the firm's clocks, and its changes with their history", async () => {
    const was = await kept();
    expect(await logWithParts(input(), { tasks: [task()], changes: [phone()] })).toMatchObject({ ok: true });
    const now = await kept();
    expect([Number(now.activities) - Number(was.activities), Number(now.tasks) - Number(was.tasks)]).toEqual([1, 1]);
    expect(now.phone).toBe("(206) 555-0177");
    expect((await server<Record<string, unknown>>("select due_at = '2027-01-01T14:00:00Z' as nine, commitment, assignee_id::text as who, client_id::text as client, matter_id::text as matter from public.tasks where title like 'Marcus: %'"))[0]).toEqual({ nine: true, commitment: "client", who: sam, client: bellhaven, matter: contractDispute });
    expect((await server<{ who: string }>("select changed_by::text as who from public.property_changes where record_id = $1 order by changed_at desc limit 1", [marcus]))[0]).toEqual({ who: dana });
  });

  it("saves none of it when one part can't be, and says which", async () => {
    const was = await kept();
    const nothing = async (parts: Parameters<typeof logWithParts>[1], says: object) => {
      expect(await logWithParts(input(), parts)).toMatchObject({ ok: false, ...says });
      expect(await kept()).toEqual(was);
    };
    // Someone changed the number while the sheet was open.
    await nothing({ tasks: [task()], changes: [phone({ expected: "(206) 555-0100" })] }, { part: { kind: "change", at: 0 }, message: expect.stringMatching(/^Someone changed this .* Nothing was saved\.$/) });
    await nothing({ tasks: [task(), task({ assigneeId: crypto.randomUUID() })], changes: [phone()] }, { part: { kind: "task", at: 1 } });
    await nothing({ tasks: [task({ title: " " })], changes: [] }, { part: { kind: "task", at: 0 }, message: "Give the task a title." });
    await nothing({ tasks: [], changes: [phone({ value: "x".repeat(41) })] }, { part: { kind: "change", at: 0 } });
    // The call itself.
    expect(await logWithParts({ ...input(), occurredAt: new Date(Date.now() + 9e8).toISOString() }, { tasks: [task()], changes: [phone()] })).toMatchObject({ ok: false, field: "occurredAt" });
    expect(await kept()).toEqual(was);
  });

  it("changes only what notes may change, whatever is sent", async () => {
    const was = await kept();
    for (const change of [{ object: "client" as const, id: bellhaven, property: "ai_consent", expected: null, value: true }, { object: "client" as const, id: bellhaven, property: "status", expected: "client", value: "former" }, { object: "matter" as const, id: contractDispute, property: "lead_id", expected: dana, value: sam }, { object: "client" as const, id: bellhaven, property: "properties.handled_by", expected: null, value: sam }])
      expect(await logWithParts(input(), { tasks: [], changes: [change] })).toMatchObject({ ok: false, part: { kind: "change", at: 0 } });
    expect(await kept()).toEqual(was);
  });
});
