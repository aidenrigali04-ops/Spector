import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { StructuredModel } from "@spector/brain";
import { addDays, DAY_WORDS_THINGS, type DayWordsAnswer, type DayWritten } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * Descriptions for time from one's own day, through the route (/api/billing/time/words). Against a local Postgres with
 * the real migrations and the demo firm, answering from what each test says: never a paid call. Dana can open every
 * matter, Sam can't open the lease renewal, and Priya is walled off Ridgeway. Each test has a day of its own.
 */
let db: LocalDb;
let member: MemberRow | null = null;
/** What the model was given, call by call, and what it answers for each thing, in their order. */
const asked: string[] = [];
let says: (string | null)[] = [];
let answers: StructuredModel["generate"] | null = null;
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member, requireMember: async () => member }));
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    invoicesFixtureModel: (): StructuredModel => {
      const model = actual.invoicesFixtureModel();
      return {
        generate: async (req) => {
          asked.push(JSON.stringify(req.user));
          if (answers) return answers(req);
          const got = await model.generate(req);
          return { ...got, data: { items: says.flatMap((words, i) => (words === null ? [] : [{ n: i + 1, words }])) } as never };
        },
      };
    },
  };
});
const { POST } = await import("@/app/api/billing/time/words/route");
const { readDayTime } = await import("@/app/(paper)/(app)/invoices/time/day-actions");

const ORIGIN = "http://localhost:3000";
const { firmId } = SEED;
const { dana, sam, priya } = SEED.people;
const { contractDispute: dispute, leaseRenewal: lease, ridgewayAcquisition: ridgeway } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const make = async (sql: string, params: unknown[]) => (await server<{ id: string }>(`${sql} returning id::text as id`, params))[0]!.id;

/** 14:00 UTC is 9:00 AM in New York, where the firm is, until March 8. */
const at = (day: string, hour: number) => `${day}T${String(hour).padStart(2, "0")}:00:00Z`;
const event = (matter: string, day: string, hour: number, over: { title?: string; visibility?: string } = {}) =>
  make(
    `insert into public.events (workspace_id, title, kind, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by, visibility)
     values ($1, $2, 'hearing', (select client_id from public.matters where id = $3), $3, $4, $5, 'America/New_York', $6, $6, $7)`,
    [firmId, over.title ?? "Motion to compel", matter, at(day, hour), at(day, hour + 1), dana, over.visibility ?? "default"],
  );
const meeting = (matter: string, day: string, hour: number, over: { event?: string } = {}) =>
  make(
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by, event_id)
     values ($1, 'Case call', (select client_id from public.matters where id = $2), $2, $3, $4, 'America/New_York', $5, $5, $6)`,
    [firmId, matter, at(day, hour), at(day, hour + 1), dana, over.event ?? null],
  );
const note = (session: string, body: string, visibility: "matter" | "private" = "matter") =>
  server("insert into public.meeting_notes (session_id, workspace_id, body, visibility, author_id) values ($1, $2, $3, $4, $5)", [session, firmId, body, visibility, dana]);
const call = (matter: string, day: string, hour: number, body: string, by: string = dana) =>
  make(
    `insert into public.activities (workspace_id, kind, client_id, matter_id, body, duration_minutes, outcome, occurred_at, created_by)
     values ($1, 'call', (select client_id from public.matters where id = $2), $2, $3, 20, 'connected', $4, $5)`,
    [firmId, matter, body, at(day, hour), by],
  );
const document = (matter: string, title: string) => make("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, (select client_id from public.matters where id = $2), $2, $3, $4, $4, $4)", [firmId, matter, title, dana]);
type Run = string | { text: string; change: "insertion" | "deletion" };
const save = (doc: string, by: string, when: string, lines: Run[][]) => {
  const content = {
    type: "doc",
    content: lines.map((runs) => ({ type: "paragraph", content: runs.map((r) => (typeof r === "string" ? { type: "text", text: r } : { type: "text", text: r.text, marks: [{ type: r.change, attrs: { id: "1" } }] })) })),
  };
  const body = lines.map((runs) => runs.map((r) => (typeof r === "string" ? r : r.text)).join("")).join("\n");
  return server("insert into public.document_versions (workspace_id, document_id, title, content, body_text, author_id, started_at, saved_at) values ($1, $2, 'Answer', $3::jsonb, $4, $5, $6, $6)", [firmId, doc, JSON.stringify(content), body, by, when]);
};

const keysOn = async (day: string, matter: string) => {
  const r = await readDayTime(day);
  return r.ok ? r.time.things.filter((t) => t.matterId === matter).map((t) => `${t.kind}:${t.id}`) : [];
};
const post = async (body: unknown, { headers = { origin: ORIGIN }, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {}) => {
  const res = await POST(new Request(`${ORIGIN}/api/billing/time/words`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body), signal }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<DayWordsAnswer> & { error?: string } };
};
/** Everything of the person's on the matter that day, as the sheet asks. */
const ask = async (day: string, matterId: string) => post({ day, matterId, things: await keysOn(day, matterId) });
const written = async (day: string, matterId: string = dispute): Promise<Omit<DayWritten, "key">[]> => {
  const { status, body } = await ask(day, matterId);
  expect([status, body.error]).toEqual([200, undefined]);
  return body.written!.map(({ words, kept, less }) => ({ words, ...(kept ? { kept } : {}), ...(less ? { less } : {}) }));
};
const logged = () => server<{ memberId: string; matterId: string | null; outcome: string }>(`select member_id as "memberId", matter_id as "matterId", outcome from public.ai_work_log where purpose = 'invoices_time' order by id`);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-day-words-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const who = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await who(dana), sam: await who(sam), priya: await who(priya) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  asked.length = 0;
  says = [];
  answers = null;
  as("dana");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("descriptions for a day's time on a matter", () => {
  it("writes one for each thing from what it holds, gives no other matter's, and saves nothing", async () => {
    const day = "2026-01-05";
    await event(dispute, day, 14);
    await call(dispute, day, 16, "Coastline will send the delivery receipts.");
    await call(lease, day, 18, "Rent goes up in May.");
    says = ["Attended hearing on the motion to compel", "Phone call about Coastline's delivery receipts"];
    const before = (await logged()).length;
    const { status, cache, body } = await ask(day, dispute);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.written!.map((w) => [w.words, w.kept, w.less])).toEqual([
      ["Attended hearing on the motion to compel", undefined, undefined],
      ["Phone call about Coastline's delivery receipts", undefined, undefined],
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Coastline will send the delivery receipts.");
    expect(asked[0]).not.toMatch(/Rent goes up|lease/i);
    expect((await logged()).slice(before)).toEqual([{ memberId: dana, matterId: dispute, outcome: "ok" }]);
    expect(await server("select 1 from public.time_entries where work_date = $1::date", [day])).toEqual([]);
  });

  it("reads of a document only what the person wrote in it that day", async () => {
    const day = "2026-01-06";
    const doc = await document(dispute, "Answer");
    await save(doc, dana, at("2026-01-05", 14), [["Coastline denies the claim."]]);
    await save(doc, dana, at(day, 14), [["Coastline denies the claim."], ["The carrier lost the cargo."], ["A line Dana took out again."]]);
    await save(doc, sam, at(day, 15), [["Coastline denies the claim."], ["The carrier lost the cargo."], ["A line Dana took out again."], ["Sam added the limitation."]]);
    await save(doc, dana, at(day, 16), [["Coastline denies the claim."], ["The carrier lost the cargo."], ["Sam added the limitation."], ["Notice was ", { text: "late", change: "insertion" }, { text: "early", change: "deletion" }, "."]]);
    says = ["Drafted the answer on the lost cargo and late notice"];
    expect(await written(day)).toEqual([{ words: "Drafted the answer on the lost cargo and late notice" }]);
    expect(asked[0]).toContain("The carrier lost the cargo.\\nNotice was late.");
    expect(asked[0]).toContain("changed it that day");
    expect(asked[0]).not.toMatch(/denies the claim|took out again|Sam added|early/);
    // The day it was started, all of it is theirs.
    await ask("2026-01-05", dispute);
    const started = asked.at(-1)!;
    expect(started).toContain("started it that day");
    expect(started).toContain("Coastline denies the claim.");
  });

  it("never gives the model a private event, a meeting made from one, or a private note", async () => {
    const day = "2026-01-07";
    await event(dispute, day, 14, { title: "Worry about our witness", visibility: "private" });
    const hidden = await event(dispute, day, 16, { title: "Partner review", visibility: "private" });
    await note(await meeting(dispute, day, 16, { event: hidden }), "The witness is weak.");
    const open = await meeting(dispute, day, 18);
    await note(open, "Went over the bill of lading.");
    await note(open, "I don't trust their expert.", "private");
    says = ["Case call about the bill of lading"];
    const { body } = await ask(day, dispute);
    expect(body.written).toEqual([
      { key: `meeting:${open}`, words: "Case call about the bill of lading" },
      { key: expect.stringContaining("event:"), words: null, kept: "private" },
      { key: expect.stringContaining("meeting:"), words: null, kept: "private" },
    ]);
    expect(asked[0]).toContain("Went over the bill of lading.");
    expect(asked[0]).not.toMatch(/witness|Partner review|expert/i);
  });

  it("answers without a model when there's nothing it may read", async () => {
    const day = "2026-01-08";
    await event(dispute, day, 14, { visibility: "private" });
    const before = (await logged()).length;
    expect(await written(day)).toEqual([{ words: null, kept: "private" }]);
    expect(asked).toEqual([]);
    expect(await logged()).toHaveLength(before);
  });

  it("leaves out the notes of a meeting where someone said no to AI, and says so", async () => {
    const day = "2026-01-09";
    const met = await meeting(dispute, day, 14);
    await note(met, "Went over the bill of lading.");
    const guest = await make("insert into public.meeting_participants (session_id, workspace_id, guest_name, added_by) values ($1, $2, 'Mara Quinlan', $3)", [met, firmId, dana]);
    await server("insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, notice_version, recorded_by) values ($1, $2, 'ai_use', 'refused', '1', $3)", [guest, firmId, dana]);
    says = ["Meeting with Mara Quinlan on the case"];
    expect(await written(day)).toEqual([{ words: "Meeting with Mara Quinlan on the case", less: "refused" }]);
    expect(asked[0]).not.toContain("bill of lading");
  });

  it("keeps the first words where what came back doesn't hold up", async () => {
    const day = "2026-01-12";
    for (const [i, body] of ["Asked for the receipts.", "Asked for the receipts.", "Asked for the receipts.", "Asked for the receipts.", "Asked for the receipts."].entries()) await call(dispute, day, 14 + i, body);
    says = ["Phone call about the receipts, 2 hours", "Phone call about a $40,000 settlement", "Filed the receipts with the court", "Phone call", null];
    expect(await written(day)).toEqual([{ words: null, kept: "dropped" }, { words: null, kept: "dropped" }, { words: null, kept: "dropped" }, { words: null, kept: "thin" }, { words: null, kept: "dropped" }]);
  });

  it("drops a description that names another client, and keeps one that names a colleague, the client or a party", async () => {
    const day = "2026-01-13";
    const other = await make("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Dana Whitfield', 'person', $2)", [firmId, dana]);
    await server("insert into public.name_aliases (workspace_id, client_id, alias, created_by) values ($1, $2, 'Northgate Traders', $3)", [firmId, other, dana]);
    await server("insert into public.matter_parties (workspace_id, matter_id, role, organization) values ($1, $2, 'adverse_party', 'Whitfield Cargo LLC')", [firmId, dispute]);
    const own = (await server<{ name: string }>("select c.name from public.matters m join public.clients c on c.id = m.client_id where m.id = $1", [dispute]))[0]!.name;
    const body = `Dana Okafor and Dana Whitfield, Northgate Traders, Whitfield Cargo and ${own} spoke.`;
    for (let i = 0; i < 6; i++) await call(dispute, day, 14 + i, body);
    says = ["Phone call with Dana Whitfield", "Phone call about Northgate's cargo", "Phone call with Dana Okafor", "Phone call with Whitfield Cargo", `Phone call with ${own}`, "Phone call with Dana about cargo"];
    expect((await written(day)).map((w) => w.words)).toEqual([null, null, "Phone call with Dana Okafor", "Phone call with Whitfield Cargo", `Phone call with ${own}`, null]);
  });

  it("writes so many at once and no more, and says what it read less of", async () => {
    const day = "2026-01-14";
    for (let i = 0; i <= DAY_WORDS_THINGS; i++) await server("insert into public.activities (workspace_id, kind, client_id, matter_id, body, duration_minutes, outcome, occurred_at, created_by) values ($1, 'call', (select client_id from public.matters where id = $2), $2, $3, 5, 'connected', $4, $5)", [firmId, dispute, i ? "Asked for the receipts." : "Asked for the receipts.\n".repeat(200), `${day}T14:${String(i * 4).padStart(2, "0")}:00Z`, dana]);
    says = Array.from({ length: DAY_WORDS_THINGS }, () => "Phone call about the receipts");
    const all = await written(day);
    expect(all).toHaveLength(DAY_WORDS_THINGS + 1);
    expect(all[0]).toEqual({ words: "Phone call about the receipts", less: "cut" });
    expect(all[1]).toEqual({ words: "Phone call about the receipts" });
    expect(all.at(-1)).toEqual({ words: null, kept: "left" });
    expect(asked[0]!.match(/<work /g)).toHaveLength(DAY_WORDS_THINGS);
  });
});

describe("who may ask, and when", () => {
  const day = "2026-01-15";
  let things: string[];
  beforeAll(async () => {
    await call(dispute, day, 14, "Asked for the receipts.");
    await call(dispute, day, 15, "Sam's own.", sam);
    await call(lease, day, 16, "Rent goes up in May.");
    await call(ridgeway, day, 17, "Closing slips a week.");
    as("dana");
    things = await keysOn(day, dispute);
  });

  it("is each person's own day, on the matters they can open", async () => {
    for (const who of ["sam", "priya"] as const) {
      as(who);
      expect(await post({ day, matterId: dispute, things })).toMatchObject({ status: 404, body: { error: "This isn't in your day any more. Open the day again." } });
    }
    as("dana");
    const other = await keysOn(day, lease);
    // Another matter's things aren't this one's, whoever asks.
    expect((await post({ day, matterId: dispute, things: other })).status).toBe(404);
    expect((await post({ day: addDays(day, 1), matterId: dispute, things })).status).toBe(404);
    as("sam");
    expect((await post({ day, matterId: lease, things: other })).status).toBe(404);
    as(null);
    expect((await post({ day, matterId: dispute, things })).status).toBe(401);
    expect(asked).toEqual([]);
  });

  it("isn't there while it's off, from another site, or for something that isn't a question", async () => {
    const good = { day, matterId: dispute, things };
    expect((await post(good, { headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    for (const bad of ["{", { ...good, day: "2026-02-30" }, { ...good, things: [] }, { ...good, things: ["note:1"] }, { ...good, text: "Write this." }]) expect((await post(bad)).status).toBe(400);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "invoices-prebill");
    expect((await post(good)).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("isn't asked about a client who said no to AI", async () => {
    const client = (await server<{ id: string }>("select client_id::text as id from public.matters where id = $1", [dispute]))[0]!.id;
    await server("update public.clients set ai_consent = false where id = $1", [client]);
    const r = await post({ day, matterId: dispute, things });
    await server("update public.clients set ai_consent = null where id = $1", [client]);
    expect(r.body).toEqual({ error: AI_DECLINED_COPY });
    expect(asked).toEqual([]);
  });

  it("says when it couldn't, and nothing of why", async () => {
    const { BrainError } = await import("@spector/brain");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    answers = async () => {
      throw new BrainError("secret", "refusal");
    };
    expect(await post({ day, matterId: dispute, things })).toMatchObject({ status: 422, body: { error: "Spector couldn't write from this. Say what you did yourself." } });
    answers = async () => {
      throw new Error("Asked for the receipts.");
    };
    const failed = await post({ day, matterId: dispute, things });
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify([failed.body, quiet.mock.calls])).not.toContain("receipts");
    const gone = new AbortController();
    gone.abort();
    asked.length = 0;
    expect((await post({ day, matterId: dispute, things }, { signal: gone.signal })).status).toBe(499);
    expect(asked).toEqual([]);
  });
});
